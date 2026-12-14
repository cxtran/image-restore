const test = require('node:test');
const assert = require('node:assert/strict');
const sharp = require('sharp');
const { naturalColor } = require('../utils/restorationColor');

test('dark-source protection removes invented pale strands but keeps original gray hair, skin and source highlights', async () => {
  const width = 160, height = 64;
  const sourceColors = [[25, 25, 25], [165, 165, 165], [180, 150, 135], [85, 85, 85], [25, 25, 25]];
  const modelColors = [[120, 120, 120], [170, 170, 170], [190, 160, 145], [90, 90, 90], [30, 30, 30]];
  const make = async colors => {
    const raw = Buffer.alloc(width * height * 3);
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) colors[Math.floor(x / 32)].forEach((value, channel) => { raw[(y * width + x) * 3 + channel] = value; });
    return sharp(raw, { raw: { width, height, channels: 3 } }).png().toBuffer();
  };
  const result = await sharp(await naturalColor(await make(modelColors), { reference: await make(sourceColors), preserveSourceColors: true })).raw().toBuffer();
  const pixel = zone => [...result.subarray((32 * width + zone * 32 + 16) * 3, (32 * width + zone * 32 + 16) * 3 + 3)];
  assert.ok(pixel(0).every(value => value <= 34), 'Invented pale strands must return to the source shadow range');
  assert.deepEqual(pixel(1), modelColors[1], 'Do not darken naturally gray hair');
  assert.deepEqual(pixel(2), modelColors[2], 'Keep the accepted face brightness and color');
  assert.deepEqual(pixel(3), modelColors[3], 'Keep source-visible highlights');
  assert.deepEqual(pixel(4), modelColors[4], 'Retain subtle new strand detail within the brightness allowance');
});

test('optional warmth adds only a small tint, preserves brightness, and keeps neutral as the default', async () => {
  const source = await sharp({ create: { width: 64, height: 64, channels: 3, background: '#b49687' } }).png().toBuffer();
  for (const warmth of [0, 1.5, 3]) {
    const result = await sharp(await naturalColor(source, { reference: source, preserveSourceColors: true, warmth })).raw().toBuffer();
    const pixel = [...result.subarray(0, 3)];
    const light = rgb => rgb[0] * 0.2126 + rgb[1] * 0.7152 + rgb[2] * 0.0722;
    assert.ok(Math.abs(light(pixel) - light([180, 150, 135])) < 1);
    if (!warmth) assert.deepEqual(pixel, [180, 150, 135]);
    else assert.ok(pixel[0] > 180 && pixel[2] < 135 && pixel[0] <= 183 && pixel[2] >= 132);
  }
});

test('a small Qwen brightness lift preserves source chroma and protects white highlights', async () => {
  for (const color of [[180, 150, 135], [255, 255, 255]]) {
    const source = await sharp({ create: { width: 64, height: 64, channels: 3, background: { r: color[0], g: color[1], b: color[2] } } }).png().toBuffer();
    const result = await sharp(await naturalColor(source, { reference: source, preserveSourceColors: true, brightness: 1.04 })).raw().toBuffer();
    const pixel = [...result.subarray(0, 3)];
    assert.equal(pixel[0] - pixel[1], color[0] - color[1]);
    assert.equal(pixel[1] - pixel[2], color[1] - color[2]);
    if (color[0] === 255) assert.deepEqual(pixel, color);
    else assert.ok(pixel[1] >= color[1] + 5 && pixel[1] <= color[1] + 7);
  }
});

test('source-color matching preserves small blue irises and red lips at preview and full resolution', async () => {
  const width = 256, height = 256;
  const data = Buffer.alloc(width * height * 3);
  const skin = [180, 150, 135], eye = [65, 105, 155], lip = [150, 75, 80];
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    let color = skin;
    if ((x - 96) ** 2 + (y - 96) ** 2 <= 16) color = eye;
    if (x >= 116 && x <= 140 && y >= 150 && y <= 154) color = lip;
    color.forEach((value, channel) => { data[(y * width + x) * 3 + channel] = value; });
  }
  const reference = await sharp(data, { raw: { width, height, channels: 3 } }).png().toBuffer();
  for (const side of [256, 1024]) {
    const generated = await sharp({ create: { width: side, height: side, channels: 3, background: '#c8a080' } }).png().toBuffer();
    const result = await sharp(await naturalColor(generated, { reference, preserveSourceColors: true })).raw().toBuffer();
    for (const [x, y, color] of [[96, 96, eye], [128, 152, lip], [50, 50, skin]]) {
      const i = (Math.round(y * side / height) * side + Math.round(x * side / width)) * 3;
      assert.ok(Math.abs(result[i] - result[i + 1] - (color[0] - color[1])) <= 2, 'Keep small-feature red/green chroma');
      assert.ok(Math.abs(result[i + 2] - result[i + 1] - (color[2] - color[1])) <= 2, 'Keep iris blue and lip color instead of averaging them into skin');
    }
  }
});

async function finish(rgb) {
  const source = await sharp({ create: { width: 64, height: 64, channels: 3, background: { r: rgb[0], g: rgb[1], b: rgb[2] } } }).png().toBuffer();
  const output = await sharp(await naturalColor(source)).raw().toBuffer();
  return [...output.subarray(0, 3)];
}

test('Qwen finishing reduces a measurable warm cast in near-neutral highlights without changing luminance', async () => {
  const original = [220, 212, 204];
  const output = await finish(original);
  assert.ok(Math.max(...output) - Math.min(...output) <= 1);
  const light = rgb => rgb[0] * 0.2126 + rgb[1] * 0.7152 + rgb[2] * 0.0722;
  assert.ok(Math.abs(light(original) - light(output)) < 1);
});

test('neutral or cool photos remain unchanged; skin and orange objects alone cannot trigger correction', async () => {
  for (const color of [[210, 210, 210], [200, 210, 220], [210, 160, 120], [220, 120, 40], [255, 255, 255]]) {
    assert.deepEqual(await finish(color), color);
  }
});

test('source-referenced Qwen finishing corrects orange skin and red hair while retaining the neutral background', async () => {
  const width = 192, height = 96;
  const original = Buffer.alloc(width * height * 3), generated = Buffer.alloc(original.length);
  const sourceColors = [[200, 200, 200], [185, 160, 150], [35, 35, 40]];
  const changedColors = [[200, 200, 200], [215, 160, 120], [80, 40, 20]];
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const zone = Math.floor(x / 64), offset = (y * width + x) * 3;
    sourceColors[zone].forEach((value, channel) => { original[offset + channel] = value; generated[offset + channel] = changedColors[zone][channel]; });
  }
  const png = bytes => sharp(bytes, { raw: { width, height, channels: 3 } }).png().toBuffer();
  const source = await png(original), model = await png(generated);
  const result = await sharp(await naturalColor(model, { reference: source, preserveSourceColors: true })).raw().toBuffer();
  const pixel = x => [...result.subarray((48 * width + x) * 3, (48 * width + x) * 3 + 3)];
  assert.deepEqual(pixel(32), sourceColors[0], 'Neutral background must not turn blue');
  const skin = pixel(96), hair = pixel(160);
  assert.ok(Math.abs(skin[0] - skin[1] - 25) <= 1, 'Do not retain any added red warmth in flat skin regions');
  assert.ok(Math.abs(skin[1] - skin[2] - 10) <= 1, 'Match the source yellow/blue balance');
  assert.ok(Math.abs(hair[0] - hair[1]) <= 1, 'Remove invented red hair tint');
  assert.ok(Math.abs(hair[2] - hair[1] - 5) <= 1, 'Retain original cool hair color');
});

test('damaged source gradients cannot create hard gray/orange boundaries or neutralize warm midtones', async () => {
  const width = 256, height = 64;
  const original = Buffer.alloc(width * height * 3), generated = Buffer.alloc(original.length);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const i = (y * width + x) * 3;
    original[i] = 170; original[i + 1] = 160; original[i + 2] = 122 + Math.round(x / 16);
    generated[i] = 210; generated[i + 1] = 160; generated[i + 2] = 120;
  }
  const png = bytes => sharp(bytes, { raw: { width, height, channels: 3 } }).png().toBuffer();
  const result = await sharp(await naturalColor(await png(generated), { reference: await png(original), preserveSourceColors: true })).raw().toBuffer();
  let biggestStep = 0;
  for (let x = 1; x < width; x++) {
    const i = (32 * width + x) * 3;
    for (let c = 0; c < 3; c++) biggestStep = Math.max(biggestStep, Math.abs(result[i + c] - result[i - 3 + c]));
    assert.ok(Math.abs(result[i] - result[i + 1] - 10) <= 2, 'Use the source midtone color rather than invented warmth');
    assert.ok(result[i + 1] - result[i + 2] >= 20, 'Retain source color variation without gray patches');
  }
  assert.ok(biggestStep <= 2, 'Corrections must blend continuously across the old threshold');
});

test('source-referenced correction preserves genuinely warm source colors and is opt-in', async () => {
  const source = await sharp({ create: { width: 64, height: 64, channels: 3, background: '#d29664' } }).png().toBuffer();
  const unchanged = await sharp(await naturalColor(source, { reference: source, preserveSourceColors: true })).raw().toBuffer();
  assert.deepEqual([...unchanged.subarray(0, 3)], [210, 150, 100]);
  const withoutAnchor = await sharp(await naturalColor(source, { reference: source })).raw().toBuffer();
  assert.deepEqual([...withoutAnchor.subarray(0, 3)], [210, 150, 100]);
});

test('Qwen source-color lock suppresses invented colored streaks and excessive new shadow brightness', async () => {
  const width = 128, height = 64;
  const reference = await sharp({ create: { width, height, channels: 3, background: '#202020' } }).png().toBuffer();
  const palette = [[32, 32, 32], [20, 35, 100], [100, 50, 20]];
  const data = Buffer.alloc(width * height * 3);
  for (let i = 0; i < data.length; i += 3) palette[Math.floor(i / 3) % palette.length].forEach((value, channel) => { data[i + channel] = value; });
  const generated = await sharp(data, { raw: { width, height, channels: 3 } }).png().toBuffer();
  const result = await sharp(await naturalColor(generated, { reference, preserveSourceColors: true })).raw().toBuffer();
  const light = rgb => rgb[0] * 0.2126 + rgb[1] * 0.7152 + rgb[2] * 0.0722;
  for (let i = 0; i < result.length; i += 3) {
    const before = [...data.subarray(i, i + 3)], after = [...result.subarray(i, i + 3)];
    assert.ok(Math.max(...after) - Math.min(...after) <= 1, 'Original-neutral shadows must remain neutral');
    assert.ok(Math.abs(Math.min(light(before), 40) - light(after)) < 1, 'Preserve modest strand detail while limiting new pale strands');
    if (Math.max(...before) === Math.min(...before)) assert.deepEqual(after, before, 'Warm surroundings must not turn a neutral strand blue');
  }
});

test('dark-region protection retains genuine blue and copper source colors', async () => {
  for (const color of [[20, 35, 100], [100, 50, 20]]) {
    const source = await sharp({ create: { width: 64, height: 64, channels: 3, background: { r: color[0], g: color[1], b: color[2] } } }).png().toBuffer();
    const result = await sharp(await naturalColor(source, { reference: source, preserveSourceColors: true })).raw().toBuffer();
    assert.deepEqual([...result.subarray(0, 3)], color);
  }
});
