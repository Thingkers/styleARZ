/**
 * Garment colour analysis & harmonious blurred studio backdrop palette.
 * Shared by:
 *  - Admin photo enhancement (bakes blurred cloth-matched backdrop into new/beautified photos)
 *  - Storefront StudioProductImage (instantly fills existing white-background product photos)
 */

export function luminance(r, g, b) {
  return 0.2126 * r + 0.7152 * g + 0.722 * 0.1 * b + 0.0722 * b * 0.9;
}

export function rgbToHsl(r, g, b) {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  if (max === min) return { h: 0, s: 0, l };
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = 0;
  if (max === rn) h = (gn - bn) / d + (gn < bn ? 6 : 0);
  else if (max === gn) h = (bn - rn) / d + 2;
  else h = (rn - gn) / d + 4;
  return { h: (h * 60) % 360, s, l };
}

export function hslToCss(h, s, l, alpha = 1) {
  const hh = ((h % 360) + 360) % 360;
  const ss = Math.max(0, Math.min(100, Math.round(s * 100)));
  const ll = Math.max(0, Math.min(100, Math.round(l * 100)));
  if (alpha < 1) return `hsla(${Math.round(hh)}, ${ss}%, ${ll}%, ${alpha.toFixed(3)})`;
  return `hsl(${Math.round(hh)}, ${ss}%, ${ll}%)`;
}

function cornerSamples(data, width, height, patchSize) {
  const size = Math.max(2, Math.min(patchSize, Math.floor(Math.min(width, height) / 4)));
  const origins = [
    [0, 0],
    [width - size, 0],
    [0, height - size],
    [width - size, height - size],
  ];
  return origins.map(([ox, oy]) => {
    let r = 0;
    let g = 0;
    let b = 0;
    let n = 0;
    for (let y = oy; y < oy + size; y++) {
      for (let x = ox; x < ox + size; x++) {
        const i = (y * width + x) * 4;
        r += data[i];
        g += data[i + 1];
        b += data[i + 2];
        n += 1;
      }
    }
    const mr = r / n;
    const mg = g / n;
    const mb = b / n;
    const yVal = 0.2126 * mr + 0.7152 * mg + 0.0722 * mb;
    const chroma = Math.max(mr, mg, mb) - Math.min(mr, mg, mb);
    return { r: mr, g: mg, b: mb, y: yVal, chroma };
  });
}

/**
 * Returns true when an image clearly has a white / near-white studio background
 * (at least 3 corners are bright near-white and corners agree closely).
 */
export function hasWhiteBackground(data, width, height) {
  const samples = cornerSamples(data, width, height, Math.max(3, Math.floor(Math.min(width, height) * 0.08)));
  const whiteCorners = samples.filter((s) => s.y >= 228 && s.chroma <= 24);
  if (whiteCorners.length < 3) return false;
  let maxDist = 0;
  for (let i = 0; i < whiteCorners.length; i++) {
    for (let j = i + 1; j < whiteCorners.length; j++) {
      const dr = whiteCorners[i].r - whiteCorners[j].r;
      const dg = whiteCorners[i].g - whiteCorners[j].g;
      const db = whiteCorners[i].b - whiteCorners[j].b;
      maxDist = Math.max(maxDist, Math.sqrt(dr * dr + dg * dg + db * db));
    }
  }
  return maxDist < 30;
}

/**
 * Extract a harmonious, soft editorial studio backdrop palette from garment pixels.
 * Ignores transparent pixels and pure-white background leftovers.
 */
export function extractGarmentPalette(data, width, height, bounds = null) {
  const minX = bounds ? Math.max(0, bounds.minX) : 0;
  const minY = bounds ? Math.max(0, bounds.minY) : 0;
  const maxX = bounds ? Math.min(width - 1, bounds.maxX) : width - 1;
  const maxY = bounds ? Math.min(height - 1, bounds.maxY) : height - 1;

  // 18 hue buckets (20° each) weighted by saturation so colourful garments pick up their true tone.
  const buckets = Array.from({ length: 18 }, () => ({ weight: 0, hCos: 0, hSin: 0, s: 0, l: 0 }));
  let neutralR = 0;
  let neutralG = 0;
  let neutralB = 0;
  let neutralCount = 0;
  let chromaticTotal = 0;

  const step = Math.max(1, Math.floor(Math.max(maxX - minX, maxY - minY) / 96));

  for (let y = minY; y <= maxY; y += step) {
    for (let x = minX; x <= maxX; x += step) {
      const i = (y * width + x) * 4;
      const a = data[i + 3];
      if (a < 128) continue;
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      const chroma = Math.max(r, g, b) - Math.min(r, g, b);
      // Skip near-white background pixels
      if (lum > 236 && chroma < 22) continue;

      neutralR += r;
      neutralG += g;
      neutralB += b;
      neutralCount += 1;

      const { h, s, l } = rgbToHsl(r, g, b);
      if (s >= 0.14 && l >= 0.08 && l <= 0.9) {
        const idx = Math.floor(((h % 360) + 360) % 360 / 20) % 18;
        const w = (0.35 + s * 1.4) * (1 - Math.abs(l - 0.48) * 0.65);
        const rad = (h * Math.PI) / 180;
        buckets[idx].weight += w;
        buckets[idx].hCos += Math.cos(rad) * w;
        buckets[idx].hSin += Math.sin(rad) * w;
        buckets[idx].s += s * w;
        buckets[idx].l += l * w;
        chromaticTotal += w;
      }
    }
  }

  // Sort hue buckets by weight to find primary & secondary garment tones
  const ranked = buckets
    .map((b, idx) => ({ ...b, idx }))
    .filter((b) => b.weight > 0)
    .sort((a, b) => b.weight - a.weight);

  if (ranked.length && chromaticTotal > neutralCount * 0.08) {
    const primary = ranked[0];
    const h1 = ((Math.atan2(primary.hSin, primary.hCos) * 180) / Math.PI + 360) % 360;
    const s1 = primary.s / primary.weight;
    const l1 = primary.l / primary.weight;

    // Secondary tone: pick a distinct hue bucket if present, else gentle analogous shift (+26°)
    const secondary = ranked.find((b) => {
      const diff = Math.abs(b.idx - primary.idx);
      return Math.min(diff, 18 - diff) >= 2 && b.weight > primary.weight * 0.18;
    });
    const h2 = secondary
      ? ((Math.atan2(secondary.hSin, secondary.hCos) * 180) / Math.PI + 360) % 360
      : (h1 + 26) % 360;
    const s2 = secondary ? secondary.s / secondary.weight : s1 * 0.85;

    // Soft editorial studio backdrop: airy lightness so garment always pops cleanly,
    // with rich enough tint to harmonize unmistakably with the cloth's colour.
    const bgSat1 = Math.max(0.2, Math.min(0.42, s1 * 0.62));
    const bgSat2 = Math.max(0.18, Math.min(0.38, s2 * 0.56));
    const centerL = l1 < 0.35 ? 0.9 : 0.92;
    const midL = l1 < 0.35 ? 0.85 : 0.87;
    const edgeL = l1 < 0.35 ? 0.78 : 0.81;

    return {
      isNeutral: false,
      hue: h1,
      center: hslToCss(h1, bgSat1 * 0.7, centerL),
      mid: hslToCss(h1, bgSat1, midL),
      edge: hslToCss(h2, bgSat2, edgeL),
      glowA: hslToCss(h1, Math.min(0.55, bgSat1 * 1.25), 0.76, 0.42),
      glowB: hslToCss(h2, Math.min(0.5, bgSat2 * 1.2), 0.74, 0.36),
    };
  }

  // Neutral garments (black, white, charcoal, ivory, grey) → warm editorial stone/sand studio backdrop
  const avgLum = neutralCount
    ? (0.2126 * (neutralR / neutralCount) + 0.7152 * (neutralG / neutralCount) + 0.0722 * (neutralB / neutralCount)) / 255
    : 0.5;
  // Slightly warmer sand for dark garments, cooler soft parchment-taupe for white/light garments
  const baseHue = avgLum > 0.65 ? 32 : 36;
  return {
    isNeutral: true,
    hue: baseHue,
    center: hslToCss(baseHue, 0.16, 0.91),
    mid: hslToCss(baseHue, 0.19, 0.86),
    edge: hslToCss(baseHue - 6, 0.18, 0.8),
    glowA: hslToCss(baseHue, 0.24, 0.76, 0.34),
    glowB: hslToCss(baseHue - 12, 0.2, 0.74, 0.3),
  };
}

/**
 * Fast client-side analysis of an already-loaded HTMLImageElement.
 * Cached per image src so each product image is analyzed at most once (<1ms).
 */
const analysisCache = new Map();

export function analyzeLoadedImage(imgEl, srcKey) {
  const key = srcKey || imgEl?.currentSrc || imgEl?.src || "";
  if (!key) return { whiteBg: false, palette: null };
  if (analysisCache.has(key)) return analysisCache.get(key);

  const w = imgEl?.naturalWidth || 0;
  const h = imgEl?.naturalHeight || 0;
  if (!w || !h) return { whiteBg: false, palette: null };

  try {
    const sampleEdge = 48;
    const scale = Math.min(1, sampleEdge / Math.max(w, h));
    const sw = Math.max(12, Math.round(w * scale));
    const sh = Math.max(12, Math.round(h * scale));
    const canvas = document.createElement("canvas");
    canvas.width = sw;
    canvas.height = sh;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    ctx.drawImage(imgEl, 0, 0, sw, sh);
    const { data } = ctx.getImageData(0, 0, sw, sh);

    const whiteBg = hasWhiteBackground(data, sw, sh);
    const result = whiteBg
      ? { whiteBg: true, palette: extractGarmentPalette(data, sw, sh) }
      : { whiteBg: false, palette: null };
    analysisCache.set(key, result);
    return result;
  } catch {
    const fallback = { whiteBg: false, palette: null };
    analysisCache.set(key, fallback);
    return fallback;
  }
}
