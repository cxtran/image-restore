const test = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("fs/promises"),
  path = require("path"),
  os = require("os"),
  sharp = require("sharp");
const { createOwnedImages } = require("../services/ownedImage");
const { createScanController } = require("../controllers/scanController");
const { createExportController } = require("../controllers/exportController");
test("scan and export endpoints require an owned photo and saved version; preparation uses existing version storage", async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "owned-export-"));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const bytes = await sharp({
    create: { width: 80, height: 100, channels: 3, background: "#789abc" },
  })
    .png()
    .toBuffer();
  await fs.writeFile(path.join(root, "original.png"), bytes);
  const image = {
      original_path: "/uploads/original.png",
      current_path: "/uploads/original.png",
    },
    db = {
      query: async (sql, args) =>
        sql.includes("image_versions")
          ? [args[1] === 11 ? [{ file_path: "/uploads/original.png" }] : []]
          : [args[1] === 42 ? [image] : []],
    },
    owned = createOwnedImages(db, root);
  assert.equal((await owned.get(42, 7, 11)).name, "original.png");
  await assert.rejects(owned.get(42, 7, 12));
  await assert.rejects(owned.get(43, 7, "original"));
  await assert.rejects(owned.get(42, 7, "../original.png"));
  let saved = 0;
  const scan = createScanController({
      db,
      uploads: root,
      persistVersion: async (
        _db,
        name,
        id,
        user,
        source,
        settings,
        current,
      ) => {
        saved++;
        assert.equal(source, "original.png");
        assert.equal(current, image.current_path);
        return [{ affectedRows: 1 }];
      },
    }),
    exporter = createExportController({ db, uploads: root });
  async function call(handler, body, uid = 42) {
    let code = 200,
      data;
    await handler(
      { user: { id: uid }, params: { id: 7 }, body },
      {
        status(n) {
          code = n;
          return this;
        },
        set() {
          return this;
        },
        type() {
          return this;
        },
        json(v) {
          data = v;
          return this;
        },
        send(v) {
          data = v;
          return this;
        },
      },
    );
    return { code, data };
  }
  const settings = {
    corners: [
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 1],
    ],
    rotate: 0,
  };
  assert.equal((await call(scan, { ...settings, preview: true })).code, 200);
  assert.equal(saved, 0);
  assert.equal((await call(scan, settings)).code, 200);
  assert.equal(saved, 1);
  assert.equal((await call(scan, settings, 43)).code, 404);
  assert.deepEqual(await fs.readFile(path.join(root, "original.png")), bytes);
  assert.equal((await call(exporter, { kind: "comparison" }, 43)).code, 404);
  assert.equal(
    (await call(exporter, { kind: "comparison", version: 12 })).code,
    404,
  );
  assert.equal(
    (await call(exporter, { kind: "print", format: "original" })).code,
    200,
  );
});
