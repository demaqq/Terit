// Search-engine files for the hosted web app. Only the public sign-in page ("/") is meant to be
// found; the app's screens open after sign-in and everything else is noindex or disallowed.

/** The site's public https address without a trailing slash, or '' when unset or not https. */
export function siteUrlFrom(value: string | undefined): string {
  const raw = (value || '').trim();
  if (!raw) return '';
  try {
    const url = new URL(raw);
    if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) return '';
    return url.origin + url.pathname.replace(/\/+$/, '');
  } catch {
    return '';
  }
}

const escapeAttr = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export function robotsTxt(siteUrl: string): string {
  const lines = ['User-agent: *', 'Allow: /', 'Disallow: /api/', 'Disallow: /native-sign-in.html'];
  if (siteUrl) lines.push('', `Sitemap: ${siteUrl}/sitemap.xml`);
  return lines.join('\n') + '\n';
}

export function sitemapXml(siteUrl: string): string {
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    `  <url><loc>${escapeAttr(siteUrl)}/</loc></url>`,
    '</urlset>',
    '',
  ].join('\n');
}

/**
 * Adds the absolute links that need the site's address (canonical, og:url, absolute og:image)
 * to the built index.html. Without an address the page is returned unchanged.
 */
export function addSiteUrlTags(html: string, siteUrl: string): string {
  if (!siteUrl || !html.includes('</head>')) return html;
  const base = escapeAttr(siteUrl);
  const withImage = html.replace(
    /(<meta (?:property|name)="(?:og:image|twitter:image)" content=")\/(?!\/)/g,
    `$1${base}/`
  );
  const tags = `  <link rel="canonical" href="${base}/" />\n    <meta property="og:url" content="${base}/" />\n  `;
  return withImage.replace(/\s*<\/head>/, (m) => `\n  ${tags}</head>`);
}
