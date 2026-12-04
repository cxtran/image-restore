const sharp = require('sharp');

// The tested Natural finish changes chroma only. No reshaping, sharpening,
// face replacement or second AI generation; monochrome stays monochrome.
async function naturalColor(bytes) {
  const { data, info } = await sharp(bytes, { limitInputPixels: 40000000 })
    .removeAlpha().toColourspace('srgb').raw().toBuffer({ resolveWithObject: true });
  const output = Buffer.alloc(data.length);
  for (let i = 0; i < data.length; i += 3) {
    const r = data[i], g = data[i + 1], b = data[i + 2];
    const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    const mask = Math.max(0, Math.min(1, (r - b) / 35)) * Math.max(0, Math.min(1, luminance / 45));
    const warmR = 1.5 * mask, warmB = -1.5 * mask;
    const warmG = -(0.2126 * warmR + 0.0722 * warmB) / 0.7152;
    output[i] = Math.max(0, Math.min(255, Math.round(luminance + (r - luminance) * 1.18 + warmR)));
    output[i + 1] = Math.max(0, Math.min(255, Math.round(luminance + (g - luminance) * 1.18 + warmG)));
    output[i + 2] = Math.max(0, Math.min(255, Math.round(luminance + (b - luminance) * 1.18 + warmB)));
  }
  return sharp(output, { raw: { width: info.width, height: info.height, channels: 3 } }).png().toBuffer();
}

async function compositionSimilarity(reference, generated) {
  const thumbnails = await Promise.all([reference, generated].map(bytes => sharp(bytes)
    .resize(96, 96, { fit: 'fill' }).greyscale().raw().toBuffer()));
  const [a, b] = thumbnails;
  const meanA = a.reduce((sum, value) => sum + value, 0) / a.length;
  const meanB = b.reduce((sum, value) => sum + value, 0) / b.length;
  let covariance = 0, varianceA = 0, varianceB = 0;
  for (let i = 0; i < a.length; i++) {
    const x = a[i] - meanA, y = b[i] - meanB;
    covariance += x * y; varianceA += x * x; varianceB += y * y;
  }
  if (varianceA < 1 || varianceB < 1) return a.every((value, i) => Math.abs(value - b[i]) <= 3) ? 1 : 0;
  return covariance / Math.sqrt(varianceA * varianceB);
}

// Treat near-neutral scans (including lightly tinted paper) as monochrome.
// Inspect midtones so white borders and black margins do not dominate.
async function hasColor(bytes) {
  const { data } = await sharp(bytes, { limitInputPixels: 40000000 }).resize(128, 128, { fit: 'inside' })
    .removeAlpha().toColourspace('srgb').raw().toBuffer({ resolveWithObject: true });
  let count = 0, saturation = 0, colored = 0, rg = 0, bg = 0, rg2 = 0, bg2 = 0;
  for (let i = 0; i < data.length; i += 3) {
    const r = data[i], g = data[i + 1], b = data[i + 2];
    const maximum = Math.max(r, g, b), range = maximum - Math.min(r, g, b);
    const luminance = r * 0.2126 + g * 0.7152 + b * 0.0722;
    if ((luminance < 25 || luminance > 230) && range < 30) continue;
    const sat = maximum ? range / maximum : 0, a = (r - g) / 255, c = (b - g) / 255;
    count++; saturation += sat; if (sat > 0.12) colored++;
    rg += a; bg += c; rg2 += a * a; bg2 += c * c;
  }
  if (!count) return false;
  const diversity = Math.sqrt(Math.max(0, rg2 / count - (rg / count) ** 2 + bg2 / count - (bg / count) ** 2));
  return (saturation / count >= 0.1 && colored / count >= 0.2) || (diversity > 0.045 && colored / count > 0.1);
}

async function resolveColorMode(reference, prompt = '', sourceHasColor) {
  const { requestsColorization, requestsMonochrome } = require('./restorationIntent');
  if (requestsColorization(prompt)) return 'colorize';
  if (requestsMonochrome(prompt)) return 'monochrome';
  return (sourceHasColor ?? await hasColor(reference)) ? 'color' : 'monochrome';
}

async function preserveOutputColor(bytes, mode) {
  if (mode === 'monochrome') {
    return sharp(bytes, { limitInputPixels: 40000000 }).greyscale().toColourspace('srgb').png().toBuffer();
  }
  if ((mode === 'color' || mode === 'colorize') && !await hasColor(bytes)) {
    throw Object.assign(new Error(mode === 'colorize' ?
      'The model did not add color. Generate a new preview.' :
      'The model removed the photo colors. Generate a new preview.'), { status: 422 });
  }
  return bytes;
}

module.exports = { naturalColor, compositionSimilarity, hasColor, resolveColorMode, preserveOutputColor };
