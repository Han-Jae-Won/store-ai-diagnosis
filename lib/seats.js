'use strict';

// 손님 질문(실종 전단) 계산. API 호출은 genrank.js가 맡고, 여기서는 순수 계산만 한다.
// 추천 상태는 예측이 아니라 실제 답변에서 가장 많이 나온 가게의 몫으로 정한다.

function seatState(ourCount, topShare) {
  if (ourCount > 0) return { key: 'ours', label: '찾은 추천' };
  if (topShare >= 0.6) return { key: 'solid', label: '주인 있는 추천' };
  if (topShare >= 0.35) return { key: 'shaking', label: '답이 갈리는 추천' };
  return { key: 'empty', label: '주인 없는 추천' };
}

function buildSeat(result, brand) {
  const question = (result && result.question) || {};
  const responses = (result && result.responses) || [];
  const counts = new Map();
  const domains = new Map();
  const models = new Set();
  const perAi = [];
  let evidence = '';
  let answers = 0;

  for (const response of responses) {
    if (!response || response.status === 'failed' || response.status === 'empty') continue;
    const entities = response.entities || [];
    if (!entities.length) continue;
    answers += 1;
    if (response.model_id) models.add(response.model_id);
    const first = [...entities].sort((a, b) => (a.rank || 99) - (b.rank || 99))[0];
    if (first && first.name) perAi.push({ model: response.model_id || '', name: String(first.name).trim() });
    if (!evidence && response.response_text) {
      evidence = String(response.response_text).replace(/[#>*_`]/g, '').replace(/\s+/g, ' ').trim().slice(0, 180);
    }
    const seen = new Set();
    for (const entity of entities) {
      const name = String((entity && entity.name) || '').trim();
      if (!name || seen.has(name)) continue;
      seen.add(name);
      counts.set(name, (counts.get(name) || 0) + 1);
    }
    const seenDomains = new Set();
    for (const citation of response.citations || []) {
      const domain = String((citation && citation.domain) || '').trim();
      if (!domain || seenDomains.has(domain)) continue;
      seenDomains.add(domain);
      domains.set(domain, (domains.get(domain) || 0) + 1);
    }
  }

  if (!question.slug || !question.text || answers === 0) return null;
  const ranked = [...counts.entries()]
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'ko'));
  const top = ranked[0] || { name: '', count: 0 };
  const topShare = answers ? top.count / answers : 0;
  const ourCount = counts.get(brand) || 0;
  const state = seatState(ourCount, topShare);
  const topDomains = [...domains.entries()]
    .map(([domain, count]) => ({ domain, count }))
    .sort((a, b) => b.count - a.count || a.domain.localeCompare(b.domain))
    .slice(0, 3);

  return {
    slug: question.slug,
    text: question.text,
    state: state.key,
    stateLabel: state.label,
    answers,
    modelCount: models.size,
    distinctBrands: ranked.length,
    topBrand: top.name,
    topCount: top.count,
    topShare,
    ourCount,
    topDomains,
    perAi: perAi.slice(0, 8),
    evidence,
    weekStart: result.week_start || null,
  };
}

function buildSeats(results, brand) {
  const seats = (results || []).map((result) => buildSeat(result, brand)).filter((seat) => seat && seat.answers >= 3);
  const summary = { empty: 0, shaking: 0, solid: 0, ours: 0, total: seats.length };
  for (const seat of seats) summary[seat.state] += 1;

  // 노릴 자리는 우리가 빠졌고, 주인 몫이 낮고, 여러 가게가 섞여 나오는 질문부터다.
  const order = { empty: 0, shaking: 1, solid: 2, ours: 3 };
  const ranked = [...seats].sort((a, b) =>
    order[a.state] - order[b.state] ||
    a.topShare - b.topShare ||
    b.distinctBrands - a.distinctBrands ||
    b.answers - a.answers ||
    a.text.localeCompare(b.text, 'ko'));

  // 카드 3장은 서로 다른 상태를 보여 주되, 주인 없는 추천와 답이 갈리는 추천를 먼저 채운다.
  const picked = [];
  for (const key of ['empty', 'shaking', 'solid', 'ours']) {
    const seat = ranked.find((item) => item.state === key && !picked.includes(item));
    if (seat) picked.push(seat);
    if (picked.length === 3) break;
  }
  for (const seat of ranked) {
    if (picked.length === 3) break;
    if (!picked.includes(seat)) picked.push(seat);
  }
  return { seats: picked, summary, allSeats: ranked.slice(0, 16) };
}

module.exports = { buildSeat, buildSeats, seatState };
