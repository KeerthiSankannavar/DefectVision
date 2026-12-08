import { createClient, type SupabaseClient } from "@supabase/supabase-js";

/**
 * Reusable Supabase client — SINGLE authentication provider for the app.
 * Keeps your EXISTING Supabase URL + anon/publishable key (no new project,
 * nothing overwritten). Reads from env (see .env.example); never hardcodes
 * secrets; NEVER uses the `service_role` key in frontend code.
 */
const rawUrl = import.meta.env.VITE_SUPABASE_URL?.trim();
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY?.trim();

/** Accept a full https://<ref>.supabase.co URL or a bare project ref; reject placeholders. */
function isPlaceholder(value: string | undefined): boolean {
  if (!value) return true;
  return /YOUR_|your-|your_|placeholder/i.test(value);
}

function normalizeSupabaseUrl(value: string | undefined): string | undefined {
  if (!value || isPlaceholder(value)) return undefined;
  let v = value.trim().replace(/^["']|["']$/g, "").replace(/\/+$/, "");
  if (!v) return undefined;
  if (!/^https?:\/\//i.test(v)) v = `https://${v}.supabase.co`;
  try {
    const parsed = new URL(v);
    return parsed.protocol === "https:" || parsed.protocol === "http:" ? v : undefined;
  } catch {
    return undefined;
  }
}

const url = normalizeSupabaseUrl(rawUrl);
const validAnonKey = anonKey && !isPlaceholder(anonKey) ? anonKey.replace(/^["']|["']$/g, "") : undefined;

export const isSupabaseConfigured = Boolean(url && validAnonKey);

export const supabase: SupabaseClient | null = isSupabaseConfigured
  ? createClient(url as string, validAnonKey as string, {
      auth: {
        persistSession: true,      // keep session across refresh
        autoRefreshToken: true,    // refresh tokens automatically
        detectSessionInUrl: true,  // pick up email-confirm / reset links
        storage: typeof window !== "undefined" ? window.localStorage : undefined,
      },
    })
  : null;
