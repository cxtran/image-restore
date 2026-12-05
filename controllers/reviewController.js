const fs = require("fs/promises"),
  path = require("path"),
  crypto = require("crypto"),
  sharp = require("sharp");
const { createPrivateRecords } = require("../utils/privateRecords");
const { createOwnedImages, fail } = require("../services/ownedImage");
function createReviewController(deps = {}) {
  const root =
      deps.root || path.join(__dirname, "..", "data", "private-reviews"),
    db = deps.db || require("../db"),
    uploads =
      deps.uploads || path.resolve(process.env.UPLOAD_DIR || "./uploads");
  const records = createPrivateRecords(path.join(root, "records")),
    owned = createOwnedImages(db, uploads),
    now = deps.now || Date.now,
    limits = new Map(),
    links = new Map();
  const ready = records
    .list()
    .then((rows) => rows.forEach((r) => links.set(r.id, r)));
  function limit(req, feedback = false) {
    const key = `${req.ip || "local"}:${req.params.token || ""}:${feedback}`,
      time = now(),
      window = feedback ? 3600000 : 60000,
      max = feedback ? 10 : 240;
    let entry = limits.get(key);
    if (!entry || time - entry.start >= window) {
      entry = { start: time, count: 0 };
      limits.set(key, entry);
    }
    if (++entry.count > max) throw fail(429, "Too many requests. Try later.");
    if (limits.size > 10000) {
      for (const [k, v] of limits)
        if (time - v.start > 3600000) limits.delete(k);
      if (limits.size > 10000) throw fail(429, "Too many requests. Try later.");
    }
  }
  const wrap = (fn) => async (req, res) => {
    try {
      await ready;
      res.set("Cache-Control", "private, no-store");
      res.set("Referrer-Policy", "no-referrer");
      res.set("X-Robots-Tag", "noindex, nofollow");
      return await fn(req, res);
    } catch (error) {
      return res.status(error.status || 500).json({
        message: error.status ? error.message : "Review request failed",
      });
    }
  };
  async function removeAssets(record) {
    for (const asset of record.assets)
      await fs
        .unlink(path.join(root, "assets", asset.id + ".png"))
        .catch(() => {});
  }
  async function publicRecord(req) {
    limit(req);
    const [id, secret, ...extra] = String(req.params.token || "").split("."),
      record = links.get(id);
    if (
      !record ||
      extra.length ||
      !secret ||
      !/^[A-Za-z0-9_-]{43}$/.test(secret) ||
      crypto.createHash("sha256").update(secret).digest("hex") !==
        record.secretHash
    )
      throw fail(404, "Review link not found");
    if (record.revoked || record.expires <= now()) {
      await removeAssets(record);
      throw fail(410, "This review link has expired or was revoked");
    }
    return record;
  }
  function owner(req) {
    const record = links.get(req.params.reviewId);
    if (!record || record.userId !== req.user.id)
      throw fail(404, "Review link not found");
    return record;
  }
  const ownerView = (r) => ({
    id: r.id,
    created: r.created,
    expires: r.expires,
    revoked: !!r.revoked,
    allowFeedback: r.allowFeedback,
    feedback: r.feedback,
  });
  return {
    list: wrap(async (req, res) =>
      res.json(
        [...links.values()]
          .filter((r) => r.userId === req.user.id)
          .map(ownerView),
      ),
    ),
    create: wrap(async (req, res) => {
      limit(
        { ...req, ip: "owner:" + req.user.id, params: { token: "create" } },
        true,
      );
      const comparisons = req.body.comparisons,
        days = Number(req.body.days ?? 7);
      if (
        !Array.isArray(comparisons) ||
        !comparisons.length ||
        comparisons.length > 6 ||
        !Number.isFinite(days) ||
        days < 1 ||
        days > 30 ||
        typeof req.body.allowFeedback !== "boolean"
      )
        throw fail(
          422,
          "Choose 1–6 comparisons, expiry of 1–30 days, and whether to allow feedback.",
        );
      const secret = crypto.randomBytes(32).toString("base64url"),
        record = {
          id: crypto.randomUUID(),
          secretHash: crypto.createHash("sha256").update(secret).digest("hex"),
          userId: req.user.id,
          created: now(),
          expires: now() + days * 86400000,
          allowFeedback: req.body.allowFeedback,
          feedback: [],
          assets: [],
          comparisons: [],
        };
      await fs.mkdir(path.join(root, "assets"), {
        recursive: true,
        mode: 0o700,
      });
      let total = 0;
      try {
        for (const input of comparisons) {
          if (
            !input ||
            !Number.isSafeInteger(input.imageId) ||
            input.imageId < 1
          )
            throw fail(422, "Choose owned photos");
          const pair = { id: crypto.randomUUID() };
          for (const side of ["original", "result"]) {
            const source = await owned.get(
                req.user.id,
                input.imageId,
                side === "original" ? "original" : input.version || "current",
              ),
              bytes = await sharp(source.bytes, { limitInputPixels: 40000000 })
                .rotate()
                .resize({
                  width: 2400,
                  height: 2400,
                  fit: "inside",
                  withoutEnlargement: true,
                })
                .png()
                .toBuffer();
            total += bytes.length;
            if (total > 64 * 1024 * 1024)
              throw fail(413, "Review snapshots exceed 64 MB");
            const asset = { id: crypto.randomUUID() };
            record.assets.push(asset);
            await fs.writeFile(
              path.join(root, "assets", asset.id + ".png"),
              bytes,
              { mode: 0o600, flag: "wx" },
            );
            pair[side] = asset.id;
          }
          record.comparisons.push(pair);
        }
        await records.save(record);
        links.set(record.id, record);
        return res.status(201).json({
          ...ownerView(record),
          url: `/review.html#${record.id}.${secret}`,
        });
      } catch (error) {
        await removeAssets(record);
        throw error;
      }
    }),
    revoke: wrap(async (req, res) => {
      const record = owner(req);
      record.revoked = true;
      await records.save(record);
      await removeAssets(record);
      return res.json(ownerView(record));
    }),
    publicView: wrap(async (req, res) => {
      const record = await publicRecord(req);
      return res.json({
        expires: record.expires,
        allowFeedback: record.allowFeedback,
        comparisons: record.comparisons,
      });
    }),
    asset: wrap(async (req, res) => {
      const record = await publicRecord(req),
        asset = record.assets.find((a) => a.id === req.params.assetId);
      if (!asset) throw fail(404, "Photo not found");
      res.set("X-Content-Type-Options", "nosniff");
      return res.sendFile(
        path.join(root, "assets", asset.id + ".png"),
        (error) => {
          if (error && !res.headersSent)
            res.status(404).json({ message: "Photo not found" });
        },
      );
    }),
    feedback: wrap(async (req, res) => {
      const record = await publicRecord(req);
      if (!record.allowFeedback)
        throw fail(403, "The owner has disabled feedback");
      limit(req, true);
      const { comparisonId, vote, comment } = req.body;
      if (
        !record.comparisons.some((c) => c.id === comparisonId) ||
        ![null, "original", "result"].includes(vote ?? null) ||
        typeof comment !== "string" ||
        comment.length > 2000 ||
        /[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(comment) ||
        (!comment.trim() && !vote)
      )
        throw fail(
          422,
          "Provide a valid comparison, vote or comment up to 2000 characters",
        );
      if (record.feedback.length >= 500)
        throw fail(429, "Feedback limit reached");
      record.feedback.push({
        id: crypto.randomUUID(),
        comparisonId,
        vote: vote || null,
        comment: comment.trim(),
        created: now(),
      });
      await records.save(record);
      return res.status(201).json({ message: "Feedback sent" });
    }),
  };
}
module.exports = { createReviewController };
