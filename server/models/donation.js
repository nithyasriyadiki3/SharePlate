const mongoose = require("mongoose");
const { DONATION_STATUSES, CLAIM_STATUSES } = require("../services/donationLogic");

const pointSchema = new mongoose.Schema({
  type: { type: String, enum: ["Point"], required: true },
  coordinates: { type: [Number], required: true }
}, { _id: false });

const activitySchema = new mongoose.Schema({
  action: { type: String, required: true },
  note: { type: String, default: "" },
  by: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
  byName: { type: String, default: "System" },
  at: { type: Date, default: Date.now }
}, { _id: false });

// Per-claim timeline entry (powers the NGO rescue history).
const eventSchema = new mongoose.Schema({
  type: { type: String, required: true },   // claimed | otp_failed | otp_regenerated | picked_up | delivered | cancelled | expired | location
  note: { type: String, default: "" },
  at: { type: Date, default: Date.now }
}, { _id: false });

const trackingPointSchema = new mongoose.Schema({
  point: { type: pointSchema, required: true },
  at: { type: Date, default: Date.now },
  accuracyMeters: { type: Number, default: null }
}, { _id: false });

const claimSchema = new mongoose.Schema({
  ngo: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  quantity: { type: Number, required: true, min: 1 },
  status: { type: String, enum: CLAIM_STATUSES, default: "claimed" },
  claimedAt: { type: Date, default: Date.now },
  pickedUpAt: { type: Date, default: null },
  deliveredAt: { type: Date, default: null },
  cancelledAt: { type: Date, default: null },
  expiredAt: { type: Date, default: null },
  deliveredQuantity: { type: Number, min: 0, default: null },
  deliveryNote: { type: String, trim: true, maxlength: 300, default: "" },
  // Straight-line km from the NGO's origin to the pickup point, captured when the claim was made.
  distanceKm: { type: Number, default: null },
  // Pickup verification. The code is shown only to the claiming NGO; the donor types it in at handover.
  pickupOtp: { type: String, default: null },
  otpAttempts: { type: Number, default: 0 },
  otpIssuedAt: { type: Date, default: null },
  events: [eventSchema],
  // GPS foundation: last position the NGO chose to share plus a capped trail (see README "GPS architecture").
  lastKnownLocation: { type: trackingPointSchema, default: undefined },
  locationTrail: { type: [trackingPointSchema], default: undefined }
});

const donationSchema = new mongoose.Schema({
  title: { type: String, required: true, trim: true, maxlength: 100 },
  description: { type: String, trim: true, maxlength: 1000, default: "" },
  category: {
    type: String,
    enum: ["Prepared meals", "Bakery", "Fruits & vegetables", "Packaged food", "Dairy", "Other"],
    required: true
  },
  quantity: { type: Number, required: true, min: 1 },
  remainingQuantity: { type: Number, min: 0 },
  expiredQuantity: { type: Number, min: 0, default: 0 },
  unit: { type: String, enum: ["meals", "kg", "boxes", "packs"], default: "meals" },
  pickupAddress: { type: String, required: true, trim: true },
  pickupNotes: { type: String, trim: true, default: "" },
  expiresAt: { type: Date, required: true },

  // Pickup coordinates (GeoJSON). Optional: donations without them still work, they just have no distance.
  location: { type: pointSchema, default: undefined },
  locationSource: { type: String, enum: ["device", "manual", "geocoded", "none"], default: "none" },

  // Mirror of deriveStatus() for indexing/filtering. API responses always recompute it, so it can't show stale data.
  status: { type: String, enum: DONATION_STATUSES, default: "available" },
  donor: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  claims: [claimSchema],
  activity: [activitySchema]
}, { timestamps: true });

donationSchema.pre("validate", function (next) {
  if (this.isNew && this.remainingQuantity === undefined) this.remainingQuantity = this.quantity;
  next();
});

donationSchema.index({ remainingQuantity: 1, expiresAt: 1 });
donationSchema.index({ status: 1, expiresAt: 1 });
donationSchema.index({ donor: 1, createdAt: -1 });
donationSchema.index({ "claims.ngo": 1 });
donationSchema.index({ location: "2dsphere" });

module.exports = mongoose.model("Donation", donationSchema);
