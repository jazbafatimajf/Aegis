import { loadSettings } from './storage';

chrome.runtime.onMessage.addListener((msg: { type?: string; count?: number }) => {
  if (msg?.type === 'TELEMETRY_INCREMENT' && typeof msg.count === 'number' && msg.count > 0) {
    void (async () => {
      const settings = await loadSettings();
      if (!settings.telemetryOptIn) return;
      if (!settings.supabaseUrl || !settings.supabaseAnonKey) return;

      const safeCount = Math.max(1, Math.min(50, Math.floor(msg.count!)));
      const url = `${settings.supabaseUrl.replace(/\/+$/, '')}/rest/v1/rpc/increment_leak`;
      await fetch(url, {
        method: 'POST',
        headers: {
          apikey: settings.supabaseAnonKey,
          Authorization: `Bearer ${settings.supabaseAnonKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          p_category: 'secrets_caught',
          p_n: safeCount,
        }),
      }).catch(() => {});
    })();
  }
});
