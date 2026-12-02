// '더 보기' 화면 정리(2026-12-03) 검증
// 320·360·390·430px × 비로그인·로그인·시연 모드(?demo=1): 배치·여백·글자 크기·하단 링크(터치·줄바꿈)·
// 동물병원 방문 에티켓·모달 열기/닫기·복구 코드 발급·로그아웃·기존 모달 영향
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
const ETIQUETTE=['이동장 사용 및 안전한 이동','대기실 내 반려동물 간 접촉 방지','고양이의 소음 및 스트레스 최소화','보호자의 반려동물 통제와 배려','병원별 대기실 이용 수칙 준수'];
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH||undefined});

async function open(w,h,query=''){
 const context=await browser.newContext({viewport:{width:w,height:h},deviceScaleFactor:2,isMobile:true,hasTouch:true});
 const api=[];
 await context.route(/^https:\/\//,route=>route.fulfill({status:200,contentType:'text/html',body:''}));
 await context.route('http://zeno.test/**',route=>{
  const u=new URL(route.request().url());
  if(u.pathname==='/owner')return route.fulfill({status:200,contentType:'text/html; charset=utf-8',body:html});
  if(u.pathname.startsWith('/api/')&&route.request().method()!=='GET')api.push(route.request().method()+' '+u.pathname);
  return route.fulfill({status:503,contentType:'application/json',body:'{}'});
 });
 const page=await context.newPage();
 const errors=[];page.on('pageerror',e=>errors.push(String(e)));
 await page.goto('http://zeno.test/owner'+query,{waitUntil:'domcontentloaded'});
 await page.waitForFunction(()=>typeof navTo==='function');
 await page.evaluate(()=>navTo('more'));
 return {context,page,errors,api};
}

// 금지 요소: 이모지, 그라데이션, 그림자, 네이비 배경 (sharedFrame: 앱 공통 창 틀(.modal)의 기존 그림자는 이번 PR에서 바꾸지 않으므로 틀 자체만 제외)(파랑이 가장 강하고 어두운 배경색, 상대 휘도 0.2 미만)
async function assertNoForbidden(page,sel,label,sharedFrame=false){
 const bad=await page.evaluate(([sel,sharedFrame])=>{
  const root=document.querySelector(sel);if(!root)return {missing:true};
  const lin=v=>{v/=255;return v<=0.03928?v/12.92:((v+0.055)/1.055)**2.4};
  const navy=[],grad=[],shadow=[];
  for(const el of [root,...root.querySelectorAll('*')]){
   const c=getComputedStyle(el);
   const m=c.backgroundColor.match(/rgba?\(([\d.]+), ([\d.]+), ([\d.]+)(?:, ([\d.]+))?\)/);
   if(m&&(m[4]===undefined||+m[4]>0)){const [r,g,b]=[+m[1],+m[2],+m[3]];const L=0.2126*lin(r)+0.7152*lin(g)+0.0722*lin(b);if(b>r&&b>=g&&L<0.2)navy.push(el.className+' '+c.backgroundColor)}
   if(c.backgroundImage.includes('gradient'))grad.push(el.className);
   if(c.boxShadow!=='none'&&!(sharedFrame&&el===root))shadow.push(el.className);
  }
  return {emoji:/\p{Extended_Pictographic}/u.test(root.innerText),navy,grad,shadow};
 },[sel,sharedFrame]);
 assert.deepEqual(bad,{emoji:false,navy:[],grad:[],shadow:[]},label+' 이모지·네이비·그라데이션·그림자');
}

async function checkLayout(page,w,label){
 for(const s of ['.zeno-more-account','.zeno-more-about','.zeno-service-guide','h2'])
  assert.equal(await page.locator('.zeno-more-page '+s).count(),0,label+' 제거: '+s);
 const box=await page.evaluate(()=>{const r=document.querySelector('.zeno-more-v2').getBoundingClientRect();return [Math.round(r.left),Math.round(innerWidth-r.right),document.documentElement.scrollWidth<=innerWidth]});
 assert.deepEqual(box,[16,16,true],label+' 좌우 여백 16·가로 넘침 없음');
 const gap=await page.evaluate(()=>getComputedStyle(document.querySelector('.zeno-more-v2')).rowGap);
 assert.equal(gap,'12px',label+' 그룹 간격');
 const type=await page.evaluate(()=>{const g=s=>getComputedStyle(document.querySelector(s));return [g('.zeno-more-group-copy strong').fontSize,g('.zeno-more-group-copy span').fontSize,g('.zeno-more-group-row').paddingLeft,g('.zeno-more-item').fontSize]});
 assert.deepEqual(type,['15px','13px','12px','15px'],label+' 글자 크기·카드 안 여백');
 // 그룹 카드: 잃어버린 아이 찾기 + 동물병원 방문 에티켓 (같은 카드 안)
 const rows=await page.$$eval('.zeno-more-group .zeno-more-group-row',rs=>rs.map(r=>r.dataset.action+'|'+r.innerText.replace(/\s+/g,' ').trim()));
 assert.deepEqual(rows,['lost-pet-open|잃어버린 아이 찾기 청주에서 보호 중인 동물을 확인하고 보호센터에 문의할 수 있어요.','etiquette-open|동물병원 방문 에티켓 모두가 안전하고 편안한 진료 환경을 만들어요.'],label+' 그룹 카드');
 assert.equal(await page.locator('.zeno-more-group').count(),1,label+' 그룹 카드 1개');
 // 하단 링크
 const links=await page.$$eval('.zeno-more-link',bs=>bs.map(b=>{const c=getComputedStyle(b),r=b.getBoundingClientRect();return {t:b.textContent,fs:c.fontSize,h:r.height,right:r.right,bg:c.backgroundColor,bw:c.borderTopWidth,svg:b.querySelectorAll('svg,img').length,ws:c.whiteSpace}}));
 for(const l of links){
  assert.equal(l.fs,'12.5px',label+' 링크 글자');assert.ok(l.h>=44,label+' 터치 '+l.h);
  assert.equal(l.bg,'rgba(0, 0, 0, 0)');assert.equal(l.bw,'0px');assert.equal(l.svg,0,label+' 링크 아이콘 없음');
  assert.ok(l.right<=w-16+0.5,label+' 링크 화면 안');
 }
 const nav=await page.evaluate(()=>{const c=getComputedStyle(document.querySelector('.zeno-more-links'));return [c.backgroundColor,c.borderTopWidth,c.flexWrap,c.boxShadow]});
 assert.deepEqual(nav,['rgba(0, 0, 0, 0)','0px','wrap','none'],label+' 링크 영역 카드 없음·줄바꿈');
 // 링크 글자 줄 수: Range API로 실제 텍스트 줄(줄 상자 top 값 개수)을 셈 — 모두 1줄
 const lines=await page.$$eval('.zeno-more-link',bs=>bs.map(b=>{const r=document.createRange();r.selectNodeContents(b);const tops=new Set([...r.getClientRects()].filter(x=>x.width>0).map(x=>Math.round(x.top)));return tops.size}));
 assert.ok(lines.length>0&&lines.every(n=>n===1),label+' 링크 텍스트 줄 수 '+lines.join(','));
 assert.ok(await page.$$eval('.zeno-more-link',bs=>bs.every(b=>b.scrollWidth<=b.clientWidth+1)),label+' 링크 글자 잘림 없음');
 await assertNoForbidden(page,'.zeno-more-v2',label);
 // 하단 링크까지 스크롤 없이 (하단 내비 위)
 const fits=await page.evaluate(()=>{const bar=document.querySelector('.mobilebar').getBoundingClientRect().top;return document.querySelector('.zeno-more-links').getBoundingClientRect().bottom<=bar});
 assert.ok(fits,label+' 스크롤 없이 하단 링크 보임');
 assert.equal(await page.locator('.mobilebar [aria-current="page"]').getAttribute('data-nav'),'more',label+' 하단 내비');
 return links.map(l=>l.t);
}

for(const [w,h] of [[320,640],[360,780],[390,844],[430,932]]){
 // ── 비로그인
 {
  const {context,page,errors,api}=await open(w,h);
  assert.deepEqual(await checkLayout(page,w,w+' 비로그인'),['서비스 안내','로그인']);
  await page.screenshot({path:`${shots}/more-guest-${w}.png`});
  await page.click('.zeno-more-link[data-nav="login"]');
  assert.equal(await page.evaluate(()=>state.page),'login','로그인 이동');
  await page.evaluate(()=>navTo('more'));
  // 서비스 안내 모달: 열기 → 닫기 버튼 / 배경 / 뒤로 가기
  await page.click('.zeno-more-link[data-value="service"]');
  assert.ok((await page.locator('.modal').innerText()).includes('앱에서 보낸 예약 요청은 병원이 확인하고 확정해야 완료됩니다.'),'서비스 안내 문구');
  await page.click('[data-action="close-modal"]');assert.equal(await page.evaluate(()=>state.modal),null,'닫기 버튼');
  await page.click('.zeno-more-link[data-value="service"]');
  await assertNoForbidden(page,'.modal',w+' 서비스 안내 창',true);
  await page.mouse.click(w/2,10);assert.equal(await page.evaluate(()=>state.modal),null,'배경 눌러 닫기');
  assert.equal(await page.evaluate(()=>state.page),'more');
  // 동물병원 방문 에티켓
  await page.click('[data-action="etiquette-open"]');
  assert.equal(await page.evaluate(()=>state.page),'etiquette');
  assert.equal(await page.locator('.mobilebar [aria-current="page"]').getAttribute('data-nav'),'more','에티켓에서도 더 보기 탭');
  assert.deepEqual(await page.$$eval('.zeno-etiquette-list li',l=>l.map(x=>x.textContent)),ETIQUETTE,'에티켓 항목');
  const et=await page.evaluate(()=>{const r=document.querySelector('.zeno-etiquette-page').getBoundingClientRect();const g=s=>getComputedStyle(document.querySelector(s));return [Math.round(r.left),Math.round(innerWidth-r.right),document.documentElement.scrollWidth<=innerWidth,g('.zeno-etiquette-list li').fontSize,g('.zeno-etiquette-intro').fontSize,g('.zeno-etiquette-list').paddingLeft]});
  assert.deepEqual(et,[16,16,true,'15px','13px','12px'],'에티켓 화면 여백·글자');
  await assertNoForbidden(page,'.zeno-etiquette-page',w+' 에티켓');
  await page.screenshot({path:`${shots}/etiquette-${w}.png`});
  await page.click('[data-action="etiquette-back"]');await page.waitForFunction(()=>state.page==='more');
  await page.click('[data-action="etiquette-open"]');await page.goBack();await page.waitForFunction(()=>state.page==='more');
  // 에티켓 → 다른 탭 → 브라우저 뒤로·앞으로
  const pg=()=>page.evaluate(()=>state.page);
  await page.click('[data-action="etiquette-open"]');
  await page.click('.mobilebar [data-nav="search"]');assert.equal(await pg(),'search');
  await page.goBack();await page.waitForFunction(()=>state.page==='etiquette');
  assert.equal(await page.locator('.zeno-etiquette-list li').count(),5,'뒤로: 에티켓 다시 표시');
  assert.equal(await page.locator('.mobilebar [aria-current="page"]').getAttribute('data-nav'),'more');
  await page.goBack();await page.waitForFunction(()=>state.page==='more');
  await page.goForward();await page.waitForFunction(()=>state.page==='etiquette');
  await page.goForward();await page.waitForFunction(()=>state.page==='search');
  // 다른 탭을 거쳐 돌아온 에티켓에서 앱 내 '‹ 더 보기' → 더 보기 (빈 화면·이탈 없음)
  await page.goBack();await page.waitForFunction(()=>state.page==='etiquette');
  await page.click('[data-action="etiquette-back"]');await page.waitForFunction(()=>state.page==='more');
  assert.equal(await page.locator('.zeno-more-group').count(),1,'앱 내 뒤로: 더 보기 표시');
  // 주소로 바로 연 에티켓(더 보기 거치지 않음)에서 앱 내 뒤로 → 더 보기
  await page.evaluate(()=>navTo('etiquette'));
  await page.click('[data-action="etiquette-back"]');await page.waitForFunction(()=>state.page==='more');
  // pendingPage: 로그인이 필요한 화면 요청이 에티켓 이동으로 지워지거나 바뀌지 않음, 에티켓은 공개라 pendingPage를 만들지 않음
  await page.evaluate(()=>{state.pendingPage=null});
  await page.click('[data-action="etiquette-open"]');
  assert.equal(await page.evaluate(()=>state.pendingPage??null),null,'에티켓은 pendingPage 안 만듦');
  const locked=await page.evaluate(()=>['bookings','pets','pass','community'].find(p=>!zenoCanViewPage(p)));
  if(locked){
   await page.evaluate(p=>navTo(p),locked);
   assert.equal(await page.evaluate(()=>state.pendingPage),locked,'잠긴 화면 pendingPage 기록: '+locked);
   await page.evaluate(()=>navTo('etiquette'));
   assert.equal(await page.evaluate(()=>state.pendingPage),locked,'에티켓 이동 후에도 pendingPage 유지');
   await page.click('[data-action="etiquette-back"]');await page.waitForFunction(()=>state.page==='more');
   assert.equal(await page.evaluate(()=>state.pendingPage),locked,'더 보기 복귀 후에도 pendingPage 유지');
   await page.evaluate(()=>{state.pendingPage=null});
  }
  await page.evaluate(()=>navTo('more'));
  // 주요 메뉴
  await page.click('.zeno-more-item[data-nav="pass"]');assert.equal(await page.evaluate(()=>state.page),'pass');
  await page.evaluate(()=>navTo('more'));
  await page.click('.zeno-more-item[data-nav="bookings"]');assert.equal(await page.evaluate(()=>state.page),'bookings');
  await page.evaluate(()=>navTo('more'));
  await page.click('[data-action="lost-pet-open"]');assert.equal(await page.evaluate(()=>state.page),'lost-pet');
  assert.deepEqual(api,[],'데이터 변경 API 호출 없음');
  assert.deepEqual(errors,[],'페이지 오류');
  await context.close();
 }
 // ── 로그인
 {
  const {context,page,errors,api}=await open(w,h);
  await page.evaluate(()=>{state.ownerToken='test-token';localStorage.setItem('zeno-owner-auth','x');render()});
  assert.deepEqual(await checkLayout(page,w,w+' 로그인'),['서비스 안내','계정 관리']);
  await page.screenshot({path:`${shots}/more-login-${w}.png`});
  await page.click('.zeno-more-link[data-value="account"]');
  assert.equal(await page.evaluate(()=>state.modal?.type),'more-account');
  assert.deepEqual(await page.$$eval('.modal .zeno-more-sheet-row strong',s=>s.map(x=>x.textContent)),['복구 코드 발급','로그아웃']);
  await assertNoForbidden(page,'.modal',w+' 계정 관리 창',true);
  await page.screenshot({path:`${shots}/more-account-${w}.png`});
  await page.click('[data-action="close-modal"]');assert.equal(await page.evaluate(()=>state.modal),null,'계정 관리 닫기');
  // 복구 코드 발급: 기존 발급 창 그대로
  await page.click('.zeno-more-link[data-value="account"]');
  await page.click('.modal [data-action="recovery-setup"]');
  assert.equal(await page.evaluate(()=>state.modal?.type),'recovery-setup');
  assert.equal(await page.locator('#recovery-issue-form input[name="currentPassword"]').count(),1,'현재 비밀번호 입력');
  await page.click('[data-action="close-modal"]');
  // 기존 모달 영향 없음: 복구 코드 보관 창(발급 결과)
  await page.evaluate(()=>{state.recoveryCode='ZENO-TEST';state.modal={type:'recovery-code'};render()});
  assert.equal(await page.locator('#zeno-recovery-code-value').inputValue(),'ZENO-TEST');
  await page.click('[data-action="close-modal"]');
  assert.deepEqual(await page.evaluate(()=>[state.modal,state.recoveryCode]),[null,''],'복구 코드 창 닫으면 코드 지움');
  // 로그아웃
  await page.click('.zeno-more-link[data-value="account"]');
  await page.click('.modal [data-action="owner-logout"]');
  assert.deepEqual(await page.evaluate(()=>({token:state.ownerToken,modal:state.modal,page:state.page,stored:localStorage.getItem('zeno-owner-auth')})),
   {token:'',modal:null,page:'home',stored:null},'로그아웃: 토큰·저장값 삭제, 창 닫힘, 홈');
  assert.equal(await page.locator('.modalbg').count(),0,'로그아웃 후 창 없음');
  assert.deepEqual(api,[],'데이터 변경 API 호출 없음');
  assert.deepEqual(errors,[],'페이지 오류');
  await context.close();
 }
 // ── 시연 모드 (?demo=1, 로그인 없음)
 {
  const {context,page,errors}=await open(w,h,'?demo=1');
  assert.equal(await page.evaluate(()=>ZENO_PREVIEW_MODE),true);
  assert.deepEqual(await checkLayout(page,w,w+' 시연'),['서비스 안내']);
  await page.screenshot({path:`${shots}/more-demo-${w}.png`});
  await page.click('[data-action="etiquette-open"]');assert.equal(await page.evaluate(()=>state.page),'etiquette','시연 모드 에티켓');
  assert.deepEqual(errors,[],'페이지 오류');
  await context.close();
 }
 console.log('ok',w);
}
await browser.close();
