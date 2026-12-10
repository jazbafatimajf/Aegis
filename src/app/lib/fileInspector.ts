import exifr from 'exifr';
import mammoth from 'mammoth';
import * as pdfjsLib from 'pdfjs-dist';
import { createWorker } from 'tesseract.js';
import { APP_CONFIG } from '../../config';
import { detectSensitiveData, maskFindings, type Finding } from '../../engine';
import { inspectZipBuffer, type ZipInspectionReport } from './zipInspector';

// Configure PDF.js worker from local bundle (no external CDN scripts)
pdfjsLib.GlobalWorkerOptions.workerSrc = new URL(
  'pdfjs-dist/build/pdf.worker.min.mjs',
  import.meta.url,
).toString();

export interface ExifSummary {
  hasGps: boolean;
  gpsLabel?: string;
  device?: string;
  timestamp?: string;
  warnings: string[];
}

export interface FileInspectionResult {
  id: string;
  fileName: string;
  fileSize: number;
  kind: 'text' | 'zip' | 'image' | 'pdf' | 'docx' | 'unsupported';
  status: 'inspected' | 'could_not_inspect';
  errorReason?: string;
  findings: Finding[];
  maskedTextContent?: string;
  zipReport?: ZipInspectionReport;
  exifSummary?: ExifSummary;
  originalImageUrl?: string;
  strippedImageUrl?: string;
  redactedImageUrl?: string;
  ocrTextPreview?: string;
  redactedBoxesCount?: number;
  reportOnlyNotice?: string;
}

const TEXT_FILE_RE =
  /\.(?:txt|md|env|json|ya?ml|toml|ini|conf|cfg|csv|tsv|log|js|jsx|ts|tsx|py|rb|go|rs|java|php|sh|bash|sql|xml|html|css|pem|key)$/i;

function classifyFile(file: File): FileInspectionResult['kind'] {
  const name = file.name.toLowerCase();
  if (name.endsWith('.zip') || file.type === 'application/zip') return 'zip';
  if (file.type.startsWith('image/') || /\.(?:png|jpe?g|webp|gif|bmp)$/i.test(name)) {
    return 'image';
  }
  if (name.endsWith('.pdf') || file.type === 'application/pdf') return 'pdf';
  if (
    name.endsWith('.docx') ||
    file.type === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  ) {
    return 'docx';
  }
  if (
    TEXT_FILE_RE.test(name) ||
    name.startsWith('.env') ||
    file.type.startsWith('text/') ||
    file.type === 'application/json'
  ) {
    return 'text';
  }
  return 'unsupported';
}

async function inspectExif(file: File): Promise<ExifSummary> {
  const warnings: string[] = [];
  try {
    const data = (await exifr.parse(file, { gps: true })) as
      | Record<string, unknown>
      | undefined;
    if (!data) {
      return { hasGps: false, warnings: [] };
    }

    const lat = typeof data.latitude === 'number' ? data.latitude : undefined;
    const lon = typeof data.longitude === 'number' ? data.longitude : undefined;
    const hasGps = typeof lat === 'number' && typeof lon === 'number';
    let gpsLabel: string | undefined;
    if (hasGps) {
      gpsLabel = `${lat.toFixed(4)}, ${lon.toFixed(4)}`;
      warnings.push(`GPS coordinates embedded (${gpsLabel})`);
    }

    const make = typeof data.Make === 'string' ? data.Make.trim() : '';
    const model = typeof data.Model === 'string' ? data.Model.trim() : '';
    const device = [make, model].filter(Boolean).join(' ') || undefined;
    if (device) {
      warnings.push(`Camera/device info embedded (${device})`);
    }

    const rawDate = data.DateTimeOriginal ?? data.CreateDate ?? data.ModifyDate;
    const timestamp =
      rawDate instanceof Date
        ? rawDate.toISOString()
        : typeof rawDate === 'string'
          ? rawDate
          : undefined;
    if (timestamp) {
      warnings.push(`Capture timestamp embedded (${timestamp})`);
    }

    return { hasGps, gpsLabel, device, timestamp, warnings };
  } catch {
    return { hasGps: false, warnings: [] };
  }
}

async function loadImageElement(src: string): Promise<HTMLImageElement> {
  return await new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Could not decode image in browser'));
    img.src = src;
  });
}

function drawStrippedCanvas(img: HTMLImageElement, maxDim: number): {
  canvas: HTMLCanvasElement;
  scale: number;
} {
  const longest = Math.max(img.naturalWidth, img.naturalHeight);
  const scale = longest > maxDim ? maxDim / longest : 1;
  const width = Math.max(1, Math.round(img.naturalWidth * scale));
  const height = Math.max(1, Math.round(img.naturalHeight * scale));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas 2D context unavailable');
  }
  ctx.drawImage(img, 0, 0, width, height);
  return { canvas, scale };
}

interface WordBox {
  text: string;
  start: number;
  end: number;
  bbox: { x0: number; y0: number; x1: number; y1: number };
}

async function runOcrAndBlackout(
  canvas: HTMLCanvasElement,
  onProgress: (pct: number, label: string) => void,
): Promise<{
  ocrText: string;
  findings: Finding[];
  redactedDataUrl: string;
  redactedBoxesCount: number;
}> {
  onProgress(20, 'Initializing local OCR engine…');
  const worker = await createWorker('eng', 1, {
    logger: (m) => {
      if (m.status === 'recognizing text') {
        onProgress(35 + Math.round(m.progress * 55), 'Running local OCR…');
      }
    },
  });

  try {
    const { data } = await worker.recognize(canvas, {}, { blocks: true, text: true });
    const wordBoxes: WordBox[] = [];
    const linesText: string[] = [];
    let cursor = 0;

    for (const block of data.blocks ?? []) {
      for (const para of block.paragraphs ?? []) {
        for (const line of para.lines ?? []) {
          const wordsInLine = line.words ?? [];
          if (wordsInLine.length === 0) continue;
          const linePieces: string[] = [];
          for (let i = 0; i < wordsInLine.length; i++) {
            const w = wordsInLine[i]!;
            const wordText = w.text.trim();
            if (!wordText) continue;
            if (linePieces.length > 0) {
              cursor += 1; // space
            }
            const start = cursor;
            const end = start + wordText.length;
            cursor = end;
            linePieces.push(wordText);
            wordBoxes.push({ text: wordText, start, end, bbox: w.bbox });
          }
          if (linePieces.length > 0) {
            linesText.push(linePieces.join(' '));
            cursor += 1; // newline
          }
        }
      }
    }

    const reconstructedText = linesText.join('\n') || data.text || '';
    const findings = detectSensitiveData(reconstructedText);

    // Clone canvas and paint black boxes over words overlapping sensitive spans
    const outCanvas = document.createElement('canvas');
    outCanvas.width = canvas.width;
    outCanvas.height = canvas.height;
    const ctx = outCanvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D context unavailable');
    ctx.drawImage(canvas, 0, 0);

    let boxesPainted = 0;
    ctx.fillStyle = '#000000';
    for (const finding of findings) {
      for (const wb of wordBoxes) {
        const overlaps = !(wb.end <= finding.start || wb.start >= finding.end);
        if (overlaps) {
          const pad = 4;
          const x = Math.max(0, wb.bbox.x0 - pad);
          const y = Math.max(0, wb.bbox.y0 - pad);
          const w = Math.max(4, wb.bbox.x1 - wb.bbox.x0 + pad * 2);
          const h = Math.max(4, wb.bbox.y1 - wb.bbox.y0 + pad * 2);
          ctx.fillRect(x, y, w, h);
          boxesPainted += 1;
        }
      }
    }

    onProgress(100, 'Done');
    return {
      ocrText: reconstructedText,
      findings,
      redactedDataUrl: outCanvas.toDataURL('image/png'),
      redactedBoxesCount: boxesPainted,
    };
  } finally {
    await worker.terminate();
  }
}

export async function inspectFile(
  file: File,
  onProgress: (pct: number, label: string) => void,
): Promise<FileInspectionResult> {
  const id = `${file.name}_${file.size}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const kind = classifyFile(file);

  if (kind === 'unsupported') {
    return {
      id,
      fileName: file.name,
      fileSize: file.size,
      kind,
      status: 'could_not_inspect',
      errorReason: 'Could not inspect: unsupported binary file format.',
      findings: [],
    };
  }

  if (kind === 'text') {
    onProgress(40, 'Scanning text locally…');
    const text = await file.text();
    const findings = detectSensitiveData(text);
    const { result } = maskFindings(text, findings);
    onProgress(100, 'Done');
    return {
      id,
      fileName: file.name,
      fileSize: file.size,
      kind,
      status: 'inspected',
      findings,
      maskedTextContent: result.maskedText,
    };
  }

  if (kind === 'zip') {
    onProgress(35, 'Inspecting zip archive safely…');
    const buf = await file.arrayBuffer();
    const zipReport = await inspectZipBuffer(buf);
    onProgress(100, 'Done');
    const aggregatedFindings = zipReport.fileFindings.flatMap((ff) => ff.findings);
    return {
      id,
      fileName: file.name,
      fileSize: file.size,
      kind,
      status: zipReport.status,
      errorReason: zipReport.errorReason,
      findings: aggregatedFindings,
      zipReport,
    };
  }

  if (kind === 'pdf') {
    onProgress(30, 'Extracting PDF text locally…');
    try {
      const buf = await file.arrayBuffer();
      const doc = await pdfjsLib.getDocument({ data: new Uint8Array(buf) }).promise;
      const pages: string[] = [];
      for (let i = 1; i <= doc.numPages; i++) {
        const page = await doc.getPage(i);
        const content = await page.getTextContent();
        const pageText = content.items
          .map((item) => ('str' in item && typeof item.str === 'string' ? item.str : ''))
          .join(' ');
        pages.push(pageText);
        onProgress(30 + Math.round((i / doc.numPages) * 60), `Reading PDF page ${i}/${doc.numPages}…`);
      }
      const fullText = pages.join('\n');
      const findings = detectSensitiveData(fullText);
      onProgress(100, 'Done');
      return {
        id,
        fileName: file.name,
        fileSize: file.size,
        kind,
        status: 'inspected',
        findings,
        reportOnlyNotice:
          'Report only — Aegis extracted text to scan for leaks and does NOT claim redaction of PDF files.',
      };
    } catch {
      return {
        id,
        fileName: file.name,
        fileSize: file.size,
        kind,
        status: 'could_not_inspect',
        errorReason: 'Could not inspect: PDF may be encrypted, image-only, or malformed.',
        findings: [],
      };
    }
  }

  if (kind === 'docx') {
    onProgress(40, 'Extracting DOCX text locally…');
    try {
      const buf = await file.arrayBuffer();
      const res = await mammoth.extractRawText({ arrayBuffer: buf });
      const findings = detectSensitiveData(res.value);
      onProgress(100, 'Done');
      return {
        id,
        fileName: file.name,
        fileSize: file.size,
        kind,
        status: 'inspected',
        findings,
        reportOnlyNotice:
          'Report only — Aegis extracted text to scan for leaks and does NOT claim redaction of DOCX files.',
      };
    } catch {
      return {
        id,
        fileName: file.name,
        fileSize: file.size,
        kind,
        status: 'could_not_inspect',
        errorReason: 'Could not inspect: DOCX file could not be parsed.',
        findings: [],
      };
    }
  }

  // Image: EXIF + canvas metadata strip + OCR blackout
  if (file.size > APP_CONFIG.ocrMaxBytes) {
    return {
      id,
      fileName: file.name,
      fileSize: file.size,
      kind,
      status: 'could_not_inspect',
      errorReason: `Could not inspect: image exceeds ${Math.round(APP_CONFIG.ocrMaxBytes / (1024 * 1024))} MB OCR safety limit.`,
      findings: [],
    };
  }

  onProgress(10, 'Reading EXIF metadata…');
  const exifSummary = await inspectExif(file);
  const objectUrl = URL.createObjectURL(file);

  try {
    const img = await loadImageElement(objectUrl);
    const { canvas } = drawStrippedCanvas(img, APP_CONFIG.ocrMaxDimension);
    const strippedImageUrl = canvas.toDataURL('image/png');

    try {
      const ocr = await runOcrAndBlackout(canvas, onProgress);
      return {
        id,
        fileName: file.name,
        fileSize: file.size,
        kind,
        status: 'inspected',
        findings: ocr.findings,
        exifSummary,
        originalImageUrl: objectUrl,
        strippedImageUrl,
        redactedImageUrl: ocr.redactedDataUrl,
        ocrTextPreview: ocr.ocrText,
        redactedBoxesCount: ocr.redactedBoxesCount,
      };
    } catch (ocrErr) {
      return {
        id,
        fileName: file.name,
        fileSize: file.size,
        kind,
        status: 'could_not_inspect',
        errorReason: `Metadata stripped, but OCR could not inspect image text (${
          ocrErr instanceof Error ? ocrErr.message : 'OCR error'
        }).`,
        findings: [],
        exifSummary,
        originalImageUrl: objectUrl,
        strippedImageUrl,
      };
    }
  } catch {
    URL.revokeObjectURL(objectUrl);
    return {
      id,
      fileName: file.name,
      fileSize: file.size,
      kind,
      status: 'could_not_inspect',
      errorReason: 'Could not inspect: image could not be decoded in browser.',
      findings: [],
      exifSummary,
    };
  }
}
