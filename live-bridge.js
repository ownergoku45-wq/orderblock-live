// public/live-bridge.js — Auto-connects self-hosted OrderBlock AI Pro UI to Node.js /ws/live
(function() {
  if (location.protocol !== 'http:' && location.protocol !== 'https:') return;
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
