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
const browser=await chromium.launch({headless:true});
try{
 const page=await browser.newPage({viewport:{width:390,height:800},isMobile:true,hasTouch:true});
 await page.route('**/*',route=>route.request().url()==='https://zeno.test/owner'?route.fulfill({status:200,contentType:'text/html',body:owner}):route.abort());
 await page.goto('https://zeno.test/owner',{waitUntil:'domcontentloaded'});
 await page.waitForFunction(()=>typeof ZP_VIEWS!=='undefined'&&typeof zpNu==='function');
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
  await page.locator('.nu-list').evaluate(el=>el.scrollTop=el.scrollHeight);
  assert.equal(await page.locator('.nu-fixed').evaluate(el=>el.getBoundingClientRect().top),sizes.head);
  await page.locator('.nu-list').evaluate(el=>el.scrollTop=0);
 }
 await page.locator('[data-zp="nu-brand"][data-value="로얄캐닌"]').click();
 assert.ok(await rows.count()>0);
 await rows.first().click();assert.equal(await page.locator('.nu-detail').count(),1);
 await rows.first().click();assert.equal(await page.locator('.nu-detail').count(),0);
 await page.locator('[data-zp="nu-search-toggle"]').click();await page.locator('.nu-search input').fill('존재하지않는제품');await page.locator('.nu-search button[type=submit]').click();assert.equal(await rows.count(),0);
 await page.locator('[data-zp="nu-search-clear"]').click();assert.ok(await rows.count()>0);
 await page.locator('[data-zp="nu-tab"][data-value="rx"]').click();assert.equal(await rows.count(),0);
 await page.locator('[data-zp="nu-tab"][data-value="general"]').click();
 await page.locator('[data-zp="nu-pet"][data-value="dog"]').click();assert.match(await page.locator('.zp-nu-pet').innerText(),/강아지/);
 console.log('PASS: compact nutrition browser mobile widths, brand, search, detail, rx gate, pet switch');
}finally{await browser.close()}
