/* 블록 부트스트랩 몬테카를로 — 순수 계산부.
   워커에서 importScripts 로, 노드에서 require 로 똑같이 쓰인다. */
(function (root) {
  "use strict";

  var DAYS_PER_MONTH = 21;
  var TRADING_DAYS = 252;

  /* 시드 고정 RNG. 같은 입력이면 같은 결과가 나와야 한다. */
  function mulberry32(a) {
    return function () {
      a |= 0;
      a = (a + 0x6d2b79f5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  /* R: 길이 T*K 의 평탄화된 일간 로그수익률. 자산 열이 앞, 환율 열은 fxCol. */
  function annualizedStats(R, T, K) {
    var mean = new Float64Array(K);
    var vari = new Float64Array(K);
    var worst = new Float64Array(K).fill(Infinity);
    var t, k, v;
    for (t = 0; t < T; t++)
      for (k = 0; k < K; k++) {
        v = R[t * K + k];
        mean[k] += v;
        if (v < worst[k]) worst[k] = v;
      }
    for (k = 0; k < K; k++) mean[k] /= T;
    for (t = 0; t < T; t++)
      for (k = 0; k < K; k++) {
        v = R[t * K + k] - mean[k];
        vari[k] += v * v;
      }
    var out = [];
    for (k = 0; k < K; k++) {
      out.push({
        cagr: Math.exp(mean[k] * TRADING_DAYS) - 1,
        vol: Math.sqrt(vari[k] / (T - 1)) * Math.sqrt(TRADING_DAYS),
        worstDay: worst[k],
      });
    }
    return out;
  }

  /* 최종 평가액은 월 적립액 c 에 대해 선형이다:  final = A + c*B
     그래서 경로별로 목표를 맞추는 데 필요했던 적립액을 (target-A)/B 로 역산한다. */
  function simulate(o) {
    var R = o.R,
      T = o.T,
      K = o.K,
      nAssets = o.nAssets,
      fxCol = o.fxCol == null ? -1 : o.fxCol,
      M = o.months,
      nPaths = o.nPaths,
      block = o.block,
      holdings = o.holdings,
      weights = o.weights,
      monthly = o.monthly,
      target = o.target,
      assetAdj = o.assetAdj || 0,
      fxAdj = o.fxAdj || 0,
      fanCount = Math.min(o.fanCount || 0, nPaths),
      onProgress = o.onProgress;

    var rand = mulberry32((o.seed || 1) >>> 0);
    var final = new Float64Array(nPaths);
    var required = new Float64Array(nPaths);
    var cum = new Float64Array((M + 1) * K);
    var run = new Float64Array(K);
    var g = new Float64Array(nAssets);
    var S = new Float64Array(nAssets);
    var fan = fanCount > 0 ? new Float64Array(fanCount * (M + 1)) : null;
    var i, m, d, k, off, base, pos, remain, shiftA, shiftF, totFx, fxPart, A, B, e, v;

    for (i = 0; i < nPaths; i++) {
      run.fill(0);
      for (k = 0; k < K; k++) cum[k] = 0;
      remain = 0;
      pos = 0;

      /* 순환 블록 부트스트랩: 블록 단위로 뽑아 변동성 군집과 자산 간 동시성을 보존 */
      for (m = 0; m < M; m++) {
        for (d = 0; d < DAYS_PER_MONTH; d++) {
          if (remain === 0) {
            pos = (rand() * T) | 0;
            remain = block;
          }
          base = pos * K;
          for (k = 0; k < K; k++) run[k] += R[base + k];
          pos = pos + 1 === T ? 0 : pos + 1;
          remain--;
        }
        off = (m + 1) * K;
        for (k = 0; k < K; k++) cum[off + k] = run[k];
      }

      /* 과거에서 상속된 드리프트를 연율 기준으로 깎는다. 변동성·꼬리는 그대로 둔다. */
      if (assetAdj || fxAdj) {
        for (m = 0; m <= M; m++) {
          off = m * K;
          shiftA = (m * DAYS_PER_MONTH * assetAdj) / TRADING_DAYS;
          shiftF = (m * DAYS_PER_MONTH * fxAdj) / TRADING_DAYS;
          for (k = 0; k < nAssets; k++) cum[off + k] -= shiftA;
          if (fxCol >= 0) cum[off + fxCol] -= shiftF;
        }
      }

      totFx = fxCol >= 0 ? cum[M * K + fxCol] : 0;
      A = 0;
      B = 0;
      for (m = 0; m <= M; m++) {
        off = m * K;
        fxPart = fxCol >= 0 ? totFx - cum[off + fxCol] : 0;
        for (k = 0; k < nAssets; k++) g[k] = Math.exp(cum[M * K + k] - cum[off + k] + fxPart);
        if (m === 0) for (k = 0; k < nAssets; k++) A += holdings[k] * g[k];
        if (m < M) for (k = 0; k < nAssets; k++) B += weights[k] * g[k];
      }
      final[i] = A + monthly * B;
      required[i] = B > 0 ? Math.max(0, (target - A) / B) : Infinity;

      /* 앞쪽 몇 개 경로만 시간축 궤적을 남긴다 (화면의 경로 팬용) */
      if (i < fanCount) {
        S.fill(0);
        for (m = 0; m <= M; m++) {
          off = m * K;
          fxPart = fxCol >= 0 ? cum[off + fxCol] : 0;
          v = 0;
          for (k = 0; k < nAssets; k++) {
            e = Math.exp(cum[off + k] + fxPart);
            v += e * (holdings[k] + monthly * weights[k] * S[k]);
          }
          fan[i * (M + 1) + m] = v;
          for (k = 0; k < nAssets; k++) S[k] += Math.exp(-(cum[off + k] + fxPart));
        }
      }

      if (onProgress && (i & 1023) === 1023) onProgress((i + 1) / nPaths);
    }

    var sorted = final.slice().sort();
    var reqSorted = required.slice().sort();
    var hit = 0;
    for (i = 0; i < nPaths; i++) if (final[i] >= target) hit++;

    return {
      hitProb: hit / nPaths,
      final: final,
      sortedFinal: sorted,
      sortedRequired: reqSorted,
      fan: fan,
      fanCount: fanCount,
      months: M,
      nPaths: nPaths,
    };
  }

  /* 정렬된 배열에서 분위수 (선형 보간) */
  function quantile(sorted, p) {
    var n = sorted.length;
    if (n === 0) return NaN;
    var h = (n - 1) * p;
    var lo = Math.floor(h);
    var hi = Math.min(lo + 1, n - 1);
    return sorted[lo] + (h - lo) * (sorted[hi] - sorted[lo]);
  }

  root.MC = {
    simulate: simulate,
    annualizedStats: annualizedStats,
    quantile: quantile,
    mulberry32: mulberry32,
    DAYS_PER_MONTH: DAYS_PER_MONTH,
    TRADING_DAYS: TRADING_DAYS,
  };
})(typeof self !== "undefined" ? self : globalThis);
