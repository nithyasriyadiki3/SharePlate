/**
 * Database-side helpers shared by controllers and the expiry sweeper.
 */
const Donation = require("../models/donation");
const { deriveStatus } = require("./donationLogic");

/** Re-derive and persist the donation's status mirror. Safe to call any time, any number of times. */
async function syncStatus(id, now = new Date()) {
  const d = await Donation.findById(id).lean();
  if (!d) return null;
  const status = deriveStatus(d, now);
  if (status !== d.status) await Donation.updateOne({ _id: id }, { $set: { status } });
  return status;
}

/** Older builds could leave remainingQuantity unset; make sure every document has it. Idempotent. */
async function migrateLegacyDonations() {
  const res = await Donation.collection.updateMany(
    { remainingQuantity: { $exists: false } },
    [{ $set: { remainingQuantity: "$quantity" } }]
  ).catch(async () => {
    // Fallback for servers without pipeline-update support.
    const docs = await Donation.find({ remainingQuantity: { $exists: false } }).select("quantity").lean();
    for (const d of docs) await Donation.updateOne({ _id: d._id }, { $set: { remainingQuantity: d.quantity } });
    return { modifiedCount: docs.length };
  });
  return res?.modifiedCount ?? 0;
}

module.exports = { syncStatus, migrateLegacyDonations };
