"use strict";

/* ── 통화 표기 ─────────────────────────────────────────────────────── */
var CUR = {
  KRW: {
    unit: 10000, // 입력 단위: 만원
    fmt: function (v) {
      if (!isFinite(v)) return "—";
      return Math.abs(v) >= 1e8
        ? (v / 1e8).toFixed(2) + "억"
        : Math.round(v / 1e4).toLocaleString("ko-KR") + "만";
    },
    axis: function (v) { return (v / 1e8).toFixed(1) + "억"; },
  },
  USD: {
    unit: 1,
    fmt: function (v) { return isFinite(v) ? "$" + Math.round(v).toLocaleString("en-US") : "—"; },
    axis: function (v) { return "$" + Math.round(v / 1000) + "k"; },
  },
};

var DATA = null, WORKER = null, LAST = null, BUSY = false;
var $ = function (id) { return document.getElementById(id); };
var num = function (s) { var v = parseFloat(String(s).replace(/[^\d.-]/g, "")); return isFinite(v) ? v : 0; };
var group = function (v) { return v.toLocaleString("ko-KR"); };

/* ── 저장 (실패해도 앱은 돌아간다) ──────────────────────────────────── */
function save(state) { try { localStorage.setItem("mcgoal", JSON.stringify(state)); } catch (e) {} }
function load() { try { return JSON.parse(localStorage.getItem("mcgoal") || "null"); } catch (e) { return null; } }

/* ── 데이터 ────────────────────────────────────────────────────────── */
function boot() {
  fetch("./data/returns.json", { cache: "no-cache" })
    .then(function (r) { if (!r.ok) throw 0; return r.json(); })
    .then(function (d) { start(d, false); })
    .catch(function () {
      fetch("./data/returns.sample.json")
        .then(function (r) { if (!r.ok) throw 0; return r.json(); })
        .then(function (d) { start(d, true); })
        .catch(function () {
          $("boot").textContent = "데이터 파일이 없습니다. build_data.py를 실행해 data/returns.json을 만드세요.";
        });
    });
}

function start(d, isSample) {
  DATA = d;
  DATA.R = Float64Array.from(d.logret);
  DATA.T = d.logret.length / d.cols;
  $("boot").hidden = true;
  $("app").hidden = false;
  if (isSample) $("sampleWarn").hidden = false;
  $("stamp").textContent = d.start + " ~ " + d.end;
  $("dataNote").textContent =
    "관측 " + d.start + " ~ " + d.end + " (" + DATA.T.toLocaleString("ko-KR") + " 거래일) · " +
    "데이터 생성 " + d.generated + " · 한 달 21거래일 기준, 적립은 매월 초";

  buildAssets();
  restore();
  bind();
  run();
}

function buildAssets() {
  var st = load();
  var tb = $("assetBody"); tb.innerHTML = "";
  DATA.symbols.forEach(function (s, i) {
    var prev = st && st.assets && st.assets[s];
    var tr = document.createElement("tr");
    tr.innerHTML =
      "<td>" + s + "</td>" +
      '<td><input type="text" inputmode="numeric" data-hold="' + s + '" value="' + (prev ? group(prev.h) : "0") + '"></td>' +
      '<td><input type="text" inputmode="decimal" data-w="' + s + '" value="' + (prev ? prev.w : (i === 0 ? 1 : 0)) + '"></td>';
    tb.appendChild(tr);
  });
}

function restore() {
  var st = load(); if (!st) { setDefaults(); return; }
  $("currency").value = st.currency || "KRW";
  $("monthly").value = group(st.monthly || 0);
  $("target").value = group(st.target || 0);
  $("months").value = st.months || 84;
  $("block").value = st.block || 21;
  $("paths").value = st.paths || 20000;
  $("useFx").checked = st.useFx !== false;
  $("assetAdj").value = st.assetAdj || 0;
  $("fxAdj").value = st.fxAdj || 0;
}

function setDefaults() {
  $("monthly").value = "300";
  $("target").value = "100,000";
  $("months").value = "84";
}

/* ── 입력 읽기 ─────────────────────────────────────────────────────── */
function readState() {
  var cur = $("currency").value, u = CUR[cur].unit;
  var assets = {}, holdings = [], weights = [], wsum = 0;
  DATA.symbols.forEach(function (s) {
    var h = num(document.querySelector('[data-hold="' + s + '"]').value);
    var w = num(document.querySelector('[data-w="' + s + '"]').value);
    assets[s] = { h: h, w: w };
    holdings.push(h * u);
    weights.push(w); wsum += w;
  });
  if (wsum > 0) weights = weights.map(function (w) { return w / wsum; });
  return {
    currency: cur, assets: assets,
    holdings: Float64Array.from(holdings), weights: Float64Array.from(weights), wsum: wsum,
    monthly: num($("monthly").value), target: num($("target").value),
    months: Math.max(1, Math.round(num($("months").value))),
    block: +$("block").value, paths: +$("paths").value,
    useFx: $("useFx").checked && !!DATA.fx,
    assetAdj: +$("assetAdj").value, fxAdj: +$("fxAdj").value,
  };
}

/* ── 실행 ──────────────────────────────────────────────────────────── */
function run() {
  if (BUSY) return;
  var st = readState();
  save(st);

  var d = new Date();
  d.setMonth(d.getMonth() + st.months);
  $("whenNote").textContent = d.getFullYear() + "년 " + (d.getMonth() + 1) + "월";
  $("assetAdjOut").textContent = st.assetAdj + "%p";
  $("fxAdjOut").textContent = st.fxAdj + "%p";

  if (st.wsum <= 0) {
    $("probline").textContent = "적립 비중의 합이 0입니다. 새로 넣는 돈을 어느 종목에 배분할지 정하세요.";
    return;
  }

  var u = CUR[st.currency].unit;
  var nA = DATA.symbols.length;

  BUSY = true;
  $("run").disabled = true;
  $("run").textContent = "계산 중";

  if (!WORKER) {
    WORKER = new Worker("./worker.js");
    WORKER.onmessage = function (e) {
      if (e.data.type === "progress") { $("run").textContent = "계산 중 " + Math.round(e.data.p * 100) + "%"; return; }
      BUSY = false; $("run").disabled = false; $("run").textContent = "다시 계산";
      if (e.data.type === "error") { $("probline").textContent = "계산 실패: " + e.data.message; return; }
      LAST = e.data; render(e.data, readState());
    };
    WORKER.onerror = function () {
      BUSY = false; $("run").disabled = false; $("run").textContent = "다시 계산";
      $("probline").textContent = "워커를 띄우지 못했습니다. 로컬 파일(file://)이 아니라 웹 서버로 열어야 합니다.";
    };
  }

  WORKER.postMessage({
    R: DATA.R, T: DATA.T, K: DATA.cols,
    nAssets: nA, fxCol: st.useFx ? nA : -1,
    months: st.months, nPaths: st.paths, block: st.block,
    holdings: st.holdings, weights: st.weights,
    monthly: st.monthly * u, target: st.target * u,
    assetAdj: st.assetAdj / 100, fxAdj: st.fxAdj / 100,
    seed: 20260729, fanCount: 140,
  });
}

/* ── 렌더 ──────────────────────────────────────────────────────────── */
function render(res, st) {
  var C = CUR[st.currency], u = C.unit, target = st.target * u;
  var q = function (arr, p) {
    var n = arr.length, h = (n - 1) * p, lo = Math.floor(h), hi = Math.min(lo + 1, n - 1);
    return arr[lo] + (h - lo) * (arr[hi] - arr[lo]);
  };

  /* 확률 */
  var pct = res.hitProb * 100;
  $("prob").textContent = pct >= 99.95 ? "99.9" : pct.toFixed(1);
  var med = q(res.sortedFinal, 0.5);
  $("probline").innerHTML =
    st.months + "개월 뒤 <b>" + C.fmt(target) + "</b>을(를) 넘길 확률. " +
    "중앙값은 <b>" + C.fmt(med) + "</b>, 하위 5%는 <b>" + C.fmt(q(res.sortedFinal, 0.05)) + "</b>입니다.";

  /* 분포 스트립 — 목표선이 분포를 가른다 */
  var lo = q(res.sortedFinal, 0.005), hi = q(res.sortedFinal, 0.995);
  if (target > lo && target < hi) { /* 목표가 화면 안 */ }
  else { lo = Math.min(lo, target * 0.9); hi = Math.max(hi, target * 1.1); }
  var NB = 56, counts = new Array(NB).fill(0), w = (hi - lo) / NB;
  for (var i = 0; i < res.sortedFinal.length; i++) {
    var b = Math.floor((res.sortedFinal[i] - lo) / w);
    if (b >= 0 && b < NB) counts[b]++;
  }
  var mx = Math.max.apply(null, counts) || 1;
  var bars = $("bars"); bars.innerHTML = "";
  for (var j = 0; j < NB; j++) {
    var sp = document.createElement("span");
    sp.style.height = Math.max(1, (counts[j] / mx) * 100) + "%";
    if (lo + (j + 0.5) * w >= target) sp.className = "on";
    bars.appendChild(sp);
  }
  var tp = Math.min(100, Math.max(0, ((target - lo) / (hi - lo)) * 100));
  var tl = $("targetLine");
  tl.style.left = tp + "%";
  tl.classList.toggle("flip", tp > 62);
  $("targetLabel").textContent = "목표 " + C.fmt(target);
  $("axLo").textContent = C.axis(lo);
  $("axHi").textContent = C.axis(hi);

  /* 역산표 */
  var body = $("needBody"); body.innerHTML = "";
  [0.5, 0.6, 0.7, 0.8, 0.9].forEach(function (p) {
    var c = q(res.sortedRequired, p);
    var tr = document.createElement("tr");
    var txt = !isFinite(c) ? "—" : c <= 0 ? "추가 적립 없이 달성" : C.fmt(c) + " / 월";
    tr.innerHTML = "<td>" + Math.round(p * 100) + "%</td><td>" + txt + "</td>";
    if (Math.abs(p - Math.round(res.hitProb * 10) / 10) < 1e-9) tr.className = "mine";
    body.appendChild(tr);
  });

  /* 가정 */
  var years = DATA.T / 252;
  var ab = $("assumeBody"); ab.innerHTML = "";
  var labels = DATA.symbols.concat(st.useFx && DATA.fx ? [DATA.fx] : []);
  var maxSe = 0;
  res.stats.forEach(function (s, k) {
    if (k >= labels.length) return;
    var isFx = k >= DATA.symbols.length;
    var adj = (isFx ? st.fxAdj : st.assetAdj) / 100;
    var se = s.vol / Math.sqrt(years);
    if (!isFx) maxSe = Math.max(maxSe, se);
    var tr = document.createElement("tr");
    tr.innerHTML =
      "<td>" + labels[k] + "</td>" +
      "<td>" + ((s.cagr - adj) * 100).toFixed(1) + "%</td>" +
      "<td>" + (s.vol * 100).toFixed(1) + "%</td>" +
      "<td>" + (s.worstDay * 100).toFixed(1) + "%</td>";
    ab.appendChild(tr);
  });
  $("seWarn").textContent =
    "연 수익률 추정의 표준오차는 최대 ±" + (maxSe * 100).toFixed(1) + "%p입니다 " +
    "(연 변동성 ÷ √" + years.toFixed(1) + "년). 95% 구간으로 보면 ±" + (maxSe * 196).toFixed(0) +
    "%p. 이 시뮬의 드리프트는 그 정도로 못 믿는 값이고, 도달 확률은 그 가정의 결과이지 시장의 예측이 아닙니다.";

  drawFan(res, st, target, C);
}

/* ── 경로 팬 ───────────────────────────────────────────────────────── */
function drawFan(res, st, target, C) {
  var cv = $("fan"), ctx = cv.getContext("2d");
  var dpr = window.devicePixelRatio || 1;
  var W = cv.clientWidth, H = 180;
  cv.width = W * dpr; cv.height = H * dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, W, H);
  if (!res.fan || !res.fanCount) return;

  var M = res.months, n = res.fanCount, PAD = 4;
  var vals = res.fan, mn = Infinity, mx = -Infinity;
  for (var i = 0; i < vals.length; i++) { if (vals[i] < mn) mn = vals[i]; if (vals[i] > mx) mx = vals[i]; }
  mn = Math.max(mn, 1); mx = Math.max(mx, target * 1.05, mn * 1.01);
  var lmn = Math.log(mn), lmx = Math.log(mx);
  var X = function (m) { return (m / M) * (W - 1); };
  var Y = function (v) { return H - PAD - ((Math.log(Math.max(v, mn)) - lmn) / (lmx - lmn)) * (H - PAD * 2); };

  /* 목표선 */
  ctx.strokeStyle = "#E8583F"; ctx.lineWidth = 1; ctx.setLineDash([3, 3]);
  ctx.beginPath(); ctx.moveTo(0, Y(target)); ctx.lineTo(W, Y(target)); ctx.stroke();
  ctx.setLineDash([]);

  /* 경로 — 목표 달성 여부로 색을 나눈다 */
  for (var p = 0; p < n; p++) {
    var end = vals[p * (M + 1) + M];
    ctx.strokeStyle = end >= target ? "rgba(217,164,65,.34)" : "rgba(126,130,153,.22)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (var m = 0; m <= M; m++) {
      var y = Y(vals[p * (M + 1) + m]);
      m === 0 ? ctx.moveTo(X(m), y) : ctx.lineTo(X(m), y);
    }
    ctx.stroke();
  }

  ctx.fillStyle = "#7E8299"; ctx.font = "10px system-ui,sans-serif";
  ctx.fillText("목표 " + C.fmt(target), 2, Math.max(9, Y(target) - 4));

  var hitPaths = 0;
  for (var k = 0; k < n; k++) if (vals[k * (M + 1) + M] >= target) hitPaths++;
  $("fanNote").textContent =
    n + "개 경로를 세로 로그 스케일로 그렸습니다. 금색이 목표를 넘긴 경로(" + hitPaths + "개). " +
    "같은 확률이라도 도중에 얼마나 흔들리는지는 이 그림에서만 보입니다.";
}

/* ── 이벤트 ────────────────────────────────────────────────────────── */
function bind() {
  $("run").addEventListener("click", run);
  ["currency", "block", "paths", "useFx"].forEach(function (id) {
    $(id).addEventListener("change", run);
  });
  ["assetAdj", "fxAdj"].forEach(function (id) {
    $(id).addEventListener("input", function () {
      $(id + "Out").textContent = $(id).value + "%p";
    });
    $(id).addEventListener("change", run);
  });
  ["monthly", "target", "months"].forEach(function (id) {
    $(id).addEventListener("change", run);
  });
  document.getElementById("assetBody").addEventListener("change", run);
  var rt;
  window.addEventListener("resize", function () {
    clearTimeout(rt);
    rt = setTimeout(function () {
      if (!LAST) return;
      var st = readState(), C = CUR[st.currency];
      drawFan(LAST, st, st.target * C.unit, C);
    }, 150);
  });
}

boot();

/* 서비스워커 — 오프라인으로 열리게 한다. https 또는 localhost 에서만 등록된다. */
if ("serviceWorker" in navigator) {
  window.addEventListener("load", function () {
    navigator.serviceWorker.register("./sw.js").catch(function () {});
  });
}
