// '더 보기' 화면 정리(2026-12-03) 검증: 배치·글자 크기·하단 링크·계정 관리(복구 코드·로그아웃) 동작
// 실행: node tests/more-page-ui.mjs  (playwright 필요, PLAYWRIGHT_REQUIRE_FROM으로 위치 지정 가능)
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
let chromium;
try{({chromium}=await import('playwright'));}
catch{({chromium}=createRequire(process.env.PLAYWRIGHT_REQUIRE_FROM||import.meta.url)('playwright'));}
const html=fs.readFileSync(process.env.ZENO_OWNER_HTML||fileURLToPath(new URL('../owner.html',import.meta.url)),'utf8');
const shots=process.env.SCREENSHOT_DIR||'screenshots';
fs.mkdirSync(shots,{recursive:true});
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH||undefined});
for(const [w,h] of [[360,780],[390,844]]){
 const context=await browser.newContext({viewport:{width:w,height:h},deviceScaleFactor:2,isMobile:true,hasTouch:true});
 await context.route(/^https:\/\//,route=>route.fulfill({status:200,contentType:'text/html',body:''}));
 await context.route('http://zeno.test/**',route=>new URL(route.request().url()).pathname==='/owner'
  ?route.fulfill({status:200,contentType:'text/html; charset=utf-8',body:html})
  :route.fulfill({status:503,contentType:'application/json',body:'{}'}));
 const page=await context.newPage();
 const errors=[];page.on('pageerror',e=>errors.push(String(e)));
 await page.goto('http://zeno.test/owner',{waitUntil:'domcontentloaded'});
 await page.waitForFunction(()=>typeof navTo==='function');
 await page.evaluate(()=>navTo('more'));

 // 예전 '설정·안내' 대형 카드·제목은 없어야 함
 for(const s of ['.zeno-more-account','.zeno-more-about','.zeno-service-guide','.zeno-more-page h2'])
  assert.equal(await page.locator('.zeno-more-page '+s.replace('.zeno-more-page ','')).count(),0,'제거: '+s);

 // 좌우 여백 16px, 가로 넘침 없음
 const box=await page.evaluate(()=>{const r=document.querySelector('.zeno-more-v2').getBoundingClientRect();return [Math.round(r.left),Math.round(innerWidth-r.right),document.documentElement.scrollWidth<=innerWidth]});
 assert.deepEqual(box,[16,16,true],'좌우 여백·가로 넘침');

 // 그룹 카드: 제목 15px, 설명 13px, 안쪽 여백 12px
 const type=await page.evaluate(()=>{const g=s=>getComputedStyle(document.querySelector(s));return [g('.zeno-more-group-copy strong').fontSize,g('.zeno-more-group-copy span').fontSize,g('.zeno-more-group-row').paddingLeft,g('.zeno-more-item').fontSize]});
 assert.deepEqual(type,['15px','13px','12px','15px'],'글자 크기·안쪽 여백');

 // 하단 링크: 12~13px 회색 텍스트, 카드·배경·테두리·화살표 없음, 터치 영역 44px 이상
 const links=await page.$$eval('.zeno-more-link',bs=>bs.map(b=>{const c=getComputedStyle(b),r=b.getBoundingClientRect();return {t:b.textContent,fs:parseFloat(c.fontSize),h:r.height,bg:c.backgroundColor,bw:c.borderTopWidth,svg:b.querySelectorAll('svg').length}}));
 assert.deepEqual(links.map(l=>l.t),['서비스 안내','로그인'],'로그아웃 상태 링크');
 for(const l of links){assert.ok(l.fs>=12&&l.fs<=13,'글자 '+l.fs);assert.ok(l.h>=44,'터치 '+l.h);assert.equal(l.bg,'rgba(0, 0, 0, 0)');assert.equal(l.bw,'0px');assert.equal(l.svg,0)}
 const navStyle=await page.evaluate(()=>{const c=getComputedStyle(document.querySelector('.zeno-more-links'));return [c.backgroundColor,c.borderTopWidth,c.flexWrap]});
 assert.deepEqual(navStyle,['rgba(0, 0, 0, 0)','0px','wrap'],'링크 영역은 카드 없이 줄바꿈');

 // 모바일 한 화면 안에 들어옴 (로그아웃 상태)
 const fits=await page.evaluate(()=>document.querySelector('.zeno-more-links').getBoundingClientRect().bottom<=innerHeight-60);
 assert.ok(fits,'하단 링크까지 스크롤 없이 보임');
 await page.screenshot({path:`${shots}/more-guest-${w}.png`});

 // 로그인 링크
 await page.click('.zeno-more-link[data-nav="login"]');
 assert.equal(await page.evaluate(()=>state.page),'login');
 await page.evaluate(()=>navTo('more'));

 // 서비스 안내: 기존 문구 그대로
 await page.click('.zeno-more-link[data-value="service"]');
 const svc=await page.locator('.modal').innerText();
 assert.ok(svc.includes('앱에서 보낸 예약 요청은 병원이 확인하고 확정해야 완료됩니다.'),'서비스 안내 문구');
 await page.click('[data-action="close-modal"]');
 assert.equal(await page.evaluate(()=>state.modal),null);

 // 로그인 상태: 계정 관리 → 복구 코드 발급·로그아웃
 await page.evaluate(()=>{state.ownerToken='test-token';render()});
 assert.deepEqual(await page.$$eval('.zeno-more-link',bs=>bs.map(b=>b.textContent)),['서비스 안내','계정 관리']);
 await page.click('.zeno-more-link[data-value="account"]');
 assert.equal(await page.evaluate(()=>state.modal?.type),'more-account');
 await page.screenshot({path:`${shots}/more-account-${w}.png`});
 await page.click('.modal [data-action="recovery-setup"]');
 assert.equal(await page.evaluate(()=>state.modal?.type),'recovery-setup','복구 코드 발급 화면');
 assert.equal(await page.locator('#recovery-issue-form').count(),1);
 await page.click('[data-action="close-modal"]');
 await page.click('.zeno-more-link[data-value="account"]');
 await page.click('.modal [data-action="owner-logout"]');
 const after=await page.evaluate(()=>({token:state.ownerToken,modal:state.modal,page:state.page,stored:localStorage.getItem('zeno-owner-auth')}));
 assert.deepEqual(after,{token:'',modal:null,page:'home',stored:null},'로그아웃 후 창 닫힘');

 // 주요 메뉴 이동 그대로
 await page.evaluate(()=>navTo('more'));
 await page.click('.zeno-more-item[data-nav="pass"]');assert.equal(await page.evaluate(()=>state.page),'pass');
 await page.evaluate(()=>navTo('more'));
 await page.click('.zeno-more-item[data-nav="bookings"]');assert.equal(await page.evaluate(()=>state.page),'bookings');
 await page.evaluate(()=>navTo('more'));
 await page.click('[data-action="lost-pet-open"]');assert.equal(await page.evaluate(()=>state.page),'lost-pet');
 assert.equal(await page.locator('.mobilebar [aria-current="page"]').getAttribute('data-nav'),'more','하단 내비게이션 유지');
 assert.deepEqual(errors,[],'페이지 오류');
 console.log('ok',w);
 await context.close();
}
await browser.close();
