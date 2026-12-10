import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { isSupabaseConfigured } from './demoState';

let cachedClient: SupabaseClient | null = null;
let authPromise: Promise<string | null> | null = null;

export function getSupabaseClient(): SupabaseClient | null {
  if (!isSupabaseConfigured()) return null;
  if (cachedClient) return cachedClient;

  const url = import.meta.env.VITE_SUPABASE_URL as string;
  const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string;
  cachedClient = createClient(url, anonKey, {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
    },
  });
  return cachedClient;
}

/**
 * Ensures an anonymous Supabase session exists when live mode is active.
 * Returns the user id or null in Demo Mode / if anonymous auth fails.
 */
export async function ensureAnonymousSession(): Promise<string | null> {
  const client = getSupabaseClient();
  if (!client) return null;

  if (!authPromise) {
    authPromise = (async () => {
      const { data: sessionData } = await client.auth.getSession();
      if (sessionData.session?.user?.id) {
        return sessionData.session.user.id;
      }
      const { data, error } = await client.auth.signInAnonymously();
      if (error) {
        console.warn('Anonymous sign-in unavailable:', error.message);
        return null;
      }
      return data.user?.id ?? null;
    })();
  }
  return authPromise;
}

export function resetSupabaseAuthPromiseForTests(): void {
  authPromise = null;
  cachedClient = null;
}
