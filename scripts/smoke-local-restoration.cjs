// No production connections: every browser request is fulfilled locally.
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const path = require("node:path");
const os = require("node:os");
const crypto = require("node:crypto");
const { Readable } = require("node:stream");
const sharp = require("sharp");
const { firefox } = require("playwright");
process.env.DB_HOST = "127.0.0.1";
const {
  createRestorationController,
} = require("../controllers/restorationController");

(async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "restore-browser-"));
  const uploads = path.join(root, "uploads");
  await fs.mkdir(uploads);
  const raw = Buffer.alloc(240 * 320 * 3),
    guidance = Buffer.alloc(raw.length);
  for (let y = 0; y < 320; y++)
    for (let x = 0; x < 240; x++) {
      const i = (y * 240 + x) * 3,
        v =
          45 +
          Math.floor(x / 20) * 6 +
          Math.floor(y / 26) * 5 +
          (x > 70 && x < 180 && y > 80 && y < 230 ? 40 : 0);
      raw.fill(v, i, i + 3);
      guidance[i] = v + 25;
      guidance[i + 1] = v - 6;
      guidance[i + 2] = v - 14;
    }
  const png = (bytes) =>
    sharp(bytes, { raw: { width: 240, height: 320, channels: 3 } })
      .png()
      .toBuffer();
  const source = await png(raw),
    color = await png(guidance);
  await fs.writeFile(path.join(uploads, "original.png"), source);
  await fs.writeFile(path.join(uploads, "original-eight.png"), source);
  let uploadIndex = 0;
  let current = "original.png",
    currentEight = "original-eight.png",
    generations = 0;
  const controller = createRestorationController({
    uploads,
    historyRoot: path.join(root, "history"),
    db: {
      query: async (sql, args) =>
        sql.includes("AS count")
          ? [[{ count: 1 }]]
          : sql.includes("FROM images WHERE id") && args[1] === 42
            ? [
                [
                  {
                    photo:
                      Number(args[0]) === 8
                        ? "original-eight.png"
                        : "original.png",
                    current_path: `/uploads/${Number(args[0]) === 8 ? currentEight : current}`,
                  },
                ],
              ]
            : [[]],
    },
    originals: { preserve: async () => {}, remove: async () => {} },
    persistVersion: async (name, id) => {
      if (Number(id) === 8) currentEight = name;
      else current = name;
      return [{ affectedRows: 1 }];
    },
    comfy: {
      available: async () => true,
      start: async () => {
        generations++;
        return { id: crypto.randomUUID(), remote: {} };
      },
      status: async () => ({ state: "done", progress: 100 }),
      download: async () => ({ status: 200, data: Readable.from(color) }),
      cleanup: async () => {},
      cancel: async () => {},
    },
  });
  const batchController =
    require("../controllers/batchRestorationController").createBatchRestorationController(
      {
        root: path.join(root, "batches"),
        restoration: controller,
        uploads,
        wait: (ms) =>
          new Promise((resolve) => setTimeout(resolve, Math.min(ms, 10))),
      },
    );
  const scanController =
    require("../controllers/scanController").createScanController({
      uploads,
      db: {
        query: async () => [
          [
            {
              original_path: "/uploads/original.png",
              current_path: `/uploads/${current}`,
            },
          ],
        ],
      },
      persistVersion: async (_db, name) => {
        current = name;
        return [{ affectedRows: 1 }];
      },
    });
  const browser = await firefox.launch({ headless: true });
  const exportController =
    require("../controllers/exportController").createExportController({
      uploads,
      db: {
        query: async () => [
          [
            {
              original_path: "/uploads/original.png",
              current_path: `/uploads/${current}`,
            },
          ],
        ],
      },
    });
  const reviewController =
    require("../controllers/reviewController").createReviewController({
      root: path.join(root, "reviews"),
      uploads,
      db: {
        query: async () => [
          [
            {
              original_path: "/uploads/original.png",
              current_path: `/uploads/${current}`,
            },
          ],
        ],
      },
    });
  try {
    const context = await browser.newContext({
      viewport: { width: 1440, height: 1000 },
    });
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", (error) => {
      errors.push(error.message);
      console.error("Browser error:", error.message);
    });
    await context.route("**/*", async (route) => {
      const url = new URL(route.request().url());
      if (url.hostname !== "127.0.0.1")
        return route.fulfill({
          contentType: url.pathname.endsWith(".css")
            ? "text/css"
            : "application/javascript",
          body: "",
        });
      if (url.pathname === "/socket.io/socket.io.js")
        return route.fulfill({
          contentType: "application/javascript",
          body: "window.io=()=>({on(){},emit(){}});",
        });
      if (url.pathname.startsWith("/uploads/"))
        return route.fulfill({
          contentType: "image/png",
          body: await fs.readFile(
            path.join(uploads, path.basename(url.pathname)),
          ),
        });
      if (url.pathname.startsWith("/api/")) {
        if (url.pathname.endsWith("/export")) {
          let status = 200,
            data;
          const headers = {};
          const res = {
            status(n) {
              status = n;
              return this;
            },
            set(k, v) {
              headers[k] = v;
              return this;
            },
            type() {
              return this;
            },
            send(v) {
              data = v;
              return this;
            },
            json(v) {
              data = v;
              return this;
            },
          };
          await exportController(
            {
              user: { id: 42 },
              params: { id: 7 },
              body: route.request().postDataJSON(),
            },
            res,
          );
          return Buffer.isBuffer(data)
            ? route.fulfill({
                status,
                headers,
                body: data,
                contentType: "image/png",
              })
            : route.fulfill({ status, json: data });
        }
        if (url.pathname.startsWith("/api/reviews")) {
          const p = url.pathname.split("/").filter(Boolean),
            method =
              p[2] === "public"
                ? p[4] === "assets"
                  ? "asset"
                  : p[4] === "feedback"
                    ? "feedback"
                    : "publicView"
                : p[3] === "revoke"
                  ? "revoke"
                  : route.request().method() === "POST"
                    ? "create"
                    : "list";
          let status = 200,
            data,
            file;
          const res = {
            status(n) {
              status = n;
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
          await reviewController[method](
            {
              user: { id: 42 },
              params: { token: p[3], assetId: p[5], reviewId: p[2] },
              ip: "local",
              body:
                route.request().method() === "POST"
                  ? route.request().postDataJSON()
                  : {},
            },
            res,
          );
          return file
            ? route.fulfill({
                status,
                body: await fs.readFile(file),
                contentType: "image/png",
              })
            : route.fulfill({ status, json: data });
        }
        if (url.pathname === "/api/images/upload")
          return route.fulfill({
            status: 201,
            json: { imageId: uploadIndex++ === 1 ? 8 : 7 },
          });
        if (url.pathname.endsWith("/prepare-scan")) {
          let status = 200,
            data;
          const res = {
            status(n) {
              status = n;
              return this;
            },
            set() {
              return this;
            },
            type() {
              return this;
            },
            send(v) {
              data = v;
              return this;
            },
            json(v) {
              data = v;
              return this;
            },
          };
          await scanController(
            {
              user: { id: 42 },
              params: { id: 7 },
              body: route.request().postDataJSON(),
            },
            res,
          );
          return Buffer.isBuffer(data)
            ? route.fulfill({ status, body: data, contentType: "image/png" })
            : route.fulfill({ status, json: data });
        }
        if (url.pathname === "/api/images/uploads")
          return route.fulfill({
            status: 207,
            json: {
              results: [
                { name: "one.png", status: 201, imageId: 7 },
                { name: "two.png", status: 201, imageId: 8 },
              ],
            },
          });
        if (url.pathname === "/api/auth/me")
          return route.fulfill({
            json: { id: 42, email: "local@example.invalid", role: "user" },
          });
        if (url.pathname === "/api/images")
          return route.fulfill({
            json: [
              {
                id: 7,
                original_name: "Local scan.png",
                original_path: "/uploads/original.png",
                current_path: `/uploads/${current}`,
                versions: [
                  { version_num: 1, file_path: "/uploads/original.png" },
                ],
              },
            ],
          });
        if (url.pathname.startsWith("/api/batches")) {
          const parts = url.pathname.split("/").filter(Boolean);
          const method =
            parts.length === 2
              ? route.request().method() === "POST"
                ? "create"
                : "list"
              : parts[3] === "items"
                ? parts[5] === "approve"
                  ? "approve"
                  : "image"
                : parts[3] || "status";
          const req = {
            user: { id: 42 },
            params: { batchId: parts[2], itemId: parts[4] },
            query: Object.fromEntries(url.searchParams),
            body:
              route.request().method() === "POST"
                ? route.request().postDataJSON()
                : {},
          };
          let code = 200,
            data,
            file;
          const res = {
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
            sendFile(value) {
              file = value;
              return this;
            },
            download(value) {
              file = value;
              return this;
            },
          };
          await batchController[method](req, res);
          if (file)
            return route.fulfill({
              body: await fs.readFile(file),
              contentType: "image/png",
            });
          return Buffer.isBuffer(data)
            ? route.fulfill({ body: data, contentType: "application/zip" })
            : route.fulfill({ status: code, json: data });
        }
        const match = /^\/api\/images\/([78])\/restore\/(.*)$/.exec(
          url.pathname,
        );
        if (!match) return route.fulfill({ json: [] });
        const tail = match[2],
          parts = tail.split("/");
        const method =
          parts[0] === "jobs"
            ? parts[2] === "master"
              ? "master"
              : "status"
            : {
                "color-strength": "colorStrength",
                "suggest-mask": "suggestMask",
              }[tail] || tail;
        const req = {
          user: { id: 42 },
          params: { id: match[1], jobId: parts[1] },
          query: Object.fromEntries(url.searchParams),
          body:
            route.request().method() === "POST"
              ? route.request().postDataJSON()
              : {},
        };
        let code = 200,
          data,
          contentType = "application/json";
        const res = {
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
          type(value) {
            contentType = value;
            return this;
          },
          send(value) {
            data = value;
            return this;
          },
        };
        await controller[method](req, res);
        if (code >= 400) console.error("Local endpoint:", method, code, data);
        return Buffer.isBuffer(data)
          ? route.fulfill({ status: code, body: data, contentType })
          : route.fulfill({ status: code, json: data });
      }
      const file = path.join(__dirname, "..", "public", url.pathname.slice(1));
      const type = file.endsWith(".html")
        ? "text/html"
        : file.endsWith(".css")
          ? "text/css"
          : "application/javascript";
      return route.fulfill({ path: file, contentType: type });
    });
    await page.goto("http://127.0.0.1:8765/your-images.html");
    await page
      .getByRole("button", { name: "Enhance", exact: true })
      .first()
      .click();
    console.log("Local editor opened");
    await page.waitForFunction(
      () => !!document.querySelector('#restoreBackend option[value="comfyui"]'),
    );
    await page.locator("#restoreBackend").selectOption("comfyui");
    await page.locator("#restoreAction").selectOption("color_only");
    await page.locator("#restoreSubmit").click();
    await page.waitForFunction(
      () => document.getElementById("restoreAfter").naturalWidth > 0,
    );
    console.log("Local preview loaded");
    await page.locator("#restoreColorStrength").evaluate((input) => {
      input.value = "45";
      input.dispatchEvent(new Event("input", { bubbles: true }));
      input.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await page.waitForFunction(
      () =>
        !document.getElementById("applyRestoreBtn").disabled &&
        document.getElementById("applyRestoreBtn").style.visibility ===
          "visible",
    );
    assert.equal(generations, 1, "Strength adjustment must not regenerate");
    console.log("Local strength adjusted");
    await page.locator("#applyRestoreBtn").click();
    await page.waitForFunction(() =>
      document
        .getElementById("restoreAfterRes")
        .textContent.includes("Ready to apply"),
    );
    await page.locator("#applyRestoreBtn").click();
    await page.locator("#restoreModal").waitFor({ state: "hidden" });
    assert.equal(generations, 1);
    assert.notEqual(current, "original.png");
    assert.deepEqual(
      await fs.readFile(path.join(uploads, "original.png")),
      source,
    );
    assert.deepEqual(errors, []);
    console.log(
      "PASS phase 1: local Firefox color-only preview, strength without inference, reviewed final, original preservation",
    );
    await page
      .getByRole("button", { name: "Enhance", exact: true })
      .first()
      .click();
    await page.waitForFunction(
      () => !!document.querySelector('#restoreBackend option[value="comfyui"]'),
    );
    await page.locator("#restoreBackend").selectOption("comfyui");
    await page.locator("#restoreAction").selectOption("restore_color");
    await page.getByText("Selected-area corrections", { exact: true }).click();
    await page.locator("#restoreRepair").check();
    await page.locator("#restoreEditMask").click();
    await page.locator("#restoreMaskCanvas").focus();
    await page.keyboard.press("Enter");
    assert.equal(await page.locator("#restoreUndoMask").isDisabled(), false);
    await page.locator("#restoreUndoMask").click();
    await page.locator("#restoreRedoMask").click();
    await page
      .locator("#restoreRegionPrompt")
      .fill("Make the selected fabric blue.");
    await page.locator("#restoreSubmit").click();
    await page.waitForFunction(
      () => document.getElementById("restoreAfter").naturalWidth > 0,
    );
    const previewPath = await page.locator("#restoreAfter").getAttribute("src");
    const selectedPixels = await sharp(
      await fs.readFile(path.join(uploads, path.basename(previewPath))),
    )
      .raw()
      .toBuffer();
    assert.deepEqual(selectedPixels.subarray(0, 3), raw.subarray(0, 3));
    const center = (160 * 240 + 120) * 3;
    assert.notDeepEqual(
      selectedPixels.subarray(center, center + 3),
      raw.subarray(center, center + 3),
    );
    await page.locator("#restoreClose").click();
    assert.deepEqual(errors, []);
    console.log(
      "PASS phase 2: local Firefox shared brush/undo/redo, selected correction, unchanged outside pixels",
    );
    await page
      .getByRole("button", { name: "Enhance", exact: true })
      .first()
      .click();
    await page.waitForFunction(
      () => !!document.querySelector('#restoreBackend option[value="comfyui"]'),
    );
    await page.locator("#restoreBackend").selectOption("comfyui");
    await page
      .getByText("Person-specific instructions", { exact: true })
      .click();
    await page.getByRole("button", { name: "Add person", exact: true }).click();
    await page.locator('#restoreMaskZoom').evaluate(n=>{n.value='1.2';n.dispatchEvent(new Event('input'));});
    const beforeDrawingTransform=await page.locator('#restoreOriginalSurface').evaluate(n=>n.style.transform);
    const region=await page.locator('.rm-people-canvas').boundingBox();
    assert.equal(await page.locator('#restoreBefore').evaluate(n=>n.draggable),false);
    assert.equal(await page.evaluate(({x,y,width,height})=>document.elementFromPoint(x+width*.2,y+height*.3).classList.contains('rm-people-canvas'),region),true);
    await page.mouse.move(region.x+region.width*.2,region.y+region.height*.3);await page.mouse.down();await page.mouse.move(region.x+region.width*.5,region.y+region.height*.65,{steps:8});await page.mouse.up();
    const drawn=JSON.parse(await page.locator('#restorePeople').inputValue())[0].rect;
    assert.ok(Math.abs(drawn.x-.2)<.01&&Math.abs(drawn.y-.3)<.01&&Math.abs(drawn.width-.3)<.01&&Math.abs(drawn.height-.35)<.01,JSON.stringify(drawn));
    assert.equal(await page.locator('#restoreOriginalSurface').evaluate(n=>n.style.transform),beforeDrawingTransform,'Drawing must not pan or reset the photo zoom');
    assert.equal(await page.locator('.rm-photo-dialog').evaluate(n=>n.open),false);
    await page.locator('[data-field="hair"]').fill("white hair");
    await page.getByRole("button", { name: "Add person", exact: true }).click();
    await page.locator('[data-field="clothing"]').fill("blue blouse");
    const persons = JSON.parse(
      await page.locator("#restorePeople").inputValue(),
    );
    assert.equal(persons.length, 2);
    assert.equal(persons[0].hair, "white hair");
    assert.equal(persons[1].clothing, "blue blouse");
    await page.locator("#restoreSubmit").click();
    await page.waitForFunction(
      () => document.getElementById("restoreAfter").naturalWidth > 0,
    );
    await page.locator("#restoreClose").click();
    assert.deepEqual(errors, []);
    console.log(
      "PASS phase 3: local Firefox multiple person regions and separate appearance details",
    );
    await page
      .getByRole("button", { name: "Batch restore", exact: true })
      .click();
    await page.locator(".bt-files").setInputFiles([
      { name: "one.png", mimeType: "image/png", buffer: source },
      { name: "two.png", mimeType: "image/png", buffer: source },
    ]);
    await page.locator(".bt-backend").selectOption("klein");
    await page.locator(".bt-start").click();
    await page.waitForFunction(
      () =>
        document.querySelectorAll(".bt-result").length === 2 &&
        [...document.querySelectorAll(".bt-result strong")].every((el) =>
          el.textContent.includes("completed"),
        ),
    );
    await page
      .getByRole("button", { name: "View result", exact: true })
      .first()
      .click();
    await page
      .getByRole("button", { name: "Close photo viewer", exact: true })
      .click();
    await page
      .getByRole("button", { name: "Approve result", exact: true })
      .first()
      .click();
    await page.locator(".bt-zip").waitFor({ state: "visible" });
    await page.reload();
    await page
      .getByRole("button", { name: "Batch restore", exact: true })
      .click();
    await page.waitForFunction(
      () => document.querySelector(".bt-recover").options.length > 1,
    );
    await page.locator(".bt-recover").selectOption({ index: 1 });
    await page.waitForFunction(
      () => document.querySelectorAll(".bt-result").length === 2,
    );
    console.log(
      "PASS phase 5: local Firefox multi-upload batch, review/approval and browser-refresh recovery",
    );
    await page
      .locator(".bt-recover")
      .evaluate((n) => n.closest("dialog").close());
    await page
      .getByRole("button", { name: "Prepare a scan", exact: true })
      .click();
    await page.locator(".sc-file").setInputFiles({
      name: "capture.png",
      mimeType: "image/png",
      buffer: source,
    });
    await page.locator(".sc-rotate").selectOption("90");
    await page.locator(".sc-preview").click();
    await page.locator(".sc-save").waitFor({ state: "visible" });
    await page.waitForFunction(
      () => !document.querySelector(".sc-save").disabled,
    );
    await page.locator(".sc-save").click();
    await page.waitForFunction(() =>
      document
        .querySelector(".sc-save")
        .closest("dialog")
        .querySelector(".st-message")
        .textContent.includes("Original capture preserved"),
    );
    assert.deepEqual(
      await fs.readFile(path.join(uploads, "original.png")),
      source,
    );
    const prepared = await sharp(path.join(uploads, current)).metadata();
    assert.equal(prepared.width, 320);
    assert.equal(prepared.height, 240);
    assert.deepEqual(errors, []);
    console.log(
      "PASS phase 6: local Firefox capture upload, rotation, perspective preview and immutable original",
    );
    await page.locator(".sc-file").evaluate((n) => n.closest("dialog").close());
    await page.locator(".library-more summary").first().click();
    await page
      .getByRole("button", { name: "Private review link", exact: true })
      .click();
    await page.locator(".rv-feedback").check();
    await page.locator(".rv-create").click();
    await page.locator(".rv-link").waitFor({ state: "visible" });
    const reviewUrl = await page.locator(".rv-link").inputValue();
    const reviewer = await context.newPage();
    await reviewer.goto(reviewUrl);
    await reviewer.locator(".review-pair img").first().waitFor();
    await reviewer
      .getByRole("textbox", { name: "Feedback", exact: true })
      .fill("The colors look natural.");
    await reviewer
      .getByRole("button", { name: "Send anonymous feedback" })
      .click();
    await reviewer.getByText("Feedback sent", { exact: true }).waitFor();
    await page
      .getByRole("button", { name: "Revoke immediately", exact: true })
      .first()
      .click();
    await reviewer.reload();
    await reviewer
      .getByText("This review link has expired or was revoked", { exact: true })
      .waitFor();
    await reviewer.close();
    assert.deepEqual(errors, []);
    console.log(
      "PASS phase 7: local Firefox opt-in private comparison, anonymous feedback, and immediate revocation",
    );
    await page
      .locator(".rv-create")
      .evaluate((n) => n.closest("dialog").close());
    await page.locator(".library-more summary").first().click();
    await page
      .getByRole("button", { name: "Photo exports", exact: true })
      .click();
    await page.locator(".ex-generate").click();
    await page.locator(".ex-download").waitFor({ state: "visible" });
    await page.waitForFunction(
      () => document.querySelector(".ex-preview").naturalWidth > 0,
    );
    const download = page.waitForEvent("download");
    await page.locator(".ex-download").click();
    assert.equal((await download).suggestedFilename(), "comparison.png");
    console.log(
      "PASS phase 8: local Firefox labeled comparison preview and download fallback",
    );
    await page
      .locator(".ex-generate")
      .evaluate((n) => n.closest("dialog").close());
    await page.setViewportSize({ width: 390, height: 844 });
    await page.locator(".library-more summary").first().click();
    await page
      .getByRole("button", { name: "Print-ready download", exact: true })
      .click();
    await page.locator(".pr-format").selectOption("8x10");
    await page.locator(".pr-preview-button").click();
    await page.locator(".pr-download").waitFor({ state: "visible" });
    await page.getByText(/effective PPI/).waitFor();
    assert.ok(
      (await page.locator(".pr-info").textContent()).includes("Low resolution"),
    );
    const printDownload = page.waitForEvent("download");
    await page.locator(".pr-download").click();
    assert.equal((await printDownload).suggestedFilename(), "print.png");
    assert.ok(
      await page
        .locator(".pr-preview-button")
        .evaluate(
          (n) => n.closest("dialog").getBoundingClientRect().width <= 390,
        ),
    );
    assert.deepEqual(errors, []);
    console.log(
      "PASS phase 9: local Firefox mobile print crop, resolution warning, and download",
    );
    await fs.mkdir(path.join(__dirname, "..", "data", "local-verification"), {
      recursive: true,
    });
    await page.screenshot({
      path: path.join(
        __dirname,
        "..",
        "data",
        "local-verification",
        "print-mobile.png",
      ),
    });
    await page
      .locator(".pr-preview-button")
      .evaluate((n) => n.closest("dialog").close());
    await page.locator("#languageToggle").selectOption("vi");
    await page
      .getByRole("button", { name: "Khôi phục hàng loạt", exact: true })
      .waitFor();
    await page
      .getByRole("button", { name: "Chuẩn bị ảnh quét", exact: true })
      .click();
    await page
      .getByRole("button", { name: "Xem trước chỉnh sửa", exact: true })
      .waitFor();
    await page.locator(".sc-file").evaluate((n) => n.closest("dialog").close());
    await page.locator("#languageToggle").selectOption("en");
    await page
      .getByRole("button", { name: "Batch restore", exact: true })
      .waitFor();
    await page.setViewportSize({ width: 1440, height: 1000 });
    for (const theme of ["charcoal", "graphite", "grey", "light"]) {
      await page.locator("#studioTheme").selectOption(theme);
      assert.equal(
        await page.evaluate(() => document.documentElement.dataset.studioTheme),
        theme,
      );
    }
    await page.locator("#studioTheme").selectOption("charcoal");
    await page
      .getByRole("button", { name: "Enhance", exact: true })
      .first()
      .click();
    await page.waitForFunction(
      () => !!document.querySelector('#restoreBackend option[value="comfyui"]'),
    );
    await page.locator("#restoreBackend").selectOption("comfyui");
    await page.screenshot({
      path: path.join(
        __dirname,
        "..",
        "data",
        "local-verification",
        "editor-desktop.png",
      ),
    });
    await page.locator("#restoreClose").click();
    assert.deepEqual(errors, []);
    console.log(
      "PASS UX: English/Vietnamese switching, all four neutral themes, desktop and mobile layout",
    );
    await page.evaluate(() =>
      window.LibraryPhotoViewer.open({
        row: {
          id: 7,
          original_name: "One photo only",
          original_path: "/uploads/original.png",
          current_path: "/uploads/original-eight.png",
          versions: [
            { version_num: 1, file_path: "/uploads/original.png" },
            { version_num: 2, file_path: "/uploads/original-eight.png" },
          ],
        },
        filePath: "/uploads/original.png",
        download() {},
      }),
    );
    await page.locator(".lv-image").waitFor({ state: "visible" });
    await page.locator(".lv-next").click();
    assert.equal(
      await page.locator(".lv-versions").inputValue(),
      "/uploads/original-eight.png",
    );
    assert.equal(
      await page.locator("#libraryViewerTitle").textContent(),
      "One photo only",
    );
    await page.locator(".lv-next").click();
    assert.equal(
      await page.locator(".lv-versions").inputValue(),
      "/uploads/original.png",
    );
    await page.locator(".lv-close").click();
    console.log("PASS viewer: navigation remains within versions of one photo");
  } finally {
    await browser.close();
    assert.equal(path.dirname(root), os.tmpdir());
    await fs.rm(root, {
      recursive: true,
      force: true,
      maxRetries: 5,
      retryDelay: 100,
    });
  }
})().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
