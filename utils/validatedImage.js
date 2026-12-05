const sharp = require("sharp");
async function validateImage(bytes) {
  try {
    const meta = await sharp(bytes, { limitInputPixels: 40000000 }).metadata();
    if (
      !["jpeg", "png", "webp", "tiff"].includes(meta.format) ||
      !meta.width ||
      !meta.height ||
      meta.pages > 1
    )
      throw new Error("Unsupported image");
    await sharp(bytes, { limitInputPixels: 40000000 })
      .resize(1, 1)
      .raw()
      .toBuffer();
    return meta;
  } catch (_) {
    throw Object.assign(
      new Error(
        "Use a valid single-frame JPEG, PNG, WebP or TIFF photo, up to 40 megapixels.",
      ),
      { status: 422 },
    );
  }
}
module.exports = { validateImage };
