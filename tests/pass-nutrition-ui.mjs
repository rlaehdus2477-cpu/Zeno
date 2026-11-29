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
 const fileResponses = new Map();
 const pageOrigin = new URL(url).origin;
 page.on('response', response => {
   const imageUrl = new URL(response.url());
   if (imageUrl.origin === pageOrigin && imageUrl.pathname.startsWith('/images/feeds/')) {
     fileResponses.set(imageUrl.pathname, response);
   }
 });
 // Live verification loads actual deployed HTML and public product images only.
 // No production account or API calls: use read-only synthetic pets and catalog fixture.
 await page.route('**/*',route=>{
  const request=route.request();
  if(request.url()===url)return live?route.continue():route.fulfill({status:200,contentType:'text/html',body:owner});
  if(request.method()==='GET' && request.resourceType()==='image'){
   const imageUrl = new URL(request.url());
   if(imageUrl.origin===pageOrigin && /^\/images\/feeds\/[a-z0-9-]+\.webp$/.test(imageUrl.pathname)){
    return live ? route.continue() : route.fulfill({path:'.'+imageUrl.pathname,contentType:'image/webp'});
   }
   if(catalog.some(p=>p.photo?.url===request.url())){
    if(live)return route.continue();
    // Third-party images are stubbed only in offline layout tests.
    return route.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="56" height="70"><rect width="56" height="70" fill="white"/></svg>'});
   }
  }
  return route.abort();
 });
 const response=await page.goto(url,{waitUntil:'domcontentloaded',timeout:45000});
 assert.ok(response?.ok(),'owner route unavailable');
 await page.waitForFunction(()=>typeof ZP_VIEWS!=='undefined'&&typeof zpNu==='function');
 if(live){assert.ok(expected);assert.equal(await page.evaluate(()=>ZENO_OWNER_UI_REVISION),expected,'deployed owner revision mismatch');fs.mkdirSync('screenshots/live-nutrition',{recursive:true});}
 await page.waitForFunction(()=>typeof zenoStartPending!=='undefined'&&!zenoStartPending&&!!state.appError);
 await page.evaluate(catalog=>{
   // All account/API calls are deliberately blocked. Disable retry and clear the simulated connectivity error before rendering read-only fixtures.
   clearTimeout(zenoStartRetry);zenoStartRetry=null;zenoStarted=true;state.appError='';
   state.ownerToken='test-only';state.page='pass';
   const z=zpState();z.view='nutrition';z.passLoaded=true;z.pass={active:true};
   const pets=[{id:'cat',name:'고양이',species:'고양이',age:'5살',weight:'4kg'},{id:'dog',name:'강아지',species:'강아지',age:'3살',weight:'7kg'}];
   Object.assign(zpNu(),{loaded:true,pets,petId:'cat',catalog,profiles:{},age:'all'});
   render();
 },catalog);
 assert.equal(await page.locator('.content > .banner.warning').count(),0,'fixture connectivity banner');
 const rows=page.locator('.nu-row-button');
 const screenshotDir=live?'screenshots/live-nutrition':'screenshots/nutrition-preview';
 fs.mkdirSync(screenshotDir,{recursive:true});
 for(const width of [320,360,390,412,430]){
  await page.setViewportSize({width,height:800});
  await page.evaluate(()=>window.scrollTo({top:0,left:0,behavior:'instant'}));
  assert.ok(await rows.count()>4);
  const geometry=await page.evaluate(()=>{
   const root=document.querySelector('.zp-nu'),l=document.querySelector('.nu-list'),b=document.querySelector('.nu-brands'),nav=document.querySelector('.mobilebar'),n=nav?.getBoundingClientRect(),navTop=n&&n.height?n.top:innerHeight;
   const browser=document.querySelector('.nu-browser'),selected=b.querySelector('[aria-pressed="true"]'),row=l.querySelector('.nu-row-button'),photo=row.querySelector('.nu-photo-box'),filter=document.querySelector('.nu-filterbar button'),tab=document.querySelector('.zp-nu-tabs button');
   const br=browser.getBoundingClientRect(),rr=root.getBoundingClientRect(),sr=b.getBoundingClientRect(),rs=row.getBoundingClientRect();
   const css=el=>getComputedStyle(el),visible=[...l.querySelectorAll('.nu-row-button')].filter(el=>{const r=el.getBoundingClientRect();return r.top>=l.getBoundingClientRect().top-1&&r.bottom<=Math.min(navTop,l.getBoundingClientRect().bottom)+1}).length;
   return {visible,body:document.documentElement.scrollWidth-innerWidth,left:rr.left,right:rr.right,railWidth:sr.width,sidebarBottom:sr.bottom,browserBottom:br.bottom,sideBg:css(b).backgroundColor,selectedBg:css(selected).backgroundColor,selectedRadius:parseFloat(css(selected).borderTopLeftRadius),selectedShadow:css(selected).boxShadow,brandBorder:parseFloat(css(selected).borderBottomWidth),rowBorder:parseFloat(css(row).borderBottomWidth),articleBorder:parseFloat(css(row.parentElement).borderBottomWidth),photoWidth:photo.getBoundingClientRect().width,photoHeight:photo.getBoundingClientRect().height,photoBg:css(photo).backgroundColor,rowHeight:rs.height,filterRadius:parseFloat(css(filter).borderTopLeftRadius),filterOverflow:css(filter.parentElement).overflowX,tabFlex:css(tab).flexGrow,listOverflow:css(l).overflowY,brandOverflow:css(b).overflowY,rootHeight:rr.height,navTop,listTop:l.getBoundingClientRect().top,listBottom:l.getBoundingClientRect().bottom};
  });
  assert.ok(geometry.body<=1&&Math.abs(geometry.left)<=1&&Math.abs(geometry.right-width)<=1,'not full bleed '+JSON.stringify(geometry));
  assert.ok(Math.abs(geometry.railWidth-78)<=1&&Math.abs(geometry.sidebarBottom-geometry.browserBottom)<=1,'sidebar geometry '+JSON.stringify(geometry));
  assert.equal(geometry.sideBg,'rgb(241, 244, 247)');assert.equal(geometry.selectedBg,'rgb(255, 255, 255)');
  assert.ok(geometry.selectedRadius===0&&geometry.selectedShadow.includes('inset')&&geometry.brandBorder===0,'brand selection '+JSON.stringify(geometry));
  assert.ok(geometry.rowBorder===0&&geometry.articleBorder===1&&geometry.photoWidth===(width<=350?50:56)&&geometry.photoHeight===(width<=350?64:70)&&geometry.rowHeight>=72&&geometry.rowHeight<=84&&geometry.photoBg==='rgba(0, 0, 0, 0)','product appearance '+JSON.stringify(geometry));
  assert.ok(geometry.filterRadius>=14&&geometry.filterOverflow==='auto'&&geometry.tabFlex==='0'&&geometry.listOverflow==='auto'&&geometry.brandOverflow==='auto','tabs/filter/scroll '+JSON.stringify(geometry));
  assert.ok(geometry.visible>=5,'fewer than five fully visible products '+JSON.stringify(geometry));
  await page.screenshot({path:screenshotDir+'/catalog-'+width+'.png'});
  const bottom=await page.evaluate(()=>{const l=document.querySelector('.nu-list'),b=document.querySelector('.nu-brands'),last=[...l.querySelectorAll('.nu-row-button')].at(-1),before=b.scrollTop;const outer=window.scrollY;last.scrollIntoView({block:'end',behavior:'instant'});const lr=l.getBoundingClientRect(),r=last.getBoundingClientRect();return {last:r.bottom,first:r.top,listTop:lr.top,listBottom:lr.bottom,scroll:l.scrollTop,brandUnchanged:b.scrollTop===before,outerUnchanged:window.scrollY===outer}});
  assert.ok(bottom.scroll>0&&bottom.last<=bottom.listBottom+1&&bottom.first>=bottom.listTop-1&&bottom.brandUnchanged&&bottom.outerUnchanged,'independent product scroll '+JSON.stringify(bottom));
  await page.locator('.nu-list').evaluate(el=>el.scrollTop=0);
 }
 await page.locator('[data-zp="nu-brand"][data-value="로얄캐닌"]').click();
 assert.ok(await rows.count()>0);
 const imageRow=page.locator('[data-zp="nu-open"][data-id="rc-cat-indoor-27"]');
 await imageRow.scrollIntoViewIfNeeded();
 await page.waitForFunction(()=>{const img=document.querySelector('[data-id="rc-cat-indoor-27"] img');return img?.complete&&img.naturalWidth>0;},{},{timeout:15000});
 assert.equal(await imageRow.locator('svg').first().evaluate(el=>getComputedStyle(el).display),'none','photo placeholder visible');
 await page.screenshot({path:screenshotDir+'/brand-selected.png'});
 await rows.first().click();assert.equal(await page.locator('.nu-detail').count(),1);assert.match(await page.locator('.nu-full-name').innerText(),/로얄캐닌/);
 await page.screenshot({path:screenshotDir+'/expanded.png'});
 await rows.first().click();assert.equal(await page.locator('.nu-detail').count(),0);
 assert.equal(await page.locator('[data-zp="nu-panel"][data-value="price"], [data-zp="nu-price-band"]').count(),0);
 await page.locator('[data-zp="nu-panel"][data-value="all"]').click();assert.doesNotMatch(await page.locator('.nu-filterpanel').innerText(),/가격대|직접 입력한 구매 가격/);await page.locator('.nu-panel-actions [data-zp="nu-panel"]').click();
 await page.locator('[data-zp="nu-search-toggle"]').click();await page.locator('.nu-search input').fill('존재하지않는제품');await page.locator('.nu-search button[type=submit]').click();assert.equal(await rows.count(),0);
 await page.locator('[data-zp="nu-search-clear"]').click();assert.ok(await rows.count()>0);
 await page.locator('[data-zp="nu-tab"][data-value="rx"]').click();assert.equal(await rows.count(),0);
 await page.locator('[data-zp="nu-tab"][data-value="general"]').click();
 await page.locator('[data-zp="nu-pet"][data-value="dog"]').click();assert.match(await page.locator('.zp-nu-pet').innerText(),/강아지/);
 await page.setViewportSize({width:390,height:800});
 const photos = catalog.filter(product => product.photo?.url);
 let verified = 0;
 for (const [petId, species] of [['cat','고양이'], ['dog','강아지']]) {
   for (const [tab, kind] of [['general','일반식'], ['rx','처방식']]) {
     const products = photos.filter(product => product.species === species && product.kind === kind);
     if (!products.length) continue;
     const conditions = [...new Set(products.flatMap(product => product.conditions || []))];
     await page.evaluate(({petId,tab,conditions}) => {
       const n = zpNu();
       Object.assign(n, {petId,tab,age:'all',brand:'all',query:'',feat:[],form:'all'});
       n.profiles[petId] = {conditions,vetRecommended:true,allergies:[]};
       render();
     }, {petId,tab,conditions});
     for (const {id,photo} of products) {
       const row = page.locator('.nu-row-button[data-id="'+id+'"]');
       await row.scrollIntoViewIfNeeded();
       const image = row.locator('.zp-nu-photo');
       const display = await image.evaluate(async img => {
         await img.decode();
         const box = img.getBoundingClientRect();
         return [img.currentSrc,img.naturalWidth>0 && img.naturalHeight>0,box.width,box.height,getComputedStyle(img).objectFit];
       });
       assert.deepEqual(display, [new URL(photo.url,url).href,true,56,70,'contain'], id);
       if (photo.url.startsWith('/images/feeds/')) {
         const response = fileResponses.get(photo.url);
         assert.equal(response?.status(),200,id);
         assert.match(response.headers()['content-type'],/^image\/webp\b/i,id);
         assert.ok((await response.body()).equals(fs.readFileSync('.'+photo.url)),id+' WebP bytes');
       }
       verified++;
     }
   }
 }
 assert.equal(verified,photos.length);
 console.log('PASS: '+verified+' catalog images decoded at 390px; '+fileResponses.size+' same-origin WebPs matched repository bytes');
 console.log('PASS: compact nutrition browser mobile widths, brand, search, detail, rx gate, pet switch');
}finally{await browser.close()}
