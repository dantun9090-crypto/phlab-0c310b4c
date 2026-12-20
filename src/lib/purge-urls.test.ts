import { describe, it, expect } from 'vitest';
import { buildPurgeUrlList, chunkUrls, extractSitemapHtmlUrls } from './purge-urls';

const ORIGIN = 'https://phlabs.co.uk';

function sitemap(n: number): string {
  const locs = Array.from({ length: n }, (_, i) => `<url><loc>${ORIGIN}/compare/pair-${i}</loc></url>`);
  return `<urlset>${locs.join('')}<url><loc>${ORIGIN}/sitemap-images.xml</loc></url><url><loc>https://example.com/x</loc></url></urlset>`;
}

describe('post-publish purge list', () => {
  it('keeps every sitemap page, not only the first 30', () => {
    const urls = buildPurgeUrlList(sitemap(112), ORIGIN, [`${ORIGIN}/google-merchant-feed.xml`]);
    for (let i = 0; i < 112; i += 1) expect(urls).toContain(`${ORIGIN}/compare/pair-${i}`);
    expect(urls).toContain(`${ORIGIN}/google-merchant-feed.xml`);
  });

  it('always includes the homepage and catalogue even with an empty sitemap', () => {
    const urls = buildPurgeUrlList('', ORIGIN, []);
    expect(urls).toContain(`${ORIGIN}/`);
    expect(urls).toContain(`${ORIGIN}/products`);
    expect(urls).toContain(`${ORIGIN}/resources`);
  });

  it('never lists other hosts, files or hashed assets', () => {
    const urls = extractSitemapHtmlUrls(sitemap(3));
    expect(urls).toHaveLength(3);
    expect(buildPurgeUrlList(sitemap(3), ORIGIN, []).some((u) => u.includes('/assets/'))).toBe(false);
  });

  it('splits into requests of at most 30 URLs without losing any', () => {
    const urls = buildPurgeUrlList(sitemap(112), ORIGIN, []);
    const batches = chunkUrls(urls);
    expect(batches.every((b) => b.length <= 30)).toBe(true);
    expect(batches.flat()).toEqual(urls);
  });
});
