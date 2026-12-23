import { getAnthropic } from '@/lib/server/invoice-ai';
import { errorResponse, getAdminDb, userFromRequest } from '@/lib/server/auth';
import {
  AGENT_NAME,
  cleanHistory,
  cleanPlace,
  DAILY_HELP_LIMIT,
  DEFAULT_HELP_MODEL,
  HELP_LOG_PREFIX,
  HELP_MAX_TOKENS,
  HELP_SYSTEM,
  MAX_QUESTION,
  toModelMessages,
} from '@/lib/help';

export const maxDuration = 30;

/**
 * Expo, the help assistant: answers a question about using Searwise with a small, fast model.
 * Signed in only (each answer costs a little), 30 a day each. It sees the question, the last few
 * messages and which tab is open; never the person's prices, counts or files, and it can't change anything.
 */
export async function POST(req: Request) {
  const ai = getAnthropic();
  const db = getAdminDb();
  if (!ai || !db) return errorResponse(503, `${AGENT_NAME} isn't set up yet. Try the questions above, or use Contact.`);

  const user = await userFromRequest(req, db);
  if (!user) return errorResponse(401, `Sign in to ask ${AGENT_NAME} anything.`);

  let question = '';
  let history: ReturnType<typeof cleanHistory> = [];
  let place: string | null = null;
  try {
    const body = (await req.json()) as { question?: unknown; history?: unknown; place?: unknown };
    question = typeof body.question === 'string' ? body.question.trim() : '';
    history = cleanHistory(body.history);
    place = cleanPlace(body.place);
  } catch {
    question = '';
  }
  if (!question) return errorResponse(400, 'Type a question first.');
  if (question.length > MAX_QUESTION) return errorResponse(413, `Keep it under ${MAX_QUESTION} characters.`);

  const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  const { count } = await db
    .from('food_invoice_scans')
    .select('id', { count: 'exact', head: true })
    .eq('user_id', user.id)
    .like('media_type', `${HELP_LOG_PREFIX}%`)
    .gte('created_at', since);
  if ((count ?? 0) >= DAILY_HELP_LIMIT) {
    return errorResponse(429, `That's ${DAILY_HELP_LIMIT} questions today, ${AGENT_NAME}'s daily limit. The questions above still work, or use Contact.`);
  }

  const messages = toModelMessages(history, place ? `(I'm on the ${place} tab.) ${question}` : question);

  try {
    const reply = await ai.messages.create({
      model: process.env.HELP_AI_MODEL || DEFAULT_HELP_MODEL,
      max_tokens: HELP_MAX_TOKENS,
      system: HELP_SYSTEM,
      messages,
    });
    const answer = reply.content
      .filter((b) => b.type === 'text')
      .map((b) => (b as { text: string }).text)
      .join('\n')
      .trim();
    await db.from('food_invoice_scans').insert({
      user_id: user.id,
      media_type: `${HELP_LOG_PREFIX}question`,
      bytes: question.length,
      line_count: reply.usage?.output_tokens ?? 0,
    });
    if (!answer) return errorResponse(502, `${AGENT_NAME} didn't have an answer for that. Try asking it another way.`);
    return Response.json({ answer });
  } catch (err) {
    console.error('Help answer failed', err);
    const status = (err as { status?: number })?.status;
    if (status === 429 || status === 529 || status === 503) return errorResponse(502, `${AGENT_NAME} is busy. Try again in a minute.`);
    return errorResponse(502, `${AGENT_NAME} couldn't answer just now. Try again in a minute.`);
  }
}
