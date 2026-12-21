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
