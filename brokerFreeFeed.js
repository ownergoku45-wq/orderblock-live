/**
 * server/brokerFreeFeed.js
 * BROKER-FREE ALL-NSE 2,855+ STOCKS LIVE/NEAR-LIVE FEED (Zero Broker Account Required)
 *
 * Tier 1: Official NSE Public Equity & SME Master CSVs (~2,441 Mainboard + ~414 SME = ~2,855 stocks)
 * Tier 2: NSE Official Broad-Market Snapshot Poller (NIFTY 500 / NIFTY TOTAL MARKET, ~15-20s cycle)
 * Tier 3: Yahoo Finance (.NS) Bulk Quote Poller (50 symbols/batch across all 2,855 NSE stocks)
 *
 * Note: Public broker-free feeds refresh every 15-60 seconds (not sub-second tick-by-tick like
 * paid Dhan/Zerodha WebSockets), and are subject to NSE/Yahoo rate limits.
 */

const NSE_MAINBOARD_CSV = 'https://nsearchives.nseindia.com/content/equities/EQUITY_L.csv';
const NSE_SME_CSV = 'https://nsearchives.nseindia.com/emerge/corporates/content/SME_EQUITY_L.csv';

const BROWSER_HEADERS = {
  'User-Agent': 'Mozilla/5.0 (Linux; Android 14; Mobile) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Mobile Safari/537.36',
  'Accept': 'application/json,text/plain,*/*',
  'Accept-Language': 'en-IN,en;q=0.9'
};

function parseCsvLine(line) {
  const out = [];
  let cur = '', inQ = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') inQ = !inQ;
    else if (ch === ',' && !inQ) { out.push(cur.trim()); cur = ''; }
    else cur += ch;
  }
  out.push(cur.trim());
  return out;
}

/**
 * Downloads all ~2,441 NSE Mainboard + ~414 NSE SME symbols directly from NSE Archives (No Broker API)
 */
async function fetchPublicNse2855Master(includeSme = true) {
  const results = [];

  // 1. NSE Mainboard (~2,441 companies)
  try {
    const res = await fetch(NSE_MAINBOARD_CSV, { headers: BROWSER_HEADERS });
    if (res.ok) {
      const text = await res.text();
      const lines = text.split(/\r?\n/);
      for (let i = 1; i < lines.length; i++) {
        if (!lines[i]) continue;
        const cols = parseCsvLine(lines[i]);
        const sym = cols[0];
        const name = cols[1];
        const series = (cols[2] || '').toUpperCase();
        if (!sym || (series !== 'EQ' && series !== 'BE')) continue;
        results.push({
          symbol: sym,
          name: name || sym,
          sector: 'NSE Mainboard',
          segment: 'MAINBOARD',
          isin: cols[6] || '',
          lotSize: Number(cols[5]) || 1
        });
      }
    }
  } catch (err) {
    console.warn('[BrokerFree] Mainboard CSV fetch skipped:', err.message);
  }

  // 2. NSE SME Emerge (~414 companies)
  if (includeSme) {
    try {
      const res = await fetch(NSE_SME_CSV, { headers: BROWSER_HEADERS });
      if (res.ok) {
        const text = await res.text();
        const lines = text.split(/\r?\n/);
        for (let i = 1; i < lines.length; i++) {
          if (!lines[i]) continue;
          const cols = parseCsvLine(lines[i]);
          const sym = cols[0];
          const name = cols[1];
          if (!sym) continue;
          results.push({
            symbol: sym,
            name: name || sym,
            sector: 'NSE SME',
            segment: 'SME',
            isin: cols[6] || '',
            lotSize: Number(cols[5]) || 1
          });
        }
      }
    } catch (err) {
      console.warn('[BrokerFree] SME CSV fetch skipped:', err.message);
    }
  }

  return results;
}

class BrokerFreeAllNsePoller {
  constructor({ instruments, onTick, onStatus }) {
    this.instruments = instruments || [];
    this.onTick = onTick;
    this.onStatus = onStatus || (() => {});
    this.nseCookie = '';
    this.nseTimer = null;
    this.yahooTimer = null;
    this.batchCursor = 0;
    this.running = false;
  }

  updateInstruments(instruments) {
    this.instruments = instruments || [];
    this.batchCursor = 0;
  }

  stop() {
    this.running = false;
    if (this.nseTimer) { clearInterval(this.nseTimer); this.nseTimer = null; }
    if (this.yahooTimer) { clearInterval(this.yahooTimer); this.yahooTimer = null; }
  }

  async _refreshNseCookie() {
    try {
      const res = await fetch('https://www.nseindia.com/', { headers: BROWSER_HEADERS });
      const rawCookies = res.headers.getSetCookie ? res.headers.getSetCookie() : [];
      if (rawCookies.length) {
        this.nseCookie = rawCookies.map(c => c.split(';')[0]).join('; ');
      }
    } catch (_) {}
  }

  async _pollNseBroadMarket() {
    if (!this.running) return;
    try {
      if (!this.nseCookie) await this._refreshNseCookie();
      const indices = ['NIFTY%20TOTAL%20MARKET', 'NIFTY%20500'];
      for (const idx of indices) {
        const res = await fetch(`https://www.nseindia.com/api/equity-stockIndices?index=${idx}`, {
          headers: { ...BROWSER_HEADERS, Referer: 'https://www.nseindia.com/', Cookie: this.nseCookie }
        });
        if (res.status === 401 || res.status === 403) {
          await this._refreshNseCookie();
          continue;
        }
        if (!res.ok) continue;
        const json = await res.json();
        const rows = Array.isArray(json?.data) ? json.data : [];
        let updated = 0;
        for (const r of rows) {
          if (!r.symbol || r.symbol.startsWith('NIFTY')) continue;
          const ltp = Number(r.lastPrice);
          if (!ltp || ltp <= 0) continue;
          this.onTick({
            symbol: r.symbol,
            ltp,
            open: Number(r.open) || ltp,
            high: Number(r.dayHigh) || ltp,
            low: Number(r.dayLow) || ltp,
            prevClose: Number(r.previousClose) || ltp,
            volume: Number(r.totalTradedVolume) || 0,
            ts: Date.now()
          });
          updated++;
        }
        if (updated > 0) {
          this.onStatus({ provider: 'free', connected: true, subscribedCount: this.instruments.length, lastNseBatch: updated });
          break;
        }
      }
    } catch (err) {
      console.warn('[BrokerFree NSE Poll]', err.message);
    }
  }

  async _pollYahooBatch() {
    if (!this.running || !this.instruments.length) return;
    const batchSize = 50;
    const slice = this.instruments.slice(this.batchCursor, this.batchCursor + batchSize);
    this.batchCursor += batchSize;
    if (this.batchCursor >= this.instruments.length) this.batchCursor = 0;

    const symbolsParam = slice.map(i => `${encodeURIComponent(i.symbol)}.NS`).join(',');
    try {
      const url = `https://query1.finance.yahoo.com/v7/finance/quote?symbols=${symbolsParam}`;
      const res = await fetch(url, { headers: BROWSER_HEADERS });
      if (!res.ok) return;
      const json = await res.json();
      const quotes = json?.quoteResponse?.result || [];
      for (const q of quotes) {
        const sym = String(q.symbol || '').replace(/\.NS$/i, '');
        const ltp = Number(q.regularMarketPrice);
        if (!sym || !ltp || ltp <= 0) continue;
        this.onTick({
          symbol: sym,
          ltp,
          open: Number(q.regularMarketOpen) || ltp,
          high: Number(q.regularMarketDayHigh) || ltp,
          low: Number(q.regularMarketDayLow) || ltp,
          prevClose: Number(q.regularMarketPreviousClose) || ltp,
          volume: Number(q.regularMarketVolume) || 0,
          ts: Date.now()
        });
      }
    } catch (_) {}
  }

  start() {
    this.running = true;
    this.onStatus({ provider: 'free', connected: true, subscribedCount: this.instruments.length });
    console.log(`[BrokerFree] Started Zero-Broker All-NSE Poller for ${this.instruments.length} stocks (NSE Total Market + Yahoo .NS batches).`);

    // Immediate first pass
    this._pollNseBroadMarket();
    this._pollYahooBatch();

    // Refresh top 750 NSE stocks every 20 seconds
    this.nseTimer = setInterval(() => this._pollNseBroadMarket(), 20000);
    // Cycle 50 stocks every 1.2s => sweeps all ~2,855 NSE Mainboard + SME stocks every ~68 seconds
    this.yahooTimer = setInterval(() => this._pollYahooBatch(), 1200);
  }
}

module.exports = { fetchPublicNse2855Master, BrokerFreeAllNsePoller };
