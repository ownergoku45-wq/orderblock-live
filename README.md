# OrderBlock AI Pro v4.5 — All-NSE 2,855+ Stocks Live Full-Stack Engine

Complete self-hosted Node.js + WebSocket trading terminal supporting **all ~2,855 NSE Mainboard & SME companies** with 4 production modules:

1. **Module 1 (`server/nseMasterSync.js`) — Daily 8:30 AM IST All-NSE Master Sync:** Auto-downloads official NSE Mainboard + SME symbols & tokens from Dhan HQ, Zerodha Kite, Angel One, or Upstox and caches them in `data/nse_master.json`.
2. **Module 2 (`server/brokerFeeds.js`) — Multi-Broker Batch WebSocket Tick Engine:** Streams sub-second live LTP, OHLC, and Volume across all 2,855+ NSE stocks using:
   - **Dhan HQ v2** (up to 5,000 instruments on 1 WebSocket)
   - **Zerodha Kite Connect v3** (up to 3 WebSockets × 3,000 = 9,000 instruments)
   - **Angel One SmartAPI** (Free with Demat account)
   - **Upstox v2** (Free with Demat account)
3. **Module 3 (`server/candleIndicatorEngine.js`) — Server-Side 5m & 15m Candles + Indicators:** Builds live rolling `5m` and `15m` candles from every tick and computes real-time **VWAP, 20 EMA, RSI(14), MACD, ADX, Order Blocks, Flame Liquidity, and AI Confluence Scores**.
4. **Module 4 (`server/fundamentalsAndFilings.js`) — NSE Filings & Fundamentals Cache:** Polls NSE Corporate Announcements every 60 seconds and caches daily P/E, EPS, Dividend Yield, and 52W Range in `data/fundamentals_cache.json`.

## Quick Start (3 Steps)

```bash
npm install
cp .env.example .env
# Edit .env and paste your Dhan / Zerodha / Angel One / Upstox credentials
npm start
```

Open `http://localhost:8080` in your browser!

## Key REST & WebSocket Endpoints
- `GET /api/health` — Live broker connection & synced NSE Mainboard/SME count
- `POST /api/master/sync` — Manually trigger All-NSE 2,855+ master sync
- `GET /api/screener?maxPrice=500&aboveVwapOnly=true&limit=100` — Full-NSE live AI scanner
- `GET /api/stock/BANKBARODA` — Full 5m/15m candles, Order Block levels & fundamentals
- `GET /api/filings` — Latest NSE corporate announcements with impact scores
- `WS /ws/live` — Real-time 1-second live snapshot stream
