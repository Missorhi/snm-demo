// The server of SNM. It has its own database, users and keys. It reads other systems and never writes to them.
const crypto = require('crypto'), { q, tx, has } = require('./_db'), out = require('./_out'), read = require('./_read'), view = require('./_view');
const SECRET = process.env.SNM_SECRET || '', LOCAL = process.env.SNM_ALLOW_LOCAL === '1', DAY = 864e5;
const bad = (m, code = 400) => Object.assign(new Error(m), { code });
const sha = s => crypto.createHash('sha256').update(s).digest('hex'), same = (a, b) => crypto.timingSafeEqual(Buffer.from(sha(a)), Buffer.from(sha(b)));
const KEY = SECRET.length >= 24 ? crypto.scryptSync(SECRET, 'snm connection key', 32) : null;
// the name goes into the seal: a key copied to another row in the database does not open there
const lock = (o, name) => { const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', KEY, iv).setAAD(Buffer.from(name)), x = Buffer.concat([c.update(JSON.stringify(o), 'utf8'), c.final()]); return Buffer.concat([iv, c.getAuthTag(), x]).toString('base64'); };
const open = (s, name) => { try { const b = Buffer.from(s, 'base64'), d = crypto.createDecipheriv('aes-256-gcm', KEY, b.subarray(0, 12)).setAAD(Buffer.from(name)).setAuthTag(b.subarray(12, 28)); return JSON.parse(Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8')); } catch { throw bad(`Kết nối ${name}: không mở được khoá đã lưu, hãy nhập lại khoá`); } };
const scrypt = (p, salt) => new Promise((ok, no) => crypto.scrypt(p, salt, 32, { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }, (e, k) => e ? no(e) : ok(k.toString('hex'))));
const seal = async p => { const s = crypto.randomBytes(16).toString('hex'); return s + ':' + await scrypt(p, s); };
const fits = async (p, h) => { const [s, k] = h.split(':'); return same(await scrypt(p, s), k); };
const NAME = /^[\w.-]{1,40}$/, name = n => { if (typeof n !== 'string' || !NAME.test(n)) throw bad('Tên chỉ gồm chữ không dấu, số và . _ -'); return n; };
const word = p => { if (typeof p !== 'string' || p.length < 10 || p.length > 200) throw bad('Mật khẩu phải từ 10 ký tự'); return p; };
const log = (who, what, detail = '') => q('insert into snm_log values ($1, $2, $3, $4)', [Date.now(), who, what, detail]);

async function linkOf(n) {
  const [r] = await q('select config, secret from snm_connection where name = $1', [n]); if (!r) throw bad(`Chưa có kết nối ${n}`);
  if (!r.config.enabled) throw bad(`Kết nối ${n} đang tắt`);
  const k = r.secret ? open(r.secret, n) : {}, c = r.config, h = {}; for (const [a, v] of Object.entries(k.headers ?? {})) h[a] = v;
  if (c.auth !== 'none' && !k.key) throw bad(`Kết nối ${n}: chưa nhập khoá`);
  if (c.auth === 'bearer') h.authorization = 'Bearer ' + k.key; if (c.auth === 'basic') h.authorization = 'Basic ' + Buffer.from(k.key).toString('base64'); if (c.auth === 'header') h[c.header] = k.key;
  return { baseUrl: c.baseUrl, headers: h };
}
async function saveLink(n, b, who) {
  const c = { baseUrl: out.base(String(b.baseUrl ?? '').trim()), auth: b.auth, header: String(b.header ?? '').trim(), enabled: b.enabled !== false }, TOKEN = /^[A-Za-z0-9-]{1,60}$/, clean = v => { if (typeof v !== 'string' || !/^[\x21-\x7e]([\x20-\x7e]*[\x21-\x7e])?$/.test(v)) throw bad('Khoá có ký tự không dùng được'); return v; };
  if (!['bearer', 'header', 'basic', 'none'].includes(c.auth)) throw bad('Chưa chọn cách đăng nhập');
  if (c.auth === 'header' && !TOKEN.test(c.header)) throw bad('Thiếu tên header chứa khoá, ví dụ X-API-Key'); if (c.auth !== 'header') c.header = '';
  const [old] = await q('select config, secret from snm_connection where name = $1', [n]), was = old?.secret ? open(old.secret, n) : {}, moved = old && new URL(old.config.baseUrl).origin !== new URL(c.baseUrl).origin;
  const fresh = b.secret ? clean(b.secret) : '', headers = {};
  for (const h of b.headers ?? []) { const k = String(h.name ?? '').trim().toLowerCase(); if (!k) continue; if (!TOKEN.test(k) || ['host', 'content-length', 'connection', 'transfer-encoding'].includes(k)) throw bad(`Header ${k} không hợp lệ`); if (h.value) headers[k] = clean(h.value); else if (was.headers?.[k] && !moved) headers[k] = was.headers[k]; else throw bad(`Header ${k}: chưa nhập giá trị`); }
  // a key belongs to the server it was given for: otherwise changing the address would hand it to someone else
  if (moved && !fresh && c.auth !== 'none') throw bad('Đổi sang máy chủ khác thì phải nhập lại khoá');
  const key = c.auth === 'none' ? '' : fresh || was.key || ''; if (c.auth !== 'none' && !key) throw bad('Chưa nhập khoá');
  c.headers = Object.keys(headers);
  await q('insert into snm_connection values ($1, $2, $3, $4, $5) on conflict (name) do update set config = $2, secret = $3, changed_by = $4, changed_ms = $5', [n, c, lock({ key, headers }, n), who, Date.now()]); await log(who, 'save_connection', n);
}
async function login(res, u, p) {
  const now = Date.now(), [r] = await q('select * from snm_user where name = $1', [String(u ?? '')]), no = bad('Sai tên hoặc mật khẩu', 401);
  if (!r) { await scrypt(String(p ?? ''), 'x'); throw no; }
  if (Number(r.locked_until) > now) throw bad('Nhập sai nhiều lần. Thử lại sau 15 phút', 429);
  if (!await fits(String(p ?? ''), r.pass)) { await q('update snm_user set fails = case when fails >= 4 then 0 else fails + 1 end, locked_until = case when fails >= 4 then $2::bigint else 0 end where name = $1', [r.name, now + 9e5]); throw no; }
  const t = crypto.randomBytes(32).toString('base64url'); await q('update snm_user set fails = 0, locked_until = 0 where name = $1', [r.name]); await q('delete from snm_session where until < $1', [now]);
  await q('insert into snm_session values ($1, $2, $3)', [sha(t), r.name, now + 12 * 36e5]); cookie(res, t, 12 * 3600); return { name: r.name, role: r.role };
}
const cookie = (res, v, age) => res.setHeader('set-cookie', `snm=${v}; Path=/api; HttpOnly; SameSite=Strict; Max-Age=${age}${LOCAL ? '' : '; Secure'}`);
const token = req => /(?:^|;\s*)snm=([\w-]+)/.exec(req.headers.cookie ?? '')?.[1];
async function body(req) {
  if (req.body !== undefined) return typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body ?? {};
  let s = ''; for await (const x of req) { s += x; if (s.length > 1e6) throw bad('Nội dung quá lớn', 413); } return JSON.parse(s || '{}');
}
async function answer(req, res, path, query) {
  const m = req.method, [a, b, c] = path; if (m !== 'GET' && req.headers['x-snm'] !== '1') throw bad('Thiếu header x-snm', 403);
  const state = { db: has, secret: !!KEY };
  if (a === 'status') {
    if (!has || !KEY) return { ...state, setup: false, user: null };
    const [n] = await q('select count(*)::int as n from snm_user'), t = token(req), [u] = t ? await q('select u.name, u.role from snm_session s join snm_user u on u.name = s.name where s.hash = $1 and s.until > $2', [sha(t), Date.now()]) : [];
    return { ...state, setup: n.n === 0, user: u ?? null };
  }
  if (!has) throw bad('Chưa có database', 503); if (!KEY) throw bad('Chưa đặt SNM_SECRET (ít nhất 24 ký tự)', 503);
  const x = m === 'GET' ? {} : await body(req).catch(e => { throw e.code ? e : bad('Nội dung không phải JSON'); });
  if (a === 'setup' && m === 'POST') {
    if (!same(String(x.secret ?? ''), SECRET)) throw bad('Chuỗi SNM_SECRET không đúng', 403);
    const n = name(x.name), p = await seal(word(x.password));
    await tx(async t => { await t('select pg_advisory_xact_lock(5006)'); if ((await t('select 1 from snm_user limit 1')).length) throw bad('Đã có người quản trị', 409); await t(`insert into snm_user (name, role, pass) values ($1, 'admin', $2)`, [n, p]); });
    await log(n, 'setup'); return login(res, n, x.password);
  }
  if (a === 'login' && m === 'POST') return login(res, x.name, x.password);
  const t = token(req), [me] = t ? await q('select u.name, u.role from snm_session s join snm_user u on u.name = s.name where s.hash = $1 and s.until > $2', [sha(t), Date.now()]) : []; if (!me) throw bad('Cần đăng nhập', 401);
  if (a === 'logout' && m === 'POST') { await q('delete from snm_session where hash = $1', [sha(t)]); cookie(res, '', 0); return {}; }
  if (a === 'live') { const r = await view.live(name(b), Math.min(90, Math.max(1, Number(query.get('days')) || 28))); if (!r) throw bad('Không có nguồn này', 404); return r; }
  if (a === 'sources' && m === 'GET') return (await q('select s.name, s.config, s.read_ms::float8 as read_ms, s.error, (select count(*)::int from snm_decision d where d.source = s.name) as n from snm_source s order by s.name')).map(s => me.role === 'admin' ? s : { ...s, config: undefined });
  // reading is safe for everyone who may look: it is held to one at a time, and to once in five seconds
  if (a === 'sources' && c === 'pull' && m === 'POST') { const [s] = await q('select read_ms::float8 as read_ms from snm_source where name = $1', [name(b)]); if (!s) throw bad('Không có nguồn này', 404); if (!x.now && Date.now() - s.read_ms < 5000) return { got: 0 }; return read.pull(b, linkOf); }
  if (me.role !== 'admin') throw bad('Việc này cần người quản trị', 403);
  if (a === 'connections') {
    if (m === 'GET') return (await q('select name, config, changed_by, changed_ms::float8 as changed_ms from snm_connection order by name'));
    if (m === 'PUT') { await saveLink(name(b), x, me.name); return {}; }
    if (m === 'DELETE') { const u = await q(`select name from snm_source where config->>'connection' = $1`, [b]); if (u.length) throw bad(`Nguồn ${u.map(r => r.name).join(', ')} còn dùng kết nối này`, 409); await q('delete from snm_connection where name = $1', [b]); await log(me.name, 'delete_connection', b); return {}; }
    if (m === 'POST' && c === 'test') { const l = await linkOf(name(b)), r = await out.get(l.baseUrl, String(x.path ?? ''), l.headers); await log(me.name, 'test_connection', b); return { status: r.status, ms: r.ms, json: r.json != null, answer: (r.json != null ? JSON.stringify(r.json, null, 1) : r.text).slice(0, 4000) }; }
  }
  if (a === 'sources') {
    if (m === 'POST' && c === 'peek') { const k = read.check(x); return read.peek(k, await linkOf(k.connection)); }
    if (m === 'PUT') { const k = read.check(x), [old] = await q('select config from snm_source where name = $1', [name(b)]), other = old && (old.config.eventsPath !== k.eventsPath || old.config.connection !== k.connection);
      if (other) throw bad('Đổi kết nối hoặc đường dẫn thì tạo nguồn mới, để dữ liệu hai nơi không trộn vào nhau'); await linkOf(k.connection);
      await q('insert into snm_source (name, config) values ($1, $2) on conflict (name) do update set config = $2, registry_ms = null', [b, k]);
      // a zone is how the owner reads a result, so a new reading applies to what is already here
      await q('update snm_decision set zone = ($2::jsonb ->> outcome)::int where source = $1', [b, JSON.stringify(k.zones)]); await log(me.name, 'save_source', b); return {}; }
    if (m === 'DELETE') { await q('delete from snm_source where name = $1', [name(b)]); await log(me.name, 'delete_source', b); return {}; }
  }
  if (a === 'users') {
    if (m === 'GET') return q('select name, role from snm_user order by name');
    if (m === 'POST') { if (!['admin', 'viewer'].includes(x.role)) throw bad('Chưa chọn vai trò'); const r = await q('insert into snm_user (name, role, pass) values ($1, $2, $3) on conflict do nothing returning name', [name(x.name), x.role, await seal(word(x.password))]); if (!r.length) throw bad('Tên này đã có', 409); await log(me.name, 'add_user', x.name); return {}; }
    if (m === 'DELETE') { if (b === me.name) throw bad('Không tự xoá mình được'); await q('delete from snm_user where name = $1', [b]); await log(me.name, 'delete_user', b); return {}; }
  }
  if (a === 'log' && m === 'GET') return q('select at_ms::float8 as at, who, what, detail from snm_log order by at_ms desc limit 100');
  throw bad('Không có đường dẫn này', 404);
}
module.exports = async (req, res) => {
  const u = new URL(req.url, 'http://x'), p = u.searchParams.get('p') ?? u.pathname.replace(/^\/api\/?/, '');
  res.setHeader('cache-control', 'no-store'); res.setHeader('content-type', 'application/json; charset=utf-8');
  try { const r = await answer(req, res, p.split('/').filter(Boolean).map(decodeURIComponent), u.searchParams); res.statusCode = 200; res.end(JSON.stringify(r)); }
  catch (e) { const known = typeof e.code === 'number' || /^[A-ZĐÀ-Ỹ].*[à-ỹ]|^HTTP \d/.test(e.message); if (!known) console.error('ERROR', e.message); res.statusCode = typeof e.code === 'number' ? e.code : known ? 400 : 500; res.end(JSON.stringify({ error: known ? e.message : 'Lỗi hệ thống' })); }
};
