'use strict';

// API 오류를 사장님이 읽을 문장과 상태 코드로 바꾼다.
const MESSAGES = {
  BAD_INPUT: [400, null],
  NO_KEY: [503, '아직 실제 확인을 불러올 수 없어요. 잠시 뒤 다시 시도해 주세요.'],
  TIMEOUT: [504, '확인 자료를 불러오는 데 시간이 오래 걸려요. 잠시 뒤 다시 시도해 주세요.'],
  RATE_LIMIT: [429, '지금은 확인 요청이 많아요. 잠시 뒤 다시 시도해 주세요. 일요일은 측정일이라 더 느릴 수 있어요.'],
};

function sendError(res, error) {
  const [status, message] = MESSAGES[error && error.code] || [502, '확인 자료를 불러오지 못했어요. 잠시 뒤 다시 시도해 주세요.'];
  res.status(status).json({ error: message || error.message, code: (error && error.code) || 'API_ERROR' });
}

function sendCached(res, body, seconds = 3600) {
  if (res.setHeader) res.setHeader('Cache-Control', `public, s-maxage=${seconds}, stale-while-revalidate=43200`);
  res.status(200).json(body);
}

module.exports = { sendError, sendCached };
