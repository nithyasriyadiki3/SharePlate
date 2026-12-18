/**
 * Routing / ETA provider (future-ready seam).
 *
 * Today only the "straight_line" provider exists: great-circle distance plus a rough travel-time guess
 * at an assumed urban speed. It is clearly labelled as an estimate everywhere it is shown.
 *
 * To add real road routing later (OSRM, Google Directions, Mapbox, ...), implement an object with
 * the same `estimate(from, to)` signature and register it in PROVIDERS. Nothing else in the app
 * needs to change, because callers only use `estimateTravel()`.
 */
const { haversineKm, roundKm } = require("./geo");

const ASSUMED_URBAN_SPEED_KMH = Number(process.env.ASSUMED_SPEED_KMH) || 25;

const PROVIDERS = {
  straight_line: {
    name: "straight_line",
    isRoadDistance: false,
    async estimate(from, to) {
      const distanceKm = haversineKm(from, to);
      return {
        method: "straight_line",
        isRoadDistance: false,
        distanceKm: roundKm(distanceKm),
        durationMinutes: Math.max(1, Math.round((distanceKm / ASSUMED_URBAN_SPEED_KMH) * 60))
      };
    }
  }
};

function getRoutingProvider(name = process.env.ROUTING_PROVIDER || "straight_line") {
  return PROVIDERS[name] || PROVIDERS.straight_line;
}

async function estimateTravel(from, to, providerName) {
  try {
    return await getRoutingProvider(providerName).estimate(from, to);
  } catch {
    return PROVIDERS.straight_line.estimate(from, to); // never let a routing failure break a request
  }
}

module.exports = { estimateTravel, getRoutingProvider, ASSUMED_URBAN_SPEED_KMH, PROVIDERS };
