const test = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("fs/promises"),
  os = require("os"),
  path = require("path"),
  sharp = require("sharp");
const { createReviewController } = require("../controllers/reviewController");
test("review links require ownership, protect assets, opt in feedback, rate limit, expire, revoke and recover", async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "private-review-test-"));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  await fs.writeFile(
    path.join(root, "a.png"),
    await sharp({
      create: { width: 40, height: 20, channels: 3, background: "white" },
    })
      .png()
      .toBuffer(),
  );
  let time = 1000;
  const deps = {
    root: path.join(root, "private"),
    uploads: root,
    now: () => time,
    db: {
      query: async (sql, args) =>
        args[1] === 42
          ? [
              [
                {
                  original_path: "/uploads/a.png",
                  current_path: "/uploads/a.png",
                },
              ],
            ]
          : [[]],
    },
  };
  let controller = createReviewController(deps);
  async function call(method, body = {}, params = {}, uid = 42, ip = "test") {
    let code = 200,
      data,
      file;
    const res = {
      status(n) {
        code = n;
        return this;
      },
      set() {
        return this;
      },
      json(v) {
        data = v;
        return this;
      },
      sendFile(v) {
        file = v;
        return this;
      },
    };
    await controller[method]({ user: { id: uid }, body, params, ip }, res);
    return { code, data, file };
  }
  assert.equal(
    (
      await call(
        "create",
        { comparisons: [{ imageId: 7 }], days: 7, allowFeedback: false },
        {},
        43,
      )
    ).code,
    404,
  );
  const created = await call("create", {
      comparisons: [{ imageId: 7 }],
      days: 7,
      allowFeedback: false,
    }),
    token = created.data.url.split("#")[1];
  assert.equal(created.code, 201);
  assert.ok(!created.data.url.includes("/uploads/"));
  const pub = await call("publicView", {}, { token });
  assert.equal(pub.code, 200);
  assert.deepEqual(Object.keys(pub.data).sort(), [
    "allowFeedback",
    "comparisons",
    "expires",
  ]);
  const pair = pub.data.comparisons[0];
  assert.equal(
    (await call("asset", {}, { token, assetId: "../../a.png" })).code,
    404,
  );
  assert.ok((await call("asset", {}, { token, assetId: pair.original })).file);
  assert.equal(
    (
      await call(
        "feedback",
        { comparisonId: pair.id, comment: "hello", vote: null },
        { token },
      )
    ).code,
    403,
  );
  assert.equal(
    (await call("revoke", {}, { reviewId: created.data.id }, 43)).code,
    404,
  );
  controller = createReviewController(deps);
  assert.equal((await call("publicView", {}, { token })).code, 200);
  await call("revoke", {}, { reviewId: created.data.id });
  assert.equal(
    (await call("asset", {}, { token, assetId: pair.original })).code,
    410,
  );
  const enabled = await call("create", {
      comparisons: [{ imageId: 7 }],
      days: 1,
      allowFeedback: true,
    }),
    enabledToken = enabled.data.url.split("#")[1],
    view = await call("publicView", {}, { token: enabledToken }),
    p = view.data.comparisons[0];
  for (let i = 0; i < 10; i++)
    assert.equal(
      (
        await call(
          "feedback",
          {
            comparisonId: p.id,
            vote: "result",
            comment: "<script>literal text</script>",
          },
          { token: enabledToken },
        )
      ).code,
      201,
    );
  assert.equal(
    (
      await call(
        "feedback",
        { comparisonId: p.id, vote: "result", comment: "" },
        { token: enabledToken },
      )
    ).code,
    429,
  );
  time += 86400001;
  assert.equal(
    (await call("publicView", {}, { token: enabledToken })).code,
    410,
  );
  assert.equal(
    (await fs.readdir(path.join(root, "private", "assets"))).length,
    0,
  );
});
