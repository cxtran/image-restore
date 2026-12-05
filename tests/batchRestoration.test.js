const test = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("fs/promises"),
  path = require("path"),
  os = require("os"),
  crypto = require("crypto");
const {
  createBatchRestorationController,
} = require("../controllers/batchRestorationController");
const { zipArchive, crc32 } = require("../utils/zipArchive");
test("batch isolates failures, retries failed items only, persists completed results and scopes approval to owner", async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "restore-batch-"));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  let attempts = {},
    fail = true,
    concurrent = 0,
    max = 0;
  const restoration = {
    availability: async (req, res) => res.json({ generative: true }),
    start: async (req, res) => {
      const id = Number(req.params.id);
      attempts[id] = (attempts[id] || 0) + 1;
      if (id === 2 && fail)
        return res.status(422).json({ message: "Bad photo" });
      concurrent++;
      max = Math.max(max, concurrent);
      res.json({ jobId: crypto.randomUUID() });
    },
    status: async (req, res) => res.json({ state: "done", progress: 100 }),
    finalize: async (req, res) => {
      concurrent = Math.max(0, concurrent - 1);
      res.json({ preview: "result.png", outputSize: [20, 30] });
    },
    render: async (req, res) => res.json({ jobId: crypto.randomUUID() }),
    commit: async (req, res) => res.json({ photo: "result.png" }),
    cancel: async (req, res) => res.json({ state: "cancelled" }),
  };
  const deps = { root, restoration, uploads: root, wait: async () => {} };
  let controller = createBatchRestorationController(deps);
  const call = async (name, body = {}, user = 1, params = {}) => {
    let code = 200,
      data;
    await controller[name](
      { user: { id: user }, body, params, query: {} },
      {
        status(n) {
          code = n;
          return this;
        },
        json(value) {
          data = value;
          return this;
        },
        set() {
          return this;
        },
        type() {
          return this;
        },
        send(value) {
          data = value;
          return this;
        },
      },
    );
    return { code, data };
  };
  const created = await call("create", {
    settings: { action: "restore" },
    images: [{ imageId: 1 }, { imageId: 2 }, { imageId: 3 }],
  });
  assert.equal(created.code, 201);
  await controller.drain();
  const id = created.data.id;
  let status = await call("status", {}, 1, { batchId: id });
  assert.deepEqual(
    status.data.items.map((i) => i.state),
    ["completed", "failed", "completed"],
  );
  assert.equal(max, 1);
  assert.equal((await call("status", {}, 2, { batchId: id })).code, 404);
  fail = false;
  await call("retry", {}, 1, { batchId: id });
  await controller.drain();
  assert.deepEqual(attempts, { 1: 1, 2: 2, 3: 1 });
  controller = createBatchRestorationController(deps);
  await controller.drain();
  status = await call("status", {}, 1, { batchId: id });
  assert.ok(status.data.items.every((i) => i.state === "completed"));
  assert.equal((await call("zip", {}, 1, { batchId: id })).code, 409);
  assert.equal(
    (
      await call("approve", {}, 1, {
        batchId: id,
        itemId: status.data.items[0].id,
      })
    ).code,
    200,
  );
  await fs.writeFile(path.join(root, "result.png"), Buffer.from("approved"));
  const archive = await call("zip", {}, 1, { batchId: id });
  assert.equal(archive.code, 200);
  assert.equal(archive.data.readUInt32LE(), 0x04034b50);
});
test("cancellation stops the owned running session and leaves queued items cancelled", async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "restore-cancel-"));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  let release, started;
  const accepted = new Promise((resolve) => (started = resolve)),
    gate = new Promise((resolve) => (release = resolve)),
    cancelled = [];
  const restoration = {
    availability: async (req, res) => res.json({}),
    start: async (req, res) => {
      started();
      res.json({ jobId: "owned-job" });
    },
    status: async (req, res) => {
      await gate;
      res.json({ state: "running" });
    },
    cancel: async (req, res) => {
      cancelled.push(req.body.jobId);
      res.json({});
    },
  };
  const controller = createBatchRestorationController({
    root,
    restoration,
    wait: async () => {},
  });
  let id;
  await controller.create(
    {
      user: { id: 1 },
      body: { images: [{ imageId: 1 }, { imageId: 2 }], settings: {} },
    },
    {
      status() {
        return this;
      },
      json(data) {
        id = data.id;
      },
    },
  );
  await accepted;
  await controller.cancel(
    { user: { id: 1 }, params: { batchId: id } },
    {
      status() {
        return this;
      },
      json() {},
    },
  );
  release();
  await controller.drain();
  let result;
  await controller.status(
    { user: { id: 1 }, params: { batchId: id } },
    {
      json(data) {
        result = data;
      },
    },
  );
  assert.ok(result.items.every((i) => i.state === "cancelled"));
  assert.ok(cancelled.every((id) => id === "owned-job"));
});
test("ZIP rejects archive paths and produces expected checksum", () => {
  assert.equal(crc32(Buffer.from("123456789")), 0xcbf43926);
  assert.throws(
    () => zipArchive([{ name: "../secret", bytes: Buffer.alloc(0) }]),
    /filename/,
  );
});
