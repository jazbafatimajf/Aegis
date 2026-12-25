import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Download,
  Eye,
  FileWarning,
  Image as ImageIcon,
  ShieldAlert,
  UploadCloud,
} from 'lucide-react';
import {
  detectorTypeLabel,
  type VisionCheckRequest,
  type VisionCheckResponse,
} from '../../engine';
import { generateFakeScreenshotFile } from '../lib/demoState';
import { inspectFile, type FileInspectionResult } from '../lib/fileInspector';

interface FileGuardProps {
  externalTriggerFile?: File | null;
  onExternalFileHandled?: () => void;
  onFileRedacted?: (findingsCount: number) => void;
  onVisionCheck?: (req: VisionCheckRequest) => Promise<VisionCheckResponse>;
}

function downloadDataUrl(url: string, filename: string) {
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
}

function downloadText(content: string, filename: string) {
  const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  downloadDataUrl(url, filename);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function FileGuard({
  externalTriggerFile,
  onExternalFileHandled,
  onFileRedacted,
  onVisionCheck,
}: FileGuardProps) {
  const [reports, setReports] = useState<FileInspectionResult[]>([]);
  const [isDragging, setIsDragging] = useState(false);
  const [progress, setProgress] = useState<{ fileName: string; pct: number; label: string } | null>(
    null,
  );
  const [visionConsentForId, setVisionConsentForId] = useState<string | null>(null);
  const [visionResults, setVisionResults] = useState<Record<string, VisionCheckResponse>>({});
  const [visionLoadingId, setVisionLoadingId] = useState<string | null>(null);
  const [visionError, setVisionError] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const processFiles = useCallback(
    async (files: File[]) => {
      for (const file of files) {
        setProgress({ fileName: file.name, pct: 5, label: 'Starting local inspection…' });
        const report = await inspectFile(file, (pct, label) => {
          setProgress({ fileName: file.name, pct, label });
        });
        setReports((prev) => [report, ...prev]);
        if (report.status === 'inspected' && (report.findings.length > 0 || report.redactedBoxesCount)) {
          onFileRedacted?.(Math.max(1, report.findings.length));
        }
      }
      setProgress(null);
    },
    [onFileRedacted],
  );

  useEffect(() => {
    if (externalTriggerFile) {
      void processFiles([externalTriggerFile]).finally(() => {
        onExternalFileHandled?.();
      });
    }
  }, [externalTriggerFile, processFiles, onExternalFileHandled]);

  const handleLoadFakeScreenshot = async () => {
    const file = await generateFakeScreenshotFile();
    await processFiles([file]);
  };

  const handleRunVisionCheck = async (report: FileInspectionResult) => {
    if (!onVisionCheck || !report.strippedImageUrl) return;
    setVisionLoadingId(report.id);
    setVisionError(null);
    try {
      const res = await onVisionCheck({
        imageBase64: report.strippedImageUrl,
        mimeType: 'image/png',
      });
      setVisionResults((prev) => ({ ...prev, [report.id]: res }));
    } catch (err) {
      setVisionError(err instanceof Error ? err.message : 'Vision Check failed.');
    } finally {
      setVisionLoadingId(null);
      setVisionConsentForId(null);
    }
  };

  return (
    <section
      aria-label="File Guard"
      className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4 space-y-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-base font-semibold text-white">File &amp; Screenshot Guard</h2>
          <p className="text-xs text-slate-400">
            Inspects text, .env, JSON, CSV, logs, Zip archives (50 MB / 500 files / bomb check),
            images (EXIF strip + local OCR blackout), and PDF/DOCX text reports locally.
          </p>
        </div>
        <button
          type="button"
          onClick={handleLoadFakeScreenshot}
          className="inline-flex items-center gap-1.5 text-xs font-medium px-3 py-1.5 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border border-emerald-500/30 cursor-pointer"
        >
          <ImageIcon className="w-3.5 h-3.5" aria-hidden="true" />
          Drop fake screenshot (OCR demo)
        </button>
      </div>

      {/* Dropzone */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setIsDragging(true);
        }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setIsDragging(false);
          const dropped = Array.from(e.dataTransfer.files);
          if (dropped.length > 0) void processFiles(dropped);
        }}
        className={`rounded-2xl border-2 border-dashed p-6 text-center transition-colors ${
          isDragging
            ? 'border-emerald-400 bg-emerald-500/10'
            : 'border-slate-700 bg-slate-950/60 hover:border-slate-600'
        }`}
      >
        <input
          ref={fileInputRef}
          type="file"
          multiple
          aria-label="Choose files to inspect locally"
          onChange={(e) => {
            const picked = Array.from(e.target.files ?? []);
            if (picked.length > 0) void processFiles(picked);
            e.target.value = '';
          }}
          className="sr-only"
        />
        <UploadCloud className="w-8 h-8 text-emerald-400 mx-auto mb-2" aria-hidden="true" />
        <p className="text-sm text-slate-200 font-medium">
          Drag &amp; drop files here, or{' '}
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="text-emerald-400 underline hover:text-emerald-300 cursor-pointer"
          >
            browse from device
          </button>
        </p>
        <p className="text-xs text-slate-400 mt-1">
          Files never leave your browser unless you explicitly opt in to Vision Check.
        </p>
      </div>

      {progress && (
        <div
          role="progressbar"
          aria-valuenow={progress.pct}
          aria-valuemin={0}
          aria-valuemax={100}
          className="rounded-xl border border-slate-800 bg-slate-950 p-3 space-y-1.5"
        >
          <div className="flex items-center justify-between text-xs">
            <span className="font-medium text-slate-200">
              {progress.fileName} — {progress.label}
            </span>
            <span className="text-emerald-300 tabular-nums">{progress.pct}%</span>
          </div>
          <div className="h-1.5 w-full rounded-full bg-slate-800 overflow-hidden">
            <div
              className="h-full bg-emerald-400 transition-all duration-150"
              style={{ width: `${progress.pct}%` }}
            />
          </div>
        </div>
      )}

      {visionError && (
        <p className="text-xs text-rose-300 bg-rose-950/40 border border-rose-500/30 rounded-xl px-3 py-2">
          {visionError}
        </p>
      )}

      {/* Per-file inspection reports */}
      {reports.length > 0 && (
        <div className="space-y-3">
          {reports.map((report) => {
            const vision = visionResults[report.id];
            return (
              <article
                key={report.id}
                className="rounded-2xl border border-slate-800 bg-slate-950/80 p-4 space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-semibold text-white">{report.fileName}</h3>
                    <p className="text-xs text-slate-400">
                      {(report.fileSize / 1024).toFixed(1)} KB · {report.kind.toUpperCase()}
                    </p>
                  </div>

                  {report.status === 'could_not_inspect' ? (
                    <span className="inline-flex items-center gap-1.5 text-xs px-2.5 py-1 rounded-full bg-amber-500/15 text-amber-200 border border-amber-500/40 font-medium">
                      <FileWarning className="w-3.5 h-3.5" aria-hidden="true" />
                      Could not inspect
                    </span>
                  ) : report.findings.length > 0 || (report.zipReport?.riskyEntries.length ?? 0) > 0 ? (
                    <span className="inline-flex items-center gap-1.5 text-xs px-2.5 py-1 rounded-full bg-rose-500/15 text-rose-200 border border-rose-500/40 font-medium">
                      <ShieldAlert className="w-3.5 h-3.5" aria-hidden="true" />
                      {report.findings.length} finding(s) found
                    </span>
                  ) : (
                    <span className="text-xs px-2.5 py-1 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 font-medium">
                      0 patterns found
                    </span>
                  )}
                </div>

                {report.errorReason && (
                  <p className="text-xs text-amber-200 bg-amber-950/40 border border-amber-500/30 rounded-xl px-3 py-2">
                    {report.errorReason}
                  </p>
                )}

                {report.reportOnlyNotice && (
                  <p className="text-xs text-sky-200 bg-sky-950/40 border border-sky-500/30 rounded-xl px-3 py-2">
                    {report.reportOnlyNotice}
                  </p>
                )}

                {/* EXIF warnings */}
                {report.exifSummary && report.exifSummary.warnings.length > 0 && (
                  <div className="rounded-xl border border-amber-500/30 bg-amber-950/30 p-3 text-xs text-amber-100 space-y-1">
                    <p className="font-semibold flex items-center gap-1.5">
                      <AlertTriangle className="w-3.5 h-3.5 text-amber-400" aria-hidden="true" />
                      EXIF metadata detected
                    </p>
                    <ul className="list-disc list-inside text-amber-200/90">
                      {report.exifSummary.warnings.map((w, i) => (
                        <li key={i}>{w}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {/* Zip report details */}
                {report.zipReport && report.zipReport.status === 'inspected' && (
                  <div className="text-xs space-y-2">
                    <p className="text-slate-400">
                      Scanned {report.zipReport.fileCount} files (
                      {(report.zipReport.totalUncompressedBytes / 1024).toFixed(1)} KB uncompressed).
                    </p>
                    {report.zipReport.riskyEntries.length > 0 && (
                      <div className="rounded-xl border border-rose-500/30 bg-rose-950/30 p-2.5 space-y-1">
                        <p className="font-semibold text-rose-200">Risky filenames flagged:</p>
                        <ul className="list-disc list-inside text-rose-200/90 font-mono">
                          {report.zipReport.riskyEntries.map((r) => (
                            <li key={r.path}>
                              {r.path} — {r.reason}
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                    {report.zipReport.fileFindings.map((ff) => (
                      <div key={ff.path} className="rounded-xl border border-slate-800 bg-slate-900/70 p-2.5">
                        <p className="font-mono font-semibold text-slate-200">{ff.path}</p>
                        <p className="text-slate-400">
                          {ff.findings.length} finding(s):{' '}
                          {ff.findings.map((f) => detectorTypeLabel(f.type)).join(', ')}
                        </p>
                      </div>
                    ))}
                  </div>
                )}

                {/* Findings summary list for non-zip */}
                {report.kind !== 'zip' && report.findings.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {report.findings.map((f) => (
                      <span
                        key={f.id}
                        className="text-xs px-2 py-0.5 rounded-lg border border-rose-500/30 bg-rose-500/10 text-rose-200"
                      >
                        {detectorTypeLabel(f.type)} ({f.severity})
                      </span>
                    ))}
                  </div>
                )}

                {/* Masked text download */}
                {report.maskedTextContent !== undefined && report.findings.length > 0 && (
                  <div>
                    <button
                      type="button"
                      onClick={() =>
                        downloadText(
                          report.maskedTextContent ?? '',
                          `masked-${report.fileName}.txt`,
                        )
                      }
                      className="inline-flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" aria-hidden="true" />
                      Download masked copy
                    </button>
                  </div>
                )}

                {/* Image preview + downloads + opt-in Vision Check */}
                {report.kind === 'image' && (report.redactedImageUrl || report.strippedImageUrl) && (
                  <div className="space-y-3">
                    <div className="rounded-xl border border-slate-800 bg-slate-900 p-2 overflow-hidden">
                      <img
                        src={report.redactedImageUrl ?? report.strippedImageUrl}
                        alt={`Redacted preview of ${report.fileName}`}
                        className="max-h-72 w-auto mx-auto rounded-lg"
                      />
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {report.redactedImageUrl && (
                        <button
                          type="button"
                          onClick={() =>
                            downloadDataUrl(
                              report.redactedImageUrl!,
                              `redacted-${report.fileName.replace(/\.[^.]+$/, '')}.png`,
                            )
                          }
                          className="inline-flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold cursor-pointer"
                        >
                          <Download className="w-3.5 h-3.5" aria-hidden="true" />
                          Download blacked-out PNG ({report.redactedBoxesCount ?? 0} box
                          {report.redactedBoxesCount === 1 ? '' : 'es'})
                        </button>
                      )}
                      {report.strippedImageUrl && (
                        <button
                          type="button"
                          onClick={() =>
                            downloadDataUrl(
                              report.strippedImageUrl!,
                              `exif-stripped-${report.fileName.replace(/\.[^.]+$/, '')}.png`,
                            )
                          }
                          className="inline-flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-100 border border-slate-700 cursor-pointer"
                        >
                          <Download className="w-3.5 h-3.5" aria-hidden="true" />
                          Strip EXIF only &amp; download
                        </button>
                      )}
                      {onVisionCheck && report.strippedImageUrl && (
                        <button
                          type="button"
                          onClick={() => setVisionConsentForId(report.id)}
                          className="inline-flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-xl bg-sky-500/15 hover:bg-sky-500/25 text-sky-200 border border-sky-500/30 cursor-pointer"
                        >
                          <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                          Vision Check (Opt-in)
                        </button>
                      )}
                    </div>

                    {visionConsentForId === report.id && (
                      <div
                        role="dialog"
                        aria-label="Vision Check consent"
                        className="rounded-xl border border-sky-500/40 bg-sky-950/40 p-3 text-xs text-sky-100 space-y-2"
                      >
                        <p className="font-semibold text-white">Send EXIF-stripped image to Vision Check?</p>
                        <p className="text-slate-300">
                          Vision Check is off by default. Clicking Allow sends only the metadata-stripped
                          image to the <code className="text-sky-300">vision-check</code> Edge Function
                          (or Demo Mode fallback) to check for ID cards, payment cards, faces, or password
                          screens. The image is never stored.
                        </p>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            disabled={visionLoadingId === report.id}
                            onClick={() => handleRunVisionCheck(report)}
                            className="px-3 py-1 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold cursor-pointer"
                          >
                            {visionLoadingId === report.id ? 'Checking…' : 'Allow & Run Vision Check'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setVisionConsentForId(null)}
                            className="px-3 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 cursor-pointer"
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    )}

                    {vision && (
                      <div className="rounded-xl border border-sky-500/30 bg-sky-950/30 p-3 text-xs space-y-1">
                        <p className="font-semibold text-sky-200">
                          Vision Check ({vision.executionMode === 'demo' ? 'DEMO MODE' : vision.model})
                        </p>
                        {vision.notice && <p className="text-slate-300">{vision.notice}</p>}
                        <ul className="list-disc list-inside text-slate-200">
                          {vision.labels.map((l, idx) => (
                            <li key={idx}>
                              <strong>{l.label}</strong> ({l.confidence}) — {l.note}
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
