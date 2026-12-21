'use strict';

// GET /api/questions?slugs=a,b,c  질문(최대 3개)마다 AI 여섯 곳이 꼽은 가게와 참고한 곳

const { questionAnswers } = require('../lib/local');
const { sendError, sendCached } = require('../lib/respond');

module.exports = async function handler(req, res) {
  const slugs = String((req.query && req.query.slugs) || '').split(',');
  try {
    sendCached(res, await questionAnswers(slugs));
  } catch (error) {
    sendError(res, error);
  }
};
