const mongoose = require("mongoose");

/** Rejects malformed ObjectIds in route params with a 400 instead of a CastError 500. */
function validateIds(...names) {
  return (req, res, next) => {
    for (const n of names) {
      if (!mongoose.isValidObjectId(req.params[n])) {
        return res.status(400).json({ success: false, message: `Invalid ${n}` });
      }
    }
    next();
  };
}
module.exports = { validateIds };
