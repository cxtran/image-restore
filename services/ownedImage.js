const fs = require("fs/promises");
const path = require("path");
const fail = (status, message) => Object.assign(new Error(message), { status });
function createOwnedImages(db, uploads) {
  async function get(userId, imageId, version) {
    if (!Number.isSafeInteger(Number(imageId)) || Number(imageId) < 1)
      throw fail(404, "Photo not found");
    const [[image]] = await db.query(
      "SELECT * FROM images WHERE id = ? AND user_id = ?",
      [imageId, userId],
    );
    if (!image || image.deleted_at) throw fail(404, "Photo not found");
    let relative = image.current_path;
    if (version === "original") relative = image.original_path;
    else if (version != null && version !== "current") {
      if (!Number.isSafeInteger(Number(version)) || Number(version) < 1)
        throw fail(422, "Choose a saved version");
      const [[saved]] = await db.query(
        "SELECT file_path FROM image_versions WHERE image_id = ? AND id = ?",
        [imageId, version],
      );
      if (!saved) throw fail(404, "Version not found");
      relative = saved.file_path;
    }
    if (!/^\/uploads\/[^/\\]+$/.test(relative || ""))
      throw fail(404, "Photo not found");
    const file = path.join(uploads, path.basename(relative));
    const real = await fs.realpath(file),
      root = await fs.realpath(uploads);
    if (path.dirname(real) !== root) throw fail(404, "Photo not found");
    return {
      image,
      file: real,
      bytes: await fs.readFile(real),
      name: path.basename(relative),
    };
  }
  return { get };
}
module.exports = { createOwnedImages, fail };
