// Reads decisions and rules from another system the way the owner described it on the screen. Nothing about a particular system is fixed here.
const { q, tx } = require('./_db'), out = require('./_out');
const at = (o, p) => !p ? undefined : p.split('.').reduce((x, k) => x == null ? undefined : x[k], o);
const str = v => v == null ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v);
const time = v => { const n = typeof v === 'number' ? (v < 1e11 ? v * 1000 : v) : /^\d+$/.test(v) ? time(Number(v)) : Date.parse(v); return Number.isFinite(n) && n > 0 && n < 8.64e15 ? Math.round(n) : null; };
const PATHS = ['listAt', 'nextAt', 'moreAt', 'id', 'time', 'outcome', 'version', 'step', 'case', 'hitsAt', 'rule', 'result', 'rulesAt', 'ruleId', 'ruleReason', 'ruleAction', 'gnm', 'sheet', 'cell'];
function check(c) {
  const o = { connection: str(c.connection), eventsPath: str(c.eventsPath).trim(), registryPath: str(c.registryPath).trim(), cursorParam: str(c.cursorParam).trim(), pass: str(c.pass).trim(), limit: Math.round(Number(c.limit) || 200), zones: {} };
  for (const k of PATHS) { o[k] = str(c[k]).trim(); if (!/^[\w.$-]*$/.test(o[k]) || /(^|\.)(__proto__|constructor|prototype)(\.|$)/.test(o[k])) throw new Error(`Đường dẫn trường không hợp lệ: ${o[k]}`); }
  for (const [k, v] of Object.entries(c.zones ?? {})) { if (![1, 2, 3].includes(Number(v))) throw new Error('Vùng chỉ nhận 1, 2 hoặc 3'); o.zones[k] = Number(v); }
  for (const [k, name] of [['connection', 'kết nối'], ['eventsPath', 'đường dẫn đọc quyết định'], ['listAt', 'danh sách quyết định'], ['id', 'mã sự kiện'], ['time', 'thời điểm'], ['outcome', 'kết quả']]) if (!o[k]) throw new Error('Chưa khai báo ' + name);
  if (o.limit < 1 || o.limit > 1000) throw new Error('Số quyết định mỗi lần đọc phải từ 1 đến 1000');
  return o;
}
function decision(c, e) {
  const d = { id: str(at(e, c.id)), at: time(at(e, c.time)), outcome: str(at(e, c.outcome)), version: str(at(e, c.version)), step: str(at(e, c.step)), case_ref: str(at(e, c.case)) }, raw = at(e, c.hitsAt);
  if (!d.id || !d.at || !d.outcome) throw new Error(`Một quyết định thiếu ${!d.id ? 'mã sự kiện' : !d.at ? 'thời điểm' : 'kết quả'}. Kiểm tra lại phần khai báo trường`);
  d.zone = c.zones[d.outcome] ?? null; d.raw = Array.isArray(raw) ? raw : []; d.hits = d.raw.map(h => ({ rule: str(at(h, c.rule)), result: str(at(h, c.result)) })).filter(h => h.rule && h.result !== c.pass);
  return d;
}
const rules = (c, r) => { const l = at(r, c.rulesAt); return (Array.isArray(l) ? l : []).map(x => ({ rule: str(at(x, c.ruleId)), reason: str(at(x, c.ruleReason)), action: str(at(x, c.ruleAction)), gnm: str(at(x, c.gnm)), sheet: str(at(x, c.sheet)), cell: str(at(x, c.cell)) })).filter(x => x.rule); };
async function fetch_(link, path) {
  const r = await out.get(link.baseUrl, path, link.headers);
  if (r.status !== 200) throw new Error(`HTTP ${r.status}` + (r.status === 401 || r.status === 403 ? ': hệ thống kia không nhận khoá' : r.status === 404 ? ': không có đường dẫn này' : r.status >= 300 && r.status < 400 ? ': bị chuyển hướng, thường là do lớp đăng nhập phía trước' : ''));
  if (r.json == null) throw new Error('Hệ thống kia không trả về JSON'); return r.json;
}
const page = (c, cursor) => { const u = new URL('http://x' + c.eventsPath); u.searchParams.set('limit', c.limit); if (c.cursorParam && cursor) u.searchParams.set(c.cursorParam, cursor); return u.pathname + u.search; };
async function peek(c, link) {
  const r = await fetch_(link, page({ ...c, limit: 5 }, '')), l = at(r, c.listAt); if (!Array.isArray(l)) throw new Error(`Không thấy danh sách ở "${c.listAt}"`);
  const reg = c.registryPath ? rules(c, await fetch_(link, c.registryPath)) : [];
  return { events: l.slice(0, 5).map(e => { const { raw, ...d } = decision(c, e); return d; }), sample: l[0] ?? null, rules: reg.length, placed: reg.filter(x => x.gnm).length };
}
/** Goes on from where the last read stopped. `budget`: how long one visit may read. */
async function pull(name, linkOf, budget = 8000) {
  const now = Date.now(), [s] = await q('update snm_source set busy_until = $2 where name = $1 and busy_until < $3 returning config, cursor, registry_ms', [name, now + 45000, now]);
  if (!s) return { busy: true };
  const c = s.config; let cursor = s.cursor, got = 0, more = true, error = null;
  try {
    const link = await linkOf(c.connection);
    if (c.registryPath && now - (Number(s.registry_ms) || 0) > 60000) await q('update snm_source set registry = $2, registry_ms = $3 where name = $1', [name, JSON.stringify(rules(c, await fetch_(link, c.registryPath))), now]);
    while (more && Date.now() - now < budget) {
      const r = await fetch_(link, page(c, cursor)), l = at(r, c.listAt); if (!Array.isArray(l)) throw new Error(`Không thấy danh sách ở "${c.listAt}"`);
      const ds = l.map(e => decision(c, e)), next = c.nextAt ? str(at(r, c.nextAt)) : '', one = [...new Map(ds.map(d => [d.id, d])).values()];
      // the decisions and the place to go on from are saved together: a stop in between loses nothing and doubles nothing
      await tx(async t => {
        if (one.length) {
          await t('delete from snm_hit where source = $1 and event_id = any($2)', [name, one.map(d => d.id)]);
          await t(`insert into snm_decision select $1, x.id, x.at, x.version, x.step, x.case_ref, x.outcome, x.zone, x.raw from jsonb_to_recordset($2::jsonb) x(id text, at bigint, version text, step text, case_ref text, outcome text, zone int, raw jsonb)
            on conflict (source, event_id) do update set at_ms = excluded.at_ms, version = excluded.version, step = excluded.step, case_ref = excluded.case_ref, outcome = excluded.outcome, zone = excluded.zone, hits = excluded.hits`, [name, JSON.stringify(one)]);
          await t('insert into snm_hit select $1, x.id, h.rule, h.result, x.step, x.at from jsonb_to_recordset($2::jsonb) x(id text, step text, at bigint, hits jsonb), jsonb_to_recordset(x.hits) h(rule text, result text) on conflict do nothing', [name, JSON.stringify(one.map(({ raw, ...d }) => d))]);
        }
        if (next) await t('update snm_source set cursor = $2 where name = $1', [name, next]);
      });
      got += one.length; more = c.moreAt ? at(r, c.moreAt) === true && next !== '' && next !== cursor : false; if (next) cursor = next;
    }
  } catch (e) { error = e.message; }
  await q('update snm_source set busy_until = 0, error = $2, read_ms = case when $2::text is null then $3 else read_ms end where name = $1', [name, error, Date.now()]);
  return { got, more: more && !error, error };
}
module.exports = { check, peek, pull };
