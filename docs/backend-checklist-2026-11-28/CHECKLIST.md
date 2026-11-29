# NeoCampus backend checklist for Kelvin

Completed from local API evidence on 28 November 2026. Server: `http://127.0.0.1:3000`. School: `SCHOOL-SMARTBOOK-LOCAL`. No passwords or API keys are in this sheet.

Live data is ticked only where the App Hub screen and this API were used together with a real Gemini result. API calls alone are not ticked.

| # | System | Done | Not done | Live data | Comments / evidence / MOU |
|---|---|---|---|---|---|
| 1 | SmartBook Offline | Yes | | | Enroll, login, lessons, sync, progress, and teacher results exist. Jest: 6 passed. Local student `sb-student-local`, teacher `sb-teacher-local`, lesson `les_1794812529101_bf7ef904`. Maya or Elvin still has to sign in on a device and read progress. No class and no printed QR. |
| 2 | NeoCard Reader | | Yes | | `POST /v1/neocard/checkin` exists. `device_greenfield_reader` is a database row linked to `SCHOOL-GREENFIELD`. No live reader session was shown, and a card does not open homework. |
| 3 | Homework Review | | Yes | | Draft `aiu_1795814584470_2ec98971` from `POST /v1/homework/review`. Approved score saved and reopened: `hwr_1795814640363_501e72dd`, score 8. A device from another school is HTTP 403. Pending homework, a class, and a card that opens homework are missing. |
| 4 | App Builder | Yes | | Yes | Local App Hub generated, edited, saved, and published a Grade 6 lesson. Later API lesson `les_1795811895007_380c3446` is `PUBLISHED`, source `gemini`. The public host is not up yet. |
| 5 | Ultra AI Core | Yes | | Yes | `POST /v1/ai/complete` and `GET /v1/ai/usage`. 27 November usage `aiu_1795811876740_5924ae03`, Gemini, 0.001806 EUR. Sponsor key is HTTP 401. This is the 13 October foundation. The 26 November run did not change it. |
| 6 | Sponsor Engine | | Yes | | Seat limit 20, active seats 2, licence `ACTIVE`. No campaign route. |
| 7 | Sponsor Dashboard | | Yes | | Sponsor key on the school summary is HTTP 403 `TENANT_FORBIDDEN`. Aggregates are not returned to that key. |
| 8 | Analytics & Proof | | Yes | | Event `mou-integration-28nov-1` stored. A repeat id is HTTP 409. Summary for the school: 4 events, 3 lessons completed, 1 active user. No class on the row. Five proof layers stay unsupported until the event metadata includes their fields. |
| 9 | Backup & Restore / NeoStorage | | Yes | | Backup `bak_1795811895043_593d04ed` restored to a checksum-matched copy. The live database was not replaced. Quota returned `WARNING_80`, `WARNING_90`, and HTTP 403 `QUOTA_FULL` for test student `sb-quota-mou`. Master template returned HTTP 503 `B2_NOT_CONFIGURED`. |
| 10 | Adaptive Learning & Assessments | | Yes | | No route in this backend. Outside the signed MOUs. |
| 11 | App Register / App Hub | | Yes | | The App Hub screen is the separate `app-hub-pilot` project. This backend provides the App Builder API. There is no App Register service here. |
| 12 | Version Management / Repair & Rollback | | Yes | | `POST /v1/device-security/support/unlock` and the backup copy exist. Repair Mode was not started. A live database swap was not built. |
| 13 | Parent Connect Portal | | Yes | | No route. Outside the signed MOUs. |
| 14 | English Launchpad | | Yes | | No route. Outside the signed MOUs. |

## MOU, hours and overlap

The four workflows on the signed six-hour Backend Integration MOU, 24 November 2026, are Reader and Homework Review, App Builder and Gemini, Sponsor Engine and Dashboard, and Analytics. The signature is confirmed by Kelvin. A bank receipt for that cap was not in the files reviewed. The four workflows are not all PASS. See rows 2, 3, 4, 6, 7, and 8.

The MOU paid around 22 November was not in the files reviewed. The nearest signed agreement is the Backend Reuse and Integration MOU, start 26 November 2026, maximum 8 hours and €40, covering Ultra AI Core, App Builder, Backup and Restore, Sponsor Engine, and Analytics. Evidence is in `docs/reuse-mou-2026-11-27/`. Nice’s written acceptance of that pack is still open. Do not add this 8-hour cap to the 6-hour cap.

The 13 October 2026 MOU is the Ultra AI Core foundation: one shared API, then reuse across Homework Review, Sponsor / 7-Layer Proof, Repair and Rollback, NeoStorage / Backup, and App Builder / NeoSchool. Target 12 hours, €60. `POST /v1/ai/complete` and `GET /v1/ai/usage` are that foundation. The endpoint note for Maya is `docs/MAYA_MODULE_ENDPOINTS.md`. The 26 November pack called those same routes again and changed no Core file, so it is not a second Core build.

| MOU | Authorized | Used | Remaining inside the cap | Payment |
|---|---|---|---|---|
| Ultra AI Core reuse, 13 October 2026 | 12 hours, €60 | The shared Core and the five module routes below. Clock hours were not logged. | Module-specific gaps were documented instead of built: a campaign dashboard, Repair Mode, a live Backblaze bucket, and a card that opens homework. | Receipt not in the files reviewed. Do not bill this foundation again. |
| Backend Integration, 24 November 2026 | 6 hours | Clock hours were not logged. The delivered work is the evidence above plus the homework save route. | The blocked reader, class, campaign, and class-analytics pieces do not fit. Estimate for that new work: about 20 hours, which needs a new written approval. | Signed. Receipt not in the files reviewed. |
| Backend Reuse, 26 November 2026 | 8 hours, maximum €40 | Verification only. No application file was changed for that pack. | Kelvin’s evidence pack is delivered. | Written acceptance still open. |
| SmartBook, 23 October, 3 November, and 11 November | 3 hours, 2 hours, and 5 hours. Amounts named by Nice: €15, €10, and €25. | The 11 November API is implemented and tested. | Maya or Elvin device sign-in is still open. | Receipts were not in the files reviewed. Do not bill those builds again. |

Previously paid work was not charged again in the 27 November and 28 November evidence. No further paid work starts without written approval.

## Live-data evidence and blockers

| Workflow | API and test record | Result | Blocker | Owner | Remaining hours |
|---|---|---|---|---|---|
| Reader and Homework | `POST /v1/homework/review`, `POST /v1/homework/reviews`, `GET /v1/homework/reviews/:reviewId`. Learner `sb-student-local`. | BLOCKED for the card-to-homework demo. PASS for the saved score `hwr_1795814640363_501e72dd`. | Pending homework, a class, and a card that opens homework. | Kelvin, after a new written approval. Elvin connects the screen. | About 15 hours for class, pending homework, and the card link. |
| App Builder and Gemini | `POST /v1/app-builder/lessons` and save, publish, get. Lesson `les_1795811895007_380c3446`. | PASS on the local API. Live data was shown earlier on the local App Hub. | Public hosting and a Render school licence. | Kelvin for hosting later. Elvin for the screen recording on the hosted site. | Hosting was postponed. |
| Sponsor | `GET /v1/license/SCHOOL-SMARTBOOK-LOCAL` and `/seats`. | BLOCKED | No campaign route. Sponsor key is HTTP 403. | Kelvin, after a new written approval. | About 5 hours. |
| Analytics | `POST /v1/analytics/events`, `GET /v1/analytics/summary`. Event `mou-integration-28nov-1`. | BLOCKED for a class match. PASS for the school total. | No class on the saved event. | Kelvin, after a new written approval. Elvin sends the class on the event once it exists. | About 2 hours, after the class exists. |
| SmartBook | `POST /v1/smartbook/login`, lessons, sync, progress, teacher results. | BLOCKED for joint acceptance. | Device sign-in and progress read by Maya or Elvin. | Maya or Elvin. | Inside the existing SmartBook work, not a new cap. |
| Backup | `POST /v1/backups` and restore. Backup `bak_1795811895043_593d04ed`. | BLOCKED for a live database swap and the master template. | Restore writes a checked copy. Backblaze is not configured. | Kelvin, after written approval for a live swap. | Not estimated inside the current caps. |

## Agreed actions

Send this sheet as the meeting status. Keep the 6-hour and 8-hour caps separate. Leave the campaign, class, pending homework, and card-to-homework work until Nice approves the extra hours in writing. Elvin uses the routes already listed for App Builder, the homework save, analytics events, and SmartBook.
