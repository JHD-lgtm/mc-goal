require('./mc.js');
const assert = require('assert');
const DPM = MC.DAYS_PER_MONTH;

// ── 1. 무변동성 닫힌 해 ───────────────────────────────────────────────
{
  const r = 0.10 / 252, T = 2000, M = 24;
  const R = new Float64Array(T).fill(r);
  const res = MC.simulate({
    R, T, K: 1, nAssets: 1, fxCol: -1, months: M, nPaths: 50, block: 21,
    holdings: new Float64Array([1000]), weights: new Float64Array([1]),
    monthly: 100, target: 0, seed: 1, fanCount: 5,
  });
  let b = 0; for (let j = 1; j <= M; j++) b += Math.exp(r * DPM * j);
  const expect = 1000 * Math.exp(r * DPM * M) + 100 * b;
  const err = Math.max(...Array.from(res.final, v => Math.abs(v - expect)));
  console.log(`[1] 닫힌 해 ${expect.toFixed(4)} / 시뮬 ${res.final[0].toFixed(4)} / 오차 ${err.toExponential(2)}`);
  assert(err < 1e-8, '무변동성 케이스 불일치');
  // 경로 팬의 마지막 값이 최종 평가액과 같아야 한다
  const fanEnd = res.fan[0 * (M + 1) + M];
  console.log(`[2] 경로 팬 마지막값 ${fanEnd.toFixed(4)} vs final ${res.final[0].toFixed(4)}`);
  assert(Math.abs(fanEnd - res.final[0]) < 1e-6, '팬 궤적과 최종값 불일치');
}

// ── 3. 역산 적립액이 실제 그 확률을 만드는지 ──────────────────────────
{
  const data = require('./parity_input.json');
  const T = data.T, K = data.K;
  const R = Float64Array.from(data.R);
  const common = {
    R, T, K, nAssets: 2, fxCol: 2, months: 84, nPaths: 40000, block: 21,
    holdings: Float64Array.from([2e8, 1e8]), weights: Float64Array.from([0.7, 0.3]),
    target: 6.0e9, seed: 20260729,
  };
  const base = MC.simulate({ ...common, monthly: 3e6, fanCount: 100 });
  console.log(`[3] 도달확률 ${(base.hitProb * 100).toFixed(2)}% / 중앙값 ${(MC.quantile(base.sortedFinal, .5) / 1e8).toFixed(2)}억`);
  for (const p of [0.5, 0.7, 0.9]) {
    const c = MC.quantile(base.sortedRequired, p);
    const chk = MC.simulate({ ...common, monthly: c });
    console.log(`    목표확률 ${(p * 100).toFixed(0)}% → 필요 월적립 ${(c / 1e4).toFixed(0)}만원 → 실제 ${(chk.hitProb * 100).toFixed(1)}%`);
    assert(Math.abs(chk.hitProb - p) < 0.01, '역산 실패');
  }
  // 파이썬 결과와 비교
  const py = data.python;
  console.log(`[4] 파이썬 ${(py.hitProb * 100).toFixed(2)}% / JS ${(base.hitProb * 100).toFixed(2)}% (차 ${Math.abs(py.hitProb - base.hitProb * 100 / 100).toFixed(4)})`);
  assert(Math.abs(py.hitProb - base.hitProb) < 0.012, '파이썬-JS 결과 괴리');
  const pyMed = py.median, jsMed = MC.quantile(base.sortedFinal, .5);
  console.log(`    중앙값 파이썬 ${(pyMed / 1e8).toFixed(2)}억 / JS ${(jsMed / 1e8).toFixed(2)}억 (차 ${(Math.abs(pyMed - jsMed) / pyMed * 100).toFixed(2)}%)`);
  assert(Math.abs(pyMed - jsMed) / pyMed < 0.03, '중앙값 괴리');

  // 속도
  const t0 = Date.now();
  MC.simulate({ ...common, monthly: 3e6, nPaths: 20000 });
  console.log(`[5] 20,000경로 × 84개월 × 3열: ${Date.now() - t0}ms`);
}

// ── 6. 블록 길이에 따른 꼬리 ──────────────────────────────────────────
{
  const data = require('./parity_input.json');
  const R = Float64Array.from(data.R);
  const out = [];
  for (const b of [1, 21, 63]) {
    const r = MC.simulate({
      R, T: data.T, K: data.K, nAssets: 2, fxCol: 2, months: 84, nPaths: 8000, block: b,
      holdings: Float64Array.from([2e8, 1e8]), weights: Float64Array.from([0.7, 0.3]),
      monthly: 3e6, target: 6.0e9, seed: 7,
    });
    out.push(`${b}일=${(MC.quantile(r.sortedFinal, .05) / 1e8).toFixed(2)}억`);
  }
  console.log(`[6] 블록별 하위 5% 최종액: ${out.join(', ')}`);
}
console.log('\n전부 통과');
