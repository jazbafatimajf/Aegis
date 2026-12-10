export function isSupabaseConfigured(): boolean {
  const forceDemo = import.meta.env.VITE_FORCE_DEMO_MODE === 'true';
  if (forceDemo) return false;
  const url = import.meta.env.VITE_SUPABASE_URL;
  const key = import.meta.env.VITE_SUPABASE_ANON_KEY;
  return Boolean(
    typeof url === 'string' &&
      url.trim().startsWith('https://') &&
      typeof key === 'string' &&
      key.trim().length > 20,
  );
}

/**
 * Generates an in-memory PNG File that looks like a developer terminal / config screenshot
 * with obviously FAKE credentials so one-tap "Try a fake screenshot" works offline.
 */
export async function generateFakeScreenshotFile(): Promise<File> {
  const canvas = document.createElement('canvas');
  canvas.width = 960;
  canvas.height = 460;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas 2D context unavailable');
  }

  ctx.fillStyle = '#0f172a';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.fillStyle = '#1e293b';
  ctx.fillRect(0, 0, canvas.width, 44);

  ctx.fillStyle = '#e2e8f0';
  ctx.font = 'bold 18px monospace';
  ctx.fillText('FAKE STAGING CONFIG SCREENSHOT (DEMO ONLY)', 28, 28);

  const lines = [
    'USER_EMAIL = alex.demo.fake@example.test',
    'PK_CNIC = 42101-0000000-1',
    'API_KEY = sk-proj-FAKE00000000000000000000000000',
    'TEST_CARD = 4111 1111 1111 1111',
    'PHONE = +92 300 0001234',
    'DB_URL = postgres://demo:FAKE_PASS@198.51.100.12:5432/app',
  ];

  ctx.font = 'bold 24px monospace';
  ctx.fillStyle = '#f8fafc';
  let y = 104;
  for (const line of lines) {
    ctx.fillText(line, 36, y);
    y += 54;
  }

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((b) => {
      if (b) resolve(b);
      else reject(new Error('Failed to encode fake screenshot PNG'));
    }, 'image/png');
  });

  return new File([blob], 'fake-secrets-screenshot.png', { type: 'image/png' });
}
