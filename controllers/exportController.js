const path = require("path");
const { createOwnedImages, fail } = require("../services/ownedImage");
function createExportController(deps = {}) {
  const owned = createOwnedImages(
    deps.db || require("../db"),
    deps.uploads || path.resolve(process.env.UPLOAD_DIR || "./uploads"),
  );
  return async (req, res) => {
    try {
      const result = await owned.get(
        req.user.id,
        req.params.id,
        req.body.version || "current",
      );
      let bytes;
      if (req.body.kind === "comparison") {
        if (
          req.body.credit !== undefined &&
          typeof req.body.credit !== "boolean"
        )
          throw fail(422, "Invalid credit option");
        const original = await owned.get(
          req.user.id,
          req.params.id,
          "original",
        );
        bytes = await require("../utils/photoExports").comparisonExport(
          original.bytes,
          result.bytes,
          { credit: req.body.credit === true },
        );
      } else if (req.body.kind === "print") {
        const output = await require("../utils/photoExports").printExport(
          result.bytes,
          req.body,
        );
        bytes = output.bytes;
        res.set("X-Print-Info", JSON.stringify(output.layout));
      } else throw fail(422, "Choose a supported export");
      res.set("Cache-Control", "private, no-store");
      res.set(
        "Content-Disposition",
        `attachment; filename="${req.body.kind}.png"`,
      );
      return res.type("png").send(bytes);
    } catch (error) {
      return res
        .status(error.status || 500)
        .json({ message: error.status ? error.message : "Export failed" });
    }
  };
}
module.exports = { createExportController };
