const sharp = require("sharp");
const invalid = () =>
  Object.assign(
    new Error(
      "Use four distinct corners in clockwise order: top left, top right, bottom right, bottom left.",
    ),
    { status: 422 },
  );
function corners(value) {
  if (
    !Array.isArray(value) ||
    value.length !== 4 ||
    value.some(
      (p) =>
        !Array.isArray(p) ||
        p.length !== 2 ||
        p.some((n) => !Number.isFinite(n) || n < 0 || n > 1),
    )
  )
    throw invalid();
  let area = 0;
  for (let i = 0; i < 4; i++) {
    const a = value[i],
      b = value[(i + 1) % 4],
      c = value[(i + 2) % 4];
    if ((b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]) <= 0.0001)
      throw invalid();
    area += a[0] * b[1] - b[0] * a[1];
  }
  if (area < 0.02) throw invalid();
  return value;
}
// Unit-square to quadrilateral homography. The inverse sampler never makes holes.
function mapping(points) {
  const p = corners(points),
    [a, b, c, d] = p;
  const dx1 = b[0] - c[0],
    dx2 = d[0] - c[0],
    dx3 = a[0] - b[0] + c[0] - d[0];
  const dy1 = b[1] - c[1],
    dy2 = d[1] - c[1],
    dy3 = a[1] - b[1] + c[1] - d[1];
  const det = dx1 * dy2 - dx2 * dy1;
  if (Math.abs(det) < 1e-8) throw invalid();
  const g = (dx3 * dy2 - dx2 * dy3) / det,
    h = (dx1 * dy3 - dx3 * dy1) / det;
  return (u, v) => {
    const q = g * u + h * v + 1;
    return [
      ((b[0] - a[0] + g * b[0]) * u + (d[0] - a[0] + h * d[0]) * v + a[0]) / q,
      ((b[1] - a[1] + g * b[1]) * u + (d[1] - a[1] + h * d[1]) * v + a[1]) / q,
    ];
  };
}
async function prepareScan(bytes, settings = {}) {
  const p = corners(settings.corners),
    rotate = Number(settings.rotate || 0);
  if (![0, 90, 180, 270].includes(rotate)) throw invalid();
  const { data, info } = await sharp(bytes, { limitInputPixels: 40000000 })
    .rotate()
    .removeAlpha()
    .toColourspace("srgb")
    .raw()
    .toBuffer({ resolveWithObject: true });
  const { width: w, height: h, channels } = info,
    dist = (a, b) => Math.hypot((a[0] - b[0]) * w, (a[1] - b[1]) * h);
  const width = Math.max(
      2,
      Math.floor(Math.min(dist(p[0], p[1]), dist(p[3], p[2]))),
    ),
    height = Math.max(
      2,
      Math.floor(Math.min(dist(p[0], p[3]), dist(p[1], p[2]))),
    );
  if (width * height > 20000000)
    throw Object.assign(
      new Error("Prepared scan exceeds 20 megapixels. Crop more closely."),
      { status: 422 },
    );
  const output = Buffer.alloc(width * height * 3),
    map = mapping(p);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const [u, v] = map(x / (width - 1), y / (height - 1)),
        sx = Math.max(0, Math.min(w - 1, u * (w - 1))),
        sy = Math.max(0, Math.min(h - 1, v * (h - 1)));
      const x0 = Math.floor(sx),
        y0 = Math.floor(sy),
        x1 = Math.min(w - 1, x0 + 1),
        y1 = Math.min(h - 1, y0 + 1),
        fx = sx - x0,
        fy = sy - y0;
      for (let c = 0; c < 3; c++)
        output[(y * width + x) * 3 + c] = Math.round(
          (data[(y0 * w + x0) * channels + c] * (1 - fx) +
            data[(y0 * w + x1) * channels + c] * fx) *
            (1 - fy) +
            (data[(y1 * w + x0) * channels + c] * (1 - fx) +
              data[(y1 * w + x1) * channels + c] * fx) *
              fy,
        );
    }
  let pipeline = sharp(output, { raw: { width, height, channels: 3 } }).rotate(
    rotate,
  );
  const crop = settings.crop;
  if (crop) {
    if (
      !["x", "y", "width", "height"].every((k) => Number.isFinite(crop[k])) ||
      crop.x < 0 ||
      crop.y < 0 ||
      crop.width < 0.05 ||
      crop.height < 0.05 ||
      crop.x + crop.width > 1 ||
      crop.y + crop.height > 1
    )
      throw Object.assign(new Error("Invalid crop"), { status: 422 });
    const rotated = await pipeline.png().toBuffer(),
      rw = rotate % 180 ? height : width,
      rh = rotate % 180 ? width : height;
    pipeline = sharp(rotated).extract({
      left: Math.floor(crop.x * rw),
      top: Math.floor(crop.y * rh),
      width: Math.max(1, Math.floor(crop.width * rw)),
      height: Math.max(1, Math.floor(crop.height * rh)),
    });
  }
  return pipeline.png().toBuffer();
}
module.exports = { corners, mapping, prepareScan };
