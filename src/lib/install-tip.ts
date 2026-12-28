/**
 * Where to point on an iPhone or iPad when someone wants the app on their home screen.
 * Apple lets no website add itself, so the best a page can do is point at the button Safari uses.
 */
export type TipLayout =
  /** Safari 18 and older on iPhone: Share sits in the bottom bar, in the middle. */
  | 'iphone-bottom'
  /** Safari 26 on iPhone: the compact bar, Share is behind ⋯ at the bottom right. */
  | 'iphone-compact'
  /** iPad: Share is at the top right. */
  | 'ipad'
  /** Instagram, Facebook and other in-app browsers: they can't add to the home screen. */
  | 'in-app'
  /** Chrome, Firefox or Edge on iPhone: Share is somewhere else in each. */
  | 'other-browser';

const IN_APP = /Instagram|FBAN|FBAV|FB_IAB|Line\/|TikTok|musical_ly|Snapchat|LinkedInApp|GSA\//;
const OTHER_BROWSER = /CriOS|FxiOS|EdgiOS|OPiOS|DuckDuckGo|YaBrowser/;

/** Null when it isn't an iPhone or iPad (Chrome and Edge get their own install prompt). */
export function tipLayout(ua: string, platform = '', touchPoints = 0): TipLayout | null {
  const ipad = /iPad/.test(ua) || (platform === 'MacIntel' && touchPoints > 1);
  const iphone = /iPhone|iPod/.test(ua);
  if (!ipad && !iphone) return null;
  if (IN_APP.test(ua)) return 'in-app';
  if (OTHER_BROWSER.test(ua)) return 'other-browser';
  if (ipad) return 'ipad';
  // Safari 26 reports iOS 18.6 in its user agent, so go by Safari's own version.
  const safari = Number(/Version\/(\d+)/.exec(ua)?.[1] ?? 0);
  return safari >= 26 ? 'iphone-compact' : 'iphone-bottom';
}
