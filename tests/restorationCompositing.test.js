const test = require("node:test");
const assert = require("node:assert/strict");
const sharp = require("sharp");
const { colorOnly, assertAligned } = require("../utils/restorationCompositing");

const { fixture } = require("./helpers/colorFixture");

test("color-only retains source dimensions and luminance detail, with neutral adjustable chroma", async () => {
  const f = await fixture();
  for (const strength of [0, 0.35, 1]) {
    const out = await sharp(await colorOnly(f.source, f.guidance, strength))
      .raw()
      .toBuffer({ resolveWithObject: true });
    assert.deepEqual([out.info.width, out.info.height], [f.width, f.height]);
    for (let i = 0; i < out.data.length; i += 3) {
      const y =
        out.data[i] * 0.2126 +
        out.data[i + 1] * 0.7152 +
        out.data[i + 2] * 0.0722;
      assert.ok(Math.abs(y - f.raw[i]) <= 0.51);
    }
    if (!strength) assert.deepEqual(out.data, f.raw);
  }
});
test("color-only rejects uncertain, displaced and reframed guidance", async () => {
  const f = await fixture();
  const shifted = await sharp(f.guidance)
    .extract({ left: 16, top: 0, width: 80, height: 128 })
    .resize(96, 128)
    .png()
    .toBuffer();
  await assert.rejects(assertAligned(f.source, shifted), /alignment|framing/i);
  const blank = await sharp({
    create: { width: 96, height: 128, channels: 3, background: "#777" },
  })
    .png()
    .toBuffer();
  await assert.rejects(assertAligned(blank, blank), /alignment/);
  await assert.rejects(colorOnly(f.source, f.guidance, 2), /strength/);
});
