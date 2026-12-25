// Calls to other systems. The address is checked at the moment of connecting, so a name that points inside a private network is refused.
const http = require('http'), https = require('https'), dns = require('dns'), net = require('net');
const LOCAL = process.env.SNM_ALLOW_LOCAL === '1', MAX = 8 * 1024 * 1024;
const blocked = new net.BlockList();
for (const [a, n] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['224.0.0.0', 3]]) blocked.addSubnet(a, n);
for (const [a, n] of [['::', 127], ['fc00::', 7], ['fe80::', 10], ['ff00::', 8], ['64:ff9b::', 96], ['2002::', 16]]) blocked.addSubnet(a, n, 'ipv6');
const inside = ip => { const v4 = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip)?.[1] ?? ip; return blocked.check(v4, net.isIPv6(v4) ? 'ipv6' : 'ipv4') || /^::ffff:/i.test(v4); };
const lookup = (host, o, done) => dns.lookup(host, { ...o, all: true }, (e, all) => {
  if (e) return done(e);
  if (!LOCAL && all.some(x => inside(x.address))) return done(new Error('Không được gọi địa chỉ trong mạng nội bộ'));
  o.all ? done(null, all) : done(null, all[0].address, all[0].family);
});
function base(url) {
  let u; try { u = new URL(url); } catch { throw new Error('Địa chỉ gốc phải có dạng https://ten-may-chu'); }
  if (u.username || u.password || u.search || u.hash) throw new Error('Địa chỉ gốc không được chứa tài khoản, dấu ? hay dấu #');
  if (u.protocol !== 'https:' && !(LOCAL && u.protocol === 'http:')) throw new Error('Địa chỉ gốc phải là https');
  const h = u.hostname.replace(/^\[|\]$/g, ''); if (!LOCAL && net.isIP(h) && inside(h)) throw new Error('Không được gọi địa chỉ trong mạng nội bộ');
  return u.href.replace(/\/+$/, '');
}
/** GET only: SNM never writes to another system. Redirects are not followed, so the key stays with the server it was given for. */
function get(root, path, headers, ms = 15000) {
  if (!/^\/(?!\/)/.test(path) || /\\/.test(path)) throw new Error('Đường dẫn phải bắt đầu bằng một dấu /');
  const from = base(root), u = new URL(from + path);
  if (u.origin !== new URL(from).origin || !(u.pathname + '/').startsWith(new URL(from).pathname.replace(/\/*$/, '/'))) throw new Error('Đường dẫn đi ra ngoài địa chỉ của kết nối');
  return new Promise((ok, no) => {
    const t0 = Date.now(), q = (u.protocol === 'https:' ? https : http).request(u, { headers: { accept: 'application/json', ...headers }, lookup }, r => {
      const parts = []; let n = 0;
      r.on('data', x => { n += x.length; if (n > MAX) q.destroy(new Error('Câu trả lời quá lớn')); else parts.push(x); });
      r.on('end', () => { clearTimeout(stop); const text = Buffer.concat(parts).toString('utf8'); let json = null; try { json = JSON.parse(text); } catch { /* shown as text */ } ok({ status: r.statusCode, ms: Date.now() - t0, json, text }); });
      r.on('error', no);
    });
    const stop = setTimeout(() => q.destroy(new Error(`Quá ${ms / 1000} giây không trả lời`)), ms);
    q.on('error', e => { clearTimeout(stop); no(new Error(e.code ? `Không gọi được: ${e.code}` : e.message)); }); q.end();
  });
}
module.exports = { get, base };
