# Firestore Security Specification — AVIATOR INTELLIGENCE

## 1. Data Invariants
1. Every document across all 12 collections is strictly scoped to its authenticated owner (`ownerId == request.auth.uid`, or `userId == request.auth.uid` for `/users/{userId}` and `/system_settings/{userId}`).
2. All write operations require `request.auth != null` and `request.auth.token.email_verified == true`.
3. All document IDs must pass `isValidId(id)` (`^[a-zA-Z0-9_\-]+$`, 1..128 chars).
4. Every string property enforces strict `.size()` upper bounds matching `firebase-blueprint.json`.
5. Every `list` query strictly evaluates `resource.data.ownerId == request.auth.uid` (no blanket `isSignedIn()` reads).
6. `simulation_jobs` enforces terminal state locking: once `status` reaches `'completed'` or `'failed'`, no further client updates are permitted, and `completedRounds` / `status` transitions must progress monotonically.
7. `createdAt` is locked to `request.time` on creation and immutable on updates; `updatedAt` is locked to `request.time` on updates.
8. Relational ownership is enforced across child collections (`dataset_imports`, `simulation_results`, `backtest_results`, and `reports`): referenced parent datasets, jobs, and experiments must belong to `request.auth.uid`.
9. `reports.sections` enforces the exact 11-key allowlist with bounded string lengths, and `datasets.recordCount` must match `datasets.records.size()`.
10. All `/api/*` endpoints verify Firebase ID tokens and `email_verified == true`, enforce per-user job caps and ownership (`job.ownerId === req.userId`), validate Gemini tool arguments with Zod, and sanitize CSV/PDF exports.

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Unauthenticated Write**: Creating `/datasets/ds_1` with `request.auth == null` -> `PERMISSION_DENIED`.
2. **Unverified Email Spoof**: Writing `/strategies/strat_1` with `email_verified: false` -> `PERMISSION_DENIED`.
3. **Owner Spoofing**: Creating `/strategies/strat_1` with `ownerId: "victim_uid"` while authenticated as `"attacker_uid"` -> `PERMISSION_DENIED`.
4. **Cross-Owner List Scraping**: Calling `list` on `/simulation_results` without matching `resource.data.ownerId == request.auth.uid` -> `PERMISSION_DENIED`.
5. **PII Cross-User Read**: Calling `get` on `/users/victim_uid` as `"attacker_uid"` -> `PERMISSION_DENIED`.
6. **Shadow Ghost Field Injection**: Creating `/datasets/ds_1` with an extra undeclared key `isAdminApproved: true` -> `PERMISSION_DENIED`.
7. **ID Poisoning**: Creating `/reports/<1500_char_junk_id>` or `/reports/bad$id` -> `PERMISSION_DENIED`.
8. **String Exhaustion (Denial of Wallet)**: Creating `/strategies/strat_1` with a 50KB `description` -> `PERMISSION_DENIED`.
9. **Array Exhaustion**: Creating `/ai_research_sessions/s_1` with >100 messages -> `PERMISSION_DENIED`.
10. **Immutable Field Tampering**: Updating `/strategies/strat_1` to change `ownerId` or `createdAt` -> `PERMISSION_DENIED`.
11. **Terminal State Mutation**: Updating `/simulation_jobs/job_1` when `existing().status == 'completed'` -> `PERMISSION_DENIED`.
12. **Client Timestamp Forgery**: Creating `/reports/rep_1` with a backdated `createdAt` != `request.time` -> `PERMISSION_DENIED`.
