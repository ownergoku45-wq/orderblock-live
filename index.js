
/**
 * server/index.js — OrderBlock AI Pro v5.0 (Flat-Root & Subfolder Compatible)
 * All-NSE 2,855+ Stocks Live Server with:
 *  - Zero-Sleep Keep-Alive (/api/ping)
 *  - Daily 8:30 AM IST All-NSE 2,855+ Master Sync (Mainboard + SME)
 *  - Broker-Free NSE+Yahoo Poller + Dhan/Zerodha/Angel/Upstox WebSocket Engine
 *  - Server-Side 5m/15m Candles & Real-Time VWAP/OB/Flame/AI Confluence Engine
 *  - 100% Genuine Bar-by-Bar Historical Candle Backtester (/api/backtest)
 *  - Live NSE FII/DII Cash Flow & Option Chain OI/PCR/Max Pain (/api/fii-dii, /api/option-chain/:symbol)
 */

require('dotenv').config();
const http = require('http');
const path = require('path');
const fs = require('fs');
const express = require('express');
const cors = require('cors');
const cron = require('node-cron');
const { WebSocketServer, WebSocket } = require('ws');

const { syncAllNseMaster, loadCachedMaster } = require('./nseMasterSync');
const { MultiBrokerFeedManager } = require('./brokerFeeds');
const { CandleIndicatorEngine } = require('./candleIndicatorEngine');
const { FundamentalsAndFilingsService } = require('./fundamentalsAndFilings');
const { fetchRealHistoricalCandles, runBarByBarBacktest } = require('./realBacktestEngine');
const { FiiAndOptionChainService } = require('./fiiAndOptionChain');

const PORT = Number(process.env.PORT || 8080);
const PROVIDER = (process.env.BROKER_PROVIDER || 'free').toLowerCase();
const BROADCAST_MS = Number(process.env.BROADCAST_INTERVAL_MS || 1500);
const INCLUDE_SME = String(process.env.INCLUDE_NSE_SME || 'true').toLowerCase() !== 'false';
const MASTER_CRON = process.env.MASTER_SYNC_CRON || '30 8 * * 1-5';

const app = express();
app.use(cors());
app.use(express.json());

const staticDir = fs.existsSync(path.join(__dirname, '..', 'public', 'index.html'))
  ? path.join(__dirname, '..', 'public')
  : fs.existsSync(path.join(__dirname, 'public', 'index.html'))
  ? path.join(__dirname, 'public')
  : __dirname;
app.use(express.static(staticDir));

let masterMeta = loadCachedMaster();
const engine = new CandleIndicatorEngine(masterMeta.instruments, {
  maxPicksPerSector: Number(process.env.MAX_PICKS_PER_SECTOR || 2)
});
const filingsService = new FundamentalsAndFilingsService();
filingsService.upsertFundamentals(masterMeta.instruments);
const fiiOptService = new FiiAndOptionChainService();

let feedStatus = { provider: PROVIDER, connected: false, subscribedCount: 0 };
const feedManager = new MultiBrokerFeedManager({
  provider: PROVIDER,
  instruments: masterMeta.instruments,
  onTick: (tick) => engine.ingestTick(tick),
  onStatus: (st) => { feedStatus = st; }
});

// ==================== ZERO-SLEEP & HEALTH ====================
app.get('/api/ping', (_req, res) => {
  res.json({ ok: true, ts: Date.now(), version: '5.0.0' });
});

app.get('/api/health', (_req, res) => {
  res.json({
    status: 'ok',
    version: '5.0.0',
    provider: feedStatus.provider,
    connected: feedStatus.connected,
    subscribedCount: feedStatus.subscribedCount,
    master: {
      totalCount: masterMeta.totalCount,
      mainboardCount: masterMeta.mainboardCount,
      smeCount: masterMeta.smeCount,
      syncedAt: masterMeta.syncedAt
    }
  });
});

app.post('/api/master/sync', async (_req, res) => {
  try {
    masterMeta = await syncAllNseMaster(PROVIDER, INCLUDE_SME);
    engine.loadInstruments(masterMeta.instruments);
    filingsService.upsertFundamentals(masterMeta.instruments);
    feedManager.updateInstruments(masterMeta.instruments);
    res.json({
      status: 'synced',
      totalCount: masterMeta.totalCount,
      mainboardCount: masterMeta.mainboardCount,
      smeCount: masterMeta.smeCount,
      syncedAt: masterMeta.syncedAt
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ==================== SCREENER, STOCK & GENUINE BACKTEST ====================
app.get('/api/screener', (req, res) => {
  res.json(engine.getScreener({
    maxPrice: req.query.maxPrice,
    sector: req.query.sector,
    segment: req.query.segment,
    aboveVwapOnly: req.query.aboveVwapOnly === 'true',
    search: req.query.search,
    limit: req.query.limit || 100
  }));
});

app.get('/api/stock/:symbol', (req, res) => {
  const detail = engine.getStockDetail(req.params.symbol);
  if (!detail) return res.status(404).json({ error: 'Symbol not found in NSE master' });
  const fundamentals = filingsService.getFundamentals(req.params.symbol);
  res.json({ ...detail, fundamentals });
});

app.post('/api/backtest', async (req, res) => {
  try {
    const {
      symbol = 'BANKBARODA',
      interval = '15m',
      range = '60d',
      strategy = 'ob_vwap_flame',
      capital = 100000,
      riskPct = 1.0,
      minRR = 2.0,
      trailingSl = true
    } = req.body || {};

    const hist = await fetchRealHistoricalCandles(symbol, interval, range);
    const result = runBarByBarBacktest(hist.candles, {
      symbol: hist.symbol,
      strategy,
      capital: Number(capital) || 100000,
      riskPct: Number(riskPct) || 1.0,
      minRR: Number(minRR) || 2.0,
      trailingSl: Boolean(trailingSl),
      isIntraday: interval !== '1d'
    });
    res.json({ source: 'REAL_YAHOO_NSE_HISTORICAL', interval, range, ...result });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// ==================== FII/DII, OPTION CHAIN & TELEGRAM ALERTS ====================
app.get('/api/fii-dii', async (_req, res) => {
  const data = await fiiOptService.refreshFiiDii();
  res.json(data);
});

app.get('/api/option-chain/:symbol', async (req, res) => {
  const data = await fiiOptService.getOptionChain(req.params.symbol);
  res.json(data);
});

app.get('/api/filings', (_req, res) => {
  res.json({ count: filingsService.filings.length, items: filingsService.filings });
});


// ==================== WEBSOCKET LIVE BROADCAST ====================
const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: '/ws/live' });

function buildBroadcastPayload() {
  const topScreener = engine.getScreener({ limit: 150 });
  return JSON.stringify({
    type: 'LIVE_SNAPSHOT',
    ts: Date.now(),
    status: feedStatus,
    masterCount: masterMeta.totalCount,
    items: topScreener.items,
    filings: filingsService.filings.slice(0, 12)
  });
}

wss.on('connection', (client) => {
  client.send(buildBroadcastPayload());
});

setInterval(() => {
  if (wss.clients.size === 0) return;
  const payload = buildBroadcastPayload();
  for (const client of wss.clients) {
    if (client.readyState === WebSocket.OPEN) client.send(payload);
  }
}, BROADCAST_MS);


async function bootstrap() {
  console.log('OrderBlock AI Pro v5.0 — All-NSE 2,855+ Pro Live Server starting...');
  masterMeta = await syncAllNseMaster(PROVIDER, INCLUDE_SME);
  engine.loadInstruments(masterMeta.instruments);
  filingsService.upsertFundamentals(masterMeta.instruments);
  fiiOptService.refreshFiiDii();

  cron.schedule(MASTER_CRON, async () => {
    console.log('[Cron] Running 8:30 AM IST All-NSE 2,855+ Master Sync...');
    masterMeta = await syncAllNseMaster(PROVIDER, INCLUDE_SME);
    engine.loadInstruments(masterMeta.instruments);
    feedManager.updateInstruments(masterMeta.instruments);
  }, { timezone: 'Asia/Kolkata' });

  feedManager.start();
  filingsService.startPolling(60000);

  server.listen(PORT, () => {
    console.log(`[Server] Live on port ${PORT} (${masterMeta.totalCount} NSE symbols tracked)`);
  });
}

bootstrap();
