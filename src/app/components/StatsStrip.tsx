import { Activity, ShieldCheck, Wrench } from 'lucide-react';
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
      className="grid grid-cols-1 sm:grid-cols-3 gap-3"
    >
      <div className="rounded-2xl border border-slate-800 bg-slate-900/70 px-4 py-3 flex items-center justify-between">
        <div>
          <p className="text-xs text-slate-400">Sensitive items caught today</p>
          <p className="text-xl font-bold text-emerald-300 tabular-nums">{sensitiveCaught}</p>
        </div>
        <div className="w-9 h-9 rounded-xl bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-center text-emerald-400">
          <ShieldCheck className="w-4 h-4" aria-hidden="true" />
        </div>
      </div>

      <div className="rounded-2xl border border-slate-800 bg-slate-900/70 px-4 py-3 flex items-center justify-between">
        <div>
          <p className="text-xs text-slate-400">Prompts tested</p>
          <p className="text-xl font-bold text-sky-300 tabular-nums">{counts.prompts_tested}</p>
        </div>
        <div className="w-9 h-9 rounded-xl bg-sky-500/10 border border-sky-500/30 flex items-center justify-center text-sky-400">
          <Activity className="w-4 h-4" aria-hidden="true" />
        </div>
      </div>

      <div className="rounded-2xl border border-slate-800 bg-slate-900/70 px-4 py-3 flex items-center justify-between">
        <div>
          <p className="text-xs text-slate-400">
            Prompts hardened{' '}
            <span className="text-[10px] uppercase tracking-wider text-slate-500">
              ({mode === 'live' ? 'Realtime' : 'Demo'})
            </span>
          </p>
          <p className="text-xl font-bold text-amber-300 tabular-nums">{counts.prompts_hardened}</p>
        </div>
        <div className="w-9 h-9 rounded-xl bg-amber-500/10 border border-amber-500/30 flex items-center justify-center text-amber-400">
          <Wrench className="w-4 h-4" aria-hidden="true" />
        </div>
      </div>
    </section>
  );
}
