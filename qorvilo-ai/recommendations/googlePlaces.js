
/**
 * QORVILO Google Places Enrichment
 * Verified business matching
 */

const GOOGLE_PLACES_URL =
  "https://places.googleapis.com/v1/places:searchText";

const MAX_MATCH_DISTANCE = 750;
const MIN_NAME_SIMILARITY = 0.60;
// Short-lived in-memory cache of successful matches
const lookupCache = new Map();
const CACHE_MS = 15 * 60 * 1000;
function normalizeName(value) {
  return String(value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}


const GENERIC_NAME_TOKENS = new Set([
  "the",
  "and",
  "restaurant",
  "restaurants",
  "cafe",
  "bar",
  "gastro",
  "eatery",
  "ltd",
  "limited",
  "go"
]);


function getNameSimilarity(first, second) {
  function getMeaningfulTokens(value) {
    return normalizeName(value)
      .split(" ")
      .filter(token =>
        token &&
        !GENERIC_NAME_TOKENS.has(token) &&
        !/^\d+$/.test(token)
      );
  }

  const firstTokens = new Set(getMeaningfulTokens(first));
  const secondTokens = new Set(getMeaningfulTokens(second));

  if (!firstTokens.size || !secondTokens.size) {
    return 0;
  }

  const common = [...firstTokens].filter(
    token => secondTokens.has(token)
  ).length;

  // Measure how much of the shorter business name matches.
  return common / Math.min(
    firstTokens.size,
    secondTokens.size
  );
}



function calculateDistanceMeters(lat1, lon1, lat2, lon2) {
  const toRadians = degrees => degrees * Math.PI / 180;
  const earthRadius = 6371000;

  const dLat = toRadians(lat2 - lat1);
  const dLon = toRadians(lon2 - lon1);

  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRadians(lat1)) *
    Math.cos(toRadians(lat2)) *
    Math.sin(dLon / 2) ** 2;

  return 2 * earthRadius *
    Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function validateMatch(place, candidate) {
  const similarity = getNameSimilarity(
    place.name,
    candidate.displayName?.text
  );

  const location = candidate.location;

  if (
    similarity < MIN_NAME_SIMILARITY ||
    !Number.isFinite(location?.latitude) ||
    !Number.isFinite(location?.longitude) ||
    !Number.isFinite(place.latitude) ||
    !Number.isFinite(place.longitude)
  ) {
    return null;
  }

  const distance = calculateDistanceMeters(
    place.latitude,
    place.longitude,
    location.latitude,
    location.longitude
  );

  if (distance > MAX_MATCH_DISTANCE) {
    return null;
  }

  return {
    similarity,
    distance
  };
}

async function findGooglePlace(place) {
  const apiKey = process.env.GOOGLE_PLACES_API_KEY;

  if (!apiKey) {
    return null;
  }
  const cacheKey = `${place.name}|${place.latitude}|${place.longitude}`;
  const cached = lookupCache.get(cacheKey);

  if (cached && cached.expires > Date.now()) {
    return cached.value;
  }
  const query = [
    place.name,
    place.address
  ].filter(Boolean).join(" ");

  if (!query.trim()) {
    return null;
  }

  const controller = new AbortController();

  const timeout = setTimeout(
    () => controller.abort(),
    10000
  );

  try {
    const response = await fetch(GOOGLE_PLACES_URL, {
      method: "POST",

      headers: {
        "Content-Type": "application/json",
        "X-Goog-Api-Key": apiKey,
        "X-Goog-FieldMask": [
          "places.id",
          "places.displayName",
          "places.formattedAddress",
          "places.location",
          "places.rating",
          "places.userRatingCount",
          "places.priceLevel",
          "places.regularOpeningHours",
          "places.websiteUri",
          "places.nationalPhoneNumber",
          "places.googleMapsUri"
        ].join(",")
      },

      body: JSON.stringify({
        textQuery: query,
        maxResultCount: 5,
        regionCode: "KE",
        locationBias: {
          circle: {
            center: {
              latitude: place.latitude,
              longitude: place.longitude
            },
            radius: 1000
          }
        }
      }),

      signal: controller.signal
    });

    if (!response.ok) {
      console.error(
        "Google Places error:",
        response.status
      );

      return null;
    }

    const data = await response.json();
        if (process.env.PLACES_DEBUG === "1") {
      console.log(`[Google match] "${place.name}": ${data.places?.length || 0} results`);

      (data.places || []).forEach(c => {
        const similarity = getNameSimilarity(place.name, c.displayName?.text).toFixed(2);
        const meters = Number.isFinite(c.location?.latitude)
          ? Math.round(calculateDistanceMeters(
              place.latitude, place.longitude,
              c.location.latitude, c.location.longitude))
          : "?";

        console.log(`    "${c.displayName?.text}" similarity ${similarity}, ${meters} m`);
      });
    }

    const candidates = (data.places || [])
      .map(candidate => ({
        candidate,
        match: validateMatch(place, candidate)
      }))
      .filter(item => item.match !== null);

    if (!candidates.length) {
      return null;
    }

    // Prefer the closest candidate, then the strongest name match.
    candidates.sort((a, b) => {
      const scoreA =
        a.match.similarity * 0.7 +
        (1 - a.match.distance / MAX_MATCH_DISTANCE) * 0.3;

      const scoreB =
        b.match.similarity * 0.7 +
        (1 - b.match.distance / MAX_MATCH_DISTANCE) * 0.3;

      return scoreB - scoreA;
    });

    const match = candidates[0].candidate;

       const result = {
      placeId: match.id || null,
      name: match.displayName?.text || null,
      address: match.formattedAddress || null,
      rating: match.rating ?? null,
      ratingCount: match.userRatingCount ?? null,
      priceLevel: match.priceLevel || null,
      openingHours: match.regularOpeningHours || null,
      website: match.websiteUri || null,
      phone: match.nationalPhoneNumber || null,
      googleMapsUrl: match.googleMapsUri || null,
      attribution: "Google Maps"
    };
    
    if (lookupCache.size > 500) lookupCache.clear();
    lookupCache.set(cacheKey, {
      value: result,
      expires: Date.now() + CACHE_MS
    });

    return result;

  } catch (error) {
    console.error(
      "Google Places lookup failed:",
      error.message
    );

    return null;

  } finally {
    clearTimeout(timeout);
  }
}

async function enrichPlacesWithGoogle(places) {
  if (!Array.isArray(places)) {
    return [];
  }

  const results = new Array(places.length);
  let nextIndex = 0;

  async function worker() {
    while (nextIndex < places.length) {
      const index = nextIndex++;

      results[index] = await findGooglePlace(
        places[index]
      );
    }
  }

  const workerCount = Math.min(5, places.length);

  await Promise.all(
    Array.from(
      { length: workerCount },
      () => worker()
    )
  );

  return places.map((place, index) => ({
    ...place,
    googlePlaces: results[index]
  }));
}

module.exports = {
  enrichPlacesWithGoogle
};
