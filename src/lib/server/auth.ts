import { createClient, type SupabaseClient } from '@supabase/supabase-js';

/**
 * Server-only Supabase access, ported from Shakewise. Needs SUPABASE_SECRET_KEY (the project's
 * secret key, sb_secret_...), which must never reach the browser: no NEXT_PUBLIC_ prefix.
 */

let admin: SupabaseClient | null = null;
export function getAdminDb(): SupabaseClient | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SECRET_KEY;
  if (!url || !key) return null;
  admin ??= createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  return admin;
}

/** The signed-in user who sent this request, checked with Supabase. Null if missing or invalid. */
export async function userFromRequest(req: Request, db: SupabaseClient): Promise<{ id: string; email: string | null } | null> {
  const token = req.headers.get('authorization')?.match(/^Bearer (.+)$/i)?.[1];
  if (!token) return null;
  try {
    const { data, error } = await db.auth.getUser(token);
    if (error || !data.user) return null;
    return { id: data.user.id, email: data.user.email ?? null };
  } catch {
    return null;
  }
}

export function errorResponse(status: number, error: string): Response {
  return Response.json({ error }, { status });
}
