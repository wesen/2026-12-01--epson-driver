import asyncio
from playwright.async_api import async_playwright
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        pg = await b.new_page(viewport={'width':1440,'height':900})
        errs=[]
        pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.goto('file:///home/claude/proto/index.html'); await pg.wait_for_timeout(1200)
        print('initial msgs:', await pg.inner_text('#rps .msgs') if await pg.query_selector('#rps .msgs') else None)
        await pg.click('button[data-act=pre-apply][data-id=pproof]'); await pg.wait_for_timeout(400)
        print('after preset:', await pg.inner_text('#rps .msgs') if await pg.query_selector('#rps .msgs') else None)
        print(errs)
        await b.close()
asyncio.run(main())
