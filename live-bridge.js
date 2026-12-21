// live-bridge.js — Auto-connects OrderBlock AI Pro v6.0 REAL-LIVE to Node.js live NSE candles & /ws/live
(function() {
  if (location.protocol !== 'http:' && location.protocol !== 'https:') return;

  window.__OB_FETCH_REAL_CANDLES__ = async (symbol, tf) => {
    const res = await fetch(`/api/candles/${encodeURIComponent(symbol)}?tf=${encodeURIComponent(tf || '5m')}`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.json();
  };

  window.__OB_LIVE_BACKTEST__ = async (params) => {
    const res = await fetch('/api/backtest', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(params)
    });
    return res.json();
  };

  window.__OB_LIVE_FII_OC__ = async (sym) => {
    const [fiiRes, ocRes] = await Promise.all([
      fetch('/api/fii-dii'),
      fetch(`/api/option-chain/${encodeURIComponent(sym || 'NIFTY')}`)
    ]);
    return { fii: await fiiRes.json(), oc: await ocRes.json() };
  };

  async function pullInitialScreener() {
    try {
      const [hRes, sRes] = await Promise.all([fetch('/api/health'), fetch('/api/screener?limit=150')]);
      const health = hRes.ok ? await hRes.json() : {};
      const scr = sRes.ok ? await sRes.json() : {};
      if (window.__OB_INGEST_LIVE__) {
        window.__OB_INGEST_LIVE__(scr.items || [], {
          provider: health.provider || 'free-v8-live',
          masterCount: health.master ? health.master.totalCount : 0,
          liveCount: scr.matched || 0,
          ts: Date.now()
        });
      }
    } catch (_) {}
  }

  const wsProto = location.protocol === 'https:' ? 'wss:' : 'ws:';
  function connect() {
    const ws = new WebSocket(`${wsProto}//${location.host}/ws/live`);
    ws.onmessage = (evt) => {
      try {
        const msg = JSON.parse(evt.data);
        if (msg.type === 'LIVE_SNAPSHOT' && window.__OB_INGEST_LIVE__) {
          window.__OB_INGEST_LIVE__(msg.items || [], {
            provider: msg.status && msg.status.provider,
            masterCount: msg.masterCount,
            liveCount: msg.liveCount || (msg.items ? msg.items.length : 0),
            ts: msg.ts || Date.now()
          });
        }
      } catch (_) {}
    };
    ws.onclose = () => setTimeout(connect, 3000);
  }

  window.addEventListener('load', () => {
    setTimeout(() => {
      pullInitialScreener();
      connect();
    }, 250);
  });
})();
