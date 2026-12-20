// 브라우저 저장만 맡는다. 화면 그리기는 app.js가 한다.
export function loadRecent() {
  try {
    const items = JSON.parse(localStorage.getItem('recent-diagnoses') || '[]');
    return Array.isArray(items) ? items.filter((x) => typeof x === 'string').slice(0, 5) : [];
  } catch { return []; }
}

export function saveRecentName(name) {
  if (!name) return loadRecent();
  const items = [name, ...loadRecent().filter((x) => x !== name)].slice(0, 5);
  try { localStorage.setItem('recent-diagnoses', JSON.stringify(items)); } catch { /* 저장 실패 시 무시 */ }
  return items;
}

export function planKey(brand) { return `action-plan:${brand}`; }

export function loadPlan(brand) {
  try { return JSON.parse(localStorage.getItem(planKey(brand)) || 'null'); } catch { return null; }
}

export function savePlan(plan) {
  try { localStorage.setItem(planKey(plan.brand), JSON.stringify(plan)); } catch { /* 저장 실패 시 화면만 유지 */ }
}
