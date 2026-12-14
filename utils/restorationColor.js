const sharp = require('sharp');

// Recover Qwen's lost exposure against the source for both restoration and
// colorization. Neither path reshapes or regenerates faces.
async function naturalColor(bytes, { reference, preserveSourceColors = false, brightness = 1, warmth = 0 } = {}) {
  const { data, info } = await sharp(bytes, { limitInputPixels: 40000000 })
    .removeAlpha().toColourspace('srgb').raw().toBuffer({ resolveWithObject: true });
  const output = Buffer.alloc(data.length);
  let sourceColors;
  if (reference && preserveSourceColors) {
    // Preserve small source-color features (iris, lips, fabric accents).
    // A coarse 128px color map averages them into surrounding skin or hair.
    // Filter isolated scan noise at source resolution, then align the colors
    // to the output without blurring whole facial features together.
    const field = async image => {
      const filtered = await sharp(image, { limitInputPixels: 40000000 })
        .removeAlpha().toColourspace('srgb').median(3).png().toBuffer();
      return sharp(filtered).resize(info.width, info.height, { fit: 'fill' }).raw().toBuffer();
    };
    sourceColors = await field(reference);
  }
  // Estimate a warm cast only from bright, nearly neutral pixels. Never use
  // the average portrait color: skin, hair and clothing are not gray cards.
  const sample = await sharp(bytes).resize(128, 128, { fit: 'inside' }).removeAlpha().toColourspace('srgb').raw().toBuffer();
  const reds = [], blues = [];
  for (let i = 0; i < sample.length; i += 3) {
    const r = sample[i], g = sample[i + 1], b = sample[i + 2];
    if (Math.min(r, g, b) < 175 || Math.max(r, g, b) > 248 || Math.max(r, g, b) - Math.min(r, g, b) > 24) continue;
    reds.push(r - g); blues.push(g - b);
  }
  const median = values => { values.sort((a, b) => a - b); return values[Math.floor(values.length / 2)] || 0; };
  const enoughNeutrals = reds.length >= Math.max(32, sample.length / 3 * 0.02);
  const redCast = enoughNeutrals ? median(reds) : 0;
  const blueDeficit = enoughNeutrals ? median(blues) : 0;
  const correctWarmth = redCast >= 2 && blueDeficit >= 2;
  const redCorrection = correctWarmth ? Math.min(8, redCast) : 0;
  const blueCorrection = correctWarmth ? Math.min(8, blueDeficit) : 0;
  let exposure = 1;
  if (reference) {
    const medianLight = async image => {
      const pixels = await sharp(image).resize(128, 128, { fit: 'inside' }).removeAlpha().toColourspace('srgb').raw().toBuffer();
      const levels = [];
      for (let i = 0; i < pixels.length; i += 3) {
        const light = pixels[i] * 0.2126 + pixels[i + 1] * 0.7152 + pixels[i + 2] * 0.0722;
        if (light > 20 && light < 235) levels.push(light);
      }
      levels.sort((a, b) => a - b);
      return levels.length ? levels[Math.floor(levels.length / 2)] : 0;
    };
    const [original, generated] = await Promise.all([medianLight(reference), medianLight(bytes)]);
    // Lift only an unintended loss of exposure, by at most 25%. Do not turn
    // a dark original into a bright portrait or infer white balance from skin.
    if (generated > 0 && original > generated) exposure = Math.min(1.25, original / generated);
  }
  for (let i = 0; i < data.length; i += 3) {
    const r = data[i], g = data[i + 1], b = data[i + 2];
    const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    // Keep the model's chroma neutral: extra saturation and warmth exaggerated
    // orange skin in Qwen portraits. Exposure recovery adds equal RGB amounts.
    const lift = Math.max(0, Math.min(luminance * (exposure * brightness - 1), 255 - Math.max(r, g, b)));
    // Preserve luminance and ease the correction out near black/white to avoid
    // clipping or turning neutral highlights blue. Maximum shift is bounded.
    const weight = Math.max(0, Math.min(1, luminance / 40, (255 - luminance) / 30));
    let channels;
    if (sourceColors) {
      // "As original" locks color to the source, rather than retaining a
      // percentage of Qwen's invented warmth. Transfer source chroma;
      // generated luminance keeps repaired texture, strands and shading.
      const redGreen = sourceColors[i] - sourceColors[i + 1];
      const blueGreen = sourceColors[i + 2] - sourceColors[i + 1];
      let light = Math.min(255, luminance + lift);
      const sr = sourceColors[i], sg = sourceColors[i + 1], sb = sourceColors[i + 2];
      const sourceLight = sr * 0.2126 + sg * 0.7152 + sb * 0.0722;
      const sourceRange = Math.max(sr, sg, sb) - Math.min(sr, sg, sb);
      const smooth = value => { const x = Math.max(0, Math.min(1, value)); return x * x * (3 - 2 * x); };
      // Qwen may invent pale strands in originally dark hair. Source-based
      // shadow protection limits only excessive new brightness in dark,
      // nearly neutral regions; original gray hair/highlights remain intact.
      const shadowConfidence = smooth((85 - sourceLight) / 35) * smooth((28 - sourceRange) / 16);
      const shadowLimit = sourceLight + Math.max(8, sourceLight * 0.25);
      light -= Math.max(0, light - shadowLimit) * shadowConfidence;
      const green = light - 0.2126 * redGreen - 0.0722 * blueGreen;
      const offsets = [green + redGreen - light, green - light, green + blueGreen - light];
      // Reduce chroma only when required to fit the RGB gamut; never clip one
      // channel independently and introduce a new orange/blue cast.
      let scale = 1;
      for (const offset of offsets) {
        if (offset > 0) scale = Math.min(scale, (255 - light) / offset);
        else if (offset < 0) scale = Math.min(scale, -light / offset);
      }
      channels = offsets.map(offset => light + offset * scale);
    } else {
      const compensation = (0.2126 * redCorrection - 0.0722 * blueCorrection) * weight;
      channels = [r + lift - redCorrection * weight + compensation, g + lift + compensation, b + lift + blueCorrection * weight + compensation];
    }
    if (warmth > 0) {
      const compensation = (0.2126 - 0.0722 * 0.5) * warmth;
      const tint = [warmth - compensation, -compensation, -warmth * 0.5 - compensation];
      let strength = 1;
      for (let channel = 0; channel < 3; channel++) {
        if (tint[channel] > 0) strength = Math.min(strength, (255 - channels[channel]) / tint[channel]);
        else if (tint[channel] < 0) strength = Math.min(strength, -channels[channel] / tint[channel]);
      }
      channels = channels.map((value, channel) => value + tint[channel] * Math.max(0, strength));
    }
    for (let channel = 0; channel < 3; channel++) output[i + channel] = Math.max(0, Math.min(255, Math.round(channels[channel])));
  }
  return sharp(output, { raw: { width: info.width, height: info.height, channels: 3 } }).png().toBuffer();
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

async function resolveColorMode(reference, prompt = '', sourceHasColor, selection) {
  if (selection === 'monochrome') return 'monochrome';
  if (selection === 'color') return (sourceHasColor ?? await hasColor(reference)) ? 'color' : 'colorize';
  if (selection === 'original') return (sourceHasColor ?? await hasColor(reference)) ? 'color' : 'monochrome';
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

module.exports = { naturalColor, hasColor, resolveColorMode, preserveOutputColor };
