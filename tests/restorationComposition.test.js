const test = require('node:test');
const assert = require('node:assert/strict');
const sharp = require('sharp');
const { compareComposition } = require('../utils/restorationComposition');

async function scene() {
  return sharp(Buffer.from('<svg width="384" height="288"><rect width="384" height="288" fill="#bbb"/><rect x="12" y="18" width="76" height="160" fill="#444"/><rect x="110" y="10" width="90" height="65" fill="#eee"/><ellipse cx="250" cy="95" rx="38" ry="50" fill="#777"/><rect x="210" y="147" width="90" height="130" fill="#333"/><circle cx="140" cy="200" r="30" fill="#888"/><path d="M0 260L384 220L384 288H0Z" fill="#666"/></svg>')).png().toBuffer();
}

test('composition check tolerates exposure, nonlinear tone and color changes', async () => {
  const source = await scene();
  const { data, info } = await sharp(source).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const pixels = Buffer.from(data);
  for (let i = 0; i < pixels.length; i += 3) {
    const tone = 25 + 200 * (pixels[i] / 255) ** 1.7;
    pixels[i] = Math.min(255, tone + 18); pixels[i + 1] = tone; pixels[i + 2] = Math.max(0, tone - 12);
  }
  const restored = await sharp(pixels, { raw: info }).png().toBuffer();
  assert.equal((await compareComposition(source, restored)).changed, false);
});

test('composition check tolerates repaired dust and damaged borders', async () => {
  const clean = await scene();
  const dust = Array.from({ length: 120 }, (_, i) => `<circle cx="${(i * 47) % 384}" cy="${(i * 31) % 288}" r="1.5" fill="white"/>`).join('');
  const damage = Buffer.from(`<svg width="384" height="288"><rect x="0" y="0" width="384" height="288" fill="none" stroke="#eee" stroke-width="10"/>${dust}</svg>`);
  const scan = await sharp(clean).composite([{ input: damage }]).png().toBuffer();
  assert.equal((await compareComposition(scan, clean)).changed, false);
});

test('composition check rejects a zoom crop with unchanged output dimensions', async () => {
  const source = await scene();
  const cropped = await sharp(source).extract({ left: 38, top: 29, width: 307, height: 230 }).resize(384, 288).png().toBuffer();
  const result = await compareComposition(source, cropped);
  assert.equal(result.changed, true, JSON.stringify(result));
});

test('composition check rejects translated subjects and mirrored composition', async () => {
  const source = await scene();
  const shifted = await sharp(source).extract({ left: 32, top: 0, width: 352, height: 288 }).extend({ left: 0, right: 32, top: 0, bottom: 0, background: '#bbb' }).png().toBuffer();
  for (const image of [shifted, await sharp(source).flop().png().toBuffer()]) {
    const result = await compareComposition(source, image);
    assert.equal(result.changed, true, JSON.stringify(result));
  }
});

test('flat images do not produce false framing accusations', async () => {
  const image = value => sharp({ create: { width: 64, height: 64, channels: 3, background: { r: value, g: value, b: value } } }).png().toBuffer();
  assert.equal((await compareComposition(await image(90), await image(180))).changed, false);
});
