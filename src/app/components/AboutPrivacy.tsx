import { Database, Lock, ShieldCheck, AlertTriangle } from 'lucide-react';
import { APP_CONFIG } from '../../config';

export function AboutPrivacy() {
  return (
    <div className="space-y-5">
      <section className="rounded-2xl border border-slate-800 bg-slate-900/70 p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-2 flex-1 min-w-[240px]">
            <div className="flex items-center gap-2">
              <Lock className="w-5 h-5 text-emerald-400" aria-hidden="true" />
              <h2 className="text-lg font-semibold text-white">Privacy &amp; Local-First Design</h2>
            </div>
            <p className="text-sm text-slate-300">
              {APP_CONFIG.name} is built to reduce accidental leaks on both sides of AI workflows
              without becoming a data-collection risk itself.
            </p>
          </div>
          <img
            src="/aegis-logo.jpg"
            alt="Aegis Privacy-First AI Security"
            className="h-20 w-auto rounded-xl border border-slate-700/80 bg-white p-1.5 object-contain"
          />
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
          <div className="rounded-xl border border-slate-800 bg-slate-950 p-3.5 space-y-1.5">
            <p className="font-semibold text-emerald-300">Stays 100% in your browser</p>
            <ul className="list-disc list-inside text-slate-300 space-y-1">
              <li>All regex, Luhn card, IBAN mod-97, JWT &amp; entropy detectors</li>
              <li>Reversible placeholder map (in memory only, never persisted)</li>
              <li>Practice Chat deterministic mock replies</li>
              <li>File Guard text, .env, Zip, EXIF stripping, OCR blackout, PDF/DOCX text scan</li>
              <li>Chrome extension detection, masking, warn-on-send, and reply restore</li>
            </ul>
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-950 p-3.5 space-y-1.5">
            <p className="font-semibold text-sky-300">Sent only when you trigger server features</p>
            <ul className="list-disc list-inside text-slate-300 space-y-1">
              <li>
                <strong>Prompt Scanner &amp; Hardener:</strong> sends only the system prompt you
                choose to test; stores only its SHA-256 hash, score, and &le;140-char verdict reason.
              </li>
              <li>
                <strong>Ephemeral replies:</strong> streamed over Supabase Realtime Broadcast and
                never written to Postgres.
              </li>
              <li>
                <strong>Opt-in Deep Check &amp; Vision Check:</strong> disabled by default behind an
                explicit consent dialog; nothing is stored.
              </li>
              <li>
                <strong>Aggregate counters:</strong> anonymous totals via{' '}
                <code>increment_leak</code> RPC.
              </li>
            </ul>
          </div>
        </div>
      </section>

      <section className="rounded-2xl border border-slate-800 bg-slate-900/70 p-5 space-y-3">
        <div className="flex items-center gap-2">
          <Database className="w-5 h-5 text-sky-400" aria-hidden="true" />
          <h2 className="text-base font-semibold text-white">Supabase Architecture &amp; Security</h2>
        </div>
        <ul className="list-disc list-inside text-xs text-slate-300 space-y-1.5">
          <li>
            <strong>Anonymous Auth:</strong> assigns an anonymous session on load so users only read
            their own scan and agent rows via Row-Level Security.
          </li>
          <li>
            <strong>Row-Level Security (RLS):</strong> enabled on every table; zero direct client
            inserts/updates/deletes are allowed—only Edge Functions using the service role write
            verdicts.
          </li>
          <li>
            <strong>Strict CSP &amp; XSS protection:</strong> user-supplied text is rendered
            strictly as React text nodes (never <code>dangerouslySetInnerHTML</code>).
          </li>
        </ul>
      </section>

      <section className="rounded-2xl border border-amber-500/30 bg-amber-950/25 p-5 space-y-2.5">
        <div className="flex items-center gap-2">
          <AlertTriangle className="w-5 h-5 text-amber-400" aria-hidden="true" />
          <h2 className="text-base font-semibold text-amber-200">Honest Limitations</h2>
        </div>
        <ul className="list-disc list-inside text-xs text-amber-100/90 space-y-1.5">
          <li>
            {APP_CONFIG.name} reduces accidental leaks and common prompt-injection risks, but no
            automated scanner can guarantee complete safety or immunity.
          </li>
          <li>
            OCR blackout depends on Tesseract text recognition accuracy; low-contrast, handwritten,
            or skewed screenshots may miss characters—always visually inspect the redacted PNG.
          </li>
          <li>
            PDF and DOCX inspection extracts text for reporting only; {APP_CONFIG.name} does not
            redact PDF or DOCX files.
          </li>
          <li>
            Encrypted Zip archives, oversized archives (&gt;50 MB / &gt;500 files / high compression
            ratio), or unreadable binaries report <em>&ldquo;could not inspect&rdquo;</em> rather
            than an all-clear.
          </li>
        </ul>
        <p className="text-xs text-slate-400 pt-1 flex items-center gap-1.5">
          <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" aria-hidden="true" />
          MIT Licensed · AI tools assisted in authoring code and tests.
        </p>
      </section>
    </div>
  );
}
