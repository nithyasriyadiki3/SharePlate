const router = require("express").Router();
const { createDonation, listDonations, myDonations, getDonation } = require("../controllers/donationController");
const { claimDonation, verifyPickup, regenerateOtp, deliverClaim, cancelClaim, shareLocation } = require("../controllers/claimController");
const { protect, allowRoles } = require("../middleware/auth");
const { validateIds } = require("../middleware/validate");

router.use(protect);
router.get("/", listDonations);
router.get("/mine", myDonations);
router.post("/", allowRoles("donor"), createDonation);
router.get("/:id", validateIds("id"), getDonation);

router.post("/:id/claim", validateIds("id"), allowRoles("ngo"), claimDonation);
router.post("/:id/claims/:claimId/verify-pickup", validateIds("id", "claimId"), allowRoles("donor"), verifyPickup);
router.post("/:id/claims/:claimId/regenerate-otp", validateIds("id", "claimId"), allowRoles("ngo"), regenerateOtp);
router.post("/:id/claims/:claimId/deliver", validateIds("id", "claimId"), allowRoles("ngo"), deliverClaim);
router.post("/:id/claims/:claimId/cancel", validateIds("id", "claimId"), allowRoles("ngo"), cancelClaim);
router.post("/:id/claims/:claimId/location", validateIds("id", "claimId"), allowRoles("ngo"), shareLocation);

module.exports = router;
