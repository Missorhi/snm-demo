// Numbers for the screen, and rules whose share moved more than chance explains.
const { q } = require('./_db'), DAY = 864e5;
/** Share of the decisions of one step, recent days against the days before them. |z| above 4: fewer than 1 in 10,000 by chance, so that a hundred rules looked at every day do not cry wolf. */
function moved(n1, t1, n0, t0) {
  if (t1 < 20 || t0 < 20) return null;
  const a = n1 / t1, b = n0 / t0, p = (n1 + n0) / (t1 + t0), sd = Math.sqrt(p * (1 - p) * (1 / t1 + 1 / t0)), z = sd ? (a - b) / sd : 0;
  return Math.abs(z) > 4 && Math.abs(a - b) >= .03 ? { now: a, before: b, z: Math.round(z * 10) / 10 } : null;
}
async function live(name, days) {
  const now = Date.now(), [s] = await q('select config, read_ms, error, registry, registry_ms from snm_source where name = $1', [name]); if (!s) return null;
  const from = now - days * DAY, cut = now - 7 * DAY, base = now - 35 * DAY;
  const [byDay, versions, rules, last, steps, seen, outcomes] = await Promise.all([
    q(`select to_char(to_timestamp(at_ms / 1000.0) at time zone 'Asia/Ho_Chi_Minh', 'YYYY-MM-DD') as day, coalesce(zone, 0) as zone, count(*)::int as n from snm_decision where source = $1 and at_ms >= $2 group by 1, 2 order by 1`, [name, from]),
    q('select version, count(*)::int as n, min(at_ms)::float8 as first, max(at_ms)::float8 as last from snm_decision where source = $1 and at_ms >= $2 group by 1 order by 4 desc limit 5', [name, from]),
    q('select rule_id, result, count(*)::int as n from snm_hit where source = $1 and at_ms >= $2 group by 1, 2', [name, from]),
    q('select event_id, at_ms::float8 as at, version, step, outcome, zone, hits from snm_decision where source = $1 order by at_ms desc limit 30', [name]),
    q('select step, (at_ms >= $2) as recent, count(*)::int as n from snm_decision where source = $1 and at_ms >= $3 group by 1, 2', [name, cut, base]),
    q('select rule_id, step, (at_ms >= $2) as recent, count(*)::int as n from snm_hit where source = $1 and at_ms >= $3 group by 1, 2, 3', [name, cut, base]),
    q('select outcome, step, (at_ms >= $2) as recent, count(*)::int as n from snm_decision where source = $1 and at_ms >= $3 group by 1, 2, 3', [name, cut, base]),
  ]);
  const total = {}; for (const r of steps) (total[r.step] ??= [0, 0])[r.recent ? 0 : 1] = r.n;
  const pair = (rows, id) => { const m = new Map(); for (const r of rows) { const k = JSON.stringify([r[id], r.step]), v = m.get(k) ?? [0, 0]; v[r.recent ? 0 : 1] = r.n; m.set(k, v); } return [...m]; };
  const place = new Map((s.registry ?? []).map(r => [r.rule, r])), alerts = [];
  for (const [kind, rows, id] of [['outcome', outcomes, 'outcome'], ['rule', seen, 'rule_id']]) for (const [k, [a, b]] of pair(rows, id)) {
    const [what, step] = JSON.parse(k), t = total[step] ?? [0, 0], x = moved(a, t[0], b, t[1]); if (x) alerts.push({ kind, what, step, ...x, place: place.get(what) ?? null });
  }
  alerts.sort((a, b) => Math.abs(b.z) - Math.abs(a.z));
  const count = new Map(); for (const r of rules) { const v = count.get(r.rule_id) ?? {}; v[r.result] = r.n; count.set(r.rule_id, v); }
  return {
    source: name, read_ms: Number(s.read_ms) || null, error: s.error, days, total: byDay.reduce((n, r) => n + r.n, 0), byDay, versions, alerts: alerts.slice(0, 12),
    rules: [...new Set([...place.keys(), ...count.keys()])].map(r => ({ ...(place.get(r) ?? { rule: r, gnm: '', sheet: '', cell: '', reason: '', action: '', gone: true }), counts: count.get(r) ?? {} })), last,
  };
}
module.exports = { live, moved };
