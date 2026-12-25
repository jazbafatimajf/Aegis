export const APP_CONFIG = {
  name: 'Aegis',
  tagline:
    'Protect your AI from both sides: what you send in, and what your AI can be tricked into saying.',
  shortDescription:
    'Local-first AI leak guard, file & screenshot redactor, and live prompt-attack scanner & hardener powered by Supabase.',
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
  demoSiteUrl: 'https://aegis-ai-guard.vercel.app',
} as const;
