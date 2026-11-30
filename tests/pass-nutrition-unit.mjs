// ZENO PASS 맞춤 영양 관리: 급여량·비용 계산, 일반 사료 필터, 반려동물 전환 테스트 (브라우저 없이 실행)
// owner.html의 PASS 모듈과 worker.js의 사료 목록을 그대로 읽어 계산합니다. 실행: node tests/pass-nutrition-unit.mjs
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const owner = fs.readFileSync(path.join(ROOT, 'owner.html'), 'utf8');
const worker = fs.readFileSync(path.join(ROOT, 'worker.js'), 'utf8');
const moduleSrc = owner.match(/<script id="zeno-pass-module">([\s\S]*?)<\/script>/)[1];
const catStart = worker.indexOf('const ZP_FEED_SOURCE_CHECKED');
const catEnd = worker.indexOf("const ZP_FEED_BY_ID=new Map(ZP_FEED_CATALOG.map(p=>[p.id,p]));");
if (catStart < 0 || catEnd < 0) throw new Error('worker.js에서 사료 목록을 찾지 못했습니다.');
const catalogSrc = worker.slice(catStart, catEnd);

const listeners = {};
const ctx = {
  state: {ownerToken: 'test', page: 'pass', pets: []},
  APP_MODE: 'owner', ZENO_TAB_ICONS: {}, HOSPITALS: [{id: 'soo', name: '수동물병원'}],
  e: s => String(s ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c])),
  hospitalById: id => ({soo: {id: 'soo', name: '수동물병원', phone: '043-000-0000'}}[id]),
  topbar: t => '<h1>' + t + '</h1>', today: () => '2026-11-27', toast: () => {}, render: () => {}, navTo: () => {},
  api: async () => ({}), confirm: () => true, window: {scrollTo() {}},
  document: {addEventListener: (t, f) => { listeners[t] = f; }},
  console,
};
vm.createContext(ctx);
vm.runInContext(catalogSrc + ';globalThis.CATALOG=ZP_FEED_CATALOG.map(p=>({...p,checked:p.checked||ZP_FEED_SOURCE_CHECKED,source:p.source||"제조사 공식 제품 페이지"}));', ctx);
vm.runInContext(moduleSrc + ';globalThis.T={zpFeedFor,zpNuCost,zpNu,zpState,zpPetStage,zpParseYears,zpParseKg,ZP_VIEWS,ZP_NU_FEATURES};', ctx);
const rawCtx = {}; vm.createContext(rawCtx);
vm.runInContext(catalogSrc.replace(/ZP_FEED_CATALOG\.push\([\s\S]*$/, '') + ';globalThis.RAW=[...ZP_FEED_GENERAL,...ZP_FEED_GENERAL_2];', rawCtx);
ctx.RAW = rawCtx.RAW;
const {T, CATALOG} = ctx;
const byId = id => { const p = CATALOG.find(x => x.id === id); if (!p) throw new Error('제품 없음: ' + id); return p; };

const results = [];
async function check(no, title, fn) {
  try { await fn(); results.push(true); console.log(`PASS  ${no}. ${title}`); }
  catch (err) { results.push(false); console.log(`FAIL  ${no}. ${title}\n      → ${err.message}`); }
}
function eq(a, b, msg) { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${msg}: ${JSON.stringify(a)} ≠ ${JSON.stringify(b)}`); }
const prof = o => ({neutered: 'unknown', bodyCondition: 'unknown', activity: 'unknown', conditions: [], allergies: [], budgetMonthly: null, ...o});

await check('U1', '급여량: 같은 체중 행, 가까운 두 행 사이 계산, 범위 밖은 확인 불가', () => {
  eq(T.zpFeedFor(byId('hills-cat-adult-chicken'), 3.6, prof({}), 'adult').g, 65, '힐스 어덜트 3.6kg');
  eq(T.zpFeedFor(byId('hills-cat-adult-chicken'), 3, prof({}), 'adult').g, 52, '힐스 어덜트 3kg 보간');
  eq(T.zpFeedFor(byId('rc-dog-x-small-adult'), 1.2, prof({}), 'adult').g, 31, '엑스스몰 1.2kg 정상활동 보간');
  eq(T.zpFeedFor(byId('hills-dog-adult-large'), 25, prof({}), 'adult').g, 343, '대형견은 체중 20% 이내 행 사이 계산');
  eq(T.zpFeedFor(byId('hills-dog-adult11-small-mini'), 7.9, prof({}), 'senior').g, null, '행 간격이 넓으면 계산하지 않음');
  eq(T.zpFeedFor(byId('rc-dog-mini-adult-pouch'), 4, prof({}), 'adult').g, 340, '파우치 4개 × 85g');
  eq(T.zpFeedFor(byId('rc-cat-indoor-27'), 4, prof({bodyCondition: 'over'}), 'adult').g, 44, '인도어 과체중 열');
  eq(T.zpFeedFor(byId('acana-cat-indoor-entree'), 4, prof({}), 'adult').text, '제조사 페이지의 급여량 계산기에서 확인해 주세요', '고정 급여표 없는 제품');
  eq(T.zpFeedFor(byId('orijen-dog-puppy'), 5, prof({}), 'young').g, null, '자견 표는 예상 성견 체중 필요');
});
await check('U2', '급여량: 활동량·체형·중성화에 맞는 급여표 열 선택', () => {
  eq(T.zpFeedFor(byId('rc-dog-mini-coat-care'), 3, prof({activity: 'high'}), 'adult').g, 73, '코트케어 고활동');
  eq(T.zpFeedFor(byId('rc-dog-mini-coat-care'), 3, prof({activity: 'low'}), 'adult').g, 56, '코트케어 저활동');
  eq(T.zpFeedFor(byId('rc-dog-mini-coat-care'), 3, prof({}), 'adult').g, 65, '코트케어 기본(보통)');
  const cat = T.zpFeedFor(byId('orijen-cat-original'), 4.2, prof({neutered: 'yes'}), 'adult');
  if (!cat.text.includes('4~5kg') || !cat.text.includes('중성화 고양이') || !cat.text.includes('43~52g') || cat.g !== null) throw new Error('오리젠 캣 중성화 범위: ' + cat.text);
  const dog = T.zpFeedFor(byId('orijen-dog-original'), 7, prof({activity: 'low'}), 'adult');
  if (!dog.text.includes('덜 활발한 성견') || !dog.text.includes('60~120g')) throw new Error('오리젠 독 저활동: ' + dog.text);
  const trim = T.zpFeedFor(byId('orijen-cat-fit-trim'), 5.5, prof({bodyCondition: 'over'}), 'adult');
  if (!trim.text.includes('체중 감량') || !trim.text.includes('50~63g')) throw new Error('피트앤트림 과체중: ' + trim.text);
});
await check('U3', '비용: 하루·30일·소진 기간, 직접 입력 급여량 우선, 가격 없으면 계산 안 함', () => {
  const n = T.zpNu();
  n.prices = {'hills-cat-adult-chicken': {price: 48000, packageG: 4000}};
  n.daily = {};
  const p = byId('hills-cat-adult-chicken'), feed = T.zpFeedFor(p, 3.6, prof({}), 'adult');
  const c = T.zpNuCost(p, 'cat1', feed);
  eq([Math.round(c.day), Math.round(c.month), Math.floor(c.days)], [780, 23400, 61], '급여표 65g 기준');
  n.daily = {cat1: {'hills-cat-adult-chicken': 55.5}};
  const c2 = T.zpNuCost(p, 'cat1', feed);
  eq([Math.round(c2.day), Math.round(c2.month), Math.floor(c2.days), c2.own], [666, 19980, 72, 55.5], '직접 입력 55.5g 기준');
  eq(T.zpNuCost(byId('rc-cat-indoor-27'), 'cat1', null).ok, false, '가격 없는 제품');
});
function renderFor(pet, profile, opts = {}) {
  const n = T.zpNu();
  Object.assign(n, {loaded: true, error: '', pets: [pet], profiles: {[pet.id]: profile}, prices: {}, daily: {}, catalog: CATALOG, conditions: [], brands: [{brand: '로얄캐닌', status: 'ready'}, {brand: '퓨리나 프로플랜', status: 'ready'}, {brand: '뉴트로', status: 'unverified'}], stock: [], petId: pet.id, tab: 'general', age: 'auto', form: '건식', formTouched: 'form' in opts, feat: [], editing: false, priceFor: null, open: null, brand: 'all', query: '', searching: false, filterPanel: '', sort: 'brand', profileExpanded: false}, opts);
  T.zpState().view = 'nutrition'; T.zpState().pass = {active: true}; T.zpState().passLoaded = true;
  return T.ZP_VIEWS.nutrition.render();
}
const ids = html => [...html.matchAll(/data-zp="nu-open" data-id="([^"]+)"/g)].map(m => m[1]);
await check('U4', '일반 사료 필터: 종·나이·형태·특성, 처방식 제외, 가나다순', () => {
  const cat5 = {id: 'cat1', name: '노아', species: '고양이', age: '5살', weight: '4kg'};
  const list = ids(renderFor(cat5, prof({})));
  const items = list.map(byId);
  if (!items.length || items.some(p => p.species !== '고양이' || p.kind !== '일반식' || !['adult', 'all'].includes(p.lifeStage))) throw new Error('성묘 필터 결과 이상: ' + list);
  const sorted = [...items].sort((a, b) => a.brand.localeCompare(b.brand, 'ko') || a.name.localeCompare(b.name, 'ko')).map(p => p.id);
  eq(list, sorted, '가나다순');
  const senior = ids(renderFor({...cat5, age: '10살'}, prof({}))).map(byId);
  if (!senior.some(p => p.id === 'rc-cat-indoor-7plus') || senior.some(p => p.lifeStage === 'adult')) throw new Error('노령묘 필터 이상');
  const wet = ids(renderFor(cat5, prof({}), {form: '습식'})).map(byId);
  if (!wet.length || wet.some(p => p.form !== '습식')) throw new Error('습식 필터 이상');
  const weight = ids(renderFor(cat5, prof({}), {feat: ['체중 관리']})).map(byId);
  if (!weight.length || weight.some(p => !p.features.includes('체중 관리'))) throw new Error('체중 관리 필터 이상');
  const html = renderFor(cat5, prof({}));
  if (html.includes('data-value="뉴트로"')) throw new Error('미등록 브랜드가 표시됨');
  if (/병원|제휴병원|수의사/.test(html.replace(/<p class="zp-disclaimer">[\s\S]*?<\/p>/, '').split('브랜드별 등록 현황')[0].split('일반 사료</h2>')[1] || '')) throw new Error('일반 사료 목록에 병원 관련 안내가 있음');
});
await check('U5', '처방식: 권고 없으면 숨김, 진단·권고 있으면 해당 질환 제품만', () => {
  const cat = {id: 'cat1', name: '노아', species: '고양이', age: '5살', weight: '4kg'};
  const none = renderFor(cat, prof({conditions: ['신장 질환'], vetRecommended: false}), {tab: 'rx'});
  if (ids(none).length) throw new Error('권고 없이 처방식이 보임');
  const rx = ids(renderFor(cat, prof({conditions: ['신장 질환'], vetRecommended: true}), {tab: 'rx'})).map(byId);
  if (!rx.length || rx.some(p => p.kind !== '처방식' || !p.conditions.includes('신장 질환'))) throw new Error('처방식 필터 이상');
  const general = ids(renderFor(cat, prof({conditions: ['신장 질환'], vetRecommended: true}))).map(byId);
  if (general.some(p => p.kind === '처방식')) throw new Error('일반 사료 탭에 처방식이 섞임');
});
await check('U6', '반려동물 전환: 아이를 바꾸면 종·정보가 바뀌고 열린 입력창이 닫힘', async () => {
  const n = T.zpNu();
  n.pets = [{id: 'cat1', name: '노아', species: '고양이', age: '5살', weight: '4kg'}, {id: 'dog1', name: '콩이', species: '강아지', age: '3살', weight: '3kg'}];
  n.profiles = {}; n.petId = 'cat1'; n.priceFor = 'x'; n.open = 'y';
  T.ZP_VIEWS.nutrition.change({dataset: {zpInput: 'nu-pet'}, value: 'dog1'});
  eq([n.petId, n.priceFor, n.open], ['dog1', null, null], '전환 후 상태');
  const html = T.ZP_VIEWS.nutrition.render();
  if (!html.includes('<option value="dog1" selected>콩이</option>') || !html.includes('콩이 · 3살 · 3kg')) throw new Error('전환한 아이 정보가 안 보임');
  if (!ids(html).length || ids(html).map(byId).some(p => p.species !== '강아지')) throw new Error('강아지로 바꿨는데 고양이 사료가 보임');
});
const GEN = CATALOG.filter(p => p.kind === '일반식');
const STAGES = ['young', 'adult', 'senior', 'all', 'unknown'];
await check('U7', '사료 목록 무결성: 중복 없음, 특성·연령 값, 공식 링크, 판매가 없음, 고단백 기준', () => {
  const ids = T => T.map(p => p.id);
  const raw = ctx.RAW;
  const dupId = ids(raw).filter((x, i, a) => a.indexOf(x) !== i);
  if (dupId.length) throw new Error('중복 id: ' + dupId);
  const keys = raw.map(p => [p.brand, p.name, p.species, p.form].join('|'));
  const dupKey = keys.filter((x, i, a) => a.indexOf(x) !== i);
  if (dupKey.length) throw new Error('중복 제품: ' + dupKey);
  const urls = raw.filter(p => !/^https:\/\/(www\.purinapetcare|www\.doowonpet)/.test(p.url)).map(p => p.url);
  const dupUrl = urls.filter((x, i, a) => a.indexOf(x) !== i);
  if (dupUrl.length) throw new Error('같은 공식 페이지가 두 번 등록됨: ' + dupUrl);
  const official = /^https:\/\/(www\.royalcanin\.com\/kr\/|www\.hillspet\.co\.kr\/|apac\.acana\.com\/ko-KR\/|apac\.orijenpetfoods\.com\/ko-KR\/|www\.doowonpet\.co\.kr\/orijen\/|healmedix\.com\/|www\.purinapetcare\.co\.kr\/|www\.mongekorea\.co\.kr\/monge(-cat)?\/\?idx=)/;
  for (const p of CATALOG) {
    if (!official.test(p.url)) throw new Error('공식 링크 아님: ' + p.id);
    if (p.price || p.priceKrw) throw new Error('판매가 포함: ' + p.id);
  }
  for (const p of GEN) {
    if (!STAGES.includes(p.lifeStage)) throw new Error('연령 값 이상: ' + p.id + ' ' + p.lifeStage);
    if (!['건식', '습식'].includes(p.form) || !['강아지', '고양이'].includes(p.species)) throw new Error('형태·종 이상: ' + p.id);
    if ((p.features || []).some(f => !T.ZP_NU_FEATURES.includes(f))) throw new Error('알 수 없는 특성: ' + p.id);
    if (p.species === '강아지' && p.features.includes('헤어볼')) throw new Error('강아지 헤어볼: ' + p.id);
    if (p.conditions.length) throw new Error('일반 사료에 질환 표기: ' + p.id);
    const a = p.analysis;
    if (!a || !['asFed', 'dryMatter'].includes(a.basis)) throw new Error('영양 기준 없음: ' + p.id);
    for (const k of ['protein', 'fat', 'fiber', 'ash', 'moisture']) if (a[k] !== null && !(typeof a[k] === 'number' && a[k] >= 0 && a[k] < 100)) throw new Error('영양값 이상: ' + p.id + ' ' + k);
    if (p.energy !== null && !(p.energy > 500 && p.energy < 6000)) throw new Error('열량 이상: ' + p.id);
    const hp = p.form === '건식' && a.basis === 'asFed' && typeof a.protein === 'number' && a.protein >= (p.species === '강아지' ? 30 : 36);
    if (hp !== p.features.includes('고단백')) throw new Error('고단백 기준 불일치: ' + p.id);
    if (p.brand === '퓨리나 프로플랜' && Object.values(a).some(v => typeof v === 'number')) throw new Error('확인 안 된 퓨리나 성분이 들어감: ' + p.id);
  }
  if (CATALOG.some(p => p.id === 'purina-cat-kitten' && p.lifeStage !== 'young')) throw new Error('키튼 연령 값이 필터와 맞지 않음');
});
const chips = html => [...html.matchAll(/data-zp="nu-feat" data-value="([^"]+)" aria-pressed="(true|false)">([^<]*)<\/button>/g)].map(m => ({f: m[1], on: m[2] === 'true', label: m[3]}));
const shown = html => chips(html).map(c => c.f);
const pressedAge = html => [...html.matchAll(/data-zp="nu-age" data-value="([^"]+)" aria-pressed="true"/g)].map(m => m[1]);
await check('U8', '특성 칩: 숫자 없음, 노령 제외, 결과 0개 특성 숨김, 보이는 특성은 결과 있음', () => {
  const pets = [{id: 'cat1', name: '노아', species: '고양이', age: '5살', weight: '4kg'}, {id: 'dog1', name: '콩이', species: '강아지', age: '5살', weight: '4kg'}];
  const FILTER = T.ZP_NU_FEATURES.filter(f => f !== '노령');
  let n = 0;
  for (const pet of pets) for (const age of ['auto', 'young', 'adult', 'senior', 'all']) for (const form of ['건식', '습식']) {
    const base = renderFor(pet, prof({}), {age, form});
    const cs = chips(base);
    if (cs.some(c => c.label !== c.f)) throw new Error('특성 칩에 숫자·추가 문구가 있음: ' + cs.map(c => c.label));
    if (shown(base).includes('노령')) throw new Error('특성 필터에 노령이 있음');
    if (/disabled/.test(base.split('data-zp="nu-feat"').slice(1).join(''))) throw new Error('비활성 특성 칩이 남아 있음');
    for (const f of FILTER) {
      const html = renderFor(pet, prof({}), {age, form, feat: [f]});
      const got = ids(html).length;
      if (shown(base).includes(f) !== got > 0) throw new Error(`${pet.species} ${age} ${form} ${f}: 표시 ${shown(base).includes(f)} / 결과 ${got}`);
      if (!html.includes('<span class="nu-count">' + form + ' ' + got + '개</span>')) throw new Error('목록 제목 개수 불일치 ' + f);
      if (!shown(html).includes(f)) throw new Error('선택한 특성이 숨겨짐 ' + f);
      for (const g of FILTER) {
        if (g === f) continue;
        const got2 = ids(renderFor(pet, prof({}), {age, form, feat: [f, g]})).length;
        if (shown(html).includes(g) !== got2 > 0) throw new Error(`${pet.species} ${age} ${form} ${f}+${g}: 표시 ${shown(html).includes(g)} / 결과 ${got2}`);
        n++;
      }
      const list = ids(html).map(byId);
      if (list.some(p => !p.features.includes(f) || p.kind !== '일반식' || p.species !== pet.species)) throw new Error('특성·종·처방식 필터 이상 ' + f);
      if (new Set(list.map(p => p.id)).size !== list.length) throw new Error('같은 제품이 두 번 보임');
    }
  }
  if (n < 1000) throw new Error('조합 수가 너무 적음 ' + n);
});
await check('U9', '연령 필터: 맞춤 탐색은 프로필 연령, 일반 사료는 전체, 직접 선택 및 반려동물 전환', async () => {
  const cat5 = {id: 'cat1', name: '노아', species: '고양이', age: '5살', weight: '4kg'};
  const personal = (pet, opts = {}) => renderFor(pet, prof({}), {tab: 'personal', age: 'auto', sort: 'match', ...opts});
  const h5 = personal(cat5);
  const ageButtons = html => [...html.matchAll(/data-zp="nu-age" data-value="([^"]+)" aria-pressed="(?:true|false)">([^<]*)</g)].map(m => m[1] + ':' + m[2]);
  eq(ageButtons(h5), ['auto:프로필 연령', 'all:전체', 'young:어린 시기', 'adult:성묘', 'senior:노령'], '맞춤 연령 버튼');
  for (const [age, stage] of [['5살','adult'], ['12살','senior'], ['4개월','young'], ['','all']]) {
    const html = personal({...cat5, age});
    eq(pressedAge(html), ['auto'], age + ' 프로필 연령 선택 상태');
    const expected = GEN.filter(p => p.species === '고양이' && p.form==='건식' && (stage === 'all' || [stage, 'all'].includes(p.lifeStage))).map(p=>p.id).sort();
    eq(ids(html).sort(), expected, age + ' 실제 연령별 전체 결과');
  }
  eq(pressedAge(personal(cat5, {age:'senior'})), ['senior'], '직접 선택 유지');
  const senior = personal({...cat5, age:'12살'});
  if (!shown(senior).includes('관절') || ids(senior).length < 10) throw new Error('노령묘 결과 부족');
  const kitten = ids(personal({...cat5, age:'4개월'}));
  if (!kitten.includes('purina-cat-kitten')) throw new Error('키튼 누락');
  const c5 = shown(h5);
  if (!['관절','고단백','체중 관리','헤어볼'].every(f=>c5.includes(f))) throw new Error('성묘 주요 특성 없음');
  const dog = {id:'dog1', name:'콩이', species:'강아지', age:'12살', weight:'8kg'};
  personal(cat5, {age:'young'});
  const n=T.zpNu(); n.pets=[cat5,dog];
  T.ZP_VIEWS.nutrition.change({dataset:{zpInput:'nu-pet'},value:'dog1'});
  const switched=T.ZP_VIEWS.nutrition.render();
  eq(pressedAge(switched), ['auto'], '아이 전환 시 프로필 연령');
  eq(ids(switched).sort(), GEN.filter(p=>p.species==='강아지'&&p.form==='건식'&&['senior','all'].includes(p.lifeStage)).map(p=>p.id).sort(), '전환 후 노령견 결과');
  await T.ZP_VIEWS.nutrition.click('nu-tab',{dataset:{value:'general'}});
  const general=T.ZP_VIEWS.nutrition.render();
  eq(ageButtons(general), ['all:전체','young:어린 시기','adult:성견','senior:노령'], '일반 연령 버튼');
  eq(pressedAge(general), ['all'], '일반 사료 기본 전체');
  eq(ids(general).sort(), GEN.filter(p=>p.species==='강아지'&&p.form==='건식').map(p=>p.id).sort(), '일반 사료 전체 결과');
  await T.ZP_VIEWS.nutrition.click('nu-age',{dataset:{value:'adult'}});
  eq(pressedAge(T.ZP_VIEWS.nutrition.render()), ['adult'], '일반 연령 직접 선택');
  eq(ids(T.ZP_VIEWS.nutrition.render()).sort(),GEN.filter(p=>p.species==='강아지'&&p.form==='건식'&&['adult','all'].includes(p.lifeStage)).map(p=>p.id).sort(),'일반 성견 실제 결과');
  await T.ZP_VIEWS.nutrition.click('nu-reset',{dataset:{}});
  eq(pressedAge(T.ZP_VIEWS.nutrition.render()), ['all'], '일반 초기화');
  await T.ZP_VIEWS.nutrition.click('nu-tab',{dataset:{value:'personal'}});
  eq(pressedAge(T.ZP_VIEWS.nutrition.render()), ['auto'], '맞춤 탭 복귀');
  if (!h5.includes('<option value="cat1" selected>노아</option>') || h5.includes('자동 탐색')) throw new Error('접힌 영양 프로필 표시 오류');
  await T.ZP_VIEWS.nutrition.click('nu-profile-toggle',{dataset:{}});
  const expanded=T.ZP_VIEWS.nutrition.render();
  if (!expanded.includes('영양 프로필 수정') || !expanded.includes('자동 탐색')) throw new Error('영양 프로필 상세 누락');
});
await check('U10', '알레르기 부분 원료 안내, 캔당 열량 표기, 처방식 탭 분리 유지', () => {
  const cat = {id: 'cat1', name: '노아', species: '고양이', age: '5살', weight: '4kg'};
  const partial = CATALOG.filter(p=>p.species==='고양이'&&p.kind==='일반식'&&p.features.includes('관절')&&p.ingredientsPartial&&!p.ingredients?.includes('양고기')&&['adult','all'].includes(p.lifeStage));
  const html = partial.map(p=>renderFor(cat, prof({allergies: ['양고기']}), {feat: ['관절'],form:p.form,open:p.id})).join('');
  if (!html.includes('앞부분 원료에는 양고기')) throw new Error('부분 원료 알레르기 안내 없음');
  const hit = CATALOG.filter(p=>p.species==='고양이'&&p.kind==='일반식'&&p.ingredients?.includes('연어')).map(p=>renderFor(cat, prof({allergies: ['연어']}), {age:'all',form:p.form,open:p.id})).join('');
  if (!html.includes('알레르기 확인') || !hit.includes('표기 원료에 연어 포함')) throw new Error('알레르기 일치 표시 없음');
  const w = CATALOG.filter(p=>p.species==='고양이'&&p.kind==='일반식'&&p.form==='습식'&&p.features.includes('체중 관리')).map(p=>renderFor(cat, prof({}), {feat:['체중 관리'],form:'습식',open:p.id})).join('');
  if (!w.includes('62 kcal / 82g 캔')) throw new Error('캔당 열량 미표시');
  const rx = ids(renderFor(cat, prof({conditions: ['위장관 질환'], vetRecommended: true}), {tab: 'rx'})).map(byId);
  if (!rx.length || rx.some(p => p.kind !== '처방식')) throw new Error('처방식 탭 이상');
  if (!renderFor(cat, prof({conditions: ['위장관 질환'], vetRecommended: true}), {tab: 'rx'}).includes('수의사')) throw new Error('처방식 수의사 안내 없음');
});
await check('U11', '사료 사진: 등록된 제품만 사진 칸 표시, 사진 파일·제품 id 일치', () => {
  const photos = vm.runInContext('ZP_FEED_PHOTOS', ctx);
  if(Object.keys(photos).length<6)throw new Error('확인된 상품 사진 누락');
  // 2026-11-30: 공식 페이지 앞면 사진이 HTTP 400을 돌려주는 아카나 2종은 연결하지 않음 (운영 점검 실패 원인)
  // 아카나 2종의 공식 앞면 사진 주소는 HTTP 400 → 외부 주소로 다시 연결 금지 (저장소 WebP는 허용)
  for (const id of ['acana-cat-bountiful-catch','acana-dog-adult-small']) if (photos[id]?.url && /acana\.com/.test(photos[id].url)) throw new Error('열리지 않는 사진 다시 연결됨: ' + id);
  for (const id of Object.keys(photos)) {
    if (!CATALOG.some(p => p.id === id)) throw new Error('없는 제품 사진: ' + id);
    const photo=photos[id];
    if(photo.url){const url=new URL(photo.url);if(url.protocol!=='https:'||!['marspetcareaprimocdn.petcare.global','apac.orijenpetfoods.com','www.purinapetcare.co.kr','pxmshare.colgatepalmolive.com','apac.acana.com'].includes(url.hostname)||!photo.source)throw new Error('공식 사진 출처 오류: '+id);if(byId(id).photo?.url!==photo.url)throw new Error('사진 매핑 오류: '+id);}
    else if (!fs.existsSync(path.join(ROOT, 'images/feeds', id + '.webp'))) throw new Error('사진 파일 없음: images/feeds/' + id + '.webp');
  }
  const files = fs.readdirSync(path.join(ROOT, 'images/feeds')).filter(f => f.endsWith('.webp')).sort();
  const localFiles = Object.keys(photos).filter(id => !photos[id].url).map(id => id + '.webp').sort();
  eq(localFiles, files, 'WebP 파일과 등록 ID');
  for (const file of files) {
    const id = file.slice(0, -5);
    eq(byId(id).photo?.url, '/images/feeds/' + file, '운영 이미지 경로 ' + id);
  }
  const cat = {id: 'cat1', name: '노아', species: '고양이', age: '5살', weight: '4kg'};
  const target = byId('rc-cat-indoor-7plus'), saved = target.photo;
  try {
    target.photo = undefined;
    const plain = renderFor(cat, prof({}), {age: 'all'});
    if ((plain.match(/class="zp-nu-photo"/g) || []).length !== CATALOG.filter(p => p.photo && p.kind === '일반식' && p.species === '고양이' && p.form==='건식').length) throw new Error('등록 이미지 수 불일치');
    if (!plain.includes('class="nu-photo-box"')) throw new Error('기본 이미지 영역 없음');
    target.photo = saved;
    const html = renderFor(cat, prof({}), {age: 'all'});
    if (!html.includes('<img class="zp-nu-photo" src="'+saved.url+'" alt="'+target.brand+' '+target.name+'" loading="lazy"')) throw new Error('사진 표시 안 됨');
  } finally { target.photo = saved; }
});
await check('U12','브랜드·검색·아코디언·정렬',()=>{
 const pet={id:'cat1',name:'테스트',species:'고양이',age:'5살',weight:'4kg'};
 const base=renderFor(pet,prof({}),{age:'all'});
 const brandSelect=base.match(/<select data-zp-input="nu-brand"[^>]*>([\s\S]*?)<\/select>/)[1];
 const brands=[...brandSelect.matchAll(/<option value="([^"]+)"/g)].map(m=>m[1]);
 if(!brands.includes('all')||!brands.includes('로얄캐닌')||brands.includes('뉴트로'))throw Error('브랜드 목록');
 const subset=renderFor(pet,prof({}),{age:'all',brand:'로얄캐닌',query:'인도어'});
 const matches=ids(subset).map(byId);
 if(!matches.length||matches.some(p=>p.brand!=='로얄캐닌'))throw Error('브랜드 검색');
 if(subset.includes('class="nu-detail"'))throw Error('기본 상세가 열려 있음');
 const opened=renderFor(pet,prof({}),{age:'all',brand:'로얄캐닌',query:'인도어',open:matches[0].id});
 if(!opened.includes('class="nu-detail"')||!opened.includes('공식 자료')||!opened.includes('가격 입력'))throw Error('상세 기능');
 const empty=renderFor(pet,prof({}),{query:'존재하지않는제품'});
 if(ids(empty).length||!empty.includes('조건에 맞는 제품이 없어요'))throw Error('검색 빈 결과');
 const sorted=ids(renderFor(pet,prof({}),{age:'all',sort:'name'})).map(byId);
 if(sorted.some((p,i)=>i&&sorted[i-1].name.localeCompare(p.name,'ko')>0))throw Error('제품명 정렬');
});
await check('U13', '가격대 필터 제거 후에도 입력한 구매가는 유지되고 전체 제품이 표시됨', () => {
  const pet = {id:'cat1',name:'테스트',species:'고양이',age:'5살',weight:'4kg'};
  const prices = {'rc-cat-indoor-27':{price:28000,packageG:2000}};
  const all = ids(renderFor(pet, prof({}), {age:'all'}));
  const html = renderFor(pet, prof({}), {age:'all', prices, open:'rc-cat-indoor-27'});
  eq(ids(html), all, '구매가 입력 후 상품 목록');
  eq(T.zpNu().prices, prices, '입력한 구매가');
  if (html.includes('data-zp="nu-price-band"') || html.includes('data-zp="nu-panel" data-value="price"')) throw Error('가격대 필터 노출');
  if (!html.includes('data-zp="nu-price"')) throw Error('구매가 입력 버튼 누락');
});
await check('U14', '퓨리나 프로플랜: 확충 상품 등록, 중복 없음, 처방식은 권고·진단 질환이 맞을 때만', () => {
  const pp = CATALOG.filter(p => p.brand === '퓨리나 프로플랜');
  const n = (sp, kind, form) => pp.filter(p => p.species === sp && p.kind === kind && p.form === form).length;
  if (n('고양이','일반식','건식') < 6 || n('고양이','일반식','습식') < 3 || n('강아지','일반식','건식') < 7) throw Error('퓨리나 일반식 수 부족');
  if (n('고양이','처방식','건식') < 5 || n('강아지','처방식','건식') < 10) throw Error('퓨리나 처방식 수 부족');
  for (const id of ['purina-cat-senior','purina-cat-wet-urinary','purina-dog-large-puppy','purina-dog-performance','purina-ppvd-cat-nf-advanced','purina-ppvd-dog-ha']) byId(id);
  if (new Set(pp.map(p => p.id)).size !== pp.length) throw Error('퓨리나 중복 id');
  for (const p of pp.filter(p => p.kind === '처방식')) {
    if (!p.conditions.length || p.features.length) throw Error('처방식 질환·특성 이상: ' + p.id);
    if (Object.values(p.analysis).some(v => typeof v === 'number') || p.feeding || p.energy !== null) throw Error('확인 안 된 처방식 성분: ' + p.id);
  }
  const worker = fs.readFileSync(path.join(ROOT, 'worker.js'), 'utf8');
  const COND = JSON.parse(worker.match(/const ZP_CONDITIONS=(\[[^\]]+\])/)[1].replace(/'/g, '"'));
  const allowed = pp.filter(p => p.kind === '처방식' && p.conditions.every(c => !COND.includes(c)));
  if (!allowed.some(p => p.id === 'purina-ppvd-cat-ur')) throw Error('앱 질환 목록 밖 처방식 확인 대상 누락');
  const cat = {id:'cat1',name:'노아',species:'고양이',age:'8살',weight:'4kg'}, dog = {id:'dog1',name:'콩',species:'강아지',age:'5살',weight:'6kg'};
  if (ids(renderFor(cat, prof({conditions: ['신장 질환']}), {tab: 'rx'})).length) throw Error('권고 없이 퓨리나 처방식 노출');
  const all = COND.flatMap(c => [cat, dog].flatMap(pet => ids(renderFor(pet, prof({conditions: [c], vetRecommended: true}), {tab: 'rx'})).map(byId).map(p => [pet, c, p])));
  if (all.some(([pet, c, p]) => p.species !== pet.species || !p.conditions.includes(c))) throw Error('질환·종이 다른 처방식 노출');
  if (all.some(([, , p]) => allowed.includes(p))) throw Error('앱 질환 목록 밖 처방식이 보호자에게 노출');
  const nf = ids(renderFor(cat, prof({conditions: ['신장 질환'], vetRecommended: true}), {tab: 'rx'}));
  if (!nf.includes('purina-ppvd-cat-nf-advanced') || nf.includes('purina-ppvd-dog-nf')) throw Error('퓨리나 NF 처방식 필터 이상');
  if (ids(renderFor(cat, prof({}), {age: 'all'})).some(id => id.startsWith('purina-ppvd-'))) throw Error('일반 사료 탭에 퓨리나 처방식');
});
await check('U17','질환 기본 탭, 처방식 권고 조건, 건습 분리, 브랜드 및 상세',async()=>{
 const cat={id:'cat1',name:'노아',species:'고양이',age:'5살',weight:'4kg'},dog={id:'dog1',name:'콩이',species:'강아지',age:'5살',weight:'8kg'};
 renderFor(cat,prof({conditions:['신장 질환'],vetRecommended:false}));
 const n=T.zpNu(),v=T.ZP_VIEWS.nutrition;
 n.pets=[cat,dog];n.profiles[dog.id]=prof({});
 v.change({dataset:{zpInput:'nu-pet'},value:cat.id});
 eq([n.tab,ids(v.render()).length>0],['personal',true],'수의사 권고 없는 질환은 맞춤 탭 유지');
 n.profiles[cat.id].vetRecommended=true;
 v.change({dataset:{zpInput:'nu-pet'},value:cat.id});
 eq([n.tab,n.form],['rx','건식'],'진단·권고가 있으면 처방식 탭 먼저');
 if(!ids(v.render()).length||ids(v.render()).map(byId).some(p=>p.kind!=='처방식'||!p.conditions.includes('신장 질환')||p.form!=='건식'))throw Error('처방식 게이트');
 await v.click('nu-tab',{dataset:{value:'personal'}});
 for(const form of ['건식','습식']){
  await v.click('nu-form',{dataset:{value:form}});
  const html=v.render(),list=ids(html);
  if(!list.length||list.map(byId).some(p=>p.form!==form)||!html.includes(form+' '+list.length+'개'))throw Error('형태·개수 '+form);
  if(!html.includes('신장 질환이 등록돼 있어요.')||html.includes('<aside class="nu-brands"')||html.includes('class="nu-match"'))throw Error('기본 상품 행·질환 안내');
 }
 v.change({dataset:{zpInput:'nu-brand'},value:'로얄캐닌'});
 const selected=ids(v.render());if(!selected.length||selected.map(byId).some(p=>p.brand!=='로얄캐닌'))throw Error('브랜드');
 await v.click('nu-open',{dataset:{id:selected[0]}});if(!v.render().includes('class="nu-match"')||!v.render().includes('공식 자료'))throw Error('상세 근거');
 v.change({dataset:{zpInput:'nu-pet'},value:dog.id});eq([n.tab,n.form],['personal','건식'],'질환 없는 프로필 기본 탭');
});
await check('U15', '키튼 센서티브 스토막 & 스킨: 실제 나이 1세 이상이면 맞춤 탐색 제외, 연령 필터로 우회 불가', () => {
  const id = 'hills-cat-kitten-sensitive';
  const kit = {id:'cat1',name:'아기',species:'고양이',age:'6개월',weight:'2kg'};
  const one = {id:'cat1',name:'성묘',species:'고양이',age:'1살',weight:'4kg'};
  const old = {id:'cat1',name:'성묘',species:'고양이',age:'5살',weight:'4kg'};
  if (!ids(renderFor(kit, prof({}), {tab:'personal'})).includes(id)) throw Error('1세 미만 자동 탐색에서 누락');
  for (const pet of [one, old]) for (const age of ['auto','all','young','adult','senior']) {
    const html = renderFor(pet, prof({}), {tab:'personal', age});
    if (ids(html).includes(id)) throw Error(pet.age + ' · 연령 ' + age + '에서 노출');
    if (ids(renderFor(pet, prof({}), {tab:'personal', age, query:'키튼'})).includes(id)) throw Error('검색으로 우회');
  }
  if (!ids(renderFor(old, prof({}), {tab:'general', age:'all'})).includes(id)) throw Error('일반 사료 탭 목록에서 사라짐');
  if (!ids(renderFor(kit, prof({}), {tab:'personal', age:'young'})).includes(id)) throw Error('1세 미만 수동 연령에서 누락');
});
await check('U16', '힐스 사이언스 다이어트 고양이 21종: 브랜드·ID·사진·note 표시', () => {
  const h = CATALOG.filter(p => p.brand === '힐스 사이언스 다이어트');
  if (h.length !== 21 || h.some(p => p.species !== '고양이' || p.kind !== '일반식' || !p.id.startsWith('hills-cat-'))) throw Error('힐스 고양이 일반식 21종 아님');
  if (new Set(CATALOG.map(p => p.id)).size !== CATALOG.length) throw Error('전체 ID 중복');
  if (h.some(p => p.name.startsWith('사이언스 다이어트'))) throw Error('브랜드명 중복 표기');
  if (CATALOG.some(p => p.brand === '힐스' && p.species === '고양이' && p.kind === '일반식')) throw Error('구 브랜드 고양이 일반식 잔존');
  if (h.some(p => !p.photo?.url?.startsWith('https://pxmshare.colgatepalmolive.com/PNG_500/'))) throw Error('힐스 사진 누락');
  if (new Set(h.map(p => p.photo.url)).size !== 21) throw Error('힐스 사진 중복');
  const cat = {id:'cat1',name:'노아',species:'고양이',age:'5살',weight:'4kg'};
  const both = opts => ['건식','습식'].flatMap(form => ids(renderFor(cat, prof({}), {...opts, form})));
  const list = renderFor(cat, prof({}), {age:'all', brand:'힐스 사이언스 다이어트'});
  if (both({age:'all', brand:'힐스 사이언스 다이어트'}).length !== 21) throw Error('브랜드 필터 결과 수');
  if (!list.includes('value="힐스 사이언스 다이어트"')) throw Error('브랜드 필터 버튼 없음');
  const q = both({age:'all', query:'힐스'});
  if (q.length !== 21) throw Error('힐스 검색 결과 수: ' + q.length);
  const target = byId('hills-cat-adult-light');
  if (renderFor(cat, prof({}), {age:'all', open:target.id}).includes('nu-note')) throw Error('빈 note 표시');
  target.note = '  '; if (renderFor(cat, prof({}), {age:'all', open:target.id}).includes('nu-note')) { target.note = undefined; throw Error('공백 note 표시'); }
  target.note = '테스트 안내'; const shown = renderFor(cat, prof({}), {age:'all', open:target.id}); target.note = undefined;
  if (!shown.includes('<p class="zp-help nu-note">테스트 안내</p>')) throw Error('note 미표시');
});
const failed = results.filter(x => !x).length;
console.log(`\n결과: ${results.length - failed}/${results.length} 통과`);
process.exit(failed ? 1 : 0);
