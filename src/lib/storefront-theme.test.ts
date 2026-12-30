import { describe, expect, it } from 'vitest';
import { isStorefrontPath } from './storefront-theme';

describe('storefront visual scope', () => {
  it.each(['/', '/products', '/products/klow-blend', '/cart', '/checkout', '/login', '/account', '/resources', '/resources/peptide-storage-guide', '/contact', '/about', '/privacy-policy', '/products/category/blends', '/compare/bpc-157-vs-tb-500', '/verify', '/compound', '/landingad'])('customer palette on %s', (path) => {
    expect(isStorefrontPath(path)).toBe(true);
  });
  it.each(['/admin', '/admin/orders', '/admin.audit-report', '/admin/purge', '/vip', '/vip-store', '/vip/orders', '/api/public/web-vitals', '/_serverFn/session', '/assets/shop.css', '/.lovable.oauth.consent', '/sentry-test'])('original look on %s', (path) => {
    expect(isStorefrontPath(path)).toBe(false);
  });
});
