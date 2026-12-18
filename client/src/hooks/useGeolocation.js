import { useCallback, useState } from "react";

/**
 * Thin wrapper around the browser Geolocation API.
 * locate() resolves to { lat, lng, accuracyMeters } or throws a friendly Error.
 */
export default function useGeolocation() {
  const [busy, setBusy] = useState(false);

  const locate = useCallback(() => new Promise((resolve, reject) => {
    if (!("geolocation" in navigator)) return reject(new Error("Your browser does not support location sharing."));
    setBusy(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => { setBusy(false); resolve({ lat: +pos.coords.latitude.toFixed(6), lng: +pos.coords.longitude.toFixed(6), accuracyMeters: Math.round(pos.coords.accuracy) }); },
      (err) => {
        setBusy(false);
        reject(new Error(err.code === 1 ? "Location permission was denied. You can allow it in your browser settings." : err.code === 3 ? "Finding your location timed out. Please try again." : "Could not determine your location."));
      },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 60000 }
    );
  }), []);

  return { locate, locating: busy };
}
