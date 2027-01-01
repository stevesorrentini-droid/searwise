import { FOUNDER } from '@/lib/proof';

/**
 * Who writes Searwise's pages, everywhere it's shown: the byline, the author page and the schema.org
 * Person. The same person wrote Shakewise's articles, so the Person points to that author page too.
 * Only what Steven has said about himself goes here.
 */
export const AUTHOR = {
  name: FOUNDER.name,
  path: '/author/steven-sorrentini',
  role: 'Founder of Searwise and Shakewise',
};
export const AUTHOR_URL = `https://www.searwise.app${AUTHOR.path}`;
export const AUTHOR_ID = `${AUTHOR_URL}#person`;
export const SHAKEWISE_AUTHOR_URL = 'https://www.shakewise.app/author/steven-sorrentini';

/** How Searwise's written pages are made, said plainly on each one and on the author page. */
export const EDITORIAL_NOTE =
  'Searwise pages are drafted with AI help. Steven Sorrentini, the founder, publishes each one and answers for what it says.';

export function authorPerson() {
  return {
    '@type': 'Person',
    '@id': AUTHOR_ID,
    name: AUTHOR.name,
    url: AUTHOR_URL,
    jobTitle: AUTHOR.role,
    sameAs: [SHAKEWISE_AUTHOR_URL, ...FOUNDER.links.map((l) => l.href)],
  };
}
