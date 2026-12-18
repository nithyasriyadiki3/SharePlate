/**
 * Pure business rules for donations. No database access in this file, so everything here is unit-testable.
 */
const crypto = require("crypto");
const { haversineKm, roundKm, fromPoint } = require("./geo");

const OTP_MAX_ATTEMPTS = 5;
const ACTIVE_CLAIM_STATUSES = ["claimed", "picked_up"];
const DONATION_STATUSES = ["available", "partially_claimed", "claimed", "completed", "expired"];
const CLAIM_STATUSES = ["claimed", "picked_up", "delivered", "cancelled", "expired"];

const idOf = (v) => String(v && v._id ? v._id : v);
const isExpired = (donation, now = new Date()) => new Date(donation.expiresAt).getTime() <= now.getTime();

/** Quantity that can still be claimed right now (0 once the donation has expired). */
function availableQuantity(donation, now = new Date()) {
  if (isExpired(donation, now)) return 0;
  return Math.max(0, donation.remainingQuantity ?? donation.quantity ?? 0);
}

/** Claim status as users should see it: an un-collected claim past the expiry is "expired" even before the sweeper runs. */
function effectiveClaimStatus(claim, donation, now = new Date()) {
  if (claim.status === "claimed" && isExpired(donation, now)) return "expired";
  return claim.status;
}

/**
 * Single source of truth for the donation-level status.
 *  available          open, nothing claimed yet
 *  partially_claimed  open, some quantity claimed, some still available
 *  claimed            no quantity left to claim (or expired) but at least one claim is still in progress
 *  completed          nothing in progress and at least one claim delivered
 *  expired            nothing in progress, nothing delivered, and the listing time has passed
 */
function deriveStatus(donation, now = new Date()) {
  const claims = (donation.claims || []).map((c) => ({ ...c, status: effectiveClaimStatus(c, donation, now) }));
  const expired = isExpired(donation, now);
  const remaining = donation.remainingQuantity ?? donation.quantity ?? 0;

  if (!expired && remaining > 0) {
    return claims.some((c) => c.status !== "cancelled") ? "partially_claimed" : "available";
  }
  if (claims.some((c) => ACTIVE_CLAIM_STATUSES.includes(c.status))) return "claimed";
  if (claims.some((c) => c.status === "delivered")) return "completed";
  return expired ? "expired" : "available";
}

function generateOtp() {
  return String(crypto.randomInt(100000, 1000000));
}

function otpMatches(expected, supplied) {
  const a = Buffer.from(String(expected ?? ""));
  const b = Buffer.from(String(supplied ?? "").trim());
  return a.length === b.length && a.length > 0 && crypto.timingSafeEqual(a, b);
}

/** Straight-line distance bands -> points. Max total score is exactly 100. */
function proximityPoints(km) {
  if (km === null || km === undefined) return 0;
  if (km <= 2) return 35;
  if (km <= 5) return 28;
  if (km <= 10) return 20;
  if (km <= 25) return 10;
  if (km <= 50) return 4;
  return 0;
}

/**
 * Transparent match score (0-100) with a breakdown the UI can show.
 *   base 30 + food preference 0-20 + expiry urgency 0-15 + proximity 0-35
 * When no GPS distance is available, a plain address-text match gives up to +10 instead (clearly flagged).
 */
function matchScore(donation, ngo, distanceKm, now = new Date()) {
  const prefs = ngo.foodPreferences || [];
  const preference = !prefs.length ? 10 : prefs.includes(donation.category) ? 20 : 0;
  const hoursLeft = (new Date(donation.expiresAt) - now) / 3600000;
  const urgency = hoursLeft <= 4 ? 15 : hoursLeft <= 12 ? 10 : hoursLeft <= 24 ? 5 : 0;
  const proximity = proximityPoints(distanceKm);
  const hasDistance = distanceKm !== null && distanceKm !== undefined;
  const addressText = !hasDistance && ngo.address && donation.pickupAddress &&
    donation.pickupAddress.toLowerCase().includes(ngo.address.toLowerCase()) ? 10 : 0;
  const breakdown = { base: 30, preference, urgency, proximity, addressText };
  return { score: Math.min(100, Object.values(breakdown).reduce((a, b) => a + b, 0)), breakdown };
}

/** Distance (km, 1dp) from an origin {lat,lng} to a donation, or null when either side has no coordinates. */
function distanceToDonation(origin, donation) {
  const target = fromPoint(donation.location);
  if (!origin || !target) return null;
  return roundKm(haversineKm(origin, target));
}

/**
 * Build the API representation of one claim for a given viewer.
 * The pickup OTP is only ever included for the NGO that owns the claim.
 */
function serializeClaim(claim, donation, viewer, now = new Date()) {
  const c = typeof claim.toObject === "function" ? claim.toObject() : { ...claim };
  const status = effectiveClaimStatus(c, donation, now);
  const ownerId = idOf(c.ngo);
  const isOwner = viewer && viewer.role === "ngo" && ownerId === idOf(viewer._id || viewer.id);
  const out = {
    _id: c._id, ngo: c.ngo, quantity: c.quantity, status,
    claimedAt: c.claimedAt, pickedUpAt: c.pickedUpAt || null, deliveredAt: c.deliveredAt || null,
    cancelledAt: c.cancelledAt || null, expiredAt: c.expiredAt || (status === "expired" ? donation.expiresAt : null),
    deliveredQuantity: c.deliveredQuantity ?? null, deliveryNote: c.deliveryNote || "",
    distanceKm: c.distanceKm ?? null, events: c.events || [],
    lastKnownLocation: c.lastKnownLocation && c.lastKnownLocation.point
      ? { ...fromPoint(c.lastKnownLocation.point), at: c.lastKnownLocation.at, accuracyMeters: c.lastKnownLocation.accuracyMeters ?? null }
      : null
  };
  if (isOwner && status === "claimed") {
    out.pickupOtp = c.pickupOtp;
    out.otpAttempts = c.otpAttempts || 0;
    out.otpLocked = (c.otpAttempts || 0) >= OTP_MAX_ATTEMPTS;
  }
  return out;
}

/**
 * Build the API representation of a donation for a viewer.
 *  - donor owner: every claim (never the OTP)
 *  - NGO: only its own claims (with its OTP)
 *  - anyone else / list views: no claims
 */
function serializeDonation(doc, viewer, opts = {}) {
  const now = opts.now || new Date();
  const d = typeof doc.toObject === "function" ? doc.toObject() : { ...doc };
  const expired = isExpired(d, now);
  const donorId = idOf(d.donor);
  const viewerId = viewer ? idOf(viewer._id || viewer.id) : null;
  const isDonorOwner = viewer && viewer.role === "donor" && donorId === viewerId;

  let claims = [];
  if (opts.includeClaims !== false && viewer) {
    if (isDonorOwner) claims = d.claims || [];
    else if (viewer.role === "ngo") claims = (d.claims || []).filter((c) => idOf(c.ngo) === viewerId);
  }
  const allClaims = d.claims || [];
  const lapsedFromClaims = allClaims
    .filter((c) => effectiveClaimStatus(c, d, now) === "expired")
    .reduce((s, c) => s + c.quantity, 0);

  const out = {
    _id: d._id, title: d.title, description: d.description, category: d.category,
    quantity: d.quantity, unit: d.unit,
    remainingQuantity: expired ? 0 : Math.max(0, d.remainingQuantity ?? d.quantity),
    availableQuantity: availableQuantity(d, now),
    // unclaimed food that ran out of time (settled value + not-yet-settled remainder)
    expiredQuantity: (d.expiredQuantity || 0) + (expired ? Math.max(0, d.remainingQuantity || 0) : 0),
    uncollectedClaimQuantity: lapsedFromClaims,
    pickupAddress: d.pickupAddress, pickupNotes: d.pickupNotes, expiresAt: d.expiresAt,
    isExpired: expired, status: deriveStatus(d, now), donor: d.donor,
    location: fromPoint(d.location), locationSource: d.locationSource || "none",
    createdAt: d.createdAt, updatedAt: d.updatedAt,
    claims: claims.map((c) => serializeClaim(c, d, viewer, now))
  };
  if (isDonorOwner || opts.includeActivity) out.activity = d.activity || [];
  if (opts.matchScore !== undefined) out.matchScore = opts.matchScore;
  if (opts.matchBreakdown) out.matchBreakdown = opts.matchBreakdown;
  if (opts.distanceKm !== undefined) out.distanceKm = opts.distanceKm;
  if (opts.estimatedTravelMinutes !== undefined) out.estimatedTravelMinutes = opts.estimatedTravelMinutes;
  return out;
}

module.exports = {
  OTP_MAX_ATTEMPTS, ACTIVE_CLAIM_STATUSES, DONATION_STATUSES, CLAIM_STATUSES,
  idOf, isExpired, availableQuantity, effectiveClaimStatus, deriveStatus,
  generateOtp, otpMatches, proximityPoints, matchScore, distanceToDonation, serializeClaim, serializeDonation
};
