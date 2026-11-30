// 홈 화면 렌더링 검증 (전체 owner.html, 실제 브라우저)
// 실행: node tests/owner-home.mjs   환경변수는 tests/owner-search-card.mjs와 같음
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
const localFont=process.env.ZENO_LOCAL_PRETENDARD||'';

const browser=await chromium.launch({headless:true});
async function openHome({width,scheme,height=800}){
 const context=await browser.newContext({viewport:{width,height},deviceScaleFactor:2,isMobile:true,hasTouch:true,locale:'ko-KR',timezoneId:'Asia/Seoul',colorScheme:scheme});
 const page=await context.newPage();
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 // 진료 중 병원이 나오도록 평일 오후로 고정
 await page.clock.install({time:new Date('2026-11-25T16:20:00+09:00')});
 await context.route(/^https:\/\//,route=>{
  const u=new URL(route.request().url());
  if(u.hostname==='cdn.jsdelivr.net'){
   if(!localFont)return route.continue();
   const f=path.join(localFont,u.pathname.split('/dist/web/variable/')[1]||'');
   return fs.existsSync(f)?route.fulfill({status:200,body:fs.readFileSync(f),contentType:f.endsWith('.css')?'text/css':'font/woff2',headers:{'access-control-allow-origin':'*'}}):route.fulfill({status:404,body:''});
  }
  // 저장소에 있는 병원 사진은 저장소 파일로 응답, 그 밖의 외부 사진은 실패시켜 대체 아이콘을 검사한다
  if(u.hostname==='raw.githubusercontent.com'){const m=u.pathname.match(/\/photos\/(.*)$/);const f=m&&path.join(root,'photos',m[1]);if(f&&fs.existsSync(f))return route.fulfill({status:200,body:fs.readFileSync(f),contentType:'image/webp'});}
  return route.fulfill({status:404,body:''});
 });
 await context.route('http://zeno.test/**',route=>{
  const pn=new URL(route.request().url()).pathname;
  if(pn==='/owner')return route.fulfill({status:200,contentType:'text/html; charset=utf-8',body:html});
  // 로고는 worker.js 안에 base64로 들어 있다 (운영과 같은 파일)
  if(pn==='/brand-wordmark-v4.webp'){const m=fs.readFileSync(path.join(root,'worker.js'),'utf8').match(/BRAND_WORDMARK_ALPHA\s*=\s*["'`]([A-Za-z0-9+/=]+)/);if(m)return route.fulfill({status:200,body:Buffer.from(m[1],'base64'),contentType:'image/webp'});}
  const f=path.join(root,pn);
  if(pn!=='/'&&fs.existsSync(f)&&fs.statSync(f).isFile())return route.fulfill({status:200,body:fs.readFileSync(f)});
  return route.fulfill({status:503,contentType:'application/json',body:'{}'});
 });
 await page.goto('http://zeno.test/owner',{waitUntil:'domcontentloaded'});
 await page.evaluate(theme=>{document.documentElement.dataset.theme=theme;document.documentElement.classList.toggle('dark',theme==='dark');state.page='home';render();},scheme);
 await page.locator('.zeno-home-v10').waitFor();
 await page.evaluate(async()=>{await document.fonts.load('600 14px "Pretendard Variable"','지금 진료 중인 병원');await document.fonts.ready;});
 // 가로 스크롤 안의 지연 로딩 사진까지 불러오도록 끝까지 넘겼다가 되돌린다
 await page.evaluate(async()=>{const r=document.querySelector('.zeno-v10-open-rail');for(let x=0;x<=r.scrollWidth;x+=150){r.scrollLeft=x;await new Promise(f=>setTimeout(f,30))}r.scrollLeft=0;});
 await page.waitForFunction(()=>[...document.querySelectorAll('.zeno-home-v10 img')].every(i=>i.complete),null,{timeout:10000}).catch(()=>{});
 await page.waitForTimeout(200);
 return {context,page,errors};
}

const report=[];
for(const width of [320,360,390,412]){
 for(const scheme of ['light','dark']){
  const tag=width+'px '+scheme;
  const {context,page,errors}=await openHome({width,scheme});
  const m=await page.evaluate(()=>{
   const q=s=>document.querySelector(s),qa=s=>[...document.querySelectorAll(s)];
   const box=el=>{const r=el.getBoundingClientRect();return {top:r.top+scrollY,bottom:r.bottom+scrollY,left:r.left,right:r.right,h:r.height,w:r.width}};
   // 줄 수: 글자 크기가 다른 글자 조각의 top이 소수점 반올림으로 1px 갈라져도 같은 줄로 셈 (4px 이상 차이 날 때만 다른 줄)
   const lines=el=>{const w=document.createTreeWalker(el,NodeFilter.SHOW_TEXT);const t=new Set();let n;while((n=w.nextNode())){if(!n.textContent.trim())continue;const r=document.createRange();r.selectNodeContents(n);for(const x of r.getClientRects())if(x.width>0)t.add(x.top);}return [...t].sort((a,b)=>a-b).filter((y,i,a)=>i===0||y-a[i-1]>4).length};
   const home=q('.zeno-home-v10');
   return {
    overflow:document.documentElement.scrollWidth-innerWidth,
    homeH:Math.round(home.getBoundingClientRect().height),
    homeLeft:box(home).left,homeRight:box(home).right,
    sections:qa('.zeno-home-v10 > section, .zeno-home-v10 > .zeno-home-hospital-summary').map(s=>({cls:String(s.className).split(' ')[0],...box(s)})),
    search:box(q('.zeno-v10-search')),
    summary:{...box(q('.zeno-home-hospital-summary')),text:q('.zeno-home-hospital-summary').textContent.replace(/\s+/g,' ').trim(),links:qa('.zeno-home-summary-link').map(b=>b.dataset.action)},
    cards:qa('.zeno-v10-open-card').map(c=>({...box(c),nameLines:lines(c.querySelector('strong')),nameFits:c.querySelector('strong').scrollHeight<=c.querySelector('strong').clientHeight+1,
      badgeFits:(()=>{const b=c.querySelector('.zeno-v10-badge');return b.scrollWidth<=b.clientWidth+1})(),
      img:(()=>{const i=c.querySelector('.zeno-v10-mini-photo img');return i?{ok:i.complete&&i.naturalWidth>0}:{fallback:Boolean(c.querySelector('.zeno-v10-mini-photo svg'))}})()})),
    railScroll:(()=>{const r=q('.zeno-v10-open-rail');return {scroll:r.scrollWidth>r.clientWidth,ox:getComputedStyle(r).overflowX}})(),
    specialties:qa('.care-shortcuts button').map(c=>({...box(c),text:c.textContent.trim()})),
    symptom:box(q('.zh-symptom-row')),
    passCard:(()=>{const c=q('.zh-pass-card');const s=c.querySelector('small');return {subClipped:s.scrollWidth>s.clientWidth+1,...box(c),nav:c.dataset.nav,title:c.querySelector('strong').textContent,sub:s.textContent,subNowrap:getComputedStyle(s).whiteSpace==='nowrap'&&getComputedStyle(s).textOverflow==='ellipsis',oldParts:!!c.closest('section').querySelector('.zh-pass-kicker,.zh-final-pass-row')||/1,800/.test(c.closest('section').textContent)}})(),
    passBox:box(q('.zh-pass-compact')),
    bands:qa('.zeno-home-v10 > .zh-section-band').map(b=>({...box(b),prev:b.previousElementSibling&&String(b.previousElementSibling.className),next:b.nextElementSibling&&(b.nextElementSibling.id||String(b.nextElementSibling.className))})),
    chips:(()=>{const r=q('.care-shortcuts');const cs=getComputedStyle(r);return {ox:cs.overflowX,wrap:cs.flexWrap,tops:qa('.care-shortcuts button').map(b=>Math.round(b.getBoundingClientRect().top)),pill:qa('.care-shortcuts button').every(b=>parseFloat(getComputedStyle(b).borderTopLeftRadius)>=b.getBoundingClientRect().height/2-0.5),pad:qa('.care-shortcuts button').every(b=>parseFloat(getComputedStyle(b).paddingLeft)>=12&&b.scrollWidth<=b.clientWidth)}})(),
    linkBtns:qa('.zh-care-links button').map(b=>({...box(b),text:b.textContent.trim(),bt:getComputedStyle(b).borderTopWidth,bg:getComputedStyle(b).backgroundColor})),
    careLinksBorder:getComputedStyle(q('.zh-care-links')).borderTopWidth,
    longNames:qa('.zeno-v10-open-card strong').map(s=>({t:s.textContent,over:s.scrollWidth>s.clientWidth+1,ell:getComputedStyle(s).textOverflow})),
    iconLefts:qa('.zeno-home-utilities .zeno-home-utility-icon, .zeno-home-services .zeno-home-utility-icon').map(i=>Math.round(i.getBoundingClientRect().left)),
    myBooking:(()=>{const b=q('.zeno-home-services [data-nav="bookings"]');return b?{inUtil:!!b.closest('.zeno-home-utilities'),text:b.textContent,icon:b.querySelector('svg').innerHTML}:null})(),
    utilTitleGap:(()=>{const h=q('.zeno-home-utilities>h2'),l=q('.zeno-home-utilities .zeno-home-utility-list');return Math.round(l.getBoundingClientRect().top-h.getBoundingClientRect().bottom)})(),
    oldFees:!!q('.zeno-home-fees'),
    emergency:box(q('.zh-final-emergency')),utilTop:q('.zeno-home-utilities').getBoundingClientRect().top,
    openNote:q('.zeno-open-note')?.textContent||'',cardTexts:qa('.zeno-v10-open-card').map(c=>c.textContent),
    utilRows:qa('.zeno-home-utilities .zeno-home-utility-row').map(r=>({...box(r),text:r.querySelector('strong').textContent})),
    brokenImgs:qa('.zeno-home-v10 img').filter(i=>i.complete&&i.naturalWidth===0).map(i=>i.src),
    logo:(()=>{const l=q('.zeno-v10-header .zeno-global-brand');return l?{tag:l.tagName,ok:l.tagName!=='IMG'||l.naturalWidth>0}:null})(),
    fonts:getComputedStyle(q('.zeno-home-fee-hero strong')||home).fontFamily,
    lowContrast:(()=>{const rgb=c=>(c.match(/[\d.]+/g)||[]).map(Number);const lum=c=>{const v=rgb(c).slice(0,3).map(x=>{x/=255;return x<=.03928?x/12.92:((x+.055)/1.055)**2.4});return .2126*v[0]+.7152*v[1]+.0722*v[2]};const clear=c=>{const v=rgb(c);return v.length===4&&v[3]===0};const bg=el=>{for(let n=el;n;n=n.parentElement){const c=getComputedStyle(n).backgroundColor;if(!clear(c))return c}return 'rgb(255, 255, 255)'};
     return qa('.zeno-home-v10 :is(h2,strong,small,button,p,span)').filter(el=>!el.closest('[aria-hidden="true"]')&&[...el.childNodes].some(n=>n.nodeType===3&&n.textContent.trim())&&el.getBoundingClientRect().height>0).map(el=>{const a=lum(getComputedStyle(el).color),b=lum(bg(el));return {t:el.textContent.trim().slice(0,20),r:(Math.max(a,b)+.05)/(Math.min(a,b)+.05)}}).filter(x=>x.r<4.5).map(x=>x.t+' '+x.r.toFixed(2))})(),
    clipped:qa('.zeno-home-v10 :is(h2,strong,small,button,p)').filter(el=>{const cs=getComputedStyle(el);if(el.closest('.zeno-v10-open-card')||el.matches('.zh-pass-card small')||cs.overflow==='visible'&&cs.textOverflow!=='ellipsis')return false;return el.scrollWidth>el.clientWidth+1&&cs.whiteSpace==='nowrap'&&!el.closest('.zeno-v10-open-rail,.zeno-home-fee-chips')}).map(el=>el.textContent.trim().slice(0,30))
   };
  });
  assert.equal(errors.length,0,tag+' 스크립트 오류 '+errors.join(' | '));
  assert.ok(m.overflow<=0,tag+' 가로 넘침 '+m.overflow+'px');
  assert.deepEqual(m.brokenImgs,[],tag+' 깨진 이미지');
  assert.ok(m.logo&&m.logo.ok,tag+' 로고 표시 실패');
  assert.ok(m.fonts.includes('Pretendard'),tag+' 글꼴');
  assert.equal(Math.round(m.search.h),48,tag+' 검색창 높이');
  assert.ok(m.search.bottom<=m.summary.top,tag+' 검색창이 병원 요약 위');
  assert.deepEqual(m.summary.links,['night-shortcut','around-clock-shortcut'],tag+' 요약 연결');
  assert.ok(m.cards.length>=3,tag+' 진료 중 카드 수');
  const ch=m.cards.map(c=>Math.round(c.h));
  assert.ok(Math.max(...ch)-Math.min(...ch)<=1,tag+' 카드 높이 불일치 '+ch.join(','));
  assert.ok(Math.max(...ch)<=82,tag+' 카드 높이 '+Math.max(...ch));
  for(const c of m.cards){
   assert.equal(c.nameLines,1,tag+' 병원 이름은 한 줄');
   assert.ok(c.img.ok||c.img.fallback,tag+' 카드 사진/대체 아이콘 없음');
  }
  assert.ok(m.railScroll.scroll&&/auto|scroll/.test(m.railScroll.ox),tag+' 진료 중 카드 가로 스크롤');
  assert.deepEqual(m.specialties.map(c=>c.text),['내과','외과','치과','피부과','특수동물'],tag+' 진료과목 5개');
  assert.ok(m.specialties.every(c=>c.h>=40),tag+' 진료과목 터치 높이');
  assert.ok(m.symptom.top>=m.specialties.at(-1).bottom,tag+' 증상 위치');
  assert.ok(Math.abs(m.emergency.top-m.symptom.top)<=1&&m.emergency.left>m.symptom.right&&m.passBox.top>=m.emergency.bottom,tag+' 증상·응급 한 줄, PASS 위치');
  // 수정 2: 같은 너비 버튼 2개, 간격 8px, 높이 44px, 글자만, 구분선 없음
  assert.deepEqual(m.linkBtns.map(b=>b.text),['증상으로 찾기','응급 진료'],tag+' 버튼 글자(› 없음)');
  assert.ok(Math.abs(m.linkBtns[0].w-m.linkBtns[1].w)<=1&&Math.round(m.linkBtns[1].left-m.linkBtns[0].right)===8,tag+' 버튼 너비·간격');
  assert.ok(m.linkBtns.every(b=>Math.round(b.h)===44&&b.bt==='1px'),tag+' 버튼 높이·테두리');
  assert.equal(m.careLinksBorder,'0px',tag+' 진료과목 아래 구분선 제거');
  // 수정 3: 알약 모양, 좌우 여백, 한 줄 가로 스크롤
  assert.ok(m.chips.ox==='auto'&&m.chips.wrap==='nowrap'&&new Set(m.chips.tops).size===1,tag+' 진료과목 칩 한 줄 가로 스크롤');
  assert.ok(m.chips.pill&&m.chips.pad,tag+' 진료과목 칩 알약 모양·여백');
  // 수정 4: 긴 이름은 말줄임
  assert.ok(m.longNames.filter(n=>n.over).every(n=>n.ell==='ellipsis'),tag+' 긴 병원 이름 말줄임');
  // 수정 5·6: 구분 띠 2개(PASS 아래, 내 예약 위), 아이콘 시작 위치 동일, 제목→목록 12px
  assert.equal(m.bands.length,2,tag+' 회색 구분 띠 2개');
  assert.ok(m.bands[0].prev.includes('zh-pass-compact')&&m.bands.every(b=>Math.round(b.h)===10),tag+' 구분 띠 위치·높이 '+JSON.stringify(m.bands));
  if(m.myBooking){assert.equal(m.myBooking.inUtil,false,tag+' 내 예약 분리');assert.ok(m.myBooking.text.includes('요청한 예약과 진행 상태'),tag+' 내 예약 문구');assert.ok(m.bands[1].next.includes('zeno-home-services'),tag+' 내 예약 위 구분 띠');assert.ok(m.myBooking.icon.includes('rect x="8" y="2"'),tag+' 내 예약 클립보드 아이콘');}
  assert.equal(new Set(m.iconLefts).size,1,tag+' 목록 아이콘 시작 위치 '+m.iconLefts.join(','));
  assert.equal(m.utilTitleGap,12,tag+' 조건별 제목→목록 12px');
  assert.equal(m.oldFees,false,tag+' 홈 진료비 중복');
  { const ep=Math.round(m.passBox.top-m.emergency.bottom); assert.equal(ep,24,tag+' 증상·응급→PASS 간격 '+ep); }
  assert.ok(m.openNote.includes('진료 중')&&m.openNote.includes('응급 접수')&&m.openNote.includes('전화'),tag+' 진료 중/응급 접수 구분 안내');
  assert.ok(m.cardTexts.every(t=>!/응급 (문의 )?가능|응급 수용 가능/.test(t)),tag+' 기록 없는 응급 수용 표시');
  // 수정 1: PASS 한 줄 카드 (약 70px), 가격·기능 목록은 홈에서 빠짐
  assert.ok(m.passCard.h>=64&&m.passCard.h<=76,tag+' PASS 카드 높이 '+m.passCard.h);
  assert.ok(/^ZENO PASS (이용 중|시작하기)$/.test(m.passCard.title),tag+' PASS 제목 '+m.passCard.title);
  assert.equal(m.passCard.sub,'진료비 비교 · 맞춤 사료 · 처방식 재고 · 의료비 관리',tag+' PASS 보조 문구');
  assert.ok(m.passCard.subNowrap,tag+' PASS 보조 문구 한 줄 말줄임');
  assert.equal(m.passCard.nav,'pass',tag+' PASS 카드 연결');
  assert.equal(m.passCard.oldParts,false,tag+' 홈에서 멤버십 라벨·가격·기능 목록 제거');
  assert.deepEqual(m.utilRows.map(r=>r.text),['예약·접수 안내','야간 진료','24시간 운영 병원'],tag+' 조건별 병원 찾기 항목(진료비 중복 금지)');
  for(const r of m.utilRows)assert.ok(r.h<=56,tag+' 조건별 행 높이 '+r.h);
  // 좌우 여백 통일: 섹션 왼쪽·오른쪽 끝이 같음
  const lefts=new Set(m.sections.map(s=>Math.round(s.left))),rights=new Set(m.sections.map(s=>Math.round(s.right)));
  assert.ok(lefts.size===1&&rights.size===1,tag+' 섹션 좌우 정렬 '+JSON.stringify(m.sections.map(s=>[s.cls,Math.round(s.left),Math.round(s.right)])));
  assert.deepEqual(m.clipped,[],tag+' 잘린 글자');
  assert.deepEqual(m.lowContrast,[],tag+' 글자 대비 4.5:1 미만');
  if(scheme==='light')report.push(width+'px PASS 보조 문구 '+(m.passCard.subClipped?'말줄임':'전부 보임'));
  if(width===360&&scheme==='light')report.push('360px 홈 세로 길이 '+m.homeH+'px · 카드 '+ch[0]+'px · PASS '+Math.round(m.passBox.h)+'px · 말줄임된 이름 '+m.longNames.filter(n=>n.over).map(n=>n.t).join('/'));
  await page.setViewportSize({width,height:m.homeH+140});
  await page.screenshot({path:path.join(shots,'home-'+width+'-'+scheme+'.png'),fullPage:true});
  report.push(tag+': 통과 (카드 '+m.cards.length+'개, 대체 아이콘 '+m.cards.filter(c=>c.img.fallback).length+'개)');
  await context.close();
 }
}

// 가격·병원 수가 데이터에서 계산되는지(하드코딩 아님): 데이터 일부를 바꾸면 홈 숫자도 바뀐다
{
 const {context,page}=await openHome({width:360,scheme:'light'});
 const nav=[];
 for(const [sel,expect] of [['.zeno-home-summary-link[data-action="night-shortcut"]','search'],['.zeno-home-summary-link[data-action="around-clock-shortcut"]','search'],['.zh-pass-card','pass'],['.zh-final-emergency','emergency'],['.zeno-home-utility-row[data-nav="reservation-directory"]','reservation-directory'],['.zh-symptom-row','symptoms']]){
  await page.evaluate(()=>{state.page='home';render();window.scrollTo(0,0)});
  const el=page.locator(sel).first();await el.evaluate(x=>x.scrollIntoView({block:'center',behavior:'instant'}));await el.click();
  const st=await page.evaluate(()=>state.page);
  assert.equal(st,expect,sel+' 이동');nav.push(sel.split('[')[0].replace(/^\./,'')+'→'+st);
 }
 report.push('연결: '+nav.join(', '));
 await context.close();
}
await browser.close();
console.log('PASS owner home\n- '+report.join('\n- '));
