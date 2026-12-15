'use strict';
/* Data access for Prompt Forge. Row <-> API object mapping lives here. */
const crypto = require('node:crypto');
const { j, pj } = require('./db');

const newId = (prefix) => `${prefix}_${crypto.randomUUID()}`;

function profileOut(r) {
  return r && { wallet: r.wallet, identityVerificationId: r.identity_verification_id, ageVerified: !!r.age_verified, ageVerifiedAt: r.age_verified_at, adultOptInAt: r.adult_opt_in_at, optInTermsVersion: r.opt_in_terms_version };
}
function consentOut(r, kind) {
  if (!r) return null;
  const base = { id: r.id, kind, wallet: r.wallet, identityVerificationId: r.identity_verification_id, ageVerified: !!r.age_verified, livenessMethod: r.liveness_method, livenessCaptureHash: r.liveness_capture_hash, matchScore: r.match_score, matchModel: r.match_model, consentTextVersion: r.consent_text_version, consentedAt: r.consented_at, revokedAt: r.revoked_at, revokeReason: r.revoke_reason, status: r.status };
  return kind === 'likeness'
    ? { ...base, referenceSetHash: r.reference_set_hash, referencePhotoHashes: pj(r.reference_photo_hashes, []) }
    : { ...base, livenessPhrase: r.liveness_phrase, referenceClipHash: r.reference_clip_hash };
}
function formOut(f, v) {
  if (!f || !v) return null;
  return {
    id: f.id, ownerWallet: f.owner_wallet, version: v.version, currentVersion: f.current_version, name: v.name, kind: f.kind, source: v.source,
    prompt: v.prompt, negativePrompt: v.negative_prompt, morph: pj(v.morph, {}), pipeline: pj(v.pipeline, {}),
    likenessConsentId: f.likeness_consent_id, voiceConsentId: f.voice_consent_id, voiceProfileId: v.voice_profile_id,
    referenceSetHash: v.reference_set_hash, status: f.status,
    pinned: v.metadata_hash ? { metadataHash: v.metadata_hash, ipfsCid: v.ipfs_cid, arweaveTx: v.arweave_tx } : null,
    createdAt: f.created_at, updatedAt: v.created_at
  };
}

function createRepo(h) {
  const { get, all, run, tx } = h;
  const now = () => Date.now();

  const repo = {
    newId,
    /* profiles */
    getProfile: (wallet) => profileOut(get('SELECT * FROM creator_profiles WHERE wallet = ?', wallet)),
    ensureProfile(wallet) {
      run('INSERT OR IGNORE INTO creator_profiles (wallet, created_at) VALUES (?,?)', wallet, now());
      return repo.getProfile(wallet);
    },
    setAgeVerified(wallet, verificationId, over18) {
      repo.ensureProfile(wallet);
      run('UPDATE creator_profiles SET identity_verification_id = ?, age_verified = ?, age_verified_at = ? WHERE wallet = ?', verificationId, over18 ? 1 : 0, over18 ? now() : null, wallet);
      return repo.getProfile(wallet);
    },
    setOptIn(wallet, termsVersion, on) {
      run('UPDATE creator_profiles SET adult_opt_in_at = ?, opt_in_terms_version = ? WHERE wallet = ?', on ? now() : null, on ? termsVersion : null, wallet);
      return repo.getProfile(wallet);
    },

    /* consents */
    insertLikenessConsent(c) {
      const id = newId('lc');
      run(`INSERT INTO likeness_consents (id, wallet, identity_verification_id, age_verified, liveness_capture_hash, reference_set_hash, reference_photo_hashes, match_score, match_model, consent_text_version, consented_at)
           VALUES (?,?,?,?,?,?,?,?,?,?,?)`, id, c.wallet, c.identityVerificationId, 1, c.livenessCaptureHash, c.referenceSetHash, j(c.referencePhotoHashes), c.matchScore, c.matchModel, c.consentTextVersion, now());
      return repo.getConsent(id);
    },
    insertVoiceConsent(c) {
      const id = newId('vc');
      run(`INSERT INTO voice_consents (id, wallet, identity_verification_id, age_verified, liveness_phrase, liveness_capture_hash, reference_clip_hash, reference_clip_key, match_score, match_model, consent_text_version, consented_at)
           VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`, id, c.wallet, c.identityVerificationId, 1, c.livenessPhrase, c.livenessCaptureHash, c.referenceClipHash, c.referenceClipKey || null, c.matchScore, c.matchModel, c.consentTextVersion, now());
      return repo.getConsent(id);
    },
    getConsent(id) {
      if (typeof id !== 'string') return null;
      if (id.startsWith('lc_')) return consentOut(get('SELECT * FROM likeness_consents WHERE id = ?', id), 'likeness');
      if (id.startsWith('vc_')) return consentOut(get('SELECT * FROM voice_consents WHERE id = ?', id), 'voice');
      return null;
    },
    revokeConsent(id, reason) {
      const table = id.startsWith('lc_') ? 'likeness_consents' : 'voice_consents';
      run(`UPDATE ${table} SET status = 'revoked', revoked_at = ?, revoke_reason = ? WHERE id = ? AND status = 'active'`, now(), reason || null, id);
      return repo.getConsent(id);
    },
    putChallenge(wallet, phrase, ttlMs) {
      run('INSERT INTO liveness_challenges (wallet, phrase, expires_at) VALUES (?,?,?) ON CONFLICT(wallet) DO UPDATE SET phrase = excluded.phrase, expires_at = excluded.expires_at', wallet, phrase, now() + ttlMs);
    },
    takeChallenge(wallet) {
      const r = get('SELECT * FROM liveness_challenges WHERE wallet = ?', wallet);
      run('DELETE FROM liveness_challenges WHERE wallet = ?', wallet);
      return r && r.expires_at > now() ? r.phrase : null;
    },

    /* forms */
    createForm(f, v) {
      const id = newId('ff'); const t = now();
      tx(() => {
        run('INSERT INTO forms (id, owner_wallet, current_version, kind, likeness_consent_id, voice_consent_id, status, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?)',
          id, f.ownerWallet, 1, f.kind, f.likenessConsentId || null, f.voiceConsentId || null, 'draft', t, t);
        repo._insertVersion(id, 1, v, t);
      });
      return repo.getForm(id);
    },
    _insertVersion(formId, version, v, t) {
      run(`INSERT INTO form_versions (form_id, version, name, source, prompt, negative_prompt, morph, pipeline, voice_profile_id, reference_set_hash, identity_embedding_key, reference_media, created_at)
           VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`, formId, version, v.name, v.source, v.prompt || null, v.negativePrompt || null, j(v.morph || {}), j(v.pipeline || {}), v.voiceProfileId || null, v.referenceSetHash || null, v.identityEmbeddingKey || null, j(v.referenceMedia || []), t);
    },
    addVersion(formId, patch) {
      const f = get('SELECT * FROM forms WHERE id = ?', formId); if (!f) return null;
      const prev = repo.getForm(formId);
      const media = repo.formMedia(formId);
      const next = { name: prev.name, source: prev.source, prompt: prev.prompt, negativePrompt: prev.negativePrompt, morph: prev.morph, pipeline: prev.pipeline, voiceProfileId: prev.voiceProfileId, referenceSetHash: prev.referenceSetHash, referenceMedia: media, ...patch };
      const t = now(); const version = f.current_version + 1;
      tx(() => {
        repo._insertVersion(formId, version, next, t);
        run('UPDATE forms SET current_version = ?, updated_at = ?, voice_consent_id = COALESCE(?, voice_consent_id) WHERE id = ?', version, t, patch.voiceConsentId || null, formId);
      });
      return repo.getForm(formId);
    },
    getForm(formId, version) {
      const f = get('SELECT * FROM forms WHERE id = ?', formId); if (!f) return null;
      const v = get('SELECT * FROM form_versions WHERE form_id = ? AND version = ?', formId, version || f.current_version);
      return formOut(f, v);
    },
    /* Private-store media pointers for miners. Never part of the API form object. */
    formMedia(formId, version) {
      const f = get('SELECT current_version FROM forms WHERE id = ?', formId); if (!f) return [];
      const v = get('SELECT reference_media FROM form_versions WHERE form_id = ? AND version = ?', formId, version || f.current_version);
      return pj(v && v.reference_media, []).map(m => ({ ...m, name: m.name.includes('/') ? m.name : `${formId}/${m.name}` }));
    },
    voiceClipMedia(consentId) {
      const r = get('SELECT reference_clip_key, reference_clip_hash FROM voice_consents WHERE id = ?', consentId);
      return r && r.reference_clip_key ? [{ name: 'voice_reference', key: r.reference_clip_key, sha256: r.reference_clip_hash }] : [];
    },
    listForms: (wallet) => all('SELECT id FROM forms WHERE owner_wallet = ? ORDER BY updated_at DESC', wallet).map(r => repo.getForm(r.id)),
    listVersions: (formId) => all('SELECT version, name, metadata_hash, ipfs_cid, arweave_tx, created_at FROM form_versions WHERE form_id = ? ORDER BY version', formId)
      .map(r => ({ version: r.version, name: r.name, metadataHash: r.metadata_hash, ipfsCid: r.ipfs_cid, arweaveTx: r.arweave_tx, createdAt: r.created_at })),
    setFormStatus: (formId, status) => run('UPDATE forms SET status = ?, updated_at = ? WHERE id = ?', status, now(), formId),
    formIdsByConsent: (cid) => all('SELECT id FROM forms WHERE likeness_consent_id = ? OR voice_consent_id = ?', cid, cid).map(r => r.id),
    setPinned: (formId, version, p) => run('UPDATE form_versions SET metadata_hash = ?, ipfs_cid = ?, arweave_tx = ? WHERE form_id = ? AND version = ?', p.metadataHash, p.ipfsCid || null, p.arweaveTx || null, formId, version),

    /* morph sessions */
    createSession(s) {
      const id = newId('ms');
      run('INSERT INTO morph_sessions (id, owner_wallet, form_id, form_version, job_id, status, created_at) VALUES (?,?,?,?,?,?,?)', id, s.ownerWallet, s.formId, s.formVersion, s.jobId || null, 'live', now());
      return repo.getSession(id);
    },
    getSession(id) {
      const r = get('SELECT * FROM morph_sessions WHERE id = ?', id);
      return r && { id: r.id, ownerWallet: r.owner_wallet, formId: r.form_id, formVersion: r.form_version, jobId: r.job_id, status: r.status, createdAt: r.created_at };
    },
    setSessionJob: (id, jobId) => run('UPDATE morph_sessions SET job_id = ? WHERE id = ?', jobId, id),
    switchSessionForm: (id, formId, version) => run('UPDATE morph_sessions SET form_id = ?, form_version = ? WHERE id = ?', formId, version, id),
    killSessionsForForms(formIds) {
      const killed = [];
      for (const fid of formIds) {
        for (const r of all("SELECT id FROM morph_sessions WHERE form_id = ? AND status = 'live'", fid)) { killed.push(r.id); }
        run("UPDATE morph_sessions SET status = 'killed' WHERE form_id = ? AND status = 'live'", fid);
      }
      return killed;
    },

    /* takedowns */
    addTakedown(t) {
      const id = newId('td');
      run('INSERT INTO takedowns (id, form_id, consent_id, reason, contact, action, created_at) VALUES (?,?,?,?,?,?,?)', id, t.formId || null, t.consentId || null, t.reason, t.contact || null, t.action, now());
      return { id, ...t };
    },

    /* miner nodes */
    getNode(id) {
      const r = get('SELECT * FROM miner_nodes WHERE id = ?', id);
      return r && { id: r.id, publicKey: r.public_key, label: r.label, capabilities: pj(r.capabilities, {}), queues: pj(r.queues, []), adultOptInAt: r.adult_opt_in_at, adultTermsVersion: r.adult_terms_version, status: r.status, registeredAt: r.registered_at, lastSeen: r.last_seen };
    },
    registerNode(id, publicKey, label) {
      run('INSERT OR IGNORE INTO miner_nodes (id, public_key, label, registered_at) VALUES (?,?,?,?)', id, publicKey, label || null, now());
      return repo.getNode(id);
    },
    touchNode: (id) => run('UPDATE miner_nodes SET last_seen = ? WHERE id = ?', now(), id),
    setNodeCapabilities: (id, caps) => { run('UPDATE miner_nodes SET capabilities = ? WHERE id = ?', j(caps), id); return repo.getNode(id); },
    setNodeQueues(id, queues, adultOptIn, termsVersion) {
      run('UPDATE miner_nodes SET queues = ?, adult_opt_in_at = ?, adult_terms_version = ? WHERE id = ?', j(queues), adultOptIn ? now() : null, adultOptIn ? termsVersion : null, id);
      return repo.getNode(id);
    },
    insertReceipt(r) {
      run('INSERT INTO job_receipts (job_id, node_id, result_hash, receipt, signature, error, created_at) VALUES (?,?,?,?,?,?,?)', r.jobId, r.nodeId, r.resultHash, r.receipt, r.signature, r.error || null, now());
      return get('SELECT * FROM job_receipts WHERE job_id = ?', r.jobId);
    },

    /* auth nonces (replay protection) */
    useNonce(nonce, ttlMs) {
      run('DELETE FROM auth_nonces WHERE expires_at < ?', now());
      try { run('INSERT INTO auth_nonces (nonce, expires_at) VALUES (?,?)', nonce, now() + ttlMs); return true; } catch { return false; }
    }
  };
  return repo;
}

module.exports = { createRepo };
