import asyncio
from playwright.async_api import async_playwright
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        pg = await b.new_page(viewport={'width':1440,'height':900})
        errs=[]
        pg.on('pageerror', lambda e: errs.append(str(e)))
        pg.on('console', lambda m: errs.append(m.text) if m.type=='error' else None)
        await pg.goto('file:///home/claude/proto/index.html#arrange'); await pg.wait_for_timeout(1500)
        await pg.screenshot(path='shots/a1.png')
        print('status:', await pg.inner_text('#tbar'))
        print('result:', await pg.inner_text('[data-p=arrsize] + .pb .ok, [data-p=arrsize] + .pb .warn') if await pg.query_selector('[data-p=arrsize] + .pb .ok, [data-p=arrsize] + .pb .warn') else '')
        await pg.click('button[data-act=arr-target][data-d="-1"]'); await pg.wait_for_timeout(600)
        print('target3:', await pg.inner_text('#tbar'))
        await pg.click('button[data-act=seg][data-k="arr.method"][data-v=biggest]'); await pg.wait_for_timeout(600)
        print('biggest:', await pg.inner_text('#tbar'))
        await pg.screenshot(path='shots/a2.png')
        await pg.check('#aStd'); await pg.wait_for_timeout(600)
        print('std:', await pg.inner_text('#tbar'))
        await pg.click('button[data-act=seg][data-k="arr.fit"][data-v=asset]'); await pg.wait_for_timeout(600)
        print('asset:', await pg.inner_text('#tbar'))
        await pg.screenshot(path='shots/a3.png')
        await pg.click('button[data-act=arr-send]'); await pg.wait_for_timeout(800)
        await pg.set_viewport_size({'width':400,'height':860}); await pg.goto('file:///home/claude/proto/index.html#arrange'); await pg.wait_for_timeout(1200)
        print('sw400', await pg.evaluate('document.documentElement.scrollWidth'))
        print('ERR', errs)
        await b.close()
asyncio.run(main())
