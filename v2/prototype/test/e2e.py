import asyncio,sys,json
from playwright.async_api import async_playwright
OUT='/home/claude/app/test/shots'
URL='file:///home/claude/app/dist/index.html'
errs=[]
async def run():
  async with async_playwright() as p:
    b=await p.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox'])
    ctx=await b.new_context(viewport={'width':1440,'height':900},timezone_id='Asia/Karachi')
    pg=await ctx.new_page()
    pg.on('pageerror',lambda e:errs.append('PAGEERR '+str(e)))
    pg.on('console',lambda m: errs.append('CONSOLE '+m.text) if m.type in('error','warning') else None)
    async def shot(n,full=False): await pg.wait_for_timeout(900); await pg.screenshot(path=f'{OUT}/{n}.png',full_page=full)
    async def step(n,f):
      try: await f()
      except Exception as e: errs.append(f'STEP {n}: {e}')
    await pg.goto(URL); await pg.wait_for_timeout(500)
    await shot('01-signin')
    # signup flow
    await pg.click('a[href="#signup"]'); await pg.fill('#up-name','Jamal Yaqoob'); await pg.fill('#up-email','jamal@yaqoob.pk'); await pg.fill('#up-pass','password123'); await pg.click('button[type=submit]'); await pg.wait_for_timeout(900)
    await pg.keyboard.type('123456'); await pg.wait_for_timeout(1200); await shot('02-setup')
    await pg.fill('#s-biz','Yaqoob Enterprises'); await pg.fill('#s-cash','15000'); await pg.fill('#s-bank','50000'); await pg.fill('#s-bankname','Meezan Bank'); await pg.click('button[type=submit]'); await pg.wait_for_timeout(2000)
    await shot('03-empty-overview',True)
    # quick sale in empty books
    await pg.goto(URL+'#entry'); await pg.wait_for_timeout(600)
    await pg.fill('#q-amount','250+50'); await pg.keyboard.press('Enter'); await pg.wait_for_timeout(800)
    await shot('04-entry-after-post')
    # sign out -> demo
    await pg.evaluate("SP.store.session.end(); location.hash='#signin'"); await pg.wait_for_timeout(500)
    await pg.click('[data-demo]'); await pg.wait_for_timeout(400)
    if await pg.locator('[data-ok]').count(): await pg.click('[data-ok]')
    await pg.wait_for_timeout(2200)
    await shot('05-overview',True)
    for r in ['entry','transactions','people','receivables','payables','journal','ledger','accounts','profit','balance','preferences']:
      await step(r, lambda r=r: pg.evaluate(f"location.hash='#{r}'")); await shot('10-'+r,True)
    # person page
    pid=await pg.evaluate("SP.store.state.people[0].id"); await pg.evaluate(f"location.hash='#person-{pid}'"); await shot('20-person',True)
    # entry detail + edit
    await pg.evaluate("location.hash='#transactions'"); await pg.wait_for_timeout(500)
    await pg.locator('[data-entry]').first.click(); await shot('21-entry-detail')
    await pg.click('[data-edit]'); await pg.wait_for_timeout(500); await shot('22-edit-sheet')
    await pg.fill('.sheet #q-amount','999'); await pg.click('[data-save]'); await pg.wait_for_timeout(700)
    # journal entry
    await pg.evaluate("SP.app.views.journal.open()"); await pg.wait_for_timeout(500); await shot('23-journal-new')
    await pg.keyboard.press('Escape')
    # credit sale to customer w/ preview open
    await pg.evaluate("location.hash='#entry-sale'"); await pg.wait_for_timeout(500)
    await pg.click('[data-m=credit]'); await pg.wait_for_timeout(400); await pg.click('#q-person'); await pg.wait_for_timeout(300); await shot('24-person-picker')
    await pg.keyboard.press('Enter'); await pg.fill('#q-amount','1500'); await pg.click('#q-prev summary'); await pg.wait_for_timeout(300); await shot('25-credit-preview')
    await pg.click('#q-post'); await pg.wait_for_timeout(700); await shot('26-posted-toast')
    # palette
    await pg.keyboard.press('Control+k'); await pg.wait_for_timeout(300); await pg.keyboard.type('hassan'); await shot('27-palette'); await pg.keyboard.press('Escape')
    # period picker
    await pg.evaluate("location.hash='#overview'"); await pg.wait_for_timeout(500); await pg.click('#period'); await shot('28-period')
    await pg.click('[data-p=fy]'); await shot('29-overview-fy')
    # add person sheet
    await pg.evaluate("SP.app.views.people.add({})"); await shot('30-add-person'); await pg.keyboard.press('Escape')
    # dark
    await pg.evaluate("SP.app.setTheme('dark')")
    for r in ['overview','entry','ledger','balance']:
      await pg.evaluate(f"location.hash='#{r}'"); await shot('40-dark-'+r)
    # mobile
    await pg.set_viewport_size({'width':390,'height':844}); await pg.evaluate("SP.app.setTheme('light')")
    for r in ['overview','entry','transactions','people','profit']:
      await pg.evaluate(f"location.hash='#{r}'"); await shot('50-m-'+r,True)
    await pg.evaluate("SP.app.openEntry(SP.store.state.entries.at(-1).id)"); await shot('51-m-sheet')
    await pg.evaluate("SP.store.session.end(); location.hash='#signin'"); await pg.wait_for_timeout(400); await shot('52-m-signin')
    await pg.set_viewport_size({'width':900,'height':800}); await pg.evaluate("SP.store.session.start('jamal@yaqoob.pk'); location.hash='#overview'"); await shot('60-tablet')
    # check books still balance
    res=await pg.evaluate("(()=>{const b=SP.store.book,t=SP.util.today();const tb=b.trialBalance(t);return {tb:tb.dr===tb.cr,bs:b.balanceSheet(t).diff,n:SP.store.state.entries.length}})()")
    print('books',res)
    await b.close()
asyncio.run(run())
print('\n'.join(errs) if errs else 'NO ERRORS')
