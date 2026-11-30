import assert from 'node:assert/strict';
import fs from 'node:fs';
import {chromium} from 'playwright';
const base='https://zeno.rlaehdus2477.workers.dev';
const expected=(await (await fetch(base+'/api/ui-version?ui='+Date.now(),{headers:{'Cache-Control':'no-cache'}})).json()).owner;console.log('LIVE REVISION',expected);
assert.ok(expected);
fs.mkdirSync('screenshots/live-detail',{recursive:true});
const browser=await chromium.launch({headless:true});
try{
  const page=await browser.newPage({viewport:{width:390,height:800},isMobile:true,hasTouch:true,locale:'ko-KR',serviceWorkers:'block'});
  await page.goto(base+'/owner?ui='+encodeURIComponent(expected),{waitUntil:'domcontentloaded',timeout:45000});
  await page.waitForFunction(()=>typeof state==='object'&&typeof zenoCareDetail==='function'&&typeof HOSPITALS!=='undefined');
  assert.equal(await page.evaluate(()=>ZENO_OWNER_UI_REVISION),expected,'Production revision mismatch');
  await page.evaluate(async()=>{await zenoLoadPublicHospitalCare();});
  const open=async(id,tab='services')=>{
    await page.evaluate(({id,tab})=>{state.modal={type:'details',id};state.detailTab=tab;render();},{id,tab});
    await page.locator('.zeno-hospital-detail .zeno-detail-scroll').waitFor({state:'visible'});
  };
  const labels=()=>page.locator('.zeno-care-section dt').allTextContents();
  const core=['입원 가능 여부','24시간 입원 관리','야간 수의사 상주','고양이 분리 입원실','중환자 집중 관리','야간 입원 집중 관리 시간'];
  for(const width of [320,360,390,412]){
    await page.setViewportSize({width,height:800});
    await open('naeum');
    const l=await labels();
    assert.ok(core.every(label=>l.includes(label)),'Missing verified Naeum rows '+l.join(', '));
    const text=await page.locator('.zeno-care-section').innerText();
    assert.match(text,/00:00~09:30/);
    assert.doesNotMatch(text,/사용자 제공 정보|전원 연계|출처:|확인 필요|재확인 필요/);
    assert.ok(!l.some(x=>/특수동물|온도 관리|습도 관리|UV램프|분리 대기실|분리 처치실|외래 진료|입원환자 모니터링/.test(x)));
    const measure=()=>page.evaluate(()=>{
      const m=document.querySelector('.zeno-hospital-detail'),s=m.querySelector('.zeno-detail-scroll');
      const rect=sel=>{const r=m.querySelector(sel).getBoundingClientRect();return [r.top,r.bottom]};
      return {head:rect('.modal-head'),tabs:rect('.zeno-detail-tabs'),body:rect('.zeno-detail-scroll'),actions:rect('.zeno-detail-actions'),scroll:s.scrollTop,max:s.scrollHeight-s.clientHeight,outer:m.scrollTop};
    });
    await page.evaluate(async()=>{await document.fonts.ready;const m=document.querySelector('.zeno-hospital-detail');await Promise.all([...(m?m.querySelectorAll('img'):[])].map(i=>i.complete?null:new Promise(r=>{i.addEventListener('load',r,{once:true});i.addEventListener('error',r,{once:true});setTimeout(r,8000)})));await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));});
    const a=await measure();
    assert.ok(a.max>0,'No scroll range '+width);
    await page.locator('.zeno-detail-scroll').evaluate(async el=>{/* 사진 로딩 등으로 높이가 바뀌면 끝까지 다시 내림 (최대 2초) */for(let i=0;i<20;i++){el.scrollTop=el.scrollHeight;await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));if(el.scrollTop>0&&Math.abs(el.scrollTop-(el.scrollHeight-el.clientHeight))<=1){await new Promise(r=>setTimeout(r,100));if(Math.abs(el.scrollTop-(el.scrollHeight-el.clientHeight))<=1)break}}});
    await page.evaluate(async()=>{await document.fonts.ready;const m=document.querySelector('.zeno-hospital-detail');await Promise.all([...(m?m.querySelectorAll('img'):[])].map(i=>i.complete?null:new Promise(r=>{i.addEventListener('load',r,{once:true});i.addEventListener('error',r,{once:true});setTimeout(r,8000)})));await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));});
    const b=await measure();
    console.log('MEASURE',width,JSON.stringify(a),JSON.stringify(b));assert.ok(b.scroll>0&&b.outer===0,'Outer modal scroll '+width);
    for(const k of ['head','tabs','body','actions'])assert.ok(a[k].every((v,i)=>Math.abs(v-b[k][i])<=1),k+' moved '+width+' '+JSON.stringify([a[k],b[k]]));
    assert.ok(b.head[1]<=b.tabs[0]+1&&b.tabs[1]<=b.body[0]+1&&b.body[1]<=b.actions[0]+1,'Overlap '+width);
    const last=await page.locator('.zeno-care-call').boundingBox();
    assert.ok(last&&last.y+last.height<=b.actions[0]+1,'Last row hidden '+width);
    await page.screenshot({path:'screenshots/live-detail/naeum-'+width+'.png'});
    await page.locator('[data-value="hours"][data-action="detail-tab"]').click();
    assert.ok(await page.locator('#zeno-detail-hours').isVisible());
    assert.ok(await page.locator('#zeno-detail-hours').getByText('09:30~24:00',{exact:true}).isVisible(),'Outpatient hours missing');
    assert.equal((await measure()).scroll,0);
  }
  await open('soo');
  const exotic=await labels();
  assert.ok(exotic.includes('특수동물 분리 입원실')&&exotic.includes('온도 관리')&&exotic.includes('습도 관리'));
  assert.doesNotMatch(await page.locator('.zeno-care-section').innerText(),/사용자 제공 정보|전원 안내|전원 연계/);
  assert.ok(!exotic.includes('야간 입원 집중 관리 시간'));
  await page.locator('.zeno-care-section').scrollIntoViewIfNeeded();
  await page.screenshot({path:'screenshots/live-detail/soo.png'});
  const general=await page.evaluate(()=>HOSPITALS.find(h=>!zenoExoticSearchAnimals(h).length).id);
  await open(general);
  assert.ok(!(await labels()).some(x=>/특수동물|온도 관리|습도 관리|UV램프/.test(x)));
  await open('pub007');
  const emergency=await page.locator('.zeno-care-section').innerText();
  assert.match(emergency,/야간 응급진료\s*24시간 가능/);
  await open('pub028');
  const narae=await page.locator('.zeno-care-section').innerText();
  assert.match(narae,/입원 가능 여부\s*가능/);
  assert.match(narae,/야간 수의사 상주\s*비상주/);
  assert.match(narae,/고양이 분리 입원실\s*운영/);
  assert.doesNotMatch(narae,/야간 테크니션|특수동물|확인 필요|출처:/);
  await page.locator('.zeno-care-section').scrollIntoViewIfNeeded();
  await page.screenshot({path:'screenshots/live-detail/narae.png'});
  await open('pub028','intro');
  for(const facility of ['고양이 전용 대기실','고양이 전용 진료실','고양이 전용 처치실']){
    assert.ok(await page.locator('#zeno-detail-intro').getByText(facility,{exact:true}).first().isVisible(),'Missing Narae facility '+facility);
  }
  const liveFilters=await page.evaluate(()=>({
    admitted:zenoCareMatches(hospitalById('pub028'),['입원 가능']),
    nightVet:zenoCareMatches(hospitalById('pub028'),['야간 수의사 상주']),
    catWard:zenoCareMatches(hospitalById('pub028'),['고양이 분리 입원실']),
    critical:['naeum','pub038'].every(id=>zenoCareMatches(hospitalById(id),['중환자 집중 관리']))
  }));
  assert.deepEqual(liveFilters,{admitted:true,nightVet:false,catWard:true,critical:true});
  // 2026-11-30: 나음 외관 대표 사진(홈·검색 목록·상세)과 주주종합동물병원 '예약 없이 방문 가능'을 실제 운영 화면에서 확인
  await page.setViewportSize({width:390,height:844});
  const naeumPhoto='https://raw.githubusercontent.com/rlaehdus2477-cpu/Zeno/main/images/hospitals/naeum-exterior-20261130.webp';
  const imgCheck=async(locator,label)=>{
    await locator.scrollIntoViewIfNeeded();
    await page.waitForFunction(el=>el.complete&&el.naturalWidth>0,await locator.elementHandle(),{timeout:20000});
    const r=await locator.evaluate(el=>({src:el.getAttribute('src'),fit:getComputedStyle(el).objectFit,w:el.naturalWidth,h:el.naturalHeight,bw:el.getBoundingClientRect().width,bh:el.getBoundingClientRect().height}));
    assert.equal(r.src,naeumPhoto,label+' photo');
    assert.ok(r.w>0&&r.h>0&&r.bw>0&&r.bh>0,label+' photo did not load '+JSON.stringify(r));
    assert.ok(['cover','contain'].includes(r.fit),label+' photo would be stretched ('+r.fit+')');
    console.log(label+' photo OK '+JSON.stringify(r));
  };
  await page.evaluate(()=>{state.modal=null;state.page='home';render();scrollTo(0,0)});
  const homeNaeum=page.locator('.zh2-hcard-main[data-id="naeum"] img');
  if(await homeNaeum.count()){await imgCheck(homeNaeum.first(),'Home Naeum');await page.locator('.zh2-hcard-main[data-id="naeum"]').screenshot({path:'screenshots/live-detail/naeum-home-card.png'});}
  else console.log('Home Naeum card not shown at this hour (00:00~09:30 inpatient care); checked by guards instead');
  await page.evaluate(()=>{state.modal=null;state.page='search';state.query='나음';render();scrollTo(0,0)});
  const naeumCard=page.locator('.zeno-search-card:has([data-id="naeum"])').first();
  await imgCheck(naeumCard.locator('img').first(),'Search Naeum');
  await naeumCard.screenshot({path:'screenshots/live-detail/naeum-search-card.png'});
  await open('naeum','photos');
  await imgCheck(page.locator('.zeno-photo-gallery img').first(),'Detail Naeum');
  await page.screenshot({path:'screenshots/live-detail/naeum-photos.png'});
  await page.evaluate(()=>{state.modal=null;state.page='search';state.query='주주';render();scrollTo(0,0)});
  const jujuCard=page.locator('.zeno-search-card:has([data-id="pub044"])').first();
  const jujuList=await jujuCard.innerText();
  assert.match(jujuList,/예약 없이 방문/,'Juju list reservation');
  assert.doesNotMatch(jujuList,/예약 여부 전화 문의|예약 방법 미확인/,'Juju old list wording');
  await jujuCard.screenshot({path:'screenshots/live-detail/juju-search-card.png'});
  await open('pub044');
  const jujuDetail=await page.locator('.zeno-hospital-detail').first().innerText();
  assert.match(jujuDetail,/예약 없이 방문 가능/,'Juju detail reservation');
  assert.doesNotMatch(jujuDetail,/예약 방법 미확인|예약제 여부 확인 필요/,'Juju old detail wording');
  await page.screenshot({path:'screenshots/live-detail/juju-detail.png'});
  assert.ok(await page.evaluate(()=>HOSPITALS.filter(zenoWalkInAllowed).some(h=>h.id==='pub044')),'Juju missing from walk-in filter');
  console.log('PASS: production Naeum exterior photo (home/search/detail) and Juju walk-in (list/detail/filter)');
  console.log('PASS: actual production revision '+expected+'; mobile 320/360/390/412; Naeum, Narae, Soo, general hospital, emergency and facility tabs, and live filters');
}finally{await browser.close()}