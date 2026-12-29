import { describe, expect, it } from 'vitest';
import { isStorefrontPath } from './storefront-theme';

describe('storefront visual scope', () => {
  it.each(['/', '/products', '/products/klow-blend', '/cart', '/checkout'])('light shop look on %s', (path) => {
    expect(isStorefrontPath(path)).toBe(true);
  });
  it.each(['/admin', '/admin/orders', '/vip', '/vip-store', '/login', '/resources', '/compound', '/landingad'])('original look on %s', (path) => {
    expect(isStorefrontPath(path)).toBe(false);
  });
});
