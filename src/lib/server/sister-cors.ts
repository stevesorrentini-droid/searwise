import { SISTER } from '../app-switch';

/**
 * Cross-site access for the other app only (Shakewise asking for this kitchen's count report).
 * The request still needs the person's own sign-in token; this only lets the other app's pages
 * read the answer. Both www. and the bare address are allowed, and localhost for development.
 */
export function sisterOrigins(): string[] {
  const url = new URL(SISTER.url);
  const bare = url.hostname.replace(/^www\./, '');
  const out = [`${url.protocol}//${bare}`, `${url.protocol}//www.${bare}`];
  if (process.env.NODE_ENV !== 'production') out.push('http://localhost:3000', 'http://localhost:3001');
  return out;
}

export function corsHeaders(req: Request): Record<string, string> {
  const origin = req.headers.get('origin');
  if (!origin || !sisterOrigins().includes(origin)) return {};
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'GET, OPTIONS',
    'Access-Control-Allow-Headers': 'Authorization, Content-Type, x-shakewise-venue',
    'Access-Control-Max-Age': '600',
    Vary: 'Origin',
  };
}
