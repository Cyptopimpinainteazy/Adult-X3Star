'use strict';
/**
 * Prompt screening for text-prompt forms. Synthetic forms must not describe a real,
 * identifiable person (no celebrity / third-party likeness path exists) and must not
 * describe minors in any way.
 *
 * The regexes are a floor, not the control. TODO(prod): NER-based real-person detection
 * (named-entity + public-figure index) and a text classifier for age-coded content;
 * plus image-side checks (age estimation + public-figure face index) on every preview.
 */

const MINOR_CODED = /\b(child|children|kid|kids|minor|underage|under[- ]?age|teen|teenager|preteen|pre-teen|loli|lolita|shota|schoolgirl|schoolboy|young[- ]?girl|young[- ]?boy|1[0-7][- ]?(yo|y\/o|years?[- ]?old))\b/i;
const REAL_PERSON = /\b(celebrity|celeb|famous|look[- ]?alike|deep[- ]?fake|in the likeness of|that looks like)\b/i;

function screenPrompt(text) {
  if (!text) return { ok: true };
  if (MINOR_CODED.test(text)) return { ok: false, code: 'prompt_minor', message: 'Prompt rejected: minor-coded content is never allowed' };
  if (REAL_PERSON.test(text)) return { ok: false, code: 'prompt_real_person', message: 'Prompt rejected: real-person likeness only via your own verified likeness consent' };
  return { ok: true };
}

module.exports = { screenPrompt };
