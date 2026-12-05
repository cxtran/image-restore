const sharp = require("sharp");
async function comparisonExport(original, result, { credit = false } = {}) {
  const inputs = await Promise.all(
    [original, result].map((b) =>
      sharp(b, { limitInputPixels: 40000000 }).rotate().png().toBuffer(),
    ),
  );
  const metas = await Promise.all(inputs.map((b) => sharp(b).metadata()));
  const height = Math.min(1800, ...metas.map((m) => m.height)),
    widths = metas.map((m) =>
      Math.max(1, Math.round((m.width * height) / m.height)),
    );
  const scale = Math.min(1, 4096 / (widths[0] + widths[1] + 24)),
    h = Math.max(1, Math.floor(height * scale)),
    w = widths.map((n) => Math.max(1, Math.floor(n * scale))),
    gap = 24,
    top = 52,
    bottom = credit ? 42 : 16,
    width = w[0] + w[1] + gap;
  const images = await Promise.all(
    inputs.map((b, i) =>
      sharp(b)
        .resize(w[i], h, { fit: "contain", background: "#16191e" })
        .png()
        .toBuffer(),
    ),
  );
  const label = Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${h + top + bottom}"><g fill="white" font-family="sans-serif" font-size="20"><text x="12" y="32">Before</text><text x="${w[0] + gap + 12}" y="32">After</text>${credit ? `<text x="12" y="${h + top + 29}" font-size="16">Image Restore Studio · restore.photokia.com</text>` : ""}</g></svg>`,
  );
  return sharp({
    create: {
      width,
      height: h + top + bottom,
      channels: 3,
      background: "#16191e",
    },
  })
    .composite([
      { input: images[0], left: 0, top },
      { input: images[1], left: w[0] + gap, top },
      { input: label, left: 0, top: 0 },
    ])
    .png()
    .toBuffer();
}
const printFormats = {
  "4x6": [4, 6],
  "5x7": [5, 7],
  "8x10": [8, 10],
  a4: [210 / 25.4, 297 / 25.4],
};
function printLayout(width, height, settings = {}) {
  const format = settings.format || "original",
    x = Number(settings.x ?? 0.5),
    y = Number(settings.y ?? 0.5);
  if (
    !Number.isFinite(x) ||
    !Number.isFinite(y) ||
    x < 0 ||
    x > 1 ||
    y < 0 ||
    y > 1
  )
    throw Object.assign(new Error("Invalid crop position"), { status: 422 });
  let inches;
  if (format === "original") {
    const edge = Number(settings.longEdgeInches || 12);
    if (!Number.isFinite(edge) || edge < 1 || edge > 60)
      throw Object.assign(
        new Error("Choose a print long edge of 1–60 inches"),
        { status: 422 },
      );
    inches =
      width >= height
        ? [edge, (edge * height) / width]
        : [(edge * width) / height, edge];
  } else {
    if (!printFormats[format])
      throw Object.assign(new Error("Unknown print format"), { status: 422 });
    inches = [...printFormats[format]];
    if (width > height) inches.reverse();
  }
  const ratio = inches[0] / inches[1],
    cw =
      format === "original"
        ? width
        : Math.min(width, Math.floor(height * ratio)),
    ch =
      format === "original"
        ? height
        : Math.min(height, Math.floor(width / ratio));
  const crop = {
      left: Math.round((width - cw) * x),
      top: Math.round((height - ch) * y),
      width: Math.max(1, cw),
      height: Math.max(1, ch),
    },
    dpi = Math.min(crop.width / inches[0], crop.height / inches[1]);
  return {
    crop,
    inches,
    dpi,
    warning:
      dpi < 150
        ? "Low resolution: fine detail may look soft at this print size."
        : dpi < 240
          ? "Moderate resolution: consider a smaller print for more detail."
          : "",
    format,
  };
}
async function printExport(bytes, settings = {}) {
  const normalized = await sharp(bytes, { limitInputPixels: 40000000 })
      .rotate()
      .toColourspace("srgb")
      .png()
      .toBuffer(),
    meta = await sharp(normalized).metadata(),
    layout = printLayout(meta.width, meta.height, settings);
  // Retain the available pixels; density metadata describes a physical size only.
  let output = await sharp(normalized)
    .extract(layout.crop)
    .withMetadata({ density: Math.max(1, Math.round(layout.dpi)) })
    .png()
    .toBuffer();
  // Explicit PNG physical resolution also works in readers that ignore PNG EXIF.
  const chunk = Buffer.alloc(21);
  chunk.writeUInt32BE(9);
  chunk.write("pHYs", 4);
  const ppm = Math.max(1, Math.round(layout.dpi / 0.0254));
  chunk.writeUInt32BE(ppm, 8);
  chunk.writeUInt32BE(ppm, 12);
  chunk[16] = 1;
  chunk.writeUInt32BE(require("./zipArchive").crc32(chunk.subarray(4, 17)), 17);
  const chunks = [output.subarray(0, 33), chunk];
  for (let offset = 33; offset < output.length; ) {
    const length = output.readUInt32BE(offset) + 12;
    if (output.toString("ascii", offset + 4, offset + 8) !== "pHYs")
      chunks.push(output.subarray(offset, offset + length));
    offset += length;
  }
  output = Buffer.concat(chunks);
  return { bytes: output, layout };
}
module.exports = { comparisonExport, printLayout, printExport, printFormats };
