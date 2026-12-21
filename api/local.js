'use strict';

// GET /api/local                       고를 수 있는 지역·업종
// GET /api/local?region=busan&category=places-cafes  그 동네 그 업종에서 AI가 꼽은 가게와 참고한 곳

const { localOptions, localAnswers } = require('../lib/local');
const { sendError, sendCached } = require('../lib/respond');

module.exports = async function handler(req, res) {
  const region = String((req.query && req.query.region) || '').trim();
  const category = String((req.query && req.query.category) || '').trim();
  try {
    if (!region && !category) return sendCached(res, await localOptions(), 21600);
    if (!region || !category) {
      res.status(400).json({ error: '지역과 업종을 모두 골라 주세요.', code: 'BAD_INPUT' });
      return;
    }
    sendCached(res, await localAnswers(region, category));
  } catch (error) {
    sendError(res, error);
  }
};
