import assert from 'node:assert/strict';

// Run against an already-open owner page, locally or after a production deployment.
export async function verifyEmergencyDirectory(page) {
  const url = page.url();
  const expected = ['pub016', 'pub038', 'pub007'];
  const notice = '응급환자 수용 여부는 병원 상황에 따라 달라질 수 있습니다. 방문 전 전화로 확인해 주세요.';
  const catalog = await page.evaluate(() => HOSPITALS.map(({id, name, phone, is24}) => ({id, name, phone, is24})));
  const ids = rows => rows.map(h => h.id).sort();
  const contacts = expected.map(id => catalog.find(h => h.id === id));
  const home = async () => {
    await page.goto(url, {waitUntil: 'domcontentloaded'});
    await page.locator('.zh2-home').waitFor();
  };
  const cardIds = () => page.locator('.zeno-search-card .directory-main').evaluateAll(rows => rows.map(row => row.dataset.id).sort());
  const assertEmergencyCards = async () => {
    assert.ok(await page.getByText(notice, {exact: true}).isVisible());
    assert.deepEqual(await cardIds(), [...expected].sort());
    assert.deepEqual(await page.locator('.zeno-search-card .zeno-search-status').allTextContents(), Array(3).fill('응급 접수 전화 확인'));
  };

  const response = await page.request.get(new URL('/api/public/emergency-hospitals', url).href);
  assert.equal(response.status(), 200);
  const result = await response.json();
  assert.equal(result.notice, notice);
  assert.deepEqual(result.hospitals.map(({id, name, phone}) => [id, name, phone]), contacts.map(h => [h.id, h.name, h.phone]));

  await page.locator('.zh2-duo-item.is-emergency').click();
  await assertEmergencyCards();
  await home();
  await page.locator('[data-action="show-all-hospitals"]').first().click();
  assert.deepEqual(await cardIds(), ids(catalog), '일반 검색 전체 병원');
  await page.locator('.zeno-filter-more summary').click();
  await page.locator('.zeno-filter-extras [data-value="응급진료"]').click();
  await assertEmergencyCards();
  await page.locator('.zeno-search-emergency-link').click();
  await assertEmergencyCards();

  await home();
  await page.locator('[data-action="around-clock-shortcut"]').click();
  assert.deepEqual(await cardIds(), ids(catalog.filter(h => h.is24)), '24시간 필터');
  await page.locator('.zeno-filter-primary [data-value="야간"]').click();
  const night = await page.evaluate(() => HOSPITALS.filter(h => !zeno24HourEmergency(h) && zenoNightHours(h)).map(h => h.id).sort());
  assert.deepEqual(await cardIds(), night, '야간진료 필터');

  await home();
  const query = page.locator('#home-hospital-search');
  await query.fill('응급 진료');
  await query.press('Enter');
  await assertEmergencyCards();

  await home();
  await page.locator('.zh2-duo-item.is-symptom').click();
  await page.locator('[data-zs="urgent-toggle"]').click();
  await page.locator('[data-zs="flag"][data-value="breath"]').first().click();
  const urgent = page.locator('.zs-emergency-results');
  assert.ok(await urgent.getByText(notice, {exact: true}).isVisible());
  assert.deepEqual(await urgent.locator('.zs-call b').allTextContents(), contacts.map(h => h.name));
  assert.deepEqual(await urgent.locator('a[href^="tel:"]').evaluateAll(links => links.map(a => a.getAttribute('href'))),
    contacts.map(h => 'tel:' + h.phone.replace(/\D/g, '')));
  assert.doesNotMatch(await urgent.innerText(), /수용 가능/);
  await urgent.locator('[data-zs="emergency"]').click();
  await assertEmergencyCards();
  await home();
  console.log('PASS emergency directory: home, search filter/link/query, urgent symptoms and API; general ' + catalog.length + ', 24h ' + catalog.filter(h => h.is24).length + ', night ' + night.length);
}
