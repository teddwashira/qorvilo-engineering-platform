
/**
 * QORVILO Smart Lifestyle Recommendations
 * Geoapify Places Discovery Engine v0.3
 */

const CACHE_DURATION = 15 * 60 * 1000;
const DEFAULT_RADIUS = 3000;
const MAX_LIMIT = 20;

const cache = new Map();

const CATEGORY_MAP = {
  restaurants: "catering.restaurant",
  groceries: "commercial.supermarket",
  hotels: "accommodation.hotel",
  schools: "education.school",
  all: [
    "catering.restaurant",
    "commercial.supermarket",
    "accommodation.hotel",
    "education.school"
  ].join(",")
};

function normalizeLocation(value) {
  return String(value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

async function fetchJson(url) {
  const controller = new AbortController();

  const timeout = setTimeout(
    () => controller.abort(),
    20000
  );

  try {
    const response = await fetch(url, {
      signal: controller.signal
    });

    if (!response.ok) {
      throw new Error(
        `Geoapify request failed: HTTP ${response.status}`
      );
    }

    return await response.json();
  } finally {
    clearTimeout(timeout);
  }
}

async function geocodeLocation(location, apiKey) {
  const parts = location.split(",");
  const requestedArea = normalizeLocation(parts[0]);
  const requestedCity = normalizeLocation(parts[1] || "");

  const params = new URLSearchParams({
    text: location,
    type: "locality",
    format: "json",
    limit: "20",
    filter: "countrycode:ke",
    apiKey
  });

  const data = await fetchJson(
    `https://api.geoapify.com/v1/geocode/search?${params}`
  );

  if (!data.results || data.results.length === 0) {
    throw new Error(`Location not found: ${location}`);
  }

  const candidates = data.results.filter(result => {
    const name = normalizeLocation(result.name);
    const city = normalizeLocation(result.city);
    const formatted = normalizeLocation(result.formatted);

    const validType = [
      "suburb",
      "neighbourhood",
      "district",
      "locality",
      "city"
    ].includes(result.result_type);

    const exactArea = name === requestedArea;

    const correctCity =
      !requestedCity ||
      city === requestedCity ||
      formatted.includes(requestedCity);

    return validType && exactArea && correctCity;
  });

  if (candidates.length === 0) {
    throw new Error(
      `Could not verify ${location}. Please check the area and city.`
    );
  }

  candidates.sort((a, b) => {
    const typePriority = {
      suburb: 5,
      neighbourhood: 4,
      district: 3,
      locality: 2,
      city: 1
    };

    return (
      (typePriority[b.result_type] || 0) -
      (typePriority[a.result_type] || 0)
    );
  });

  const result = candidates[0];

  if (
    !Number.isFinite(result.lat) ||
    !Number.isFinite(result.lon)
  ) {
    throw new Error("Geoapify returned invalid coordinates.");
  }

  return {
    name: result.name || location,
    formatted: result.formatted || location,
    lat: result.lat,
    lon: result.lon,
    resultType: result.result_type
  };
}

function formatPlace(feature) {
  const properties = feature.properties || {};

  return {
    id: properties.place_id || null,
    name: properties.name || "Unnamed place",
    address:
      properties.formatted ||
      properties.address_line1 ||
      "Address unavailable",
    latitude: properties.lat ?? null,
    longitude: properties.lon ?? null,
    distance: Number.isFinite(properties.distance)
      ? Math.round(properties.distance)
      : null,
    categories: properties.categories || [],
    estimatedCost: null,
    website: properties.website || null,
    phone: properties.datasource?.raw?.phone || null,
    openingHours: properties.opening_hours || null,
    source: "Geoapify"
  };
}

async function searchPlaces({
  location,
  category = "restaurants",
  limit = 10
}) {
  if (!location || typeof location !== "string") {
    throw new Error("A valid search location is required.");
  }

  const apiKey = process.env.GEOAPIFY_API_KEY;

  if (!apiKey) {
    throw new Error("GEOAPIFY_API_KEY is missing from .env.");
  }

  if (!CATEGORY_MAP[category]) {
    throw new Error("Unsupported place category.");
  }

  const safeLimit = Math.min(
    Math.max(Number(limit) || 10, 1),
    MAX_LIMIT
  );

  const cacheKey = [
    normalizeLocation(location),
    category,
    safeLimit
  ].join("|");

  const cached = cache.get(cacheKey);

  if (
    cached &&
    Date.now() - cached.timestamp < CACHE_DURATION
  ) {
    return cached.data;
  }

  const coordinates = await geocodeLocation(location, apiKey);

  const geoapifyParams = new URLSearchParams({
    categories: CATEGORY_MAP[category],
    filter: `circle:${coordinates.lon},${coordinates.lat},${DEFAULT_RADIUS}`,
    bias: `proximity:${coordinates.lon},${coordinates.lat}`,
    limit: String(safeLimit),
    apiKey
  });

  const placesData = await fetchJson(
    `https://api.geoapify.com/v2/places?${geoapifyParams}`
  );

  const places = (placesData.features || [])
    .map(formatPlace)
    .filter(place =>
      place.name !== "Unnamed place" &&
      Number.isFinite(place.latitude) &&
      Number.isFinite(place.longitude)
    );

  const result = {
    success: true,
    searchLocation: coordinates.formatted,
    coordinates: {
      latitude: coordinates.lat,
      longitude: coordinates.lon
    },
    recommendationCount: places.length,
    places,
    source: "Geoapify"
  };

  cache.set(cacheKey, {
    timestamp: Date.now(),
    data: result
  });

  return result;
}

module.exports = {
  searchPlaces
};
