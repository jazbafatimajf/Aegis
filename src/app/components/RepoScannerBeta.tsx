import { useState } from 'react';
import { FolderGit2, Loader2, ShieldAlert } from 'lucide-react';
import type { ExecutionMode, FetchRepoResponse } from '../../engine';
import { runFetchRepo } from '../lib/optInChecks';

interface RepoScannerBetaProps {
  mode: ExecutionMode;
}

export function RepoScannerBeta({ mode }: RepoScannerBetaProps) {
  const [repoUrl, setRepoUrl] = useState('https://github.com/acme-demo/sample-ai-bot');
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<FetchRepoResponse | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleScan = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!repoUrl.trim()) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await runFetchRepo(mode, { repoUrl: repoUrl.trim() });
      setResult(res);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Repo scan failed.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <section
      aria-label="Public GitHub Repo Scanner (Beta)"
      className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4 space-y-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <FolderGit2 className="w-4 h-4 text-sky-400" aria-hidden="true" />
          <h3 className="text-sm font-semibold text-white">Public Repo Scanner</h3>
          <span className="text-[10px] uppercase tracking-wider px-2 py-0.5 rounded-full bg-sky-500/15 text-sky-300 border border-sky-500/30 font-semibold">
            Beta · Opt-in
          </span>
        </div>
        <span className="text-xs text-slate-400">Public GitHub repos only (15 MB zip limit)</span>
      </div>

      <p className="text-xs text-slate-400">
        Fetches a public GitHub repository archive transiently inside the{' '}
        <code className="text-slate-300">fetch-repo</code> Edge Function (or Demo simulator), flags
        risky <code className="text-slate-300">.env</code>/secret patterns and system-prompt files,
        and never stores repository contents.
      </p>

      <form onSubmit={handleScan} className="flex flex-wrap gap-2">
        <input
          type="url"
          value={repoUrl}
          onChange={(e) => setRepoUrl(e.target.value)}
          placeholder="https://github.com/owner/public-repo"
          aria-label="Public GitHub repository URL"
          className="flex-1 min-w-[220px] rounded-xl bg-slate-950 border border-slate-800 px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500"
        />
        <button
          type="submit"
          disabled={loading}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-sky-500 hover:bg-sky-400 disabled:opacity-50 text-slate-950 text-xs font-semibold cursor-pointer"
        >
          {loading && <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />}
          Scan Public Repo
        </button>
      </form>

      {errorMsg && (
        <p className="text-xs text-rose-300 bg-rose-950/40 border border-rose-500/30 rounded-xl px-3 py-2">
          {errorMsg}
        </p>
      )}

      {result && (
        <div className="rounded-xl border border-slate-800 bg-slate-950/90 p-3 space-y-2 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-semibold text-white">
              {result.repo} ({result.branch}) — {result.filesScanned} files scanned
              {result.truncated ? ' (truncated at limit)' : ''}
            </span>
            <span className="text-[10px] uppercase tracking-wider px-2 py-0.5 rounded bg-slate-800 text-slate-300">
              {result.executionMode}
            </span>
          </div>
          {result.notice && <p className="text-sky-300">{result.notice}</p>}

          {result.candidates.length === 0 ? (
            <p className="text-slate-400">No secret or system-prompt candidates flagged.</p>
          ) : (
            <div className="space-y-1.5">
              {result.candidates.map((c) => (
                <div
                  key={c.path}
                  className="rounded-lg border border-slate-800 bg-slate-900/70 px-3 py-2 flex flex-wrap items-center justify-between gap-2"
                >
                  <div>
                    <p className="font-mono text-slate-200 font-semibold">{c.path}</p>
                    <p className="text-slate-400">
                      {c.kind} · {c.sampleReasons.join(', ')}
                    </p>
                  </div>
                  {c.findingsCount > 0 && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-rose-500/15 text-rose-200 border border-rose-500/30">
                      <ShieldAlert className="w-3 h-3" aria-hidden="true" />
                      {c.findingsCount} finding(s)
                    </span>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
