const sharp = require("sharp");
async function fixture() {
  const width = 96,
    height = 128,
    raw = Buffer.alloc(width * height * 3),
    color = Buffer.alloc(raw.length);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 3,
        v = 40 + ((x * 17 + y * 29 + (x > 35 && y > 60 ? 65 : 0)) % 150);
      raw.fill(v, i, i + 3);
      color[i] = v + 25;
      color[i + 1] = v - 6;
      color[i + 2] = v - 14;
    }
  const png = (bytes) =>
    sharp(bytes, { raw: { width, height, channels: 3 } })
      .png()
      .toBuffer();
  return {
    source: await png(raw),
    guidance: await png(color),
    raw,
    width,
    height,
  };
}
module.exports = { fixture };
