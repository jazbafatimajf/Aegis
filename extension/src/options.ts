import { loadSettings, saveSettings, type SiteConfig } from './storage';

let sitesState: SiteConfig[] = [];

function renderSites() {
  const container = document.getElementById('sites-list');
  if (!container) return;
  while (container.firstChild) container.removeChild(container.firstChild);

  sitesState.forEach((site, idx) => {
    const row = document.createElement('div');
    row.className = 'site-row';

    const toggle = document.createElement('input');
    toggle.type = 'checkbox';
    toggle.checked = site.enabled;
    toggle.addEventListener('change', () => {
      site.enabled = toggle.checked;
    });

    const hostLabel = document.createElement('strong');
    hostLabel.style.minWidth = '150px';
    hostLabel.textContent = site.hostname;

    const selInput = document.createElement('input');
    selInput.type = 'text';
    selInput.placeholder = 'Optional CSS selector override';
    selInput.value = site.selectorOverride ?? '';
    selInput.style.flex = '1';
    selInput.addEventListener('input', () => {
      site.selectorOverride = selInput.value.trim() || undefined;
    });

    const removeBtn = document.createElement('button');
    removeBtn.type = 'button';
    removeBtn.className = 'btn';
    removeBtn.textContent = 'Remove';
    removeBtn.addEventListener('click', () => {
      sitesState.splice(idx, 1);
      renderSites();
    });

    row.append(toggle, hostLabel, selInput, removeBtn);
    container.appendChild(row);
  });
}

async function initOptions() {
  const settings = await loadSettings();
  sitesState = settings.sites.map((s) => ({ ...s }));
  renderSites();

  const hostInput = document.getElementById('new-site-host') as HTMLInputElement | null;
  const addBtn = document.getElementById('add-site-btn');
  const telemetryCheck = document.getElementById('telemetry-optin') as HTMLInputElement | null;
  const urlInput = document.getElementById('supabase-url') as HTMLInputElement | null;
  const keyInput = document.getElementById('supabase-key') as HTMLInputElement | null;
  const webAppInput = document.getElementById('webapp-url') as HTMLInputElement | null;
  const saveBtn = document.getElementById('save-options');
  const statusEl = document.getElementById('save-status');

  if (telemetryCheck) telemetryCheck.checked = settings.telemetryOptIn;
  if (urlInput) urlInput.value = settings.supabaseUrl;
  if (keyInput) keyInput.value = settings.supabaseAnonKey;
  if (webAppInput) webAppInput.value = settings.webAppUrl;

  addBtn?.addEventListener('click', () => {
    const raw = (hostInput?.value ?? '').trim().replace(/^https?:\/\//, '').replace(/\/.*$/, '');
    if (!raw) return;
    if (!sitesState.some((s) => s.hostname === raw)) {
      sitesState.push({ hostname: raw, enabled: true });
      renderSites();
    }
    if (hostInput) hostInput.value = '';
  });

  saveBtn?.addEventListener('click', () => {
    void saveSettings({
      sites: sitesState,
      telemetryOptIn: Boolean(telemetryCheck?.checked),
      supabaseUrl: (urlInput?.value ?? '').trim(),
      supabaseAnonKey: (keyInput?.value ?? '').trim(),
      webAppUrl: (webAppInput?.value ?? '').trim() || 'https://aegis-ai-guard.vercel.app',
    }).then(() => {
      if (statusEl) {
        statusEl.textContent = 'Saved!';
        setTimeout(() => {
          statusEl.textContent = '';
        }, 1800);
      }
    });
  });
}

void initOptions();
