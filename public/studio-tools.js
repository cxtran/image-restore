(function () {
  "use strict";
  const text = (en, vi) => (document.documentElement.lang === "vi" ? vi : en);
  async function request(url, body) {
    const response = await fetch(url, {
      credentials: "include",
      ...(body === undefined
        ? {}
        : {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(body),
          }),
    });
    const data = await response.json();
    if (!response.ok)
      throw new Error(data.message || data.error || "Request failed");
    return data;
  }
  function dialog(title) {
    const node = document.createElement("dialog");
    node.className = "studio-tool-dialog";
    node.innerHTML =
      '<header><h2></h2><button type="button" class="ghost">×</button></header><p class="st-message" role="status"></p><div class="st-body"></div>';
    node.querySelector("h2").textContent = title;
    node.querySelector("header button").setAttribute("aria-label", "Close");
    node.querySelector("header button").onclick = () => node.close();
    node.addEventListener("keydown", (e) => e.stopPropagation());
    document.body.appendChild(node);
    return node;
  }
  window.StudioTools = { request, dialog, text };
  const uploadPanel = document.getElementById("panelUpload");
  if (!document.body.classList.contains("page-your") || !uploadPanel) return;
  const launch = document.createElement("button");
  launch.type = "button";
  launch.className = "ghost";
  launch.textContent = text("Batch restore", "Khôi phục hàng loạt");
  uploadPanel.appendChild(launch);
  const modal = dialog(text("Batch restoration", "Khôi phục hàng loạt"));
  const body = modal.querySelector(".st-body"),
    message = modal.querySelector(".st-message");
  body.innerHTML =
    '<p>Upload up to 20 photos. Review each completed result before approval and download.</p><input type="file" class="bt-files" accept="image/jpeg,image/png,image/webp,image/tiff" multiple><div class="st-grid"><label>Shared action<select class="bt-action"><option value="restore">Restore</option><option value="restore_color">Restore + Color</option><option value="color_only">Color Only</option></select></label><label>Method<select class="bt-backend"><option value="jetson">Standard</option><option value="klein">Generative AI · Klein</option><option value="qwen">Generative AI · Qwen</option></select></label><label>Instructions<textarea class="bt-prompt" maxlength="2000"></textarea></label></div><button type="button" class="ghost bt-editor">Use shared editor adjustments</button><p class="rm-help">Source-specific masks, person regions and references are excluded from shared editor settings.</p><div class="bt-inputs"></div><div class="st-actions"><button type="button" class="bt-start">Start batch</button><button type="button" class="ghost bt-cancel" disabled>Cancel pending</button><button type="button" class="ghost bt-retry" disabled>Retry failed only</button><a class="bt-zip" hidden>Download approved ZIP</a></div><label>Recover a batch<select class="bt-recover"><option value="">Choose a batch</option></select></label><div class="bt-results"></div>';
  const el = (selector) => body.querySelector(".bt-" + selector);
  let batch = null,
    timer = null,
    editorSettings = {},
    files = [];
  const say = (error) => {
    message.textContent = error.message || String(error);
  };
  async function list() {
    const records = await request("/api/batches");
    el("recover").replaceChildren(
      new Option("Choose a batch", ""),
      ...records.map(
        (record) =>
          new Option(
            `${new Date(record.created).toLocaleString()} · ${record.items.length} photos`,
            record.id,
          ),
      ),
    );
  }
  function render() {
    if (!batch) return;
    const results = el("results");
    results.replaceChildren();
    for (const item of batch.items) {
      const row = document.createElement("article");
      row.className = "bt-result";
      const title = document.createElement("strong");
      title.textContent = `Photo ${batch.items.indexOf(item) + 1} · ${item.state}${item.approved ? " · approved" : ""}`;
      const status = document.createElement("p");
      status.textContent = item.error || item.message || "";
      row.append(title, status);
      if (item.state === "completed") {
        const url = `/api/batches/${batch.id}/items/${item.id}/image`;
        const view = document.createElement("button");
        view.type = "button";
        view.className = "ghost";
        view.textContent = "View result";
        view.onclick = () => window.ImageEnhancement.viewImage(url, "after");
        row.appendChild(view);
        if (!item.approved) {
          const approve = document.createElement("button");
          approve.type = "button";
          approve.textContent = "Approve result";
          approve.onclick = async () => {
            try {
              batch = await request(
                `/api/batches/${batch.id}/items/${item.id}/approve`,
                {},
              );
              render();
            } catch (error) {
              say(error);
            }
          };
          row.appendChild(approve);
        } else {
          const link = document.createElement("a");
          link.href = url + "?download=1";
          link.textContent = "Download approved result";
          row.appendChild(link);
        }
      }
      results.appendChild(row);
    }
    el("cancel").disabled = !batch.items.some((item) =>
      ["queued", "running"].includes(item.state),
    );
    el("retry").disabled = !batch.items.some((item) => item.state === "failed");
    el("zip").hidden = !batch.items.some((item) => item.approved);
    el("zip").href = `/api/batches/${batch.id}/zip`;
  }
  async function poll() {
    if (!batch || !modal.open) return;
    const id=batch.id;
    try {
      const result = await request(`/api/batches/${id}`);
      if(!modal.open||batch?.id!==id)return;
      batch=result;
      render();
    } catch (error) {
      say(error);
    }
    if(modal.open&&batch?.id===id)timer = setTimeout(poll, 1200);
  }
  launch.onclick = async () => {
    modal.showModal();
    message.textContent = "";
    try {
      await list();
      if (batch) poll();
    } catch (error) {
      say(error);
    }
  };
  modal.addEventListener("close", () => {
    clearTimeout(timer);
    timer = null;
  });
  el("files").onchange = () => {
    files = [...el("files").files];
    el("inputs").replaceChildren();
    for (const file of files) {
      const details = document.createElement("details");
      const summary = document.createElement("summary");
      summary.textContent = file.name + " · optional overrides";
      const action = document.createElement("select");
      action.className = "bt-override-action";
      action.add(new Option("Use shared action", ""));
      for (const option of el("action").options)
        action.add(new Option(option.textContent, option.value));
      const prompt = document.createElement("textarea");
      prompt.className = "bt-override-prompt";
      prompt.maxLength = 2000;
      prompt.placeholder = "Per-photo instructions (optional)";
      details.append(summary, action, prompt);
      el("inputs").appendChild(details);
    }
  };
  el("editor").onclick = () => {
    try {
      editorSettings = window.ImageEnhancement.sharedSettings();
      el("action").value = editorSettings.action;
      el("backend").value =
        editorSettings.backend === "comfyui"
          ? editorSettings.ai_model
          : "jetson";
      el("prompt").value = editorSettings.ai_prompt || "";
      say("Shared adjustments loaded.");
    } catch (error) {
      say(error);
    }
  };
  el("start").onclick = async () => {
    if (!files.length || files.length > 20) {
      say("Choose 1–20 photos.");
      return;
    }
    el("start").disabled = true;
    const locked = [
      el("files"),
      el("action"),
      el("backend"),
      el("prompt"),
      el("editor"),
      ...el("inputs").querySelectorAll("select,textarea"),
    ];
    locked.forEach((n) => (n.disabled = true));
    try {
      const uploads = { results: [] };
      for (const file of files) {
        try {
          if (file.size > 25 * 1024 * 1024)
            throw new Error("Photo exceeds 25 MB");
          const form = new FormData();
          form.append("photo", file);
          const response = await fetch("/api/images/upload", {
            method: "POST",
            credentials: "include",
            body: form,
          });
          const value = await response.json();
          uploads.results.push({
            ...value,
            name: file.name,
            status: response.status,
          });
        } catch (error) {
          uploads.results.push({
            name: file.name,
            status: 422,
            message: error.message,
          });
        }
      }
      const method = el("backend").value;
      const settings = {
        ...editorSettings,
        action: el("action").value,
        cv_auto: true,
        backend: method === "jetson" ? "jetson" : "comfyui",
        ai_model: method === "jetson" ? "klein" : method,
        ai_prompt: el("prompt").value,
      };
      const cards = [...el("inputs").children];
      const images = [];
      for (const [i, result] of uploads.results.entries()) {
        if (result.status >= 400) {
          say(`${result.name}: ${result.error || result.message}`);
          continue;
        }
        const overrides = {};
        const action = cards[i].querySelector(".bt-override-action").value,
          prompt = cards[i].querySelector(".bt-override-prompt").value;
        if (action) overrides.action = action;
        if (prompt) overrides.ai_prompt = prompt;
        images.push({ imageId: result.imageId, overrides });
      }
      if (!images.length) throw new Error("No valid photos were uploaded");
      batch = await request("/api/batches", { settings, images });
      render();
      await list();
      clearTimeout(timer);
      poll();
      await window.refreshRestorationImages();
    } catch (error) {
      say(error);
    } finally {
      el("start").disabled = false;
      locked.forEach((n) => (n.disabled = false));
    }
  };
  el("cancel").onclick = async () => {
    try {
      batch = await request(`/api/batches/${batch.id}/cancel`, {});
      render();
    } catch (error) {
      say(error);
    }
  };
  el("retry").onclick = async () => {
    try {
      batch = await request(`/api/batches/${batch.id}/retry`, {});
      render();
    } catch (error) {
      say(error);
    }
  };
  el("recover").onchange = async () => {
    if (!el("recover").value) return;
    try {
      batch = await request(`/api/batches/${el("recover").value}`);
      render();
      clearTimeout(timer);
      poll();
    } catch (error) {
      say(error);
    }
  };
})();
