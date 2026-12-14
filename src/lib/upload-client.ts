import type { InvoiceMediaType } from './invoice';
import { getSupabase } from './supabase';
import { UPLOAD_BUCKET, uploadPath } from './uploads';

/**
 * Puts a big file (over 4 MB) in the signed-in person's own Storage folder and returns where, for
 * the server to read and delete (lib/uploads.ts). Throws a message fit to show.
 */
export async function uploadBigFile(blob: Blob, userId: string): Promise<string> {
  const db = getSupabase();
  if (!db) throw new Error('Accounts are not available right now.');
  const mediaType = (blob.type || 'application/pdf') as InvoiceMediaType;
  const path = uploadPath(userId, mediaType);
  try {
    const { error } = await db.storage.from(UPLOAD_BUCKET).upload(path, blob, { contentType: mediaType, upsert: false });
    if (error) throw error;
  } catch {
    throw new Error("Couldn't upload that file. Check your connection and try again.");
  }
  return path;
}
