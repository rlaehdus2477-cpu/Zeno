// '더 보기' 화면 정리(2026-12-03) 검증 — v3(토스형 텍스트 메뉴) 기준으로 갱신, 384×832(갤럭시 S25+) 추가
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
const ETIQUETTE=['안전한 이동장 사용','다른 반려동물과 거리 유지','조용한 대기 환경 만들기','반려동물 안전 관리','병원별 이용 수칙 준수'];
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

async function checkLayout(page,w,label,h=800){
 for(const s of ['.zeno-more-account','.zeno-more-about','.zeno-service-guide','.mobile-logo','img','.zeno-more-list','.zeno-more-group'])
  assert.equal(await page.locator('.zeno-more-v3 '+s).count(),0,label+' 제거: '+s);
 assert.equal(await page.locator('main.content>.footer').count(),0,label+' 공통 푸터는 하단 안내 영역으로 이동');
 const box=await page.evaluate(()=>{const r=document.querySelector('.zeno-more-v3').getBoundingClientRect();return [Math.round(r.left),Math.round(innerWidth-r.right),document.documentElement.scrollWidth<=innerWidth]});
 assert.deepEqual(box,[20,20,true],label+' 좌우 여백 20·가로 넘침 없음');
 // 헤더: '더 보기' 제목만, 22px SemiBold, 좌측 정렬, 하단 구분선 없음
 const head=await page.evaluate(()=>{const h=document.querySelector('.zm-head'),t=h.querySelector('h1'),c=getComputedStyle(t),hc=getComputedStyle(h);return [h.innerText.trim(),c.fontSize,c.fontWeight,c.textAlign,hc.borderBottomWidth]});
 assert.deepEqual(head,['더 보기','22px','600','left','0px'],label+' 헤더');
 // 흰 배경
 const bg=await page.evaluate(()=>[document.body,document.querySelector('.app'),document.querySelector('main.content')].map(x=>getComputedStyle(x).backgroundColor));
 assert.deepEqual(bg,['rgb(255, 255, 255)','rgb(255, 255, 255)','rgb(255, 255, 255)'],label+' 순백 배경');
 // ZENO PASS: 연한 블루 독립 영역, 기존 안내 문구, 화살표
 const pass=await page.evaluate(()=>{const el=document.querySelector('.zm-pass'),c=getComputedStyle(el),r=el.getBoundingClientRect();return {t:el.innerText.replace(/\s+/g,' ').trim(),bg:c.backgroundColor,bw:c.borderTopWidth,h:r.height,svg:el.querySelectorAll('svg.zm-chevron').length,nav:el.dataset.nav}});
 assert.equal(pass.t,'ZENO PASS 월 1,800원 · 시범 운영 기간 무료',label+' PASS 문구');
 assert.equal(pass.bg,'rgb(237, 245, 255)');assert.equal(pass.bw,'0px');assert.equal(pass.svg,1);assert.equal(pass.nav,'pass');
 assert.ok(pass.h>=44&&pass.h<=88,label+' PASS 높이 '+pass.h);
 // 메뉴: 카드 없음, 제목 16 · 설명 13, 행 높이·화살표 위치 통일
 const rows=await page.$$eval('.zm-group .zm-row',rs=>rs.map(r=>{const c=getComputedStyle(r),rr=r.getBoundingClientRect(),ch=r.querySelector('svg.zm-chevron').getBoundingClientRect();return {k:r.dataset.nav||r.dataset.action,t:r.innerText.replace(/\s+/g,' ').trim(),h:rr.height,bg:c.backgroundColor,bw:c.borderTopWidth,sh:c.boxShadow,tf:getComputedStyle(r.querySelector('strong')).fontSize,df:getComputedStyle(r.querySelector('.zm-copy>span')).fontSize,cr:Math.round(ch.right)}}));
 assert.deepEqual(rows.map(r=>r.k+'|'+r.t),['bookings|내 예약 예약 요청과 병원 확인 상태를 볼 수 있어요.','lost-pet-open|잃어버린 아이 찾기 실종된 아이를 등록하고 보호자들과 함께 찾아요.','etiquette-open|동물병원 방문 에티켓 모두가 안전하고 편안한 진료 환경을 만들어요.'],label+' 메뉴');
 for(const r of rows){assert.ok(r.h>=44,label+' 터치 '+r.h);assert.equal(r.bg,'rgba(0, 0, 0, 0)');assert.equal(r.bw,'0px');assert.equal(r.sh,'none');assert.equal(r.tf,'16px');assert.equal(r.df,'13px')}
 assert.equal(new Set(rows.map(r=>r.cr)).size,1,label+' 화살표 위치 통일');
 assert.equal(rows[0].cr,w-20,label+' 화살표 오른쪽 여백');
 // 구분선은 그룹 사이에만
 const lines=await page.evaluate(()=>[...document.querySelectorAll('.zeno-more-v3 *')].filter(x=>getComputedStyle(x).borderTopWidth!=='0px'||getComputedStyle(x).borderBottomWidth!=='0px').map(x=>x.className));
 assert.deepEqual(lines,['zm-group','zm-giving','zm-foot'],label+' 구분선 위치');
 // 보호소 건강검진 지원: 제목·설명 분리
 const giving=await page.evaluate(()=>{const g=document.querySelector('.zm-giving');return [g.querySelector('h2').textContent,g.querySelector('p').textContent,getComputedStyle(g).backgroundColor]});
 assert.deepEqual(giving,['보호소 건강검진 지원','유료 서비스 시작 후 매출의 3%를 보호소 동물 건강검진에 지원할 계획이에요.','rgba(0, 0, 0, 0)'],label+' 보호소 지원');
 // 하단 링크·안내
 const links=await page.$$eval('.zm-link',bs=>bs.map(b=>{const c=getComputedStyle(b),r=b.getBoundingClientRect();return {t:b.textContent,fs:c.fontSize,h:r.height,right:r.right,bg:c.backgroundColor,bw:c.borderTopWidth,svg:b.querySelectorAll('svg,img').length,lines:(()=>{const g=document.createRange();g.selectNodeContents(b);return new Set([...g.getClientRects()].filter(x=>x.width>0).map(x=>Math.round(x.top))).size})()}}));
 for(const l of links){
  assert.equal(l.fs,'13px',label+' 링크 글자');assert.ok(l.h>=44,label+' 터치 '+l.h);
  assert.equal(l.bg,'rgba(0, 0, 0, 0)');assert.equal(l.bw,'0px');assert.equal(l.svg,0,label+' 링크 아이콘 없음');
  assert.ok(l.right<=w-20+0.5,label+' 링크 화면 안');assert.equal(l.lines,1,label+' 링크 한 줄');
 }
 const note=await page.evaluate(()=>{const n=document.querySelector('.zm-foot .zm-note'),c=getComputedStyle(n);return [n.textContent,c.textAlign,c.fontSize]});
 assert.deepEqual(note,['병원 사정에 따라 정보가 변경될 수 있어요.','left','12px'],label+' 병원 정보 변경 안내');
 // 4px 단위 여백
 const spacing=await page.evaluate(()=>{const v=[];for(const el of document.querySelectorAll('.zeno-more-v3,.zeno-more-v3 *')){const c=getComputedStyle(el);for(const k of ['paddingTop','paddingBottom','paddingLeft','paddingRight','marginTop','marginBottom','columnGap'])if(c[k]&&c[k]!=='normal'){const n=parseFloat(c[k]);if(n%4!==0&&!(k==='marginTop'&&n===2))v.push(el.className+' '+k+' '+c[k])}}return v});
 assert.deepEqual(spacing,[],label+' 4px 단위 여백');
 await assertNoForbidden(page,'.zeno-more-v3',label);
 if(h>=780){
  const fits=await page.evaluate(()=>{const bar=document.querySelector('.mobilebar').getBoundingClientRect().top;return document.querySelector('.zm-note').getBoundingClientRect().bottom<=bar});
  assert.ok(fits,label+' 스크롤 없이 하단 안내 보임');
 }
 assert.equal(await page.locator('.mobilebar [aria-current="page"]').getAttribute('data-nav'),'more',label+' 하단 내비');
 return links.map(l=>l.t);
}

for(const [w,h] of [[320,640],[360,780],[384,832],[390,844],[430,932]]){
 // ── 비로그인
 {
  const {context,page,errors,api}=await open(w,h);
  assert.deepEqual(await checkLayout(page,w,w+' 비로그인',h),['서비스 안내','로그인','이용약관','개인정보 처리방침']);
  await page.screenshot({path:`${shots}/more-guest-${w}.png`});
  await page.click('.zm-link[data-nav="login"]');
  assert.equal(await page.evaluate(()=>state.page),'login','로그인 이동');
  await page.evaluate(()=>navTo('more'));
  // 서비스 안내 모달: 열기 → 닫기 버튼 / 배경 / 뒤로 가기
  await page.click('.zm-link[data-value="service"]');
  assert.ok((await page.locator('.modal').innerText()).includes('앱에서 보낸 예약 요청은 병원이 확인하고 확정해야 완료됩니다.'),'서비스 안내 문구');
  await page.click('[data-action="close-modal"]');assert.equal(await page.evaluate(()=>state.modal),null,'닫기 버튼');
  await page.click('.zm-link[data-value="service"]');
  await assertNoForbidden(page,'.modal',w+' 서비스 안내 창',true);
  await page.mouse.click(w/2,10);assert.equal(await page.evaluate(()=>state.modal),null,'배경 눌러 닫기');
  assert.equal(await page.evaluate(()=>state.page),'more');
  // 이용약관·개인정보 처리방침: 화면 안 안내 창
  for(const [v,t] of [['terms','이용약관'],['privacy','개인정보 처리방침']]){
   await page.click('.zm-link[data-value="'+v+'"]');
   assert.equal(await page.evaluate(()=>state.modal?.type),'more-'+v);
   assert.equal(await page.locator('.modal-head h2').textContent(),t);
   await page.click('[data-action="close-modal"]');assert.equal(await page.evaluate(()=>state.modal),null);
  }
  // 동물병원 방문 에티켓
  await page.click('[data-action="etiquette-open"]');
  assert.equal(await page.evaluate(()=>state.page),'etiquette');
  assert.equal(await page.locator('.mobilebar [aria-current="page"]').getAttribute('data-nav'),'more','에티켓에서도 더 보기 탭');
  assert.deepEqual(await page.$$eval('.zeno-etiquette-list h3',l=>l.map(x=>x.textContent)),ETIQUETTE,'에티켓 항목');
  assert.deepEqual(await page.$$eval('.zeno-etq-num',l=>l.map(x=>x.textContent)),['01','02','03','04','05'],'항목 번호');
  assert.equal(await page.locator('.zeno-etiquette-list li p').count(),5,'설명 바로 표시');
  // 2026-12-03 개편: 헤더 한 줄(상단 로고 없음) · 글자 크기 · 하단 문구 교체 · 하단 탭 겹침 없음
  const et=await page.evaluate(()=>{const q=s=>document.querySelector(s),g=s=>getComputedStyle(q(s));const r=q('.zeno-etiquette-page').getBoundingClientRect(),h=q('.zeno-etq-head').getBoundingClientRect();
   return [Math.round(r.left),Math.round(innerWidth-r.right),document.documentElement.scrollWidth<=innerWidth,Math.round(h.height)>=52&&Math.round(h.height)<=56,q('.zeno-etiquette-page').firstElementChild.className,g('.zeno-etq-head h1').fontSize,g('.zeno-etq-head h1').fontWeight,g('.zeno-etq-num').fontSize,g('.zeno-etq-copy h3').fontSize,g('.zeno-etq-copy h3').fontWeight,g('.zeno-etq-copy p').fontSize,g('.zeno-etq-copy p').marginTop,
    !!q('.zeno-etiquette-page .mobile-logo'),!!q('main.content>.footer'),q('.zeno-etq-foot p').textContent,!!q('.zeno-etq-foot .zeno-etq-mark')]});
  assert.deepEqual(et,[16,16,true,true,'zeno-etq-head','17px','600','13px','16px','600','14px','6px',false,false,'작은 배려가 아이들의 안전한 진료로 이어집니다.',true],'에티켓 화면 여백·글자·헤더·하단');
  await page.evaluate(()=>scrollTo(0,1e5));
  const ov=await page.evaluate(()=>{const n=[...document.querySelectorAll('.mobilebar')].find(n=>n.getBoundingClientRect().height>0);return n?document.querySelector('.zeno-etq-foot').getBoundingClientRect().bottom-n.getBoundingClientRect().top:-1});
  assert.ok(ov<=0,w+' 하단 탭이 에티켓 마지막 문구를 가림 '+ov);
  await page.evaluate(()=>scrollTo(0,0));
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
  assert.equal(await page.locator('.zeno-more-v3 .zm-group').count(),2,'앱 내 뒤로: 더 보기 표시');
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
  await page.click('.zm-pass[data-nav="pass"]');assert.equal(await page.evaluate(()=>state.page),'pass');
  await page.evaluate(()=>navTo('more'));
  await page.click('.zm-group [data-nav="bookings"]');assert.equal(await page.evaluate(()=>state.page),'bookings');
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
  assert.deepEqual(await checkLayout(page,w,w+' 로그인',h),['서비스 안내','계정 관리','이용약관','개인정보 처리방침']);
  await page.screenshot({path:`${shots}/more-login-${w}.png`});
  await page.click('.zm-link[data-value="account"]');
  assert.equal(await page.evaluate(()=>state.modal?.type),'more-account');
  assert.deepEqual(await page.$$eval('.modal .zeno-more-sheet-row strong',s=>s.map(x=>x.textContent)),['복구 코드 발급','로그아웃']);
  await assertNoForbidden(page,'.modal',w+' 계정 관리 창',true);
  await page.screenshot({path:`${shots}/more-account-${w}.png`});
  await page.click('[data-action="close-modal"]');assert.equal(await page.evaluate(()=>state.modal),null,'계정 관리 닫기');
  // 복구 코드 발급: 기존 발급 창 그대로
  await page.click('.zm-link[data-value="account"]');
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
  await page.click('.zm-link[data-value="account"]');
  await page.click('.modal [data-action="owner-logout"]');
  assert.deepEqual(await page.evaluate(()=>({token:state.ownerToken,modal:state.modal,page:state.page,stored:localStorage.getItem('zeno-owner-auth')})),
   {token:'',modal:null,page:'home',stored:null},'로그아웃: 토큰·저장값 삭제, 창 닫힘, 홈');
  assert.equal(await page.locator('.modalbg').count(),0,'로그아웃 후 창 없음');
  assert.deepEqual(api,['POST /api/auth/guest'],'로그아웃 후에는 체험 계정 자동 연결(2026-12-03)만 호출, 그 외 데이터 변경 API 호출 없음');
  assert.deepEqual(errors,[],'페이지 오류');
  await context.close();
 }
 // ── 예전 시연 링크(?demo=1): 2026-12-03부터 시연 모드를 끄고 일반 화면과 같게 동작(체험 계정 자동 연결)
 {
  const {context,page,errors}=await open(w,h,'?demo=1');
  assert.equal(await page.evaluate(()=>ZENO_PREVIEW_MODE),false);
  assert.deepEqual(await checkLayout(page,w,w+' 시연',h),['서비스 안내','로그인','이용약관','개인정보 처리방침']);
  await page.screenshot({path:`${shots}/more-demo-${w}.png`});
  await page.click('[data-action="etiquette-open"]');assert.equal(await page.evaluate(()=>state.page),'etiquette','시연 모드 에티켓');
  assert.deepEqual(errors,[],'페이지 오류');
  await context.close();
 }
 console.log('ok',w);
}
await browser.close();
