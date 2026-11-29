import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {chromium} from 'playwright';
const owner=fs.readFileSync('owner.html','utf8'),worker=fs.readFileSync('worker.js','utf8');
assert.ok(worker.includes('const OWNER_HTML = '+JSON.stringify(owner)+';'),'embedded owner mismatch');
for(const m of owner.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi))if(m[1].trim())new vm.Script(m[1]);
const a=worker.indexOf('const ZP_FEED_SOURCE_CHECKED'),b=worker.indexOf('const ZP_FEED_BY_ID=new Map(ZP_FEED_CATALOG.map(p=>[p.id,p]));');
const ctx=vm.createContext({});vm.runInContext(worker.slice(a,b)+';globalThis.catalog=ZP_FEED_CATALOG;',ctx);
const catalog=JSON.parse(JSON.stringify(ctx.catalog));
const live=process.env.ZENO_LIVE_URL||'';
const expected=owner.match(/const ZENO_OWNER_UI_REVISION='([^']+)'/)?.[1];
const url=live?live+'?ui='+encodeURIComponent(expected):'https://zeno.test/owner';
const browser=await chromium.launch({headless:true});
try{
 const page=await browser.newPage({viewport:{width:390,height:800},isMobile:true,hasTouch:true,serviceWorkers:'block'});
 // Live verification loads actual deployed HTML and public product images only.
 // No production account or API calls: use read-only synthetic pets and catalog fixture.
 await page.route('**/*',route=>{
  const request=route.request();
  if(request.url()===url)return live?route.continue():route.fulfill({status:200,contentType:'text/html',body:owner});
  if(live&&request.method()==='GET'&&request.resourceType()==='image'&&(/^https:\/\/raw\.githubusercontent\.com\/rlaehdus2477-cpu\/Zeno\//.test(request.url())||request.url().startsWith(new URL(live).origin+'/images/')))return route.continue();
  return route.abort();
 });
 const response=await page.goto(url,{waitUntil:'domcontentloaded',timeout:45000});
 assert.ok(response?.ok(),'owner route unavailable');
 await page.waitForFunction(()=>typeof ZP_VIEWS!=='undefined'&&typeof zpNu==='function');
 if(live){assert.ok(expected);assert.equal(await page.evaluate(()=>ZENO_OWNER_UI_REVISION),expected,'deployed owner revision mismatch');fs.mkdirSync('screenshots/live-nutrition',{recursive:true});}
 await page.evaluate(catalog=>{
   state.ownerToken='test-only';state.page='pass';
   const z=zpState();z.view='nutrition';z.passLoaded=true;z.pass={active:true};
   const pets=[{id:'cat',name:'고양이',species:'고양이',age:'5살',weight:'4kg'},{id:'dog',name:'강아지',species:'강아지',age:'3살',weight:'7kg'}];
   Object.assign(zpNu(),{loaded:true,pets,petId:'cat',catalog,profiles:{},age:'all'});
   render();
 },catalog);
 const rows=page.locator('.nu-row-button');
 for(const width of [320,360,390,412]){
  await page.setViewportSize({width,height:800});
  assert.ok(await rows.count()>4);
  const sizes=await page.evaluate(()=>{const l=document.querySelector('.nu-list'),b=document.querySelector('.nu-brands'),f=document.querySelector('.nu-fixed');return {overflow:l.scrollWidth-l.clientWidth,max:l.scrollHeight-l.clientHeight,brand:b.clientWidth,body:document.documentElement.scrollWidth-innerWidth,head:f.getBoundingClientRect().top};});
  assert.ok(sizes.overflow<=1&&sizes.body<=1&&sizes.max>0&&sizes.brand>0,JSON.stringify(sizes));
  const geometry=await page.evaluate(()=>{const l=document.querySelector('.nu-list'),rect=l.getBoundingClientRect(),nav=document.querySelector('.mobilebar'),n=nav?.getBoundingClientRect(),visible=[...l.querySelectorAll('.nu-row-button')].filter(el=>{const r=el.getBoundingClientRect();return r.top>=rect.top-1&&r.bottom<=rect.bottom+1}).length;return {visible,bottom:rect.bottom,navTop:n&&n.height?n.top:innerHeight};});
  assert.ok(geometry.visible>=4,'fewer than four fully visible products '+JSON.stringify(geometry));
  assert.ok(geometry.bottom<=geometry.navTop+1,'bottom navigation overlaps products '+JSON.stringify(geometry));
  if(live)await page.screenshot({path:'screenshots/live-nutrition/catalog-'+width+'.png'});
  await page.locator('.nu-list').evaluate(el=>el.scrollTop=el.scrollHeight);
  assert.equal(await page.locator('.nu-fixed').evaluate(el=>el.getBoundingClientRect().top),sizes.head);
  await page.locator('.nu-list').evaluate(el=>el.scrollTop=0);
 }
 await page.locator('[data-zp="nu-brand"][data-value="로얄캐닌"]').click();
 assert.ok(await rows.count()>0);
 await rows.first().click();assert.equal(await page.locator('.nu-detail').count(),1);
 if(live)await page.screenshot({path:'screenshots/live-nutrition/expanded.png'});
 await rows.first().click();assert.equal(await page.locator('.nu-detail').count(),0);
 await page.locator('[data-zp="nu-search-toggle"]').click();await page.locator('.nu-search input').fill('존재하지않는제품');await page.locator('.nu-search button[type=submit]').click();assert.equal(await rows.count(),0);
 await page.locator('[data-zp="nu-search-clear"]').click();assert.ok(await rows.count()>0);
 await page.locator('[data-zp="nu-tab"][data-value="rx"]').click();assert.equal(await rows.count(),0);
 await page.locator('[data-zp="nu-tab"][data-value="general"]').click();
 await page.locator('[data-zp="nu-pet"][data-value="dog"]').click();assert.match(await page.locator('.zp-nu-pet').innerText(),/강아지/);
 console.log('PASS: compact nutrition browser mobile widths, brand, search, detail, rx gate, pet switch');
}finally{await browser.close()}
