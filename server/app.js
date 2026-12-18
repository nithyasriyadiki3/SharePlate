const express = require("express");
const cors = require("cors");

/** Builds the Express app without connecting to anything, so tests can mount it directly. */
function createApp() {
  const app = express();
  const origins = (process.env.CLIENT_URL || "http://localhost:5173").split(",").map((s) => s.trim()).filter(Boolean);
  app.use(cors({ origin: origins.length === 1 ? origins[0] : origins }));
  app.use(express.json({ limit: "1mb" }));

  app.get("/api/health", (req, res) => res.json({ success: true, message: "SharePlate API is running", time: new Date().toISOString() }));
  app.use("/api/auth", require("./routes/authRoutes"));
  app.use("/api/donations", require("./routes/donationRoutes"));
  app.use("/api/dashboard", require("./routes/dashboardRoutes"));
  app.use("/api/history", require("./routes/historyRoutes"));

  app.use((req, res) => res.status(404).json({ success: false, message: "API route not found" }));
  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    if (err.type === "entity.parse.failed") return res.status(400).json({ success: false, message: "Malformed JSON body" });
    console.error(err);
    res.status(500).json({ success: false, message: "Unexpected server error" });
  });
  return app;
}

module.exports = { createApp };
