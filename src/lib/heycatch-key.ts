/**
 * HeyCatch (where visitors come from and what they do) is on only when Searwise has its own project
 * key: NEXT_PUBLIC_HEYCATCH_KEY in Vercel. It's a publishable key, like Shakewise's, but Searwise's
 * own so the two apps' numbers stay apart. Without it nothing loads and the privacy page leaves
 * HeyCatch out.
 */
export const HEYCATCH_KEY = (process.env.NEXT_PUBLIC_HEYCATCH_KEY ?? '').trim();
export const HEYCATCH_ON = HEYCATCH_KEY.startsWith('hck_pk_');
