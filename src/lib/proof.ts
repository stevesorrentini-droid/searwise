/**
 * What the homepage says about who's behind Searwise and who uses it. Every line here must be true
 * and checkable: no rounded-up numbers, no invented people. Searwise has no usage analytics yet, so
 * there's no usage line; add a quote only once its author has agreed, word for word.
 */

/** Venues that said yes to being named as Searwise users. */
export const NAMED_VENUES: string[] = [];

export interface Quote {
  /** The words, as the person wrote or approved them. */
  text: string;
  /** First name, or full name if they're happy with it. */
  name: string;
  /** Role and venue, e.g. "Chef, ...". */
  role: string;
}

/**
 * Customer quotes for the homepage strip. Empty on purpose: the strip stays hidden until real
 * quotes are added here (ask for one line each with a name, role or venue, and a specific result).
 */
export const QUOTES: Quote[] = [];

/** The founder, as named in the Terms and Privacy pages. */
export const FOUNDER = {
  name: 'Steven Sorrentini',
  /** Why Searwise exists. Steven: put this in your own words. */
  why: 'Searwise is the kitchen side of Shakewise, which Steven built to stop costing pours by hand in spreadsheets. Searwise does the same math for plates, recipes and the walk-in.',
  /** A photo in /public (e.g. '/steven.jpg'). Empty: initials are shown until a real photo is added. */
  photo: '',
  /** Public profiles. Only links he has confirmed are added here. */
  links: [] as { label: string; href: string }[],
  email: 'stevesorrentini@gmail.com',
};
