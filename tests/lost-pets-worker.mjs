// '잃어버린 아이 찾기' 보호 동물 사진 API 검증 (가짜 공공데이터 응답 사용, 네트워크·운영 DB 미사용)
// 실행: node tests/lost-pets-worker.mjs
import assert from 'node:assert/strict';
const {default: worker} = await import('../worker.js');
const KEY='test-key+/=';
const calls=[];
const sample=[
 {desertionNo:'443400202600001',popfile1:'http://openapi.animal.go.kr/openapi/service/rest/fileDownloadSrvc/files/shelter/2026/11/a.jpg',upKindNm:'개',kindNm:'믹스견',sexCd:'M',age:'2024(년생)',colorCd:'흰색',happenDt:'20261128',happenPlace:'청주시 흥덕구 복대동',noticeEdt:'20261210',processState:'보호중',careNm:'청주시반려동물보호센터',careAddr:'충청북도 청주시 ...',orgNm:'충청북도 청주시'},
 {desertionNo:'443400202600002',popfile1:'https://evil.example.com/x.jpg',upKindNm:'고양이',kindNm:'코리안 숏헤어',sexCd:'F',happenDt:'20261130',happenPlace:'청주시 상당구',processState:'공고중',careNm:'청주시반려동물보호센터',orgNm:'충청북도 청주시'},
 {desertionNo:'443400202600003',upKindNm:'개',kindNm:'진도견',sexCd:'Q',happenDt:'20261129',processState:'종료(입양)',orgNm:'충청북도 청주시'},
 {desertionNo:'443400202600004',upKindNm:'개',kindNm:'푸들',happenDt:'20261127',processState:'보호중',careNm:'충주시보호소',careAddr:'충청북도 충주시',orgNm:'충청북도 충주시'}
];
let mode='ok';
globalThis.fetch=async(input)=>{
 const u=new URL(String(input));calls.push(u);
 if(u.hostname==='apis.data.go.kr'){
  if(u.pathname.endsWith('/sido_v2'))return Response.json({response:{header:{resultCode:'00'},body:{items:{item:[{orgCd:'6110000',orgdownNm:'서울특별시'},{orgCd:'6430000',orgdownNm:'충청북도'}]}}}});
  if(mode==='err')return new Response('<OpenAPI_ServiceResponse><cmmMsgHeader><returnReasonCode>30</returnReasonCode></cmmMsgHeader></OpenAPI_ServiceResponse>',{status:200,headers:{'content-type':'text/xml'}});
  if(mode==='code')return Response.json({response:{header:{resultCode:'22',resultMsg:'LIMIT'}}});
  return Response.json({response:{header:{resultCode:'00'},body:{items:{item:sample},totalCount:4}}});
 }
 if(u.hostname==='openapi.animal.go.kr'){
  if(u.pathname.endsWith('octet.jpeg'))return new Response(new Uint8Array([1,2,3]),{headers:{'content-type':'application/octet-stream'}});
  if(u.pathname.endsWith('httpfail.jpeg'))return u.protocol==='https:'?new Response(new Uint8Array([4]),{headers:{'content-type':'image/jpg'}}):new Response('blocked',{status:403});
  if(u.pathname.endsWith('page.jpeg'))return new Response('<html>',{headers:{'content-type':'text/html'}});
  return new Response(new Uint8Array([1,2,3]),{headers:{'content-type':'image/jpeg'}});
 }
 throw Error('unexpected fetch '+u);
};
const get=(path,env)=>worker.fetch(new Request('https://zeno.test'+path),env);
// 1) 키 없음 → 조용히 꺼짐
let r=await (await get('/api/public/lost-pets',{})).json();
assert.deepEqual(r,{ok:false,reason:'not-configured',items:[]});
assert.equal(calls.length,0,'키가 없으면 외부 호출 없음');
// 2) 정상 → 청주·보호/공고 중만, 최근 발견 순, 허용 호스트 사진만 중계 주소로
r=await (await get('/api/public/lost-pets',{ANIMAL_API_KEY:KEY})).json();
assert.equal(r.ok,true);
assert.deepEqual(r.items.map(x=>x.id),['443400202600002','443400202600001'],'청주 + 보호/공고 중, 최신 발견 순');
const dog=r.items[1];
assert.equal(dog.photo,'https://www.animal.go.kr/files/shelter/2026/11/a.jpg','기기에서 https로 직접');
assert.deepEqual(dog.photos,['https://www.animal.go.kr/files/shelter/2026/11/a.jpg','https://openapi.animal.go.kr/openapi/service/rest/fileDownloadSrvc/files/shelter/2026/11/a.jpg','/api/public/lost-pets/photo?u='+encodeURIComponent(sample[0].popfile1)],'대체 순서');
assert.equal(dog.sex,'수컷');assert.equal(dog.foundAt,'2026.11.28');assert.equal(dog.species,'개');assert.equal(dog.kind,'믹스견');
assert.equal(r.items[0].photo,'','허용되지 않은 사진 호스트는 버림');
const up=calls.find(u=>u.pathname.endsWith('/abandonmentPublic_v2'));
assert.equal(up.pathname,'/1543061/abandonmentPublicService_v2/abandonmentPublic_v2');
assert.equal(up.searchParams.get('serviceKey'),KEY,'인증키 원문 전달(이중 인코딩 없음)');
assert.equal(up.searchParams.get('upr_cd'),'6430000','충청북도 시도 코드(시도 조회로 확인)');assert.equal(up.searchParams.get('_type'),'json');
assert.ok(!JSON.stringify(r).includes(KEY),'응답에 키가 섞이지 않음');
// 3) 공공데이터 오류(XML·결과코드) → upstream, 키 노출 없음
// 같은 서버 인스턴스는 정상 결과를 10분간 기억하므로, 새 인스턴스로 확인
let n=0;
for(mode of ['err','code']){
 const {default: fresh}=await import('../worker.js?fresh='+(++n));
 const res=await fresh.fetch(new Request('https://zeno.test/api/public/lost-pets'),{ANIMAL_API_KEY:KEY});const b=await res.json();
 assert.deepEqual(b,{ok:false,reason:'upstream',items:[]},mode);
}
// 정상 결과 기억: 다시 불러도 외부 호출 늘지 않음
{const before=calls.length;await get('/api/public/lost-pets',{ANIMAL_API_KEY:KEY});assert.equal(calls.length,before,'10분 메모 사용');}
// 4) 사진 중계: 허용 호스트만
let p=await get(dog.photos[2],{});
assert.equal(p.status,200);assert.equal(p.headers.get('content-type'),'image/jpeg');
// 형식이 octet-stream이어도 확장자로 판정, http 거절 시 https 재시도, 이미지가 아닌 응답은 거절
const ph=n=>get('/api/public/lost-pets/photo?u='+encodeURIComponent('http://openapi.animal.go.kr/files/shelter/'+n),{});
p=await ph('octet.jpeg');assert.equal(p.status,200);assert.equal(p.headers.get('content-type'),'image/jpeg');
p=await ph('httpfail.jpeg');assert.equal(p.status,200);assert.equal(p.headers.get('content-type'),'image/jpeg');
p=await ph('page.jpeg');assert.equal(p.status,404);
assert.ok(calls.some(u=>u.hostname==='openapi.animal.go.kr'&&u.protocol==='https:'),'https 재시도');
p=await get('/api/public/lost-pets/photo?u='+encodeURIComponent('https://evil.example.com/x.jpg'),{});
assert.equal(p.status,404);
p=await get('/api/public/lost-pets/photo?u='+encodeURIComponent('http://169.254.169.254/'),{});
assert.equal(p.status,404);
console.log('ok lost-pets worker');
