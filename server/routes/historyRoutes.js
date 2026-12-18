const router = require("express").Router();
const { ngoHistory } = require("../controllers/historyController");
const { protect, allowRoles } = require("../middleware/auth");
router.get("/", protect, allowRoles("ngo"), ngoHistory);
module.exports = router;
