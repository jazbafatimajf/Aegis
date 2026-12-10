import type { ExecutionMode, LeakCountsMap } from '../../engine';

interface StatsStripProps {
  counts: LeakCountsMap;
  mode: ExecutionMode;
}

export function StatsStrip({ counts, mode }: StatsStripProps) {
  const sensitiveCaught = counts.secrets_caught + counts.pii_caught;

  return (
    <section
      aria-label="Live protection statistics"
      className="inline-flex flex-wrap items-center justify-center gap-x-6 gap-y-2 px-5 py-2.5 rounded-2xl bg-white/85 backdrop-blur border border-slate-200/80 shadow-xs text-xs sm:text-sm text-slate-600"
    >
      <div className="flex items-center gap-2">
        <span className="w-2 h-2 rounded-full bg-[#57B8A6] animate-pulse" aria-hidden="true" />
        <span className="font-semibold text-[#183A63] tabular-nums" id="liveLeakCounter">
          {sensitiveCaught.toLocaleString()}
        </span>
        <span>sensitive items caught</span>
      </div>
      <span className="hidden sm:inline text-slate-300" aria-hidden="true">
        |
      </span>
      <div className="flex items-center gap-1.5">
        <span className="font-semibold text-[#183A63] tabular-nums">
          {counts.prompts_tested.toLocaleString()}
        </span>
        <span>prompts tested</span>
      </div>
      <span className="hidden sm:inline text-slate-300" aria-hidden="true">
        |
      </span>
      <div className="flex items-center gap-1.5">
        <span className="font-semibold text-[#183A63] tabular-nums">
          {counts.prompts_hardened.toLocaleString()}
        </span>
        <span>prompts hardened</span>
      </div>
      <span className="hidden sm:inline text-slate-300" aria-hidden="true">
        |
      </span>
      <div className="flex items-center gap-1.5">
        <span className="font-semibold text-[#183A63]">Zero</span>
        <span>raw prompts or files stored</span>
        <span className="text-[10px] uppercase tracking-wider px-1.5 py-0.5 rounded bg-[#E8F7F4] text-[#2B7A6C] font-semibold">
          {mode === 'live' ? 'Realtime' : 'Demo'}
        </span>
      </div>
    </section>
  );
}
