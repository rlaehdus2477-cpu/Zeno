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
   const pets=[{id:'cat',name:'고양이',species:'고양이',age:'5살',weight:'4kg'},{id:'dog',name:'강아지',species:'강아지',age:'12살',weight:'7kg'}];
   Object.assign(zpNu(),{loaded:true,pets,petId:'cat',catalog,profiles:{cat:{neutered:'yes',bodyCondition:'over',activity:'normal',conditions:['신장 질환'],allergies:[]},dog:{neutered:'no',bodyCondition:'ideal',activity:'high',conditions:[],allergies:[]}},tab:'personal',age:'auto',sort:'match'});
   render();
 },catalog);
 assert.equal(await page.locator('.content > .banner.warning').count(),0,'fixture connectivity banner');
 const rows=page.locator('.nu-row-button');
 const petPicker=page.getByRole('combobox',{name:'반려동물 선택'});
 const sortPicker=page.getByRole('combobox',{name:'상품 정렬'});
 const screenshotDir=live?'screenshots/live-nutrition':'screenshots/nutrition-preview';
 fs.mkdirSync(screenshotDir,{recursive:true});
 for(const width of [360,390,768,1024]){
  await page.setViewportSize({width,height:800});
  const checkMobileTop=async state=>{
   if(width>390)return;
   const top=await page.locator('.nu-list').evaluate(list=>list.getBoundingClientRect().top);
   assert.ok(top>0&&top<=240,width+'px / '+state+': list starts at '+top+'px');
  };
  await page.evaluate(()=>{Object.assign(zpNu(),{petId:'cat',tab:'personal',age:'auto',sort:'match',brand:'all',query:'',searching:false,feat:[],form:'all',filterPanel:'',open:null,profileExpanded:false});render()});
  await page.evaluate(()=>window.scrollTo({top:0,left:0,behavior:'instant'}));
  assert.ok(await rows.count()>4);
  const geometry=await page.evaluate(()=>{
   const root=document.querySelector('.zp-nu'),l=document.querySelector('.nu-list'),b=document.querySelector('.nu-brands'),nav=document.querySelector('.mobilebar'),n=nav?.getBoundingClientRect(),navTop=n&&n.height?n.top:innerHeight;
   const browser=document.querySelector('.nu-browser'),selected=b.querySelector('[aria-pressed="true"]'),row=l.querySelector('.nu-row-button'),photo=row.querySelector('.nu-photo-box'),filter=document.querySelector('.nu-filterbar button'),tab=document.querySelector('.zp-nu-tabs button');
   const br=browser.getBoundingClientRect(),rr=root.getBoundingClientRect(),sr=b.getBoundingClientRect(),rs=row.getBoundingClientRect();
   const css=el=>getComputedStyle(el),visible=[...l.querySelectorAll('.nu-row-button')].filter(el=>{const r=el.getBoundingClientRect();return r.top>=l.getBoundingClientRect().top-1&&r.bottom<=Math.min(navTop,l.getBoundingClientRect().bottom)+1}).length;
   return {visible,body:document.documentElement.scrollWidth-innerWidth,left:rr.left,right:rr.right,railWidth:sr.width,browserWidth:br.width,contentLeft:root.closest('main').getBoundingClientRect().left,contentRight:root.closest('main').getBoundingClientRect().right,sidebarBottom:sr.bottom,browserBottom:br.bottom,sideBg:css(b).backgroundColor,selectedBg:css(selected).backgroundColor,selectedRadius:parseFloat(css(selected).borderTopLeftRadius),selectedShadow:css(selected).boxShadow,brandBorder:parseFloat(css(selected).borderBottomWidth),rowBorder:parseFloat(css(row).borderBottomWidth),articleBorder:parseFloat(css(row.parentElement).borderBottomWidth),photoWidth:photo.getBoundingClientRect().width,photoHeight:photo.getBoundingClientRect().height,photoBg:css(photo).backgroundColor,rowHeight:rs.height,filterRadius:parseFloat(css(filter).borderTopLeftRadius),filterOverflow:css(filter.parentElement).overflowX,tabFlex:css(tab).flexGrow,listOverflow:css(l).overflowY,brandOverflow:css(b).overflowY,rootHeight:rr.height,navTop,listTop:l.getBoundingClientRect().top,listBottom:l.getBoundingClientRect().bottom};
  });
  assert.ok(geometry.body<=1&&Math.abs(geometry.left-geometry.contentLeft)<=1&&Math.abs(geometry.right-geometry.contentRight)<=1&&(width>750||(Math.abs(geometry.left)<=1&&Math.abs(geometry.right-width)<=1)),'not full bleed within app content '+JSON.stringify(geometry));
  assert.ok(Math.abs(geometry.railWidth-Math.min(200,Math.max(74,geometry.browserWidth*.21)))<=1&&Math.abs(geometry.sidebarBottom-geometry.browserBottom)<=1,'sidebar geometry '+JSON.stringify(geometry));
  assert.equal(geometry.sideBg,'rgb(243, 245, 247)');assert.equal(geometry.selectedBg,'rgb(255, 255, 255)');
  assert.ok(geometry.selectedRadius===0&&geometry.selectedShadow==='none'&&geometry.brandBorder===0,'brand selection '+JSON.stringify(geometry));
  assert.ok(geometry.rowBorder===0&&geometry.articleBorder===1&&geometry.photoWidth===72&&geometry.photoHeight===90&&geometry.rowHeight>=96&&geometry.rowHeight<=124&&geometry.photoBg==='rgba(0, 0, 0, 0)','product appearance '+JSON.stringify(geometry));
  assert.ok(geometry.filterRadius>=14&&geometry.filterOverflow==='auto'&&geometry.tabFlex==='1'&&geometry.listOverflow==='auto'&&geometry.brandOverflow==='auto','tabs/filter/scroll '+JSON.stringify(geometry));
  assert.ok(geometry.visible>=4&&geometry.visible>=Math.floor((Math.min(geometry.navTop,geometry.listBottom)-geometry.listTop)/geometry.rowHeight)-1,'insufficient visible products for 96px rows '+JSON.stringify(geometry));
  const header=await page.locator('.nu-listhead').evaluate(el=>{
   const box=el.getBoundingClientRect(),count=el.querySelector('.nu-count').getBoundingClientRect();
   const select=el.querySelector('select'),sort=select.getBoundingClientRect(),arrow=el.querySelector('svg').getBoundingClientRect(),style=getComputedStyle(select);
   const copy=el.cloneNode(true);copy.querySelector('select').remove();
   return {height:box.height,bottom:box.bottom,sameLine:count.right<=sort.left&&count.top<sort.bottom&&sort.top<count.bottom,font:style.fontSize,weight:style.fontWeight,color:style.color,appearance:style.appearance,arrow:[arrow.width,arrow.height],text:copy.textContent.trim()};
  });
  assert.ok(header.height>=36&&header.height<=40&&header.sameLine,'catalog header '+JSON.stringify(header));
  assert.deepEqual([header.font,header.weight,header.color,header.appearance,header.arrow],['12px','400','rgb(100, 116, 139)','none',[12,12]]);
  assert.equal(header.text,'상품 '+await rows.count()+'개','only the count appears outside the sort control');
  if(width<=390)assert.ok(header.bottom<=240&&geometry.listTop<=240,'viewport top to first product '+JSON.stringify({header,listTop:geometry.listTop}));
  console.log(width+'px: product list starts at '+geometry.listTop+'px, list header '+header.height+'px');
  await page.screenshot({path:screenshotDir+'/catalog-'+width+'.png'});
  const bottom=await page.evaluate(()=>{const l=document.querySelector('.nu-list'),b=document.querySelector('.nu-brands'),last=[...l.querySelectorAll('.nu-row-button')].at(-1),before=b.scrollTop;const outer=window.scrollY;last.scrollIntoView({block:'end',behavior:'instant'});const lr=l.getBoundingClientRect(),r=last.getBoundingClientRect();return {last:r.bottom,first:r.top,listTop:lr.top,listBottom:lr.bottom,scroll:l.scrollTop,brandUnchanged:b.scrollTop===before,outerUnchanged:window.scrollY===outer}});
  assert.ok(bottom.scroll>0&&bottom.last<=bottom.listBottom+1&&bottom.first>=bottom.listTop-1&&bottom.brandUnchanged&&bottom.outerUnchanged,'independent product scroll '+JSON.stringify(bottom));
  await page.locator('.nu-list').evaluate(el=>el.scrollTop=0);
  const click=async (key,value)=>page.locator('[data-zp="nu-'+key+'"]'+(value===undefined?'':'[data-value="'+value+'"]')).click();
  const resultIds=()=>rows.evaluateAll(els=>els.map(el=>el.dataset.id).sort());
  const expectedIds=(species,stage)=>catalog.filter(p=>p.species===species&&p.kind==='일반식'&&(!stage||[stage,'all'].includes(p.lifeStage))).map(p=>p.id).sort();
  assert.deepEqual(await resultIds(),expectedIds('고양이','adult'),'cat age results '+width);
  assert.equal(await page.locator('[data-zp="nu-tab"][data-value="personal"]').getAttribute('aria-pressed'),'true');
  assert.equal(await petPicker.inputValue(),'cat');
  assert.equal(await page.locator('.nu-personal select').count(),1);
  assert.match(await page.locator('.nu-personal-basics').innerText(),/5살 · 4kg · 중성화 완료[\s\S]*등록 질환 신장 질환/);
  assert.doesNotMatch(await page.locator('.nu-personal').innerText(),/자동 탐색|중성화 후 체중 변화 확인/);
  assert.match(await page.locator('.nu-filterbar').innerText(),/성묘/);
  assert.match(await rows.first().innerText(),/중성화 표기|체중 관리 표기/);
  await click('profile-toggle');assert.ok(await page.locator('.nu-profile-data').isVisible());
  await checkMobileTop('profile details');
  assert.match(await page.locator('.nu-profile-data').innerText(),/과체중/);
  assert.match(await page.locator('#nu-profile-details').innerText(),/자동 탐색[\s\S]*체중 관리 표기[\s\S]*중성화 후 체중 변화 확인/);
  await click('edit');assert.ok(await page.locator('form[data-zp-form="nu-profile"]').isVisible());
  await checkMobileTop('profile editor');
  await click('edit-close');await click('profile-toggle');
  assert.equal(await sortPicker.inputValue(),'match');
  await sortPicker.selectOption('name');
  const ordered=await rows.evaluateAll(els=>els.map(el=>el.dataset.id));
  const byName=catalog.filter(p=>ordered.includes(p.id)).sort((a,b)=>a.name.localeCompare(b.name,'ko')||a.brand.localeCompare(b.brand,'ko'));
  assert.deepEqual(ordered,byName.map(p=>p.id),'name sort '+width);
  await sortPicker.selectOption('match');
  await click('panel','age');assert.equal(await page.locator('[data-zp="nu-age"][data-value="auto"]').getAttribute('aria-pressed'),'true');
  await click('age','senior');assert.deepEqual(await resultIds(),expectedIds('고양이','senior'));
  await click('age','auto');assert.deepEqual(await resultIds(),expectedIds('고양이','adult'));
  await click('panel','age');
  await click('brand','로얄캐닌');
  assert.deepEqual(await resultIds(),catalog.filter(p=>p.brand==='로얄캐닌'&&p.species==='고양이'&&p.kind==='일반식'&&['adult','all'].includes(p.lifeStage)).map(p=>p.id).sort());
  await click('search-toggle');await page.locator('.nu-search input').fill('인도어');await page.locator('.nu-search button[type=submit]').click();
  const matches=await resultIds();assert.ok(matches.includes('rc-cat-indoor-27'));assert.ok(matches.every(id=>catalog.find(p=>p.id===id).brand==='로얄캐닌'));
  const target=page.locator('[data-zp="nu-open"][data-id="rc-cat-indoor-27"]');await target.scrollIntoViewIfNeeded();
  const img=target.locator('img');const imageBox=await img.evaluate(async el=>{await el.decode();const r=el.getBoundingClientRect();return [el.naturalWidth>0,r.width,r.height,getComputedStyle(el).objectFit]});
  assert.deepEqual(imageBox,[true,72,90,'contain'],'image '+width);
  await target.click();assert.ok(await page.locator('.nu-detail').isVisible());assert.match(await page.locator('.nu-detail').innerText(),/공식 자료|제조사/);await target.click();assert.equal(await page.locator('.nu-detail').count(),0);
  await click('search-clear');await click('search-toggle');await petPicker.selectOption('dog');
  assert.deepEqual(await resultIds(),expectedIds('강아지','senior'),'dog age results '+width);
  assert.equal(await petPicker.inputValue(),'dog');
  assert.match(await page.locator('.nu-personal-basics').innerText(),/12살 · 7kg · 중성화 미완료[\s\S]*등록 질환 없음/);
  await click('profile-toggle');assert.match(await page.locator('#nu-profile-details').innerText(),/활동량 많음 표기/);await click('profile-toggle');
  await click('tab','general');assert.deepEqual(await resultIds(),expectedIds('강아지',null),'general all ages '+width);
  await click('panel','all');assert.equal(await page.locator('[data-zp="nu-age"][data-value="all"]').getAttribute('aria-pressed'),'true');
  await checkMobileTop('all filters');
  assert.equal(await page.locator('[data-zp="nu-age"][data-value="adult"]').innerText(),'성견');
  assert.doesNotMatch(await page.locator('.nu-filterpanel').innerText(),/가격대/);
  await click('form','건식');assert.ok(await rows.count()>0);assert.ok((await resultIds()).every(id=>catalog.find(p=>p.id===id).form==='건식'));
  await page.locator('.nu-panel-actions [data-zp="nu-panel"]').click();await click('tab','rx');assert.equal(await rows.count(),0);
  await checkMobileTop('prescription tab');
  console.log('PASS: '+width+'px layout, profile age results, brand, search, filter, detail and image');
 }
 await page.setViewportSize({width:390,height:800});
 await page.evaluate(()=>{Object.assign(zpNu(),{petId:'cat',tab:'general',age:'all',sort:'brand',brand:'all',query:'',searching:false,feat:[],form:'all',filterPanel:'',open:null,profileExpanded:false});render()});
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
 await petPicker.selectOption('dog');assert.equal(await petPicker.inputValue(),'dog');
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
       assert.deepEqual(display, [new URL(photo.url,url).href,true,72,90,'contain'], id);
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
 console.log('PASS: personalized nutrition browser mobile/tablet/desktop widths, brand, search, detail, rx gate, pet switch');
}finally{await browser.close()}
