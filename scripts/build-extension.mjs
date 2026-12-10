import { build } from 'vite';
import { copyFileSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { deflateSync } from 'node:zlib';

const root = process.cwd();
const outDir = resolve(root, 'extension/dist');

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) {
      c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0);
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makeChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

/**
 * Generates a crisp solid-shield PNG icon of size `px` with zero external deps.
 */
function generateSolidPng(px) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(px, 0);
  ihdr.writeUInt32BE(px, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const rawRows = Buffer.alloc(px * (1 + px * 4));
  const cx = px / 2;
  const cy = px / 2;
  for (let y = 0; y < px; y++) {
    const rowStart = y * (1 + px * 4);
    rawRows[rowStart] = 0;
    for (let x = 0; x < px; x++) {
      const p = rowStart + 1 + x * 4;
      const dx = Math.abs(x - cx) / (px * 0.42);
      const dy = (y - cy) / (px * 0.44);
      const insideShield = dx <= 1 && dy >= -0.9 && dy <= 1.0 - dx * 0.45;
      if (insideShield) {
        rawRows[p] = 16; // emerald-500
        rawRows[p + 1] = 185;
        rawRows[p + 2] = 129;
        rawRows[p + 3] = 255;
      } else {
        rawRows[p] = 15; // slate-900
        rawRows[p + 1] = 23;
        rawRows[p + 2] = 42;
        rawRows[p + 3] = 255;
      }
    }
  }

  const idat = deflateSync(rawRows);
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    makeChunk('IHDR', ihdr),
    makeChunk('IDAT', idat),
    makeChunk('IEND', Buffer.alloc(0)),
  ]);
}

async function bundleEntry(name, entryPath, format = 'iife', emptyOutDir = false) {
  await build({
    configFile: false,
    build: {
      outDir,
      emptyOutDir,
      sourcemap: false,
      minify: true,
      lib: {
        entry: resolve(root, entryPath),
        name,
        formats: [format],
        fileName: () => `${name}.js`,
      },
      rollupOptions: {
        output: {
          inlineDynamicImports: true,
        },
      },
    },
    define: {
      'process.env.NODE_ENV': '"production"',
    },
  });
}

async function run() {
  rmSync(outDir, { recursive: true, force: true });
  mkdirSync(outDir, { recursive: true });
  mkdirSync(resolve(outDir, 'icons'), { recursive: true });

  await bundleEntry('content', 'extension/src/content.ts', 'iife', false);
  await bundleEntry('background', 'extension/src/background.ts', 'es', false);
  await bundleEntry('popup', 'extension/src/popup.ts', 'es', false);
  await bundleEntry('options', 'extension/src/options.ts', 'es', false);

  copyFileSync(resolve(root, 'extension/manifest.json'), resolve(outDir, 'manifest.json'));
  copyFileSync(resolve(root, 'extension/popup.html'), resolve(outDir, 'popup.html'));
  copyFileSync(resolve(root, 'extension/options.html'), resolve(outDir, 'options.html'));

  for (const size of [16, 48, 128]) {
    writeFileSync(resolve(outDir, `icons/icon${size}.png`), generateSolidPng(size));
  }

  console.log('Extension bundled cleanly to extension/dist/');
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
