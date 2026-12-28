import { test, expect } from '@playwright/test';
import { tipLayout } from '../../src/lib/install-tip';

const SAFARI_18 = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
const SAFARI_26 = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1';

test.describe('Where to point for Add to Home Screen', () => {
  test('Safari on iPhone: the bottom bar, or ⋯ in Safari 26', () => {
    expect(tipLayout(SAFARI_18)).toBe('iphone-bottom');
    expect(tipLayout(SAFARI_26)).toBe('iphone-compact');
  });

  test('iPad, including one that says it is a Mac', () => {
    expect(tipLayout(SAFARI_18.replace('iPhone; CPU iPhone OS', 'iPad; CPU OS'))).toBe('ipad');
    expect(tipLayout('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15', 'MacIntel', 5)).toBe('ipad');
  });

  test('Instagram and other browsers on iPhone', () => {
    expect(tipLayout(`${SAFARI_18} Instagram 350.0.0.0`)).toBe('in-app');
    expect(tipLayout(SAFARI_18.replace('Version/18.0', 'CriOS/131.0.0.0'))).toBe('other-browser');
  });

  test('not an iPhone or iPad: nothing to point at', () => {
    expect(tipLayout('Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36')).toBeNull();
    expect(tipLayout('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15', 'MacIntel', 0)).toBeNull();
  });
});
