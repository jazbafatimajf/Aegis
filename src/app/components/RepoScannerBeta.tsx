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
      className="rounded-2xl border border-slate-200/90 bg-slate-50/50 p-5 space-y-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <div className="w-7 h-7 rounded-lg bg-[#E8F7F4] flex items-center justify-center text-[#183A63]">
            <FolderGit2 className="w-4 h-4" aria-hidden="true" />
          </div>
          <h3 className="text-sm font-bold text-[#0F172A]">Public Repo Scanner</h3>
          <span className="text-[10px] uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-[#E8F7F4] text-[#183A63] border border-[#57B8A6]/40 font-semibold">
            Beta &bull; Opt-in
          </span>
        </div>
        <span className="text-xs text-slate-500">Public GitHub repos only (15 MB zip limit)</span>
      </div>

      <p className="text-xs text-slate-600">
        Fetches a public GitHub repository archive transiently inside the{' '}
        <code className="font-mono text-[#183A63] bg-slate-100 px-1 py-0.5 rounded">fetch-repo</code>{' '}
        Edge Function (or Demo simulator), flags risky{' '}
        <code className="font-mono text-[#183A63] bg-slate-100 px-1 py-0.5 rounded">.env</code>/secret
        patterns and system-prompt files, and never stores repository contents.
      </p>

      <form onSubmit={handleScan} className="flex flex-wrap gap-2">
        <input
          type="url"
          value={repoUrl}
          onChange={(e) => setRepoUrl(e.target.value)}
          placeholder="https://github.com/owner/public-repo"
          aria-label="Public GitHub repository URL"
          className="flex-1 min-w-[220px] rounded-xl bg-white border border-slate-200 px-3 py-2 text-xs text-slate-800 placeholder:text-slate-400"
        />
        <button
          type="submit"
          disabled={loading}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#183A63] hover:bg-[#0F172A] disabled:opacity-50 text-white text-xs font-semibold cursor-pointer transition-colors"
        >
          {loading && <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />}
          Scan Public Repo
        </button>
      </form>

      {errorMsg && (
        <p className="text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-xl px-3 py-2">
          {errorMsg}
        </p>
      )}

      {result && (
        <div className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-2 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-bold text-[#0F172A]">
              {result.repo} ({result.branch}) — {result.filesScanned} files scanned
              {result.truncated ? ' (truncated at limit)' : ''}
            </span>
            <span className="text-[10px] uppercase tracking-wider px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 font-semibold">
              {result.executionMode}
            </span>
          </div>
          {result.notice && <p className="text-[#3E9B8A] font-medium">{result.notice}</p>}

          {result.candidates.length === 0 ? (
            <p className="text-slate-500">No secret or system-prompt candidates flagged.</p>
          ) : (
            <div className="space-y-1.5">
              {result.candidates.map((c) => (
                <div
                  key={c.path}
                  className="rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2 flex flex-wrap items-center justify-between gap-2"
                >
                  <div>
                    <p className="font-mono text-[#0F172A] font-semibold">{c.path}</p>
                    <p className="text-slate-500">
                      {c.kind} &bull; {c.sampleReasons.join(', ')}
                    </p>
                  </div>
                  {c.findingsCount > 0 && (
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-rose-100 text-rose-700 border border-rose-200 font-semibold">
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
