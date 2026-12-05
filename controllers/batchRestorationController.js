const fs = require("fs/promises"),
  path = require("path"),
  crypto = require("crypto");
const { createPrivateRecords } = require("../utils/privateRecords");
const { zipArchive } = require("../utils/zipArchive");
function createBatchRestorationController(deps = {}) {
  const restoration = deps.restoration || require("./restorationController");
  const records = createPrivateRecords(
    deps.root || path.join(__dirname, "..", "data", "restoration-batches"),
  );
  const uploads =
    deps.uploads || path.resolve(process.env.UPLOAD_DIR || "./uploads");
  const wait =
    deps.wait || ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  const batches = new Map();
  let working = null;
  const fail = (status, message) =>
    Object.assign(new Error(message), { status });
  const ready = records.list().then((saved) => {
    for (const batch of saved) batches.set(batch.id, batch);
  });
  async function call(batch, item, action, body = {}) {
    let code = 200,
      result;
    const req = {
      user: { id: batch.userId },
      params: { id: String(item.imageId), jobId: item.jobId },
      body,
      query: {},
    };
    const res = {
      status(n) {
        code = n;
        return this;
      },
      json(value) {
        result = value;
        return this;
      },
      set() {
        return this;
      },
    };
    await restoration[action](req, res);
    if (code >= 400) throw fail(code, result?.message || "Restoration failed");
    return result;
  }
  async function owned(req) {
    await ready;
    const batch = batches.get(req.params.batchId);
    if (!batch || batch.userId !== req.user.id)
      throw fail(404, "Batch not found");
    return batch;
  }
  const persist = (batch) => records.save(batch);
  async function processItem(batch, item) {
    try {
      item.state = "running";
      await persist(batch);
      if (!item.jobId) {
        const result = await call(batch, item, "start", {
          ...batch.settings,
          ...item.overrides,
          mode: "preview",
          request_key: `batch-${batch.id}-${item.id}-${item.attempt || 0}`,
        });
        item.jobId = result.jobId;
        item.stage = "preview";
        await persist(batch);
      }
      for (let ticks = 0; ticks < 7200; ticks++) {
        if (item.cancelRequested || batch.cancelRequested) {
          await call(batch, item, "cancel", { jobId: item.jobId }).catch(
            () => {},
          );
          item.state = "cancelled";
          return;
        }
        const status = await call(batch, item, "status");
        if (item.cancelRequested || batch.cancelRequested) continue;
        item.progress = status.progress || 0;
        item.message = status.status || status.state;
        if (status.state === "error")
          throw new Error(status.status || "Restoration failed");
        if (status.state === "cancelled") {
          item.state = "cancelled";
          return;
        }
        if (status.state === "done") {
          const result = await call(batch, item, "finalize", {
            jobId: item.jobId,
          });
          if (item.stage === "preview") {
            const final = await call(batch, item, "render", {
              jobId: item.jobId,
            });
            item.previewJobId = item.jobId;
            item.jobId = final.jobId;
            item.stage = "final";
            await persist(batch);
            continue;
          }
          item.file = result.preview;
          item.outputSize = result.outputSize;
          item.state = "completed";
          item.message = "Review before approval";
          return;
        }
        await persist(batch);
        await wait(1000);
      }
      throw new Error(
        "Restoration timed out. Check the session before retrying.",
      );
    } catch (error) {
      item.state =
        item.cancelRequested || batch.cancelRequested ? "cancelled" : "failed";
      item.error = String(error.message).slice(0, 500);
    } finally {
      await persist(batch);
    }
  }
  function drain() {
    if (working) return working;
    working = (async () => {
      await ready;
      for (;;) {
        let next;
        for (const batch of batches.values()) {
          const item = batch.items.find((item) =>
            ["queued", "running"].includes(item.state),
          );
          if (item) {
            next = { batch, item };
            break;
          }
        }
        if (!next) break;
        await processItem(next.batch, next.item);
      }
    })().finally(() => {
      working = null;
    });
    return working;
  }
  ready
    .then(() => drain())
    .catch((error) => console.error("Batch recovery failed:", error.message));
  const handler = (fn) => async (req, res) => {
    try {
      await ready;
      return await fn(req, res);
    } catch (error) {
      return res.status(error.status || 500).json({ message: error.message });
    }
  };
  function view(batch) {
    return {
      id: batch.id,
      created: batch.created,
      settings: batch.settings,
      items: batch.items.map(
        ({
          id,
          imageId,
          state,
          progress,
          message,
          error,
          approved,
          outputSize,
        }) => ({
          id,
          imageId,
          state,
          progress,
          message,
          error,
          approved: !!approved,
          outputSize,
        }),
      ),
    };
  }
  return {
    drain,
    list: handler(async (req, res) =>
      res.json(
        [...batches.values()].filter((b) => b.userId === req.user.id).map(view),
      ),
    ),
    create: handler(async (req, res) => {
      const settings = req.body.settings || {},
        images = req.body.images;
      if (
        !Array.isArray(images) ||
        !images.length ||
        images.length > 20 ||
        typeof settings !== "object" ||
        Array.isArray(settings) ||
        JSON.stringify(req.body).length > 100000
      )
        throw fail(422, "Choose 1–20 photos and valid settings.");
      const hasReferences = (value) =>
        value &&
        ((value.references != null &&
          (!Array.isArray(value.references) || value.references.length)) ||
          value.people?.some?.(
            (person) =>
              person.references != null &&
              (!Array.isArray(person.references) || person.references.length),
          ));
      if (
        hasReferences(settings) ||
        images.some((input) => hasReferences(input?.overrides))
      )
        throw fail(
          422,
          "Reference uploads are disabled until genuine conditioning and private deletion are verified.",
        );
      const batch = {
        id: crypto.randomUUID(),
        userId: req.user.id,
        created: Date.now(),
        settings,
        items: [],
      };
      const seen = new Set();
      for (const input of images) {
        if (
          !input ||
          !Number.isSafeInteger(input.imageId) ||
          input.imageId < 1 ||
          seen.has(input.imageId)
        )
          throw fail(422, "Choose distinct valid photos");
        seen.add(input.imageId);
        if (
          input.overrides != null &&
          (typeof input.overrides !== "object" ||
            Array.isArray(input.overrides))
        )
          throw fail(422, "Invalid photo overrides");
        const item = {
          id: crypto.randomUUID(),
          imageId: input.imageId,
          overrides: input.overrides || {},
          state: "queued",
          attempt: 0,
        };
        await call(batch, item, "availability");
        batch.items.push(item);
      }
      batches.set(batch.id, batch);
      await persist(batch);
      void drain().catch((error) =>
        console.error("Batch processing failed:", error.message),
      );
      return res.status(201).json(view(batch));
    }),
    status: handler(async (req, res) => res.json(view(await owned(req)))),
    cancel: handler(async (req, res) => {
      const batch = await owned(req);
      batch.cancelRequested = true;
      for (const item of batch.items)
        if (["queued", "running"].includes(item.state)) {
          item.cancelRequested = true;
          if (item.jobId)
            await call(batch, item, "cancel", { jobId: item.jobId }).catch(
              () => {},
            );
          if (item.state === "queued") item.state = "cancelled";
        }
      await persist(batch);
      return res.status(202).json(view(batch));
    }),
    retry: handler(async (req, res) => {
      const batch = await owned(req);
      batch.cancelRequested = false;
      for (const item of batch.items)
        if (item.state === "failed") {
          item.state = "queued";
          item.attempt++;
          delete item.jobId;
          delete item.error;
          delete item.cancelRequested;
        }
      await persist(batch);
      void drain().catch((error) =>
        console.error("Batch processing failed:", error.message),
      );
      return res.json(view(batch));
    }),
    approve: handler(async (req, res) => {
      const batch = await owned(req),
        item = batch.items.find((i) => i.id === req.params.itemId);
      if (!item || item.state !== "completed")
        throw fail(409, "Review a completed result first");
      if (!item.approved) {
        await call(batch, item, "commit", { jobId: item.jobId });
        item.approved = true;
        await persist(batch);
      }
      return res.json(view(batch));
    }),
    image: handler(async (req, res) => {
      const batch = await owned(req),
        item = batch.items.find((i) => i.id === req.params.itemId);
      if (!item || item.state !== "completed" || !item.file)
        throw fail(404, "Result not found");
      if (req.query.download === "1" && !item.approved)
        throw fail(409, "Approve this result before downloading");
      const name = path.basename(item.file);
      if (name !== item.file) throw fail(404, "Invalid result");
      res.set("Cache-Control", "private, no-store");
      return req.query.download === "1"
        ? res.download(
            path.join(uploads, name),
            `restored-${batch.items.indexOf(item) + 1}${path.extname(name)}`,
          )
        : res.sendFile(path.join(uploads, name));
    }),
    zip: handler(async (req, res) => {
      const batch = await owned(req),
        approved = batch.items.filter((i) => i.approved);
      if (!approved.length) throw fail(409, "Approve at least one result");
      const files = [];
      let total = 0;
      for (const [index, item] of approved.entries()) {
        if (path.basename(item.file) !== item.file)
          throw fail(404, "Invalid result");
        const file = path.join(uploads, item.file);
        total += (await fs.stat(file)).size;
        if (total > 128 * 1024 * 1024)
          throw fail(413, "ZIP exceeds 128 MB. Download results individually.");
        files.push({
          name: `restored-${index + 1}.${path.extname(item.file).slice(1)}`,
          bytes: await fs.readFile(file),
        });
      }
      res.set(
        "Content-Disposition",
        'attachment; filename="approved-restorations.zip"',
      );
      res.type("application/zip");
      return res.send(zipArchive(files));
    }),
  };
}
module.exports = { createBatchRestorationController };
