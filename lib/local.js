'use strict';

// 질문별 AI 답과 동네·업종 결과를 GenRank API에서 받아 오는 부분.
// 모두 서버 메모리 캐시와 CDN 캐시를 함께 써서 같은 질문은 다시 부르지 않는다.

const { genrankGet, cacheGet, cacheSet } = require('./genrank');
const { questionView, placesFromResults, sourcesFromResults } = require('./answers');

const DAY_MS = 24 * 60 * 60 * 1000;
const RESULT_TTL_MS = 12 * 60 * 60 * 1000;
const SLUG_RE = /^[a-z0-9][a-z0-9-]{1,120}$/;

async function cached(key, ttlMs, load) {
  const hit = cacheGet(key);
  if (hit) return hit;
  const value = await load();
  cacheSet(key, value, ttlMs);
  return value;
}

// 지역 목록. 지역 질문은 `{업종}--{지역 slug}` 꼴이라 추가 호출 없이 만들 수 있다.
function loadRegions() {
  return cached('regions:v1', DAY_MS, async () => (await genrankGet('/regions')).regions || []);
}
function loadCategoryNames() {
  return cached('category-names:v1', DAY_MS, async () => {
    const data = await genrankGet('/categories', { limit: 1000 });
    const names = {};
    for (const c of data.categories || []) if (c && c.key) names[c.key] = c.name_ko || c.name || c.key;
    return names;
  });
}

// 첫 선택지: 측정이 공개된 (지역, 업종)만 고를 수 있게 한다.
async function localOptions() {
  return cached('local-options:v1', DAY_MS, async () => {
    const [regions, names] = await Promise.all([loadRegions(), loadCategoryNames()]);
    const slugById = new Map(regions.map((r) => [r.id, r.slug]));
    return {
      regions: regions
        .map((r) => ({
          slug: r.slug,
          name: r.name_ko || r.name_en || r.slug,
          level: r.level,
          parent: r.parent_id ? slugById.get(r.parent_id) || null : null,
          aliases: (r.aliases || []).slice(0, 8),
          categories: (r.leaves || [])
            .filter((leaf) => leaf && leaf.key && leaf.published)
            .map((leaf) => ({ key: leaf.key, name: names[leaf.key] || leaf.key })),
        }))
        .filter((r) => r.categories.length)
        .sort((a, b) => (a.level === b.level ? a.name.localeCompare(b.name, 'ko') : a.level === 'sido' ? -1 : 1)),
    };
  });
}

function badInput(message) {
  const error = new Error(message);
  error.code = 'BAD_INPUT';
  return error;
}

async function questionResults(slug, regionId) {
  if (!SLUG_RE.test(slug.replace('--', '-'))) throw badInput('질문 이름이 올바르지 않아요.');
  return cached(`results:v1:${slug}:${regionId || ''}`, RESULT_TTL_MS, () =>
    genrankGet(`/questions/${encodeURIComponent(slug)}/results`, regionId ? { region_id: regionId } : {}));
}

// 질문 몇 개의 AI별 답. 손님 말 시험과 두 가게 비교에서 쓴다.
async function questionAnswers(slugs) {
  const list = [...new Set((slugs || []).map((s) => String(s || '').trim()).filter(Boolean))].slice(0, 3);
  if (!list.length) throw badInput('질문을 골라 주세요.');
  const settled = await Promise.allSettled(list.map((slug) => questionResults(slug)));
  const questions = settled.map((r, i) => (r.status === 'fulfilled'
    ? { ...questionView(r.value), slug: list[i] }
    : { slug: list[i], text: '', answers: [], error: true }));
  if (questions.every((q) => q.error)) {
    const first = settled.find((r) => r.status === 'rejected');
    throw first.reason;
  }
  return { questions };
}

// 동네·업종 하나에서 AI가 꼽은 가게와 참고한 곳.
async function localAnswers(regionSlug, categoryKey) {
  const options = await localOptions();
  const region = options.regions.find((r) => r.slug === regionSlug);
  if (!region) throw badInput('지역을 다시 골라 주세요.');
  const category = region.categories.find((c) => c.key === categoryKey);
  if (!category) throw badInput('이 지역에서 측정하는 업종이 아니에요.');
  const regions = await loadRegions();
  const regionId = (regions.find((r) => r.slug === regionSlug) || {}).id;
  const results = await questionResults(`${categoryKey}--${regionSlug}`, regionId);
  const view = questionView(results);
  return {
    region: { slug: region.slug, name: region.name },
    category,
    question: { slug: view.slug, text: view.text },
    weekStart: view.weekStart,
    places: placesFromResults(results),
    sources: sourcesFromResults(results),
    answers: view.answers,
  };
}

module.exports = { localOptions, questionAnswers, localAnswers };
