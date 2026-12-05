const sharp = require("sharp");
const { compareComposition } = require("./restorationComposition");
const fail = (message) => Object.assign(new Error(message), { status: 422 });

async function pixels(bytes, size) {
  let image = sharp(bytes, { limitInputPixels: 40000000 })
    .rotate()
    .removeAlpha()
    .toColourspace("srgb");
  if (size) image = image.resize(size.width, size.height, { fit: "fill" });
  return image.raw().toBuffer({ resolveWithObject: true });
}

async function assertAligned(source, generated) {
  const [a, b] = await Promise.all([
    sharp(source).rotate().metadata(),
    sharp(generated).metadata(),
  ]);
  const aw = [5, 6, 7, 8].includes(a.orientation) ? a.height : a.width;
  const ah = [5, 6, 7, 8].includes(a.orientation) ? a.width : a.height;
  if (Math.abs(aw / ah - b.width / b.height) > 0.015)
    throw fail(
      "Generated color has different framing. Generate another preview.",
    );
  const check = await compareComposition(
    await sharp(source).rotate().png().toBuffer(),
    generated,
  );
  if (check.changed || check.similarity === null || check.similarity < 0.8) {
    throw fail(
      "Color alignment could not be verified. No displaced colors were applied. Try another preview.",
    );
  }
  return check;
}

// Rec.709 luma is taken exclusively from the source. Chroma is gamut-limited
// along a constant-luma ray, avoiding clipping-induced exposure/texture changes.
async function colorOnly(
  source,
  guidance,
  strength = 1,
  { validateAlignment = true } = {},
) {
  if (!Number.isFinite(strength) || strength < 0 || strength > 1)
    throw fail("Color strength must be between 0 and 1.");
  if (validateAlignment) await assertAligned(source, guidance);
  const original = await pixels(source);
  const generated = await pixels(guidance, original.info);
  const output = Buffer.alloc(original.data.length);
  for (let i = 0; i < output.length; i += 3) {
    const a = original.data,
      b = generated.data;
    const y = a[i] * 0.2126 + a[i + 1] * 0.7152 + a[i + 2] * 0.0722;
    const by = b[i] * 0.2126 + b[i + 1] * 0.7152 + b[i + 2] * 0.0722;
    const chroma = [
      (a[i] - y) * (1 - strength) + (b[i] - by) * strength,
      (a[i + 1] - y) * (1 - strength) + (b[i + 1] - by) * strength,
      (a[i + 2] - y) * (1 - strength) + (b[i + 2] - by) * strength,
    ];
    let gamut = 1;
    for (const c of chroma)
      if (c > 0) gamut = Math.min(gamut, (255 - y) / c);
      else if (c < 0) gamut = Math.min(gamut, -y / c);
    for (let k = 0; k < 3; k++)
      output[i + k] = Math.round(y + chroma[k] * gamut);
  }
  return sharp(output, {
    raw: {
      width: original.info.width,
      height: original.info.height,
      channels: 3,
    },
  })
    .png()
    .toBuffer();
}

async function maskedEdit(source, generated, mask, feather = 0) {
  if (!Number.isFinite(feather) || feather < 0 || feather > 0.02)
    throw fail("Invalid mask feather.");
  const a = await pixels(source),
    b = await pixels(generated, a.info);
  let selection = sharp(mask, { limitInputPixels: 2048 * 2048 })
    .removeAlpha()
    .greyscale()
    .resize(a.info.width, a.info.height, { kernel: "nearest" });
  const radius = Math.min(20, Math.max(a.info.width, a.info.height) * feather);
  if (radius >= 0.3) selection = selection.blur(radius);
  const alpha = await selection.raw().toBuffer();
  const output = Buffer.from(a.data);
  for (let p = 0; p < alpha.length; p++)
    if (alpha[p])
      for (let k = 0; k < 3; k++) {
        const i = p * 3 + k;
        output[i] = Math.round(
          a.data[i] + ((b.data[i] - a.data[i]) * alpha[p]) / 255,
        );
      }
  return sharp(output, {
    raw: { width: a.info.width, height: a.info.height, channels: 3 },
  })
    .png()
    .toBuffer();
}
module.exports = { colorOnly, maskedEdit, assertAligned, pixels };
