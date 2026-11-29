// 더 보기 화면에서 추모관이 실제로 렌더링되지 않는지 검증 (전체 owner.html, 실제 브라우저)
// 실행: node tests/owner-more-no-memorial.mjs
//   ZENO_OWNER_HTML  검사할 owner.html 경로 (기본: 저장소 owner.html)
//   SCREENSHOT_DIR   스크린샷 저장 폴더 (기본: screenshots)
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';

let chromium;
try{({chromium}=await import('playwright'));}
catch{({chromium}=createRequire(process.env.PLAYWRIGHT_REQUIRE_FROM||import.meta.url)('playwright'));}
const root=fileURLToPath(new URL('..',import.meta.url));
const htmlPath=process.env.ZENO_OWNER_HTML||path.join(root,'owner.html');
const html=fs.readFileSync(htmlPath,'utf8');
const shots=process.env.SCREENSHOT_DIR||'screenshots';
fs.mkdirSync(shots,{recursive:true});

const browser=await chromium.launch({headless:true});
const context=await browser.newContext({viewport:{width:390,height:844},deviceScaleFactor:2,isMobile:true,hasTouch:true,locale:'ko-KR',timezoneId:'Asia/Seoul'});
const page=await context.newPage();
const errors=[];page.on('pageerror',e=>errors.push(e.message));
await context.route(/^https?:\/\//,route=>{
 const u=new URL(route.request().url());
 if(u.hostname==='zeno.test'&&u.pathname==='/owner')return route.fulfill({status:200,contentType:'text/html; charset=utf-8',body:html});
 return route.fulfill({status:503,contentType:'application/json',body:'{}'});
});
// 기존 추모 저장값이 있는 기기를 재현: 앱이 이 값을 지우지 않아야 함
await context.addInitScript(()=>{
 if(sessionStorage.getItem('zeno-test-seeded'))return;
 sessionStorage.setItem('zeno-test-seeded','1');
 localStorage.setItem('zeno-memorial-guest-v1',JSON.stringify({petIds:['legacy-pet'],notes:[{id:'n1',petId:'legacy-pet',title:'기존 기록',text:'보존',createdAt:'2026-11-01T00:00:00Z'}]}));
 localStorage.setItem('zeno-memorial-v1',JSON.stringify([{id:'1',pet:'노아',title:'예전 기록',text:'보존'}]));
});
try{
 await page.goto('http://zeno.test/owner',{waitUntil:'domcontentloaded'});
 await page.waitForFunction(()=>typeof render==='function'&&typeof state==='object');
 await page.evaluate(()=>navTo('more'));
 await page.locator('.zeno-more-list').waitFor();
 await page.waitForTimeout(300);
 await page.screenshot({path:path.join(shots,'owner-more-390.png'),fullPage:true});

 const labels=await page.$$eval('.zeno-more-list .zeno-more-item',els=>els.map(el=>el.textContent.trim()));
 assert.deepEqual(labels,['ZENO PASS','내 예약'],'더 보기 메뉴 항목: '+JSON.stringify(labels));
 const view=await page.evaluate(()=>({
  memopen:!!document.getElementById('memopen'),
  membg:!!document.getElementById('membg'),
  bodyText:document.body.innerText,
  account:!!document.querySelector('.zeno-more-account'),
  about:!!document.querySelector('.zeno-more-about'),
  guide:!!document.querySelector('.zeno-service-guide')
 }));
 assert.equal(view.memopen,false,'추모관 플로팅 버튼(#memopen)이 DOM에 남아 있음');
 assert.equal(view.membg,false,'추모관 대화상자(#membg)가 DOM에 남아 있음');
 assert.ok(!view.bodyText.includes('추모'),'화면 텍스트에 추모 문구가 남아 있음');
 assert.ok(view.account&&view.about&&view.guide,'계정·ZENO 소개·서비스 안내 섹션이 사라짐');

 // 남은 메뉴 이동이 그대로 작동하는지
 await page.click('.zeno-more-item[data-nav="bookings"]');
 assert.equal(await page.evaluate(()=>state.page),'bookings');
 await page.evaluate(()=>navTo('more'));
 await page.click('.zeno-more-item[data-nav="pass"]');
 assert.equal(await page.evaluate(()=>state.page),'pass');

 // 내 아이 화면·아이 정보 모달에 추모 진입점이 없는지
 const pet=await page.evaluate(()=>{
  state.pets=[{id:'p1',name:'노아',species:'고양이'}];
  navTo('pets');
  const pets=document.body.innerText;
  openModal('pet-settings','p1');
  const modal=document.body.innerHTML;
  return {pets,modal,hasBackup:!!document.querySelector('[data-action="open-backup"]')||pets.includes('백업')};
 });
 assert.ok(!pet.pets.includes('추모'),'내 아이 화면에 추모 문구가 남아 있음');
 assert.ok(!/activate-memorial|memorial-note|zeno-pet-memorial/.test(pet.modal),'아이 정보 모달에 추모 진입점이 남아 있음');
 assert.ok(pet.modal.includes('data-action="delete-pet"')&&pet.modal.includes('data-action="record"'),'아이 정보 모달의 기존 기능이 사라짐');
 assert.ok(pet.hasBackup,'백업·복원 진입점이 사라짐');
 await page.evaluate(()=>{state.modal=null;render()});

 // 기존 추모 저장값은 지워지지 않고 백업에 계속 포함되어야 함
 const kept=await page.evaluate(()=>{
  const b=zenoCollectBackup();const data=JSON.parse(b.value);
  return {guest:localStorage.getItem('zeno-memorial-guest-v1'),legacy:localStorage.getItem('zeno-memorial-v1'),backupKeys:Object.keys(data.memorial||{})};
 });
 assert.ok(kept.guest&&kept.legacy,'기존 추모 저장값이 삭제됨');
 assert.deepEqual(kept.backupKeys.sort(),['zeno-memorial-guest-v1','zeno-memorial-v1'],'백업에서 기존 저장값이 빠짐');

 assert.deepEqual(errors,[],'페이지 오류: '+errors.join(' | '));
 console.log('PASS owner more menu renders without memorial; menu, account, about, guide, pets and backup intact');
}finally{await browser.close();}
