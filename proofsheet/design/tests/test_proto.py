import asyncio, sys
from playwright.async_api import async_playwright
URL='file:///home/claude/proto/index.html'
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        pg = await b.new_page(viewport={'width':1440,'height':900})
        errs=[]
        pg.on('console', lambda m: errs.append(('console',m.type,m.text)) if m.type in ('error','warning') else None)
        pg.on('pageerror', lambda e: errs.append(('pageerror',str(e))))
        await pg.goto(URL); await pg.wait_for_timeout(1500)
        await pg.screenshot(path='shots/1_print.png')
        # interactions in print
        await pg.click('button[data-act=tpl][data-r="2"][data-c="2"]'); await pg.wait_for_timeout(300)
        await pg.click('#tP'); await pg.wait_for_timeout(300)
        await pg.click('#tW'); await pg.wait_for_timeout(400)
        await pg.screenshot(path='shots/2_print_proof.png')
        await pg.click('#tP'); await pg.click('#tW')
        await pg.click('button[data-act=pre-apply][data-id=pproof]'); await pg.wait_for_timeout(400)
        await pg.click('button[data-act=sh-sel][data-i="0"]'); await pg.wait_for_timeout(300)
        await pg.click('button[data-act=print-dlg]'); await pg.wait_for_timeout(300)
        await pg.screenshot(path='shots/3_print_dlg.png')
        await pg.check('#pdEd'); await pg.click('button[data-act=do-print]'); await pg.wait_for_timeout(400)
        # arrange
        await pg.click('.mods button[data-m=arrange]'); await pg.wait_for_timeout(1200)
        await pg.screenshot(path='shots/4_arrange.png')
        await pg.click('button[data-act=seg][data-k="arr.algo"][data-v=maxrects]'); await pg.wait_for_timeout(600)
        await pg.screenshot(path='shots/4b_arrange_max.png')
        await pg.click('button[data-act=arr-send]'); await pg.wait_for_timeout(1000)
        await pg.screenshot(path='shots/5_print_packed.png')
        # strip
        await pg.click('.mods button[data-m="test-strip"]'); await pg.wait_for_timeout(1200)
        await pg.screenshot(path='shots/6_strip.png')
        await pg.select_option('#sOpb', 'contrast'); await pg.wait_for_timeout(800)
        pk = await pg.query_selector_all('button[data-act=strip-pick]')
        await pk[len(pk)//2+1].click(); await pg.wait_for_timeout(400)
        await pg.screenshot(path='shots/7_strip_grid.png')
        await pg.click('button[data-act=strip-print]'); await pg.wait_for_timeout(500)
        await pg.click('button[data-act=strip-apply]'); await pg.wait_for_timeout(500)
        # drag rect
        r = await pg.query_selector('#rect')
        if r:
            bb = await r.bounding_box()
            await pg.mouse.move(bb['x']+bb['width']/2, bb['y']+bb['height']/2); await pg.mouse.down(); await pg.mouse.move(bb['x']-20, bb['y']+10, steps=5); await pg.mouse.up(); await pg.wait_for_timeout(600)
        # history
        await pg.click('.mods button[data-m=history]'); await pg.wait_for_timeout(800)
        await pg.screenshot(path='shots/8_history.png')
        rows = await pg.query_selector_all('tr[data-act=hist-sel]')
        await rows[3].click(); await pg.wait_for_timeout(400)
        await pg.screenshot(path='shots/9_history_sel.png')
        await pg.click('button[data-act=hist-exact]'); await pg.wait_for_timeout(800)
        await pg.screenshot(path='shots/10_reprint.png')
        # narrow
        for w,h,n in [(720,900,'11_w720'),(400,860,'12_w400')]:
            await pg.set_viewport_size({'width':w,'height':h}); await pg.wait_for_timeout(700)
            await pg.screenshot(path=f'shots/{n}.png', full_page=(w<=720))
            sw = await pg.evaluate('document.documentElement.scrollWidth')
            print('width',w,'scrollWidth',sw)
        await pg.set_viewport_size({'width':1000,'height':800}); await pg.wait_for_timeout(500)
        await pg.click('button[data-act=menu]'); await pg.wait_for_timeout(400)
        await pg.screenshot(path='shots/13_w1000_drawer.png')
        print('ERRORS', errs)
        await b.close()
asyncio.run(main())
