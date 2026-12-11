/* Email signup, unsubscribe, share buttons and the printable kit on the public editorial pages.
   Same-origin requests only. No analytics SDKs, pixels or third-party scripts. */
(function () {
  'use strict';
  const allowed = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term'];
  const clean = value => typeof value === 'string' ? value.replace(/[\u0000-\u001f\u007f]/g, '').slice(0, 160) : '';
  function campaign() {
    const out = {};
    try { const saved = JSON.parse(sessionStorage.getItem('x3_casting_campaign') || '{}'); for (const k of allowed) if (clean(saved[k])) out[k] = clean(saved[k]); } catch { /* optional */ }
    const params = new URLSearchParams(location.search);
    for (const k of allowed) if (clean(params.get(k))) out[k] = clean(params.get(k));
    return out;
  }
  const say = (node, text, kind) => { node.textContent = ''; node.removeAttribute('data-error'); node.removeAttribute('data-success'); if (kind) node.dataset[kind] = 'true'; if (typeof text === 'string') node.textContent = text; else if (text) node.appendChild(text); };
  async function postJson(path, body) {
    const res = await fetch(path, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    let data = null; try { data = await res.json(); } catch { /* handled below */ }
    if (!res.ok) throw new Error(data && data.error && data.error.message || 'The request was not accepted. Please try again.');
    if (!data || data.ok !== true) throw new Error('The server could not confirm the request. Please try again.');
    return data;
  }
  const link = (href, text) => { const a = document.createElement('a'); a.href = href; a.textContent = text; return a; };

  /* ---- signup ---- */
  document.querySelectorAll('form[data-subscribe]').forEach(form => {
    const status = form.querySelector('.subscribe-status');
    const button = form.querySelector('button[type=submit]');
    const label = button.innerHTML;
    button.disabled = false;
    let pending = false;
    form.addEventListener('submit', async event => {
      event.preventDefault();
      if (pending) return;
      const fields = form.elements, email = fields.email.value.trim();
      if (!email || !fields.email.checkValidity()) { say(status, 'Enter a valid email address.', 'error'); status.focus(); return; }
      if (!fields.consent.checked) { say(status, 'Tick the box to confirm you are 18+ and want these emails.', 'error'); status.focus(); return; }
      pending = true; button.disabled = true; button.textContent = 'Subscribing…';
      try {
        const data = await postJson('/api/subscribe', { list: form.dataset.subscribe, email, consent: true, website: fields.website ? fields.website.value : '', sourcePath: form.dataset.sourcePath || location.pathname, campaign: campaign() });
        const msg = document.createElement('span');
        msg.append(data.kit ? 'You’re on the list. ' : 'You’re subscribed. ');
        if (data.kit) { const kit = link(data.kit, 'Open the Creator Launch Kit ↗'); kit.className = 'button primary small'; msg.append(kit); }
        if (data.unsubscribe) { msg.append(' '); const out = link(data.unsubscribe, 'Changed your mind? Unsubscribe'); out.className = 'fine'; msg.append(out); }
        form.querySelectorAll('input').forEach(i => { i.disabled = true; });
        button.textContent = 'Subscribed';
        say(status, msg, 'success');
      } catch (error) {
        say(status, error instanceof TypeError ? 'Connection interrupted. Please try again.' : error.message, 'error');
        button.disabled = false; button.innerHTML = label; pending = false;
      }
      status.focus();
    });
  });

  /* ---- unsubscribe ---- */
  document.querySelectorAll('form[data-unsubscribe]').forEach(form => {
    const status = form.querySelector('.subscribe-status');
    const button = form.querySelector('button[type=submit]');
    button.disabled = false;
    form.addEventListener('submit', async event => {
      event.preventDefault();
      button.disabled = true; button.textContent = 'Unsubscribing…';
      try {
        await postJson('/api/unsubscribe', { token: form.dataset.unsubscribe });
        button.textContent = 'Unsubscribed';
        say(status, 'Done. You will not receive further emails from this list.', 'success');
      } catch (error) {
        say(status, error instanceof TypeError ? 'Connection interrupted. Please try again.' : error.message, 'error');
        button.disabled = false; button.textContent = 'Unsubscribe';
      }
      status.focus();
    });
  });

  /* ---- share ---- */
  document.querySelectorAll('.share-bar').forEach(bar => {
    const status = bar.querySelector('.share-status');
    const copy = bar.querySelector('[data-copy-link]');
    if (copy && navigator.clipboard && window.isSecureContext) {
      copy.hidden = false;
      copy.addEventListener('click', async () => {
        try { await navigator.clipboard.writeText(copy.dataset.copyLink); say(status, 'Link copied.', 'success'); }
        catch { say(status, 'Could not copy automatically. Copy the address from your browser bar.', 'error'); }
      });
    }
    const native = bar.querySelector('[data-native-share]');
    if (native && typeof navigator.share === 'function') {
      native.hidden = false;
      native.addEventListener('click', () => { navigator.share({ title: native.dataset.shareTitle, url: native.dataset.nativeShare }).catch(() => { /* dismissed */ }); });
    }
  });

  /* ---- printable kit: print button + remembered ticks (this browser only) ---- */
  const print = document.querySelector('[data-print]');
  if (print) { print.hidden = false; print.addEventListener('click', () => window.print()); }
  const boxes = document.querySelectorAll('.kit-list input[type=checkbox]');
  if (boxes.length) {
    // Ticks are keyed by the item's text, so editing or reordering the checklist never ticks the wrong item.
    const KEY = 'x3_kit_creator_launch_v2';
    const keyOf = box => (box.nextElementSibling ? box.nextElementSibling.textContent : '').trim();
    let saved = [];
    try { saved = JSON.parse(localStorage.getItem(KEY) || '[]'); } catch { saved = []; }
    if (!Array.isArray(saved)) saved = [];
    boxes.forEach(box => {
      box.checked = saved.includes(keyOf(box));
      box.addEventListener('change', () => {
        const ticked = []; boxes.forEach(b => { if (b.checked) ticked.push(keyOf(b)); });
        try { localStorage.setItem(KEY, JSON.stringify(ticked)); } catch { /* storage unavailable: ticks last for this visit */ }
      });
    });
  }
})();
