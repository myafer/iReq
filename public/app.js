'use strict';

/* iReq 控制台 —— 无框架，原生 DOM */

const S = {
  flows: [],
  /* 握手失败的域名（按 host 聚合）：直接出现在主列表，不再藏在设置页 */
  tlsFailures: [],
  /* 跳过解密白名单（服务端持久化）：规则 + 来源 + 透传命中数 */
  passthrough: [],
  ptTotalHits: 0,
  ptSearch: '',
  ptEditing: '',
  ptHighlight: '',
  ptLastKilled: 0,
  selectedId: null,
  selected: null,
  detailTab: 'overview',
  detailSearch: '',
  detailUrlOpen: false,
  /* 详情面板按需打开：没选中请求时不占位，列表吃满宽度 */
  detailOpen: false,
  filter: { q: '', status: '', mocked: false, host: '', ip: '', app: [], route: '' },
  /* 列表排序：'' = 时间倒序（内存队列本来的顺序）。其余见 SORT_LABELS。
   * 排序只在实时列表生效 —— 历史回看是倒序分块读文件，跨块排序得整份读进内存。 */
  sort: localStorage.getItem('reqlite-sort') || '',
  sortDir: localStorage.getItem('reqlite-sort-dir') === 'asc' ? 'asc' : 'desc',
  /* 搜索范围是否包含请求体 / 响应体（默认关：每条 body 最大 2MB，开着筛更慢） */
  inBody: localStorage.getItem('reqlite-search-body') === '1',
  rules: [],
  rulesDir: localStorage.getItem('reqlite-rule-dir') || '', /* 文件树当前选中的目录（'' = 根），跨开关保留 */
  rulesTreeOpen: new Set(JSON.parse(localStorage.getItem('reqlite-rule-dirs') || '[]')),
  rulesTreeError: '',
  rulesActivePath: '', /* 当前打开的规则在树里的路径 */
  /* 行内命名：桌面端没有 window.prompt（Electron 不支持），新建/改名一律在树里就地输入
   * treeRenaming = { path, value }，treeDraft = { dir, type:'dir'|'rule', value } */
  treeRenaming: null,
  treeDraft: null,
  /* 文件树剪贴板：{ mode:'copy'|'cut', path }，粘贴时按 mode 走复制或移动 */
  rulesClip: null,
  ruleFromTree: false, /* 编辑器是否从规则工作区打开（关闭时回到工作区） */
  /* MCP 接入面板：/api/mcp 的视图（含令牌列表与最近审计，绝不含凭据） */
  mcp: null,
  mcpEditing: '',

  mcpSnippet: '',
  /* VSCode 式多标签编辑区：{ key, id, name, dir, data, pane, dirty, fromWorkspace } */
  ruleTabs: [],
  activeRuleTab: null,
  ruleTabSeq: 0,
  loadingRuleTab: false, /* 载入标签时抑制「未保存」标记 */
  showRuleBody: localStorage.getItem('reqlite-rule-show-body') === '1',
  status: {},
  /* 网络模拟规则（会话级，服务端不落盘） */
  networkSim: { enabled: true, latencyMs: 800, kbps: 64, timeoutMs: 30000, rules: [] },
  /* 断点（会话级）：命中的请求 / 响应会挂起，等这个窗口放行 */
  breakEnabled: false,
  breakRules: [],
  /* 待处理队列 + 当前正在编辑的那条 */
  holdQueue: [],
  holdCurrent: null,
  /* 域名映射（配置级，服务端落盘）：命中的请求改发到别的机器 */
  mapEnabled: false,
  mapRules: [],
  /* 派生列（配置级，服务端落盘）：列表右侧多出来的列 */
  columns: [],
  colDraft: [],
  /* 脚本规则（配置级，服务端落盘）：命中时在沙箱里跑用户代码 */
  scripts: { enabled: true, rules: [] },
  scriptDraft: [],
  scriptTemplates: [],
  /* 反向代理（配置级，服务端落盘）：抓打向本机服务的请求 */
  reverse: { enabled: false, port: 8090, target: '', running: false, error: '' },
  /* 脱敏（配置级，服务端落盘）：只影响导出 / MCP / redact=1 的接口 */
  redact: { enabled: true, headers: true, query: true, body: true, pii: false },
  redactView: null,
  redactPreview: null,
  /* 条件告警：规则在服务端，最近触发只在本地（关窗口就没） */
  alertCfg: { enabled: true, rules: [], mutedUntil: 0 },
  alertDraft: [],
  alertList: [],
  alertUnread: 0,
  /* Mock 总开关（会话级）：false 时所有规则整体旁路 */
  mockEnabled: true,
  editingRule: null,
  bodyView: {},
  facets: { hosts: [], apps: [], devices: [], routes: [] },
  bookmarks: [],
  /* 列表分页：内存条数是可配的，磁盘上今天的文件才是全部。
   * cursor 是不透明字符串（内存 id，或 d:<ts>:<字节偏移>），滚到底自动要下一页。 */
  pageCursor: '',
  pageHasMore: false,
  pageLoading: false,
  /* 历史记录：每次「清空」留一条，可改名 / 回看 / 删除。
   * historyView 非空时，主列表看的是那条归档，不再接实时流。 */
  history: [],
  historyStats: { count: 0, bytes: 0 },
  historyView: null,
  historyRenaming: null,
  /* 侧栏折叠态。历史记录是低频入口：默认收起、排在侧栏最下面，
   * 所以默认值里带 'history'；换 -v2 键做一次性迁移，免得老用户本地存的
   * 「展开」把它又顶开（其它分组的折叠状态会重置一次，代价可接受）。 */
  closedGroups: new Set(JSON.parse(localStorage.getItem('reqlite-side-closed-v2') || '[]')),
  /* 显式「展开过」的分组：默认折叠的组（历史记录 / 接口结构）靠它区分
   * 「用户亲手打开」和「从没碰过」，这样改默认值不会跟本地习惯打架 */
  openedGroups: new Set(JSON.parse(localStorage.getItem('reqlite-side-opened') || '[]')),
  /* 接口结构树：与默认展开态相反的目录 key（顶层默认展开，深层默认收起） */
  routeToggled: new Set(JSON.parse(localStorage.getItem('reqlite-route-toggled') || '[]')),
};

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
const ICONS = () =>
  window.ReqLiteIcons || { iconHtml: () => '', deviceHtml: () => '', mount: () => {}, hydrate: () => {} };
let detailEmptyHtml = '';

/* ---------------------------------------------------------------- 字号缩放 */

const SCALE_KEY = 'reqlite-scale';
const SCALE_MIGRATED = 'reqlite-scale-v2'; // 旧基准(1.3)→新基准(1.04)的一次性迁移标记
/* 缩放基准：CSS 变量 1.04 对应界面显示的 100%（= 旧版默认 1.3 的 80%） */
const SCALE_BASE = 1.04;
const SCALE_MIN = 0.73; // ≈70%
const SCALE_MAX = 1.56; // 150%
const SCALE_STEP = 0.05;

function currentScale() {
  const v = Number(document.documentElement.style.getPropertyValue('--ui-scale'));
  return Number.isFinite(v) && v > 0 ? v : SCALE_BASE;
}

function applyScale(value, persist = true) {
  const raw = Math.round(Number(value) * 100) / 100;
  const scale = Math.min(SCALE_MAX, Math.max(SCALE_MIN, Number.isFinite(raw) ? raw : 1));
  document.documentElement.style.setProperty('--ui-scale', String(scale));
  const label = Math.round((scale / SCALE_BASE) * 100) + '%';
  const val = $('#fontVal');
  if (val) val.textContent = label;
  const down = $('#fontDown');
  const up = $('#fontUp');
  if (down) down.disabled = scale <= SCALE_MIN + 1e-9;
  if (up) up.disabled = scale >= SCALE_MAX - 1e-9;
  if (persist) localStorage.setItem(SCALE_KEY, String(scale));
  if (window.ReqLiteJSON) window.ReqLiteJSON.setScale(scale);
  return scale;
}

const esc = (v) =>
  String(v === undefined || v === null ? '' : v).replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])
  );

async function api(path, options = {}) {
  const res = await fetch(path, {
    headers: { 'content-type': 'application/json' },
    ...options,
    body: options.body ? JSON.stringify(options.body) : undefined,
  });
  if (!res.ok) {
    let detail = res.statusText;
    try {
      detail = (await res.json()).error || detail;
    } catch (_) {
      /* ignore */
    }
    throw new Error(detail);
  }
  return res.json();
}

let toastTimer;
let toastHideTimer;
function toast(msg) {
  const el = $('#toast');
  const text = String(msg || '');
  el.textContent = text;
  el.classList.toggle('err', /失败|错误|有误|无法|不可|error|fail/i.test(text));
  el.hidden = false;
  clearTimeout(toastTimer);
  clearTimeout(toastHideTimer);
  requestAnimationFrame(() => el.classList.add('show'));
  const ms = Math.min(3600, Math.max(2000, text.length * 75));
  toastTimer = setTimeout(() => {
    el.classList.remove('show');
    toastHideTimer = setTimeout(() => (el.hidden = true), 220);
  }, ms);
}

function fmtSize(n) {
  if (!n) return '0 B';
  if (n < 1024) return n + ' B';
  if (n < 1024 * 1024) return (n / 1024).toFixed(1) + ' KB';
  if (n < 1024 * 1024 * 1024) return (n / 1024 / 1024).toFixed(2) + ' MB';
  return (n / 1024 / 1024 / 1024).toFixed(2) + ' GB';
}

function fmtTime(ms) {
  if (ms === undefined || ms === null) return '—';
  if (ms < 1000) return ms + 'ms';
  return (ms / 1000).toFixed(2) + 's';
}

function fmtClock(ts) {
  const d = new Date(ts);
  const p = (n) => String(n).padStart(2, '0');
  return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

function statusClass(code) {
  if (!code) return 's0';
  return 's' + String(code)[0];
}

function pretty(body, contentType) {
  if (body === null || body === undefined) return '';
  const t = String(body);
  if (/json/i.test(contentType || '') || /^\s*[[{]/.test(t)) {
    try {
      return JSON.stringify(JSON.parse(t), null, 2);
    } catch (_) {
      return t;
    }
  }
  return t;
}

/* ------------------------------------------------- 代理地址（分段复制） */

/*
 * 顶栏地址是「给手机 / 其它设备配 Wi-Fi 代理」用的，所以默认必须是局域网 IP，
 * 不能是 127.0.0.1（那个地址在手机上指向手机自己）。
 * 页面上所有出现代理地址的地方（顶栏 / 空状态 / 证书弹窗 / 设置）都走这一个来源，
 * 以前各写各的，导致顶栏改了、提示里还是 127。
 */
const ADDR_KEY = 'reqlite-addr-ip';

function addrKind(ip) {
  if (/^192\.168\./.test(ip) || /^10\./.test(ip) || /^172\.(1[6-9]|2\d|3[01])\./.test(ip)) return '局域网';
  if (/^169\.254\./.test(ip)) return '本地链路';
  if (ip === '127.0.0.1') return '本机回环';
  return '其它网卡';
}

function addrCandidates() {
  const st = S.status || {};
  const info = st.lanInfo && st.lanInfo.length
    ? st.lanInfo
    : (st.lan || []).map((ip) => ({ ip, iface: '' }));
  const list = info
    .filter((x) => x && x.ip && !/^127\./.test(x.ip))
    .map((x) => ({ ip: x.ip, label: addrKind(x.ip), iface: x.iface || '' }));
  list.push({ ip: '127.0.0.1', label: '本机回环', iface: 'lo0' });
  return list;
}

function currentAddr() {
  const list = addrCandidates();
  let saved = null;
  try {
    saved = localStorage.getItem(ADDR_KEY);
  } catch (_) {
    /* 隐私模式下 localStorage 不可用，退回内存选择 */
  }
  if (!saved) saved = (S.status && S.status._addrPicked) || null;
  const picked = list.find((x) => x.ip === saved);
  // 没手动选过：优先常见局域网私有网段，其次任意非回环，最后才退回本机回环
  const auto =
    list.find((x) => x.label === '局域网') ||
    list.find((x) => x.ip !== '127.0.0.1') ||
    list[0];
  const chosen = picked || auto || { ip: '127.0.0.1', label: '本机回环', iface: 'lo0' };
  return { ...chosen, port: (S.status && S.status.proxyPort) || 9090 };
}

function addrFull(a) {
  return `${a.ip}:${a.port}`;
}

function renderAddrOptions() {
  const box = $('#addrOptions');
  if (!box) return;
  const cur = currentAddr();
  box.innerHTML = addrCandidates()
    .map(
      (x) => `<button type="button" class="addr-opt ${x.ip === cur.ip ? 'on' : ''}" data-addr="${esc(x.ip)}">
        <span class="ao-tick">${x.ip === cur.ip ? '✓' : ''}</span>
        <span class="ao-ip">${esc(x.ip)}</span>
        <span class="ao-label">${esc(x.label)}${x.iface ? ' · ' + esc(x.iface) : ''}</span>
      </button>`
    )
    .join('');
}

function applyAddr() {
  const a = currentAddr();
  const full = addrFull(a);
  const ipEl = $('#addrIp');
  const portEl = $('#addrPort');
  if (!ipEl || !portEl) return;
  ipEl.textContent = a.ip;
  portEl.textContent = String(a.port);
  ipEl.title = `复制 IP ${a.ip}（Wi-Fi 代理的「服务器」）`;
  portEl.title = `复制端口 ${a.port}（Wi-Fi 代理的「端口」）`;
  $('#addrCopyAll').title = `复制完整地址 ${full}`;
  $('#addrPick').title = `切换地址，当前：${a.label} ${a.ip}（多网卡 / 本机回环）`;
  $('#addrBox').title = `${a.label} · ${full}｜点 IP / 端口分别复制，点复制图标复制完整地址，▾ 切换地址`;

  // 其它位置跟随同一个地址；元素可能被 renderList / openModal 重建，所以每次都查
  const sync = (id, text) => {
    const el = $(id);
    if (el) el.textContent = text;
  };
  sync('#emptyProxy', full);
  sync('#caMobileProxy', full);
  sync('#caUrl', `http://${full}/`);
  $$('[data-guide-proxy]').forEach((el) => (el.textContent = full));
  $$('[data-guide-url]').forEach((el) => (el.textContent = `http://${full}/`));
  sync('#stAddrFull', full);
  sync('#stAddrKind', `${a.label}${a.iface ? ' · ' + a.iface : ''}`);
  sync(
    '#stAddrTip',
    a.ip === '127.0.0.1'
      ? '当前是本机回环：只适合抓这台 Mac 自己的流量。手机请点顶栏 ▾ 切回局域网 IP。'
      : `手机 Wi-Fi 代理：服务器 ${a.ip}、端口 ${a.port}；证书安装页 http://${full}/`
  );
  renderAddrOptions();
  if (typeof renderDock === 'function') renderDock();
}

async function copyAddr(which) {
  const a = currentAddr();
  const text = which === 'ip' ? a.ip : which === 'port' ? String(a.port) : addrFull(a);
  let ok = false;
  try {
    await navigator.clipboard.writeText(text);
    ok = true;
  } catch (_) {
    // 非安全上下文或剪贴板权限被拒时降级
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.cssText = 'position:fixed;top:0;left:0;opacity:0';
    document.body.appendChild(ta);
    ta.select();
    try {
      ok = document.execCommand('copy');
    } catch (_) {
      /* noop */
    }
    ta.remove();
  }
  toast(ok ? `已复制 ${which === 'all' ? '完整地址' : which === 'ip' ? 'IP' : '端口'}：${text}` : '复制失败，请手动选中地址');
  return ok;
}

function toggleAddrMenu(force) {
  const m = $('#addrMenu');
  const btn = $('#addrPick');
  if (!m || !btn) return;
  const show = force === undefined ? m.hidden : force;
  m.hidden = !show;
  btn.setAttribute('aria-expanded', String(show));
  if (show) renderAddrOptions();
}

/* ------------------------------------------------------------- 状态/列表 */

async function loadStatus() {
  try {
    const st = await api('/api/status');
    S.status = st;
    $('#dot').className = 'dot on';
    $('#connText').textContent = '监听中';
    $('#capture').checked = st.capture;
    $('#ruleCount').textContent = st.rules;
    S.mockEnabled = st.mockEnabled !== false;
    S.networkSim = normalizeNetSim(st.networkSim);
    syncNetBadge();
    // 断点：刷新页面后角标与开关要跟服务端一致；有挂起的把队列补回来
    if (st.breakpoints) {
      S.breakEnabled = !!st.breakpoints.enabled;
      S.breakRules = st.breakpoints.rules || [];
      if (st.breakpoints.pending) {
        try {
          const cfg = await api('/api/breakpoints');
          S.holdQueue = cfg.pending || [];
        } catch (_) {
          /* 拉不到就只显示计数 */
        }
        syncBreakBadge();
      }
    }
    applyAddr();
    renderDock();
    renderUpdate(st.update);
    return st;
  } catch (err) {
    $('#dot').className = 'dot off';
    $('#connText').textContent = '未连接';
    return null;
  }
}

/** 顶栏「有新版」徽标 + 设置面板「更新」卡片 */
function renderUpdate(u) {
  S.update = u || S.update || null;
  const badge = $('#updBadge');
  if (badge) {
    if (S.update && S.update.hasUpdate && S.update.latest) {
      badge.hidden = false;
      badge.href = S.update.latest.url;
      $('#updBadgeVer').textContent = 'v' + S.update.latest.version;
    } else {
      badge.hidden = true;
    }
  }
  const stateBadge = $('#updStateBadge');
  if (stateBadge) {
    if (!S.update || S.update.enabled === false) stateBadge.textContent = '已关闭';
    else if (S.update.checking) stateBadge.textContent = '检查中…';
    else if (S.update.hasUpdate) stateBadge.textContent = `有新版 v${S.update.latest.version}`;
    else stateBadge.textContent = '已是最新';
  }
  const text = $('#updStatusText');
  if (text) {
    if (S.update && S.update.error) text.textContent = `上次检查失败：${S.update.error}（工具会自动走自家代理重试）`;
    else if (S.update && S.update.hasUpdate)
      text.textContent = `当前 v${S.update.current}，最新 v${S.update.latest.version}，点「前往下载」获取。`;
    else if (S.update && S.update.checkedAt)
      text.textContent = `当前 v${S.update.current}，已是最新。上次检查 ${new Date(S.update.checkedAt).toLocaleString()}。`;
    else text.textContent = '自动检查 GitHub Releases';
  }
  const go = $('#updGoRelease');
  if (go) {
    go.hidden = !(S.update && S.update.hasUpdate && S.update.latest);
    if (S.update && S.update.latest) go.href = S.update.latest.url;
  }
  // 「自动检查更新」勾选框跟配置走：原来只渲染了文案，勾选状态没人管，
  // 结果是明明开着也显示未勾选（设置卡片挪出折叠区后才被看见）
  const auto = $('#updAuto');
  if (auto && S.update && typeof S.update.enabled === 'boolean') auto.checked = S.update.enabled;
}

/* 一页取多少条：够填满一屏半，滚到底再要下一批，用户感觉不到在「翻页」 */
const PAGE_SIZE = 200;
/** 列表最多留住多少行：实时流会一直往队头插，不封顶 DOM 会越滚越卡 */
const LIVE_MAX = 1000;
/** 距离底部这么近就预取，等到真到底再加载会看到空白 */
const PAGE_PREFETCH_PX = 500;

function flowFilterParams() {
  const params = new URLSearchParams();
  if (S.filter.q) params.set('q', S.filter.q);
  if (S.filter.status) params.set('status', S.filter.status);
  if (S.filter.mocked) params.set('mocked', '1');
  for (const key of ['host', 'ip', 'route']) {
    if (S.filter[key]) params.set(key, S.filter[key]);
  }
  // 应用是多选（侧栏勾选），逗号分隔传给服务端
  if (S.filter.app.length) params.set('app', S.filter.app.join(','));
  // 排序与「搜正文」只影响实时列表；历史回看不要带，服务端会按时间倒序给
  if (S.sort && !S.historyView) {
    params.set('sort', S.sort);
    params.set('dir', S.sortDir);
  }
  if (S.inBody && S.filter.q) params.set('body', '1');
  return params;
}

/* ---------------------------------------------------------------- 排序 */

/* 提示行文案用（「已按耗时排序 · 共 N 条」） */
const SORT_NAME = { duration: '耗时', size: '大小', status: '状态' };

/** 排序改动统一走这里：切排序一律先降序，点同一项再翻向，再点回默认时间序 */
function setSort(key, { toggleDirOnly = false } = {}) {
  if (S.historyView) {
    toast(netTr('历史回看按时间倒序，先回到实时再排序'));
    return;
  }
  if (!key || key === 'time') {
    S.sort = '';
    S.sortDir = 'desc';
  } else if (S.sort !== key) {
    S.sort = key;
    S.sortDir = 'desc';
  } else if (toggleDirOnly) {
    S.sortDir = S.sortDir === 'desc' ? 'asc' : 'desc';
  } else if (S.sortDir === 'desc') {
    S.sortDir = 'asc';
  } else {
    // 三态循环：降序 → 升序 → 取消（回到时间倒序）
    S.sort = '';
    S.sortDir = 'desc';
  }
  localStorage.setItem('reqlite-sort', S.sort);
  localStorage.setItem('reqlite-sort-dir', S.sortDir);
  syncSortUi();
  loadFlows();
}

function syncSortUi() {
  const cur = S.sort || 'time';
  // 历史回看固定时间倒序，排序状态只是实时列表的偏好，回看时不能装成「已排序」
  const liveSort = S.historyView ? '' : S.sort;
  for (const b of $$('#sortCtl [data-sort]')) {
    b.classList.toggle('on', (cur === b.dataset.sort) && !S.historyView);
    const ind = b.querySelector('.sort-ind');
    if (ind) ind.textContent = liveSort && liveSort === b.dataset.sort ? (S.sortDir === 'asc' ? '↑' : '↓') : '';
  }
  for (const th of $$('.listhead [data-sort]')) {
    const active = !!liveSort && liveSort === th.dataset.sort;
    th.classList.toggle('on', active);
    const ind = th.querySelector('.sort-ind');
    if (ind) ind.textContent = active ? (S.sortDir === 'asc' ? '↑' : '↓') : '';
  }
  // 搜索框的「body」开关
  const sb = $('#searchBody');
  if (sb) {
    sb.classList.toggle('on', S.inBody);
    sb.setAttribute('aria-pressed', S.inBody ? 'true' : 'false');
  }
  // 排序模式下后端一次给全，不会有下一页；提示行的文案由 syncListMore 按 S.sort 决定
  syncListMore();
}

async function loadFlows() {
  if (S.historyView) return loadHistoryFlows(S.historyView);
  const params = flowFilterParams();
  params.set('limit', String(PAGE_SIZE));
  try {
    const data = await api('/api/flows/page?' + params.toString());
    S.flows = data.flows || [];
    S.pageCursor = data.nextCursor || '';
    S.pageHasMore = !!data.hasMore;
  } catch (_) {
    S.flows = [];
    S.pageCursor = '';
    S.pageHasMore = false;
  }
  renderList();
  if (S.selectedId && !S.flows.some((f) => f.id === S.selectedId)) {
    // 过滤后不在这批里，保留详情但不高亮
    $$('.row').forEach((r) => r.classList.remove('sel'));
  }
}

/** 打开一条历史：把主列表切到「回看」模式，实时流暂时不进列表 */
async function openHistory(item) {
  if (!item) return;
  S.historyView = item;
  S.selectedId = null;
  S.selected = null;
  S.flows = [];
  S.pageCursor = '';
  S.pageHasMore = false;
  syncHistBar();
  syncSortUi();
  renderList();
  await loadHistoryFlows(item);
  // 侧栏的历史分组高亮跟着走
  renderSide();
}

async function loadHistoryFlows(item) {
  const params = flowFilterParams();
  params.set('limit', String(PAGE_SIZE));
  try {
    const data = await api(`/api/history/${encodeURIComponent(item.id)}/flows?` + params);
    S.flows = data.flows || [];
    S.pageCursor = data.nextCursor || '';
    S.pageHasMore = !!data.hasMore;
    if (data.item) {
      S.historyView = data.item;
      // 条数是打开时才数出来的，顺手更新侧栏那一行
      const row = S.history.find((x) => x.id === data.item.id);
      if (row) row.count = data.item.count;
    }
  } catch (err) {
    S.flows = [];
    S.pageCursor = '';
    S.pageHasMore = false;
    toast(err.message || '历史记录读取失败');
  }
  syncHistBar();
  renderList();
}

/** 回到实时视图 */
function backToLive() {
  if (!S.historyView) return;
  S.historyView = null;
  S.selectedId = null;
  S.selected = null;
  syncHistBar();
  syncSortUi();
  renderSide();
  loadFlows();
}

/**
 * 列表上方偶尔会多出「正在查看历史 / 对比基准」两条提示（只属于列表区）。
 * 它们会把列表表头往下推，分组栏标题就会跟着错位 —— 这里把同样的高度补给边栏，
 * 让两栏的第一行永远在同一条线上。
 */
function syncSideHeadOffset() {
  if (NARROW.matches) {
    document.documentElement.style.removeProperty('--side-pre');
    return;
  }
  let h = 0;
  for (const id of ['#histBar', '#cmpBar']) {
    const el = $(id);
    if (el && !el.hidden) h += el.getBoundingClientRect().height;
  }
  document.documentElement.style.setProperty('--side-pre', Math.round(h) + 'px');
}

function syncHistBar() {
  const bar = $('#histBar');
  if (!bar) return;
  const item = S.historyView;
  bar.hidden = !item;
  syncSideHeadOffset();
  if (!item) return;
  const name = $('#histBarName');
  if (name) name.textContent = item.name;
  const meta = $('#histBarMeta');
  if (meta) {
    // 时间放 title：列表区不宽，挤在一行会把「条数 · 大小」截成省略号
    const n = item.count == null ? S.flows.length : item.count;
    meta.textContent = `${n} 条 · ${fmtSize(item.bytes)}`;
    meta.title = new Date(item.createdAt || Date.now()).toLocaleString();
  }
}

/** 把「加载更多」的尾巴画出来：无感加载靠它给一点点反馈，不打断阅读 */
function syncListMore() {
  const list = $('#list');
  if (!list) return;
  let el = list.querySelector('.list-more');
  const rows = list.querySelectorAll('.row').length;
  // 排序模式：全量重排后没有「下一页」概念，这行改成状态说明（否则用户会一直往下滑等加载）
  // 历史回看不参与排序，仍按「往下滑继续加载」显示
  const sorted = !!S.sort && !S.historyView;
  if (!rows || (!sorted && !S.pageHasMore && !S.pageLoading)) {
    if (el) el.remove();
    return;
  }
  if (!el) {
    el = document.createElement('div');
    el.className = 'list-more';
    list.appendChild(el);
  } else if (el !== list.lastElementChild) {
    list.appendChild(el);
  }
  el.classList.toggle('is-sorted', sorted);
  el.textContent = S.pageLoading
    ? '载入中…'
    : sorted
      ? `已按${SORT_NAME[S.sort] || ''}排序 · 共 ${rows} 条`
      : S.historyView
        ? '向下滚动继续加载'
        : '向下滚动加载更早的请求';
}

async function loadMoreFlows() {
  if (S.pageLoading || !S.pageHasMore || !S.pageCursor) return;
  S.pageLoading = true;
  syncListMore();
  try {
    const params = flowFilterParams();
    params.set('limit', String(PAGE_SIZE));
    params.set('cursor', S.pageCursor);
    const url = S.historyView
      ? `/api/history/${encodeURIComponent(S.historyView.id)}/flows?` + params.toString()
      : '/api/flows/page?' + params.toString();
    const data = await api(url);
    const more = data.flows || [];
    const known = new Set(S.flows.map((f) => f.id));
    const fresh = more.filter((f) => !known.has(f.id));
    S.flows.push(...fresh);
    S.pageCursor = data.nextCursor || '';
    S.pageHasMore = !!data.hasMore;
    if (fresh.length) appendRows(fresh);
  } catch (_) {
    S.pageHasMore = false;
  } finally {
    S.pageLoading = false;
    syncListMore();
    const list = $('#list');
    if (list) $('#count').textContent = `${list.children.length - (list.querySelector('.list-more') ? 1 : 0)} 条`;
  }
}

/** 追加到列表尾部（不能整表重绘：滚动位置和已加载的几百行经不起折腾） */
function appendRows(flows) {
  const list = $('#list');
  if (!list) return;
  const html = flows.map(rowHtml).join('');
  const more = list.querySelector('.list-more');
  if (more) more.insertAdjacentHTML('beforebegin', html);
  else list.insertAdjacentHTML('beforeend', html);
  syncListMore();
}

/* 列表渲染：结构性变化（筛选/搜索/清空）整表重绘；SSE 来的新记录/补丁只动对应行。
 * 以前每条流量都 innerHTML 整表 800 行，高频抓包会掉帧、滚动位置和 hover 状态一起抖。 */
let renderPending = false;
let renderFullQueued = false;
const pendingAdds = [];
const pendingPatches = [];

function queueRenderFrame() {
  if (renderPending) return;
  renderPending = true;
  requestAnimationFrame(() => {
    renderPending = false;
    if (renderFullQueued) {
      renderFullQueued = false;
      pendingAdds.length = 0;
      pendingPatches.length = 0;
      renderList();
    } else {
      applyFlowDelta();
    }
  });
}

function scheduleRender() {
  renderFullQueued = true;
  pendingAdds.length = 0;
  pendingPatches.length = 0;
  queueRenderFrame();
}

function scheduleFlowAdd(flow) {
  if (renderFullQueued) return; // 本帧会整表重绘，S.flows 里已经包含它
  pendingAdds.push(flow);
  queueRenderFrame();
}

function scheduleFlowPatch(flow) {
  if (renderFullQueued) return;
  pendingPatches.push(flow);
  queueRenderFrame();
}

function applyFlowDelta() {
  const list = $('#list');
  const adds = pendingAdds.splice(0);
  const patches = pendingPatches.splice(0);
  if (!adds.length && !patches.length) return;
  const prevTop = list.scrollTop;
  const prevHeight = list.scrollHeight;

  if (adds.length) {
    // 到达顺序是旧→新，逐个 prepend 后正好和 S.flows（新→旧）对齐。
    // 顶部若有握手失败诊断行，要插在它们后面，别把诊断行挤下去。
    let html = '';
    for (const f of adds) html = rowHtml(f) + html;
    const tlsRows = $$('.row.tls', list);
    const anchor = tlsRows.length ? tlsRows[tlsRows.length - 1] : null;
    if (anchor) anchor.insertAdjacentHTML('afterend', html);
    else list.insertAdjacentHTML('afterbegin', html);
    // 已加载的行数与 S.flows 对齐：实时流不能无限撑大 DOM，
    // 超出的从尾部摘掉（那些属于已经翻过去的老分页，往上滚还在）
    const rows = list.querySelectorAll('.row:not(.tls)').length;
    let extra = rows - S.flows.length;
    while (extra-- > 0) {
      const tail = [...list.children].reverse().find((el) => !el.classList.contains('list-more'));
      if (!tail || tail.classList.contains('tls')) break;
      tail.remove();
    }
  }
  for (const f of patches) {
    const row = list.querySelector(`.row[data-id="${f.id}"]`);
    if (!row) continue;
    const tmp = document.createElement('div');
    tmp.innerHTML = rowHtml(f);
    const next = tmp.firstElementChild;
    if (!next) continue;
    if (row.classList.contains('sel')) next.classList.add('sel');
    row.replaceWith(next);
  }
  $('#count').textContent = `${list.querySelectorAll('.row').length} 条`;
  $('#listEmpty').hidden = list.children.length > 0;
  // 顶部插入会把旧内容往下推：不在顶部时补偿高度，视觉上不跳
  if (prevTop > 0) list.scrollTop = prevTop + (list.scrollHeight - prevHeight);
}

/** 筛选条单选判断：与服务端 store.filter 的 status 语义保持一致（新增协议/内容/状态码分组） */
function matchStatusUi(f, status) {
  if (!status) return true;
  const st = Number(f.status) || 0;
  const ct = String(f.resContentType || '').toLowerCase();
  switch (status) {
    case 'error':
      return st >= 400 || !!f.error;
    case 'ok':
      return st >= 200 && st < 400;
    case 'json':
      return ct.includes('json');
    case 'http':
      return f.scheme === 'http';
    case 'https':
      return f.scheme === 'https';
    case 'ws':
      return !!f.ws;
    case 'sse':
      return ct.includes('text/event-stream');
    case 'http1':
      return String(f.httpVersion || '').toUpperCase().startsWith('HTTP/1');
    case 'http2':
      return String(f.httpVersion || '').toUpperCase().startsWith('HTTP/2');
    case 'xml':
      return ct.includes('xml') && !ct.includes('html');
    case 'html':
      return ct.includes('html');
    case 'js':
      return /javascript|ecmascript/.test(ct);
    case 'text':
      return ct.startsWith('text/') && !/html|javascript|ecmascript|event-stream/.test(ct);
    case 'image':
      return ct.startsWith('image/');
    case 'media':
      return ct.startsWith('audio/') || ct.startsWith('video/');
    case 'binary':
      return (
        !!ct &&
        !ct.startsWith('text/') &&
        !/json|xml|html|javascript|ecmascript|event-stream|image\/|audio\/|video\//.test(ct)
      );
    case '1xx':
      return st >= 100 && st < 200;
    case '2xx':
      return st >= 200 && st < 300;
    case '3xx':
      return st >= 300 && st < 400;
    case '4xx':
      return st >= 400 && st < 500;
    case '5xx':
      return st >= 500 && st < 600;
    default:
      // 与服务端 matchStatus 保持一致：具体状态码精确匹配
      return /^\d{3}$/.test(status) ? st === Number(status) : true;
  }
}

function renderList() {
  const list = $('#list');
  const prevTop = list.scrollTop;
  const tlsOnly = S.filter.status === 'tls';
  // 默认「全部」视图把诊断行置顶；一旦用了搜索 / 侧栏 / 错误 / JSON / Mock 筛选，
  // 就只按条件渲染真实流量，免得诊断行混进筛选结果里说不清。
  const tlsRows = tlsOnly || tlsInDefaultView() ? tlsVisible() : [];
  if (tlsOnly) {
    list.innerHTML = tlsRows.map(tlsRowHtml).join('');
  } else if (tlsRows.length) {
    const merged = [
      ...tlsRows.map((f) => ({ ts: Number(f.lastAt) || 0, html: tlsRowHtml(f) })),
      ...S.flows.map((f) => ({ ts: Number(f.startedAt || f.ts || f.time) || 0, html: rowHtml(f) })),
    ];
    merged.sort((a, b) => b.ts - a.ts);
    list.innerHTML = merged.map((x) => x.html).join('');
  } else {
    list.innerHTML = S.flows.map(rowHtml).join('');
  }
  list.scrollTop = prevTop;
  $('#count').textContent = `${list.children.length} 条`;
  const empty = $('#listEmpty');
  empty.hidden = list.children.length > 0;
  if (!list.children.length) {
    const filtering =
      activeFilterKeys().length > 0 || !!S.filter.status || !!S.filter.mocked || !!S.filter.q;
    const title = empty.querySelector('.empty-title');
    const hint = empty.querySelector('.empty-hint');
    if (title)
      title.textContent = S.historyView
        ? filtering
          ? '这条历史里没有匹配的请求'
          : '这条历史里没有流量'
        : tlsOnly
          ? '没有握手失败的域名'
          : filtering
            ? '没有匹配的请求'
            : '还没有流量';
    if (hint) {
      const a = currentAddr();
      hint.innerHTML = S.historyView
        ? '这条归档是空的。点上方「回到实时」继续抓包。'
        : tlsOnly
          ? '客户端不信任根证书、或端口跑的不是 HTTP 时，连不上的域名会实时出现在这里。'
          : filtering
            ? '换个条件，或点上方已选筛选的 × 取消。'
            : S.config && S.config.mitmScope && S.config.mitmScope.mode !== 'all'
              ? `<b>默认只解密你指定的域名 / 应用</b>：现在还没命中，所以 HTTPS 都是隧道（列表里能看到域名，但没有明文）。<br>在「设置 › 高级设置 › 解密范围」里加上要抓的域名或应用，或者点隧道那行详情里的「解密这个域名」。HTTP 明文不受此限制。`
            : S.localProxy && S.localProxy.ours
              // 已经接管却没流量，九成是「老连接还在跑」：代理只对新建连接生效，
              // App 的连接池 / 长连接不会因为系统代理变了就切过去
              ? `<b>代理已接管，但还没看到请求</b>：代理只对「新建连接」生效，App 里已有的 keep-alive / 长连接不会自动切过来 —— 把 App 杀掉重开（或切一次飞行模式 / Wi-Fi）再操作，模拟器里的 App 也一样。<br>` +
                `<b>抓手机 / 其它设备</b>：Wi-Fi 代理指向 <code id="emptyProxy">${esc(addrFull(a))}</code>，然后重启那个 App。`
              : `<b>抓本机</b>：右上「设置 › 本机抓包」一键接管系统代理（顶栏也有快捷入口）；<br>` +
                `<b>抓手机 / 其它设备</b>：Wi-Fi 代理指向 <code id="emptyProxy">${esc(addrFull(a))}</code>（IP / 端口可在顶栏分别复制），然后刷新页面。`;
    }
  }
  const sel = list.querySelector(`.row[data-id="${S.selectedId}"]`);
  if (sel) sel.classList.add('sel');
  syncListMore();
}

function rowHtml(f) {
  const p = f.path || f.url || '';
  const trSim = (s) =>
    window.ReqLiteI18N && window.ReqLiteI18N.isEn() ? window.ReqLiteI18N.t(s, true) : s;
  const badges = [
    f.note
      ? `<span class="tag note" title="${esc(f.note)}">${window.ReqLiteI18N && window.ReqLiteI18N.isEn() ? 'NOTE' : '备注'}</span>`
      : '',
    f.mocked ? '<span class="tag mock">MOCK</span>' : '',
    f.replayOf ? '<span class="tag replay">REPLAY</span>' : '',
    f.ws ? '<span class="tag">WS</span>' : '',
    // 映射过的请求：目标地址放 title，列表里只占一个字
    f.mapped ? `<span class="tag mapped" title="这条请求被改发到 ${esc(f.mapped)}">映射</span>` : '',
    f.imported ? '<span class="tag" title="从 HAR 文件导入，不是本机抓的">HAR</span>' : '',
    f.reverse
      ? `<span class="tag rev" title="${window.ReqLiteI18N && window.ReqLiteI18N.isEn() ? 'Received by reverse proxy' : '反向代理收到的请求（服务端被动接收）'}">${
          window.ReqLiteI18N && window.ReqLiteI18N.isEn() ? 'REV' : '反向'
        }</span>`
      : '',
    f.scripted && f.scripted.length
      ? `<span class="tag script" title="${esc(
          f.scripted.map((s) => `${s.name || '脚本'}${s.error ? '：' + s.error : ''}`).join('\n')
        )}">SCRIPT</span>`
      : '',
    f.tunneled ? '<span class="tag tunnel">透传</span>' : '',
    f.simMode
      ? `<span class="tag sim ${esc(f.simMode)}">${esc(trSim(NET_MODES[f.simMode] || f.simMode))}</span>`
      : '',
  ]
    .filter(Boolean)
    .join(' ');
  // 请求刚发出、上游还没回：状态列显示「…」而不是 0/—，行带 pending 呼吸态
  const stText = f.error ? 'ERR' : f.pending ? '…' : f.status || '—';
  // 导入的流量来源固定是「HAR 导入」，每行都写一遍很吵，用 HAR 徽标代替
  const appName = f.imported ? '' : f.app && f.app !== f.host ? f.app : '';
  const hostPart = esc(f.host);
  const appPart = appName ? ` · ${ICONS().iconHtml(appName, 'xs')}${esc(appName)}` : '';
  // 单行列表里域名被省略号截断是常态：完整值在 title 里（悬停即看），
  // 不再做「点域名展开」—— 行中间就是域名，一点就展开会让人选不中行。
  const sub = `<span class="hl">${hostPart}${appPart}</span>`;
  const markCls = f.color ? ` mark-${esc(f.color)}` : '';
  const pin = f.pinned ? '<span class="pin" title="已标记重点">★</span>' : '';
  return `<div class="row${f.pending ? ' pending' : ''}${markCls}" data-id="${f.id}"${
    f.note ? ` title="${esc(f.note)}"` : ''
  }>
    <span class="m ${esc(f.method)}">${esc(f.method)}</span>
    <span class="cellurl">
      <div class="p">${pin}${esc(p)}</div>
      <div class="h" title="${esc(f.host)}${appName ? ' · ' + esc(appName) : ''}">${sub}${badges}</div>
    </span>
    <span class="st ${statusClass(f.status)}">${esc(stText)}</span>
    <span class="tm ${f.duration > 800 ? 'slow' : ''}">${
      f.pending || f.duration === undefined
        ? ''
        : timingBar(f) + `<span class="tmv">${fmtTime(f.duration)}</span>`
    }</span>
    ${activeExtraCols()
      .map((c) => {
        const val = c.render(f);
        return `<span class="c-xcol ${c.cls || ''}" title="${esc(c.title ? c.title(f) : val)}">${esc(val)}</span>`;
      })
      .join('')}
    ${(S.columns || [])
      .map((c) => `<span class="c-dcol" title="${esc(c.name)}">${esc((f.derived || {})[c.id] || '')}</span>`)
      .join('')}
  </div>`;
}

/* ---------------------------------------------- 列表行里的长域名：折叠 / 展开 */

/** 真被截断了才允许展开（用 scrollWidth 判定，换字体 / 缩放都准） */
/** 单行列表里域名可能被省略号截断：只标记 data-trunc 供样式/排查用，
 *  完整值在 .h 的 title 上（悬停即看）。不再提供点击展开，避免误触选不中行。 */
function markHostOverflow(row) {
  if (!row) return;
  const hl = row.querySelector('.cellurl .h .hl');
  if (!hl) return;
  if (hl.scrollWidth > hl.clientWidth + 1) row.dataset.trunc = '1';
  else delete row.dataset.trunc;
}

/** 展开 / 收起：展开后换行显示完整域名，行长跟着变，再点收起 */
function toggleHostExpand(row) {
  row.classList.toggle('host-open');
  markHostOverflow(row);
}

/* -------------------------------------------------- 握手失败（连接层诊断行）
 * 这类事件发生在 TLS 握手阶段，连 HTTP 请求都没发出来，不能算一条 flow：
 * 不进 store、不进 HAR 导出、也不参与统计。按域名聚合成一行放进主列表，
 * 证书固定的 App 疯狂重试时只更新次数，不会把列表刷屏。 */
const TLS_ROW_PREFIX = 'tls:';

/* 握手失败原因：后端按底层 TLS 报错分类，这里把「客户端不认证书」这种万能说法拆开。
 * 实测 Apple 账号类域名经常是「只接受 h2、代理只给 http/1.1」，跟证书装没装无关。 */
const TLS_REASONS = {
  alpn: {
    short: '客户端只接受 HTTP/2',
    detail: '客户端（常见于系统服务）只接受 HTTP/2，而解密通道只提供 HTTP/1.1，ALPN 协商不上会被直接拒绝。这类域名无法解密，连续失败两次后会自动改为原样透传。',
  },
  untrusted: {
    short: '客户端不信任代理签发的证书',
    detail: '客户端校验代理签发的证书失败：证书固定 / App 自带校验，或根证书没被信任。系统服务即使装了根证书也常不认，连续失败两次后会自动改为原样透传。',
  },
  reset: {
    short: '客户端在握手阶段直接断开',
    detail: '连接在 TLS 握手完成前被客户端重置，通常是它收到代理证书后立即拒绝（证书固定），或要求双向 TLS 客户端证书。',
  },
  'non-http': {
    short: '端口跑的不是 HTTP',
    detail: '客户端发来的不是 HTTP/1.1 报文（私有协议 / HTTP/2 帧），代理无法解析。',
  },
  'no-request': {
    short: '握手未完成，也没有 HTTP 请求',
    detail: '客户端在 TLS 握手阶段就断开了，一个 HTTP 请求都没发出来。最常见是它不信任代理签发的证书（证书固定 / 系统服务自带校验）；连续失败两次后会自动改为原样透传。',
  },
  idle: {
    short: '空闲连接超时（没开始握手）',
    detail: '客户端连上代理后一直没发 ClientHello 就超时了 —— Apple 系 App 的「预连接 / 探测」很常见，本质上不是解密失败。这个域名**从没解密成功过**的话，连续 3 次后会自动改成原样透传（App 恢复正常，只是看不到它的明文）；如果同一域名平时能正常抓到明文，就永远不会自动跳过，这一条点 ✕ 忽略即可。',
  },
  other: {
    short: '其它连接层失败',
    detail: '没能归到具体原因。它不会自动跳过解密 —— 自动跳过只针对「重试也没用」的几类（不认证书 / 只接受 h2 / 握手完没请求 / 非 HTTP），免得把一次网络抖动固化成「这个域名永远看不到明文」。一直失败的话，可以手动点「跳过解密」。',
  },
};

function tlsReason(code) {
  return TLS_REASONS[code] || TLS_REASONS.other;
}

function tlsVisible() {
  return S.tlsFailures.slice().sort((a, b) => (b.lastAt || 0) - (a.lastAt || 0));
}

function tlsInDefaultView() {
  return !S.filter.status && !S.filter.mocked && activeFilterKeys().length === 0;
}

function syncTlsBadge() {
  const b = $('#tlsCount');
  if (!b) return;
  // 角标仍然数全部记录（它是「有多少条诊断」的入口），但行内文案会区分
  // 「空闲连接超时（非故障）」，用户点进去不会误以为域名坏了
  b.hidden = S.tlsFailures.length === 0;
  b.textContent = String(S.tlsFailures.length);
}

function tlsRowHtml(f) {
  const skipped = !!f.skipped;
  const badge = skipped ? `<span class="tag skip">${esc(netTr('跳过解密'))}</span>` : '';
  const n = Number(f.count) || 1;
  const head = skipped
    ? `${n} 次失败后自动透传`
    : f.reason === 'idle'
      ? `${n} 次空闲连接超时（非故障）`
      : `${n} 次握手失败`;
  return `<div class="row tls${skipped ? ' skipped' : ''}" data-id="${esc(TLS_ROW_PREFIX + f.host)}">
    <span class="m tls">TLS</span>
    <span class="cellurl">
      <div class="p">${esc(f.host)}</div>
      <div class="h">${badge}<span class="hl">${head}</span><span class="hint">${esc(netTr(tlsReason(f.reason).short))}</span><button class="tls-dismiss" data-tls-dismiss="${esc(f.host)}" title="${esc(netTr('忽略这条提醒'))}" aria-label="${esc(netTr('忽略这条提醒'))}">✕</button></div>
    </span>
    <span class="st ${skipped ? 'skip' : 'fail'}">${skipped ? 'SKIP' : 'FAIL'}</span>
    <span class="tm">${fmtClock(f.lastAt)}</span>
  </div>`;
}

function upsertTlsFailure(rec) {
  if (!rec || !rec.host) return;
  const i = S.tlsFailures.findIndex((f) => f.host === rec.host);
  if (i >= 0) S.tlsFailures[i] = rec;
  else S.tlsFailures.unshift(rec);
  syncTlsBadge();
  // 诊断行数很少、变化也不频繁，整表重绘比再维护一套增量逻辑可靠
  scheduleRender();
}

/**
 * 撤掉「已解决」的握手失败诊断行：加入跳过解密 / 握手恢复 / 手动忽略都走这里。
 * rules 可以是具体域名，也可以是 *.example.com 这样的规则（一并清掉子域）。
 */
function removeTlsFailures(rules) {
  const list = (Array.isArray(rules) ? rules : [rules])
    .map((s) => String(s || '').trim().toLowerCase().replace(/^\*?\./, ''))
    .filter(Boolean);
  if (!list.length) return 0;
  const hit = (host) => {
    const h = String(host || '').toLowerCase();
    return list.some((r) => h === r || h.endsWith('.' + r));
  };
  const gone = S.tlsFailures.filter((f) => hit(f.host));
  if (!gone.length) return 0;
  S.tlsFailures = S.tlsFailures.filter((f) => !hit(f.host));
  syncTlsBadge();
  if (gone.some((f) => S.selectedId === TLS_ROW_PREFIX + f.host)) {
    closeDetail();
  }
  scheduleRender();
  return gone.length;
}

/** 诊断行右侧 ✕：忽略这一条（服务端一并删除，刷新页面也不会回来） */
async function dismissTlsFailure(host) {
  removeTlsFailures(host);
  try {
    await api('/api/diagnostics?host=' + encodeURIComponent(host), { method: 'DELETE' });
  } catch (_) {
    /* 本地已撤掉即可，服务端清不掉不影响本次会话 */
  }
}

async function loadTlsFailures() {
  try {
    const d = await api('/api/diagnostics');
    S.tlsFailures = Array.isArray(d.tlsFailures) ? d.tlsFailures.slice() : [];
    syncTlsBadge();
  } catch (_) {
    /* 诊断不可用就算了 */
  }
}

/* ------------------------------------------------ 跳过解密白名单 · 管理 */

const PT_SOURCE_LABEL = {
  diagnostic: '诊断一键加入',
  manager: '手动添加',
  settings: '设置页填写',
  suggestion: '从建议添加',
  startup: '原有配置',
};

/* 系统账号 / 推送类服务通常自带证书校验或要求 h2，MITM 解不开，只能透传。
 * 只给少量常见项，避免过度透传把要抓的业务域名也一起屏蔽掉。 */
/**
 * 跳过解密现在全自动：同一域名连续 2 次握手失败（客户端不认证书 / 只接受 h2）就由代理
 * 自己转成原样透传，不再需要用户维护白名单。前端只做两件事：
 *   · 把状态读回来（列表里那一行的「已跳过解密」标记靠它）；
 *   · 给一个后悔药「重新尝试解密」（删掉自动加的那条，下次连接重新试解密）。
 */
async function loadPassthrough() {
  try {
    const d = await api('/api/passthrough');
    S.passthrough = Array.isArray(d.rules)
      ? d.rules.map((r) => ({ rule: r.rule, key: r.key || r.rule, auto: !!r.auto, reason: r.reason || '' }))
      : [];
  } catch (_) {
    /* 读不到就沿用旧状态，标记少一个不影响抓包 */
  }
}

function ptRules() {
  return (S.passthrough || []).map((x) => x.rule);
}

/** 与后端 passthroughMatches 同语义：规则命中自身与所有子域 */
function ptMatches(host, rules) {
  const h = String(host || '').toLowerCase();
  return (rules || []).some((r) => {
    const k = String(r || '').trim().toLowerCase().replace(/^\*?\./, '');
    return !!k && (h === k || h.endsWith('.' + k));
  });
}

/** 输入框可能一次粘一堆：空格 / 逗号 / 分号 / 换行都算分隔，顺手剥协议、端口、路径 */
function normalizePtInput(text) {
  return String(Array.isArray(text) ? text.join(' ') : text || '')
    .split(/[\s,;，、]+/)
    .map((s) =>
      s
        .trim()
        .toLowerCase()
        .replace(/^https?:\/\//, '')
        .replace(/\/.*$/, '')
        .replace(/:\d+$/, '')
        .replace(/^\*?\./, '')
        .replace(/[^\w.\-]/g, '')
    )
    .filter((s) => s && s.length <= 253 && (s.includes('.') || s === 'localhost'));
}

async function ptAdd(raw, source = 'diagnostic') {
  const list = normalizePtInput(raw);
  if (!list.length) return toast(netTr('请输入有效的域名'));
  try {
    await api('/api/passthrough', { method: 'POST', body: { rules: list, source } });
    await loadPassthrough();
    removeTlsFailures(list[0]);
    toast(netTr('已让 ' + list[0] + ' 走透传（看不到明文，App 能连上）'));
  } catch (err) {
    toast(netTr('操作失败：' + ((err && err.message) || err)));
  }
}

/** 「重新尝试解密」：把自动加的那条删掉，诊断行也一起撤掉，下次连接重新走解密 */
async function ptRemove(rule) {
  try {
    await api('/api/passthrough?rule=' + encodeURIComponent(rule), { method: 'DELETE' });
    await loadPassthrough();
    removeTlsFailures(rule);
    toast(netTr('已恢复解密 ' + rule + '，下次连接会重新握手'));
  } catch (err) {
    toast(netTr('操作失败：' + ((err && err.message) || err)));
  }
}

/* ---------------------------------------------------------------- 分组边栏 */

const FACET_SECTIONS = [
  { key: 'devices', title: '设备', filterKey: 'ip' },
  { key: 'apps', title: '应用', filterKey: 'app' },
  { key: 'hosts', title: '域名', filterKey: 'host' },
  { key: 'routes', title: '接口结构', filterKey: 'route' },
];

const FILTER_LABELS = { ip: '设备', app: '应用', host: '域名', route: '接口', q: '搜索' };
const LOCAL_DEVICE_KEY = 'local';

/** 设备这一组里，'local' 是后端把回环 + 本机网卡 IP 合并后的内部 key，展示成「本机」 */
function facetDisplay(key, value) {
  if (key === 'ip' && value === LOCAL_DEVICE_KEY) return '本机';
  if (Array.isArray(value)) return value.join('、');
  return String(value);
}

/** 前端兜底判断本机 IP：SSE 推来的老格式流量可能没有 deviceKey */
function isLocalClientIpUi(ip) {
  const s = String(ip || '')
    .trim()
    .toLowerCase()
    .replace(/^::ffff:/, '')
    .replace(/%[a-z0-9._-]+$/, '');
  if (!s) return false;
  if (s === '::1' || s === '0:0:0:0:0:0:0:1' || s === '127.0.0.1' || s.startsWith('127.')) return true;
  const lans = (S.status.lan || []).concat((S.status.lanInfo || []).map((x) => x.ip));
  return lans.some((x) => String(x).toLowerCase() === s);
}

/* 清空会作废旧世代：清空前发出去的 facets 请求即使晚到，也不能把
 * 已经消失的「设备 / 应用」分组重新填回去（高频抓包时很容易撞上）。 */
let facetsEpoch = 0;
let facetsSeq = 0;

async function loadFacets() {
  const epoch = facetsEpoch;
  const seq = ++facetsSeq;
  const fresh = () => epoch === facetsEpoch && seq === facetsSeq;
  try {
    // 勾选应用后域名 / 接口结构级联：把当前筛选传给服务端，
    // hosts 按「应用(+设备+搜索)」聚合，routes 再叠加已选域名。
    const p = new URLSearchParams();
    if (S.filter.app.length) p.set('app', S.filter.app.join(','));
    if (S.filter.ip) p.set('ip', S.filter.ip);
    if (S.filter.host) p.set('host', S.filter.host);
    if (S.filter.q) p.set('q', S.filter.q);
    const qs = p.toString();
    const data = await api('/api/facets' + (qs ? '?' + qs : ''));
    if (!fresh()) return; // 清空已发生，或已有更新的请求在路上
    S.facets = data;
  } catch (_) {
    if (!fresh()) return;
    /* 忽略，保留上一次结果 */
  }
  renderSide();
}

async function loadBookmarks() {
  try {
    S.bookmarks = await api('/api/bookmarks');
  } catch (_) {
    S.bookmarks = [];
  }
  renderSide();
}

let facetTimer;
let facetsLastAt = 0;
/** 侧栏聚合跟着实时流走：80ms 合并突发；持续高频时至少每 300ms 推一次，
 *  避免每条新流量都重置定时器导致侧栏反而一直不刷新。 */
function scheduleFacets() {
  clearTimeout(facetTimer);
  const run = () => {
    facetsLastAt = Date.now();
    loadFacets();
  };
  if (Date.now() - facetsLastAt >= 300) run();
  else facetTimer = setTimeout(run, 80);
}

/** 清空：UI 先同步抹平，再向服务端取一次权威空值 */
function resetFacetsNow() {
  facetsEpoch += 1;
  clearTimeout(facetTimer);
  S.facets = { hosts: [], apps: [], devices: [], routes: [] };
  renderSide();
  loadFacets();
}

/** 列表、待渲染队列、侧栏在同一帧一起清掉，避免「列表空了、分组还挂着」 */
function clearFlowsUi({ resetDetail = false } = {}) {
  pendingAdds.length = 0;
  pendingPatches.length = 0;
  S.flows = [];
  S.pageCursor = '';
  S.pageHasMore = false;
  // 清空之后基准那条也没了，留着只会让对比页签一直报「已删除」
  if (S.cmpBaseId) {
    S.cmpBaseId = '';
    S.cmpBaseMeta = null;
  }
  renderCmpBar();
  renderList();
  if (resetDetail) {
    closeDetail();
  }
  resetFacetsNow();
}

function activeFilterKeys() {
  return ['ip', 'app', 'host', 'route', 'q'].filter((k) =>
    k === 'app' ? S.filter.app.length > 0 : !!S.filter[k]
  );
}

/* 侧栏分组的折叠判定：closedGroups 记「明确收起」，openedGroups 记「明确展开」。
 * 历史记录与接口结构是低频入口（接口结构尤其长），默认收起，只露标题和条数。 */
const DEFAULT_CLOSED_GROUPS = new Set(['history', 'routes', 'bookmarks']);

function groupClosed(key) {
  if (S.closedGroups.has(key)) return true;
  return DEFAULT_CLOSED_GROUPS.has(key) && !S.openedGroups.has(key);
}

/* ---------------------------------------------------------- 历史记录（侧栏）
 * 每次「清空」都会把当天抓包归档，界面上就是一条记录：点开回看、双击改名、✕ 删除。
 * 名字默认是清空时刻（11-14 13:20），改过名的记录不会再被系统覆盖。 */
function historyGroupHtml() {
  const items = S.history || [];
  const closed = groupClosed('history');
  const rows = items.length
    ? items
        .map((it) => {
          const renaming = S.historyRenaming && S.historyRenaming.id === it.id;
          const on = S.historyView && S.historyView.id === it.id && !renaming ? 'on' : '';
          const name = renaming
            ? `<input class="hg-rename" data-hist-input="${esc(it.id)}" value="${esc(
                S.historyRenaming.value
              )}" spellcheck="false" />`
            : `<span class="hg-name" data-hist-name="${esc(it.id)}" title="${esc(
                '双击改名 · ' + fmtSize(it.bytes)
              )}">${esc(it.name)}</span>`;
          const cnt =
            it.count == null ? '<span class="cnt">—</span>' : `<span class="cnt">${it.count}</span>`;
          return `<div class="hg-row ${on}" data-hist-id="${esc(it.id)}">
        <span class="hg-main">${name}</span>${cnt}
        <button class="hg-dl" data-hist-export="${esc(it.id)}" title="导出 HAR（按住 Shift 导出原始 JSON）" aria-label="导出这条历史">⤓</button>
        <button class="hg-del" data-hist-del="${esc(it.id)}" title="删除这条历史" aria-label="删除这条历史">✕</button>
      </div>`;
        })
        .join('')
    : '<div class="side-empty">清空后会自动留档，随时能回看</div>';
  const bytes = S.historyStats && S.historyStats.bytes ? ` · ${fmtSize(S.historyStats.bytes)}` : '';
  return `<div class="sgroup hg ${closed ? 'closed' : ''}" data-group="history">
    <button class="sgroup-head" data-toggle="history">
      <span class="caret">▾</span>历史记录<span class="n">${items.length || ''}</span>
    </button>
    <div class="sitems">${rows}</div>
    ${items.length ? `<div class="hg-foot">${items.length} 条 · 占用 ${fmtSize(S.historyStats.bytes || 0)}</div>` : ''}
  </div>`;
}

async function loadHistory() {
  try {
    const data = await api('/api/history');
    S.history = data.items || [];
    S.historyStats = data.stats || { count: 0, bytes: 0 };
    // 正在看的那条被别人删了：退回实时视图，别停在一个不存在的归档上
    if (S.historyView && !S.history.some((x) => x.id === S.historyView.id)) backToLive();
  } catch (_) {
    S.history = [];
    S.historyStats = { count: 0, bytes: 0 };
  }
  renderSide();
}

/** 改名输入框：渲染后要抢焦点，否则双击完还得再点一下 */
function focusHistInput() {
  const input = $('#sideBody .hg-rename');
  if (!input) return;
  input.focus();
  input.setSelectionRange(input.value.length, input.value.length);
}

function startHistRename(id, seed) {
  S.historyRenaming = { id, value: seed };
  renderSide();
  focusHistInput();
}

async function commitHistRename(save) {
  const cur = S.historyRenaming;
  if (!cur) return;
  S.historyRenaming = null;
  const next = String(cur.value || '').trim();
  const item = S.history.find((x) => x.id === cur.id);
  if (!save || !next || (item && item.name === next)) {
    renderSide();
    return;
  }
  try {
    const res = await api('/api/history/' + encodeURIComponent(cur.id), {
      method: 'PATCH',
      body: { name: next },
    });
    if (item && res.item) item.name = res.item.name;
    if (S.historyView && S.historyView.id === cur.id) {
      S.historyView.name = res.item ? res.item.name : next;
      syncHistBar();
    }
  } catch (err) {
    toast(netTr('改名失败：') + err.message);
  }
  renderSide();
}

async function removeHistory(id) {
  const item = S.history.find((x) => x.id === id);
  if (!item) return;
  const ask = `${netTr('删除这条历史记录？')}\n${item.name}\n${netTr('文件会被一并删除，无法恢复。')}`;
  if (!confirm(ask)) return;
  try {
    await api('/api/history/' + encodeURIComponent(id), { method: 'DELETE' });
    S.history = S.history.filter((x) => x.id !== id);
    if (S.historyView && S.historyView.id === id) backToLive();
    await loadHistory();
    toast('已删除');
  } catch (err) {
    toast(netTr('删除失败：') + err.message);
  }
}

/**
 * 导出这条历史（整条，不受当前筛选影响）：默认 HAR，能直接拖进浏览器 DevTools
 * 或别的抓包工具看；Shift 点一下给原始 JSON，方便脚本里接着处理。
 * 文件名以服务端给的 Content-Disposition 为准（带记录名，中文走 filename*）。
 */
async function exportHistory(id, format = 'har') {
  const item = S.history.find((x) => x.id === id);
  if (!item) return;
  const ext = format === 'json' ? 'json' : 'har';
  if (item.bytes > 200 * 1024 * 1024) {
    if (!confirm(`${item.name}\n${netTr('这条历史比较大，导出要跑一会儿，继续吗？')}`)) return;
  }
  toast(netTr('正在导出…'));
  try {
    const r = await fetch(`/api/history/${encodeURIComponent(id)}/export?format=${ext}`);
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const blob = await r.blob();
    const count = Number(r.headers.get('X-Flow-Count') || 0);
    const truncated = r.headers.get('X-Export-Truncated') === '1';
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filenameFromDisposition(r.headers.get('Content-Disposition'), `ireq.${ext}`);
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    toast(
      truncated
        ? netTr('已导出 ' + count + ' 条（达到上限，只导了最近的）')
        : netTr('已导出 ' + count + ' 条')
    );
  } catch (err) {
    toast(netTr('导出失败：') + err.message);
  }
}

/** Content-Disposition 里优先取 filename*（UTF-8 原名），没有就用 ASCII 兜底名 */
function filenameFromDisposition(cd, fallback) {
  const star = /filename\*=UTF-8''([^;]+)/i.exec(cd || '');
  if (star) {
    try {
      return decodeURIComponent(star[1].trim());
    } catch (_) {
      /* 编码坏了就往下走 */
    }
  }
  const plain = /filename="?([^";]+)"?/i.exec(cd || '');
  return plain ? plain[1].trim() : fallback;
}

function renderSide() {
  const body = $('#sideBody');
  if (!body) return;

  // 勾选应用后只保留「应用 × 域名 × 接口」组合筛选：
  // 上面的收藏 / 设备分组不再展示，应用分组本身始终显示全部应用
  const appChecked = S.filter.app.length > 0;
  const groups = [];
  if (!appChecked) groups.push(bookmarkGroupHtml());
  for (const section of FACET_SECTIONS) {
    if (appChecked && section.key === 'devices') continue;
    groups.push(facetGroupHtml(section));
  }
  // 历史记录是低频入口：默认收起并排在最下面，别把高频的域名 / 接口挤出首屏
  groups.push(historyGroupHtml());
  body.innerHTML = groups.join('');
  if (S.historyRenaming) focusHistInput();
}

function facetGroupHtml(section) {
  if (section.key === 'routes') return routeGroupHtml(section);
  const items = S.facets[section.key] || [];
  const closed = groupClosed(section.key);
  const rows = items.length
    ? items
        .map((it) => {
          const src = section.key === 'apps' ? it.source : '';
          const localDevice = section.key === 'devices' && it.key === LOCAL_DEVICE_KEY;
          const icon =
            section.key === 'apps'
              ? ICONS().iconHtml(it.key, 'sm')
              : section.key === 'devices'
                ? ICONS().deviceHtml(it.label, it.key)
                : '';
          const wrap = icon ? `<span class="app-icon-wrap">${icon}</span>` : '';
          const tip = localDevice
            ? ' · 回环地址与本机所有网卡 IP 都算本机'
            : src === 'process'
              ? ' · 来自本机真实进程'
              : src === 'alias'
              ? ' · 来自 UA 别名'
              : src === 'ua'
              ? ' · 由 User-Agent 推断'
              : '';
          const netHit = section.key === 'apps' ? netRuleFor(it.key) : null;
          const netDot =
            section.key === 'apps'
              ? `<span class="net-dot ${netHit ? 'on' : ''}" data-net-app="${esc(it.key)}" title="${esc(netTr('断网开关'))}" role="button" tabindex="-1"></span>`
              : '';
          // 应用是勾选式多选：勾中的行右侧显示绿色对钩（替代原来的高亮）
          const checked = section.key === 'apps' && S.filter.app.includes(it.key);
          const on =
            section.key === 'apps' ? '' : S.filter[section.filterKey] === it.key ? 'on' : '';
          const mark =
            section.key === 'apps' ? `<span class="ck" aria-hidden="true">✓</span>` : '';
          const cnt = checked ? '' : `<span class="cnt">${it.count}</span>`;
          return `<button class="sitem ${on} ${checked ? 'checked' : ''}"
          data-facet="${section.filterKey}" data-value="${esc(it.key)}" title="${esc(it.label + tip)}">
        <span class="lbl">${wrap}${esc(it.label)}</span>${netDot}${cnt}${mark}
      </button>`;
        })
        .join('')
    : '<div class="side-empty">还没有数据</div>';

  return `<div class="sgroup ${closed ? 'closed' : ''}" data-group="${section.key}">
    <button class="sgroup-head" data-toggle="${section.key}">
      <span class="caret">▾</span>${section.title}<span class="n">${items.length || ''}</span>
    </button>
    <div class="sitems">${rows}</div>
  </div>`;
}

/* ------------------------------------------------------------- 接口结构树 */

/** 把 `GET /a/b/:id` 聚合项按 path 分段建树；目录 count = 之下所有叶之和，own = 本级精确命中数，
 *  routes = 汇到本级节点上的所有接口（同路径不同 method 会有多个） */
function buildRouteTree(items) {
  const root = { seg: '', count: 0, own: 0, children: new Map(), routes: new Map() };
  for (const it of items) {
    const m = String(it.key || '').match(/^(\S+)\s+(.*)$/);
    const path = m ? m[2] : String(it.key || '');
    const segs = path.split('/').filter(Boolean);
    root.count += it.count;
    if (!segs.length) {
      // 根路径 "/" 本身也是一个叶
      let n = root.children.get('/');
      if (!n) {
        n = { seg: '/', count: 0, own: 0, children: new Map(), routes: new Map() };
        root.children.set('/', n);
      }
      n.count += it.count;
      n.own += it.count;
      n.routes.set(it.key, (n.routes.get(it.key) || 0) + it.count);
      continue;
    }
    let node = root;
    segs.forEach((seg, i) => {
      let child = node.children.get(seg);
      if (!child) {
        child = { seg, count: 0, own: 0, children: new Map(), routes: new Map() };
        node.children.set(seg, child);
      }
      child.count += it.count;
      if (i === segs.length - 1) {
        child.own += it.count;
        child.routes.set(it.key, (child.routes.get(it.key) || 0) + it.count);
      }
      node = child;
    });
  }
  return root;
}

function renderRouteKids(node, depth, prefix) {
  const kids = [...node.children.values()].sort((a, b) => {
    if (!!a.children.size !== !!b.children.size) return a.children.size ? -1 : 1; /* 目录在前 */
    return b.count - a.count;
  });
  return kids.map((c) => renderRouteNode(c, depth, prefix)).join('');
}

function routeLeafHtml(route, seg, count, depth, extraClass = '') {
  const m = String(route || '').match(/^(\S+)\s+(.*)$/);
  const method = m ? m[1] : '';
  const on = S.filter.route === route ? 'on' : '';
  const pad = `padding-left:${depth * 13 + 8}px`;
  return `<button class="sitem ${on} ${extraClass}" data-facet="route" data-value="${esc(route)}" title="${esc(route)}" style="${pad}">
    <span class="lbl">${esc(seg)}<i class="rmethod">${esc(method)}</i></span>
    <span class="cnt">${count}</span>
  </button>`;
}

function renderRouteNode(node, depth, prefix) {
  const routes = [...(node.routes || [])];
  // 同一路径挂了多个 method（GET /a/b + POST /a/b）且没有下级：直接平铺成多个叶
  if (routes.length > 1 && !node.children.size) {
    return routes.map(([r, c]) => routeLeafHtml(r, node.seg, c, depth)).join('');
  }
  if (routes.length === 1 && !node.children.size) {
    return routeLeafHtml(routes[0][0], node.seg, node.own, depth);
  }

  const key = prefix ? `${prefix}/${node.seg}` : node.seg;
  const defOpen = depth < 1;
  const open = S.routeToggled.has(key) ? !defOpen : defOpen;
  const pad = `padding-left:${depth * 13 + 8}px`;
  const first = String(routes[0] ? routes[0][0] : node.seg);
  const selfLeaves = routes.map(([r, c]) => routeLeafHtml(r, '· 本级', c, depth + 1)).join('');
  return `<div class="rnode ${open ? 'open' : ''}">
    <button class="rhead" data-rtoggle="${esc(key)}" title="${esc(first)}" style="${pad}">
      <span class="caret">▸</span><span class="lbl">${esc(node.seg)}</span><span class="cnt">${node.count}</span>
    </button>
    <div class="rchildren" ${open ? '' : 'hidden'}>${selfLeaves}${renderRouteKids(node, depth + 1, key + '/')}</div>
  </div>`;
}

function routeGroupHtml(section) {
  const items = S.facets.routes || [];
  // 正在按接口筛选时强制展开，否则选中的那条藏在收起的分组里，看不到高亮
  const closed = groupClosed(section.key) && !S.filter.route;
  const rows = items.length ? renderRouteKids(buildRouteTree(items), 0, '') : '<div class="side-empty">还没有数据</div>';
  return `<div class="sgroup ${closed ? 'closed' : ''}" data-group="${section.key}">
    <button class="sgroup-head" data-toggle="${section.key}">
      <span class="caret">▾</span>${section.title}<span class="n">${items.length || ''}</span>
    </button>
    <div class="sitems rtree">${rows}</div>
  </div>`;
}

/** 书签的可读描述：悬停时给一行「应用 X · 域名 Y」，不再甩一坨 JSON */
function bookmarkFilterText(filter) {
  // 固定顺序（应用 → 设备 → 域名 → 接口 → 搜索），别按 JSON 键序乱排
  const parts = ['app', 'ip', 'host', 'route', 'q']
    .filter((k) => {
      const v = (filter || {})[k];
      return v !== '' && v != null && !(Array.isArray(v) && v.length === 0);
    })
    .map((k) => `${FILTER_LABELS[k] || k} ${facetDisplay(k, filter[k])}`);
  return parts.length ? parts.join(' · ') : '全部请求';
}

function bookmarkGroupHtml() {  const closed = groupClosed('bookmarks');
  const active = activeFilterKeys().length > 0;
  const items = S.bookmarks
    .map(
      (b) => `<div class="sitem ${sameFilter(b.filter) ? 'on' : ''}" data-bookmark="${b.id}" title="${esc(
        bookmarkFilterText(b.filter)
      )}">
        <span class="lbl">★ ${esc(b.label)}</span>
        <button class="del" data-del-bookmark="${b.id}" title="删除书签">✕</button>
      </div>`
    )
    .join('');

  return `<div class="sgroup ${closed ? 'closed' : ''}" data-group="bookmarks">
    <button class="sgroup-head" data-toggle="bookmarks">
      <span class="caret">▾</span>收藏<span class="n">${S.bookmarks.length || ''}</span>
    </button>
    <div class="sitems">
      ${items}
      ${active ? '<div class="sitem" data-save-bookmark="1"><span class="lbl">＋ 收藏当前筛选</span></div>' : ''}
      ${
        !S.bookmarks.length && !active
          ? '<div class="side-empty">详情里点「收藏」即可存成书签</div>'
          : ''
      }
    </div>
  </div>`;
}

function sameFilter(filter) {
  const keys = Object.keys(filter || {});
  if (!keys.length) return false;
  // 应用维度是数组（书签里老数据是字符串），统一成逗号串再比
  const norm = (v) => (Array.isArray(v) ? v.join(',') : String(v || ''));
  return keys.every((k) => norm(S.filter[k]) === norm(filter[k]));
}

function setFacet(key, value) {
  if (!value) return;
  if (key === 'app') {
    // 应用是勾选式多选：点已勾的取消勾，点未勾的追加
    const i = S.filter.app.indexOf(value);
    if (i >= 0) S.filter.app.splice(i, 1);
    else S.filter.app.push(value);
  } else if (S.filter[key] === value) delete S.filter[key];
  else S.filter[key] = value;
  syncFilters();
}

function clearFacet(key) {
  if (key === 'app') S.filter.app = [];
  else if (key === 'status' || key === 'mocked') {
    S.filter.status = '';
    S.filter.mocked = false;
    $$('#filters button[data-status], #filters button[data-mocked]').forEach((b) => b.classList.remove('on'));
    const allBtn = $('#filters button[data-status=""]');
    if (allBtn) allBtn.classList.add('on');
  } else delete S.filter[key];
  if (key === 'q') {
    S.filter.q = '';
    const input = $('#search');
    if (input) input.value = '';
  }
  syncFilters();
}

function syncFilters() {
  syncFilterMore();
  renderChips();
  renderSide();
  loadFlows();
  // 勾选应用后域名 / 接口结构是级联聚合，不等 SSE 的 1.2s 定时器，立即刷新
  loadFacets();
}

/* 筛选条默认收起：它只是「挑条件」的工具，已选条件始终在工具栏的 chips 里看得见。
 * 收起后列表多出 32px；按钮上的小圆点提示「现在有条件生效」。 */
const FBAR_KEY = 'reqlite-fbar-open';

function setFiltersOpen(open, persist = true) {
  const bar = $('#filters');
  const btn = $('#btnFilters');
  if (!bar) return;
  bar.hidden = !open;
  if (btn) btn.setAttribute('aria-expanded', String(!!open));
  if (persist) {
    try {
      localStorage.setItem(FBAR_KEY, open ? '1' : '0');
    } catch (_) {
      /* 隐私模式：只在本次会话内生效 */
    }
  }
  if (open) markFoldHints();
}

/* 底部控制坞：里面的「清空」和顶栏重复，抓包开关也和顶栏一致 ——
 * 想多留一行给列表时可以直接收起来，状态记在本地下次保持 */
const DOCK_KEY = 'reqlite-dock-hidden';

function applyDock(hidden, persist = true) {
  const dock = $('#dock');
  if (dock) dock.hidden = !!hidden;
  document.body.classList.toggle('dock-hidden', !!hidden);
  const btn = $('#btnDock');
  if (btn) {
    btn.classList.toggle('on', !hidden);
    btn.title = hidden ? '显示底部控制坞' : '隐藏底部控制坞（多留一行给列表）';
  }
  if (persist) {
    try {
      localStorage.setItem(DOCK_KEY, hidden ? '1' : '0');
    } catch (_) {
      /* 隐私模式 */
    }
  }
}

function syncFilterDot() {
  const dot = $('#fbarDot');
  if (!dot) return;
  const on = activeFilterKeys().length > 0 || !!S.filter.status || !!S.filter.mocked;
  dot.hidden = !on;
}

function renderChips() {
  const el = $('#chips');
  if (!el) return;
  syncFilterDot();
  const parts = [];
  for (const key of ['ip', 'app', 'host', 'route']) {
    // 应用是多选数组：空数组不算激活
    if (key === 'app' ? !S.filter.app.length : !S.filter[key]) continue;
    parts.push(
      `<span class="chip"><span class="t">${FILTER_LABELS[key]}：${esc(facetDisplay(key, S.filter[key]))}</span><button data-clear="${key}" title="取消">✕</button></span>`
    );
  }
  if (S.filter.status) {
    const b = $(`#filters button[data-status="${S.filter.status}"]`);
    const label = b ? b.textContent.replace(/\s*\d+$/, '').trim() : S.filter.status;
    parts.push(
      `<span class="chip"><span class="t">筛选：${esc(label)}</span><button data-clear="status" title="取消">✕</button></span>`
    );
  }
  if (S.filter.mocked) {
    parts.push(
      `<span class="chip"><span class="t">筛选：Mock</span><button data-clear="mocked" title="取消">✕</button></span>`
    );
  }
  if (S.filter.q) {
    parts.push(
      `<span class="chip"><span class="t">搜索：${esc(S.filter.q)}</span><button data-clear="q" title="取消">✕</button></span>`
    );
  }
  el.innerHTML = parts.join('');
}

async function saveBookmark(filter, label) {
  try {
    await api('/api/bookmarks', { method: 'POST', body: { filter, label } });
    // 收藏是「手动」动作：顺手把分组张开，让刚存的这条看得见（默认是收起的）
    S.openedGroups.add('bookmarks');
    localStorage.setItem('reqlite-side-opened', JSON.stringify([...S.openedGroups]));
    await loadBookmarks();
    toast('已收藏');
  } catch (err) {
    toast('收藏失败: ' + err.message);
  }
}

async function bookmarkFlow(f) {
  const filter = {};
  if (f.app && f.app !== '未知来源') filter.app = f.app;
  if (f.host) filter.host = f.host;
  if (f.route) filter.route = f.route;
  if (!Object.keys(filter).length) return;
  const label = [filter.app, filter.route || filter.host].filter(Boolean).join(' · ');
  await saveBookmark(filter, label);
}

async function saveCurrentFilter() {
  const filter = {};
  for (const key of activeFilterKeys()) {
    if (key === 'mocked') continue;
    filter[key] = S.filter[key];
  }
  if (!Object.keys(filter).length) return;
  const label = activeFilterKeys()
    .map((k) => facetDisplay(k, S.filter[k]))
    .join(' · ')
    .slice(0, 80);
  await saveBookmark(filter, label);
}

const NARROW = window.matchMedia('(max-width: 900px)');

function setSideVisible(visible) {
  const side = $('#side');
  const split = $('#splitSide');
  const show = $('#sideShow');
  const backdrop = $('#sideBackdrop');
  if (!side) return;
  if (NARROW.matches) {
    side.hidden = false;
    side.classList.toggle('open', visible);
    if (split) split.hidden = true;
    if (backdrop) backdrop.hidden = !visible;
    if (show) show.hidden = true;
  } else {
    side.hidden = !visible;
    side.classList.remove('open');
    if (split) split.hidden = !visible;
    if (backdrop) backdrop.hidden = true;
    if (show) show.hidden = visible;
    localStorage.setItem('reqlite-side-hidden', visible ? '0' : '1');
  }
}

/** 窗口宽度变化时重置边栏形态：宽屏是常驻栏，窄屏是抽屉 */
function syncSideForViewport() {
  const side = $('#side');
  const split = $('#splitSide');
  const show = $('#sideShow');
  const backdrop = $('#sideBackdrop');
  if (!side) return;
  side.classList.remove('open');
  if (backdrop) backdrop.hidden = true;
  if (NARROW.matches) {
    side.hidden = false;
    if (split) split.hidden = true;
    if (show) show.hidden = false;
  } else {
    const hidden = localStorage.getItem('reqlite-side-hidden') === '1';
    side.hidden = hidden;
    if (split) split.hidden = hidden;
    if (show) show.hidden = !hidden;
  }
}

/* ------------------------------------------------ 两根纵向分割线的拖动 */

const PANE_KEY = 'reqlite-panes';
const SIDE_MIN = 160;
const SIDE_MAX = 360;
const LIST_MIN = 260;
const DETAIL_MIN = 260;

const clampNum = (v, lo, hi) => Math.min(Math.max(v, lo), Math.max(lo, hi));

/* ---------------- 表头列宽（方法 / 地址 / 状态 / 耗时） ----------------
 * 三条边界各挂一个 .col-grip（表头 span 内的绝对定位子元素，不占 grid 轨道，
 * 派生列 .c-dcol 由 applyColumnLayout 动态增删时也不会被误删）。
 * 地址列保持 1fr 弹性吸收剩余：把 method / status / time 拖窄，地址自然变宽，
 * 右侧永不留白。宽度存 localStorage，双击手柄恢复默认。 */
const XCOLS_KEY = 'reqlite-xcols';
const XCOLS_DEF = ['size', 'type'];
function shortMimeType(f) {
  if (f.ws) return 'WS';
  if (f.sse) return 'SSE';
  const ct = String(f.resContentType || '').toLowerCase();
  if (!ct) return '';
  if (ct.includes('json')) return 'JSON';
  if (ct.includes('html')) return 'HTML';
  if (ct.includes('javascript') || ct.includes('ecmascript')) return 'JS';
  if (ct.includes('css')) return 'CSS';
  if (ct.includes('xml')) return 'XML';
  if (ct.includes('image/')) return 'IMG';
  if (ct.includes('font/') || ct.includes('woff')) return 'FONT';
  if (ct.includes('audio/') || ct.includes('video/')) return 'MEDIA';
  if (ct.includes('text/')) return 'TEXT';
  if (ct.includes('octet-stream') || ct.includes('protobuf')) return 'BIN';
  return ct.split(';')[0].split('/').pop().slice(0, 8).toUpperCase();
}
function shortProto(f) {
  if (f.ws) return 'WS';
  if (f.sse) return 'SSE';
  const p = (f.protocol || '').toUpperCase();
  const v = String(f.httpVersion || '');
  if (v === '2.0' || v === '2' || v === 'h2') return (p || 'HTTPS') + '/2';
  if (p) return v ? `${p}/${v}` : p;
  return '';
}

const EXTRA_COLS = [
  { key: 'size', label: '大小', def: 72, min: 52, max: 180, cls: 'num', sort: 'size', render: (f) => (f.pending ? '' : fmtSize(f.resSize)) },
  { key: 'type', label: '类型', def: 62, min: 48, max: 160, cls: 'type', render: (f) => shortMimeType(f), title: (f) => f.resContentType || shortMimeType(f) },
  { key: 'host', label: '域名', def: 150, min: 80, max: 360, cls: 'mono', render: (f) => f.host || '' },
  { key: 'app', label: '应用', def: 110, min: 70, max: 240, cls: '', render: (f) => (f.imported ? 'HAR' : f.app || '') },
  { key: 'proto', label: '协议', def: 76, min: 56, max: 140, cls: 'mono', render: (f) => shortProto(f) },
  { key: 'clock', label: '时间', def: 76, min: 64, max: 140, cls: 'num', sort: 'time', render: (f) => (f.startTime ? fmtClock(f.startTime) : '') },
  { key: 'ip', label: '客户端', def: 108, min: 76, max: 200, cls: 'mono', render: (f) => f.clientIp || '' },
];

function getEnabledExtraColKeys() {
  try {
    const raw = localStorage.getItem(XCOLS_KEY);
    if (!raw) return [...XCOLS_DEF];
    const arr = JSON.parse(raw);
    if (Array.isArray(arr)) return arr.filter((k) => EXTRA_COLS.some((c) => c.key === k));
  } catch (_) {
    /* ignore */
  }
  return [...XCOLS_DEF];
}

function setEnabledExtraColKeys(keys) {
  try {
    localStorage.setItem(XCOLS_KEY, JSON.stringify(keys));
  } catch (_) {
    /* ignore */
  }
}

function activeExtraCols() {
  const enabled = new Set(getEnabledExtraColKeys());
  return EXTRA_COLS.filter((c) => enabled.has(c.key));
}

const LW_KEY = 'reqlite-cols';
const LW_VAR = { method: '--col-method', url: '--col-url', status: '--col-status', time: '--col-time' };
const LW_DEF = { method: 64, url: 360, status: 42, time: 80 };
const LW_MIN = { method: 48, url: 120, status: 36, time: 56 };
const LW_MAX = { method: 220, url: 1200, status: 200, time: 280 };
const LW_SPAN = { method: '.c-method', url: '.c-url', status: '.c-status', time: '.c-time' };

function colBounds(key) {
  if (LW_MIN[key] !== undefined) return { def: LW_DEF[key], min: LW_MIN[key], max: LW_MAX[key] };
  const xc = EXTRA_COLS.find((c) => c.key === key);
  if (xc) return { def: xc.def, min: xc.min, max: xc.max };
  return { def: 96, min: 56, max: 320 };
}

function colWidths() {
  try {
    const v = JSON.parse(localStorage.getItem(LW_KEY) || '{}');
    return v && typeof v === 'object' ? v : {};
  } catch (_) {
    return {};
  }
}

function colKeyOf(el) {
  if (!el) return '';
  if (el.classList.contains('c-method')) return 'method';
  if (el.classList.contains('c-url')) return 'url';
  if (el.classList.contains('c-status')) return 'status';
  if (el.classList.contains('c-time')) return 'time';
  if (el.dataset.xcol) return el.dataset.xcol;
  if (el.dataset.dcol) return 'd:' + el.dataset.dcol;
  return '';
}

function applyColumnWidths(liveWeights) {
  const saved = liveWeights || colWidths();
  const xcols = activeExtraCols();
  const dcols = S.columns || [];
  const allDefs = [
    { key: 'method', def: 64, min: 48 },
    { key: 'url', def: 360, min: 140 },
    { key: 'status', def: 46, min: 38 },
    { key: 'time', def: 82, min: 56 },
    ...xcols.map((c) => ({ key: c.key, def: c.def, min: c.min })),
    ...dcols.map((c) => ({ key: 'd:' + c.id, def: 96, min: 56 })),
  ];
  const hasCustom = allDefs.some((d) => Number.isFinite(Number(saved[d.key])) && Number(saved[d.key]) > 0);
  const tracks = allDefs.map((d) => {
    if (hasCustom) {
      const w = Number(saved[d.key]);
      const weight = Number.isFinite(w) && w > 0 ? w : d.def;
      return `minmax(${d.min}px, ${weight.toFixed(2)}fr)`;
    }
    if (d.key === 'url') return `minmax(${d.min}px, 1fr)`;
    return `calc(${d.def}px * var(--ui-scale))`;
  });
  document.documentElement.style.setProperty('--list-cols', tracks.join(' '));
}

function writeColWidths(p) {
  try {
    localStorage.setItem(LW_KEY, JSON.stringify(p));
  } catch (_) {
    /* 隐私模式：只在本次会话生效 */
  }
}

function ensureGrip(span, key) {
  if (!span || span.querySelector('.col-grip')) return;
  const grip = document.createElement('span');
  grip.className = 'col-grip';
  grip.dataset.key = key;
  grip.title = '左右拖动调整相邻列宽 · 双击恢复默认';
  grip.setAttribute('role', 'separator');
  grip.setAttribute('aria-label', '调整列宽');
  grip.addEventListener('click', (e) => {
    e.stopPropagation();
    e.preventDefault();
  });
  span.appendChild(grip);
}

function syncHeaderGrips() {
  const head = document.querySelector('.listhead');
  if (!head) return;
  const cells = [...head.children];
  cells.forEach((el, idx) => {
    const old = el.querySelector('.col-grip');
    if (old) old.remove();
    // 最后一列贴着右边框，不放右边界手柄；每根手柄都严格控制「左列 | 右列」
    if (idx < cells.length - 1) {
      const k = colKeyOf(el);
      if (k) ensureGrip(el, k);
    }
  });
}

function renderListHeaderCols() {
  const head = $('.listhead');
  if (!head) return;
  head.querySelectorAll('.c-xcol, .c-dcol').forEach((el) => el.remove());
  for (const c of activeExtraCols()) {
    const span = document.createElement('span');
    span.className = `c-xcol ${c.cls || ''}${c.sort ? ' lh-sort' : ''}`;
    span.dataset.xcol = c.key;
    if (c.sort) {
      span.dataset.sort = c.sort;
      span.setAttribute('role', 'button');
      span.tabIndex = 0;
      span.title = `按${c.label}排序`;
      span.innerHTML = `${esc(c.label)}<b class="sort-ind"></b>`;
    } else {
      span.textContent = c.label;
    }
    head.appendChild(span);
  }
  for (const c of S.columns || []) {
    const span = document.createElement('span');
    span.className = 'c-dcol';
    span.dataset.dcol = c.id;
    span.title = c.path || '';
    span.textContent = c.name;
    head.appendChild(span);
  }
  syncHeaderGrips();
  applyColumnWidths();
  if (typeof syncSortUi === 'function') syncSortUi();
}

function renderColPicker() {
  const menu = $('#colPickerMenu');
  if (!menu) return;
  const enabled = new Set(getEnabledExtraColKeys());
  const dcount = (S.columns || []).length;
  menu.innerHTML =
    '<div class="more-head">显示列（可拖动表头调宽）</div>' +
    EXTRA_COLS.map(
      (c) => `<label class="cp-item"><input type="checkbox" data-cp-key="${c.key}" ${enabled.has(c.key) ? 'checked' : ''} /><span>${esc(c.label)}</span>${c.sort ? '<em>可排序</em>' : ''}</label>`
    ).join('') +
    '<div class="cp-sep"></div>' +
    `<button type="button" class="cp-act" data-cp-act="derived">自定义派生列…${dcount ? ` (${dcount})` : ''}</button>` +
    '<button type="button" class="cp-act" data-cp-act="reset">恢复默认列与宽度</button>';
}

function openColPicker(anchorX, anchorY) {
  const menu = $('#colPickerMenu');
  const btn = $('#btnColPicker');
  if (!menu) return;
  renderColPicker();
  menu.hidden = false;
  if (btn) btn.setAttribute('aria-expanded', 'true');
  const w = menu.offsetWidth || 210;
  const h = menu.offsetHeight || 280;
  let left = anchorX;
  let top = anchorY;
  if (left === undefined || top === undefined) {
    const r = btn.getBoundingClientRect();
    left = r.right - w;
    top = r.bottom + 6;
  }
  menu.style.left = Math.max(8, Math.min(left, window.innerWidth - w - 8)) + 'px';
  menu.style.top = Math.max(8, Math.min(top, window.innerHeight - h - 8)) + 'px';
}

function bindColumnResizers() {
  const head = document.querySelector('.listhead');
  if (!head) return;
  renderListHeaderCols();

  let active = null;
  head.addEventListener('pointerdown', (e) => {
    const grip = e.target.closest && e.target.closest('.col-grip');
    if (!grip || e.button !== 0 || window.innerWidth <= 520) return;
    const cells = [...head.children];
    const idx = cells.indexOf(grip.parentElement);
    if (idx < 0 || idx >= cells.length - 1) return;
    const keys = cells.map((el) => colKeyOf(el));
    const startWs = cells.map((el) => el.getBoundingClientRect().width);
    const mins = keys.map((k) => colBounds(k).min);
    active = { grip, idx, keys, startWs, mins, startX: e.clientX, lastWeights: null };
    try {
      grip.setPointerCapture(e.pointerId);
    } catch (_) {
      /* 老浏览器靠 window 上的 pointerup 兜底 */
    }
    grip.classList.add('dragging');
    document.body.classList.add('col-resizing');
    e.preventDefault();
    e.stopPropagation();
  });

  window.addEventListener('pointermove', (e) => {
    if (!active) return;
    const { idx, keys, startWs, mins, startX } = active;
    const dx = e.clientX - startX;
    const nextWs = [...startWs];
    if (dx > 0) {
      // 往右拖：左列 idx 变宽，优先从紧邻右列 idx+1 扣除，不足时顺次向右侧列让位，左侧列不动
      let remain = dx;
      let taken = 0;
      for (let j = idx + 1; j < nextWs.length && remain > 0; j++) {
        const avail = Math.max(0, nextWs[j] - mins[j]);
        const cut = Math.min(avail, remain);
        nextWs[j] -= cut;
        remain -= cut;
        taken += cut;
      }
      nextWs[idx] += taken;
    } else if (dx < 0) {
      // 往左拖：紧邻右列 idx+1 变宽，优先从左列 idx 扣除，不足时顺次向左侧列让位，右侧列不动
      let remain = -dx;
      let taken = 0;
      for (let j = idx; j >= 0 && remain > 0; j--) {
        const avail = Math.max(0, nextWs[j] - mins[j]);
        const cut = Math.min(avail, remain);
        nextWs[j] -= cut;
        remain -= cut;
        taken += cut;
      }
      nextWs[idx + 1] += taken;
    }
    const weights = {};
    keys.forEach((k, i) => {
      if (k) weights[k] = nextWs[i];
    });
    active.lastWeights = weights;
    applyColumnWidths(weights);
  });

  const finish = () => {
    if (!active) return;
    const a = active;
    active = null;
    a.grip.classList.remove('dragging');
    document.body.classList.remove('col-resizing');
    if (a.lastWeights) {
      const merged = { ...colWidths(), ...a.lastWeights };
      writeColWidths(merged);
    }
  };
  window.addEventListener('pointerup', finish);
  window.addEventListener('pointercancel', finish);
  head.addEventListener('lostpointercapture', finish, true);

  head.addEventListener('dblclick', (e) => {
    const grip = e.target.closest && e.target.closest('.col-grip');
    if (!grip) return;
    writeColWidths({});
    applyColumnWidths({});
    toast('已恢复默认列宽');
    e.preventDefault();
    e.stopPropagation();
  });

  // 右键表头直接弹出「显示列」菜单
  head.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    openColPicker(e.clientX, e.clientY);
  });

  $('#btnColPicker')?.addEventListener('click', (e) => {
    e.stopPropagation();
    const menu = $('#colPickerMenu');
    if (!menu) return;
    if (menu.hidden) openColPicker();
    else {
      menu.hidden = true;
      $('#btnColPicker')?.setAttribute('aria-expanded', 'false');
    }
  });

  $('#colPickerMenu')?.addEventListener('change', (e) => {
    const cb = e.target.closest('input[data-cp-key]');
    if (!cb) return;
    const cur = new Set(getEnabledExtraColKeys());
    if (cb.checked) cur.add(cb.dataset.cpKey);
    else cur.delete(cb.dataset.cpKey);
    setEnabledExtraColKeys(EXTRA_COLS.map((c) => c.key).filter((k) => cur.has(k)));
    renderListHeaderCols();
    renderList();
  });

  $('#colPickerMenu')?.addEventListener('click', (e) => {
    const act = e.target.closest('[data-cp-act]');
    if (!act) return;
    const menu = $('#colPickerMenu');
    if (menu) menu.hidden = true;
    $('#btnColPicker')?.setAttribute('aria-expanded', 'false');
    if (act.dataset.cpAct === 'derived') {
      openColsPanel();
    } else if (act.dataset.cpAct === 'reset') {
      setEnabledExtraColKeys([...XCOLS_DEF]);
      writeColWidths({});
      renderListHeaderCols();
      renderList();
      toast('已恢复默认列与宽度');
    }
  });
}

const paneVar = (which) => (which === 'side' ? '--side-w' : '--list-w');
const paneEl = (which) => (which === 'side' ? $('#side') : $('.listpane'));
const paneCurrent = (which) => {
  const el = paneEl(which);
  return el ? el.getBoundingClientRect().width : 0;
};

function paneWidths() {
  try {
    const v = JSON.parse(localStorage.getItem(PANE_KEY) || '{}');
    return v && typeof v === 'object' ? v : {};
  } catch (_) {
    return {};
  }
}

function writePaneWidths(p) {
  try {
    localStorage.setItem(PANE_KEY, JSON.stringify(p));
  } catch (_) {
    /* 隐私模式：只在本次会话内生效 */
  }
}

/** 当前窗口下该栏允许的像素范围；上限保证另外两栏还看得见 */
function paneBounds(which) {
  if (which === 'side') {
    const shell = $('#shell');
    const w = shell ? shell.getBoundingClientRect().width : window.innerWidth;
    return [SIDE_MIN, clampNum(w - LIST_MIN - DETAIL_MIN, SIDE_MIN, SIDE_MAX)];
  }
  const layout = $('.layout');
  const w = layout ? layout.getBoundingClientRect().width : window.innerWidth;
  return [LIST_MIN, clampNum(w - DETAIL_MIN - 1, LIST_MIN, 100000)];
}

function setPaneWidth(which, px) {
  document.documentElement.style.setProperty(paneVar(which), Math.round(px) + 'px');
}

function savePaneWidth(which, px) {
  const p = paneWidths();
  p[which] = Math.round(px);
  writePaneWidths(p);
}

function resetPaneWidth(which) {
  document.documentElement.style.removeProperty(paneVar(which));
  const p = paneWidths();
  delete p[which];
  writePaneWidths(p);
  updateSplitterAria();
  toast('栏宽已复位');
}

/** 首屏 / 窗口尺寸变化时，把持久化的宽度夹到合法范围再应用 */
function applyPaneWidths() {
  const p = paneWidths();
  ['side', 'list'].forEach((which) => {
    const v = Number(p[which]);
    if (!Number.isFinite(v) || v <= 0) {
      document.documentElement.style.removeProperty(paneVar(which));
      return;
    }
    const [lo, hi] = paneBounds(which);
    setPaneWidth(which, clampNum(v, lo, hi));
  });
  updateSplitterAria();
}

function updateSplitterAria() {
  $$('.splitter').forEach((el) => {
    const which = el.id === 'splitSide' ? 'side' : 'list';
    const [lo, hi] = paneBounds(which);
    el.setAttribute('aria-valuemin', String(Math.round(lo)));
    el.setAttribute('aria-valuemax', String(Math.round(hi)));
    el.setAttribute('aria-valuenow', String(Math.round(paneCurrent(which))));
  });
}

function bindSplitter(which) {
  const el = which === 'side' ? $('#splitSide') : $('#splitList');
  if (!el) return;
  let startX = 0;
  let startW = 0;
  let lastW = 0;
  let active = false;

  el.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || NARROW.matches || el.hidden) return;
    active = true;
    startX = e.clientX;
    startW = paneCurrent(which);
    lastW = startW;
    try {
      el.setPointerCapture(e.pointerId);
    } catch (_) {
      /* 老浏览器靠 document 兜底 */
    }
    el.classList.add('dragging');
    document.body.classList.add('resizing');
    e.preventDefault();
  });

  el.addEventListener('pointermove', (e) => {
    if (!active) return;
    const [lo, hi] = paneBounds(which);
    lastW = clampNum(startW + (e.clientX - startX), lo, hi);
    setPaneWidth(which, lastW);
    updateSplitterAria();
  });

  const finish = () => {
    if (!active) return;
    active = false;
    el.classList.remove('dragging');
    document.body.classList.remove('resizing');
    savePaneWidth(which, lastW);
  };
  el.addEventListener('pointerup', finish);
  el.addEventListener('pointercancel', finish);
  el.addEventListener('lostpointercapture', finish);

  el.addEventListener('dblclick', () => resetPaneWidth(which));
  el.addEventListener('keydown', (e) => {
    if (NARROW.matches) return;
    if (e.key === 'Home') {
      resetPaneWidth(which);
      e.preventDefault();
      return;
    }
    let next;
    if (e.key === 'ArrowLeft') next = paneCurrent(which) - (e.shiftKey ? 48 : 16);
    else if (e.key === 'ArrowRight') next = paneCurrent(which) + (e.shiftKey ? 48 : 16);
    else return;
    const [lo, hi] = paneBounds(which);
    const v = clampNum(next, lo, hi);
    setPaneWidth(which, v);
    savePaneWidth(which, v);
    updateSplitterAria();
    e.preventDefault();
  });
}

/* ---------------------------------------------------------------- 详情 */

/**
 * 详情面板的开关。
 * 没选中请求时不给它留位置：列表吃满宽度（一屏能多看好几列、URL 也不用挤成省略号）。
 * 一旦选中就打开；右上角 ✕ 关掉后回到「只有列表」的状态，再点任意一行又会打开。
 */
function setDetailOpen(open) {
  const want = !!open;
  S.detailOpen = want;
  const shell = $('#shell');
  if (shell) shell.classList.toggle('no-detail', !want);
  if (want) requestAnimationFrame(() => applyPaneWidths());
}

function closeDetail() {
  stopMsgPoll();
  S.selectedId = null;
  S.selected = null;
  $$('.row').forEach((r) => r.classList.remove('sel'));
  const pane = $('#detail');
  if (pane) pane.innerHTML = detailEmptyHtml;
  setDetailOpen(false);
}

/* -------------------------------------- 详情里「头部 ↔ 正文」的上下分割线 */

const DETAIL_SPLIT_KEY = 'reqlite-detail-split';

/** 拖过分就按存下来的像素走；没拖过用 38% 的默认比例 */
function bindDetailSplit(pane) {
  const body = pane.querySelector('.dbody.can-split');
  const bar = pane.querySelector('#dSplit');
  const top = body && body.querySelector('.sec.split-top');
  if (!body || !bar || !top) return;

  let saved = 0;
  try {
    saved = Number(localStorage.getItem(DETAIL_SPLIT_KEY)) || 0;
  } catch (_) {
    saved = 0;
  }
  if (saved > 60) body.style.setProperty('--split-h', Math.round(saved) + 'px');

  // 上下都要留出「看得见」的最小高度：上 88，下 140
  const limits = () => [88, Math.max(140, body.getBoundingClientRect().height - 140)];
  const syncAria = () => {
    const [lo, hi] = limits();
    bar.setAttribute('aria-valuemin', String(Math.round(lo)));
    bar.setAttribute('aria-valuemax', String(Math.round(hi)));
    bar.setAttribute('aria-valuenow', String(Math.round(top.getBoundingClientRect().height)));
  };
  const apply = (px, persist) => {
    const [lo, hi] = limits();
    const v = clampNum(px, lo, hi);
    body.style.setProperty('--split-h', Math.round(v) + 'px');
    if (persist) {
      try {
        localStorage.setItem(DETAIL_SPLIT_KEY, String(Math.round(v)));
      } catch (_) {
        /* 隐私模式：只在本次会话内生效 */
      }
    }
    syncAria();
    return v;
  };
  const reset = () => {
    body.style.removeProperty('--split-h');
    try {
      localStorage.removeItem(DETAIL_SPLIT_KEY);
    } catch (_) {
      /* noop */
    }
    syncAria();
  };

  let active = false;
  let startY = 0;
  let startH = 0;
  let lastH = 0;

  bar.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    active = true;
    startY = e.clientY;
    startH = top.getBoundingClientRect().height;
    lastH = startH;
    try {
      bar.setPointerCapture(e.pointerId);
    } catch (_) {
      /* 老浏览器靠 pointerup 兜底 */
    }
    bar.classList.add('dragging');
    document.body.classList.add('resizing-v');
    e.preventDefault();
  });

  bar.addEventListener('pointermove', (e) => {
    if (!active) return;
    lastH = apply(startH + (e.clientY - startY), false);
  });

  const finish = () => {
    if (!active) return;
    active = false;
    bar.classList.remove('dragging');
    document.body.classList.remove('resizing-v');
    apply(lastH, true);
  };
  bar.addEventListener('pointerup', finish);
  bar.addEventListener('pointercancel', finish);
  bar.addEventListener('lostpointercapture', finish);

  bar.addEventListener('dblclick', () => {
    reset();
    toast('上下比例已复位');
  });

  bar.addEventListener('keydown', (e) => {
    const cur = top.getBoundingClientRect().height;
    let next;
    if (e.key === 'ArrowUp') next = cur - (e.shiftKey ? 48 : 16);
    else if (e.key === 'ArrowDown') next = cur + (e.shiftKey ? 48 : 16);
    else if (e.key === 'Home') {
      reset();
      e.preventDefault();
      e.stopPropagation();
      return;
    } else return;
    apply(next, true);
    e.preventDefault();
    // 全局 ↑↓ 是「上一条 / 下一条请求」，焦点在这条分割线上时别抢走
    e.stopPropagation();
  });

  syncAria();
}

async function selectFlow(id) {
  if (!id) return;
  S.selectedId = id;
  // 先开面板再渲染：不开的话详情写进隐藏的容器里，量出来的宽高全是 0
  setDetailOpen(true);
  $$('.row').forEach((r) => r.classList.toggle('sel', r.dataset.id === id));
  // 握手失败行不是 flow，详情数据就在前端的聚合记录里，不必请求 /api/flows/:id
  if (id.startsWith(TLS_ROW_PREFIX)) {
    const host = id.slice(TLS_ROW_PREFIX.length);
    const rec = S.tlsFailures.find((f) => f.host === host);
    if (!rec) return;
    S.selected = { kind: 'tls', ...rec };
    S.detailSearch = '';
    S.detailUrlOpen = false;
    renderDetail();
    return;
  }
  try {
    // 回看历史时记录已经不在内存里了，详情要从那条归档里捞
    const flow = await api(
      S.historyView
        ? `/api/history/${encodeURIComponent(S.historyView.id)}/flows/${encodeURIComponent(id)}`
        : '/api/flows/' + id
    );
    S.selected = flow;
    // 切换请求时保留当前页签（如「响应」「请求」），仅在新请求不支持该页签时回退到「概览」
    if (S.detailTab === 'messages' && !hasMessages(flow)) S.detailTab = 'overview';
    if (S.detailTab === 'diff' && !compareBaseIdFor(flow)) S.detailTab = 'overview';
    S.detailSearch = '';
    S.detailUrlOpen = false;
    renderDetail();
  } catch (err) {
    toast('读取详情失败: ' + err.message);
  }
}

function kv(pairs) {
  const items = pairs.filter(([, v]) => v !== undefined && v !== null && v !== '');
  if (!items.length) return '<p class="hint">（无）</p>';
  return `<dl class="kv">${items
    .map(([k, v]) => {
      // 值可以是 { html } —— 详情里的「应用 / 设备」行要带图标，不能整体 esc
      const body =
        v && typeof v === 'object' && typeof v.html === 'string' ? v.html : esc(v);
      return `<dt>${esc(k)}</dt><dd>${body}</dd>`;
    })
    .join('')}</dl>`;
}

const HOT_HEADERS = new Set([
  'content-type', 'authorization', 'cookie', 'set-cookie', 'user-agent', 'host', 'origin', 'referer',
  'content-length', 'location', 'accept-encoding', 'proxy-authorization', 'x-requested-with',
]);

function headersKv(headers, side) {
  const entries = Object.entries(headers || {});
  if (!entries.length) return '<p class="hint">（无）</p>';
  return `<dl class="kv headers">${entries
    .map(([k, v], i) => {
      const val = Array.isArray(v) ? v.join('\n') : String(v);
      const hot = HOT_HEADERS.has(k.toLowerCase()) ? ' hot' : '';
      return `<div class="kv-row${hot}" data-hd-row="${side}:${i}" title="点击复制此行"><dt>${esc(k)}</dt><dd>${esc(val)}</dd></div>`;
    })
    .join('')}</dl>`;
}

const SEC_FOLD_KEY = 'reqlite-sec-fold';
function loadSecFold() {
  const def = { 'req-head': false, 'req-body': false, 'res-head': true, 'res-body': false };
  try {
    const saved = JSON.parse(localStorage.getItem(SEC_FOLD_KEY) || '{}');
    if (saved && typeof saved === 'object') return { ...def, ...saved };
  } catch (_) {
    /* ignore */
  }
  return def;
}
function saveSecFold(map) {
  try {
    localStorage.setItem(SEC_FOLD_KEY, JSON.stringify(map));
  } catch (_) {
    /* ignore */
  }
}
S.secFold = loadSecFold();

/** 请求头/响应头区块：支持点击顶栏折叠 + 行 hover 复制 + 复制全部 / 复制 JSON */
function headerSec(title, headers, side, cls = '') {
  const n = Object.keys(headers || {}).length;
  const foldKey = `${side}-head`;
  const collapsed = !!(S.secFold && S.secFold[foldKey]);
  const tools = n
    ? `<span class="body-tools">
        <button class="body-tool" data-hd-copy="${side}" title="按行复制全部（每行 name: value）">复制全部</button>
        <button class="body-tool" data-hd-json="${side}" title="复制为 JSON 对象">复制 JSON</button>
      </span>`
    : '';
  return `<div class="sec sec-card${cls ? ' ' + cls : ''}${collapsed ? ' collapsed' : ''}" data-sec-fold="${foldKey}"><div class="sec-head sec-foldable" data-fold-toggle="${foldKey}" title="点击展开 / 收起"><span class="sec-caret" aria-hidden="true"></span><span class="sec-title">${esc(title)}</span><span class="sec-badge">${n} 项</span><span class="spacer"></span>${tools}</div><div class="sec-scroll">${headersKv(headers, side)}</div></div>`;
}

/** 请求 / 响应页：头部与正文之间一条可上下拖的线，把高度分给更关心的那半 */
function splitLayout(headHtml, bodyHtml) {
  return `${headHtml}
    <div class="hsplit" id="dSplit" role="separator" aria-orientation="horizontal" tabindex="0"
      title="上下拖动调整高度 · 双击复位"></div>
    ${bodyHtml}`;
}

/** 原始报文文本（渲染与复制共用一份逻辑） */
function rawTextOf(f, side) {
  const lines =
    side === 'req'
      ? [`${f.method} ${f.path || f.url || '/'} HTTP/1.1`]
      : [`HTTP/1.1 ${f.status || 0} ${f.statusText || ''}`.trim()];
  const headers = side === 'req' ? f.reqHeaders : f.resHeaders;
  for (const [k, v] of Object.entries(headers || {})) lines.push(`${k}: ${Array.isArray(v) ? v.join('\n') : v}`);
  const body = side === 'req' ? f.reqBody : f.resBody;
  if (body) lines.push('', body);
  return lines;
}

/**
 * 握手失败行的详情。两种情况：
 *  · 还没自动跳过（第 1 次失败）：说明原因，给「立即跳过解密」的快捷方式；
 *  · 已自动跳过（连续 2 次）：标明「已跳过解密」，解释现在看不到明文，给「重新尝试解密」。
 * 处理方向始终是「让客户端信任证书」而不是「维护白名单」。
 */
function renderTlsDetail(pane, f) {
  const why = tlsReason(f.reason);
  const d = f.detail || {};
  const skipped = !!f.skipped;
  pane.innerHTML = `
    <div class="dhead tls-dhead">
      <div class="dline">
        <span class="dmethod tls">TLS</span>
        <span class="durl">${esc(f.host)}</span>
        <button class="btn icon ghost dclose" id="detailClose" title="关闭详情，让列表占满宽度" aria-label="关闭详情">✕</button>
      </div>
      <div class="dmeta">
        <span class="st ${skipped ? 'skip' : 'fail'}">${skipped ? '已跳过解密' : '连接失败'}</span>
        <span>端口 <b>${esc(f.port || 443)}</b></span>
        <span>次数 <b>${Number(f.count) || 1}</b></span>
        <span>${fmtClock(f.lastAt)}</span>
        <span class="dactions">
          ${
            skipped
              ? `<button class="btn primary" data-pt-retry="${esc(f.host)}">重新尝试解密</button>`
              : `<button class="btn primary" data-pt-skip="${esc(f.host)}">立即跳过解密</button>`
          }
          <button class="btn ghost" data-tls-dismiss="${esc(f.host)}">忽略这条提醒</button>
        </span>
      </div>
    </div>
    <div class="dbody tls-dbody">
      <div class="sec"><div class="sec-head">失败原因 <span class="hint">判定</span></div>
        <p class="hint tls-reason-title">${esc(netTr(why.short))}</p>
        <p class="hint">${esc(netTr(why.detail))}</p>
        <p class="hint tls-error">${esc(f.error || '—')}</p>
      </div>
      <div class="sec"><div class="sec-head">连接信息</div>
        ${kv([
          ['SNI', d.sni || '—'],
          ['ALPN', d.alpn || 'not negotiated'],
          ['Handshake', d.established ? 'completed' : 'failed'],
        ])}
      </div>
      <div class="sec"><div class="sec-head">现在是什么状态</div>
        ${
          skipped
            ? `<p class="hint">连续 ${Number(f.count) || 2} 次握手失败后，iReq 已经自动把这个域名改成原样透传：
                 <b>App 能正常连上，但这条 HTTPS 看不到明文</b>。要让明文回来，只有让客户端信任根证书这一条路
                 （系统服务常见的是证书固定，装了证书也不认）。</p>
               <p class="hint">处理好之后点上面的「重新尝试解密」，iReq 会重新给它签证书试一次。</p>`
            : `<p class="hint">再看下一次握手：如果又失败，iReq 会自动改成原样透传（App 能连上，但看不到明文），
                 并在列表里保留这一行做标记。</p>
               <p class="hint">想马上让它连上，可以先点「立即跳过解密」。</p>`
        }
      </div>
      <div class="sec"><div class="sec-head">怎么让明文回来</div>
        <p class="hint">① 装并信任 iReq 的根证书（「证书与连接」里一键安装；手机上要装描述文件并在证书信任设置里打开）。</p>
        <p class="hint">② 客户端如果做了证书固定（pinning），需要在 App 里关掉，或者换 Debug 包。</p>
        <p class="hint">③ 端口跑的不是 HTTP（私有二进制协议），那本来就没法解密，透传就是正确做法。</p>
      </div>
    </div>`;
  pane.querySelector('#detailClose')?.addEventListener('click', closeDetail);
}

function renderDetail() {
  const f = S.selected;
  const pane = $('#detail');
  if (!f) return;
  // 换一条请求就停掉上一条的消息轮询，别让它在后台一直打接口
  stopMsgPoll();
  if (f.kind === 'tls') return renderTlsDetail(pane, f);
  renderCmpBar();

  const tabs = [
    ['overview', '概览'],
    ['request', '请求'],
    ['response', '响应'],
    ['timing', '耗时'],
    ['raw', '原始'],
  ];
  if (hasMessages(f)) tabs.splice(3, 0, ['messages', '消息']);
  // 有对照物才给对比页签：手选的基准优先，其次重放关系里的原请求
  const cmpId = compareBaseIdFor(f);
  if (cmpId) tabs.push(['diff', S.cmpBaseId && S.cmpBaseId === cmpId ? '与基准对比' : '对比原请求']);

  const bodyHtml =
    S.detailTab === 'overview'
      ? tabOverview(f)
      : S.detailTab === 'request'
      ? tabRequest(f)
      : S.detailTab === 'response'
      ? tabResponse(f)
      : S.detailTab === 'timing'
      ? tabTiming(f)
      : S.detailTab === 'messages'
      ? tabMessages(f)
      : S.detailTab === 'diff'
      ? tabDiff(f, cmpId)
      : tabRaw(f);

  // 请求 / 响应页才有「头部 ↔ 正文」这条可上下拖的线
  const splitTab = S.detailTab === 'request' || S.detailTab === 'response';

  pane.innerHTML = `
    <div class="dhead">
      <div class="dline">
        <div class="durl-box">
          <span class="dmethod m ${esc(f.method)}">${esc(f.method)}</span>
          <span class="durl${S.detailUrlOpen ? '' : ' clamp2'}" id="detailUrl">${urlHtml(f)}</span>
          <span class="dhead-actions">
            <button type="button" class="btn icon ghost" id="detailUrlMore" hidden
              title="展开完整 URL" aria-label="展开完整 URL" aria-expanded="false">▾</button>
            <button type="button" class="btn icon ghost" id="copyUrl" title="复制完整 URL" aria-label="复制完整 URL">⧉</button>
          </span>
        </div>
        <button type="button" class="btn icon ghost dclose" id="detailClose" title="关闭详情，让列表占满宽度" aria-label="关闭详情">✕</button>
      </div>
      <div class="dmeta">
        <span class="dmeta-stats">
          <span class="st ${statusClass(f.status)}">${esc(f.error ? 'ERR' : f.status || '—')} ${esc(f.statusText || '')}</span>
          <span class="dmeta-chip">耗时 <b>${fmtTime(f.duration)}</b></span>
          <span class="dmeta-chip">↑ <b>${fmtSize(f.reqSize)}</b> · ↓ <b>${fmtSize(f.resSize)}</b></span>
          <span class="dmeta-chip">${fmtClock(f.ts)}</span>
          ${f.mocked ? '<span class="tag mock">MOCK</span>' : ''}
          ${f.replayOf ? '<span class="tag replay">REPLAY</span>' : ''}
          ${f.mapped ? `<span class="tag mapped" title="这条请求被域名映射改发到 ${esc(f.mapped)}">→ ${esc(f.mapped)}</span>` : ''}
        </span>
        <span class="dactions">
          ${f.tunneled ? `<button class="btn" id="actDecryptHost" title="只解密这一个域名：加入解密范围，之后重开 App 就能看到明文">解密这个域名</button>` : ''}
          ${f.tunneled && f.app ? `<button class="btn ghost" id="actDecryptApp" title="把这个应用的所有域名都解密">解密 ${esc(String(f.app).slice(0, 12))}</button>` : ''}
          <button class="btn dact-btn" id="actReplay" title="编辑并重新发送这条请求">
            <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><path d="M13 8a5 5 0 1 1-1.3-3.4M13 2.5v2.6h-2.6" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>
            <span>重放</span>
          </button>
          <button class="btn dact-btn dact-mock" id="actMock" title="用这条请求快速创建一条 Mock 规则">
            <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><path d="M2 5h4.2L9 11h5M9 5h5" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/><circle cx="11.5" cy="11" r="1.4" fill="currentColor"/></svg>
            <span>Mock</span>
          </button>
          <button class="btn icon ghost dact-star" id="actStar" title="收藏这条请求的「应用 + 接口」，下次一点就筛回来" aria-label="收藏">
            <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true"><path d="m8 2.2 1.8 3.6 4 .6-2.9 2.8.7 4L8 11.3 4.4 13.2l.7-4-2.9-2.8 4-.6L8 2.2Z" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/></svg>
          </button>
          <div class="more-wrap" id="flowMoreWrap">
            <button class="btn icon ghost" id="btnFlowMore" title="更多操作" aria-haspopup="true"
              aria-expanded="false" aria-label="更多操作">⋯</button>
            <div class="more-menu" id="flowMoreMenu" hidden>
              <button class="more-item" id="actBreak" title="给这个路径加一条断点规则：下次命中时停下来让你改">断点…</button>
              <button class="more-item" id="actMap" title="把这个域名映射到别的机器：配一次就一直生效">域名映射…</button>
              <button class="more-item" id="actBase" title="把它设为对比基准：别的请求详情里就能跟它比，再点一次取消">${
                S.cmpBaseId === f.id ? '取消基准' : '对比基准'
              }</button>
              <button class="more-item" id="actNet">网络模拟…</button>
              <button class="more-item" id="actCurl">复制 cURL</button>
            </div>
          </div>
        </span>
      </div>
      <div class="tabs" id="tabs">
        ${tabs
          .map(
            ([k, label]) =>
              `<button data-tab="${k}" class="${S.detailTab === k ? 'on' : ''}">${label}</button>`
          )
          .join('')}
        <span class="spacer"></span>
        <span class="dsearch">
          <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><path d="M11.7 10.3a6 6 0 1 0-1.4 1.4l3 3a1 1 0 0 0 1.4-1.4l-3-3ZM7 11a4 4 0 1 1 0-8 4 4 0 0 1 0 8Z" fill="currentColor"/></svg>
          <input id="detailSearch" class="dsearch-input" placeholder="搜详情…" value="${esc(S.detailSearch)}" spellcheck="false" />
          <span class="dsearch-count" id="detailSearchCount"></span>
        </span>
        <button data-tab="copy-body" class="dcopy-body" title="一键复制完整响应体">
          <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><rect x="5.5" y="5.5" width="8" height="8" rx="1.4" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M10.5 4V3.3A1.8 1.8 0 0 0 8.7 1.5H3.3A1.8 1.8 0 0 0 1.5 3.3v5.4a1.8 1.8 0 0 0 1.8 1.8H4" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>
          <span>复制响应体</span>
        </button>
      </div>
    </div>
    <div class="dbody${splitTab ? ' can-split' : ''}">${bodyHtml}</div>`;

  // URL 超过两行才给「展开」；展开后可以收起
  const urlEl = $('#detailUrl');
  const urlMore = $('#detailUrlMore');
  const syncUrlClamp = () => {
    if (!urlEl || !urlMore) return;
    if (S.detailUrlOpen) {
      urlMore.hidden = false;
      urlMore.textContent = '▴';
      urlMore.title = '收起完整 URL';
      urlMore.setAttribute('aria-label', '收起完整 URL');
      urlMore.setAttribute('aria-expanded', 'true');
      return;
    }
    urlMore.textContent = '▾';
    urlMore.title = '展开完整 URL';
    urlMore.setAttribute('aria-label', '展开完整 URL');
    urlMore.setAttribute('aria-expanded', 'false');
    urlMore.hidden = urlEl.scrollHeight <= urlEl.clientHeight + 2;
  };
  requestAnimationFrame(syncUrlClamp);
  window.addEventListener('resize', syncUrlClamp, { once: true });
  if (urlMore) {
    urlMore.addEventListener('click', (e) => {
      e.stopPropagation();
      S.detailUrlOpen = !S.detailUrlOpen;
      renderDetail();
    });
  }
  const addToScope = async (kind, value) => {
    try {
      const cfg = await api('/api/config');
      const ms = cfg.mitmScope || { mode: 'list', domains: [], apps: [] };
      const key = kind === 'app' ? 'apps' : 'domains';
      const v = String(value || '').trim();
      if (!v) return;
      const list = Array.from(new Set([...(ms[key] || []), v]));
      await api('/api/config', { method: 'PUT', body: { mitmScope: { ...ms, mode: 'list', [key]: list } } });
      toast(kind === 'app' ? `已把 ${v} 加入解密范围，重开这个应用后生效` : `已把 ${v} 加入解密范围，重开这个 App 后生效`);
      closeDetail();
      renderList();
    } catch (err) {
      toast('操作失败：' + err.message);
    }
  };
  $('#actDecryptHost')?.addEventListener('click', (e) => {
    e.stopPropagation();
    addToScope('host', f.host);
  });
  $('#actDecryptApp')?.addEventListener('click', (e) => {
    e.stopPropagation();
    addToScope('app', f.app);
  });

  $('#copyUrl')?.addEventListener('click', (e) => {
    e.stopPropagation();
    copyText(f.url || '', '已复制完整 URL');
  });

  // 详情内搜索：不改结构，只把命中的文本包成 <mark>，并滚到第一处
  const search = $('#detailSearch');
  if (search) {
    search.addEventListener('input', () => {
      S.detailSearch = search.value;
      applyDetailSearch();
    });
    search.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        search.value = '';
        S.detailSearch = '';
        applyDetailSearch();
        search.blur();
      }
    });
  }
  applyDetailSearch();

  $('#tabs').addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-tab]');
    if (!btn) return;
    if (btn.dataset.tab === 'copy-body') {
      copyText(f.resBody || '', '响应体已复制');
      return;
    }
    S.detailTab = btn.dataset.tab;
    renderDetail();
  });

  $('#detailClose')?.addEventListener('click', closeDetail);

  // 详情头部低频操作收进「⋯」：断点 / 映射 / 基准 / 网络 / curl 平时用不到，
  // 8 个按钮挤一行在窄详情里会换行，把 dmeta 撑高
  const flowMoreBtn = $('#btnFlowMore');
  const flowMoreMenu = $('#flowMoreMenu');
  if (flowMoreBtn && flowMoreMenu) {
    flowMoreBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const open = flowMoreMenu.hidden;
      flowMoreMenu.hidden = !open;
      flowMoreBtn.setAttribute('aria-expanded', String(open));
    });
    flowMoreMenu.addEventListener('click', () => {
      flowMoreMenu.hidden = true;
      flowMoreBtn.setAttribute('aria-expanded', 'false');
    });
  }

  if (splitTab) bindDetailSplit(pane);

  // 点击请求头 / 请求体 / 响应头 / 响应体顶栏折叠/展开（点内部按钮不触发）
  pane.querySelectorAll('[data-fold-toggle]').forEach((head) => {
    head.addEventListener('click', (e) => {
      if (e.target.closest('button, a, input, select')) return;
      const key = head.dataset.foldToggle;
      if (!key) return;
      const card = head.closest('.sec-card');
      if (card && card.classList.contains('body-fs')) return;
      const next = !S.secFold[key];
      S.secFold[key] = next;
      saveSecFold(S.secFold);
      if (card) card.classList.toggle('collapsed', next);
      const dbody = pane.querySelector('.dbody.can-split');
      if (dbody) {
        const top = dbody.querySelector('.split-top');
        const bot = dbody.querySelector('.split-bottom');
        dbody.classList.toggle('top-collapsed', !!(top && top.classList.contains('collapsed')));
        dbody.classList.toggle('bot-collapsed', !!(bot && bot.classList.contains('collapsed')));
      }
    });
  });
  const dbodyEl = pane.querySelector('.dbody.can-split');
  if (dbodyEl) {
    const top = dbodyEl.querySelector('.split-top');
    const bot = dbodyEl.querySelector('.split-bottom');
    dbodyEl.classList.toggle('top-collapsed', !!(top && top.classList.contains('collapsed')));
    dbodyEl.classList.toggle('bot-collapsed', !!(bot && bot.classList.contains('collapsed')));
  }

  $('#actReplay')?.addEventListener('click', openReplay);
  $('#actMock')?.addEventListener('click', () => openQuickMock(f));
  $('#actBreak')?.addEventListener('click', () => breakThisFlow(f));
  $('#actMap')?.addEventListener('click', () => openMapPanel(f.host));
  $('#actBase')?.addEventListener('click', () => (S.cmpBaseId === f.id ? clearCompareBase() : setCompareBase(f)));
  $('#actNet')?.addEventListener('click', (e) => openFlowNetMenu(e, f));
  $('#actStar')?.addEventListener('click', () => bookmarkFlow(f));
  $('#actCurl')?.addEventListener('click', () => {
    copyText(toCurl(f), 'cURL 已复制');
  });

  if (f.replayOf) {
    $$('[data-goto]').forEach((el) =>
      el.addEventListener('click', () => selectFlow(el.dataset.goto))
    );
  }

  if (S.detailTab === 'messages' && hasMessages(f)) {
    renderMsgList(f);
    startMsgPoll(f);
  }
}

/**
 * 在当前详情页签里搜索：把命中的文本包成 <mark class="dhit">，其余结构不动。
 * 请求头 / 响应头 / 正文 / 原始报文都能搜 —— 它们都是文本节点。
 */
function applyDetailSearch() {
  const body = document.querySelector('.dbody');
  const counter = document.getElementById('detailSearchCount');
  if (!body) return;
  for (const m of body.querySelectorAll('mark.dhit')) {
    m.replaceWith(document.createTextNode(m.textContent));
  }
  const q = String(S.detailSearch || '').trim();
  if (!q) {
    if (counter) counter.textContent = '';
    return;
  }
  const esc = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const testRe = new RegExp(esc, 'i');
  const walker = document.createTreeWalker(body, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      const v = node.nodeValue;
      if (!v || !v.trim()) return NodeFilter.FILTER_REJECT;
      const p = node.parentElement;
      if (!p || p.closest('mark,input,textarea,select,button,script,style')) return NodeFilter.FILTER_REJECT;
      return testRe.test(v) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT;
    },
  });
  const nodes = [];
  while (walker.nextNode()) nodes.push(walker.currentNode);
  let total = 0;
  const re = new RegExp(esc, 'gi');
  for (const node of nodes) {
    const text = node.nodeValue;
    re.lastIndex = 0;
    if (!re.test(text)) continue;
    re.lastIndex = 0;
    const frag = document.createDocumentFragment();
    let last = 0;
    let m;
    while ((m = re.exec(text))) {
      if (m.index > last) frag.appendChild(document.createTextNode(text.slice(last, m.index)));
      const mark = document.createElement('mark');
      mark.className = 'dhit';
      mark.textContent = m[0];
      frag.appendChild(mark);
      total += 1;
      last = m.index + m[0].length;
      if (!m[0].length) re.lastIndex += 1;
    }
    if (last < text.length) frag.appendChild(document.createTextNode(text.slice(last)));
    node.parentNode.replaceChild(frag, node);
  }
  if (counter) counter.textContent = total ? `${total} 处` : '无匹配';
  const first = body.querySelector('mark.dhit');
  if (first) first.scrollIntoView({ block: 'center' });
}

function urlHtml(f) {
  const raw = String(f.url || '');
  const i = raw.indexOf('://');
  const scheme = i > 0 ? raw.slice(0, i + 3) : '';
  const rest = i > 0 ? raw.slice(i + 3) : raw;
  const qi = rest.indexOf('?');
  const path = qi >= 0 ? rest.slice(0, qi) : rest;
  const query = qi >= 0 ? rest.slice(qi) : '';
  return `<span class="scheme">${esc(scheme)}</span>${esc(path)}<span class="q">${esc(query)}</span>`;
}

function tabOverview(f) {
  // 本机流量统一叫「本机」，后面仍带上原始 IP 便于排查；远程设备不再显示「未知 xx」
  const dev = f.deviceLabel || [f.platform, f.clientIp].filter(Boolean).join(' · ') || '未知设备';
  const devText =
    f.clientIp && !String(dev).includes(f.clientIp) ? `${dev} · ${f.clientIp}` : dev;
  const rows = [
    ['主机', f.host],
    ['路径', f.path],
    ['接口结构', f.route],
    ['设备', devText ? { html: ICONS().deviceHtml(devText, f.deviceKey) + `<span>${esc(devText)}</span>` } : ''],
    ['应用', f.app ? { html: ICONS().iconHtml(f.app, 'md') + `<span>${esc(f.app)}</span>` } : ''],
    [
      '应用来源',
      f.appSource === 'process'
        ? '本机进程（按连接精确匹配）'
        : f.appSource === 'alias'
        ? 'UA 别名（手动映射）'
        : 'User-Agent 推断（远程设备可用 UA 别名标注）',
    ],
    ...(f.process
      ? [
          ['进程', `${f.process.name} · PID ${f.process.pid}`],
          ['可执行文件', f.process.path || f.process.command],
        ]
      : []),
    [
      '协议',
      f.tunneled
        ? 'HTTPS（安全透传，未解密）'
        : f.scheme === 'https'
        ? 'HTTPS（已解密）'
        : f.scheme === 'http'
        ? 'HTTP'
        : f.scheme,
    ],
    // 只有非 HTTP/1.1 才单独列一行：解密出来的 h2 流量要能一眼看出协议版本
    ...(/^HTTP\/2/i.test(f.httpVersion || '') ? [['协议版本', 'HTTP/2']] : []),
    ['状态', f.status ? `${f.status} ${f.statusText || ''}` : '请求失败'],
    ['耗时', fmtTime(f.duration)],
    ['请求大小', fmtSize(f.reqSize)],
    ['响应大小', fmtSize(f.resSize)],
    ['响应类型', f.resContentType],
    ['请求头数量', Object.keys(f.reqHeaders || {}).length],
    ['来源', f.mocked ? 'Mock 规则：' + (f.mockRule || '') : f.replayOf ? '重放' : f.reverse ? '反向代理（服务端被动接收）' : '代理转发'],
  ];
  let notice = '';
  if (f.error) notice += `<div class="notice err">${esc(f.error)}</div>`;
  if (f.mocked) notice += `<div class="notice">该请求被本地 Mock 拦截，没有打到上游。</div>`;
  if (f.reqBodyTruncated || f.resBodyTruncated)
    notice += `<div class="notice">body 超过 2MB，仅记录了前面部分。</div>`;
  if (f.replayOf)
    notice += `<div class="notice">重放自 <a href="#" data-goto="${f.replayOf}">原请求</a>。</div>`;
  if (f.note) notice += `<div class="notice">${esc(f.note)}</div>`;
  const protoVal = f.ws
    ? 'WebSocket'
    : f.sse
    ? 'SSE'
    : /^HTTP\/2/i.test(f.httpVersion || '')
    ? 'HTTPS · HTTP/2'
    : f.tunneled
    ? 'HTTPS 透传'
    : (f.scheme || 'HTTP').toUpperCase();
  const cards = `<div class="dov-cards">
    <div class="dov-stat"><span>状态</span><b class="st-val ${statusClass(f.status)}">${esc(f.error ? 'ERR' : f.status || '—')}</b></div>
    <div class="dov-stat"><span>耗时</span><b>${fmtTime(f.duration)}</b></div>
    <div class="dov-stat"><span>传输</span><b>${fmtSize((f.reqSize || 0) + (f.resSize || 0))}</b></div>
    <div class="dov-stat"><span>协议</span><b>${esc(protoVal)}</b></div>
  </div>`;
  return notice + cards + `<div class="sec dov-card">${kv(rows)}</div>`;
}

/* ------------------------------------------------------- 分阶段耗时 */

/* 顺序即连接生命周期：DNS → TCP → TLS → 发出请求 → 等首字节 → 下载 */
const TIMING_ROWS = [
  ['dns', 'DNS 解析', 'dns'],
  ['tcp', 'TCP 连接', 'tcp'],
  ['tls', 'TLS 握手', 'tls'],
  ['wait', '等待首字节', 'wait'],
  ['download', '内容下载', 'download'],
];

/** 把 timings 摊成「耗时 + 偏移」的段，列表微条与详情瀑布图共用 */
function timingSpans(f) {
  const t = f && f.timings;
  if (!t) return [];
  const out = [];
  let off = 0;
  for (const [key, label, cls] of TIMING_ROWS) {
    // 明文 HTTP 没有 TLS 握手，列一个 0ms 的 TLS 行只会让人以为「握手不用时间」
    if (key === 'tls' && f.scheme !== 'https') continue;
    const v = t[key];
    if (v === null || v === undefined) continue;
    out.push({ key, label, cls, ms: v, offset: off });
    off += v;
  }
  // 各段之和与总耗时的差额：连接建立前的排队、时钟粒度等，统一显示为「其他」，
  // 否则瀑布图会缺一块，看着像少统计了
  const total = Number(t.total || f.duration || 0);
  const rest = total - off;
  if (out.length && rest > 1) out.push({ key: 'other', label: '其他', cls: 'other', ms: rest, offset: off });
  return out;
}

/** 列表「耗时」列里的分段微条：一眼看出慢在握手还是慢在等响应 */
function timingBar(f) {
  const spans = timingSpans(f);
  if (!spans.length) return '';
  const total = spans.reduce((a, s) => a + s.ms, 0) || 1;
  const seg = spans
    .filter((s) => s.ms > 0)
    .map(
      (s) =>
        `<i class="${s.cls}" style="flex:${Math.max(s.ms, total * 0.02)}" title="${esc(
          s.label
        )} ${fmtTime(s.ms)}"></i>`
    )
    .join('');
  return seg ? `<span class="tbar" aria-hidden="true">${seg}</span>` : '';
}

function tabTiming(f) {
  const spans = timingSpans(f);
  if (!spans.length) {
    return `<div class="notice">这条请求没有分阶段计时。</div>
      <div class="sec">${kv([['总耗时', fmtTime(f.duration)]])}</div>
      <p class="hint">Mock 本地返回、HAR 导入的记录、以及旧版本抓到的流量都没有分段计时；真实转发一次之后就有。</p>`;
  }
  const total = spans.reduce((a, s) => a + s.ms, 0) || 1;
  const head = spans
    .map(
      (s) =>
        `<i class="${s.cls}" style="flex:${Math.max(s.ms, total * 0.01)}" title="${esc(
          s.label
        )} ${fmtTime(s.ms)}"></i>`
    )
    .join('');
  const rows = spans
    .map((s) => {
      const pct = Math.max(0, Math.min(100, (s.ms / total) * 100));
      const left = Math.max(0, Math.min(100, (s.offset / total) * 100));
      return `<div class="wf-row">
        <span class="wf-label">${esc(s.label)}</span>
        <span class="wf-track"><i class="${s.cls}" style="left:${left}%;width:${pct}%"></i></span>
        <span class="wf-ms">${fmtTime(s.ms)}</span>
        <span class="wf-pct">${pct.toFixed(0)}%</span>
      </div>`;
    })
    .join('');
  const reused =
    f.timings && f.timings.reused
      ? '<p class="hint">复用了已有连接（keep-alive），所以 DNS / TCP / TLS 都是 0ms —— 这是正常的。</p>'
      : '';
  // 目标是 IP 时 Node 不做域名解析，DNS 段本来就没有；不解释一句会被当成漏统计
  const noDns =
    f.timings && (f.timings.dns === null || f.timings.dns === undefined) && !f.timings.reused
      ? '<p class="hint">目标是 IP，没有 DNS 解析这一步。</p>'
      : '';
  const waitMs = f.timings.wait;
  return `<div class="sec">
      <div class="sec-head">分段耗时<span class="fill"></span><span class="hint">条宽按总耗时归一</span></div>
      <div class="wf-sum">${head}</div>
      ${reused}${noDns}
      <div class="wf">${rows}</div>
    </div>
    <div class="sec">${kv([
      ['总耗时', fmtTime(f.duration)],
      ['等待首字节', waitMs === null || waitMs === undefined ? '—' : fmtTime(waitMs)],
      ['连接复用', f.timings.reused ? '是（keep-alive）' : '否'],
    ])}</div>`;
}

/* ------------------------------------------------ WebSocket 帧 / SSE 消息 */

/* 帧和消息都只存在服务端，进页面时列表不带它们（可能几万条）。
 * 打开「消息」页签时才按需取，会话还在进行中就用轮询跟着刷 —— 
 * 单独开 SSE 通道推每一帧，长连接会把控制台自己刷死。 */
const MSG_POLL_MS = 1200;

S.msgData = null;
S.msgFlowId = '';
S.msgTimer = null;
S.msgDir = 'all';
S.msgOpen = new Set();

function isSseFlow(f) {
  const ct = (f && (f.resContentType || (f.resHeaders || {})['content-type'])) || '';
  return /text\/event-stream/i.test(String(ct));
}

function hasMessages(f) {
  return !!(f && f.kind !== 'tls' && (f.ws || isSseFlow(f)));
}

/** 优先用轮询拿到的最新数据；归档里的记录自带 wsFrames / sseMessages */
function msgSource(f) {
  if (S.msgData && S.msgFlowId === f.id) return S.msgData;
  if (f.ws) {
    const frames = f.wsFrames || [];
    return {
      ws: {
        live: !!f.pending,
        frames,
        count: f.wsFrameCount || frames.length,
        dropped: f.wsFramesDropped || 0,
        bytes: f.wsBytes || 0,
        compressed: f.wsCompressed || 0,
        protocol: f.wsProtocol || '',
        extensions: f.wsExtensions || '',
      },
      sse: null,
    };
  }
  const messages = f.sseMessages || [];
  return {
    ws: null,
    sse: {
      live: !!f.pending,
      messages,
      count: f.sseCount || messages.length,
      comments: f.sseComments || 0,
      dropped: f.sseDropped || 0,
    },
  };
}

function tabMessages(f) {
  const src = msgSource(f) || {};
  const ws = src.ws;
  const head = ws
    ? `<div class="msg-head">
        <span class="msg-kind">WebSocket</span>
        ${ws.protocol ? `<span class="msg-meta">子协议 ${esc(ws.protocol)}</span>` : ''}
        ${ws.extensions ? `<span class="msg-meta">扩展 ${esc(ws.extensions)}</span>` : ''}
        <span class="msg-meta" id="msgCount"></span>
        <span class="msg-meta" id="msgDropped"></span>
        <span class="msg-meta" id="msgBytes"></span>
        <span class="fill"></span>
        <span class="msg-dirbar" id="msgDirBar">
          <button type="button" data-msg-dir="all" class="${S.msgDir === 'all' ? 'on' : ''}">全部</button>
          <button type="button" data-msg-dir="up" class="${S.msgDir === 'up' ? 'on' : ''}">上行</button>
          <button type="button" data-msg-dir="down" class="${S.msgDir === 'down' ? 'on' : ''}">下行</button>
        </span>
      </div>`
    : `<div class="msg-head">
        <span class="msg-kind">SSE</span>
        <span class="msg-meta" id="msgCount"></span>
        <span class="msg-meta" id="msgComments"></span>
        <span class="msg-meta" id="msgDropped"></span>
        <span class="fill"></span>
        <span class="msg-meta">空行分隔一条消息，注释行是心跳</span>
      </div>`;
  const note = ws
    ? '文本帧给预览，二进制只记体积；压缩帧（permessage-deflate）不解压，只标出来。'
    : '按 SSE 规范切分：多行 data 合并成一条，只有 event 没有 data 的块不算消息。';
  return `<div class="sec">${head}<div class="msg-list" id="msgList"></div></div><p class="hint">${note}</p>`;
}

function msgFrameHtml(fr) {
  const key = String(fr.seq !== undefined ? fr.seq : fr.i);
  const open = S.msgOpen.has(key);
  const up = fr.dir === 'up';
  const note = fr.compressed
    ? '压缩帧，不解压'
    : fr.op === 'binary'
    ? '二进制，只记体积'
    : fr.truncated
    ? '预览已截断'
    : '';
  const preview = fr.preview ? String(fr.preview).replace(/\s+/g, ' ').slice(0, 180) : '';
  return `<div class="msg-item ${open ? 'open' : ''}" data-msg-key="${esc(key)}">
    <div class="msg-row">
      <span class="msg-at">+${fr.at}ms</span>
      <span class="msg-dir ${up ? 'up' : 'down'}" title="${up ? '上行' : '下行'}">${up ? '↑' : '↓'}</span>
      <span class="msg-op">${esc(fr.compressed ? 'text*' : fr.op)}</span>
      <span class="msg-size">${fmtSize(fr.size)}</span>
      <span class="msg-preview">${esc(preview)}${note ? `<em>${esc(note)}</em>` : ''}</span>
    </div>
    ${open ? `<pre class="msg-body">${esc(fr.preview || note || '（无内容）')}</pre>` : ''}
  </div>`;
}

function msgSseHtml(m) {
  const key = 's' + m.i;
  const open = S.msgOpen.has(key);
  const preview = String(m.preview || '').replace(/\s+/g, ' ').slice(0, 180);
  return `<div class="msg-item ${open ? 'open' : ''}" data-msg-key="${esc(key)}">
    <div class="msg-row">
      <span class="msg-at">+${m.at}ms</span>
      <span class="msg-dir down" title="服务端推送">↓</span>
      <span class="msg-op ev">${esc(m.event || 'message')}</span>
      <span class="msg-size">${fmtSize(m.size)}</span>
      <span class="msg-preview">${esc(preview)}${m.truncated ? '<em>预览已截断</em>' : ''}${m.id ? `<em>id ${esc(m.id)}</em>` : ''}</span>
    </div>
    ${open ? `<pre class="msg-body">${esc(m.preview || '（空）')}</pre>` : ''}
  </div>`;
}

function renderMsgList(f) {
  const list = $('#msgList');
  if (!list || !f) return;
  const src = msgSource(f) || {};
  const ws = src.ws;
  const sse = src.sse;
  const countEl = $('#msgCount');
  const bar = $('#msgDirBar');

  // 轮询只换 innerHTML，这两个容器本身一直在，绑定一次就够
  if (bar && !bar.dataset.bound) {
    bar.dataset.bound = '1';
    bar.addEventListener('click', (e) => {
      const b = e.target.closest('[data-msg-dir]');
      if (!b) return;
      S.msgDir = b.dataset.msgDir;
      $$('#msgDirBar button').forEach((x) => x.classList.toggle('on', x.dataset.msgDir === S.msgDir));
      renderMsgList(S.selected);
    });
  }
  if (!list.dataset.bound) {
    list.dataset.bound = '1';
    list.addEventListener('click', (e) => {
      const item = e.target.closest('.msg-item');
      if (!item) return;
      const key = item.dataset.msgKey;
      if (S.msgOpen.has(key)) S.msgOpen.delete(key);
      else S.msgOpen.add(key);
      renderMsgList(S.selected);
    });
  }

  if (ws) {
    const all = ws.frames || [];
    const frames = S.msgDir === 'all' ? all : all.filter((fr) => fr.dir === S.msgDir);
    if (countEl) countEl.textContent = `${ws.live ? '实时' : '已结束'} · ${ws.count} 帧`;
    const droppedEl = $('#msgDropped');
    const bytesEl = $('#msgBytes');
    if (droppedEl) droppedEl.textContent = ws.dropped ? `另有 ${ws.dropped} 帧未记录` : '';
    if (bytesEl) bytesEl.textContent = ws.bytes ? fmtSize(ws.bytes) : '';
    list.innerHTML = frames.length
      ? frames.map(msgFrameHtml).join('')
      : `<p class="hint">${ws.count ? '这个方向上没有帧。' : '还没有帧 —— 等客户端或服务端发一条。'}</p>`;
    return;
  }

  if (sse) {
    const msgs = sse.messages || [];
    if (countEl) countEl.textContent = `${sse.live ? '实时' : '已结束'} · ${sse.count} 条`;
    const commentsEl = $('#msgComments');
    const sseDropped = $('#msgDropped');
    if (commentsEl) commentsEl.textContent = sse.comments ? `${sse.comments} 次心跳` : '';
    if (sseDropped) sseDropped.textContent = sse.dropped ? `另有 ${sse.dropped} 条未记录` : '';
    list.innerHTML = msgs.length
      ? msgs.map(msgSseHtml).join('')
      : '<p class="hint">还没有消息。</p>';
  }
}

/** 会话还在进行中就轮询；归档 / 已结束的直接渲染，不再打接口 */
function startMsgPoll(f) {
  stopMsgPoll();
  if (!f || f.wsFrames || f.sseMessages || S.historyView) return;
  let stopped = false;
  const load = async () => {
    if (stopped) return;
    try {
      const d = await api('/api/flows/' + f.id + '/messages');
      S.msgData = d;
      S.msgFlowId = f.id;
      if (S.selected && S.selected.id === f.id && S.detailTab === 'messages') renderMsgList(f);
      const live = !!((d.ws && d.ws.live) || (d.sse && d.sse.live));
      if (!live) stopMsgPoll();
    } catch (_) {
      stopMsgPoll();
    }
  };
  load();
  S.msgTimer = setInterval(load, MSG_POLL_MS);
  S.msgStop = () => {
    stopped = true;
  };
}

function stopMsgPoll() {
  if (S.msgStop) S.msgStop();
  S.msgStop = null;
  if (S.msgTimer) {
    clearInterval(S.msgTimer);
    S.msgTimer = null;
  }
}

/** 从 base64 头部嗅探真实类型（Content-Type 可能缺失或撒谎） */function sniffMime(b64) {
  let head = '';
  try {
    head = atob(b64.slice(0, 24));
  } catch {
    return '';
  }
  const b = [...head].map((c) => c.charCodeAt(0));
  const eq = (off, sig) => sig.every((v, i) => b[off + i] === v);
  if (eq(0, [0x89, 0x50, 0x4e, 0x47])) return 'image/png';
  if (eq(0, [0xff, 0xd8, 0xff])) return 'image/jpeg';
  if (eq(0, [0x47, 0x49, 0x46])) return 'image/gif';
  if (eq(0, [0x52, 0x49, 0x46, 0x46]) && eq(8, [0x57, 0x45, 0x42, 0x50])) return 'image/webp';
  if (eq(0, [0x42, 0x4d])) return 'image/bmp';
  if (eq(0, [0x00, 0x00, 0x01, 0x00])) return 'image/x-icon';
  if (eq(0, [0x50, 0x4b, 0x03, 0x04])) return 'application/zip';
  if (eq(0, [0x1f, 0x8b])) return 'application/gzip';
  return '';
}

/** 二进制 body 的展示信息：mime / 是否图片 / 下载文件名 */
function binInfoOf(f, kind) {
  const b64 = kind === 'request' ? f.reqBodyBase64 : f.resBodyBase64;
  if (!b64) return null;
  const truncated = kind === 'request' ? f.reqBodyTruncated : f.resBodyTruncated;
  const ct = String(kind === 'request' ? (f.reqHeaders || {})['content-type'] : f.resContentType || '')
    .split(';')[0]
    .trim()
    .toLowerCase();
  const mime = sniffMime(b64) || ct || 'application/octet-stream';
  const pathPart = String(f.path || f.url || '').split('?')[0];
  let name = String(pathPart.split('/').pop() || '').slice(0, 80);
  const extByMime = {
    'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp',
    'image/bmp': 'bmp', 'image/x-icon': 'ico', 'application/zip': 'zip', 'application/gzip': 'gz',
  };
  const ext = extByMime[mime];
  if (ext && !new RegExp(`\\.${ext}$`, 'i').test(name)) name += `.${ext}`;
  return { base64: b64, mime, isImage: /^image\//.test(mime), truncated: !!truncated, name: name || 'body' };
}

/** base64 → hex dump（offset + hex + ascii），默认只看前 4KB */
function hexDump(b64, limit = 4096) {
  const b64Head = b64.slice(0, Math.ceil(limit / 3) * 4);
  let bytes;
  try {
    bytes = Uint8Array.from(atob(b64Head), (c) => c.charCodeAt(0));
  } catch {
    return '';
  }
  const rows = [];
  for (let i = 0; i < bytes.length; i += 16) {
    const chunk = [...bytes.slice(i, i + 16)];
    const hex = chunk.map((v) => v.toString(16).padStart(2, '0'));
    while (hex.length < 16) hex.push('  ');
    const ascii = chunk.map((v) => (v >= 32 && v < 127 ? String.fromCharCode(v) : '·')).join('');
    rows.push(`${i.toString(16).padStart(8, '0')}  ${hex.slice(0, 8).join(' ')}  ${hex.slice(8).join(' ')}  ${ascii}`);
  }
  return rows.join('\n');
}

/** 详情面板的请求/响应体：结构化（格式化 + 可折叠树 + 行号）/ 原始 / 二进制（预览/Base64/Hex）/ 全屏 / 复制 */
/** 正文原始字节的地址：实时走 /api/flows，回看走 /api/history（同一个文件里两边都有） */
function bodyUrlOf(f, kind, dl) {
  if (!f || !f.id) return '';
  const side = kind === 'request' ? 'req' : 'res';
  const q = `side=${side}${dl ? '&dl=1' : ''}`;
  if (S.historyView) {
    return `/api/history/${encodeURIComponent(S.historyView.id)}/flows/${encodeURIComponent(f.id)}/body?${q}`;
  }
  return `/api/flows/${encodeURIComponent(f.id)}/body?${q}`;
}

function bodySection(title, sizeLabel, body, contentType, kind, bin, cls = '') {
  const raw = String(body == null ? '' : body);
  const prettyText = pretty(raw, contentType);
  const json = JE() ? JE().looksLikeJSON(prettyText) : false;
  if (!S.bodyView[kind]) S.bodyView[kind] = { mode: bin && bin.isImage ? 'preview' : 'pretty', fs: false };
  if (S.bodyView[kind].mode === 'tree') S.bodyView[kind].mode = 'pretty'; // 旧记忆兼容
  // 记忆的视图模式对当前 flow 可能不适用（如记忆了「预览」但这条不是图片）
  if (S.bodyView[kind].mode === 'preview' && !(bin && bin.isImage)) S.bodyView[kind].mode = bin ? 'base64' : 'pretty';
  if (bin && !['preview', 'base64', 'hex'].includes(S.bodyView[kind].mode)) S.bodyView[kind].mode = bin.isImage ? 'preview' : 'base64';
  const mode = S.bodyView[kind].mode;
  const fs = !!S.bodyView[kind].fs;
  // 视图切换用和顶部页签同一套外观（.tabs），「全屏 / 下载 / 复制」留在右侧工具区
  const tab = (m, label, tip) =>
    `<button class="${mode === m ? 'on' : ''}" data-body-mode="${m}" data-body-kind="${kind}" title="${esc(tip || label)}">${label}</button>`;
  const foldBtns =
    json && mode === 'pretty'
      ? `<button class="body-tool" data-body-fold="1" data-body-kind="${kind}" title="展开全部对象和数组">展开全部</button>
         <button class="body-tool" data-body-fold="0" data-body-kind="${kind}" title="收起全部对象和数组">折叠全部</button>`
      : '';
  const modeTabs = bin
    ? `${bin.isImage ? tab('preview', '预览', '渲染图片预览') : ''}${tab('base64', 'Base64', '完整 base64 文本')}${tab(
        'hex',
        'Hex',
        '十六进制 dump（前 4KB）'
      )}`
    : `${tab('pretty', '结构化', '格式化 JSON，每层可折叠')}${tab('raw', '原始', '未经处理的原文')}`;
  const dlUrl = bodyUrlOf(S.selected, kind, true);
  // 走服务端原始字节，不再把 base64 塞进 data URI：几十 MB 的响应塞进 DOM 会直接卡死
  const dlBtn = dlUrl
    ? `<a class="body-tool" href="${esc(dlUrl)}" download title="保存为本地文件（原始字节，不经过 base64）">下载</a>`
    : '';
  const tools = `<span class="body-tools">
    ${foldBtns}
    <button class="body-tool" data-body-fs="${kind}" title="全屏查看，Esc 退出">${fs ? '⤡ 退出全屏' : '⤢ 全屏'}</button>
    ${dlBtn}
    <button class="body-tool" data-body-copy="${kind}" title="复制当前视图内容">复制</button>
  </span>`;
  let view;
  if (bin) {
    if (mode === 'preview') {
      view = `<div class="body-view bin-preview"><img src="${esc(bodyUrlOf(S.selected, kind, false))}" alt="${esc(bin.name)}" draggable="false"></div>`;
    } else if (mode === 'hex') {
      const dump = hexDump(bin.base64);
      view = `<pre class="code-block body-view hex-view" data-json="0">${esc(dump)}</pre>${
        bin.base64.length * 0.75 > 4096 ? `<p class="hint bin-note">Hex 只显示前 4KB，完整内容用上方「下载」或 Base64 视图。</p>` : ''
      }`;
    } else {
      view = `<pre class="code-block body-view wrap" data-json="0">${esc(bin.base64)}</pre>`;
    }
  } else if (!raw) view = '<p class="hint">（无内容）</p>';
  else if (mode === 'pretty' && json && JE()) {
    // 大于 200KB 的 JSON 跳过递归树节点生成，避免万级 DOM 节点卡住主线程
    const fold = prettyText.length <= 200000 ? JE().foldHtml(prettyText) : '';
    const bigNote =
      prettyText.length > 200000
        ? '<p class="hint bin-note">响应体较大，已切换为纯文本高亮展示以保持流畅。</p>'
        : '';
    view = fold
      ? `<div class="body-view json-fold" data-json="1">${fold}</div>`
      : `${bigNote}<pre class="code-block body-view" data-json="1">${prettyText.length <= 400000 ? JE().colorize(prettyText) : esc(prettyText)}</pre>`;
  } else {
    const text = mode === 'raw' ? raw : prettyText;
    const inner = json && mode === 'pretty' && JE() ? JE().colorize(text) : esc(text);
    view = `<pre class="code-block body-view" data-json="${json ? 1 : 0}">${inner}</pre>`;
  }
  const lineCount = !bin && raw ? (mode === 'raw' ? raw : prettyText).split('\n').length : 0;
  const metaText = `${sizeLabel}${lineCount ? ` · ${lineCount} 行` : ''}`;
  const foldKey = kind === 'request' ? 'req-body' : 'res-body';
  const collapsed = !fs && !!(S.secFold && S.secFold[foldKey]);
  return `<div class="sec sec-card${cls ? ' ' + cls : ''}${fs ? ' body-fs' : ''}${collapsed ? ' collapsed' : ''}" data-sec-fold="${foldKey}">
    <div class="sec-head sec-head-body sec-foldable" data-fold-toggle="${foldKey}" title="点击展开 / 收起">
      <span class="sec-caret" aria-hidden="true"></span>
      <span class="sec-title">${esc(title)}</span>
      <span class="sec-badge">${esc(metaText)}</span>
      <div class="tabs sec-tabs">${modeTabs}</div>
      <span class="spacer"></span>
      ${tools}
    </div>
    <div class="sec-scroll sec-scroll-body">${view}</div>
  </div>`;
}

function tabRequest(f) {
  const bin = binInfoOf(f, 'request');
  return splitLayout(
    headerSec('请求头', f.reqHeaders, 'req', 'split-top'),
    bodySection('请求体', fmtSize(f.reqSize), f.reqBody || '', (f.reqHeaders || {})['content-type'], 'request', bin, 'split-bottom')
  );
}

function tabResponse(f) {
  const bin = binInfoOf(f, 'response');
  return splitLayout(
    headerSec('响应头', f.resHeaders, 'res', 'split-top'),
    bodySection('响应体', fmtSize(f.resSize), f.resBody || '', f.resContentType, 'response', bin, 'split-bottom')
  );
}

function tabRaw(f) {
  const sec = (title, side, binSize) => {
    const lines = rawTextOf(f, side);
    const binNote = binSize ? `<p class="hint bin-note">（${side === 'req' ? '请求' : '响应'}体为二进制 ${fmtSize(binSize)}，原文中省略；完整内容见 ${side === 'req' ? '请求' : '响应'}页签的 Base64 / 下载）</p>` : '';
    const tools = `<span class="body-tools">
      <button class="body-tool" data-raw-copy="${side}" title="复制整段报文（含 body）">复制全部</button>
      <button class="body-tool" data-raw-copy-heads="${side}" title="只复制状态行和头，不含 body">仅状态行和头</button>
    </span>`;
    return `<div class="sec">
      <div class="sec-head">${esc(title)} <span class="hint">${lines.length} 行</span>${tools}<span class="fill"></span></div>
      <pre class="code-block raw-view" data-json="0">${lines
        .map((l, i) => `<div class="raw-line" data-raw-line="${side}:${i}" title="点击复制此行"><span>${esc(l)}</span></div>`)
        .join('')}</pre>${binNote}
    </div>`;
  };
  const reqBin = f.reqBodyBase64 && !f.reqBody ? f.reqSize : 0;
  const resBin = f.resBodyBase64 && !f.resBody ? f.resSize : 0;
  return `${sec('请求原文', 'req', reqBin)}${sec('响应原文', 'res', resBin)}`;
}

/* ------------------------------------------------- 重放对比（diff） */

/* 原请求缓存：重放产生的记录只带 replayOf（原请求 id），原请求可能已经被清空。
 * 一次详情会话里只拉一次，取不到记成 'missing' 免得反复请求。 */
S.diffBase = {};

/* 手动挑的对比基准（列表里任意一条）。重放关系的对比是「自动基准」，
 * 手动基准一旦设了就优先 —— 常见场景是「登录前那次 / 登录后这次」本来就没有重放关系。 */
S.cmpBaseId = '';
S.cmpBaseMeta = null;

/** 当前这条该跟谁比：手选基准 > 重放原请求；自己跟自己不比 */
function compareBaseIdFor(f) {
  if (!f) return '';
  if (S.cmpBaseId && S.cmpBaseId !== f.id) return S.cmpBaseId;
  if (!S.cmpBaseId && f.replayOf && f.replayOf !== f.id) return f.replayOf;
  return '';
}

function renderCmpBar() {
  const bar = $('#cmpBar');
  if (!bar) return;
  const m = S.cmpBaseMeta;
  bar.hidden = !(S.cmpBaseId && m);
  syncSideHeadOffset();
  if (bar.hidden) return;
  $('#cmpBarName').textContent = `${m.method || ''} ${m.path || m.url || ''}`.trim();
  $('#cmpBarMeta').textContent = [m.host, m.status ? `${m.status}` : '进行中', fmtTime(m.duration)]
    .filter(Boolean)
    .join(' · ');
}

/** 把某条设为对比基准：只记摘要用于顶部提示条，正文等真要比时再拉 */
function setCompareBase(f) {
  if (!f) return;
  S.cmpBaseId = f.id;
  S.cmpBaseMeta = {
    id: f.id,
    method: f.method,
    path: f.path || f.url,
    url: f.url,
    host: f.host,
    status: f.status,
    duration: f.duration,
  };
  renderCmpBar();
  renderDetail();
  toast(`已把 ${f.method} ${f.path || f.url} 设为对比基准`);
}

function clearCompareBase() {
  S.cmpBaseId = '';
  S.cmpBaseMeta = null;
  renderCmpBar();
  if (S.detailTab === 'diff' && S.selected && !S.selected.replayOf) S.detailTab = 'overview';
  renderDetail();
}

function ensureDiffBase(id) {
  if (!id) return Promise.resolve();
  if (S.diffBase[id]) return Promise.resolve();
  return api('/api/flows/' + encodeURIComponent(id))
    .then((d) => {
      S.diffBase[id] = d && d.flow ? d.flow : d && d.id ? d : 'missing';
    })
    .catch(() => {
      S.diffBase[id] = 'missing';
    });
}

const DIFF_TEXT_MAX = 800; // 文本行 diff 的规模上限：DP 是 O(n*m)，超过就只比前 N 行

function fmtDiffVal(v) {
  if (v === undefined) return '—';
  const s = typeof v === 'string' ? v : JSON.stringify(v);
  const t = s === undefined ? String(v) : s;
  return t.length > 240 ? t.slice(0, 240) + '…' : t;
}

/** 结构化对比：对象按 key、数组按下标递归，产出「某条路径变了什么」的扁平列表 */
function jsonFlatDiff(a, b, prefix, out) {
  const kindOf = (v) => (Array.isArray(v) ? 'array' : v === null ? 'null' : typeof v);
  const ka = kindOf(a);
  const kb = kindOf(b);
  if (ka !== kb) {
    out.push({ p: prefix || '(根)', type: 'change', a: fmtDiffVal(a), b: fmtDiffVal(b) });
    return out;
  }
  if (ka === 'object') {
    const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
    for (const k of keys) {
      const p = prefix ? `${prefix}.${k}` : k;
      if (!(k in a)) out.push({ p, type: 'add', b: fmtDiffVal(b[k]) });
      else if (!(k in b)) out.push({ p, type: 'del', a: fmtDiffVal(a[k]) });
      else jsonFlatDiff(a[k], b[k], p, out);
    }
    return out;
  }
  if (ka === 'array') {
    const n = Math.max(a.length, b.length);
    for (let i = 0; i < n; i++) {
      const p = `${prefix}[${i}]`;
      if (i >= a.length) out.push({ p, type: 'add', b: fmtDiffVal(b[i]) });
      else if (i >= b.length) out.push({ p, type: 'del', a: fmtDiffVal(a[i]) });
      else jsonFlatDiff(a[i], b[i], p, out);
    }
    return out;
  }
  if (a !== b) out.push({ p: prefix || '(根)', type: 'change', a: fmtDiffVal(a), b: fmtDiffVal(b) });
  return out;
}

/** 行级 LCS：返回 [{ type: 'same'|'add'|'del', text }]，用来对比非 JSON 的文本响应 */
function lineDiff(aText, bText) {
  let a = String(aText).split('\n');
  let b = String(bText).split('\n');
  if (a.length > DIFF_TEXT_MAX || b.length > DIFF_TEXT_MAX) {
    a = a.slice(0, DIFF_TEXT_MAX);
    b = b.slice(0, DIFF_TEXT_MAX);
  }
  const n = a.length;
  const m = b.length;
  const dp = new Int32Array((n + 1) * (m + 1));
  const at = (i, j) => i * (m + 1) + j;
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      dp[at(i, j)] =
        a[i] === b[j] ? dp[at(i + 1, j + 1)] + 1 : Math.max(dp[at(i + 1, j)], dp[at(i, j + 1)]);
    }
  }
  const out = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      out.push({ type: 'same', text: a[i] });
      i += 1;
      j += 1;
    } else if (dp[at(i + 1, j)] >= dp[at(i, j + 1)]) {
      out.push({ type: 'del', text: a[i] });
      i += 1;
    } else {
      out.push({ type: 'add', text: b[j] });
      j += 1;
    }
  }
  while (i < n) out.push({ type: 'del', text: a[i++] });
  while (j < m) out.push({ type: 'add', text: b[j++] });
  return out;
}

/** 响应头对比：只看两边都关心的键，标出新增 / 删除 / 改动 */
function headerDiff(oldH, newH) {
  const norm = (h) => {
    const o = {};
    for (const [k, v] of Object.entries(h || {})) {
      if (k.startsWith(':')) continue; // HTTP/2 伪头（:status 等）单独显示
      o[k.toLowerCase()] = Array.isArray(v) ? v.join(', ') : String(v);
    }
    return o;
  };
  const a = norm(oldH);
  const b = norm(newH);
  const rows = [];
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
    if (!(k in a)) rows.push({ key: k, type: 'add', b: b[k] });
    else if (!(k in b)) rows.push({ key: k, type: 'del', a: a[k] });
    else if (a[k] !== b[k]) rows.push({ key: k, type: 'change', a: a[k], b: b[k] });
  }
  // 值变动多的排前面（content-type / content-length 这类噪音不会被当成重点）
  const weight = { change: 0, add: 1, del: 2 };
  return rows.sort((x, y) => weight[x.type] - weight[y.type] || x.key.localeCompare(y.key));
}

function tabDiff(f, baseId) {
  const id = baseId || compareBaseIdFor(f);
  const base = S.diffBase[id];
  if (!base) {
    ensureDiffBase(id).then(() => {
      if (S.selected && S.selected.id === f.id && S.detailTab === 'diff') renderDetail();
    });
    return '<div class="dsec-hint">正在取对比基准…</div>';
  }
  if (base === 'missing') {
    return '<div class="dsec-hint">对比基准已经被清空或删除，没有可对比的对象。</div>';
  }

  const stat = (label, oldV, newV, cls) => {
    const same = oldV === newV;
    return `<div class="dstat ${same ? '' : 'changed'}">
      <span class="dstat-k">${esc(label)}</span>
      <span class="dstat-old">${esc(String(oldV))}</span>
      <span class="dstat-arrow">→</span>
      <span class="dstat-new ${esc(cls || '')}">${esc(String(newV))}</span>
    </div>`;
  };

  const stats = [
    stat('状态', `${base.status || '—'} ${base.statusText || ''}`.trim(), `${f.status || '—'} ${f.statusText || ''}`.trim()),
    stat('耗时', fmtTime(base.duration), fmtTime(f.duration)),
    stat('响应大小', fmtSize(base.resSize), fmtSize(f.resSize)),
    stat('响应类型', base.resContentType || '—', f.resContentType || '—'),
  ].join('');

  const hrows = headerDiff(base.resHeaders, f.resHeaders);
  const headerHtml = hrows.length
    ? `<div class="sec"><div class="sec-head">响应头差异 <span class="hint">${hrows.length} 处</span></div>
        <div class="dtab">${hrows
          .map(
            (r) => `<div class="drow ${r.type}">
              <span class="dsign">${r.type === 'add' ? '+' : r.type === 'del' ? '−' : '~'}</span>
              <span class="dkey">${esc(r.key)}</span>
              <span class="dval">${esc(r.type === 'change' ? `${r.a}  →  ${r.b}` : r.a || r.b)}</span>
            </div>`
          )
          .join('')}</div></div>`
    : '<div class="sec"><div class="sec-head">响应头差异 <span class="hint">没有差异</span></div></div>';

  const oldBody = String(base.resBody || '');
  const newBody = String(f.resBody || '');
  let bodyHtml = '';
  if (!oldBody && !newBody) {
    bodyHtml = '<div class="sec"><div class="sec-head">响应体差异 <span class="hint">两边都是空的</span></div></div>';
  } else if (oldBody === newBody) {
    bodyHtml = '<div class="sec"><div class="sec-head">响应体差异 <span class="hint">完全一致</span></div></div>';
  } else {
    let pa = null;
    let pb = null;
    try {
      pa = JSON.parse(oldBody);
      pb = JSON.parse(newBody);
    } catch (_) {
      /* 不是 JSON，走文本行对比 */
    }
    if (pa !== null && pb !== null) {
      const rows = jsonFlatDiff(pa, pb, '', []);
      bodyHtml = `<div class="sec"><div class="sec-head">响应体差异 <span class="hint">按 JSON 结构比，${rows.length} 处</span></div>
        <div class="dtab">${rows
          .map(
            (r) => `<div class="drow ${r.type}">
              <span class="dsign">${r.type === 'add' ? '+' : r.type === 'del' ? '−' : '~'}</span>
              <span class="dkey">${esc(r.p)}</span>
              <span class="dval">${esc(r.type === 'change' ? `${r.a}  →  ${r.b}` : r.a || r.b)}</span>
            </div>`
          )
          .join('')}</div></div>`;
    } else {
      const lines = lineDiff(oldBody, newBody);
      const changed = lines.filter((l) => l.type !== 'same').length;
      const truncated = base.resBody && newBody && (oldBody.split('\n').length > DIFF_TEXT_MAX || newBody.split('\n').length > DIFF_TEXT_MAX);
      bodyHtml = `<div class="sec"><div class="sec-head">响应体差异 <span class="hint">按行比，${changed} 行变化${
        truncated ? `（只比了前 ${DIFF_TEXT_MAX} 行）` : ''
      }</span></div>
        <pre class="code-block raw-view diff-view">${lines
          .map((l) => `<div class="dline ${l.type}"><span class="dsign">${l.type === 'add' ? '+' : l.type === 'del' ? '−' : ' '}</span>${esc(l.text)}</div>`)
          .join('')}</pre></div>`;
    }
  }

  const manual = !!S.cmpBaseId && S.cmpBaseId === id;
  return `
    <div class="dsec-hint diff-head">左边是${manual ? '你选的对比基准' : '原请求'}（#${esc(String(id))}），右边是${
    manual ? '当前这条' : '这次重放的结果'
  }。
      <button class="btn ghost" data-goto="${esc(String(id))}">打开左边那条</button></div>
    <div class="sec"><div class="sec-head">概要</div><div class="dstats">${stats}</div></div>
    ${headerHtml}
    ${bodyHtml}`;
}

function toCurl(f) {
  const skip = ['host', 'content-length', 'connection', 'accept-encoding', 'proxy-connection'];
  const parts = [`curl -X ${f.method} '${f.url}'`];
  for (const [k, v] of Object.entries(f.reqHeaders || {})) {
    if (skip.includes(k.toLowerCase())) continue;
    if (k.startsWith(':')) continue;
    parts.push(`  -H '${k}: ${Array.isArray(v) ? v.join(', ') : v}'`);
  }
  if (f.reqBody) parts.push(`  --data-raw '${String(f.reqBody).replace(/'/g, "'\\''")}'`);
  return parts.join(' \\\n');
}

/* ---------------------------------------------------------------- 操作 */

let lastModalFocus = null;

function focusableIn(modal) {
  return $$('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])', modal).filter(
    (el) => !el.disabled && el.offsetParent !== null
  );
}

/**
 * 说明文字默认折一行；只有「真的放不下」才给折叠箭头 ——
 * 一行就能显示完的说明再挂个 ▾ 只是噪声。
 */
function markFoldHints() {
  $$('[data-fold-hint]').forEach((el) => {
    if (el.classList.contains('open')) return;
    el.classList.toggle('no-fold', el.scrollHeight <= el.clientHeight + 1);
  });
}

function openModal(id) {
  const modal = $(id);
  lastModalFocus = document.activeElement;
  modal.hidden = false;
  requestAnimationFrame(markFoldHints);
  if (window.ReqLiteJSON) setTimeout(() => window.ReqLiteJSON.relayout(), 30);
  // 纯展示型弹窗（如首启引导）不抢焦点：自动 focus 会带出浏览器默认的焦点环，
  // 在深色下是一圈白框，比弹窗本身还扎眼。Tab 仍然能进，键盘可达性不受影响。
  if (modal.hasAttribute('data-no-autofocus')) return;
  const first = modal.querySelector('[data-autofocus]') || focusableIn(modal)[0];
  if (first) setTimeout(() => first.focus({ preventScroll: true }), 0);
}

function requestCloseModals() {
  if (!$('#modalRules').hidden && S.ruleTabs.some((t) => t.dirty)) {
    if (!confirm(netTr('还有未保存的规则标签，确定关闭工作区？'))) return false;
  }
  return closeModals();
}

function closeModals() {
  // 引导弹窗不管从哪条路关掉（✕ / 遮罩 / Esc / 开始使用）都算看过，只弹一次
  if (!$('#modalWelcome').hidden) markOnboarded();
  // 令牌明文只活到「关掉设置」为止：再打开时不该还能看到
  hideMcpSecret();
  // 设置与证书弹窗都是自动保存的：关窗前把还没到 debounce 时间的改动落下去，避免「点了 ✕ 就等于没改」
  if ((!$('#modalSettings').hidden || ($('#modalCert') && !$('#modalCert').hidden)) && settingsDirty) flushSettingsSave();
  // 网络面板同理；只在真的编辑过时 flush，避免从没打开过的空面板把规则清空
  if (!$('#modalNetwork').hidden && netDirty) {
    clearTimeout(netTimer);
    putNetSim(netFromPanel(), true);
  }
  // 断点面板：开关 / 规则都是停了 250ms 才写的，关窗前补一次，否则「点了✕等于没改」
  if (!$('#modalBreak').hidden) {
    clearTimeout(bpTimer);
    putBreak();
  }
  // 域名映射面板同理，关窗前 flush
  if (!$('#modalMap').hidden) {
    clearTimeout(mapTimer);
    putMap();
  }
  // 断点拦下弹窗关闭时清掉 holdCurrent，避免再次点「断点」被同 id 拦截而 60 秒打不开
  if (!$('#modalHold').hidden) {
    S.holdCurrent = null;
  }
  $$('.modal').forEach((m) => (m.hidden = true));
  closeAllPopups();
  if (lastModalFocus && lastModalFocus.isConnected) {
    try {
      lastModalFocus.focus({ preventScroll: true });
    } catch (_) {
      /* 元素已不可聚焦就算了 */
    }
  }
  lastModalFocus = null;
  return true;
}

/* ------------------------------------------------------------ 首启引导 */

let onboardedSent = false;

/**
 * 标记「引导看过了」。
 * 只往 true 写、且只发一次：多点几下 ✕ 不会打一串请求。
 * 存服务端（data/config.json）而不是 localStorage —— 换个浏览器不该再弹一遍。
 */
function markOnboarded() {
  if (onboardedSent) return;
  onboardedSent = true;
  if (S.status) S.status.onboarded = true;
  api('/api/config', { method: 'PUT', body: { onboarded: true } }).catch(() => {});
}

/** 首启才弹；等首屏数据渲染完再弹，避免先闪一下空列表再被盖住 */
function maybeShowWelcome() {
  if (!S.status || S.status.onboarded === true) return;
  openModal('#modalWelcome');
}

/* ------------------------------------------------------------ 网络模拟 */

const NET_MODES = { offline: '断网', weak: '弱网', timeout: '超时' };
const NET_DEFAULTS = { enabled: true, latencyMs: 800, kbps: 64, timeoutMs: 30000, rules: [] };
const DOCK_SIM_ID = 'dock-global';
/* 写全句而不是拼字符串：英文字典按中文原文查表，拼出来的句子会漏翻 */
const NET_LIVE_LABELS = {
  offline: '全部流量：断网',
  weak: '全部流量：弱网',
  timeout: '全部流量：超时',
};
let netTimer = null;
let netDirty = false;

/** 动态插入的 option / placeholder / 候选 chip 不会被静态扫描覆盖，显式走字典 */
function netTr(s) {
  return window.ReqLiteI18N && window.ReqLiteI18N.isEn() ? window.ReqLiteI18N.t(s, true) : s;
}

function netNum(v, fallback) {
  if (v === '' || v === null || v === undefined) return fallback;
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

/** 空 match 的「正在输入」行要留在 UI 里，所以这里不过滤 */
function normalizeNetSim(raw) {
  const s = raw && typeof raw === 'object' ? raw : {};
  const rules = (Array.isArray(s.rules) ? s.rules : []).map((r, i) => ({
    id: String((r && r.id) || 'r' + (i + 1)),
    match: String((r && r.match) || '').trim(),
    mode: NET_MODES[r && r.mode] ? r.mode : 'offline',
  }));
  return {
    enabled: s.enabled !== false,
    latencyMs: netNum(s.latencyMs, NET_DEFAULTS.latencyMs),
    kbps: netNum(s.kbps, NET_DEFAULTS.kbps),
    timeoutMs: netNum(s.timeoutMs, NET_DEFAULTS.timeoutMs),
    rules,
  };
}

function currentNetSim() {
  return normalizeNetSim(S.networkSim);
}

function netRuleFor(name) {
  const t = String(name || '').toLowerCase();
  return currentNetSim().rules.find((r) => {
    const m = r.match.toLowerCase();
    return !!r.match && (m === t || m === 'app:' + t);
  });
}

function syncNetBadge() {
  const sim = currentNetSim();
  const n = sim.enabled ? sim.rules.filter((r) => r.match).length : 0;
  const b = $('#netCount');
  if (b) {
    b.hidden = n === 0;
    b.textContent = String(n);
  }
  const btn = $('#btnNetwork');
  if (btn) btn.classList.toggle('net-on', n > 0);
  renderDock();
  renderNetLive();
}

async function putNetSim(sim, immediate = false) {
  S.networkSim = normalizeNetSim(sim);
  syncNetBadge();
  renderSide();
  clearTimeout(netTimer);
  const send = async () => {
    netDirty = false;
    try {
      await api('/api/config', { method: 'PUT', body: { networkSim: S.networkSim } });
    } catch (_) {
      /* 服务暂时不可用就保留本地状态，下次改动再试 */
    }
  };
  if (immediate) return send();
  netTimer = setTimeout(send, 400);
}

/**
 * 控制坞一键模式。
 *
 * 以前那个开关只翻 enabled 布尔值，而默认规则是空的 —— 用户点来点去没有任何
 * 请求被拦，看着就像功能坏了。这里直接给全部流量落一条 * 规则，点第二次撤销；
 * 其余按域名 / 应用的规则保留，全局规则排在最前（规则按顺序匹配，靠前优先）。
 */
async function toggleDockSim(mode) {
  const sim = currentNetSim();
  const globalIdx = sim.rules.findIndex((r) => r.match === '*');
  const cur = sim.enabled && globalIdx >= 0 ? sim.rules[globalIdx] : null;
  if (cur && cur.mode === mode) {
    sim.rules = sim.rules.filter((_, i) => i !== globalIdx);
    await putNetSim(sim, true);
    toast('已恢复全部流量');
  } else {
    sim.rules = [
      { id: DOCK_SIM_ID, match: '*', mode },
      ...sim.rules.filter((r) => r.match !== '*'),
    ];
    sim.enabled = true;
    await putNetSim(sim, true);
    const local = !(S.localProxy && S.localProxy.ours);
    toast(
      mode === 'weak'
        ? local
          ? '已对全部流量开启弱网（右键可调参数）；本机未接管代理，仅对已连设备生效'
          : '已对全部流量开启弱网（右键可调参数）'
        : local
          ? '已对全部流量开启断网（右键可调参数）；本机未接管代理，仅对已连设备生效'
          : '已对全部流量开启断网（右键可调参数）'
    );
  }
  renderNetLive();
}

/** 面板顶部状态条：当前到底在模拟什么、已经模拟了多少条、改动有没有真的生效 */
function renderNetLive() {
  const box = $('#netLive');
  if (!box) return;
  const sim = currentNetSim();
  const n = sim.enabled ? sim.rules.filter((r) => r.match).length : 0;
  const g = sim.enabled ? sim.rules.find((r) => r.match === '*') : null;
  $('#netLiveText').textContent = g
    ? netTr(NET_LIVE_LABELS[g.mode] || '已按规则模拟')
    : n
      ? netTr('已按规则模拟')
      : netTr('未开启网络模拟');
  const hits = (S.status && S.status.stats && S.status.stats.simulated) || 0;
  $('#netHit').textContent = `已模拟 ${hits} 条请求`;
  $('#netLiveDot').className =
    'net-live-dot' + (n ? g && g.mode === 'offline' ? ' offline' : ' on' : '');
  const killed = Number(S.lastSimKilled || 0);
  const live = $('#netLiveKilled');
  if (live) {
    live.hidden = killed === 0;
    live.textContent = `最近变更已切断 ${killed} 条已有连接`;
  }
}

function netFromPanel() {
  const sim = currentNetSim();
  sim.enabled = $('#netEnabled').checked;
  sim.latencyMs = netNum($('#netLatency').value, NET_DEFAULTS.latencyMs);
  sim.kbps = netNum($('#netKbps').value, NET_DEFAULTS.kbps);
  sim.timeoutMs = netNum($('#netTimeout').value, NET_DEFAULTS.timeoutMs);
  sim.rules = $$('#netRules .net-rule')
    .map((row, i) => ({
      id: row.dataset.netId || 'r' + (i + 1),
      match: row.querySelector('.net-match').value.trim(),
      mode: row.querySelector('.net-mode').value,
    }))
    .filter((r) => r.match);
  return sim;
}

function netRuleHtml(r) {
  return `<div class="net-rule" data-net-id="${esc(r.id)}">
    <input class="input mono net-match" value="${esc(r.match)}" placeholder="${esc(netTr('应用名 / 域名 / IP / *'))}" spellcheck="false" />
    <select class="input net-mode">
      <option value="offline"${r.mode === 'offline' ? ' selected' : ''}>${netTr('断网')}</option>
      <option value="weak"${r.mode === 'weak' ? ' selected' : ''}>${netTr('弱网')}</option>
      <option value="timeout"${r.mode === 'timeout' ? ' selected' : ''}>${netTr('超时')}</option>
    </select>
    <button class="btn ghost icon" data-net-del="${esc(r.id)}" title="${esc(netTr('删除规则'))}">✕</button>
  </div>`;
}

function renderNetPanel() {
  const sim = currentNetSim();
  $('#netEnabled').checked = sim.enabled;
  $('#netLatency').value = sim.latencyMs;
  $('#netKbps').value = sim.kbps;
  $('#netTimeout').value = sim.timeoutMs;
  $('#netRules').innerHTML = sim.rules.length
    ? sim.rules.map(netRuleHtml).join('')
    : `<div class="net-empty">${netTr('还没有规则。点上面的应用 / 域名，或「添加规则」。')}</div>`;
  const apps = (S.facets.apps || []).slice(0, 8).map((x) => ({
    match: 'app:' + x.key,
    label: x.label || x.key,
    kind: netTr('应用'),
  }));
  const hosts = (S.facets.hosts || []).slice(0, 8).map((x) => ({
    match: 'host:' + x.key,
    label: x.key,
    kind: netTr('域名'),
  }));
  const chips = [{ match: '*', label: netTr('全部流量'), kind: '' }, ...apps, ...hosts];
  $('#netChips').innerHTML = chips
    .map(
      (x) =>
        `<button class="net-chip" data-net-quick="${esc(x.match)}" title="${esc(netTr('加一条断网规则'))}">${x.kind ? `<i>${x.kind}</i>` : ''}${esc(x.label)}</button>`
    )
    .join('');
  syncNetBadge();
  renderSide();
}

async function openNetwork() {
  try {
    const [cfg, st] = await Promise.all([api('/api/config'), api('/api/status')]);
    S.networkSim = normalizeNetSim(cfg.networkSim);
    S.status = st;
  } catch (_) {
    /* 保留本地状态 */
  }
  renderNetPanel();
  openModal('#modalNetwork');
}

async function netQuickAdd(match, mode = 'offline') {
  const sim = netFromPanel();
  if (!sim.rules.some((r) => r.match === match)) {
    sim.rules.push({ id: 'r' + Date.now().toString(36), match, mode });
  }
  sim.enabled = true;
  await putNetSim(sim, true);
  renderNetPanel();
}

/** 侧栏应用行的一键开关：面板没打开过时不能读面板 DOM，否则会读到空规则 */
async function toggleNetApp(name) {
  const sim = $('#modalNetwork').hidden ? currentNetSim() : netFromPanel();
  const t = String(name).toLowerCase();
  const hit = sim.rules.find((r) => r.match.toLowerCase() === t || r.match.toLowerCase() === 'app:' + t);
  sim.rules = hit ? sim.rules.filter((r) => r !== hit) : sim.rules;
  if (!hit) sim.rules.push({ id: 'r' + Date.now().toString(36), match: 'app:' + name, mode: 'offline' });
  sim.enabled = true;
  await putNetSim(sim, true);
  renderNetPanel();
}

function bindNetwork() {
  $('#btnNetwork').addEventListener('click', openNetwork);
  $('#modalNetwork').addEventListener('input', () => {
    netDirty = true;
    putNetSim(netFromPanel());
  });
  $('#netRules').addEventListener('click', async (e) => {
    const del = e.target.closest('[data-net-del]');
    if (!del) return;
    const sim = netFromPanel();
    sim.rules = sim.rules.filter((r) => r.id !== del.dataset.netDel);
    await putNetSim(sim, true);
    renderNetPanel();
  });
  $('#netChips').addEventListener('click', async (e) => {
    const chip = e.target.closest('[data-net-quick]');
    if (!chip) return;
    await netQuickAdd(chip.dataset.netQuick);
    toast('已添加断网规则：' + chip.dataset.netQuick);
  });
  $('#netAdd').addEventListener('click', () => {
    const sim = netFromPanel();
    sim.rules.push({ id: 'r' + Date.now().toString(36), match: '', mode: 'offline' });
    S.networkSim = normalizeNetSim(sim);
    renderNetPanel();
    const last = $('#netRules .net-rule:last-child .net-match');
    if (last) last.focus();
  });
  $('#netAllOff').addEventListener('click', async () => {
    await netQuickAdd('*');
    toast('已对全部流量开启断网');
  });
  $('#netClear').addEventListener('click', async () => {
    const sim = netFromPanel();
    sim.rules = [];
    await putNetSim(sim, true);
    renderNetPanel();
  });
}

/* ------------------------------------------------------------ 域名映射 */

let mapTimer = null;

function mapRuleHtml(r) {
  return `<div class="net-rule map-rule" data-id="${esc(r.id)}">
    <input class="input mono map-from" value="${esc(r.from || '')}" placeholder="api.example.com 或 api.example.com/v1" spellcheck="false" title="要拦的域名：可写 * 通配，可带路径前缀" />
    <span class="map-arrow" aria-hidden="true">→</span>
    <input class="input mono map-to" value="${esc(r.to || '')}" placeholder="127.0.0.1:8080 或 http://host:port/前缀" spellcheck="false" title="实际发到哪：只写 host:port 会沿用原协议；写 http:// 会改协议；带路径会换前缀" />
    <button class="btn icon ghost" data-map-del="${esc(r.id)}" title="删除这条规则" aria-label="删除这条规则">✕</button>
  </div>`;
}

function renderMapPanel() {
  const box = $('#mapRules');
  if (!box) return;
  box.innerHTML = S.mapRules.length
    ? S.mapRules.map(mapRuleHtml).join('')
    : '<div class="net-empty">还没有规则。点「+ 添加规则」，或者在某条请求的详情里点「映射此域名」。</div>';
}

function mapFromPanel() {
  const rules = $$('#mapRules .map-rule').map((row, i) => ({
    id: row.dataset.id || 'hm' + i,
    from: row.querySelector('.map-from').value.trim(),
    to: row.querySelector('.map-to').value.trim(),
    enabled: true,
  }));
  return { enabled: $('#mapEnabled').checked, rules };
}

function syncMapBadge() {
  const badge = $('#mapCount');
  if (!badge) return;
  const n = S.mapEnabled ? S.mapRules.length : 0;
  badge.hidden = n === 0;
  badge.textContent = String(n);
}

async function putMap() {
  const cfg = mapFromPanel();
  S.mapEnabled = cfg.enabled;
  S.mapRules = cfg.rules;
  syncMapBadge();
  try {
    const out = await api('/api/hostmap', { method: 'PUT', body: cfg });
    if (out) {
      S.mapRules = out.rules || S.mapRules;
      syncMapBadge();
    }
  } catch (_) {
    /* 输入过程中网络抖动不打扰，下次输入还会再存 */
  }
}

function queueMapSave() {
  clearTimeout(mapTimer);
  mapTimer = setTimeout(putMap, 250);
}

/** prefillFrom：从某条请求点进来时，把它的域名先填好 */
async function openMapPanel(prefillFrom) {
  try {
    const cfg = await api('/api/hostmap');
    S.mapEnabled = !!cfg.enabled;
    S.mapRules = cfg.rules || [];
  } catch (_) {
    /* 用本地状态顶上 */
  }
  if (prefillFrom) {
    const hit = S.mapRules.find((r) => String(r.from || '').toLowerCase() === String(prefillFrom).toLowerCase());
    if (!hit) {
      S.mapRules = S.mapRules.concat({ id: 'hm' + Date.now(), from: prefillFrom, to: '', enabled: true });
      // 新增的空规则要落盘，否则关掉面板就丢了
      setTimeout(putMap, 0);
    }
  }
  const sw = $('#mapEnabled');
  if (sw) sw.checked = !!S.mapEnabled;
  syncMapBadge();
  renderMapPanel();
  openModal('#modalMap');
  if (prefillFrom) {
    const last = $('#mapRules .map-rule:last-child .map-to');
    if (last) last.focus();
  }
}

/* ------------------------------------------------------------ 导入 HAR */

const HAR_MAX_ENTRIES = 5000;

/**
 * 把 HAR 文本变成侧栏里的一条历史记录。
 * 走的是原始文本上传（不套 JSON），省一次转义膨胀 —— 几十 MB 的 HAR 差别很明显。
 */
async function importHarText(text, name) {
  toast('正在导入…');
  let res;
  let out = {};
  try {
    res = await fetch('/api/har' + (name ? `?name=${encodeURIComponent(name)}` : ''), {
      method: 'POST',
      headers: { 'content-type': 'application/har+json' },
      body: text,
    });
    out = await res.json().catch(() => ({}));
  } catch (_) {
    toast('导入失败：连不上服务');
    return null;
  }
  if (!res.ok || out.error) {
    toast(String(out.error || '导入失败'));
    return null;
  }
  const notes = [`已导入 ${out.count} 条`];
  if (out.truncated) notes.push(`只取了前 ${HAR_MAX_ENTRIES} 条`);
  if (out.skipped) notes.push(`${out.skipped} 条解析不了已跳过`);
  toast(notes.join(' · '));
  await loadHistory();
  const item = (S.history || []).find((x) => x.id === out.id);
  // 导入完直接打开回看：用户拖进来的目的就是「看这份文件」，不该让他再去侧栏点一次
  if (item) openHistory(item);
  return out;
}

function pickHarFile() {
  pickFile((text, fileName) => {
    if (!text || !text.trim()) return toast('文件是空的');
    // 文件名就是最自然的记录名（侧栏双击还能改）
    importHarText(text, String(fileName || '').replace(/\.(har|json)$/i, ''));
  });
}

/* ---------------------------------------------------------------- 脱敏 */

/* 开关在服务端，作用于「离开这台机器」的内容：导出文件、MCP 输出、带 redact=1 的接口。
 * 界面一帧都不能改 —— 打了码就没法确认是哪个 token 失效，等于把这工具废掉。 */
async function loadRedact() {
  try {
    S.redactView = await api('/api/redact');
    S.redact = { ...S.redact, ...S.redactView };
  } catch (_) {
    /* 老实例没有这个接口时静默 */
  }
  syncRedactBadge();
}

function syncRedactBadge() {
  const b = $('#redactState');
  if (!b) return;
  const on = !!(S.redact && S.redact.enabled);
  // 只给一个小圆点，不写「开 / 关」：菜单里一列中文字会让英文模式混进汉字
  b.hidden = !on;
  const item = $('#btnRedact');
  if (item) item.classList.toggle('on', on);
}

async function openRedactPanel() {
  await loadRedact();
  fillRedactPanel();
  openModal('#modalRedact');
  refreshRedactPreview();
}

function fillRedactPanel() {
  const c = S.redact || {};
  const set = (id, v) => {
    const el = $(id);
    if (el) el.checked = !!v;
  };
  set('#rdEnabled', c.enabled);
  set('#rdHeaders', c.headers);
  set('#rdQuery', c.query);
  set('#rdBody', c.body);
  set('#rdPii', c.pii);
  const eh = $('#rdExtraHeaders');
  const ef = $('#rdExtraFields');
  if (eh) eh.value = (c.extraHeaders || []).join(', ');
  if (ef) ef.value = (c.extraFields || []).join(', ');
}

function redactDraftFromPanel() {
  return {
    enabled: $('#rdEnabled').checked,
    headers: $('#rdHeaders').checked,
    query: $('#rdQuery').checked,
    body: $('#rdBody').checked,
    pii: $('#rdPii').checked,
    extraHeaderText: $('#rdExtraHeaders').value,
    extraFieldText: $('#rdExtraFields').value,
  };
}

async function refreshRedactPreview() {
  const box = $('#rdPreview');
  if (box) box.innerHTML = '<p class="hint">正在取一条流量…</p>';
  const id = S.selected && S.selected.id ? S.selected.id : '';
  try {
    const d = await api('/api/redact/preview' + (id ? '?id=' + encodeURIComponent(id) : ''));
    S.redactPreview = d;
    renderRedactPreview(d);
  } catch (err) {
    if (box) box.innerHTML = `<p class="hint">预览失败：${esc(err.message || '')}</p>`;
  }
}

/** 把占位符包成 <mark>：这是唯一该被高亮的东西，其它文字保持安静 */
function rdMark(text, placeholder) {
  const raw = String(text == null ? '' : text);
  const ph = placeholder || '[REDACTED]';
  return esc(raw).split(esc(ph)).join(`<mark>${esc(ph)}</mark>`);
}

function rdRows(side, other, placeholder) {
  if (!side) return '';
  const rows = [];
  const same = (a, b) => String(a) === String(b);
  const line = (k, v, changed) =>
    `<div class="rd-row${changed ? ' hit' : ''}"><span class="rd-k">${esc(k)}</span><span class="rd-v">${v}</span></div>`;

  rows.push(line('URL', rdMark(`${side.method} ${side.url}`, placeholder), !same(side.url, other && other.url)));

  // 请求头与响应头分组：Set-Cookie 在响应侧，只列请求头会让人以为它没被打码
  for (const [label, which] of [
    ['请求头', 'request'],
    ['响应头', 'response'],
  ]) {
    const mine = (side[which] && side[which].headers) || {};
    const theirs = (other && other[which] && other[which].headers) || {};
    const keys = Object.keys(mine);
    if (!keys.length) continue;
    rows.push(`<div class="rd-sub">${esc(label)}</div>`);
    for (const k of keys) {
      const v = mine[k];
      const ov = theirs[k];
      rows.push(
        line(k, rdMark(Array.isArray(v) ? v.join(', ') : v, placeholder), !same(JSON.stringify(v), JSON.stringify(ov)))
      );
    }
  }
  if (side.request.body) {
    rows.push(
      line(
        '请求体',
        `<pre class="rd-body">${rdMark(String(side.request.body).slice(0, 600), placeholder)}</pre>`,
        !same(side.request.body, other && other.request.body)
      )
    );
  }
  if (side.response.body) {
    rows.push(
      line(
        '响应体',
        `<pre class="rd-body">${rdMark(String(side.response.body).slice(0, 600), placeholder)}</pre>`,
        !same(side.response.body, other && other.response.body)
      )
    );
  }
  return rows.join('');
}

function renderRedactPreview(d) {
  const box = $('#rdPreview');
  if (!box) return;
  const count = $('#rdCount');
  const ph = $('#rdPlaceholder');
  if (ph) ph.textContent = d && d.placeholder ? `占位符 ${d.placeholder}` : '';
  if (!d || !d.before) {
    if (count) count.textContent = '—';
    box.innerHTML = '<p class="hint">还没有流量可预览 —— 先抓一条，再回来看效果。</p>';
    return;
  }
  if (count) {
    count.textContent = d.count ? `${d.count} 处会打码` : '这条没有可打码的内容';
    count.classList.toggle('bad', false);
  }
  box.innerHTML = `
    <div class="rd-pane">
      <div class="rd-pane-head">原值（界面上看到的）</div>
      <div class="rd-rows">${rdRows(d.before, d.after, d.placeholder)}</div>
    </div>
    <div class="rd-pane">
      <div class="rd-pane-head">导出 / 给模型看到的</div>
      <div class="rd-rows">${rdRows(d.after, d.before, d.placeholder)}</div>
    </div>`;
}

async function saveRedact() {
  try {
    S.redactView = await api('/api/redact', { method: 'PUT', body: redactDraftFromPanel() });
    S.redact = { ...S.redact, ...S.redactView };
    syncRedactBadge();
    await refreshRedactPreview();
    toast(S.redact.enabled ? '脱敏已开启' : '脱敏已关闭，导出的将是原值');
    closeModals();
  } catch (err) {
    toast('保存失败：' + (err.message || ''));
  }
}

function bindRedact() {
  $('#btnRedact').addEventListener('click', openRedactPanel);
  $('#rdSave').addEventListener('click', saveRedact);
  $('#rdRefresh').addEventListener('click', refreshRedactPreview);
  // 勾选即重算预览：改了规则却看不到后果，等于让人盲配
  for (const id of ['#rdEnabled', '#rdHeaders', '#rdQuery', '#rdBody', '#rdPii']) {
    const el = $(id);
    if (el) {
      el.addEventListener('change', () => {
        // 预览按当前草稿临时算：先把草稿灌进 S.redact，再请求
        S.redact = { ...S.redact, ...redactDraftFromPanel(), extraHeaders: [], extraFields: [] };
        refreshRedactPreviewWithDraft();
      });
    }
  }
}

/** 预览要按「还没保存的草稿」算，否则用户看不到自己刚勾上的效果 */
async function refreshRedactPreviewWithDraft() {
  const draft = redactDraftFromPanel();
  const id = S.selected && S.selected.id ? S.selected.id : '';
  const qs = new URLSearchParams();
  qs.set('draft', '1');
  if (id) qs.set('id', id);
  if (draft.headers) qs.set('headers', '1');
  if (draft.query) qs.set('query', '1');
  if (draft.body) qs.set('body', '1');
  if (draft.pii) qs.set('pii', '1');
  qs.set('enabled', draft.enabled ? '1' : '0');
  if (draft.extraHeaderText) qs.set('extraHeaders', draft.extraHeaderText);
  if (draft.extraFieldText) qs.set('extraFields', draft.extraFieldText);
  try {
    const d = await api('/api/redact/preview?' + qs.toString());
    S.redactPreview = d;
    renderRedactPreview(d);
  } catch (_) {
    /* 预览失败不打断编辑 */
  }
}

/* -------------------------------------------------------------- 脚本规则 */

/* 代码在服务端沙箱里跑。这里只负责编辑：保存前服务端会先编译一遍，
 * 语法错 / 死循环的规则不会存下去。 */
async function loadScripts() {
  try {
    S.scripts = await api('/api/scripts');
  } catch (_) {
    /* 老实例没有这个接口时静默 */
  }
  syncScriptBadge();
}

function syncScriptBadge() {
  const b = $('#scriptCount');
  if (!b) return;
  const n = ((S.scripts && S.scripts.rules) || []).length;
  b.hidden = n === 0;
  b.textContent = String(n);
}

async function loadScriptTemplates() {
  const sel = $('#scTemplate');
  if (!sel || sel.dataset.loaded) return;
  try {
    const out = await api('/api/scripts/templates');
    const list = (out && out.templates) || [];
    sel.innerHTML =
      '<option value="">从模板开始…</option>' +
      list
        .map((t) => {
          const en = window.ReqLiteI18N && window.ReqLiteI18N.isEn();
          return `<option value="${esc(t.id)}">${esc(en && t.nameEn ? t.nameEn : t.name)}</option>`;
        })
        .join('');
    S.scriptTemplates = list;
    sel.dataset.loaded = '1';
  } catch (_) {
    /* 模板拿不到不影响手写 */
  }
}

/** 选模板 = 追加一条规则：名字、阶段、代码都填好，改两行就能用 */
function applyScriptTemplate(id) {
  const t = (S.scriptTemplates || []).find((x) => x.id === id);
  if (!t) return;
  S.scriptDraft = scriptDraftFromPanel();
  const en = window.ReqLiteI18N && window.ReqLiteI18N.isEn();
  S.scriptDraft.push({ name: (en && t.nameEn) || t.name, phase: t.phase, enabled: true, code: t.code });
  renderScriptPanel();
  const areas = $$('#scRules .sc-code');
  if (areas.length) areas[areas.length - 1].focus();
  toast(`已添加模板「${t.name}」，改完点保存生效`);
}

async function openScriptsPanel() {
  await loadScripts();
  await loadScriptTemplates();
  S.scriptDraft = ((S.scripts && S.scripts.rules) || []).map((r) => ({ ...r }));
  renderScriptPanel();
  openModal('#modalScripts');
}

function scriptRuleHtml(r, i) {
  const phases = [
    ['both', '请求 + 响应'],
    ['request', '只请求'],
    ['response', '只响应'],
    ['ws', '只 WebSocket'],
  ];
  return `<div class="sc-rule" data-i="${i}">
    <div class="sc-head">
      <span class="sc-idx" title="第 ${i + 1} 条脚本">${i + 1}</span>
      <input class="input sc-name" value="${esc(r.name || '')}" placeholder="规则名（必填）" maxlength="40" spellcheck="false" />
      <select class="input sc-phase" title="在哪个阶段执行">${phases
        .map(([v, label]) => `<option value="${v}"${(r.phase || 'both') === v ? ' selected' : ''}>${label}</option>`)
        .join('')}</select>
      <label class="sc-on-wrap" title="这条规则是否执行">
        <input type="checkbox" class="sc-on"${r.enabled !== false ? ' checked' : ''} /> 启用
      </label>
      <button class="btn icon ghost sc-del" data-sc-del="${i}" title="删除这条规则">✕</button>
    </div>
    <div class="sc-match">
      <label class="sc-field">
        <span>方法</span>
        <input class="input mono sc-method" value="${esc(r.method || '')}" placeholder="任意" maxlength="8" spellcheck="false" />
      </label>
      <label class="sc-field">
        <span>域名</span>
        <input class="input mono sc-host" value="${esc(r.host || '')}" placeholder="任意，* 通配" spellcheck="false" />
      </label>
      <label class="sc-field grow">
        <span>URL 包含</span>
        <input class="input mono sc-url" value="${esc(r.url || '')}" placeholder="任意" spellcheck="false" />
      </label>
    </div>
    <textarea class="input mono sc-code" rows="8" spellcheck="false" placeholder="onResponse(res => { res.headers['x-debug'] = '1'; })">${esc(
      r.code || ''
    )}</textarea>
    <div class="sc-foot">
      <span class="hint sc-state"></span>
      <span class="fill"></span>
      <button class="btn ghost sc-check" data-sc-check="${i}">检查语法</button>
    </div>
  </div>`;
}

function renderScriptPanel() {
  const en = $('#scEnabled');
  if (en) en.checked = !!(S.scripts && S.scripts.enabled);
  const box = $('#scRules');
  if (!box) return;
  const rows = S.scriptDraft || [];
  box.innerHTML = rows.length
    ? rows.map(scriptRuleHtml).join('')
    : '<p class="hint">还没有脚本。加一条「响应头里带个标记」试试。</p>';
}

function scriptDraftFromPanel() {
  return $$('#scRules .sc-rule').map((row) => ({
    name: row.querySelector('.sc-name').value.trim(),
    phase: row.querySelector('.sc-phase').value,
    method: row.querySelector('.sc-method').value.trim(),
    host: row.querySelector('.sc-host').value.trim(),
    url: row.querySelector('.sc-url').value.trim(),
    code: row.querySelector('.sc-code').value,
    enabled: row.querySelector('.sc-on').checked,
  }));
}

async function saveScripts() {
  const rules = scriptDraftFromPanel();
  try {
    S.scripts = await api('/api/scripts', {
      method: 'PUT',
      body: { enabled: $('#scEnabled').checked, rules },
    });
    syncScriptBadge();
    S.scriptDraft = (S.scripts.rules || []).map((r) => ({ ...r }));
    renderScriptPanel();
    toast(`已保存 ${S.scripts.rules.length} 条脚本规则`);
  } catch (err) {
    // 服务端会回具体哪条写错了
    let detail = err.message || '';
    try {
      const parsed = JSON.parse(detail);
      if (parsed && parsed.errors) detail = parsed.errors.map((e) => `${e.name}: ${e.error}`).join('；');
    } catch (_) {
      /* 直接显示原文 */
    }
    toast('保存失败：' + detail);
  }
}

async function checkScript(idx) {
  const row = $$('#scRules .sc-rule')[idx];
  if (!row) return;
  const code = row.querySelector('.sc-code').value;
  const state = row.querySelector('.sc-state');
  try {
    const out = await api('/api/scripts/check', { method: 'POST', body: { code } });
    if (state) {
      state.textContent = out.ok
        ? `语法通过${out.hooks && out.hooks.request ? ' · 有 onRequest' : ''}${out.hooks && out.hooks.response ? ' · 有 onResponse' : ''}`
        : '语法错误：' + out.error;
      state.classList.toggle('bad', !out.ok);
    }
  } catch (err) {
    if (state) state.textContent = '检查失败：' + (err.message || '');
  }
}

function bindScripts() {
  $('#btnScripts').addEventListener('click', openScriptsPanel);
  $('#scEnabled').addEventListener('change', saveScripts);
  $('#scAdd').addEventListener('click', () => {
    S.scriptDraft = scriptDraftFromPanel();
    S.scriptDraft.push({ name: '', phase: 'both', enabled: true, code: '' });
    renderScriptPanel();
    const names = $$('#scRules .sc-name');
    if (names.length) names[names.length - 1].focus();
  });
  $('#scRules').addEventListener('click', (e) => {
    const del = e.target.closest('[data-sc-del]');
    if (del) {
      S.scriptDraft = scriptDraftFromPanel();
      S.scriptDraft.splice(Number(del.dataset.scDel), 1);
      renderScriptPanel();
      return;
    }
    const chk = e.target.closest('[data-sc-check]');
    if (chk) checkScript(Number(chk.dataset.scCheck));
  });
  $('#scRules').addEventListener('input', (e) => {
    S.scriptDraft = scriptDraftFromPanel();
    const state = e.target.closest('.sc-rule') && e.target.closest('.sc-rule').querySelector('.sc-state');
    if (state) state.textContent = '';
  });
  $('#scSave').addEventListener('click', saveScripts);
  $('#scTemplate').addEventListener('change', (e) => {
    const id = e.target.value;
    e.target.value = '';
    if (id) applyScriptTemplate(id);
  });
}

/* -------------------------------------------------------------- 条件告警 */

/* 规则在服务端，命中后通过 SSE 推过来；这里只负责提示与「最近触发」列表。
 * 最近触发不落盘：它回答的是「刚才有没有事」，不是历史记录。 */
async function loadAlerts() {
  try {
    S.alertCfg = await api('/api/alerts');
  } catch (_) {
    /* 老实例没有这个接口时静默 */
  }
  syncAlertBadge();
}

function syncAlertBadge() {
  const b = $('#alertCount');
  if (!b) return;
  b.hidden = S.alertUnread <= 0;
  b.textContent = S.alertUnread > 99 ? '99+' : String(S.alertUnread);
  const btn = $('#btnAlerts');
  if (btn) btn.classList.toggle('on', !!(S.alertCfg && S.alertCfg.enabled));
}

function openAlertsPanel() {
  S.alertDraft = ((S.alertCfg && S.alertCfg.rules) || []).map((r) => ({ ...r }));
  S.alertUnread = 0;
  syncAlertBadge();
  renderAlertPanel();
  openModal('#modalAlerts');
}

function alertRuleHtml(r, i) {
  const statusOpts = [
    ['', '状态不限'],
    ['4xx', '4xx'],
    ['5xx', '5xx'],
    ['error', '连不上'],
    ['200', '200'],
    ['401', '401'],
    ['404', '404'],
    ['500', '500'],
  ];
  return `<div class="al-rule" data-i="${i}">
    <input class="input al-name" value="${esc(r.name || '')}" placeholder="规则名（必填）" maxlength="40" spellcheck="false" />
    <input class="input mono al-host" value="${esc(r.host || '')}" placeholder="域名（可空，* 通配）" spellcheck="false" />
    <input class="input mono al-url" value="${esc(r.url || '')}" placeholder="URL 包含（可空）" spellcheck="false" />
    <select class="input al-status">${statusOpts
      .map(([v, label]) => `<option value="${v}"${(r.status || '') === v ? ' selected' : ''}>${label}</option>`)
      .join('')}</select>
    <button class="btn icon ghost al-del" data-al-del="${i}" title="删除这条规则">✕</button>
    <input class="input mono al-body" value="${esc(r.body || '')}" placeholder="响应 / 请求体包含（可空）" spellcheck="false" />
    <input class="input mono al-dur" type="number" min="0" value="${r.minDuration || ''}" placeholder="耗时 ≥ ms" />
    <input class="input mono al-cd" type="number" min="1" value="${Math.round((r.cooldownMs || 15000) / 1000)}" placeholder="冷却 秒" />
    <label class="al-on"><input type="checkbox"${r.enabled !== false ? ' checked' : ''} /> 启用</label>
  </div>`;
}

function renderAlertPanel() {
  const en = $('#alEnabled');
  if (en) en.checked = !!(S.alertCfg && S.alertCfg.enabled);
  const mute = $('#alMute');
  if (mute) {
    const left = S.alertCfg && S.alertCfg.mutedUntil ? S.alertCfg.mutedUntil - Date.now() : 0;
    mute.textContent = left > 0 ? `已静音 · ${Math.ceil(left / 60000)} 分钟后恢复` : '静音 5 分钟';
  }
  const box = $('#alRules');
  if (box) {
    const rows = S.alertDraft || [];
    box.innerHTML = rows.length
      ? rows.map(alertRuleHtml).join('')
      : '<p class="hint">还没有规则。加一条「5xx 就提醒」或「响应体包含 error 就提醒」试试。</p>';
  }
  renderAlertList();
}

function renderAlertList() {
  const box = $('#alList');
  if (!box) return;
  box.innerHTML = S.alertList.length
    ? S.alertList
        .map(
          (a) => `<div class="al-row" data-al-flow="${esc(a.flow.id)}" title="点击跳到这条请求">
            <span class="al-time">${fmtClock(a.at)}</span>
            <span class="al-name">${esc(a.name)}</span>
            <span class="al-url">${esc(a.flow.method || '')} ${esc(a.flow.path || a.flow.url || '')}</span>
            <span class="al-status ${statusClass(a.flow.status)}">${esc(a.flow.status || 'ERR')}</span>
          </div>`
        )
        .join('')
    : '<p class="hint">还没有触发过。</p>';
}

function alertDraftFromPanel() {
  return $$('#alRules .al-rule').map((row) => ({
    name: row.querySelector('.al-name').value.trim(),
    host: row.querySelector('.al-host').value.trim(),
    url: row.querySelector('.al-url').value.trim(),
    status: row.querySelector('.al-status').value,
    body: row.querySelector('.al-body').value.trim(),
    minDuration: Number(row.querySelector('.al-dur').value) || 0,
    cooldownMs: Math.max(1, Number(row.querySelector('.al-cd').value) || 15) * 1000,
    enabled: row.querySelector('.al-on input').checked,
  }));
}

async function saveAlerts() {
  try {
    S.alertCfg = await api('/api/alerts', {
      method: 'PUT',
      body: { enabled: $('#alEnabled').checked, rules: alertDraftFromPanel() },
    });
    renderAlertPanel();
    syncAlertBadge();
    toast(`已保存 ${S.alertCfg.rules.length} 条告警规则`);
  } catch (err) {
    toast('保存失败：' + (err.message || ''));
  }
}

async function muteAlerts() {
  try {
    S.alertCfg = { ...S.alertCfg, ...(await api('/api/alerts/mute', { method: 'POST', body: { minutes: 5 } })) };
    renderAlertPanel();
    toast('告警已静音 5 分钟');
  } catch (err) {
    toast('静音失败：' + (err.message || ''));
  }
}

function bindAlerts() {
  $('#btnAlerts').addEventListener('click', openAlertsPanel);
  $('#alEnabled').addEventListener('change', saveAlerts);
  $('#alMute').addEventListener('click', muteAlerts);
  $('#alAdd').addEventListener('click', () => {
    S.alertDraft = alertDraftFromPanel();
    S.alertDraft.push({ name: '', enabled: true, cooldownMs: 15000 });
    renderAlertPanel();
    const names = $$('#alRules .al-name');
    if (names.length) names[names.length - 1].focus();
  });
  $('#alRules').addEventListener('click', (e) => {
    const del = e.target.closest('[data-al-del]');
    if (!del) return;
    S.alertDraft = alertDraftFromPanel();
    S.alertDraft.splice(Number(del.dataset.alDel), 1);
    renderAlertPanel();
  });
  $('#alRules').addEventListener('input', () => {
    S.alertDraft = alertDraftFromPanel();
  });
  $('#alSave').addEventListener('click', saveAlerts);
  $('#alList').addEventListener('click', (e) => {
    const row = e.target.closest('[data-al-flow]');
    if (!row) return;
    closeModals();
    selectFlow(row.dataset.alFlow);
  });
}

/* -------------------------------------------------------------- 派生列 */

/* 列表右侧那几列。配置在服务端，改完由服务端把已有流量重算一遍再广播，
 * 所以这里不需要自己遍历 S.flows 重算。 */
const COL_MAX = 4;

async function loadColumns() {
  try {
    const r = await api('/api/columns');
    S.columns = (r && r.columns) || [];
  } catch (_) {
    S.columns = [];
  }
  applyColumnLayout();
}

/** 只改表头与 CSS 变量；数据行在下一次渲染时带上值 */
function applyColumnLayout() {
  const n = (S.columns || []).length;
  document.documentElement.style.setProperty('--dcols', String(n));
  renderListHeaderCols();
  const badge = $('#colCount');
  if (badge) {
    badge.hidden = n === 0;
    badge.textContent = String(n);
  }
}

async function openColsPanel() {
  try {
    const r = await api('/api/columns');
    S.colDraft = (r && r.columns ? r.columns : []).map((c) => ({ ...c }));
  } catch (_) {
    S.colDraft = (S.columns || []).map((c) => ({ ...c }));
  }
  renderColsPanel();
  openModal('#modalCols');
}

function renderColsPanel() {
  const box = $('#colRules');
  if (!box) return;
  const rows = S.colDraft || [];
  box.innerHTML = rows.length
    ? rows
        .map(
          (c, i) => `<div class="col-rule" data-col-i="${i}">
            <input class="input col-name" value="${esc(c.name || '')}" placeholder="列名" maxlength="24" spellcheck="false" />
            <input class="input mono col-path" value="${esc(c.path || '')}" placeholder="data.items[0].id" spellcheck="false" />
            <button class="btn icon ghost col-del" data-col-del="${i}" title="删除这一列">✕</button>
          </div>`
        )
        .join('')
    : '<p class="hint">还没有派生列。加一列试试 <code>data.items[0].id</code>。</p>';
  const add = $('#colAdd');
  if (add) add.disabled = rows.length >= COL_MAX;
}

function colDraftFromPanel() {
  return $$('#colRules .col-rule').map((row) => ({
    name: row.querySelector('.col-name').value.trim(),
    path: row.querySelector('.col-path').value.trim(),
  }));
}

async function saveColumns() {
  const draft = colDraftFromPanel();
  try {
    const out = await api('/api/columns', { method: 'PUT', body: { columns: draft } });
    S.columns = out.columns || [];
    applyColumnLayout();
    loadFlows();
    toast(S.columns.length ? `已保存 ${S.columns.length} 个派生列` : '已清空派生列');
    closeModals();
  } catch (err) {
    toast('保存失败：' + (err.message || ''));
  }
}

function bindCols() {
  $('#btnCols').addEventListener('click', openColsPanel);
  $('#colAdd').addEventListener('click', () => {
    S.colDraft = colDraftFromPanel();
    if (S.colDraft.length >= COL_MAX) return;
    S.colDraft.push({ name: '', path: '' });
    renderColsPanel();
    const rows = $$('#colRules .col-name');
    if (rows.length) rows[rows.length - 1].focus();
  });
  $('#colRules').addEventListener('click', (e) => {
    const del = e.target.closest('[data-col-del]');
    if (!del) return;
    S.colDraft = colDraftFromPanel();
    S.colDraft.splice(Number(del.dataset.colDel), 1);
    renderColsPanel();
  });
  $('#colSave').addEventListener('click', saveColumns);
  // 输入即改草稿，避免「删了一行再保存」把改动吞掉
  $('#colRules').addEventListener('input', () => {
    S.colDraft = colDraftFromPanel();
  });
}

/* ------------------------------------------------------------ 会话总览 */

/* 一屏流量的结论页。存在的理由只有一个：排障最后一步是「把结论发给别人」，
 * 对着截图口述 P95 太痛苦。所以这里每个数字都能一键变成 Markdown。 */
S.overview = null;

/** 当前筛选条件拼成 query：总览 / 性能 / 导出共用同一套，避免三处口径不一致 */
function currentFilterParams() {
  const p = new URLSearchParams();
  if (S.filter.q) p.set('q', S.filter.q);
  if (S.filter.status) p.set('status', S.filter.status);
  if (S.filter.mocked) p.set('mocked', '1');
  for (const key of ['host', 'ip', 'route']) {
    if (S.filter[key]) p.set(key, S.filter[key]);
  }
  if (S.filter.app.length) p.set('app', S.filter.app.join(','));
  return p;
}

async function openOverview() {
  const box = $('#ovCards');
  if (box) box.innerHTML = '<p class="hint">统计中…</p>';
  openModal('#modalOverview');
  await loadOverview();
}

async function loadOverview() {
  const qs = currentFilterParams();
  qs.set('limit', '2000');
  try {
    const d = await api('/api/overview?' + qs.toString());
    S.overview = d;
    renderOverview(d);
  } catch (err) {
    $('#ovCards').innerHTML = `<p class="hint">统计失败：${esc(err.message || '')}</p>`;
  }
}

function ovCard(label, value, sub, tone) {
  return `<div class="ov-card${tone ? ' ' + tone : ''}">
    <div class="k">${esc(label)}</div>
    <div class="v">${value}</div>
    <div class="sub">${sub || ''}</div>
  </div>`;
}

function statusTone(key) {
  const n = Number(key);
  if (key === 'ERR') return 'err';
  if (n >= 500) return 'err';
  if (n >= 400) return 'warn';
  if (n >= 300) return 'mute';
  if (n >= 200) return 'ok';
  return 'mute';
}

function renderOverview(d) {
  if (!d) return;
  const c = d.counts;
  const scope = $('#ovScope');
  if (scope) scope.textContent = `${c.total} 条已汇总`;

  $('#ovCards').innerHTML = [
    ovCard(
      '请求数',
      String(c.total),
      c.pending ? `已完成 ${c.completed} · 进行中 ${c.pending}` : '全部已完成'
    ),
    ovCard(
      '错误',
      String(c.errors),
      `${c.errorRate}% · 5xx ${c.server} · 连不上 ${c.noResponse}`,
      c.errors ? 'err' : ''
    ),
    ovCard('4xx', String(c.client), '调用方问题', c.client ? 'warn' : ''),
    ovCard('P50', fmtTime(d.duration.p50), '一半请求快于它'),
    ovCard('P95', fmtTime(d.duration.p95), `最慢 ${fmtTime(d.duration.max)}`),
    ovCard(
      '传输',
      fmtSize(d.bytes.total),
      `响应 ${fmtSize(d.bytes.res)} · 请求 ${fmtSize(d.bytes.req)}`
    ),
  ].join('');

  // 状态分布：一条堆叠条 + 图例，比一张饼图信息密度高
  const total = d.status.reduce((a, b) => a + b.count, 0) || 1;
  const bar = d.status
    .map((s) => `<i class="st-${statusTone(s.key)}" style="width:${(s.count / total) * 100}%"></i>`)
    .join('');
  const legend = d.status
    .map(
      (s) => `<span class="ov-leg"><i class="st-${statusTone(s.key)}"></i>${esc(statusText(s.key))}
        <b>${s.count}</b></span>`
    )
    .join('');
  $('#ovStatus').innerHTML = `<div class="ov-bar">${bar || '<i class="st-mute" style="width:100%"></i>'}</div>
    <div class="ov-legend">${legend || '<span class="hint">没有数据</span>'}</div>`;

  // 域名：条宽按请求数归一，错误单独标出来
  const maxHost = Math.max(1, ...d.hosts.map((h) => h.count));
  $('#ovHosts').innerHTML = d.hosts.length
    ? d.hosts
        .map(
          (h) => `<div class="ov-host" data-ov-host="${esc(h.host)}" title="点一下把列表筛到这个域名">
            <span class="ov-host-name">${esc(h.host)}</span>
            <span class="ov-host-bar"><i style="width:${(h.count / maxHost) * 100}%"></i></span>
            <span class="ov-host-num" title="请求数 / 错误数">${h.count}${h.errors ? ` · <em>${h.errors} ✕</em>` : ''}</span>
          </div>`
        )
        .join('')
    : '<p class="hint">没有数据</p>';

  const rows = d.routes || [];
  $('#ovRoutes').innerHTML = rows.length
    ? `<div class="perf-table-wrap"><table class="perf-table"><thead><tr>
        <th>接口</th><th>次数</th><th>P50</th><th>P95</th><th>最大</th><th>错误</th>
      </tr></thead><tbody>${rows
        .map(
          (r) => `<tr data-ov-route="${esc(r.route)}">
            <td class="pt-key">${esc(r.route)}</td>
            <td class="pt-num pt-count">${r.count}</td>
            <td class="pt-num">${fmtTime(r.p50)}</td>
            <td class="pt-num">${fmtTime(r.p95)}</td>
            <td class="pt-num">${fmtTime(r.max)}</td>
            <td class="pt-num pt-err ${r.errors ? 'bad' : ''}">${r.errors ? `${r.errors}（${r.errorRate}%）` : '—'}</td>
          </tr>`
        )
        .join('')}</tbody></table></div>`
    : '<p class="hint">没有已完成的请求。</p>';

  $('#ovSlow').innerHTML = d.slowest.length
    ? d.slowest
        .map(
          (s) => `<div class="perf-slow-row" data-goto="${esc(s.id)}">
            <span class="psl-ms">${fmtTime(s.duration)}</span>
            <span class="psl-url">${esc(s.method || '')} ${esc(s.url)}</span>
          </div>`
        )
        .join('')
    : '<p class="hint">没有数据</p>';
}

/** 状态码在界面上给中文说法；其余原样 */
function statusText(key) {
  if (key === 'ERR') return '连不上';
  if (key === '…') return '进行中';
  return key;
}

async function overviewMarkdown() {
  const qs = currentFilterParams();
  qs.set('limit', '2000');
  const r = await fetch('/api/overview/report.md?' + qs.toString());
  if (!r.ok) throw new Error('HTTP ' + r.status);
  return { text: await r.text(), redacted: Number(r.headers.get('X-IReq-Redacted') || 0) };
}

async function copyOverview() {
  try {
    const { text, redacted } = await overviewMarkdown();
    let ok = false;
    try {
      await navigator.clipboard.writeText(text);
      ok = true;
    } catch (_) {
      // 剪贴板 API 在非安全上下文 / 老 WebView 里会被拒，退到 textarea 方案
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      ok = document.execCommand('copy');
      ta.remove();
    }
    if (!ok) throw new Error('浏览器拒绝了剪贴板写入');
    toast(redacted ? `已复制 Markdown · 脱敏 ${redacted} 处` : '已复制 Markdown');
  } catch (err) {
    toast('复制失败：' + (err.message || ''));
  }
}

async function downloadOverview() {
  try {
    const { text } = await overviewMarkdown();
    const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
    const url = URL.createObjectURL(new Blob([text], { type: 'text/markdown;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `ireq-report-${stamp}.md`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  } catch (err) {
    toast('下载失败：' + (err.message || ''));
  }
}

function bindOverview() {
  $('#btnOverview').addEventListener('click', openOverview);
  $('#ovCopy').addEventListener('click', copyOverview);
  $('#ovDownload').addEventListener('click', downloadOverview);
  // 点表格行 / 域名行：把列表筛过去，直接看原始请求（与性能视图同一套做法）
  const filterTo = (key, kind) => {
    if (!key) return;
    if (kind === 'host') {
      S.filter.host = key;
      delete S.filter.route;
    } else {
      S.filter.route = key;
      delete S.filter.host;
    }
    closeModals();
    syncFilters();
    toast('已筛选到 ' + key);
  };
  $('#ovRoutes').addEventListener('click', (e) => {
    const tr = e.target.closest('[data-ov-route]');
    if (tr) filterTo(tr.dataset.ovRoute, 'route');
  });
  $('#ovHosts').addEventListener('click', (e) => {
    const row = e.target.closest('[data-ov-host]');
    if (row) filterTo(row.dataset.ovHost, 'host');
  });
  $('#ovSlow').addEventListener('click', (e) => {
    const row = e.target.closest('[data-goto]');
    if (!row) return;
    closeModals();
    selectFlow(row.dataset.goto);
  });
}

/* ------------------------------------------------------------ 性能视图 */

/* 抓了几千条之后的真问题不是「这条慢」，而是「哪些接口在拖后腿」。
 * 聚合在服务端（/api/perf），这里只负责把同一份筛选条件下的结果画出来。 */
S.perf = { by: 'route', sort: 'p95', data: null, loading: false };

function perfQuery() {
  const p = flowFilterParams();
  // 排序只影响实时列表，聚合结果按统计口径自己排
  p.delete('sort');
  p.delete('dir');
  p.set('by', S.perf.by);
  p.set('slowest', '8');
  return p;
}

async function openPerf() {
  if (S.historyView) {
    toast('先回到实时再看性能视图');
    return;
  }
  syncPerfBy();
  const sel = $('#perfSort');
  if (sel) sel.value = S.perf.sort;
  openModal('#modalPerf');
  await loadPerf();
}

function syncPerfBy() {
  $$('#perfBy button').forEach((b) => b.classList.toggle('on', b.dataset.perfBy === S.perf.by));
}

async function loadPerf() {
  const box = $('#perfRows');
  if (box) box.innerHTML = `<tr><td colspan="8" class="hint">统计中…</td></tr>`;
  try {
    S.perf.data = await api('/api/perf?' + perfQuery().toString());
  } catch (err) {
    S.perf.data = null;
    toast('统计失败：' + (err.message || '连不上服务'));
  }
  renderPerf();
}

function perfSortedGroups() {
  const d = S.perf.data;
  if (!d || !d.groups) return [];
  const key = S.perf.sort;
  const num = (g) => (g[key] === null || g[key] === undefined ? -1 : Number(g[key]));
  return d.groups.slice().sort((a, b) => num(b) - num(a) || b.count - a.count);
}

function perfBar(p95, max) {
  if (!p95 || !max) return '';
  const w = Math.max(2, Math.round((p95 / max) * 100));
  return `<span class="pbar" aria-hidden="true"><i style="width:${w}%"></i></span>`;
}

function renderPerf() {
  const d = S.perf.data;
  const empty = $('#perfEmpty');
  const rows = $('#perfRows');
  const sum = $('#perfSum');
  const scope = $('#perfScope');
  if (!rows || !sum) return;

  if (!d) {
    rows.innerHTML = '';
    if (empty) empty.hidden = false;
    sum.innerHTML = '';
    if (scope) scope.textContent = '';
    return;
  }

  const t = d.totals || {};
  const groups = perfSortedGroups();
  if (scope) {
    scope.textContent = `按${S.perf.by === 'host' ? '域名' : '接口'} · 内存 ${d.inMemory || 0} 条`;
  }
  const stat = (label, value) =>
    `<span class="perf-stat"><span class="k">${esc(label)}</span><b>${esc(value)}</b></span>`;
  const time = (v) => (v === null || v === undefined ? '—' : fmtTime(v));
  sum.innerHTML = [
    stat('已统计', String(t.count || 0)),
    stat('P50', time(t.p50)),
    stat('P95', time(t.p95)),
    stat('平均', time(t.avg)),
    stat('错误率', (t.errorRate || 0).toFixed(1) + '%'),
    t.pending ? `<span class="hint">另有 ${t.pending} 条进行中，未计入</span>` : '',
    d.truncated ? `<span class="hint">只显示前 ${groups.length} 个，其余 ${d.truncated} 个略</span>` : '',
  ]
    .filter(Boolean)
    .join('');

  if (!groups.length) {
    rows.innerHTML = '';
    if (empty) empty.hidden = false;
    renderPerfSlow(d);
    return;
  }
  if (empty) empty.hidden = true;

  const maxP95 = Math.max(...groups.map((g) => Number(g.p95) || 0), 1);
  rows.innerHTML = groups
    .map((g) => {
      const rate = Number(g.errorRate) || 0;
      const errCls = rate >= 10 ? 'bad' : rate > 0 ? 'warn' : '';
      const title = `${g.key} · ${g.count} 条${g.clientErrors ? ` · 4xx ${g.clientErrors} 次` : ''}`;
      return `<tr data-perf-key="${esc(g.key)}" title="${esc(title)}">
        <td class="pt-key">${esc(g.key)}</td>
        <td class="pt-num pt-count">${g.count}</td>
        <td class="pt-num">${g.p50 === null ? '—' : fmtTime(g.p50)}</td>
        <td class="pt-num">${g.p95 === null ? '—' : fmtTime(g.p95)}${perfBar(g.p95, maxP95)}</td>
        <td class="pt-num pt-err ${errCls}">${rate.toFixed(1)}%</td>
        <td class="pt-num">${g.avg === null ? '—' : fmtTime(g.avg)}</td>
        <td class="pt-num">${g.max === null ? '—' : fmtTime(g.max)}</td>
        <td class="pt-num">${fmtSize(g.bytes)}</td>
      </tr>`;
    })
    .join('');

  renderPerfSlow(d);
}

function renderPerfSlow(d) {
  const box = $('#perfSlow');
  if (!box) return;
  const items = (d && d.slowest) || [];
  box.innerHTML = items.length
    ? items
        .map(
          (s) => `<div class="perf-slow-row" data-perf-flow="${esc(s.id)}" title="${esc(s.url || s.path || '')}">
            <span class="psl-ms">${fmtTime(s.duration)}</span>
            <span>${esc(s.method || '')}</span>
            <span class="psl-url">${esc(s.path || s.url || '')}</span>
            <span class="hint">${esc(s.status || 'ERR')} · ${esc(s.host || '')}</span>
          </div>`
        )
        .join('')
    : '<p class="hint">没有可比的请求。</p>';
}

/** 点性能表一行：把列表筛到这个接口 / 域名，直接看原始请求 */
function applyPerfFilter(key) {
  if (!key) return;
  if (S.perf.by === 'host') {
    S.filter.host = key;
    delete S.filter.route;
  } else {
    S.filter.route = key;
    delete S.filter.host;
  }
  closeModals();
  syncFilters();
  toast('已筛选到 ' + key);
}

function bindPerf() {
  $('#btnPerf').addEventListener('click', openPerf);
  $('#perfBy').addEventListener('click', (e) => {
    const b = e.target.closest('[data-perf-by]');
    if (!b || b.dataset.perfBy === S.perf.by) return;
    S.perf.by = b.dataset.perfBy;
    syncPerfBy();
    loadPerf();
  });
  $('#perfSort').addEventListener('change', () => {
    S.perf.sort = $('#perfSort').value;
    renderPerf();
  });
  $('#perfRefresh').addEventListener('click', () => loadPerf());
  $('#perfRows').addEventListener('click', (e) => {
    const tr = e.target.closest('tr[data-perf-key]');
    if (tr) applyPerfFilter(tr.dataset.perfKey);
  });
  $('#perfSlow').addEventListener('click', (e) => {
    const row = e.target.closest('[data-perf-flow]');
    if (!row) return;
    closeModals();
    selectFlow(row.dataset.perfFlow);
  });
}


/** 拖文件进来也能导入：只在拖的是文件时接管，不影响规则树内部的拖拽排序 */
function bindHarDrop() {
  const hasFiles = (e) => {
    const dt = e.dataTransfer;
    return !!dt && Array.from(dt.types || []).includes('Files');
  };
  document.addEventListener('dragover', (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    document.body.classList.add('dragging-file');
  });
  document.addEventListener('dragleave', (e) => {
    if (e.relatedTarget) return;
    document.body.classList.remove('dragging-file');
  });
  document.addEventListener('drop', (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    document.body.classList.remove('dragging-file');
    const file = e.dataTransfer.files && e.dataTransfer.files[0];
    if (!file) return;
    const name = String(file.name || '').toLowerCase();
    if (!/\.(har|json)$/.test(name)) {
      toast('只认 .har 或 .json 文件');
      return;
    }
    if (file.size > 64 * 1024 * 1024) {
      toast('文件太大，最多 64MB');
      return;
    }
    // 记录名先用文件名，用户可以在侧栏双击改
    file
      .text()
      .then((text) => importHarText(text, name.replace(/\.(har|json)$/, '')))
      .catch(() => toast('读取文件失败'));
  });
}

/* ------------------------------------------------------------ 断点 */

const BP_PHASES = [['request', '请求'], ['response', '响应'], ['both', '两者']];
let bpTimer = null;

function bpFromPanel() {
  const rules = $$('#bpRules .bp-rule').map((row, i) => ({
    id: row.dataset.id || 'bp' + i,
    phase: row.querySelector('.bp-phase').value,
    match: row.querySelector('.bp-match').value.trim(),
    method: row.querySelector('.bp-method').value.trim().toUpperCase(),
  }));
  return { enabled: $('#bpEnabled').checked, rules };
}

function syncBreakBadge() {
  const n = S.holdQueue.length;
  const badge = $('#bpCount');
  if (badge) {
    badge.hidden = n === 0;
    badge.textContent = String(n);
  }
  if (S.status && S.status.breakpoints) S.status.breakpoints.pending = n;
}

async function putBreak() {
  const cfg = bpFromPanel();
  S.breakEnabled = cfg.enabled;
  S.breakRules = cfg.rules;
  try {
    const out = await api('/api/breakpoints', { method: 'PUT', body: cfg });
    if (out) {
      S.breakRules = out.rules || S.breakRules;
      S.holdQueue = out.pending || S.holdQueue;
      syncBreakBadge();
    }
  } catch (_) {
    /* 面板输入时网络抖动不打扰，下次输入还会再存 */
  }
}

function queueBreakSave() {
  clearTimeout(bpTimer);
  bpTimer = setTimeout(putBreak, 250);
}

function bpRuleHtml(r) {
  return `<div class="net-rule bp-rule" data-id="${esc(r.id)}">
    <select class="input mono tiny bp-phase" title="在哪个阶段停下来">${BP_PHASES.map(
      ([v, l]) => `<option value="${v}"${r.phase === v ? ' selected' : ''}>${l}</option>`
    ).join('')}</select>
    <input class="input mono bp-match" value="${esc(r.match || '')}" placeholder="/api/user 或 */order/*" spellcheck="false" title="URL 包含这段文字就命中；* 是通配符；留空代表全部" />
    <input class="input mono tiny bp-method" value="${esc(r.method || '')}" placeholder="方法" spellcheck="false" title="只拦某个方法，留空不限" />
    <button class="btn icon ghost" data-bp-del="${esc(r.id)}" title="删除这条规则" aria-label="删除这条规则">✕</button>
  </div>`;
}

function renderBreakPanel() {
  const box = $('#bpRules');
  if (!box) return;
  box.innerHTML = S.breakRules.length
    ? S.breakRules.map(bpRuleHtml).join('')
    : '<div class="net-empty">还没有规则。点下面「+ 添加规则」，然后在详情页对某条请求点「断点此请求」最快。</div>';
}

async function openBreakPanel() {
  try {
    const cfg = await api('/api/breakpoints');
    S.breakEnabled = !!cfg.enabled;
    S.breakRules = cfg.rules || [];
    S.holdQueue = cfg.pending || [];
  } catch (_) {
    /* 用本地状态顶上 */
  }
  syncBreakBadge();
  // 有请求停在断点上时，先把他带回那条；没人等着才给配置面板
  if (S.holdQueue.length) return showHold(S.holdQueue[0]);
  const sw = $('#bpEnabled');
  if (sw) sw.checked = !!S.breakEnabled;
  renderBreakPanel();
  openModal('#modalBreak');
}

function headersToText(h) {
  return Object.entries(h || {})
    .filter(([k]) => !k.startsWith(':'))
    .map(([k, v]) => `${k}: ${Array.isArray(v) ? v.join(', ') : v}`)
    .join('\n');
}

function textToHeaders(text) {
  const out = {};
  for (const line of String(text || '').split('\n')) {
    const i = line.indexOf(':');
    if (i <= 0) continue;
    const k = line.slice(0, i).trim();
    if (!k) continue;
    out[k.toLowerCase()] = line.slice(i + 1).trim();
  }
  return out;
}

/** 把一条待处理记录填进编辑框。先填预览，拉到全文再覆盖一次 */
function fillHoldForm(rec) {
  const isRes = rec.phase === 'response';
  $('#holdTitle').textContent = isRes ? '断点：响应被拦下' : '断点：请求被拦下';
  // 阶段 + body 体积 + 兜底时间。超时自动放行这件事必须写在脸上，否则用户不敢离开
  const waitSec = Math.round((Number(rec.timeoutMs) || 60000) / 1000);
  $('#holdMeta').textContent =
    (isRes ? '响应阶段' : '请求阶段') + ' · ' + fmtSize(rec.bodySize) + ` · ${waitSec} 秒不处理会自动放行`;
  $('#holdMethod').value = rec.method || '';
  $('#holdMethod').disabled = isRes;
  $('#holdUrl').value = rec.url || '';
  $('#holdUrl').disabled = isRes;
  $('#holdHeadersLabel').textContent = isRes ? '响应头' : '请求头';
  $('#holdHeaders').value = headersToText(rec.headers);
  $('#holdBody').value = rec.body == null ? rec.bodyPreview || '' : rec.body;
  $('#holdStatusWrap').hidden = !isRes;
  $('#holdStatus').value = isRes ? rec.status || '' : '';
  // editable 由服务端判定：二进制 body 或超过 2MB 的一律不给改（改了就是毁数据）
  const editable = rec.editable !== false;
  $('#holdBody').disabled = !editable;
  $('#holdBodyHint').textContent = rec.bodyTruncated
    ? '这段 body 太大或不是文本，只能原样放行'
    : rec.phase === 'request'
      ? '改完点「放行」，改动会真的发出去'
      : '改完点「放行」，客户端收到的就是这段';
  const idx = S.holdQueue.findIndex((x) => x.id === rec.id);
  $('#holdQueue').textContent =
    S.holdQueue.length > 1 ? `还有 ${S.holdQueue.length - 1} 条在排队（第 ${idx + 1} 条）` : '';
}

function showHold(rec) {
  if (!rec) return;
  if (S.holdCurrent && S.holdCurrent.id === rec.id) return;
  S.holdCurrent = rec;
  fillHoldForm(rec);
  openModal('#modalHold');
  // 预览只有前 4KB，全文单独拉一次
  api('/api/breakpoints/' + encodeURIComponent(rec.id))
    .then((full) => {
      if (full && S.holdCurrent && S.holdCurrent.id === full.id) {
        S.holdCurrent = { ...rec, ...full };
        fillHoldForm(S.holdCurrent);
      }
    })
    .catch(() => {});
}

/** 放行当前这条，然后看队列里还有没有下一条 */
function dropHold(id) {
  S.holdQueue = S.holdQueue.filter((x) => x.id !== id);
  syncBreakBadge();
  if (!S.holdCurrent || S.holdCurrent.id !== id) return;
  S.holdCurrent = null;
  const next = S.holdQueue[0];
  if (next) showHold(next);
  else closeModals();
}

async function submitHold(abort) {
  const rec = S.holdCurrent;
  if (!rec) return;
  const isRes = rec.phase === 'response';
  const body = $('#holdBody').value;
  const headers = textToHeaders($('#holdHeaders').value);
  let action;
  if (abort) {
    action = {
      type: 'abort',
      status: Number($('#holdStatus').value) || 403,
      body,
      headers: Object.keys(headers).length ? headers : { 'content-type': 'text/plain; charset=utf-8' },
    };
  } else {
    action = { type: 'resume', headers, body };
    // 二进制 body 不给编辑：界面上那框是空的，把空串发回去等于把请求体清空
    if (rec.editable === false) delete action.body;
    if (!isRes) {
      action.method = $('#holdMethod').value.trim() || undefined;
      action.url = $('#holdUrl').value.trim() || undefined;
    } else if ($('#holdStatus').value) {
      action.status = Number($('#holdStatus').value) || undefined;
    }
  }
  const id = rec.id;
  try {
    await api('/api/breakpoints/' + encodeURIComponent(id), { method: 'POST', body: action });
  } catch (_) {
    toast('这条断点已经不在队列里了');
  }
  dropHold(id);
}

/** 详情页「断点」按钮：把这条请求的路径加成一条断点规则（请求 + 响应都停） */
async function breakThisFlow(f) {
  const path = String(f.path || '/').split('?')[0] || '/';
  try {
    const cfg = await api('/api/breakpoints');
    const rules = cfg.rules || [];
    if (!rules.some((r) => r.match === path)) {
      rules.push({ id: 'bp' + Date.now().toString(36), match: path, phase: 'both', method: '' });
    }
    const out = await api('/api/breakpoints', { method: 'PUT', body: { enabled: true, rules } });
    S.breakEnabled = true;
    S.breakRules = (out && out.rules) || rules;
    syncBreakBadge();
    toast(`已为 ${path} 打开断点，下次命中会停下来`);
  } catch (_) {
    toast('打开断点失败');
  }
}

function bindMap() {
  $('#btnMap').addEventListener('click', () => openMapPanel());
  $('#modalMap').addEventListener('input', () => queueMapSave());
  $('#modalMap').addEventListener('change', () => queueMapSave());
  $('#mapRules').addEventListener('click', (e) => {
    const del = e.target.closest('[data-map-del]');
    if (!del) return;
    S.mapRules = S.mapRules.filter((r) => r.id !== del.dataset.mapDel);
    renderMapPanel();
    putMap();
  });
  $('#mapAdd').addEventListener('click', () => {
    const cfg = mapFromPanel();
    cfg.rules.push({ id: 'hm' + Date.now().toString(36), from: '', to: '', enabled: true });
    S.mapRules = cfg.rules;
    renderMapPanel();
    const last = $('#mapRules .map-rule:last-child .map-from');
    if (last) last.focus();
  });
  $('#mapClear').addEventListener('click', () => {
    S.mapRules = [];
    renderMapPanel();
    putMap();
  });
}

function bindBreak() {
  $('#btnBreak').addEventListener('click', openBreakPanel);
  $('#modalBreak').addEventListener('input', () => {
    queueBreakSave();
  });
  $('#modalBreak').addEventListener('change', () => {
    queueBreakSave();
  });
  $('#bpRules').addEventListener('click', (e) => {
    const del = e.target.closest('[data-bp-del]');
    if (!del) return;
    S.breakRules = S.breakRules.filter((r) => r.id !== del.dataset.bpDel);
    renderBreakPanel();
    putBreak();
  });
  $('#bpAdd').addEventListener('click', () => {
    const cfg = bpFromPanel();
    cfg.rules.push({ id: 'bp' + Date.now().toString(36), match: '', phase: 'request', method: '' });
    S.breakRules = cfg.rules;
    renderBreakPanel();
    const last = $('#bpRules .bp-rule:last-child .bp-match');
    if (last) last.focus();
  });
  $('#bpClear').addEventListener('click', () => {
    S.breakRules = [];
    renderBreakPanel();
    putBreak();
  });
  $('#holdResume').addEventListener('click', () => submitHold(false));
  $('#holdAbort').addEventListener('click', () => submitHold(true));
}

/* 导出：跟随当前筛选条件，后端生成 HAR 1.2（含完整 headers / body） */
async function exportFlows(format = 'har') {
  const params = currentFilterParams();
  try {
    const r = await fetch(`/api/export/${format}?${params.toString()}`);
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const blob = await r.blob();
    const count = Number(r.headers.get('X-Flow-Count') || 0);
    const ext = format === 'json' ? 'json' : 'har';
    const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `ireq-${stamp}.${ext}`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
    const redacted = Number(r.headers.get('X-IReq-Redacted') || 0);
    toast(redacted ? `已导出 ${count} 条 · 脱敏 ${redacted} 处` : `已导出 ${count} 条`);
  } catch (err) {
    toast('导出失败: ' + err.message);
  }
}

function headersToLines(obj) {
  return Object.entries(obj || {})
    .map(([k, v]) => `${k}: ${Array.isArray(v) ? v.join(', ') : v}`)
    .join('\n');
}

function openReplay() {
  const f = S.selected;
  if (!f) return;
  $('#rpMethod').value = f.method;
  $('#rpUrl').value = f.url;
  $('#rpHeaders').value = headersToLines(f.reqHeaders).replace(/^host: .*$/im, '').trim();
  setReplayBody(f.reqBody || '');
  $('#rpBodyLang').value = 'auto';
  if (RU.replayBody) RU.replayBody.setLanguage('auto');
  updateReplayStatus();
  $('#rpHint').textContent = '重放会直接打上游，不经过 Mock 规则';
  openModal('#modalReplay');
  setTimeout(() => $('#rpUrl').focus(), 30);
}

async function sendReplay() {
  const f = S.selected;
  if (!f) return;
  const headers = {};
  for (const line of $('#rpHeaders').value.split('\n')) {
    const i = line.indexOf(':');
    if (i > 0) headers[line.slice(0, i).trim()] = line.slice(i + 1).trim();
  }
  const btn = $('#rpSend');
  btn.disabled = true;
  btn.textContent = '发送中…';
  try {
    // 历史记录里的请求同样能重放：归档只是不在内存里，内容都还在
    const replayUrl = S.historyView
      ? `/api/history/${encodeURIComponent(S.historyView.id)}/flows/${encodeURIComponent(f.id)}/replay`
      : `/api/flows/${f.id}/replay`;
    const result = await api(replayUrl, {
      method: 'POST',
      body: {
        method: $('#rpMethod').value,
        url: $('#rpUrl').value.trim(),
        headers,
        body: replayBodyValue(),
      },
    });
    closeModals();
    if (result.flow) {
      await loadFlows();
      selectFlow(result.flow.id);
      toast(`重放完成：${result.flow.status || 'ERR'}`);
    } else {
      toast('重放失败: ' + (result.error || '未知错误'));
    }
  } catch (err) {
    toast('重放失败: ' + err.message);
  } finally {
    btn.disabled = false;
    btn.textContent = '发送';
  }
}

function fromFlowRule(f) {
  const path = (() => {
    try {
      const u = new URL(f.url);
      return u.pathname;
    } catch (_) {
      return f.path || '';
    }
  })();
  const resHeaders = f.resHeaders || {};
  return {
    name: `${f.method} ${path}`,
    method: f.method,
    host: f.host,
    urlMatch: path,
    matchMode: 'contains',
    status: f.status || 200,
    delayMs: 0,
    headers: { 'content-type': resHeaders['content-type'] || 'application/json; charset=utf-8' },
    body: f.resBody ? pretty(f.resBody, resHeaders['content-type']) : '',
  };
}

/* ---------------------------------------------- 富版 Mock 规则编辑器 / JSON */

const STATUS_TEXT = {
  200: 'OK', 201: 'Created', 204: 'No Content', 400: 'Bad Request', 401: 'Unauthorized',
  403: 'Forbidden', 404: 'Not Found', 429: 'Too Many Requests', 500: 'Internal Server Error',
  502: 'Bad Gateway', 503: 'Service Unavailable',
};
const LANG_LABEL = { json: 'JSON', plaintext: '纯文本', html: 'HTML', xml: 'XML', javascript: 'JS' };
const MODE_HINT = {
  contains: '包含：请求的完整 URL 里出现这段文字就命中，大小写不敏感。例：/api/user',
  wildcard: '通配符：* 匹配任意字符，整段 URL 参与匹配。例：*/api/user/*',
  regex: '正则：用 JavaScript 正则匹配完整 URL（忽略大小写）。例：^https://api\\.example\\.com/user/\\d+$',
};

const RU = { body: null, replayBody: null, ioBody: null, tab: 'match', ioMode: 'export', ioArmed: false };
const JE = () => window.ReqLiteJSON;

function ruleBodyValue() {
  return RU.body ? RU.body.getValue() : ($('#ruBody') ? $('#ruBody').value : '');
}
function setRuleBody(v) {
  const text = v == null ? '' : String(v);
  if (RU.body) RU.body.setValue(text);
  if ($('#ruBody')) $('#ruBody').value = text;
}
function replayBodyValue() {
  return RU.replayBody ? RU.replayBody.getValue() : ($('#rpBody') ? $('#rpBody').value : '');
}
function setReplayBody(v) {
  const text = v == null ? '' : String(v);
  if (RU.replayBody) RU.replayBody.setValue(text);
  if ($('#rpBody')) $('#rpBody').value = text;
}

async function copyText(text, label) {
  try {
    await navigator.clipboard.writeText(text);
    toast(label || '已复制');
  } catch (_) {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.cssText = 'position:fixed;top:0;left:0;opacity:0';
    document.body.appendChild(ta);
    ta.select();
    try {
      document.execCommand('copy');
      toast(label || '已复制');
    } catch (_) {
      toast('复制失败');
    }
    ta.remove();
  }
}

function pickFile(cb) {
  const input = $('#fileInput');
  if (!input) return;
  input.value = '';
  input.onchange = () => {
    const f = input.files && input.files[0];
    if (!f) return;
    const reader = new FileReader();
    reader.onload = () => cb(String(reader.result || ''), f.name);
    reader.readAsText(f);
  };
  input.click();
}

/** 三个编辑器都是常驻 DOM，只 mount 一次，开弹窗时换内容 + 重新布局 */
function mountEditorsOnce() {
  const je = JE();
  if (!je) return;
  if (!RU.body && $('#ruBodyEditor')) {
    RU.body = je.mount($('#ruBodyEditor'), {
      source: $('#ruBody'), language: 'auto', ariaLabel: 'Mock 响应体编辑器',
      onChange: () => updateAllRuleUI(),
      onCursor: (p) => {
        const el = $('#ruBodyCursor');
        if (el) el.textContent = `行 ${p.lineNumber} · 列 ${p.column}`;
      },
    });
  }
  if (!RU.replayBody && $('#rpBodyEditor')) {
    RU.replayBody = je.mount($('#rpBodyEditor'), {
      source: $('#rpBody'), language: 'auto', ariaLabel: '重放请求体编辑器',
      onChange: () => updateReplayStatus(),
    });
  }
  if (!RU.ioBody && $('#jsonIoEditor')) {
    RU.ioBody = je.mount($('#jsonIoEditor'), {
      source: $('#jsonIoSource'), language: 'json', ariaLabel: '规则 JSON 导入导出',
      onChange: () => updateJsonIoStatus(),
    });
  }
}

/* ---------------------------------------------------------- 响应头表格 */

function parseHeaderLines(text) {
  const out = [];
  for (const line of String(text || '').split('\n')) {
    if (!line.trim()) continue;
    const i = line.indexOf(':');
    if (i > 0) out.push({ k: line.slice(0, i).trim(), v: line.slice(i + 1).trim() });
    else out.push({ k: line.trim(), v: '' });
  }
  return out;
}
function setHeaderRows(rows) {
  $('#ruHeaders').value = rows
    .filter((r) => r.k && r.k.trim())
    .map((r) => `${r.k.trim()}: ${r.v || ''}`)
    .join('\n');
  renderHeaderRows();
  updateAllRuleUI();
}
function renderHeaderRows() {
  const box = $('#ruHeaderRows');
  if (!box) return;
  const rows = parseHeaderLines($('#ruHeaders').value);
  box.innerHTML = rows.length
    ? rows
        .map(
          (r, i) => `<div class="re-hdr-row">
        <input class="input mono" data-hk="${i}" value="${esc(r.k)}" placeholder="Header" spellcheck="false" />
        <input class="input mono" data-hv="${i}" value="${esc(r.v)}" placeholder="Value" spellcheck="false" />
        <button type="button" class="re-hdr-del" data-hdel="${i}" title="删除这一行">✕</button>
      </div>`
        )
        .join('')
    : '<p class="hint">（无响应头，点右上「+ 添加一行」）</p>';
}
function syncContentTypeFromHeaders() {
  const ct = parseHeaderLines($('#ruHeaders').value).find((r) => r.k.toLowerCase() === 'content-type');
  const sel = $('#ruContentType');
  if (!sel) return;
  const val = ct ? ct.v : '';
  sel.value = Array.from(sel.options).some((o) => o.value === val) ? val : '';
}
function setContentType(v) {
  const rows = parseHeaderLines($('#ruHeaders').value);
  const idx = rows.findIndex((r) => r.k.toLowerCase() === 'content-type');
  if (!v) {
    if (idx >= 0) rows.splice(idx, 1);
  } else if (idx >= 0) rows[idx].v = v;
  else rows.unshift({ k: 'content-type', v });
  setHeaderRows(rows);
}
function addCors() {
  const rows = parseHeaderLines($('#ruHeaders').value);
  for (const [k, v] of Object.entries({
    'access-control-allow-origin': '*',
    'access-control-allow-methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
    'access-control-allow-headers': 'Content-Type, Authorization, X-Requested-With',
  })) {
    const i = rows.findIndex((r) => r.k.toLowerCase() === k);
    if (i >= 0) rows[i].v = v;
    else rows.push({ k, v });
  }
  setHeaderRows(rows);
  toast('已加入 CORS 响应头');
}

/* ------------------------------------------------------------- 模板 / Tab */

const TMPL_KEY = 'reqlite-templates';
function loadTemplates() {
  try { return JSON.parse(localStorage.getItem(TMPL_KEY) || '[]'); } catch (_) { return []; }
}
function saveTemplates(list) {
  try { localStorage.setItem(TMPL_KEY, JSON.stringify(list)); } catch (_) { /* 忽略隐私模式 */ }
  renderTemplates();
}
function tmplDesc(t) {
  const first = String(t.body || '').split('\n').map((s) => s.trim()).find(Boolean) || '';
  const head = first.length > 42 ? `${first.slice(0, 42)}…` : first;
  return `HTTP ${t.status || 200} · ${head}`;
}
function renderTemplates() {
  const list = loadTemplates();
  const html = list.length
    ? list.map((t, i) => `<div class="tmpl-wrap">
        <button type="button" class="tmpl" data-tmpl="${i}" title="插入：${esc(t.name)}">
          <b>${esc(t.name)}</b><small>${esc(tmplDesc(t))}</small></button>
        <button type="button" class="tmpl-del" data-tmpl-del="${i}" title="删除模板">×</button>
      </div>`).join('')
    : '<div class="tmpl-empty">还没有自定义模板。<br>写好响应体后「＋ 存为模板」保存。</div>';
  $$('[data-template-box]').forEach((box) => (box.innerHTML = html));
}
function setTmplPicker(open) {
  const p = $('#ruTmplPicker');
  if (!p) return;
  p.hidden = !open;
  const btn = $('#ruTmplPick');
  if (btn) btn.innerHTML = open ? '<span class="tri">▴</span> 我的模板' : '<span class="tri">▾</span> 我的模板';
  if (!open) {
    const row = $('#ruTmplSave');
    if (row) row.hidden = true;
  }
}
function startSaveTemplate() {
  const body = ruleBodyValue();
  if (!body.trim()) { toast('响应体是空的，先写点内容再存'); return; }
  setTmplPicker(true);
  const row = $('#ruTmplSave');
  row.hidden = false;
  const name = $('#ruTmplName');
  name.value = '';
  name.focus();
}
function confirmSaveTemplate() {
  const list = loadTemplates();
  const name = $('#ruTmplName').value.trim() || `模板 ${list.length + 1}`;
  const t = {
    name,
    status: Number($('#ruStatus') && $('#ruStatus').value) || 200,
    lang: ($('#ruBodyLang') && $('#ruBodyLang').value) || 'json',
    body: ruleBodyValue(),
    at: Date.now(),
  };
  const i = list.findIndex((x) => x.name === t.name);
  const replaced = i >= 0;
  if (replaced) list[i] = t; else list.push(t);
  saveTemplates(list);
  setTmplPicker(false);
  toast(replaced ? `已覆盖模板「${t.name}」` : `已存为模板「${t.name}」`);
}
function applyTemplate(i) {
  const t = loadTemplates()[i];
  if (!t) return;
  let body = t.body || '';
  // 存的时候可能是压缩的一行 JSON，插入时顺手格式化成可读形态
  if (JE() && JE().looksLikeJSON(body)) {
    try { body = JSON.stringify(JSON.parse(body), null, 2); } catch (_) { /* 非 JSON 原样 */ }
  }
  setRuleBody(body);
  const st = $('#ruStatus');
  if (st) st.value = t.status || 200;
  if (t.lang && t.lang !== 'auto' && $('#ruBodyLang')) {
    $('#ruBodyLang').value = t.lang;
    applyBodyLang(t.lang);
  }
  switchRuleTab('body');
  setTmplPicker(false);
  toast(`已插入「${t.name}」模板`);
  updateAllRuleUI();
}
function switchRuleTab(name) {
  RU.tab = name;
  $$('#ruTabs button[data-rutab]').forEach((b) => b.classList.toggle('on', b.dataset.rutab === name));
  $$('.re-pane[data-rupane]').forEach((p) => p.classList.toggle('on', p.dataset.rupane === name));
  if (name === 'preview') renderRulePreview();
  if (JE()) setTimeout(() => JE().relayout(), 20);
}

/* ------------------------------------------------------------ 表单收集 */

function collectRule() {
  const headers = {};
  for (const r of parseHeaderLines($('#ruHeaders').value)) {
    if (r.k.trim()) headers[r.k.trim().toLowerCase()] = r.v;
  }
  return {
    name: $('#ruName').value.trim() || '未命名规则',
    note: $('#ruNote').value.trim(),
    enabled: $('#ruEnabled').checked,
    method: $('#ruMethod').value,
    host: $('#ruHost').value.trim(),
    urlMatch: $('#ruMatch').value.trim(),
    matchMode: $('#ruMode').value,
    status: Number($('#ruStatus').value) || 200,
    delayMs: Math.max(0, Number($('#ruDelay').value) || 0),
    headers,
    body: ruleBodyValue(),
    bodyType: $('#ruBodyLang').value,
  };
}

/** 复刻后端 RuleEngine.match 的判定，前端零延迟给反馈 */
function testRuleMatch(rule, method, url, host) {
  if (rule.method && rule.method !== '*' && rule.method.toUpperCase() !== String(method).toUpperCase()) {
    return { hit: false, why: `方法不匹配：规则限定 ${rule.method}，测试用的是 ${method}` };
  }
  if (rule.host && String(host || '').toLowerCase() !== rule.host.toLowerCase()) {
    return { hit: false, why: `域名不匹配：规则限定 ${rule.host}，测试解析到 ${host || '(空)'}` };
  }
  const p = rule.urlMatch || '';
  if (!p) return rule.host ? { hit: true, why: '只按域名匹配，域名一致即命中' } : { hit: false, why: '规则没填 URL 匹配表达式，也没限定域名' };
  try {
    let hit = false;
    if (rule.matchMode === 'regex') hit = new RegExp(p, 'i').test(url);
    else if (rule.matchMode === 'wildcard') {
      const re = new RegExp('^' + p.split('*').map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('.*') + '$', 'i');
      hit = re.test(url);
    } else hit = String(url).toLowerCase().includes(p.toLowerCase());
    return hit ? { hit: true, why: `URL 命中（${rule.matchMode} 模式）` } : { hit: false, why: 'URL 没有匹配上规则表达式' };
  } catch (err) {
    return { hit: false, why: '正则表达式写错了：' + err.message };
  }
}

function updateRuleModeHint() {
  const el = $('#ruModeHint');
  if (el) el.textContent = MODE_HINT[$('#ruMode').value] || MODE_HINT.contains;
}

function currentBodyIsJson() {
  const sel = $('#ruBodyLang').value;
  if (sel === 'json') return true;
  if (sel !== 'auto') return false;
  if (RU.body && RU.body.language) return RU.body.language === 'json';
  return JE() ? JE().looksLikeJSON(ruleBodyValue()) : /^\s*[[{]/.test(ruleBodyValue());
}

function updateRuleStatus() {
  const text = ruleBodyValue();
  const bytes = new Blob([text]).size;
  const st = RU.body ? RU.body.validate() : { ok: true, bytes };
  const statusEl = $('#ruBodyStatus');
  const sizeEl = $('#ruBodySize');
  const badge = $('#ruValidBadge');
  const state = $('#ruBodyState');
  const json = currentBodyIsJson();

  if (sizeEl) sizeEl.textContent = fmtSize(bytes);
  if (state) state.textContent = $('#ruBodyLang').value === 'auto' ? `自动 · ${json ? 'JSON' : '文本'}` : LANG_LABEL[$('#ruBodyLang').value] || $('#ruBodyLang').value;

  if (statusEl) {
    statusEl.className = '';
    if (!text.trim()) {
      statusEl.textContent = '空响应体（客户端会收到 0 字节）';
      statusEl.className = '';
    } else if (st.ok === null) {
      statusEl.textContent = '纯文本模式 · 不做 JSON 校验';
    } else if (st.ok === false) {
      statusEl.textContent = `✕ ${st.error}${st.line ? ` · 第 ${st.line} 行` : ''}（点校验可定位）`;
      statusEl.className = 'bad';
    } else {
      statusEl.textContent = `✓ JSON 有效 · ${st.keys || 0} 个顶层字段 · ${text.split('\n').length} 行`;
      statusEl.className = 'ok';
    }
  }
  if (badge) {
    badge.className = 're-valid' + (st.ok === false ? ' bad' : st.ok && text.trim() ? ' ok' : '');
    badge.textContent = st.ok === false ? '✕ JSON 有误' : !text.trim() ? '空响应体' : json ? '✓ JSON 有效' : '文本响应';
  }
}

function updateMatchTest() {
  const el = $('#ruTestResult');
  if (!el) return;
  const url = $('#ruTestUrl').value.trim();
  if (!url) {
    el.className = 're-test-result';
    el.textContent = '填一个 URL，实时看命中结果';
    return;
  }
  let host = $('#ruTestHost').value.trim();
  if (!host) {
    try { host = new URL(url).hostname; } catch (_) { host = ''; }
  }
  const res = testRuleMatch(collectRule(), $('#ruTestMethod').value, url, host);
  el.className = 're-test-result ' + (res.hit ? 'hit' : 'miss');
  el.textContent = (res.hit ? '✓ 命中 · ' : '✕ 不命中 · ') + res.why;
}

function updateRuleSummary() { /* 规则速览已随右栏移除，保留空函数兼容旧调用 */ }
function renderRulePreview() {
  const r = collectRule();
  const pre = $('#ruPreview');
  const tree = $('#ruTree');
  if (pre) {
    const head = [
      `<span class="jt-lit">HTTP/1.1 ${r.status} ${esc(STATUS_TEXT[r.status] || '')}</span>`,
      ...Object.entries(r.headers).map(([k, v]) => `<span class="jt-key">${esc(k)}</span><span class="jt-punct">: </span><span class="jt-plain">${esc(v)}</span>`),
      `<span class="jt-key">content-length</span><span class="jt-punct">: </span><span class="jt-num">${new Blob([r.body]).size}</span>`,
    ].join('\n');
    const bodyHtml = currentBodyIsJson() && JE()
      ? JE().colorize(r.body)
      : esc(r.body);
    pre.innerHTML = `${head}\n\n${bodyHtml}` + (r.body.length > 20000 ? '\n…（已截断预览）' : '');
  }
  if (tree) {
    const html = JE() ? JE().foldHtml(r.body) : '';
    tree.innerHTML = html || '<p class="hint">（响应体不是合法 JSON，无法生成结构树）</p>';
  }
}

function markChips() {
  $$('#ruStatusChips .chip-btn').forEach((b) => b.classList.toggle('on', b.dataset.status === $('#ruStatus').value));
  $$('#ruDelayChips .chip-btn').forEach((b) => b.classList.toggle('on', Number(b.dataset.delay) === (Number($('#ruDelay').value) || 0)));
  const range = $('#ruDelayRange');
  if (range) range.value = Math.min(5000, Number($('#ruDelay').value) || 0);
}

function updateAllRuleUI() {
  updateRuleModeHint();
  updateRuleStatus();
  updateMatchTest();
  updateRuleSummary();
  markChips();
  if (RU.tab === 'preview') renderRulePreview();
}

function applyBodyLang(v) {
  if (RU.body) RU.body.setLanguage(v);
  updateAllRuleUI();
}
function formatRuleBody() {
  if (RU.body && RU.body.format()) toast('已格式化');
  else toast('内容不是合法 JSON，先修正语法');
}
function minifyRuleBody() {
  if (RU.body && RU.body.minify()) toast('已压缩成一行');
  else toast('内容不是合法 JSON，先修正语法');
}
function validateRuleBody() {
  const st = RU.body ? RU.body.validate() : null;
  if (!st) return;
  if (st.ok === false) {
    toast('JSON 有误：' + st.error);
    if (st.line && RU.body) RU.body.revealLine(st.line);
  } else if (st.ok === null) toast('当前是纯文本模式，不校验 JSON');
  else toast('JSON 语法没问题 ✓');
  switchRuleTab('body');
}
function toggleFullscreen(force) {
  const wrap = $('#ruBodyWrap');
  if (!wrap) return;
  const on = force === undefined ? !wrap.classList.contains('fullscreen') : force;
  wrap.classList.toggle('fullscreen', on);
  $('#ruFullscreen').textContent = on ? '⤡ 退出全屏' : '⤢ 全屏';
  if (JE()) setTimeout(() => JE().relayout(), 30);
}

function updateReplayStatus() {
  const text = replayBodyValue();
  const el = $('#rpBodyStatus');
  const size = $('#rpBodySize');
  if (size) size.textContent = fmtSize(new Blob([text]).size);
  if (!el) return;
  if (!text.trim()) el.textContent = '空请求体';
  else {
    const st = RU.replayBody ? RU.replayBody.validate() : { ok: true };
    el.textContent = st.ok === false ? `✕ ${st.error}` : st.ok === null ? '纯文本 · 不校验' : '✓ JSON 有效';
    el.className = st.ok === false ? 'bad' : st.ok === null ? '' : 'ok';
  }
  const state = $('#rpBodyState');
  if (state) {
    const sel = $('#rpBodyLang').value;
    state.textContent = sel === 'auto'
      ? `自动 · ${JE() && JE().looksLikeJSON(text) ? 'JSON' : '文本'}`
      : LANG_LABEL[sel] || sel;
  }
}
function updateJsonIoStatus() {
  const text = RU.ioBody ? RU.ioBody.getValue() : '';
  const el = $('#jsonIoStatus');
  const size = $('#jsonIoSize');
  if (size) size.textContent = fmtSize(new Blob([text]).size);
  if (!el) return;
  try {
    const v = JSON.parse(text);
    const n = Array.isArray(v) ? v.length : Array.isArray(v && v.rules) ? v.rules.length : null;
    el.textContent = n === null ? '✓ JSON 有效，但顶层不是规则数组' : `✓ JSON 有效 · ${n} 条规则`;
    el.className = n === null ? '' : 'ok';
  } catch (err) {
    el.textContent = '✕ ' + err.message;
    el.className = 'bad';
  }
}

/* ---------------------------------------------------- 规则 JSON 导入导出 */

function openJsonIO(mode) {
  mountEditorsOnce();
  RU.ioMode = mode;
  RU.ioArmed = false;
  const exportMode = mode === 'export';
  $('#jsonIoTitle').textContent = exportMode ? '导出规则 JSON' : '导入规则 JSON';
  $('#jsonIoHint').textContent = exportMode
    ? `共 ${S.rules.length} 条规则。可以整段复制、下载成文件，贴到别的机器上一键导入。`
    : '粘贴规则数组（或 { "rules": [...] }）。导入会覆盖现有全部规则，需要点两次确认。';
  const sample = [{
    name: '示例：用户详情', enabled: true, method: 'GET', host: '', urlMatch: '/api/user',
    matchMode: 'contains', status: 200, delayMs: 0,
    headers: { 'content-type': 'application/json; charset=utf-8' },
    body: '{"code":0,"data":{"id":1}}',
  }];
  const text = exportMode ? JSON.stringify(S.rules, null, 2) : JSON.stringify(sample, null, 2);
  if (RU.ioBody) RU.ioBody.setValue(text);
  $('#jsonIoSource').value = text;
  $('#jsonIoApply').hidden = exportMode;
  $('#jsonIoApply').textContent = '导入并覆盖';
  $('#jsonIoApply').classList.remove('armed');
  $('#jsonIoFoot').textContent = exportMode ? '导出是只读的，不会改动规则' : '示例已填好，改成你的规则再导入';
  updateJsonIoStatus();
  openModal('#modalJsonIO');
  setTimeout(() => JE() && JE().relayout(), 30);
}

async function applyJsonIO() {
  let parsed;
  try {
    parsed = JSON.parse(RU.ioBody ? RU.ioBody.getValue() : $('#jsonIoSource').value);
  } catch (err) {
    toast('JSON 解析失败：' + err.message);
    return;
  }
  const list = Array.isArray(parsed) ? parsed : Array.isArray(parsed && parsed.rules) ? parsed.rules : null;
  if (!list) {
    toast('顶层需要是规则数组，或 { "rules": [...] }');
    return;
  }
  const btn = $('#jsonIoApply');
  if (!RU.ioArmed) {
    RU.ioArmed = true;
    btn.textContent = `确认覆盖 ${S.rules.length} 条？（导入 ${list.length} 条）`;
    btn.classList.add('armed');
    $('#jsonIoFoot').textContent = '再点一次就会删除现有规则并写入新规则，不可撤销';
    return;
  }
  btn.disabled = true;
  try {
    for (const r of S.rules) await api('/api/rules/' + r.id, { method: 'DELETE' });
    for (const r of list) {
      const { id, createdAt, ...rest } = r || {};
      await api('/api/rules', { method: 'POST', body: rest });
    }
    closeModals();
    await Promise.all([loadRules(), loadStatus()]);
    toast(`已导入 ${list.length} 条规则`);
  } catch (err) {
    toast('导入失败：' + err.message);
  } finally {
    btn.disabled = false;
  }
}

function ioDownload() {
  const text = RU.ioBody ? RU.ioBody.getValue() : $('#jsonIoSource').value;
  const blob = new Blob([text], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `reqlite-rules-${new Date().toISOString().slice(0, 10)}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
  toast('已下载规则 JSON');
}

function openRuleForm(rule, fromTree, opts) {
  S.loadingRuleTab = true;
  mountEditorsOnce();
  const r = rule || {};
  S.editingRule = r.id ? r : null;
  $('#ruleTitle').textContent = S.editingRule ? '编辑 Mock 规则' : '新建 Mock 规则';
  $('#ruSubtitle').textContent = S.editingRule
    ? `ID ${String(r.id).slice(0, 8)}… · 规则按顺序匹配，靠前优先`
    : '命中即本地直返，不打上游 · 支持 JSON / 文本 / HTML 任意响应体';
  $('#ruName').value = r.name || '';
  $('#ruNote').value = r.note || '';
  $('#ruEnabled').checked = r.enabled !== false;
  const method = (r.method || '*').toUpperCase();
  $('#ruMethod').value = Array.from($('#ruMethod').options).some((o) => o.value === method) ? method : '*';
  $('#ruMode').value = r.matchMode || 'contains';
  $('#ruMatch').value = r.urlMatch || '';
  $('#ruHost').value = r.host || '';
  $('#ruStatus').value = r.status || 200;
  $('#ruDelay').value = r.delayMs || 0;
  $('#ruHeaders').value = r.headers
    ? typeof r.headers === 'string'
      ? r.headers
      : headersToLines(r.headers)
    : 'content-type: application/json; charset=utf-8';
  renderHeaderRows();
  syncContentTypeFromHeaders();

  const bodyText = typeof r.body === 'string' ? r.body : r.body ? JSON.stringify(r.body, null, 2) : '';
  setRuleBody(bodyText);
  const wanted = r.bodyType || 'auto';
  $('#ruBodyLang').value = Array.from($('#ruBodyLang').options).some((o) => o.value === wanted) ? wanted : 'auto';
  applyBodyLang($('#ruBodyLang').value);

  $('#ruTestUrl').value = /^\//.test(r.urlMatch || '')
    ? `https://${r.host || 'example.com'}${r.urlMatch}`
    : r.urlMatch && /^https?:/.test(r.urlMatch) ? r.urlMatch : '';
  $('#ruTestMethod').value = r.method && r.method !== '*' ? r.method : 'GET';
  $('#ruTestHost').value = r.host || '';
  $('#ruDelete').hidden = !S.editingRule;
  $('#ruSaveCopy').hidden = !S.editingRule;
  $('#ruSave').textContent = S.editingRule ? '保存修改' : '保存并启用';
  $('#ruHint').textContent = r.host ? `只拦截 ${r.host} 的请求` : '';
  renderTemplates();
  setTmplPicker(false);
  switchRuleTab((opts && opts.pane) || 'match');
  updateAllRuleUI();
  S.ruleFromTree = !!fromTree;
  const back = $('#ruBackRules');
  if (back) back.hidden = !S.ruleFromTree;
  openModal('#modalRule');
  setTimeout(() => {
    if (JE()) JE().relayout();
    $('#ruMatch').focus();
    S.loadingRuleTab = false;
  }, 40);
}

async function saveRule(asCopy) {
  const payload = collectRule();
  if (!payload.urlMatch && !payload.host) {
    toast('至少要填 URL 匹配或域名');
    switchRuleTab('match');
    $('#ruMatch').focus();
    return;
  }
  // 纯文本 / HTML 模式允许任意内容；JSON 模式下语法错就拦下来，避免存一条坏规则
  if (currentBodyIsJson() && payload.body.trim()) {
    const st = RU.body ? RU.body.validate() : null;
    if (st && st.ok === false) {
      toast('JSON 有误：' + st.error + '（或把内容类型切成「纯文本」）');
      switchRuleTab('body');
      if (st.line && RU.body) RU.body.revealLine(st.line);
      return;
    }
  }
  if (asCopy) payload.name = (payload.name || '未命名规则') + ' 副本';
  if (!S.editingRule && S.rulesDir) payload.dir = S.rulesDir; /* 从文件树某目录里新建 → 落到该目录 */
  try {
    if (S.editingRule && !asCopy) {
      await api('/api/rules/' + S.editingRule.id, { method: 'PUT', body: payload });
    } else {
      await api('/api/rules', { method: 'POST', body: payload });
    }
    if (S.ruleFromTree) await closeActiveRuleTab({ force: true });
    else { closeModals(); await loadRules(); }
    await loadStatus();
    toast(asCopy ? '已另存为副本' : '规则已保存，立即生效');
  } catch (err) {
    toast('保存失败: ' + err.message);
  }
}

async function loadRules() {
  S.rules = await api('/api/rules');
  $('#ruleCount').textContent = S.rules.length;
  renderDock();
  $('#rulesCount').textContent = S.rules.length ? `(${S.rules.length})` : '';
  await loadTree(); /* 先拿树：选中的目录可能已被外部编辑器删掉 */
  if (S.rulesDir && !treeHasDir(S.rulesTreeData && S.rulesTreeData.tree, S.rulesDir)) {
    setRulesDir('');
    renderTree();
  }
  renderRules();
  updateWorkspaceChrome();
}

/* 目录前缀匹配：选中文件夹时递归显示子文件夹里的规则 */
function ruleInDir(r, dir) {
  if (!dir) return true;
  const d = String(r.dir || '');
  return d === dir || d.startsWith(dir + '/');
}

function ruleMatches(r, q) {
  if (!q) return true;
  return [r.name, r.note, r.urlMatch, r.host, r.method, String(r.status), r.body, r.dir]
    .join(' ')
    .toLowerCase()
    .includes(q);
}

function ruleQuery() {
  return ($('#rulesSearch') ? $('#rulesSearch').value : '').trim().toLowerCase();
}

function setRulesDir(dir) {
  S.rulesDir = dir || '';
  localStorage.setItem('reqlite-rule-dir', S.rulesDir);
}

function treeHasDir(nodes, dir) {
  if (!dir || !Array.isArray(nodes)) return false;
  for (const n of nodes) {
    if (n.type !== 'dir') continue;
    if (n.path === dir) return true;
    if (treeHasDir(n.children, dir)) return true;
  }
  return false;
}

function rulesEmptyHtml(q) {
  if (q) {
    return `<div class="rules-empty">没有匹配「${esc(q)}」的规则<br><button type="button" class="btn ghost" data-empty="clear">清除搜索</button></div>`;
  }
  if (!S.rules.length) {
    return `<div class="rules-empty">还没有规则<br>点「+ 新建规则」，或抓一条请求后点「Mock 此请求」最快<br><button type="button" class="btn primary" data-empty="new">+ 新建规则</button></div>`;
  }
  return `<div class="rules-empty">这个文件夹里还没有规则<br><button type="button" class="btn primary" data-empty="new">+ 在此新建规则</button> <button type="button" class="btn ghost" data-empty="all">查看全部</button></div>`;
}

function renderRules() {
  const box = $('#rulesList');
  if (!box) return;
  const crumb = $('#rulesDirCrumb');
  const q = ruleQuery();
  if (crumb) {
    if (S.rulesDir) {
      crumb.hidden = false;
      crumb.innerHTML = `<span class="rt-crumb-path">📁 ${esc(S.rulesDir)}</span><button type="button" class="btn ghost" id="rtCrumbBack">返回全部</button>`;
      const back = $('#rtCrumbBack');
      if (back) back.onclick = () => { setRulesDir(''); renderRules(); renderTree(); };
    } else {
      crumb.hidden = true;
    }
  }
  const list = S.rules.filter((r) => ruleInDir(r, S.rulesDir) && ruleMatches(r, q));
  const foot = $('#rulesFootHint');
  if (foot) {
    foot.textContent = S.rulesDir
      ? `当前文件夹 ${list.length} 条 / 共 ${S.rules.length} 条规则`
      : q ? `共 ${S.rules.length} 条规则，匹配 ${list.length} 条` : `共 ${S.rules.length} 条规则`;
  }
  if (!list.length) {
    box.innerHTML = rulesEmptyHtml(q);
    box.onclick = (e) => {
      const btn = e.target.closest('[data-empty]');
      if (!btn) return;
      const a = btn.dataset.empty;
      if (a === 'clear') $('#rulesSearch').value = ''; else if (a === 'all') setRulesDir('');
      else if (a === 'new') { newRuleInDir(S.rulesDir); return; }
      renderRules();
      renderTree();
    };
    box.onchange = null;
    return;
  }
  box.innerHTML = list
    .map((r) => {
      const preview = String(r.body || '').replace(/\s+/g, ' ').slice(0, 150);
      const rel = S.rulesDir && String(r.dir || '').startsWith(S.rulesDir + '/')
        ? String(r.dir).slice(S.rulesDir.length + 1) + '/'
        : r.dir ? r.dir + '/' : '';
      return `<div class="rule ${r.enabled ? '' : 'off'}" data-id="${esc(r.id)}">
      <div class="rule-top">
        <label class="mini-switch"><input type="checkbox" data-toggle ${r.enabled ? 'checked' : ''} title="启用 / 停用" /><span></span></label>
        <span class="rule-name">${esc(r.name || '未命名规则')}</span>
        <span class="rule-actions">
          <button class="btn ghost" data-act="dup" title="复制一份">复制</button>
          <button class="btn ghost" data-act="edit">编辑</button>
          <button class="btn ghost" data-act="del">删除</button>
        </span>
      </div>
      <div class="rule-match">${esc(r.method)} · ${esc(r.matchMode)} · ${esc(r.urlMatch || '(任意)')}${r.host ? ' @ ' + esc(r.host) : ''}${rel ? ` · <span class="rule-dir" title="${esc(r.dir || '')}">${esc(rel)}</span>` : ''}</div>
      <div class="rule-tags">
        <span class="rule-tag st">${esc(r.status)} ${esc(STATUS_TEXT[r.status] || '')}</span>
        <span class="rule-tag delay">延迟 ${Number(r.delayMs) || 0}ms</span>
        <span class="rule-tag">${Object.keys(r.headers || {}).length} 个响应头</span>
        <span class="rule-tag">${fmtSize((r.body || '').length)} body</span>
        ${r.note ? `<span class="rule-tag note">${esc(r.note)}</span>` : ''}
        ${r.enabled ? '' : '<span class="rule-tag">已停用</span>'}
      </div>
      ${preview ? `<div class="rule-preview">${esc(preview)}</div>` : ''}
    </div>`;
    })
    .join('');

  box.onclick = async (e) => {
    const btn = e.target.closest('[data-act]');
    if (!btn || btn.disabled) return;
    const id = e.target.closest('.rule').dataset.id;
    const rule = S.rules.find((r) => r.id === id);
    const act = btn.dataset.act;
    if (act === 'edit') {
      openRuleFromTree(rule);
    } else if (act === 'del') {
      if (!confirm(`确定删除规则「${rule.name || '未命名规则'}」？不可恢复。`)) return;
      await api('/api/rules/' + id, { method: 'DELETE' });
      await Promise.all([loadRules(), loadStatus()]);
      toast('规则已删除');
    } else if (act === 'dup') {
      const { id: _id, createdAt, ...rest } = rule;
      await api('/api/rules', { method: 'POST', body: { ...rest, name: (rule.name || '未命名规则') + ' 副本' } });
      await Promise.all([loadRules(), loadStatus()]);
      toast('已复制规则');
    }
  };
  box.onchange = async (e) => {
    const cb = e.target.closest('[data-toggle]');
    if (!cb) return;
    const id = e.target.closest('.rule').dataset.id;
    await api('/api/rules/' + id, { method: 'PUT', body: { enabled: cb.checked } });
    await loadRules();
  };
}

/* -------------------------------------------------- 规则文件树（data/rules/ 真实文件） */

async function loadTree() {
  try {
    S.rulesTreeData = await api('/api/rules/tree');
    S.rulesTreeError = '';
  } catch (err) {
    S.rulesTreeData = { tree: [] };
    S.rulesTreeError = err.message || '读取失败';
  }
  renderTree();
}

/* 搜索时树与右侧列表同步收敛：命中的规则（或其祖先目录）才显示 */
function treeNodeMatches(n, q) {
  if (!q) return true;
  const hay = n.type === 'rule'
    ? [n.name, n.rule && n.rule.name, n.rule && n.rule.urlMatch, n.rule && n.rule.host].join(' ')
    : String(n.name || '');
  if (hay.toLowerCase().includes(q)) return true;
  return (n.children || []).some((c) => treeNodeMatches(c, q));
}

function renderTree() {
  const box = $('#rulesTree');
  if (!box) return;
  const scroll = box.scrollTop;
  box.classList.toggle('hide-body', !S.showRuleBody);
  const tree = S.rulesTreeData && S.rulesTreeData.tree;
  if (S.rulesTreeError) {
    box.innerHTML = `<div class="rt-empty rt-error">文件树读取失败：${esc(S.rulesTreeError)}</div>`;
  } else {
    const html = (renderTreeNode(tree || [], 0, ruleQuery()) || '') + draftRowHTML('', 0);
    if (html.trim()) box.innerHTML = html;
    else if (tree && tree.length) box.innerHTML = '<div class="rt-empty">没有匹配的规则</div>';
    else
      box.innerHTML =
        '<div class="rt-empty">rules 目录还是空的<br>用「+ 文件」或抓包页的「Mock 此请求」创建</div>';
  }
  bindTreeEvents(box);
  box.scrollTop = scroll; /* 展开 / 选中 / 刷新后保留滚动位置 */
  focusTreeEditor();
}

/** 行内命名输入框：新建与改名共用，避免依赖 window.prompt（Electron 里没有） */
function treeNameInputHTML(value, placeholder, extraCls) {
  return `<input class="rt-name-input${extraCls ? ' ' + extraCls : ''}" type="text" value="${esc(
    value || ''
  )}" placeholder="${esc(placeholder || '')}" spellcheck="false" autocomplete="off" data-tree-input>`;
}

/** 新建中的草稿行：出现在目标文件夹的末尾（根目录则在树底） */
function draftRowHTML(dir, depth) {
  const d = S.treeDraft;
  if (!d || (d.dir || '') !== (dir || '')) return '';
  const isDir = d.type === 'dir';
  return `<div class="rt-row rt-draft" data-type="draft" data-dir="${esc(dir || '')}" style="--d:${depth}">
    <span class="rt-icon">${isDir ? '▤' : '◉'}</span>
    ${treeNameInputHTML(d.value, isDir ? '新文件夹名称' : '新规则文件名', 'rt-draft-input')}
  </div>`;
}

/** 渲染后把光标放进正在编辑的输入框 */
function focusTreeEditor() {
  const box = $('#rulesTree');
  if (!box) return;
  const el = box.querySelector('[data-tree-input]');
  if (!el) return;
  el.focus();
  const v = el.value;
  const dot = v.lastIndexOf('.');
  if (dot > 0) el.setSelectionRange(0, dot); /* 文件名只选中主名，不选 .rule.json */
  else el.select();
}

function renderTreeNode(nodes, depth, q, parentPath) {
  return nodes
    .filter((n) => treeNodeMatches(n, q))
    .map((n) => {
      const renaming = S.treeRenaming && S.treeRenaming.path === n.path;
      const nameHTML = renaming
        ? treeNameInputHTML(S.treeRenaming.value, '', 'rt-rename-input')
        : `<span class="rt-name"><span class="rt-label">${esc(n.name)}</span></span>`;
      if (n.type === 'dir') {
        const open = q ? true : S.rulesTreeOpen.has(n.path);
        return `<div class="rt-node">
        <div class="rt-row rt-dir ${S.rulesDir === n.path ? 'active' : ''}${
          renaming ? ' renaming' : ''
        }" data-path="${esc(n.path)}" data-type="dir" data-name="${esc(n.name)}" title="${esc(
          n.path
        )}" tabindex="0" role="treeitem" aria-expanded="${open}" style="--d:${depth}" draggable="true">
          <span class="rt-caret" data-caret="${esc(n.path)}">${open ? '▾' : '▸'}</span>
          <span class="rt-icon">▤</span>
          ${nameHTML}
          <span class="rt-ops"><button type="button" data-op="menu" title="更多操作">⋯</button></span>
        </div>
        ${
          open
            ? `<div class="rt-kids">${renderTreeNode(n.children || [], depth + 1, q, n.path)}${draftRowHTML(
                n.path,
                depth + 1
              )}</div>`
            : ''
        }
      </div>`;
      }
      if (n.type === 'rule') {
        const active = S.rulesActivePath === n.path;
        return `<div class="rt-node">
        <div class="rt-row rt-rule ${active ? 'active' : ''}${
          renaming ? ' renaming' : ''
        }" data-path="${esc(n.path)}" data-type="rule" data-id="${esc(n.rule.id)}" data-name="${esc(
          n.name
        )}" title="${esc(n.path)}" tabindex="0" role="treeitem" aria-selected="${active}" style="--d:${depth}" draggable="true">
          <button type="button" class="rt-icon rt-toggle ${n.rule.enabled ? 'on' : 'off'}" data-rt-toggle="${esc(n.rule.id)}" title="${n.rule.enabled ? '已启用，点击停用' : '已停用，点击启用'}" aria-label="${n.rule.enabled ? '停用规则' : '启用规则'}">${n.rule.enabled ? '◉' : '○'}</button>
          ${
            renaming
              ? nameHTML
              : `<span class="rt-name"><span class="rt-label">${esc(n.name)}</span>${
                  n.rule.enabled ? '' : ' <i class="rt-offtag">停用</i>'
                }</span>`
          }
          <span class="rt-ops"><button type="button" data-op="menu" title="更多操作">⋯</button></span>
        </div>
        ${(n.children || [])
          .map(
            (b) => `<div class="rt-row rt-bodyfile" data-path="${esc(b.path)}" data-type="body" data-rule-id="${esc(n.rule.id)}" data-name="${esc(b.name)}" title="${esc(b.path)}" tabindex="0" role="treeitem" style="--d:${depth + 1}">
          <span class="rt-icon">≡</span><span class="rt-name">${esc(b.name)}</span>
        </div>`
          )
          .join('')}
      </div>`;
      }
      return '';
    })
    .join('');
}

/* 单击文件名要等一个双击间隔再「打开」，否则双击改名时第一次单击已经把规则标签打开了 */
let treeClickTimer = null;
const TREE_DBLCLICK_MS = 220;

function bindTreeEvents(box) {
  let dragFrom = null;

  box.ondragstart = (e) => {
    const row = e.target.closest('.rt-row');
    if (!row || row.dataset.type === 'body') return;
    dragFrom = row.dataset.path;
    e.dataTransfer.effectAllowed = 'move';
    try { e.dataTransfer.setData('text/plain', dragFrom); } catch (_) { /* ok */ }
  };

  box.ondragover = (e) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    box.querySelectorAll('.drop-hover').forEach((el) => el.classList.remove('drop-hover'));
    const dir = e.target.closest('.rt-dir');
    if (dir) dir.classList.add('drop-hover');
    else box.classList.add('drop-root'); /* 拖到空白处 = 移到根目录，高亮整棵树 */
  };
  box.ondragleave = (e) => {
    if (!box.contains(e.relatedTarget)) {
      box.querySelectorAll('.drop-hover').forEach((el) => el.classList.remove('drop-hover'));
      box.classList.remove('drop-root');
    }
  };
  box.ondrop = async (e) => {
    e.preventDefault();
    box.querySelectorAll('.drop-hover').forEach((el) => el.classList.remove('drop-hover'));
    box.classList.remove('drop-root');
    const dir = e.target.closest('.rt-dir');
    const toDir = dir ? dir.dataset.path : '';
    const from = dragFrom || e.dataTransfer.getData('text/plain');
    dragFrom = null;
    if (!from) return;
    try {
      const out = await api('/api/rules/move', { method: 'POST', body: { from, toDir } });
      if (S.rulesDir && out.path && !out.path.includes('/')) setRulesDir('');
      await loadRules();
      toast('已移动到 ' + (toDir || '根目录'));
    } catch (err) {
      toast('移动失败：' + err.message);
    }
  };

  box.onclick = async (e) => {
    if (e.target.closest('[data-tree-input]')) return; /* 输入框内的点击不触发选中 */
    const tog = e.target.closest('[data-rt-toggle]');
    if (tog) {
      e.stopPropagation();
      const id = tog.dataset.rtToggle;
      const rule = S.rules.find((r) => r.id === id);
      if (!rule) return;
      const next = !rule.enabled;
      try {
        await api('/api/rules/' + id, { method: 'PUT', body: { enabled: next } });
        const curTab = currentRuleTab();
        if (curTab && curTab.id === id) {
          curTab.data.enabled = next;
          const cb = $('#ruEnabled');
          if (cb) cb.checked = next;
        }
        await loadRules();
        toast(next ? `已启用「${rule.name || '未命名规则'}」` : `已停用「${rule.name || '未命名规则'}」`);
      } catch (err) {
        toast('操作失败: ' + err.message);
      }
      return;
    }
    const caret = e.target.closest('[data-caret]');
    if (caret) {
      const p = caret.getAttribute('data-caret');
      if (S.rulesTreeOpen.has(p)) S.rulesTreeOpen.delete(p);
      else S.rulesTreeOpen.add(p);
      localStorage.setItem('reqlite-rule-dirs', JSON.stringify([...S.rulesTreeOpen]));
      renderTree();
      return;
    }
    const op = e.target.closest('[data-op]');
    const row = e.target.closest('.rt-row');
    if (op && row) {
      e.stopPropagation();
      if (op.dataset.op === 'menu') {
        const r = op.getBoundingClientRect();
        openTreeRowMenu(row, r.left, r.bottom);
      } else await treeOp(op.dataset.op, row);
      return;
    }
    if (!row) return;
    /* 双击文件名 = 改名，所以单击文件名先挂起一个双击间隔；点图标/缩进/空白仍然即时打开 */
    if (e.target.closest('.rt-label') && isTreeFileRow(row)) {
      clearTimeout(treeClickTimer);
      treeClickTimer = setTimeout(() => {
        treeClickTimer = null;
        activateTreeRow(row);
      }, TREE_DBLCLICK_MS);
      return;
    }
    activateTreeRow(row);
  };

  /* 双击文件名就地改名（文件管理器里最基本的动作）；双击图标/缩进/空白则是打开 */
  box.ondblclick = (e) => {
    if (e.target.closest('[data-tree-input]') || e.target.closest('[data-caret]')) return;
    const row = e.target.closest('.rt-row');
    if (!row || !isTreeFileRow(row)) return;
    e.preventDefault();
    clearTimeout(treeClickTimer);
    treeClickTimer = null;
    if (e.target.closest('.rt-label')) startTreeRename(row.dataset.path, row.dataset.name);
    else activateTreeRow(row);
  };

  /* 行内输入：边打字边同步状态，回车提交 / Esc 取消 / 失焦提交 */
  box.oninput = (e) => {
    const el = e.target.closest('[data-tree-input]');
    if (!el) return;
    if (S.treeDraft) S.treeDraft.value = el.value;
    else if (S.treeRenaming) S.treeRenaming.value = el.value;
  };

  box.onfocusout = (e) => {
    const el = e.target.closest('[data-tree-input]');
    if (!el) return;
    if (S.treeCommitting) return;
    /* 焦点移到树内的另一个元素（比如刚提交后重新聚焦行）不算「离开」 */
    const next = e.relatedTarget;
    if (next && box.contains(next) && next.closest('[data-tree-input]')) return;
    commitTreeEditor();
  };

  box.oncontextmenu = (e) => {
    const row = e.target.closest('.rt-row');
    e.preventDefault();
    if (!row) {
      /* 空白处右键 = 根目录：新建 / 粘贴到根目录 */
      openTreeRootMenu(e.clientX, e.clientY);
      return;
    }
    openTreeRowMenu(row, e.clientX, e.clientY);
  };

  /* 键盘可达：↑↓ 移动、→← 展开折叠、Enter 打开、F2 重命名、Delete 删除，
   * 以及文件管理器那套 ⌘/Ctrl + C / X / V */
  box.onkeydown = (e) => {
    const input = e.target.closest('[data-tree-input]');
    if (input) {
      if (e.key === 'Enter') { e.preventDefault(); commitTreeEditor(); }
      else if (e.key === 'Escape') { e.preventDefault(); cancelTreeEditor(); }
      return;
    }
    const rows = [...box.querySelectorAll('.rt-row')].filter((r) => r.offsetParent !== null);
    const cur = e.target.closest('.rt-row');
    const i = cur ? rows.indexOf(cur) : -1;
    const mod = e.metaKey || e.ctrlKey;
    if (mod && cur) {
      const k = e.key.toLowerCase();
      if (k === 'c') { e.preventDefault(); treeOp('copy', cur); return; }
      if (k === 'x') { e.preventDefault(); treeOp('cut', cur); return; }
      if (k === 'v') { e.preventDefault(); treeOp('paste', cur); return; }
      if (k === 'd') { e.preventDefault(); treeOp('duplicate', cur); return; }
    }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const next = rows[Math.max(0, Math.min(rows.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1)))];
      if (next) next.focus();
      return;
    }
    if (!cur) return;
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      activateTreeRow(cur);
      return;
    }
    if (e.key === 'ArrowRight' && cur.dataset.type === 'dir') {
      e.preventDefault();
      if (!S.rulesTreeOpen.has(cur.dataset.path)) {
        S.rulesTreeOpen.add(cur.dataset.path);
        localStorage.setItem('reqlite-rule-dirs', JSON.stringify([...S.rulesTreeOpen]));
        renderTree();
        focusTreePath(cur.dataset.path);
      }
      return;
    }
    if (e.key === 'ArrowLeft' && cur.dataset.type === 'dir') {
      e.preventDefault();
      if (S.rulesTreeOpen.has(cur.dataset.path)) {
        S.rulesTreeOpen.delete(cur.dataset.path);
        localStorage.setItem('reqlite-rule-dirs', JSON.stringify([...S.rulesTreeOpen]));
        renderTree();
        focusTreePath(cur.dataset.path);
      } else {
        const parent = cur.dataset.path.split('/').slice(0, -1).join('/');
        if (parent) focusTreePath(parent);
      }
      return;
    }
    if (e.key === 'F2') { e.preventDefault(); treeOp('rename', cur); return; }
    if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); treeOp('del', cur); }
  };
}

function focusTreePath(p) {
  const box = $('#rulesTree');
  if (!box) return;
  const el = [...box.querySelectorAll('.rt-row')].find((r) => r.dataset.path === p);
  if (el) el.focus();
}

/* ------------------------------------------------- 行内命名（新建 / 改名） */

/** 规则的绝对路径：复制路径、贴到终端或编辑器里直接用 */
function treeAbsPath(rel) {
  const rootAbs = (S.rulesTreeData && S.rulesTreeData.rootAbs) || '';
  const p = String(rel || '');
  if (!p) return rootAbs;
  return rootAbs ? rootAbs + '/' + p : p;
}

function startTreeRename(path, name) {
  S.treeDraft = null;
  S.treeRenaming = { path, value: name || path.split('/').pop() };
  renderTree();
  focusTreeEditor();
}

/** 新建：dir = 落点文件夹，type = 'dir' 文件夹 / 'rule' 文件（规则文件） */
function startTreeDraft(dir, type) {
  S.treeRenaming = null;
  const d = dir || '';
  if (d && !S.rulesTreeOpen.has(d)) {
    S.rulesTreeOpen.add(d);
    localStorage.setItem('reqlite-rule-dirs', JSON.stringify([...S.rulesTreeOpen]));
  }
  S.treeDraft = { dir: d, type: type === 'dir' ? 'dir' : 'rule', value: '' };
  renderTree();
  focusTreeEditor();
}

function cancelTreeEditor() {
  if (!S.treeDraft && !S.treeRenaming) return;
  S.treeDraft = null;
  S.treeRenaming = null;
  renderTree();
}

/** 提交当前行内输入（新建或改名）；失焦、回车都走这里 */
async function commitTreeEditor() {
  if (S.treeCommitting) return;
  const draft = S.treeDraft;
  const ren = S.treeRenaming;
  if (!draft && !ren) return;
  /* 从 DOM 兜底取值：输入过程中可能没触发 input 事件（比如输入法直接上屏） */
  const box = $('#rulesTree');
  const el = box && box.querySelector('[data-tree-input]');
  const typed = (el ? el.value : (draft || ren).value || '').trim();

  S.treeCommitting = true;
  if (draft) {
    S.treeDraft = null;
  } else {
    S.treeRenaming = null;
  }
  try {
    if (draft) {
      if (!typed) { renderTree(); return; }
      if (draft.type === 'dir') {
        const out = await api('/api/rules/fs', {
          method: 'POST',
          body: { type: 'dir', dir: draft.dir, name: typed },
        });
        if (out && out.path) {
          S.rulesTreeOpen.add(out.path);
          localStorage.setItem('reqlite-rule-dirs', JSON.stringify([...S.rulesTreeOpen]));
        }
        await loadRules();
        toast('已新建文件夹 ' + typed);
      } else {
        const rule = await api('/api/rules/fs', {
          method: 'POST',
          body: { type: 'rule', dir: draft.dir, name: typed, urlMatch: '' },
        });
        setRulesDir(draft.dir);
        await loadRules();
        toast('已新建规则文件 ' + typed + '.rule.json');
        if (rule && rule.id) {
          const fresh = S.rules.find((r) => r.id === rule.id);
          if (fresh) {
            S.rulesActivePath = fresh.file;
            openRuleFromTree(fresh);
          }
        }
      }
      return;
    }

    const cur = ren.path.split('/').pop();
    if (!typed || typed === cur) { renderTree(); return; }
    const out = await api('/api/rules/move', {
      method: 'POST',
      body: { from: ren.path, newName: typed },
    });
    /* 旧路径下的选中目录与展开态必须一起迁移，否则面包屑指向已不存在的目录 */
    if (S.rulesDir === ren.path || S.rulesDir.startsWith(ren.path + '/')) {
      setRulesDir((out.path || ren.path) + S.rulesDir.slice(ren.path.length));
    }
    const nextOpen = new Set();
    S.rulesTreeOpen.forEach((d) =>
      nextOpen.add(
        d === ren.path || d.startsWith(ren.path + '/')
          ? (out.path || ren.path) + d.slice(ren.path.length)
          : d
      )
    );
    S.rulesTreeOpen = nextOpen;
    localStorage.setItem('reqlite-rule-dirs', JSON.stringify([...nextOpen]));
    if (S.rulesActivePath === ren.path) S.rulesActivePath = out.path || S.rulesActivePath;
    await loadRules();
    toast('已重命名为 ' + typed);
  } catch (err) {
    toast('操作失败：' + err.message);
    renderTree();
  } finally {
    S.treeCommitting = false;
  }
}

/** 树行的就近菜单：⋯ 按钮与右键共用，替代原来只在 hover 出现的 ＋/✎/✕ */
function openTreeRowMenu(row, x, y) {
  const p = row.dataset.path;
  const type = row.dataset.type;
  const name = row.dataset.name || p.split('/').pop();
  const items = [];
  if (type === 'dir') {
    items.push(['new-file', '＋ 新建文件']);
    items.push(['new-dir', '＋ 新建文件夹']);
    items.push(['open', '筛选到此文件夹']);
  } else if (type === 'rule') {
    items.push(['open', '编辑这条规则']);
    items.push(['open-body', '编辑响应体']);
  } else {
    items.push(['open', '编辑响应体']);
  }
  items.push(['sep', '']);
  items.push(['copy', '复制']);
  items.push(['cut', '剪切']);
  /* 粘贴落点：文件夹 = 自己；文件 = 所在文件夹 */
  items.push(['paste', '粘贴到此处']);
  if (type === 'rule' || type === 'dir') items.push(['duplicate', '创建副本']);
  items.push(['sep', '']);
  if (type === 'rule' || type === 'dir') items.push(['rename', '重命名']);
  items.push(['copy-path', '复制路径']);
  items.push(['reveal', revealLabel()]);
  if (type === 'rule' || type === 'dir') {
    items.push(['sep', '']);
    items.push(['del', '删除']);
  }
  showCtxMenu(
    x,
    y,
    `<div class="ctx-title">${esc(name)}</div>` +
      items
        .map(([op, label]) =>
          op === 'sep'
            ? '<div class="ctx-sep"></div>'
            : `<button class="ctx-item" data-rt="${op}" data-rt-path="${esc(p)}" data-rt-type="${type}" data-rt-rule-id="${esc(
                row.dataset.ruleId || row.dataset.id || ''
              )}">${esc(label)}</button>`
        )
        .join('')
  );
}

/** 树空白处（根目录）的就近菜单 */
function openTreeRootMenu(x, y) {
  const items = [
    ['new-file', '＋ 新建文件'],
    ['new-dir', '＋ 新建文件夹'],
    ['sep', ''],
    ['paste', '粘贴到此处'],
    ['sep', ''],
    ['reveal', revealLabel()],
  ];
  showCtxMenu(
    x,
    y,
    '<div class="ctx-title">rules 根目录</div>' +
      items
        .map(([op, label]) =>
          op === 'sep'
            ? '<div class="ctx-sep"></div>'
            : `<button class="ctx-item" data-rt="${op}" data-rt-path="" data-rt-type="root" data-rt-rule-id="">${esc(
                label
              )}</button>`
        )
        .join('')
  );
}

/** 文件管理器名字按平台走：macOS 访达 / Windows 资源管理器 / 其它叫文件管理器 */
function treePlatform() {
  return (S.status && S.status.platform) || '';
}

function revealLabel() {
  const plat = treePlatform();
  if (plat === 'darwin') return '在「访达」中显示';
  if (plat === 'win32') return '在「资源管理器」中显示';
  if (plat === 'linux') return '在文件管理器中显示';
  return '在文件管理器中打开所在位置';
}

function revealDoneText() {
  const plat = treePlatform();
  if (plat === 'darwin') return '已在访达中显示';
  if (plat === 'win32') return '已在资源管理器中定位';
  if (plat === 'linux') return '已在文件管理器中打开所在位置';
  return '已打开所在位置';
}

/** 可改名的树行（文件夹与规则文件）；响应体行和草稿行不参与双击改名 */
function isTreeFileRow(row) {
  const t = row.dataset.type;
  return t === 'dir' || t === 'rule';
}

function activateTreeRow(row) {
  if (row.dataset.type === 'dir') {
    setRulesDir(row.dataset.path);
    /* 单击文件夹顺手展开：不给反馈会让人以为「点不动」 */
    if (!S.rulesTreeOpen.has(S.rulesDir)) {
      S.rulesTreeOpen.add(S.rulesDir);
      localStorage.setItem('reqlite-rule-dirs', JSON.stringify([...S.rulesTreeOpen]));
    }
    renderRules();
    renderTree();
  } else if (row.dataset.type === 'rule') {
    const rule = S.rules.find((r) => r.id === row.dataset.id);
    if (rule) {
      S.rulesActivePath = row.dataset.path;
      openRuleFromTree(rule);
    }
  } else if (row.dataset.type === 'body') {
    const rule = S.rules.find((r) => r.id === row.dataset.ruleId);
    if (rule) {
      openRuleFromTree(rule, 'body');
      toast('正在编辑响应体（保存后写入 ' + row.dataset.path + '）');
    }
  }
}

/* ------------------------------------------- VSCode 式多标签编辑区 */

function currentRuleTab() {
  return S.ruleTabs.find((t) => t.key === S.activeRuleTab) || null;
}

function ruleTabKey(rule) {
  return rule && rule.id ? 'r:' + rule.id : 'n:' + (++S.ruleTabSeq);
}

/** 打开（或激活）一条规则的标签页：工作区始终留在背景，不再弹第二个窗 */
function openRuleTab(rule, opts) {
  const o = opts || {};
  const r = rule || {};
  const key = ruleTabKey(r);
  let tab = S.ruleTabs.find((t) => t.key === key);
  const existed = !!tab;
  if (!tab) {
    tab = {
      key,
      id: r.id || null,
      data: r,
      name: r.name || '未命名规则',
      dir: r.dir || S.rulesDir || '',
      pane: o.pane || 'match',
      dirty: false,
      fromWorkspace: !!o.fromWorkspace,
    };
    S.ruleTabs.push(tab);
  }
  // 编辑器嵌在工作区里：工作区必须可见。不走 openModal 以免抢焦点。
  if ($('#modalRules').hidden) $('#modalRules').hidden = false;
  if (existed && S.activeRuleTab === key) {
    if (o.pane) { tab.pane = o.pane; switchRuleTab(o.pane); }
    updateWorkspaceChrome();
    return tab;
  }
  if (o.pane) tab.pane = o.pane;
  activateRuleTab(key);
  return tab;
}

/** 切换标签前把当前表单存回内存，未保存的内容不会丢 */
function snapshotActiveTab() {
  const tab = currentRuleTab();
  if (!tab || S.loadingRuleTab || $('#modalRule').hidden) return;
  try {
    tab.data = { ...collectRule(), id: tab.id, dir: tab.dir };
    tab.name = tab.data.name || '未命名规则';
    const on = $('#ruTabs .on');
    tab.pane = on ? on.dataset.rutab : 'match';
  } catch (_) { /* 表单还没挂载好就先不快照 */ }
}

function activateRuleTab(key) {
  if (S.activeRuleTab && S.activeRuleTab !== key && !$('#modalRule').hidden) snapshotActiveTab();
  const tab = S.ruleTabs.find((t) => t.key === key);
  if (!tab) { showRuleWelcome(); return; }
  S.activeRuleTab = key;
  S.loadingRuleTab = true;
  openRuleForm(tab.data, tab.fromWorkspace, { pane: tab.pane });
  // tab.dirty 必须保留：切回来的是「快照里的未保存内容」，不能假装已保存
  renderRuleTabs();
  updateWorkspaceChrome();
}

function markActiveTabDirty() {
  if (S.loadingRuleTab) return;
  const tab = currentRuleTab();
  if (!tab || tab.dirty) return;
  tab.dirty = true;
  renderRuleTabs();
  updateWorkspaceChrome();
}

function renderRuleTabs() {
  const box = $('#ruleTabs');
  if (!box) return;
  box.innerHTML =
    S.ruleTabs
      .map(
        (t) => `<button type="button" class="ws-tab ${t.key === S.activeRuleTab ? 'active' : ''}" data-rt-key="${esc(t.key)}" role="tab" title="${esc(t.name)}.rule.json">
      <span class="fico">◈</span><span class="fname">${esc(t.name)}</span>
      ${t.dirty ? '<span class="dirty" title="未保存"></span>' : ''}
      <span class="x" data-rt-close="${esc(t.key)}" title="关闭标签">✕</span>
    </button>`
      )
      .join('') +
    '<button type="button" class="ws-tab-add" data-rt-add title="新建规则标签">＋</button><span class="fill"></span>';
  const open = $('#wsOpenEditors');
  const list = $('#wsOpenList');
  if (open && list) {
    open.hidden = !S.ruleTabs.length;
    $('#wsOpenCount').textContent = S.ruleTabs.length;
    list.innerHTML = S.ruleTabs
      .map(
        (t) => `<div class="ws-open-item ${t.key === S.activeRuleTab ? 'active' : ''}" data-rt-key="${esc(t.key)}" title="${esc(t.name)}.rule.json">
      <span style="color:var(--mock)">◈</span>
      <span class="oname">${esc(t.name)}.rule.json</span>
      ${t.dirty ? '<span class="dot" title="未保存"></span>' : ''}
      <button type="button" class="x" data-rt-close="${esc(t.key)}" title="关闭标签">✕</button>
    </div>`
      )
      .join('');
  }
}

function showRuleWelcome() {
  S.activeRuleTab = null;
  $('#modalRule').hidden = true;
  const w = $('#ruleWelcome');
  if (w) w.hidden = false;
  renderRuleTabs();
  updateWorkspaceChrome();
}

function closeRuleTab(key, opts) {
  const o = opts || {};
  const idx = S.ruleTabs.findIndex((t) => t.key === key);
  if (idx < 0) return;
  const tab = S.ruleTabs[idx];
  if (tab.dirty && !o.force && !confirm(netTr('还没保存，确定关闭标签？'))) return;
  S.ruleTabs.splice(idx, 1);
  if (S.activeRuleTab === key) {
    S.activeRuleTab = null;
    const next = S.ruleTabs[Math.min(idx, S.ruleTabs.length - 1)];
    if (next) activateRuleTab(next.key);
    else showRuleWelcome();
  } else {
    renderRuleTabs();
  }
  updateWorkspaceChrome();
}

async function closeActiveRuleTab(opts) {
  if (S.activeRuleTab) closeRuleTab(S.activeRuleTab, opts);
  else showRuleWelcome();
  await loadRules();
}

/** 关闭整个编辑器视图（保留名字供旧路径 / 命令面板使用） */
async function closeRuleEditor() {
  S.ruleTabs = [];
  S.activeRuleTab = null;
  S.ruleFromTree = false;
  showRuleWelcome();
  await loadRules();
}

function updateWorkspaceChrome() {
  const tab = currentRuleTab();
  const file = tab ? tab.name + '.rule.json' : '';
  const set = (id, text) => { const el = $(id); if (el) el.textContent = text; };
  set('#wsCurrentFile', file);
  const isEn = !!(window.ReqLiteI18N && window.ReqLiteI18N.isEn());
  const tabUnit = isEn ? (S.ruleTabs.length === 1 ? 'tab' : 'tabs') : '个标签';
  set('#wsStatusTabs', S.ruleTabs.length + ' ' + tabUnit);
  set('#wsStatusDir', S.rulesDir ? '📁 ' + S.rulesDir : netTr('全部规则'));
  set('#wsStatusSave', tab && tab.dirty ? netTr('● 未保存') : netTr('手动保存'));
  set('#wsSideCount', S.rules.length + ' ' + netTr('条规则'));
  const crumbs = $('#ruleBreadcrumb');
  if (crumbs) {
    const parts = [netTr('规则')].concat(tab && tab.dir ? tab.dir.split('/') : [], file ? [file] : []);
    crumbs.innerHTML = parts
      .map((p, i) => (i ? '<span class="sep">›</span>' : '') + (i === parts.length - 1 ? `<b>${esc(p)}</b>` : `<span>${esc(p)}</span>`))
      .join('');
  }
  const w = $('#ruleWelcome');
  if (w) w.hidden = !!tab;
  if (!tab) $('#modalRule').hidden = true;
}

/** 打开规则工作区 */
async function openRuleWorkspace() {
  await loadRules();
  openModal('#modalRules');
  updateWorkspaceChrome();
}

/** 从规则工作区打开：直接在右侧开标签，工作区（树 / 目录 / 搜索）原样留在背景 */
function openRuleFromTree(rule, tab) {
  return openRuleTab(rule || {}, { fromWorkspace: true, pane: tab });
}

function newRuleInDir(dir) {
  setRulesDir(dir || '');
  if (dir && !S.rulesTreeOpen.has(dir)) {
    S.rulesTreeOpen.add(dir);
    localStorage.setItem('reqlite-rule-dirs', JSON.stringify([...S.rulesTreeOpen]));
  }
  openRuleFromTree(null);
}

/** 新建文件夹：行内输入名字（桌面端没有 window.prompt，不能再用弹窗） */
async function newDirIn(dir) {
  startTreeDraft(dir || '', 'dir');
}

/** 新建文件（规则文件，落盘为 *.rule.json）：行内输入名字 */
async function newFileIn(dir) {
  startTreeDraft(dir || '', 'rule');
}

async function treeOp(op, row) {
  const p = row.dataset.path;
  const type = row.dataset.type;
  /* 新建/粘贴的落点：文件夹就是自己，其它取所在文件夹 */
  const targetDir = type === 'dir' ? p : p.split('/').slice(0, -1).join('/');
  const name = row.dataset.name || p.split('/').pop();
  try {
    if (op === 'new-rule') {
      newRuleInDir(targetDir);
    } else if (op === 'new-file') {
      newFileIn(targetDir);
    } else if (op === 'new-dir') {
      await newDirIn(targetDir);
    } else if (op === 'open') {
      activateTreeRow(row);
    } else if (op === 'open-body') {
      const rule = S.rules.find((r) => r.id === (row.dataset.ruleId || row.dataset.id));
      if (rule) openRuleFromTree(rule, 'body');
    } else if (op === 'copy' || op === 'cut') {
      S.rulesClip = { mode: op, path: p };
      toast((op === 'copy' ? '已复制 ' : '已剪切 ') + name);
    } else if (op === 'duplicate') {
      /* 副本落在同级：文件 = 它所在的文件夹，文件夹 = 它的父目录（不能复制进自己） */
      const parentDir = p.split('/').slice(0, -1).join('/');
      await pasteTreeItem(p, type === 'dir' ? parentDir : targetDir, 'copy');
    } else if (op === 'paste') {
      if (!S.rulesClip) return toast('剪贴板是空的：先复制或剪切一个文件 / 文件夹');
      /* 剪切粘贴到原位置等于什么都没做，别白跑一趟 */
      if (S.rulesClip.mode === 'cut' && (S.rulesClip.path || '').split('/').slice(0, -1).join('/') === targetDir) {
        return toast('已经在「' + (targetDir || '根目录') + '」里了');
      }
      await pasteTreeItem(S.rulesClip.path, targetDir, S.rulesClip.mode);
    } else if (op === 'copy-path') {
      await copyText(treeAbsPath(p), '已复制路径：' + treeAbsPath(p));
    } else if (op === 'reveal') {
      await api('/api/rules/reveal', { method: 'POST', body: { path: p } });
      toast(revealDoneText());
    } else if (op === 'rename') {
      startTreeRename(p, name);
    } else if (op === 'del') {
      const kids = type === 'dir' ? '文件夹里的全部规则' : '这条规则';
      if (!confirm(`确定删除「${p}」？\n将删除${kids}，不可恢复。`)) return;
      await api('/api/rules/file?path=' + encodeURIComponent(p), { method: 'DELETE' });
      if (S.rulesDir && (S.rulesDir === p || S.rulesDir.startsWith(p + '/'))) setRulesDir('');
      await loadRules();
      toast('已删除');
    }
  } catch (err) {
    toast('操作失败：' + err.message);
  }
}

/** 把树里的某个文件/文件夹放到 targetDir 里：copy = 复制一份，cut = 移动 */
async function pasteTreeItem(from, targetDir, mode) {
  const name = from.split('/').pop();
  if (mode === 'cut') {
    await api('/api/rules/move', { method: 'POST', body: { from, toDir: targetDir } });
    await loadRules();
    toast('已移动到 ' + (targetDir || '根目录'));
    return;
  }
  const out = await api('/api/rules/copy', { method: 'POST', body: { from, toDir: targetDir } });
  await loadRules();
  const base = (out && out.path ? out.path.split('/').pop() : name);
  toast('已粘贴 ' + base);
  if (out && out.path) {
    S.rulesActivePath = out.type === 'rule' ? out.path : S.rulesActivePath;
    focusTreePath(out.path);
  }
}

/* -------------------------------------------------- 本机系统代理接管 */

/**
 * 读本机代理状态。
 * silent=true 用于后台轮询：走 ?fast=1（服务端缓存 1.5s、跳过强制证书检查），
 * 只有「接管状态 / 网络服务 / 证书信任」真的变了才重绘，避免每 15 秒抖一下。
 */
async function loadLocalProxy({ silent = false, force = false } = {}) {
  const prev = S.localProxy || {};
  try {
    S.localProxy = await api('/api/system-proxy' + (silent && !force ? '?fast=1' : ''));
  } catch (err) {
    S.localProxy = {
      supported: false,
      ours: false,
      error: err.message,
      services: [],
      commands: { on: '', off: '' },
    };
  }
  const cur = S.localProxy || {};
  const changed =
    prev.ours !== cur.ours ||
    prev.on !== cur.on ||
    prev.supported !== cur.supported ||
    (prev.service || '') !== (cur.service || '') ||
    ((prev.caTrust || {}).trusted !== (cur.caTrust || {}).trusted) ||
    prev.safeMode !== cur.safeMode;
  if (!silent || changed) {
    renderLocalProxy();
    renderDock();
  }
}

function renderLocalProxy() {
  const st = S.localProxy || {};
  const chip = $('#localChip');
  if (!chip) return;
  chip.hidden = !st.supported;
  chip.textContent = st.ours ? (st.safeMode ? '本机已接管 · 安全模式' : '本机已接管') : '本机未接管';
  chip.className = 'lp-chip ' + (st.ours ? 'on' : 'off');

  const badge = $('#lpBadge');
  badge.textContent = st.error ? '不可用' : st.ours ? '已接管' : st.on ? '被其它代理占用' : '未开启';
  badge.className = 'lp-badge ' + (st.ours ? 'on' : st.error || st.on ? 'off' : '');

  const trust = st.caTrust || (S.status && S.status.caTrust) || null;
  const trustBadge = $('#lpTrustBadge');
  if (trustBadge) {
    trustBadge.hidden = !trust || !trust.supported;
    trustBadge.textContent =
      !trust || !trust.supported ? '' : trust.trusted ? '根证书已信任' : '根证书未信任';
    trustBadge.className = 'lp-badge trust ' + (trust && trust.trusted ? 'on' : 'off');
  }
  const warn = $('#lpCaWarn');
  if (warn) {
    const show = Boolean(trust && trust.supported && trust.trusted === false);
    warn.hidden = !show;
    if (show) {
      $('#lpCaReason').textContent =
        trust.reason + (trust.verifyOutput ? `（${trust.verifyOutput}）` : '');
      $('#lpCaCmd').textContent = (trust.commands && trust.commands.user) || '—';
    }
  }

  $('#lpState').textContent = st.error
    ? st.error
    : [
        `网络服务  : ${st.service || '—'}`,
        `Web 代理  : ${st.web ? (st.web.enabled ? `${st.web.host}:${st.web.port}` : '关') : '—'}`,
        `安全 Web  : ${st.secure ? (st.secure.enabled ? `${st.secure.host}:${st.secure.port}` : '关') : '—'}`,
        `绕过域名  : ${(st.bypass || []).join(', ') || '（无）'}`,
        `根证书    : ${trust ? (trust.trusted ? '已信任，HTTPS 正常解密' : trust.reason) : '—'}`,
        `解密模式  : ${st.safeMode ? '安全模式（本机 HTTPS 透传）' : '正常'}`,
      ].join('\n');

  const stateSummary = $('#lpStateSummary');
  if (stateSummary) {
    // 写整句而不是模板拼接：i18n 字典按整句精确匹配，切英文时才不会半翻译
    const summaryText = st.ours
      ? (trust && trust.trusted === false ? '已接管 · 根证书未信任' : '已接管 · 正常')
      : (trust && trust.trusted === false ? '未接管 · 根证书未信任' : '未接管 · 正常');
    stateSummary.textContent = st.error ? st.error : summaryText;
  }

  const sel = $('#lpService');
  sel.innerHTML = (st.services || []).map((s) => `<option value="${esc(s)}">${esc(s)}</option>`).join('');
  if (st.service) sel.value = st.service;

  const btn = $('#lpToggle');
  btn.textContent = st.ours ? '释放本机代理' : '接管本机';
  btn.disabled = !st.supported;
  $('#lpCmdOn').textContent = (st.commands && st.commands.on) || '—';
  $('#lpCmdOff').textContent = (st.commands && st.commands.off) || '—';
}

async function toggleLocalProxy() {
  const btn = $('#lpToggle');
  const enable = !(S.localProxy && S.localProxy.ours);
  const service = $('#lpService').value;
  btn.disabled = true;
  btn.textContent = '处理中…';
  try {
    const r = await api('/api/system-proxy', { method: 'POST', body: { enabled: enable, service } });
    if (!r.ok) throw new Error(r.error || '操作失败');
    await loadLocalProxy();
    if (!enable) toast('已释放本机系统代理，原始配置已恢复');
    else if (r.safeMode)
      toast('已接管本机；根证书未信任，本机 HTTPS 已自动透传（不会报证书错误，但看不到明文），见设置里的信任命令');
    else toast('已接管本机系统代理，刷新一下浏览器页面就能看到请求了');
  } catch (err) {
    toast('操作失败: ' + err.message + '（可复制下面的命令到终端手动执行）');
    await loadLocalProxy();
  } finally {
    btn.disabled = !(S.localProxy && S.localProxy.supported);
  }
}

/* ------------------------------------- 控制坞（系统代理 / Mock / 弱网 / 抓包） */

function dockLanAddr() {
  return addrFull(currentAddr());
}

/** 控制坞只读 S 里已有的状态重绘，不自己发请求；数据变化点各自负责调用 */
function renderDock() {
  const st = S.status || {};
  const lp = S.localProxy || {};
  const ours = Boolean(lp.ours);
  const safeMode = ours && Boolean(lp.safeMode);
  const dot = $('#dockProxyDot');
  if (dot) dot.className = 'dock-dot' + (safeMode ? ' warn' : ours ? ' on' : '');
  const txt = $('#dockProxyText');
  if (txt) {
    txt.textContent = ours
      ? (safeMode ? `已接管 ${dockLanAddr()} · HTTPS 透传` : `已接管 ${dockLanAddr()}`)
      : '未接管本机代理';
  }
  $('#dockProxy').title = ours
    ? '点击释放本机系统代理'
    : '点击接管本机系统代理';

  // Mock 总开关：徽章 = 已启用规则数；顶栏「规则」按钮同步反映暂停态（收起控制坞时也看得见）
  const mockOn = S.mockEnabled !== false;
  const mockEnabledRules = (S.rules || []).filter((r) => r.enabled !== false).length;
  $('#dockMock').classList.toggle('on', mockOn);
  const btnRules = $('#btnRules');
  if (btnRules) {
    btnRules.classList.toggle('mock-off', !mockOn);
    btnRules.title = mockOn ? '打开 Mock 规则工作区' : 'Mock 总开关已暂停（可在规则弹窗或底栏重新开启）';
  }
  const wsMockSw = $('#wsMockEnabled');
  if (wsMockSw) wsMockSw.checked = mockOn;
  const mb = $('#dockMockCount');
  mb.hidden = !mockOn || mockEnabledRules === 0;
  mb.textContent = String(mockEnabledRules);

  // 弱网模拟：徽章 = 生效规则数（关闭时归零，与顶栏 netCount 口径一致）
  const sim = currentNetSim();
  const netN = sim.enabled ? sim.rules.filter((r) => r.match).length : 0;
  $('#dockNet').classList.toggle('on', sim.enabled && netN > 0);
  // 一键全局模式：两个按钮各自只在自己那个模式生效时点亮，避免「点了断网却亮弱网」
  const globalRule = sim.enabled ? sim.rules.find((r) => r.match === '*') : null;
  $('#dockNet').classList.toggle('weak-on', !!globalRule && globalRule.mode === 'weak');
  const off = $('#dockOffline');
  if (off) off.classList.toggle('on', !!globalRule && globalRule.mode === 'offline');
  const nb = $('#dockNetCount');
  nb.hidden = netN === 0;
  nb.textContent = String(netN);

  // 抓包暂停 / 继续
  const paused = st.capture === false;
  $('#dockPause').classList.toggle('paused', paused);
  $('#dockPauseText').textContent = paused ? '继续' : '暂停';
  if (typeof syncRailBadges === 'function') syncRailBadges();
}

function bindDock() {
  $('#dockProxy').addEventListener('click', (e) => {
    if (e.target.closest('#dockProxyEdit')) return;
    toggleLocalProxy();
  });
  $('#dockProxyEdit').addEventListener('click', (e) => {
    e.stopPropagation();
    openConnect(1);
  });
  $('#dockMock').addEventListener('click', async () => {
    const next = !(S.mockEnabled !== false);
    try {
      const cfg = await api('/api/config', { method: 'PUT', body: { mockEnabled: next } });
      S.mockEnabled = cfg.mockEnabled !== false;
      renderDock();
      toast(S.mockEnabled ? 'Mock 已开启' : 'Mock 已关闭：所有规则临时旁路，规则内容不受影响');
    } catch (err) {
      toast('操作失败: ' + err.message);
    }
  });
  // 右键（或触控板双指点击）直达设置面板
  $('#dockMock').addEventListener('contextmenu', (e) => {
    e.preventDefault();
    $('#btnRules').click();
  });
  $('#dockNet').addEventListener('click', () => toggleDockSim('weak'));
  $('#dockOffline').addEventListener('click', () => toggleDockSim('offline'));
  for (const id of ['#dockNet', '#dockOffline']) {
    $(id).addEventListener('contextmenu', (e) => {
      e.preventDefault();
      openNetwork();
    });
  }
  $('#dockPause').addEventListener('click', () => $('#capture').click());
  // 控制坞里的「清空」和顶栏重复，已去掉（顶栏 #btnClear 保留）
}

/* ------------------------------------- 根证书档案 / 一键信任 / .p12 备份
 * 状态自己检测、安装自己执行、档案固定不随覆盖安装重建。 */

function fmtCaFingerprint(fp) {
  const s = String(fp || '').replace(/[^0-9A-Fa-f]/g, '');
  return s ? (s.match(/.{1,4}/g) || []).join(' ').toUpperCase() : '—';
}

function renderCaStatus(arc, trust) {
  const shield = $('#caShield');
  if (!shield) return;
  const t = trust || {};
  const supported = t.supported !== false;
  const state = !supported ? 'unknown' : t.trusted === true ? 'on' : 'off';
  shield.className = 'ca-shield ' + state;
  shield.textContent = state === 'on'
    ? '● 根证书已信任'
    : state === 'unknown' ? '● 无法自动检测' : '● 根证书未信任';
  $('#caShieldHint').textContent = state === 'on'
    ? '本机已信任，覆盖安装不会换证书'
    : state === 'unknown' ? '当前平台请用下面的手动命令'
      : '点「一键安装并信任」，或展开下面的手动命令';
  $('#caFingerprint').textContent = fmtCaFingerprint((arc && arc.fingerprint) || t.sha1);
  $('#caArchivePath').textContent = (arc && arc.archivePath) || t.caPath || '—';
  const src = arc && arc.source;
  $('#caSource').textContent = src === 'generated'
    ? '首次生成'
    : src === 'migrated' ? '从旧目录迁移'
      : src === 'archive' || src === 'files' ? '复用已有档案' : '—';
  const stale = ((arc && arc.keychain && arc.keychain.stale) || []).length;
  const staleTip = $('#caStaleTip');
  if (staleTip) {
    staleTip.hidden = !(stale > 0);
    staleTip.textContent = stale > 0
      ? `钥匙串里还有 ${stale} 张旧根证书，本机当前用的是上面这份档案。`
      : '';
  }
  const install = $('#btnCaInstall');
  if (install) install.disabled = state === 'on';
}

/** 证书状态卡加载：archive 与 ca-trust 任何一侧失败都不能把卡片卡在「检查中」。
 *  覆盖安装后的首次打开，主进程可能被钥匙串 / 网络探测子进程阻塞较久，
 *  请求失败或超时（15s）都会自动重试，最终失败时给出明确提示而不是永远转圈。 */
let caStatusRetryTimer = null;
async function loadCaStatus(attempt = 0) {
  clearTimeout(caStatusRetryTimer);
  const opt = { signal: AbortSignal.timeout(15000) };
  const [arcR, trustR] = await Promise.allSettled([
    api('/api/ca/archive', opt),
    api('/api/ca-trust', opt),
  ]);
  const arc = arcR.status === 'fulfilled' ? arcR.value : null;
  const trust = trustR.status === 'fulfilled' ? trustR.value : null;
  // 任何一侧成功就先渲染 —— 缺的一侧由重试补齐
  if (arc || trust) renderCaStatus(arc, trust);
  if (arc && trust) return { arc, trust };
  if (attempt < 3) {
    caStatusRetryTimer = setTimeout(() => { loadCaStatus(attempt + 1); }, [1500, 3000, 6000][attempt]);
    return { arc, trust, pending: true };
  }
  const shield = $('#caShield');
  if (shield && !arc && !trust) {
    shield.className = 'ca-shield off';
    shield.textContent = '● 自动检测失败';
  }
  const hint = $('#caShieldHint');
  if (hint && (!arc || !trust)) hint.textContent = '自动检测失败，点「重新检测」重试；仍不行请重启 iReq';
  return { arc, trust };
}

/** 一键安装：服务端真的执行 add-trusted-cert，再 verify-cert 回读；失败降级到手动命令 */
async function installCaTrust() {
  const btns = [$('#btnCaInstall'), $('#lpInstallTrust')].filter(Boolean);
  btns.forEach((b) => { b.disabled = true; b.textContent = '安装中…'; });
  try {
    const t = await api('/api/ca-trust', { method: 'POST', body: { action: 'install' } });
    S.localProxy = { ...(S.localProxy || {}), caTrust: t, safeMode: t.safeMode };
    S.status = { ...(S.status || {}), caTrust: t, safeMode: t.safeMode };
    renderLocalProxy();
    if (t.trusted) toast('根证书已信任，HTTPS 解密已恢复，刷新页面即可看到内容');
    else toast('自动安装未完成：' + ((t.install && t.install.error) || t.reason || '请展开手动命令执行'));
  } catch (err) {
    toast('安装失败: ' + err.message);
  } finally {
    btns.forEach((b) => { b.textContent = '一键安装并信任'; b.disabled = false; });
    await loadCaStatus();
  }
}

async function exportCaP12() {
  try {
    const r = await fetch('/api/ca/p12');
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const password = r.headers.get('x-ireq-p12-password') || '';
    const blob = await r.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'ireq-root-ca.p12';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
    toast('已导出 .p12，导入密码：' + password);
  } catch (err) {
    toast('导出失败: ' + err.message);
  }
}

function bytesToBase64(bytes) {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  }
  return btoa(bin);
}

async function importCaP12(file) {
  if (!file) return;
  const btn = $('#btnCaImportP12');
  if (btn) { btn.disabled = true; btn.textContent = '导入中…'; }
  try {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const r = await api('/api/ca/import', {
      method: 'POST',
      body: { p12: bytesToBase64(bytes), password: ($('#caP12Password') || {}).value || '' },
    });
    S.localProxy = { ...(S.localProxy || {}), caTrust: r, safeMode: r.safeMode };
    S.status = { ...(S.status || {}), caTrust: r, safeMode: r.safeMode };
    renderLocalProxy();
    toast(r.trusted ? '已导入 .p12，根证书已恢复' : '已导入 .p12，请点「一键安装并信任」');
  } catch (err) {
    toast('导入失败: ' + err.message);
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = '导入 .p12'; }
    await loadCaStatus();
  }
}

async function copyTrustCmd() {
  const t = (S.localProxy && S.localProxy.caTrust) || (S.status && S.status.caTrust) || null;
  const text = t && t.commands && t.commands.user;
  if (!text) return toast('当前平台没有可用的自动命令');
  try {
    await navigator.clipboard.writeText(text);
    toast('已复制：粘贴到终端执行，再回来点「重新检测」');
  } catch (_) {
    toast('复制失败，请手动选中上面的命令');
  }
}

async function recheckTrust() {
  const btn = $('#lpRecheckTrust');
  if (btn) {
    btn.disabled = true;
    btn.textContent = '检测中…';
  }
  try {
    const t = await api('/api/ca-trust', { method: 'POST', body: { action: 'check' } });
    S.localProxy = { ...(S.localProxy || {}), caTrust: t, safeMode: t.safeMode };
    S.status = { ...(S.status || {}), caTrust: t, safeMode: t.safeMode };
    renderLocalProxy();
    await loadCaStatus();
    toast(
      t.trusted
        ? '根证书已信任，HTTPS 解密已恢复，刷新页面即可看到内容'
        : '仍未检测到信任：' + t.reason
    );
  } catch (err) {
    toast('检测失败: ' + err.message);
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.textContent = '重新检测';
    }
  }
}

async function copyLocalCmd(which) {
  const text = ((S.localProxy || {}).commands || {})[which] || '';
  try {
    await navigator.clipboard.writeText(text);
    toast('命令已复制，粘贴到终端执行');
  } catch (_) {
    toast('复制失败，请手动选中下面的命令');
  }
}

/* ---------------------------------------------------------------- 设置 */

/* 设置统一自动保存：输入停顿 400ms 即落库，关窗/点「完成」时兜底 flush。
 * 语言、主题、字号、自动更新本来就是即时生效的，这样整页语义才一致。 */
var settingsDirty = false;
var settingsSaveTimer = null;

function settingsPayload() {
  const mitmMode = document.querySelector('#msAll')?.checked ? 'all' : 'list';
  const scopeMode = document.querySelector('#stScopeList')?.checked ? 'list' : 'all';
  return {
    mitmScope: {
      mode: mitmMode,
      domains: ($('#msDomains').value || '').split('\n').map((x) => x.trim()).filter(Boolean),
      apps: ($('#msApps').value || '').split('\n').map((x) => x.trim()).filter(Boolean),
    },
    captureScope: {
      mode: scopeMode,
      domains: ($('#stScopeDomains').value || '')
        .split('\n')
        .map((x) => x.trim())
        .filter(Boolean),
    },
    proxyBypass: ($('#stProxyBypass').value || '')
      .split('\n')
      .map((x) => x.trim())
      .filter(Boolean),
    mitmPorts: $('#stMitmPorts')
      .value.split(',')
      .map((s) => Number(s.trim()))
      .filter((n) => Number.isInteger(n) && n > 0),
    maxFlows: Number($('#stMax').value) || 2000,
    uaAppMapText: $('#stUaAppMap').value,
    processMap: $('#stProcessMap').checked,
    h2Enabled: $('#stH2').checked,
  };
}

async function saveSettings({ silent = false, close = true } = {}) {
  clearTimeout(settingsSaveTimer);
  settingsSaveTimer = null;
  settingsDirty = false;
  try {
    const saved = await api('/api/config', { method: 'PUT', body: settingsPayload() });
    if (saved && typeof saved === 'object') S.config = { ...(S.config || {}), ...saved };
    if (close) closeModals();
    if (!silent) toast('设置已保存');
    return true;
  } catch (err) {
    settingsDirty = true; // 下次关窗再试一次，不让失败静默丢改动
    toast('保存失败: ' + err.message);
    return false;
  }
}

function queueSettingsSave() {
  settingsDirty = true;
  clearTimeout(settingsSaveTimer);
  settingsSaveTimer = setTimeout(() => saveSettings({ silent: true, close: false }), 400);
}

function flushSettingsSave() {
  clearTimeout(settingsSaveTimer);
  settingsSaveTimer = null;
  if (!settingsDirty) return Promise.resolve(true);
  return saveSettings({ silent: true, close: false });
}

/* ---------------------------------------------------------------- MCP 接入 */

/** 拉服务端 MCP 状态：开关 / 端点 / 工具 / 令牌 / 审计（不含任何凭据） */
async function loadMcp() {
  try {
    S.mcp = await api('/api/mcp');
  } catch (err) {
    S.mcp = { enabled: false, tokens: [], tools: [], audit: [], error: err.message };
  }
  renderMcp();
}

function mcpEndpoint() {
  if (S.mcp && S.mcp.endpoint) return S.mcp.endpoint;
  const port = (S.status && S.status.uiPort) || 9091;
  return `http://127.0.0.1:${port}/mcp`;
}

function renderMcp() {
  const badge = $('#mcpBadge');
  if (!badge) return;
  const m = S.mcp || {};
  const tokens = m.tokens || [];
  badge.textContent = m.enabled ? `已开启 · ${tokens.length} 个令牌` : '未开启';
  badge.className = 'lp-badge ' + (m.enabled ? 'on' : '');
  $('#mcpEnabled').checked = m.enabled === true;
  $('#mcpEndpoint').textContent = mcpEndpoint();
  $('#mcpStdioCmd').textContent = `ireq mcp --url ${mcpEndpoint()} --token <TOKEN>`;
  $('#mcpTransport').textContent = m.transport === 'streamable-http' ? 'Streamable HTTP' : m.transport || '';
  $('#mcpTokenCount').textContent = `${tokens.length} 个令牌`;
  $('#mcpTokenCount').className = 'lp-badge ' + (tokens.length ? 'on' : '');
  renderMcpTokens(tokens);
  renderMcpAudit(m.audit || []);
  renderMcpTools(m.tools || []);
}

function renderMcpTokens(tokens) {
  const box = $('#mcpTokens');
  if (!box) return;
  if (!tokens.length) {
    box.innerHTML = '<div class="mcp-empty">还没有令牌。生成一个之后，AI 客户端才能调用</div>';
    return;
  }
  const editing = S.mcpEditing;
  box.innerHTML = tokens
    .map((t) => {
      const scope = t.scopes.includes('write') ? '读写' : '只读';
      const used = t.lastUsedAt ? timeAgo(t.lastUsedAt) : '从未使用';
      // 名字点了就能改：重命名只改展示名，不动 hash 与权限
      const nameCell =
        editing === t.id
          ? `<input class="input mcp-rename-input" data-rename-input="${esc(t.id)}" maxlength="40" value="${esc(t.name)}" />`
          : `<button type="button" class="mcp-token-name" data-rename-open="${esc(t.id)}" title="点击改名">${esc(t.name)}</button>`;
      const actions =
        editing === t.id
          ? `<button type="button" class="btn ghost" data-rename-save="${esc(t.id)}">保存</button>
             <button type="button" class="btn ghost" data-rename-cancel="${esc(t.id)}">取消</button>`
          : `<button type="button" class="btn ghost mcp-revoke" data-revoke="${esc(t.id)}" title="让这个令牌立刻失效">撤销</button>`;
      return `<div class="mcp-token-row" data-id="${esc(t.id)}">
        ${nameCell}
        <code class="mcp-token-key" data-no-i18n>${esc(t.masked)}</code>
        <span class="lp-badge ${t.scopes.includes('write') ? 'on' : ''}">${scope}</span>
        <span class="mcp-token-meta">${used} · 调用 ${t.calls || 0} 次</span>
        ${actions}
      </div>`;
    })
    .join('');
}

function renderMcpAudit(rows) {
  const box = $('#mcpAudit');
  if (!box) return;
  if (!rows.length) {
    box.innerHTML = '<div class="mcp-empty">还没有调用记录。AI 客户端第一次调工具后会出现在这里</div>';
    return;
  }
  box.innerHTML = rows
    .map(
      (r) => `<div class="mcp-audit-row ${r.ok ? '' : 'bad'}">
        <span class="mcp-audit-time">${esc(timeClock(r.at))}</span>
        <span class="mcp-audit-tool">${esc(r.tool || r.method || '—')}</span>
        <span class="mcp-audit-token">${esc(r.token || '（无效令牌）')}</span>
        <span class="mcp-audit-ms">${r.ok ? r.ms + 'ms' : '失败'}</span>
      </div>`
    )
    .join('');
}

function renderMcpTools(tools) {
  const box = $('#mcpTools');
  if (!box) return;
  const count = $('#mcpToolCount');
  if (count) count.textContent = `${tools.length} 个工具`;
  box.innerHTML = tools
    .map(
      (t) => `<div class="mcp-tool-row">
        <code data-no-i18n>${esc(t.name)}</code>
        <span class="mcp-tool-title">${esc(t.title || '')}</span>
        <span class="lp-badge ${t.scope === 'write' ? 'on' : ''}">${t.scope === 'write' ? '读写' : '只读'}</span>
      </div>`
    )
    .join('');
}

function timeClock(ts) {
  const d = new Date(ts || Date.now());
  const p = (n) => String(n).padStart(2, '0');
  return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

function timeAgo(ts) {
  const diff = Math.max(0, Date.now() - Number(ts || 0));
  if (diff < 60e3) return '刚刚';
  if (diff < 3600e3) return `${Math.floor(diff / 60e3)} 分钟前`;
  if (diff < 86400e3) return `${Math.floor(diff / 3600e3)} 小时前`;
  return `${Math.floor(diff / 86400e3)} 天前`;
}

/**
 * 明文令牌只在「刚生成」这一小段时间留在界面上：
 * 关掉设置、点「我已保存」、或者换成新令牌时立刻清掉。
 * 之前只是把按钮文字写成「关掉就找不回来」，实际关掉再打开还在，等于骗人。
 */
function hideMcpSecret() {
  S.mcpSnippet = '';
  const box = $('#mcpSecret');
  if (box) box.hidden = true;
  const val = $('#mcpSecretValue');
  if (val) val.textContent = '—';
  const snip = $('#mcpSnippet');
  if (snip) snip.textContent = '';
}

async function renameMcpToken(id, name) {
  if (!id) return;
  try {
    const out = await api('/api/mcp/tokens/' + encodeURIComponent(id), {
      method: 'PATCH',
      body: { name },
    });
    S.mcp = out;
    S.mcpEditing = '';
    renderMcp();
    toast('令牌已改名');
  } catch (err) {
    toast('改名失败：' + err.message);
  }
}

async function createMcpToken() {
  const name = ($('#mcpTokenName').value || '').trim();
  const scopes = $('#mcpTokenScope').value === 'read' ? 'read' : 'readwrite';
  try {
    const out = await api('/api/mcp/tokens', { method: 'POST', body: { name, scopes } });
    S.mcp = out;
    S.mcpSnippet = JSON.stringify(out.snippet ? out.snippet.http : {}, null, 2);
    $('#mcpTokenName').value = '';
    renderMcp();
    /* 明文只在这个响应里出现一次，界面上必须立刻展示并提醒复制 */
    $('#mcpSecret').hidden = false;
    $('#mcpSecretValue').textContent = out.token || '—';
    $('#mcpSnippet').textContent = S.mcpSnippet;
    toast('令牌已生成，只显示这一次');
  } catch (err) {
    toast('生成失败：' + err.message);
  }
}

async function revokeMcpToken(id) {
  if (!id) return;
  try {
    const out = await api('/api/mcp/tokens/' + encodeURIComponent(id), { method: 'DELETE' });
    S.mcp = out;
    renderMcp();
    toast('令牌已撤销');
  } catch (err) {
    toast('撤销失败：' + err.message);
  }
}

function bindMcp() {
  const on = (sel, ev, fn) => {
    const el = $(sel);
    if (el) el.addEventListener(ev, fn);
  };
  on('#mcpEnabled', 'change', async (e) => {
    try {
      S.mcp = await api('/api/mcp', { method: 'PUT', body: { enabled: e.target.checked } });
      renderMcp();
      toast(e.target.checked ? 'MCP 已开启' : 'MCP 已关闭');
    } catch (err) {
      e.target.checked = !e.target.checked;
      toast('切换失败：' + err.message);
    }
  });
  on('#mcpNewToken', 'click', createMcpToken);
  on('#mcpTokenName', 'keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      createMcpToken();
    }
  });
  on('#mcpCopyEndpoint', 'click', () => copyText(mcpEndpoint(), '已复制 MCP 地址'));
  on('#mcpCopyStdio', 'click', () =>
    copyText(`ireq mcp --url ${mcpEndpoint()} --token <TOKEN>`, '已复制 stdio 启动命令')
  );
  on('#mcpCopySecret', 'click', () => {
    const v = $('#mcpSecretValue').textContent;
    if (v && v !== '—') copyText(v, '已复制令牌（只此一次）');
  });
  on('#mcpCopySnippet', 'click', () => {
    if (S.mcpSnippet) copyText(S.mcpSnippet, '已复制客户端配置');
  });
  on('#mcpClearAudit', 'click', async () => {
    try {
      await api('/api/mcp/audit', { method: 'DELETE' });
      await loadMcp();
      toast('审计记录已清空');
    } catch (err) {
      toast('清空失败：' + err.message);
    }
  });
  on('#mcpHideSecret', 'click', () => {
    hideMcpSecret();
    toast('明文已清掉，需要重新生成才能拿到新令牌');
  });
  const list = $('#mcpTokens');
  if (list) {
    list.addEventListener('click', (e) => {
      const revoke = e.target.closest('[data-revoke]');
      if (revoke) return revokeMcpToken(revoke.getAttribute('data-revoke'));
      const open = e.target.closest('[data-rename-open]');
      if (open) {
        S.mcpEditing = open.getAttribute('data-rename-open');
        renderMcp();
        const input = list.querySelector('[data-rename-input]');
        if (input) {
          input.focus();
          input.select();
        }
        return;
      }
      const save = e.target.closest('[data-rename-save]');
      if (save) {
        const id = save.getAttribute('data-rename-save');
        const input = list.querySelector(`[data-rename-input="${id}"]`);
        return renameMcpToken(id, input ? input.value : '');
      }
      const cancel = e.target.closest('[data-rename-cancel]');
      if (cancel) {
        S.mcpEditing = '';
        renderMcp();
      }
    });
    list.addEventListener('keydown', (e) => {
      const input = e.target.closest('[data-rename-input]');
      if (!input) return;
      if (e.key === 'Enter') {
        e.preventDefault();
        renameMcpToken(input.getAttribute('data-rename-input'), input.value);
      } else if (e.key === 'Escape') {
        e.preventDefault();
        S.mcpEditing = '';
        renderMcp();
      }
    });
  }
}

/** 设置页显示 data 目录占用：flows 攒多了很占地方，用户不会自己去访达里数文件 */
async function renderDiskUsage() {
  const el = $('#stDiskUsage');
  if (!el) return;
  try {
    const cfg = await api('/api/config');
    const du = cfg && cfg.diskUsage;
    el.textContent = du
      ? `数据目录占用 ${fmtSize(du.bytes)} · ${du.files} 个文件${du.dir ? ' · ' + du.dir : ''}`
      : '数据目录占用 —';
  } catch {
    el.textContent = '数据目录占用 —';
  }
}

async function hydrateSettingsData() {
  // 打开时用服务端值覆盖输入框；直接赋值不触发 input，不会误判成用户改动
  hideMcpSecret();
  S.mcpEditing = '';
  clearTimeout(settingsSaveTimer);
  settingsSaveTimer = null;
  settingsDirty = false;
  const st = await loadStatus();
  S.config = st; // 解密范围等配置在空状态提示里要用
  // 更新卡片：打开设置时拿最新状态（自动检查可能刚在后台跑完）
  try {
    renderUpdate(await api('/api/update'));
  } catch {
    renderUpdate(st.update);
  }
  $('#stMitmPorts').value = (st.mitmPorts || [443]).join(', ');
  $('#stProxyBypass').value = (st.proxyBypass || []).join('\n');
  const scope = (S.localProxy && S.localProxy.captureScope) || st.captureScope || { mode: 'all', domains: [] };
  const wantList = scope.mode === 'list';
  if ($('#stScopeList')) $('#stScopeList').checked = wantList;
  if ($('#stScopeAll')) $('#stScopeAll').checked = !wantList;
  $('#stScopeDomains').value = (scope.domains || []).join('\n');
  const ms = st.mitmScope || { mode: 'list', domains: [], apps: [] };
  if ($('#msAll')) $('#msAll').checked = ms.mode === 'all';
  if ($('#msList')) $('#msList').checked = ms.mode !== 'all';
  $('#msDomains').value = (ms.domains || []).join('\n');
  $('#msApps').value = (ms.apps || []).join('\n');
  $('#stUaAppMap').value = (st.uaAppMap || []).map((a) => `${a.match}=${a.name}`).join('\n');
  const pm = st.processMap || {};
  $('#appIdBadge').textContent = pm.enabled ? '本机进程识别已启用' : pm.supported ? '已关闭，仅 UA 推断' : '仅 UA 推断';
  const ps = pm.stats || {};
  $('#stProcessMap').checked = pm.enabled !== false;
  $('#appIdStat').textContent = pm.supported
    ? `lsof 快照 ${ps.refreshes || 0} 次 · 解析到 ${ps.resolved || 0} 个连接 · 未命中 ${ps.missed || 0}`
    : '当前系统不提供本机进程关联（仅 macOS 支持），远程设备请用上方 UA 别名标注。';
  loadLocalProxy();
  loadMcp();
  $('#stMax').value = st.store ? st.store.maxFlows : 2000;
  $('#stH2').checked = st.h2Enabled !== false;
  renderDiskUsage();
  const infoAddr = currentAddr();
  $('#stInfo').textContent = [
    `代理地址    : ${addrFull(infoAddr)}（${infoAddr.label}）`,
    `代理端口    : ${st.proxyPort}`,
    `控制台端口  : ${st.uiPort}`,
    `已记录      : ${st.store ? st.store.total : 0} 条`,
    `累计转发    : ${st.stats ? st.stats.total : 0} 次（Mock ${st.stats ? st.stats.mocked : 0} / 失败 ${st.stats ? st.stats.errors : 0}）`,
    `根证书      : ${st.caPath || '—'}`,
    `版本        : iReq ${st.version || ''}`,
  ].join('\n');
  applyAddr();
}

function selectSettingsTab(tab) {
  const key = tab || 'general';
  $$('#stNav .st-nav-item').forEach((b) => b.classList.toggle('on', b.dataset.stTab === key));
  $$('#modalSettings .st-panel').forEach((p) => p.classList.toggle('on', p.dataset.stPanel === key));
}

async function openSettings(tab) {
  await hydrateSettingsData();
  if (tab) selectSettingsTab(tab);
  openModal('#modalSettings');
}

async function openCertModal(step) {
  await hydrateSettingsData();
  void loadCaStatus();
  openModal('#modalCert');
  if (step) focusConnectStep(step);
}

/* ---------------------------------------------------------------- 全局快捷键
 * 「不顺手」很大一部分是：看列表只能用鼠标点，选下一条要来回移动。
 * 这里加最小集合，全部避开输入框 / 弹窗，不跟已有的编辑器键位打架：
 *   ↑ / ↓  上一条 / 下一条（按当前列表顺序）
 *   Esc    关闭详情
 *   /      聚焦筛选框（再按 Esc 退出）
 *   ?      列出快捷键（轻提示）
 */
function globalKeyTargetIsEditable(el) {
  if (!el) return false;
  const tag = el.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable;
}

function anyModalOpen() {
  return [...document.querySelectorAll('.modal, .modal-backdrop, dialog')].some(
    (m) => !m.hidden && m.offsetParent !== null
  );
}

function moveSelection(step) {
  const rows = [...document.querySelectorAll('#list .row[data-id]')].filter((r) => r.offsetParent !== null);
  if (!rows.length) return;
  const ids = rows.map((r) => r.dataset.id);
  const cur = ids.indexOf(S.selectedId);
  const next = cur === -1 ? (step > 0 ? 0 : ids.length - 1) : Math.max(0, Math.min(ids.length - 1, cur + step));
  if (next === cur) return;
  const id = ids[next];
  const row = rows[next];
  row.scrollIntoView({ block: 'nearest' });
  // 诊断行不是 flow，交给它自己的处理器
  if (id.startsWith(TLS_ROW_PREFIX)) {
    row.click();
    return;
  }
  selectFlow(id);
}

document.addEventListener('keydown', (e) => {
  if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
  if (globalKeyTargetIsEditable(e.target)) return;
  if (anyModalOpen()) return;

  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    if (!S.flows.length) return;
    e.preventDefault();
    moveSelection(e.key === 'ArrowDown' ? 1 : -1);
    return;
  }
  if (e.key === 'Escape') {
    // 浮层（更多菜单 / 右键菜单 / 命令面板 / 详情⋯菜单）开着时，优先只关浮层，不顺带关掉详情面板
    if (closeAllPopups()) {
      e.preventDefault();
      return;
    }
    // 详情里还有别的「全屏 / 编辑器」上下文时，Esc 先交给它们（各面板自己有处理器），
    // 否则这里一关详情，后面的操作就没对象了
    if (document.querySelector('#detail .body-fs, .dbody .fullscreen, #ruBodyWrap.fullscreen')) return;
    if (S.selected || S.selectedId) {
      e.preventDefault();
      closeDetail();
    }
    return;
  }
  if (e.key === '/') {
    const box = $('#search');
    if (box) {
      e.preventDefault();
      box.focus();
      box.select?.();
    }
    return;
  }
});

/* ---------------------------------------------------------------- 事件 */

function bind() {
  // 弹窗焦点陷阱：Tab 只在最上层弹窗里循环，关闭后焦点回到打开前的位置
  document.addEventListener(
    'keydown',
    (e) => {
      if (e.key !== 'Tab') return;
      const open = $$('.modal').filter((m) => !m.hidden);
      if (!open.length) return;
      const modal = open[open.length - 1];
      const items = focusableIn(modal);
      if (!items.length) return;
      const first = items[0];
      const last = items[items.length - 1];
      if (!modal.contains(document.activeElement)) {
        e.preventDefault();
        first.focus();
      } else if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    },
    true
  );

  // 顶栏代理地址：IP / 端口分开复制，复制图标复制完整，箭头切换多网卡 / 本机回环
  $('#addrIp').addEventListener('click', () => copyAddr('ip'));
  $('#addrPort').addEventListener('click', () => copyAddr('port'));
  $('#addrCopyAll').addEventListener('click', () => copyAddr('all'));
  $('#stCopyIp').addEventListener('click', () => copyAddr('ip'));
  $('#stCopyPort').addEventListener('click', () => copyAddr('port'));
  $('#stCopyAll').addEventListener('click', () => copyAddr('all'));
  $('#addrPick').addEventListener('click', (e) => {
    e.stopPropagation();
    toggleAddrMenu();
  });
  $('#addrMenu').addEventListener('click', (e) => {
    const cp = e.target.closest('[data-copy]');
    if (cp) {
      copyAddr(cp.dataset.copy);
      toggleAddrMenu(false);
      return;
    }
    const btn = e.target.closest('[data-addr]');
    if (!btn) return;
    try {
      localStorage.setItem(ADDR_KEY, btn.dataset.addr);
    } catch (_) {
      /* 隐私模式下不持久化，本次会话内仍生效需另存内存 —— 直接同步到状态 */
      S.status = { ...S.status, _addrPicked: btn.dataset.addr };
    }
    toggleAddrMenu(false);
    applyAddr();
    if (S.flows.length === 0) renderList();
    toast('已切换代理地址为 ' + btn.dataset.addr);
  });
  document.addEventListener('click', (e) => {
    const wrap = $('#addrWrap');
    if (wrap && !wrap.contains(e.target)) toggleAddrMenu(false);
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') toggleAddrMenu(false);
  });

  $('#list').addEventListener('click', (e) => {
    const dismiss = e.target.closest('[data-tls-dismiss]');
    if (dismiss) {
      dismissTlsFailure(dismiss.dataset.tlsDismiss);
      return; // 别顺手选中这条马上要消失的诊断行
    }
    const row = e.target.closest('.row');
    if (!row) return;
    // 单行列表里点哪儿都是选中（域名截断的完整值在 title 悬浮提示里）
    selectFlow(row.dataset.id);
  });
  // 只有真被截断的行才给「可展开」的手感（用 scrollWidth 判，别猜字符数）
  $('#list').addEventListener('mouseover', (e) => {
    const row = e.target.closest('.row');
    if (row) markHostOverflow(row);
  });
  $('#list').addEventListener('contextmenu', (e) => {
    const row = e.target.closest('.row');
    if (!row) return;
    e.preventDefault();
    openRowMenu(e.clientX, e.clientY, row.dataset.id);
  });

  let searchTimer;
  $('#search').addEventListener('input', (e) => {
    S.filter.q = e.target.value.trim();
    renderChips();
    clearTimeout(searchTimer);
    searchTimer = setTimeout(loadFlows, 220);
  });

  // 搜正文开关：打开后 q 同时扫请求体 / 响应体（服务端 inBody）
  $('#searchBody').addEventListener('click', () => {
    S.inBody = !S.inBody;
    localStorage.setItem('reqlite-search-body', S.inBody ? '1' : '0');
    syncSortUi();
    if (S.filter.q) loadFlows();
    toast(S.inBody ? netTr('搜索范围已包含请求 / 响应正文') : netTr('只搜 URL、方法、状态码'));
  });

  // 排序：更多菜单里四项，表头「状态 / 耗时」也能直接点（三态循环）
  $('#sortCtl').addEventListener('click', (e) => {
    const b = e.target.closest('[data-sort]');
    if (b) setSort(b.dataset.sort, { toggleDirOnly: true });
  });
  $('.listhead').addEventListener('click', (e) => {
    const th = e.target.closest('[data-sort]');
    if (th) setSort(th.dataset.sort);
  });
  $('.listhead').addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    const th = e.target.closest('[data-sort]');
    if (!th) return;
    e.preventDefault();
    setSort(th.dataset.sort);
  });

  // 分组边栏
  let histClickTimer = null;
  $('#sideBody').addEventListener('click', async (e) => {
    const histDl = e.target.closest('[data-hist-export]');
    if (histDl) {
      e.stopPropagation();
      clearTimeout(histClickTimer);
      await exportHistory(histDl.dataset.histExport, e.shiftKey ? 'json' : 'har');
      return;
    }
    const histDel = e.target.closest('[data-hist-del]');
    if (histDel) {
      e.stopPropagation();
      clearTimeout(histClickTimer);
      await removeHistory(histDel.dataset.histDel);
      return;
    }
    // 改名输入框里的点击不能当成「打开这条历史」
    if (e.target.closest('[data-hist-input]')) return;
    const histRow = e.target.closest('[data-hist-id]');
    if (histRow) {
      const item = S.history.find((x) => x.id === histRow.dataset.histId);
      if (!item) return;
      // 单击先等一个双击间隔：双击名字是改名，不能先把它打开一遍
      clearTimeout(histClickTimer);
      histClickTimer = setTimeout(() => {
        histClickTimer = null;
        openHistory(item);
      }, 220);
      return;
    }
    const nd = e.target.closest('[data-net-app]');
    if (nd) {
      e.stopPropagation();
      openNetModeMenu(e, 'app:' + nd.dataset.netApp, nd.dataset.netApp);
      return;
    }
    const del = e.target.closest('[data-del-bookmark]');
    if (del) {
      e.stopPropagation();
      await api('/api/bookmarks/' + del.dataset.delBookmark, { method: 'DELETE' });
      await loadBookmarks();
      return;
    }
    const toggle = e.target.closest('[data-toggle]');
    if (toggle) {
      const key = toggle.dataset.toggle;
      const wasClosed = groupClosed(key);
      if (wasClosed) {
        S.closedGroups.delete(key);
        S.openedGroups.add(key);
      } else {
        S.closedGroups.add(key);
        S.openedGroups.delete(key);
      }
      localStorage.setItem('reqlite-side-closed-v2', JSON.stringify([...S.closedGroups]));
      localStorage.setItem('reqlite-side-opened', JSON.stringify([...S.openedGroups]));
      const group = toggle.closest('.sgroup');
      if (group) group.classList.toggle('closed', !wasClosed);
      return;
    }
    const rt = e.target.closest('[data-rtoggle]');
    if (rt) {
      const key = rt.dataset.rtoggle;
      if (S.routeToggled.has(key)) S.routeToggled.delete(key);
      else S.routeToggled.add(key);
      localStorage.setItem('reqlite-route-toggled', JSON.stringify([...S.routeToggled]));
      renderSide();
      return;
    }
    if (e.target.closest('[data-save-bookmark]')) {
      await saveCurrentFilter();
      return;
    }
    const bookmark = e.target.closest('[data-bookmark]');
    if (bookmark) {
      const item = S.bookmarks.find((b) => b.id === bookmark.dataset.bookmark);
      if (!item) return;
      for (const key of ['ip', 'app', 'host', 'route', 'q']) delete S.filter[key];
      Object.assign(S.filter, item.filter);
      // 应用维度现在是数组；老书签存的是单个字符串，归一一下
      if (typeof S.filter.app === 'string') S.filter.app = S.filter.app ? [S.filter.app] : [];
      if (!Array.isArray(S.filter.app)) S.filter.app = [];
      if (S.filter.q) {
        const input = $('#search');
        if (input) input.value = S.filter.q;
      }
      syncFilters();
      toast('已应用书签：' + item.label);
      return;
    }
    const facet = e.target.closest('[data-facet]');
    if (facet) setFacet(facet.dataset.facet, facet.dataset.value);
  });

  /* 历史记录：双击名字就地改名（跟规则文件树同一套手感） */
  $('#sideBody').addEventListener('dblclick', (e) => {
    const name = e.target.closest('[data-hist-name]');
    if (!name) return;
    const item = S.history.find((x) => x.id === name.dataset.histName);
    if (!item) return;
    e.preventDefault();
    clearTimeout(histClickTimer);
    histClickTimer = null;
    startHistRename(item.id, item.name);
  });

  $('#sideBody').addEventListener('input', (e) => {
    const input = e.target.closest('[data-hist-input]');
    if (input && S.historyRenaming) S.historyRenaming.value = input.value;
  });

  $('#sideBody').addEventListener('keydown', (e) => {
    const input = e.target.closest('[data-hist-input]');
    if (!input) return;
    if (e.key === 'Enter') {
      e.preventDefault();
      commitHistRename(true);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      commitHistRename(false);
    }
  });

  $('#sideBody').addEventListener('focusout', (e) => {
    const input = e.target.closest('[data-hist-input]');
    // 点到别处等于确认；已经在提交时 historyRenaming 已是 null，不会重入
    if (input && S.historyRenaming) commitHistRename(true);
  });

  $('#histBack').addEventListener('click', backToLive);

  /* 回看时最顺手的位置：提示条上的「导出」 */
  $('#histExport').addEventListener('click', (e) => {
    if (!S.historyView) return;
    exportHistory(S.historyView.id, e.shiftKey ? 'json' : 'har');
  });

  /* 列表往下滑到底前就开始取下一页：等到真触底才加载会看到一截空白 */
  $('#list').addEventListener(
    'scroll',
    () => {
      const list = $('#list');
      const head = $('.listhead');
      if (head && head.scrollLeft !== list.scrollLeft) head.scrollLeft = list.scrollLeft;
      if (list.scrollHeight - list.scrollTop - list.clientHeight <= PAGE_PREFETCH_PX) {
        loadMoreFlows();
      }
    },
    { passive: true }
  );

  $('#chips').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-clear]');
    if (btn) clearFacet(btn.dataset.clear);
  });

  $('#sideHide').addEventListener('click', () => setSideVisible(false));
  $('#sideShow').addEventListener('click', () => setSideVisible(true));
  $('#sideBackdrop').addEventListener('click', () => setSideVisible(false));
  bindSplitter('side');
  bindSplitter('list');
  bindColumnResizers();

  $('#filters').addEventListener('click', (e) => {
    if (e.target.closest('#btnFilterMore')) {
      toggleMoreMenu('filter');
      return;
    }
    const btn = e.target.closest('button[data-status], button[data-mocked]');
    if (!btn) return;
    $$('#filters button[data-status], #filters button[data-mocked]').forEach((b) => b.classList.remove('on'));
    btn.classList.add('on');
    S.filter.status = btn.dataset.status || '';
    S.filter.mocked = btn.dataset.mocked === '1';
    syncFilterMore();
    renderChips();
    if (btn.closest('#filterMoreMenu')) toggleMoreMenu('filter', false);
    // 握手失败是连接层诊断，不在 flow store 里，后端不认这个筛选值
    if (S.filter.status === 'tls') {
      renderList();
      return;
    }
    loadFlows();
  });

  $('#capture').addEventListener('change', async (e) => {
    await api('/api/config', { method: 'PUT', body: { capture: e.target.checked } });
    if (S.status) S.status.capture = e.target.checked;
    renderDock();
    toast(e.target.checked ? '已开始抓包' : '已暂停抓包（代理仍在运行）');
  });

  $('#btnClear').addEventListener('click', async () => {
    // 正在回看历史时点清空：先回到实时视图，否则清完还停在归档里看起来没生效
    if (S.historyView) backToLive();
    // 乐观清空：列表、详情、侧栏（设备 / 应用 / 域名 / 接口）先在同一帧消失，
    // 不等 DELETE 往返，也不等 SSE 广播或 facet 定时器。
    S.tlsFailures = [];
    syncTlsBadge();
    clearFlowsUi({ resetDetail: true });
    try {
      await api('/api/flows', { method: 'DELETE' });
      // 诊断记录也一起清，否则点了「清空」列表里还留着几行
      await api('/api/diagnostics', { method: 'DELETE' }).catch(() => {});
      toast('已清空');
      await loadHistory();
    } catch (err) {
      toast('清空失败: ' + err.message);
      await loadFlows(); // 服务端没清成功，把真实列表拉回来
    }
  });

  $('#btnRules').addEventListener('click', openRuleWorkspace);
  $('#ruNew').addEventListener('click', () => newRuleInDir(S.rulesDir));
  $('#ruSave').addEventListener('click', () => saveRule(false));
  $('#btnCa').addEventListener('click', async () => {
    // 状态卡先渲染，不等 loadStatus（首启时它可能被子进程探测拖慢）
    const caStatusPromise = loadCaStatus();
    const st = await loadStatus();
    const caStatus = await caStatusPromise;
    const a = currentAddr();
    $('#caMobileProxy').textContent = addrFull(a);
    // 用安装页而不是直接甩 .pem：页面里有下载按钮 + 分平台步骤，手机上好操作
    $('#caUrl').textContent = `http://${addrFull(a)}/`;
    $('#caLocalPath').textContent =
      (caStatus && caStatus.arc && caStatus.arc.caCertPath) || st.caPath || 'data/ca/reqlite-ca.pem';
    let userCmd = '';
    try {
      userCmd = ((await api('/api/ca-trust')).commands || {}).user || '';
    } catch (_) {
      /* 老版本服务端没有这个 API，用兜底命令 */
    }
    const p = st.caPath || 'data/ca/reqlite-ca.pem';
    $('#caCmdMac').textContent =
      '# 推荐：用户域信任，通常免 sudo，一次完成安装 + 始终信任\n' +
      (userCmd ||
        `security add-trusted-cert -r trustRoot -k "$HOME/Library/Keychains/login.keychain-db" "${p}"`) +
      '\n\n# 备用：系统域，需要 sudo\n' +
      `sudo security add-trusted-cert -d -r trustRoot -k /Library/Keychains/System.keychain "${p}"` +
      '\n\n# 注意：别加 -p ssl，那会变成「仅 SSL 策略」的受限信任，浏览器仍不认';
    await openConnect(2);
  });
  $('#btnSettings').addEventListener('click', () => openConnect(0));
  $('#btnExport').addEventListener('click', () => exportFlows('har'));
  // 引导弹窗里的反馈入口是外链（系统浏览器打开），页面还留着 → 顺手收掉弹窗
  const wlFeedback = $('#wlFeedback');
  if (wlFeedback) wlFeedback.addEventListener('click', () => closeModals());
  bindNetwork();
  bindBreak();
  bindMap();
  bindPerf();
  bindCols();
  loadColumns();
  bindOverview();
  bindNote();
  bindReverse();
  loadReverse();
  bindAlerts();
  loadAlerts();
  bindScripts();
  loadScripts();
  bindRedact();
  loadRedact();
  // 映射是落盘配置：启动时同步一次，徽标不用等用户点开面板才准
  api('/api/hostmap')
    .then((cfg) => {
      S.mapEnabled = !!cfg.enabled;
      S.mapRules = cfg.rules || [];
      syncMapBadge();
    })
    .catch(() => {});
  $('#cmpBarClear')?.addEventListener('click', () => clearCompareBase());
  $('#btnImportHar')?.addEventListener('click', pickHarFile);
  bindHarDrop();
  $('#updAuto').addEventListener('change', async (e) => {
    const on = e.target.checked;
    try {
      await api('/api/config', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ autoUpdate: on }) });
      renderUpdate({ ...(S.update || {}), enabled: on });
      toast(on ? '已开启自动检查更新' : '已关闭自动检查更新');
    } catch (err) {
      toast('保存失败: ' + err.message);
      e.target.checked = !on;
    }
  });
  $('#updCheckNow').addEventListener('click', async () => {
    const btn = $('#updCheckNow');
    btn.disabled = true;
    renderUpdate({ ...(S.update || {}), checking: true });
    try {
      renderUpdate(await api('/api/update/check', { method: 'POST' }));
      if (S.update && S.update.hasUpdate) toast(`发现新版本 v${S.update.latest.version}`);
      else toast('已是最新版本');
    } catch (err) {
      toast('检查失败: ' + err.message);
    } finally {
      btn.disabled = false;
    }
  });
  bindConnectSteps();
  $('#localChip').addEventListener('click', () => openCertModal(3));
  $('#lpToggle').addEventListener('click', toggleLocalProxy);
  $('#lpCopyOn').addEventListener('click', () => copyLocalCmd('on'));
  $('#lpCopyOff').addEventListener('click', () => copyLocalCmd('off'));
  $('#lpCopyTrust').addEventListener('click', copyTrustCmd);
  $('#lpRecheckTrust').addEventListener('click', recheckTrust);
  $('#lpInstallTrust').addEventListener('click', installCaTrust);
  $('#btnCaInstall').addEventListener('click', installCaTrust);
  $('#btnCaRecheck').addEventListener('click', recheckTrust);
  $('#btnCaExportP12').addEventListener('click', exportCaP12);
  $('#btnCaImportP12').addEventListener('click', () => $('#caP12File').click());
  $('#caP12File').addEventListener('change', (e) => {
    importCaP12(e.target.files && e.target.files[0]);
    e.target.value = '';
  });
  ['msDomains', 'msApps', 'stScopeDomains', 'stProxyBypass', 'stMitmPorts', 'stMax', 'stUaAppMap'].forEach((id) =>
    $(`#${id}`).addEventListener('input', queueSettingsSave)
  );
  // 单选框用 change：某些浏览器对 radio 不派发 input
  ['stScopeAll', 'stScopeList', 'msAll', 'msList'].forEach((id) => $(`#${id}`).addEventListener('change', queueSettingsSave));
  // Apple 系统服务一键绕过：这些域名普遍证书固定，解密后 App 直接连不上
  const APPLE_BYPASS = [
    '*.apple.com',
    '*.icloud.com',
    '*.icloud.com.cn',
    '*.mzstatic.com',
    '*.itunes.com',
    '*.apple-cloudkit.com',
    '*.cdn-apple.com',
    '*.aaplimg.com',
    '*.me.com',
  ];
  $('#stBypassApple')?.addEventListener('click', async () => {
    try {
      const cfg = await api('/api/config');
      const have = new Set((cfg.passthrough || []).map((x) => String(x).toLowerCase()));
      const mid = APPLE_BYPASS.map((r) => r.replace(/^\*\./, ''));
      const missing = mid.filter((r) => !have.has(r));
      if (!missing.length) {
        toast('Apple 系统服务已经在跳过解密名单里了');
        return;
      }
      await api('/api/config', {
        method: 'PUT',
        body: { passthrough: [...(cfg.passthrough || []), ...missing] },
      });
      await loadPassthrough();
      if (typeof renderDetail === 'function' && S.selected) renderDetail();
      toast(`已绕过 ${missing.length} 个 Apple 域名（这些连接不再解密，App 恢复正常）`);
      const el = $('#stBypassState');
      if (el) el.textContent = '已加入：' + mid.join('、').slice(0, 60) + '…';
    } catch (err) {
      toast('操作失败：' + err.message);
    }
  });

  $('#stOpenDataDir')?.addEventListener('click', async () => {
    try {
      const r = await api('/api/reveal-dir', { method: 'POST', body: { which: 'data' } });
      if (!r.ok) toast('打不开：' + (r.error || '未知错误'));
    } catch (err) {
      toast('打不开：' + err.message);
    }
  });
  $('#stProcessMap').addEventListener('change', queueSettingsSave);
  $('#stH2').addEventListener('change', queueSettingsSave);

  /* -------------------------------- 跳过解密改成了自动，这里只留诊断行的两个动作 */
  document.addEventListener('click', (e) => {
    const skip = e.target.closest('[data-pt-skip]');
    if (skip) return ptAdd(skip.dataset.ptSkip, 'diagnostic');
    const retry = e.target.closest('[data-pt-retry]');
    if (retry) return ptRemove(retry.dataset.ptRetry);
  });

  $('#stSave').addEventListener('click', async () => {
    const dirty = settingsDirty;
    if (dirty) {
      const ok = await saveSettings({ silent: true, close: false });
      if (!ok) return; // 保存失败就留在弹窗里，别把改动悄悄关掉
      toast('设置已保存');
    }
    closeModals();
  });
  $('#rpSend').addEventListener('click', sendReplay);

  /* ------------------------------------------- 富版规则编辑器 / JSON 工具条 */

  const syncHeaderRowsToText = () => {
    const rows = $$('.re-hdr-row', $('#ruHeaderRows')).map((row) => ({
      k: row.querySelector('[data-hk]') ? row.querySelector('[data-hk]').value : '',
      v: row.querySelector('[data-hv]') ? row.querySelector('[data-hv]').value : '',
    }));
    $('#ruHeaders').value = rows.filter((r) => r.k.trim()).map((r) => `${r.k.trim()}: ${r.v}`).join('\n');
    syncContentTypeFromHeaders();
    updateAllRuleUI();
  };

  $('#ruTabs').addEventListener('click', (e) => {
    const b = e.target.closest('[data-rutab]');
    if (b) switchRuleTab(b.dataset.rutab);
  });
  $('#ruSaveCopy').addEventListener('click', () => saveRule(true));
  $('#ruDelete').addEventListener('click', async () => {
    if (!S.editingRule) return;
    if (!confirm(`确定删除规则「${S.editingRule.name || '未命名规则'}」？不可恢复。`)) return;
    await api('/api/rules/' + S.editingRule.id, { method: 'DELETE' });
    if (S.ruleFromTree) await closeActiveRuleTab({ force: true });
    else { closeModals(); await loadRules(); }
    await loadStatus();
    toast('规则已删除');
  });

  for (const sel of ['#ruName', '#ruNote', '#ruMethod', '#ruMode', '#ruMatch', '#ruHost', '#ruStatus', '#ruDelay', '#ruTestUrl', '#ruTestHost', '#ruTestMethod']) {
    const el = $(sel);
    if (!el) continue;
    el.addEventListener('input', updateAllRuleUI);
    el.addEventListener('change', updateAllRuleUI);
  }
  $('#ruDelayRange').addEventListener('input', (e) => {
    $('#ruDelay').value = e.target.value;
    updateAllRuleUI();
  });
  $('#ruStatusChips').addEventListener('click', (e) => {
    const b = e.target.closest('[data-status]');
    if (!b) return;
    $('#ruStatus').value = b.dataset.status;
    updateAllRuleUI();
  });
  $('#ruDelayChips').addEventListener('click', (e) => {
    const b = e.target.closest('[data-delay]');
    if (!b) return;
    $('#ruDelay').value = b.dataset.delay;
    updateAllRuleUI();
  });
  $$('[data-match-preset]').forEach((b) =>
    b.addEventListener('click', () => {
      const p = b.dataset.matchPreset;
      const m = $('#ruMatch');
      if (p === 'clear') m.value = '';
      else if (p === 'wildcard') {
        $('#ruMode').value = 'wildcard';
        m.value = m.value ? m.value.replace(/\*+$/, '') + '*' : '*';
      } else if (p === 'regex-id') {
        $('#ruMode').value = 'regex';
        m.value = '^.*/\\d+(?:\\?.*)?$';
      } else {
        $('#ruMode').value = 'regex';
        m.value = '.*';
      }
      updateAllRuleUI();
    })
  );

  $('#ruContentType').addEventListener('change', (e) => setContentType(e.target.value));
  $('#ruCors').addEventListener('click', addCors);
  $('#ruAddHeader').addEventListener('click', () => {
    const box = $('#ruHeaderRows');
    if (box.querySelector('.rules-empty, .hint')) box.innerHTML = '';
    const row = document.createElement('div');
    row.className = 're-hdr-row';
    row.innerHTML = '<input class="input mono" data-hk="" placeholder="Header" value="" spellcheck="false" /><input class="input mono" data-hv="" placeholder="Value" value="" spellcheck="false" /><button type="button" class="re-hdr-del" data-hdel="" title="删除这一行">✕</button>';
    box.appendChild(row);
    row.querySelector('[data-hk]').focus();
  });
  $('#ruHeaderRows').addEventListener('input', syncHeaderRowsToText);
  $('#ruHeaderRows').addEventListener('click', (e) => {
    if (!e.target.closest('[data-hdel]')) return;
    const row = e.target.closest('.re-hdr-row');
    if (row) row.remove();
    syncHeaderRowsToText();
  });
  $('#ruHeaders').addEventListener('input', () => {
    renderHeaderRows();
    syncContentTypeFromHeaders();
    updateAllRuleUI();
  });

  $('#ruBodyLang').addEventListener('change', (e) => applyBodyLang(e.target.value));
  $('#ruFormat').addEventListener('click', formatRuleBody);
  $('#ruMinify').addEventListener('click', minifyRuleBody);
  $('#ruValidate').addEventListener('click', validateRuleBody);
  $('#ruCopyBody').addEventListener('click', () => copyText(ruleBodyValue(), '响应体已复制'));
  $('#ruClearBody').addEventListener('click', () => { setRuleBody(''); toast('响应体已清空'); });
  $('#ruImportBody').addEventListener('click', () =>
    pickFile((text) => { setRuleBody(text); toast('已导入文件内容'); })
  );
  $('#ruFullscreen').addEventListener('click', () => toggleFullscreen());
  $('#ruTreeExpand').addEventListener('click', () => $$('#ruTree details').forEach((d) => (d.open = true)));
  $('#ruTreeCollapse').addEventListener('click', () => $$('#ruTree details').forEach((d) => (d.open = false)));
  $('#modalRule').addEventListener('click', (e) => {
    const t = e.target.closest('[data-tmpl]');
    if (t) { applyTemplate(Number(t.dataset.tmpl)); return; }
    const del = e.target.closest('[data-tmpl-del]');
    if (del) {
      const list = loadTemplates();
      const gone = list.splice(Number(del.dataset.tmplDel), 1)[0];
      saveTemplates(list);
      if (gone) toast(`已删除模板「${gone.name}」`);
    }
  });
  $('#ruSaveTmpl').addEventListener('click', startSaveTemplate);
  $('#ruTmplPick').addEventListener('click', () => setTmplPicker($('#ruTmplPicker').hidden));
  $('#ruTmplOk').addEventListener('click', confirmSaveTemplate);
  $('#ruTmplCancel').addEventListener('click', () => setTmplPicker(false));
  $('#ruTmplName').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') confirmSaveTemplate();
    if (e.key === 'Escape') setTmplPicker(false);
  });
  document.addEventListener('click', (e) => {
    const p = $('#ruTmplPicker');
    if (!p || p.hidden) return;
    if (e.target.closest('#ruTmplPicker') || e.target.closest('#ruTmplPick') || e.target.closest('#ruSaveTmpl')) return;
    setTmplPicker(false);
  });

  $('#rulesSearch').addEventListener('input', () => { renderRules(); renderTree(); });
  $('#rulesImport').addEventListener('click', () => openJsonIO('import'));
  $('#rulesExport').addEventListener('click', () => openJsonIO('export'));
  /* 文件树工具栏：在当前选中目录里新建 */
  $('#rtNewFile').addEventListener('click', () => newFileIn(S.rulesDir));
  $('#rtNewDir').addEventListener('click', () => newDirIn(S.rulesDir));
  $('#rtRefresh').addEventListener('click', async () => {
    try {
      await loadRules();
      toast(S.rulesTreeError ? '扫描完成，但文件树读取失败：' + S.rulesTreeError : '已重新扫描 rules 目录');
    } catch (err) {
      toast('扫描失败：' + err.message);
    }
  });
  $('#rtToggleBody').addEventListener('click', () => {
    S.showRuleBody = !S.showRuleBody;
    localStorage.setItem('reqlite-rule-show-body', S.showRuleBody ? '1' : '0');
    $('#rtToggleBody').setAttribute('aria-pressed', String(S.showRuleBody));
    $('#rulesTree').classList.toggle('hide-body', !S.showRuleBody);
  });
  $('#rtToggleBody').setAttribute('aria-pressed', String(S.showRuleBody));
  $('#ruBackRules').addEventListener('click', () => closeActiveRuleTab());
  $('#ioFormat').addEventListener('click', () => { if (RU.ioBody && RU.ioBody.format()) toast('已格式化'); });
  $('#ioCopy').addEventListener('click', () => copyText(RU.ioBody ? RU.ioBody.getValue() : $('#jsonIoSource').value, '规则 JSON 已复制'));
  $('#ioDownload').addEventListener('click', ioDownload);
  $('#ioPickFile').addEventListener('click', () => pickFile((text) => { if (RU.ioBody) RU.ioBody.setValue(text); toast('已从文件读取'); }));
  $('#jsonIoApply').addEventListener('click', applyJsonIO);

  $('#rpBodyLang').addEventListener('change', (e) => {
    if (RU.replayBody) RU.replayBody.setLanguage(e.target.value);
    updateReplayStatus();
  });
  $('#rpFormat').addEventListener('click', () => { if (RU.replayBody && RU.replayBody.format()) toast('已格式化'); else toast('内容不是合法 JSON'); });
  $('#rpMinify').addEventListener('click', () => { if (RU.replayBody && RU.replayBody.minify()) toast('已压缩'); else toast('内容不是合法 JSON'); });
  $('#rpCopyBody').addEventListener('click', () => copyText(replayBodyValue(), '请求体已复制'));

  // 面板说明默认折成一行（[data-fold-hint]），点一下展开/收起
  document.addEventListener('click', (e) => {
    const hint = e.target.closest('[data-fold-hint]');
    if (!hint || hint.classList.contains('no-fold')) return;
    hint.classList.toggle('open');
  });
  markFoldHints();

  // 点空白处收起详情头部的「⋯」菜单
  document.addEventListener(
    'pointerdown',
    (e) => {
      const menu = $('#flowMoreMenu');
      if (!menu || menu.hidden) return;
      if (e.target.closest('#flowMoreWrap')) return;
      menu.hidden = true;
      $('#btnFlowMore')?.setAttribute('aria-expanded', 'false');
    },
    true
  );

  // 详情里的「结构化 / 原始 / 展开折叠 / 全屏 / 复制」：#detail 常驻，委托一次即可
  $('#detail').addEventListener('click', (e) => {
    const mode = e.target.closest('[data-body-mode]');
    if (mode) {
      const kind = mode.dataset.bodyKind;
      const prev = S.bodyView[kind] || {};
      S.bodyView[kind] = { mode: mode.dataset.bodyMode, fs: !!prev.fs };
      renderDetail();
      return;
    }
    const fold = e.target.closest('[data-body-fold]');
    if (fold) {
      const open = fold.dataset.bodyFold === '1';
      $$('#detail .json-fold details').forEach((d) => (d.open = open));
      return;
    }
    const fsBtn = e.target.closest('[data-body-fs]');
    if (fsBtn) {
      const kind = fsBtn.dataset.bodyFs;
      const prev = S.bodyView[kind] || {};
      S.bodyView[kind] = { mode: prev.mode || 'pretty', fs: !prev.fs };
      renderDetail();
      return;
    }
    // 头区行：点击复制 name: value
    const hdRow = e.target.closest('[data-hd-row]');
    if (hdRow && S.selected) {
      const [side, idx] = hdRow.dataset.hdRow.split(':');
      const headers = side === 'req' ? S.selected.reqHeaders : S.selected.resHeaders;
      const entry = Object.entries(headers || {})[Number(idx)];
      if (entry) copyText(`${entry[0]}: ${Array.isArray(entry[1]) ? entry[1].join('\n') : entry[1]}`, `已复制 ${entry[0]}`);
      return;
    }
    // 头区工具条：复制全部（每行 name: value）/ 复制为 JSON
    const hdCopy = e.target.closest('[data-hd-copy]');
    if (hdCopy && S.selected) {
      const headers = hdCopy.dataset.hdCopy === 'req' ? S.selected.reqHeaders : S.selected.resHeaders;
      const text = Object.entries(headers || {})
        .map(([k, v]) => `${k}: ${Array.isArray(v) ? v.join('\n') : v}`)
        .join('\n');
      copyText(text, `已复制 ${Object.keys(headers || {}).length} 个头`);
      return;
    }
    const hdJson = e.target.closest('[data-hd-json]');
    if (hdJson && S.selected) {
      const headers = hdJson.dataset.hdJson === 'req' ? S.selected.reqHeaders : S.selected.resHeaders;
      copyText(JSON.stringify(headers || {}, null, 2), 'Headers JSON 已复制');
      return;
    }
    // 原文页签：整段复制 / 仅状态行和头
    const rawCopy = e.target.closest('[data-raw-copy], [data-raw-copy-heads]');
    if (rawCopy && S.selected) {
      const side = rawCopy.dataset.rawCopy || rawCopy.dataset.rawCopyHeads;
      const headsOnly = !!rawCopy.dataset.rawCopyHeads;
      const lines = rawTextOf(S.selected, side);
      // body 前有一个空行分隔，headsOnly 只取到空行之前
      const cut = headsOnly ? lines.findIndex((l) => l === '') : -1;
      copyText((cut >= 0 ? lines.slice(0, cut) : lines).join('\n'), headsOnly ? '状态行和头已复制' : '报文已复制');
      return;
    }
    // 原文行：点击复制该行
    const rawLine = e.target.closest('[data-raw-line]');
    if (rawLine && S.selected) {
      const [side, idx] = rawLine.dataset.rawLine.split(':');
      const line = rawTextOf(S.selected, side)[Number(idx)];
      if (line !== undefined && line !== '') copyText(line, '该行已复制');
      return;
    }
    const cp = e.target.closest('[data-body-copy]');
    if (!cp || !S.selected) return;
    const kind = cp.dataset.bodyCopy;
    const f = S.selected;
    const view = (S.bodyView[kind] || {}).mode;
    if (view === 'base64' || view === 'hex' || view === 'preview') {
      const bin = binInfoOf(f, kind);
      if (bin) copyText(bin.base64, 'Base64 已复制（完整）');
      return;
    }
    const raw = kind === 'request' ? f.reqBody || '' : f.resBody || '';
    const ct = kind === 'request' ? (f.reqHeaders || {})['content-type'] : f.resContentType;
    copyText(view === 'raw' ? raw : pretty(raw, ct), '内容已复制');
  });

  // ⌘⇧F / Ctrl+Shift+F 格式化响应体；全屏时 Esc 先退出全屏
  document.addEventListener('keydown', (e) => {
    if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === 'f' && !$('#modalRule').hidden) {
      e.preventDefault();
      formatRuleBody();
    } else if (e.key === 'Escape' && $('#ruBodyWrap').classList.contains('fullscreen')) {
      e.preventDefault();
      e.stopImmediatePropagation();
      toggleFullscreen(false);
    } else if (e.key === 'Escape' && Object.values(S.bodyView).some((v) => v && v.fs)) {
      // 详情 body 全屏：Esc 退出
      e.preventDefault();
      e.stopImmediatePropagation();
      for (const k of Object.keys(S.bodyView)) if (S.bodyView[k]) S.bodyView[k].fs = false;
      renderDetail();
    }
  });

  $$('.modal').forEach((m) => {
    let downOnMask = false;
    m.addEventListener('mousedown', (e) => {
      downOnMask = e.target === m;
    });
    m.addEventListener('click', (e) => {
      const hitMask = e.target === m && downOnMask;
      downOnMask = false;
      if (hitMask || e.target.closest('[data-close]')) {
        // 编辑器现在嵌在工作区里面：它内部的点击不能外溢成「关掉整个工作区」。
        if (m.id === 'modalRules' && e.target.closest('#modalRule')) return;
        // 导入/导出只关自己；编辑器 ✕ 只关当前标签；其余弹窗保持「全关」语义。
        if (m.id === 'modalJsonIO') m.hidden = true;
        else if (m.id === 'modalRule' && S.ruleFromTree) closeActiveRuleTab();
        else requestCloseModals();
      }
    });
  });

  $('#btnTheme').addEventListener('click', () => {
    const cur = document.documentElement.dataset.theme;
    const next = cur === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = next;
    localStorage.setItem('reqlite-theme', next);
    if (window.ReqLiteJSON) window.ReqLiteJSON.setTheme(next);
  });

  $('#fontUp').addEventListener('click', () => applyScale(currentScale() + SCALE_STEP));
  $('#fontDown').addEventListener('click', () => applyScale(currentScale() - SCALE_STEP));
  $('#fontVal').addEventListener('click', () => {
    applyScale(SCALE_BASE);
    toast('字号已恢复 100%');
  });

  document.addEventListener('keydown', (e) => {
    const meta = e.metaKey || e.ctrlKey;
    const ws = !$('#modalRules').hidden;
    const editing = ws && !$('#modalRule').hidden;
    const key = e.key.toLowerCase();
    if (meta && key === 'k') {
      e.preventDefault();
      openCmdPalette();
    } else if (meta && key === 's' && editing) {
      e.preventDefault();
      saveRule(false);
    } else if (meta && key === 'w' && ws) {
      e.preventDefault();
      if (editing) closeActiveRuleTab();
      else requestCloseModals();
    } else if (meta && /^[1-9]$/.test(e.key) && ws) {
      const t = S.ruleTabs[Number(e.key) - 1];
      if (t) { e.preventDefault(); activateRuleTab(t.key); }
    } else if (e.key === 'Escape') {
      if (closeAllPopups()) {
        e.preventDefault();
        return;
      }
      if (!$('#modalJsonIO').hidden) {
        e.preventDefault();
        $('#modalJsonIO').hidden = true;
        return;
      }
      if (ws) {
        e.preventDefault();
        if (editing) closeActiveRuleTab();
        else requestCloseModals();
        return;
      }
      closeModals();
    }
  });

  bindSimpleUI();
  bindRuleWorkspace();
  bindMcp();

  // 实时流
  const es = new EventSource('/api/events');
  es.onmessage = (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.type === 'flow') {
      const f = msg.flow;
      // 回看历史时不接实时流：列表属于那条归档，混进新包会让人以为归档还在长
      if (S.historyView) return;
      // 面板打开期间也让「已模拟 N 条」跟着涨，不用手动刷新
      if (f.simMode && S.status && S.status.stats) {
        S.status.stats.simulated = (S.status.stats.simulated || 0) + 1;
        if (!$('#modalNetwork').hidden) renderNetLive();
      }
      const m = {
        id: f.id,
        ts: f.ts,
        method: f.method,
        url: f.url,
        host: f.host,
        path: f.path,
        scheme: f.scheme,
        httpVersion: f.httpVersion,
        status: f.status,
        pending: !!f.pending,
        statusText: f.statusText,
        duration: f.duration,
        reqSize: f.reqSize,
        resSize: f.resSize,
        resContentType: f.resContentType,
        mocked: f.mocked,
        replayOf: f.replayOf,
        error: f.error,
        ws: f.ws,
        wsFrameCount: f.wsFrameCount,
        sseCount: f.sseCount,
        timings: f.timings,
        derived: f.derived,
        tunneled: f.tunneled,
        simMode: f.simMode,
        simRule: f.simRule,
        clientIp: f.clientIp,
        deviceKey: f.deviceKey,
        deviceLabel: f.deviceLabel,
        app: f.app,
        appSource: f.appSource,
        process: f.process || null,
        platform: f.platform,
        route: f.route,
      };
      const ipFilter = S.filter.ip;
      // 实时流也要遵守侧栏筛选：以前只判断状态 / Mock / 搜索，
      // 选中「本机」后远程设备新来的请求照样插进列表，看起来像筛选失效。
      const devMatch =
        !ipFilter ||
        (ipFilter === LOCAL_DEVICE_KEY
          ? m.deviceKey === LOCAL_DEVICE_KEY || isLocalClientIpUi(m.clientIp)
          : m.clientIp === ipFilter);
      const hay = `${m.method} ${m.url} ${m.status} ${m.app || ''} ${m.clientIp || ''} ${
        m.deviceLabel || ''
      } ${(m.process && `${m.process.name} ${m.process.command} ${m.process.pid}`) || ''}`.toLowerCase();
      const match =
        matchStatusUi(m, S.filter.status) &&
        (!S.filter.mocked || m.mocked) &&
        (!S.filter.app.length || S.filter.app.includes(m.app)) &&
        (!S.filter.host || m.host === S.filter.host) &&
        (!S.filter.route || m.route === S.filter.route) &&
        devMatch &&
        (!S.filter.q || hay.includes(S.filter.q.toLowerCase()));
      if (match) {
        S.flows.unshift(m);
        while (S.flows.length > LIVE_MAX) S.flows.pop();
        // 「握手失败」视图只渲染诊断行，别把新流量插进 DOM
        if (S.filter.status !== 'tls') scheduleFlowAdd(m);
        scheduleFacets();
      }
    } else if (msg.type === 'reverse-changed') {
      S.reverse = msg.reverse || S.reverse;
      syncReverseBadge();
      if (!$('#modalReverse').hidden) renderReverseStatus(S.reverse);
    } else if (msg.type === 'annotation') {
      applyAnnotationLocally(msg.id, msg.annotation);
    } else if (msg.type === 'redact-changed') {
      S.redact = { ...S.redact, ...(msg.redact || {}) };
      syncRedactBadge();
      if (!$('#modalRedact').hidden) fillRedactPanel();
    } else if (msg.type === 'scripts-changed') {
      S.scripts = { enabled: msg.scripts.enabled !== false, rules: msg.scripts.rules || [] };
      syncScriptBadge();
      if (!$('#modalScripts').hidden) {
        S.scriptDraft = (S.scripts.rules || []).map((r) => ({ ...r }));
        renderScriptPanel();
      }
    } else if (msg.type === 'alert') {
      const a = msg.alert;
      S.alertList.unshift(a);
      if (S.alertList.length > 50) S.alertList.pop();
      S.alertUnread += 1;
      syncAlertBadge();
      toast('告警：' + a.name);
      if (!$('#modalAlerts').hidden) renderAlertList();
    } else if (msg.type === 'alerts-changed') {
      S.alertCfg = { ...S.alertCfg, ...(msg.alerts || {}) };
      syncAlertBadge();
      if (!$('#modalAlerts').hidden) renderAlertPanel();
    } else if (msg.type === 'columns-changed') {
      S.columns = msg.columns || [];
      applyColumnLayout();
      // 行里的单元格数量变了，重新取一次列表（服务端已经重算过派生列）
      loadFlows();
    } else if (msg.type === 'flow-update') {
      // 两种来源：① 请求完成（占位记录就地补上状态码 / 耗时 / 响应类型）；
      // ② 本机进程名是 lsof 异步查到的。都推的是完整 summary，整行合并即可。
      if (S.historyView) return;
      const f = msg.flow;
      const row = S.flows.find((x) => x.id === f.id);
      if (row) {
        Object.assign(row, f);
        scheduleFlowPatch(row);
      } else if (f.status || f.error) {
        // 进行中的记录当时被筛选挡掉了，完成后可能应该出现 → 按最终状态重拉列表
        loadFlows();
      }
      if (S.selectedId === f.id) {
        // 请求刚完成时详情里才有响应体，自动刷新（保留当前 tab，不打断查看）
        api('/api/flows/' + f.id)
          .then((flow) => {
            if (S.selectedId !== f.id) return;
            S.selected = flow;
            renderDetail();
          })
          .catch(() => {});
      }
      scheduleFacets();
    } else if (msg.type === 'tls-failure') {
      upsertTlsFailure(msg.failure);
    } else if (msg.type === 'tls-remove') {
      // 加入跳过解密 / 握手成功后，服务端把已解决的域名撤掉；所有窗口同步
      removeTlsFailures(msg.hosts || []);
    } else if (msg.type === 'tls-clear') {
      S.tlsFailures = [];
      syncTlsBadge();
      if (String(S.selectedId || '').startsWith(TLS_ROW_PREFIX)) {
        closeDetail();
      }
      scheduleRender();
    } else if (msg.type === 'passthrough') {
      // 别的窗口（或 MCP）改了白名单：本地状态同步一份，列表标记才不会过时
      if (typeof msg.killed === 'number') S.ptLastKilled = msg.killed;
      loadPassthrough().then(() => scheduleRender());
      if (S.selected && S.selected.kind === 'tls') renderDetail();
    } else if (msg.type === 'passthrough-auto') {
      // 连续握手失败被自动跳过：把那一行就地改成「跳过解密」，并把白名单同步过来
      if (msg.passthrough) S.passthrough = msg.passthrough.map((r) => ({ rule: r, key: r }));
      const i = S.tlsFailures.findIndex((x) => x.host === msg.host);
      if (i >= 0) {
        S.tlsFailures[i] = { ...S.tlsFailures[i], skipped: true, skippedAt: Date.now() };
        scheduleRender();
      }
      if (S.selected && S.selected.kind === 'tls' && S.selected.host === msg.host) {
        S.selected = { ...S.selected, skipped: true };
        renderDetail();
      }
      toast(`连续 ${msg.count || 2} 次握手失败，${msg.host} 已自动改为透传（看不到明文）`);
    } else if (msg.type === 'passthrough-session') {
      // 不确定信号（握手超时 / 批量熔断）只做本次运行的临时跳过：不写白名单，重启自动恢复
      toast(`${msg.host} 本次运行临时改为透传（重启后自动恢复解密）`);
    } else if (msg.type === 'passthrough-burst') {
      toast('短时间内大量域名握手失败，已暂停自动固化（可能是网络 / 证书环境异常）');
    } else if (msg.type === 'network-sim') {
      // 别的窗口改了规则：同步角标和侧栏开关；正在输入时不重绘面板，避免打断编辑
      S.networkSim = normalizeNetSim(msg.sim);
      if (typeof msg.killed === 'number') S.lastSimKilled = msg.killed;
      const panel = $('#modalNetwork');
      if (!panel.hidden && !panel.querySelector('input:focus, select:focus')) renderNetPanel();
      else {
        syncNetBadge();
        renderSide();
      }
    } else if (msg.type === 'rules-changed') {
      // 外部改动（AI 客户端走 MCP、或手改了 rules 目录）：文件树与列表同步一次。
      // 不动编辑器里的草稿，避免把用户正在写的内容冲掉。
      if (S.rulesTreeData) loadRules().catch(() => {});
    } else if (msg.type === 'clear') {
      // 别的窗口点了清空：列表和侧栏同步消失，不走 80ms 定时器
      if (!S.historyView) {
        clearFlowsUi();
        scheduleRender();
      }
      // 这次清空刚好在磁盘上留了一条历史记录
      loadHistory();
    } else if (msg.type === 'local-proxy') {
      // 接管 / 释放（本窗口、别的窗口、终端命令、Clash 抢走代理）都会走到这里
      loadLocalProxy({ silent: true, force: true });
    } else if (msg.type === 'history-changed') {
      // 任何窗口改名 / 删除 / 新增历史，侧栏一起同步
      loadHistory();
    } else if (msg.type === 'break-hold') {
      // 有请求停在断点上：入队 + 弹窗。另一个窗口正在编辑别打断它
      const rec = msg.record;
      if (!rec) return;
      S.holdQueue = S.holdQueue.filter((x) => x.id !== rec.id).concat(rec);
      syncBreakBadge();
      if (S.holdCurrent && S.holdCurrent.id === rec.id) return;
      const busy = $$('.modal').some((m) => !m.hidden);
      if (!busy || !$('#modalHold').hidden) showHold(rec);
    } else if (msg.type === 'break-release') {
      // 自己放行的也会收到，靠 id 对上再动，避免把下一条顶掉
      const before = S.holdQueue.length;
      S.holdQueue = S.holdQueue.filter((x) => x.id !== msg.id);
      if (S.holdQueue.length !== before) syncBreakBadge();
      if (S.holdCurrent && S.holdCurrent.id === msg.id) {
        S.holdCurrent = null;
        const next = S.holdQueue[0];
        if (next) showHold(next);
        else closeModals();
      }
    } else if (msg.type === 'hostmap') {
      // 别的窗口改了映射：同步开关与规则（不打断正在编辑的输入框）
      if (msg.state) {
        S.mapEnabled = !!msg.state.enabled;
        S.mapRules = msg.state.rules || [];
        syncMapBadge();
        const panel = $('#modalMap');
        if (panel && !panel.hidden && !panel.querySelector('input:focus, select:focus')) renderMapPanel();
      }
    } else if (msg.type === 'breakpoints') {
      // 别的窗口改了断点配置：同步面板与开关
      if (msg.state) {
        S.breakEnabled = !!msg.state.enabled;
        S.breakRules = msg.state.rules || [];
        const panel = $('#modalBreak');
        if (panel && !panel.hidden && !panel.querySelector('input:focus, select:focus')) renderBreakPanel();
      }
    }
  };
  es.onerror = () => {
    $('#dot').className = 'dot off';
    $('#connText').textContent = '重连中…';
  };
  es.onopen = () => {
    $('#dot').className = 'dot on';
    $('#connText').textContent = '监听中';
  };
}

/* -------------------------------------------- 精简交互层：功能不删，只收路径 */

/** 顶栏「更多」与筛选「更多」互斥展开；force 可强制开 / 关 */
/** 更多菜单里的二级分组（导入 / 证书这类低频入口） */
function toggleMoreAdvanced(open) {
  const box = $('#moreAdvanced');
  const btn = $('#btnMoreAdvanced');
  if (!box || !btn) return;
  const next = typeof open === 'boolean' ? open : box.hidden;
  box.hidden = !next;
  btn.setAttribute('aria-expanded', String(next));
  btn.classList.toggle('open', next);
}

function toggleMoreMenu(which, force) {
  const top = which !== 'filter';
  const menu = $(top ? '#moreMenu' : '#filterMoreMenu');
  const trigger = $(top ? '#btnMore' : '#btnFilterMore');
  const other = $(top ? '#filterMoreMenu' : '#moreMenu');
  const otherTrigger = $(top ? '#btnFilterMore' : '#btnMore');
  if (!menu) return;
  const open = typeof force === 'boolean' ? force : menu.hidden;
  if (open && other) {
    other.hidden = true;
    if (otherTrigger) otherTrigger.setAttribute('aria-expanded', 'false');
  }
  menu.hidden = !open;
  if (!open) toggleMoreAdvanced(false);
  if (trigger) trigger.setAttribute('aria-expanded', String(open));
  // 筛选菜单是 fixed 的（要跳出 .fbar 的横向滚动裁剪），展开前得先算好坐标
  if (open && !top) placeFilterMenu();
  if (open) closeCtxMenu();
}

/** 把筛选「更多」菜单贴到触发器下方；下方放不开就往上翻，左右夹在视口内 */
function placeFilterMenu() {
  const trig = $('#btnFilterMore');
  const menu = $('#filterMoreMenu');
  if (!trig || !menu) return;
  const r = trig.getBoundingClientRect();
  // 先归位再量尺寸，避免用到上一次的位置
  menu.style.left = '0px';
  menu.style.top = '0px';
  const mw = menu.offsetWidth;
  const mh = menu.offsetHeight;
  const pad = 8;
  let left = r.right - mw;
  left = Math.max(pad, Math.min(left, window.innerWidth - mw - pad));
  let top = r.bottom + 6;
  if (top + mh > window.innerHeight - pad) {
    const above = r.top - mh - 6;
    top = above >= pad ? above : Math.max(pad, window.innerHeight - mh - pad);
  }
  menu.style.left = `${Math.round(left)}px`;
  menu.style.top = `${Math.round(top)}px`;
}

function closeCtxMenu() {
  const m = $('#ctxMenu');
  if (m) m.hidden = true;
}

/** 关掉所有轻量浮层；返回是否真的关了东西（Esc 用来决定要不要继续关弹窗） */
function closeAllPopups() {
  let closed = false;
  for (const [menuId, triggerId] of [
    ['moreMenu', 'btnMore'],
    ['filterMoreMenu', 'btnFilterMore'],
    ['addrMenu', 'addrPick'],
    ['flowMoreMenu', 'btnFlowMore'],
    ['colPickerMenu', 'btnColPicker'],
    ['railPopIntercept', 'railIntercept'],
    ['railPopAnalyze', 'railAnalyze'],
  ]) {
    const m = $('#' + menuId);
    if (m && !m.hidden) {
      m.hidden = true;
      closed = true;
      const t = $('#' + triggerId);
      if (t) t.setAttribute('aria-expanded', 'false');
    }
  }
  const ctx = $('#ctxMenu');
  if (ctx && !ctx.hidden) {
    ctx.hidden = true;
    closed = true;
  }
  const cmd = $('#cmdBackdrop');
  if (cmd && !cmd.hidden) {
    cmd.hidden = true;
    closed = true;
  }
  return closed;
}

function syncFilterMore() {
  const active = !!$('#filterMoreMenu button.on');
  const dot = $('#filterMoreDot');
  const trig = $('#btnFilterMore');
  if (dot) dot.hidden = !active;
  if (trig) trig.classList.toggle('on', active);
  // 收起筛选条时，靠工具栏按钮上的小圆点提示「有条件生效」
  syncFilterDot();
}

/** 三步连接向导：从「证书」进来直接高亮第 2 步，从「设置」进来常规打开 */
/**
 * 三步向导里只有第 1 步（复制代理地址）是每次都要看的；
 * 证书和「接管本机」装一次就完事，默认折起来 —— 否则设置一打开就是 800px 的说明墙。
 * 点标题展开；从「证书」入口进来时会自动展开第 2 步（focusConnectStep）。
 */
function bindConnectSteps() {
  $$('.connect-step').forEach((step) => {
    const n = Number(String(step.id || '').replace('connectStep', '')) || 1;
    if (n > 1) step.classList.add('collapsed');
    const head = step.querySelector('.cs-main > h3');
    if (!head || head.dataset.foldBound) return;
    head.dataset.foldBound = '1';
    head.addEventListener('click', (e) => {
      // 标题行里现在放着「接管本机」按钮：点按钮/下拉不该顺手把折叠切了
      if (e.target.closest('button, a, select, input, label')) return;
      step.classList.toggle('collapsed');
    });
  });
}

function focusConnectStep(n) {
  $$('.connect-step').forEach((s) => s.classList.remove('focus'));
  const el = document.getElementById('connectStep' + n);
  if (!el) return;
  el.classList.remove('collapsed'); // 定位到哪一步就把哪一步展开
  el.classList.add('focus');
  el.scrollIntoView({ block: 'nearest' });
  setTimeout(() => el.classList.remove('focus'), 2000);
}
async function openConnect(step) {
  if (step === 1 || step === 2 || step === 3) {
    await openCertModal(step);
  } else {
    await openSettings();
  }
}

/* ------------------------------------------------------------ 就近网络模式 */

function showCtxMenu(x, y, html) {
  const m = $('#ctxMenu');
  if (!m) return;
  m.innerHTML = html;
  m.hidden = false;
  const w = m.offsetWidth || 200;
  const h = m.offsetHeight || 180;
  m.style.left = Math.max(8, Math.min(x, window.innerWidth - w - 8)) + 'px';
  m.style.top = Math.max(8, Math.min(y, window.innerHeight - h - 8)) + 'px';
}

function openNetModeMenu(e, match, label) {
  const cur = currentNetSim().rules.find(
    (r) => r.match.toLowerCase() === String(match).toLowerCase()
  );
  const modes = [
    ['normal', '正常'],
    ['weak', '弱网'],
    ['offline', '断网'],
    ['timeout', '超时'],
  ];
  showCtxMenu(
    e.clientX,
    e.clientY,
    `<div class="ctx-title">${esc(label)}</div>` +
      modes
        .map(
          ([m, t]) =>
            `<button class="ctx-item${(cur ? cur.mode : 'normal') === m ? ' on' : ''}" data-net-set="${m}" data-net-match="${esc(match)}">${netTr(t)}</button>`
        )
        .join('') +
      `<div class="ctx-sep"></div><button class="ctx-item" data-cmd="network">${netTr('管理网络规则')}</button>`
  );
}

async function setNetMode(match, mode) {
  const sim = currentNetSim();
  const t = String(match).toLowerCase();
  sim.rules = sim.rules.filter((r) => r.match.toLowerCase() !== t);
  if (mode !== 'normal') {
    sim.rules.push({ id: 'r' + Date.now().toString(36), match, mode });
  }
  sim.enabled = true;
  await putNetSim(sim, true);
  if (!$('#modalNetwork').hidden) renderNetPanel();
  toast(mode === 'normal' ? '已恢复正常网络' : '已切换为' + netTr(NET_MODES[mode] || mode));
}

function openFlowNetMenu(e, f) {
  const hasApp = f.app && f.app !== '未知来源';
  const name = hasApp ? f.app : f.host;
  if (!name) return toast('这条请求没有可识别的应用 / 域名');
  openNetModeMenu(e, (hasApp ? 'app:' : 'host:') + name, name);
}

function openRowMenu(x, y, id) {
  const isTls = String(id).startsWith('tls:');
  const f = isTls
    ? S.tlsFailures.find((t) => 'tls:' + t.host === id)
    : S.flows.find((v) => v.id === id);
  if (!f) return;
  const label = isTls ? f.host : (f.path || f.url || '').slice(0, 46);
  const rows = [];
  if (isTls) {
    // 已自动跳过的给「重新尝试解密」，还没跳过的给「立即跳过」
    rows.push(
      f.skipped
        ? `<button class="ctx-item" data-pt-retry="${esc(f.host)}">${netTr('重新尝试解密')}</button>`
        : `<button class="ctx-item" data-pt-skip="${esc(f.host)}">${netTr('立即跳过解密')}</button>`,
      `<button class="ctx-item" data-tls-dismiss="${esc(f.host)}">${netTr('忽略这条提醒')}</button>`
    );
  } else {
    rows.push(
      `<button class="ctx-item" data-cmd="replay" data-id="${esc(id)}">${netTr('重放')}</button>`,
      `<button class="ctx-item" data-cmd="quickmock" data-id="${esc(id)}">${netTr('快速 Mock')}</button>`,
      `<button class="ctx-item" data-cmd="curl" data-id="${esc(id)}">${netTr('复制 cURL')}</button>`,
      `<button class="ctx-item" data-cmd="star" data-id="${esc(id)}">${netTr('收藏')}</button>`,
      '<div class="ctx-sep"></div>',
      `<button class="ctx-item" data-cmd="note" data-id="${esc(id)}">${netTr('备注与颜色…')}</button>`,
      `<button class="ctx-item" data-cmd="pin" data-id="${esc(id)}">${netTr(
        f.pinned ? '取消重点' : '标记重点'
      )}</button>`
    );
  }
  rows.push(
    '<div class="ctx-sep"></div>',
    `<button class="ctx-item" data-cmd="network">${netTr('管理网络规则')}</button>`,
    `<button class="ctx-item" data-cmd="export">${netTr('导出 HAR')}</button>`
  );
  showCtxMenu(x, y, `<div class="ctx-title">${esc(label)}</div>` + rows.join(''));
}

/* -------------------------------------------------------------- 反向代理 */

/* 端口在服务端监听，这里只是配置入口 + 状态显示。
 * 状态必须回显真实监听结果（端口被占用时不能显示「已开启」）。 */
async function loadReverse() {
  try {
    S.reverse = await api('/api/reverse');
  } catch (_) {
    /* 老实例没有这个接口时静默 */
  }
  syncReverseBadge();
}

function syncReverseBadge() {
  const dot = $('#rvDot');
  if (!dot) return;
  dot.hidden = !(S.reverse && S.reverse.running);
}

function openReversePanel() {
  const c = S.reverse || {};
  $('#rvEnabled').checked = !!c.enabled;
  $('#rvPort').value = c.port || 8090;
  $('#rvTarget').value = c.target || '';
  renderReverseStatus(c);
  openModal('#modalReverse');
}

function renderReverseStatus(c) {
  const box = $('#rvStatus');
  if (!box) return;
  if (c.error) {
    box.innerHTML = `<span class="rv-bad">${esc(c.error)}</span>`;
    return;
  }
  if (c.running) {
    box.innerHTML = `<span class="rv-ok">正在监听 <code>${esc(c.url || '')}</code></span>
      <span class="hint">→ ${esc(c.target || '')}</span>`;
    return;
  }
  if (c.enabled && !c.ready) {
    box.innerHTML = '<span class="rv-bad">上游地址不合法，填成 http://host:port 这种形式</span>';
    return;
  }
  box.innerHTML = '<span class="hint">未启动</span>';
}

async function saveReverse() {
  const body = {
    enabled: $('#rvEnabled').checked,
    port: Number($('#rvPort').value) || 8090,
    target: $('#rvTarget').value.trim(),
  };
  try {
    const st = await api('/api/reverse', { method: 'PUT', body });
    S.reverse = st;
    syncReverseBadge();
    renderReverseStatus(st);
    toast(st.running ? `反向代理已监听 ${st.url}` : st.error || '反向代理已关闭');
  } catch (err) {
    // 端口占用之类：接口回 400，正文里带真实原因，别只弹「保存失败」
    const detail = err.message || '';
    $('#rvStatus').innerHTML = `<span class="rv-bad">${esc(detail || '保存失败')}</span>`;
    toast('保存失败：' + detail);
    loadReverse();
  }
}

function bindReverse() {
  $('#btnReverse').addEventListener('click', openReversePanel);
  $('#rvSave').addEventListener('click', saveReverse);
}

/* ---------------------------------------------------------------- 请求标注 */

/* 标注存服务端（data/annotations.json），按 id 关联。
 * 这里只负责编辑与把结果贴回 S.flows，刷新不丢。 */
S.noteTarget = null;

function openNotePanel(id) {
  const f = (S.flows || []).find((v) => v.id === id) || (S.selected && S.selected.id === id ? S.selected : null);
  if (!f) return;
  S.noteTarget = id;
  $('#ntLabel').textContent = `${f.method || ''} ${f.path || f.url || ''}`.slice(0, 80);
  $('#ntText').value = f.note || '';
  $('#ntPinned').checked = !!f.pinned;
  renderNoteColors(f.color || '');
  openModal('#modalNote');
  setTimeout(() => $('#ntText').focus(), 30);
}

function renderNoteColors(current) {
  const box = $('#ntColors');
  if (!box) return;
  const colors = ['red', 'orange', 'yellow', 'green', 'blue', 'purple'];
  box.innerHTML = ['', ...colors]
    .map(
      (c) =>
        `<button type="button" class="nt-sw${c ? ' sw-' + c : ' sw-none'}${
          c === current ? ' on' : ''
        }" data-color="${c}" title="${c || '无颜色'}">${c ? '' : '∅'}</button>`
    )
    .join('');
}

function noteColorFromPanel() {
  const on = $('#ntColors .nt-sw.on');
  return on ? on.dataset.color || '' : '';
}

async function saveNote() {
  const id = S.noteTarget;
  if (!id) return;
  const body = {
    note: $('#ntText').value,
    color: noteColorFromPanel(),
    pinned: $('#ntPinned').checked,
  };
  try {
    const out = await api('/api/flows/' + encodeURIComponent(id) + '/annotation', { method: 'PUT', body });
    applyAnnotationLocally(id, out.annotation);
    toast(out.annotation ? '已保存标注' : '标注已清空');
    closeModals();
  } catch (err) {
    toast('保存失败：' + (err.message || ''));
  }
}

async function removeNote() {
  const id = S.noteTarget;
  if (!id) return;
  try {
    await api('/api/flows/' + encodeURIComponent(id) + '/annotation', { method: 'DELETE' });
    applyAnnotationLocally(id, null);
    toast('标注已删除');
    closeModals();
  } catch (err) {
    toast('删除失败：' + (err.message || ''));
  }
}

/** 服务端存了之后同步到本地列表：不整表重绘，避免滚动位置跳掉 */
function applyAnnotationLocally(id, annotation) {
  const patch = {
    note: (annotation && annotation.note) || '',
    color: (annotation && annotation.color) || '',
    pinned: !!(annotation && annotation.pinned),
  };
  for (const list of [S.flows, S.histFlows]) {
    const f = (list || []).find((v) => v.id === id);
    if (f) Object.assign(f, patch);
  }
  if (S.selected && S.selected.id === id) Object.assign(S.selected, patch);
  const row = document.querySelector(`.row[data-id="${id}"]`);
  if (row) {
    row.classList.remove('mark-red', 'mark-orange', 'mark-yellow', 'mark-green', 'mark-blue', 'mark-purple');
    if (patch.color) row.classList.add('mark-' + patch.color);
    row.title = patch.note || '';
    const p = row.querySelector('.p');
    if (p) {
      const old = p.querySelector('.pin');
      if (old) old.remove();
      if (patch.pinned) p.insertAdjacentHTML('afterbegin', '<span class="pin" title="已标记重点">★</span>');
    }
    const cell = row.querySelector('.cellurl .h');
    if (cell) {
      const oldNote = cell.querySelector('.tag.note');
      if (oldNote) oldNote.remove();
      if (patch.note) {
        cell.insertAdjacentHTML(
          'afterbegin',
          `<span class="tag note" title="${esc(patch.note)}">${
            window.ReqLiteI18N && window.ReqLiteI18N.isEn() ? 'NOTE' : '备注'
          }</span>`
        );
      }
    }
  }
  if (S.selected && S.selected.id === id) renderDetail();
}

async function togglePin(id) {
  const f = (S.flows || []).find((v) => v.id === id);
  if (!f) return;
  try {
    const out = await api('/api/flows/' + encodeURIComponent(id) + '/annotation', {
      method: 'PUT',
      body: { pinned: !f.pinned },
    });
    applyAnnotationLocally(id, out.annotation);
    toast(out.annotation && out.annotation.pinned ? '已标记重点' : '已取消重点');
  } catch (err) {
    toast('操作失败：' + (err.message || ''));
  }
}

function bindNote() {
  $('#ntSave').addEventListener('click', saveNote);
  $('#ntRemove').addEventListener('click', removeNote);
  $('#ntColors').addEventListener('click', (e) => {
    const b = e.target.closest('[data-color]');
    if (!b) return;
    $$('#ntColors .nt-sw').forEach((x) => x.classList.toggle('on', x === b));
  });
  // ⌘/Ctrl + Enter 保存：写长备注时不用去够按钮
  $('#ntText').addEventListener('keydown', (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') saveNote();
  });
}

/* ---------------------------------------------------------------- 命令面板 */

const CMD_ITEMS = [
  {
    label: '新建 Mock 规则', hint: '完整编辑器', keys: 'new rule mock 规则 新建',
    run: () => { closeModals(); openRuleTab({}); },
  },
  {
    label: '快速 Mock 当前请求', hint: '选中请求后', keys: 'quick mock 快速 当前请求',
    run: () => { const f = S.selected; if (f && f.kind !== 'tls') openQuickMock(f); else toast('先选一条请求'); },
  },
  {
    label: '查看规则列表', keys: 'rules list 规则 列表',
    run: openRuleWorkspace,
  },
  {
    label: '网络模拟', keys: 'network 网络 断网 弱网 超时', run: () => openNetwork(),
  },
  {
    label: '反向代理', hint: '抓 webhook / 回调', keys: 'reverse 反向 回调 webhook 服务端',
    run: () => openReversePanel(),
  },
  {
    label: '备注当前请求', hint: '写一句结论 + 标颜色', keys: 'note 备注 标注 颜色 重点',
    run: () => { const f = S.selected; if (f && f.kind !== 'tls') openNotePanel(f.id); else toast('先选一条请求'); },
  },
  {
    label: '会话总览', hint: '一页结论，可复制成 Markdown', keys: 'overview 总览 报告 markdown 汇总 结论',
    run: () => openOverview(),
  },
  {
    label: '性能视图', hint: '按接口聚合 P50 / P95', keys: 'perf performance 性能 聚合 慢 接口 p95',
    run: () => openPerf(),
  },
  {
    label: '派生列', hint: '把 JSON 字段提成一列', keys: 'column derived 派生 列 jsonpath 字段',
    run: () => openColsPanel(),
  },
  {
    label: '条件告警', hint: '命中规则时提醒', keys: 'alert 告警 提醒 5xx 错误 监控',
    run: () => openAlertsPanel(),
  },
  {
    label: '脚本', hint: '用 JS 改请求 / 响应', keys: 'script 脚本 js hook 钩子 改写',
    run: () => openScriptsPanel(),
  },
  {
    label: '脱敏', hint: '导出前打码凭据', keys: 'redact 脱敏 打码 敏感 token cookie 导出',
    run: () => openRedactPanel(),
  },
  { label: '导出 HAR', keys: 'export har 导出', run: () => exportFlows('har') },
  {
    label: '连接向导 / 证书', keys: 'connect ca certificate 证书 连接 设置',
    run: () => openConnect(0),
  },
  {
    label: '高级设置', keys: 'settings 设置 高级',
    run: () => openSettings('decrypt'),
  },
  { label: '切换主题', keys: 'theme dark light 主题 深色 浅色', run: () => $('#btnTheme').click() },
  { label: '切换语言', keys: 'language english 中文 语言', run: () => $('#btnLang').click() },
  { label: '抓包开 / 关', keys: 'capture 抓包 暂停', run: () => $('#capture').click() },
  { label: '清空流量', keys: 'clear 清空', run: () => $('#btnClear').click() },
];

function cmdItems() {
  const list = CMD_ITEMS.slice();
  for (const a of (S.facets.apps || []).slice(0, 6)) {
    const label = a.label || a.key;
    list.push({
      label: '断网：' + label, hint: '网络模拟', keys: 'offline 断网 ' + a.key + ' ' + label,
      run: () => setNetMode('app:' + a.key, 'offline'),
    });
    list.push({
      label: '弱网：' + label, hint: '网络模拟', keys: 'slow weak 弱网 ' + a.key + ' ' + label,
      run: () => setNetMode('app:' + a.key, 'weak'),
    });
  }
  return list;
}

let cmdResults = [];
let cmdActive = 0;

function renderCmdList(q) {
  const box = $('#cmdList');
  if (!box) return;
  const term = String(q || '').trim().toLowerCase();
  const words = term.split(/\s+/).filter(Boolean);
  const cmds = cmdItems().filter((c) =>
    words.every((w) => (c.keys + ' ' + c.label).toLowerCase().includes(w))
  );
  const flows = term
    ? S.flows
        .filter((f) => `${f.url} ${f.app || ''} ${f.method} ${f.host || ''}`.toLowerCase().includes(term))
        .slice(0, 8)
    : [];
  cmdResults = [
    ...cmds.map((c) => ({ type: 'cmd', ...c })),
    ...flows.map((f) => ({
      type: 'flow',
      id: f.id,
      label: `${f.method} ${(f.path || f.url || '').slice(0, 66)}`,
      hint: `${f.status || '—'} · ${f.app || f.host || ''}`,
    })),
  ].slice(0, 14);
  cmdActive = Math.min(cmdActive, Math.max(0, cmdResults.length - 1));
  box.innerHTML = cmdResults.length
    ? cmdResults
        .map(
          (r, i) =>
            `<button class="cmd-item${i === cmdActive ? ' on' : ''}" data-cmd-index="${i}">` +
            `<span class="cmd-kind">${r.type === 'flow' ? netTr('请求') : netTr('命令')}</span>` +
            `<span class="cmd-label">${esc(r.label)}</span>` +
            `<span class="cmd-hint">${esc(r.hint || '')}</span></button>`
        )
        .join('')
    : `<div class="cmd-empty">${netTr('没有匹配的命令或请求')}</div>`;
}

function openCmdPalette() {
  closeModals();
  const bd = $('#cmdBackdrop');
  bd.hidden = false;
  $('#cmdInput').value = '';
  cmdActive = 0;
  renderCmdList('');
  $('#cmdInput').focus();
}

async function runCmdIndex(i) {
  const r = cmdResults[i];
  if (!r) return;
  $('#cmdBackdrop').hidden = true;
  if (r.type === 'flow') {
    await selectFlow(r.id);
    const row = $(`.row[data-id="${r.id}"]`);
    if (row) row.scrollIntoView({ block: 'nearest' });
    return;
  }
  await r.run();
}

/* -------------------------------------------------------------- 快速 Mock */

const QK = { rule: null };

function openQuickMock(f) {
  QK.rule = fromFlowRule(f);
  $('#qkName').value = QK.rule.name || '';
  $('#qkStatus').value = QK.rule.status || 200;
  $('#qkDelay').value = QK.rule.delayMs || 0;
  $('#qkBody').value = QK.rule.body || '';
  $('#qkMatchLine').textContent = `匹配 ${f.method} ${f.host || ''}${QK.rule.urlMatch || ''}`;
  openModal('#modalQuick');
}

function quickPayload() {
  const r = QK.rule || {};
  return {
    name: $('#qkName').value.trim() || '未命名规则',
    note: '',
    enabled: true,
    method: r.method || '*',
    host: r.host || '',
    urlMatch: r.urlMatch || '',
    matchMode: 'contains',
    status: Number($('#qkStatus').value) || 200,
    delayMs: Math.max(0, Number($('#qkDelay').value) || 0),
    headers: r.headers || { 'content-type': 'application/json; charset=utf-8' },
    body: $('#qkBody').value,
    bodyType: 'auto',
  };
}

async function saveQuickMock() {
  try {
    await api('/api/rules', { method: 'POST', body: quickPayload() });
    closeModals();
    await loadRules();
    toast('规则已保存，立即生效');
  } catch (err) {
    toast('保存失败: ' + err.message);
  }
}

function quickToAdvanced() {
  const p = quickPayload();
  closeModals(true);
  loadRules().catch(() => {});
  const tab = openRuleTab(p, { fromWorkspace: true });
  if (tab) {
    tab.dirty = true;
    renderRuleTabs();
  }
  if (window.ReqLiteJSON) setTimeout(() => window.ReqLiteJSON.relayout(), 30);
}

/* ------------------------------------------------ 规则工作区交互绑定 */

function bindRuleWorkspace() {
  const form = $('#modalRule');
  if (form) {
    // 捕获模式：Monaco 的隐藏 textarea 也会触发 input，一并算作「未保存」
    form.addEventListener('input', markActiveTabDirty, true);
    form.addEventListener('change', markActiveTabDirty, true);
  }

  // 标签条与侧栏「打开的编辑器」共用同一套就近操作
  const onTabClick = (e) => {
    const close = e.target.closest('[data-rt-close]');
    if (close) { e.stopPropagation(); closeRuleTab(close.dataset.rtClose); return; }
    if (e.target.closest('[data-rt-add]')) { newRuleInDir(S.rulesDir); return; }
    const tab = e.target.closest('[data-rt-key]');
    if (tab) activateRuleTab(tab.dataset.rtKey);
  };
  $('#ruleTabs').addEventListener('click', onTabClick);
  $('#wsOpenList').addEventListener('click', onTabClick);

  $('#wsActExplorer').addEventListener('click', () => {
    const off = document.documentElement.dataset.wsSidebar === 'off';
    document.documentElement.dataset.wsSidebar = off ? 'on' : 'off';
    $('#wsActExplorer').classList.toggle('on', !!off);
  });
  $('#wsActSearch').addEventListener('click', () => $('#rulesSearch').focus());
  $('#wsActNew').addEventListener('click', () => newRuleInDir(S.rulesDir));
  $('#wsActCmd').addEventListener('click', openCmdPalette);
  $('#wsActHelp').addEventListener('click', () => {
    const d = $('#wsHelp');
    if (d) d.open = !d.open;
  });

  $('#wsQuickNew').addEventListener('click', () => newRuleInDir(S.rulesDir));
  $('#wsQuickImport').addEventListener('click', () => openJsonIO('import'));
  $('#wsQuickExport').addEventListener('click', () => openJsonIO('export'));

  // 目录 / 搜索变化时同步面包屑与状态栏
  $('#rulesSearch').addEventListener('input', updateWorkspaceChrome);
  const panel = $('#modalRules');
  if (panel) panel.addEventListener('click', (e) => {
    if (e.target.closest('#rtCrumbBack')) updateWorkspaceChrome();
  });
}

/* ------------------------------------------------------------ 新交互绑定 */

function bindSimpleUI() {
  // 筛选条默认收起 / 控制坞可隐藏：初始化按本地记忆还原
  try {
    setFiltersOpen(localStorage.getItem(FBAR_KEY) === '1', false);
    applyDock(localStorage.getItem(DOCK_KEY) === '1', false);
  } catch (_) {
    /* 隐私模式：用默认值 */
  }
  syncFilterDot();

  $('#btnFilters').addEventListener('click', (e) => {
    e.stopPropagation();
    setFiltersOpen(!!$('#filters').hidden);
  });
  $('#btnDock').addEventListener('click', () => applyDock(!$('#dock').hidden));
  $('#btnMoreAdvanced').addEventListener('click', (e) => {
    e.stopPropagation();
    toggleMoreAdvanced();
  });

  $('#btnMore').addEventListener('click', (e) => {
    e.stopPropagation();
    toggleMoreMenu('top');
  });

  function syncRailBadges() {
    const readCount = (id) => {
      const el = $(id);
      if (!el || el.hidden) return 0;
      const n = parseInt(el.textContent, 10);
      return Number.isFinite(n) ? n : 0;
    };
    const isOn = (id) => {
      const el = $(id);
      return !!(el && !el.hidden);
    };
    const setTag = (id, text) => {
      const el = $(id);
      if (!el) return;
      el.hidden = !text;
      el.textContent = text || '';
    };

    const rulesN = S.mockEnabled !== false ? (S.rules || []).filter((r) => r.enabled !== false).length : 0;
    const rb = $('#railRuleBadge');
    if (rb) {
      rb.hidden = rulesN === 0;
      rb.textContent = String(rulesN);
      rb.classList.toggle('on', rulesN > 0);
    }

    const netN = readCount('#netCount');
    const bpN = readCount('#bpCount');
    const mapN = readCount('#mapCount');
    const scN = readCount('#scriptCount');
    const rvOn = isOn('#rvDot');
    setTag('#rpNetState', netN ? `${netN} 条` : '');
    setTag('#rpBpState', bpN ? `${bpN} 条` : '');
    setTag('#rpMapState', mapN ? `${mapN} 条` : '');
    setTag('#rpScriptState', scN ? `${scN} 条` : '');
    setTag('#rpRvState', rvOn ? '运行中' : '');

    const activeIntercept = (netN > 0 ? 1 : 0) + (bpN > 0 ? 1 : 0) + (mapN > 0 ? 1 : 0) + (scN > 0 ? 1 : 0) + (rvOn ? 1 : 0);
    const ib = $('#railInterceptBadge');
    if (ib) {
      ib.hidden = activeIntercept === 0;
      ib.textContent = String(activeIntercept);
    }

    const alN = readCount('#alertCount');
    const colN = readCount('#colCount');
    const rdOn = isOn('#redactState');
    setTag('#rpAlertState', alN ? `${alN}` : '');
    setTag('#rpColState', colN ? `${colN} 列` : '');
    setTag('#rpRedactState', rdOn ? '已开启' : '');
    const ab = $('#railAlertBadge');
    if (ab) {
      ab.hidden = alN === 0;
      ab.textContent = String(alN);
    }
  }
  window.syncRailBadges = syncRailBadges;

  function bindRail() {
    const rail = $('#rail');
    if (!rail) return;
    const closePops = () => {
      for (const [pid, tid] of [['railPopIntercept', 'railIntercept'], ['railPopAnalyze', 'railAnalyze']]) {
        const p = $('#' + pid);
        if (p) p.hidden = true;
        const t = $('#' + tid);
        if (t) t.setAttribute('aria-expanded', 'false');
      }
    };
    const togglePop = (popId, btnId) => {
      const pop = $('#' + popId);
      const btn = $('#' + btnId);
      if (!pop || !btn) return;
      const open = pop.hidden;
      closePops();
      if (open) {
        syncRailBadges();
        pop.hidden = false;
        btn.setAttribute('aria-expanded', 'true');
      }
    };

    $('#railTraffic')?.addEventListener('click', () => {
      closePops();
      if ($$('.modal').some((m) => !m.hidden)) requestCloseModals();
    });
    $('#railRules')?.addEventListener('click', () => {
      closePops();
      $('#btnRules')?.click();
    });
    $('#railIntercept')?.addEventListener('click', (e) => {
      e.stopPropagation();
      togglePop('railPopIntercept', 'railIntercept');
    });
    $('#railAnalyze')?.addEventListener('click', (e) => {
      e.stopPropagation();
      togglePop('railPopAnalyze', 'railAnalyze');
    });
    $('#railCa')?.addEventListener('click', () => {
      closePops();
      $('#btnCa')?.click();
    });
    $('#railTheme')?.addEventListener('click', () => {
      $('#btnTheme')?.click();
    });
    $('#railSettings')?.addEventListener('click', () => {
      closePops();
      $('#btnSettings')?.click();
    });

    rail.addEventListener('click', (e) => {
      const item = e.target.closest('[data-rail-go]');
      if (!item) return;
      const targetId = item.dataset.railGo;
      closePops();
      if (targetId) $('#' + targetId)?.click();
    });

    $('#stNav')?.addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-st-tab]');
      if (!btn) return;
      selectSettingsTab(btn.dataset.stTab);
    });

    $('#certPlatTabs')?.addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-plat]');
      if (!btn) return;
      const plat = btn.dataset.plat;
      $$('#certPlatTabs button[data-plat]').forEach((b) => b.classList.toggle('on', b.dataset.plat === plat));
      $$('#certGuide [data-plat-pane]').forEach((p) => p.classList.toggle('on', p.dataset.platPane === plat));
    });

    $('#certGuide')?.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-guide-copy]');
      if (!btn) return;
      const kind = btn.dataset.guideCopy;
      if (kind === 'url') copyText(`http://${addrFull(currentAddr())}/`, '已复制证书安装链接');
      else if (kind === 'mac') copyText($('#caCmdMac')?.textContent.trim() || '', '已复制 macOS 信任命令');
      else if (kind === 'win') copyText($('#caCmdWin')?.textContent.trim() || '', '已复制 Windows 信任命令');
      else if (kind === 'deb') copyText($('#caCmdDeb')?.textContent.trim() || '', '已复制 Debian/Ubuntu 命令');
      else if (kind === 'arch') copyText($('#caCmdArch')?.textContent.trim() || '', '已复制 Arch/Fedora 命令');
    });

    $('#wsMockEnabled')?.addEventListener('change', async (e) => {
      const next = !!e.target.checked;
      try {
        const cfg = await api('/api/config', { method: 'PUT', body: { mockEnabled: next } });
        S.mockEnabled = cfg.mockEnabled !== false;
        renderDock();
        toast(S.mockEnabled ? 'Mock 已开启' : 'Mock 已关闭：所有规则临时旁路，规则内容不受影响');
      } catch (err) {
        e.target.checked = S.mockEnabled !== false;
        toast('操作失败: ' + err.message);
      }
    });

    const bulkToggleRules = async (enabled) => {
      const q = ruleQuery();
      const targets = S.rules.filter((r) => ruleInDir(r, S.rulesDir) && ruleMatches(r, q) && !!r.enabled !== enabled);
      if (!targets.length) {
        toast(enabled ? '当前列表规则已全部启用' : '当前列表规则已全部停用');
        return;
      }
      try {
        await Promise.all(targets.map((r) => api('/api/rules/' + r.id, { method: 'PUT', body: { enabled } })));
        await loadRules();
        toast(enabled ? `已启用 ${targets.length} 条规则` : `已停用 ${targets.length} 条规则`);
      } catch (err) {
        toast('批量操作失败: ' + err.message);
      }
    };
    $('#rulesEnableAll')?.addEventListener('click', () => bulkToggleRules(true));
    $('#rulesDisableAll')?.addEventListener('click', () => bulkToggleRules(false));

    // 监听既有角标 DOM 变化，自动同步到左侧导航栏，避免遗漏任何异步更新点
    const obs = new MutationObserver(() => syncRailBadges());
    for (const id of ['#netCount', '#bpCount', '#mapCount', '#scriptCount', '#rvDot', '#alertCount', '#colCount', '#redactState', '#ruleCount']) {
      const el = $(id);
      if (el) obs.observe(el, { attributes: true, childList: true, characterData: true, subtree: true });
    }
    syncRailBadges();
  }
  $('#moreMenu').addEventListener('click', (e) => {
    // 外观类与排序可以连续点（点完还想翻个方向），不收菜单；打开弹窗的类目点完即收
    const keep = e.target.closest('#fontDown, #fontUp, #fontVal, #btnTheme, #btnLang, #btnDock, #sortCtl, #btnMoreAdvanced');
    if (!keep) toggleMoreMenu('top', false);
  });

  document.addEventListener('click', (e) => {
    if (!e.target.closest('#moreWrap')) {
      const m = $('#moreMenu');
      if (m && !m.hidden) toggleMoreMenu('top', false);
    }
    if (!e.target.closest('#filterMoreWrap')) {
      const m = $('#filterMoreMenu');
      if (m && !m.hidden) toggleMoreMenu('filter', false);
    }
    if (!e.target.closest('#flowMoreMenu') && !e.target.closest('#btnFlowMore')) {
      const m = $('#flowMoreMenu');
      if (m && !m.hidden) {
        m.hidden = true;
        const t = $('#btnFlowMore');
        if (t) t.setAttribute('aria-expanded', 'false');
      }
    }
    if (!e.target.closest('#rail')) {
      for (const [pid, tid] of [['railPopIntercept', 'railIntercept'], ['railPopAnalyze', 'railAnalyze']]) {
        const p = $('#' + pid);
        if (p && !p.hidden) {
          p.hidden = true;
          const t = $('#' + tid);
          if (t) t.setAttribute('aria-expanded', 'false');
        }
      }
    }
    if (!e.target.closest('#colPickerWrap')) {
      const m = $('#colPickerMenu');
      if (m && !m.hidden) {
        m.hidden = true;
        $('#btnColPicker')?.setAttribute('aria-expanded', 'false');
      }
    }
    if (!e.target.closest('#ctxMenu') && !e.target.closest('[data-net-app], #actNet, [data-op="menu"]')) closeCtxMenu();
  });

  bindRail();

  $('#ctxMenu').addEventListener('click', async (e) => {
    const rt = e.target.closest('[data-rt]');
    if (rt) {
      closeCtxMenu();
      await treeOp(rt.dataset.rt, {
        dataset: {
          path: rt.dataset.rtPath,
          type: rt.dataset.rtType,
          id: rt.dataset.rtRuleId,
          ruleId: rt.dataset.rtRuleId,
        },
      });
      return;
    }
    const ns = e.target.closest('[data-net-set]');
    if (ns) {
      closeCtxMenu();
      await setNetMode(ns.dataset.netMatch, ns.dataset.netSet);
      return;
    }
    const cmd = e.target.closest('[data-cmd]');
    if (cmd) {
      const id = cmd.dataset.id;
      const action = cmd.dataset.cmd;
      closeCtxMenu();
      if (id) await selectFlow(id);
      const map = {
        replay: '#actReplay',
        quickmock: '#actMock',
        curl: '#actCurl',
        star: '#actStar',
      };
      if (map[action]) $(map[action])?.click();
      else if (action === 'note') openNotePanel(id);
      else if (action === 'pin') togglePin(id);
      else if (action === 'network') openNetwork();
      else if (action === 'export') exportFlows('har');
    }
  });

  $('#cmdInput').addEventListener('input', (e) => {
    cmdActive = 0;
    renderCmdList(e.target.value);
  });
  $('#cmdInput').addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      cmdActive = Math.max(
        0,
        Math.min(cmdResults.length - 1, cmdActive + (e.key === 'ArrowDown' ? 1 : -1))
      );
      renderCmdList($('#cmdInput').value);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      runCmdIndex(cmdActive);
    }
  });
  $('#cmdList').addEventListener('click', (e) => {
    const it = e.target.closest('[data-cmd-index]');
    if (it) runCmdIndex(Number(it.dataset.cmdIndex));
  });
  $('#cmdBackdrop').addEventListener('click', (e) => {
    if (e.target === $('#cmdBackdrop')) $('#cmdBackdrop').hidden = true;
  });

  $('#qkSave').addEventListener('click', saveQuickMock);
  $('#qkAdvanced').addEventListener('click', quickToAdvanced);
  syncFilterMore();
}

async function init() {
  detailEmptyHtml = $('#detail').innerHTML;
  const savedTheme = localStorage.getItem('reqlite-theme');
  if (savedTheme) document.documentElement.dataset.theme = savedTheme;
  /* 字号：用户调过的按所选百分比保留（相对新基准），没调过用新默认（旧默认的 80%） */
  if (!localStorage.getItem(SCALE_MIGRATED)) {
    const storedScale = Number(localStorage.getItem(SCALE_KEY));
    if (Number.isFinite(storedScale) && storedScale > 0) {
      // 旧存值是相对旧基准 1.3 的绝对值 → 换算成用户当时看到的百分比，再套新基准
      localStorage.setItem(SCALE_KEY, String((storedScale / 1.3) * SCALE_BASE));
    }
    localStorage.setItem(SCALE_MIGRATED, '1');
  }
  applyScale(Number(localStorage.getItem(SCALE_KEY)) || SCALE_BASE, false);
  ICONS().mount();
  if (window.ReqLiteJSON) {
    window.ReqLiteJSON.setTheme(savedTheme === 'light' ? 'light' : 'dark');
    mountEditorsOnce();
    // 本地 4.6MB，预热一下，打开规则弹窗时不用等
    window.ReqLiteJSON.ready().catch(() => {});
  }
  syncSideForViewport();
  applyPaneWidths();
  applyColumnWidths();
  bind();
  bindDock();
  // 刷新后把上次的排序 / 搜正文状态画回界面（S 里已经从 localStorage 恢复了）
  syncSortUi();
  await loadStatus();
  loadLocalProxy(); // 只读探测，不阻塞首屏
  // 顶栏那个「本机已接管 / 未接管」会漂：系统代理可能被 Clash / VPN / 终端命令改掉，
  // 另一个窗口也可能刚点过。每 10 秒轻量对一次，切回窗口时立刻再对一次。
  setInterval(() => loadLocalProxy({ silent: true }), 10000);
  window.addEventListener('focus', () => loadLocalProxy({ silent: true }));
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) loadLocalProxy({ silent: true });
  });
  loadCaStatus(); // 预热证书状态卡：用户点开证书页时不用再等检测
  await loadTlsFailures();
  await loadPassthrough(); // 白名单角标 + 管理列表（服务端持久化）
  await loadFlows(); // 内部 renderList 会一并渲染置顶的诊断行
  await loadRules();
  await Promise.all([loadFacets(), loadBookmarks(), loadHistory()]);
  renderChips();
  NARROW.addEventListener('change', () => {
    syncSideForViewport();
    applyPaneWidths();
    syncSideHeadOffset();
  });
  window.addEventListener('resize', applyPaneWidths);
  // 筛选「更多」是 fixed 定位，窗口缩放或筛选条横向滚动后会和触发器脱钩，直接收起
  window.addEventListener('resize', () => toggleMoreMenu('filter', false));
  $('#filters').addEventListener('scroll', () => toggleMoreMenu('filter', false), { passive: true });
  setInterval(loadStatus, 5000);
  maybeShowWelcome();
}

init();
