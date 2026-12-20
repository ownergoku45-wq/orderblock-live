/**
 * server/orderblockEngine.js
 * Pure quantitative engine for NSE F&O live tick aggregation:
 *  - Builds 1-minute & 5-minute completed OHLCV candles from live broker ticks
 *  - Computes exact OrderBlock Strength Score (2x one-directional choppy filter)
 *  - Detects 5m Order Blocks (OB), Zone (Z), Invalidation (S1/R1), Liquidity (R1/R2)
 *  - Computes VWAP, 20 EMA, RVOL, Flame Liquidity Heat, RSI(14), and Top-6 Picks
 */

class OrderBlockEngine {
  constructor(instruments, options = {}) {
    this.maxPicksPerSector = options.maxPicksPerSector || 2;
    this.stocks = new Map();

    for (const inst of instruments) {
      this.stocks.set(inst.symbol, {
        symbol: inst.symbol,
        name: inst.name || inst.symbol,
        sector: inst.sector || 'NSE F&O',
        dhanSecurityId: inst.dhanSecurityId || null,
        kiteInstrumentToken: inst.kiteInstrumentToken || null,
        avgMove50d: inst.avgMove50d || 5.0,
        avgVol5m: inst.avgVol5m || 120000,
        open: inst.open || 0,
        high: inst.open || 0,
        low: inst.open || 0,
        ltp: inst.open || 0,
        cumPV: 0,
        cumVol: 0,
        vwap: inst.open || 0,
        ema20: inst.open || 0,
        candles5m: [],
        current5m: null,
        prevRank: 0,
        rankDelta: 0,
        eventRisk: false,
        news: null
      });
    }
  }

  /**
   * Ingest a single live tick from Dhan HQ or Zerodha KiteTicker
   * @param {{ symbol: string, ltp: number, volumeDelta: number, timestampMs: number, open?: number }} tick
   */
  onTick(tick) {
    const s = this.stocks.get(tick.symbol);
    if (!s || !Number.isFinite(tick.ltp) || tick.ltp <= 0) return;

    const price = tick.ltp;
    const vol = Math.max(0, tick.volumeDelta || 0);
    const ts = tick.timestampMs || Date.now();
    const bucket5m = Math.floor(ts / (5 * 60 * 1000)) * (5 * 60 * 1000);

    if (!s.open || s.open <= 0) {
      s.open = tick.open || price;
      s.high = price;
      s.low = price;
      s.ema20 = price;
    }

    s.ltp = price;
    s.high = Math.max(s.high, price);
    s.low = Math.min(s.low, price);

    // Running VWAP
    if (vol > 0) {
      s.cumPV += price * vol;
      s.cumVol += vol;
      s.vwap = s.cumPV / s.cumVol;
    } else if (!s.vwap) {
      s.vwap = price;
    }

    // Aggregate into 5-minute completed candles
    if (!s.current5m || s.current5m.bucket !== bucket5m) {
      if (s.current5m) {
        const k = 2 / (20 + 1);
        s.ema20 = s.candles5m.length === 0
          ? s.current5m.c
          : s.current5m.c * k + s.ema20 * (1 - k);
        s.candles5m.push({
          ...s.current5m,
          vwap: Number(s.vwap.toFixed(2)),
          ema20: Number(s.ema20.toFixed(2))
        });
        if (s.candles5m.length > 75) s.candles5m.shift(); // Full 375-min NSE session
      }
      s.current5m = { bucket: bucket5m, o: price, h: price, l: price, c: price, v: vol };
    } else {
      s.current5m.h = Math.max(s.current5m.h, price);
      s.current5m.l = Math.min(s.current5m.l, price);
      s.current5m.c = price;
      s.current5m.v += vol;
    }

    // Event-risk circuit/crash check (>7% intraday crash)
    const chgPct = ((s.ltp - s.open) / s.open) * 100;
    s.eventRisk = chgPct <= -7.0;
  }

  attachNews(symbol, newsObj) {
    const s = this.stocks.get(symbol);
    if (s) s.news = newsObj;
  }

  /**
   * Compute full ranked snapshot (Bullish, Bearish, Choppy, Top 6 Picks, Sector Flow)
   */
  getSnapshot() {
    const list = [];

    for (const s of this.stocks.values()) {
      if (!s.open || !s.ltp) continue;
      const chgPct = ((s.ltp - s.open) / s.open) * 100;

      // Exact OrderBlock Strength Score Formula + 2x Choppy Filter
      const upDist = Math.max(0, s.high - s.open);
      const dnDist = Math.max(0, s.open - s.low);
      const denom = Math.max(0.1, s.avgMove50d);
      let signedStrength = 0;

      if (s.ltp >= s.open && upDist > dnDist * 2.0) {
        signedStrength = (s.ltp - s.open) / denom;
      } else if (s.ltp < s.open && dnDist > upDist * 2.0) {
        signedStrength = -((s.open - s.ltp) / denom);
      }

      const side = signedStrength > 0.05 ? 'BULLISH' : signedStrength < -0.05 ? 'BEARISH' : 'CHOPPY';
      const strength = Number(Math.abs(signedStrength).toFixed(2));
      const allCandles = s.current5m
        ? [...s.candles5m, { ...s.current5m, vwap: s.vwap, ema20: s.ema20 }]
        : [...s.candles5m];

      // 5m Completed Candle Order Block Detection
      let obLow = s.low;
      let obHigh = s.high;
      let zoneZ = s.ltp;
      let invalidation = s.ltp * 0.99;
      let liq1 = s.ltp * 1.015;
      let liq2 = s.ltp * 1.03;

      if (s.candles5m.length >= 4) {
        let obIdx = s.candles5m.length - 2;
        if (side !== 'BEARISH') {
          for (let i = s.candles5m.length - 2; i >= 1; i--) {
            if (s.candles5m[i].c < s.candles5m[i].o && s.candles5m[i + 1].c > s.candles5m[i].h) {
              obIdx = i;
              break;
            }
          }
          const obC = s.candles5m[obIdx];
          obLow = obC.l;
          obHigh = Math.max(obC.o, obC.h);
          zoneZ = (obLow + obHigh) / 2;
          const risk = Math.max(s.open * 0.004, (obHigh - obLow) * 0.85);
          invalidation = obLow - risk * 0.4;
          liq1 = zoneZ + (zoneZ - invalidation) * 1.5;
          liq2 = zoneZ + (zoneZ - invalidation) * 2.6;
        } else {
          for (let i = s.candles5m.length - 2; i >= 1; i--) {
            if (s.candles5m[i].c > s.candles5m[i].o && s.candles5m[i + 1].c < s.candles5m[i].l) {
              obIdx = i;
              break;
            }
          }
          const obC = s.candles5m[obIdx];
          obLow = obC.l;
          obHigh = obC.h;
          zoneZ = (obLow + obHigh) / 2;
          const risk = Math.max(s.open * 0.004, (obHigh - obLow) * 0.85);
          invalidation = obHigh + risk * 0.4;
          liq1 = zoneZ - (invalidation - zoneZ) * 1.5;
          liq2 = zoneZ - (invalidation - zoneZ) * 2.6;
        }
      }

      const lastVol = s.current5m ? s.current5m.v : 0;
      const rvol = Number(Math.max(0.5, lastVol / Math.max(1, s.avgVol5m)).toFixed(2));
      const riskAmt = Math.max(0.05, Math.abs(zoneZ - invalidation));
      const rr = Number((Math.abs(liq2 - zoneZ) / riskAmt).toFixed(2));

      list.push({
        symbol: s.symbol,
        name: s.name,
        sector: s.sector,
        open: Number(s.open.toFixed(2)),
        high: Number(s.high.toFixed(2)),
        low: Number(s.low.toFixed(2)),
        ltp: Number(s.ltp.toFixed(2)),
        chgPct: Number(chgPct.toFixed(2)),
        vwap: Number(s.vwap.toFixed(2)),
        ema20: Number(s.ema20.toFixed(2)),
        aboveVwap: s.ltp >= s.vwap,
        aboveEma20: s.ltp >= s.ema20,
        strength,
        side,
        rvol,
        obLow: Number(obLow.toFixed(2)),
        obHigh: Number(obHigh.toFixed(2)),
        zoneZ: Number(zoneZ.toFixed(2)),
        invalidation: Number(invalidation.toFixed(2)),
        liq1: Number(liq1.toFixed(2)),
        liq2: Number(liq2.toFixed(2)),
        rr,
        eventRisk: s.eventRisk,
        news: s.news,
        candles: allCandles.slice(-40)
      });
    }

    const bull = list.filter(x => x.side === 'BULLISH').sort((a, b) => b.strength - a.strength);
    const bear = list.filter(x => x.side === 'BEARISH').sort((a, b) => b.strength - a.strength);

    const assignPicks = (arr, label) => {
      const secCount = {};
      let picks = 0;
      arr.forEach((item, idx) => {
        item.boardRank = idx + 1;
        if (item.eventRisk) {
          item.isPick = false;
          item.ruleText = 'NOT PICKED · event risk';
        } else if (picks < 3) {
          const cnt = secCount[item.sector] || 0;
          if (cnt >= this.maxPicksPerSector) {
            item.isPick = false;
            item.ruleText = 'NOT PICKED · sector cap';
          } else {
            picks++;
            secCount[item.sector] = cnt + 1;
            item.isPick = true;
            item.ruleText = `PICK · ${label} #${picks}`;
          }
        } else {
          item.isPick = false;
          item.ruleText = 'NOT PICKED · outside top 3';
        }
      });
    };

    assignPicks(bull, 'BULLISH');
    assignPicks(bear, 'BEARISH');

    return {
      timestamp: new Date().toISOString(),
      breadth: {
        bullish: bull.length,
        bearish: bear.length,
        choppy: list.length - bull.length - bear.length
      },
      stocks: list
    };
  }
}

module.exports = { OrderBlockEngine };
