/**
 * Address -> coordinates (future-ready seam).
 *
 * GEOCODER_PROVIDER=none       (default) never calls the network; donors supply coordinates via GPS.
 * GEOCODER_PROVIDER=nominatim  OpenStreetMap Nominatim. Respect its usage policy (max 1 request/s,
 *                              identifying User-Agent). Fine for demos; use a paid/self-hosted geocoder in production.
 *
 * A geocoding failure NEVER blocks a request: it just returns null and the donation is stored without coordinates.
 */
async function geocodeAddress(address, options = {}) {
  const provider = options.provider || process.env.GEOCODER_PROVIDER || "none";
  const fetchImpl = options.fetchImpl || globalThis.fetch;
  if (provider !== "nominatim" || !address || !fetchImpl) return null;
  try {
    const url = new URL("https://nominatim.openstreetmap.org/search");
    url.searchParams.set("format", "jsonv2");
    url.searchParams.set("limit", "1");
    url.searchParams.set("q", address);
    const res = await fetchImpl(url, {
      headers: { "User-Agent": process.env.GEOCODER_USER_AGENT || "SharePlate/2.0 (food-rescue demo)" },
      signal: AbortSignal.timeout(4000)
    });
    if (!res.ok) return null;
    const rows = await res.json();
    const lat = Number(rows?.[0]?.lat);
    const lng = Number(rows?.[0]?.lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
    return { lat, lng, source: "geocoded" };
  } catch {
    return null;
  }
}

module.exports = { geocodeAddress };
