import type { SupabaseClient } from '@supabase/supabase-js';
import type { InvoiceMediaType } from '@/lib/invoice';
import { MAX_UPLOAD_BYTES, ownUploadType, TOO_BIG_UPLOAD, UPLOAD_BUCKET } from '@/lib/uploads';
import { userDb } from './auth';

type Bucket = ReturnType<SupabaseClient['storage']['from']>;

export type TakenUpload = { base64: string; mediaType: InvoiceMediaType; bytes: number };

/**
 * Reads a big file the browser put in Storage (lib/uploads.ts) and deletes it: nothing is kept.
 * Done as the signed-in person, so Storage's own rules allow only their own folder.
 */
export async function takeUpload(req: Request, userId: string, path: unknown): Promise<TakenUpload | { status: number; error: string }> {
  const mediaType = ownUploadType(path, userId);
  if (!mediaType) return { status: 400, error: "That upload didn't come through. Try again." };
  const db = userDb(req);
  if (!db) return { status: 401, error: 'Sign in first, then try again.' };
  const bucket = db.storage.from(UPLOAD_BUCKET);
  const { data, error } = await bucket.download(path as string);
  // Gone either way: read once, then removed (a failed delete is tidied up on a later upload).
  await bucket.remove([path as string]).catch(() => undefined);
  void tidyOld(bucket, userId);
  if (error || !data) return { status: 404, error: "That upload didn't come through. Try again." };
  if (data.size > MAX_UPLOAD_BYTES) return { status: 413, error: TOO_BIG_UPLOAD };
  return { base64: Buffer.from(await data.arrayBuffer()).toString('base64'), mediaType, bytes: data.size };
}

/** Removes this person's uploads left over a day (a tab closed mid-upload, say). Best effort. */
async function tidyOld(bucket: Bucket, userId: string) {
  try {
    const { data } = await bucket.list(userId, { limit: 100 });
    const dayAgo = Date.now() - 24 * 60 * 60 * 1000;
    const old = (data ?? []).filter((f) => f.created_at && Date.parse(f.created_at) < dayAgo).map((f) => `${userId}/${f.name}`);
    if (old.length) await bucket.remove(old);
  } catch {
    // Left for next time.
  }
}
