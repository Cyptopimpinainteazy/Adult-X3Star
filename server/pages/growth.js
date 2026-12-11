'use strict';
/* Lead-magnet and unsubscribe pages. Both are noindex and stay out of the sitemap: the kit is delivered after
   signup (it is not secret, just not a search landing page), and unsubscribe pages carry a personal token. */
const { layout } = require('./editorial');
const { esc } = require('./metadata');
const { getArticle } = require('../content/articles');
const { LISTS } = require('../growth');

const KIT_PATH = '/kit/creator-launch';
const KIT = [
  { heading: 'Privacy before anything is public', guide: 'protect-your-creator-identity', items: [
    'Choose a stage name you have searched for and are comfortable keeping.',
    'Create a separate email address used only for creator work.',
    'Check every camera angle for windows, mail, documents, photos, school or work items and reflections.',
    'Decide which personal details you will never share: legal name, city, workplace, schedule, family.',
    'Turn off location data in photos before you upload them anywhere.'
  ] },
  { heading: 'Accounts you can trust', guide: 'secure-your-creator-accounts', items: [
    'Use a password manager and a unique password for every creator account.',
    'Turn on two-step verification with an authenticator app where it is offered.',
    'Keep creator and personal sign-ins in separate browser profiles.',
    'Write down where your recovery codes are kept, offline.'
  ] },
  { heading: 'A workspace that works with what you own', guide: 'starter-streaming-equipment', items: [
    'Rehearse with the camera, light and microphone you already have before buying anything.',
    'Record a private test at the time of day you plan to stream and review it with sound on.',
    'Check your upload speed at that time, with the rest of the household online.',
    'List the one upgrade that would fix the biggest problem you saw, and its total cost.'
  ] },
  { heading: 'Boundaries written down before your first session', guide: 'first-stream-rehearsal', items: [
    'Write what you will and will not do, in plain words, and keep it beside your screen.',
    'Learn the platform’s block, mute, report and moderation tools before you go live.',
    'Agree with anyone sharing your space how interruptions are handled; keep non-participants out of frame and microphone range.',
    'Plan how you will end a session that stops feeling right. Ending early is always allowed.'
  ] },
  { heading: 'A schedule you can keep', guide: 'test-your-streaming-schedule', items: [
    'Pick one or two session windows you can protect, including setup and wind-down time.',
    'Repeat them for two weeks before you publish a schedule.',
    'Note what interrupted each session and change one thing at a time.'
  ] },
  { heading: 'Money records from day one', guide: 'first-month-creator-budget', items: [
    'Track every cost: equipment, software, fees and your hours.',
    'Record only money actually received, not balances shown on a dashboard.',
    'Set a share of each payout aside for taxes where you live, and keep receipts.',
    'Decide in advance what you will review at the end of the first month.'
  ] },
  { heading: 'Your application, without oversharing', guide: 'creator-application-checklist', items: [
    'Confirm you meet the age and verification requirements before applying anywhere.',
    'Know whether you are applying to x3STAR’s review queue or a partner’s own process.',
    'Never send ID documents, a home address or payment details through a contact form or private message.',
    'Keep a copy of every application and the terms you agreed to.'
  ] }
];

function renderKit({ origin }) {
  const content = `<article class="reading article kit"><header><span class="eyebrow">Creator Launch Kit · 18+</span><h1>Your first-weeks checklist.</h1><p class="lead">Work through it at your own pace. Each section links to the full guide in the creator journal. Print it, or save it as a PDF from your browser.</p><div class="actions kit-actions"><button class="button primary" type="button" data-print hidden>Print or save as PDF</button><a class="text-link" href="/blog/topics/creators">All creator guides ↗</a></div></header>
${KIT.map((section, i) => { const g = getArticle(section.guide); return `<section class="kit-section"><h2><span class="number">${String(i + 1).padStart(2, '0')}</span> ${esc(section.heading)}</h2><ul class="kit-list">${section.items.map(item => `<li><label><input type="checkbox"><span>${esc(item)}</span></label></li>`).join('')}</ul>${g ? `<p class="kit-guide"><a href="/blog/${g.slug}">Read: ${esc(g.title)} ↗</a></p>` : ''}</section>`; }).join('')}
<aside class="card inline-cta"><span class="eyebrow">When you’re ready</span><h2>Choose your next step.</h2><p>Apply for x3STAR review or choose an independent partner’s own application. Neither route promises acceptance, bookings or earnings.</p><div class="actions"><a class="button primary" href="/casting?utm_source=kit&amp;utm_medium=email&amp;utm_campaign=creator_launch_kit#apply">Explore casting ↗</a><a class="text-link" href="/cam-model-guide">Read the getting-started guide ↗</a></div></aside>
<p class="fine">This checklist is general preparation, not legal, tax or financial advice. Check the rules and terms that apply where you live and on the platform you choose.</p></article>`;
  return layout({ title: 'Creator Launch Kit: your first-weeks checklist', description: 'A printable checklist for new adult creators: privacy, account security, workspace tests, boundaries, schedule and money records.', path: KIT_PATH, origin, content, indexable: false, crumbs: [['Creator journal', '/blog/topics/creators'], ['Creator Launch Kit', KIT_PATH]] });
}

function renderUnsubscribe({ origin, row }) {
  const label = row ? LISTS[row.list].label : '';
  const content = row ? `<section class="reading unsubscribe"><span class="eyebrow">Email preferences</span><h1>${row.status === 'unsubscribed' ? 'You’re unsubscribed.' : 'Unsubscribe?'}</h1>${row.status === 'unsubscribed'
    ? `<p class="lead">You will not receive further <b>${esc(label)}</b> emails from x3STAR at ${esc(row.masked)}.</p><p><a href="/blog">Back to the journal ↗</a></p>`
    : `<p class="lead">Stop <b>${esc(label)}</b> emails to ${esc(row.masked)}.</p><form class="unsubscribe-form" data-unsubscribe="${esc(row.token)}" action="/api/unsubscribe" method="post"><button class="button primary" type="submit" disabled>Unsubscribe</button><p class="subscribe-status" role="status" aria-live="polite" tabindex="-1"></p><noscript><p class="fine">Enable JavaScript to confirm, or reply to any x3STAR email asking to be removed.</p></noscript></form>`}</section>`
    : `<section class="reading unsubscribe"><span class="eyebrow">Email preferences</span><h1>Link not recognised.</h1><p class="lead">This unsubscribe link is not valid. It may be incomplete, or a newer signup replaced it. Use the link in your most recent x3STAR email, or reply to that email asking to be removed.</p><p><a href="/blog">Back to the journal ↗</a></p></section>`;
  return layout({ title: 'Email preferences', description: 'Manage x3STAR journal email preferences.', path: '/unsubscribe', origin, content, indexable: false });
}

module.exports = { renderKit, renderUnsubscribe, KIT, KIT_PATH };
