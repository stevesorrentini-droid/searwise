/**
 * Mic check for Mise (?micdebug=1): logs each step a phone's speech-to-text goes through, so a
 * mic that "does nothing" on a real phone can be read in the server logs. Test links only; nothing is stored.
 */
export async function POST(req: Request) {
  if (process.env.VERCEL_ENV === 'production') return new Response(null, { status: 404 });
  try {
    const body = (await req.json()) as { line?: unknown; ua?: unknown };
    const line = typeof body.line === 'string' ? body.line.slice(0, 300) : '';
    const ua = typeof body.ua === 'string' ? body.ua.slice(0, 200) : '';
    if (line) console.log(`[mise-mic] ${line} | ${ua}`);
  } catch {
    // Ignore bad requests.
  }
  return new Response(null, { status: 204 });
}
