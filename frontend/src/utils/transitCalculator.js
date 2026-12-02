export const ROAD_FACTOR = 1.25;
export const AVG_URBAN_BUS_SPEED_KMH = 24;
export const STOP_BUFFER_MINUTES = 2;

export const HYDERABAD_LOCATIONS = {
  secunderabad: [17.4344, 78.5013],
  "secunderabad junction": [17.4344, 78.5013],
  "secunderabad station": [17.4344, 78.5013],
  paradise: [17.4417, 78.4877],
  "paradise circle": [17.4417, 78.4877],
  begumpet: [17.4447, 78.4664],
  "begumpet metro": [17.4447, 78.4664],
  ameerpet: [17.4375, 78.4483],
  "ameerpet metro hub": [17.4375, 78.4483],
  "jubilee hills": [17.4285, 78.4126],
  "jubilee hills checkpost": [17.4285, 78.4126],
  madhapur: [17.4483, 78.3915],
  "hitec city": [17.4504, 78.3808],
  "hitec city cyber towers": [17.4504, 78.3808],
  "cyber towers": [17.4504, 78.3808],
  gachibowli: [17.4401, 78.3489],
  "gachibowli circle": [17.4401, 78.3489],
  miyapur: [17.4968, 78.3614],
  "miyapur x roads": [17.4968, 78.3614],
  kukatpally: [17.4849, 78.4138],
  kphb: [17.4933, 78.4024],
  "kukatpally (kphb)": [17.4933, 78.4024],
  "lb nagar": [17.3457, 78.5522],
  "lb nagar ring road": [17.3457, 78.5522],
  dilsukhnagar: [17.3688, 78.5247],
  "dilsukhnagar bus depot": [17.3688, 78.5247],
  koti: [17.385, 78.4867],
  "koti bus terminal": [17.385, 78.4867],
  mehdipatnam: [17.3958, 78.4312],
  "mehdipatnam rythu bazar": [17.3958, 78.4312],
  uppal: [17.4058, 78.5591],
  "uppal x roads": [17.4058, 78.5591],
  charminar: [17.3616, 78.4747],
  "charminar bus stand": [17.3616, 78.4747],
  shamshabad: [17.2403, 78.4294],
  "rgia airport": [17.2403, 78.4294],
  "rgia airport (shamshabad)": [17.2403, 78.4294],
  patancheru: [17.5287, 78.2667],
  "patancheru terminal": [17.5287, 78.2667],
  "banjara hills": [17.4156, 78.4347],
  panjagutta: [17.4264, 78.4521],
  tarnaka: [17.4278, 78.5326],
  kondapur: [17.4622, 78.3568],
  abids: [17.391, 78.4754],
  nampally: [17.3917, 78.4671],
  lakdikapul: [17.4048, 78.4606],
};

export const HYDERABAD_SUGGESTIONS = [
  "Secunderabad Junction",
  "Paradise Circle",
  "Begumpet Metro",
  "Ameerpet Metro Hub",
  "Jubilee Hills Checkpost",
  "Madhapur",
  "HITEC City Cyber Towers",
  "Gachibowli Circle",
  "Miyapur X Roads",
  "Kukatpally (KPHB)",
  "LB Nagar Ring Road",
  "Dilsukhnagar Bus Depot",
  "Koti Bus Terminal",
  "Mehdipatnam Rythu Bazar",
  "Uppal X Roads",
  "Charminar Bus Stand",
  "RGIA Airport (Shamshabad)",
  "Patancheru Terminal",
  "Banjara Hills",
  "Panjagutta",
  "Tarnaka",
  "Kondapur",
];

function toRadians(deg) {
  return (deg * Math.PI) / 180;
}

export function haversineKm(lat1, lon1, lat2, lon2) {
  const earthRadiusKm = 6371;
  const phi1 = toRadians(lat1);
  const phi2 = toRadians(lat2);
  const dPhi = toRadians(lat2 - lat1);
  const dLambda = toRadians(lon2 - lon1);
  const a =
    Math.sin(dPhi / 2) ** 2 +
    Math.cos(phi1) * Math.cos(phi2) * Math.sin(dLambda / 2) ** 2;
  return 2 * earthRadiusKm * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function estimateRoadDistanceKm(lat1, lon1, lat2, lon2) {
  if (Math.abs(lat1 - lat2) < 1e-6 && Math.abs(lon1 - lon2) < 1e-6) {
    return 0;
  }
  const raw = haversineKm(lat1, lon1, lat2, lon2);
  return Math.round(Math.max(0.5, raw * ROAD_FACTOR) * 10) / 10;
}

export function estimateDurationMinutes(distanceKm, intermediateStops = 0) {
  if (!distanceKm || distanceKm <= 0) return 0;
  const travelMin = (distanceKm / AVG_URBAN_BUS_SPEED_KMH) * 60;
  const bufferMin = Math.max(0, intermediateStops) * STOP_BUFFER_MINUTES;
  return Math.max(1, Math.round(travelMin + bufferMin));
}

export function lookupPlaceCoords(name, knownStops = []) {
  if (!name || typeof name !== "string" || !name.trim()) return null;
  const normalized = name.trim().toLowerCase().replace(/\s+/g, " ");

  for (const st of knownStops) {
    if (st?.latitude == null || st?.longitude == null || !st?.name) continue;
    const stopNorm = st.name.trim().toLowerCase().replace(/\s+/g, " ");
    if (
      stopNorm === normalized ||
      normalized.includes(stopNorm) ||
      stopNorm.includes(normalized)
    ) {
      return [Number(st.latitude), Number(st.longitude)];
    }
  }

  if (HYDERABAD_LOCATIONS[normalized]) {
    return HYDERABAD_LOCATIONS[normalized];
  }

  const keys = Object.keys(HYDERABAD_LOCATIONS).sort((a, b) => b.length - a.length);
  for (const key of keys) {
    if (normalized.includes(key) || key.includes(normalized)) {
      return HYDERABAD_LOCATIONS[key];
    }
  }
  return null;
}

export function estimateOriginDestination(
  origin,
  destination,
  knownStops = [],
  intermediateStops = 0
) {
  const originCoords = lookupPlaceCoords(origin, knownStops);
  const destCoords = lookupPlaceCoords(destination, knownStops);
  if (!originCoords || !destCoords) {
    return { matched: false, distanceKm: null, durationMin: null };
  }
  const distanceKm = estimateRoadDistanceKm(
    originCoords[0],
    originCoords[1],
    destCoords[0],
    destCoords[1]
  );
  const durationMin = estimateDurationMinutes(distanceKm, intermediateStops);
  return { matched: true, distanceKm, durationMin };
}

export function calculateRouteStopsMetrics(stopRows = [], knownStops = []) {
  if (!stopRows.length) {
    return { matched: false, stops: [], totalDistanceKm: null, totalDurationMin: null };
  }

  const ordered = [...stopRows]
    .sort((a, b) => Number(a.stop_order || 0) - Number(b.stop_order || 0))
    .map((row, idx) => ({ ...row, stop_order: idx + 1 }));

  const stopById = new Map(knownStops.map((s) => [Number(s.id), s]));
  const coordsList = ordered.map((row) => {
    const st = stopById.get(Number(row.stop_id));
    if (!st) return null;
    if (st.latitude != null && st.longitude != null) {
      return [Number(st.latitude), Number(st.longitude)];
    }
    return lookupPlaceCoords(st.name, knownStops);
  });

  let cumulativeDist = 0;
  let prevCoords = null;
  let matchedSegments = 0;

  const updatedStops = ordered.map((row, idx) => {
    const coords = coordsList[idx];
    if (idx === 0) {
      prevCoords = coords;
      return { ...row, distance_from_start_km: 0, minutes_from_start: 0 };
    }
    if (prevCoords && coords) {
      const segDist = estimateRoadDistanceKm(prevCoords[0], prevCoords[1], coords[0], coords[1]);
      cumulativeDist = Math.round((cumulativeDist + segDist) * 10) / 10;
      prevCoords = coords;
      matchedSegments += 1;
    } else if (coords) {
      prevCoords = coords;
    }

    const intermediateCount = Math.max(0, idx - 1);
    const cumMin = estimateDurationMinutes(cumulativeDist, intermediateCount);
    return {
      ...row,
      distance_from_start_km: cumulativeDist,
      minutes_from_start: cumMin,
    };
  });

  const last = updatedStops[updatedStops.length - 1];
  const hasComputedRoute = ordered.length >= 2 && matchedSegments > 0 && last.distance_from_start_km > 0;
  return {
    matched: hasComputedRoute,
    stops: updatedStops,
    totalDistanceKm: hasComputedRoute ? last.distance_from_start_km : null,
    totalDurationMin: hasComputedRoute ? last.minutes_from_start : null,
  };
}

export function addMinutesToTimeString(timeStr, minutesToAdd) {
  if (!timeStr || !Number.isFinite(Number(minutesToAdd))) return timeStr || "08:45";
  const [hStr = "8", mStr = "0"] = String(timeStr).split(":");
  const baseMinutes = Number(hStr) * 60 + Number(mStr);
  const total = ((baseMinutes + Math.round(Number(minutesToAdd))) % 1440 + 1440) % 1440;
  const hh = String(Math.floor(total / 60)).padStart(2, "0");
  const mm = String(total % 60).padStart(2, "0");
  return `${hh}:${mm}`;
}

export function notifyTripsUpdated() {
  window.dispatchEvent(new CustomEvent("cbms:trips-updated"));
  if (typeof BroadcastChannel !== "undefined") {
    try {
      const channel = new BroadcastChannel("cbms_updates");
      channel.postMessage({ type: "trips-updated", at: Date.now() });
      channel.close();
    } catch {
      // Ignore BroadcastChannel errors in restricted contexts
    }
  }
}
