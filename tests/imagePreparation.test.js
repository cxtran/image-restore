const test = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("fs/promises"),
  path = require("path"),
  os = require("os"),
  sharp = require("sharp");
process.env.DB_HOST = "127.0.0.1";
test("validated upload and manual preparation keep capture and version one immutable", async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "immutable-upload-"));
  process.env.UPLOAD_DIR = root;
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const db = require("../db"),
    oldQuery = db.query,
    oldConnection = db.getConnection;
  let image = null,
    versions = [];
  const query = async (sql, args) => {
    if (sql.startsWith("INSERT INTO images ")) {
      image = {
        id: 7,
        user_id: 42,
        original_path: args[4],
        current_path: args[5],
      };
      return [{ insertId: 7 }];
    }
    if (sql.startsWith("INSERT INTO image_versions")) {
      const initial = sql.includes("?, 1,");
      versions.push({
        num: initial ? 1 : args[1],
        file: initial ? args[1] : args[2],
      });
      return [{ insertId: versions.length }];
    }
    if (sql.includes("COALESCE(MAX"))
      return [[{ version_num: versions.length }]];
    if (sql.startsWith("SELECT"))
      return [args[1] === 42 && image ? [image] : []];
    if (sql.startsWith("UPDATE images SET current_path"))
      image.current_path = args[0];
    return [{ affectedRows: 1 }];
  };
  db.query = query;
  db.getConnection = async () => ({
    query,
    beginTransaction: async () => {},
    commit: async () => {},
    rollback: async () => {},
    release() {},
  });
  t.after(() => {
    db.query = oldQuery;
    db.getConnection = oldConnection;
  });
  const controller = require("../controllers/imageController");
  async function call(method, file, user = 42) {
    let code = 200,
      data;
    await controller[method](
      { user: { id: user }, params: { id: 7 }, body: {}, file },
      {
        status(n) {
          code = n;
          return this;
        },
        json(v) {
          data = v;
          return this;
        },
      },
    );
    return { code, data };
  }
  const original = await sharp({
      create: { width: 80, height: 100, channels: 3, background: "#abcdef" },
    })
      .jpeg()
      .toBuffer(),
    temp = path.join(root, "incoming.html");
  await fs.writeFile(temp, original);
  const upload = await call("uploadPhoto", {
    path: temp,
    originalname: "scan.html",
  });
  assert.equal(upload.code, 201);
  assert.ok(upload.data.path.endsWith(".jpg"));
  const originalFile = path.join(root, path.basename(image.original_path));
  assert.deepEqual(await fs.readFile(originalFile), original);
  const edited = await sharp(original).rotate(90).png().toBuffer(),
    editPath = path.join(root, "edit.png");
  await fs.writeFile(editPath, edited);
  const prepared = await call("replaceOriginalImage", {
    path: editPath,
    originalname: "edit.png",
  });
  assert.equal(prepared.code, 200);
  assert.equal(versions.length, 2);
  assert.equal(versions[0].file, image.original_path);
  assert.equal(versions[0].num, 1);
  assert.notEqual(image.current_path, image.original_path);
  assert.deepEqual(await fs.readFile(originalFile), original);
  const deniedPath = path.join(root, "denied.png");
  await fs.writeFile(deniedPath, edited);
  assert.equal(
    (await call("replaceOriginalImage", { path: deniedPath }, 43)).code,
    404,
  );
  const svgPath = path.join(root, "bad.jpg");
  await fs.writeFile(
    svgPath,
    '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"></svg>',
  );
  assert.equal(
    (await call("uploadPhoto", { path: svgPath, originalname: "bad.jpg" }))
      .code,
    422,
  );
  assert.equal(versions.length, 2);
});
