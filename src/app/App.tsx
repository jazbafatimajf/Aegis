import { useCallback, useEffect, useMemo, useState } from 'react';
import { Shield, ShieldAlert, Lock, Sparkles } from 'lucide-react';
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

type TabId = 'guard' | 'test' | 'about';

export function App() {
  const [activeTab, setActiveTab] = useState<TabId>('guard');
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
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col">
      <DemoBanner mode={executionMode} />

      <header className="border-b border-slate-800/80 bg-slate-950/90 backdrop-blur sticky top-0 z-30">
        <div className="max-w-6xl mx-auto px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-emerald-500/15 border border-emerald-500/40 flex items-center justify-center text-emerald-400">
              <Shield className="w-5 h-5" aria-hidden="true" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="font-bold tracking-tight text-lg text-white">
                  {APP_CONFIG.name}
                </span>
                <span className="text-xs px-2 py-0.5 rounded-full bg-slate-800 border border-slate-700 text-slate-300 font-medium">
                  AI Safety Score: <strong className="text-emerald-300">{combinedScore}</strong>/100
                </span>
              </div>
              <p className="text-xs text-slate-400 hidden sm:block">
                Local leak guard &amp; prompt-attack defense
              </p>
            </div>
          </div>

          <nav
            aria-label="Primary tabs"
            className="flex items-center gap-1 bg-slate-900 p-1 rounded-xl border border-slate-800"
          >
            {(
              [
                { id: 'guard', label: 'Guard', icon: Lock },
                { id: 'test', label: 'Test my AI', icon: ShieldAlert },
                { id: 'about', label: 'About & Privacy', icon: Sparkles },
              ] as const
            ).map(({ id, label, icon: Icon }) => {
              const active = activeTab === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => setActiveTab(id)}
                  aria-current={active ? 'page' : undefined}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm font-medium transition-colors cursor-pointer ${
                    active
                      ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                      : 'text-slate-300 hover:text-white hover:bg-slate-800/70 border border-transparent'
                  }`}
                >
                  <Icon className="w-4 h-4" aria-hidden="true" />
                  <span>{label}</span>
                </button>
              );
            })}
          </nav>
        </div>
      </header>

      <main className="flex-1 max-w-6xl w-full mx-auto px-4 py-6 space-y-6">
        <section className="space-y-2">
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-white">
            {APP_CONFIG.tagline}
          </h1>
          <p className="text-sm sm:text-base text-slate-400 max-w-3xl">
            {APP_CONFIG.shortDescription}
          </p>
        </section>

        <StatsStrip counts={counts} mode={executionMode} />

        {activeTab === 'guard' && (
          <div className="space-y-6">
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
          </div>
        )}

        {activeTab === 'test' && (
          <div className="space-y-6">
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
          </div>
        )}

        {activeTab === 'about' && <AboutPrivacy />}
      </main>
    </div>
  );
}
