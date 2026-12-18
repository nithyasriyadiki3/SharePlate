const Donation = require("../models/donation");
const { buildImpact } = require("../services/impact");

async function getSummary(req, res) {
  try {
    const filter = req.user.role === "donor" ? { donor: req.user._id } : { "claims.ngo": req.user._id };
    const donations = await Donation.find(filter).lean();
    res.json({ success: true, summary: buildImpact(donations, req.user) });
  } catch (error) {
    console.error("Dashboard summary error:", error);
    res.status(500).json({ success: false, message: "Could not load dashboard" });
  }
}

module.exports = { getSummary };
