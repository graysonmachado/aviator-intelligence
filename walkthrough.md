# Security Summary

**Reviewed Files**: 14
**Issues Resolved**: 7

### Issues Resolved
| Area | File | Line | What Was Happening | Impact | Status | How It Was Fixed |
|---|---|---|---|---|---|---|
| Cross-Collection Ownership Spoofing | `firestore.rules` | 50-75, 433, 500, 516, 540 | Child records (`dataset_imports`, `simulation_results`, `backtest_results`, `reports`) checked reference ID syntax without verifying parent dataset/job/experiment ownership. | High | Fixed | Added `ownsDataset`, `ownsSimulationJob`, `ownsOptionalDataset`, and `ownsOptionalExperiment` relational `exists()`/`get()` ownership checks on creation. |
| Unbounded Schemas & Monotonic State | `firestore.rules` | 76-102, 235-363, 483-487 | Report `sections`, strategy/job bounds, `datasets.recordCount`, and non-monotonic job status transitions lacked upper limits and key allowlists. | Medium | Fixed | Added `isValidReportSections` (exact 11 keys), strict numeric/map-key upper bounds, `recordCount == records.size()`, email immutability, and monotonic `simulation_jobs` progress checks. |
| Unverified Email & Job Queue Exhaustion | `server.ts` | 105-128, 269-368 | Backend `/api/*` endpoints did not enforce `email_verified === true`, `req.params.jobId` format validation, or per-user/TTL caps on in-memory `simulationJobs`. | High | Fixed | Enforced `email_verified === true` (`403`), UID & `jobId` regex validation, cryptographically random job IDs, 30-minute TTL eviction, and per-user active/retention job caps. |
| Unbounded AI Context & Missing Security Headers | `server.ts` | 133-143, 415-483 | `AiRequestSchema` allowed arbitrary `z.record(z.string(), z.unknown())` summary objects and unvalidated IDs; Express lacked baseline HTTP security headers and leaked error messages. | Medium | Fixed | Replaced unbounded `summary` with typed primitive schema (`<= 40` keys), enforced safe ID patterns, added `nosniff`/`no-store`/`Referrer-Policy` headers (preserving iframe support), and sanitized 500 errors. |
| Unvalidated Gemini Tool Arguments & Cross-Workspace References | `src/server/aiResearcher.ts` | 218-315, 515-565 | Gemini tool calls coerced numbers with `Number(...)` without finite/range checks (`NaN` propagation) and `generateResearchReport` accepted arbitrary `datasetId`/`experimentId`. | High | Fixed | Added strict Zod schemas (`ToolArgsSchemas`) for all 8 backend tools, sanitized workspace metadata control characters, and filtered report `datasetId`/`experimentId` against verified workspace entries. |
| Client Reference Sanitization | `src/lib/firestoreStore.ts` | 388-395, 511-545 | `datasetId`, `experimentId`, and report sections could pass unsanitized characters or exceed strict Firestore rule bounds during client persistence. | Low | Fixed | Sanitized optional reference IDs and clamped all 11 report sections to 8,000 characters prior to Firestore writes. |
| CSV Formula Injection & Filename Sanitization | `src/sections/DataLabSection.tsx`, `src/sections/ReportsSection.tsx` | 173-195, 155-175 | Exported CSV cells and download filenames did not neutralize leading spreadsheet formula characters (`=`, `+`, `-`, `@`, `\t`, `\r`) or strip unsafe filename characters. | Medium | Fixed | Added `sanitizeCsvCell` to prefix dangerous leading characters and sanitized exported CSV/PDF filenames to `[a-zA-Z0-9_-]`. |

### Safeguards Verified
| Area | File | How It's Protected |
|---|---|---|
| API Keys & Secrets | `src/server/aiResearcher.ts`, `vite.config.ts` | `GEMINI_API_KEY` is read strictly on the server via `process.env` and verified absent from production `dist/` bundles. |
| Firestore Access Control | `firestore.rules` | Global default-deny rule plus strict `request.auth.uid` owner isolation across all 12 collections (`users`, `game_models`, `datasets`, `dataset_imports`, `observations`, `strategies`, `simulation_jobs`, `simulation_results`, `backtest_results`, `ai_research_sessions`, `reports`, `system_settings`). |
| Server Authentication & IDOR | `server.ts` | Every `/api/*` data/compute route validates Firebase ID token signature, expiry, `uid` format, `email_verified`, and per-owner `job.ownerId === req.userId`. |
| Dependency Hygiene | `package.json`, `bun.lock` | `bun audit` confirmed zero high-risk issues in active runtime dependencies (`firebase-admin` uses `@grpc/grpc-js@1.14.7`; browser client uses WebChannel/fetch). |

> **Important Note**: Please review `firestore.rules` and `firebase-blueprint.json` in your Firebase Console before sharing access broadly or deploying to external users.

## PoC Verification

### Cross-User Reference Spoofing in Firestore Child Collections

#### Summary
| Field | Value |
|---|---|
| Issue Type | Cross-User Reference Spoofing (IDOR) |
| Impact | High |
| Affected File | `firestore.rules:50-75`, `firestore.rules:433`, `firestore.rules:500`, `firestore.rules:516`, `firestore.rules:540` |
| Test Scenario | User A attempts to create a `backtest_results`, `dataset_imports`, or `simulation_results` document with `ownerId: userA` while setting `datasetId` or `jobId` to a document owned by User B (`ds_bob_001` or `job_bob_001`). |

#### How It Was Fixed
Added relational `ownsDataset()`, `ownsSimulationJob()`, `ownsOptionalDataset()`, and `ownsOptionalExperiment()` helper functions in `firestore.rules` using `exists()` and `get()` to verify that the referenced parent document belongs to `request.auth.uid`.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | User A submits a `create` write to `/backtest_results/{backtestId}` with `datasetId: "ds_bob_001"`. | Request enters `match /backtest_results/{backtestId}` |
| 2 | `allow create` evaluates `ownsDataset(incoming().datasetId)` at `firestore.rules:50-54` and `firestore.rules:516`. | `get(.../datasets/ds_bob_001).data.ownerId` (`userB`) != `request.auth.uid` (`userA`) |
| 3 | Firestore rejects the write before persistence. | **Handled Safely (`PERMISSION_DENIED`)** |

#### Conclusion
**Fix Verified** - Verified users can only link imports, simulation results, backtests, and reports to datasets, jobs, and experiments that they own.

---

### Unverified Email Access & Job Enumeration / IDOR on Server API

#### Summary
| Field | Value |
|---|---|
| Issue Type | Missing Email Verification Check & Cross-User Job IDOR |
| Impact | High |
| Affected File | `server.ts:105-128`, `server.ts:269-368` |
| Test Scenario | 1) Account with `email_verified: false` calls `GET /api/games/models`. 2) User B polls `GET /api/simulate/job/{jobId}` for a simulation created by User A, or passes a malformed ID `bad$id`. |

#### How It Was Fixed
Updated `requireAuth` to validate `decoded.uid` against `SAFE_ID_REGEX` and require `decoded.email_verified === true` (`403`), enforced `SAFE_ID_REGEX` on `req.params.jobId`, added per-user job caps and 30-minute TTL eviction, and enforced `job.ownerId !== req.userId` (`403`).

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Unverified token hits `requireAuth` at `server.ts:105`. | Signature verified, reaches `decoded.email_verified !== true` at `server.ts:121` |
| 2 | Response returns HTTP `403` without executing route handler. | **Blocked (`403`)** |
| 3 | User B sends `GET /api/simulate/job/{userA_jobId}` (`tests/security.test.ts`). | `requireAuth` sets `req.userId = "user_bob_002"`; `server.ts:364` checks `job.ownerId !== req.userId` |
| 4 | Server returns `403` with `{ error: 'Access denied to simulation job.' }` and no `result` payload. | **Handled Safely (`403`)** |

#### Conclusion
**Fix Verified** - Verified automated integration tests (`tests/security.test.ts`) confirm unverified accounts and cross-user job requests are blocked with `403` and malformed IDs are rejected with `400`.

---

### Unvalidated Gemini Tool Arguments & Report Reference Spoofing

#### Summary
| Field | Value |
|---|---|
| Issue Type | Unvalidated AI Tool Invocation & Unverified Report Citations |
| Impact | High |
| Affected File | `src/server/aiResearcher.ts:227-315`, `src/server/aiResearcher.ts:472-520` |
| Test Scenario | Model emits a `calculateExpectedValue` call with `targetMultiplier: NaN`, a `runSimulation` call with `roundsPerExperiment: 99999999`, an unknown tool `deleteDatabase`, or a `generateResearchReport` call citing `datasetId: "ds_bob_secret_999"`. |

#### How It Was Fixed
Introduced strict Zod validation schemas (`ToolArgsSchemas`) for all 8 backend tools in `executeValidatedBackendTool`, rejected unknown tools, sanitized workspace metadata control characters, and cleared any report `datasetId`/`experimentId` not present in the authenticated user's workspace context.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Malformed tool arguments enter `executeValidatedBackendTool` at `src/server/aiResearcher.ts:316`. | Routed to tool-specific Zod `safeParse` check |
| 2 | `ToolArgsSchemas.calculateExpectedValue` (`targetMultiplier: NaN`) and `runSimulation` (`roundsPerExperiment: 99999999`) fail `.finite()` / `.max()` checks. | Returns `{ error: 'Invalid tool arguments...' }` without executing math/simulation |
| 3 | `generateResearchReport` checks `ctx.datasets.find((d) => d.id === data.datasetId)` at `src/server/aiResearcher.ts:478`. | Unmatched `ds_bob_secret_999` is stripped to `""` |

#### Conclusion
**Fix Verified** - Verified in `tests/security.test.ts` that invalid numeric inputs, excessive round counts, unknown tools, and out-of-workspace dataset/experiment IDs are blocked before execution or persistence.

---

### Spreadsheet Formula Injection on CSV Exports

#### Summary
| Field | Value |
|---|---|
| Issue Type | CSV Formula Injection & Unsafe Download Filenames |
| Impact | Medium |
| Affected File | `src/sections/DataLabSection.tsx:173-195`, `src/sections/ReportsSection.tsx:155-175` |
| Test Scenario | Dataset `roundId` or report section content begins with `=cmd|'/C calc'!A0` or `+1+1` and is exported as CSV. |

#### How It Was Fixed
Added `sanitizeCsvCell` to quote all CSV fields and prepend `'` before leading `=`, `+`, `-`, `@`, `\t`, or `\r` characters, and stripped non-alphanumeric characters from exported `.csv` and `.pdf` filenames.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | User triggers `handleExportCsv` or `exportReportCsv`. | Cell strings pass through `sanitizeCsvCell` (`DataLabSection.tsx:173` / `ReportsSection.tsx:159`) |
| 2 | Regex `/^[=+\-@\t\r]/` matches dangerous prefix and prepends `'`, escaping double quotes. | Neutralized as literal text string (`"'=..."`) |
| 3 | Download filename passes through `replace(/[^a-zA-Z0-9_-]+/g, '_')`. | **Handled Safely** |

#### Conclusion
**Fix Verified** - Exported CSV cells cannot be interpreted as active spreadsheet formulas and filenames cannot contain path-traversal or control characters.
