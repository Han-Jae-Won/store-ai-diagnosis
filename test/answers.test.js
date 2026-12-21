'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const results = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures/results-gwangju-dental.json'), 'utf8'));
const regions = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures/regions.json'), 'utf8'));
const { simplifyAnswers, placesFromResults, sourcesFromResults, answerLabel, isPlace } = require('../lib/answers');

test('AI마다 한 답을 서비스 이름으로 나눠 보여 준다', () => {
  const answers = simplifyAnswers(results);
  assert.deepEqual(answers.map((a) => a.ai), ['네이버 AI 브리핑', '네이버 AI탭', 'ChatGPT', '구글 AI 개요', 'Gemini', 'Claude']);
  const gpt = answers.find((a) => a.ai === 'ChatGPT');
  assert.equal(gpt.names[0].name, '바른미소치과');
  // 가게가 아닌 '네이버 예약'은 뺀다.
  assert.ok(!answers.some((a) => a.names.some((n) => n.name === '네이버 예약')));
});

test('4주 동안 여러 AI가 꼽은 가게를 앞에 둔다', () => {
  const places = placesFromResults(results);
  assert.ok(places.length > 0 && places.length <= 8);
  for (let i = 1; i < places.length; i += 1) assert.ok(places[i - 1].aiCount >= places[i].aiCount);
  assert.equal(places[0].name, '햇살치과의원');
  assert.equal(places[0].aiCount, 4);
  assert.ok(places.every((p) => p.name && p.mentions > 0));
});

test('참고한 곳은 사장님이 아는 이름과 할 일로 바꾼다', () => {
  const sources = sourcesFromResults(results);
  const place = sources.find((s) => s.name === '네이버 플레이스');
  assert.equal(sources[0].name, '네이버 플레이스', '지도·플레이스 링크를 한 곳으로 묶어 가장 많이 참고한 곳이 된다');
  assert.ok(!sources.some((s) => s.name === 'genrank.com'));
  assert.ok(place, '네이버 지도 링크는 네이버 플레이스로 묶는다');
  assert.match(place.todo, /가게 정보/);
  assert.equal(answerLabel('serpapi/naver-ai-mode'), '네이버 AI탭');
  assert.equal(isPlace('네이버 예약'), false);
});

test('동네·업종 결과를 지역 질문 slug로 받아 온다', async () => {
  process.env.GENRANK_API_KEY = 'test';
  const calls = [];
  global.fetch = async (url) => {
    const u = new URL(url);
    calls.push(u.pathname + u.search);
    let body;
    if (u.pathname.endsWith('/regions')) body = regions;
    else if (u.pathname.endsWith('/categories')) body = { categories: [{ key: 'services-health-dental', name_ko: '치과' }, { key: 'places-cafes', name_ko: '카페' }] };
    else if (u.pathname.includes('/questions/services-health-dental--gwangju/results')) body = results;
    else return { ok: false, status: 404, json: async () => ({}) };
    return { ok: true, status: 200, json: async () => body };
  };
  const { localOptions, localAnswers } = require('../lib/local');
  const options = await localOptions();
  const gwangju = options.regions.find((r) => r.slug === 'gwangju');
  assert.ok(gwangju.categories.some((c) => c.name === '치과'));
  assert.ok(!gwangju.categories.some((c) => c.key === 'places-dining'), '공개되지 않은 업종은 고를 수 없다');
  const local = await localAnswers('gwangju', 'services-health-dental');
  assert.equal(local.question.text, '광주 치과 추천해 줘');
  assert.ok(local.places.length && local.sources.length && local.answers.length === 6);
  assert.ok(calls.some((c) => c.includes('region_id=')));
  await assert.rejects(localAnswers('gwangju', 'places-dining'), /측정하는 업종이 아니에요/);
  // 같은 요청은 캐시로 다시 부르지 않는다.
  const before = calls.length;
  await localAnswers('gwangju', 'services-health-dental');
  assert.equal(calls.length, before);
});

test('선택지 응답은 업종 이름을 한 번만 싣는다', async () => {
  const handler = require('../api/local');
  let body;
  const res = { setHeader() {}, status() { return this; }, json(b) { body = b; } };
  await handler({ query: {} }, res);
  assert.equal(body.names['services-health-dental'], '치과');
  assert.ok(body.regions.every((r) => r.categories.every((c) => typeof c === 'string')));
});

test('서버 캐시는 상한을 넘으면 오래된 것부터 지운다', () => {
  const { cacheGet, cacheSet } = require('../lib/genrank');
  for (let i = 0; i < 520; i += 1) cacheSet(`t:${i}`, i, 60000);
  assert.equal(cacheGet('t:0'), null);
  assert.equal(cacheGet('t:519'), 519);
});

test('검색 결과가 입력과 다른 가게면 고르지 않는다', () => {
  const { pickEntity } = require('../lib/genrank');
  const list = [{ id: 'a', name: '필오카페' }, { id: 'b', name: '올리브영', aliases: ['OLIVE YOUNG'] }, { id: 'c', name: '스타벅스 코리아' }];
  assert.equal(pickEntity(list, '광주 우리동네카페'), null);
  assert.equal(pickEntity(list, '올리브영').id, 'b');
  assert.equal(pickEntity(list, '올리브영 강남점').id, 'b');
  assert.equal(pickEntity(list, 'olive young').id, 'b');
  assert.equal(pickEntity(list, '스타벅스').id, 'c');
  assert.equal(pickEntity([], '아무거나'), null);
  // 검색이 소리·별칭으로 찾았다고 알려 주면 이름 글자가 달라도 받는다.
  assert.equal(pickEntity([{ id: 'n', name: 'Netflix', match: { kind: 'sound', score: 0.9 } }], '넷플릭스').id, 'n');
  // 뜻만 비슷한(semantic) 결과는 이름이 닮지 않으면 버린다.
  assert.equal(pickEntity([{ id: 'p', name: '필오카페', match: { kind: 'semantic', score: 0.7 } }], '광주 우리동네카페'), null);
});
