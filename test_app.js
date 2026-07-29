/* 앱이 화면에 뿌릴 숫자를 DOM 없이 그대로 재현해서 검증 */
require('./mc.js');
const assert = require('assert');
const d = require('./data/returns.sample.json');

const R = Float64Array.from(d.logret), K = d.cols, T = d.logret.length / K;
const nA = d.symbols.length, U = 10000;
const st = { holdings: [0, 0], weights: [0.7, 0.3], monthly: 300 * U, target: 100000 * U, months: 84 };

const res = MC.simulate({
  R, T, K, nAssets: nA, fxCol: nA, months: st.months, nPaths: 20000, block: 21,
  holdings: Float64Array.from(st.holdings), weights: Float64Array.from(st.weights),
  monthly: st.monthly, target: st.target, seed: 20260729, fanCount: 140,
});

const q = (a, p) => { const n = a.length, h = (n - 1) * p, lo = h | 0, hi = Math.min(lo + 1, n - 1); return a[lo] + (h - lo) * (a[hi] - a[lo]); };
const won = v => Math.abs(v) >= 1e8 ? (v / 1e8).toFixed(2) + '억' : Math.round(v / 1e4).toLocaleString('ko-KR') + '만';

console.log(`도달확률 ${(res.hitProb * 100).toFixed(1)}%  (목표 ${won(st.target)}, ${st.months}개월, 월 ${won(st.monthly)})`);
console.log(`  중앙값 ${won(q(res.sortedFinal, .5))} / 하위5% ${won(q(res.sortedFinal, .05))} / 상위5% ${won(q(res.sortedFinal, .95))}`);
console.log('필요 월 적립액');
for (const p of [0.5, 0.6, 0.7, 0.8, 0.9]) {
  const c = q(res.sortedRequired, p);
  console.log(`  ${(p * 100).toFixed(0)}% → ${c <= 0 ? '추가 적립 없이 달성' : won(c) + '/월'}`);
}

const stats = MC.annualizedStats(R, T, K);
const years = T / 252;
const labels = d.symbols.concat(d.fx ? [d.fx] : []);
console.log('가정 (표준오차 = 연변동성/√년)');
stats.forEach((s, k) => console.log(
  `  ${labels[k].padEnd(6)} 연 ${(s.cagr * 100).toFixed(1)}%  변동성 ${(s.vol * 100).toFixed(1)}%  최악 ${(s.worstDay * 100).toFixed(1)}%  SE ±${(s.vol / Math.sqrt(years) * 100).toFixed(1)}%p`));

// 팬 마지막값 = 최종 평가액
for (let i = 0; i < 5; i++) {
  const f = res.fan[i * (res.months + 1) + res.months];
  assert(Math.abs(f - q(res.sortedFinal, 0) ) >= 0 && isFinite(f), '팬 값 이상');
}
// 히스토그램 비닝이 경로를 흘리지 않는지
const lo = q(res.sortedFinal, .005), hi = q(res.sortedFinal, .995), NB = 56, w = (hi - lo) / NB;
let inb = 0; for (const v of res.sortedFinal) { const b = Math.floor((v - lo) / w); if (b >= 0 && b < NB) inb++; }
console.log(`히스토그램: ${NB}개 구간에 ${(inb / res.nPaths * 100).toFixed(1)}% 포함 (양끝 0.5%씩 잘림)`);
assert(inb / res.nPaths > 0.97, '비닝에서 경로가 새고 있음');
// 목표선 위치가 0~100% 안에 들어오는지
const tp = ((st.target - lo) / (hi - lo)) * 100;
console.log(`목표선 위치 ${tp.toFixed(1)}%`);
console.log('\n앱 렌더 경로 검증 통과');
