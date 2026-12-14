# Hebrew expense IVR — isolated dry run
No production exports or writes. Node 22+, from repository root: node --test pilot/pilot.test.cjs
Run node pilot/server.cjs on a single isolated host behind HTTPS, POST /pilot only,
with body/query logging disabled, edge rate and size limits and no caching.
Inject HOOK (random 32 bytes hex), PIN (six random digits, not an app password),
PHONE (single authorized national caller), DID (line number), YEMOT_TOKEN (isolated test line)
and GROQ_API_KEY via secret manager. Never commit values. Does not inherit production quotas.
Use a dedicated test extension with private recording directory /9; disable access to recordings.
Example ext.ini (replace placeholders privately):
    
    type=api
    api_link=https://EXAMPLE.INVALID/pilot
    api_url_post=yes
    api_add_0=secret=REPLACE_WITH_HOOK

Verify POST body, DID, Hebrew TTS, PIN masking, path, timeout and deletion including ApiRecord
recycle copies with provider before using any personal data. Synthetic speech only.
No app registration, account lookup, persistent records or personal data permitted in pilot.
Before production add authenticated pairing, per-user consent/revocation, persistent atomic
session and replay controls, provider quotas, validated category/payment mapping,
corrections and explicit idempotent save through existing ledger. Test on actual line first.
