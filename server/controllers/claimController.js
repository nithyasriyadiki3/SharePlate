const mongoose = require("mongoose");
const Donation = require("../models/donation");
const { parseLatLng, toPoint, fromPoint } = require("../services/geo");
const { syncStatus } = require("../services/donationService");
const { OTP_MAX_ATTEMPTS, generateOtp, otpMatches, serializeDonation, serializeClaim, idOf, distanceToDonation } = require("../services/donationLogic");

const fail = (res, code, message, extra = {}) => res.status(code).json({ success: false, message, ...extra });
const aid = (claimId) => new mongoose.Types.ObjectId(claimId);
const arrayFilter = (claimId) => [{ "c._id": aid(claimId) }];

async function reload(id, viewer) {
  const d = await Donation.findById(id)
    .populate("donor", "name organizationName address")
    .populate("claims.ngo", "name organizationName phone").lean();
  return d && serializeDonation(d, viewer);
}

/**
 * Partial claim. ONE atomic conditional update both checks and reserves stock, so two NGOs racing for the
 * last units can never overclaim: the filter requires remainingQuantity >= requested and a future expiry,
 * and $inc takes the stock in the same operation.
 */
async function claimDonation(req, res) {
  try {
    const qty = Number(req.body.quantity);
    if (!Number.isInteger(qty) || qty < 1) return fail(res, 400, "Please enter a valid whole-number quantity");

    const origin = parseLatLng(req.body);
    if (origin.provided && !origin.ok) return fail(res, 400, origin.error);
    const originLL = origin.ok ? { lat: origin.lat, lng: origin.lng } : fromPoint(req.user.location);

    const existing = await Donation.findById(req.params.id).select("location unit").lean();
    if (!existing) return fail(res, 404, "Donation not found");

    const now = new Date();
    const claimId = new mongoose.Types.ObjectId();
    const otp = generateOtp();
    const distanceKm = distanceToDonation(originLL, existing);
    const claim = {
      _id: claimId, ngo: req.user._id, quantity: qty, status: "claimed", claimedAt: now,
      distanceKm, pickupOtp: otp, otpAttempts: 0, otpIssuedAt: now,
      events: [{ type: "claimed", note: `${qty} ${existing.unit} claimed${distanceKm !== null ? ` · ${distanceKm} km away` : ""}`, at: now }]
    };

    const updated = await Donation.findOneAndUpdate(
      {
        _id: req.params.id,
        expiresAt: { $gt: now },
        remainingQuantity: { $gte: qty },
        claims: { $not: { $elemMatch: { ngo: req.user._id, status: { $in: ["claimed", "picked_up"] } } } }
      },
      {
        $inc: { remainingQuantity: -qty },
        $push: {
          claims: claim,
          activity: { action: "Food claimed", note: `${qty} ${existing.unit} by ${req.user.organizationName || req.user.name}`, by: req.user._id, byName: req.user.name, at: now }
        }
      },
      { new: true }
    );

    if (!updated) {
      // Work out why, so the NGO gets a useful message.
      const d = await Donation.findById(req.params.id).lean();
      if (d.expiresAt <= now) return fail(res, 410, "This donation has expired and can no longer be claimed.");
      if ((d.claims || []).some((c) => idOf(c.ngo) === idOf(req.user._id) && ["claimed", "picked_up"].includes(c.status))) {
        return fail(res, 409, "You already have an active claim on this donation. Finish or cancel it first.");
      }
      const left = Math.max(0, d.remainingQuantity ?? 0);
      return fail(res, 409, left === 0 ? "All of this food has already been claimed." : `Only ${left} ${d.unit} left — you asked for ${qty}.`, { available: left });
    }

    await syncStatus(updated._id, now);
    res.status(201).json({
      success: true,
      message: `${qty} ${existing.unit} claimed. Show your pickup code to the donor at handover.`,
      claimId, donation: await reload(updated._id, req.user)
    });
  } catch (error) {
    console.error("Claim error:", error);
    fail(res, 500, "Could not claim donation");
  }
}

/** Donor enters the NGO's 6-digit code at handover. Compare-and-set happens inside the DB filter. */
async function verifyPickup(req, res) {
  try {
    const { id, claimId } = req.params;
    const otp = String(req.body.otp ?? "").trim();
    if (!/^\d{6}$/.test(otp)) return fail(res, 400, "Enter the 6-digit pickup code");

    const d = await Donation.findById(id).lean();
    if (!d) return fail(res, 404, "Donation not found");
    if (idOf(d.donor) !== idOf(req.user._id)) return fail(res, 403, "Only the donor of this donation can verify pickup");
    const claim = (d.claims || []).find((c) => idOf(c._id) === claimId);
    if (!claim) return fail(res, 404, "Claim not found");
    const now = new Date();
    if (claim.status !== "claimed") return fail(res, 409, `This claim is already ${claim.status.replace("_", " ")}`);
    if (d.expiresAt <= now) return fail(res, 410, "This donation has expired, so pickup can no longer be confirmed");
    if ((claim.otpAttempts || 0) >= OTP_MAX_ATTEMPTS) {
      return fail(res, 423, "Too many wrong codes. Ask the NGO to generate a new pickup code.", { locked: true });
    }

    if (!otpMatches(claim.pickupOtp, otp)) {
      await Donation.updateOne(
        { _id: id, claims: { $elemMatch: { _id: aid(claimId), status: "claimed" } } },
        { $inc: { "claims.$[c].otpAttempts": 1 }, $push: { "claims.$[c].events": { type: "otp_failed", note: "Incorrect pickup code entered", at: now } } },
        { arrayFilters: arrayFilter(claimId) }
      );
      const left = Math.max(0, OTP_MAX_ATTEMPTS - (claim.otpAttempts || 0) - 1);
      return fail(res, 400, left ? `Incorrect code. ${left} attempt${left === 1 ? "" : "s"} left.` : "Incorrect code. The claim is now locked until the NGO generates a new code.", { attemptsLeft: left, locked: left === 0 });
    }

    const result = await Donation.updateOne(
      {
        _id: id, expiresAt: { $gt: now },
        claims: { $elemMatch: { _id: aid(claimId), status: "claimed", pickupOtp: otp, otpAttempts: { $lt: OTP_MAX_ATTEMPTS } } }
      },
      {
        $set: { "claims.$[c].status": "picked_up", "claims.$[c].pickedUpAt": now, "claims.$[c].pickupOtp": null },
        $push: {
          "claims.$[c].events": { type: "picked_up", note: "Handover verified with pickup code", at: now },
          activity: { action: "Pickup verified", note: `${claim.quantity} ${d.unit} handed over (OTP verified)`, by: req.user._id, byName: req.user.name, at: now }
        }
      },
      { arrayFilters: arrayFilter(claimId) }
    );
    if (result.modifiedCount !== 1) return fail(res, 409, "Pickup could not be confirmed — the claim changed. Refresh and try again.");

    await syncStatus(id, now);
    res.json({ success: true, message: "Pickup verified. Handover recorded.", donation: await reload(id, req.user) });
  } catch (error) {
    console.error("Verify pickup error:", error);
    fail(res, 500, "Could not verify pickup");
  }
}

async function regenerateOtp(req, res) {
  try {
    const { id, claimId } = req.params;
    const now = new Date();
    const otp = generateOtp();
    const result = await Donation.updateOne(
      { _id: id, expiresAt: { $gt: now }, claims: { $elemMatch: { _id: aid(claimId), ngo: req.user._id, status: "claimed" } } },
      {
        $set: { "claims.$[c].pickupOtp": otp, "claims.$[c].otpAttempts": 0, "claims.$[c].otpIssuedAt": now },
        $push: { "claims.$[c].events": { type: "otp_regenerated", note: "New pickup code generated", at: now } }
      },
      { arrayFilters: arrayFilter(claimId) }
    );
    if (result.modifiedCount !== 1) return fail(res, 409, "A new code can only be generated for an active, not-yet-collected claim on an unexpired donation");
    res.json({ success: true, message: "New pickup code generated", donation: await reload(id, req.user) });
  } catch (error) {
    console.error("Regenerate OTP error:", error);
    fail(res, 500, "Could not generate a new code");
  }
}

/** NGO confirms delivery, optionally reporting how much actually reached people (accurate impact). */
async function deliverClaim(req, res) {
  try {
    const { id, claimId } = req.params;
    const d = await Donation.findById(id).lean();
    if (!d) return fail(res, 404, "Donation not found");
    const claim = (d.claims || []).find((c) => idOf(c._id) === claimId && idOf(c.ngo) === idOf(req.user._id));
    if (!claim) return fail(res, 404, "Claim not found");
    if (claim.status !== "picked_up") {
      return fail(res, 409, claim.status === "claimed" ? "Pickup must be verified by the donor (with your code) before delivery" : `This claim is already ${claim.status.replace("_", " ")}`);
    }
    const delivered = req.body.deliveredQuantity === undefined || req.body.deliveredQuantity === "" ? claim.quantity : Number(req.body.deliveredQuantity);
    if (!Number.isInteger(delivered) || delivered < 1 || delivered > claim.quantity) {
      return fail(res, 400, `Delivered quantity must be a whole number from 1 to ${claim.quantity}`);
    }
    const note = String(req.body.note || "").trim().slice(0, 300);
    const now = new Date();
    const result = await Donation.updateOne(
      { _id: id, claims: { $elemMatch: { _id: aid(claimId), ngo: req.user._id, status: "picked_up" } } },
      {
        $set: { "claims.$[c].status": "delivered", "claims.$[c].deliveredAt": now, "claims.$[c].deliveredQuantity": delivered, "claims.$[c].deliveryNote": note },
        $push: {
          "claims.$[c].events": { type: "delivered", note: `${delivered} of ${claim.quantity} ${d.unit} delivered${note ? ` · ${note}` : ""}`, at: now },
          activity: { action: "Delivery confirmed", note: `${delivered} ${d.unit} delivered by ${req.user.organizationName || req.user.name}`, by: req.user._id, byName: req.user.name, at: now }
        }
      },
      { arrayFilters: arrayFilter(claimId) }
    );
    if (result.modifiedCount !== 1) return fail(res, 409, "Delivery could not be recorded — the claim changed. Refresh and try again.");
    await syncStatus(id, now);
    res.json({ success: true, message: "Delivery recorded. Thank you for rescuing this food!", donation: await reload(id, req.user) });
  } catch (error) {
    console.error("Deliver error:", error);
    fail(res, 500, "Could not record delivery");
  }
}

/** NGO releases a not-yet-collected claim; the quantity goes straight back on the board. */
async function cancelClaim(req, res) {
  try {
    const { id, claimId } = req.params;
    const d = await Donation.findById(id).lean();
    if (!d) return fail(res, 404, "Donation not found");
    const claim = (d.claims || []).find((c) => idOf(c._id) === claimId && idOf(c.ngo) === idOf(req.user._id));
    if (!claim) return fail(res, 404, "Claim not found");
    const now = new Date();
    if (claim.status !== "claimed") return fail(res, 409, "Only claims that have not been collected yet can be cancelled");
    if (d.expiresAt <= now) return fail(res, 410, "This donation has already expired");
    const reason = String(req.body.reason || "").trim().slice(0, 200);
    const result = await Donation.updateOne(
      { _id: id, expiresAt: { $gt: now }, claims: { $elemMatch: { _id: aid(claimId), ngo: req.user._id, status: "claimed" } } },
      {
        $set: { "claims.$[c].status": "cancelled", "claims.$[c].cancelledAt": now, "claims.$[c].pickupOtp": null },
        $inc: { remainingQuantity: claim.quantity },
        $push: {
          "claims.$[c].events": { type: "cancelled", note: reason || "Claim cancelled by NGO", at: now },
          activity: { action: "Claim cancelled", note: `${claim.quantity} ${d.unit} returned to the board`, by: req.user._id, byName: req.user.name, at: now }
        }
      },
      { arrayFilters: arrayFilter(claimId) }
    );
    if (result.modifiedCount !== 1) return fail(res, 409, "Claim could not be cancelled — it changed. Refresh and try again.");
    await syncStatus(id, now);
    res.json({ success: true, message: "Claim cancelled. The food is available to others again.", donation: await reload(id, req.user) });
  } catch (error) {
    console.error("Cancel claim error:", error);
    fail(res, 500, "Could not cancel claim");
  }
}

/** GPS foundation: the NGO may share its position for an active claim. Stored as last-known point + capped trail. */
async function shareLocation(req, res) {
  try {
    const { id, claimId } = req.params;
    const c = parseLatLng(req.body);
    if (!c.provided || !c.ok) return fail(res, 400, c.error || "Latitude and longitude are required");
    const acc = req.body.accuracyMeters === undefined ? null : Number(req.body.accuracyMeters);
    const entry = { point: toPoint(c.lat, c.lng), at: new Date(), accuracyMeters: Number.isFinite(acc) ? acc : null };
    const result = await Donation.updateOne(
      { _id: id, claims: { $elemMatch: { _id: aid(claimId), ngo: req.user._id, status: { $in: ["claimed", "picked_up"] } } } },
      { $set: { "claims.$[c].lastKnownLocation": entry }, $push: { "claims.$[c].locationTrail": { $each: [entry], $slice: -50 } } },
      { arrayFilters: arrayFilter(claimId) }
    );
    if (result.modifiedCount !== 1) return fail(res, 409, "Location can only be shared for an active claim");
    res.json({ success: true, message: "Location shared with the donor", location: { lat: c.lat, lng: c.lng, at: entry.at } });
  } catch (error) {
    console.error("Share location error:", error);
    fail(res, 500, "Could not share location");
  }
}

module.exports = { claimDonation, verifyPickup, regenerateOtp, deliverClaim, cancelClaim, shareLocation };
