#!/usr/bin/env python3
"""과거 일간 로그수익률을 JSON으로 굽는다.

앱에는 서버가 없다. 이 파일이 데이터의 전부다.

왜 이래도 되는가
----------------
시뮬이 쓰는 건 과거 수년치로 추정한 수익률 **분포**다. 여기에 한 달 치가 더
붙어도 연 수익률·변동성 추정치는 소수점 아래에서 움직인다. 진짜로 최신이어야
하는 값은 현재 보유 평가액 하나인데, 그건 앱에서 손으로 넣는다.
그러니 분기에 한 번쯤 돌려서 갈아끼우면 충분하다.

사용법
------
    pip install yfinance pandas numpy
    python build_data.py --tickers AVGO QQQ --years 10
    python build_data.py --sample          # 네트워크 없이 합성 샘플만 생성
"""

from __future__ import annotations

import argparse
import json
from datetime import date, datetime
from pathlib import Path

import numpy as np

FX_SYMBOL = "USDKRW=X"  # 야후의 USD/KRW
FX_LABEL = "원/달러"


def build(tickers: list[str], years: int, with_fx: bool) -> dict:
    import pandas as pd
    import yfinance as yf

    symbols = list(tickers) + ([FX_SYMBOL] if with_fx else [])
    raw = yf.download(symbols, period=f"{years}y", auto_adjust=True, progress=False, threads=False)
    if raw is None or raw.empty:
        raise SystemExit("야후에서 데이터를 받지 못했습니다. pip install -U yfinance 후 다시 시도하세요.")

    px = raw["Close"] if isinstance(raw.columns, pd.MultiIndex) else raw[["Close"]]
    if not isinstance(raw.columns, pd.MultiIndex):
        px.columns = symbols
    missing = [s for s in symbols if s not in px.columns]
    if missing:
        raise SystemExit(f"찾을 수 없는 티커: {', '.join(missing)}")

    px = px[symbols].dropna(how="any")
    if len(px) < 250:
        raise SystemExit(f"공통 거래일이 {len(px)}일뿐입니다. 티커나 기간을 조정하세요.")

    logret = np.log(px / px.shift(1)).dropna(how="any")
    return pack(
        logret.to_numpy(float),
        tickers,
        with_fx,
        str(logret.index[0].date()),
        str(logret.index[-1].date()),
    )


def build_sample(tickers: list[str], years: int, with_fx: bool) -> dict:
    """네트워크 없이 도는 합성 데이터. 배포용이 아니라 화면 확인용이다."""
    rng = np.random.default_rng(20260729)
    n = int(years * 252)
    k = len(tickers) + (1 if with_fx else 0)
    # 국면이 바뀌는 t분포 — 정규분포보다는 시장에 가깝게, 그래도 어디까지나 가짜
    scale = np.array([0.019, 0.011, 0.0045][:k])
    drift = np.array([0.00040, 0.00032, 0.00006][:k])
    z = rng.standard_t(4.5, size=(n, k)) / np.sqrt(4.5 / 2.5)
    regime = np.repeat(rng.normal(1.0, 0.35, size=(n // 42 + 1, 1)), 42, axis=0)[:n]
    data = drift + z * scale * np.abs(regime)
    end = date.today()
    return pack(data, tickers, with_fx, str(end.replace(year=end.year - years)), str(end), sample=True)


def pack(arr: np.ndarray, tickers: list[str], with_fx: bool, start: str, end: str, sample=False) -> dict:
    return {
        "generated": datetime.now().strftime("%Y-%m-%d"),
        "sample": sample,
        "start": start,
        "end": end,
        "symbols": list(tickers),
        "fx": FX_LABEL if with_fx else None,
        "cols": arr.shape[1],
        "logret": [round(float(v), 8) for v in arr.ravel()],
    }


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--tickers", nargs="+", default=["AVGO", "QQQ"])
    ap.add_argument("--years", type=int, default=10)
    ap.add_argument("--no-fx", action="store_true", help="환율 열을 빼고 굽는다")
    ap.add_argument("--sample", action="store_true", help="네트워크 없이 합성 샘플 생성")
    ap.add_argument("--out", default=None)
    a = ap.parse_args()

    with_fx = not a.no_fx
    if a.sample:
        payload = build_sample(a.tickers, a.years, with_fx)
        out = Path(a.out or "data/returns.sample.json")
    else:
        payload = build(a.tickers, a.years, with_fx)
        out = Path(a.out or "data/returns.json")

    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(payload, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")

    rows = payload["cols"] and len(payload["logret"]) // payload["cols"]
    kind = "합성 샘플" if payload["sample"] else "실제 시장 데이터"
    print(f"{out}  ({kind})")
    print(f"  종목 {', '.join(payload['symbols'])}" + (f" + {payload['fx']}" if payload["fx"] else ""))
    print(f"  {payload['start']} ~ {payload['end']}, {rows:,} 거래일, {out.stat().st_size / 1024:.0f} KB")
    if not payload["sample"]:
        print("  sw.js 의 VERSION 을 올려야 폰에 캐시된 데이터가 갱신됩니다.")


if __name__ == "__main__":
    main()
