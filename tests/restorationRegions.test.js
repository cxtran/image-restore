const test = require("node:test"),
  assert = require("node:assert/strict"),
  sharp = require("sharp");
const { maskedEdit } = require("../utils/restorationCompositing");
const { readMask, maskBounds } = require("../utils/restorationRegions");
const {
  normalizedPoint,
  rectangle,
} = require("../public/restoration-geometry");
test("masked correction preserves unselected pixels exactly at final source resolution", async () => {
  const source = await sharp({
    create: { width: 200, height: 120, channels: 3, background: "#406080" },
  })
    .png()
    .toBuffer();
  const gen = await sharp({
    create: { width: 100, height: 60, channels: 3, background: "#ff8090" },
  })
    .png()
    .toBuffer();
  const mask = await sharp({
    create: { width: 100, height: 60, channels: 3, background: "#000" },
  })
    .composite([
      {
        input: await sharp({
          create: { width: 20, height: 10, channels: 3, background: "#fff" },
        })
          .png()
          .toBuffer(),
        left: 30,
        top: 20,
      },
    ])
    .png()
    .toBuffer();
  const encoded = await readMask(
    {
      repair_enabled: true,
      repair_mask: `data:image/png;base64,${mask.toString("base64")}`,
    },
    200,
    120,
  );
  assert.deepEqual(await maskBounds(encoded), {
    x: 0.3,
    y: 1 / 3,
    width: 0.2,
    height: 1 / 6,
  });
  for (const feather of [0, 0.01]) {
    const out = await sharp(
      await maskedEdit(source, gen, Buffer.from(encoded, "base64"), feather),
    )
      .raw()
      .toBuffer({ resolveWithObject: true });
    assert.deepEqual([out.info.width, out.info.height], [200, 120]);
    for (let y = 0; y < 120; y++)
      for (let x = 0; x < 200; x++) {
        const i = (y * 200 + x) * 3;
        if (x < 45 || x > 115 || y < 25 || y > 75)
          assert.deepEqual([...out.data.subarray(i, i + 3)], [64, 96, 128]);
      }
    assert.deepEqual(
      [...out.data.subarray((50 * 200 + 80) * 3, (50 * 200 + 80) * 3 + 3)],
      [255, 128, 144],
    );
  }
  await assert.rejects(
    readMask({ repair_enabled: true, repair_mask: "bad" }, 200, 120),
    /Mark/,
  );
});
test("normalized coordinates survive zoom/pan and map consistently to preview and final pixels", () => {
  const p = normalizedPoint(
    190,
    140,
    { left: 10, top: 20, width: 200, height: 100 },
    { zoom: 2, panX: -20, panY: -30 },
  );
  assert.deepEqual(p, { x: 0.5, y: 0.75 });
  assert.deepEqual([p.x * 768, p.y * 1024], [384, 768]);
  assert.deepEqual([p.x * 3000, p.y * 4000], [1500, 3000]);
  assert.deepEqual(rectangle({ x: 0.8, y: 0.9 }, { x: 0.2, y: 0.1 }), {
    x: 0.2,
    y: 0.1,
    width: 0.8 - 0.2,
    height: 0.9 - 0.1,
  });
});
test("person descriptions remain separate, spatially grounded, validated user facts", () => {
  const { people, personInstructions } = require("../utils/restorationRegions");
  const input = people([
    {
      id: "left",
      name: " Woman on left ",
      rect: { x: 0.1, y: 0.2, width: 0.3, height: 0.6 },
      age: "about 70",
      hair: "white",
    },
    {
      id: "right",
      rect: { x: 0.6, y: 0.2, width: 0.3, height: 0.6 },
      clothing: "blue blouse",
      mouth: "closed lips",
    },
  ]);
  const instructions = personInstructions(input, { x: 0.96, y: 0.98 });
  assert.equal(input[0].name, "Woman on left");
  assert.equal(input[1].name, "");
  assert.doesNotMatch(instructions, /Woman on left/);
  assert.throws(() => people([{ ...input[0], name: 'x'.repeat(61) }]), /Selection names/);
  assert.match(instructions, /left, rectangle.*age: about 70; hair: white/);
  assert.match(
    instructions,
    /right, rectangle.*mouth: closed lips; clothing: blue blouse/,
  );
  assert.match(instructions, /not inferred/);
  assert.match(instructions, /do not guarantee/);
  assert.throws(
    () =>
      people([{ id: "bad", rect: { x: 0.9, y: 0, width: 0.4, height: 0.5 } }]),
    /inside/,
  );
  assert.throws(() => people([input[0], input[0]]), /identifier/);
});
