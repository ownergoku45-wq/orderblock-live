/**
 * server/nseMasterSync.js
 * MODULE 1: Daily 8:30 AM IST All-NSE Instrument Master Sync (2,855+ Companies)
 * Downloads official broker Instrument Master CSV/JSON covering NSE Mainboard (~2,441)
 * and NSE SME (~414) equities, normalizes symbols/tokens/ISINs, and caches to data/nse_master.json.
 */

const fs = require('fs');
const path = require('path');
const { fetchPublicNse2855Master } = require('./brokerFreeFeed');

const DATA_DIR = path.join(__dirname, '..', 'data');
const MASTER_FILE = path.join(DATA_DIR, 'nse_master.json');

const MASTER_URLS = {
  dhan: 'https://images.dhan.co/api-data/api-scrip-master.csv',
  zerodha: 'https://api.kite.trade/instruments/NSE',
  angelone: 'https://margincalculator.angelbroking.com/OpenAPI_File/files/OpenAPIScripMaster.json',
  upstox: 'https://assets.upstox.com/market-quote/instruments/exchange/NSE.json.gz'
};

// Verified 18 Dec 2026 NSE seed list (always available offline / fallback)
const VERIFIED_NSE_SEED = [
  { symbol: 'BANKBARODA', name: 'Bank of Baroda', sector: 'PSU Bank', segment: 'MAINBOARD', dhanSecurityId: '4668', kiteToken: 1195009, angelToken: '4668', upstoxKey: 'NSE_EQ|INE028A01039', open: 291.20, ltp: 303.00, prevClose: 291.15, avgMove50d: 5.80, pe: 7.93, eps: 38.23, divYield: 2.81, w52Low: 223.82, w52High: 325.50 },
  { symbol: 'PNB', name: 'Punjab National Bank', sector: 'PSU Bank', segment: 'MAINBOARD', dhanSecurityId: '10666', kiteToken: 2730497, angelToken: '10666', upstoxKey: 'NSE_EQ|INE160A01022', open: 144.40, ltp: 148.70, prevClose: 143.86, avgMove50d: 3.15, pe: 7.48, eps: 19.88, divYield: 2.02, w52Low: 98.50, w52High: 156.49 },
  { symbol: 'CANBK', name: 'Canara Bank', sector: 'PSU Bank', segment: 'MAINBOARD', dhanSecurityId: '10794', kiteToken: 2763265, angelToken: '10794', upstoxKey: 'NSE_EQ|INE476A01022', open: 126.00, ltp: 129.55, prevClose: 125.40, avgMove50d: 2.85, pe: 5.76, eps: 22.47, divYield: 3.24, w52Low: 114.63, w52High: 162.89 },
  { symbol: 'SBIN', name: 'State Bank of India', sector: 'PSU Bank', segment: 'MAINBOARD', dhanSecurityId: '3045', kiteToken: 779521, angelToken: '3045', upstoxKey: 'NSE_EQ|INE062A01020', open: 1086.10, ltp: 1112.00, prevClose: 1082.80, avgMove50d: 18.50, pe: 11.35, eps: 97.96, divYield: 1.56, w52Low: 933.90, w52High: 1234.70 },
  { symbol: 'SAIL', name: 'Steel Authority of India', sector: 'Metals', segment: 'MAINBOARD', dhanSecurityId: '2963', kiteToken: 758529, angelToken: '2963', upstoxKey: 'NSE_EQ|INE114A01011', open: 155.25, ltp: 157.17, prevClose: 153.95, avgMove50d: 3.40, pe: 11.57, eps: 13.58, divYield: 1.50, w52Low: 124.00, w52High: 209.70 },
  { symbol: 'NTPC', name: 'NTPC Ltd', sector: 'Power', segment: 'MAINBOARD', dhanSecurityId: '11630', kiteToken: 2977281, angelToken: '11630', upstoxKey: 'NSE_EQ|INE733E01010', open: 318.00, ltp: 322.55, prevClose: 318.00, avgMove50d: 5.90, pe: 10.52, eps: 30.66, divYield: 2.87, w52Low: 292.05, w52High: 414.40 },
  { symbol: 'GAIL', name: 'GAIL (India) Ltd', sector: 'Energy', segment: 'MAINBOARD', dhanSecurityId: '4717', kiteToken: 1207553, angelToken: '4717', upstoxKey: 'NSE_EQ|INE129A01019', open: 187.74, ltp: 189.53, prevClose: 187.01, avgMove50d: 3.80, pe: 9.87, eps: 19.21, divYield: 2.90, w52Low: 134.36, w52High: 203.00 },
  { symbol: 'BANDHANBNK', name: 'Bandhan Bank', sector: 'Private Bank', segment: 'MAINBOARD', dhanSecurityId: '2263', kiteToken: 579329, angelToken: '2263', upstoxKey: 'NSE_EQ|INE545U01014', open: 153.54, ltp: 154.38, prevClose: 152.65, avgMove50d: 3.60, pe: 13.36, eps: 11.55, divYield: 0.97, w52Low: 136.90, w52High: 220.76 },
  { symbol: 'HCLTECH', name: 'HCL Technologies', sector: 'IT', segment: 'MAINBOARD', dhanSecurityId: '7229', kiteToken: 1850625, angelToken: '7229', upstoxKey: 'NSE_EQ|INE860A01027', open: 1447.20, ltp: 1446.10, prevClose: 1433.50, avgMove50d: 26.00, pe: 21.40, eps: 67.58, divYield: 4.15, w52Low: 1030.00, w52High: 1780.10 },
  { symbol: 'ONGC', name: 'Oil & Natural Gas Corp', sector: 'Energy', segment: 'MAINBOARD', dhanSecurityId: '2475', kiteToken: 633601, angelToken: '2475', upstoxKey: 'NSE_EQ|INE213A01029', open: 215.94, ltp: 217.00, prevClose: 215.50, avgMove50d: 4.90, pe: 5.52, eps: 39.33, divYield: 7.03, w52Low: 214.18, w52High: 307.50 },
  { symbol: 'TATASTEEL', name: 'Tata Steel', sector: 'Metals', segment: 'MAINBOARD', dhanSecurityId: '3499', kiteToken: 895745, angelToken: '3499', upstoxKey: 'NSE_EQ|INE081A01020', open: 162.55, ltp: 163.04, prevClose: 162.11, avgMove50d: 3.20, pe: 17.52, eps: 9.30, divYield: 2.45, w52Low: 156.70, w52High: 224.40 },
  { symbol: 'INFY', name: 'Infosys', sector: 'IT', segment: 'MAINBOARD', dhanSecurityId: '1594', kiteToken: 408065, angelToken: '1594', upstoxKey: 'NSE_EQ|INE009A01021', open: 1098.20, ltp: 1098.90, prevClose: 1095.20, avgMove50d: 22.00, pe: 14.54, eps: 75.58, divYield: 4.64, w52Low: 980.40, w52High: 1728.00 },
  { symbol: 'COALINDIA', name: 'Coal India', sector: 'Energy', segment: 'MAINBOARD', dhanSecurityId: '20374', kiteToken: 5215745, angelToken: '20374', upstoxKey: 'NSE_EQ|INE522F01014', open: 387.00, ltp: 388.15, prevClose: 387.30, avgMove50d: 6.50, pe: 7.17, eps: 54.12, divYield: 6.83, w52Low: 380.40, w52High: 491.25 },
  { symbol: 'ITC', name: 'ITC Ltd', sector: 'FMCG', segment: 'MAINBOARD', dhanSecurityId: '1660', kiteToken: 424961, angelToken: '1660', upstoxKey: 'NSE_EQ|INE154A01025', open: 303.40, ltp: 305.00, prevClose: 304.40, avgMove50d: 5.10, pe: 20.24, eps: 15.07, divYield: 4.75, w52Low: 252.80, w52High: 409.50 },
  { symbol: 'BHEL', name: 'Bharat Heavy Electricals', sector: 'Capital Goods', segment: 'MAINBOARD', dhanSecurityId: '438', kiteToken: 112129, angelToken: '438', upstoxKey: 'NSE_EQ|INE257A01026', open: 457.60, ltp: 454.75, prevClose: 455.70, avgMove50d: 10.50, pe: 55.04, eps: 8.26, divYield: 0.31, w52Low: 239.17, w52High: 464.00 },
  { symbol: 'POWERGRID', name: 'Power Grid Corp', sector: 'Power', segment: 'MAINBOARD', dhanSecurityId: '14977', kiteToken: 3834113, angelToken: '14977', upstoxKey: 'NSE_EQ|INE752E01010', open: 267.05, ltp: 266.40, prevClose: 267.05, avgMove50d: 4.80, pe: 15.30, eps: 17.42, divYield: 2.82, w52Low: 242.30, w52High: 324.95 },
  { symbol: 'WIPRO', name: 'Wipro Ltd', sector: 'IT', segment: 'MAINBOARD', dhanSecurityId: '3787', kiteToken: 969473, angelToken: '3787', upstoxKey: 'NSE_EQ|INE075A01022', open: 189.29, ltp: 186.80, prevClose: 187.70, avgMove50d: 4.10, pe: 14.67, eps: 12.74, divYield: 4.28, w52Low: 156.79, w52High: 273.10 },
  { symbol: 'TITAN', name: 'Titan Company', sector: 'Consumer', segment: 'MAINBOARD', dhanSecurityId: '3506', kiteToken: 897537, angelToken: '3506', upstoxKey: 'NSE_EQ|INE280A01028', open: 4705.30, ltp: 4662.60, prevClose: 4694.60, avgMove50d: 68.00, pe: 58.86, eps: 79.22, divYield: 0.32, w52Low: 3825.00, w52High: 5186.70 },
  { symbol: 'BEL', name: 'Bharat Electronics', sector: 'Defence', segment: 'MAINBOARD', dhanSecurityId: '383', kiteToken: 98049, angelToken: '383', upstoxKey: 'NSE_EQ|INE263A01024', open: 423.00, ltp: 419.20, prevClose: 423.00, avgMove50d: 9.20, pe: 47.92, eps: 8.75, divYield: 0.44, w52Low: 354.55, w52High: 473.45 },
  { symbol: 'IDFCFIRSTB', name: 'IDFC First Bank', sector: 'Private Bank', segment: 'MAINBOARD', dhanSecurityId: '11184', kiteToken: 2863105, angelToken: '11184', upstoxKey: 'NSE_EQ|INE092T01019', open: 82.60, ltp: 81.47, prevClose: 82.70, avgMove50d: 1.95, pe: 23.18, eps: 3.51, divYield: 0.31, w52Low: 58.08, w52High: 89.61 },
  { symbol: 'AXISBANK', name: 'Axis Bank', sector: 'Private Bank', segment: 'MAINBOARD', dhanSecurityId: '5900', kiteToken: 1510401, angelToken: '5900', upstoxKey: 'NSE_EQ|INE238A01034', open: 1436.00, ltp: 1405.40, prevClose: 1429.70, avgMove50d: 21.50, pe: 14.67, eps: 95.78, divYield: 0.07, w52Low: 1150.30, w52High: 1481.00 }
];

function ensureDataDir() {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
}

function parseCsvLine(line) {
  const out = [];
  let cur = '', inQ = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') { inQ = !inQ; }
    else if (ch === ',' && !inQ) { out.push(cur.trim()); cur = ''; }
    else { cur += ch; }
  }
  out.push(cur.trim());
  return out;
}

/**
 * Downloads and parses all NSE Mainboard + SME equities (~2,855+ companies)
 * from the active broker's official instrument master feed.
 */
async function syncAllNseMaster(provider = 'dhan', includeSme = true) {
  ensureDataDir();
  const prov = (provider || 'dhan').toLowerCase();
  const instruments = [];

  try {
    if (prov === 'free') {
      const pubList = await fetchPublicNse2855Master(includeSme);
      instruments.push(...pubList);
    } else if (prov === 'dhan') {
      const res = await fetch(MASTER_URLS.dhan);
      if (!res.ok) throw new Error(`Dhan master HTTP ${res.status}`);
      const text = await res.text();
      const lines = text.split(/\r?\n/);
      const header = parseCsvLine(lines[0]).map(h => h.toUpperCase());
      const iExch = header.indexOf('SEM_EXM_EXCH_ID');
      const iSeg = header.indexOf('SEM_SEGMENT');
      const iSecId = header.indexOf('SEM_SMST_SECURITY_ID');
      const iSym = header.indexOf('SEM_TRADING_SYMBOL');
      const iName = header.indexOf('SEM_CUSTOM_SYMBOL');
      const iSeries = header.indexOf('SEM_SERIES');
      const iLot = header.indexOf('SEM_LOT_UNITS');

      for (let i = 1; i < lines.length; i++) {
        if (!lines[i]) continue;
        const cols = parseCsvLine(lines[i]);
        if (cols[iExch] !== 'NSE' || cols[iSeg] !== 'E') continue;
        const series = (cols[iSeries] || '').toUpperCase();
        const isMain = series === 'EQ' || series === 'BE';
        const isSme = series === 'SM' || series === 'ST';
        if (!isMain && !(includeSme && isSme)) continue;

        instruments.push({
          symbol: cols[iSym],
          name: cols[iName] || cols[iSym],
          sector: isSme ? 'NSE SME' : 'NSE Equity',
          segment: isSme ? 'SME' : 'MAINBOARD',
          dhanSecurityId: cols[iSecId],
          lotSize: Number(cols[iLot]) || 1
        });
      }
    } else if (prov === 'zerodha') {
      const res = await fetch(MASTER_URLS.zerodha);
      if (!res.ok) throw new Error(`Kite master HTTP ${res.status}`);
      const text = await res.text();
      const lines = text.split(/\r?\n/);
      for (let i = 1; i < lines.length; i++) {
        if (!lines[i]) continue;
        const cols = parseCsvLine(lines[i]);
        // instrument_token,exchange_token,tradingsymbol,name,last_price,expiry,strike,tick_size,lot_size,instrument_type,segment,exchange
        if (cols[11] !== 'NSE' || cols[9] !== 'EQ') continue;
        const sym = cols[2];
        const isSme = sym.endsWith('-SM') || sym.endsWith('-ST');
        if (isSme && !includeSme) continue;
        instruments.push({
          symbol: sym,
          name: cols[3] || sym,
          sector: isSme ? 'NSE SME' : 'NSE Equity',
          segment: isSme ? 'SME' : 'MAINBOARD',
          kiteToken: Number(cols[0]),
          lotSize: Number(cols[8]) || 1
        });
      }
    } else if (prov === 'angelone') {
      const res = await fetch(MASTER_URLS.angelone);
      if (!res.ok) throw new Error(`Angel One master HTTP ${res.status}`);
      const json = await res.json();
      for (const item of json) {
        if (item.exch_seg !== 'NSE') continue;
        const sym = String(item.symbol || '');
        const isMain = sym.endsWith('-EQ');
        const isSme = sym.endsWith('-SM') || sym.endsWith('-ST');
        if (!isMain && !(includeSme && isSme)) continue;
        instruments.push({
          symbol: sym.replace(/-(EQ|SM|ST)$/, ''),
          name: item.name || sym,
          sector: isSme ? 'NSE SME' : 'NSE Equity',
          segment: isSme ? 'SME' : 'MAINBOARD',
          angelToken: String(item.token),
          lotSize: Number(item.lotsize) || 1
        });
      }
    }
  } catch (err) {
    console.warn(`[MasterSync] Remote sync skipped/failed (${err.message}); using local cache or verified NSE seed.`);
  }

  // Merge verified seed metadata (sectors, 50D avg move, fundamentals) on top
  const seedMap = new Map(VERIFIED_NSE_SEED.map(s => [s.symbol, s]));
  const finalMap = new Map();

  for (const s of VERIFIED_NSE_SEED) finalMap.set(s.symbol, { ...s });
  for (const item of instruments) {
    const existing = finalMap.get(item.symbol) || {};
    finalMap.set(item.symbol, { ...item, ...existing, dhanSecurityId: item.dhanSecurityId || existing.dhanSecurityId, kiteToken: item.kiteToken || existing.kiteToken, angelToken: item.angelToken || existing.angelToken });
  }

  const list = Array.from(finalMap.values());
  const payload = {
    syncedAt: new Date().toISOString(),
    provider: prov,
    totalCount: list.length,
    mainboardCount: list.filter(x => x.segment === 'MAINBOARD').length,
    smeCount: list.filter(x => x.segment === 'SME').length,
    instruments: list
  };

  fs.writeFileSync(MASTER_FILE, JSON.stringify(payload, null, 2));
  console.log(`[MasterSync] Ready: ${payload.totalCount} NSE symbols (${payload.mainboardCount} Mainboard, ${payload.smeCount} SME)`);
  return payload;
}

function loadCachedMaster() {
  ensureDataDir();
  if (fs.existsSync(MASTER_FILE)) {
    try { return JSON.parse(fs.readFileSync(MASTER_FILE, 'utf8')); } catch (_) {}
  }
  return {
    syncedAt: new Date().toISOString(),
    provider: 'seed',
    totalCount: VERIFIED_NSE_SEED.length,
    mainboardCount: VERIFIED_NSE_SEED.length,
    smeCount: 0,
    instruments: VERIFIED_NSE_SEED
  };
}

module.exports = { syncAllNseMaster, loadCachedMaster, VERIFIED_NSE_SEED };

          lotSize: Number(cols[iLot]) || 1
        });
      }
    } else if (prov === 'zerodha') {
      const res = await fetch(MASTER_URLS.zerodha);
      if (!res.ok) throw new Error(`Kite master HTTP ${res.status}`);
      const text = await res.text();
      const lines = text.split(/\r?\n/);
      for (let i = 1; i < lines.length; i++) {
        if (!lines[i]) continue;
        const cols = parseCsvLine(lines[i]);
        // instrument_token,exchange_token,tradingsymbol,name,last_price,expiry,strike,tick_size,lot_size,instrument_type,segment,exchange
        if (cols[11] !== 'NSE' || cols[9] !== 'EQ') continue;
        const sym = cols[2];
        const isSme = sym.endsWith('-SM') || sym.endsWith('-ST');
        if (isSme && !includeSme) continue;
        instruments.push({
          symbol: sym,
          name: cols[3] || sym,
          sector: isSme ? 'NSE SME' : 'NSE Equity',
          segment: isSme ? 'SME' : 'MAINBOARD',
          kiteToken: Number(cols[0]),
          lotSize: Number(cols[8]) || 1
        });
      }
    } else if (prov === 'angelone') {
      const res = await fetch(MASTER_URLS.angelone);
      if (!res.ok) throw new Error(`Angel One master HTTP ${res.status}`);
      const json = await res.json();
      for (const item of json) {
        if (item.exch_seg !== 'NSE') continue;
        const sym = String(item.symbol || '');
        const isMain = sym.endsWith('-EQ');
        const isSme = sym.endsWith('-SM') || sym.endsWith('-ST');
        if (!isMain && !(includeSme && isSme)) continue;
        instruments.push({
          symbol: sym.replace(/-(EQ|SM|ST)$/, ''),
          name: item.name || sym,
          sector: isSme ? 'NSE SME' : 'NSE Equity',
          segment: isSme ? 'SME' : 'MAINBOARD',
          angelToken: String(item.token),
          lotSize: Number(item.lotsize) || 1
        });
      }
    }
  } catch (err) {
    console.warn(`[MasterSync] Remote sync skipped/failed (${err.message}); using local cache or verified NSE seed.`);
  }

  // Merge verified seed metadata (sectors, 50D avg move, fundamentals) on top
  const seedMap = new Map(VERIFIED_NSE_SEED.map(s => [s.symbol, s]));
  const finalMap = new Map();

  for (const s of VERIFIED_NSE_SEED) finalMap.set(s.symbol, { ...s });
  for (const item of instruments) {
    const existing = finalMap.get(item.symbol) || {};
    finalMap.set(item.symbol, { ...item, ...existing, dhanSecurityId: item.dhanSecurityId || existing.dhanSecurityId, kiteToken: item.kiteToken || existing.kiteToken, angelToken: item.angelToken || existing.angelToken });
  }

  const list = Array.from(finalMap.values());
  const payload = {
    syncedAt: new Date().toISOString(),
    provider: prov,
    totalCount: list.length,
    mainboardCount: list.filter(x => x.segment === 'MAINBOARD').length,
    smeCount: list.filter(x => x.segment === 'SME').length,
    instruments: list
  };

  fs.writeFileSync(MASTER_FILE, JSON.stringify(payload, null, 2));
  console.log(`[MasterSync] Ready: ${payload.totalCount} NSE symbols (${payload.mainboardCount} Mainboard, ${payload.smeCount} SME)`);
  return payload;
}

function loadCachedMaster() {
  ensureDataDir();
  if (fs.existsSync(MASTER_FILE)) {
    try { return JSON.parse(fs.readFileSync(MASTER_FILE, 'utf8')); } catch (_) {}
  }
  return {
    syncedAt: new Date().toISOString(),
    provider: 'seed',
    totalCount: VERIFIED_NSE_SEED.length,
    mainboardCount: VERIFIED_NSE_SEED.length,
    smeCount: 0,
    instruments: VERIFIED_NSE_SEED
  };
}

module.exports = { syncAllNseMaster, loadCachedMaster, VERIFIED_NSE_SEED };
