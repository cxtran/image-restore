const fs = require("fs/promises"),
  path = require("path"),
  crypto = require("crypto"),
  sharp = require("sharp");
const { createOwnedImages, fail } = require("../services/ownedImage");
const { prepareScan } = require("../utils/perspective");
function createScanController(deps = {}) {
  const db = deps.db || require("../db"),
    uploads =
      deps.uploads || path.resolve(process.env.UPLOAD_DIR || "./uploads"),
    owned = createOwnedImages(db, uploads),
    persist =
      deps.persistVersion ||
      require("../services/restorationStorage").persistVersion;
  return async (req, res) => {
    let name,
      saved = false;
    try {
      const source = await owned.get(req.user.id, req.params.id, "original");
      const bytes = await prepareScan(source.bytes, req.body);
      if (req.body.preview) {
        res.set("Cache-Control", "private, no-store");
        return res.type("png").send(
          await sharp(bytes)
            .resize({
              width: 1200,
              height: 1200,
              fit: "inside",
              withoutEnlargement: true,
            })
            .png()
            .toBuffer(),
        );
      }
      name = `prepared-${crypto.randomUUID()}.png`;
      await fs.writeFile(path.join(uploads, name), bytes, { flag: "wx" });
      await sharp(bytes)
        .resize(160, 160, { fit: "cover" })
        .png()
        .toFile(path.join(uploads, `thumb-${name}`));
      const [result] = await persist(
        db,
        name,
        Number(req.params.id),
        req.user.id,
        source.name,
        {
          scan_preparation: {
            corners: req.body.corners,
            rotate: Number(req.body.rotate || 0),
            crop: req.body.crop,
          },
        },
        source.image.current_path,
      );
      if (result.affectedRows !== 1)
        throw fail(409, "Photo changed. Reopen scan preparation.");
      saved = true;
      return res.json({
        path: `/uploads/${name}`,
        message: "Prepared version saved. Original capture preserved.",
      });
    } catch (error) {
      if (name && !saved)
        await Promise.all(
          [name, `thumb-${name}`].map((n) =>
            fs.unlink(path.join(uploads, n)).catch(() => {}),
          ),
        );
      return res.status(error.status || 500).json({ message: error.message });
    }
  };
}
module.exports = { createScanController };
