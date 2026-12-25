export interface SiteConfig {
  hostname: string;
  enabled: boolean;
  selectorOverride?: string;
}

export interface ExtensionSettings {
  guardEnabled: boolean;
  warnOnSend: boolean;
  telemetryOptIn: boolean;
  supabaseUrl: string;
  supabaseAnonKey: string;
  webAppUrl: string;
  sites: SiteConfig[];
  localMaskedCount: number;
}

export const DEFAULT_SITES: SiteConfig[] = [
  { hostname: 'chatgpt.com', enabled: true },
  { hostname: 'claude.ai', enabled: true },
  { hostname: 'gemini.google.com', enabled: true },
  { hostname: 'perplexity.ai', enabled: true },
  { hostname: 'chat.deepseek.com', enabled: true },
];

export const DEFAULT_SETTINGS: ExtensionSettings = {
  guardEnabled: true,
  warnOnSend: true,
  telemetryOptIn: false,
  supabaseUrl: '',
  supabaseAnonKey: '',
  webAppUrl: 'https://aegis-ai-guard.vercel.app',
  sites: DEFAULT_SITES,
  localMaskedCount: 0,
};

export async function loadSettings(): Promise<ExtensionSettings> {
  return await new Promise((resolve) => {
    if (typeof chrome === 'undefined' || !chrome.storage?.local) {
      resolve({ ...DEFAULT_SETTINGS });
      return;
    }
    chrome.storage.local.get(DEFAULT_SETTINGS, (items) => {
      resolve({
        ...DEFAULT_SETTINGS,
        ...(items as Partial<ExtensionSettings>),
        sites: Array.isArray(items.sites) ? (items.sites as SiteConfig[]) : DEFAULT_SITES,
      });
    });
  });
}

export async function saveSettings(partial: Partial<ExtensionSettings>): Promise<void> {
  if (typeof chrome === 'undefined' || !chrome.storage?.local) return;
  await new Promise<void>((resolve) => {
    chrome.storage.local.set(partial, () => resolve());
  });
}
