# SharePlate — Smart Food Rescue Network (v2)

**Every meal deserves a destination.** SharePlate connects food donors with NGOs so surplus food is rescued, collected and delivered instead of wasted.

## What's new in v2

| Feature | How it works |
|---|---|
| **Partial claiming** | An NGO claims *part* of a donation (e.g. 14 of 40 meals). The rest stays on the board for others. |
| **Overclaim prevention** | One atomic database update checks remaining stock **and** reserves it, so concurrent claims can never exceed the total. One active claim per NGO per donation. |
| **Automatic expiry** | Expired donations vanish from the board immediately (query-time check) and a background sweeper (every 60 s) settles the stored data: un-collected claims → `expired`, unclaimed remainder → `expiredQuantity`. Claims, OTP checks and cancellations are rejected after expiry. Food already **picked up** can still be delivered. |
| **GPS distance matching** | Donors pin the pickup point (browser GPS or manual). NGOs get straight-line (haversine) distance, a radius filter, "nearest" sorting and an ETA estimate. Match score = base 30 + food preference 0–20 + urgency 0–15 + proximity 0–35 (breakdown shown in the UI). |
| **OTP pickup verification** | Each claim gets a 6-digit code visible **only to the claiming NGO**. The donor types it in at handover to mark *Picked up*. 5 wrong attempts lock the claim until the NGO generates a new code. |
| **NGO rescue history** | Every claim with timestamps (claimed / picked up / delivered / cancelled / expired), per-claim timeline, distance, delivery note, filters by outcome and date, pagination. |
| **Accurate impact** | Counts only NGO-confirmed delivered quantities (NGOs can report a shortfall at delivery). Totals are **per unit** (meals, kg, boxes, packs are never added together). A separate, clearly-labelled *estimated meals* figure uses configurable per-unit assumptions. Each claim is counted exactly once. |
| **Future-ready GPS** | GeoJSON + `2dsphere` indexes, pluggable geocoder and routing providers, optional NGO location sharing with a capped trail. See [GPS architecture](#gps-architecture). |
| **Cancel claim** | NGOs can release an un-collected claim; the quantity returns to the board. |
| **UI refresh** | Modern, responsive interface: live expiry countdowns, claim dialog with quantity stepper, OTP display, toasts, filters, timelines, mobile layout. |

## Stack
React 18 + Vite, Express, Node.js, MongoDB + Mongoose, JWT, bcryptjs, Axios, React Router, Lucide icons.

## Requirements
- Node.js 20+ (developed on 22)
- MongoDB Community Server 5.0+ running locally, or a MongoDB Atlas URI
- npm

## Setup
```bash
npm install
npm run install:all
cp server/.env.example server/.env     # then set MONGO_URI and a long random JWT_SECRET (16+ chars)
npm run dev
```
Open http://localhost:5173 · API health: http://localhost:5000/api/health

The client reads `VITE_API_URL` (default `http://localhost:5000/api`) from `client/.env`.

### Upgrading from the earlier build
On start-up the server back-fills `remainingQuantity` on old donations. The previous partial-claim prototype wrote claims without ids and stored `claimedBy`; if you have old test data with claims, **drop the `shareplate` database** (`mongosh shareplate --eval "db.dropDatabase()"`) for a clean start.

## Demo walkthrough
1. Register a **Donor** → *Add donation* → click *Use my current location* (or enter coordinates) → publish 40 meals.
2. Register an **NGO** in a second browser → *Profile & location* → save your location → *Find food*. See distance, match score ("why?" popover) and filters.
3. NGO claims **15 meals** → a pickup code appears. The donor's dashboard shows the claim and the remaining 25.
4. A second NGO claims **25** → donation is fully claimed. A third NGO can't claim more (overclaim blocked).
5. At handover the donor enters the NGO's 6-digit code in *Verify pickup* → status *Picked up*.
6. NGO → *Mark delivered* (optionally fewer units than claimed) → *Rescue history* and impact totals update.
7. To see expiry quickly, create a donation that expires in a few minutes and wait.

## API
All endpoints except register/login/health require `Authorization: Bearer <token>`. Errors are `{ success:false, message }`.

| Method & path | Who | Purpose |
|---|---|---|
| `POST /api/auth/register` · `POST /api/auth/login` · `GET /api/auth/me` | — / any | Auth. Register accepts optional `lat`,`lng`. NGOs require `organizationName`. |
| `PATCH /api/auth/me` | any | Profile, `foodPreferences`, `serviceRadiusKm`, saved location (`lat`,`lng`) or `clearLocation:true`. |
| `GET /api/donations` | any | Open donations only (not expired, stock left). Query: `category`, `lat`,`lng`, `radiusKm`, `sort=match\|distance\|expiry`. Falls back to the user's saved location. |
| `POST /api/donations` | donor | Create. Whole-number `quantity` 1–100000, expiry ≤ 14 days ahead, optional `lat`,`lng`,`locationSource`. |
| `GET /api/donations/mine` | any | Donor: own donations + all claims. NGO: donations it claimed from (own claims only). |
| `GET /api/donations/:id` | any | One donation (claims filtered by viewer). |
| `POST /api/donations/:id/claim` | ngo | `{ quantity, lat?, lng? }` – partial claim. Returns `claimId`. |
| `POST /api/donations/:id/claims/:claimId/verify-pickup` | donor of that donation | `{ otp }` → *picked_up*. |
| `POST …/claims/:claimId/regenerate-otp` | owning ngo | New code, resets attempts. |
| `POST …/claims/:claimId/deliver` | owning ngo | `{ deliveredQuantity?, note? }` → *delivered* (requires picked up). |
| `POST …/claims/:claimId/cancel` | owning ngo | `{ reason? }` – only before pickup; stock returns. |
| `POST …/claims/:claimId/location` | owning ngo | `{ lat, lng, accuracyMeters? }` share position (active claims). |
| `GET /api/history` | ngo | Rescue history. Query: `status`, `from`, `to`, `page`, `limit`. Includes lifetime impact. |
| `GET /api/dashboard/summary` | any | Role-specific impact summary (per unit). |

The old `PATCH /api/donations/:id/status` was **removed**: pickup now requires the OTP flow and delivery has its own endpoint.

### Statuses
- Donation: `available` → `partially_claimed` → `claimed` (nothing left to claim, claims in progress) → `completed` (≥1 delivered); or `expired`.
- Claim: `claimed` → `picked_up` → `delivered`; or `cancelled` / `expired`.
The status is always **recomputed** from the data when sent to clients (`services/donationLogic.js`), so it can't show stale values even if the sweeper is delayed.

## GPS architecture
```
Browser (navigator.geolocation)  ──►  { lat, lng }  ──►  API  ──►  GeoJSON Point [lng, lat] in MongoDB (2dsphere index)
                                                          │
                          services/geo.js ────────────────┤  validate • convert • haversine
                          services/geocoder.js ───────────┤  address → coords  (none | nominatim | add your own)
                          services/routing.js ────────────┘  distance + ETA    (straight_line | add OSRM/Google/Mapbox)
```
- **Today:** distances are straight-line (great-circle), labelled as such everywhere; ETA assumes `ASSUMED_SPEED_KMH` (default 25).
- **Radius filter** is done in the app with haversine (works on any MongoDB / Atlas tier). The `2dsphere` indexes on `donations.location` and `users.location` are already in place so you can switch to `$geoNear` / `$geoWithin` when listings grow.
- **Geocoding:** set `GEOCODER_PROVIDER=nominatim` to turn addresses into coordinates when the donor didn't pin a point. Failures never block a donation.
- **Routing:** implement `estimate(from,to)` in `services/routing.js` and set `ROUTING_PROVIDER` for real road distance/ETA.
- **Live tracking foundation:** NGOs can share a position on an active claim (`lastKnownLocation` + `locationTrail`, capped at 50 points); the donor sees the last shared point. Not yet built: automatic/background tracking, WebSocket push, map view, privacy auto-expiry of the trail.

## Tests
```bash
npm test                    # 16 unit tests, no database needed
npm run test:integration    # 12 end-to-end API tests, needs a real MongoDB (see below)
```
Integration tests use `TEST_MONGO_URI` (default `mongodb://127.0.0.1:27017/shareplate_test`) and **drop that database**. They cover: auth/validation/role guards, partial claims, sequential and 12-way concurrent overclaim, OTP success/failure/lock/regenerate, delivery with shortfall, cancel, expiry (query-time + sweeper, idempotence, picked-up-after-expiry), GPS distance/radius/sort, location sharing, history, impact, and cross-NGO data isolation.

## Verification status — please read
What **was** verified when this version was built:
- ✅ 16/16 unit tests pass (status rules, expiry overlay, OTP visibility/compare, match score, haversine, parsing, impact maths, geocoder with a mocked fetch).
- ✅ Server boots its routes; auth, 404 and malformed-JSON handling checked with no DB.
- ✅ Client production build succeeds; all pages rendered in headless Chrome against a stub API: no JavaScript errors, desktop and 390 px mobile layouts checked, horizontal-overflow bug fixed.

What was **not** verified (the build environment could not run MongoDB — its download host was blocked and a substitute database binary was not permitted):
- ⚠️ **All database-backed workflows have never been executed**: atomic claiming, OTP verification updates, delivery, cancel, the expiry sweeper, history and dashboard queries against real data. They are covered by `npm run test:integration`, which was written but **not run**. Run it first; if a test fails, it will point at a real bug rather than a flaky test.
- ⚠️ The browser UI was only exercised against fixed stub data, not the real API end-to-end; clicking through actions (claim, verify, deliver) against a live server is untested.
- ⚠️ Browser GPS (`navigator.geolocation`) was not exercised (needs a permission prompt/HTTPS or localhost). Nominatim geocoding was tested with a mocked fetch only.
- ⚠️ `2dsphere` index creation and `$geoNear` queries were never run (the app doesn't query with them yet).
- ⚠️ Google Fonts could not load in the build sandbox, so typography was seen with fallback fonts.

## Security & design notes
- Pickup OTPs are stored in plain text (6 digits, short-lived, hidden from every response except the owning NGO, 5-attempt lock). If you need stronger guarantees, store an HMAC and show the code only once.
- No rate limiting, email verification, refresh tokens or HTTPS enforcement yet — add before real-world use. Set strong secrets; the bundled `server/.env` is a development placeholder.
- Match score is a prioritisation aid; the meal figure is an estimate. This app does **not** certify food safety — donors must only share safely handled food.
- Quantities are whole numbers only. Distances are straight-line, not road distance.
- Deployment: use MongoDB Atlas; a deployed server cannot reach your local MongoDB. Configure production `CLIENT_URL` (comma-separated list allowed).

## Configuration (`server/.env`)
`PORT`, `MONGO_URI`, `JWT_SECRET` (required, ≥16 chars), `CLIENT_URL`, `EXPIRY_SWEEP_MS`, `GEOCODER_PROVIDER`, `GEOCODER_USER_AGENT`, `ROUTING_PROVIDER`, `ASSUMED_SPEED_KMH`, `MEALS_PER_KG`, `MEALS_PER_BOX`, `MEALS_PER_PACK`. See `.env.example`.

## Project layout
```
server/  app.js server.js  config/ middleware/ models/ routes/
         controllers/  auth • donation • claim (claim, OTP, deliver, cancel, location) • history • dashboard
         services/     donationLogic (pure rules) • impact • expiry • geo • geocoder • routing • donationService
         tests/        unit.test.js • integration.test.js
client/  src/pages (Landing Auth Dashboard Discover NewDonation History Profile)
         src/components src/hooks src/lib  ui.css (v2 styles on top of App.css)
```

## Bugs fixed from the previous build
- Server crashed on start: `myDonations` was exported but never defined.
- `getDonation` was declared twice.
- Donor dashboard double-counted delivered/active claims; impact mixed incompatible units.
- NGOs had no way to mark pickup/delivery in the UI; status updates affected only the first claim found.
- Partial claims used a pipeline update that created claims without ids and ignored expiry cleanup.
- `claimedBy`/`claimedAt` and donation-level statuses contradicted partial claims.
- Match score used only address text; expired-but-unclaimed rows were never settled; non-integer quantities were accepted at creation but not at claim.
- `datetime-local` min value used UTC (wrong near midnight in other timezones); invalid ObjectIds returned 500/400 inconsistently; malformed JSON returned 500; missing `JWT_SECRET` wasn't detected.

## Code0 usage record
Document only real Code0 usage. For each activity, record the prompt, what Code0 suggested, what you independently checked, and the outcome. Do not claim assistance or testing that did not occur.
