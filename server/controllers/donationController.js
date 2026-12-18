const Donation = require("../models/donation");
const { parseLatLng, toPoint, fromPoint, haversineKm, roundKm } = require("../services/geo");
const { geocodeAddress } = require("../services/geocoder");
const { estimateTravel } = require("../services/routing");
const { matchScore, serializeDonation, distanceToDonation } = require("../services/donationLogic");

const MAX_QUANTITY = 100000;
const MAX_LISTING_DAYS = 14;
const CATEGORIES = ["Prepared meals", "Bakery", "Fruits & vegetables", "Packaged food", "Dairy", "Other"];
const UNITS = ["meals", "kg", "boxes", "packs"];

async function createDonation(req, res) {
  try {
    const { title, description, category, quantity, unit, pickupAddress, pickupNotes, expiresAt } = req.body;
    if (!title?.trim() || !category || quantity === undefined || quantity === "" || !pickupAddress?.trim() || !expiresAt) {
      return res.status(400).json({ success: false, message: "Please complete all required donation fields" });
    }
    if (!CATEGORIES.includes(category)) return res.status(400).json({ success: false, message: "Unknown food category" });
    if (unit && !UNITS.includes(unit)) return res.status(400).json({ success: false, message: "Unknown unit" });
    const qty = Number(quantity);
    if (!Number.isInteger(qty) || qty < 1 || qty > MAX_QUANTITY) {
      return res.status(400).json({ success: false, message: `Quantity must be a whole number between 1 and ${MAX_QUANTITY}` });
    }
    const expiry = new Date(expiresAt);
    if (Number.isNaN(expiry.getTime()) || expiry <= new Date()) {
      return res.status(400).json({ success: false, message: "Expiry must be a future date and time" });
    }
    if (expiry - Date.now() > MAX_LISTING_DAYS * 86400000) {
      return res.status(400).json({ success: false, message: `Expiry can be at most ${MAX_LISTING_DAYS} days ahead` });
    }

    // Location: coordinates from the client (device GPS or manual) win; otherwise try the optional geocoder.
    let location; let locationSource = "none";
    const coords = parseLatLng(req.body);
    if (coords.provided && !coords.ok) return res.status(400).json({ success: false, message: coords.error });
    if (coords.ok) {
      location = toPoint(coords.lat, coords.lng);
      locationSource = req.body.locationSource === "device" ? "device" : "manual";
    } else {
      const g = await geocodeAddress(pickupAddress.trim());
      if (g) { location = toPoint(g.lat, g.lng); locationSource = "geocoded"; }
    }

    const donation = await Donation.create({
      title, description, category, quantity: qty, unit: unit || "meals",
      pickupAddress, pickupNotes, expiresAt: expiry, donor: req.user._id,
      location, locationSource,
      activity: [{ action: "Donation created", note: `${qty} ${unit || "meals"} listed`, by: req.user._id, byName: req.user.name }]
    });
    res.status(201).json({ success: true, donation: serializeDonation(donation, req.user) });
  } catch (error) {
    if (error.name === "ValidationError") return res.status(400).json({ success: false, message: Object.values(error.errors)[0].message });
    console.error("Create donation error:", error);
    res.status(500).json({ success: false, message: "Could not create donation" });
  }
}

/**
 * Open donations only: not expired AND quantity left. Optional GPS matching:
 *   ?lat=&lng=   origin (falls back to the user's saved location)
 *   ?radiusKm=   keep only donations within this straight-line distance
 *   ?sort=match|distance|expiry
 */
async function listDonations(req, res) {
  try {
    const now = new Date();
    const filter = { expiresAt: { $gt: now }, remainingQuantity: { $gt: 0 } };
    if (req.query.category) filter.category = String(req.query.category);

    const q = parseLatLng(req.query);
    if (q.provided && !q.ok) return res.status(400).json({ success: false, message: q.error });
    let origin = null; let originSource = null;
    if (q.ok) { origin = { lat: q.lat, lng: q.lng }; originSource = "request"; }
    else if (req.user.location) { origin = fromPoint(req.user.location); originSource = "profile"; }

    let radiusKm = null;
    if (req.query.radiusKm !== undefined && req.query.radiusKm !== "") {
      radiusKm = Number(req.query.radiusKm);
      if (!Number.isFinite(radiusKm) || radiusKm <= 0 || radiusKm > 500) {
        return res.status(400).json({ success: false, message: "radiusKm must be between 0 and 500" });
      }
      if (!origin) return res.status(400).json({ success: false, message: "A location is needed to filter by distance. Share your location or save one in your profile." });
    }

    const docs = await Donation.find(filter).populate("donor", "name organizationName address").lean();
    let excludedWithoutLocation = 0;
    const rows = [];
    for (const d of docs) {
      const distanceKm = distanceToDonation(origin, d);
      if (radiusKm !== null) {
        if (distanceKm === null) { excludedWithoutLocation++; continue; }
        if (distanceKm > radiusKm) continue;
      }
      const opts = { includeClaims: false, now, distanceKm };
      if (req.user.role === "ngo") {
        const m = matchScore(d, req.user, distanceKm, now);
        opts.matchScore = m.score; opts.matchBreakdown = m.breakdown;
        if (distanceKm !== null) opts.estimatedTravelMinutes = (await estimateTravel(origin, fromPoint(d.location))).durationMinutes;
      }
      rows.push(serializeDonation(d, req.user, opts));
    }

    const sort = req.query.sort || (req.user.role === "ngo" ? "match" : "expiry");
    const byExpiry = (a, b) => new Date(a.expiresAt) - new Date(b.expiresAt);
    const dist = (x) => (x.distanceKm === null || x.distanceKm === undefined ? Infinity : x.distanceKm);
    rows.sort(sort === "distance" ? (a, b) => dist(a) - dist(b) || byExpiry(a, b)
      : sort === "expiry" ? byExpiry
      : (a, b) => (b.matchScore ?? 0) - (a.matchScore ?? 0) || dist(a) - dist(b) || byExpiry(a, b));

    res.json({
      success: true, donations: rows,
      meta: { total: rows.length, origin, originSource, radiusKm, sort, excludedWithoutLocation, distanceMethod: "straight_line" }
    });
  } catch (error) {
    console.error("List donations error:", error);
    res.status(500).json({ success: false, message: "Could not fetch donations" });
  }
}

/** Donor: own donations (all claims). NGO: donations it has claimed from (own claims only). */
async function myDonations(req, res) {
  try {
    const filter = req.user.role === "donor" ? { donor: req.user._id } : { "claims.ngo": req.user._id };
    const docs = await Donation.find(filter)
      .populate("donor", "name organizationName address phone")
      .populate("claims.ngo", "name organizationName phone")
      .sort({ createdAt: -1 }).lean();
    res.json({ success: true, donations: docs.map((d) => serializeDonation(d, req.user, { includeActivity: false })) });
  } catch (error) {
    console.error("My donations error:", error);
    res.status(500).json({ success: false, message: "Could not load your donations" });
  }
}

async function getDonation(req, res) {
  try {
    const d = await Donation.findById(req.params.id)
      .populate("donor", "name organizationName address")
      .populate("claims.ngo", "name organizationName phone").lean();
    if (!d) return res.status(404).json({ success: false, message: "Donation not found" });
    res.json({ success: true, donation: serializeDonation(d, req.user) });
  } catch (error) {
    console.error("Get donation error:", error);
    res.status(500).json({ success: false, message: "Could not load donation" });
  }
}

module.exports = { createDonation, listDonations, myDonations, getDonation };
