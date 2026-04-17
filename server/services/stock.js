const PEXELS_API_BASE = 'https://api.pexels.com/v1';
const DEFAULT_IMAGE_COUNT = 3;

function normalizeText(value) {
  return String(value || '').replace(/\s+/g, ' ').trim();
}

async function fetchPexelsImages(query, count = DEFAULT_IMAGE_COUNT) {
  const apiKey = process.env.PEXELS_API_KEY || process.env.PIXELS_API_KEY;
  if (!apiKey) {
    return [];
  }

  const safeQuery = normalizeText(query);
  if (!safeQuery) {
    return [];
  }

  const url = new URL(`${PEXELS_API_BASE}/search`);
  url.searchParams.set('query', safeQuery);
  url.searchParams.set('orientation', 'portrait');
  url.searchParams.set('per_page', String(Math.max(1, Math.min(10, Number(count) || DEFAULT_IMAGE_COUNT))));

  const response = await fetch(url, {
    headers: {
      Authorization: apiKey
    }
  });

  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message = payload?.error || payload?.message || `Pexels request failed with status ${response.status}`;
    throw new Error(message);
  }

  return (payload.photos || [])
    .map(photo => photo?.src?.portrait || photo?.src?.large2x || photo?.src?.large)
    .filter(Boolean);
}

async function resolveImageUrls({ images, title, details, targetCount = DEFAULT_IMAGE_COUNT }) {
  const providedImages = Array.isArray(images)
    ? images.map(normalizeText).filter(Boolean)
    : [];

  if (providedImages.length > 0) {
    return {
      images: providedImages,
      source: 'user'
    };
  }

  const query = [title, details].map(normalizeText).filter(Boolean).join(' ');
  const pexelsImages = await fetchPexelsImages(query, targetCount);

  return {
    images: pexelsImages,
    source: pexelsImages.length > 0 ? 'pexels' : 'none'
  };
}

module.exports = { resolveImageUrls, fetchPexelsImages };
