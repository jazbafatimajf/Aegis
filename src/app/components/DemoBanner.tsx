import { Info } from 'lucide-react';
import type { ExecutionMode } from '../../engine';

interface DemoBannerProps {
  mode: ExecutionMode;
}

export function DemoBanner({ mode }: DemoBannerProps) {
  if (mode === 'live') {
    return (
      <div className="bg-[#E8F7F4] border-b border-[#57B8A6]/30 text-[#183A63] text-xs px-4 py-1.5">
        <div className="max-w-6xl mx-auto flex flex-wrap items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-[#3E9B8A] animate-pulse" aria-hidden="true" />
            <strong>LIVE SUPABASE MODE</strong> — Anonymous Auth, Postgres &amp; Realtime connected.
            Input &amp; File Guard still run 100% locally in your browser.
          </span>
        </div>
      </div>
    );
  }

  return (
    <div
      role="status"
      className="bg-amber-50 border-b border-amber-200 text-amber-950 text-xs px-4 py-2"
    >
      <div className="max-w-6xl mx-auto flex flex-wrap items-center justify-between gap-2">
        <span className="inline-flex items-center gap-2">
          <span className="px-2 py-0.5 rounded-full bg-amber-200/80 border border-amber-300 font-bold tracking-wider text-amber-900">
            DEMO MODE
          </span>
          <span>
            Supabase/LLM keys are not configured here. Local detection, masking, file redaction, and
            Practice Chat are <strong>100% real &amp; local</strong>; server scanners &amp; live
            counters use deterministic simulated responses.
          </span>
        </span>
        <span className="inline-flex items-center gap-1 text-amber-800">
          <Info className="w-3.5 h-3.5" aria-hidden="true" />
          Never presented as live LLM output
        </span>
      </div>
    </div>
  );
}
