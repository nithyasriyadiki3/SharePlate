/**
 * Automatic expiry.
 *
 * Correctness does NOT depend on this sweeper: every claim / pickup / listing query also checks
 * `expiresAt` against the server clock, and API responses overlay the expired state. The sweeper makes the
 * stored data tell the same story (claims marked expired, unclaimed quantity moved to expiredQuantity,
 * status mirror updated, activity logged) so reports and indexes stay accurate.
 *
 * Rules when a donation's expiresAt passes:
 *  - unclaimed remainder           -> expiredQuantity (remainingQuantity becomes 0)
 *  - claims still "claimed"        -> "expired" (food was never collected in time)
 *  - claims already "picked_up"    -> untouched; the NGO already has the food and can still confirm delivery
 *  - delivered / cancelled claims  -> untouched
 */
const Donation = require("../models/donation");
const { syncStatus } = require("./donationService");

async function settleDonation(donation, now) {
  const id = donation._id;

  // 1) expire un-collected claims atomically (conditional on still being "claimed")
  const hasUncollected = (donation.claims || []).some((c) => c.status === "claimed");
  if (hasUncollected) {
    await Donation.updateOne(
      { _id: id, expiresAt: { $lte: now }, "claims.status": "claimed" },
      {
        $set: { "claims.$[c].status": "expired", "claims.$[c].expiredAt": now, "claims.$[c].pickupOtp": null },
        $push: {
          "claims.$[c].events": { type: "expired", note: "Pickup window closed before collection", at: now },
          activity: { action: "Claim expired", note: "Donation expired before pickup", byName: "System", at: now }
        }
      },
      { arrayFilters: [{ "c.status": "claimed" }] }
    );
  }

  // 2) move the unclaimed remainder to expiredQuantity (conditional on the value we read, so it can't double count)
  const remaining = donation.remainingQuantity ?? donation.quantity;
  if (remaining > 0) {
    await Donation.updateOne(
      { _id: id, expiresAt: { $lte: now }, remainingQuantity: remaining },
      {
        $inc: { expiredQuantity: remaining, remainingQuantity: -remaining },
        $push: { activity: { action: "Donation expired", note: `${remaining} ${donation.unit} went unclaimed`, byName: "System", at: now } }
      }
    );
  }

  await syncStatus(id, now);
}

/** Settle every donation whose time has run out. Returns how many were processed. */
async function settleExpiredDonations(now = new Date()) {
  const candidates = await Donation.find({
    expiresAt: { $lte: now },
    status: { $in: ["available", "partially_claimed", "claimed"] }
  }).lean();
  let processed = 0;
  for (const d of candidates) {
    try { await settleDonation(d, now); processed++; }
    catch (err) { console.error(`Expiry settle failed for ${d._id}:`, err.message); }
  }
  return processed;
}

let timer = null;
function startExpirySweeper(intervalMs = Number(process.env.EXPIRY_SWEEP_MS) || 60000) {
  if (timer) return timer;
  const run = () => settleExpiredDonations().catch((e) => console.error("Expiry sweep failed:", e.message));
  run();
  timer = setInterval(run, intervalMs);
  timer.unref?.();
  return timer;
}
function stopExpirySweeper() { if (timer) clearInterval(timer); timer = null; }

module.exports = { settleExpiredDonations, startExpirySweeper, stopExpirySweeper };
