# x3STAR voice service (adult, opt-in)

Own-voice cloning and voice morph for Prompt Forge. The verified uploader can clone **only their own voice**: every enroll, session and utterance checks a valid `VoiceConsent` with Forge, and the service fails closed. See `docs/architecture/forge-voice.md`.

```bash
cd services/voice
python -m venv .venv && . .venv/bin/activate
pip install -r requirements.txt            # API + tests (no GPU)
pip install -e ".[xtts]"                   # XTTS-v2 engine (GPU), weights TODO in adapters/xtts.py
FORGE_ADULT_ENABLED=1 FORGE_INTERNAL_TOKEN=change-me uvicorn voice_service.main:app --port 8090
python -m pytest -q
```

Engines: `xtts_v2` (primary), `fish_speech` (alternative), `dev_tone` (test tone, no GPU). Check the model licences before commercial use (§9 of the architecture doc).
