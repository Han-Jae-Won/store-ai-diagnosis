'use strict';

// AI마다 나온 횟수를 합치고, 먼저 챙길 AI를 고르는 순수 계산.

// questions[].models 를 AI 서비스 단위로 합산한다.
// 같은 서비스라도 측정 경로가 여럿일 수 있다(예: Google AI 개요/모드, 네이버 AI 개요/모드).
// model_id 단위로 세면 같은 서비스가 두 줄로 나오므로, 서비스 이름으로 묶어
// trials와 mentions를 합친 뒤 나온 비율을 다시 계산한다.
function aggregateAiMentions(questions) {
  const byService = new Map();
  for (const question of questions || []) {
    for (const model of question.models || []) {
      const label = serviceLabel(model.model_id);
      const row = byService.get(label) || { label, trials: 0, mentions: 0 };
      row.trials += model.trials || 0;
      row.mentions += model.mentions || 0;
      byService.set(label, row);
    }
  }
  return [...byService.values()]
    .map((row) => ({
      ...row,
      rate: row.trials > 0 ? row.mentions / row.trials : 0,
    }))
    .sort((a, b) => b.rate - a.rate || b.mentions - a.mentions);
}

// model_id를 사용자가 아는 AI 서비스 이름으로 바꾼다.
function serviceLabel(modelId) {
  const id = String(modelId || '').toLowerCase();
  if (id.includes('copilot') || id.includes('bing')) return 'Copilot';
  if (id.includes('naver')) return '네이버 AI';
  // google/gemini-... 처럼 제공자가 google이어도 서비스는 Gemini다.
  if (id.includes('gemini')) return 'Gemini';
  if (id.includes('claude') || id.includes('anthropic')) return 'Claude';
  if (id.includes('chatgpt') || id.includes('gpt') || id.includes('openai')) return 'ChatGPT';
  if (id.includes('google')) return 'Google AI';
  if (id.includes('perplexity')) return 'Perplexity';
  if (id.includes('grok')) return 'Grok';
  if (id.includes('deepseek')) return 'DeepSeek';
  if (id.includes('qwen')) return 'Qwen';
  return readableName(modelId);
}

// 모르는 model_id는 내부 경로를 그대로 보여 주지 않고 읽기 좋은 이름으로 정리한다.
// 예: serpapi/some-new-ai -> Some New AI, acme/model-x1 -> Model X1
function readableName(modelId) {
  const id = String(modelId || '')
    .trim()
    .toLowerCase()
    .replace(/^serpapi\//, '');
  const last = id.split('/').filter(Boolean).pop() || '';
  const words = last
    .split(/[-_\s]+/)
    .filter(Boolean)
    .map((word) => (word === 'ai' ? 'AI' : word.charAt(0).toUpperCase() + word.slice(1)));
  return words.join(' ') || '기타 AI';
}

// 할 일 1번에서 먼저 다룰 AI를 고른다.
// 나온 비율만 보면 답변 수가 몇 개뿐인 AI가 0%라는 이유만으로 1순위가 된다.
// 그래서 표본이 충분한 주요 AI를 우선하고, 한국 손님이 실제로 만나는
// 네이버 AI·Google AI 같은 접점에 가중치를 둔다.
const AI_PRIORITY_WEIGHT = {
  '네이버 AI': 1.5,
  'Google AI': 1.3,
  ChatGPT: 1.2,
  Gemini: 1.1,
  Claude: 1.0,
  Perplexity: 0.9,
  Copilot: 0.6,
};
function selectAiFocus(aiMentions) {
  const aiAll = (aiMentions || []).filter((a) => a && a.trials > 0);
  if (aiAll.length < 2) return { strongest: aiAll[0] || null, weakest: null, pool: aiAll };

  // 답변 10개 이상인 AI가 둘 이상이면 그 안에서만 비교한다.
  // 표본이 적은 AI는 화면에는 그대로 보여 주되 할 일 순위를 흔들지 않는다.
  const sufficient = aiAll.filter((a) => a.trials >= 10);
  const pool = sufficient.length >= 2 ? sufficient : aiAll.filter((a) => a.trials >= 3);
  const comparePool = pool.length >= 2 ? pool : aiAll;
  const strongest = comparePool.reduce(
    (best, a) => (!best || a.rate > best.rate || (a.rate === best.rate && a.trials > best.trials) ? a : best),
    null,
  );
  const priorityScore = (a) => {
    const gap = Math.max((strongest ? strongest.rate : 0) - a.rate, 0);
    const weight = AI_PRIORITY_WEIGHT[a.label] || 0.8;
    // sqrt(trials)로 표본이 많은 AI의 격차를 더 무겁게 본다.
    return gap * Math.sqrt(a.trials) * weight;
  };
  const weakest = comparePool
    .filter((a) => a !== strongest)
    .reduce((best, a) => (!best || priorityScore(a) > priorityScore(best) ? a : best), null);
  return { strongest, weakest, pool: comparePool };
}

module.exports = { aggregateAiMentions, serviceLabel, selectAiFocus };
