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
      className="rounded-2xl border border-slate-200/90 bg-slate-50/50 p-5 space-y-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm sm:text-base font-bold text-[#0F172A]">
            File &amp; Screenshot Guard (Local OCR Blackout &amp; EXIF Stripper)
          </h3>
          <p className="text-xs text-slate-600 mt-0.5">
            Inspects text, .env, JSON, CSV, logs, Zip archives (50 MB / 500 files / bomb check),
            images (EXIF strip + local OCR blackout), and PDF/DOCX text reports locally.
          </p>
        </div>
        <button
          type="button"
          onClick={handleLoadFakeScreenshot}
          className="inline-flex items-center gap-1.5 text-xs font-semibold px-3.5 py-1.5 rounded-full bg-[#E8F7F4] hover:bg-[#57B8A6]/30 text-[#183A63] border border-[#57B8A6]/40 cursor-pointer transition-colors"
        >
          <ImageIcon className="w-3.5 h-3.5 text-[#3E9B8A]" aria-hidden="true" />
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
            ? 'border-[#57B8A6] bg-[#E8F7F4]/70'
            : 'border-slate-300 bg-white hover:border-[#57B8A6]/70'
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
        <UploadCloud className="w-8 h-8 text-[#57B8A6] mx-auto mb-2" aria-hidden="true" />
        <p className="text-sm text-slate-700 font-medium">
          Drag &amp; drop files here, or{' '}
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="text-[#183A63] font-semibold underline hover:text-[#3E9B8A] cursor-pointer"
          >
            browse from device
          </button>
        </p>
        <p className="text-xs text-slate-500 mt-1">
          Files never leave your browser unless you explicitly opt in to Vision Check.
        </p>
      </div>

      {progress && (
        <div
          role="progressbar"
          aria-valuenow={progress.pct}
          aria-valuemin={0}
          aria-valuemax={100}
          className="rounded-xl border border-slate-200 bg-white p-3 space-y-1.5"
        >
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-slate-700">
              {progress.fileName} — {progress.label}
            </span>
            <span className="text-[#3E9B8A] font-bold tabular-nums">{progress.pct}%</span>
          </div>
          <div className="h-1.5 w-full rounded-full bg-slate-100 overflow-hidden">
            <div
              className="h-full bg-[#57B8A6] transition-all duration-150"
              style={{ width: `${progress.pct}%` }}
            />
          </div>
        </div>
      )}

      {visionError && (
        <p className="text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-xl px-3 py-2">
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
                className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3 shadow-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h4 className="text-sm font-bold text-[#0F172A]">{report.fileName}</h4>
                    <p className="text-xs text-slate-500">
                      {(report.fileSize / 1024).toFixed(1)} KB &bull; {report.kind.toUpperCase()}
                    </p>
                  </div>

                  {report.status === 'could_not_inspect' ? (
                    <span className="inline-flex items-center gap-1.5 text-xs px-3 py-1 rounded-full bg-amber-100 text-amber-800 border border-amber-200 font-semibold">
                      <FileWarning className="w-3.5 h-3.5" aria-hidden="true" />
                      Could not inspect
                    </span>
                  ) : report.findings.length > 0 || (report.zipReport?.riskyEntries.length ?? 0) > 0 ? (
                    <span className="inline-flex items-center gap-1.5 text-xs px-3 py-1 rounded-full bg-rose-100 text-rose-700 border border-rose-200 font-semibold">
                      <ShieldAlert className="w-3.5 h-3.5" aria-hidden="true" />
                      {report.findings.length} finding(s) found
                    </span>
                  ) : (
                    <span className="text-xs px-3 py-1 rounded-full bg-[#E8F7F4] text-[#183A63] border border-[#57B8A6]/40 font-semibold">
                      0 patterns found
                    </span>
                  )}
                </div>

                {report.errorReason && (
                  <p className="text-xs text-amber-900 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2">
                    {report.errorReason}
                  </p>
                )}

                {report.reportOnlyNotice && (
                  <p className="text-xs text-[#183A63] bg-[#E8F7F4] border border-[#57B8A6]/40 rounded-xl px-3 py-2">
                    {report.reportOnlyNotice}
                  </p>
                )}

                {report.exifSummary && report.exifSummary.warnings.length > 0 && (
                  <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900 space-y-1">
                    <p className="font-semibold flex items-center gap-1.5">
                      <AlertTriangle className="w-3.5 h-3.5 text-amber-600" aria-hidden="true" />
                      EXIF metadata detected
                    </p>
                    <ul className="list-disc list-inside text-amber-800">
                      {report.exifSummary.warnings.map((w, i) => (
                        <li key={i}>{w}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {report.zipReport && report.zipReport.status === 'inspected' && (
                  <div className="text-xs space-y-2">
                    <p className="text-slate-600">
                      Scanned {report.zipReport.fileCount} files (
                      {(report.zipReport.totalUncompressedBytes / 1024).toFixed(1)} KB uncompressed).
                    </p>
                    {report.zipReport.riskyEntries.length > 0 && (
                      <div className="rounded-xl border border-rose-200 bg-rose-50 p-2.5 space-y-1">
                        <p className="font-semibold text-rose-800">Risky filenames flagged:</p>
                        <ul className="list-disc list-inside text-rose-700 font-mono">
                          {report.zipReport.riskyEntries.map((r) => (
                            <li key={r.path}>
                              {r.path} — {r.reason}
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                    {report.zipReport.fileFindings.map((ff) => (
                      <div key={ff.path} className="rounded-xl border border-slate-200 bg-slate-50 p-2.5">
                        <p className="font-mono font-semibold text-slate-800">{ff.path}</p>
                        <p className="text-slate-600">
                          {ff.findings.length} finding(s):{' '}
                          {ff.findings.map((f) => detectorTypeLabel(f.type)).join(', ')}
                        </p>
                      </div>
                    ))}
                  </div>
                )}

                {report.kind !== 'zip' && report.findings.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {report.findings.map((f) => (
                      <span
                        key={f.id}
                        className="text-xs px-2.5 py-0.5 rounded-full border border-rose-200 bg-rose-50 text-rose-700 font-medium"
                      >
                        {detectorTypeLabel(f.type)} ({f.severity})
                      </span>
                    ))}
                  </div>
                )}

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
                      className="inline-flex items-center gap-1.5 text-xs px-3.5 py-1.5 rounded-full bg-[#183A63] hover:bg-[#0F172A] text-white font-semibold cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5 text-[#57B8A6]" aria-hidden="true" />
                      Download masked copy
                    </button>
                  </div>
                )}

                {report.kind === 'image' && (report.redactedImageUrl || report.strippedImageUrl) && (
                  <div className="space-y-3">
                    <div className="rounded-xl border border-slate-200 bg-slate-50 p-2 overflow-hidden">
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
                          className="inline-flex items-center gap-1.5 text-xs px-4 py-1.5 rounded-full bg-[#183A63] hover:bg-[#0F172A] text-white font-semibold cursor-pointer"
                        >
                          <Download className="w-3.5 h-3.5 text-[#57B8A6]" aria-hidden="true" />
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
                          className="inline-flex items-center gap-1.5 text-xs px-3.5 py-1.5 rounded-full bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 font-semibold cursor-pointer"
                        >
                          <Download className="w-3.5 h-3.5" aria-hidden="true" />
                          Strip EXIF only &amp; download
                        </button>
                      )}
                      {onVisionCheck && report.strippedImageUrl && (
                        <button
                          type="button"
                          onClick={() => setVisionConsentForId(report.id)}
                          className="inline-flex items-center gap-1.5 text-xs px-3.5 py-1.5 rounded-full bg-[#E8F7F4] hover:bg-[#57B8A6]/30 text-[#183A63] border border-[#57B8A6]/40 font-semibold cursor-pointer"
                        >
                          <Eye className="w-3.5 h-3.5 text-[#3E9B8A]" aria-hidden="true" />
                          Vision Check (Opt-in)
                        </button>
                      )}
                    </div>

                    {visionConsentForId === report.id && (
                      <div
                        role="dialog"
                        aria-label="Vision Check consent"
                        className="rounded-xl border border-[#57B8A6]/40 bg-[#E8F7F4]/70 p-3 text-xs text-slate-700 space-y-2"
                      >
                        <p className="font-bold text-[#183A63]">
                          Send EXIF-stripped image to Vision Check?
                        </p>
                        <p>
                          Vision Check is off by default. Clicking Allow sends only the
                          metadata-stripped image to the{' '}
                          <code className="font-mono text-[#183A63]">vision-check</code> Edge
                          Function (or Demo Mode fallback) to check for ID cards, payment cards,
                          faces, or password screens. The image is never stored.
                        </p>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            disabled={visionLoadingId === report.id}
                            onClick={() => handleRunVisionCheck(report)}
                            className="px-3.5 py-1 rounded-full bg-[#183A63] hover:bg-[#0F172A] text-white font-semibold cursor-pointer"
                          >
                            {visionLoadingId === report.id
                              ? 'Checking…'
                              : 'Allow & Run Vision Check'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setVisionConsentForId(null)}
                            className="px-3.5 py-1 rounded-full bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 cursor-pointer"
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    )}

                    {vision && (
                      <div className="rounded-xl border border-[#57B8A6]/40 bg-[#E8F7F4]/50 p-3 text-xs space-y-1">
                        <p className="font-bold text-[#183A63]">
                          Vision Check ({vision.executionMode === 'demo' ? 'DEMO MODE' : vision.model})
                        </p>
                        {vision.notice && <p className="text-slate-600">{vision.notice}</p>}
                        <ul className="list-disc list-inside text-slate-700">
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
