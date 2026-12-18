const Donation = require("../models/donation");
const { effectiveClaimStatus, idOf, CLAIM_STATUSES } = require("../services/donationLogic");
const { buildImpact } = require("../services/impact");
const { fromPoint } = require("../services/geo");

/** NGO rescue history: every claim the NGO ever made, with timestamps, outcome and a per-claim timeline. */
async function ngoHistory(req, res) {
  try {
    const now = new Date();
    const docs = await Donation.find({ "claims.ngo": req.user._id })
      .populate("donor", "name organizationName address phone").lean();

    const items = [];
    for (const d of docs) {
      for (const c of d.claims) {
        if (idOf(c.ngo) !== idOf(req.user._id)) continue;
        const status = effectiveClaimStatus(c, d, now);
        const delivered = status === "delivered" ? (c.deliveredQuantity ?? c.quantity) : 0;
        items.push({
          claimId: c._id, donationId: d._id, title: d.title, category: d.category, unit: d.unit,
          donor: d.donor, pickupAddress: d.pickupAddress, pickupLocation: fromPoint(d.location),
          quantity: c.quantity, status, deliveredQuantity: status === "delivered" ? delivered : null,
          shortfallQuantity: status === "delivered" ? c.quantity - delivered : 0,
          distanceKm: c.distanceKm ?? null,
          claimedAt: c.claimedAt, pickedUpAt: c.pickedUpAt || null, deliveredAt: c.deliveredAt || null,
          cancelledAt: c.cancelledAt || null, expiredAt: c.expiredAt || (status === "expired" ? d.expiresAt : null),
          deliveryNote: c.deliveryNote || "", events: c.events || []
        });
      }
    }
    items.sort((a, b) => new Date(b.claimedAt) - new Date(a.claimedAt));

    const { status, from, to } = req.query;
    if (status && !CLAIM_STATUSES.includes(status)) return res.status(400).json({ success: false, message: "Unknown status filter" });
    const fromDate = from ? new Date(from) : null;
    const toDate = to ? new Date(to) : null;
    if ((fromDate && isNaN(fromDate)) || (toDate && isNaN(toDate))) return res.status(400).json({ success: false, message: "Invalid date filter" });
    if (toDate) toDate.setHours(23, 59, 59, 999);

    const filtered = items.filter((i) =>
      (!status || i.status === status) &&
      (!fromDate || new Date(i.claimedAt) >= fromDate) &&
      (!toDate || new Date(i.claimedAt) <= toDate));

    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 20));
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    res.json({
      success: true,
      history: filtered.slice((page - 1) * limit, page * limit),
      pagination: { page, limit, total: filtered.length, pages: Math.max(1, Math.ceil(filtered.length / limit)) },
      impact: buildImpact(docs, req.user, now)   // always lifetime totals, regardless of filters
    });
  } catch (error) {
    console.error("History error:", error);
    res.status(500).json({ success: false, message: "Could not load rescue history" });
  }
}

module.exports = { ngoHistory };
