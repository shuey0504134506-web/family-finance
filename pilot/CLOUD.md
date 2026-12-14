# Phone expense pilot: isolated deployment and rollback

Do not run the repository-wide deploy or set live mode for the initial test.
The standalone pilot/server.cjs is a local simulator, not this cloud entry point.
Use Node 22. Run node --test pilot/*.test.cjs, npm ci and npm run build (with VITE_PHONE_PILOT=true for a private test build only). Test with the Firestore emulator before any cloud write.
Provision PHONE_PILOT in Secret Manager outside the repository. JSON fields:
uid (dedicated approved synthetic Firebase UID with AI actions enabled), phone (verified test caller, national format), did (line number), hook (random 32 bytes hex), token (scoped Yemot download token for isolated line), live (boolean false).
The server loads Groq from existing routing. No key is needed in the telephone system.
Do not use a login password as the token. Verify vendor scoping, deletion, billing and retention before use. Verify no proxy request bodies or PINs are logged. Configure server-only phoneSessions TTL on expiresAt if permitted; expiry is checked independently. Without TTL a disconnected session may persist until cancellation/replacement. Clean up sandbox data.
Only deploy with project authorization and an approved budget:
    firebase deploy --only functions:phoneExpense,functions:phoneTicket --project <test-project>
Never use --force. Keep existing production hosting unchanged; use a private test build.
After confirming function URL and provider, use a private extension, not root. Protect /9 from callers.
    type=api
    api_link=<HTTPS URL for phoneExpense>
    api_url_post=yes
    api_add_0=secret=<hook entered privately>
Ensure callbacks carry the secret at every step; verify no secrets enter logs. Test record WAV path, Hebrew readback, recording replacement, double confirmation, cancellation, and app revocation. Check the actual tariff, provider approval and recording recycle bin before authorizing real details. Do not pair a real user until these gates pass.
The test button is inside AI action capture in household mode. Pick a category, opt in and request a single-use code. Say e.g. הוצאתי 250 שקל ברמי לוי בדיירקט. Press 1 to confirm, 2 for rerecord (max 3 recordings), 3 to cancel. A new code invalidates any older call. One caller, one expense, ILS only. No default payment. No live write unless server-side live is boolean true.
Rollback: disable the test extension, cancel ticket, remove private build and revoke test secrets. Do not touch shared AI keys.

The workflow_dispatch template .github/workflows/phone-sandbox.yml is inactive until registered on the default branch. It is restricted to the sandbox branch and defaults to live:false; live:true requires explicitly selecting live at dispatch. Requires GitHub Actions secrets YEMOT_PILOT_DOWNLOAD_TOKEN (DownloadFile only; no password), PHONE_PILOT_PAIRING (JSON uid,phone,did,hook using 32 random bytes encoded as lowercase hex), and the existing deployment secrets. Do not run against an existing live secret config. Supply the hook privately in the isolated phone extension. Never log credentials. This workflow does not deploy hosting.


Optional repeated calls require explicit enrollment in PhoneExpense. A generated eight-digit code lasts 90 days for the selected category. Each call still needs consent and confirmation within five minutes. An interrupted call can block a new one for five minutes. Three bad codes invalidate enrollment. Issuing a replacement or cancelling in-app invalidates the previous code. Keep phoneCallIds private and configure TTL on expiresAt as for phoneSessions. Verify vendor call IDs are unique, and that DTMF values are never logged before enabling this option.
