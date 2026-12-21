// 화면 어디서나 다시 쓰는 표시 규칙.
export function escapeHtml(text) {
  return String(text ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;').replaceAll('"', '&quot;');
}

export function deltaHtml(delta) {
  if (delta == null) return '';
  if (delta > 0) return `<span class="delta-up">▲ 전주보다 ${delta}계단 상승</span>`;
  if (delta < 0) return `<span class="delta-down">▼ 전주보다 ${Math.abs(delta)}계단 하락</span>`;
  return '<span class="delta-flat">— 전주와 같음</span>';
}

export function weekLabel(weekStart) {
  const m = String(weekStart || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${Number(m[2])}월 ${Number(m[3])}일` : String(weekStart || '');
}

// GenRank 표기와 같은 주 번호. 일요일에 시작하는 측정 주를 그다음 월요일의 ISO 주로 센다.
// 예: 2026-12-20 → "2026-52주 (12.20 측정)"
export function weekTag(weekStart) {
  const m = String(weekStart || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return '';
  const monday = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + 1));
  const thursday = new Date(monday); thursday.setUTCDate(monday.getUTCDate() + 3);
  const isoYear = thursday.getUTCFullYear();
  const firstThursday = new Date(Date.UTC(isoYear, 0, 4));
  firstThursday.setUTCDate(firstThursday.getUTCDate() - ((firstThursday.getUTCDay() + 6) % 7) + 3);
  const week = 1 + Math.round((thursday - firstThursday) / (7 * 86400000));
  return `${isoYear}-${String(week).padStart(2, '0')}주 (${m[2]}.${m[3]} 측정)`;
}
export function sourceText(weekStart) {
  const tag = weekTag(weekStart);
  return tag ? `${tag} · 출처: GenRank.com` : '출처: GenRank.com';
}

// 한글 조사: 마지막 글자 받침에 따라 을/를, 은/는, 이/가, 와/과를 고른다.
export function josa(word, pair) {
  const w = String(word || '');
  const last = w.charCodeAt(w.length - 1);
  const [withBatchim, without] = pair.split('/');
  if (last >= 0xac00 && last <= 0xd7a3) return w + ((last - 0xac00) % 28 ? withBatchim : without);
  // 영문·숫자로 끝나면 읽는 소리를 알기 어려워 받침 없는 쪽을 쓴다(예: GS25는).
  return w + without;
}

export function personaOf(data) {
  const missing = data.questionInsight ? data.questionInsight.missingCount : null;
  const weakestRate = data.aiFocus && data.aiFocus.weakest ? data.aiFocus.weakest.rate : 0;
  if (data.grade.level === 'green' && missing === 0 && weakestRate >= 0.2) return 'AI 단골 추천';
  if (data.grade.level === 'green') return '강하지만 빈틈 있는 추천';
  if (data.grade.level === 'yellow') return '숨은 강자 후보';
  return '아직 그림자 속 가게';
}

export function snapshotOf(data) {
  const best = (data.categories || []).filter((c) => c.rank).sort((a, b) => a.rank - b.rank)[0];
  // 서버가 먼저 할 일과 같은 기준으로 고른 AI를 그대로 쓴다.
  const weakest = data.aiFocus && data.aiFocus.weakest ? data.aiFocus.weakest : null;
  return {
    weekStart: data.weekStart || '',
    inclusionRate: data.inclusionRate || 0,
    bestRank: best ? best.rank : null,
    bestCategory: best ? best.name : '',
    missingCount: data.questionInsight ? data.questionInsight.missingCount : null,
    weakestAi: weakest ? { label: weakest.label, rate: weakest.rate } : null,
  };
}
