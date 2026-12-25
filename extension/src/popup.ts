import { loadSettings, saveSettings } from './storage';

async function initPopup() {
  const settings = await loadSettings();

  const guardToggle = document.getElementById('toggle-guard') as HTMLInputElement | null;
  const warnToggle = document.getElementById('toggle-warn') as HTMLInputElement | null;
  const countEl = document.getElementById('masked-count');
  const webAppLink = document.getElementById('open-webapp') as HTMLAnchorElement | null;
  const optionsBtn = document.getElementById('open-options');

  if (guardToggle) {
    guardToggle.checked = settings.guardEnabled;
    guardToggle.addEventListener('change', () => {
      void saveSettings({ guardEnabled: guardToggle.checked });
    });
  }

  if (warnToggle) {
    warnToggle.checked = settings.warnOnSend;
    warnToggle.addEventListener('change', () => {
      void saveSettings({ warnOnSend: warnToggle.checked });
    });
  }

  if (countEl) {
    countEl.textContent = String(settings.localMaskedCount);
  }

  if (webAppLink) {
    webAppLink.href = settings.webAppUrl || 'https://aegis-ai-guard.vercel.app';
  }

  optionsBtn?.addEventListener('click', () => {
    chrome.runtime.openOptionsPage();
  });
}

void initPopup();
