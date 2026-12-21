'use strict';

// 질문 하나의 결과(/questions/{slug}/results)를 화면에 쓰기 좋은 모양으로 줄이는 순수 계산.
// AI 여섯 곳이 각각 어떤 가게를 꼽았는지, 어디를 참고했는지, 4주 동안 누가 자주 나왔는지를 만든다.

const { serviceLabel } = require('./ai');

// 말풍선에는 같은 회사의 다른 AI도 따로 보여 준다(네이버 AI 브리핑과 AI탭은 답이 다르다).
function answerLabel(modelId) {
  const id = String(modelId || '').toLowerCase();
  if (id.includes('naver-ai-overview') || id.includes('naver-ai-briefing')) return '네이버 AI 브리핑';
  if (id.includes('naver-ai-mode') || id.includes('naver-ai-tab')) return '네이버 AI탭';
  if (id.includes('google-ai-overview')) return '구글 AI 개요';
  if (id.includes('google-ai-mode')) return '구글 AI 모드';
  return serviceLabel(modelId);
}

// 손님에게 익숙한 순서로 말풍선을 놓는다.
const ANSWER_ORDER = ['네이버 AI 브리핑', '네이버 AI탭', 'ChatGPT', '구글 AI 개요', 'Gemini', 'Claude', '구글 AI 모드', 'Copilot'];
function orderOf(label) {
  const i = ANSWER_ORDER.indexOf(label);
  return i === -1 ? ANSWER_ORDER.length : i;
}

// 가게가 아닌 이름(예약 서비스·지도 앱)은 대신 나온 가게 목록에서 뺀다.
const NOT_A_PLACE = /^(네이버|카카오|구글|다음)\s?(예약|지도|플레이스|맵)$|^(배달의민족|요기요|쿠팡이츠|캐치테이블|테이블링|야놀자|여기어때|당근)$/;
function isPlace(name) {
  return Boolean(name) && !NOT_A_PLACE.test(String(name).trim());
}

const SOURCE_TYPE_LABEL = {
  portal: '포털·블로그',
  directory: '지도·비교 사이트',
  community: '커뮤니티',
  social: 'SNS·영상',
  shopping: '쇼핑몰',
  news: '언론',
  public: '공공기관',
  official: '공식 사이트',
  encyclopedia: '백과',
  other: '기타 사이트',
};

// 도메인을 사장님이 아는 이름으로 바꾸고, 거기서 할 일을 붙인다.
function sourcePlace(domain) {
  const d = String(domain || '').toLowerCase().replace(/^www\./, '');
  if (/(^|\.)map\.naver\.com$|place\.naver\.com$/.test(d)) return { name: '네이버 플레이스', todo: '가게 정보(영업시간·메뉴·사진)를 최신으로 채우고 소개글을 써 두세요.' };
  if (/blog\.naver\.com$/.test(d)) return { name: '네이버 블로그', todo: '가게 소개 글을 쓰거나, 손님 후기 글이 있는지 확인하세요.' };
  if (/cafe\.naver\.com$/.test(d)) return { name: '네이버 카페', todo: '동네 카페에 우리 가게 이야기가 있는지 보고, 질문 글에 정확한 정보로 답하세요.' };
  if (/kin\.naver\.com$/.test(d)) return { name: '네이버 지식iN', todo: '이 업종 질문에 가게 이름을 밝히고 정확하게 답하세요.' };
  if (/(^|\.)naver\.com$/.test(d)) return { name: '네이버', todo: '네이버 검색에 잡히는 가게 정보가 맞는지 확인하세요.' };
  if (/(^|\.)kakao\.com$|daum\.net$/.test(d)) return { name: '카카오맵·다음', todo: '카카오맵 가게 정보를 등록하고 최신으로 고치세요.' };
  if (/instagram\.com$/.test(d)) return { name: '인스타그램', todo: '가게 계정 소개에 위치·대표 메뉴를 적고 꾸준히 올리세요.' };
  if (/youtube\.com$|youtu\.be$/.test(d)) return { name: '유튜브', todo: '가게를 다룬 영상이 있는지 보고, 짧은 소개 영상을 올려 보세요.' };
  if (/google\.[a-z.]+$/.test(d)) return { name: '구글', todo: '구글 비즈니스 프로필을 등록하고 정보를 맞추세요.' };
  return { name: d, todo: '이 사이트에 우리 가게가 올라가 있는지, 정보가 맞는지 확인하세요.' };
}

function simplifyCitations(citations, limit = 4) {
  const seen = new Set();
  const out = [];
  for (const c of citations || []) {
    const domain = String(c && c.domain || '').replace(/^www\./, '');
    if (!domain || domain === 'genrank.com') continue;
    const place = sourcePlace(domain);
    if (seen.has(place.name)) continue;
    seen.add(place.name);
    out.push({ domain, place: place.name, todo: place.todo, type: c.type || 'other' });
    if (out.length >= limit) break;
  }
  return out;
}

// AI마다 그 주에 꼽은 가게와 참고한 곳.
function simplifyAnswers(results, nameLimit = 8) {
  const byLabel = new Map();
  for (const r of (results && results.responses) || []) {
    const label = answerLabel(r.model_id);
    // 같은 서비스의 다른 경로가 있으면 실제로 답한 쪽을 남긴다.
    const prev = byLabel.get(label);
    const names = (r.entities || [])
      .filter((e) => e && e.name && isPlace(e.name))
      .sort((a, b) => (a.rank ?? 99) - (b.rank ?? 99))
      .slice(0, nameLimit)
      .map((e) => ({ id: e.id || null, name: e.name, rank: e.rank ?? null }));
    const row = {
      ai: label,
      ok: r.status === 'ok' || r.status === undefined,
      names,
      citations: simplifyCitations(r.citations),
    };
    if (!prev || (!prev.names.length && row.names.length)) byLabel.set(label, row);
  }
  return [...byLabel.values()].sort((a, b) => orderOf(a.ai) - orderOf(b.ai));
}

// 4주 누적으로 가게마다 몇 곳의 AI가 몇 번 꼽았는지 센다.
function placesFromResults(results, limit = 8) {
  const names = new Map();
  for (const e of (results && results.entities) || []) if (e && e.id && e.name) names.set(e.id, e.name);
  for (const r of (results && results.responses) || []) {
    for (const e of r.entities || []) if (e && e.id && e.name && !names.has(e.id)) names.set(e.id, e.name);
  }
  const rows = new Map();
  const cells = (results && results.cells_4w && results.cells_4w.cells) || [];
  for (const cell of cells) {
    const name = names.get(cell.entity_id);
    if (!name || !isPlace(name) || !(cell.mentions > 0)) continue;
    const row = rows.get(cell.entity_id) || { id: cell.entity_id, name, mentions: 0, ais: new Set(), bestRank: null };
    row.mentions += cell.mentions;
    row.ais.add(answerLabel(cell.model_id));
    if (cell.mean_rank != null && (row.bestRank == null || cell.mean_rank < row.bestRank)) row.bestRank = cell.mean_rank;
    rows.set(cell.entity_id, row);
  }
  // 4주 집계가 없으면 그 주 답만으로 센다.
  if (!rows.size) {
    for (const answer of simplifyAnswers(results, 20)) {
      for (const n of answer.names) {
        const key = n.id || n.name;
        const row = rows.get(key) || { id: n.id, name: n.name, mentions: 0, ais: new Set(), bestRank: null };
        row.mentions += 1;
        row.ais.add(answer.ai);
        if (n.rank != null && (row.bestRank == null || n.rank < row.bestRank)) row.bestRank = n.rank;
        rows.set(key, row);
      }
    }
  }
  return [...rows.values()]
    .map((r) => ({ id: r.id, name: r.name, mentions: r.mentions, aiCount: r.ais.size, ais: [...r.ais], bestRank: r.bestRank == null ? null : Math.round(r.bestRank) }))
    .sort((a, b) => b.aiCount - a.aiCount || b.mentions - a.mentions || (a.bestRank ?? 99) - (b.bestRank ?? 99))
    .slice(0, limit);
}

// 그 주 답들이 참고한 곳을 사이트별로 모은다.
function sourcesFromResults(results, limit = 6) {
  const rows = new Map();
  for (const r of (results && results.responses) || []) {
    const label = answerLabel(r.model_id);
    const seenInAnswer = new Set();
    for (const c of r.citations || []) {
      const raw = String(c && c.domain || '').replace(/^www\./, '');
      if (!raw || raw === 'genrank.com') continue;
      const place = sourcePlace(raw);
      if (seenInAnswer.has(place.name)) continue;
      seenInAnswer.add(place.name);
      const row = rows.get(place.name) || { name: place.name, todo: place.todo, type: c.type || 'other', answers: 0, ais: new Set() };
      row.answers += 1;
      row.ais.add(label);
      rows.set(place.name, row);
    }
  }
  return [...rows.values()]
    .map((r) => ({ name: r.name, todo: r.todo, type: r.type, typeLabel: SOURCE_TYPE_LABEL[r.type] || '기타 사이트', answers: r.answers, ais: [...r.ais] }))
    .sort((a, b) => b.answers - a.answers || a.name.localeCompare(b.name))
    .slice(0, limit);
}

function questionView(results) {
  const q = (results && results.question) || {};
  return {
    slug: q.slug || '',
    text: q.text || '',
    weekStart: (results && (results.week_start || (results.meta && results.meta.week_start))) || null,
    answers: simplifyAnswers(results),
  };
}

module.exports = {
  answerLabel,
  isPlace,
  sourcePlace,
  simplifyAnswers,
  placesFromResults,
  sourcesFromResults,
  questionView,
};
