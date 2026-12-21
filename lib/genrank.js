'use strict';

// GenRank.com API 클라이언트와 진단 계산.
// API 키는 환경변수 GENRANK_API_KEY 로만 읽으며, 브라우저에는 절대 내려가지 않는다.

const { aggregateAiMentions, serviceLabel, selectAiFocus } = require('./ai');
const { selectQuestionCategories, buildMissingQuestions, classifyMissingQuestions } = require('./questions');
const { buildPrescriptions } = require('./prescriptions');
const { buildSeats } = require('./seats');

const API_BASE = 'https://www.genrank.com/api/v2';
const CACHE_TTL_MS = 12 * 60 * 60 * 1000; // 확인한 주기가 주 단위라 12시간 캐시로 호출 한도를 지킨다.
const UNKNOWN_CACHE_TTL_MS = 60 * 60 * 1000;

// 서버 메모리 캐시. 같은 브랜드를 다시 조회하면 API를 다시 부르지 않는다.
const cache = new Map();

function cacheGet(key) {
  const hit = cache.get(key);
  if (!hit) return null;
  if (Date.now() > hit.expiresAt) {
    cache.delete(key);
    return null;
  }
  return hit.value;
}

function cacheSet(key, value, ttlMs) {
  cache.set(key, { value, expiresAt: Date.now() + ttlMs });
}

async function genrankGet(path, params) {
  const apiKey = process.env.GENRANK_API_KEY;
  if (!apiKey) {
    const error = new Error('API 키가 설정되지 않았습니다.');
    error.code = 'NO_KEY';
    throw error;
  }
  const url = new URL(API_BASE + path);
  url.searchParams.set('language', 'ko');
  for (const [name, value] of Object.entries(params || {})) {
    if (value !== undefined && value !== null && value !== '') {
      url.searchParams.set(name, String(value));
    }
  }
  let response;
  try {
    response = await fetch(url, {
      headers: { Authorization: `Bearer ${apiKey}` },
      signal: AbortSignal.timeout(15000),
    });
  } catch (cause) {
    const error = new Error('GenRank API 연결 오류');
    error.code =
      cause && (cause.name === 'TimeoutError' || cause.name === 'AbortError')
        ? 'TIMEOUT'
        : 'API_ERROR';
    throw error;
  }
  if (!response.ok) {
    const error = new Error(`GenRank API 응답 오류 (${response.status})`);
    error.code = response.status === 429 ? 'RATE_LIMIT' : 'API_ERROR';
    error.status = response.status;
    throw error;
  }
  return response.json();
}

// 검색 결과 중 입력과 가장 잘 맞는 브랜드를 고른다. 이름이 정확히 같으면 그걸 우선한다.
function pickEntity(entities, query) {
  if (!Array.isArray(entities) || entities.length === 0) return null;
  const normalized = query.trim().toLowerCase();
  const exact = entities.find((e) => (e.name || '').trim().toLowerCase() === normalized);
  return exact || entities[0];
}


const REGION_KO = { seoul:'서울', busan:'부산', daegu:'대구', incheon:'인천', gwangju:'광주', daejeon:'대전', ulsan:'울산', sejong:'세종', gyeonggi:'경기', gangwon:'강원', chungbuk:'충북', chungnam:'충남', jeonbuk:'전북', jeonnam:'전남', gyeongbuk:'경북', gyeongnam:'경남', jeju:'제주' };
function regionName(r) {
  const raw = r.name_ko || r.name || r.region || r.region_slug || r.region_id || '';
  const slug = String(raw).trim().toLowerCase();
  if (REGION_KO[slug]) return REGION_KO[slug];
  // 지역 슬러그가 seoul-gangnam처럼 오면 앞부분만이라도 한국어로 바꿔 보여 준다.
  const [first, ...rest] = slug.split('-').filter(Boolean);
  if (first && REGION_KO[first]) {
    return rest.length ? `${REGION_KO[first]} ${rest.join(' ')}` : REGION_KO[first];
  }
  return raw;
}

// YYYY-MM-DD 형식의 확인한 주만 골라 가장 최근 값을 찾는다.
function latestWeek(values) {
  return (values || [])
    .map((value) => String(value || '').match(/^\d{4}-\d{2}-\d{2}/)?.[0])
    .filter(Boolean)
    .sort()
    .at(-1) || null;
}
function addWeeks(weekStart, weeks) {
  if (!weekStart) return null;
  const date = new Date(`${weekStart}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + weeks * 7);
  return date.toISOString().slice(0, 10);
}
function gradeOf(inclusionRate, bestRank) {
  if (inclusionRate >= 0.1 || (bestRank && bestRank <= 3))
    return { level: 'green', label: '추천되고 있어요' };
  if (inclusionRate >= 0.02 || (bestRank && bestRank <= 20))
    return { level: 'yellow', label: '가끔 나와요' };
  return { level: 'red', label: '거의 안 나와요' };
}



// overview 응답을 화면용 진단서로 바꾼다.
function toDiagnosis(query, entity, overview) {
  const questions = overview.questions || [];
  const totalTrials = questions.reduce(
    (sum, q) => sum + (q.models || []).reduce((s, m) => s + (m.trials || 0), 0),
    0,
  );
  const totalMentions = questions.reduce(
    (sum, q) => sum + (q.models || []).reduce((s, m) => s + (m.mentions || 0), 0),
    0,
  );
  const summary = entity.score_summary || {};
  const inclusionRate =
    typeof summary.inclusion_rate_4w === 'number'
      ? summary.inclusion_rate_4w
      : totalTrials > 0
        ? totalMentions / totalTrials
        : 0;

  const categories = (overview.categories || []).map((c) => ({
    key: c.key || '',
    name: c.name_ko || c.name || c.category || c.key || '',
    rank: c.rank ?? null,
    total: c.total ?? null,
    mentions4w: c.mentions_4w ?? null,
    questionsCount: c.questions ?? null,
    level: c.level ?? null,
  }));
  const categoryNameByKey = new Map(categories.filter((c) => c.key).map((c) => [c.key, c.name]));

  // 추이는 가장 많이 나오는 종류(첫 번째)의 points를 쓴다.
  // 응답 순서에 기대지 않고 확인한 주 오름차순으로 정렬한다.
  const trendEntry = (overview.trend || [])[0];
  const trendByWeek = new Map();
  for (const p of (trendEntry && trendEntry.points) || []) {
    if (!p || !p.week_start || !p.rank) continue;
    trendByWeek.set(p.week_start, {
      weekStart: p.week_start,
      rank: p.rank,
      total: p.total ?? null,
    });
  }
  const trend = [...trendByWeek.values()].sort((a, b) => a.weekStart.localeCompare(b.weekStart));

  // 확인한 주는 배열의 마지막 원소가 아니라 실제로 가장 최근인 값을 쓴다.
  // runs는 최신순으로 올 수 있고, 추이 그래프에는 이미 새 주가 들어 있을 수 있다.
  // 전국 확인 완료분, 추이의 마지막 주, 질문 확인 구간 끝 중 가장 최근 값을
  // 화면 전체(상단 안내·하단 출처·그래프)의 기준 주로 통일한다.
  const runs = overview.runs || [];
  const completedNationalWeek = latestWeek(
    runs
      .filter((run) => run && run.status === 'completed' && (!run.scope || run.scope === 'national'))
      .map((run) => run.week_start),
  );
  const runningNationalWeek = latestWeek(
    runs
      .filter((run) => run && run.status === 'running' && (!run.scope || run.scope === 'national'))
      .map((run) => run.week_start),
  );
  const weekStart = latestWeek([
    completedNationalWeek,
    trend.length ? trend[trend.length - 1].weekStart : null,
    ...questions.map((q) => q.to_week),
  ]);
  const measuringWeekStart =
    runningNationalWeek && (!weekStart || runningNationalWeek > weekStart)
      ? runningNationalWeek
      : null;

  const diagnosis = {
    found: true,
    query,
    brand: (overview.entity && overview.entity.name) || entity.name,
    grade: gradeOf(
      inclusionRate,
      categories.reduce((best, c) => (c.rank && (!best || c.rank < best) ? c.rank : best), null),
    ),
    inclusionRate,
    mentions4w: summary.mentions_4w ?? totalMentions,
    trials4w: summary.trials_4w ?? totalTrials,
    categories: categories.filter((category, index, all) => !all.some((other, otherIndex) =>
      otherIndex !== index && other.key && category.key &&
      other.key.startsWith(`${category.key}-`) &&
      other.mentions4w === category.mentions4w &&
      other.questionsCount === category.questionsCount)),
    trend,
    trendCategory: trendEntry
      ? (trendEntry.category && (trendEntry.category.name_ko || trendEntry.category.key)) || ''
      : '',
    aiMentions: aggregateAiMentions(questions),
    coMentions: (overview.co_mentions || []).slice(0, 6).map((c) => ({
      name: c.name,
      answers: c.answers,
    })),
    sources: (overview.sources || []).slice(0, 6).map((s) => ({
      domain: s.domain,
      type: s.type || '',
      answers: s.answers,
    })),
    regions: (overview.regions || [])
      .map((r) => ({
        name: regionName(r),
        category: r.category_key || '',
        categoryName: categoryNameByKey.get(r.category_key) || '',
        rank: r.rank ?? null,
        total: r.total ?? null,
        weekStart: r.week_start || null,
      }))
      .filter((r) => r.name)
      .sort((a, b) =>
        String(b.weekStart || '').localeCompare(String(a.weekStart || '')) ||
        (a.rank ?? Number.MAX_SAFE_INTEGER) - (b.rank ?? Number.MAX_SAFE_INTEGER),
      )
      .slice(0, 8),
    topQuestions: questions.slice(0, 6).map((q) => ({
      slug: q.slug || '',
      text: q.text,
      inclusionRate: q.inclusion_rate_4w ?? null,
      meanRank: q.mean_rank ?? null,
      appears: (q.inclusion_rate_4w ?? 0) > 0,
    })),
    missingQuestions: [],
    seats: [],
    seatSummary: null,
    questionInsight: null,
    weekStart,
    measuringWeekStart,
    nextWeekStart: measuringWeekStart || addWeeks(weekStart, 1),
  };
  const { strongest, weakest } = selectAiFocus(diagnosis.aiMentions);
  // 맨 위 요약과 먼저 할 일 1번이 서로 다른 AI를 말하지 않게 같은 선택을 내려보낸다.
  diagnosis.aiFocus = {
    strongest: strongest ? { label: strongest.label, rate: strongest.rate, trials: strongest.trials, mentions: strongest.mentions } : null,
    weakest: weakest ? { label: weakest.label, rate: weakest.rate, trials: weakest.trials, mentions: weakest.mentions } : null,
  };
  diagnosis.aiContrast =
    strongest && weakest && strongest.label !== weakest.label && strongest.rate - weakest.rate >= 0.1
      ? `주요 AI 중에서는 ${strongest.label} ${Math.round(strongest.rate * 100)}%(${strongest.mentions}/${strongest.trials}개)와 ${weakest.label} ${Math.round(weakest.rate * 100)}%(${weakest.mentions}/${weakest.trials}개)의 차이가 커요.`
      : '';
  const best = categories.filter((c) => c.rank).sort((a, b) => a.rank - b.rank)[0];
  diagnosis.headline =
    diagnosis.grade.level === 'green'
      ? `AI가 이미 추천하고 있어요${best ? ` — ${best.name} ${best.rank}위` : ''}. 지금 자리를 지키는 게 과제예요.`
      : diagnosis.grade.level === 'yellow'
        ? `가끔은 나오지만 아직 불안정해요${best ? ` — ${best.name} ${best.rank}위` : ''}. ${weakest ? `${weakest.label}부터 채우면 올라가요.` : '잘 안 나오는 AI부터 채우면 올라가요.'}`
        : `AI 답변에 거의 안 나와요. 손님이 AI에게 물으면 함께 나오는 가게가 먼저 나와요.`;
  const t = diagnosis.trend;
  diagnosis.rankDelta = t.length >= 2 ? t[t.length - 2].rank - t[t.length - 1].rank : null;
  diagnosis.prescriptions = buildPrescriptions(diagnosis);
  return diagnosis;
}


async function enrichMissingQuestions(entity, diagnosis) {
  const categories = selectQuestionCategories(diagnosis.categories);
  if (!categories.length) return diagnosis;

  // overview의 questions는 나온 비율 상위 10개뿐이라, 그것만으로 안 나옴을 단정하면 틀린다.
  // 브랜드 상세의 질문별 기록 전체를 받아 나온 질문 집합을 만든다.
  const detailPromise = genrankGet(`/entities/${encodeURIComponent(entity.id)}`);
  const setsPromise = Promise.all(categories.map(async (category) => {
    const data = await genrankGet(
      `/categories/${encodeURIComponent(category.key)}/questions`,
      { limit: 200 },
    );
    return { categoryName: category.name, questions: data.questions || [] };
  }));
  const [detail, sets] = await Promise.all([detailPromise, setsPromise]);
  const appearedSlugs = new Set(
    (detail.questions || [])
      .filter((q) => q && q.slug && ((q.inclusion_rate_4w || 0) > 0 ||
        (q.models || []).some((m) => (m.mentions || 0) > 0)))
      .map((q) => q.slug),
  );
  for (const q of diagnosis.topQuestions || []) if (q.slug) appearedSlugs.add(q.slug);

  const appearedBySlug = new Map();
  for (const set of sets) {
    for (const q of set.questions || []) {
      if (q && q.slug && q.text && appearedSlugs.has(q.slug)) {
        appearedBySlug.set(q.slug, { slug: q.slug, text: q.text, categoryName: set.categoryName || '' });
      }
    }
  }
  for (const q of diagnosis.topQuestions || []) {
    if (q.slug && q.text && q.appears) appearedBySlug.set(q.slug, { slug: q.slug, text: q.text, categoryName: '' });
  }
  diagnosis.appearedQuestions = [...appearedBySlug.values()];
  const result = buildMissingQuestions(sets, appearedSlugs, diagnosis.appearedQuestions);
  diagnosis.missingQuestions = result.missing;
  diagnosis.unrelatedQuestions = result.unrelatedQuestions;
  diagnosis.questionInsight = {
    categoryNames: categories.map((c) => c.name),
    totalQuestions: result.totalQuestions,
    appearingCount: Math.max(result.totalQuestions - result.missingTotal - result.unrelatedTotal, 0),
    missingCount: result.missingTotal,
    unrelatedCount: result.unrelatedTotal,
  };
  diagnosis.prescriptions = buildPrescriptions(diagnosis);

  // 실종 전단: 빠진 질문과 지키는 질문의 실제 답변을 한 번에 받아 추천 주인 강도를 계산한다.
  try {
    const candidateSlugs = [
      ...(result.missingAll || result.missing).map((q) => q.slug),
      ...(result.allQuestions || []).map((q) => q.slug),
      ...diagnosis.appearedQuestions.map((q) => q.slug),
    ].filter(Boolean);
    const unrelatedSlugs = new Set((result.unrelatedQuestions || []).map((q) => q.slug));
    const uniqueSlugs = [...new Set(candidateSlugs)].filter((slug) => !unrelatedSlugs.has(slug)).slice(0, 30);
    if (uniqueSlugs.length) {
      const bulk = await genrankGet('/questions/results', { slugs: uniqueSlugs.join(',') });
      const seatResult = buildSeats(bulk.results || [], diagnosis.brand);
      diagnosis.seats = seatResult.seats;
      diagnosis.seatSummary = seatResult.summary;
      diagnosis.allSeats = seatResult.allSeats;
    }
  } catch {
    diagnosis.seats = [];
    diagnosis.seatSummary = null;
  }
  return diagnosis;
}

async function diagnose(query) {
  const cacheKey = `diagnose:v10:${query.trim().toLowerCase()}`;
  const cached = cacheGet(cacheKey);
  if (cached) return { ...cached, cached: true };

  const search = await genrankGet('/entities/search', { q: query });
  const entity = pickEntity(search.entities, query);
  if (!entity) {
    const unknown = { found: false, query, weekStart: null };
    cacheSet(cacheKey, unknown, UNKNOWN_CACHE_TTL_MS);
    return unknown;
  }
  const overview = await genrankGet(`/entities/${encodeURIComponent(entity.id)}/overview`);
  const diagnosis = toDiagnosis(query, entity, overview);
  try {
    await enrichMissingQuestions(entity, diagnosis);
  } catch {
    // 안 나오는 질문 조회가 실패해도 기본 진단서는 그대로 보여 준다.
    diagnosis.missingQuestions = [];
    diagnosis.unrelatedQuestions = [];
    diagnosis.appearedQuestions = diagnosis.topQuestions || [];
    diagnosis.questionInsight = null;
    diagnosis.seats = [];
    diagnosis.seatSummary = null;
  }
  cacheSet(cacheKey, diagnosis, CACHE_TTL_MS);
  return diagnosis;
}

// 가게 이름 없이 보는 이번 주 실종 신고 게시판.
// 업종 말로 종류를 찾고, 그 종류 질문의 실제 답변으로 추천 주인 강도를 계산한다.
async function board(keyword) {
  const cacheKey = `board:v4:${String(keyword || '').trim().toLowerCase()}`;
  const cached = cacheGet(cacheKey);
  if (cached) return { ...cached, cached: true };
  const search = await genrankGet('/categories', { q: keyword, limit: 50 });
  const candidates = (search.categories || []).filter((c) => c && c.key && (c.questions || 0) >= 3);
  candidates.sort((a, b) =>
    ((b.match && b.match.score) || 0) - ((a.match && a.match.score) || 0) ||
    (b.level || 0) - (a.level || 0) ||
    (b.questions || 0) - (a.questions || 0));
  const category = candidates[0];
  if (!category) {
    const empty = { found: false, keyword, seats: [], seatSummary: null };
    cacheSet(cacheKey, empty, UNKNOWN_CACHE_TTL_MS);
    return empty;
  }
  const data = await genrankGet(`/categories/${encodeURIComponent(category.key)}/questions`, { limit: 60 });
  const slugs = [...new Set((data.questions || [])
    .filter((q) => q && q.slug && q.text && (!q.status || q.status === 'active') && (q.weeks_measured || 0) > 0)
    .map((q) => q.slug))].slice(0, 24);
  const bulk = slugs.length ? await genrankGet('/questions/results', { slugs: slugs.join(',') }) : { results: [] };
  const seatResult = buildSeats(bulk.results || [], '');
  const result = {
    found: true,
    keyword,
    category: { key: category.key, name: category.name_ko || category.name || category.key, questions: category.questions || null, brands: category.brands || null },
    seats: seatResult.seats,
    seatSummary: seatResult.summary,
    allSeats: seatResult.allSeats,
    weekStart: (seatResult.seats[0] && seatResult.seats[0].weekStart) || null,
  };
  cacheSet(cacheKey, result, CACHE_TTL_MS);
  return result;
}

module.exports = {
  diagnose,
  toDiagnosis,
  aggregateAiMentions,
  buildPrescriptions,
  selectAiFocus,
  selectQuestionCategories,
  buildMissingQuestions,
  classifyMissingQuestions,
  latestWeek,
  gradeOf,
  serviceLabel,
  buildSeats,
  board,
};
