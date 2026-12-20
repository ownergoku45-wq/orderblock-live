/**
 * index.js — OrderBlock AI Pro v4.6 (Flat-Root Mobile GitHub Compatible)
 * All-NSE 2,855+ Stocks Live Server (Default: Broker-Free NSE + Yahoo Poller)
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

const PORT = Number(process.env.PORT || 8080);
const PROVIDER = (process.env.BROKER_PROVIDER || 'free').toLowerCase();
const BROADCAST_MS = Number(process.env.BROADCAST_INTERVAL_MS || 1500);
const INCLUDE_SME = String(process.env.INCLUDE_NSE_SME || 'true').toLowerCase() !== 'false';
const MASTER_CRON = process.env.MASTER_SYNC_CRON || '30 8 * * 1-5';

const app = express();
app.use(cors());
app.use(express.json());

// Auto-detect flat root OR public/ subfolder
const staticDir = fs.existsSync(path.join(__dirname, 'public', 'index.html'))
  ? path.join(__dirname, 'public')
  : __dirname;
app.use(express.static(staticDir));

let masterMeta = loadCachedMaster();
const engine = new CandleIndicatorEngine(masterMeta.instruments, {
  maxPicksPerSector: Number(process.env.MAX_PICKS_PER_SECTOR || 2)
});
const filingsService = new FundamentalsAndFilingsService();
filingsService.upsertFundamentals(masterMeta.instruments);

let feedStatus = { provider: PROVIDER, connected: false, subscribedCount: 0 };
const feedManager = new MultiBrokerFeedManager({
  provider: PROVIDER,
  instruments: masterMeta.instruments,
  onTick: (tick) => engine.ingestTick(tick),
  onStatus: (st) => { feedStatus = st; }
});

app.get('/api/health', (_req, res) => {
  res.json({
    status: 'ok',
    version: '4.6.0',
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

app.get('/api/filings', (_req, res) => {
  res.json({ count: filingsService.filings.length, items: filingsService.filings });
});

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
  console.log('OrderBlock AI Pro v4.6 — All-NSE 2,855+ Stocks Live Server starting...');
  masterMeta = await syncAllNseMaster(PROVIDER, INCLUDE_SME);
  engine.loadInstruments(masterMeta.instruments);
  filingsService.upsertFundamentals(masterMeta.instruments);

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
