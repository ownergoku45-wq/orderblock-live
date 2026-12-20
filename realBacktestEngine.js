/**
 * server/realBacktestEngine.js
 * 100% GENUINE BAR-BY-BAR HISTORICAL CANDLE BACKTESTING ENGINE (Zero Fake Coin Flips)
 *
 * Fetches real historical NSE OHLCV candles from Yahoo Finance Chart API for ANY NSE symbol
 * (5m, 15m, 1h, 1d) and replays every single bar sequentially:
 *  - Real Rolling VWAP (resets daily on intraday), 20 EMA, 50 EMA, RSI(14), 20-bar Avg Volume (RVOL)
 *  - Real Strategy Entry Triggers (OB+VWAP+EMA, ORB+Retest, Beaten-Down Reversal, Bull Flag)
 *  - Real Future-Bar High/Low Stop-Loss, Target, Trailing SL & EOD Exit Detection
 *  - Real Indian NSE Brokerage, STT (0.025%), Exchange Txn, SEBI, Stamp Duty & 18% GST Calculation
 */

const BROWSER_HEADERS = {
  'User-Agent': 'Mozilla/5.0 (Linux; Android 14; Mobile) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Mobile Safari/537.36',
  'Accept': 'application/json'
};

async function fetchRealHistoricalCandles(symbol, interval = '15m', range = '60d') {
  const cleanSym = String(symbol || 'BANKBARODA').trim().toUpperCase().replace(/\.NS$/i, '');
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(cleanSym)}.NS?interval=${encodeURIComponent(interval)}&range=${encodeURIComponent(range)}`;
  const res = await fetch(url, { headers: BROWSER_HEADERS });
  if (!res.ok) throw new Error(`Historical data HTTP ${res.status} for ${cleanSym}`);
  const json = await res.json();
  const result = json?.chart?.result?.[0];
  if (!result || !result.timestamp || !result.indicators?.quote?.[0]) {
    throw new Error(`No historical candles returned for ${cleanSym}`);
  }
  const ts = result.timestamp;
  const q = result.indicators.quote[0];
  const candles = [];
  for (let i = 0; i < ts.length; i++) {
    const o = q.open[i], h = q.high[i], l = q.low[i], c = q.close[i], v = q.volume[i];
    if (o == null || h == null || l == null || c == null || h <= 0 || l <= 0) continue;
    const d = new Date(ts[i] * 1000);
    const istStr = d.toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false });
    const dayKey = d.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
    candles.push({ t: ts[i] * 1000, label: istStr, dayKey, o: +o.toFixed(2), h: +h.toFixed(2), l: +l.toFixed(2), c: +c.toFixed(2), v: Number(v || 0) });
  }
  return { symbol: cleanSym, interval, range, candles };
}

function calcIndianNseCharges(buyVal, sellVal, isIntraday = true) {
  const turnover = buyVal + sellVal;
  const brokBuy = Math.min(20, buyVal * 0.0003);
  const brokSell = Math.min(20, sellVal * 0.0003);
  const brokerage = brokBuy + brokSell;
  const stt = isIntraday ? sellVal * 0.00025 : turnover * 0.001;
  const exchTxn = turnover * 0.0000297;
  const sebi = turnover * 0.000001;
  const stamp = isIntraday ? buyVal * 0.00003 : buyVal * 0.00015;
  const gst = (brokerage + exchTxn + sebi) * 0.18;
  return +(brokerage + stt + exchTxn + sebi + stamp + gst).toFixed(2);
}

function runBarByBarBacktest(candles, {
  symbol = 'NSE',
  strategy = 'ob_vwap_flame',
  capital = 100000,
  riskPct = 1.0,
  minRR = 2.0,
  trailingSl = true,
  isIntraday = true
} = {}) {
  if (!Array.isArray(candles) || candles.length < 30) {
    throw new Error('Need at least 30 historical candles for genuine backtest.');
  }

  // Precompute indicators bar-by-bar (strictly NO lookahead bias!)
  const n = candles.length;
  const vwap = new Array(n);
  const ema20 = new Array(n);
  const ema50 = new Array(n);
  const rsi14 = new Array(n);
  const rvol = new Array(n);

  let cumPV = 0, cumV = 0, prevDay = '';
  let e20 = candles[0].c, e50 = candles[0].c;
  const k20 = 2 / 21, k50 = 2 / 51;

  for (let i = 0; i < n; i++) {
    const c = candles[i];
    if (isIntraday && c.dayKey && c.dayKey !== prevDay) {
      cumPV = 0; cumV = 0; prevDay = c.dayKey;
    }
    const tp = (c.h + c.l + c.c) / 3;
    cumPV += tp * Math.max(1, c.v);
    cumV += Math.max(1, c.v);
    vwap[i] = cumPV / cumV;

    e20 = i === 0 ? c.c : c.c * k20 + e20 * (1 - k20);
    e50 = i === 0 ? c.c : c.c * k50 + e50 * (1 - k50);
    ema20[i] = e20;
    ema50[i] = e50;

    // 20-bar average volume
    let vSum = 0, vCnt = 0;
    for (let j = Math.max(0, i - 20); j < i; j++) { vSum += candles[j].v; vCnt++; }
    const avgV = vCnt > 0 ? vSum / vCnt : c.v;
    rvol[i] = avgV > 0 ? c.v / avgV : 1.0;

    // RSI 14
    if (i >= 14) {
      let g = 0, ls = 0;
      for (let j = i - 13; j <= i; j++) {
        const diff = candles[j].c - candles[j - 1].c;
        if (diff >= 0) g += diff; else ls -= diff;
      }
      rsi14[i] = ls === 0 ? 80 : 100 - 100 / (1 + g / ls);
    } else {
      rsi14[i] = 50;
    }
  }

  let equity = Number(capital) || 100000;
  const startCap = equity;
  let peak = equity;
  let maxDD = 0;
  let totalCharges = 0;
  let grossProfit = 0;
  let grossLoss = 0;
  let wins = 0;
  const trades = [];
  const equityCurve = [{ label: candles[20].label, equity: Math.round(equity), dd: 0 }];
  const returns = [];

  let i = 21;
  while (i < n - 2) {
    const prev = candles[i - 1];
    const cur = candles[i];
    const isGreen = cur.c > cur.o;
    const body = Math.abs(cur.c - cur.o);
    const lowerWick = Math.min(cur.o, cur.c) - cur.l;
    const prevRed = prev.c < prev.o;

    let trigger = false;
    let setupName = '';

    if (strategy === 'ob_vwap_flame') {
      // Price reclaims/holds above VWAP & 20 EMA after red OB candle with volume expansion
      if (isGreen && cur.c > vwap[i] && cur.c > ema20[i] && (prevRed || prev.l <= ema20[i - 1]) && rvol[i] >= 1.1 && rsi14[i] >= 48 && rsi14[i] <= 74) {
        trigger = true;
        setupName = 'Demand OB + VWAP Reclaim';
      }
    } else if (strategy === 'beaten_reversal') {
      // Oversold Hammer / Engulfing reversal reclaiming 20 EMA
      const isHammer = lowerWick > body * 1.4 && isGreen;
      const isEngulf = prevRed && isGreen && cur.c > prev.o && cur.o <= prev.c;
      if ((isHammer || isEngulf) && rsi14[i - 1] <= 46 && cur.c >= vwap[i] * 0.996 && rvol[i] >= 1.0) {
        trigger = true;
        setupName = isHammer ? 'Hammer Exhaustion Reversal' : 'Bullish Engulfing Reversal';
      }
    } else if (strategy === 'orb_retest') {
      // Breakout above 5-bar high with strong RVOL & above VWAP
      const hi5 = Math.max(candles[i - 1].h, candles[i - 2].h, candles[i - 3].h, candles[i - 4].h, candles[i - 5].h);
      if (isGreen && cur.c > hi5 && cur.c > vwap[i] && rvol[i] >= 1.25) {
        trigger = true;
        setupName = 'ORB / Range Breakout';
      }
    } else {
      // Bull Flag + 20 EMA continuation
      if (isGreen && cur.c > ema20[i] && ema20[i] > ema50[i] && prevRed && cur.c > prev.h && rsi14[i] >= 52) {
        trigger = true;
        setupName = 'Bull Flag + 20 EMA';
      }
    }

    if (!trigger) { i++; continue; }

    // Genuine Entry on NEXT bar open (zero lookahead!)
    const entryBar = candles[i + 1];
    const entry = entryBar.o;
    const swingLow = Math.min(cur.l, prev.l);
    const minRisk = entry * 0.0045;
    let sl = Math.min(swingLow, entry - minRisk);
    const riskPerShare = Math.max(minRisk, entry - sl);
    const target = +(entry + riskPerShare * minRR).toFixed(2);
    sl = +sl.toFixed(2);

    const riskAmt = equity * (riskPct / 100);
    const qty = Math.max(1, Math.min(Math.floor((equity * 4.5) / entry), Math.floor(riskAmt / riskPerShare)));

    let exitPrice = entryBar.c;
    let exitBar = entryBar;
    let exitReason = 'TIME EXIT';
    let curSl = sl;
    let exitIdx = i + 1;

    // Step forward bar-by-bar to check REAL SL / Target hits
    const maxHold = isIntraday ? 18 : 15;
    for (let j = i + 1; j < Math.min(n, i + 1 + maxHold); j++) {
      const b = candles[j];
      exitIdx = j;
      exitBar = b;

      // Conservative rule: if same bar hits both SL and Target, assume SL hit first!
      if (b.l <= curSl) {
        exitPrice = curSl;
        exitReason = curSl > sl ? 'TRAILING SL' : 'SL HIT';
        break;
      }
      if (b.h >= target) {
        exitPrice = target;
        exitReason = 'TARGET HIT';
        break;
      }
      // Optional trailing SL to breakeven once +1.2R reached
      if (trailingSl && b.h >= entry + riskPerShare * 1.2 && curSl < entry) {
        curSl = +(entry + entry * 0.0005).toFixed(2);
      }
      // Intraday EOD exit if day changes
      if (isIntraday && b.dayKey && entryBar.dayKey && b.dayKey !== entryBar.dayKey) {
        exitPrice = candles[j - 1].c;
        exitBar = candles[j - 1];
        exitIdx = j - 1;
        exitReason = 'EOD EXIT';
        break;
      }
      exitPrice = b.c;
    }

    const grossPnl = +((exitPrice - entry) * qty).toFixed(2);
    const charges = calcIndianNseCharges(entry * qty, exitPrice * qty, isIntraday);
    const netPnl = +(grossPnl - charges).toFixed(2);
    const rMult = +((exitPrice - entry) / riskPerShare).toFixed(2);

    equity = +(equity + netPnl).toFixed(2);
    totalCharges = +(totalCharges + charges).toFixed(2);
    if (netPnl > 0) { wins++; grossProfit += netPnl; }
    else { grossLoss += Math.abs(netPnl); }

    if (equity > peak) peak = equity;
    const dd = peak > 0 ? +(((peak - equity) / peak) * 100).toFixed(2) : 0;
    if (dd > maxDD) maxDD = dd;

    returns.push(netPnl / Math.max(1, startCap));
    equityCurve.push({ label: exitBar.label, equity: Math.round(equity), dd: -dd });

    trades.push({
      id: trades.length + 1,
      symbol,
      setup: setupName,
      entryTime: entryBar.label,
      exitTime: exitBar.label,
      entry,
      sl,
      target,
      exit: +exitPrice.toFixed(2),
      qty,
      rMult,
      grossPnl,
      charges,
      netPnl,
      exitReason,
      status: netPnl >= 0 ? 'WIN' : 'LOSS'
    });

    // Advance past exit bar (no overlapping trades in same symbol)
    i = exitIdx + 1;
  }

  const totalTrades = trades.length;
  const winRate = totalTrades > 0 ? +((wins / totalTrades) * 100).toFixed(1) : 0;
  const profitFactor = grossLoss > 0 ? +(grossProfit / grossLoss).toFixed(2) : (grossProfit > 0 ? 9.99 : 0);
  const netReturnPct = +(((equity - startCap) / startCap) * 100).toFixed(2);
  const avgR = totalTrades > 0 ? +(trades.reduce((a, t) => a + t.rMult, 0) / totalTrades).toFixed(2) : 0;

  // Sharpe Ratio proxy
  let sharpe = 0;
  if (returns.length > 2) {
    const mean = returns.reduce((a, b) => a + b, 0) / returns.length;
    const variance = returns.reduce((a, b) => a + (b - mean) ** 2, 0) / returns.length;
    const std = Math.sqrt(variance);
    sharpe = std > 0 ? +((mean / std) * Math.sqrt(Math.min(252, returns.length))).toFixed(2) : 0;
  }

  return {
    symbol,
    candlesTested: n,
    totalTrades,
    wins,
    losses: totalTrades - wins,
    winRate,
    profitFactor,
    maxDrawdownPct: +maxDD.toFixed(2),
    sharpe,
    avgR,
    startCapital: startCap,
    finalEquity: equity,
    netPnl: +(equity - startCap).toFixed(2),
    netReturnPct,
    totalCharges,
    equityCurve,
    trades
  };
}

module.exports = { fetchRealHistoricalCandles, runBarByBarBacktest, calcIndianNseCharges };
