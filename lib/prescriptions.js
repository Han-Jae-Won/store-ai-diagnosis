'use strict';

// 숫자에서 먼저 할 일 3가지를 만드는 규칙.
const { selectAiFocus } = require('./ai');

// 데이터에서 할 일 3가지를 만든다. 잘 안 나오는 AI, 참고한 곳, 경쟁·추이 순서로 한 가지씩.
function buildPrescriptions(diagnosis) {
  const prescriptions = [];
  const { strongest, weakest } = selectAiFocus(diagnosis.aiMentions);

  if (weakest && strongest && weakest.mentions === 0 && strongest.mentions > 0) {
    prescriptions.push({
      title: `${weakest.label}에는 아직 안 나와요`,
      body: `${strongest.label} 답변 ${strongest.trials}개 중 ${strongest.mentions}개에 나왔는데, ${weakest.label} 답변 ${weakest.trials}개에는 한 번도 안 나왔어요. ${weakest.label}가 참고하는 곳에 우리 가게 정보가 있는지 먼저 확인하세요.`,
    });
  } else if (weakest && strongest && weakest.rate < strongest.rate / 2) {
    prescriptions.push({
      title: `${weakest.label}에서 유독 약해요`,
      body: `${strongest.label} 나온 비율 ${Math.round(strongest.rate * 100)}%(${strongest.mentions}/${strongest.trials}개)에 비해 ${weakest.label}는 ${Math.round(weakest.rate * 100)}%(${weakest.mentions}/${weakest.trials}개)예요. 한국 손님이 많이 만나는 AI부터 채우는 게 순서예요.`,
    });
  } else {
    prescriptions.push({
      title: 'AI마다 고르게 나오는 편이에요',
      body: '특정 AI에만 쏠리지 않았어요. 지금 참고하는 곳의 정보를 최신으로 유지하면 순위를 지키기 쉬워요.',
    });
  }

  const missingQuestion = (diagnosis.missingQuestions || [])[0];
  if (missingQuestion) {
    prescriptions.push({
      title: '이 질문부터 채우세요',
      body: `“${missingQuestion.text}” 질문에는 최근 확인에서 아직 안 나왔어요. 이 주제로 우리 가게 소개·후기·자주 묻는 질문을 채우면 다음 확인에서 등장 여부를 바로 확인할 수 있어요.`,
    });
  }

  const topSource = diagnosis.sources[0];
  if (topSource) {
    prescriptions.push({
      title: `AI는 ${topSource.domain}을 보고 답해요`,
      body: `최근 4주 답변에서 ${topSource.domain}이 ${topSource.answers}회 참고됐어요. 그곳에 우리 가게 소개·후기가 정확히 올라가 있는지 점검하세요.`,
    });
  } else {
    prescriptions.push({
      title: '참고하는 곳가 아직 없어요',
      body: 'AI가 참고할 만한 우리 가게 정보가 웹에 부족하다는 뜻이에요. 가게 소개 페이지와 후기부터 쌓는 게 1순위예요.',
    });
  }

  const topRival = diagnosis.coMentions[0];
  const trend = diagnosis.trend;
  const rankDelta =
    trend.length >= 2 ? trend[trend.length - 2].rank - trend[trend.length - 1].rank : 0;
  if (rankDelta < 0) {
    prescriptions.push({
      title: '순위가 내려가는 중이에요',
      body: `지난 확인보다 ${Math.abs(rankDelta)}계단 내려갔어요${topRival ? `. 함께 나오는 ${topRival.name}와 비교해 무엇이 달라졌는지 보세요` : ''}.`,
    });
  } else if (topRival) {
    prescriptions.push({
      title: `${topRival.name}와 나란히 언급돼요`,
      body: `최근 4주 답변 ${topRival.answers}회에서 함께 나왔어요. 손님이 둘 중 하나를 고르는 상황이라, 우리만의 강점을 소개 문구에 분명히 적어 두세요.`,
    });
  } else {
    prescriptions.push({
      title: '다음 주 확인에서 변화를 확인하세요',
      body: '순위는 매주 다시 확인해요. 소개 정보를 고친 뒤 다음 주 진단과 비교하면 변화가 보입니다.',
    });
  }

  return prescriptions.slice(0, 3);
}

module.exports = { buildPrescriptions };
