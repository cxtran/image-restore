(function () {
  "use strict";
  const tools = window.StudioTools;
  if (!tools) return;
  function versions(select, row) {
    select.add(new Option("Current approved version", "current"));
    select.add(new Option("Original upload", "original"));
    for (const v of row.versions || [])
      if (v.id) select.add(new Option("Saved v" + v.version_num, String(v.id)));
  }
  tools.review = async function (row) {
    const modal = tools.dialog(
        tools.text("Private review link", "Liên kết đánh giá riêng tư"),
      ),
      body = modal.querySelector(".st-body"),
      message = modal.querySelector(".st-message");
    body.innerHTML =
      '<p>Only the selected original and saved result will be shared. Anyone with the link can view these snapshots until expiry or revocation.</p><label>Result version<select class="rv-version"></select></label><label>Expires in days<input class="rv-days" type="number" min="1" max="30" value="7"></label><label><input class="rv-feedback" type="checkbox">Allow anonymous votes and comments</label><button class="rv-create" type="button">Create private link</button><label class="rv-link-label" hidden>Copy this private link<input class="rv-link" readonly></label><h3>Your review links and feedback</h3><div class="rv-records"></div>';
    const el = (n) => body.querySelector(".rv-" + n);
    versions(el("version"), row);
    async function list() {
      const records = await tools.request("/api/reviews");
      el("records").replaceChildren();
      for (const record of records) {
        const article = document.createElement("article"),
          label = document.createElement("p");
        label.textContent =
          new Date(record.created).toLocaleString() +
          " · " +
          (record.revoked
            ? "Revoked"
            : "Expires " + new Date(record.expires).toLocaleString());
        article.append(label);
        if (!record.revoked) {
          const revoke = document.createElement("button");
          revoke.type = "button";
          revoke.className = "ghost";
          revoke.textContent = "Revoke immediately";
          revoke.onclick = async () => {
            try {
              await tools.request("/api/reviews/" + record.id + "/revoke", {});
              await list();
            } catch (error) {
              message.textContent = error.message;
            }
          };
          article.append(revoke);
        }
        for (const feedback of record.feedback) {
          const p = document.createElement("p");
          p.textContent =
            (feedback.vote ? "Prefers " + feedback.vote + " · " : "") +
            feedback.comment;
          article.append(p);
        }
        el("records").append(article);
      }
    }
    el("create").onclick = async () => {
      el("create").disabled = true;
      for(const name of ['version','days','feedback'])el(name).disabled=true;
      try {
        const record = await tools.request("/api/reviews", {
          comparisons: [{ imageId: row.id, version: el("version").value }],
          days: Number(el("days").value),
          allowFeedback: el("feedback").checked,
        });
        el("link").value = new URL(record.url, location.origin).href;
        el("link-label").hidden = false;
        el("link").select();
        message.textContent =
          "Link created. Copy it to share. The link is shown only here.";
        await list();
      } catch (error) {
        message.textContent = error.message;
      } finally {
        el("create").disabled = false;
        for(const name of ['version','days','feedback'])el(name).disabled=false;
      }
    };
    modal.showModal();
    try {
      await list();
    } catch (error) {
      message.textContent = error.message;
    }
  };
  tools.exports = function (row) {
    const modal = tools.dialog(tools.text("Photo exports", "Xuất ảnh")),
      body = modal.querySelector(".st-body"),
      message = modal.querySelector(".st-message");
    body.innerHTML =
      '<label>Saved version<select class="ex-version"></select></label><p>Comparison exports contain both complete photographs with labels. Clean restored downloads remain available in the library.</p><label><input class="ex-credit" type="checkbox">Include website credit</label><button class="ex-generate" type="button">Prepare comparison</button><img class="ex-preview" alt="Comparison export preview" hidden><div class="st-actions"><a class="ex-download" hidden>Download comparison PNG</a><button class="ex-share" type="button" hidden>Share file</button></div>';
    const el = (n) => body.querySelector(".ex-" + n);
    versions(el("version"), row);
    let file, url;
    function invalidate() {
      el("download").hidden = el("share").hidden = el("preview").hidden = true;
      file = null;
    }
    el("version").onchange = el("credit").onchange = invalidate;
    el("generate").onclick = async () => {
      el("generate").disabled = true;
      el("version").disabled = el("credit").disabled = true;
      try {
        const response = await fetch(`/api/images/${row.id}/export`, {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            kind: "comparison",
            version: el("version").value,
            credit: el("credit").checked,
          }),
        });
        if (!response.ok) throw new Error((await response.json()).message);
        const blob = await response.blob();
        file = new File([blob], "comparison.png", { type: "image/png" });
        if (url) URL.revokeObjectURL(url);
        url = URL.createObjectURL(blob);
        el("preview").src = url;
        el("preview").hidden = false;
        el("download").href = url;
        el("download").download = file.name;
        el("download").hidden = false;
        el("share").hidden = !(
          navigator.canShare && navigator.canShare({ files: [file] })
        );
        message.textContent =
          "Comparison ready. Both photographs retain their full framing.";
      } catch (error) {
        message.textContent = error.message;
      } finally {
        el("generate").disabled = false;
        el("version").disabled = el("credit").disabled = false;
      }
    };
    el("share").onclick = async () => {
      try {
        await navigator.share({ files: [file], title: "Photo comparison" });
      } catch (error) {
        if (error.name !== "AbortError")
          message.textContent = "Sharing unavailable. Use Download.";
      }
    };
    modal.addEventListener("close", () => {
      if (url) URL.revokeObjectURL(url);
      modal.remove();
    });
    modal.showModal();
  };
  tools.print = function (row) {
    const modal = tools.dialog(
        tools.text("Print-ready download", "Tải ảnh để in"),
      ),
      body = modal.querySelector(".st-body"),
      message = modal.querySelector(".st-message");
    body.innerHTML =
      '<label>Saved version<select class="pr-version"></select></label><label>Print format<select class="pr-format"><option value="original">Original aspect ratio</option><option value="4x6">4 × 6 in</option><option value="5x7">5 × 7 in</option><option value="8x10">8 × 10 in</option><option value="a4">A4</option></select></label><label class="pr-edge-label">Print long edge (inches)<input class="pr-edge" type="number" min="1" max="60" value="12"></label><div class="st-grid"><label>Horizontal crop position<input class="pr-x" type="range" min="0" max="100" value="50"></label><label>Vertical crop position<input class="pr-y" type="range" min="0" max="100" value="50"></label></div><p>Formats follow the photograph’s orientation. Reposition the crop, then preview to check faces and edges. Original aspect ratio is always available. Changing DPI metadata does not create detail; this export never enlarges pixels.</p><button class="pr-preview-button" type="button">Preview print crop</button><p class="pr-info" role="status"></p><img class="ex-preview pr-preview" alt="Exact print crop preview" hidden><div class="st-actions"><a class="pr-download" hidden>Download print PNG</a><button class="pr-share" type="button" hidden>Share file</button></div>';
    const el = (n) => body.querySelector(".pr-" + n);
    versions(el("version"), row);
    let url, file;
    function invalidate() {
      el("download").hidden = el("share").hidden = el("preview").hidden = true;
      el("info").textContent =
        "Preview the selected crop to see its effective print resolution.";
      el("edge-label").hidden = el("format").value !== "original";
      file = null;
    }
    body
      .querySelectorAll("input,select")
      .forEach((n) => n.addEventListener("input", invalidate));
    el("preview-button").onclick = async () => {
      el("preview-button").disabled = true;
      body.querySelectorAll("input,select").forEach((n) => (n.disabled = true));
      try {
        const response = await fetch(`/api/images/${row.id}/export`, {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            kind: "print",
            version: el("version").value,
            format: el("format").value,
            longEdgeInches: Number(el("edge").value),
            x: Number(el("x").value) / 100,
            y: Number(el("y").value) / 100,
          }),
        });
        if (!response.ok) throw new Error((await response.json()).message);
        const info = JSON.parse(response.headers.get("X-Print-Info"));
        const blob = await response.blob();
        file = new File([blob], "print.png", { type: "image/png" });
        if (url) URL.revokeObjectURL(url);
        url = URL.createObjectURL(blob);
        el("preview").src = url;
        el("preview").hidden = false;
        el("download").href = url;
        el("download").download = file.name;
        el("download").hidden = false;
        el("share").hidden = !(
          navigator.canShare && navigator.canShare({ files: [file] })
        );
        el("info").textContent =
          `${info.crop.width} × ${info.crop.height} px · ${info.inches.map((n) => n.toFixed(2)).join(" × ")} in · ${Math.round(info.dpi)} effective PPI. ${info.warning}`;
        message.textContent = "Review the full crop before downloading.";
      } catch (error) {
        message.textContent = error.message;
      } finally {
        el("preview-button").disabled = false;
        body
          .querySelectorAll("input,select")
          .forEach((n) => (n.disabled = false));
      }
    };
    el("share").onclick = async () => {
      try {
        await navigator.share({ files: [file], title: "Print photo" });
      } catch (error) {
        if (error.name !== "AbortError")
          message.textContent = "Use Download to save this file.";
      }
    };
    modal.addEventListener("close", () => {
      if (url) URL.revokeObjectURL(url);
      modal.remove();
    });
    modal.showModal();
  };
  tools.addPhotoActions = function (menu, row) {
    for (const [label, action] of [
      [
        tools.text("Private review link", "Liên kết đánh giá riêng tư"),
        "review",
      ],
      [tools.text("Photo exports", "Xuất ảnh"), "exports"],
      [tools.text("Print-ready download", "Tải ảnh để in"), "print"],
    ]) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "ghost";
      button.textContent = label;
      button.onclick = () => tools[action](row);
      menu.append(button);
    }
  };
  tools.versions = versions;
})();
