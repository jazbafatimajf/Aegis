export const APP_CONFIG = {
  name: 'VIGIL',
  tagline: 'Protect your AI from both sides.',
  shortDescription:
    'VIGIL catches leaked secrets before they leave your browser, redacts sensitive files locally, and red-teams your system prompts against 24 OWASP LLM attacks.',
  attackSetVersion: 'v1.0.0',
  maxPromptChars: 8000,
  quickAttackCount: 10,
  fullAttackCount: 24,
  scanConcurrency: 5,
  hardenerMaxRounds: 3,
  hardenerMaxLlmCalls: 60,
  hardenerTargetScore: 85,
  zipLimits: {
    maxTotalBytes: 50 * 1024 * 1024, // 50 MB
    maxFiles: 500,
    maxCompressionRatio: 100,
  },
  ocrMaxDimension: 2200,
  ocrMaxBytes: 12 * 1024 * 1024,
  demoSiteUrl: 'https://vigil-ai-guard.vercel.app',
} as const;
