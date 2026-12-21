'use strict';

// GET /api/week  첫 화면에 띄울 GenRank 기준 측정 주

const { currentWeek } = require('../lib/genrank');

module.exports = async function handler(req, res) {
  try {
    const week = await currentWeek();
    // 측정은 주 단위라 1시간 공유 캐시로 충분하다. 여러 사람이 열어도 원본 API는 거의 부르지 않는다.
    if (res.setHeader) res.setHeader('Cache-Control', 'public, s-maxage=3600, stale-while-revalidate=86400');
    res.status(200).json(week);
  } catch (error) {
    // 실패해도 첫 화면은 그대로 쓸 수 있다. 화면은 출처만 보여 주고 측정 주는 진단 결과에서 채운다.
    res.status(error.code === 'RATE_LIMIT' ? 429 : 503).json({ weekStart: null, code: error.code || 'API_ERROR' });
  }
};
