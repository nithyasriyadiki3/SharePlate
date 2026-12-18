/**
 * Impact tracking — one place, one set of rules, so numbers can't drift between screens.
 *
 *  VERIFIED   = quantities an NGO confirmed as delivered (claim.deliveredQuantity), grouped by unit.
 *               Units are never added together (kg and meals are different things).
 *  ESTIMATE   = "meals equivalent", converting non-meal units with configurable assumptions.
 *               Always labelled as an estimate in the UI.
 *
 * Every claim is counted exactly once, using its effective status.
 */
const { idOf, effectiveClaimStatus, isExpired } = require("./donationLogic");

const MEALS_PER_UNIT = {
  meals: 1,
  kg: Number(process.env.MEALS_PER_KG) || 4,
  boxes: Number(process.env.MEALS_PER_BOX) || 10,
  packs: Number(process.env.MEALS_PER_PACK) || 4
};

const emptyUnit = () => ({ listed: 0, available: 0, awaitingPickup: 0, inTransit: 0, delivered: 0, notDelivered: 0 });
const emptyClaims = () => ({ total: 0, awaitingPickup: 0, inTransit: 0, delivered: 0, cancelled: 0, expired: 0, active: 0 });

function bucket(map, unit) {
  if (!map[unit]) map[unit] = emptyUnit();
  return map[unit];
}

function mealsEstimate(byUnit) {
  return Math.round(Object.entries(byUnit).reduce((sum, [unit, v]) => sum + v.delivered * (MEALS_PER_UNIT[unit] ?? 1), 0));
}

/**
 * @param donations lean donation docs
 * @param viewer    {_id, role}
 *  - NGO:   counts only that NGO's claims.
 *  - donor: counts the donor's own donations (all claims on them).
 */
function buildImpact(donations, viewer, now = new Date()) {
  const viewerId = idOf(viewer._id || viewer.id);
  const isDonor = viewer.role === "donor";
  const byUnit = {};
  const claims = emptyClaims();
  let donationCount = 0;
  let openDonations = 0;

  for (const d of donations) {
    const u = bucket(byUnit, d.unit);
    const expired = isExpired(d, now);
    const relevant = (d.claims || []).filter((c) => isDonor || idOf(c.ngo) === viewerId);

    if (isDonor) {
      donationCount++;
      u.listed += d.quantity;
      const unclaimedLapsed = (d.expiredQuantity || 0) + (expired ? Math.max(0, d.remainingQuantity || 0) : 0);
      u.notDelivered += unclaimedLapsed;
      if (!expired && (d.remainingQuantity ?? d.quantity) > 0) {
        u.available += d.remainingQuantity ?? d.quantity;
        openDonations++;
      }
    }

    for (const c of relevant) {
      const status = effectiveClaimStatus(c, d, now);
      if (status === "cancelled") { claims.cancelled++; claims.total++; continue; }
      claims.total++;
      if (status === "claimed") { claims.awaitingPickup++; claims.active++; u.awaitingPickup += c.quantity; }
      else if (status === "picked_up") { claims.inTransit++; claims.active++; u.inTransit += c.quantity; }
      else if (status === "delivered") {
        claims.delivered++;
        const delivered = c.deliveredQuantity ?? c.quantity;
        u.delivered += delivered;
        u.notDelivered += Math.max(0, c.quantity - delivered); // shortfall reported by the NGO at delivery
      } else if (status === "expired") { claims.expired++; u.notDelivered += c.quantity; }
    }
  }

  // Drop empty unit buckets so the UI only shows units that matter.
  for (const unit of Object.keys(byUnit)) {
    if (Object.values(byUnit[unit]).every((v) => v === 0)) delete byUnit[unit];
  }

  return {
    role: viewer.role,
    donations: isDonor ? { total: donationCount, open: openDonations } : undefined,
    claims,
    byUnit,
    estimatedMealsRescued: mealsEstimate(byUnit),
    assumptions: { mealsPerUnit: MEALS_PER_UNIT, note: "Delivered quantities are NGO-confirmed; the meals figure is an estimate using these per-unit assumptions." }
  };
}

module.exports = { buildImpact, mealsEstimate, MEALS_PER_UNIT };
