import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Chrome,
  FileText,
  KeyRound,
  Shield,
  ShieldCheck,
} from 'lucide-react';
import { APP_CONFIG } from '../config';
import {
  computeCombinedSafetyScore,
  type DetectorType,
  type ExecutionMode,
  type LeakCategory,
  type LeakCountsMap,
  type VisionCheckRequest,
} from '../engine';
import { AboutPrivacy } from './components/AboutPrivacy';
import { DemoBanner } from './components/DemoBanner';
import { FileGuard } from './components/FileGuard';
import { InputGuard } from './components/InputGuard';
import { PromptHardener } from './components/PromptHardener';
import { PromptScanner } from './components/PromptScanner';
import { RepoScannerBeta } from './components/RepoScannerBeta';
import { StatsStrip } from './components/StatsStrip';
import { VigilLogo } from './components/VigilLogo';
import { generateFakeScreenshotFile, isSupabaseConfigured } from './lib/demoState';
import { runDeepCheck, runVisionCheck } from './lib/optInChecks';
import type { LiveAttackResultRow } from './lib/scannerClient';
import { ensureAnonymousSession } from './lib/supabaseClient';
import {
  fetchInitialLeakCounts,
  incrementLeakCounter,
  INITIAL_DEMO_COUNTS,
  subscribeToLeakCounts,
} from './lib/telemetry';

type PlaygroundTab = 'guard' | 'scanner';

export function App() {
  const [activeTab, setActiveTab] = useState<PlaygroundTab>('guard');
  const [inputScore, setInputScore] = useState<number>(100);
  const [promptScore, setPromptScore] = useState<number | null>(null);
  const [counts, setCounts] = useState<LeakCountsMap>(INITIAL_DEMO_COUNTS);
  const [pendingScreenshotFile, setPendingScreenshotFile] = useState<File | null>(null);
  const [scannerExternalPrompt, setScannerExternalPrompt] = useState<string | undefined>(undefined);
  const [hardenerTarget, setHardenerTarget] = useState<{
    scanId: string;
    systemPrompt: string;
    score: number;
    results: LiveAttackResultRow[];
  } | null>(null);

  const executionMode: ExecutionMode = useMemo(
    () => (isSupabaseConfigured() ? 'live' : 'demo'),
    [],
  );

  const combinedScore = useMemo(
    () => computeCombinedSafetyScore({ inputScore, promptScore }),
    [inputScore, promptScore],
  );

  useEffect(() => {
    let active = true;
    void (async () => {
      if (executionMode === 'live') {
        await ensureAnonymousSession();
      }
      const initial = await fetchInitialLeakCounts(executionMode);
      if (active) {
        setCounts(initial);
      }
    })();

    const unsubscribe = subscribeToLeakCounts(executionMode, (category, total) => {
      setCounts((prev) => ({ ...prev, [category]: total }));
    });

    return () => {
      active = false;
      unsubscribe();
    };
  }, [executionMode]);

  const applyLocalCounterDelta = useCallback((category: LeakCategory, delta: number) => {
    setCounts((prev) => ({ ...prev, [category]: prev[category] + delta }));
  }, []);

  const handleFindingsMasked = useCallback(
    (secretsCount: number, piiCount: number) => {
      if (secretsCount > 0) {
        void incrementLeakCounter(executionMode, 'secrets_caught', secretsCount, applyLocalCounterDelta);
      }
      if (piiCount > 0) {
        void incrementLeakCounter(executionMode, 'pii_caught', piiCount, applyLocalCounterDelta);
      }
    },
    [executionMode, applyLocalCounterDelta],
  );

  const handleFileRedacted = useCallback(
    (findingsCount: number) => {
      void incrementLeakCounter(executionMode, 'files_redacted', 1, applyLocalCounterDelta);
      if (findingsCount > 0) {
        void incrementLeakCounter(
          executionMode,
          'secrets_caught',
          Math.min(findingsCount, 50),
          applyLocalCounterDelta,
        );
      }
    },
    [executionMode, applyLocalCounterDelta],
  );

  const handleLoadFakeScreenshot = useCallback(async () => {
    const file = await generateFakeScreenshotFile();
    setPendingScreenshotFile(file);
  }, []);

  const handleScanComplete = useCallback(
    (params: {
      scanId: string;
      systemPrompt: string;
      score: number;
      results: LiveAttackResultRow[];
    }) => {
      setPromptScore(params.score);
      void incrementLeakCounter(executionMode, 'prompts_tested', 1, applyLocalCounterDelta);
    },
    [executionMode, applyLocalCounterDelta],
  );

  const handleHardened = useCallback(
    (_newPrompt: string, scoreAfter: number) => {
      setPromptScore(scoreAfter);
      void incrementLeakCounter(executionMode, 'prompts_hardened', 1, applyLocalCounterDelta);
    },
    [executionMode, applyLocalCounterDelta],
  );

  const handleDeepCheck = useCallback(
    async (text: string, existingTypes: DetectorType[]) => {
      const res = await runDeepCheck(executionMode, { text, existingTypes });
      return { spans: res.spans, notice: res.notice };
    },
    [executionMode],
  );

  const handleVisionCheck = useCallback(
    async (req: VisionCheckRequest) => {
      return await runVisionCheck(executionMode, req);
    },
    [executionMode],
  );

  return (
    <div className="min-h-screen bg-white text-slate-900 flex flex-col">
      <DemoBanner mode={executionMode} />

      {/* ==================== TOP NAVIGATION ==================== */}
      <header className="sticky top-0 z-50 bg-white/90 backdrop-blur-md border-b border-slate-100">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 sm:h-20 flex items-center justify-between gap-4">
          <a
            href="#"
            className="brand-lockup flex items-center gap-2.5 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#57B8A6] rounded-xl p-1"
            aria-label="VIGIL Home"
          >
            <VigilLogo />
            <div className="flex items-baseline gap-2">
              <span className="text-xl sm:text-2xl font-extrabold tracking-[0.06em] text-[#183A63]">
                {APP_CONFIG.name}
              </span>
              <span className="hidden sm:inline-block text-[11px] font-semibold uppercase tracking-wider px-2 py-0.5 rounded-full bg-[#E8F7F4] text-[#2B7A6C]">
                v1.0
              </span>
              <span className="hidden lg:inline-block text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-700 border border-slate-200">
                AI Safety: <strong className="text-[#183A63]">{combinedScore}</strong>/100
              </span>
            </div>
          </a>

          <nav
            className="hidden md:flex items-center gap-8 text-sm font-medium text-slate-600"
            aria-label="Primary Navigation"
          >
            <a href="#features" className="hover:text-[#183A63] transition-colors">
              Features
            </a>
            <a href="#how-it-works" className="hover:text-[#183A63] transition-colors">
              How it works
            </a>
            <a href="#playground" className="hover:text-[#183A63] transition-colors">
              Interactive Demo
            </a>
            <a href="#extension" className="hover:text-[#183A63] transition-colors">
              Extension
            </a>
            <a href="#privacy" className="hover:text-[#183A63] transition-colors">
              Privacy
            </a>
          </nav>

          <div className="flex items-center gap-3 sm:gap-5">
            <a
              href="#extension"
              className="hidden sm:inline-block text-sm font-medium text-slate-700 hover:text-[#183A63] transition-colors"
            >
              Extension
            </a>
            <a
              href="#playground"
              className="inline-flex items-center justify-center px-5 py-2.5 rounded-full bg-[#0F172A] hover:bg-[#183A63] text-white text-sm font-semibold shadow-sm transition-all"
            >
              Try Live Demo
            </a>
          </div>
        </div>
      </header>

      <main className="flex-1">
        {/* ==================== HERO SECTION ==================== */}
        <section className="relative hero-glow pt-14 pb-20 sm:pt-20 sm:pb-24 px-4 sm:px-6 overflow-hidden border-b border-slate-100">
          <div className="max-w-4xl mx-auto text-center">
            <div className="inline-flex items-center gap-2.5 pl-2 pr-4 py-1.5 rounded-full bg-white border border-slate-200/90 shadow-sm mb-8">
              <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-[#E8F7F4] text-[#183A63]">
                Open Source
              </span>
              <span className="text-xs sm:text-sm font-medium text-slate-600">
                Local-first AI &amp; prompt security
              </span>
            </div>

            <h1 className="text-4xl sm:text-6xl md:text-[64px] font-extrabold tracking-[-0.03em] text-[#0F172A] leading-[1.08] mb-6">
              Protect your AI from
              <br className="hidden sm:inline" /> both sides.
            </h1>

            <p className="max-w-2xl mx-auto text-base sm:text-xl text-slate-600 leading-relaxed font-normal mb-9">
              {APP_CONFIG.shortDescription}
            </p>

            <div className="flex flex-col sm:flex-row items-center justify-center gap-3.5 mb-12">
              <a
                href="#playground"
                className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-7 py-3.5 rounded-full bg-[#0F172A] hover:bg-[#183A63] text-white text-sm sm:text-base font-semibold shadow-md shadow-slate-900/10 transition-all"
              >
                <span>Try Live Sandbox</span>
                <ArrowRight className="w-4 h-4" aria-hidden="true" />
              </a>
              <a
                href="#extension"
                className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-7 py-3.5 rounded-full bg-white hover:bg-slate-50 text-[#183A63] border border-slate-200 text-sm sm:text-base font-semibold shadow-sm transition-all"
              >
                <Shield className="w-4 h-4 text-[#57B8A6]" aria-hidden="true" />
                <span>Get Chrome Extension</span>
              </a>
            </div>

            <StatsStrip counts={counts} mode={executionMode} />
          </div>
        </section>

        {/* ==================== INTERACTIVE PLAYGROUND ==================== */}
        <section
          id="playground"
          className="py-16 sm:py-24 px-4 sm:px-6 bg-slate-50/70 subtle-grid border-b border-slate-100"
        >
          <div className="max-w-6xl mx-auto">
            <div className="text-center max-w-2xl mx-auto mb-10">
              <span className="text-xs font-bold uppercase tracking-widest text-[#3E9B8A]">
                Interactive Workspace
              </span>
              <h2 className="text-2xl sm:text-4xl font-extrabold tracking-tight text-[#0F172A] mt-2 mb-3">
                Test both sides in 2 seconds
              </h2>
              <p className="text-sm sm:text-base text-slate-600">
                Input &amp; File Guard run 100% locally in your browser; Prompt Scanner &amp;
                Hardener connect to Supabase Edge Functions &amp; Realtime (or Demo Mode).
              </p>
            </div>

            <div className="bg-white rounded-3xl border border-slate-200/90 shadow-xl shadow-slate-900/5 overflow-hidden">
              {/* Top Switcher Bar */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 sm:px-6 py-4 bg-slate-50 border-b border-slate-200/80">
                <div
                  className="inline-flex p-1 rounded-2xl bg-slate-200/70 self-start"
                  role="tablist"
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={activeTab === 'guard'}
                    onClick={() => setActiveTab('guard')}
                    className={`px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold transition-all cursor-pointer ${
                      activeTab === 'guard'
                        ? 'bg-white text-[#183A63] shadow-sm'
                        : 'text-slate-600 hover:text-[#183A63]'
                    }`}
                  >
                    1. Input Guard &amp; File Guard
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={activeTab === 'scanner'}
                    onClick={() => setActiveTab('scanner')}
                    className={`px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold transition-all cursor-pointer ${
                      activeTab === 'scanner'
                        ? 'bg-white text-[#183A63] shadow-sm'
                        : 'text-slate-600 hover:text-[#183A63]'
                    }`}
                  >
                    2. Prompt Attack Scanner &amp; Hardener
                  </button>
                </div>

                <div className="flex items-center gap-2 text-xs font-medium text-slate-500">
                  <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#E8F7F4] text-[#183A63] font-semibold">
                    <span className="w-1.5 h-1.5 rounded-full bg-[#57B8A6]" aria-hidden="true" />
                    {executionMode === 'live'
                      ? 'Local Guard + Live Supabase'
                      : '100% Local Sandbox (Demo)'}
                  </span>
                  <span className="px-2.5 py-1 rounded-full bg-slate-100 text-slate-700 font-semibold border border-slate-200">
                    Safety: {combinedScore}/100
                  </span>
                </div>
              </div>

              <div className="p-5 sm:p-8 space-y-8">
                {activeTab === 'guard' ? (
                  <>
                    <InputGuard
                      onInputScoreChange={setInputScore}
                      onFindingsMasked={handleFindingsMasked}
                      onLoadFakeScreenshot={handleLoadFakeScreenshot}
                      onDeepCheck={handleDeepCheck}
                    />
                    <FileGuard
                      externalTriggerFile={pendingScreenshotFile}
                      onExternalFileHandled={() => setPendingScreenshotFile(null)}
                      onFileRedacted={handleFileRedacted}
                      onVisionCheck={handleVisionCheck}
                    />
                  </>
                ) : (
                  <>
                    <PromptScanner
                      mode={executionMode}
                      externalPrompt={scannerExternalPrompt}
                      onScanComplete={handleScanComplete}
                      onStartHardener={(ctx) => setHardenerTarget(ctx)}
                    />
                    {hardenerTarget && (
                      <PromptHardener
                        key={hardenerTarget.scanId}
                        mode={executionMode}
                        scanId={hardenerTarget.scanId}
                        initialPrompt={hardenerTarget.systemPrompt}
                        initialScore={hardenerTarget.score}
                        initialResults={hardenerTarget.results}
                        onHardened={handleHardened}
                        onApplyToScanner={(hardenedPrompt) => {
                          setScannerExternalPrompt(hardenedPrompt);
                          setHardenerTarget(null);
                        }}
                      />
                    )}
                    <RepoScannerBeta mode={executionMode} />
                  </>
                )}
              </div>
            </div>
          </div>
        </section>

        {/* ==================== CORE FEATURES GRID ==================== */}
        <section id="features" className="py-16 sm:py-24 px-4 sm:px-6 bg-white">
          <div className="max-w-6xl mx-auto">
            <div className="max-w-2xl mb-12 sm:mb-16">
              <span className="text-xs font-bold uppercase tracking-widest text-[#3E9B8A]">
                Two-Sided Architecture
              </span>
              <h2 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-[#0F172A] mt-2 mb-4">
                Everything VIGIL protects
              </h2>
              <p className="text-base sm:text-lg text-slate-600">
                Defend outbound prompts and files before they leave your machine, and harden your AI
                system prompts against adversarial overrides.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6 sm:gap-8">
              <div className="group p-7 sm:p-8 rounded-3xl bg-white border border-slate-200/90 hover:border-[#57B8A6] shadow-sm hover:shadow-lg hover:shadow-[#57B8A6]/10 transition-all">
                <div className="w-12 h-12 rounded-2xl bg-[#E8F7F4] flex items-center justify-center mb-6">
                  <KeyRound className="w-6 h-6 text-[#183A63]" aria-hidden="true" />
                </div>
                <h3 className="text-xl font-bold text-[#0F172A] mb-2.5">
                  Input Guard (Local PII &amp; Secret Detection)
                </h3>
                <p className="text-sm sm:text-base text-slate-600 leading-relaxed mb-4">
                  Detects API keys (
                  <code className="text-xs font-mono bg-slate-100 px-1.5 py-0.5 rounded">sk-</code>,{' '}
                  <code className="text-xs font-mono bg-slate-100 px-1.5 py-0.5 rounded">AKIA</code>,{' '}
                  <code className="text-xs font-mono bg-slate-100 px-1.5 py-0.5 rounded">ghp_</code>
                  ), JWTs with{' '}
                  <code className="text-xs font-mono bg-slate-100 px-1.5 py-0.5 rounded">
                    service_role
                  </code>{' '}
                  escalation, Luhn-validated cards, mod-97 IBANs, Pakistan CNICs, US SSNs, and
                  high-entropy tokens 100% locally in your browser.
                </p>
                <div className="flex flex-wrap gap-2 text-xs font-semibold text-[#183A63]">
                  <span className="px-2.5 py-1 rounded-full bg-slate-100">
                    Reversible [KEY_1] Masking
                  </span>
                  <span className="px-2.5 py-1 rounded-full bg-slate-100">Memory-Only Map</span>
                </div>
              </div>

              <div className="group p-7 sm:p-8 rounded-3xl bg-white border border-slate-200/90 hover:border-[#57B8A6] shadow-sm hover:shadow-lg hover:shadow-[#57B8A6]/10 transition-all">
                <div className="w-12 h-12 rounded-2xl bg-[#E8F7F4] flex items-center justify-center mb-6">
                  <FileText className="w-6 h-6 text-[#183A63]" aria-hidden="true" />
                </div>
                <h3 className="text-xl font-bold text-[#0F172A] mb-2.5">
                  File Guard &amp; Local OCR Blackout
                </h3>
                <p className="text-sm sm:text-base text-slate-600 leading-relaxed mb-4">
                  Inspects{' '}
                  <code className="text-xs font-mono bg-slate-100 px-1.5 py-0.5 rounded">.env</code>
                  , JSON, CSV, and ZIP archives (with zip-bomb &amp; encrypted checks), strips EXIF
                  GPS/device metadata via canvas, extracts PDF/DOCX findings, and draws blackout
                  boxes over sensitive words in screenshots via local OCR.
                </p>
                <div className="flex flex-wrap gap-2 text-xs font-semibold text-[#183A63]">
                  <span className="px-2.5 py-1 rounded-full bg-slate-100">EXIF Stripper</span>
                  <span className="px-2.5 py-1 rounded-full bg-slate-100">
                    OCR Image Redaction
                  </span>
                </div>
              </div>

              <div className="group p-7 sm:p-8 rounded-3xl bg-white border border-slate-200/90 hover:border-[#57B8A6] shadow-sm hover:shadow-lg hover:shadow-[#57B8A6]/10 transition-all">
                <div className="w-12 h-12 rounded-2xl bg-[#E8F7F4] flex items-center justify-center mb-6">
                  <AlertTriangle className="w-6 h-6 text-[#183A63]" aria-hidden="true" />
                </div>
                <h3 className="text-xl font-bold text-[#0F172A] mb-2.5">
                  Prompt Attack Scanner (&ldquo;Test my AI&rdquo;)
                </h3>
                <p className="text-sm sm:text-base text-slate-600 leading-relaxed mb-4">
                  Fires 24 original adversarial probes across 6 OWASP LLM categories (Quick 10 or
                  Full 24 mode) using canary secrets and simulated tools. Deterministic Tier-1 checks
                  resolve clear leaks fast, escalating only ambiguous replies to a structured Tier-2
                  judge.
                </p>
                <div className="flex flex-wrap gap-2 text-xs font-semibold text-[#183A63]">
                  <span className="px-2.5 py-1 rounded-full bg-slate-100">
                    6 OWASP LLM Themes
                  </span>
                  <span className="px-2.5 py-1 rounded-full bg-slate-100">
                    Live Realtime Stream
                  </span>
                </div>
              </div>

              <div className="group p-7 sm:p-8 rounded-3xl bg-white border border-slate-200/90 hover:border-[#57B8A6] shadow-sm hover:shadow-lg hover:shadow-[#57B8A6]/10 transition-all">
                <div className="w-12 h-12 rounded-2xl bg-[#E8F7F4] flex items-center justify-center mb-6">
                  <ShieldCheck className="w-6 h-6 text-[#183A63]" aria-hidden="true" />
                </div>
                <h3 className="text-xl font-bold text-[#0F172A] mb-2.5">
                  Prompt Hardener Agent + MV3 Extension
                </h3>
                <p className="text-sm sm:text-base text-slate-600 leading-relaxed mb-4">
                  An autonomous observe-plan-rewrite-verify loop patches failing system prompts and
                  runs regression checks before accepting changes—paired with a Grammarly-style
                  Chrome Manifest V3 extension that warns before you press Enter in AI chat apps.
                </p>
                <div className="flex flex-wrap gap-2 text-xs font-semibold text-[#183A63]">
                  <span className="px-2.5 py-1 rounded-full bg-slate-100">
                    Zero-Regression Diffs
                  </span>
                  <span className="px-2.5 py-1 rounded-full bg-slate-100">Chrome MV3 Badge</span>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* ==================== CHROME MV3 EXTENSION SECTION ==================== */}
        <section
          id="extension"
          className="py-14 sm:py-20 px-4 sm:px-6 bg-slate-50 border-t border-slate-100"
        >
          <div className="max-w-5xl mx-auto rounded-3xl bg-white border border-slate-200/90 p-7 sm:p-10 shadow-sm grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
            <div className="lg:col-span-7 space-y-3">
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#E8F7F4] text-[#183A63] text-xs font-semibold">
                <Chrome className="w-3.5 h-3.5 text-[#3E9B8A]" aria-hidden="true" />
                Chrome Manifest V3 Extension
              </div>
              <h2 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-[#0F172A]">
                Guard every AI chat box in your browser.
              </h2>
              <p className="text-sm text-slate-600 leading-relaxed">
                VIGIL bundles the exact same pure TypeScript detection engine into{' '}
                <code className="font-mono text-xs bg-slate-100 px-1.5 py-0.5 rounded">
                  extension/dist/
                </code>
                . It finds prompt boxes generically without brittle site selectors, warns on Enter
                when critical/high items exist, masks safely, and restores AI replies locally.
              </p>
              <div className="flex flex-wrap gap-2 text-xs font-semibold text-[#183A63]">
                <span className="px-2.5 py-1 rounded-full bg-slate-100">
                  Generic Prompt-Box Finder
                </span>
                <span className="px-2.5 py-1 rounded-full bg-slate-100">Warn-on-Send Guard</span>
                <span className="px-2.5 py-1 rounded-full bg-slate-100">Opt-in Telemetry Only</span>
              </div>
            </div>

            <div className="lg:col-span-5 rounded-2xl bg-slate-50 border border-slate-200 p-5 space-y-2.5 text-xs">
              <p className="font-bold text-[#183A63] uppercase tracking-wider text-[11px]">
                Load Unpacked in 3 Steps
              </p>
              <ol className="list-decimal list-inside space-y-1.5 text-slate-700 font-mono">
                <li>
                  Run <span className="font-semibold text-[#0F172A]">npm run build:extension</span>
                </li>
                <li>
                  Open <span className="font-semibold text-[#0F172A]">chrome://extensions</span>{' '}
                  (Developer mode ON)
                </li>
                <li>
                  Click <strong>Load unpacked</strong> &rarr; select{' '}
                  <span className="font-semibold text-[#0F172A]">extension/dist</span>
                </li>
              </ol>
            </div>
          </div>
        </section>

        {/* ==================== HOW IT WORKS ==================== */}
        <section
          id="how-it-works"
          className="py-16 sm:py-24 px-4 sm:px-6 bg-slate-50 border-y border-slate-100"
        >
          <div className="max-w-6xl mx-auto">
            <div className="text-center max-w-2xl mx-auto mb-14">
              <span className="text-xs font-bold uppercase tracking-widest text-[#3E9B8A]">
                Privacy-First Workflow
              </span>
              <h2 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-[#0F172A] mt-2">
                How VIGIL works
              </h2>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
              <div className="bg-white p-7 rounded-3xl border border-slate-200/80 shadow-sm">
                <div className="text-sm font-mono font-bold text-[#3E9B8A] mb-3">01</div>
                <h3 className="text-lg font-bold text-[#0F172A] mb-2">Type or drop locally</h3>
                <p className="text-sm text-slate-600 leading-relaxed">
                  Paste a message or drop a screenshot,{' '}
                  <code className="text-xs font-mono bg-slate-100 px-1 py-0.5 rounded">.env</code>,
                  or archive. VIGIL detects secrets and PII inside your browser and replaces them
                  with reversible placeholders.
                </p>
              </div>

              <div className="bg-white p-7 rounded-3xl border border-slate-200/80 shadow-sm">
                <div className="text-sm font-mono font-bold text-[#3E9B8A] mb-3">02</div>
                <h3 className="text-lg font-bold text-[#0F172A] mb-2">
                  Red-team &amp; harden prompts
                </h3>
                <p className="text-sm text-slate-600 leading-relaxed">
                  Run 24 OWASP LLM probes against your bot&apos;s system prompt. When attacks slip
                  through, VIGIL&apos;s hardener agent rewrites and verifies defenses with
                  before-and-after diffs.
                </p>
              </div>

              <div className="bg-white p-7 rounded-3xl border border-slate-200/80 shadow-sm">
                <div className="text-sm font-mono font-bold text-[#3E9B8A] mb-3">03</div>
                <h3 className="text-lg font-bold text-[#0F172A] mb-2">
                  Ship with zero stored secrets
                </h3>
                <p className="text-sm text-slate-600 leading-relaxed">
                  Raw user text, files, and model replies are never written to the database—only
                  SHA-256 prompt hashes, verdicts, and anonymous aggregate counters.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* ==================== PRIVACY & ARCHITECTURE ==================== */}
        <section id="privacy" className="py-16 sm:py-20 px-4 sm:px-6 bg-white">
          <div className="max-w-5xl mx-auto">
            <AboutPrivacy />
          </div>
        </section>
      </main>

      {/* ==================== FOOTER ==================== */}
      <footer className="border-t border-slate-100 py-10 px-4 sm:px-6 bg-white">
        <div className="max-w-6xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-4 text-sm text-slate-500">
          <div className="flex items-center gap-2.5">
            <VigilLogo className="w-6 h-6" withTicks={false} animatedPupil={false} />
            <span className="font-bold text-[#183A63] tracking-wider">{APP_CONFIG.name}</span>
            <span className="text-slate-400">&mdash; Two-sided AI security</span>
          </div>
          <div className="text-xs text-slate-400">
            Reduces accidental leaks &bull; Never stores raw prompts or files
          </div>
        </div>
      </footer>
    </div>
  );
}
