'use strict';

/**
 * MITM 代理核心：
 *   明文 HTTP  -> 直接转发
 *   HTTPS      -> CONNECT 后自己跟客户端握手（动态签发证书），解出明文再转发
 *   WebSocket  -> 原样建隧道透传（不解密，仅记录建连）
 *
 * 记录一份 flow，交给 store；命中 Mock 规则则本地直返。
 */

const fs = require('fs');
const http = require('http');
const https = require('https');
const http2 = require('http2');
const tls = require('tls');
const net = require('net');
const os = require('os');
const path = require('path');
const zlib = require('zlib');
const { URL } = require('url');
const { randomUUID } = require('crypto');
const { EventEmitter } = require('events');
const { clientIpOf, clientPortOf, platformOf, appOf, aliasOf, routeOf } = require('./derive');
const { ProcessMap } = require('./process-map');
const { deviceKeyOf, deviceLabelOf } = require('./local-address');
const { normalize: normalizeNetworkSim, resolve: resolveNetworkSim, throttleTransform } = require('./network-sim');
const { createCollector } = require('./timing');
const { applyColumns } = require('./columns');
const { Alerts } = require('./alerts');
const { ScriptEngine } = require('./scripts');
const reverseCfg = require('./reverse');
const { FrameParser, mergeDirections, readFrame, encodeFrame } = require('./ws-frame');
const { SseParser } = require('./sse');
const { Transform } = require('stream');

const MAX_BODY_CAPTURE = 2 * 1024 * 1024; // 每个 body 最多记录 2MB
// WebSocket：每个方向最多留 200 帧（长连接可能跑几万帧），超出只计数
const WS_FRAME_KEEP = 200;
// 断点会把 body 整个留在内存里等人操作，超过这个量级就别拦了（大上传 / 大下载）
const HOLD_MAX = 8 * 1024 * 1024;
const TEXTUAL_RE =
  /^(text\/|application\/(json|xml|javascript|ecmascript|x-www-form-urlencoded|graphql|x-ndjson|problem\+json|x-js)|application\/[\w.+-]*\+(json|xml)|image\/svg)/i;

const DROP_HEADERS = ['proxy-connection', 'proxy-authorization', 'proxy-authenticate'];

/**
 * HTTP/2 头适配：伪首部与连接级头不能原样转成 HTTP/1.1（反过来也如此）。
 * 请求侧剥掉后转发上游，响应侧剥掉后写回客户端，两边共用。
 */
const H2_DROP_HEADERS = new Set([
  'connection',
  'keep-alive',
  'proxy-connection',
  'proxy-authorization',
  'proxy-authenticate',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
  'http2-settings',
]);

function h2CleanHeaders(h) {
  const out = {};
  for (const [k, v] of Object.entries(h || {})) {
    if (k.startsWith(':') || H2_DROP_HEADERS.has(k.toLowerCase())) continue;
    out[k] = v;
  }
  return out;
}

/**
 * HTTP/2 流的请求侧适配层：把 Http2Stream 伪装成 http1 的 req
 * （method / url / headers / socket / data / pipe / resume / aborted），
 * 让 _handle / _forward / _replyMock / _simBlockHttp 一套主链路两端复用。
 */
class H2ReqShim extends EventEmitter {
  constructor(stream, headers) {
    super();
    this.stream = stream;
    this.isH2 = true;
    this.httpVersion = '2.0';
    this.method = String(headers[':method'] || 'GET').toUpperCase();
    this.url = String(headers[':path'] || '/');
    this.headers = h2CleanHeaders(headers);
    this.socket = (stream.session && stream.session.socket) || stream;
    stream.on('data', (c) => this.emit('data', c));
    stream.on('end', () => this.emit('end'));
    stream.on('aborted', () => this.emit('aborted'));
    // 会话级错误统一由 server 的 sessionError / socket error 收口，这里只防未捕获崩溃
    stream.on('error', () => {});
    stream.on('close', () => this.emit('close'));
  }
  pipe(dest) {
    return this.stream.pipe(dest);
  }
  resume() {
    return this.stream.resume();
  }
}

/**
 * HTTP/2 流的响应侧适配层：writeHead 先缓存，首写时统一 respond。
 * 上游 HTTP/1.1 的 hop-by-hop 头（transfer-encoding 等）剥掉，状态码原样映射。
 */
class H2ResShim extends EventEmitter {
  constructor(stream) {
    super();
    this.stream = stream;
    this._status = 0;
    this._headers = {};
    this._sent = false;
    stream.on('close', () => this.emit('close'));
    stream.on('error', () => this.emit('close'));
  }
  get headersSent() {
    return this._sent || Boolean(this.stream.headersSent);
  }
  get statusCode() {
    return this._status || 200;
  }
  writeHead(status, a, b) {
    this._status = Number(status) || 200;
    const headers = b && typeof b === 'object' ? b : a && typeof a === 'object' ? a : {};
    this._headers = h2CleanHeaders(headers);
    return this;
  }
  _flush() {
    if (this._sent) return;
    this._sent = true;
    try {
      this.stream.respond({ ':status': this._status || 200, ...this._headers });
    } catch (_) {
      try {
        this.stream.close(http2.constants.NGHTTP2_INTERNAL_ERROR);
      } catch (__) {
        /* 流已经没了 */
      }
    }
  }
  write(chunk, cb) {
    this._flush();
    return this.stream.write(chunk, cb);
  }
  end(chunk, cb) {
    this._flush();
    return this.stream.end(chunk, cb);
  }
  destroy(err) {
    try {
      this.stream.close(err ? http2.constants.NGHTTP2_INTERNAL_ERROR : http2.constants.NGHTTP2_NO_ERROR);
    } catch (_) {
      /* noop */
    }
    try {
      this.stream.destroy(err);
    } catch (_) {
      /* noop */
    }
  }
}

function isTextual(contentType) {
  return !!contentType && TEXTUAL_RE.test(String(contentType));
}

function splitHostPort(value) {
  const s = String(value || '');
  const i = s.lastIndexOf(':');
  const withoutBrackets = (h) => h.replace(/^\[/, '').replace(/\]$/, '');
  if (i === -1) return [withoutBrackets(s), 443];
  return [withoutBrackets(s.slice(0, i)), Number(s.slice(i + 1)) || 443];
}

/** 跳过解密规则的域名匹配：规则可写 example.com 或 *.example.com，命中自身与所有子域 */
/*
 * 握手连续失败到这个次数就自动跳过解密（原样透传）。
 * 阈值取 2：第一次可能只是偶发（连接被掐、客户端重试），第二次还失败基本就是
 * 「客户端不认我们的证书 / 只接受 h2」这类重试也没用的情况，继续解密只会让 App 一直连不上。
 */
const TLS_AUTO_SKIP_AFTER = 2;
/**
 * 哪些失败原因值得自动跳过：这四类都是「再怎么重试也解不开」的
 * —— 不认证书、只接受 h2、握手完了没请求（客户端直接断开）、端口不是 HTTP。
 * reset 不在此列：可能只是网络抖了一下，固化下来会白白丢掉明文。
 */
const AUTO_SKIP_REASONS = new Set(['untrusted', 'alpn', 'no-request', 'non-http']);
/**
 * 「空闲连接超时」（客户端连上不发 ClientHello）单独一档：
 * Apple 系统 App 的预连接会大量刷出这种记录，本身不是解密失败，所以门槛更高（3 次），
 * 而且**只有这个域名从未解密成功过**才会自动跳过 —— 不然偶尔一次空闲超时就把一个
 * 本来能看到明文的域名永久关掉了。
 */
const TLS_IDLE_SKIP_AFTER = 3;
/**
 * 握手失败计数的时间窗口：只统计「最近这段时间内」的连续失败。
 * 原来是终身累计，跨天 / 换网络 / VPN 切换留下的偶发失败会一直累加，
 * 攒够 2 次就把域名写死 —— 一次网络抖动就能固化一批（v1.7.1 修）。
 */
const TLS_FAIL_WINDOW_MS = 5 * 60 * 1000;
/**
 * 批量熔断：短时间内大量不同域名同时被自动跳过，几乎一定是环境异常
 * （系统代理瞬断 / 根证书状态变化 / VPN 切换），不是这些域名各自解不开。
 * 超过上限就进入冷却，期间只做会话级跳过、不再落盘固化。
 */
const AUTO_SKIP_BURST_WINDOW_MS = 30 * 1000;
const AUTO_SKIP_BURST_MAX = 5;
const AUTO_SKIP_COOLDOWN_MS = 5 * 60 * 1000;

/**
 * 解密范围（默认「只解密你指定的」）。
 *
 * 默认全解的老做法有个致命副作用：Apple 系统 App、银行 App、游戏客户端普遍做证书固定，
 * 被 MITM 之后必然连不上（表现为「一开抓包，某些 App 就废了」）。而大部分时候用户只想
 * 看自己那几个接口。所以默认改成白名单：只有命中域名 / 应用才解密，其余原样隧道。
 *
 * scope.domains 支持 example.com / *.example.com；scope.apps 按应用名或进程名做包含匹配。
 */
const MITM_SCOPE_DEFAULT = { mode: 'list', domains: [], apps: [] };

function mitmScopeOf(cfg) {
  const raw = (cfg && cfg.mitmScope) || {};
  const mode = raw.mode === 'all' ? 'all' : 'list';
  const norm = (arr) =>
    (Array.isArray(arr) ? arr : [])
      .map((x) => String(x || '').trim().toLowerCase())
      .filter(Boolean)
      .slice(0, 200);
  return { mode, domains: norm(raw.domains), apps: norm(raw.apps) };
}

/** 这条连接要不要解密：mode=all 全解；mode=list 只解命中域名或应用的 */
function matchesMitmScope(host, appName, scope) {
  const s = scope || MITM_SCOPE_DEFAULT;
  if (s.mode === 'all') return true;
  const h = String(host || '').toLowerCase();
  if (h && passthroughMatches(h, s.domains || [])) return true;
  const a = String(appName || '').toLowerCase();
  if (a) {
    const process = a;
    if ((s.apps || []).some((p) => process.includes(p))) return true;
  }
  return false;
}

/** 判定要不要因为空闲超时跳过解密：连续 3 次且该域名没有成功记录 */
function shouldSkipIdle(rec, hasOk) {
  return Boolean(rec && rec.reason === 'idle' && (rec.count || 0) >= TLS_IDLE_SKIP_AFTER && !hasOk);
}

function passthroughMatches(host, rules) {
  const h = String(host || '').toLowerCase();
  if (!h) return false;
  return (rules || []).some((p) => {
    const rule = String(p || '').trim().toLowerCase().replace(/^\*?\./, '');
    return !!rule && (h === rule || h.endsWith('.' + rule));
  });
}

/** 归一化一条规则：去掉协议 / 路径 / 端口 / *. 前缀，用作去重键和元数据键 */
function normalizePassthroughRule(value) {
  return String(value || '')
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/\/.*$/, '')
    .replace(/:\d+$/, '')
    .replace(/^\*?\./, '')
    .trim();
}

/**
 * 把底层 TLS 报错翻译成人能看懂的原因码。
 * 握手失败只有「证书不被信任」一种说法太糊，实测还有「客户端只接受 h2、
 * 代理只提供 http/1.1」这种协议不匹配，以及端口跑的根本不是 HTTP。
 */
function classifyTlsFailure(err, info = {}) {
  const msg = String((err && err.message) || err || '').toLowerCase();
  if (/tls 握手失败/.test(msg)) return 'no-request'; // 握手没完成、一个请求都没发出来
  if (/no application protocol|tls_handle_alpn|alert number 120|alpn/.test(msg)) return 'alpn';
  if (/certificate|unknown ca|self.signed|cert verify|unable to verify/.test(msg)) return 'untrusted';
  // 客户端连上后一直不说话（没发 ClientHello）→ Node 的 ERR_TLS_HANDSHAKE_TIMEOUT。
  // Apple 系 App 的「预连接 / 探测」很常见，本质不是解密失败，不能算进自动跳过的分母。
  if (/tls handshake timeout|handshake timeout/.test(msg)) return 'idle';
  if (/econnreset|connection reset|socket hang up|client network socket disconnected|epipe|broken pipe/.test(msg)) return 'reset';
  if (/wrong version number|unknown protocol|first record|http request|parse/.test(msg)) return 'non-http';
  return 'other';
}

function decompress(buf, encoding) {
  const enc = String(encoding || '').toLowerCase();
  if (!enc || !buf || !buf.length) return buf;
  try {
    if (enc.includes('br')) return zlib.brotliDecompressSync(buf);
    if (enc.includes('gzip')) return zlib.gunzipSync(buf);
    if (enc.includes('deflate')) return zlib.inflateSync(buf);
    if (enc.includes('zstd') && zlib.zstdDecompressSync) return zlib.zstdDecompressSync(buf);
  } catch (_) {
    /* 压缩格式不标准就按原始字节处理 */
  }
  return buf;
}

class BodyCapture {
  constructor(contentType, contentEncoding, limit = MAX_BODY_CAPTURE) {
    this.chunks = [];
    this.size = 0;
    this.kept = 0;
    this.limit = limit;
    this.contentType = contentType;
    this.contentEncoding = contentEncoding;
    this.truncated = false;
  }

  push(chunk) {
    this.size += chunk.length;
    if (this.kept >= this.limit) {
      this.truncated = true;
      return;
    }
    const room = this.limit - this.kept;
    const slice = chunk.length > room ? chunk.subarray(0, room) : chunk;
    this.chunks.push(Buffer.from(slice));
    this.kept += slice.length;
    if (slice.length < chunk.length) this.truncated = true;
  }

  /** 返回 { text, base64, size, truncated } —— 文本类给 text，二进制给 base64 摘要 */
  digest() {
    const raw = Buffer.concat(this.chunks);
    const decoded = decompress(raw, this.contentEncoding);
    const textual = isTextual(this.contentType);
    return {
      size: this.size,
      truncated: this.truncated,
      text: textual ? decoded.toString('utf8') : null,
      base64: textual || !decoded.length ? null : decoded.toString('base64'),
      decodedSize: decoded.length,
    };
  }
}

/**
 * 同一规则在多帧上重复命中时只留一条（带 count），给列表角标与详情用。
 * 不去重的话，一个 200 帧的连接会把同一条规则记 200 遍。
 */
function dedupeHits(hits) {
  const out = [];
  const seen = new Map();
  for (const h of hits) {
    const key = `${h.name || ''}|${h.phase}|${h.error || ''}`;
    const hit = seen.get(key);
    if (hit) {
      hit.count = (hit.count || 1) + 1;
      continue;
    }
    const copy = { ...h, count: 1 };
    seen.set(key, copy);
    out.push(copy);
  }
  return out.slice(0, 20);
}

class ProxyServer extends EventEmitter {
  constructor({ port = 9090, host = '0.0.0.0', ca, store, rules, config = {}, processMap, breakpoints, hostmap } = {}) {
    super();
    this.port = port;
    this.host = host;
    this.ca = ca;
    this.store = store;
    this.rules = rules;
    // 断点：命中规则时把连接停下来等人操作，不传就是没有断点功能
    this.breakpoints = breakpoints || null;
    // 域名映射：配置一次就一直生效，不用人守着
    this.hostmap = hostmap || null;
    // 本机流量可以按「源端口 → 进程」拿到真实应用名；远程设备拿不到，走 UA。
    this.processMap = processMap || new ProcessMap();
    // 注意：必须复用传入的 config 引用（控制台改设置时是直接改这个对象），
    // 以前用 {...config} 新建对象，导致 UI 切换抓包 / 改透传域名对代理无效。
    const cfg = config || {};
    if (cfg.capture === undefined) cfg.capture = true;
    if (cfg.mockEnabled === undefined) cfg.mockEnabled = true;
    if (!Array.isArray(cfg.passthrough)) cfg.passthrough = [];
    if (!cfg.passthroughMeta || typeof cfg.passthroughMeta !== 'object') cfg.passthroughMeta = {};
    if (!Array.isArray(cfg.mitmPorts)) cfg.mitmPorts = [443];
    if (cfg.h2Enabled === undefined) cfg.h2Enabled = true;
    cfg.networkSim = normalizeNetworkSim(cfg.networkSim);
    this.config = cfg;
    this.connections = new Set();
    this.stats = { total: 0, mocked: 0, errors: 0, bytes: 0, tunneled: 0, tlsFailed: 0, safeTunneled: 0, simulated: 0 };
    /**
     * 解密成功过的域名（host → 时间）。空闲超时要不要自动跳过靠它兜住误判。
     * v1.7.1：从落盘配置恢复。原来只在内存里，每次重启都失忆，于是「曾经能正常
     * 看到明文」的域名被当成生面孔，几次偶发握手超时就被永久写进白名单 ——
     * 这正是「请求凭空消失、且重启后复发」的根因。
     */
    this._okHosts = new Map();
    const savedOk = cfg.okHosts && typeof cfg.okHosts === 'object' ? cfg.okHosts : {};
    for (const [h, t] of Object.entries(savedOk)) {
      const host = String(h).toLowerCase();
      const ts = Number(t) || 0;
      if (host && ts > 0) this._okHosts.set(host, ts);
    }
    /** 会话级跳过：不确定信号（idle）或批量熔断时只在这次运行内生效，重启自动恢复，绝不落盘 */
    this._sessionSkip = new Set();
    /** 批量熔断：短时大量域名被自动跳过说明是环境异常，进入冷却 */
    this._autoSkipBurst = { start: 0, count: 0, cooldownUntil: 0 };
    // 握手失败的域名：客户端不认我们的证书（证书固定 / App 自带校验），提示用户加白名单
    this.tlsFailures = new Map();
    // 每条跳过解密规则实际拦下多少 CONNECT，管理列表里用来证明「规则真的生效了」
    this.passthroughHits = new Map();
    // CONNECT 阶段拿不到 UA，靠历史 flow 把 host / IP 关联到应用名，规则才能命中手机 / 模拟器
    this.appHints = { byHost: new Map(), byIp: new Map() };
    // 正在进行的 WebSocket 会话：帧在内存里滚，关闭时才写进 flow
    this.wsSessions = new Map();
    // 条件告警：规则存在 config.alerts 里，冷却 / 静音 / 限速状态在引擎里
    this.alerts = new Alerts(cfg);
    // 脚本规则：沙箱里跑用户代码，只有同步的两个钩子
    this.scripts = new ScriptEngine(cfg);
    // 反向代理：抓打向本机服务的请求（webhook / 回调），默认不启用
    this.reverse = { server: null, port: 0, error: '', cfg: null };
  }

  start() {
    return new Promise((resolve, reject) => {
      this.server = http.createServer((req, res) => this._handle(req, res));
      this.server.on('connect', (req, socket, head) => this._handleConnect(req, socket, head));
      this.server.on('upgrade', (req, socket, head) => this._handleUpgrade(req, socket, head));
      // MITM 解密服务器：h2 / http1.1 统一在这里握手，见 _createMitmServer
      this.mitmServer = this._createMitmServer();
      this.server.on('connection', (socket) => {
        this.connections.add(socket);
        // 连接一建立就登记源端口：lsof 快照是异步的，等请求进来再查可能已经错过短连接
        const port = Number(socket.remotePort || (socket._parent && socket._parent.remotePort) || 0);
        const ip = socket.remoteAddress || (socket._parent && socket._parent.remoteAddress);
        if (port && this.config.processMap !== false) this.processMap.observe(port, ip);
        socket.on('close', () => this.connections.delete(socket));
        socket.on('error', () => {});
      });
      this.server.on('clientError', (err, socket) => {
        try {
          socket.end('HTTP/1.1 400 Bad Request\r\n\r\n');
        } catch (_) {
          /* noop */
        }
      });
      // 保活：默认 5s 太短，App 复用连接时容易撞上刚被关掉的 socket，表现为"偶发连不上"
      this.server.keepAliveTimeout = 65000;
      this.server.headersTimeout = 70000;
      this.server.requestTimeout = 0;
      this.server.on('error', reject);
      this.server.listen(this.port, this.host, () => {
        this.port = this.server.address().port;
        // 反代端口是独立的：这里失败不该拦住主代理启动，错误记下来给界面看
        this._syncReverse().finally(() => resolve(this.port));
      });
    });
  }

  stop() {
    for (const socket of this.connections) {
      try {
        socket.destroy();
      } catch (_) {
        /* noop */
      }
    }
    this.connections.clear();
    this.processMap.stop();
    for (const s of [this.mitmServer, this.h2Server]) {
      try {
        if (s) s.close();
      } catch (_) {
        /* noop */
      }
    }
    return new Promise((resolve) => (this.server ? this.server.close(resolve) : resolve()));
  }

  /**
   * MITM 解密服务器：一个 http2.createSecureServer 同时服务两种协议。
   *  - 客户端只提 h2（Apple 认证端点、部分 CDN）不再因 ALPN 不匹配握手失败；
   *  - http/1.1 走 allowHTTP1 回退，WebSocket upgrade 事件原样保留；
   *  - SNICallback 以 CONNECT 的域名动态签证书。
   * 该服务器无条件广播 h2（Node 行为如此），所以 h2Enabled=false 时 CONNECT
   * 分支直接走 _handshakeHttp1 的手动 TLSSocket 回退，不经过这里。
   */
  /* ------------------------------ 反向代理 ------------------------------ */

  /** 让监听状态跟上配置：按需启停，端口没变就不重建 */
  async _syncReverse() {
    const cfg = reverseCfg.normalize(this.config.reverseProxy);
    this.config.reverseProxy = cfg;
    // 端口没变时不会重建监听，但上游可能变了：把最新配置挂在 reverse 上，
    // handler 每次请求都读它（否则改上游要重启才生效，静默失败最难查）
    this.reverse.cfg = cfg;
    const wanted = cfg.enabled && cfg.ready;
    if (!wanted) {
      this.stopReverse();
      return this.reverseStatus();
    }
    if (this.reverse.server && this.reverse.port === cfg.port) return this.reverseStatus();
    this.stopReverse();
    return new Promise((resolve) => {
      const server = http.createServer((req, res) => {
        // 记一笔来源：详情里标「反向代理」，排查时能分清是客户端推的还是我们抓的
        req.__reverse = true;
        const cur = this.reverse.cfg || cfg;
        const base = reverseCfg.originOf(cur);
        // 改成绝对地址，_handle 会按绝对 URL 直接解析目标，不用另开一套转发
        req.url = base + (req.url.startsWith('/') ? req.url : '/' + req.url);
        try {
          req.headers.host = new URL(cur.target).host;
        } catch (_) {
          /* 目标不合法时上面 ready 已经是 false，走不到这里 */
        }
        this._handle(req, res);
      });
      server.on('upgrade', (req, socket, head) => {
        req.__reverse = true;
        const cur = this.reverse.cfg || cfg;
        const base = reverseCfg.originOf(cur);
        req.url = base + (req.url.startsWith('/') ? req.url : '/' + req.url);
        this._handleUpgrade(req, socket, head);
      });
      server.on('clientError', (err, socket) => {
        try {
          socket.end('HTTP/1.1 400 Bad Request\r\n\r\n');
        } catch (_) {
          /* noop */
        }
      });
      server.on('error', (err) => {
        this.reverse.server = null;
        this.reverse.port = 0;
        this.reverse.cfg = cfg;
        this.reverse.error =
          err && err.code === 'EADDRINUSE' ? `端口 ${cfg.port} 已被占用` : `监听失败：${(err && err.message) || ''}`;
        this.emit('reverse', this.reverseStatus());
        resolve(this.reverseStatus());
      });
      server.listen(cfg.port, this.host, () => {
        this.reverse = { server, port: server.address().port, error: '', cfg };
        this.emit('reverse', this.reverseStatus());
        resolve(this.reverseStatus());
      });
    });
  }

  stopReverse() {
    if (this.reverse.server) {
      try {
        this.reverse.server.close();
      } catch (_) {
        /* noop */
      }
    }
    this.reverse = { server: null, port: 0, error: '', cfg: this.reverse.cfg };
    return this.reverseStatus();
  }

  /** 配置变了（界面点保存）时调用 */
  async setReverseProxy(cfg) {
    this.config.reverseProxy = reverseCfg.normalize(cfg);
    return this._syncReverse();
  }

  reverseStatus() {
    const cfg = reverseCfg.normalize(this.config.reverseProxy);
    return {
      ...cfg,
      running: Boolean(this.reverse.server),
      port: this.reverse.server ? this.reverse.port : cfg.port,
      error: this.reverse.error || '',
      url: this.reverse.server ? `http://${this._hostForDisplay(null)}:${this.reverse.port}` : '',
    };
  }

  _createMitmServer() {
    const server = http2.createSecureServer({
      allowHTTP1: true,
      // 客户端在握手完成前断开时，Node 不会把 EOF 当 TLS 错误报（静默等待），
      // 只能靠握手超时兜底生成 tlsClientError → 诊断行；真实握手 <1s，8s 足够宽
      handshakeTimeout: 8000,
      // 以客户端给的 SNI 动态签证书：CONNECT 到 IP、SNI 是域名时也能对上
      SNICallback: (servername, cb) => {
        try {
          cb(null, this.ca.getSecureContext(servername));
        } catch (err) {
          cb(err);
        }
      },
    });
    // h2 流量：剥掉伪首部后走与 HTTP/1.1 相同的主链路
    server.on('stream', (stream, headers) => {
      try {
        this._handleH2Stream(stream, headers);
      } catch (_) {
        try {
          stream.close(http2.constants.NGHTTP2_INTERNAL_ERROR);
        } catch (__) {
          /* noop */
        }
      }
    });
    // allowHTTP1 的 HTTP/1.1 回退走这里。注意 h2 流量也会触发兼容层 request 事件，
    // 用 req.stream 识别后跳过（stream 处理器已经接管），否则同一条流会被两边响应。
    server.on('request', (req, res) => {
      if (req.stream) return;
      try {
        this._handle(req, res);
      } catch (_) {
        try {
          res.destroy();
        } catch (__) {
          /* noop */
        }
      }
    });
    // WebSocket over MITM：h1 回退路径的 upgrade 原样交给既有处理器
    server.on('upgrade', (req, socket, head) => {
      try {
        this._handleUpgrade(req, socket, head);
      } catch (_) {
        try {
          socket.destroy();
        } catch (__) {
          /* noop */
        }
      }
    });
    server.on('secureConnection', (tlsSocket) => this._noteMitmSecure(tlsSocket));
    server.on('tlsClientError', (err, socket) => this._noteMitmTlsError(err, socket));
    // 不监听就没有默认错误处理：静默收口，握手失败仍走 TLS 诊断链路
    server.on('sessionError', () => {});
    server.on('streamError', () => {});
    server.on('error', () => {});
    return server;
  }

  /** h2 开关只影响新握手：CONNECT 分支按它选择握手方式，无需重建实例 */
  setH2Enabled(enabled) {
    this.config.h2Enabled = enabled !== false;
  }

  // ---------------------------------------------------------------- CONNECT

  /**
   * 是否解密这条 CONNECT。抽成方法便于自检覆盖各种分支。
   *
   * 关键的安全模式：本机根证书没被信任、且系统代理是本工具接管的，
   * 此时若照常给本机 HTTPS 签自签证书，Chrome 会直接报「您的连接不是私密连接」，
   * 连带把所有网站搞坏。所以这种组合下让本机 HTTPS 原样透传 —— 上网不受影响，
   * 只是暂时看不到 HTTPS 明文；装好根证书后自动恢复解密。
   *
   * 只限制「本机 + 系统代理接管」：手机流量不受影响，显式 --proxy 的自检/开发流量也不受影响。
   */
  _shouldDecrypt(host, port, clientIp, appName) {
    // 会话级跳过（不确定信号触发）：只在内存里，app 重启自动恢复，不会被固化成永久规则
    const lh = String(host || '').toLowerCase();
    if (this._sessionSkip && this._sessionSkip.has(lh)) {
      return { decrypt: false, reason: 'passthrough', rule: lh, session: true };
    }
    const matched = (this.config.passthrough || []).find((p) => passthroughMatches(host, [p]));
    if (matched) {
      // 兜底：白名单也可能来自启动配置 / 落盘文件，没经过 /api/config PUT。
      // 这里顺手清掉该域名遗留的握手失败诊断，避免「已加白名单还挂在列表顶部」。
      // 例外：自动跳过的域名要留着那一行当标记（用户靠它知道「这里看不到明文，原因是什么」）。
      const meta = (this.config.passthroughMeta || {})[matched];
      if (!(meta && meta.auto)) this.clearTlsFailures(host);
      return { decrypt: false, reason: 'passthrough', rule: matched };
    }

    // 解密范围：默认只解密用户指定的域名 / 应用，其余原样隧道
    const scope = mitmScopeOf(this.config);
    if (!matchesMitmScope(host, appName, scope)) {
      return { decrypt: false, reason: 'scope' };
    }

    // 只有 443（或显式配置的端口）才尝试解密，其余端口原样透传。
    // 否则 MQTT / IMAP / 私有二进制 TLS 协议都会被我们"HTTP 化"，App 直接连不上。
    const mitmPorts = this.config.mitmPorts || [443];
    if (!(port === 443 || mitmPorts.includes(port))) return { decrypt: false, reason: 'port' };

    if (
      this.config.caTrusted === false &&
      this.config.localProxyOurs === true &&
      ProcessMap.isLocalAddress(clientIp)
    ) {
      return { decrypt: false, reason: 'untrusted-ca' };
    }
    return { decrypt: true, reason: 'mitm' };
  }

  // ------------------------------------------------------------ 网络模拟

  /** CONNECT 只有 host + 源端口，UA 还拿不到：本机查进程，远程用历史 flow 学到的 host / IP 关联 */
  _simFact(req, host, socket) {
    const meta = this._appMeta(req);
    const ip = meta.clientIp || clientIpOf(req) || (socket && socket.remoteAddress) || '';
    let app = String(meta.app || '');
    const unknown = !app || /未知|未识别|unknown/i.test(app);
    if (unknown && host) app = this.appHints.byHost.get(String(host).toLowerCase()) || app;
    if (unknown && ip) app = this.appHints.byIp.get(String(ip).toLowerCase()) || app;
    const fact = { app, host, ip, deviceLabel: meta.deviceLabel || '' };
    // 记下这条连接属于谁。改网络模拟规则时，已经建好的 keep-alive / CONNECT 隧道
    // 不会再走一遍匹配，只能靠这份 fact 找出该断哪些连接（见 applyNetworkSim）。
    const s = (req && req.socket) || socket;
    if (s) s.__simFact = fact;
    return fact;
  }

  /**
   * 配置变更立刻作用于存量连接。
   *
   * 只靠请求进来时判定会有个大窟窿：App 开着长连接（keep-alive / CONNECT 隧道 /
   * 长轮询），用户中途打开断网，隧道里的数据照样来回，看上去就像「开关没用」。
   * 这里把「新旧规则解析结果不同」的连接直接断开，逼客户端重连，重连后自然按新规则走。
   * 没有 fact 的连接（刚 accept、还没发请求）不动，避免误伤监听中的新连接。
   */
  applyNetworkSim(prev, next) {
    const sig = (s) =>
      s ? `${s.mode}|${s.rule.match}|${s.latencyMs}|${s.kbps}|${s.timeoutMs}` : '';
    let killed = 0;
    // MITM 连接会同时登记底层 TCP socket 和 TLSSocket，按底层连接去重，别把一条算成两条
    const seen = new Set();
    for (const socket of this.connections) {
      const base = socket.__reqliteClientSocket || socket;
      if (seen.has(base)) continue;
      seen.add(base);
      const fact = socket.__simFact || base.__simFact;
      if (!fact || socket.destroyed) continue;
      if (sig(resolveNetworkSim(prev, fact)) === sig(resolveNetworkSim(next, fact))) continue;
      try {
        socket.destroy();
        killed += 1;
      } catch (_) {
        /* 已经关了就算了 */
      }
    }
    return killed;
  }

  _simConnectRecord(req, host, port, sim) {
    if (this.config.capture === false) return;
    const text =
      sim.mode === 'offline'
        ? 'iReq 断网模拟：连接已重置'
        : `iReq 超时模拟：挂起 ${sim.timeoutMs}ms 后断开`;
    try {
      this._record({
        method: 'CONNECT',
        url: `https://${host}${port === 443 ? '' : ':' + port}/`,
        scheme: 'https',
        host,
        path: '/',
        status: 0,
        duration: sim.mode === 'timeout' ? sim.timeoutMs : 0,
        reqHeaders: { ...(req.headers || {}) },
        resHeaders: {},
        reqBody: '',
        resBody: '',
        ...this._appMeta(req),
        route: 'CONNECT /',
        error: text,
        simMode: sim.mode,
        simRule: sim.rule.match,
      });
    } catch (_) {
      /* 记录失败绝不能影响模拟本身 */
    }
  }

  /** 断网 = 立刻重置连接（贴近真实断网）；超时 = 不回 200，挂到时限再断 */
  _simBlockConnect(req, socket, host, port, sim) {
    this.stats.simulated += 1;
    this._simConnectRecord(req, host, port, sim);
    if (sim.mode === 'offline') {
      try {
        socket.destroy();
      } catch (_) {
        /* noop */
      }
      return;
    }
    const timer = setTimeout(() => {
      try {
        socket.destroy();
      } catch (_) {
        /* noop */
      }
    }, sim.timeoutMs);
    socket.on('close', () => clearTimeout(timer));
  }

  _handleConnect(req, clientSocket, head) {
    const [host, port] = splitHostPort(req.url);
    clientSocket.on('error', () => {});

    // 用 https 打开代理端口（常见于浏览器自动把 http 升级成 https）：
    // 此时还没装证书，握手必然失败，给出明确中文提示而不是让浏览器报「证书错误」
    if (this._isSelfAddress(host, port)) {
      const msg =
        'iReq: 不要用 https 打开这个地址。\n\n' +
        '请改用 http:// 开头的地址下载证书，例如：\n' +
        `  http://${this._hostForDisplay()}:${this.port}/\n\n` +
        '如果浏览器自动跳到了 https，可以先把 Wi-Fi 代理关掉再打开上面的地址。\n';
      const body = Buffer.from(msg, 'utf8');
      clientSocket.end(
        'HTTP/1.1 403 Forbidden\r\n' +
          'Content-Type: text/plain; charset=utf-8\r\n' +
          `Content-Length: ${body.length}\r\n` +
          'Connection: close\r\n\r\n' +
          msg
      );
      return;
    }

    const sim = resolveNetworkSim(this.config.networkSim, this._simFact(req, host, clientSocket));
    // 断网 / 超时必须在 CONNECT 这一层拦掉：等 TLS 握手失败再拦，客户端看到的就变成证书错误了。
    // 弱网交给请求层做延迟 + 限速（透传隧道例外，见下面）。
    if (sim && sim.mode !== 'weak') {
      return this._simBlockConnect(req, clientSocket, host, port, sim);
    }

    const scopeCfg = mitmScopeOf(this.config);
    let appForScope = '';
    if (scopeCfg.mode === 'list' && scopeCfg.apps.length) {
      try {
        appForScope = this._appMeta(req).app || '';
      } catch (_) {
        /* 拿不到应用名就只按域名判定 */
      }
    }
    const decision = this._shouldDecrypt(host, port, clientSocket.remoteAddress, appForScope);
    if (!decision.decrypt) {
      if (decision.reason === 'untrusted-ca') {
        this.stats.safeTunneled += 1;
        // 透传也要留一条记录：否则用户会发现「代理明明开着，列表却一直是空的」，
        // 完全不知道流量其实经过了这里、只是没被解密。
        if (this.config.capture !== false) {
          try {
            this._record({
              method: 'CONNECT',
              url: `https://${host}${port === 443 ? '' : ':' + port}/`,
              scheme: 'https',
              host,
              path: '/',
              status: 0,
              duration: 0,
              reqHeaders: { ...(req.headers || {}) },
              resHeaders: {},
              reqBody: '',
              resBody: '',
              ...this._appMeta(req),
              route: 'CONNECT /',
              tunneled: true,
              note:
                '本机根证书未信任，为避免浏览器报「连接不是私密连接」，这条 HTTPS 已原样透传，看不到明文。' +
                '到「设置 › 本机抓包」把根证书设为始终信任，再点「重新检测」即可恢复解密。',
            });
          } catch (_) {
            /* 记录失败绝不能影响转发 */
          }
        }
      }
      this.stats.tunneled += 1;
      // 只有「用户加了跳过解密规则」才算命中：安全模式 / 非 443 端口 / 范围外的自动透传不计
      if (decision.reason === 'passthrough') this.notePassthroughHit(host, decision.rule);
      // 范围外的连接也留一行（标 tunneled + note），用户才知道这条经过了代理只是没解密，
      // 详情里能一键把这个域名 / 应用加进解密范围
      if (decision.reason === 'scope' && this.config.capture !== false) {
        try {
          this._record({
            method: 'CONNECT',
            url: `https://${host}${port === 443 ? '' : ':' + port}/`,
            scheme: 'https',
            host,
            path: '/',
            status: 0,
            duration: 0,
            reqHeaders: { ...(req.headers || {}) },
            resHeaders: {},
            reqBody: '',
            resBody: '',
            ...this._appMeta(req),
            route: 'CONNECT /',
            tunneled: true,
            outOfScope: true,
            note: '不在解密范围内，已原样隧道。详情里可以「解密这个域名 / 应用」后再看明文。',
          });
        } catch (_) {
          /* 记录失败不影响转发 */
        }
      }
      const establish = () => {
        const upstream = net.connect(port, host, () => {
          clientSocket.write('HTTP/1.1 200 Connection Established\r\n\r\n');
          if (head && head.length) upstream.write(head);
          if (sim && sim.mode === 'weak') {
            // 透传隧道看不到明文请求，只能在字节层做延迟 + 限速
            this.stats.simulated += 1;
            const down = throttleTransform(sim.kbps);
            const up = throttleTransform(sim.kbps);
            upstream.pipe(down).pipe(clientSocket);
            clientSocket.pipe(up).pipe(upstream);
            clientSocket.on('close', () => {
              down.destroy();
              up.destroy();
            });
          } else {
            upstream.pipe(clientSocket);
            clientSocket.pipe(upstream);
          }
        });
        upstream.on('error', () => clientSocket.destroy());
        clientSocket.on('close', () => upstream.destroy());
      };
      if (sim && sim.mode === 'weak' && sim.latencyMs > 0) {
        const timer = setTimeout(establish, sim.latencyMs);
        clientSocket.on('close', () => clearTimeout(timer));
      } else establish();
      return;
    }

    clientSocket.write('HTTP/1.1 200 Connection Established\r\n\r\n');
    if (head && head.length) clientSocket.unshift(head);
    clientSocket.__mitmHost = host;
    clientSocket.__mitmPort = port;

    // h2 开关关闭：走旧的纯 HTTP/1.1 握手（ALPN 只给 http/1.1，行为与历史版本一致）。
    // createSecureServer 会无条件广播 h2、且 ALPNCallback 在不同 Node 版本下形参不一致，
    // 所以回退模式保留手动 TLSSocket 的确定性实现。
    if (this.config.h2Enabled === false) return this._handshakeHttp1(clientSocket, host, port);

    // TLS 交给 mitmServer（http2.createSecureServer）接管：
    // SNICallback 动态签证书，ALPN 协商 h2 / http1.1，握手事件统一在 _createMitmServer 里挂。
    // CONNECT 阶段的元数据挂在原始 socket 上，握手完成后 _noteMitmSecure 搬到 TLSSocket。
    // 注意：客户端在握手完成前就断开（预连接失败、端口探测）时，Node 不会把
    // TLS 层的 EOF 当错误报，只能等 handshakeTimeout 兜底（见 _createMitmServer）。
    this.mitmServer.emit('connection', clientSocket);
  }

  /** h2 关闭时的回退握手：手动 TLSSocket + ALPN ['http/1.1']，与 v1.3.6 行为一致 */
  _handshakeHttp1(clientSocket, host, port) {
    let ctx;
    try {
      ctx = this.ca.getSecureContext(host);
    } catch (err) {
      clientSocket.destroy();
      return;
    }
    let secure = false;
    const tlsSocket = new tls.TLSSocket(clientSocket, {
      isServer: true,
      secureContext: ctx,
      SNICallback: (servername, cb) => {
        try {
          tlsSocket.__sni = servername;
          cb(null, this.ca.getSecureContext(servername));
        } catch (err) {
          cb(err);
        }
      },
      ALPNProtocols: ['http/1.1'],
    });
    tlsSocket.__mitmHost = host;
    tlsSocket.__mitmPort = port;
    tlsSocket.__reqliteClientSocket = clientSocket;
    tlsSocket.__reqliteClientPort = clientSocket.remotePort;
    tlsSocket.__reqliteClientIp = clientSocket.remoteAddress;
    const failureInfo = () => ({
      sni: tlsSocket.__sni || '',
      alpn: tlsSocket.alpnProtocol || false,
      established: secure,
    });
    tlsSocket.once('secure', () => {
      secure = true;
      // 后端删了也要通知前端：否则控制台要刷新页面才会消掉那条诊断行
      this.clearTlsFailures(host);
    });
    tlsSocket.once('close', () => {
      // 一次请求都没发出来（_handle 会打 __used）就断开：客户端不认证书、或协议不是 HTTP
      if (tlsSocket.__used) return;
      let established = tlsSocket._secureEstablished === true;
      if (!established) {
        try {
          established = !!tlsSocket.getCipher();
        } catch (_) {
          /* 没协商出来 */
        }
      }
      if (!established && !tlsSocket.__tlsFailureNoted) {
        tlsSocket.__tlsFailureNoted = true;
        this._noteTlsFailure(host, port, new Error('TLS 握手失败（客户端可能不信任证书，或不是 HTTP 协议）'), failureInfo());
      }
    });
    tlsSocket.on('error', (err) => {
      if (!secure && !tlsSocket.__tlsFailureNoted) {
        tlsSocket.__tlsFailureNoted = true;
        this._noteTlsFailure(host, port, err, failureInfo());
      }
      try {
        clientSocket.destroy();
      } catch (_) {
        /* noop */
      }
    });
    // 构造后立即交给 http1 server 驱动读取（v1.3.6 语义）：客户端握手后立刻断开时，
    // close 赶在握手真正落地之前，才能按「no-request」记进诊断
    this.server.emit('connection', tlsSocket);
  }

  /** MITM TLS 握手完成：把 CONNECT 元数据搬到 TLSSocket，并登记成功 / 失败诊断 */
  _noteMitmSecure(tlsSocket) {
    const base = tlsSocket._parent || {};
    const host = base.__mitmHost || '';
    const port = Number(base.__mitmPort) || 443;
    // 保留原始 TCP socket 的地址/端口：进程识别只认这一层，TLSSocket 上取不到
    tlsSocket.__reqliteClientSocket = base;
    tlsSocket.__reqliteClientPort = base.remotePort;
    tlsSocket.__reqliteClientIp = base.remoteAddress;
    tlsSocket.__mitmHost = host;
    tlsSocket.__mitmPort = port;
    tlsSocket.__sni = tlsSocket.servername || '';
    tlsSocket.__simFact = base.__simFact;
    base.__tlsEstablished = true; // 握手完成了：TCP 层的提前断开不再算失败
    // 后端删了也要通知前端：否则控制台要刷新页面才会消掉那条诊断行
    this.clearTlsFailures(host);
    tlsSocket.once('close', () => {
      // 一次请求都没成功发出来（_handle 会打 __used）就断开，通常是"App 连不上"：
      // 客户端不认证书、或协议不是 HTTP。握手成功但没发请求多半是预连接，不算失败。
      if (tlsSocket.__used) return;
      let established = tlsSocket._secureEstablished === true;
      if (!established) {
        try {
          established = !!tlsSocket.getCipher();
        } catch (_) {
          /* 没协商出来 */
        }
      }
      if (!established && !tlsSocket.__tlsFailureNoted) {
        tlsSocket.__tlsFailureNoted = true;
        this._noteTlsFailure(
          host,
          port,
          new Error('TLS 握手失败（客户端可能不信任证书，或不是 HTTP 协议）'),
          { sni: tlsSocket.__sni || '', alpn: tlsSocket.alpnProtocol || false, established: false }
        );
      }
    });
  }

  /** MITM TLS 握手失败（tlsClientError）：证书被拒 / alert / ECONNRESET 都在这 */
  _noteMitmTlsError(err, socket) {
    // 第二个参数在不同 Node 版本可能是 TLSSocket 或原始 socket，往 __mitmHost 上归位
    const s = [socket, socket && socket._parent, err && err.socket, err && err.socket && err.socket._parent].find(
      (x) => x && x.__mitmHost
    );
    if (!s || s.__tlsFailureNoted) return;
    s.__tlsFailureNoted = true;
    this._noteTlsFailure(s.__mitmHost, Number(s.__mitmPort) || 443, err, {
      sni: (socket && socket.servername) || '',
      alpn: false,
      established: false,
    });
    try {
      s.destroy();
    } catch (_) {
      /* noop */
    }
  }

  /** HTTP/2 解密流：剥掉伪首部后走与 HTTP/1.1 相同的主链路（转发 / Mock / 模拟 / 记录） */
  _handleH2Stream(stream, headers) {
    const socket = stream.session && stream.session.socket;
    if (!socket || stream.destroyed) return;
    const req = new H2ReqShim(stream, headers);
    const res = new H2ResShim(stream);
    try {
      this._handle(req, res);
    } catch (_) {
      try {
        stream.close(http2.constants.NGHTTP2_INTERNAL_ERROR);
      } catch (__) {
        /* noop */
      }
    }
  }

  /**
   * 应用名优先级：本机真实进程 > 用户配的 UA 别名 > UA 推断。
   * 带 appSource，让控制台能说清「这个名字是查出来的还是猜出来的」。
   */
  _appMeta(req) {
    const ua = (req.headers || {})['user-agent'];
    const port = clientPortOf(req);
    const ip = clientIpOf(req);
    const enabled = this.config.processMap !== false && this.processMap.supported;
    const proc = enabled && ProcessMap.isLocalAddress(ip) ? this.processMap.lookup(port) : null;
    const alias = proc ? null : aliasOf(ua, this.config.uaAppMap);
    const platform = platformOf(ua);
    const meta = {
      clientIp: ip,
      deviceKey: deviceKeyOf(ip),
      deviceLabel: deviceLabelOf(ip, platform),
      platform,
      app: proc ? proc.name : alias || appOf(ua, this.config.uaAppMap),
      appSource: proc ? 'process' : alias ? 'alias' : 'ua',
      process: proc
        ? { pid: proc.pid, name: proc.name, command: proc.command, path: proc.path }
        : null,
    };
    if (port) meta.clientPort = port;
    return meta;
  }

  /**
   * 清掉某个域名（或某条跳过解密规则覆盖的所有子域）的握手失败诊断。
   * 只在真的删到记录时广播 tls-remove，避免高频 CONNECT 无谓刷 SSE。
   */
  clearTlsFailures(hostOrRule) {
    const rule = String(hostOrRule || '').trim().toLowerCase().replace(/^\*?\./, '');
    if (!rule) return 0;
    // 「重新尝试解密 / 删规则」时会话级跳过也要一起撤，否则白名单删了流量还是被跳过
    if (typeof this.clearSessionSkip === 'function') this.clearSessionSkip(rule);
    if (!this.tlsFailures.size) return 0;
    const hosts = [];
    for (const h of this.tlsFailures.keys()) {
      const lh = String(h).toLowerCase();
      if (lh === rule || lh.endsWith('.' + rule)) hosts.push(h);
    }
    for (const h of hosts) this.tlsFailures.delete(h);
    if (hosts.length) this.emit('tls-remove', { hosts });
    return hosts.length;
  }

  /** 撤掉某个域名（含子域）的会话级跳过：给「重新尝试解密」和删除规则用 */
  clearSessionSkip(hostOrRule) {
    const rule = String(hostOrRule || '').trim().toLowerCase().replace(/^\*?\./, '');
    // 自检里会用只挂了部分方法的 fake 对象调这里，集合可能没初始化
    if (!rule || !this._sessionSkip || typeof this._sessionSkip[Symbol.iterator] !== 'function') return 0;
    let n = 0;
    for (const s of this._sessionSkip) {
      if (s === rule || s.endsWith('.' + rule) || passthroughMatches(s, [rule])) {
        this._sessionSkip.delete(s);
        n += 1;
      }
    }
    return n;
  }

  /** 批量熔断：短时内大量域名被强信号打到阈值，视为环境异常，降级为会话级跳过 */
  _autoSkipBursting() {
    const b = this._autoSkipBurst;
    const now = Date.now();
    if (now - b.start > AUTO_SKIP_BURST_WINDOW_MS) {
      b.start = now;
      b.count = 0;
    }
    if (now < b.cooldownUntil) return true;
    b.count += 1;
    if (b.count > AUTO_SKIP_BURST_MAX) {
      b.cooldownUntil = now + AUTO_SKIP_COOLDOWN_MS;
      this.emit('passthrough-burst', {
        count: b.count,
        windowMs: AUTO_SKIP_BURST_WINDOW_MS,
        pausedUntil: b.cooldownUntil,
        cooldownMs: AUTO_SKIP_COOLDOWN_MS,
      });
      return true;
    }
    return false;
  }

  /** 会话级跳过：只加进内存集合并断掉存量连接，绝不写 config / 落盘 */
  _addSessionSkip(key, rec) {
    if (!this._sessionSkip.has(key)) {
      this._sessionSkip.add(key);
      try {
        this.applyPassthrough([], [key]);
      } catch (_) {
        /* 断连接失败不影响后续判定 */
      }
    }
    this.emit('passthrough-session', {
      host: key,
      reason: rec.reason || '',
      error: rec.error || '',
      count: rec.count || 1,
    });
  }

  /**
   * 自动把某个域名「跳过解密」。
   *
   * v1.7.1 分两档：
   *  · 不确定信号（idle = 连上却没等到 ClientHello）或批量熔断 → 只做会话级跳过，
   *    重启自动恢复。TLS handshake timeout 在 VPN / 连接池复用 / 预连接里很常见，
   *    根本不代表这个域名解不开；原来却把它永久写进白名单，是「请求凭空消失」的主因。
   *  · 确定信号（不认证书 / 只接受 h2 / 非 HTTP 等）→ 照旧落盘固化。
   * 无论哪一档，诊断记录都保留（带 skipped 标记），用户可点「重新尝试解密」恢复。
   */
  autoSkipDecrypt(host, rec) {
    const key = String(host || '').toLowerCase();
    if (!key) return false;
    if (passthroughMatches(key, this.config.passthrough || [])) return false;

    if (rec.reason === 'idle' || this._autoSkipBursting()) {
      this._addSessionSkip(key, rec);
      return true;
    }

    this.config.passthrough = [...(this.config.passthrough || []), key];
    this.config.passthroughMeta = {
      ...(this.config.passthroughMeta || {}),
      [key]: { auto: true, reason: rec.reason || '', at: Date.now(), error: rec.error || '' },
    };
    // 还在解密的存量连接也一并断掉，否则客户端会拿着旧隧道继续报错
    let killed = 0;
    try {
      killed = this.applyPassthrough([], [key]);
    } catch (_) {
      /* 断连接失败不影响后续判定 */
    }
    this.emit('passthrough-auto', {
      host: key,
      reason: rec.reason || '',
      error: rec.error || '',
      count: rec.count || 1,
      killed,
    });
    return true;
  }

  _noteTlsFailure(host, port, err, info = {}) {
    // 已加入跳过解密的域名不再解密，理论上不会再失败；但加白名单之前建立的
    // 旧 MITM 连接可能晚一点才报错，别让它把刚清掉的记录又顶回列表顶部。
    if (passthroughMatches(host, this.config.passthrough)) return;
    if (this._sessionSkip && this._sessionSkip.has(String(host || '').toLowerCase())) return;
    this.stats.tlsFailed += 1;
    const now = Date.now();
    const rec = this.tlsFailures.get(host) || { host, port, count: 0, error: '', lastAt: 0, windowStart: now };
    // 失败计数只在最近一个时间窗口内累计：跨天 / 换网络留下的偶发失败不该累加成「连续失败」
    if (!rec.windowStart || now - rec.windowStart > TLS_FAIL_WINDOW_MS) {
      rec.count = 0;
      rec.windowStart = now;
      rec.skipped = false;
    }
    rec.count += 1;
    rec.error = String((err && err.message) || err).slice(0, 160);
    rec.reason = classifyTlsFailure(err, info);
    rec.detail = {
      sni: String(info.sni || ''),
      alpn: info.alpn || false,
      established: Boolean(info.established),
    };
    rec.lastAt = now;
    this.tlsFailures.set(host, rec);
    // 实时推给控制台：握手失败直接出现在主列表，不必去设置页翻诊断区
    this.emit('tls-failure', { ...rec });

    // 连续失败到阈值 → 自动跳过解密；再推一次带 skipped 的记录，界面据此改标记。
    // 空闲超时只有「这个域名从未解密成功过」才走到这里（_okHosts 现在跨重启保留）；
    // 即便命中也只做会话级跳过（autoSkipDecrypt 按 reason 分流），不会永久固化。
    const wantSkip =
      (!rec.skipped && rec.count >= TLS_AUTO_SKIP_AFTER && AUTO_SKIP_REASONS.has(rec.reason)) ||
      (!rec.skipped && shouldSkipIdle(rec, this._okHosts.has(String(host).toLowerCase())));
    if (wantSkip) {
      if (this.autoSkipDecrypt(host, rec)) {
        rec.skipped = true;
        rec.skippedAt = now;
        this.tlsFailures.set(host, rec);
        this.emit('tls-failure', { ...rec });
      }
    }
  }

  /** 记一次「因为跳过解密规则而原样透传」的 CONNECT，管理列表里能看到规则是否真的生效 */
  notePassthroughHit(host, rule) {
    const key = String(host || '').toLowerCase();
    if (!key) return;
    if (this.passthroughHits.size > 500) this.passthroughHits.clear();
    const rec = this.passthroughHits.get(key) || { host: key, rule: '', count: 0, lastAt: 0 };
    rec.count += 1;
    rec.rule = String(rule || rec.rule || '');
    rec.lastAt = Date.now();
    this.passthroughHits.set(key, rec);
  }

  passthroughStats() {
    return [...this.passthroughHits.values()].sort((a, b) => b.count - a.count);
  }

  /**
   * 新加了一条跳过解密规则后，把「还在解密中的存量连接」断掉，逼 App 重连走裸隧道。
   * 只处理之前不在白名单、现在被覆盖的 MITM 连接；其它连接一律不碰。
   */
  applyPassthrough(prev, next) {
    const was = (h) => passthroughMatches(h, prev || []);
    const now = (h) => passthroughMatches(h, next || []);
    let killed = 0;
    const seen = new Set();
    for (const socket of this.connections) {
      const base = socket.__reqliteClientSocket || socket;
      if (seen.has(base)) continue;
      seen.add(base);
      const host = socket.__mitmHost || base.__mitmHost;
      if (!host || base.destroyed || was(host) || !now(host)) continue;
      try {
        base.destroy();
        killed += 1;
      } catch (_) {
        /* 已经关了就算了 */
      }
    }
    return killed;
  }

  /** 诊断信息：握手失败的域名，可直接拿来加进「跳过解密的域名」 */
  /**
   * 重启后把「已自动跳过解密」的域名重新挂成诊断行。
   * 白名单是落盘的，但诊断行原本只在内存里 —— 不重建的话用户重启后既看不到
   * 明文、列表里也没有任何提示，只能看到「请求凭空消失」。挂上之后详情里的
   * 「重新尝试解密」就能一键把规则删掉，不再是静默黑洞。
   */
  restoreAutoSkipDiagnostics() {
    const meta = this.config.passthroughMeta || {};
    let n = 0;
    for (const [key, m] of Object.entries(meta)) {
      const host = String(key).toLowerCase();
      if (!host || !m || !m.auto || this.tlsFailures.has(host)) continue;
      const at = Number(m.at || m.addedAt) || Date.now();
      this.tlsFailures.set(host, {
        host,
        port: 443,
        count: TLS_AUTO_SKIP_AFTER,
        error: String(m.error || ''),
        reason: String(m.reason || ''),
        skipped: true,
        skippedAt: at,
        lastAt: at,
        restored: true,
        detail: { sni: '', alpn: false, established: false },
      });
      n += 1;
    }
    return n;
  }

  diagnostics() {
    return {
      tlsFailures: [...this.tlsFailures.values()].sort((a, b) => b.count - a.count),
      tunneled: this.stats.tunneled,
      safeTunneled: this.stats.safeTunneled,
      safeMode: this.config.caTrusted === false && this.config.localProxyOurs === true,
      stats: this.stats,
    };
  }

  // -------------------------------------------------------------- WebSocket

  _handleUpgrade(req, socket, head) {
    const mitmHost = req.socket.__mitmHost;
    const mitmPort = req.socket.__mitmPort;
    let target;
    try {
      target = mitmHost
        ? new URL(`https://${mitmHost}${mitmPort && mitmPort !== 443 ? ':' + mitmPort : ''}${req.url}`)
        : /^https?:\/\//i.test(req.url)
        ? new URL(req.url)
        : new URL(`http://${req.headers.host}${req.url}`);
    } catch (_) {
      socket.destroy();
      return;
    }

    const startedAt = Date.now();
    // 两个方向共用一个序号源：帧列表要按真实到达顺序展示，不能按毫秒排
    const seq = { n: 0 };
    const upParser = new FrameParser({ dir: 'up', limit: WS_FRAME_KEEP, startAt: startedAt, seq });
    const downParser = new FrameParser({ dir: 'down', limit: WS_FRAME_KEEP, startAt: startedAt, seq });
    let flow = null;
    let ended = false;

    const finishFlow = (extra) => {
      if (ended) return;
      ended = true;
      if (flow) this.wsSessions.delete(flow.id);
      if (!this.config.capture || !flow) return;
      // 帧只在收尾时写一次：升级阶段就落盘的话，重启后同 id 会出现两行
      this.store.finish(flow, {
        duration: Date.now() - startedAt,
        wsClosedAt: Date.now(),
        wsFrames: mergeDirections(upParser, downParser),
        wsFrameCount: upParser.count + downParser.count,
        wsFramesDropped: upParser.dropped + downParser.dropped,
        wsBytes: upParser.bytes + downParser.bytes,
        wsCompressed: upParser.compressed + downParser.compressed,
        // 同一规则会在每一帧上命中一次：按名字去重，列表角标才不会重复一长串
        ...(rw.hits.length ? { scripted: dedupeHits(rw.hits) } : {}),
        ...extra,
      });
    };

    /* 握手响应：这里能拿到真实状态码。403 / 401 之类的「升级被拒」以前被一律记成 101，
     * 用户会以为连接建起来了，只是没消息。 */
    let hsBuf = Buffer.alloc(0);
    let hsDone = false;
    const onDown = (chunk) => {
      if (!hsDone) {
        hsBuf = hsBuf.length ? Buffer.concat([hsBuf, chunk]) : chunk;
        const idx = hsBuf.indexOf('\r\n\r\n');
        if (idx < 0) {
          if (hsBuf.length > 65536) {
            hsDone = true;
            hsBuf = Buffer.alloc(0);
          }
          return;
        }
        const headText = hsBuf.subarray(0, idx).toString('latin1');
        const lines = headText.split('\r\n');
        const m = /^HTTP\/1\.[01]\s+(\d{3})\s*(.*)$/.exec(lines[0] || '');
        const headers = {};
        for (const line of lines.slice(1)) {
          const c = line.indexOf(':');
          if (c > 0) headers[line.slice(0, c).trim().toLowerCase()] = line.slice(c + 1).trim();
        }
        hsDone = true;
        const rest = hsBuf.subarray(idx + 4);
        hsBuf = Buffer.alloc(0);
        if (flow && m) {
          const status = Number(m[1]);
          flow.status = status;
          flow.statusText = m[2] || '';
          flow.resHeaders = headers;
          // 没拿到 101 就不是真的 WebSocket，把 ws 标记摘掉，帧解析也不会开始
          if (status !== 101) flow.ws = false;
          else {
            flow.wsAcceptedAt = Date.now();
            flow.wsProtocol = headers['sec-websocket-protocol'] || '';
            flow.wsExtensions = headers['sec-websocket-extensions'] || '';
          }
          // 只推 UI，不落盘：落盘统一在 close 时做一次
          this.store.emit('flow-update', flow);
        }
        if (flow && flow.ws && rest.length) downParser.push(rest);
        return;
      }
      if (flow && flow.ws) downParser.push(chunk);
    };

    /* 上游连接：wss:// 必须自己再握一次 TLS。
     * 客户端到我们是 MITM 明文，我们到上游仍然是 TLS，SNI 用原域名；
     * 以前这里一律 net.connect，wss 会拿着明文 HTTP 去撞 443，握手必挂。 */
    const secureUpstream = target.protocol === 'https:';
    const upPort = Number(target.port) || (secureUpstream ? 443 : 80);
    let upstream;
    try {
      upstream = secureUpstream
        ? tls.connect({
            host: target.hostname,
            port: upPort,
            servername: net.isIP(target.hostname) ? undefined : target.hostname,
            rejectUnauthorized: false,
          })
        : net.connect(upPort, target.hostname);
    } catch (_) {
      socket.destroy();
      return;
    }

    const onUpstreamReady = () => {
      const headers = [];
      headers.push(`${req.method} ${target.pathname}${target.search || ''} HTTP/1.1`);
      for (const [k, v] of Object.entries(req.headers)) {
        if (k === 'proxy-connection') continue;
        headers.push(`${k}: ${v}`);
      }
      upstream.write(headers.join('\r\n') + '\r\n\r\n');
      if (head && head.length) {
        upstream.write(head);
        // head 里可能已经带了客户端的第一批帧（WebSocket 允许握手后立刻发）
        upParser.push(head);
      }
    };
    if (secureUpstream) upstream.once('secureConnect', onUpstreamReady);
    else upstream.once('connect', onUpstreamReady);

    /* WebSocket 脚本：只有存在命中规则时才接管帧的重写。
     * 不命中时走的还是原来的「原字节透传」，对现有链路零影响。
     * 上游协商了 permessage-deflate 时立刻退回透传 —— 压缩帧不能不解压就改。 */
    const wsRules = this.scripts
      ? this.scripts.match('ws', { method: req.method, url: target.toString(), host: target.hostname })
      : [];
    const rw = {
      enabled: wsRules.length > 0,
      off: false,
      downReady: false,
      up: Buffer.alloc(0),
      down: Buffer.alloc(0),
      hits: [],
    };

    const runWsScripts = (dir, f, raw) => {
      if (f.compressed) {
        rw.off = true;
        return raw;
      }
      // 只改「完整的文本消息」：分片中间改一半、二进制改字节都会把协议弄坏
      const canEdit = f.opcode === 1 && f.fin;
      const text0 = f.opcode === 1 ? f.payload.toString('utf8') : null;
      const frame = {
        dir,
        op: f.op,
        bytes: f.size,
        fin: f.fin,
        text: text0,
        _drop: false,
        _toClient: [],
        _toServer: [],
        drop() {
          frame._drop = true;
        },
        sendToClient(t) {
          frame._toClient.push(String(t));
        },
        sendToServer(t) {
          frame._toServer.push(String(t));
        },
      };
      for (const rule of wsRules) {
        const out = this.scripts.run(rule, 'ws', frame);
        if (!out.ok) {
          rw.hits.push({ ruleId: rule.id, name: rule.name, phase: 'ws', error: out.error });
          continue;
        }
        if (!out.skipped) {
          rw.hits.push({
            ruleId: rule.id,
            name: rule.name,
            phase: 'ws',
            ms: out.ms,
            logs: (out.logs || []).slice(0, 3),
          });
        }
        if (frame._drop) break;
      }
      // 主动发消息：跨方向写另一侧，直接落到对面的 socket / 上游
      for (const t of frame._toClient) {
        try {
          socket.write(encodeFrame({ opcode: 1, payload: t, mask: false }));
        } catch (_) {
          /* 连接已关 */
        }
      }
      for (const t of frame._toServer) {
        try {
          upstream.write(encodeFrame({ opcode: 1, payload: t, mask: true }));
        } catch (_) {
          /* 连接已关 */
        }
      }
      if (frame._drop && canEdit) return null;
      if (canEdit && typeof frame.text === 'string' && frame.text !== text0) {
        return encodeFrame({ opcode: 1, payload: frame.text, mask: dir === 'up', fin: true });
      }
      return raw;
    };

    /** 攒够一帧才处理：半个帧改不了，只能等下一块数据 */
    const rewriteFrames = (dir, chunk) => {
      if (!rw.enabled || rw.off) return chunk;
      rw[dir] = rw[dir].length ? Buffer.concat([rw[dir], chunk]) : chunk;
      const out = [];
      for (;;) {
        const f = readFrame(rw[dir]);
        if (!f) break;
        const raw = Buffer.from(rw[dir].subarray(0, f.total));
        rw[dir] = rw[dir].subarray(f.total);
        try {
          const r = runWsScripts(dir, f, raw);
          if (r) out.push(r);
        } catch (_) {
          out.push(raw); // 脚本炸了也要保证这一帧原样发出去
        }
        if (rw.off) break;
      }
      if (rw.off && rw[dir].length) {
        out.push(rw[dir]);
        rw[dir] = Buffer.alloc(0);
      }
      return out.length ? Buffer.concat(out) : null;
    };

    // 两个方向的 tap：只观察，不改字节。用 Transform 而不是 data 事件，
    // 是为了保留背压 —— 大帧灌进内存最容易把进程撑爆。
    const tapDown = new Transform({
      transform(chunk, enc, cb) {
        const wasReady = rw.downReady;
        try {
          onDown(chunk);
        } catch (_) {
          /* 解析失败不能影响转发 */
        }
        // 握手与第一批帧常常在同一个包里：这一包先原样放过，从下一包开始改写
        if (!wasReady) {
          if (hsDone) rw.downReady = true;
          cb(null, chunk);
          return;
        }
        let out = chunk;
        try {
          out = rewriteFrames('down', chunk);
        } catch (_) {
          out = chunk;
        }
        cb(null, out);
      },
    });
    const tapUp = new Transform({
      transform(chunk, enc, cb) {
        try {
          if (flow && flow.ws) upParser.push(chunk);
        } catch (_) {
          /* 同上 */
        }
        let out = chunk;
        if (rw.enabled && flow && flow.ws) {
          try {
            out = rewriteFrames('up', chunk);
          } catch (_) {
            out = chunk;
          }
        }
        cb(null, out);
      },
    });

    upstream.pipe(tapDown).pipe(socket);
    socket.pipe(tapUp).pipe(upstream);

    upstream.on('error', () => {
      finishFlow({ error: 'iReq: WebSocket 上游连接失败' });
      socket.destroy();
    });
    socket.on('error', () => {
      finishFlow();
      upstream.destroy();
    });
    upstream.on('close', () => finishFlow());
    socket.on('close', () => finishFlow());
    // 客户端发完 FIN 就算会话结束：WebSocket 没有半关闭语义，继续等上游
    // 只会让「这条连接到底还活着吗」一直挂着（实测上游要过 3 秒才自己关）
    socket.on('end', () => {
      finishFlow();
      upstream.destroy();
    });
    upstream.on('end', () => {
      finishFlow();
      socket.end();
    });

    if (!this.config.capture) return;
    // 先记一条「进行中」：不落盘，等 close 时连同帧一起写，避免同 id 两行
    flow = this._begin({
      meta: {
        method: req.method,
        url: target.toString(),
        host: target.hostname,
        scheme: target.protocol.replace(':', ''),
        path: (target.pathname || '/') + (target.search || ''),
        reqHeaders: { ...req.headers },
        ...this._appMeta(req),
        route: routeOf(req.method, target.pathname || '/'),
        ws: true,
        ...(req.__reverse ? { reverse: true } : {}),
        resHeaders: {},
        status: 0,
        statusText: '',
      },
    });
    if (!flow) {
      // 抓包关掉时 _begin 返回 null；仍然要转发，只是不记录
      flow = null;
    } else {
      this.wsSessions.set(flow.id, { up: upParser, down: downParser, startedAt });
    }
  }

  /** 正在进行的 WebSocket 会话：帧还在内存里，关闭后才落库 */
  wsFramesOf(id) {
    const s = this.wsSessions.get(id);
    if (!s) return null;
    const frames = mergeDirections(s.up, s.down);
    return {
      live: true,
      frames,
      count: s.up.count + s.down.count,
      dropped: s.up.dropped + s.down.dropped,
      bytes: s.up.bytes + s.down.bytes,
      compressed: s.up.compressed + s.down.compressed,
      startedAt: s.startedAt,
    };
  }

  // ----------------------------------------------------------------- HTTP

  /** host:port 是不是代理自己（会导致无限自我转发） */
  _isSelfAddress(hostname, port) {
    if (Number(port) !== this.port) return false;
    const host = String(hostname || '').toLowerCase().replace(/^\[|\]$/g, '');
    if (host === 'localhost' || host === '127.0.0.1' || host === '::1' || host === '0.0.0.0') return true;
    if (!this._localIps) {
      this._localIps = new Set(['127.0.0.1', '::1']);
      for (const list of Object.values(os.networkInterfaces())) {
        for (const nic of list || []) if (nic.address) this._localIps.add(nic.address.toLowerCase());
      }
    }
    return this._localIps.has(host);
  }

  _isSelfUrl(url) {
    try {
      const u = new URL(url);
      const port = Number(u.port) || (u.protocol === 'https:' ? 443 : 80);
      return this._isSelfAddress(u.hostname, port);
    } catch (_) {
      return false;
    }
  }

  /** 展示给用户的“本机地址”：优先用请求 Host，否则取第一个局域网 IPv4 */
  _hostForDisplay(req) {
    const hostHeader = req && req.headers && req.headers.host;
    if (hostHeader) {
      const h = hostHeader.split(':')[0];
      if (h) return h;
    }
    if (!this._localIps) {
      this._localIps = new Set(['127.0.0.1', '::1']);
      for (const list of Object.values(os.networkInterfaces())) {
        for (const nic of list || []) if (nic.address) this._localIps.add(nic.address.toLowerCase());
      }
    }
    for (const ip of this._localIps) if (/^\d+\.\d+\.\d+\.\d+$/.test(ip) && ip !== '127.0.0.1') return ip;
    return '127.0.0.1';
  }

  /** 代理端口上的本地路由：安装页 + 证书下载 */
  _serveLocal(req, res, rawPath) {
    const pathname = String(rawPath || '/').split('?')[0];
    const onlyGet = req.method === 'GET' || req.method === 'HEAD';

    if (pathname === '/ca.pem' || pathname === '/ireq-ca.pem' || pathname === '/reqlite-ca.pem') {
      const pem = this.ca.caPem;
      res.writeHead(200, {
        'content-type': 'application/x-pem-file',
        'content-disposition': 'attachment; filename="reqlite-ca.pem"',
        'content-length': Buffer.byteLength(pem),
        'cache-control': 'no-store',
      });
      return res.end(req.method === 'HEAD' ? undefined : pem);
    }

    if (pathname === '/ca.cer' || pathname === '/ca.crt' || pathname === '/ca.der') {
      const der = this.ca.der;
      res.writeHead(200, {
        'content-type': 'application/x-x509-ca-cert',
        'content-disposition': 'attachment; filename="reqlite-ca.cer"',
        'content-length': der.length,
        'cache-control': 'no-store',
      });
      return res.end(req.method === 'HEAD' ? undefined : der);
    }

    if (pathname === '/favicon.ico') {
      res.writeHead(204);
      return res.end();
    }

    if (pathname === '/' || pathname === '/index.html' || pathname === '/install') {
      if (!onlyGet) {
        res.writeHead(405, { allow: 'GET, HEAD' });
        return res.end();
      }
      const html = this._installPage(req);
      res.writeHead(200, {
        'content-type': 'text/html; charset=utf-8',
        'content-length': Buffer.byteLength(html),
        'cache-control': 'no-store',
      });
      return res.end(html);
    }

    const body = Buffer.from(`iReq: 没有这个路由 ${pathname}\n试试 / 或 /ca.cer\n`, 'utf8');
    res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8', 'content-length': body.length });
    res.end(body);
  }

  _installPage(req) {
    const templatePath = path.join(__dirname, '..', 'public', 'install.html');
    const proxy = `${this._hostForDisplay(req)}:${this.port}`;
    try {
      return fs.readFileSync(templatePath, 'utf8').replace(/__PROXY__/g, proxy);
    } catch (_) {
      return `<!DOCTYPE html><meta name="viewport" content="width=device-width,initial-scale=1">
<h1>安装 iReq 根证书</h1>
<p>代理：${proxy}</p>
<p><a href="/ca.cer">下载证书（.cer）</a> · <a href="/ca.pem">下载 PEM</a></p>
<ol>
<li>iOS：设置 › 已下载描述文件 › 安装</li>
<li>设置 › 通用 › 关于本机 › 证书信任设置 › 打开 iReq Root CA</li>
</ol>`;
    }
  }

  _handle(req, res) {
    req.socket.__used = true;
    const mitmHost = req.socket.__mitmHost;
    const mitmPort = req.socket.__mitmPort;
    const sni = req.socket.__sni;
    const absolute = /^https?:\/\//i.test(req.url);

    // 本机自身路由：证书下载 / 安装页
    if (!mitmHost && (!absolute || this._isSelfUrl(req.url))) {
      return this._serveLocal(req, res, absolute ? new URL(req.url).pathname : req.url);
    }

    // CONNECT 到 IP、但 TLS 里带了 SNI（CDN、直连 IP 的 App）：以 SNI 为准，否则证书和 Host 都会错
    let authorityHost = mitmHost;
    if (mitmHost && sni && (net.isIP(mitmHost) || sni.includes('.'))) authorityHost = sni;

    let target;
    try {
      if (absolute) target = new URL(req.url);
      else if (authorityHost)
        target = new URL(
          `https://${authorityHost}${mitmPort && mitmPort !== 443 ? ':' + mitmPort : ''}${req.url}`
        );
      else target = new URL(`http://${req.headers.host || '127.0.0.1'}${req.url}`);
    } catch (_) {
      res.writeHead(400, { 'content-type': 'text/plain; charset=utf-8' });
      res.end('iReq: 无法解析请求地址');
      req.resume();
      return;
    }

    const startedAt = process.hrtime.bigint();
    const reqCapture = new BodyCapture(req.headers['content-type'], req.headers['content-encoding']);
    // 边转发边记录，不整体缓存请求体：大上传、长连接不会被卡住
    req.on('data', (chunk) => {
      if (this.config.capture) reqCapture.push(chunk);
    });

    const meta = {
      method: req.method,
      url: target.toString(),
      host: target.hostname,
      scheme: target.protocol.replace(':', ''),
      path: (target.pathname || '/') + (target.search || ''),
      reqHeaders: { ...req.headers },
      ...this._appMeta(req),
      route: routeOf(req.method, target.pathname || '/'),
      // 筛选条按 HTTP1 / HTTP2 分流：MITM 隧道按 ALPN 协商出 h2 的标记 2.0
      ...(req.isH2 ? { httpVersion: 'HTTP/2.0' } : {}),
      ...(req.__reverse ? { reverse: true } : {}),
    };

    const ctx = { req, res, target, startedAt, reqCapture, meta };
    // 请求一进来就出现在列表和侧栏，不等上游响应
    ctx.flow = this._begin(ctx);
    // 客户端 / 上游提前断开（没有走完任何收尾分支）时，别让「进行中」永远挂着
    if (ctx.flow) {
      res.once('close', () => {
        const flow = ctx.flow;
        if (!flow || !flow.pending) return;
        setImmediate(() => {
          if (!flow.pending || this.store.index.get(flow.id) !== flow) return;
          this.store.finish(flow, {
            status: 0,
            statusText: '',
            duration: elapsed(startedAt),
            timings: ctx.timing ? ctx.timing.finish() : undefined,
            error: 'iReq: 请求未完成（连接已关闭）',
          });
        });
      });
    }

    // 防自环
    const targetPort = Number(target.port) || (target.protocol === 'https:' ? 443 : 80);
    if (this._isSelfAddress(target.hostname, targetPort)) {
      this.stats.errors += 1;
      const msg = `iReq: 目标 ${target.host} 就是代理自己，已拦截（避免无限转发）。\n证书安装页在 http://${this._hostForDisplay(req)}:${this.port}/\n`;
      res.writeHead(508, { 'content-type': 'text/plain; charset=utf-8' });
      res.end(msg);
      req.resume();
      if (this.config.capture) {
        this._record({
          ...meta,
          reqBody: null,
          reqSize: 0,
          resHeaders: { 'content-type': 'text/plain; charset=utf-8' },
          resBody: msg,
          resSize: msg.length,
          status: 508,
          statusText: 'Loop Detected',
          duration: 0,
          error: msg,
        }, ctx);
      }
      return;
    }

    // 网络模拟：这里已能看到完整 URL / UA，比 CONNECT 阶段识别应用更准
    const sim = resolveNetworkSim(this.config.networkSim, this._simFact(req, target.hostname, req.socket));
    if (sim && sim.mode !== 'weak') return this._simBlockHttp(ctx, sim);
    // 弱网的限速参数随 ctx 传给 _forward；延迟放在真正发起请求之前
    ctx.sim = sim && sim.mode === 'weak' ? sim : null;
    if (ctx.sim) this.stats.simulated += 1;

    // Mock 与「抓包开关」解耦：关掉记录时规则依旧生效；
    // 总开关（dock / 设置）关掉时所有规则整体旁路，直接转发。
    const run = () => {
      if (this.config.mockEnabled === false) return this._forward(ctx);
      const rule = this.rules.match({
        method: req.method,
        url: target.toString(),
        host: target.hostname,
      });
      if (rule) return this._replyMock(ctx, rule);
      // 断点排在 Mock 之后：已经写了 Mock 规则的 URL 不该再被断点拦住
      if (this.breakpoints && this.breakpoints.match('request', { method: req.method, url: target.toString() })) {
        return this._holdRequest(ctx, target);
      }
      this._forward(ctx);
    };
    if (ctx.sim && ctx.sim.latencyMs > 0) {
      const timer = setTimeout(run, ctx.sim.latencyMs);
      req.on('aborted', () => clearTimeout(timer));
      req.socket.on('close', () => clearTimeout(timer));
    } else run();
  }

  /** 断网：直接重置连接；超时：不写任何响应，挂到时限再断 */
  _simBlockHttp(ctx, sim) {
    this.stats.simulated += 1;
    const { req, meta, startedAt } = ctx;
    const text =
      sim.mode === 'offline'
        ? 'iReq 断网模拟：连接已重置'
        : `iReq 超时模拟：挂起 ${sim.timeoutMs}ms 后断开`;
    if (this.config.capture !== false) {
      this._record({
        ...meta,
        reqBody: '',
        reqSize: 0,
        resHeaders: {},
        resBody: '',
        resSize: 0,
        status: 0,
        statusText: '',
        duration: sim.mode === 'timeout' ? sim.timeoutMs : elapsed(startedAt),
        error: text,
        simMode: sim.mode,
        simRule: sim.rule.match,
      }, ctx);
    }
    if (sim.mode === 'offline') {
      try {
        req.socket.destroy();
      } catch (_) {
        /* noop */
      }
      return;
    }
    const timer = setTimeout(() => {
      try {
        req.socket.destroy();
      } catch (_) {
        /* noop */
      }
    }, sim.timeoutMs);
    req.on('aborted', () => clearTimeout(timer));
    req.socket.on('close', () => clearTimeout(timer));
    req.resume();
  }

  _replyMock(ctx, rule) {
    const { req, res, meta, startedAt, reqCapture } = ctx;
    req.resume(); // 丢弃请求体，但保证连接正常收尾

    const send = () => {
      const outHeaders = { ...(rule.headers || {}) };
      const raw = rule.bodyBase64
        ? Buffer.from(rule.body || '', 'base64')
        : Buffer.from(rule.body || '', 'utf8');
      if (!outHeaders['content-type']) outHeaders['content-type'] = 'application/json; charset=utf-8';
      if (rule.status !== 204 && rule.status !== 304) outHeaders['content-length'] = String(raw.length);
      outHeaders['x-reqlite-mock'] = encodeURIComponent(rule.name || rule.id);

      try {
        res.writeHead(rule.status || 200, outHeaders);
        res.end(meta.method === 'HEAD' ? undefined : raw);
      } catch (_) {
        res.destroy();
      }

      this.stats.mocked += 1;
      if (!this.config.capture) return;

      const reqDigest = reqCapture.digest();
      this._record({
        ...meta,
        reqBody: reqDigest.text,
        reqBodyBase64: reqDigest.base64,
        reqBodyTruncated: reqDigest.truncated,
        reqSize: reqDigest.size,
        resHeaders: outHeaders,
        resBody: raw.toString('utf8'),
        resSize: raw.length,
        resContentType: outHeaders['content-type'],
        status: rule.status || 200,
        statusText: http.STATUS_CODES[rule.status || 200] || '',
        duration: elapsed(startedAt),
        mocked: true,
        mockRule: rule.name || rule.id,
      }, ctx);
    };

    const delay = Number(rule.delayMs) || 0;
    if (delay > 0) setTimeout(send, delay);
    else send();
  }

  /**
   * 真正发往上游。override 只在断点放行时出现：
   *   { method, url, headers, body } —— 没给的字段沿用原请求。
   * 请求体已被断点读完的情况（ctx.reqBodyHeld）不能再 pipe，改用一次性 end 写出。
   */
  _forward(ctx, override) {
    const { req, res, startedAt, reqCapture, meta, sim } = ctx;
    const ov = override || {};
    // 脚本（请求阶段）：改动写回 ov，后面 URL 重算 / 域名映射 / 断点都自动吃到
    this._applyRequestScripts(ctx, ov);
    let target = ctx.target;
    // 断点改了 URL：协议 / 域名 / 端口 / 路径全要重算，列表里显示的地址也要跟着改
    if (ov.url && ov.url !== target.toString()) {
      try {
        target = new URL(ov.url);
        ctx.target = target;
        meta.url = target.toString();
        meta.host = target.hostname;
        meta.scheme = target.protocol.replace(':', '');
        meta.path = (target.pathname || '/') + (target.search || '');
        meta.route = routeOf(ov.method || req.method, target.pathname || '/');
      } catch (_) {
        /* 改了但解析不出来就沿用原地址，别把请求弄丢 */
      }
    }
    const method = ov.method || req.method;
    // 域名映射：把「连哪台机器」和「请求长什么样」分开 —— URL / Host / SNI 仍是原域名，
    // 只有实际连接的 host:port 换成映射目标。这样本地服务按虚拟主机路由也不会懵。
    let isSecure = target.protocol === 'https:';
    let connProtocol = target.protocol;
    let connHost = target.hostname;
    let connPort = Number(target.port) || (isSecure ? 443 : 80);
    let connPath = (target.pathname || '/') + (target.search || '');
    const mapped = this.hostmap ? this.hostmap.apply(target) : null;
    if (mapped) {
      isSecure = mapped.scheme === 'https';
      connProtocol = `${mapped.scheme}:`;
      connHost = mapped.host;
      connPort = mapped.port;
      connPath = mapped.path;
      // 列表 / 详情里标一下，否则「为什么响应不是这台机器的」会让人 debug 半天
      meta.mapped = mapped.label;
      meta.mappedRule = mapped.ruleId;
    }
    const transport = isSecure ? https : http;
    // 分阶段计时：lookup 交给采集器，才能在 DNS 上留时间点；不影响转发行为
    const timing = createCollector(startedAt, { secure: isSecure });
    ctx.timing = timing;

    const headers = {};
    // 用户改过头就整份替换（不再过滤 DROP_HEADERS，他写什么就发什么）；
    // 没改则沿用安全过滤后的原头
    for (const [k, v] of Object.entries(ov.headers || req.headers)) {
      if (!ov.headers && DROP_HEADERS.includes(k)) continue;
      if (k.startsWith(':')) continue;
      headers[k] = v;
    }
    // URL 被改到别的域名时，host 头必须跟着换，否则上游按旧域名回源
    if (!headers.host || (ov.url && headers.host !== target.host)) headers.host = target.host;

    // 断点已经把请求体读全了：流早结束，只能一次性发；长度必须在建连接前算好
    const heldBody = ctx.reqBodyHeld
      ? ov.body !== undefined && ov.body !== null
        ? Buffer.from(String(ov.body), 'utf8')
        : ctx.reqBodyRaw || Buffer.alloc(0)
      : null;
    if (heldBody) {
      headers['content-length'] = heldBody.length;
      delete headers['transfer-encoding'];
    }

    let upstream;
    try {
      upstream = transport.request({
        method,
        protocol: connProtocol,
        hostname: connHost,
        port: connPort,
        path: connPath,
        headers,
        // 域名解析走采集器：DNS 段才有真实耗时，IP 直连时 Node 不会调用它
        lookup: timing.lookup,
        // 调试工具：上游证书异常（企业代理、自签名）不应阻断排查
        rejectUnauthorized: false,
        // SNI 用原域名而不是映射目标：换了 host 之后仍按原域名握手，
        // 否则映射到同一台机器上的多个虚拟主机就分不开了
        servername: isSecure && !net.isIP(target.hostname) ? target.hostname : undefined,
      });
    } catch (err) {
      this._fail(ctx, err);
      req.resume();
      return;
    }

    upstream.setTimeout(120000, () => {
      upstream.destroy(new Error('上游响应超时（120s）'));
    });
    timing.attach(upstream);

    // 请求体流式转发（同时被 BodyCapture 记录），chunked / 大文件都不会被卡住。
    // 断点已经读全了 body 的话流早结束了，再 pipe 是空的，必须一次性写出去。
    if (ctx.reqBodyHeld) {
      upstream.end(heldBody || Buffer.alloc(0));
    } else {
      // 断点收了一部分又因为太大放弃拦截：先把已收的写进去，剩下继续流式转发
      if (ctx.reqBodyPrefix && ctx.reqBodyPrefix.length) upstream.write(ctx.reqBodyPrefix);
      req.pipe(upstream);
    }
    req.on('aborted', () => upstream.destroy());

    upstream.on('response', (upRes) => {
      const resHeaders = { ...upRes.headers };
      const resCapture = new BodyCapture(resHeaders['content-type'], resHeaders['content-encoding']);
      // SSE：流本身照常转发，额外按空行切成一条条消息。数组是引用共享的，
      // 详情页轮询 /api/flows/:id/messages 时能边推边看到。
      const sse = /text\/event-stream/i.test(resHeaders['content-type'] || '')
        ? new SseParser({ startAt: Date.now() })
        : null;
      if (sse && ctx.flow) ctx.flow.sseMessages = sse.messages;

      // 响应断点：头已经到了，正是「看结果、改结果」的位置
      if (
        this.breakpoints &&
        this.breakpoints.match('response', { method, url: target.toString() })
      ) {
        return this._holdResponse(ctx, upRes, resHeaders, resCapture, { method, target });
      }

      // 响应脚本：要能改 body 就必须先收全；SSE 是长连接，不能缓冲，直接跳过脚本
      if (this.scripts && !sse) {
        const respHits = this.scripts.match('response', { method, url: target.toString(), host: target.hostname });
        if (respHits.length) {
          return this._forwardScriptedResponse(ctx, {
            upRes,
            resHeaders,
            resCapture,
            rules: respHits,
            method,
            target,
            timing,
          });
        }
      }

      try {
        res.writeHead(upRes.statusCode, upRes.statusMessage, resHeaders);
      } catch (_) {
        try {
          res.writeHead(upRes.statusCode, resHeaders);
        } catch (e) {
          upRes.destroy();
          res.destroy();
          return;
        }
      }

      const writeChunk = (chunk) => {
        res.write(chunk);
        this.stats.bytes += chunk.length;
        if (this.config.capture) {
          resCapture.push(chunk);
          if (sse) {
            try {
              sse.push(chunk);
            } catch (_) {
              /* 分帧失败不能影响转发 */
            }
          }
        }
      };
      const finishResponse = () => {
        res.end();
        if (!this.config.capture) return;
        if (sse) {
          try {
            sse.flush();
          } catch (_) {
            /* 收尾失败不影响记录 */
          }
        }
        const digest = resCapture.digest();
        const reqDigest = reqCapture.digest();
        this._record({
          ...meta,
          reqBody: reqDigest.text,
          reqBodyBase64: reqDigest.base64,
          reqBodyTruncated: reqDigest.truncated,
          reqSize: reqDigest.size,
          resHeaders,
          resBody: digest.text,
          resBodyBase64: digest.base64,
          resBodyTruncated: digest.truncated,
          resSize: digest.size,
          resContentType: resHeaders['content-type'],
          status: upRes.statusCode,
          statusText: upRes.statusMessage || '',
          duration: elapsed(startedAt),
          timings: timing.finish(),
          // 请求阶段脚本命中过也要留痕：列表角标与详情都能看出来
          ...(ctx.scripted && ctx.scripted.length ? { scripted: ctx.scripted } : {}),
          ...(sse
            ? {
                sseMessages: sse.messages,
                sseCount: sse.count,
                sseComments: sse.comments,
                sseBytes: sse.bytes,
                sseDropped: sse.dropped,
              }
            : {}),
          ...(sim ? { simMode: 'weak', simRule: sim.rule.match } : {}),
        }, ctx);
      };
      if (sim) {
        // 弱网：响应体按目标带宽分片放行，不整体缓冲，大响应也不会撑爆内存
        const throttle = throttleTransform(sim.kbps);
        throttle.on('data', writeChunk);
        throttle.on('end', finishResponse);
        upRes.pipe(throttle);
      } else {
        upRes.on('data', writeChunk);
        upRes.on('end', finishResponse);
      }
      upRes.on('error', (err) => {
        res.destroy();
        this._fail(ctx, err);
      });
    });

    upstream.on('error', (err) => this._fail(ctx, err));
  }

  /** 请求阶段脚本：只改 method / url / headers（改 body 要缓冲上传，这一版不做） */
  _applyRequestScripts(ctx, ov) {
    const engine = this.scripts;
    if (!engine) return;
    const method0 = ov.method || ctx.req.method;
    let url0;
    try {
      url0 = (ov.url ? new URL(ov.url) : ctx.target).toString();
    } catch (_) {
      return;
    }
    const host = ctx.target.hostname;
    const hits = engine.match('request', { method: method0, url: url0, host });
    if (!hits.length) return;

    const obj = { method: method0, url: url0, headers: { ...(ov.headers || ctx.req.headers) } };
    const done = [];
    for (const rule of hits) {
      const out = engine.run(rule, 'request', obj);
      if (!out.ok) {
        done.push({ ruleId: rule.id, name: rule.name, phase: 'request', error: out.error });
        continue;
      }
      if (out.skipped) continue;
      done.push({ ruleId: rule.id, name: rule.name, phase: 'request', ms: out.ms, logs: (out.logs || []).slice(0, 3) });
    }
    if (typeof obj.method === 'string' && /^[A-Za-z]{3,10}$/.test(obj.method) && obj.method.toUpperCase() !== method0) {
      ov.method = obj.method.toUpperCase();
    }
    if (typeof obj.url === 'string' && obj.url !== url0) {
      try {
        new URL(obj.url);
        ov.url = obj.url;
      } catch (_) {
        /* 脚本写坏的地址忽略，别把请求弄丢 */
      }
    }
    if (obj.headers && typeof obj.headers === 'object' && !Array.isArray(obj.headers)) {
      ov.headers = obj.headers;
    }
    ctx.scripted = done;
  }

  /**
   * 响应阶段脚本：必须先把响应体收全才能让脚本改 status / headers / body。
   * 只对命中的请求启用缓冲（上限 4MB），其它请求仍然是边收边发。
   */
  _forwardScriptedResponse(ctx, o) {
    const { res, reqCapture, meta, startedAt, sim } = ctx;
    const { upRes, resHeaders, resCapture, rules, method, target, timing } = o;
    const MAX = 4 * 1024 * 1024;
    const chunks = [];
    let size = 0;
    let overflow = false;
    let settled = false;
    const scripted = (ctx.scripted || []).slice();

    const record = (extra) => {
      if (!this.config.capture) return;
      const reqDigest = reqCapture.digest();
      this._record(
        {
          ...meta,
          reqBody: reqDigest.text,
          reqBodyBase64: reqDigest.base64,
          reqBodyTruncated: reqDigest.truncated,
          reqSize: reqDigest.size,
          duration: elapsed(startedAt),
          timings: timing.finish(),
          scripted,
          ...extra,
        },
        ctx
      );
    };

    const flushRaw = () => {
      if (settled) return;
      settled = true;
      try {
        res.writeHead(upRes.statusCode, resHeaders);
      } catch (_) {
        try {
          res.writeHead(upRes.statusCode);
        } catch (__) {
          /* noop */
        }
      }
      for (const c of chunks) res.write(c);
      chunks.length = 0;
    };

    upRes.on('data', (chunk) => {
      this.stats.bytes += chunk.length;
      if (this.config.capture) resCapture.push(chunk);
      if (overflow) return;
      size += chunk.length;
      if (size > MAX) {
        // 太大：放弃改写，已经缓冲的原样发出去，剩下继续流
        overflow = true;
        scripted.push({ phase: 'response', error: '响应超过 4MB，已跳过脚本改写' });
        flushRaw();
        res.write(chunk);
        upRes.pipe(res);
        return;
      }
      chunks.push(chunk);
    });

    upRes.on('end', () => {
      if (overflow) {
        record({
          resHeaders,
          resBody: null,
          resBodyBase64: null,
          resBodyTruncated: true,
          resSize: resCapture.size,
          resContentType: resHeaders['content-type'],
          status: upRes.statusCode,
          statusText: upRes.statusMessage || '',
          duration: elapsed(startedAt),
          timings: timing.finish(),
          scripted,
        });
        return;
      }
      const contentType = resHeaders['content-type'];
      const textual = isTextual(contentType);
      const raw = Buffer.concat(chunks);
      let decoded = raw;
      try {
        decoded = decompress(raw, resHeaders['content-encoding']);
      } catch (_) {
        decoded = raw;
      }
      const bodyText = textual ? decoded.toString('utf8') : '';
      const obj = { status: upRes.statusCode, headers: { ...resHeaders }, body: bodyText };

      for (const rule of rules) {
        const out = this.scripts.run(rule, 'response', obj);
        if (!out.ok) {
          scripted.push({ ruleId: rule.id, name: rule.name, phase: 'response', error: out.error });
        } else if (!out.skipped) {
          scripted.push({ ruleId: rule.id, name: rule.name, phase: 'response', ms: out.ms, logs: (out.logs || []).slice(0, 3) });
        }
      }

      const outBuf = textual && typeof obj.body === 'string' ? Buffer.from(obj.body, 'utf8') : raw;
      const headers = obj.headers && typeof obj.headers === 'object' ? { ...obj.headers } : { ...resHeaders };
      // 已经解压过：编码标记和旧长度都不能留
      delete headers['content-encoding'];
      delete headers['transfer-encoding'];
      headers['content-length'] = String(outBuf.length);
      let status = Number(obj.status) || upRes.statusCode;
      if (status < 100 || status > 599) status = upRes.statusCode;

      settled = true;
      try {
        res.writeHead(status, headers);
      } catch (_) {
        try {
          res.writeHead(status);
        } catch (__) {
          /* noop */
        }
      }
      res.end(outBuf);

      record({
        resHeaders: headers,
        resBody: textual ? outBuf.toString('utf8') : null,
        resBodyBase64: textual ? null : outBuf.toString('base64'),
        resBodyTruncated: false,
        resSize: outBuf.length,
        resContentType: contentType,
        status,
        statusText: upRes.statusMessage || '',
      });
    });

    upRes.on('error', (err) => {
      res.destroy();
      this._fail(ctx, err);
    });
  }

  /**
   * 请求断点：把请求体收全、停下来等控制台操作。
   *
   * 大上传不能拦 —— 拦下来就得把整份 body 留在内存里，几十上百 MB 的上传会把
   * 进程撑爆。超过 HOLD_MAX 就当场放弃拦截，把已经收的字节当成前缀交给 _forward，
   * 后面的部分继续流式发出去（用户看到的行为就是「大请求不会被断点挡住」）。
   */
  _holdRequest(ctx, target) {
    const { req, reqCapture } = ctx;
    const chunks = [];
    let kept = 0;
    let overflow = false;

    const abandon = () => {
      ctx.reqBodyPrefix = chunks.length ? Buffer.concat(chunks) : null;
      chunks.length = 0;
      this._forward(ctx);
    };

    let settled = false;
    const go = () => {
      if (settled) return;
      settled = true;
      ctx.reqBodyHeld = true;
      ctx.reqBodyRaw = Buffer.concat(chunks);
      const digest = reqCapture.digest();
      const rec = {
        phase: 'request',
        method: req.method,
        url: target.toString(),
        headers: { ...req.headers },
        // 二进制（图片 / protobuf）不给编辑：转成字符串再发回去就毁了
        body: digest.text == null ? '' : digest.text,
        bodyTruncated: digest.truncated,
        editable: digest.text != null && !reqCapture.truncated,
        flowId: ctx.flow && ctx.flow.id,
      };
      this.breakpoints.hold(rec).then((action) => {
        if (!action || action.type === 'resume') {
          this._forward(ctx, {
            method: action && action.method,
            url: action && action.url,
            headers: action && action.headers,
            body: action && action.body,
          });
        } else {
          this._replyBreak(ctx, action);
        }
      });
    };

    req.on('data', (c) => {
      if (overflow) return;
      kept += c.length;
      chunks.push(c);
      if (kept > HOLD_MAX) {
        overflow = true;
        abandon();
      }
    });
    req.on('error', () => {});
    if (req.readableEnded) {
      go();
    } else {
      req.on('end', () => {
        if (!overflow) go();
      });
      req.resume();
    }
  }

  /**
   * 响应断点：上游响应头已到、正文还没写到客户端，正好可以整体看一眼再决定。
   * 同请求侧一样，超过 HOLD_MAX 的响应放弃拦截（把攒下的写出去，剩下的继续流式转发）。
   */
  _holdResponse(ctx, upRes, upHeaders, resCapture, info) {
    const { res, reqCapture, meta, startedAt, sim } = ctx;
    const chunks = [];
    let kept = 0;
    let streaming = false;

    const writeChunk = (chunk) => {
      res.write(chunk);
      this.stats.bytes += chunk.length;
      if (this.config.capture) resCapture.push(chunk);
    };

    const startStreaming = () => {
      streaming = true;
      try {
        res.writeHead(upRes.statusCode, upRes.statusMessage, upHeaders);
      } catch (_) {
        try {
          res.writeHead(upRes.statusCode, upHeaders);
        } catch (e) {
          upRes.destroy();
          res.destroy();
          return;
        }
      }
      for (const c of chunks) writeChunk(c);
      chunks.length = 0;
    };

    const finish = () => {
      res.end();
      if (!this.config.capture) return;
      const digest = resCapture.digest();
      const reqDigest = reqCapture.digest();
      this._record({
        ...meta,
        reqBody: reqDigest.text,
        reqBodyBase64: reqDigest.base64,
        reqBodyTruncated: reqDigest.truncated,
        reqSize: reqDigest.size,
        resHeaders: upHeaders,
        resBody: digest.text,
        resBodyBase64: digest.base64,
        resBodyTruncated: digest.truncated,
        resSize: digest.size,
        resContentType: upHeaders['content-type'],
        status: upRes.statusCode,
        statusText: upRes.statusMessage || '',
        duration: elapsed(startedAt),
        ...(sim ? { simMode: 'weak', simRule: sim.rule.match } : {}),
      }, ctx);
    };

    upRes.on('data', (c) => {
      if (streaming) return writeChunk(c);
      kept += c.length;
      chunks.push(c);
      if (kept > HOLD_MAX) {
        // 太大了，别拦了：先把攒的写出去，之后的原样流式转发
        startStreaming();
      }
    });
    upRes.on('end', () => {
      if (streaming) return finish();
      // 已 buffered 的也要算进抓包结果
      if (this.config.capture) for (const c of chunks) resCapture.push(c);
      const raw = Buffer.concat(chunks);
      const digest = resCapture.digest();
      const rec = {
        phase: 'response',
        method: info.method,
        url: info.target.toString(),
        status: upRes.statusCode,
        headers: { ...upHeaders },
        body: digest.text == null ? '' : digest.text,
        bodyTruncated: digest.truncated,
        editable: digest.text != null && !resCapture.truncated,
        flowId: ctx.flow && ctx.flow.id,
      };
      this.breakpoints.hold(rec).then((action) => {
        const aborted = action && action.type === 'abort';
        let status = upRes.statusCode;
        let statusText = upRes.statusMessage;
        let headers = upHeaders;
        let body = raw;
        if (aborted) {
          status = Number(action.status) || 502;
          statusText = String(action.statusText || '');
          headers = { ...(action.headers || { 'content-type': 'text/plain; charset=utf-8' }) };
          body = Buffer.from(String(action.body == null ? '' : action.body), 'utf8');
        } else if (action) {
          // 只改状态码也算改动：很多人就是想看看「接口报 500 时 UI 什么反应」
          if (action.status) status = Number(action.status) || status;
          if (action.statusText) statusText = String(action.statusText);
          if (rec.editable && action.body !== undefined && action.body !== null) {
            body = Buffer.from(String(action.body), 'utf8');
          }
        }
        const changedBody = body !== raw;
        if (changedBody || aborted || (action && action.status)) {
          // 改过的 body 长度变了，编码也可能不再成立：这两项必须重算，否则客户端解不出来
          headers = { ...headers, 'content-length': body.length };
          delete headers['transfer-encoding'];
          if (changedBody) delete headers['content-encoding'];
        }
        try {
          res.writeHead(status, statusText || undefined, headers);
        } catch (_) {
          try {
            res.writeHead(status, headers);
          } catch (e) {
            res.destroy();
            return;
          }
        }
        res.end(body);
        this.stats.bytes += body.length;
        if (!this.config.capture) return;
        const reqDigest = reqCapture.digest();
        this._record({
          ...meta,
          reqBody: reqDigest.text,
          reqBodyBase64: reqDigest.base64,
          reqBodyTruncated: reqDigest.truncated,
          reqSize: reqDigest.size,
          resHeaders: headers,
          resBody: changedBody ? body.toString('utf8') : digest.text,
          resBodyBase64: changedBody ? null : digest.base64,
          resBodyTruncated: digest.truncated,
          resSize: body.length,
          resContentType: headers['content-type'],
          status,
          statusText: statusText || '',
          duration: elapsed(startedAt),
          ...(aborted ? { mocked: true, mockRule: '断点（已拦截）' } : {}),
          ...(sim ? { simMode: 'weak', simRule: sim.rule.match } : {}),
        }, ctx);
      });
    });
    upRes.on('error', (err) => {
      res.destroy();
      this._fail(ctx, err);
    });
    upRes.resume();
  }

  /** 断点选了「直接返回」：不碰上游，直接给客户端一个响应 */
  _replyBreak(ctx, action) {
    const { res, meta, startedAt, reqCapture } = ctx;
    const body = Buffer.from(String(action.body == null ? '' : action.body), 'utf8');
    const headers = { ...(action.headers || { 'content-type': 'text/plain; charset=utf-8' }) };
    headers['content-length'] = body.length;
    delete headers['transfer-encoding'];
    const status = Number(action.status) || 502;
    try {
      if (!res.headersSent) res.writeHead(status, String(action.statusText || ''), headers);
      res.end(body);
    } catch (_) {
      res.destroy();
    }
    this.stats.bytes += body.length;
    if (!this.config.capture) return;
    const reqDigest = reqCapture.digest();
    this._record({
      ...meta,
      reqBody: reqDigest.text,
      reqBodyBase64: reqDigest.base64,
      reqBodyTruncated: reqDigest.truncated,
      reqSize: reqDigest.size,
      resHeaders: headers,
      resBody: body.toString('utf8'),
      resSize: body.length,
      resContentType: headers['content-type'],
      status,
      statusText: String(action.statusText || ''),
      duration: elapsed(startedAt),
      mocked: true,
      mockRule: '断点（已拦截）',
    }, ctx);
  }

  _fail(ctx, err) {
    const { res, startedAt, meta, reqCapture } = ctx;
    this.stats.errors += 1;
    if (err && err.errors && err.errors.length) {
      // Node 的 autoSelectFamily 聚合错误：把真实原因拼出来，方便排查
      err.message = err.errors.map((e) => `${e.code || ''} ${e.message}`.trim()).join(' / ');
    }
    const message = `iReq 上游请求失败: ${err && err.message ? err.message : err}`;
    try {
      if (!res.headersSent) {
        res.writeHead(502, { 'content-type': 'text/plain; charset=utf-8' });
        res.end(message);
      } else {
        res.destroy();
      }
    } catch (_) {
      /* noop */
    }

    if (!this.config.capture) return;
    const reqDigest = reqCapture.digest();
    this._record({
      ...meta,
      reqBody: reqDigest.text,
      reqBodyBase64: reqDigest.base64,
      reqBodyTruncated: reqDigest.truncated,
      resHeaders: {},
      resBody: null,
      resSize: 0,
      status: 0,
      statusText: '',
      duration: elapsed(startedAt),
      // 失败也要留下已经走完的阶段：连不上的请求往往就差在 DNS / TCP / TLS 某一段
      timings: ctx.timing ? ctx.timing.finish() : undefined,
      error: String(message),
    }, ctx);
  }

  /**
   * 请求刚进代理就先落一条「进行中」占位记录并推 SSE：
   * 列表、侧栏（设备 / 应用 / 域名 / 接口）在请求发起的那一刻就能看到，
   * 而不是等上游响应收完。响应结束时 _record 复用同一个 id 就地补完，不产生第二行。
   */
  _begin(ctx) {
    if (!this.config.capture) return null;
    const flow = {
      id: randomUUID(),
      ts: Date.now(),
      ...ctx.meta,
      reqBody: '',
      reqSize: 0,
      resHeaders: {},
      resBody: null,
      resSize: 0,
      status: 0,
      statusText: '',
      duration: 0,
      pending: true,
    };
    this.stats.total += 1;
    this._prepare(flow);
    const saved = this.store.add(flow, { persist: false });
    this._afterAdd(saved);
    return saved;
  }

  /** 广播前必须补齐的字段：设备 key / 标签、HTTP 版本 */
  _prepare(flow) {
    // 兜底：任何记录路径（含未来新增的分支）都带上稳定的设备 key / 标签，
    // 这样 SSE 推给控制台的实时流量也能按「本机」筛选，不依赖 UA。
    if (!flow.deviceKey || !flow.deviceLabel) {
      flow.deviceKey = deviceKeyOf(flow.clientIp);
      flow.deviceLabel = deviceLabelOf(flow.clientIp, flow.platform);
    }
    // 筛选条按 HTTP1 / HTTP2 分流：明文请求按 HTTP/1.1 解析，h2 流量在 _handle
    // 的 meta 里已标 HTTP/2.0；CONNECT 透传未解密，版本未知不标。
    if (flow.method !== 'CONNECT' && !flow.httpVersion) flow.httpVersion = 'HTTP/1.1';
  }

  /** 入库后：学习应用名来源、异步回填本机进程名 */
  _afterAdd(flow) {
    // CONNECT 阶段没有 UA：把应用名记到 host / IP 上，后续同域名、同设备的连接
    // 也能被「按应用」的模拟规则命中（手机、模拟器尤其依赖这条兜底）。
    const learned = String(flow.app || '');
    if (learned && !/未知|未识别|unknown/i.test(learned)) {
      if (flow.host) this.appHints.byHost.set(String(flow.host).toLowerCase(), learned);
      if (flow.clientIp) this.appHints.byIp.set(String(flow.clientIp).toLowerCase(), learned);
    }

    // lsof 快照是异步的：连接刚建立时的第一个请求可能还没解析到进程。
    // 拿到结果后回填 + 推 SSE，列表和侧栏里的应用名会自动换成真实 App 名。
    if (
      this.config.processMap !== false &&
      this.processMap.supported &&
      !flow.process &&
      flow.clientPort &&
      ProcessMap.isLocalAddress(flow.clientIp)
    ) {
      this.processMap
        .resolve(flow.clientPort, flow.clientIp)
        .then((proc) => {
          if (!proc || !this.store.get(flow.id)) return;
          flow.app = proc.name;
          flow.appSource = 'process';
          flow.process = {
            pid: proc.pid,
            name: proc.name,
            command: proc.command,
            path: proc.path,
          };
          this.store.touch(flow);
        })
        .catch(() => {});
    }
  }

  /**
   * 记录收尾。带 ctx 且占位记录还在库里时，走 store.finish 就地更新（同一个 id）；
   * 否则是 CONNECT / WebSocket / 模拟阻断这类一次性记录，按老逻辑新增。
   */
  /** 派生列：按当前配置从 body / 响应头里取值，算在 flow 上（列表直接读） */
  _deriveColumns(base, fields) {
    const cols = this.config.derivedColumns;
    if (!cols || !cols.length) return null;
    return applyColumns({ ...base, ...fields }, cols);
  }

  /** 记录完成后过一遍告警规则；命中就抛事件，由控制台广播给所有窗口 */
  _checkAlerts(flow) {
    if (!this.alerts || !flow) return;
    let hits = [];
    try {
      hits = this.alerts.evaluate(flow);
    } catch (_) {
      /* 一条规则写错不能影响抓包 */
      return;
    }
    for (const hit of hits) this.emit('alert', hit);
  }

  /**
   * 记下一次「这个域名成功走通了解密链路」。
   * 同时写回 config（同一引用）并发事件让控制台节流落盘：重启后仍记得「它成功过」。
   * 抽成独立方法，自检可直接覆盖，不必构造整套 store / 规则引擎。
   */
  _noteOkHost(host) {
    const okHost = String(host || '').toLowerCase();
    if (!okHost) return;
    const now = Date.now();
    const isNew = !this._okHosts.has(okHost);
    this._okHosts.set(okHost, now);
    if (!this.config.okHosts || typeof this.config.okHosts !== 'object') this.config.okHosts = {};
    this.config.okHosts[okHost] = now;
    // 只在出现新域名时提示落盘，避免每条 flow 都写文件
    if (isNew) this.emit('ok-hosts', { host: okHost });
  }

  _record(fields, ctx) {
    // 这条请求真的走通了解密链路：记下域名，空闲超时判定时不至于把它误跳过
    const okHost = String((fields && fields.host) || (ctx && ctx.flow && ctx.flow.host) || '').toLowerCase();
    if (okHost && fields && fields.status) this._noteOkHost(okHost);
    if (ctx && ctx.flow) {
      // 主链路一定已有占位记录。它可能刚被「清空」或被挤出环形队列：
      // 这时只丢弃，绝不退化成新增——否则点完清空，在途请求的收尾会把行带回来。
      if (this.store.index.get(ctx.flow.id) !== ctx.flow) return null;
      const derived = this._deriveColumns(ctx.flow, fields);
      if (derived) fields = { ...fields, derived };
      const saved = this.store.finish(ctx.flow, fields) || ctx.flow;
      this._checkAlerts(saved);
      return saved;
    }
    this.stats.total += 1;
    const flow = {
      id: randomUUID(),
      ts: Date.now(),
      ...fields,
    };
    this._prepare(flow);
    const derived = this._deriveColumns(flow, {});
    if (derived) flow.derived = derived;
    const saved = this.store.add(flow);
    this._afterAdd(saved);
    this._checkAlerts(saved);
    return saved;
  }
}

function elapsed(startedAt) {
  return Number((process.hrtime.bigint() - startedAt) / 1000000n);
}

module.exports = {
  ProxyServer,
  decompress,
  isTextual,
  passthroughMatches,
  normalizePassthroughRule,
  classifyTlsFailure,
  shouldSkipIdle,
  mitmScopeOf,
  matchesMitmScope,
  MITM_SCOPE_DEFAULT,
  TLS_IDLE_SKIP_AFTER,
  TLS_AUTO_SKIP_AFTER,
  TLS_FAIL_WINDOW_MS,
  AUTO_SKIP_BURST_WINDOW_MS,
  AUTO_SKIP_BURST_MAX,
  AUTO_SKIP_COOLDOWN_MS,
  classifyTlsFailure,
};
