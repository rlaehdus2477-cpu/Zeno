// 홈 화면 렌더링 검증 (전체 owner.html, 실제 브라우저) — 2026-11-30 홈 개편 기준
// CHROME_PATH 환경변수로 설치된 Chrome을 쓸 수 있음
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

const browser=await chromium.launch({headless:true,...(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{})});
// origin: 위치 기능 검사는 보안 연결로 취급되는 http://localhost 사용. geo: 허용된 위치 좌표. api: 서버 API 응답(경로 → Response)
async function openHome({width,scheme,height=800,origin='http://zeno.test',geo=null,api=null}){
 const context=await browser.newContext({viewport:{width,height},deviceScaleFactor:2,isMobile:width<700,hasTouch:true,locale:'ko-KR',timezoneId:'Asia/Seoul',colorScheme:scheme,...(geo?{geolocation:geo,permissions:['geolocation']}:{})});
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
 await context.route(origin+'/**',async route=>{
  const pn=new URL(route.request().url()).pathname;
  const res=api&&await api(pn,route.request());
  if(res)return route.fulfill({status:res.status,contentType:'application/json',body:await res.text()});
  if(pn==='/owner')return route.fulfill({status:200,contentType:'text/html; charset=utf-8',body:html});
  // 로고는 worker.js 안에 base64로 들어 있다 (운영과 같은 파일)
  if(pn==='/brand-wordmark-v4.webp'){const m=fs.readFileSync(path.join(root,'worker.js'),'utf8').match(/BRAND_WORDMARK_ALPHA\s*=\s*["'`]([A-Za-z0-9+/=]+)/);if(m)return route.fulfill({status:200,body:Buffer.from(m[1],'base64'),contentType:'image/webp'});}
  const f=path.join(root,pn);
  if(pn!=='/'&&fs.existsSync(f)&&fs.statSync(f).isFile())return route.fulfill({status:200,body:fs.readFileSync(f)});
  return route.fulfill({status:503,contentType:'application/json',body:'{}'});
 });
 await page.goto(origin+'/owner',{waitUntil:'domcontentloaded'});
 await page.evaluate(theme=>{document.documentElement.dataset.theme=theme;document.documentElement.classList.toggle('dark',theme==='dark');state.page='home';render();},scheme);
 await page.locator('.zh2-home').waitFor();
 await page.evaluate(async()=>{await document.fonts.load('600 14px "Pretendard Variable"','지금 진료 중인 병원');await document.fonts.ready;});
 // 가로 스크롤 안의 지연 로딩 사진까지 불러오도록 끝까지 넘겼다가 되돌린다
 await page.evaluate(async()=>{const r=document.querySelector('.zh2-rail');if(!r)return;for(let x=0;x<=r.scrollWidth;x+=150){r.scrollLeft=x;await new Promise(f=>setTimeout(f,30))}r.scrollLeft=0;});
 await page.waitForFunction(()=>[...document.querySelectorAll('.zh2-home img')].every(i=>i.complete),null,{timeout:10000}).catch(()=>{});
 await page.waitForTimeout(200);
 return {context,page,errors};
}

const report=[];
const EMOJI=/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{1F000}-\u{1F2FF}\u{FE0F}]/u;
for(const width of [360,390,412,768,1024]){
 for(const scheme of ['light','dark']){
  const tag=width+'px '+scheme;
  const {context,page,errors}=await openHome({width,scheme});
  const innerW=width;
  const m=await page.evaluate(()=>{
   const q=s=>document.querySelector(s),qa=s=>[...document.querySelectorAll(s)];
   const box=el=>{const r=el.getBoundingClientRect();return {top:r.top+scrollY,bottom:r.bottom+scrollY,left:r.left,right:r.right,h:r.height,w:r.width}};
   const cs=el=>getComputedStyle(el);
   const home=q('.zh2-home');
   const rgb=c=>{const v=(c.match(/[\d.]+/g)||[]).map(Number);return c.startsWith('color(srgb')?[...v.slice(0,3).map(x=>x*255),...v.slice(3)]:v};
   const lum=c=>{const v=rgb(c).slice(0,3).map(x=>{x/=255;return x<=.03928?x/12.92:((x+.055)/1.055)**2.4});return .2126*v[0]+.7152*v[1]+.0722*v[2]};
   const clear=c=>{const v=rgb(c);return v.length===4&&v[3]===0};
   const bgOf=el=>{for(let n=el;n;n=n.parentElement){const c=cs(n).backgroundColor;if(!clear(c))return c}return 'rgb(255, 255, 255)'};
   const order=['.zh2-header','.zh2-search','.zeno-v10-open-section','.zh2-care','.zh2-duo','.zh2-pass','.zh2-conditions'].map(s=>{const el=q(s);return el?Math.round(box(el).top):null});
   const rail=q('.zh2-rail');
   const cards=qa('.zh2-hcard').map(c=>({...box(c),
     statusBg:cs(c.querySelector('.zh2-hcard-status')).backgroundColor,regionSize:cs(c.querySelector('.zh2-hcard-region')).fontSize,overflowY:[...c.querySelectorAll('.zh2-hcard-name,.zh2-hcard-region,.zh2-hcard-status')].some(x=>x.scrollHeight>x.clientHeight+1||x.getBoundingClientRect().bottom>c.getBoundingClientRect().bottom),
     parts:[...c.querySelector('.zh2-hcard-main').children].map(x=>x.className.split(' ')[0]),
     name:c.querySelector('.zh2-hcard-name').textContent,nameEll:cs(c.querySelector('.zh2-hcard-name')).textOverflow,
     status:c.querySelector('.zh2-hcard-status').textContent,statusCls:c.querySelector('.zh2-hcard-status').className,statusColor:cs(c.querySelector('.zh2-hcard-status')).color,
     fav:!!c.querySelector('.zh2-fav[data-action="favorite"]'),img:(()=>{const i=c.querySelector('.zh2-hcard-photo img');return i?(i.complete&&i.naturalWidth>0):null})(),
     text:c.textContent,photo:box(c.querySelector('.zh2-hcard-photo')),favBox:box(c.querySelector('.zh2-fav')),nameSize:cs(c.querySelector('.zh2-hcard-name')).fontSize,statusSize:cs(c.querySelector('.zh2-hcard-status')).fontSize,photoButtons:c.querySelectorAll('.zh2-hcard-photo button,.zh2-hcard-photo svg').length,
     border:cs(c.querySelector('.zh2-hcard-main')).borderTopWidth}));
   const fullyVisible=cards.filter(c=>c.left>=-1&&c.right<=innerWidth+1).length;
   const care=qa('.zh2-care-grid button').map(b=>({...box(b),text:b.textContent.trim(),bg:cs(b).backgroundColor,svg:!!b.querySelector('svg,img')}));
   const duo=qa('.zh2-duo-item').map(b=>({...box(b),radius:cs(b).borderTopLeftRadius,title:b.querySelector('strong').textContent,desc:b.querySelector('small').textContent,titleColor:cs(b.querySelector('strong')).color,descColor:cs(b.querySelector('small')).color,bg:cs(b).backgroundColor,svgs:b.querySelectorAll('svg').length,chev:b.querySelectorAll('svg.zh2-chev').length}));
   const rows=qa('.zh2-conditions .zh2-row').map(r=>({...box(r),text:r.textContent.trim(),fs:cs(r).fontSize,svgs:r.querySelectorAll('svg').length,chev:r.querySelectorAll('svg.zh2-chev').length,bb:cs(r).borderBottomWidth,bg:cs(r).backgroundColor,radius:cs(r).borderTopLeftRadius}));
   const pass=q('.zh2-pass');
   const ch=q('.zh2-conditions h2');
   const allBg=qa('.zh2-home, .zh2-home *').map(el=>cs(el).backgroundColor).filter(c=>!clear(c));
   const homeText=home.innerText;
   return {
    overflow:document.documentElement.scrollWidth-innerWidth,homeH:Math.round(box(home).h),
    order,
    bannerBottom:(()=>{const b=q('main.content>.banner');if(!b)return 0;const r=b.getBoundingClientRect();return Math.round(r.bottom+scrollY+parseFloat(cs(b).marginBottom))})(),
    header:{h:Math.round(box(q('.zh2-header')).h),top:Math.round(box(q('.zh2-header')).top),bottom:Math.round(box(q('.zh2-header')).bottom),logo:(()=>{const l=q('.zh2-header .zeno-global-brand');return l?{tag:l.tagName,ok:l.tagName!=='IMG'||l.naturalWidth>0,src:l.getAttribute('src')}:null})(),
      region:q('.zh2-header .zh2-region')?.textContent.trim(),regionRight:Math.round(box(q('.zh2-header-right')).right),homeRight:Math.round(box(home).right),homeLeft:Math.round(box(home).left)},
    search:{top:Math.round(box(q('.zh2-search')).top),h:Math.round(box(q('.zh2-search')).h),ph:q('#home-hospital-search').placeholder,bg:cs(q('.zh2-search')).backgroundColor,border:cs(q('.zh2-search')).borderTopWidth,shadow:cs(q('.zh2-search')).boxShadow},
    railHead:[...q('.zeno-v10-open-section .zh2-head').children].map(x=>x.textContent.trim()),
    rail:{ox:cs(rail).overflowX,scroll:rail.scrollWidth>rail.clientWidth},cards,fullyVisible,
    care,careHead:q('.zh2-care .zh2-more')?.textContent.trim(),
    duo,rows,
    sectionTitle:{size:cs(ch).fontSize,weight:cs(ch).fontWeight},
    titles:qa('.zh2-head h2').map(h=>[cs(h).fontSize,cs(h).fontWeight]),
    radii:{search:cs(q('.zh2-search')).borderTopLeftRadius,chip:cs(q('.zh2-care-grid button')).borderTopLeftRadius,duo:cs(q('.zh2-duo-item')).borderTopLeftRadius,pass:cs(pass).borderTopLeftRadius,photo:cs(q('.zh2-hcard-photo')).borderTopLeftRadius},
    gaps:{railToCare:Math.round(box(q('.zh2-care')).top-box(q('.zh2-rail')).bottom),duoToPass:Math.round(box(pass).top-box(q('.zh2-duo')).bottom)},
    pass:{copy:[...pass.querySelector('.zh2-pass-copy').children].map(el=>el.textContent),sizes:[...pass.querySelector('.zh2-pass-copy').children].map(el=>cs(el).fontSize),wraps:[...pass.querySelector('.zh2-pass-copy').children].some(el=>el.getBoundingClientRect().height>20||cs(el).whiteSpace!=='nowrap'),ell:[...pass.querySelector('.zh2-pass-copy').children].every(el=>cs(el).textOverflow==='ellipsis'),inside:[...pass.querySelector('.zh2-pass-copy').children].every(el=>el.getBoundingClientRect().bottom<=pass.getBoundingClientRect().bottom+.5&&el.getBoundingClientRect().top>=pass.getBoundingClientRect().top-.5),count:qa('.zh2-home [data-nav="pass"]').length,h:box(pass).h,w:box(pass).w,pad:cs(pass).padding,mt:cs(pass).marginTop,display:cs(pass).display,bg:cs(pass).backgroundColor,alt:cs(home).getPropertyValue('--h2-alt').trim()},
    tenPx:qa('.zh2-home *').filter(el=>[...el.childNodes].some(n=>n.nodeType===3&&n.textContent.trim())&&parseFloat(cs(el).fontSize)<11).map(el=>el.textContent.trim().slice(0,12)),
    footer:(()=>{const f=q('main.content>.footer');if(!f)return null;const nb=[...document.querySelectorAll('.mobilebar')].find(n=>n.getBoundingClientRect().height>0);window.scrollTo({top:document.documentElement.scrollHeight,behavior:'instant'});const fr=f.getBoundingClientRect(),nr=nb?nb.getBoundingClientRect():null;const out={gap:Math.round(box(f).top-box(q('.zh2-list')).bottom),fs:cs(f).fontSize,color:cs(f).color,coveredBy:nr?Math.round(fr.bottom-nr.top):0};window.scrollTo({top:0,behavior:'instant'});return out})(),
    emoji:homeText,
    darkBg:allBg.filter(c=>lum(c)<.06),
    shadows:qa('.zh2-home, .zh2-home *').filter(el=>cs(el).boxShadow!=='none').length,
    gradients:qa('.zh2-home, .zh2-home *').filter(el=>/gradient/.test(cs(el).backgroundImage)).length,
    fonts:cs(home).fontFamily,
    brokenImgs:qa('.zh2-home img').filter(i=>i.complete&&i.naturalWidth===0).map(i=>i.src),
    nav:qa('.mobilebar button').filter(b=>b.getBoundingClientRect().height>0).map(b=>({text:b.textContent.trim(),current:b.getAttribute('aria-current'),nav:b.dataset.nav,svg:!!b.querySelector('svg'),pb:cs(b.parentElement).paddingBottom})),
    weights:qa('.zh2-home :is(h2,strong,button,span,small,p)').filter(el=>[...el.childNodes].some(n=>n.nodeType===3&&n.textContent.trim())).map(el=>({t:el.textContent.trim().slice(0,12),w:Number(cs(el).fontWeight),s:parseFloat(cs(el).fontSize)})).filter(x=>(x.w>600||x.s>17)&&!(x.t.startsWith('ZENO PASS')&&x.w===700&&x.s===11)),
    lowContrast:qa('.zh2-home :is(h2,strong,small,button,p,span)').filter(el=>!el.closest('[aria-hidden="true"]')&&[...el.childNodes].some(n=>n.nodeType===3&&n.textContent.trim())&&el.getBoundingClientRect().height>0).map(el=>{const a=lum(cs(el).color),b=lum(bgOf(el));return {t:el.textContent.trim().slice(0,14),r:(Math.max(a,b)+.05)/(Math.min(a,b)+.05)}}).filter(x=>x.r<4.5).map(x=>x.t+' '+x.r.toFixed(2))
   };
  });
  assert.equal(errors.length,0,tag+' 스크립트 오류 '+errors.join(' | '));
  assert.ok(m.overflow<=0,tag+' 가로 넘침 '+m.overflow+'px');
  assert.deepEqual(m.brokenImgs,[],tag+' 깨진 이미지');
  assert.ok(m.header.logo&&m.header.logo.ok&&m.header.logo.src==='/brand-wordmark-v4.webp',tag+' 기존 로고');
  assert.equal(m.header.h,56,tag+' 헤더 높이');
  assert.ok(m.header.regionRight>=m.header.homeRight-1,tag+' 지역 선택 오른쪽');
  assert.ok(m.fonts.includes('Pretendard'),tag+' 글꼴');
  // 순서
  assert.ok(m.order.every(x=>x!==null),tag+' 섹션 누락 '+JSON.stringify(m.order));
  assert.ok(m.order.every((y,i)=>i===0||y>m.order[i-1]),tag+' 섹션 순서 '+JSON.stringify(m.order));
  // 검색창
  assert.equal(m.search.h,44,tag+' 검색창 높이');
  assert.equal(m.search.ph,'증상, 병원명, 진료과목을 검색해 보세요',tag+' 검색 문구');
  assert.equal(m.search.border,'0px',tag+' 검색창 테두리');
  if(scheme==='light')assert.equal(m.search.bg,'rgb(245, 246, 248)',tag+' 검색창 배경');
  // 진료 중 병원
  assert.deepEqual(m.railHead,['지금 진료 중인 병원','전체 보기'],tag+' 진료 중 제목');
  assert.ok(m.cards.length>=2,tag+' 진료 중 카드 수');
  assert.ok(m.rail.scroll&&/auto|scroll/.test(m.rail.ox),tag+' 가로 스크롤');
  if(width<700)assert.equal(m.fullyVisible,2,tag+' 모바일 카드 약 2개 노출');
  for(const c of m.cards){
   assert.deepEqual(c.parts,['zh2-hcard-photo','zh2-hcard-name','zh2-hcard-region','zh2-hcard-status'],tag+' 카드 구성');
   assert.ok(c.fav,tag+' 즐겨찾기');
   assert.equal(c.nameEll,'ellipsis',tag+' 긴 이름 말줄임');
   assert.ok(!/응급 (문의 )?가능|응급 수용|km|m 거리/.test(c.text),tag+' 카드에 응급 수용·거리 표시 금지 '+c.text);
   assert.equal(c.status,'진료 중');
   assert.deepEqual([c.h,c.photo.w,c.photo.h],[80,52,64],tag+' 카드 80px·사진 52×64');
   assert.equal(c.statusSize,'11px',tag+' 진료 중 배지 11px');
   assert.equal(c.regionSize,'12px',tag+' 지역·시간 12px');
   assert.ok(!c.overflowY,tag+' 카드 글자가 카드 높이를 넘음');
   // 진료 중 배지: 테마 변수(--h2-pass 바탕, --h2-brand 글자). 어두운 화면에서 밝은 바탕 금지
   if(scheme==='light')assert.deepEqual([c.statusBg,c.statusColor],['rgb(240, 246, 252)','rgb(35, 118, 229)'],tag+' 배지 색');
   else assert.deepEqual([c.statusBg,c.statusColor],['rgb(26, 34, 48)','rgb(120, 176, 255)'],tag+' 어두운 화면 배지 색');
   assert.equal(c.favBox.right,c.right-4);
   assert.equal(c.photoButtons,0,tag+' 홈 카드 사진 위 넘김 화살표 없음');
   assert.equal(c.nameSize,'13px',tag+' 병원명 14px');
  }
  if(width<700)assert.ok(m.cards.some(c=>c.left<innerW&&c.right>innerW),tag+' 세 번째 카드 일부 노출');
  // 진료과목
  assert.deepEqual(m.care.map(c=>c.text),['내과','외과','치과','안과','피부과'],tag+' 진료과목 5개');
  assert.equal(new Set(m.care.map(c=>Math.round(c.top))).size,1,tag+' 진료과목 한 줄');
  assert.ok(m.care.every(c=>Math.round(c.h)===36&&!c.svg),tag+' 진료과목 높이 36·아이콘 없음');
  assert.ok(Math.max(...m.care.map(c=>c.w))-Math.min(...m.care.map(c=>c.w))<=1,tag+' 진료과목 균등 폭');
  assert.equal(m.careHead,'전체 보기',tag+' 진료과목 전체 보기');
  // 증상·응급
  assert.deepEqual(m.duo.map(d=>[d.title,d.desc]),[['증상으로 병원 찾기','증상별 진료과목 안내'],['응급 진료','응급 시 전화로 먼저 확인']],tag+' 증상·응급 문구');
  assert.ok(Math.abs(m.duo[0].w-m.duo[1].w)<=1&&Math.abs(m.duo[0].h-m.duo[1].h)<=1&&Math.abs(m.duo[0].top-m.duo[1].top)<=1,tag+' 증상·응급 같은 크기');
  assert.ok(m.duo.every(d=>d.svgs===1&&d.chev===1),tag+' 증상·응급 화살표 외 아이콘 없음');
  assert.ok(m.duo[0].h>=60&&m.duo[0].h<=64,tag+' 증상·응급 높이 60~64 '+m.duo[0].h);
  { const [r,g,b]=m.duo[1].titleColor.match(/\d+/g).map(Number); assert.ok(r>g+40&&r>b+40,tag+' 응급 제목만 붉은색'); }
  assert.notEqual(m.duo[1].descColor,m.duo[1].titleColor,tag+' 응급 설명은 붉은색 아님');
  // 조건별
  assert.deepEqual(m.rows.map(r=>r.text),['내 주변 병원 찾기','24시간 진료 병원','예약 접수 방법','고양이 친화 인증 병원','특수동물 진료 병원'],tag+' 조건별 5개 (야간 수의사 상주 입원실은 필터·상세에서만)');
  assert.ok(m.rows.every(r=>r.fs==='14px'),tag+' 조건별 14px');
  assert.ok(m.rows.every(r=>Math.round(r.h)===40&&r.svgs===1&&r.chev===1),tag+' 조건별 행 40px·화살표만');
  assert.ok(m.rows.slice(0,-1).every(r=>r.bb==='1px'),tag+' 조건별 구분선');
  assert.ok(!/\d+\s*곳/.test(m.rows.map(r=>r.text).join()),tag+' 병원 수 표시 금지');
  // 제목 규격
  assert.deepEqual([m.sectionTitle.size,m.sectionTitle.weight],['17px','600'],tag+' 섹션 제목 17/600');
  assert.deepEqual(m.titles,[['17px','600'],['17px','600'],['17px','600']],tag+' 세 섹션 제목 같은 규격');
  // PASS
  assert.deepEqual(m.pass.copy,['ZENO PASS · 월 1,800원 · 시범 운영 중','진료비 한눈에 비교','의료비 관리 · 맞춤 영양 관리 · 처방식 재고 확인'],tag+' PASS 문구(서버 기본값)');
  assert.deepEqual(m.pass.sizes,['11px','14px','12px'],tag+' PASS 글자 11/14/12px');
  assert.equal(m.pass.count,1,tag+' PASS 단일 입구');
  assert.equal(m.pass.h,64,tag+' PASS 배너 높이 64px');
  assert.deepEqual([m.pass.pad,m.pass.mt,m.pass.display],['8px 12px','8px','flex'],tag+' PASS 여백(버튼 공통 스타일에 덮이지 않음)');
  assert.equal(m.pass.bg,scheme==='light'?'rgb(245, 246, 248)':'rgb(31, 35, 40)',tag+' PASS 배경 --h2-alt');
  assert.ok(!m.pass.wraps&&m.pass.ell&&m.pass.inside,tag+' PASS 줄바꿈 없이 말줄임·배너 안');
  assert.deepEqual(m.tenPx,[],tag+' 11px 미만 글자');
  // 하단 안내 문구: PASS 아래 과도한 공백 없음, 12px, #64748B(밝은 화면)
  assert.ok(m.footer&&m.footer.gap>=8&&m.footer.gap<=24,tag+' PASS~안내 문구 간격 '+JSON.stringify(m.footer));
  assert.equal(m.footer.fs,'12px',tag+' 안내 문구 12px');
  if(scheme==='light')assert.equal(m.footer.color,'rgb(100, 116, 139)',tag+' 안내 문구 색');
  assert.ok(m.footer.coveredBy<=0,tag+' 하단 탭이 안내 문구를 가림 '+m.footer.coveredBy);
  // 상단 여백·섹션 간격
  assert.equal(m.header.top,m.bannerBottom,tag+' 헤더 위 여백 없음 (오류 안내 띠가 있으면 그 바로 아래)');
  assert.equal(m.search.top-m.header.bottom,0,tag+' 로고~검색창 사이 불필요 여백 없음');
  assert.ok(m.duo.every(d=>d.radius==='12px'),tag+' 증상·응급 모서리 12px');
  assert.ok(/rgba\(0, 0, 0, 0\)|transparent/.test(m.duo[1].bg),tag+' 응급 카드 배경 없음 '+m.duo[1].bg);
  assert.notEqual(m.duo[0].bg,m.duo[1].bg,tag+' 증상·응급 무게 구분');
  // 모서리: 검색창 8px(입력) · 진료과목 칩 알약형 · 배너 12px · 사진 8px
  assert.deepEqual(m.radii,{search:'8px',chip:'12px',duo:'12px',pass:'12px',photo:'8px'},tag+' 요소별 모서리');
  // 간격: 진료 중 카드~진료과목 24px, 조건별 목록~PASS 16px(마지막 행 안쪽 여백 포함 약 26px)
  assert.equal(m.gaps.railToCare,24,tag+' 카드~진료과목 간격');
  assert.equal(m.gaps.duoToPass,8,tag+' 증상·응급~PASS 간격 8px');
  // 금지 요소
  assert.ok(!EMOJI.test(m.emoji),tag+' 이모지 사용');
  if(scheme==='light')assert.deepEqual(m.darkBg,[],tag+' 진한(네이비) 배경');
  assert.equal(m.shadows,m.cards.length,tag+' 그림자');
  assert.equal(m.gradients,0,tag+' 그라데이션');
  assert.deepEqual(m.weights,[],tag+' 지나치게 굵거나 큰 글씨');
  // 하단 탭 (모바일)
  if(width<=750){
   assert.deepEqual(m.nav.map(n=>n.text),['홈','병원 찾기','Q&A','내 아이','더 보기'],tag+' 하단 탭 5개');
   assert.ok(m.nav.every(n=>n.svg),tag+' 하단 탭 아이콘');
   assert.equal(m.nav[0].current,'page',tag+' 홈 선택 표시');
  }
  if(m.lowContrast.length)report.push(tag+' 대비 4.5:1 미만(지정 색상): '+[...new Set(m.lowContrast)].join(', '));
  // 기록된 보조 문구 2곳(더 많은 병원 찾기 설명, 증상으로 병원 찾기 설명)은 밝은·어두운 화면 모두 4.5:1 이상
  assert.ok(!m.lowContrast.some(x=>/^(운영시간 미확인|증상별 진료과목)/.test(x)),tag+' 보조 문구 명암비 '+m.lowContrast.join());
  await page.setViewportSize({width,height:m.homeH+160});
  await page.screenshot({path:path.join(shots,'home-'+width+'-'+scheme+'.png'),fullPage:true});
  report.push(tag+': 통과 (카드 '+m.cards.length+'개, 화면에 완전히 보이는 카드 '+m.fullyVisible+'개, 홈 길이 '+m.homeH+'px)');
  await context.close();
 }
}

// 실제 이동·기능 확인
{
 const {context,page}=await openHome({width:390,scheme:'light'});
 // 테스트 주소(http)는 보안 연결이 아니어서 실제 위치 요청까지는 가지 않음: 기존 '내 주변' 처리(zenoToggleNearby)가 호출되는지만 확인
 await page.evaluate(()=>{const f=zenoToggleNearby;window.__nearbyCalls=0;zenoToggleNearby=async(...a)=>{window.__nearbyCalls++;return f(...a)}});
 const nav=[];
 const fresh=async()=>{await page.evaluate(()=>{state.modal=null;state.page='home';state.homeCarePickerOpen=false;state.homeAreaOpen=false;render();window.scrollTo(0,0)});};
 const click=async sel=>{const el=page.locator(sel).first();await el.evaluate(x=>x.scrollIntoView({block:'center',behavior:'instant'}));await el.click();await page.waitForTimeout(150);};
 const st=()=>page.evaluate(()=>({count:document.querySelectorAll('main [data-action="details"]').length,page:state.page,filters:zenoActiveFilters(),specialty:state.specialty,query:state.query,zpView:state.zp&&(state.zp.pendingView||state.zp.view),modal:state.modal&&state.modal.type,picker:state.homeCarePickerOpen,favs:[...state.favorites],nearby:{busy:state.nearbyBusy,err:state.nearbyError,pos:!!state.nearbyPosition,calls:window.__nearbyCalls||0}}));
 const cases=[
  ['.zeno-v10-open-section .zh2-more',s=>s.page==='search'&&!s.filters.length,'진료 중 전체 보기'],
  ['.zh2-hcard-more',s=>s.page==='search','더 많은 병원 찾기'],
  ['.zh2-hcard-main',s=>s.page==='home'&&s.modal==='details','병원 카드 → 상세'],
  ['.zh2-care .zh2-more',s=>s.picker===true,'진료과목 전체 보기'],
  ...[['내과','내과'],['외과','외과'],['치과·구강','치과'],['안과','안과'],['피부·귀','피부과']].map(([v,l])=>['.zh2-care-grid button[data-value="'+v+'"]',s=>s.page==='search'&&s.specialty===v,'진료과목 '+l]),
  ['.zh2-duo-item.is-symptom',s=>s.page==='symptoms','증상으로 병원 찾기'],
  ['.zh2-duo-item.is-emergency',s=>s.page==='emergency','응급 진료'],
  ['.zh2-row[data-action="home-nearby"]',s=>s.page==='search'&&s.nearby.calls===1,'내 주변 병원 찾기'],
  ['.zh2-row[data-action="around-clock-shortcut"]',s=>s.page==='search'&&s.filters.join()==='24시','24시간 진료 병원'],
  ['.zh2-row[data-action="cat-friendly-shortcut"]',s=>s.page==='search'&&s.filters.join()==='고양이 친화','고양이 친화 인증 병원'],
  ['.zh2-row[data-value="특수동물"]',s=>s.page==='search'&&s.specialty==='특수동물','특수동물 진료 병원'],
  ['.zh2-row[data-nav="reservation-directory"]',s=>s.page==='reservation-directory','예약 접수 방법'],
  ['.zh2-pass',s=>s.page==='pass','PASS 배너']
 ];
 for(const [sel,ok,label] of cases){
  await fresh();await click(sel);
  if(label==='내 주변 병원 찾기')await page.waitForFunction(()=>!state.nearbyBusy,null,{timeout:15000}).catch(()=>{});
  const s=await st();
  assert.ok(ok(s),label+' 이동 실패 '+JSON.stringify(s));
  nav.push(label+'→'+s.page+(s.filters.length?'('+s.filters.join(',')+')':'')+(s.specialty?'('+s.specialty+')':'')+(s.zpView&&s.page==='pass'?'('+s.zpView+')':'')+(label==='내 주변 병원 찾기'?'(내 주변 검색 실행)':''));
 }
 // 홈에서 뺀 '야간 수의사 상주 입원실': 기존 바로가기 처리와 필터는 그대로 동작
 await fresh();
 assert.equal(await page.locator('.zh2-home [data-action="night-vet-ward-shortcut"]').count(),0,'홈에 야간 입원실 항목 없음');
 await page.evaluate(()=>{const b=document.createElement('button');b.dataset.action='night-vet-ward-shortcut';b.id='__nv';document.querySelector('.zh2-home').append(b)});
 await click('#__nv');
 { const s=await st(); assert.ok(s.page==='search'&&s.filters.join()==='입원 가능,야간 수의사 상주'&&s.count>0,'야간 입원실 필터 유지 '+JSON.stringify(s)); nav.push('야간 수의사 상주 필터 유지→search('+s.filters.join(',')+', '+s.count+'곳)'); }
 // 고양이 친화 인증 목록: ISFM 등급 표시
 await fresh();await click('.zh2-row[data-action="cat-friendly-shortcut"]');
 { const tags=await page.locator('.zeno-search-tag').allTextContents(); assert.ok(tags.some(t=>/^ISFM Gold · /.test(t)),'목록 ISFM 등급 표시 '+JSON.stringify(tags)); nav.push('고양이 친화 인증 목록 등급: '+[...new Set(tags.filter(t=>/ISFM/.test(t)))].join(' / ')); }
 // 즐겨찾기
 await fresh();
 const id=await page.locator('.zh2-fav').first().getAttribute('data-id');
 await click('.zh2-fav');
 let s=await st();assert.ok(s.page==='home'&&s.favs.includes(id)&&!s.modal,'즐겨찾기 저장');
 assert.equal(await page.locator('.zh2-fav[data-id="'+id+'"]').getAttribute('aria-pressed'),'true','즐겨찾기 표시');
 await click('.zh2-fav[data-id="'+id+'"]');s=await st();assert.ok(!s.favs.includes(id),'즐겨찾기 해제');
 nav.push('즐겨찾기 저장·해제');
 // 지역 선택
 await fresh();await click('.zh2-region');await click('.zeno-v10-area-menu button[data-value="청주 서원구"]');
 assert.equal(await page.evaluate(()=>state.homeArea),'청주 서원구','지역 선택');
 assert.ok((await page.locator('.zh2-region').textContent()).includes('서원구'),'지역 표시');
 await page.evaluate(()=>{state.homeArea='청주 전체'});nav.push('지역 선택');
 // 검색
 await fresh();await page.fill('#home-hospital-search','내과');await page.press('#home-hospital-search','Enter');await page.waitForTimeout(150);
 s=await st();assert.equal(s.page,'search','검색 이동');nav.push('검색→'+s.page);
 // 하단 탭
 for(const [n,expect] of [['search','search'],['vetqa','vetqa'],['pets','pets'],['more','more'],['home','home']]){
  const b=page.locator('.mobilebar button[data-nav="'+n+'"]');
  if(await b.count()){await b.first().click();await page.waitForTimeout(120);assert.equal(await page.evaluate(()=>state.page),expect,'하단 탭 '+n);nav.push('탭 '+n);}
 }
 report.push('연결: '+nav.join(', '));
 await context.close();
}

// '내 주변 병원 찾기': 위치 허용(청주시청 좌표 고정) 상태에서 실제 결과 목록까지 확인.
// 병원 좌표는 실제 worker.js의 /api/public/hospital-coordinates 처리를 가짜 D1·가짜 네이버 지오코딩으로 실행해 받는다(운영 DB·네트워크 미사용).
// 가짜 지오코딩은 주소의 구(區)별 대표 좌표에 병원마다 다른 작은 차이를 더해, 5km 안팎 병원이 섞이도록 한다.
const CHEONGJU={latitude:36.6424,longitude:127.4890,accuracy:20};
{
 const {default:worker}=await import(new URL('../worker.js',import.meta.url).href);
 const geoCache=new Map();
 const db={prepare(sql){let args=[];const st={bind(...v){args=v;return st},async run(){if(/^INSERT INTO hospital_geo_cache/.test(sql)){const [id,address,lat,lon,updatedAt]=args;geoCache.set(id,{hospital_id:id,address,lat,lon,updated_at:updatedAt})}return {success:true}},async all(){return {results:/FROM hospital_geo_cache/.test(sql)?[...geoCache.values()]:[]}},async first(){return null}};return st},async batch(list){for(const x of list)await x.run();return []}};
 const centers={'상당구':[36.6350,127.5100],'서원구':[36.6280,127.4700],'흥덕구':[36.6400,127.4300],'청원구':[36.6700,127.4900]};
 const realFetch=globalThis.fetch;
 globalThis.fetch=async(input,init)=>{
  const u=new URL(typeof input==='string'?input:input.url);
  if(u.hostname!=='maps.apigw.ntruss.com')return realFetch(input,init);
  const q=u.searchParams.get('query')||'';const gu=Object.keys(centers).find(k=>q.includes(k));const [la,lo]=gu?centers[gu]:[36.75,127.60];
  let h=0;for(const ch of q)h=(h*31+ch.codePointAt(0))>>>0;
  return new Response(JSON.stringify({status:'OK',addresses:[{y:String(la+((h%200)-100)/10000),x:String(lo+(((h>>>8)%200)-100)/10000)}]}),{headers:{'content-type':'application/json'}});
 };
 const env={DB:db,NAVER_MAPS_CLIENT_ID:'test-id',NAVER_MAPS_CLIENT_SECRET:'test-secret'};
 let geoCalls=0;
 const api=async pn=>{if(pn==='/api/public/hospital-coordinates'){geoCalls++;return worker.fetch(new Request('https://zeno.test'+pn),env)}return null};
 for(const [width,scheme] of [[390,'light'],[390,'dark']]){
  const {context,page,errors}=await openHome({width,scheme,origin:'http://localhost',geo:CHEONGJU,api});
  assert.equal(await page.evaluate(()=>window.isSecureContext),true,'위치 검사는 보안 연결에서');
  const row=page.locator('.zh2-row[data-action="home-nearby"]');
  await row.evaluate(x=>x.scrollIntoView({block:'center',behavior:'instant'}));await row.click();
  await page.waitForFunction(()=>state.nearbyBusy===false&&state.page==='search'&&(state.nearbyPosition||state.nearbyError),null,{timeout:30000});
  await page.waitForTimeout(300);
  const r=await page.evaluate(()=>{
   const cards=[...document.querySelectorAll('main [data-action="details"]')].filter(b=>b.getBoundingClientRect().height>0);
   const km=t=>{const m=t.match(/(\d+(?:\.\d+)?)\s*(km|m)\b/);return m?(m[2]==='km'?+m[1]:+m[1]/1000):null};
   const dist=cards.map(b=>{const c=b.closest('article,.zeno-search-card,li,div')||b;return km(c.textContent)});
   return {page:state.page,filters:zenoActiveFilters(),err:state.nearbyError,pos:state.nearbyPosition,coords:Object.keys(state.nearbyCoordinates||{}).length,count:cards.length,dist,names:cards.slice(0,3).map(b=>(b.closest('article,.zeno-search-card,li,div')||b).textContent.trim().replace(/\s+/g,' ').slice(0,40))};
  });
  assert.equal(errors.length,0,'내 주변 스크립트 오류 '+errors.join('|'));
  assert.equal(r.err,'','내 주변 오류 '+r.err);
  assert.deepEqual(r.pos,{lat:CHEONGJU.latitude,lon:CHEONGJU.longitude},'청주 좌표 고정');
  assert.ok(r.filters.includes('내 주변'),'내 주변 필터 적용 '+JSON.stringify(r.filters));
  assert.ok(r.coords>=60,'서버 좌표 수신 '+r.coords);
  assert.ok(r.count>0,'내 주변 결과 목록 표시 '+JSON.stringify(r));
  const d=r.dist.filter(x=>x!==null);
  assert.ok(d.length===r.count,'결과마다 거리 표시 '+JSON.stringify(r.dist));
  assert.ok(d.every(x=>x<=5),'5km 이내만 '+JSON.stringify(d));
  assert.ok(d.every((x,i)=>i===0||x>=d[i-1]),'가까운 순 정렬 '+JSON.stringify(d));
  await page.screenshot({path:path.join(shots,'home-nearby-'+width+'-'+scheme+'.png')});
  report.push('내 주변 '+width+'px '+scheme+': 위치 허용(청주시청 36.6424, 127.4890) → 결과 '+r.count+'곳 표시, 거리 '+d[0]+'~'+d[d.length-1]+'km 가까운 순 (좌표 '+r.coords+'곳, 좌표 API 호출 '+geoCalls+'회) 예: '+r.names[0]);
  await context.close();
 }
 globalThis.fetch=realFetch;
}

// PASS 배너 이용료: 서버 PASS 정책 값과 일치 (worker.js의 zpMembershipView·ZP_PRICE_KRW를 그대로 실행해 /api/pass 응답을 만듦)
{
 const src=fs.readFileSync(path.join(root,'worker.js'),'utf8');
 const price=src.match(/const ZP_PRICE_KRW=(\d+);/);
 const fnStart=src.indexOf('function zpMembershipView(row){'),fnEnd=src.indexOf('async function zpMembership(',fnStart);
 assert.ok(price&&fnStart>0&&fnEnd>fnStart,'worker.js PASS 정책 위치');
 const view=new Function(price[0]+'\n'+src.slice(fnStart,fnEnd)+'\nreturn zpMembershipView;')();
 const serverPass=view(null);
 const label=p=>'ZENO PASS · 월 '+Number(p.priceKrw).toLocaleString('ko-KR')+'원'+(p.billing==='pilot-free'?' · 시범 운영 중':'');
 let served=serverPass;
 const api=async pn=>pn==='/api/pass'?new Response(JSON.stringify({pass:served}),{headers:{'content-type':'application/json'}}):null;
 const {context,page}=await openHome({width:390,scheme:'light',api});
 const banner=()=>page.evaluate(()=>document.querySelector('.zh2-pass-copy small').textContent);
 const before=await banner();
 assert.equal(before,label(serverPass),'불러오기 전 기본값 = 서버 기본 정책');
 await page.evaluate(async()=>{state.ownerToken='test-token';zpState().passLoaded=false;await zpLoadPass(false);state.page='home';render()});
 const loaded=await banner();
 assert.equal(loaded,label(serverPass),'서버 /api/pass 값 표시');
 served={...serverPass,priceKrw:2500,billing:'monthly'};
 await page.evaluate(async()=>{zpState().passLoaded=false;await zpLoadPass(false);render()});
 const paid=await banner();
 assert.equal(paid,'ZENO PASS · 월 2,500원','유료 전환 시 시범 운영 표시 없음');
 await page.evaluate(()=>{state.zp.pass=null;render()});
 assert.equal(await banner(),label({priceKrw:1800,billing:'pilot-free'}),'값이 없으면 기본값');
 await page.click('.zh2-pass');await page.waitForTimeout(150);
 assert.equal(await page.evaluate(()=>state.page),'pass','배너 → PASS 화면');
 report.push('PASS 이용료: 서버 정책(priceKrw '+serverPass.priceKrw+', billing '+serverPass.billing+') → "'+loaded+'" / 불러오기 전 "'+before+'" / 유료 전환 가정(2500, monthly) → "'+paid+'"');
 await context.close();
}
await browser.close();
console.log('PASS owner home\n- '+report.join('\n- '));
