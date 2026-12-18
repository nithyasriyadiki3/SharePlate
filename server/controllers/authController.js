const User = require("../models/user");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const { parseLatLng, toPoint, fromPoint } = require("../services/geo");

const FOOD_CATEGORIES = ["Prepared meals", "Bakery", "Fruits & vegetables", "Packaged food", "Dairy", "Other"];

function makeToken(userId) {
  return jwt.sign({ id: userId }, process.env.JWT_SECRET, { expiresIn: "7d" });
}

function publicUser(user) {
  return {
    id: user._id,
    name: user.name,
    email: user.email,
    role: user.role,
    organizationName: user.organizationName,
    phone: user.phone,
    address: user.address,
    foodPreferences: user.foodPreferences || [],
    location: fromPoint(user.location),
    locationUpdatedAt: user.locationUpdatedAt || null,
    serviceRadiusKm: user.serviceRadiusKm ?? 25
  };
}

async function registerUser(req, res) {
  try {
    const { name, email, password, role, organizationName, phone, address, foodPreferences } = req.body;
    if (!name?.trim() || !email?.trim() || !password || !role) {
      return res.status(400).json({ success: false, message: "Name, email, password and role are required" });
    }
    if (!["donor", "ngo"].includes(role)) {
      return res.status(400).json({ success: false, message: "Role must be donor or ngo" });
    }
    if (password.length < 6) {
      return res.status(400).json({ success: false, message: "Password must be at least 6 characters" });
    }
    const coords = parseLatLng(req.body);
    if (coords.provided && !coords.ok) return res.status(400).json({ success: false, message: coords.error });
    if (role === "ngo" && !organizationName?.trim()) {
      return res.status(400).json({ success: false, message: "Organisation name is required for NGOs" });
    }
    const normalizedEmail = email.toLowerCase().trim();
    if (await User.findOne({ email: normalizedEmail })) {
      return res.status(409).json({ success: false, message: "Email is already registered" });
    }
    const hashedPassword = await bcrypt.hash(password, 12);
    const user = await User.create({
      name: name.trim(), email: normalizedEmail, password: hashedPassword, role,
      organizationName: organizationName || "", phone: phone || "", address: address || "",
      foodPreferences: Array.isArray(foodPreferences) ? foodPreferences.filter((c) => FOOD_CATEGORIES.includes(c)) : [],
      ...(coords.ok ? { location: toPoint(coords.lat, coords.lng), locationUpdatedAt: new Date() } : {})
    });
    res.status(201).json({ success: true, message: "Registration successful", token: makeToken(user._id), user: publicUser(user) });
  } catch (error) {
    if (error.code === 11000) return res.status(409).json({ success: false, message: "Email is already registered" });
    console.error("Register error:", error);
    res.status(500).json({ success: false, message: "Could not register user" });
  }
}

async function loginUser(req, res) {
  try {
    const { email, password } = req.body;
    if (!email || !password) return res.status(400).json({ success: false, message: "Email and password are required" });
    const user = await User.findOne({ email: email.toLowerCase().trim() }).select("+password");
    if (!user || !(await bcrypt.compare(password, user.password))) {
      return res.status(401).json({ success: false, message: "Invalid email or password" });
    }
    res.json({ success: true, message: "Login successful", token: makeToken(user._id), user: publicUser(user) });
  } catch (error) {
    console.error("Login error:", error);
    res.status(500).json({ success: false, message: "Could not log in" });
  }
}

async function getMe(req, res) {
  res.json({ success: true, user: publicUser(req.user) });
}

/** Update profile, saved base location (used as default GPS origin) and service radius. */
async function updateMe(req, res) {
  try {
    const { name, organizationName, phone, address, foodPreferences, serviceRadiusKm, clearLocation } = req.body;
    const user = req.user;
    if (name !== undefined) {
      if (!String(name).trim()) return res.status(400).json({ success: false, message: "Name cannot be empty" });
      user.name = String(name).trim();
    }
    if (organizationName !== undefined) {
      if (user.role === "ngo" && !String(organizationName).trim()) return res.status(400).json({ success: false, message: "Organisation name is required for NGOs" });
      user.organizationName = String(organizationName).trim();
    }
    if (phone !== undefined) user.phone = String(phone).trim();
    if (address !== undefined) user.address = String(address).trim();
    if (foodPreferences !== undefined) {
      if (!Array.isArray(foodPreferences)) return res.status(400).json({ success: false, message: "foodPreferences must be a list" });
      user.foodPreferences = foodPreferences.filter((c) => FOOD_CATEGORIES.includes(c));
    }
    if (serviceRadiusKm !== undefined) {
      const r = Number(serviceRadiusKm);
      if (!Number.isFinite(r) || r < 1 || r > 500) return res.status(400).json({ success: false, message: "Service radius must be between 1 and 500 km" });
      user.serviceRadiusKm = r;
    }
    const coords = parseLatLng(req.body);
    if (coords.provided && !coords.ok) return res.status(400).json({ success: false, message: coords.error });
    if (coords.ok) { user.location = toPoint(coords.lat, coords.lng); user.locationUpdatedAt = new Date(); }
    else if (clearLocation === true) { user.location = undefined; user.locationUpdatedAt = null; }
    await user.save();
    res.json({ success: true, message: "Profile updated", user: publicUser(user) });
  } catch (error) {
    console.error("Update profile error:", error);
    res.status(500).json({ success: false, message: "Could not update profile" });
  }
}

module.exports = { registerUser, loginUser, getMe, updateMe };
