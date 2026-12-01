'use strict';

/**
 * 自检：自动跳过解密的误伤防护（v1.7.1）
 * ---------------------------------------------------------------------------
 * 纯 Node，不连本地服务、不碰用户真实数据目录、不改系统代理。
 *
 * 背景：v1.7.0 里「解密成功过」的域名只存在内存，重启即失忆；而「跳过解密」
 * 白名单却落盘且永不自愈。结果正常域名在重启后被当成生面孔，几次偶发
 * TLS handshake timeout 就被永久拉黑，且命中后静默透传、连一行 flow 都不记，
 * 用户只能看到「请求凭空消失」。
 *
 * 覆盖：
 *  1. okHosts 落盘 + 重启恢复（根因）
 *  2. idle → 会话级跳过，不写 config.passthrough、不落盘
 *  3. 强信号（untrusted 等）仍落盘固化（回归保护）
 *  4. 批量熔断：短时大量强信号降级为会话级
 *  5. 失败计数时间窗口：跨窗口归零
 *  6. 重启后重建 auto 规则诊断行（可见性）
 *  7. 「重新尝试解密」连带清掉会话级跳过
 *  8. okHosts 跨重启保留 → 正常域名不再被 idle 误判
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { ProxyServer, shouldSkipIdle, TLS_FAIL_WINDOW_MS, AUTO_SKIP_BURST_MAX } = require('../src/proxy');
const { savePersistedConfig } = require('../src/user-config');

const checks = [];
const push = (name, ok, extra) => checks.push([name, Boolean(ok), extra || '']);
const mk = (config) => new ProxyServer({ config });

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ireq-autoskip-'));
try {
  /* ---------------------------------------------------- 1. okHosts 持久化 */
  {
    const cfg = {
      passthrough: [],
      passthroughMeta: {},
      okHosts: {
        'api-fat.zzx.cdyanhezi.cn': 1796002806252,
        'ok.example.com': 1796002806253,
        '': 123,
        'bad.example.com': 0,
      },
    };
    savePersistedConfig(tmp, cfg);
    const disk = JSON.parse(fs.readFileSync(path.join(tmp, 'config.json'), 'utf8'));
    push('okHosts 落盘且过滤空/无效项',
      disk.okHosts && Object.keys(disk.okHosts).length === 2 && !!disk.okHosts['api-fat.zzx.cdyanhezi.cn'],
      JSON.stringify(disk.okHosts));
    push('落盘不丢原有 passthrough / meta',
      Array.isArray(disk.passthrough) && !!disk.passthroughMeta);

    const p = mk({ ...disk });
    push('重启后 _okHosts 从配置恢复',
      p._okHosts.has('api-fat.zzx.cdyanhezi.cn') && p._okHosts.has('ok.example.com'),
      `size=${p._okHosts.size}`);
    push('恢复后正常域名不再被 idle 误判',
      shouldSkipIdle({ reason: 'idle', count: 9 }, p._okHosts.has('api-fat.zzx.cdyanhezi.cn')) === false);
    push('从未成功过的域名仍按原阈值判定',
      shouldSkipIdle({ reason: 'idle', count: 3 }, false) === true &&
        shouldSkipIdle({ reason: 'idle', count: 2 }, false) === false);
  }

  /* ------------------------------------- 2. idle 只做会话级、绝不固化 */
  {
    const cfg = { passthrough: [], passthroughMeta: {} };
    const p = mk(cfg);
    const ret = p.autoSkipDecrypt('idle.test', { reason: 'idle', count: 3, error: 'TLS handshake timeout' });
    push('idle 自动跳过返回 true', ret === true);
    push('idle 不写 config.passthrough', !cfg.passthrough.includes('idle.test'), JSON.stringify(cfg.passthrough));
    push('idle 不写 passthroughMeta.auto', !cfg.passthroughMeta['idle.test']);
    push('idle 进会话级集合', p._sessionSkip.has('idle.test'));
    push('idle 命中后 _shouldDecrypt 走 passthrough',
      p._shouldDecrypt('idle.test', 443, '127.0.0.1', '').reason === 'passthrough');
    savePersistedConfig(tmp, cfg);
    const disk = JSON.parse(fs.readFileSync(path.join(tmp, 'config.json'), 'utf8'));
    push('idle 落盘后白名单仍为空', !disk.passthrough || !disk.passthrough.includes('idle.test'));
    // 新实例 = 重启：会话级跳过必须消失
    const p2 = mk({ passthrough: [], passthroughMeta: {} });
    push('重启后会话级跳过自动消失', !p2._sessionSkip.has('idle.test'));
  }

  /* -------------------------------- 3. 强信号仍落盘固化（回归保护） */
  {
    const cfg = { passthrough: [], passthroughMeta: {} };
    const p = mk(cfg);
    p.autoSkipDecrypt('pin.test', { reason: 'untrusted', count: 2, error: 'unable to verify' });
    push('untrusted 仍写白名单', cfg.passthrough.includes('pin.test'));
    push('untrusted 带 auto 元数据', cfg.passthroughMeta['pin.test'] &&
      cfg.passthroughMeta['pin.test'].auto === true && cfg.passthroughMeta['pin.test'].reason === 'untrusted');
    push('untrusted 不进会话级集合', !p._sessionSkip.has('pin.test'));
  }

  /* -------------------------------------------- 4. 批量熔断 */
  {
    const cfg = { passthrough: [], passthroughMeta: {} };
    const p = mk(cfg);
    let burstEvent = null;
    p.on('passthrough-burst', (e) => { burstEvent = e; });
    const hosts = [];
    for (let i = 0; i < AUTO_SKIP_BURST_MAX + 1; i++) {
      const h = `burst${i}.test`;
      hosts.push(h);
      p.autoSkipDecrypt(h, { reason: 'untrusted', count: 2 });
    }
    const last = hosts[hosts.length - 1];
    push('熔断前 N 个仍正常固化',
      cfg.passthrough.length === AUTO_SKIP_BURST_MAX, `固化 ${cfg.passthrough.length}`);
    push('超过上限的那个降级为会话级',
      !cfg.passthrough.includes(last) && p._sessionSkip.has(last));
    push('熔断事件带冷却信息', !!burstEvent && burstEvent.pausedUntil > Date.now(),
      burstEvent ? `count=${burstEvent.count}` : 'no event');
    // 冷却期内即便强信号也不再固化
    p.autoSkipDecrypt('during.cooldown.test', { reason: 'untrusted', count: 2 });
    push('冷却期内不再固化', !cfg.passthrough.includes('during.cooldown.test') &&
      p._sessionSkip.has('during.cooldown.test'));
  }

  /* ---------------------------------- 5. 失败计数时间窗口 */
  {
    const cfg = { passthrough: [], passthroughMeta: {} };
    const p = mk(cfg);
    const err = new Error('read ECONNRESET'); // reset 不在自动跳过原因里，只累计不固化
    p._noteTlsFailure('win.test', 443, err);
    p._noteTlsFailure('win.test', 443, err);
    const rec = p.tlsFailures.get('win.test');
    push('同一窗口内失败累加', rec && rec.count === 2, JSON.stringify(rec && { c: rec.count }));
    rec.windowStart = Date.now() - TLS_FAIL_WINDOW_MS - 1000;
    p._noteTlsFailure('win.test', 443, err);
    push('跨窗口失败计数归零重算', rec.count === 1, `count=${rec.count}`);
    push('时间窗口是有限值', TLS_FAIL_WINDOW_MS > 0 && TLS_FAIL_WINDOW_MS <= 10 * 60 * 1000,
      String(TLS_FAIL_WINDOW_MS));
  }

  /* ------------------------- 6. 重启后重建 auto 规则诊断行 */
  {
    const at = Date.now() - 60000;
    const cfg = {
      passthrough: ['auto.test', 'manual.test'],
      passthroughMeta: {
        'auto.test': { auto: true, reason: 'untrusted', at, error: 'unable to verify' },
        'manual.test': { source: 'settings', addedAt: at },
      },
    };
    const p = mk(cfg);
    const n = p.restoreAutoSkipDiagnostics();
    const diag = p.diagnostics().tlsFailures;
    const row = diag.find((f) => f.host === 'auto.test');
    push('只重建 auto 规则', n === 1, `n=${n}`);
    push('重建行带 skipped / 原因 / 恢复标记', !!row && row.skipped === true &&
      row.reason === 'untrusted' && row.restored === true);
    push('手动规则不生成诊断行', !diag.some((f) => f.host === 'manual.test'));
    push('重复调用不重复插入', p.restoreAutoSkipDiagnostics() === 0);
  }

  /* ------------------- 7. 重新尝试解密连带清会话级跳过 */
  {
    const cfg = { passthrough: [], passthroughMeta: {} };
    const p = mk(cfg);
    p.autoSkipDecrypt('retry.test', { reason: 'idle', count: 3 });
    p.tlsFailures.set('retry.test', { host: 'retry.test', count: 3, skipped: true });
    p.clearTlsFailures('retry.test');
    push('clearTlsFailures 连带清会话级跳过', !p._sessionSkip.has('retry.test'));
    push('清完后 _shouldDecrypt 不再命中 passthrough',
      p._shouldDecrypt('retry.test', 443, '127.0.0.1', '').reason !== 'passthrough');
    // 子域规则
    p.autoSkipDecrypt('a.sub.test', { reason: 'idle', count: 3 });
    p.clearSessionSkip('sub.test');
    push('clearSessionSkip 支持父域规则', !p._sessionSkip.has('a.sub.test'));
  }

  /* ------------- 8. _noteOkHost 写回 config.okHosts 并只在新域名发事件 */
  {
    const cfg = { passthrough: [], passthroughMeta: {} };
    const p = mk(cfg);
    let events = 0;
    p.on('ok-hosts', () => { events += 1; });
    p._noteOkHost('Ok.Flow.Test');
    p._noteOkHost('ok.flow.test');
    p._noteOkHost('another.flow.test');
    push('成功解密写回 config.okHosts（域名归一化为小写）',
      !!cfg.okHosts && !!cfg.okHosts['ok.flow.test'] && !cfg.okHosts['Ok.Flow.Test'] &&
        !!cfg.okHosts['another.flow.test']);
    push('只在出现新域名时发落盘事件', events === 2, `events=${events}`);
    savePersistedConfig(tmp, cfg);
    const disk = JSON.parse(fs.readFileSync(path.join(tmp, 'config.json'), 'utf8'));
    push('写回的 okHosts 能落盘', !!(disk.okHosts && disk.okHosts['ok.flow.test']));
  }
} finally {
  try {
    fs.rmSync(tmp, { recursive: true, force: true });
  } catch (_) {
    /* 临时目录清理失败不影响断言 */
  }
}

let fail = 0;
for (const [name, ok, extra] of checks) {
  console.log(`${ok ? '✅' : '❌'} ${name}${extra ? '  ' + extra : ''}`);
  if (!ok) fail++;
}
console.log(`\n${checks.length - fail}/${checks.length} 项通过`);
process.exitCode = fail ? 1 : 0;
