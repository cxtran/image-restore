(function () {
  "use strict";
  const tools = window.StudioTools,
    panel = document.getElementById("panelUpload");
  if (!tools || !panel) return;
  const button = document.createElement("button");
  button.type = "button";
  button.className = "ghost";
  button.textContent = tools.text("Prepare a scan", "Chuẩn bị ảnh quét");
  panel.append(button);
  const modal = tools.dialog(button.textContent),
    body = modal.querySelector(".st-body"),
    message = modal.querySelector(".st-message");
  body.innerHTML =
    '<p>Keep the camera parallel to the photograph. Use even light without glare, fill the frame, and check fine detail. The original capture is preserved separately.</p><label>Choose a capture<input class="sc-file" type="file" accept="image/*"></label><label>Camera (optional)<input class="sc-camera" type="file" accept="image/*" capture="environment"></label><p>Drag the corners around the photograph. Use the corner sliders with a keyboard. Corners crop the surrounding surface.</p><div class="sc-surface"><img class="sc-image" alt="Original capture"><svg class="sc-overlay" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"></svg></div><div class="sc-corners st-grid"></div><label>Rotate<select class="sc-rotate"><option value="0">0°</option><option value="90">90°</option><option value="180">180°</option><option value="270">270°</option></select></label><label>Additional crop on each edge<input class="sc-crop" type="range" min="0" max="20" value="0"><output class="sc-crop-value">0%</output></label><div class="st-actions"><button class="sc-preview" type="button">Preview preparation</button><button class="sc-save" type="button" disabled>Save prepared version</button></div><img class="sc-result" alt="Prepared scan preview" hidden>';
  const el = (n) => body.querySelector(".sc-" + n);
  let points = [
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 1],
    ],
    file = null,
    imageId = null,
    url = null,
    resultUrl = null,
    busy = false,
    dragging = null;
  function invalidate() {
    el("save").disabled = true;
    el("result").hidden = true;
  }
  const sliders = [];
  ["Top left", "Top right", "Bottom right", "Bottom left"].forEach(
    (name, i) => {
      const group = document.createElement("fieldset"),
        legend = document.createElement("legend");
      legend.textContent = name;
      group.append(legend);
      sliders[i] = [];
      ["Horizontal", "Vertical"].forEach((axis, j) => {
        const label = document.createElement("label");
        label.textContent = axis;
        const input = document.createElement("input");
        Object.assign(input, {
          type: "range",
          min: "0",
          max: "100",
          value: points[i][j] * 100,
        });
        input.setAttribute("aria-label", name + " " + axis);
        input.oninput = () => {
          points[i][j] = Number(input.value) / 100;
          draw();
          invalidate();
        };
        sliders[i][j] = input;
        label.append(input);
        group.append(label);
      });
      el("corners").append(group);
    },
  );
  function draw() {
    el("overlay").replaceChildren();
    const polygon = document.createElementNS(
      "http://www.w3.org/2000/svg",
      "polygon",
    );
    polygon.setAttribute(
      "points",
      points.map((p) => p.map((n) => n * 100).join(",")).join(" "),
    );
    el("overlay").append(polygon);
    points.forEach((p, i) => {
      const circle = document.createElementNS(
        "http://www.w3.org/2000/svg",
        "circle",
      );
      circle.setAttribute("cx", p[0] * 100);
      circle.setAttribute("cy", p[1] * 100);
      circle.setAttribute("r", "2");
      circle.dataset.corner = i;
      el("overlay").append(circle);
      p.forEach((n, j) => (sliders[i][j].value = n * 100));
    });
  }
  el("overlay").onpointerdown = (e) => {
    if (busy || e.target.dataset.corner == null) return;
    dragging = Number(e.target.dataset.corner);
    el("overlay").setPointerCapture(e.pointerId);
    e.preventDefault();
  };
  el("overlay").onpointermove = (e) => {
    if (dragging === null) return;
    const r = el("overlay").getBoundingClientRect();
    points[dragging] = [
      Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)),
      Math.max(0, Math.min(1, (e.clientY - r.top) / r.height)),
    ];
    draw();
    invalidate();
  };
  el("overlay").onpointerup = el("overlay").onpointercancel = () =>
    (dragging = null);
  function select(input) {
    if (busy) return;
    file = input.files[0];
    imageId = null;
    invalidate();
    if (url) URL.revokeObjectURL(url);
    url = file ? URL.createObjectURL(file) : null;
    el("image").src = url || "";
    points = [
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 1],
    ];
    draw();
    message.textContent = "";
  }
  el("file").onchange = () => select(el("file"));
  el("camera").onchange = () => select(el("camera"));
  el("rotate").onchange = invalidate;
  el("crop").oninput = () => {
    el("crop-value").value = el("crop").value + "%";
    invalidate();
  };
  function settings() {
    const inset = Number(el("crop").value) / 100;
    return {
      corners: points.map((p) => [...p]),
      rotate: Number(el("rotate").value),
      crop: { x: inset, y: inset, width: 1 - inset * 2, height: 1 - inset * 2 },
    };
  }
  async function run(preview) {
    if (!file || busy) return;
    busy = true;
    el("preview").disabled = el("save").disabled = true;
    body.querySelectorAll("input,select").forEach((n) => (n.disabled = true));
    try {
      if (!imageId) {
        const form = new FormData();
        form.append("photo", file);
        const response = await fetch("/api/images/upload", {
            method: "POST",
            credentials: "include",
            body: form,
          }),
          data = await response.json();
        if (!response.ok) throw new Error(data.message || "Upload failed");
        imageId = data.imageId;
        message.textContent =
          "Original capture saved. Preparing a separate copy…";
      }
      const response = await fetch(`/api/images/${imageId}/prepare-scan`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...settings(), preview }),
      });
      if (!response.ok) throw new Error((await response.json()).message);
      if (preview) {
        if (resultUrl) URL.revokeObjectURL(resultUrl);
        resultUrl = URL.createObjectURL(await response.blob());
        el("result").src = resultUrl;
        el("result").hidden = false;
        el("save").disabled = false;
        message.textContent =
          "Review perspective, rotation, and crop before saving.";
      } else {
        message.textContent = (await response.json()).message;
        await window.refreshRestorationImages();
      }
    } catch (error) {
      message.textContent = error.message;
    } finally {
      busy = false;
      el("preview").disabled = false;
      body
        .querySelectorAll("input,select")
        .forEach((n) => (n.disabled = false));
    }
  }
  el("preview").onclick = () => run(true);
  el("save").onclick = () => run(false);
  button.onclick = () => modal.showModal();
  draw();
})();
