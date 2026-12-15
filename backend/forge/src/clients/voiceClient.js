'use strict';
/**
 * Thin client for services/voice (FastAPI). Native fetch (Node 18+).
 *
 *   const voice = createVoiceClient({ baseUrl: 'http://localhost:8090', internalToken });
 *   await voice.enroll({ wallet, consentId, clipBase64, engine: 'xtts_v2' });
 *   const url = voice.streamUrl(sessionId);   // ws://.../v1/stream/<sessionId>
 *   await voice.revokeConsent(consentId);     // purge embeddings + close live sessions
 */

function createVoiceClient({ baseUrl, internalToken, fetchImpl = globalThis.fetch } = {}) {
  const headers = { 'Content-Type': 'application/json', 'X-Forge-Internal-Token': internalToken || '' };

  async function call(method, path, body) {
    const res = await fetchImpl(`${baseUrl}${path}`, { method, headers, body: body ? JSON.stringify(body) : undefined });
    const text = await res.text();
    let data;
    try { data = text ? JSON.parse(text) : null; } catch (e) { data = { raw: text }; }
    if (!res.ok) {
      const err = new Error((data && data.detail) || `voice service ${res.status}`);
      err.status = res.status;
      err.data = data;
      throw err;
    }
    return data;
  }

  return {
    health: () => call('GET', '/healthz'),
    enroll: ({ wallet, consentId, clipBase64, engine = 'xtts_v2', language = 'en' }) =>
      call('POST', '/v1/voices/enroll', { wallet, consent_id: consentId, clip_b64: clipBase64, engine, language }),
    startSession: ({ voiceProfileId, consentId, formId, videoSessionId }) =>
      call('POST', '/v1/sessions', { voice_profile_id: voiceProfileId, consent_id: consentId, form_id: formId, video_session_id: videoSessionId }),
    tip: (sessionId, { amount, preset }) => call('POST', `/v1/sessions/${sessionId}/tip`, { amount, preset }),
    revokeConsent: (consentId) => call('POST', '/v1/internal/revoke', { consent_id: consentId }),
    streamUrl: (sessionId) => `${baseUrl.replace(/^http/, 'ws')}/v1/stream/${sessionId}`
  };
}

module.exports = { createVoiceClient };
