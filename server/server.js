require("dotenv").config();
const connectDB = require("./config/db");
const { createApp } = require("./app");
const { startExpirySweeper } = require("./services/expiry");
const { migrateLegacyDonations } = require("./services/donationService");

if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 16) {
  console.error("JWT_SECRET is missing or too short (min 16 chars). Set it in server/.env");
  process.exit(1);
}

const PORT = process.env.PORT || 5000;
connectDB().then(async () => {
  const migrated = await migrateLegacyDonations();
  if (migrated) console.log(`Migrated ${migrated} legacy donation(s)`);
  startExpirySweeper();
  createApp().listen(PORT, () => console.log(`SharePlate API running on port ${PORT}`));
});
