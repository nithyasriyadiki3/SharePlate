export const STATUS_LABEL = {
  available: "Available",
  partially_claimed: "Partly claimed",
  claimed: "Claimed",
  picked_up: "Picked up",
  delivered: "Delivered",
  completed: "Completed",
  cancelled: "Cancelled",
  expired: "Expired"
};

export const UNIT_LABEL = { meals: "meals", kg: "kg", boxes: "boxes", packs: "packs" };

export const FOOD_CATEGORIES = ["Prepared meals", "Bakery", "Fruits & vegetables", "Packaged food", "Dairy", "Other"];

export function qty(n, unit) {
  return `${Number(n).toLocaleString()} ${UNIT_LABEL[unit] || unit}`;
}

export function dateTime(value) {
  if (!value) return "—";
  return new Date(value).toLocaleString([], { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
}

export function dateOnly(value) {
  if (!value) return "—";
  return new Date(value).toLocaleDateString([], { day: "numeric", month: "short", year: "numeric" });
}

/** "2h 10m left" / "Expired" + a tone used for colouring. */
export function timeLeft(expiresAt, now = Date.now()) {
  const ms = new Date(expiresAt).getTime() - now;
  if (ms <= 0) return { text: "Expired", tone: "expired" };
  const mins = Math.floor(ms / 60000);
  const d = Math.floor(mins / 1440), h = Math.floor((mins % 1440) / 60), m = mins % 60;
  const text = d ? `${d}d ${h}h left` : h ? `${h}h ${m}m left` : `${m}m left`;
  return { text, tone: mins <= 120 ? "urgent" : mins <= 360 ? "soon" : "ok" };
}

export function apiError(err, fallback = "Something went wrong. Please try again.") {
  return err?.response?.data?.message || fallback;
}

export function distanceText(km) {
  if (km === null || km === undefined) return null;
  return km < 1 ? `${Math.round(km * 1000)} m` : `${km} km`;
}
