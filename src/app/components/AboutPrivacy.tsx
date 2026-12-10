import { AlertTriangle, Database, Lock, ShieldCheck } from 'lucide-react';
import { APP_CONFIG } from '../../config';

export function AboutPrivacy() {
  return (
    <div className="space-y-6">
      {/* Privacy & Architecture Callout matching editorial navy card */}
      <div className="rounded-3xl bg-[#183A63] text-white p-8 sm:p-12 relative overflow-hidden shadow-xl">
        <div className="absolute -right-16 -bottom-16 w-72 h-72 rounded-full bg-[#57B8A6]/20 blur-2xl pointer-events-none" />

        <div className="relative z-10 grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
          <div className="lg:col-span-8">
            <span className="inline-block px-3 py-1 rounded-full text-xs font-semibold bg-[#57B8A6]/20 text-[#8EE6D5] mb-4">
              Verifiable Zero-Retention Design
            </span>
            <h2 className="text-2xl sm:text-3xl font-extrabold tracking-tight mb-3">
              A security tool shouldn&apos;t become a leak itself.
            </h2>
            <p className="text-sm sm:text-base text-slate-200 leading-relaxed">
              {APP_CONFIG.name} runs static front-end detection with strict Content Security Policy
              headers, Row Level Security on every Postgres table, and memory-only restoration maps.
              Opt-in Deep Check and Vision Check require explicit consent before sending a single
              byte.
            </p>
          </div>
          <div className="lg:col-span-4 flex flex-col gap-3">
            <a
              href="#playground"
              className="inline-flex items-center justify-center px-6 py-3.5 rounded-full bg-[#57B8A6] hover:bg-[#49A594] text-[#0F172A] font-bold text-sm transition-colors"
            >
              Launch Interactive Demo
            </a>
            <div className="text-center text-xs text-slate-300">
              MIT Licensed &bull; Built with Supabase &amp; TypeScript
            </div>
          </div>
        </div>
      </div>

      {/* Detailed Breakdown Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6 text-xs sm:text-sm">
        <div className="rounded-3xl border border-slate-200/90 bg-white p-6 space-y-3 shadow-xs">
          <div className="flex items-center gap-2">
            <div className="w-9 h-9 rounded-xl bg-[#E8F7F4] flex items-center justify-center text-[#183A63]">
              <Lock className="w-4 h-4" aria-hidden="true" />
            </div>
            <h3 className="text-base font-bold text-[#0F172A]">Stays 100% in your browser</h3>
          </div>
          <ul className="list-disc list-inside text-slate-600 space-y-1.5 leading-relaxed">
            <li>All regex, Luhn card, IBAN mod-97, JWT &amp; entropy detectors</li>
            <li>Reversible placeholder map (in memory only, never persisted)</li>
            <li>Practice Chat deterministic mock replies</li>
            <li>File Guard text, .env, Zip, EXIF stripping, OCR blackout, PDF/DOCX text scan</li>
            <li>Chrome MV3 extension detection, masking, warn-on-send, and reply restore</li>
          </ul>
        </div>

        <div className="rounded-3xl border border-slate-200/90 bg-white p-6 space-y-3 shadow-xs">
          <div className="flex items-center gap-2">
            <div className="w-9 h-9 rounded-xl bg-[#E8F7F4] flex items-center justify-center text-[#183A63]">
              <Database className="w-4 h-4" aria-hidden="true" />
            </div>
            <h3 className="text-base font-bold text-[#0F172A]">Supabase RLS &amp; Server Policy</h3>
          </div>
          <ul className="list-disc list-inside text-slate-600 space-y-1.5 leading-relaxed">
            <li>
              <strong>Anonymous Auth:</strong> assigns an anonymous session so users only read
              their own scan and agent rows via Row-Level Security.
            </li>
            <li>
              <strong>Zero-content storage:</strong> stores only SHA-256 prompt hashes, scores,
              &le;140-char verdict reasons, and aggregate counters via <code>increment_leak</code>.
            </li>
            <li>
              <strong>Ephemeral replies:</strong> streamed over Realtime Broadcast and never written
              to Postgres.
            </li>
          </ul>
        </div>
      </div>

      {/* Honest Limitations */}
      <div className="rounded-3xl border border-amber-200 bg-amber-50/70 p-6 space-y-2.5">
        <div className="flex items-center gap-2">
          <AlertTriangle className="w-5 h-5 text-amber-700" aria-hidden="true" />
          <h3 className="text-base font-bold text-amber-950">Honest Limitations</h3>
        </div>
        <ul className="list-disc list-inside text-xs sm:text-sm text-amber-900 space-y-1.5 leading-relaxed">
          <li>
            {APP_CONFIG.name} reduces accidental leaks and catches common prompt-injection risks,
            but no automated scanner can guarantee complete safety or immunity.
          </li>
          <li>
            OCR blackout depends on Tesseract text recognition accuracy; always visually inspect the
            downloaded PNG before sharing.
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
        <p className="text-xs text-slate-600 pt-1 flex items-center gap-1.5">
          <ShieldCheck className="w-4 h-4 text-[#3E9B8A] shrink-0" aria-hidden="true" />
          MIT Licensed &bull; Built with React, TypeScript &amp; Supabase
        </p>
      </div>
    </div>
  );
}
