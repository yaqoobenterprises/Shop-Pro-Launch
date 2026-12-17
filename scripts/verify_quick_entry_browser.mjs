import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createRequire } from 'node:module';
import { chromium } from 'playwright';

const base = new URL(process.env.SHOP_PRO_BROWSER_URL || 'http://127.0.0.1:4173');
assert.ok(['localhost','127.0.0.1'].includes(base.hostname), 'Synthetic posting requires an isolated local build.');
const output = resolve('backups/quick-entry-browser');
await mkdir(output,{recursive:true});
const browser = await chromium.launch({headless:true,executablePath:process.env.SHOP_PRO_CHROMIUM_EXECUTABLE || undefined});
const axePath = createRequire(import.meta.url).resolve('axe-core/axe.min.js');
const results = [], failures = [], writes = [], external = [], errors = [];
const allCases = [[320,568],[360,640],[390,844],[568,320],[768,1024],[999,768],[1000,650],
  [1024,768],[1280,720],[1366,768],[1440,900],[1920,1080],[390,844,'reduce'],[1440,900,'reduce']];
const cases = process.env.SHOP_PRO_LAYOUT_BASELINE ? [[1440,900]] : allCases;
let lastPage;
function check(ok,message,evidence) { if (!ok) failures.push({message,...evidence}); }
async function navigate(page,name) {
  await page.waitForFunction(label=>[...document.querySelectorAll('button')].some(button=>
    [label,'More navigation options'].includes(button.getAttribute('aria-label') || button.textContent.trim()) && button.checkVisibility()),name);
  let button;
  for (const candidate of await page.getByRole('button',{name,exact:true}).all()) if (await candidate.isVisible()) button=candidate;
  if (!button) { await page.getByRole('button',{name:'More navigation options'}).click(); button=page.getByRole('button',{name,exact:true}).last(); }
  await button.click();
  await page.getByRole('heading',{name,exact:true}).first().waitFor();
  await page.waitForFunction(()=>!document.querySelector('.sp-workspace-page [aria-busy="true"]'));
}
async function cards(page,context,phase) {
  await Promise.all([page.locator('.cashbook-form-panel').waitFor(),page.locator('.cashbook-register').waitFor()]);
  // Read both cards in one render turn; lazy content can resize the row between separate protocol calls.
  const {form,register}=await page.evaluate(()=>{
    const bounds=selector=>{
      const rect=document.querySelector(selector)?.getBoundingClientRect();
      return rect ? {x:rect.x,y:rect.y,width:rect.width,height:rect.height} : null;
    };
    return {form:bounds('.cashbook-form-panel'),register:bounds('.cashbook-register')};
  });
  assert.ok(form && register);
  const sideBySide=Math.abs(form.y-register.y)<2;
  const evidence={...context,phase,form,register};
  if (sideBySide) {
    check(Math.abs(form.height-register.height)<=2,'Desktop cards must share their row height',evidence);
    check(Math.abs(form.width-register.width)<=2,'Desktop cards must have balanced widths',evidence);
  } else check(register.y>=form.y+form.height+10,'Stacked cards must retain comfortable separation',evidence);
  check(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'Page must fit viewport',evidence);
  results.push({kind:'cards',...evidence});
}
async function centered(page,dialog,context,phase) {
  await dialog.waitFor();
  await page.waitForTimeout(280);
  const rect=await dialog.boundingBox(),viewport=await page.evaluate(()=>({width:innerWidth,height:innerHeight}));
  assert.ok(rect);
  const delta={x:rect.x+rect.width/2-viewport.width/2,y:rect.y+rect.height/2-viewport.height/2};
  const evidence={...context,phase,rect,viewport,delta};
  check(Math.abs(delta.x)<=2 && Math.abs(delta.y)<=2,'Dialog must be centered on the viewport',evidence);
  check(rect.x>=9 && rect.x+rect.width<=viewport.width-9 && rect.y>=9 && rect.y+rect.height<=viewport.height-9,
    'Dialog must keep viewport gutters',evidence);
  const overflow=await dialog.evaluate(element=>({width:element.clientWidth,content:element.scrollWidth}));
  check(overflow.content<=overflow.width+1,'Dialog must not overflow horizontally',evidence);
  results.push({kind:'dialog',...evidence});
}
try {
  for (let index=0;index<cases.length;index++) {
    const [width,height,motion='no-preference']=cases[index],theme=index%2?'dark':'light',label=`${width}-${height}-${motion}`;
    const metadata={width,height,motion,theme};
    const context=await browser.newContext({viewport:{width,height},colorScheme:theme,reducedMotion:motion,serviceWorkers:'block'});
    await context.addInitScript(value=>localStorage.setItem('yaqoob-theme',value),theme);
    await context.route('**/*',route=>{
      const request=route.request(),url=new URL(request.url());
      if (!['GET','HEAD'].includes(request.method())) { writes.push({method:request.method(),path:url.pathname});return route.abort(); }
      if (url.origin!==base.origin && !['data:','blob:'].includes(url.protocol)) {external.push(url.origin);return route.abort();}
      return route.continue();
    });
    const page=await context.newPage();lastPage=page;page.setDefaultTimeout(20000);
    page.on('pageerror',error=>errors.push(error.message));
    await page.goto(base.href);
    await page.getByRole('button',{name:'Try demo',exact:true}).click();
    await navigate(page,'Cash Book');
    await cards(page,metadata,'initial');
    const form=page.getByRole('form',{name:'New Cash Book entry'}),note=`Viewport sample ${width} ${height}. `+'Synthetic receipt description. '.repeat(8);
    await form.getByLabel('Amount',{exact:true}).fill('12.34');
    await form.getByRole('button',{name:'Add a note',exact:true}).click();
    await form.getByLabel('Description',{exact:true}).fill(note);
    await form.getByRole('button',{name:'Post entry',exact:true}).click();
    await form.getByRole('status').filter({hasText:'Entry posted.'}).waitFor();
    await cards(page,metadata,'note and posting feedback');
    const receipt=page.locator('.cashbook-register').getByRole('button',{name:'View receipt for Income',exact:true}).first();
    await receipt.evaluate(element=>{element.dataset.focusProof='receipt-opener';});
    await receipt.click();
    const dialog=page.getByRole('dialog',{name:'Entry receipt'});
    await centered(page,dialog,metadata,'receipt');
    await dialog.getByText('Audit details',{exact:true}).click();
    await centered(page,dialog,metadata,'expanded receipt');
    if (width===390 || width===1440) await page.screenshot({path:resolve(output,`receipt-${label}.png`),fullPage:true});
    await page.addScriptTag({path:axePath});
    const violations=await page.evaluate(async()=> (await window.axe.run(document,{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21aa']}})).violations.map(item=>({id:item.id,impact:item.impact})));
    check(!violations.length,'Receipt must retain automated accessibility checks',{...metadata,violations});
    check(await dialog.evaluate(element=>element.contains(document.activeElement)),'Focus must remain in the receipt',metadata);
    await page.keyboard.press('Escape');await dialog.waitFor({state:'hidden'});
    await page.waitForFunction(()=>document.activeElement?.getAttribute('data-focus-proof')==='receipt-opener');
    if (width===390 || width===1440) await page.screenshot({path:resolve(output,`cards-${label}.png`),fullPage:true});
    if (width===390 || width===1440 || width===568) {
      await navigate(page,'Reports');await page.getByRole('button',{name:'Export',exact:true}).click();
      const exportDialog=page.getByRole('dialog',{name:'Export report'});await centered(page,exportDialog,metadata,'shared export dialog');
      await page.keyboard.press('Escape');await exportDialog.waitFor({state:'hidden'});
    }
    await context.close();console.log(`Checked Quick Entry and receipts at ${width}×${height}, ${theme}, ${motion}`);
  }
  await writeFile(resolve(output,'results.json'),JSON.stringify({results,failures,writes,external,errors},null,2));
  assert.deepEqual(writes,[]);assert.deepEqual(external,[]);assert.deepEqual(errors,[]);
  assert.deepEqual(failures,[],`Layout failures: ${JSON.stringify(failures)}`);
  console.log(`Passed ${results.length} responsive card/dialog geometry checks across ${cases.length} viewport/motion cases.`);
} catch (error) {
  if (lastPage && !lastPage.isClosed()) await lastPage.screenshot({path:resolve(output,'failure.png'),fullPage:true});
  throw error;
} finally {await browser.close();}
