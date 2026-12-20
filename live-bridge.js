// public/live-bridge.js — Auto-connects self-hosted OrderBlock AI Pro v5.0 to Node.js live APIs & /ws/live
(function() {
  if (location.protocol !== 'http:' && location.protocol !== 'https:') return;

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


  const wsProto = location.protocol === 'https:' ? 'wss:' : 'ws:';
  function connect() {
    const ws = new WebSocket(`${wsProto}//${location.host}/ws/live`);
    ws.onmessage = (evt) => {
      try {
        const msg = JSON.parse(evt.data);
        if (msg.type === 'LIVE_SNAPSHOT' && window.__OB_INGEST_LIVE__) {
          window.__OB_INGEST_LIVE__(msg.items, { provider: msg.status && msg.status.provider, masterCount: msg.masterCount });
        }
      } catch (_) {}
    };
    ws.onclose = () => setTimeout(connect, 3000);
  }
  window.addEventListener('load', () => setTimeout(connect, 400));
})();
