const mongoose = require("mongoose");

const pointSchema = new mongoose.Schema({
  type: { type: String, enum: ["Point"], required: true },
  coordinates: {
    type: [Number], required: true,
    validate: {
      validator: (c) => Array.isArray(c) && c.length === 2 && c[0] >= -180 && c[0] <= 180 && c[1] >= -90 && c[1] <= 90,
      message: "coordinates must be [longitude, latitude]"
    }
  }
}, { _id: false });

const userSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true, maxlength: 80 },
  email: { type: String, required: true, unique: true, lowercase: true, trim: true },
  password: { type: String, required: true, minlength: 6, select: false },
  role: { type: String, enum: ["donor", "ngo"], required: true },
  organizationName: { type: String, trim: true, default: "" },
  phone: { type: String, trim: true, default: "" },
  address: { type: String, trim: true, default: "" },
  foodPreferences: [{ type: String }],
  // Saved base location (GeoJSON). NGOs use it as the default origin for distance matching.
  location: { type: pointSchema, default: undefined },
  locationUpdatedAt: { type: Date, default: null },
  serviceRadiusKm: { type: Number, min: 1, max: 500, default: 25 }
}, { timestamps: true });

userSchema.index({ location: "2dsphere" });

module.exports = mongoose.model("User", userSchema);
