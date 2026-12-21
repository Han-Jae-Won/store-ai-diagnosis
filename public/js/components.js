// 결과 화면에서 반복해 쓰는 작은 조각들.
import { escapeHtml, weekLabel, personaOf, snapshotOf } from './format.js';

export function trafficLight(level) {
  const on = (n) => (level === n ? ` class="on-${n}"` : '');
  return `<div class="traffic" aria-hidden="true"><span${on('red')}></span><span${on('yellow')}></span><span${on('green')}></span></div>`;
}

export function metricLine(label, value) {
  return `<div class="effect-metric"><span>${escapeHtml(label)}</span><strong>${escapeHtml(value)}</strong></div>`;
}

export function jumpNav(data, rivalData) {
  const row = (brand, anchor) => `<div class="jump-row"><strong>${escapeHtml(brand)}</strong>
    <button type="button" data-jump="empty-seats">실종 전단</button>
    <button type="button" data-jump="content-pack">소개 글</button>
    <button type="button" data-jump="one-page-report">정리</button>
    <button type="button" data-jump="customer-question">손님 질문</button>
    <button type="button" data-jump="${anchor}-questions">빠진 질문</button>
    <button type="button" class="expert-jump" data-jump="${anchor}-ai">AI별</button>
    <button type="button" data-jump="${anchor}-prescription">먼저 할 일</button>
    <button type="button" data-jump="${anchor}-effect">변화</button></div>`;
  return `<nav class="jump-nav" aria-label="진단 결과 바로가기">${row(data.brand, 'main')}${rivalData && rivalData.found ? row(rivalData.brand, 'rival') : ''}</nav>`;
}

export function summaryText(data, rivalData) {
  const snap = snapshotOf(data);
  const lines = [
    `${data.brand}의 실종 전단`,
    `${personaOf(data)} · ${data.grade.label}`,
    `나온 비율 ${Math.round(data.inclusionRate * 100)}% · 가장 좋은 순위 ${snap.bestRank ? `${snap.bestCategory} ${snap.bestRank}위` : '없음'} · 안 나오는 질문 ${snap.missingCount == null ? '확인 중' : `${snap.missingCount}개`}`,
  ];
  if ((data.missingQuestions || [])[0]) lines.push(`먼저 채울 질문: “${data.missingQuestions[0].text}”`);
  if ((data.prescriptions || [])[0]) lines.push(`이번 주 할 일: ${data.prescriptions[0].title}`);
  if (rivalData && rivalData.found) lines.push(`vs ${rivalData.brand}: 나온 비율 ${Math.round(rivalData.inclusionRate * 100)}%`);
  lines.push(`${data.weekStart ? `${weekLabel(data.weekStart)} 주 확인 · ` : ''}출처: GenRank.com`);
  lines.push(location.href);
  return lines.join('\n');
}

export function onePageReport(data, rivalData) {
  const snap = snapshotOf(data);
  const missing = (data.missingQuestions || []).slice(0, 2);
  const actions = (data.prescriptions || []).slice(0, 3);
  return `<article class="card one-page-report" id="one-page-report">
    <div class="report-head"><div><p class="report-kicker">한 장 정리</p>
      <h2>${escapeHtml(data.brand)} 결과 한눈에 보기</h2></div>
      <button type="button" class="report-print" id="print-report">인쇄·PDF 저장</button></div>
    <p class="report-conclusion"><strong>${escapeHtml(personaOf(data))}</strong> · ${escapeHtml(data.headline || data.grade.label)}</p>
    <div class="report-numbers">
      <div><span>AI 답에 나온 비율</span><strong>${Math.round(data.inclusionRate * 100)}%</strong></div>
      <div><span>가장 좋은 순위</span><strong>${snap.bestRank ? `${snap.bestRank}위` : '없음'}</strong></div>
      <div><span>안 나오는 질문</span><strong>${snap.missingCount == null ? '확인 중' : `${snap.missingCount}개`}</strong></div>
      <div><span>먼저 챙길 AI</span><strong>${snap.weakestAi ? escapeHtml(snap.weakestAi.label) : '없음'}</strong></div>
    </div>
    <div class="report-columns">
      <section><h3>아직 안 나오는 질문</h3>${missing.length ? `<ul>${missing.map((q) => `<li>“${escapeHtml(q.text)}”</li>`).join('')}</ul>` : '<p>빠진 질문이 없어요.</p>'}</section>
      <section><h3>먼저 할 일 3가지</h3><ol>${actions.map((a) => `<li>${escapeHtml(a.title)}</li>`).join('')}</ol></section>
    </div>
    ${rivalData && rivalData.found ? `<p class="report-rival">${escapeHtml(rivalData.brand)}와 비교하면 나온 비율은 ${Math.round(data.inclusionRate * 100)}% 대 ${Math.round(rivalData.inclusionRate * 100)}%예요.</p>` : ''}
    <p class="report-foot">${data.weekStart ? `${escapeHtml(weekLabel(data.weekStart))} 주 확인 · ` : ''}${data.nextWeekStart ? `다음 확인은 ${escapeHtml(weekLabel(data.nextWeekStart))} 주 · ` : ''}출처: GenRank.com</p>
  </article>`;
}


const QUESTION_STOP_WORDS = new Set(['추천', '추천해', '맛있는', '어디', '좋은', '가장', '가게', '해줘', '중에', '거', '것']);
function questionTokens(text) {
  return [...new Set(String(text || '').toLowerCase().replace(/[?.,!]/g, ' ').split(/\s+/)
    .map((word) => word.replace(/(은|는|이|가|을|를|에|에서|으로|로|와|과)$/, ''))
    .filter((word) => word.length >= 2 && !QUESTION_STOP_WORDS.has(word)))];
}
export function matchCustomerQuestion(data, query) {
  const queryTokens = questionTokens(query);
  const candidates = [
    ...(data.appearedQuestions || data.topQuestions || []).map((q) => ({ ...q, state: 'appears' })),
    ...(data.missingQuestions || []).map((q) => ({ ...q, state: 'missing' })),
    ...(data.unrelatedQuestions || []).map((q) => ({ ...q, state: 'unrelated' })),
  ];
  let best = null;
  for (const candidate of candidates) {
    const tokens = questionTokens(candidate.text);
    const overlap = queryTokens.filter((token) => tokens.some((t) => t.includes(token) || token.includes(t)));
    const score = queryTokens.length ? overlap.length / queryTokens.length : 0;
    if (!best || score > best.score) best = { ...candidate, score, overlap };
  }
  return best && best.score >= 0.34 ? best : null;
}
export function customerQuestionCard(data) {
  const examples = [...(data.missingQuestions || []), ...(data.appearedQuestions || [])].slice(0, 3);
  return `<article class="card customer-question-card" id="customer-question">
    <p class="report-kicker">이름 진단에서 한 걸음 더</p>
    <h2>손님 질문으로 시험해 보기</h2>
    <p class="card-help">손님이 실제로 물을 법한 말을 넣어 보세요. 실제 확인한 질문 중 가장 가까운 것과 맞춰, 지금 나오는지 안 나오는지 알려 드려요.</p>
    <div class="customer-question-form">
      <input id="customer-question-input" type="text" maxlength="100" placeholder="예: 산미 적고 고소한 원두 추천해 줘" aria-label="손님 질문">
      <button type="button" id="customer-question-button">시험하기</button>
    </div>
    ${examples.length ? `<div class="tag-list customer-examples">${examples.map((q) => `<button type="button" class="chip" data-customer-example="${escapeHtml(q.text)}">${escapeHtml(q.text)}</button>`).join('')}</div>` : ''}
    <div id="customer-question-result" aria-live="polite"></div>
  </article>`;
}
export function questionBattle(a, b) {
  const aAppears = new Map((a.appearedQuestions || []).map((q) => [q.slug, q]));
  const bAppears = new Map((b.appearedQuestions || []).map((q) => [q.slug, q]));
  const aMissing = new Map((a.missingQuestions || []).map((q) => [q.slug, q]));
  const bMissing = new Map((b.missingQuestions || []).map((q) => [q.slug, q]));
  const lost = [...aMissing.values()].filter((q) => bAppears.has(q.slug));
  const kept = [...aAppears.values()].filter((q) => bMissing.has(q.slug));
  if (!lost.length && !kept.length) return '';
  const list = (items, empty) => items.length
    ? `<ul>${items.slice(0, 3).map((q) => `<li>“${escapeHtml(q.text)}”</li>`).join('')}</ul>`
    : `<p>${empty}</p>`;
  return `<div class="question-battle">
    <h3>손님 질문 싸움</h3>
    <div class="report-columns">
      <section><h4>${escapeHtml(b.brand)}는 나오고 ${escapeHtml(a.brand)}는 빠진 자리</h4>${list(lost, '확인된 빼앗긴 자리가 없어요.')}</section>
      <section><h4>${escapeHtml(a.brand)}만 찾은 추천</h4>${list(kept, '확인된 찾은 추천가 없어요.')}</section>
    </div>
  </div>`;
}


export function modeSwitch(mode) {
  return `<div class="mode-switch" role="group" aria-label="보기 방식">
    <button type="button" data-view-mode="easy" aria-pressed="${mode === 'easy'}">쉽게 보기<span>결론과 할 일만</span></button>
    <button type="button" data-view-mode="expert" aria-pressed="${mode === 'expert'}">자세히 보기<span>숫자와 근거까지</span></button>
  </div>`;
}

export function contentPackItems(data) {
  return (data.missingQuestions || []).slice(0, 3).map((q) => {
    const question = q.text.replace(/[?？]$/, '');
    return {
      question: q.text,
      title: `${question}, ${data.brand}는 이렇게 답합니다`,
      body: `[질문] ${q.text}\n[한 줄 답] ${data.brand}의 답은 ___입니다.\n[이유 3가지] 1) ___ 2) ___ 3) ___\n[확인할 정보] 위치·영업시간·대표 상품·가격은 ___입니다.\n[마무리] 궁금한 점은 ___로 문의해 주세요.`,
    };
  });
}
export function contentPackCard(data) {
  const items = contentPackItems(data);
  if (!items.length) return '';
  return `<article class="card content-pack-card" id="content-pack">
    <p class="report-kicker">순위표에서 끝나지 않게</p>
    <h2>이번 주 소개 글 틀</h2>
    <p class="card-help">안 나오는 질문마다 사장님이 바로 채워 올릴 수 있는 제목과 답안 틀을 만들었어요. 빈칸만 채워 복사해 쓰세요.</p>
    ${items.map((item, i) => `<div class="prescription"><span class="prescription-number">${i + 1}</span><div>
      <h3>${escapeHtml(item.title)}</h3>
      <p>빠진 질문: “${escapeHtml(item.question)}”</p>
      <button type="button" class="chip" data-copy-pack="${i}">제목과 답안 틀 복사</button>
    </div></div>`).join('')}
  </article>`;
}

export function challengeStamp(data) {
  let saved = null;
  try { saved = JSON.parse(localStorage.getItem('seat-challenge') || 'null'); } catch { saved = null; }
  if (!saved || saved.brand !== data.brand) return '';
  const appeared = [...(data.seats || []), ...(data.allSeats || [])].some((q) => q.slug === saved.slug && (q.ourCount || 0) > 0);
  const sameWeek = saved.weekStart && saved.weekStart === data.weekStart;
  const stamp = appeared ? '찾았어요' : sameWeek ? '찾는 중' : '아직 못 찾았어요';
  const note = appeared
    ? `“${saved.text}” 답변에 ${data.brand}가 나왔어요.`
    : sameWeek
      ? `“${saved.text}” 자리에 찾는 중이에요. 다음 확인 주에 도장이 찍혀요.`
      : `“${saved.text}” 답변에 아직 ${data.brand}가 없어요. 소개 글 틀부터 다시 채워 보세요.`;
  return `<div class="stamp stamp-${appeared ? 'success' : sameWeek ? 'doing' : 'yet'}"><strong>${stamp}</strong><span>${escapeHtml(note)}</span></div>`;
}


export function chairRow(seat) {
  const perAi = seat.perAi || [];
  if (!perAi.length) return '';
  return `<div class="chair-row" aria-label="AI마다 지목한 이름">${perAi.map((item) =>
    `<span class="mini-chair" title="${escapeHtml(item.name)}"><span aria-hidden="true">🔎</span><small>${escapeHtml(item.name)}</small></span>`).join('')}</div>
    <p class="seat-meta">AI마다 지목한 이름이에요. 이름이 제각각이면 아직 주인이 정해지지 않은 추천이에요.</p>`;
}
export function seatMap(allSeats) {
  const seats = allSeats || [];
  if (seats.length < 4) return '';
  return `<div class="seat-map" aria-label="질문 추천 지도">${seats.map((seat) =>
    `<span class="map-seat map-${escapeHtml(seat.state)}" title="${escapeHtml(seat.stateLabel)} · ${escapeHtml(seat.text)}">🔎<small>${escapeHtml(seat.stateLabel.replace(' 자리',''))}</small></span>`).join('')}</div>
    <p class="seat-meta">추천 지도예요. 노란 표지가 주인 없는 추천, 파란 표지가 답이 갈리는 추천예요.</p>`;
}

export function seatCard(data) {
  const seats = data.seats || [];
  if (!seats.length) return '';
  const summary = data.seatSummary || {};
  const summaryText = summary.total
    ? `확인한 손님 질문 ${summary.total}개 중 주인 없는 추천 ${summary.empty || 0}개, 답이 갈리는 추천 ${summary.shaking || 0}개, 주인 있는 추천 ${summary.solid || 0}개, 찾은 추천 ${summary.ours || 0}개예요.`
    : '';
  const cards = seats.map((seat, i) => {
    const pct = Math.round((seat.topShare || 0) * 100);
    const owner = seat.state === 'ours'
      ? `${escapeHtml(data.brand)}가 답변 ${seat.answers}개 중 ${seat.ourCount}개에 나와요.`
      : seat.topBrand
        ? `지금 가장 많이 나온 이름은 ${escapeHtml(seat.topBrand)}예요. 답변 ${seat.answers}개 중 ${seat.topCount}개, ${pct}%예요.`
        : `답변 ${seat.answers}개를 확인했어요.`;
    const domains = (seat.topDomains || []).map((d) => d.domain).join(' · ');
    return `<article class="seat seat-${escapeHtml(seat.state)}">
      <div class="seat-head"><span class="seat-state">${escapeHtml(seat.stateLabel)}</span><span class="seat-chair" aria-hidden="true">🔎</span></div>
      <h3>“${escapeHtml(seat.text)}”</h3>
      <p>${owner}</p>
      <p class="seat-meta">이 질문에 나온 이름 ${seat.distinctBrands}개 · AI ${seat.modelCount || '-'}곳 답변 기준</p>
      ${chairRow(seat)}
      ${seat.evidence ? `<details class="evidence-scene"><summary>실제 답변 장면 보기</summary><p>“${escapeHtml(seat.evidence)}…”</p></details>` : ''}
      ${domains ? `<p class="seat-meta">AI가 참고한 곳: ${escapeHtml(domains)}</p>` : ''}
      <button type="button" class="seat-pick" data-seat-pick="${i}">${seat.state === 'ours' ? '이 추천 지키기' : '이 질문에 전단 붙이기'}</button>
    </article>`;
  }).join('');
  const missingCount = summary.total ? Math.max(0, summary.total - (summary.ours || 0)) : 0;
  const conclusion = summary.total
    ? missingCount
      ? `${escapeHtml(data.brand)}는 확인한 손님 질문 ${summary.total}개 중 ${missingCount}개에서 사라졌어요.`
      : `${escapeHtml(data.brand)}는 확인한 손님 질문 ${summary.total}개 모두에 나왔어요.`
    : '';
  return `<article class="card seat-card" id="empty-seats">
    <p class="report-kicker">이번 주 실종 전단</p>
    ${conclusion ? `<p class="missing-conclusion">${conclusion}</p>` : ''}
    <h2>${escapeHtml(data.brand)}가 사라진 질문 하나를 고르세요</h2>
    <p class="card-help">손님 질문마다 실제 AI 답변을 세어, 우리 가게가 사라진 질문부터 보여 줘요. ${escapeHtml(summaryText)}</p>
    ${challengeStamp(data)}
    ${seatMap(data.allSeats)}
    <div class="seat-grid">${cards}</div>
    <div id="challenge-box" aria-live="polite"></div>
  </article>`;
}

export function challengeHtml(data, seat) {
  const question = seat.text.replace(/[?？]$/, '');
  const title = `${question}, ${data.brand}는 이렇게 답합니다`;
  const domains = (seat.topDomains || []).map((d) => d.domain).join(', ');
  const next = data.nextWeekStart ? `${weekLabel(data.nextWeekStart)} 주` : '다음 확인 주';
  const win = seat.state === 'ours'
    ? `${next}에도 이 질문 답변에 ${data.brand}가 나오면 계속 찾은 거예요.`
    : `${next}에 이 질문 답변에 ${data.brand}가 한 번이라도 나오면 다시 나타난 거예요.`;
  return `<section class="challenge">
    <p class="report-kicker">찾기 전단</p>
    <h3>${escapeHtml(data.brand)}를 찾습니다</h3>
    <p class="challenge-question">“${escapeHtml(seat.text)}”</p>
    <ol>
      <li><strong>소개 글 제목:</strong> ${escapeHtml(title)}</li>
      <li><strong>답안 틀:</strong> 한 줄 답, 이유 3가지, 위치·영업시간·대표 상품·가격, 문의 방법을 채우세요.</li>
      ${domains ? `<li><strong>AI가 참고한 곳:</strong> ${escapeHtml(domains)}에 우리 정보가 정확한지 확인하세요.</li>` : ''}
      <li><strong>찾았는지 보는 기준:</strong> ${escapeHtml(win)}</li>
    </ol>
    <button type="button" class="seat-pick" data-copy-challenge>찾기 전단 복사</button>
    <button type="button" class="seat-pick poster-button" data-poster-challenge>찾기 전단 그림 저장</button>
    <p class="trend-caption">${data.weekStart ? `${escapeHtml(weekLabel(data.weekStart))} 주 확인 · ` : ''}출처: GenRank.com</p>
  </section>`;
}

export function challengeText(data, seat) {
  const question = seat.text.replace(/[?？]$/, '');
  return [
    `${data.brand}의 이번 주 AI 추천 실종 전단`,
    `사라진 질문: “${seat.text}” (${seat.stateLabel})`,
    seat.topBrand && seat.state !== 'ours' ? `지금 가장 많이 나온 이름: ${seat.topBrand} · 답변 ${seat.answers}개 중 ${seat.topCount}개` : '',
    `소개 글 제목: ${question}, ${data.brand}는 이렇게 답합니다`,
    '답안 틀: 한 줄 답 / 이유 3가지 / 위치·영업시간·대표 상품·가격 / 문의 방법',
    `${data.weekStart ? `${weekLabel(data.weekStart)} 주 확인 · ` : ''}출처: GenRank.com`,
    location.href,
  ].filter(Boolean).join('\n');
}
