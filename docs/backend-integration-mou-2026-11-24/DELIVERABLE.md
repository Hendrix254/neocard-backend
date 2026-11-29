# Backend Integration draft — local evidence

School: `SCHOOL-SMARTBOOK-LOCAL`  
Server: `http://127.0.0.1:3000`  
Raw responses: `evidence.json`

| Workflow | Result | Record |
|---|---|---|
| App Builder and Gemini | Pass on the saved lesson | `les_1795811895007_380c3446` is `PUBLISHED`, source `gemini`. Preview is the frontend. |
| Sponsor | Partial | Licence ACTIVE, seat limit 20, active seats 2. Sponsor key on the school summary is HTTP 403 `TENANT_FORBIDDEN`. No campaign route. |
| Analytics | Partial | Event `mou-integration-28nov-1` stored. Summary: 4 events, 3 lessons completed, 1 active user. No class on the row. |
| Reader and Homework | Partial | Draft `aiu_1795814584470_2ec98971`, source `gemini`. Approved score saved as `hwr_1795814640363_501e72dd`, score 8, and the same row reopened. A device key for another school is HTTP 403. Pending homework, a class, and a card that opens homework are not on this server. |

`POST /v1/homework/review` is unchanged. `POST /v1/homework/reviews` stores a row only when `teacher_approved` is true. `GET /v1/homework/reviews/:reviewId` reads it back.
