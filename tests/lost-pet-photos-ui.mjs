// '잃어버린 아이 찾기' 보호 동물 사진 영역 화면 검증 (가짜 API 응답, 외부 접속 없음)
// 실행: node tests/lost-pet-photos-ui.mjs  (playwright 필요, PLAYWRIGHT_REQUIRE_FROM으로 위치 지정 가능)
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
let chromium;
try{({chromium}=await import('playwright'));}
catch{({chromium}=createRequire(process.env.PLAYWRIGHT_REQUIRE_FROM||import.meta.url)('playwright'));}
const html=fs.readFileSync(fileURLToPath(new URL('../owner.html',import.meta.url)),'utf8');
// 테스트용 그림: 저장소에 있는 사료 사진을 동물 사진 자리에 사용 (실제 동물 사진 아님)
const img=fs.readFileSync(fileURLToPath(new URL('../images/feeds/acana-cat-bountiful-catch.webp',import.meta.url)));
const shots=process.env.SCREENSHOT_DIR||'screenshots';fs.mkdirSync(shots,{recursive:true});
const items=Array.from({length:8},(_,i)=>({id:'4434000'+i,photo:i===3||i===1?'/api/public/lost-pets/photo?u=broken':'/api/public/lost-pets/photo?u=ok'+i,photos:i===1?['/api/public/lost-pets/photo?u=broken','/api/public/lost-pets/photo?u=broken2','/api/public/lost-pets/photo?u=ok1']:undefined,species:i%2?'고양이':'개',kind:i%2?'코리안 숏헤어':'믹스견',sex:i%2?'암컷':'수컷',age:'2024(년생)',foundAt:'2026.11.'+(29-i),place:'청주시 흥덕구 복대동',noticeEnd:'2026.12.10',care:'청주시반려동물보호센터'}));
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH||undefined});
for(const scenario of ['ok','off','error','empty']){
 const context=await browser.newContext({viewport:{width:360,height:780},deviceScaleFactor:2,isMobile:true,hasTouch:true});
 await context.route(/^https:\/\//,r=>r.fulfill({status:200,contentType:'text/html',body:''}));
 await context.route('http://zeno.test/**',route=>{
  const u=new URL(route.request().url());
  if(u.pathname==='/owner')return route.fulfill({status:200,contentType:'text/html; charset=utf-8',body:html});
  if(u.pathname==='/api/public/lost-pets'){
   const body=scenario==='ok'?{ok:true,items}:scenario==='empty'?{ok:true,items:[]}:scenario==='off'?{ok:false,reason:'not-configured',items:[]}:{ok:false,reason:'upstream',items:[]};
   return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(body)});
  }
  if(u.pathname==='/api/public/lost-pets/photo')return /^broken/.test(u.searchParams.get('u'))?route.fulfill({status:404,body:''}):route.fulfill({status:200,contentType:'image/webp',body:img});
  return route.fulfill({status:503,contentType:'application/json',body:'{}'});
 });
 const page=await context.newPage();const errors=[];page.on('pageerror',e=>errors.push(String(e)));
 await page.goto('http://zeno.test/owner',{waitUntil:'domcontentloaded'});
 await page.waitForFunction(()=>typeof navTo==='function');
 await page.evaluate(()=>navTo('more'));
 await page.click('[data-action="lost-pet-open"]');
 await page.waitForFunction(()=>!['idle','loading'].includes(zenoLostPets.status));
 const step1=page.locator('.zl-animals');
 if(scenario==='ok'){
  await page.waitForSelector('.zeno-lost-pet');
  assert.equal(await page.locator('.zeno-lost-pet').count(),8,'한 줄에 모두');
  const strip=await page.$eval('.zeno-lost-pets',el=>({sw:el.scrollWidth,cw:el.clientWidth,h:el.getBoundingClientRect().height,tops:new Set([...el.children].map(c=>Math.round(c.getBoundingClientRect().top))).size}));
  assert.ok(strip.sw>strip.cw,'옆으로 넘겨 보기');assert.equal(strip.tops,1,'한 줄');assert.ok(strip.h<240,'높이 '+strip.h);
  // 다음 동물이 살짝 보여 옆으로 넘길 수 있음을 알림, 사진 104~116px 정사각형
  const peek=await page.$eval('.zeno-lost-pets',el=>{const r=el.getBoundingClientRect(),n=el.children[1].getBoundingClientRect(),im=el.querySelector('img').getBoundingClientRect();return {peek:n.left<r.right,w:im.width,h:im.height}});
  assert.ok(peek.peek,'다음 카드 보임');assert.ok(peek.w>=104&&peek.w<=116&&peek.w===peek.h,'사진 '+peek.w);
  assert.match(await step1.innerText(),/최근 발견 순 · 총 8마리/);
  await page.screenshot({path:`${shots}/lost-photos-360.png`});
  assert.equal(await page.locator('.zeno-lost-count').innerText(),'1 / 8');
  // 2번째: 앞 주소 두 개가 실패해도 다음 주소로 사진이 나옴
  await page.waitForFunction(()=>{const i=document.querySelectorAll('.zeno-lost-pet')[1].querySelector('img');return i&&i.complete&&i.naturalWidth>0&&i.src.endsWith('ok1')});
  await page.$eval('.zeno-lost-pets',el=>el.scrollTo({left:el.children[3].offsetLeft-el.children[0].offsetLeft}));
  await page.waitForFunction(()=>document.querySelector('.zeno-lost-count b').textContent==='4');
  // 화면에 들어온 뒤 불러오는 사진: 깨진 사진은 '사진 없음'으로 바뀜
  await page.waitForFunction(()=>document.querySelectorAll('.zeno-lost-pet .zeno-lost-pet-nophoto').length===1,null,{timeout:10000});
  await page.screenshot({path:`${shots}/lost-photos-360-scrolled.png`,clip:{x:0,y:0,width:360,height:780}});
 }
 if(scenario==='off'){assert.equal(await step1.locator('.zeno-lost-pets').count(),0,'키가 없으면 목록 없음');assert.match(await step1.innerText(),/전체 보기에서 확인/);}
 if(scenario==='error')assert.match(await step1.innerText(),/사진을 불러오지 못했어요/);
 if(scenario==='empty')assert.match(await step1.innerText(),/보호 동물이 없어요/);
 // 공통: 기존 연결 3개(전체 보기·전화·분실 신고) 유지, 가로 넘침 없음
 assert.equal(await page.locator('.zeno-lost-page a.zl-all').count(),1);assert.equal(await page.locator('.zeno-lost-page a.zl-row').count(),2);
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,'가로 넘침');
 assert.deepEqual(errors,[]);
 console.log('ok',scenario);
 await context.close();
}
await browser.close();
