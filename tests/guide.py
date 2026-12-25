"""The owner's own steps, on the screens: SNM next to the real BDE. BDE=folder of BDE (built), DATABASE_URL and BDE_DATABASE_URL = two EMPTY databases, SHOT=folder for pictures."""
import asyncio, copy, json, os, subprocess, time, urllib.request
from playwright.async_api import async_playwright
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); BDE, SHOT = os.environ['BDE'], os.environ.get('SHOT'); os.environ['no_proxy'] = '127.0.0.1'
S, B, SECRET, PW, KEEP, EV = 'http://127.0.0.1:18098', 'http://127.0.0.1:18095', 'x' * 48, 'mat-khau-dai-1', 'k' * 32, 'e' * 32
def call(m, u, b=None, t=KEEP):
    with urllib.request.urlopen(urllib.request.Request(u, method=m, data=None if b is None else json.dumps(b).encode(), headers={'content-type': 'application/json', 'authorization': 'Bearer ' + t})) as x: return json.loads(x.read())
def up(u):
    for _ in range(100):
        try: urllib.request.urlopen(u); return
        except OSError: time.sleep(.1)
    raise AssertionError('not up ' + u)
snm = lambda **e: subprocess.Popen(['node', ROOT + '/server.js'], env={**os.environ, 'PORT': '18098', 'SNM_ALLOW_LOCAL': '1', 'SNM_SECRET': SECRET, **e}, stdout=subprocess.DEVNULL)
bde = subprocess.Popen([BDE + '/target/release/bde'], env={**os.environ, 'DATABASE_URL': os.environ['BDE_DATABASE_URL'], 'LISTEN': '127.0.0.1:18095', 'TRIAL': '1', 'SEED_DIR': BDE + '/config', 'EVAL_TOKENS': 'b=' + EV, 'ADMIN_TOKENS': 'quantri:admin=' + KEEP}, stdout=subprocess.DEVNULL); s = snm(SNM_SECRET='')
cases = json.load(open(BDE + '/config/cases_v4.json'))
def send(tag):
    for i, c in enumerate(cases):
        x = copy.deepcopy(c['input']); x['application']['application_id'] = f'{tag}-{i}'; call('POST', B + '/evaluator/flow/v1/flow-bde-cc', {'values': {'input': x}, 'mock': c.get('mock')}, EV)
async def main():
    global s
    async with async_playwright() as p:
        b = await p.chromium.launch(channel='chrome', args=['--no-proxy-server'])
        for w, h, n in ((1440, 900, 'w'), (390, 844, 'm')):
            c = await b.new_context(viewport={'width': w, 'height': h}); g = await c.new_page(); errs = []; g.on('pageerror', lambda e: errs.append(str(e))); g.on('dialog', lambda d: asyncio.ensure_future(d.accept()))
            async def shot(k):
                assert await g.evaluate('document.documentElement.scrollWidth') <= w, k + ' overflows'
                if SHOT: await g.screenshot(path=f'{SHOT}/snm_{n}_{k}.png', full_page=True)
            fill = lambda label, v: g.locator(f'label:has-text("{label}") >> input').last.fill(v); click = lambda t: g.click(f'button:text-is("{t}")')
            if n == 'w':
                await g.goto(S); await g.click('nav >> text=Dữ liệu thật'); await g.wait_for_selector('text=Còn thiếu để SNM nhận dữ liệu thật'); await click('Tạo chuỗi'); assert len(await g.inner_text('code')) == 48; await shot('0')
                s.terminate(); s.wait(); s = snm(); up(S); await g.reload(); await g.wait_for_selector('text=Tạo người quản trị SNM'); await fill('Chuỗi SNM_SECRET', SECRET); await fill('Tên đăng nhập', 'hai'); await fill('Mật khẩu', PW); await shot('1'); await click('Tạo'); await g.wait_for_selector('text=Chưa có nguồn dữ liệu nào')
                await click('Mở Kết nối'); await click('+ Kết nối mới'); await fill('Tên (chữ không dấu', 'bde'); await fill('Địa chỉ gốc', B); await fill('Khoá do hệ thống kia cấp', token); await click('+ Header'); await g.fill('[aria-label="Tên header"]', 'x-vercel-protection-bypass'); await g.fill('[aria-label="Giá trị"]', 'thu'); await shot('2'); await click('Lưu kết nối')
                await g.click('.panel:has(h2:has-text("1. Kết nối")) >> .item >> text=Sửa'); await fill('Gọi thử (GET)', '/data/v1/flows/flow-bde-cc/registry'); await click('Gọi thử'); await g.wait_for_selector('text=HTTP 200')
                await click('+ Nguồn mới'); await click('Dùng mẫu BDE'); await click('Đọc thử'); await g.wait_for_selector('text=Đọc được 5 quyết định mẫu'); await shot('3'); await click('Lưu nguồn'); await g.wait_for_selector('text=flow-bde-cc')
            else:
                await g.goto(S + '/live'); await fill('Tên đăng nhập', 'hai'); await fill('Mật khẩu', PW); await click('Đăng nhập'); await g.wait_for_selector('nav >> text=Kết nối'); await click('Kết nối'); await g.wait_for_selector('text=2. Nguồn đọc'); await shot('3')
            await click('Theo dõi'); await g.wait_for_selector('text=Đang tắt'); pulls = lambda: g.evaluate('performance.getEntriesByType("resource").filter(x => x.name.includes("/pull")).length'); assert await pulls() == 0; await shot('off')
            await click('Live'); await g.wait_for_selector('text=30 giây đọc một lần'); t0 = await g.inner_text('.tile >> nth=0 >> b'); assert int(t0) == len(cases) * (1 if n == 'w' else 2), t0; await shot('4')
            if n == 'w':  # a new decision in BDE shows up without a click
                send('SAU'); await g.wait_for_function(f"document.querySelector('.tile b').textContent == '{2 * len(cases)}'", timeout=45000)
                n0 = await g.evaluate('performance.getEntriesByType("resource").filter(x => x.name.includes("/pull")).length'); await g.evaluate('touched = 0; clearTimeout(timer); liveTab()'); await g.wait_for_selector('text=Đang nghỉ để tiết kiệm hạn mức'); assert await g.evaluate('performance.getEntriesByType("resource").filter(x => x.name.includes("/pull")).length') == n0; await g.mouse.move(200, 300); await g.mouse.move(210, 310); await g.wait_for_selector('text=Đọc lần cuối'); await click('Tắt'); await g.wait_for_selector('text=Đang tắt. Số liệu lưu'); n1 = await pulls(); await g.wait_for_timeout(32000); assert await pulls() == n1
            else: await click('Người dùng'); await g.wait_for_selector('text=Thêm người dùng'); await shot('5')
            await g.click('[data-lang=en]'); await g.wait_for_selector('nav >> text=Monitoring'); await g.wait_for_selector('h2:text-is("Rules by GNM")'); left = await g.evaluate("[...document.querySelectorAll('nav,h1,h2,h3,button,label,th,.msg')].map(e=>e.innerText).filter(t=>/[ạ-ỹđơư]/i.test(t))"); assert not left, left; await shot('6'); await g.click('[data-lang=vi]'); assert not errs, errs
        await b.close()
try:
    up(B + '/health'); up(S); token = call('POST', B + '/admin/users', {'name': 'snm', 'role': 'reader'})['token']; send('HS'); time.sleep(2.5); asyncio.run(main()); print('guide OK')
finally: s.terminate(); bde.terminate()
