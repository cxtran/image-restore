const test = require('node:test');
const assert = require('node:assert/strict');
const sharp = require('sharp');

test('colorization finish avoids extra warmth and limits recovery of lost exposure', async () => {
  const { naturalColor } = require('../utils/restorationColor');
  const image = rgb => sharp({ create: { width: 8, height: 8, channels: 3, background: { r: rgb[0], g: rgb[1], b: rgb[2] } } }).png().toBuffer();
  const source = await image([110, 80, 60]);
  const brightReference = await image([180, 180, 180]);
  const plain = await sharp(await naturalColor(source, { colorize: true })).raw().toBuffer();
  assert.deepEqual([...plain.subarray(0, 3)], [110, 80, 60], 'No saturation boost or added orange cast');
  const lifted = await sharp(await naturalColor(source, { colorize: true, reference: brightReference })).raw().toBuffer();
  const luma = rgb => rgb[0] * 0.2126 + rgb[1] * 0.7152 + rgb[2] * 0.0722;
  assert.ok(luma(lifted) > luma(plain));
  assert.ok(luma(lifted) <= luma(plain) * 1.25 + 1, 'Exposure recovery is bounded');
  assert.equal(lifted[0] - lifted[2], plain[0] - plain[2], 'Brightness recovery does not increase warm chroma');
  const darkReference = await image([45, 45, 45]);
  const unchanged = await sharp(await naturalColor(source, { colorize: true, reference: darkReference })).raw().toBuffer();
  assert.deepEqual(unchanged, plain, 'A dark source does not trigger brightening or darkening');
});
