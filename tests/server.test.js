// The whole SNM server against a stand-in for another system. Needs an EMPTY test database: DATABASE_URL=... node tests/server.test.js
const http = require('http'), assert = require('assert'), { spawn, execFileSync } = require('child_process'), path = require('path'), ROOT = path.join(__dirname, '..');
const SECRET = 's'.repeat(32), PW = 'mat-khau-dai-1', B = 'http://127.0.0.1:18098', events = [], asked = []; let down = false, moreRules = [];
const DAY = 864e5, now = Date.now(); let n = 0;
const add = (at, outcome, hits, version = '4') => events.push({ event_id: 'e' + n++, occurred_at_ms: at, case_ref_hash: 'c' + n, flow_version: version, step: 'KNOCKOUT', outcome, hits: hits.map(([rule_id, result]) => ({ rule_id, result })) });
// thirty days in which one rule wakes up a week ago, as the device flag did on 30 October
for (let d = 30; d >= 0; d--) for (let i = 0; i < 20; i++) { const loud = d < 7 && i < 6; add(now - d * DAY - i * 1000 - 5000, loud ? 'Reject' : i === 19 ? 'Hold' : 'Approved', [['Eligibility.R1', 'PASS'], ['CL.R1', loud ? 'FAIL' : 'PASS'], ['CL.ELSE', 'BIND']]); }
const other = http.createServer((q, r) => {
  const u = new URL(q.url, 'http://x'); asked.push([q.method, u.pathname, u.search]); r.setHeader('content-type', 'application/json');
  if (q.headers['x-bypass'] !== 'WALL-SECRET') { r.statusCode = 307; r.setHeader('location', '/login'); return r.end(); } if (q.headers.authorization !== 'Bearer READ-SECRET') { r.statusCode = 401; return r.end('{}'); } if (down) { r.statusCode = 500; return r.end('{}'); }
  if (u.pathname.endsWith('/registry')) return r.end(JSON.stringify({ rules: [{ rule_id: 'CL.R1', reason_code: 'EKO.CL.CRITICAL', action: 'Reject', mfm: { gnm: 'GNM Risk', sheet: 'SCI', cell: 'D12' } }, { rule_id: 'Eligibility.R1', reason_code: 'AGE', action: 'Reject' }, ...moreRules] }));
  if (u.pathname.endsWith('/events')) { const from = Number(u.searchParams.get('after') || 0), l = events.slice(from, from + Number(u.searchParams.get('limit'))); return r.end(JSON.stringify({ events: l, next: String(from + l.length), more: from + l.length < events.length })); }
  r.statusCode = 404; r.end('{}');
}).listen(18097, '127.0.0.1');
const start = async (env = {}) => { const p = spawn('node', [ROOT + '/server.js'], { env: { ...process.env, PORT: '18098', SNM_SECRET: SECRET, SNM_ALLOW_LOCAL: '1', ...env }, stdio: ['ignore', 'ignore', 'inherit'] }); for (let i = 0; i < 60; i++) { try { await fetch(B + '/api/status'); return p; } catch { await new Promise(r => setTimeout(r, 100)); } } throw new Error('not up'); };
const who = () => { let cookie = ''; const c = async (m, p, b, h = {}) => { const r = await fetch(B + '/api/' + p, { method: m, headers: { 'content-type': 'application/json', 'x-snm': '1', cookie, ...h }, body: b && JSON.stringify(b) }); const s = r.headers.get('set-cookie'); if (s) { cookie = s.split(';')[0]; c.set = s; } return [r.status, await r.json()]; }; c.ok = async (...a) => { const [s, r] = await c(...a); assert.strictEqual(s, 200, JSON.stringify([a, r])); return r; }; return c; };
const sql = q => execFileSync('psql', [process.env.DATABASE_URL, '-qAtc', q], { encoding: 'utf8' }).trim();
(async () => {
  let srv = await start({ DATABASE_URL: '', SNM_SECRET: '' });
  try {
    const a = who(), v = who(), x = who();
    assert.deepStrictEqual(await a.ok('GET', 'status'), { db: false, secret: false, setup: false, user: null }); assert.strictEqual((await a('GET', 'sources'))[0], 503); assert.strictEqual((await fetch(B + '/')).status, 200, 'the sample map needs neither');
    srv.kill(); srv = await start();
    // the first user needs the value that only the owner of the server knows; once
    assert.strictEqual((await a.ok('GET', 'status')).setup, true); assert.strictEqual((await a('POST', 'setup', { secret: 'sai', name: 'hai', password: PW }))[0], 403); assert.strictEqual((await a('POST', 'setup', { secret: SECRET, name: 'hai', password: 'ngan' }))[0], 400);
    await a.ok('POST', 'setup', { secret: SECRET, name: 'hai', password: PW }); assert(/HttpOnly; SameSite=Strict/.test(a.set)); assert.strictEqual((await x('POST', 'setup', { secret: SECRET, name: 'ke-la', password: PW }))[0], 409);
    for (const p of ['sources', 'connections', 'users', 'log', 'live/bde']) assert.strictEqual((await x('GET', p))[0], 401, p); assert.strictEqual((await a('POST', 'users', {}, { 'x-snm': '' }))[0], 403, 'a form on another site cannot act for the user');
    // connections: the key goes in and never comes out
    const link = { baseUrl: 'http://127.0.0.1:18097', auth: 'bearer', secret: 'READ-SECRET', headers: [{ name: 'X-Bypass', value: 'WALL-SECRET' }] };
    for (const bad of [{ ...link, secret: '' }, { ...link, baseUrl: 'ftp://a' }, { ...link, baseUrl: 'http://u:p@a' }, { ...link, headers: [{ name: 'host', value: 'x' }] }]) assert.strictEqual((await a('PUT', 'connections/bde', bad))[0], 400, JSON.stringify(bad));
    await a.ok('PUT', 'connections/bde', link); const shown = JSON.stringify(await a.ok('GET', 'connections')); assert(!/READ-SECRET|WALL-SECRET/.test(shown) && shown.includes('x-bypass')); assert(!/READ-SECRET|WALL-SECRET/.test(sql("select config::text || secret from snm_connection")));
    await a.ok('PUT', 'connections/bde', { ...link, secret: '', headers: [{ name: 'x-bypass', value: '' }] }); assert.strictEqual((await a('PUT', 'connections/bde', { ...link, secret: '', baseUrl: 'https://ke-xau.example' }))[0], 400, 'an old key never goes to a new server');
    assert.strictEqual((await a('PUT', 'connections/bde', { ...link, baseUrl: 'https://ke-xau.example', headers: [{ name: 'x-bypass', value: '' }] }))[0], 400);
    const F = '/data/v1/flows/f'; let r = await a.ok('POST', 'connections/bde/test', { path: F + '/registry' }); assert(r.status === 200 && r.json); for (const p of ['//evil.example/', 'http://evil/', '']) assert.strictEqual((await a('POST', 'connections/bde/test', { path: p }))[0], 400, p);
    // a source, described on the screen
    const T = { connection: 'bde', eventsPath: F + '/events', registryPath: F + '/registry', cursorParam: 'after', limit: 200, listAt: 'events', nextAt: 'next', moreAt: 'more', id: 'event_id', time: 'occurred_at_ms', outcome: 'outcome', version: 'flow_version', step: 'step', case: 'case_ref_hash', hitsAt: 'hits', rule: 'rule_id', result: 'result', pass: 'PASS', rulesAt: 'rules', ruleId: 'rule_id', ruleReason: 'reason_code', ruleAction: 'action', gnm: 'mfm.gnm', sheet: 'mfm.sheet', cell: 'mfm.cell', zones: { Approved: 1, Limited: 2, Reject: 3 } };
    r = await a.ok('POST', 'sources/x/peek', T); assert(r.events.length === 5 && r.rules === 2 && r.placed === 1 && r.events[0].zone === 1 && r.events[0].hits.length === 1, JSON.stringify(r)); assert.strictEqual((await a.ok('GET', 'sources')).length, 0, 'a try saves nothing');
    for (const bad of [{ ...T, listAt: 'la' }, { ...T, id: 'khong_co' }, { ...T, id: '__proto__.x' }, { ...T, zones: { A: 9 } }]) assert.strictEqual((await a('POST', 'sources/x/peek', bad))[0], 400);
    await a.ok('PUT', 'sources/bde', T); assert.strictEqual((await a('DELETE', 'connections/bde'))[0], 409);
    r = await a.ok('POST', 'sources/bde/pull', { now: true }); assert.deepStrictEqual([r.got, r.more, r.error], [620, false, null]); r = await a.ok('POST', 'sources/bde/pull', { now: true }); assert.strictEqual(r.got, 0);
    add(now, 'Limited', [['CL.ELSE', 'BIND']]); r = await a.ok('POST', 'sources/bde/pull', { now: true }); assert.strictEqual(r.got, 1, 'goes on from where it stopped');
    r = await a.ok('GET', 'live/bde?days=28'); const z = {}; for (const d of r.byDay) z[d.zone] = (z[d.zone] ?? 0) + d.n; assert(r.total === z[1] + z[2] + z[3] + z[0] && z[2] === 1 && z[3] === 42 && z[0] > 20, JSON.stringify(z));
    const flag = r.alerts.find(q => q.what === 'CL.R1'); assert(flag && flag.before === 0 && flag.now > .28 && flag.place.cell === 'D12', JSON.stringify(r.alerts)); assert(!r.alerts.some(q => q.what === 'CL.ELSE'), 'a steady rule is quiet'); assert(r.rules.find(q => q.rule === 'CL.ELSE').gone && r.rules.find(q => q.rule === 'CL.R1').counts.FAIL === 42);
    // a new meaning of a result reaches what is already stored; another place needs another source
    await a.ok('PUT', 'sources/bde', { ...T, zones: { ...T.zones, Hold: 2 } }); assert.strictEqual(sql("select count(*) from snm_decision where outcome = 'Hold' and zone = 2"), '31'); assert.strictEqual((await a('PUT', 'sources/bde', { ...T, eventsPath: '/khac' }))[0], 400);
    // read twice, or from two places at once: still one of each
    sql("update snm_source set cursor = '' where name = 'bde'"); const both = await Promise.all([a.ok('POST', 'sources/bde/pull', { now: true }), a.ok('POST', 'sources/bde/pull', { now: true })]); assert.strictEqual(both.filter(q => q.busy).length, 1); assert.strictEqual(sql('select count(*) from snm_decision'), String(events.length));
    down = true; r = await a.ok('POST', 'sources/bde/pull', { now: true }); assert(/HTTP 500/.test(r.error)); assert.strictEqual((await a.ok('GET', 'live/bde')).total > 0, true, 'what was read stays'); down = false; await a.ok('POST', 'sources/bde/pull', { now: true }); assert.strictEqual((await a.ok('GET', 'sources'))[0].error, null);
    assert(asked.every(q => q[0] === 'GET'), 'SNM only reads');
    // a viewer looks, and that is all
    await a.ok('POST', 'users', { name: 'xem', password: PW, role: 'viewer' }); await v.ok('POST', 'login', { name: 'xem', password: PW }); await v.ok('GET', 'live/bde'); assert.strictEqual((await v.ok('GET', 'sources'))[0].config, undefined); await v.ok('POST', 'sources/bde/pull', {});
    for (const [m, p, b] of [['GET', 'connections'], ['PUT', 'connections/bde', link], ['POST', 'connections/bde/test', { path: '/' }], ['PUT', 'sources/bde', T], ['DELETE', 'sources/bde'], ['GET', 'users'], ['POST', 'users', { name: 'z', password: PW, role: 'admin' }], ['GET', 'log']]) assert.strictEqual((await v(m, p, b))[0], 403, m + p);
    for (let i = 0; i < 5; i++) assert.strictEqual((await x('POST', 'login', { name: 'xem', password: 'sai' }))[0], 401); assert.strictEqual((await x('POST', 'login', { name: 'xem', password: PW }))[0], 429, 'held after five wrong ones');
    await a.ok('DELETE', 'users/xem'); assert.strictEqual((await v('GET', 'live/bde'))[0], 401); assert.strictEqual((await a('DELETE', 'users/hai'))[0], 400);
    await a.ok('POST', 'logout'); assert.strictEqual((await a('GET', 'users'))[0], 401); assert.strictEqual((await fetch(B + '/server.js')).status, 404);
    // another SNM_SECRET: old keys stay shut and the screen says what to do. Outside a test, private addresses are refused
    srv.kill(); srv = await start({ SNM_SECRET: 'k'.repeat(32) }); await a.ok('POST', 'login', { name: 'hai', password: PW }); r = await a.ok('POST', 'sources/bde/pull', { now: true }); assert(/nhập lại khoá/.test(r.error), r.error);
    process.env.SNM_ALLOW_LOCAL = ''; const out = require('../api/_out'); for (const u of ['http://example.com', 'https://127.0.0.1', 'https://10.1.2.3', 'https://[::1]', 'https://[::ffff:10.0.0.1]', 'https://169.254.169.254']) assert.throws(() => out.base(u), undefined, u); await assert.rejects(() => out.get('https://localhost', '/', {}), /mạng nội bộ/);
    console.log('OK');
  } finally { srv.kill(); other.close(); }
})().then(() => process.exit(), e => { console.error(e); process.exit(1); });
