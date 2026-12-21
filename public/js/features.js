// 진단 흐름 안에 들어가는 기능들:
// 손님 말 시험의 AI 대답, 옆 가게가 이긴 질문, 동네·업종으로 보기, 소개글 초안, 다시 온 사람 안내.
import { escapeHtml, weekTag, weekLabel, snapshotOf, josa } from './format.js';
import { loadPlan } from './storage.js';

// ---------- 공통 ----------
export async function getJson(url) {
  let response;
  try {
    response = await fetch(url, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(20000) });
  } catch {
    throw new Error('연결이 원활하지 않아요. 잠시 뒤 다시 시도해 주세요.');
  }
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body.error || '확인 자료를 불러오지 못했어요. 잠시 뒤 다시 시도해 주세요.');
  return body;
}
function norm(text) { return String(text || '').toLowerCase().replace(/[\s·.,()\-_'"’]/g, ''); }
// 응답 속 가게 이름이 우리 가게인지: id가 같거나, 이름이 서로를 포함하면 같은 가게로 본다.
export function isSameStore(item, store) {
  if (!item || !store) return false;
  if (store.entityId && item.id && store.entityId === item.id) return true;
  const a = norm(item.name); const b = norm(store.brand || store.name);
  return a.length >= 2 && b.length >= 2 && (a === b || a.includes(b) || b.includes(a));
}
function loadingNote(text) { return `<p class="inline-loading" role="status"><span class="spinner" aria-hidden="true"></span>${escapeHtml(text)}</p>`; }
function errorNote(message, retryId) {
  return `<div class="inline-error"><p>${escapeHtml(message)}</p>${retryId ? `<button type="button" class="retry small" id="${retryId}">다시 불러오기</button>` : ''}</div>`;
}

// ---------- AI 여섯 명의 대답 ----------
export function answerBubbles(answers, store, { limit = 5 } = {}) {
  const list = answers || [];
  if (!list.length) return '<p class="empty-note">이 질문의 AI 답을 아직 불러오지 못했어요.</p>';
  const rows = list.map((a) => {
    const mine = a.names.find((n) => isSameStore(n, store));
    const shown = a.names.slice(0, limit);
    if (mine && !shown.includes(mine)) shown.push(mine);
    const names = shown.map((n) => {
      const ours = n === mine;
      return `<li${ours ? ' class="is-ours"' : ''}><span class="n-rank">${n.rank ?? '·'}</span>${ours ? '<mark>' : ''}${escapeHtml(n.name)}${ours ? '</mark>' : ''}</li>`;
    }).join('');
    const more = a.names.length > shown.length ? `<li class="n-more">외 ${a.names.length - shown.length}곳</li>` : '';
    const verdict = !a.names.length
      ? '가게를 꼽지 않고 되묻거나 일반 안내만 했어요'
      : mine ? `${escapeHtml(store.brand || store.name)} ${mine.rank ? `${mine.rank}번째로 꼽음` : '꼽음'}` : `${escapeHtml(josa(store.brand || store.name, '은/는'))} 안 나왔어요`;
    return `<div class="bubble${mine ? ' is-ours' : ''}${a.names.length ? '' : ' is-empty'}">
      <span class="bubble-ai">${escapeHtml(a.ai)}</span>
      ${a.names.length ? `<ol class="bubble-names">${names}${more}</ol>` : ''}
      <p class="bubble-verdict">${mine ? '✔ ' : ''}${verdict}</p></div>`;
  }).join('');
  const hit = list.filter((a) => a.names.some((n) => isSameStore(n, store))).length;
  const head = `<p class="bubbles-summary"><strong>AI ${list.length}곳 중 ${hit}곳</strong>이 ${escapeHtml(josa(store.brand || store.name, '을/를'))} 꼽았어요${hit === 0 ? '. 아래 가게들이 그 자리에 대신 나왔어요.' : '.'}</p>`;
  return `${head}<div class="bubbles">${rows}</div>`;
}

export async function fillAnswers(box, slug, store, weekStart) {
  box.innerHTML = loadingNote('AI들이 이 질문에 어떻게 답했는지 불러오는 중이에요…');
  try {
    const { questions } = await getJson(`/api/questions?slugs=${encodeURIComponent(slug)}`);
    const q = questions[0];
    box.innerHTML = `<h3 class="question-subtitle">AI ${q.answers.length}곳은 이렇게 답했어요</h3>
      ${answerBubbles(q.answers, store)}
      <p class="trend-caption">이 질문의 최근 측정: ${escapeHtml(weekTag(q.weekStart || weekStart) || '확인 중')} · 숫자는 그 AI가 꼽은 순서 · 출처: GenRank.com</p>
      ${q.answers.length ? '<button type="button" class="share-answers">📤 이 결과를 이미지로 공유하기</button>' : ''}`;
    box.querySelector('.share-answers')?.addEventListener('click', async (e) => {
      const button = e.currentTarget;
      const canvas = answerCardCanvas({ question: q.text, answers: q.answers, store, weekStart: q.weekStart || weekStart });
      const result = await shareCanvas(canvas, `${store.brand || store.name}-AI-답-비교.png`, `AI ${q.answers.length}곳에 물어봤더니`);
      button.textContent = result === 'saved' ? '이미지를 저장했어요 ✓' : result === 'shared' ? '공유했어요 ✓' : '📤 이 결과를 이미지로 공유하기';
    });
  } catch (e) {
    const id = `retry-${slug.replace(/[^a-z0-9]/gi, '')}`;
    box.innerHTML = errorNote(e.message, id);
    document.getElementById(id)?.addEventListener('click', () => fillAnswers(box, slug, store, weekStart));
  }
}

// ---------- 옆 가게가 이긴 질문 ----------
function appearedSlugs(d) {
  const set = new Set((d.appearedQuestions || []).map((q) => q.slug));
  for (const q of d.topQuestions || []) if (q.appears && q.slug) set.add(q.slug);
  return set;
}
export function battleQuestions(ours, rival) {
  const ourSet = appearedSlugs(ours);
  const rivalSet = appearedSlugs(rival);
  const ourMissing = new Set((ours.missingQuestions || []).map((q) => q.slug));
  const rivalQs = [...(rival.appearedQuestions || []), ...(rival.topQuestions || []).filter((q) => q.appears)];
  const seen = new Set();
  // 우리 가게가 순위에 든 업종 이름. 옆 가게가 여러 업종에 걸친 큰 가게여도 우리와 상관있는 질문을 먼저 본다.
  const ourCategories = new Set((ours.categories || []).filter((c) => c.rank).map((c) => c.name));
  const relevance = (q) => (ourMissing.has(q.slug) ? 2 : q.categoryName && ourCategories.has(q.categoryName) ? 1 : 0);
  const lost = rivalQs.filter((q) => q.slug && !ourSet.has(q.slug) && !seen.has(q.slug) && seen.add(q.slug))
    .map((q) => ({ ...q, relevant: relevance(q) > 0, score: relevance(q) }))
    .sort((a, b) => b.score - a.score);
  const keptSeen = new Set();
  const kept = [...(ours.appearedQuestions || [])].filter((q) => q.slug && !rivalSet.has(q.slug) && !keptSeen.has(q.slug) && keptSeen.add(q.slug));
  return { lost, kept };
}
export function battleCard(ours, rival) {
  const { lost, kept } = battleQuestions(ours, rival);
  const relevantCount = lost.filter((q) => q.relevant).length;
  const top = (relevantCount ? lost.filter((q) => q.relevant) : lost).slice(0, 3);
  const keptLine = kept.length
    ? `<p class="battle-kept">반대로 <strong>${escapeHtml(ours.brand)}만 나오는 질문</strong>도 ${kept.length}개 있어요. 예: “${escapeHtml(kept[0].text)}”</p>` : '';
  if (!top.length) {
    return `<article class="card battle-card" id="battle"><p class="report-kicker">질문 자리 싸움</p><h2>${escapeHtml(rival.brand)}에게 빼앗긴 질문</h2>
      <p class="empty-note">${escapeHtml(rival.brand)}만 나오고 ${escapeHtml(josa(ours.brand, '은/는'))} 빠진 질문은 확인되지 않았어요.</p>${keptLine}</article>`;
  }
  const items = top.map((q, i) => `<li class="battle-q" data-battle-slug="${escapeHtml(q.slug)}">
      <p class="battle-text"><span class="battle-no">${i + 1}</span>“${escapeHtml(q.text)}”</p>
      <div class="battle-detail" id="battle-detail-${i}">${loadingNote('어느 AI가 꼽았는지 확인하는 중…')}</div></li>`).join('');
  return `<article class="card battle-card" id="battle"><p class="report-kicker">질문 자리 싸움</p>
    <h2>${relevantCount ? '우리 업종에서 ' : ''}${escapeHtml(josa(rival.brand, '이/가'))} 이긴 질문 ${relevantCount || lost.length}개</h2>
    ${relevantCount && lost.length > relevantCount ? `<p class="battle-kept">다른 업종 질문 ${lost.length - relevantCount}개는 우리 가게와 거리가 있어 뺐어요.</p>` : ''}
    ${!relevantCount ? `<p class="battle-note">✔ <strong>우리 업종 질문에서 빼앗긴 자리는 없어요.</strong> 아래는 ${escapeHtml(josa(rival.brand, '이/가'))} 강한 다른 업종 질문이에요. 같은 업종 가게와 비교하면 더 쓸모 있는 결과가 나와요.</p>` : ''}
    <p class="card-help">손님이 이렇게 물으면 AI는 ${escapeHtml(josa(rival.brand, '을/를'))} 꼽고 ${escapeHtml(josa(ours.brand, '은/는'))} 꼽지 않았어요. 어느 AI가 무엇을 보고 꼽았는지 보면 먼저 할 일이 보여요.</p>
    <div class="battle-verdict" id="battle-verdict">${loadingNote('근거가 된 곳을 모으는 중…')}</div>
    <ol class="battle-list">${items}</ol>${keptLine}</article>`;
}
export async function fillBattle(ours, rival) {
  const nodes = [...document.querySelectorAll('[data-battle-slug]')];
  if (!nodes.length) return;
  const verdict = document.getElementById('battle-verdict');
  try {
    const { questions } = await getJson(`/api/questions?slugs=${nodes.map((n) => encodeURIComponent(n.dataset.battleSlug)).join(',')}`);
    const tally = new Map();
    nodes.forEach((node, i) => {
      const q = questions.find((x) => x.slug === node.dataset.battleSlug) || {};
      const box = document.getElementById(`battle-detail-${i}`);
      const picked = (q.answers || []).map((a) => ({ a, hit: a.names.find((n) => isSameStore(n, rival)) })).filter((x) => x.hit);
      if (q.error || !picked.length) {
        box.innerHTML = '<p class="empty-note">이번 주 답에서는 어느 AI가 꼽았는지 따로 잡히지 않았어요(최근 4주 기록 기준으로 이긴 질문이에요).</p>';
        return;
      }
      const sources = new Map();
      for (const { a } of picked) for (const c of a.citations || []) {
        const row = sources.get(c.place) || { place: c.place, todo: c.todo, n: 0 };
        row.n += 1; sources.set(c.place, row);
        const t = tally.get(c.place) || { place: c.place, todo: c.todo, n: 0 };
        t.n += 1; tally.set(c.place, t);
      }
      box.innerHTML = `<p><span class="detail-label">꼽은 AI</span>${picked.map(({ a, hit }) => `<span class="pill">${escapeHtml(a.ai)}${hit.rank ? ` · ${hit.rank}번째` : ''}</span>`).join('')}</p>
        ${sources.size ? `<p><span class="detail-label">참고한 곳</span>${[...sources.values()].sort((x, y) => y.n - x.n).slice(0, 3).map((s) => `<span class="pill pill-source">${escapeHtml(s.place)}</span>`).join('')}</p>` : ''}`;
    });
    // 근거가 잡힌 질문을 위로 올리고 번호를 다시 매긴다.
    const list = nodes[0].parentElement;
    nodes.sort((a, b) => Number(Boolean(b.querySelector('.pill'))) - Number(Boolean(a.querySelector('.pill'))))
      .forEach((node, i) => { list.appendChild(node); node.querySelector('.battle-no').textContent = String(i + 1); });
    const best = [...tally.values()].sort((a, b) => b.n - a.n).slice(0, 2);
    verdict.innerHTML = best.length
      ? `<strong>${escapeHtml(josa(rival.brand, '이/가'))} 꼽힐 때 AI가 주로 참고한 곳: ${escapeHtml(best.map((b) => b.place).join(' · '))}</strong>
         <p>먼저 할 일: ${escapeHtml(best[0].place)} — ${escapeHtml(best[0].todo)}</p>`
      : `<strong>AI가 근거로 단 링크가 거의 없어요.</strong><p>이럴 땐 아래 질문에 맞는 가게 소개·후기부터 채우는 게 먼저예요.</p>`;
  } catch (e) {
    verdict.innerHTML = errorNote(e.message, 'battle-retry');
    nodes.forEach((n, i) => { document.getElementById(`battle-detail-${i}`).innerHTML = ''; });
    document.getElementById('battle-retry')?.addEventListener('click', () => {
      verdict.innerHTML = loadingNote('근거가 된 곳을 모으는 중…');
      fillBattle(ours, rival);
    });
  }
}

// ---------- 소개글·자주 묻는 질문 초안 ----------
const PASTE_HINT = '[ ] 부분만 우리 가게 내용으로 바꿔 붙여 넣으세요.';
export function draftText({ brand, category, region, questions, places }) {
  const name = brand || '[가게 이름]';
  const where = region ? `${region} ` : '';
  const kind = category || '[업종]';
  const lines = [
    `${name} | ${where}${kind}`,
    '',
    `${josa(name, '은/는')} ${where}[동네·가까운 역]에 있는 ${josa(kind, '이에요/예요')}. [대표 메뉴·상품·진료 과목]이 대표이고, [다른 곳과 다른 점 한 가지]를 손님들이 많이 찾아요.`,
    '영업시간: [요일·시간] / 위치: [주소, 가까운 출구] / 가격대: [예: 1~2만 원] / 예약·주차: [가능 여부]',
  ];
  const qs = (questions || []).filter(Boolean).slice(0, 3);
  if (qs.length) {
    lines.push('', '자주 묻는 질문');
    for (const q of qs) lines.push(`Q. ${q}`, `A. ${name}에서는 [이 질문에 맞는 우리 가게의 답: 무엇을, 얼마에, 어떻게].`);
  }
  if ((places || []).length) lines.push('', `(올릴 곳: ${places.slice(0, 3).join(', ')})`);
  return lines.join('\n');
}
export function draftBlock(opts, id = 'draft') {
  const text = draftText(opts);
  const where = (opts.places || []).length ? `AI가 자주 참고하는 <strong>${opts.places.slice(0, 2).map(escapeHtml).join('·')}</strong>에 올리면 좋아요. ` : '';
  return `<details class="draft">
    <summary>✍️ 붙여 넣을 소개글·자주 묻는 질문 초안 받기</summary>
    <p class="card-help">${where}AI는 손님 질문에 그대로 답하는 글을 잘 가져가요. ${PASTE_HINT}</p>
    <label class="visually-hidden" for="${id}-text">소개글 초안</label>
    <textarea id="${id}-text" class="draft-text" rows="11">${escapeHtml(text)}</textarea>
    <div class="draft-actions"><button type="button" class="draft-copy" data-copy-target="${id}-text">초안 복사</button>
    <span class="draft-note">사실과 다른 내용은 쓰지 마세요. 틀린 정보는 AI 답에도 그대로 옮겨져요.</span></div>
  </details>`;
}
export function bindCopyButtons(root = document) {
  root.querySelectorAll('[data-copy-target]').forEach((button) => {
    if (button.dataset.bound) return;
    button.dataset.bound = '1';
    button.addEventListener('click', async () => {
      const el = document.getElementById(button.dataset.copyTarget);
      try { await navigator.clipboard.writeText(el.value); button.textContent = '복사됐어요 ✓'; }
      catch { el.select(); button.textContent = 'Ctrl+C로 복사하세요'; }
      setTimeout(() => { button.textContent = '초안 복사'; }, 2500);
    });
  });
}
export function draftForDiagnosis(data, id = 'draft') {
  const best = (data.categories || []).filter((c) => c.rank && c.level >= 2).sort((a, b) => a.rank - b.rank)[0];
  const questions = [...(data.missingQuestions || []), ...(data.appearedQuestions || [])].map((q) => q.text);
  const places = [];
  for (const s of data.sources || []) {
    const name = sourceName(s.domain);
    if (!places.includes(name)) places.push(name);
  }
  return draftBlock({ brand: data.brand, category: best ? best.name : '', questions, places }, id);
}
function sourceName(domain) {
  const d = String(domain || '').replace(/^www\./, '');
  if (/map\.naver\.com$|place\.naver\.com$/.test(d)) return '네이버 플레이스';
  if (/blog\.naver\.com$/.test(d)) return '네이버 블로그';
  if (/cafe\.naver\.com$/.test(d)) return '네이버 카페';
  if (/youtube\.com$/.test(d)) return '유튜브';
  if (/instagram\.com$/.test(d)) return '인스타그램';
  return d;
}

// ---------- 다시 온 사람 안내 ----------
// 새 측정 주가 나온 뒤 다시 열면, 지난 진단과 체크한 할 일을 맨 위에서 보여 준다.
export function readLastVisit(brand) {
  try { return JSON.parse(localStorage.getItem(`diag:${brand}`) || 'null'); } catch { return null; }
}
export function revisitBanner(data, prevVisit) {
  const plan = loadPlan(data.brand);
  const base = plan && plan.baseline ? plan.baseline : prevVisit;
  if (!base || !base.weekStart || !data.weekStart || base.weekStart >= data.weekStart) return '';
  const now = snapshotOf(data);
  const diff = Math.round((now.inclusionRate - (base.inclusionRate || 0)) * 100);
  const chips = [
    `나온 비율 ${Math.round((base.inclusionRate || 0) * 100)}% → <strong>${Math.round(now.inclusionRate * 100)}%</strong> <em class="${diff > 0 ? 'up' : diff < 0 ? 'down' : ''}">${diff > 0 ? `▲${diff}` : diff < 0 ? `▼${-diff}` : '그대로'}</em>`,
  ];
  if (base.bestRank && now.bestRank) chips.push(`가장 좋은 순위 ${base.bestRank}위 → <strong>${now.bestRank}위</strong>`);
  if (plan && Array.isArray(plan.done) && plan.prescriptions) chips.push(`체크한 할 일 <strong>${plan.done.filter(Boolean).length}/${plan.prescriptions.length}개</strong>`);
  const lead = diff > 0 ? '고친 뒤 AI 답에 더 자주 나오기 시작했어요.'
    : diff < 0 ? '지난번보다 덜 나왔어요. 빠진 질문부터 다시 채워 보세요.'
      : '숫자는 아직 그대로예요. 할 일을 마치고 다음 측정을 기다려 보세요.';
  return `<article class="card revisit-card" id="revisit"><p class="report-kicker">다시 오셨네요 · ${escapeHtml(weekLabel(base.weekStart))} 주 진단 이후 새 측정</p>
    <h2>${escapeHtml(lead)}</h2>
    <ul class="revisit-chips">${chips.map((c) => `<li>${c}</li>`).join('')}</ul>
    ${plan && plan.baseline ? '<button type="button" class="link-button" data-jump="main-effect">할 일 체크와 변화 자세히 보기 ›</button>' : ''}</article>`;
}
// 첫 화면 최근 진단 칩에 새 측정이 나왔는지 표시한다.
export function hasNewWeek(brand, currentWeek) {
  const prev = readLastVisit(brand);
  return Boolean(prev && prev.weekStart && currentWeek && prev.weekStart < currentWeek);
}

// ---------- 동네·업종으로 보기 ----------
let optionsPromise = null;
function loadOptions() {
  if (!optionsPromise) {
    optionsPromise = getJson('/api/local')
      .then((o) => ({ regions: (o.regions || []).map((r) => ({ ...r, categories: (r.categories || []).map((key) => ({ key, name: (o.names || {})[key] || key })) })) }))
      .catch((e) => { optionsPromise = null; throw e; });
  }
  return optionsPromise;
}
export function localFinderCard({ query = '', standalone = false } = {}) {
  return `<article class="card local-card" id="local-finder">
    <p class="report-kicker">${standalone ? '작은 동네 가게라면' : '이름이 안 잡힐 때 다음 단계'}</p>
    <h2>우리 동네에서 AI가 대신 꼽은 가게</h2>
    <p class="card-help">가게 이름 대신 <strong>동네와 업종</strong>을 고르세요. 손님이 “○○ 카페 추천해 줘”라고 물을 때 AI들이 꼽은 가게와, AI가 근거로 삼은 곳을 보여 드려요. 그곳에 우리 가게를 올리는 게 첫 번째 할 일이에요.</p>
    <div class="local-form">
      <label>동네<select id="local-region" disabled><option value="">불러오는 중…</option></select></label>
      <label>업종<select id="local-category" disabled><option value="">동네를 먼저 고르세요</option></select></label>
    </div>
    <div id="local-result" aria-live="polite"></div>
    <input type="hidden" id="local-query" value="${escapeHtml(query)}">
  </article>`;
}
export async function bindLocalFinder({ weekStart } = {}) {
  const regionSel = document.getElementById('local-region');
  const catSel = document.getElementById('local-category');
  const out = document.getElementById('local-result');
  const query = document.getElementById('local-query').value;
  if (!regionSel) return;
  let options;
  try {
    options = await loadOptions();
  } catch (e) {
    out.innerHTML = errorNote(e.message, 'local-retry');
    document.getElementById('local-retry')?.addEventListener('click', () => { out.innerHTML = ''; bindLocalFinder({ weekStart }); });
    return;
  }
  const regions = options.regions || [];
  const sido = regions.filter((r) => !r.parent);
  const children = (slug) => regions.filter((r) => r.parent === slug);
  const groups = sido.map((r) => `<optgroup label="${escapeHtml(r.name)}"><option value="${escapeHtml(r.slug)}">${escapeHtml(r.name)} 전체</option>${children(r.slug).map((c) => `<option value="${escapeHtml(c.slug)}">${escapeHtml(c.name)}</option>`).join('')}</optgroup>`).join('');
  const orphans = regions.filter((r) => r.parent && !sido.some((s) => s.slug === r.parent));
  regionSel.innerHTML = `<option value="">동네 고르기</option>${groups}${orphans.map((c) => `<option value="${escapeHtml(c.slug)}">${escapeHtml(c.name)}</option>`).join('')}`;
  regionSel.disabled = false;
  const fillCategories = (keep) => {
    const region = regions.find((r) => r.slug === regionSel.value);
    catSel.innerHTML = region
      ? `<option value="">업종 고르기</option>${region.categories.map((c) => `<option value="${escapeHtml(c.key)}">${escapeHtml(c.name)}</option>`).join('')}`
      : '<option value="">동네를 먼저 고르세요</option>';
    catSel.disabled = !region;
    if (keep && region && region.categories.some((c) => c.key === keep)) catSel.value = keep;
  };
  // 입력한 이름에 동네나 업종 낱말이 있으면 미리 골라 둔다(예: “서면 카페”).
  const q = norm(query);
  if (q) {
    const hit = [...regions].sort((a, b) => (a.parent ? -1 : 1) - (b.parent ? -1 : 1))
      .find((r) => [r.name, ...(r.aliases || [])].some((x) => norm(x).length >= 2 && q.includes(norm(x))));
    if (hit) {
      regionSel.value = hit.slug;
      fillCategories(guessCategory(hit.categories, q));
    }
  }
  const run = () => { if (regionSel.value && catSel.value) showLocal(regionSel.value, catSel.value, query, weekStart, regions.find((r) => r.slug === regionSel.value)); };
  regionSel.addEventListener('change', () => { fillCategories(); out.innerHTML = ''; catSel.focus(); });
  catSel.addEventListener('change', run);
  run();
}
// “광주 햇살치과”처럼 동네·업종 낱말이 붙은 이름에서 가게 이름만 남긴다.
function storeNameOnly(query, region, categoryName) {
  let name = String(query || '');
  const words = [region && region.name, ...((region && region.aliases) || []), categoryName]
    .filter(Boolean).map((w) => String(w).replace(/(특별|광역)?시$|특별자치도$/, '')).filter((w) => w.length >= 2);
  for (const w of words) name = name.split(w).join(' ');
  name = name.replace(/\s+/g, ' ').trim();
  return name.length >= 2 ? name : String(query || '').trim();
}
// “카페 및 베이커리”처럼 묶인 업종 이름은 낱말로 나눠, 입력에 가장 길게 들어 있는 업종을 고른다.
export function guessCategory(categories, q) {
  let best = null;
  for (const c of categories) {
    for (const word of String(c.name).split(/\s*(?:및|·|,|\/)\s*|\s+/)) {
      const w = norm(word);
      if (w.length >= 2 && q.includes(w) && (!best || w.length > best.len)) best = { key: c.key, len: w.length };
    }
  }
  return best && best.key;
}
async function showLocal(region, category, rawQuery, weekStart, regionInfo) {
  const out = document.getElementById('local-result');
  const query = rawQuery ? storeNameOnly(rawQuery, regionInfo, (regionInfo && (regionInfo.categories.find((c) => c.key === category) || {}).name) || '') : '';
  out.innerHTML = loadingNote('그 동네 손님 질문에 AI가 꼽은 가게를 불러오는 중이에요…');
  try {
    const data = await getJson(`/api/local?region=${encodeURIComponent(region)}&category=${encodeURIComponent(category)}`);
    const store = { name: query, brand: query };
    const maxAi = Math.max(...data.places.map((p) => p.aiCount), 1);
    const ours = query ? data.places.find((p) => isSameStore(p, store)) : null;
    const places = data.places.map((p, i) => `<li class="${p === ours ? 'is-ours' : ''}">
        <span class="place-no">${i + 1}</span><span class="place-name">${p === ours ? '<mark>' : ''}${escapeHtml(p.name)}${p === ours ? '</mark>' : ''}</span>
        <span class="place-bar"><span style="width:${(p.aiCount / maxAi) * 100}%"></span></span>
        <span class="place-ai">AI ${p.aiCount}곳</span></li>`).join('');
    const checkKey = `local-check:${region}:${category}`;
    let checked = {};
    try { checked = JSON.parse(localStorage.getItem(checkKey) || '{}'); } catch { /* 무시 */ }
    const sources = data.sources.map((s, i) => `<label class="plan-check source-check"><input type="checkbox" data-local-check="${i}" data-name="${escapeHtml(s.name)}" ${checked[s.name] ? 'checked' : ''}>
        <span><strong>${escapeHtml(s.name)}</strong> <small>${escapeHtml(s.typeLabel)} · AI 답 ${s.answers}개가 참고</small><br>${escapeHtml(s.todo)}</span></label>`).join('');
    out.innerHTML = `<div class="local-question">손님 질문 <strong>“${escapeHtml(data.question.text)}”</strong> <small>${escapeHtml(weekTag(data.weekStart || weekStart))}</small></div>
      ${ours ? `<p class="local-ours">✔ <strong>${escapeHtml(ours.name)}</strong>${josa(ours.name, '이/가').slice(ours.name.length)} 이 질문에서 AI ${ours.aiCount}곳에 나왔어요. 이름 표기가 달라 검색에서 못 찾았을 수 있어요.</p>` : ''}
      <h3 class="question-subtitle">AI가 대신 꼽은 가게 <small>최근 4주 · 꼽은 AI 수</small></h3>
      ${places ? `<ol class="place-list">${places}</ol>` : '<p class="empty-note">이 질문에는 가게를 꼽은 AI 답이 아직 없어요. 먼저 올리는 가게가 자리를 잡기 좋은 빈자리예요.</p>'}
      <h3 class="question-subtitle">우리 가게도 여기 있어야 해요 <small>AI가 근거로 삼은 곳 · 하면 체크</small></h3>
      ${sources || '<p class="empty-note">AI가 근거로 단 링크가 거의 없어요. 네이버 플레이스·카카오맵 가게 정보부터 정확히 등록하세요.</p>'}
      <details class="answers-more"><summary>AI마다 한 답 그대로 보기</summary>${answerBubbles(data.answers, store)}</details>
      ${draftBlock({ brand: query || '', category: data.category.name, region: data.region.name.replace(/(특별|광역)?시$|특별자치도$|도$/, ''), questions: [data.question.text], places: data.sources.map((s) => s.name) }, 'local-draft')}
      <p class="trend-caption">${escapeHtml(sourceLine(data.weekStart || weekStart))}</p>`;
    out.querySelectorAll('[data-local-check]').forEach((box) => box.addEventListener('change', () => {
      checked[box.dataset.name] = box.checked;
      try { localStorage.setItem(checkKey, JSON.stringify(checked)); } catch { /* 무시 */ }
    }));
    bindCopyButtons(out);
  } catch (e) {
    out.innerHTML = errorNote(e.message, 'local-result-retry');
    document.getElementById('local-result-retry')?.addEventListener('click', () => showLocal(region, category, rawQuery, weekStart, regionInfo));
  }
}
function sourceLine(weekStart) {
  const tag = weekTag(weekStart);
  return tag ? `${tag} · 출처: GenRank.com` : '출처: GenRank.com';
}

// ---------- 이미지 공유 ----------
// 휴대폰에서는 공유 창(카카오톡 등)을 열고, 안 되면 PNG로 저장한다.
export function shareCanvas(canvas, fileName, title) {
  return new Promise((resolve) => {
    canvas.toBlob(async (blob) => {
      if (!blob) return resolve('fail');
      const file = new File([blob], fileName, { type: 'image/png' });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        try { await navigator.share({ files: [file], title }); return resolve('shared'); } catch (e) {
          if (e && e.name === 'AbortError') return resolve('cancelled');
        }
      }
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob); a.download = fileName; a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
      resolve('saved');
    }, 'image/png');
  });
}

function wrapText(ctx, text, maxWidth) {
  const lines = [];
  let cur = '';
  for (const ch of String(text)) {
    if (ctx.measureText(cur + ch).width > maxWidth && cur) { lines.push(cur); cur = ''; }
    cur += ch;
  }
  if (cur) lines.push(cur);
  return lines;
}
function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}

// 「AI ○곳에 물어봤더니」 카드: 손님 질문 하나에 AI마다 꼽은 가게를 말풍선으로 그린다.
export function answerCardCanvas({ question, answers, store, weekStart }) {
  const W = 1080, H = 1350, P = 64;
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const x = c.getContext('2d');
  const font = (w, s) => `${w} ${s}px "Pretendard", "Apple SD Gothic Neo", "Malgun Gothic", sans-serif`;
  const brand = store.brand || store.name;
  const list = (answers || []).slice(0, 8);
  const hit = list.filter((a) => a.names.some((n) => isSameStore(n, store))).length;
  x.fillStyle = '#f7f5f0'; x.fillRect(0, 0, W, H);
  x.fillStyle = '#0f6b4f'; x.font = font(800, 34); x.fillText(`손님이 AI ${list.length}곳에 물어봤더니`, P, 104);
  x.fillStyle = '#17202b'; x.font = font(800, 50);
  let y = 178;
  for (const line of wrapText(x, `“${question}”`, W - P * 2).slice(0, 2)) { x.fillText(line, P, y); y += 64; }
  roundRect(x, P, y, W - P * 2, 104, 22); x.fillStyle = hit ? '#0f6b4f' : '#d84a3a'; x.fill();
  const banner = `${list.length}곳 중 ${hit}곳이 ${josa(brand, '을/를')} 꼽았어요`;
  let size = 44;
  x.font = font(800, size);
  while (size > 26 && x.measureText(banner).width > W - P * 2 - 64) { size -= 2; x.font = font(800, size); }
  x.fillStyle = '#fff';
  x.fillText(wrapText(x, banner, W - P * 2 - 64)[0], P + 32, y + 52 + size / 2);
  y += 136;
  const cols = 2, gap = 20, bw = (W - P * 2 - gap) / cols;
  const rows = Math.ceil(list.length / cols);
  const bh = Math.min(232, (H - y - 130 - gap * (rows - 1)) / Math.max(rows, 1));
  list.forEach((a, i) => {
    const bx = P + (i % cols) * (bw + gap), by = y + Math.floor(i / cols) * (bh + gap);
    const mine = a.names.find((n) => isSameStore(n, store));
    roundRect(x, bx, by, bw, bh, 22);
    x.fillStyle = mine ? '#e8f5ee' : '#ffffff'; x.fill();
    x.lineWidth = mine ? 5 : 2; x.strokeStyle = mine ? '#0f6b4f' : '#e4ded2'; x.stroke();
    x.fillStyle = '#17202b'; x.font = font(800, 28); x.fillText(a.ai, bx + 24, by + 46);
    x.font = font(500, 26);
    const top = a.names.slice(0, 3);
    if (mine && !top.includes(mine)) top[2] = mine;
    if (!top.length) { x.fillStyle = '#5b6a7a'; x.fillText('가게를 꼽지 않았어요', bx + 24, by + 92); }
    top.forEach((n, k) => {
      const ty = by + 88 + k * 36;
      if (ty > by + bh - 14) return;
      const label = `${n.rank ?? k + 1}. ${n.name}`;
      const lines = wrapText(x, label, bw - 76);
      const text = lines.length > 1 ? `${lines[0]}…` : lines[0];
      if (n === mine) { x.fillStyle = '#ffe58a'; x.fillRect(bx + 20, ty - 27, x.measureText(text).width + 10, 36); }
      x.fillStyle = n === mine ? '#17202b' : '#3c4a58'; x.font = font(n === mine ? 800 : 500, 26);
      x.fillText(text, bx + 25, ty);
    });
    if (mine) { x.fillStyle = '#0f6b4f'; x.font = font(800, 30); x.fillText('✔', bx + bw - 52, by + 48); }
  });
  x.fillStyle = '#5b6a7a'; x.font = font(500, 28);
  x.fillText(`${weekTag(weekStart) || '최근 측정'} · 출처: GenRank.com`, P, H - 76);
  x.fillText(`${location.host} · 우리 가게도 확인해 보세요`, P, H - 36);
  return c;
}
