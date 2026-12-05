const test = require("node:test"),
  assert = require("node:assert/strict"),
  sharp = require("sharp");
const { mapping, corners, prepareScan } = require("../utils/perspective");
test("perspective corners map exactly and reject crossed selections", () => {
  const p = [
      [0.1, 0.2],
      [0.9, 0.1],
      [0.8, 0.9],
      [0.2, 0.8],
    ],
    map = mapping(p);
  [
    [0, 0],
    [1, 0],
    [1, 1],
    [0, 1],
  ].forEach((uv, i) =>
    map(...uv).forEach((v, j) => assert.ok(Math.abs(v - p[i][j]) < 1e-10)),
  );
  assert.throws(() =>
    corners([
      [0, 0],
      [1, 1],
      [1, 0],
      [0, 1],
    ]),
  );
  assert.throws(() =>
    corners([
      [0, 0],
      [0, 0],
      [0, 0],
      [0, 0],
    ]),
  );
});
test("scan preserves capture bytes and rotates and crops without enlarging", async () => {
  const bytes = await sharp({
      create: { width: 100, height: 80, channels: 3, background: "#789abc" },
    })
      .png()
      .toBuffer(),
    copy = Buffer.from(bytes);
  const out = await prepareScan(bytes, {
      corners: [
        [0, 0],
        [1, 0],
        [1, 1],
        [0, 1],
      ],
      rotate: 90,
      crop: { x: 0.1, y: 0.1, width: 0.8, height: 0.8 },
    }),
    meta = await sharp(out).metadata();
  assert.equal(meta.width, 64);
  assert.equal(meta.height, 80);
  assert.deepEqual(bytes, copy);
  await assert.rejects(
    prepareScan(bytes, {
      corners: [
        [0, 0],
        [1, 0],
        [1, 1],
        [0, 1],
      ],
      crop: { x: 0.9, y: 0, width: 0.5, height: 1 },
    }),
  );
});
