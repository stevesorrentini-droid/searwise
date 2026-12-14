import type { InvoiceMediaType } from './invoice';

/**
 * Big files (an invoice PDF over 4 MB, a scanned bottle list) can't go through the app's own
 * server: Vercel takes about 4.5 MB per request. They go straight from the browser to a private
 * Supabase Storage bucket instead (Shakewise's 022_uploads.sql; the bucket is shared, each person in their own folder), each person into their own folder, and the
 * server reads the file from there, then deletes it.
 */
export const UPLOAD_BUCKET = 'uploads';

/** Biggest file read this way. The AI takes PDFs up to about 32 MB once encoded, so 20 MB leaves room. */
export const MAX_UPLOAD_BYTES = 20 * 1024 * 1024;

const EXT: Record<InvoiceMediaType, string> = {
  'application/pdf': 'pdf',
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};
const TYPE_BY_EXT: Record<string, InvoiceMediaType> = Object.fromEntries(Object.entries(EXT).map(([t, e]) => [e, t as InvoiceMediaType]));

const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';

/** Where one person's upload goes: their own folder, a random name, the file's kind. */
export function uploadPath(userId: string, mediaType: InvoiceMediaType, id: string = crypto.randomUUID()): string {
  return `${userId}/${id}.${EXT[mediaType]}`;
}

/** The file's kind, if `path` is one of this person's uploads (and nothing else), or null. */
export function ownUploadType(path: unknown, userId: string): InvoiceMediaType | null {
  if (typeof path !== 'string') return null;
  const m = path.match(new RegExp(`^(${UUID})/(${UUID})\\.(pdf|jpg|png|webp)$`, 'i'));
  if (!m || m[1].toLowerCase() !== userId.toLowerCase()) return null;
  return TYPE_BY_EXT[m[3].toLowerCase()] ?? null;
}

/** Wording for a file over the limit. */
export const TOO_BIG_UPLOAD = `That file is over ${MAX_UPLOAD_BYTES / 1024 / 1024} MB. Try fewer pages, or a photo of each page.`;
