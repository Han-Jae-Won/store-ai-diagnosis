'use strict';

// GET /api/board?q=커피  가게 이름 없이 보는 이번 주 빈 의자 게시판

const { board } = require('../lib/genrank');

module.exports = async function handler(req, res) {
  const query = String((req.query && req.query.q) || '커피').trim();
  if (query.length < 2 || query.length > 40) {
    res.status(400).json({ error: '업종을 두 글자 이상 넣어 주세요.', code: 'BAD_QUERY' });
    return;
  }
  try {
    const result = await board(query);
    if (res.setHeader) res.setHeader('Cache-Control', 'public, s-maxage=3600, stale-while-revalidate=43200');
    res.status(200).json(result);
  } catch (error) {
    res.status(error.code === 'RATE_LIMIT' ? 429 : 502).json({
      error: '게시판을 불러오지 못했어요. 잠시 뒤 다시 시도해 주세요.',
      code: error.code || 'API_ERROR',
    });
  }
};
