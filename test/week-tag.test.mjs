import test from 'node:test';
import assert from 'node:assert/strict';
import { weekTag, sourceText } from '../public/js/format.js';

test('GenRank 주 번호와 같게 센다', () => {
  assert.equal(weekTag('2026-12-20'), '2026-52주 (12.20 측정)');
  assert.equal(weekTag('2026-12-13'), '2026-51주 (12.13 측정)');
  assert.equal(weekTag('2026-12-27'), '2026-53주 (12.27 측정)');
  assert.equal(weekTag('2027-01-03'), '2027-01주 (01.03 측정)');
});
test('측정 주가 없으면 출처만 적는다', () => {
  assert.equal(weekTag(null), '');
  assert.equal(sourceText(null), '출처: GenRank.com');
  assert.equal(sourceText('2026-12-20'), '2026-52주 (12.20 측정) · 출처: GenRank.com');
});

import { josa } from '../public/js/format.js';
test('받침에 맞춰 조사를 붙인다', () => {
  assert.equal(josa('올리브영', '을/를'), '올리브영을');
  assert.equal(josa('다이소', '을/를'), '다이소를');
  assert.equal(josa('다이소', '이/가'), '다이소가');
  assert.equal(josa('치과', '이에요/예요'), '치과예요');
  assert.equal(josa('카페', '은/는'), '카페는');
  assert.equal(josa('미용실', '이에요/예요'), '미용실이에요');
});
import { guessCategory } from '../public/js/features.js';
test('입력한 이름에서 업종을 낱말로 짐작한다', () => {
  const cats = [{ key: 'study', name: '스터디카페 및 독서실' }, { key: 'cafe', name: '카페 및 베이커리' }, { key: 'pet', name: '반려동물 미용' }, { key: 'hair', name: '미용실' }];
  assert.equal(guessCategory(cats, '광주우리동네카페'), 'cafe');
  assert.equal(guessCategory(cats, '강남헤어미용실'), 'hair');
  assert.equal(guessCategory(cats, '서면스터디카페'), 'study');
  assert.equal(guessCategory(cats, '햇살치과'), null);
});
import { battleQuestions } from '../public/js/features.js';
test('옆 가게가 이긴 질문은 우리 업종 질문을 먼저 본다', () => {
  const ours = { categories: [{ name: '메이크업', rank: 7 }], appearedQuestions: [{ slug: 'a', text: 'A' }], missingQuestions: [{ slug: 'm', text: '메이크업 질문' }] };
  const rival = { appearedQuestions: [{ slug: 'g', text: '원예 도구', categoryName: '원예' }, { slug: 'k', text: '립 추천', categoryName: '메이크업' }, { slug: 'm', text: '메이크업 질문', categoryName: '메이크업' }] };
  const { lost } = battleQuestions(ours, rival);
  assert.deepEqual(lost.map((q) => q.slug), ['m', 'k', 'g']);
  assert.equal(lost.filter((q) => q.relevant).length, 2);
});
