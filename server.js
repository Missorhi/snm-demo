// Runs SNM on one machine, outside Vercel: DATABASE_URL=... SNM_SECRET=... node server.js
const http = require('http'), fs = require('fs'), path = require('path'), api = require('./api/snm');
const PAGES = { '/': 'index.html', '/live': 'live.html', '/robots.txt': 'robots.txt' };
http.createServer((req, res) => {
  const p = new URL(req.url, 'http://x').pathname; if (p.startsWith('/api/')) return api(req, res);
  const f = PAGES[p]; if (!f) { res.statusCode = 404; return res.end('404'); }
  res.setHeader('content-type', f.endsWith('.txt') ? 'text/plain' : 'text/html; charset=utf-8'); fs.createReadStream(path.join(__dirname, f)).pipe(res);
}).listen(Number(process.env.PORT) || 8090, process.env.HOST || '127.0.0.1', () => console.log('SNM đang chạy'));
