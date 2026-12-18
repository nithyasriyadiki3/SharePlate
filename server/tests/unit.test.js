// Pure-logic tests: no database needed.  Run: npm test
process.env.JWT_SECRET = "unit-test-secret-1234567890";
const test = require("node:test");
const assert = require("node:assert/strict");
const geo = require("../services/geo");
const L = require("../services/donationLogic");
const { buildImpact } = require("../services/impact");
const { geocodeAddress } = require("../services/geocoder");
const { estimateTravel } = require("../services/routing");

const NOW = new Date("2026-06-01T12:00:00Z");
const hrs = (h) => new Date(NOW.getTime() + h * 3600000);
const oid = (n) => String(n).padStart(24, "0");
const base = (o = {}) => ({ _id: oid(1), donor: oid(100), title: "t", category: "Bakery", unit: "meals", quantity: 10, remainingQuantity: 10, expiredQuantity: 0, expiresAt: hrs(5), pickupAddress: "Banjara Hills, Hyderabad", claims: [], ...o });
const claim = (o = {}) => ({ _id: oid(9), ngo: oid(200), quantity: 4, status: "claimed", pickupOtp: "123456", otpAttempts: 0, events: [], ...o });

test("geo: haversine known distances", () => {
  const delhi = { lat: 28.6139, lng: 77.209 }, mumbai = { lat: 19.076, lng: 72.8777 };
  const d = geo.haversineKm(delhi, mumbai);
  assert.ok(d > 1140 && d < 1160, `Delhi-Mumbai ~1148km, got ${d}`);
  assert.equal(geo.haversineKm(delhi, delhi), 0);
  assert.equal(geo.roundKm(1.2499), 1.2);
});
test("geo: parseLatLng validation, zero is valid", () => {
  assert.deepEqual(geo.parseLatLng({}), { provided: false });
  assert.deepEqual(geo.parseLatLng({ lat: "", lng: "" }), { provided: false });
  assert.equal(geo.parseLatLng({ lat: 12 }).ok, false);
  assert.equal(geo.parseLatLng({ lat: 91, lng: 0 }).ok, false);
  assert.equal(geo.parseLatLng({ lat: "abc", lng: 1 }).ok, false);
  const z = geo.parseLatLng({ lat: 0, lng: 0 });
  assert.ok(z.ok && z.lat === 0 && z.lng === 0);
  const nested = geo.parseLatLng({ location: { lat: "17.4", lng: "78.4" } });
  assert.ok(nested.ok && nested.lat === 17.4);
});
test("geo: GeoJSON round trip is [lng,lat]", () => {
  const p = geo.toPoint(17.4, 78.4);
  assert.deepEqual(p.coordinates, [78.4, 17.4]);
  assert.deepEqual(geo.fromPoint(p), { lat: 17.4, lng: 78.4 });
  assert.equal(geo.fromPoint(null), null);
});

test("status: available -> partially_claimed -> claimed -> completed", () => {
  assert.equal(L.deriveStatus(base(), NOW), "available");
  assert.equal(L.deriveStatus(base({ remainingQuantity: 6, claims: [claim()] }), NOW), "partially_claimed");
  assert.equal(L.deriveStatus(base({ remainingQuantity: 0, claims: [claim({ quantity: 10 })] }), NOW), "claimed");
  assert.equal(L.deriveStatus(base({ remainingQuantity: 0, claims: [claim({ quantity: 10, status: "delivered" })] }), NOW), "completed");
});
test("status: cancelled claim returns donation to available", () => {
  assert.equal(L.deriveStatus(base({ remainingQuantity: 10, claims: [claim({ status: "cancelled" })] }), NOW), "available");
});
test("expiry: unclaimed donation expires; availableQuantity is 0", () => {
  const d = base({ expiresAt: hrs(-1) });
  assert.equal(L.deriveStatus(d, NOW), "expired");
  assert.equal(L.availableQuantity(d, NOW), 0);
});
test("expiry: un-collected claim shows as expired, picked-up claim stays in progress", () => {
  const d = base({ expiresAt: hrs(-1), remainingQuantity: 0, claims: [claim({ _id: oid(1) }), claim({ _id: oid(2), status: "picked_up" })] });
  assert.equal(L.effectiveClaimStatus(d.claims[0], d, NOW), "expired");
  assert.equal(L.effectiveClaimStatus(d.claims[1], d, NOW), "picked_up");
  assert.equal(L.deriveStatus(d, NOW), "claimed");
  const only = base({ expiresAt: hrs(-1), remainingQuantity: 0, claims: [claim()] });
  assert.equal(L.deriveStatus(only, NOW), "expired");
});

test("otp: 6 digits, constant-time compare", () => {
  for (let i = 0; i < 200; i++) assert.match(L.generateOtp(), /^[1-9]\d{5}$/);
  assert.ok(L.otpMatches("123456", "123456"));
  assert.ok(L.otpMatches("123456", " 123456 "));
  assert.ok(!L.otpMatches("123456", "123457"));
  assert.ok(!L.otpMatches("123456", "12345"));
  assert.ok(!L.otpMatches(null, ""));
});

test("matchScore: proximity dominates, breakdown sums, capped at 100", () => {
  const ngo = { foodPreferences: ["Bakery"], address: "" };
  const d = base({ expiresAt: hrs(3) });
  const near = L.matchScore(d, ngo, 1, NOW), far = L.matchScore(d, ngo, 60, NOW);
  assert.equal(near.score, 30 + 20 + 15 + 35);
  assert.equal(near.score, 100);
  assert.ok(near.score > far.score);
  assert.equal(far.breakdown.proximity, 0);
  assert.equal(L.proximityPoints(null), 0);
});
test("matchScore: address-text fallback only when no distance", () => {
  const ngo = { foodPreferences: [], address: "banjara hills" };
  const d = base();
  assert.equal(L.matchScore(d, ngo, null, NOW).breakdown.addressText, 10);
  assert.equal(L.matchScore(d, ngo, 3, NOW).breakdown.addressText, 0);
});

test("serialize: OTP visible only to the owning NGO while claimed", () => {
  const d = base({ remainingQuantity: 6, claims: [claim()] });
  const owner = { _id: oid(200), role: "ngo" }, otherNgo = { _id: oid(201), role: "ngo" }, donor = { _id: oid(100), role: "donor" }, otherDonor = { _id: oid(101), role: "donor" };
  assert.equal(L.serializeDonation(d, owner, { now: NOW }).claims[0].pickupOtp, "123456");
  assert.equal(L.serializeDonation(d, otherNgo, { now: NOW }).claims.length, 0);
  const dv = L.serializeDonation(d, donor, { now: NOW });
  assert.equal(dv.claims.length, 1); assert.ok(!("pickupOtp" in dv.claims[0]));
  assert.equal(L.serializeDonation(d, otherDonor, { now: NOW }).claims.length, 0);
  assert.ok(!JSON.stringify(L.serializeDonation(d, donor, { now: NOW })).includes("123456"));
  const picked = base({ claims: [claim({ status: "picked_up" })] });
  assert.ok(!("pickupOtp" in L.serializeDonation(picked, owner, { now: NOW }).claims[0]));
});
test("serialize: list view hides claims; expired shows lapsed quantity", () => {
  const d = base({ expiresAt: hrs(-1), remainingQuantity: 6, claims: [claim()] });
  const out = L.serializeDonation(d, { _id: oid(200), role: "ngo" }, { includeClaims: false, now: NOW });
  assert.equal(out.claims.length, 0);
  assert.equal(out.availableQuantity, 0);
  assert.equal(out.expiredQuantity, 6);
  assert.equal(out.uncollectedClaimQuantity, 4);
  assert.equal(out.status, "expired");
});

test("impact (NGO): counts only own claims, once each, by unit", () => {
  const ngo = { _id: oid(200), role: "ngo" };
  const ds = [
    base({ _id: oid(1), unit: "meals", remainingQuantity: 0, claims: [claim({ status: "delivered", quantity: 10, deliveredQuantity: 8 }), claim({ _id: oid(8), ngo: oid(201), quantity: 5, status: "delivered" })] }),
    base({ _id: oid(2), unit: "kg", claims: [claim({ quantity: 3, status: "picked_up" })] }),
    base({ _id: oid(3), unit: "kg", claims: [claim({ quantity: 2, status: "claimed" })] }),
    base({ _id: oid(4), unit: "meals", claims: [claim({ quantity: 6, status: "cancelled" })] }),
    base({ _id: oid(5), unit: "meals", expiresAt: hrs(-2), claims: [claim({ quantity: 7, status: "claimed" })] })
  ];
  const r = buildImpact(ds, ngo, NOW);
  assert.equal(r.byUnit.meals.delivered, 8);
  assert.equal(r.byUnit.meals.notDelivered, 2 + 7);
  assert.equal(r.byUnit.kg.inTransit, 3);
  assert.equal(r.byUnit.kg.awaitingPickup, 2);
  assert.deepEqual(r.claims, { total: 5, awaitingPickup: 1, inTransit: 1, delivered: 1, cancelled: 1, expired: 1, active: 2 });
  assert.equal(r.estimatedMealsRescued, 8);
});
test("impact (donor): listed/available/lapsed per unit", () => {
  const donor = { _id: oid(100), role: "donor" };
  const ds = [
    base({ quantity: 20, remainingQuantity: 5, claims: [claim({ quantity: 15, status: "delivered" })] }),
    base({ _id: oid(2), quantity: 10, remainingQuantity: 10, expiresAt: hrs(-1) })
  ];
  const r = buildImpact(ds, donor, NOW);
  assert.equal(r.byUnit.meals.listed, 30);
  assert.equal(r.byUnit.meals.available, 5);
  assert.equal(r.byUnit.meals.delivered, 15);
  assert.equal(r.byUnit.meals.notDelivered, 10);
  assert.deepEqual(r.donations, { total: 2, open: 1 });
});

test("geocoder: none provider never calls fetch; nominatim parses; failures return null", async () => {
  let called = 0;
  assert.equal(await geocodeAddress("x", { provider: "none", fetchImpl: () => { called++; } }), null);
  assert.equal(called, 0);
  const ok = await geocodeAddress("x", { provider: "nominatim", fetchImpl: async () => ({ ok: true, json: async () => [{ lat: "17.4", lon: "78.4" }] }) });
  assert.deepEqual(ok, { lat: 17.4, lng: 78.4, source: "geocoded" });
  assert.equal(await geocodeAddress("x", { provider: "nominatim", fetchImpl: async () => { throw new Error("net"); } }), null);
  assert.equal(await geocodeAddress("x", { provider: "nominatim", fetchImpl: async () => ({ ok: true, json: async () => [] }) }), null);
});
test("routing: straight-line estimate is labelled as not road distance", async () => {
  const r = await estimateTravel({ lat: 17.4, lng: 78.4 }, { lat: 17.45, lng: 78.4 });
  assert.equal(r.isRoadDistance, false); assert.equal(r.method, "straight_line");
  assert.ok(r.distanceKm > 5 && r.durationMinutes >= 1);
});
