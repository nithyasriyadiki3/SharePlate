/**
 * Geo helpers — the single place where coordinates are validated, converted and measured.
 *
 * Conventions used across SharePlate:
 *  - API / client side:   { lat, lng }            (human friendly)
 *  - MongoDB storage:     GeoJSON Point           { type: "Point", coordinates: [lng, lat] }
 *  - Distances:           kilometres, straight-line (great-circle / haversine). NOT road distance.
 */
const EARTH_RADIUS_KM = 6371.0088;

/** Convert "12.5", 12.5 -> number. null / "" / undefined / garbage -> null (so 0 stays a valid value). */
function toCoordinate(value) {
  if (value === null || value === undefined) return null;
  if (typeof value === "string" && value.trim() === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function isValidLatLng(lat, lng) {
  return Number.isFinite(lat) && Number.isFinite(lng) &&
    lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180;
}

/**
 * Read coordinates out of a request body / query.
 * Accepts {lat,lng}, {latitude,longitude} or {location:{lat,lng}}.
 * Returns { provided:false } | { provided:true, ok:false, error } | { provided:true, ok:true, lat, lng }.
 */
function parseLatLng(source = {}) {
  const src = source.location && typeof source.location === "object" ? source.location : source;
  const rawLat = src.lat ?? src.latitude;
  const rawLng = src.lng ?? src.lon ?? src.longitude;
  const lat = toCoordinate(rawLat);
  const lng = toCoordinate(rawLng);
  if (lat === null && lng === null) return { provided: false };
  if (lat === null || lng === null) return { provided: true, ok: false, error: "Both latitude and longitude are required" };
  if (!isValidLatLng(lat, lng)) return { provided: true, ok: false, error: "Latitude must be -90..90 and longitude -180..180" };
  return { provided: true, ok: true, lat, lng };
}

function toPoint(lat, lng) {
  return { type: "Point", coordinates: [lng, lat] };
}

/** GeoJSON point (or plain mongoose subdoc) -> { lat, lng } | null */
function fromPoint(point) {
  const c = point && point.coordinates;
  if (!Array.isArray(c) || c.length !== 2) return null;
  const [lng, lat] = c;
  return isValidLatLng(lat, lng) ? { lat, lng } : null;
}

const rad = (deg) => (deg * Math.PI) / 180;

/** Great-circle distance in km between two {lat,lng} objects. */
function haversineKm(a, b) {
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 +
    Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

const roundKm = (km) => (km === null || km === undefined ? null : Math.round(km * 10) / 10);

module.exports = { EARTH_RADIUS_KM, toCoordinate, isValidLatLng, parseLatLng, toPoint, fromPoint, haversineKm, roundKm };
