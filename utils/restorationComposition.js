const sharp = require('sharp');

// Compare coarse spatial structure rather than raw brightness. Histogram ranks
// tolerate exposure/gamma/color changes; blur suppresses grain and repaired dust.
async function compareComposition(reference, generated) {
  const side = 64;
  const thumbnails = await Promise.all([reference, generated].map(async bytes => {
    const data = await sharp(bytes, { limitInputPixels: 40000000 }).removeAlpha()
      .resize(side, side, { fit: 'fill' }).greyscale().blur(1.2).raw().toBuffer();
    const histogram = new Uint32Array(256), ranks = new Float64Array(256);
    for (const value of data) histogram[value]++;
    let below = 0;
    for (let i = 0; i < 256; i++) {
      ranks[i] = (below + histogram[i] / 2) / data.length;
      below += histogram[i];
    }
    return Float64Array.from(data, value => ranks[value]);
  }));
  const [a, b] = thumbnails;
  function correlation(scale = 1, dx = 0, dy = 0) {
    let n = 0, sumA = 0, sumB = 0, aa = 0, bb = 0, ab = 0;
    for (let y = 4; y < side - 4; y++) {
      for (let x = 4; x < side - 4; x++) {
        const rx = Math.round((x - 31.5) * scale + 31.5 + dx);
        const ry = Math.round((y - 31.5) * scale + 31.5 + dy);
        if (rx < 4 || rx >= side - 4 || ry < 4 || ry >= side - 4) continue;
        const v = a[ry * side + rx], w = b[y * side + x];
        n++; sumA += v; sumB += w; aa += v * v; bb += w * w; ab += v * w;
      }
    }
    const varianceA = aa - sumA * sumA / n, varianceB = bb - sumB * sumB / n;
    // Flat/blank scans provide too little evidence to accuse a framing change.
    if (varianceA < 1e-5 || varianceB < 1e-5) return null;
    return (ab - sumA * sumB / n) / Math.sqrt(varianceA * varianceB);
  }
  const similarity = correlation();
  if (similarity === null) return { changed: false, similarity, reason: 'insufficient-detail' };
  // A strong match in the original coordinates needs no alignment search.
  if (similarity >= 0.8) return { changed: false, similarity, reason: 'aligned' };
  let reframedSimilarity = similarity;
  for (const scale of [0.8, 0.9, 1, 1.1, 1.25]) {
    for (const dx of [-8, -4, 0, 4, 8]) {
      for (const dy of [-8, -4, 0, 4, 8]) {
        reframedSimilarity = Math.max(reframedSimilarity, correlation(scale, dx, dy) ?? -1);
      }
    }
  }
  // Reject a clear displacement/zoom, or a severe loss of spatial agreement.
  // Moderate restoration differences alone are no longer treated as cropping.
  const displaced = reframedSimilarity > 0.75 && reframedSimilarity - similarity > 0.15;
  return { changed: displaced || similarity < 0.4, similarity, reframedSimilarity,
    reason: displaced ? 'reframed' : similarity < 0.4 ? 'structure-changed' : 'restoration-difference' };
}

module.exports = { compareComposition };
