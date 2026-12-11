'use strict';
/* Reusable growth blocks for the public editorial pages: the email signup box and the share bar.
   Plain HTML that works without JavaScript for reading; /assets/growth.js enables the form and the
   copy / native-share buttons. No third-party scripts, pixels or embeds. */
const { esc } = require('./metadata');
const { LISTS, CONSENT_TEXT } = require('../growth');

const COPY = {
  creators: {
    eyebrow: 'Free · printable · 18+',
    title: 'Get the Creator Launch Kit.',
    body: 'A one-page checklist for your first weeks: privacy, workspace, equipment tests, account security, boundaries and a simple money record. Sign up for creator journal emails and open the kit straight away.',
    button: 'Send me the kit'
  },
  industry: {
    eyebrow: 'Industry journal · 18+',
    title: 'New guides for publishers and hiring teams.',
    body: 'Practical guides on adult-industry publishing, affiliate partnerships and hiring, sent when new ones are published.',
    button: 'Subscribe'
  }
};

function subscribeBox(list, sourcePath) {
  if (!Object.hasOwn(LISTS, list)) throw new Error('Unknown list ' + list);
  const c = COPY[list];
  return `<aside class="card subscribe-box" aria-labelledby="subscribe-${list}"><div><span class="eyebrow">${esc(c.eyebrow)}</span><h2 id="subscribe-${list}">${esc(c.title)}</h2><p>${esc(c.body)}</p></div>
<form class="subscribe-form" data-subscribe="${list}" data-source-path="${esc(sourcePath)}" action="/api/subscribe" method="post" novalidate><label>Email<input name="email" type="email" autocomplete="email" maxlength="160" required></label><label class="hp" aria-hidden="true">Leave this empty<input name="website" tabindex="-1" autocomplete="off"></label><label class="check"><input name="consent" type="checkbox" required><span>${esc(CONSENT_TEXT[list])}</span></label><button class="button primary" type="submit" disabled>${esc(c.button)} <span aria-hidden="true">↗</span></button><p class="subscribe-status" role="status" aria-live="polite" tabindex="-1"></p><p class="fine">We store your email, the page you signed up on and the time you agreed, and use them only for these emails. <a href="/#legal-privacy">Privacy</a>.</p><noscript><p class="fine">Enable JavaScript to subscribe. Every guide stays readable without it.</p></noscript></form></aside>`;
}

const SHARE_TARGETS = [
  ['x', 'X', (url, text) => 'https://x.com/intent/post?' + new URLSearchParams({ text, url })],
  ['reddit', 'Reddit', (url, text) => 'https://www.reddit.com/submit?' + new URLSearchParams({ url, title: text })],
  ['telegram', 'Telegram', (url, text) => 'https://t.me/share/url?' + new URLSearchParams({ url, text })]
];
/** Share bar for a canonical URL. Each network gets its own utm_source so shares show up in Admin → Page views. */
function shareBar({ url, title, slug }) {
  const tagged = source => { const u = new URL(url); u.searchParams.set('utm_source', source); u.searchParams.set('utm_medium', 'share'); u.searchParams.set('utm_campaign', 'journal_share'); if (slug) u.searchParams.set('utm_content', slug); return u.href; };
  return `<nav class="share-bar" aria-label="Share this guide"><span class="eyebrow">Share this guide</span><div class="share-links">${SHARE_TARGETS.map(([id, label, make]) => `<a class="share-link" href="${esc(make(tagged(id), title))}" target="_blank" rel="noopener noreferrer" data-share="${id}">${esc(label)}<span class="sr-only"> (opens a new tab)</span></a>`).join('')}<button class="share-link" type="button" data-copy-link="${esc(tagged('copy'))}" hidden>Copy link</button><button class="share-link" type="button" data-native-share="${esc(tagged('native'))}" data-share-title="${esc(title)}" hidden>More…</button></div><p class="share-status fine" role="status" aria-live="polite"></p></nav>`;
}

module.exports = { subscribeBox, shareBar, COPY };
