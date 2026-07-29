/* 시뮬은 메인 스레드를 막지 않도록 워커에서 돈다. */
importScripts("./mc.js");

self.onmessage = function (e) {
  var o = e.data;
  try {
    var res = MC.simulate({
      R: o.R, T: o.T, K: o.K,
      nAssets: o.nAssets, fxCol: o.fxCol,
      months: o.months, nPaths: o.nPaths, block: o.block,
      holdings: o.holdings, weights: o.weights,
      monthly: o.monthly, target: o.target,
      assetAdj: o.assetAdj, fxAdj: o.fxAdj,
      seed: o.seed, fanCount: o.fanCount,
      onProgress: function (p) { self.postMessage({ type: "progress", p: p }); },
    });
    self.postMessage({
      type: "done",
      hitProb: res.hitProb,
      sortedFinal: res.sortedFinal,
      sortedRequired: res.sortedRequired,
      fan: res.fan,
      fanCount: res.fanCount,
      months: res.months,
      stats: MC.annualizedStats(o.R, o.T, o.K),
    }, [res.sortedFinal.buffer, res.sortedRequired.buffer].concat(res.fan ? [res.fan.buffer] : []));
  } catch (err) {
    self.postMessage({ type: "error", message: String(err && err.message ? err.message : err) });
  }
};
