/**
 * End-to-end API tests against a REAL MongoDB.
 *   Run:  npm run test:integration
 *   DB:   TEST_MONGO_URI (default mongodb://127.0.0.1:27017/shareplate_test). The database is DROPPED at the start.
 */
process.env.JWT_SECRET = "integration-test-secret-1234567890";
process.env.NODE_ENV = "test";
const test = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const { createApp } = require("../app");
const Donation = require("../models/donation");
const User = require("../models/user");
const { settleExpiredDonations } = require("../services/expiry");

let server, base;
const U = {};
async function api(method, path, token, body) {
  const res = await fetch(base + path, { method, headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { status: res.status, body: await res.json() };
}
const future = (h) => new Date(Date.now() + h * 3600000).toISOString();
const donorBody = (o = {}) => ({ title: "Lunch boxes", category: "Prepared meals", quantity: 10, unit: "meals", pickupAddress: "Banjara Hills, Hyderabad", expiresAt: future(5), lat: 17.4126, lng: 78.4482, locationSource: "device", ...o });
async function register(name, role, extra = {}) {
  const r = await api("POST", "/api/auth/register", null, { name, email: `${name.replace(/\s/g, "").toLowerCase()}@t.io`, password: "secret123", role, organizationName: role === "ngo" ? `${name} Org` : "", ...extra });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return { token: r.body.token, id: r.body.user.id };
}
const makeDonation = async (o) => (await api("POST", "/api/donations", U.donor.token, donorBody(o))).body.donation;

test.before(async () => {
  await mongoose.connect(process.env.TEST_MONGO_URI || "mongodb://127.0.0.1:27017/shareplate_test");
  await mongoose.connection.dropDatabase();
  await Promise.all([User.init(), Donation.init()]);
  server = createApp().listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
  U.donor = await register("Donor One", "donor");
  U.donor2 = await register("Donor Two", "donor");
  U.ngoA = await register("Ngo Alpha", "ngo", { lat: 17.4, lng: 78.45, foodPreferences: ["Prepared meals"] });
  U.ngoB = await register("Ngo Beta", "ngo");
});
test.after(async () => { server?.close(); await mongoose.connection.dropDatabase(); await mongoose.disconnect(); });

test("auth: validation, profile location, role guards", async () => {
  assert.equal((await api("POST", "/api/auth/register", null, { name: "x", email: "x@t.io", password: "123", role: "donor" })).status, 400);
  assert.equal((await api("POST", "/api/auth/register", null, { name: "x", email: "x@t.io", password: "secret123", role: "ngo" })).status, 400);
  assert.equal((await api("POST", "/api/auth/login", null, { email: "ngoalpha@t.io", password: "bad" })).status, 401);
  const me = await api("GET", "/api/auth/me", U.ngoA.token);
  assert.deepEqual(me.body.user.location, { lat: 17.4, lng: 78.45 });
  const upd = await api("PATCH", "/api/auth/me", U.ngoB.token, { lat: 17.41, lng: 78.44, serviceRadiusKm: 10 });
  assert.equal(upd.body.user.serviceRadiusKm, 10);
  assert.equal((await api("PATCH", "/api/auth/me", U.ngoB.token, { lat: 999, lng: 0 })).status, 400);
  assert.equal((await api("GET", "/api/donations")).status, 401);
  assert.equal((await api("POST", "/api/donations", U.ngoA.token, donorBody())).status, 403);
  assert.equal((await api("GET", "/api/donations/not-an-id", U.donor.token)).status, 400);
});

test("donation creation validates quantity, expiry and coordinates", async () => {
  assert.equal((await api("POST", "/api/donations", U.donor.token, donorBody({ quantity: 2.5 }))).status, 400);
  assert.equal((await api("POST", "/api/donations", U.donor.token, donorBody({ expiresAt: future(-1) }))).status, 400);
  assert.equal((await api("POST", "/api/donations", U.donor.token, donorBody({ expiresAt: future(24 * 30) }))).status, 400);
  assert.equal((await api("POST", "/api/donations", U.donor.token, donorBody({ lat: 200 }))).status, 400);
  const ok = await api("POST", "/api/donations", U.donor.token, donorBody());
  assert.equal(ok.status, 201);
  assert.equal(ok.body.donation.remainingQuantity, 10);
  assert.equal(ok.body.donation.locationSource, "device");
  assert.equal(ok.body.donation.status, "available");
});

test("partial claiming + overclaim prevention (sequential)", async () => {
  const d = await makeDonation({ quantity: 10 });
  const a = await api("POST", `/api/donations/${d._id}/claim`, U.ngoA.token, { quantity: 4 });
  assert.equal(a.status, 201);
  assert.equal(a.body.donation.remainingQuantity, 6);
  assert.equal(a.body.donation.status, "partially_claimed");
  assert.match(a.body.donation.claims[0].pickupOtp, /^\d{6}$/);
  assert.ok(a.body.donation.claims[0].distanceKm >= 0);
  const over = await api("POST", `/api/donations/${d._id}/claim`, U.ngoB.token, { quantity: 7 });
  assert.equal(over.status, 409); assert.equal(over.body.available, 6);
  assert.equal((await api("POST", `/api/donations/${d._id}/claim`, U.ngoB.token, { quantity: 0 })).status, 400);
  assert.equal((await api("POST", `/api/donations/${d._id}/claim`, U.ngoB.token, { quantity: 1.5 })).status, 400);
  assert.equal((await api("POST", `/api/donations/${d._id}/claim`, U.ngoA.token, { quantity: 1 })).status, 409, "same NGO cannot hold two active claims");
  const b = await api("POST", `/api/donations/${d._id}/claim`, U.ngoB.token, { quantity: 6 });
  assert.equal(b.status, 201); assert.equal(b.body.donation.status, "claimed");
  assert.equal((await api("POST", `/api/donations/${d._id}/claim`, U.ngoB.token, { quantity: 1 })).status, 409);
  const listed = await api("GET", "/api/donations", U.ngoA.token);
  assert.ok(!listed.body.donations.some((x) => x._id === d._id), "fully claimed donation leaves the board");
});

test("overclaim prevention under concurrency: 12 parallel claims for 5 units", async () => {
  const d = await makeDonation({ quantity: 5 });
  const ngos = [];
  for (let i = 0; i < 12; i++) ngos.push(await register(`Race Ngo ${i}`, "ngo"));
  const results = await Promise.all(ngos.map((n) => api("POST", `/api/donations/${d._id}/claim`, n.token, { quantity: 1 })));
  const won = results.filter((r) => r.status === 201).length;
  assert.equal(won, 5, "exactly 5 claims succeed");
  const fresh = await Donation.findById(d._id).lean();
  assert.equal(fresh.remainingQuantity, 0);
  assert.equal(fresh.claims.reduce((s, c) => s + c.quantity, 0), 5);
});

test("OTP pickup verification, then delivery with shortfall; OTP never leaks to the donor", async () => {
  const d = await makeDonation({ quantity: 10 });
  const c = await api("POST", `/api/donations/${d._id}/claim`, U.ngoA.token, { quantity: 10 });
  const claim = c.body.donation.claims[0], otp = claim.pickupOtp;
  const base_ = `/api/donations/${d._id}/claims/${claim._id}`;
  const donorView = await api("GET", `/api/donations/${d._id}`, U.donor.token);
  assert.ok(!JSON.stringify(donorView.body).includes(otp), "donor response must not contain the OTP");
  assert.equal((await api("POST", `${base_}/deliver`, U.ngoA.token, {})).status, 409, "no delivery before pickup");
  assert.equal((await api("POST", `${base_}/verify-pickup`, U.donor2.token, { otp })).status, 403, "other donor");
  assert.equal((await api("POST", `${base_}/verify-pickup`, U.ngoA.token, { otp })).status, 403, "NGO cannot self-verify");
  assert.equal((await api("POST", `${base_}/verify-pickup`, U.donor.token, { otp: "12" })).status, 400);
  const wrong = otp === "000000" ? "111111" : "000000";
  const bad = await api("POST", `${base_}/verify-pickup`, U.donor.token, { otp: wrong });
  assert.equal(bad.status, 400); assert.equal(bad.body.attemptsLeft, 4);
  const good = await api("POST", `${base_}/verify-pickup`, U.donor.token, { otp });
  assert.equal(good.status, 200);
  assert.equal(good.body.donation.claims[0].status, "picked_up");
  assert.equal((await api("POST", `${base_}/verify-pickup`, U.donor.token, { otp })).status, 409, "cannot verify twice");
  assert.equal((await api("POST", `${base_}/deliver`, U.ngoB.token, {})).status, 404, "other NGO");
  assert.equal((await api("POST", `${base_}/deliver`, U.ngoA.token, { deliveredQuantity: 11 })).status, 400);
  const del = await api("POST", `${base_}/deliver`, U.ngoA.token, { deliveredQuantity: 8, note: "2 boxes spoiled" });
  assert.equal(del.status, 200);
  assert.equal(del.body.donation.claims[0].deliveredQuantity, 8);
  assert.equal(del.body.donation.status, "completed");
});

test("OTP lock after 5 wrong codes, regenerate unlocks, old code invalid", async () => {
  const d = await makeDonation({ quantity: 3 });
  const c = await api("POST", `/api/donations/${d._id}/claim`, U.ngoA.token, { quantity: 3 });
  const claim = c.body.donation.claims[0], otp = claim.pickupOtp;
  const base_ = `/api/donations/${d._id}/claims/${claim._id}`;
  const wrong = otp === "000000" ? "111111" : "000000";
  for (let i = 0; i < 5; i++) await api("POST", `${base_}/verify-pickup`, U.donor.token, { otp: wrong });
  const locked = await api("POST", `${base_}/verify-pickup`, U.donor.token, { otp });
  assert.equal(locked.status, 423, "even the right code is refused once locked");
  assert.equal((await api("POST", `${base_}/regenerate-otp`, U.ngoB.token, {})).status, 409, "other NGO cannot regenerate");
  const regen = await api("POST", `${base_}/regenerate-otp`, U.ngoA.token, {});
  assert.equal(regen.status, 200);
  const fresh = regen.body.donation.claims[0].pickupOtp;
  assert.equal(regen.body.donation.claims[0].otpLocked, false);
  if (fresh !== otp) assert.equal((await api("POST", `${base_}/verify-pickup`, U.donor.token, { otp })).status, 400);
  assert.equal((await api("POST", `${base_}/verify-pickup`, U.donor.token, { otp: fresh })).status, 200);
});

test("cancel returns stock to the board", async () => {
  const d = await makeDonation({ quantity: 6 });
  const c = await api("POST", `/api/donations/${d._id}/claim`, U.ngoA.token, { quantity: 6 });
  const cl = c.body.donation.claims[0];
  assert.equal((await api("POST", `/api/donations/${d._id}/claims/${cl._id}/cancel`, U.ngoB.token, {})).status, 404);
  const r = await api("POST", `/api/donations/${d._id}/claims/${cl._id}/cancel`, U.ngoA.token, { reason: "No vehicle" });
  assert.equal(r.status, 200);
  assert.equal(r.body.donation.remainingQuantity, 6);
  assert.equal(r.body.donation.status, "available");
  assert.equal((await api("POST", `/api/donations/${d._id}/claims/${cl._id}/cancel`, U.ngoA.token, {})).status, 409);
  assert.equal((await api("POST", `/api/donations/${d._id}/claim`, U.ngoB.token, { quantity: 6 })).status, 201);
});

test("automatic expiry: hidden from board, claim/pickup blocked, sweeper settles data", async () => {
  const d = await makeDonation({ quantity: 10 });
  const c = await api("POST", `/api/donations/${d._id}/claim`, U.ngoA.token, { quantity: 4 });
  const cl = c.body.donation.claims[0];
  const picked = await makeDonation({ quantity: 5, title: "Picked before expiry" });
  const pc = (await api("POST", `/api/donations/${picked._id}/claim`, U.ngoB.token, { quantity: 5 })).body.donation.claims[0];
  await api("POST", `/api/donations/${picked._id}/claims/${pc._id}/verify-pickup`, U.donor.token, { otp: pc.pickupOtp });

  await Donation.updateMany({ _id: { $in: [d._id, picked._id] } }, { $set: { expiresAt: new Date(Date.now() - 1000) } });   // time passes

  const board = await api("GET", "/api/donations", U.ngoA.token);
  assert.ok(!board.body.donations.some((x) => [d._id, picked._id].includes(x._id)), "expired donations are filtered out before any sweep");
  assert.equal((await api("POST", `/api/donations/${d._id}/claim`, U.ngoB.token, { quantity: 1 })).status, 410);
  assert.equal((await api("POST", `/api/donations/${d._id}/claims/${cl._id}/verify-pickup`, U.donor.token, { otp: cl.pickupOtp })).status, 410);
  const pre = await api("GET", `/api/donations/${d._id}`, U.donor.token);
  assert.equal(pre.body.donation.status, "expired"); assert.equal(pre.body.donation.claims[0].status, "expired");

  assert.ok(await settleExpiredDonations() >= 2);
  const s = await Donation.findById(d._id).lean();
  assert.equal(s.status, "expired"); assert.equal(s.remainingQuantity, 0); assert.equal(s.expiredQuantity, 6);
  assert.equal(s.claims[0].status, "expired"); assert.equal(s.claims[0].pickupOtp, null);
  await settleExpiredDonations();
  assert.equal((await Donation.findById(d._id).lean()).expiredQuantity, 6, "sweeping twice does not double count");
  const p = await Donation.findById(picked._id).lean();
  assert.equal(p.claims[0].status, "picked_up", "food already collected is not expired");
  const del = await api("POST", `/api/donations/${picked._id}/claims/${pc._id}/deliver`, U.ngoB.token, {});
  assert.equal(del.status, 200, "picked-up food can still be delivered after expiry");
});

test("GPS: distance, radius filter, sorting, unlocated donations", async () => {
  await Donation.deleteMany({});
  const near = await makeDonation({ title: "Near", lat: 17.401, lng: 78.451 });
  const mid = await makeDonation({ title: "Mid", lat: 17.45, lng: 78.5 });
  const far = await makeDonation({ title: "Far", lat: 28.6, lng: 77.2 });
  const none = await makeDonation({ title: "NoGPS", lat: undefined, lng: undefined, locationSource: undefined });
  assert.equal(none.location, null);

  const all = await api("GET", "/api/donations?sort=distance", U.ngoA.token);   // origin = saved profile location
  assert.equal(all.body.meta.originSource, "profile");
  assert.deepEqual(all.body.donations.map((x) => x.title), ["Near", "Mid", "Far", "NoGPS"]);
  assert.ok(all.body.donations[0].distanceKm < 1 && all.body.donations[0].estimatedTravelMinutes >= 1);
  assert.equal(all.body.donations[3].distanceKm, null);

  const r = await api("GET", "/api/donations?radiusKm=15", U.ngoA.token);
  assert.deepEqual(r.body.donations.map((x) => x.title), ["Near", "Mid"]);
  assert.equal(r.body.meta.excludedWithoutLocation, 1);
  const m = await api("GET", "/api/donations?lat=28.6&lng=77.2&radiusKm=5", U.ngoB.token);
  assert.deepEqual(m.body.donations.map((x) => x.title), ["Far"]);
  assert.equal((await api("GET", "/api/donations?radiusKm=5", U.ngoB.token)).status === 200, true, "ngoB saved a profile location earlier");
  const noOrigin = await register("No Origin Ngo", "ngo");
  assert.equal((await api("GET", "/api/donations?radiusKm=5", noOrigin.token)).status, 400);
  assert.equal((await api("GET", "/api/donations?lat=500&lng=1", U.ngoA.token)).status, 400);
  const byMatch = await api("GET", "/api/donations", U.ngoA.token);
  assert.equal(byMatch.body.donations[0].title, "Near");
  assert.ok(byMatch.body.donations[0].matchBreakdown.proximity > 0);
});

test("location sharing foundation: only owner NGO on active claim; donor sees it", async () => {
  const d = await makeDonation({ quantity: 2 });
  const cl = (await api("POST", `/api/donations/${d._id}/claim`, U.ngoA.token, { quantity: 2 })).body.donation.claims[0];
  const p = `/api/donations/${d._id}/claims/${cl._id}/location`;
  assert.equal((await api("POST", p, U.ngoA.token, { lat: 17.41, lng: 78.45, accuracyMeters: 12 })).status, 200);
  assert.equal((await api("POST", p, U.ngoB.token, { lat: 17.41, lng: 78.45 })).status, 409);
  assert.equal((await api("POST", p, U.ngoA.token, { lat: 99.9 })).status, 400);
  const v = await api("GET", `/api/donations/${d._id}`, U.donor.token);
  assert.equal(v.body.donation.claims[0].lastKnownLocation.lat, 17.41);
});

test("history + dashboard impact are accurate and per-role", async () => {
  await Donation.deleteMany({}); 
  const a = await makeDonation({ quantity: 10, title: "H1" });
  const b = await makeDonation({ quantity: 20, unit: "kg", title: "H2" });
  const c = await makeDonation({ quantity: 5, title: "H3" });
  const ca = (await api("POST", `/api/donations/${a._id}/claim`, U.ngoA.token, { quantity: 10 })).body.donation.claims[0];
  await api("POST", `/api/donations/${a._id}/claims/${ca._id}/verify-pickup`, U.donor.token, { otp: ca.pickupOtp });
  await api("POST", `/api/donations/${a._id}/claims/${ca._id}/deliver`, U.ngoA.token, { deliveredQuantity: 9 });
  const cb = (await api("POST", `/api/donations/${b._id}/claim`, U.ngoA.token, { quantity: 8 })).body.donation.claims[0];
  const cc = (await api("POST", `/api/donations/${c._id}/claim`, U.ngoA.token, { quantity: 5 })).body.donation.claims[0];
  await api("POST", `/api/donations/${c._id}/claims/${cc._id}/cancel`, U.ngoA.token, {});

  const h = await api("GET", "/api/history", U.ngoA.token);
  assert.equal(h.status, 200);
  assert.equal(h.body.pagination.total, 3);
  const h1 = h.body.history.find((x) => x.title === "H1");
  assert.equal(h1.status, "delivered"); assert.equal(h1.deliveredQuantity, 9); assert.equal(h1.shortfallQuantity, 1);
  assert.deepEqual(h1.events.map((e) => e.type), ["claimed", "picked_up", "delivered"]);
  assert.equal((await api("GET", "/api/history?status=cancelled", U.ngoA.token)).body.history.length, 1);
  assert.equal((await api("GET", "/api/history?status=bogus", U.ngoA.token)).status, 400);
  assert.equal((await api("GET", "/api/history", U.donor.token)).status, 403);
  assert.equal((await api("GET", "/api/history", U.ngoB.token)).body.pagination.total, 0, "no leakage between NGOs");

  const s = (await api("GET", "/api/dashboard/summary", U.ngoA.token)).body.summary;
  assert.equal(s.byUnit.meals.delivered, 9);
  assert.equal(s.byUnit.meals.notDelivered, 1);
  assert.equal(s.byUnit.kg.awaitingPickup, 8);
  assert.equal(s.claims.total, 3); assert.equal(s.claims.cancelled, 1);
  assert.equal(s.estimatedMealsRescued, 9);
  const ds = (await api("GET", "/api/dashboard/summary", U.donor.token)).body.summary;
  assert.equal(ds.donations.total, 3);
  assert.equal(ds.byUnit.meals.delivered, 9);
  assert.equal(ds.byUnit.kg.listed, 20);
  assert.equal(ds.byUnit.kg.available, 12);
});

test("/mine returns role-appropriate data and never another NGO's claims", async () => {
  const mineDonor = await api("GET", "/api/donations/mine", U.donor.token);
  assert.ok(mineDonor.body.donations.length >= 3);
  const mineB = await api("GET", "/api/donations/mine", U.ngoB.token);
  assert.equal(mineB.body.donations.length, 0);
  const mineA = await api("GET", "/api/donations/mine", U.ngoA.token);
  for (const d of mineA.body.donations) for (const c of d.claims) assert.equal(String(c.ngo._id || c.ngo), U.ngoA.id);
});
