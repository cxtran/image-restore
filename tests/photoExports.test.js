const test = require("node:test"),
  assert = require("node:assert/strict"),
  sharp = require("sharp");
const { comparisonExport } = require("../utils/photoExports");
const { printExport, printLayout } = require("../utils/photoExports");
test("print crop repositions, reports effective detail, preserves colors and never upscales", async () => {
  const layout = printLayout(1200, 800, { format: "8x10", x: 1, y: 0 });
  assert.deepEqual(layout.crop, {
    left: 200,
    top: 0,
    width: 1000,
    height: 800,
  });
  assert.equal(layout.dpi, 100);
  assert.ok(layout.warning);
  assert.equal(
    printLayout(1200, 800, { format: "original", longEdgeInches: 12 }).crop
      .width,
    1200,
  );
  const bytes = await sharp({
      create: { width: 120, height: 80, channels: 3, background: "#abcdef" },
    })
      .png()
      .toBuffer(),
    out = await printExport(bytes, { format: "8x10" }),
    meta = await sharp(out.bytes).metadata();
  assert.equal(meta.width, 100);
  assert.equal(meta.height, 80);
  const physical = out.bytes.indexOf(Buffer.from("pHYs"));
  assert.equal(out.bytes.readUInt32BE(physical + 4), Math.round(10 / 0.0254));
  assert.deepEqual(
    [...(await sharp(out.bytes).removeAlpha().raw().toBuffer()).subarray(0, 3)],
    [171, 205, 239],
  );
  assert.throws(() => printLayout(100, 80, { format: "unknown" }));
  assert.throws(() => printLayout(100, 80, { x: 2 }));
});
test("comparison retains portrait and landscape aspect ratios, dimensions and optional credit", async () => {
  const a = await sharp({
      create: { width: 120, height: 240, channels: 3, background: "#abcdef" },
    })
      .png()
      .toBuffer(),
    b = await sharp({
      create: { width: 240, height: 120, channels: 3, background: "#345678" },
    })
      .png()
      .toBuffer(),
    copy = Buffer.from(a);
  const out = await comparisonExport(a, b),
    meta = await sharp(out).metadata();
  assert.equal(meta.width, 60 + 240 + 24);
  assert.equal(meta.height, 120 + 52 + 16);
  assert.deepEqual(a, copy);
  const pixel = await sharp(out)
    .extract({ left: 20, top: 100, width: 1, height: 1 })
    .removeAlpha()
    .raw()
    .toBuffer();
  assert.deepEqual([...pixel], [171, 205, 239]);
  assert.equal(
    (await sharp(await comparisonExport(a, b, { credit: true })).metadata())
      .height,
    120 + 52 + 42,
  );
});
