const sharp = require("sharp");
const invalid = (message) => Object.assign(new Error(message), { status: 422 });

async function readMask(body, width, height) {
  if (!(body.repair_enabled === true || body.repair_enabled === "true"))
    return null;
  if (
    typeof body.repair_mask !== "string" ||
    body.repair_mask.length > 2800000 ||
    !/^data:image\/png;base64,[A-Za-z0-9+/]+=*$/.test(body.repair_mask)
  )
    throw invalid("Mark the selected areas before editing.");
  try {
    const image = sharp(Buffer.from(body.repair_mask.split(",")[1], "base64"), {
      limitInputPixels: 2048 * 2048,
    });
    const info = await image.metadata();
    if (
      info.format !== "png" ||
      !info.width ||
      !info.height ||
      Math.max(info.width, info.height) > 2048 ||
      Math.abs(info.width / info.height - width / height) >
        Math.max(2 / info.height, 2 / height)
    )
      throw new Error("Mask coordinates");
    const normalized = await image
      .removeAlpha()
      .greyscale()
      .threshold(128)
      .png()
      .toBuffer();
    const stats = await sharp(normalized).stats();
    if (stats.channels[0].max === 0 || stats.channels[0].min === 255)
      throw new Error("Empty or full mask");
    return normalized.toString("base64");
  } catch (_) {
    throw invalid("Invalid mask. Mark selected areas on this source photo.");
  }
}
async function maskBounds(base64) {
  const { data, info } = await sharp(Buffer.from(base64, "base64"))
    .greyscale()
    .raw()
    .toBuffer({ resolveWithObject: true });
  let left = info.width,
    top = info.height,
    right = 0,
    bottom = 0;
  for (let y = 0; y < info.height; y++)
    for (let x = 0; x < info.width; x++)
      if (data[y * info.width + x] > 127) {
        left = Math.min(left, x);
        top = Math.min(top, y);
        right = Math.max(right, x + 1);
        bottom = Math.max(bottom, y + 1);
      }
  return {
    x: left / info.width,
    y: top / info.height,
    width: (right - left) / info.width,
    height: (bottom - top) / info.height,
  };
}
function people(value = []) {
  if (!Array.isArray(value) || value.length > 8)
    throw invalid("Select at most eight people.");
  const ids = new Set();
  return Object.freeze(
    value.map((person) => {
      if (
        !person ||
        typeof person.id !== "string" ||
        !/^[a-zA-Z0-9_-]{1,40}$/.test(person.id) ||
        ids.has(person.id)
      )
        throw invalid("Invalid person identifier.");
      ids.add(person.id);
      const rect = person.rect;
      if (
        !rect ||
        !["x", "y", "width", "height"].every(
          (key) => typeof rect[key] === "number" && Number.isFinite(rect[key]),
        ) ||
        rect.x < 0 ||
        rect.y < 0 ||
        rect.width < 0.01 ||
        rect.height < 0.01 ||
        rect.x + rect.width > 1.000001 ||
        rect.y + rect.height > 1.000001
      )
        throw invalid("Person rectangles must be inside the source photo.");
      const clean = {
        id: person.id,
        rect: Object.freeze({
          x: rect.x,
          y: rect.y,
          width: rect.width,
          height: rect.height,
        }),
      };
      const name = person.name ?? '';
      if (typeof name !== 'string' || name.length > 60 || /\0/.test(name))
        throw invalid('Selection names must be at most 60 characters.');
      clean.name = name.trim();
      for (const field of [
        "age",
        "hair",
        "mouth",
        "clothing",
        "marks",
        "notes",
      ]) {
        const text = person[field] ?? "";
        if (
          typeof text !== "string" ||
          text.length > (field === "notes" ? 500 : 200) ||
          /\0/.test(text)
        )
          throw invalid("Person details are too long or invalid.");
        clean[field] = text.trim();
      }
      return Object.freeze(clean);
    }),
  );
}
function personInstructions(persons, scale = { x: 1, y: 1 }, allowComposition = false) {
  if (!persons?.length) return "";
  return (
    "The following are owner-provided appearance facts, not inferred traits. Apply each description only to the person inside its own rectangle; do not transfer descriptions between people. Coordinates are fractions of the reference canvas. These instructions do not guarantee identity preservation.\n" +
    (allowComposition ? 'Rectangles identify people in the source reference, not fixed output locations. Follow each selected person through requested pose and framing changes and apply their instructions to that same person. Do not force them back into their original rectangle.\n' : '') +
    persons
      .map((person) => {
        const r = person.rect,
          region = {
            x: (scale.offsetX || 0) + r.x * scale.x,
            y: (scale.offsetY || 0) + r.y * scale.y,
            width: r.width * scale.x,
            height: r.height * scale.y,
          };
        return `${person.id}, rectangle ${JSON.stringify(region)}: ${[
          "age",
          "hair",
          "mouth",
          "clothing",
          "marks",
          "notes",
        ]
          .filter((field) => person[field])
          .map((field) => `${field}: ${person[field]}`)
          .join("; ")}`;
      })
      .join("\n")
  );
}
module.exports = { readMask, maskBounds, people, personInstructions };
