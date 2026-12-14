# Paired phone expenses

The two deployed europe-west1 endpoints are phoneExpense (Yemot POST) and phoneTicket (authenticated app). Only explicitly paired users may issue a code. Phone enrollment in household AI actions is independent of optional app text sharing. Enrollment requires recording consent and one active household expense category. Use only the approved account and phone number.

The deployment uses a server-only Firestore document at phoneConfig/paired, following the existing aiConfig access model. Never expose it in client code, logs, screenshots, or public rules. It contains uid, phone, did, hook, scoped recording download token, and boolean initialized and live fields. Keep phoneConfig, phoneSessions and phoneCallIds inaccessible to all client SDKs. Maintain expiry cleanup on expiresAt for the latter two. Session expiry is also checked by the server. Revoke a code from the enrollment screen before changing the pairing.

The inbound extension uses type=api, api_url_post=yes, api_log=no, api_link set to the HTTPS phoneExpense endpoint, and api_add_0 set privately to secret=<hook>. Do not publish the actual hook. The previous root was type=menu. Restore that setting to disconnect the line. Folder 9 is for recordings, never enable public file playback there. Check provider recording retention and trash separately.

The phone-sandbox workflow checks readiness without creating an expense. The phone-enrollment workflow publishes only the temporary enrollment channel. Both are separate from production hosting. Avoid repository-wide deploys. For code updates verify the reviewed revision with the Firestore emulator, tests and dependency audit, then target only functions:phoneExpense,functions:phoneTicket. Never force cleanup across shared repositories.

Confirmation on the phone creates a live ILS expense. Press 1 to confirm, 2 to record again, 3 to cancel. If disconnected, check the ledger before repeating. Phone verification with simulated data does not verify live carrier audio, actual Hebrew transcription, tariffs or billing.
