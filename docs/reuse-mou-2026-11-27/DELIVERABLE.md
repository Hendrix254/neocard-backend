# Backend Reuse & Integration — Kelvin

Client: Nice Waardenburg / NeoCampus  
Developer: Kelvin  
Evidence date: 27 November 2026  
Server: local API `http://127.0.0.1:3000`  
School: `SCHOOL-SMARTBOOK-LOCAL`  
Raw responses: `evidence.json` in this folder

This pass reuses the current backend. No route, service, or database schema was changed. No script from NeoCampus was installed.

## Endpoint and file map

| Workstream | Route | Existing file |
|---|---|---|
| Ultra AI Core | `POST /v1/ai/complete` | `routes/ultraAi.js`, `services/ultraAi.js`, `services/gemini.js` |
| Ultra AI Core | `GET /v1/ai/usage?tenant_id=` | `routes/ultraAi.js` |
| App Builder | `POST /v1/app-builder/lessons` | `routes/appBuilder.js`, `services/appBuilder.js` |
| App Builder | `POST /v1/app-builder/lessons/:lessonId/save` | same |
| App Builder | `POST /v1/app-builder/lessons/:lessonId/publish` | same |
| App Builder | `GET /v1/app-builder/lessons/:lessonId` | same |
| Backup | `POST /v1/backups` | `routes/backup.js`, `services/backupRestore.js` |
| Backup | `GET /v1/backups/:backupId` | same |
| Backup | `POST /v1/backups/:backupId/restore` | same |
| Backup | `POST /v1/storage/usage` | same |
| Backup | `GET /v1/storage/quota/:studentId?tenant_id=` | same |
| Master template | `POST /v1/storage/templates` | `routes/templates.js`, `services/templateDistribution.js` |
| Licence | `GET /v1/license/:tenantId` | `routes/license.js`, `services/licenseServer.js` |
| Licence seats | `GET /v1/license/:tenantId/seats` | same |
| Analytics | `POST /v1/analytics/events` | `routes/analytics.js`, `services/analytics.js` |
| Analytics | `GET /v1/analytics/summary?tenant_id=` | same |
| Analytics | `GET /v1/analytics/proof-layers` | same |

Authentication for these calls is `x-api-key`. The local admin key is the existing demo key `neocard_admin_demo_key_2024`. The sponsor key `neocard_sponsor_demo_key_2024` is refused for school AI and school analytics.

## Pass / fail

| Workstream | Result | Evidence on 27 November 2026 |
|---|---|---|
| Ultra AI Core | PASS | HTTP 200. Id `aiu_1795811876740_5924ae03`. Source `gemini`. 12 input tokens, 521 output tokens, cost 0.001806 EUR. Usage row `provider_status` SUCCESS. Sponsor key HTTP 401. |
| App Builder + Gemini | PASS | Lesson `les_1795811895007_380c3446`. Create HTTP 201, source `gemini`, status DRAFT. Save HTTP 200, status SAVED. Publish HTTP 200, status PUBLISHED. Retrieve HTTP 200, still PUBLISHED and source `gemini`. |
| Backup & Restore | PARTIAL | Backup `bak_1795811895043_593d04ed`, HTTP 201, checksum `8f35500407291b731f0968f439bec6977c7e6955803a6836b6cee64f38f2f8b9`. Get returned the same checksum. Restore `rst_1795811895068_5aa33fca` wrote `database/restores/bak_1795811895043_593d04ed.db` and the checksum matched. The live lesson was still PUBLISHED afterward, so the live database was not replaced. Quota for test student `sb-quota-mou`: 80% returned `WARNING_80`, 90% returned `WARNING_90`, a further write returned HTTP 403 `QUOTA_FULL`. |
| Sponsor Engine | BLOCKED | Sponsor key on the school summary: HTTP 403 `TENANT_FORBIDDEN`. A sponsor interaction can be stored on the school analytics route by an admin key (`mou-sponsor-27nov-1`, HTTP 201) and a repeat is HTTP 409 `DUPLICATE_EVENT`. There is no campaign endpoint and no sponsor dashboard that returns aggregates to the sponsor key. |
| Analytics Dashboard | PARTIAL | Event `mou-evt-27nov-1`, HTTP 201, `lesson_completed`. Repeat HTTP 409 `DUPLICATE_EVENT`. Summary HTTP 200 for this school: 3 events, 2 lessons completed, 1 sponsor interaction, 1 active user. Five of the seven proof layers are not supported until the event metadata includes the fields listed below. |

## Changes

No application file was edited for this evidence run. The tested code is the current `routes/` and `services/` files named above.

## Remaining gaps and ownership

| Gap | Owner | Why it stops here |
|---|---|---|
| Live database replace on restore | Kelvin, only after a new written approval | Restore writes a checksum-checked copy. It does not swap out the live database. |
| Master template checksum during backup | Kelvin, when Backblaze is configured | `POST /v1/storage/templates` returned HTTP 503 `B2_NOT_CONFIGURED`. The template file was not created, so it could not be compared before and after the backup. |
| Campaign, licence, and proof report for a sponsor | Kelvin, only after a new written approval | No campaign API exists. The sponsor key cannot read school aggregates. |
| Pending versus verified analytics, and campaign totals | Kelvin, only after a new written approval | The summary returns event counts. It has no pending flag and no campaign total. |
| Proof layers that need extra metadata | Elvin, when sending events | `cross_channel_journey` needs `channel` and `shared_person_id`. `offline_to_online_impact` needs `channel` and `offline_source`. `verified_outcomes` needs `outcome_type` and `verified_result`. `long_term_sponsor_impact` needs `sponsor_id`, `period`, and `shared_person_id`. |
| Frontend connection | Elvin | Use the routes in this file. Do not add a second AI, analytics, or sponsor service. |
| Offline SmartBook pilot | Kelvin and Elvin under the SmartBook agreements | This MOU does not replace that work. |

`sb-quota-mou` is now at 90 percent of the 20 GB quota. Further storage for that test id returns `QUOTA_FULL`. `sb-student-local` was not used for the quota test.

## Handover notes for Elvin

Base URL while this machine is running the API: `http://127.0.0.1:3000`.

- Generate and log AI with `POST /v1/ai/complete` and `GET /v1/ai/usage?tenant_id=SCHOOL-SMARTBOOK-LOCAL`.
- Create, save, publish, and read lessons with the four `/v1/app-builder/lessons` routes. The lesson proved on this date is `les_1795811895007_380c3446`.
- Record learning activity with `POST /v1/analytics/events`. Read it back with `GET /v1/analytics/summary?tenant_id=SCHOOL-SMARTBOOK-LOCAL`. Reuse the same `event_id` on retry. A new id creates a second event.
- School seats are `GET /v1/license/SCHOOL-SMARTBOOK-LOCAL/seats`.
- Do not call `POST /analytics/learning-event`. That path is not on this server.
- Do not expect a sponsor dashboard response for the sponsor key. It is refused with HTTP 403.
- Student `sb-student-local`, PIN `2468`. Teacher `sb-teacher-local`, PIN `1357`. Admin key `neocard_admin_demo_key_2024`.
