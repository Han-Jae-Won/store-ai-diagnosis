'use strict';

// GET /api/diagnose?q=브랜드명  실제 GenRank API로 진단

const { diagnose } = require('../lib/genrank');

module.exports = async function handler(req, res) {
  const query = String((req.query && req.query.q) || '').trim();

  if (!query) {
    res.status(400).json({ error: '브랜드명을 넣어 주세요.', code: 'EMPTY_QUERY' });
    return;
  }
  if (query.length < 2) {
    res.status(400).json({ error: '브랜드명을 두 글자 이상 넣어 주세요.', code: 'QUERY_TOO_SHORT' });
    return;
  }
  if (query.length > 100) {
    res.status(400).json({ error: '브랜드명이 너무 길어요.', code: 'QUERY_TOO_LONG' });
    return;
  }

  try {
    const diagnosis = await diagnose(query);
    // 같은 브랜드를 여러 사람이 봐도 원본 API를 반복 호출하지 않게 1시간 공유 캐시를 쓴다.
    if (res.setHeader) res.setHeader('Cache-Control', 'public, s-maxage=3600, stale-while-revalidate=43200');
    res.status(200).json(diagnosis);
  } catch (error) {
    if (error.code === 'NO_KEY') {
      res.status(503).json({
        error: '아직 실제 확인을 불러올 수 없어요. 잠시 뒤 다시 시도해 주세요.',
        code: 'NO_KEY',
      });
    } else if (error.code === 'TIMEOUT') {
      res.status(504).json({
        error: '확인 자료를 불러오는 데 시간이 오래 걸려요. 잠시 뒤 다시 시도해 주세요.',
        code: 'TIMEOUT',
      });
    } else if (error.code === 'RATE_LIMIT') {
      res.status(429).json({
        error: '조회가 잠시 몰렸어요. 조금 뒤에 다시 눌러 주세요.',
        code: 'RATE_LIMIT',
      });
    } else {
      res.status(502).json({
        error: '확인 자료를 불러오지 못했어요. 잠시 뒤 다시 시도해 주세요.',
        code: 'API_ERROR',
      });
    }
  }
};
