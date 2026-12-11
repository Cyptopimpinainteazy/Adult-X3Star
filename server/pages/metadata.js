'use strict';

const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const json = value => JSON.stringify(value).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');

/* One branded, non-explicit 1200×630 card for every public page: link previews on X, Reddit, Telegram and
   Discord show it instead of a bare link, without pulling an explicit thumbnail onto informational pages. */
const SOCIAL_CARD = { path: '/assets/og/x3star-card.png', width: 1200, height: 630, alt: 'x3STAR: creator casting, industry journal and live rooms. Adults 18+.' };

function socialMetadata({ title, description, url, article = null }) {
  const image = new URL(url).origin + SOCIAL_CARD.path;
  return `<meta property="og:type" content="${article ? 'article' : 'website'}"><meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(description)}"><meta property="og:url" content="${esc(url)}"><meta property="og:site_name" content="x3STAR"><meta property="og:image" content="${esc(image)}"><meta property="og:image:width" content="${SOCIAL_CARD.width}"><meta property="og:image:height" content="${SOCIAL_CARD.height}"><meta property="og:image:alt" content="${esc(SOCIAL_CARD.alt)}"><meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="${esc(title)}"><meta name="twitter:description" content="${esc(description)}"><meta name="twitter:image" content="${esc(image)}"><meta name="twitter:image:alt" content="${esc(SOCIAL_CARD.alt)}">${article ? `${article.published ? `<meta property="article:published_time" content="${esc(article.published)}">` : ''}${article.updated ? `<meta property="article:modified_time" content="${esc(article.updated)}">` : ''}${article.category ? `<meta property="article:section" content="${esc(article.category)}">` : ''}` : ''}`;
}

function homeMetadata(origin) {
  const title = 'Live cams and creator communities | x3STAR';
  const description = 'Explore x3STAR live rooms, creator profiles and community features. Find creator applications, industry guides and professional opportunities. Adults 18+.';
  return `<link rel="canonical" href="${esc(origin + '/')}">${socialMetadata({ title, description, url: origin + '/' })}<script type="application/ld+json">${json({ '@context': 'https://schema.org', '@type': 'WebSite', name: 'x3STAR', url: origin + '/' })}</script>`;
}

module.exports = { esc, json, socialMetadata, homeMetadata, SOCIAL_CARD };
