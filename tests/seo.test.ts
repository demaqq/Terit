import test from 'node:test';
import assert from 'node:assert/strict';
import { addSiteUrlTags, robotsTxt, siteUrlFrom, sitemapXml } from '../server/seo';

test('only a plain https address is used as the site address', () => {
  assert.equal(siteUrlFrom('https://terit.example/'), 'https://terit.example');
  assert.equal(siteUrlFrom(' https://terit.example/app/ '), 'https://terit.example/app');
  for (const bad of ['', undefined, 'MY_APP_URL', 'http://terit.example', 'javascript:alert(1)', 'https://u:p@terit.example', 'https://terit.example/?q=1']) {
    assert.equal(siteUrlFrom(bad), '', String(bad));
  }
});

test('robots.txt keeps the API and the Windows sign-in page out; sitemap only with an address', () => {
  const plain = robotsTxt('');
  assert.match(plain, /Disallow: \/api\//);
  assert.match(plain, /Disallow: \/native-sign-in\.html/);
  assert.doesNotMatch(plain, /Sitemap/);
  assert.match(robotsTxt('https://terit.example'), /Sitemap: https:\/\/terit\.example\/sitemap\.xml/);
  assert.match(sitemapXml('https://terit.example'), /<loc>https:\/\/terit\.example\/<\/loc>/);
});

test('canonical, og:url and absolute share images are added only when the address is known', () => {
  const html = '<head><meta property="og:image" content="/icons/icon-512.png" /><meta name="twitter:image" content="/icons/icon-512.png" /></head>';
  assert.equal(addSiteUrlTags(html, ''), html);
  const out = addSiteUrlTags(html, 'https://terit.example');
  assert.match(out, /<link rel="canonical" href="https:\/\/terit\.example\/" \/>/);
  assert.match(out, /<meta property="og:url" content="https:\/\/terit\.example\/" \/>/);
  assert.match(out, /property="og:image" content="https:\/\/terit\.example\/icons\/icon-512\.png"/);
  assert.match(out, /name="twitter:image" content="https:\/\/terit\.example\/icons\/icon-512\.png"/);
});
