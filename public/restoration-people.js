(function () {
  "use strict";
  window.createRestorationPeople = function ({
    settings,
    surface,
    image,
    isBusy,
    stopPaint,
  }) {
    const section = document.createElement("details");
    section.className = "rm-section";
    section.innerHTML =
      '<summary>Person-specific instructions</summary><p class="rm-help">Draw a rectangle around each person. Details are facts you provide, not inferred traits. Generative results can change identity; review each face.</p><input id="restorePeople" type="hidden" value="[]"><select class="rm-select rp-select" aria-label="Selected person"></select><div class="rm-repair-tools"><button type="button" class="btn rp-add">Add person</button><button type="button" class="btn rp-mark" aria-pressed="false">Adjust rectangle</button><button type="button" class="btn rp-remove">Remove person</button></div><div class="rp-fields"></div>';
    settings.appendChild(section);
    const references = document.createElement("details");
    references.innerHTML =
      '<summary>Reference photos — unavailable</summary><p class="rm-help">Source-only Klein and Qwen remain available. Additional reference conditioning and private deletion on the model server have not been verified. Reference uploads are disabled; no reference photo will be sent or stored.</p>';
    section.appendChild(references);
    const canvas = document.createElement("canvas");
    canvas.className = "rm-people-canvas";
    canvas.hidden = true;
    surface.appendChild(canvas);
    // A photo's native HTML drag creates a thumbnail ghost instead of a region.
    image.draggable=false;
    surface.addEventListener('dragstart',event=>event.preventDefault());
    const guidance=document.createElement('p');guidance.className='rm-help';guidance.setAttribute('role','status');section.querySelector('.rm-repair-tools').after(guidance);
    const redraw=document.createElement('button');redraw.type='button';redraw.className='btn';redraw.textContent='Draw rectangle';section.querySelector('.rm-repair-tools').append(redraw);
    let drawNew=false;
    let persons = [],
      selected = 0,
      editing = false,
      drag = null;
    const input = section.querySelector("input"),
      select = section.querySelector("select"),
      fields = section.querySelector(".rp-fields"),
      mark = section.querySelector(".rp-mark");
    const coordinates = document.createElement("details");
    coordinates.innerHTML = "<summary>Rectangle coordinates (%)</summary>";
    fields.before(coordinates);
    const coordinateInputs = {};
    for (const [key, label] of Object.entries({
      x: "Left",
      y: "Top",
      width: "Width",
      height: "Height",
    })) {
      const wrap = document.createElement("label");
      wrap.textContent = label;
      const field = document.createElement("input");
      Object.assign(field, { type: "number", min: "0", max: "100", step: "1" });
      field.setAttribute("aria-label", "Person rectangle " + label);
      field.onchange = () => {
        if (isBusy() || !persons[selected]) return;
        const rect = persons[selected].rect,
          value = Math.max(
            key === "width" || key === "height" ? 0.01 : 0,
            Math.min(1, Number(field.value) / 100),
          );
        if (!Number.isFinite(value)) return;
        if (key === "x" || key === "y")
          rect[key] = Math.min(
            value,
            1 - rect[key === "x" ? "width" : "height"],
          );
        else rect[key] = Math.min(value, 1 - rect[key === "width" ? "x" : "y"]);
        save();
        render();
      };
      coordinateInputs[key] = field;
      wrap.append(field);
      coordinates.append(wrap);
    }
    for (const [key, label] of Object.entries({
      age: "Approximate age",
      hair: "Hair",
      mouth: "Mouth / teeth",
      clothing: "Clothing",
      marks: "Distinctive marks",
      notes: "Other facts or notes",
    })) {
      const wrap = document.createElement("label");
      wrap.className = "rp-field";
      wrap.textContent = label;
      const field = document.createElement(
        key === "notes" ? "textarea" : "input",
      );
      field.dataset.field = key;
      field.maxLength = key === "notes" ? 500 : 200;
      if (key !== "notes") field.type = "text";
      field.addEventListener("input", () => {
        if (persons[selected]) {
          persons[selected][key] = field.value;
          save();
        }
      });
      wrap.appendChild(field);
      fields.appendChild(wrap);
    }
    function save() {
      input.value = JSON.stringify(persons);
      input.dispatchEvent(new Event("input", { bubbles: true }));
      draw();
    }
    function render() {
      select.replaceChildren(
        ...persons.map((person, i) => new Option(`Person ${i + 1}`, String(i))),
      );
      select.value = String(selected);
      fields.hidden = coordinates.hidden = !persons.length;
      for (const [key, field] of Object.entries(coordinateInputs))
        field.value = Math.round((persons[selected]?.rect[key] || 0) * 100);
      mark.disabled = !persons.length;
      section.querySelector(".rp-remove").disabled = !persons.length;
      for (const field of fields.querySelectorAll("[data-field]"))
        field.value = persons[selected]?.[field.dataset.field] || "";
      draw();
    }
    function draw() {
      canvas.hidden = !editing;
      surface.dataset.personSelecting=String(editing);
      canvas.width = Math.max(1, image.naturalWidth);
      canvas.height = Math.max(1, image.naturalHeight);
      const ctx = canvas.getContext("2d"),
        scale = canvas.width / Math.max(1, canvas.clientWidth);
      ctx.lineWidth = 2 * scale;
      ctx.font = `${14 * scale}px sans-serif`;
      persons.forEach((person, i) => {
        const r = person.rect,
          x = r.x * canvas.width,
          y = r.y * canvas.height,
          w = r.width * canvas.width,
          h = r.height * canvas.height;
        ctx.strokeStyle = i === selected ? "#facc15" : "#67e8f9";
        ctx.fillStyle = "rgba(0,0,0,.6)";
        ctx.strokeRect(x, y, w, h);
        ctx.fillRect(x, y, 90 * scale, 22 * scale);
        ctx.fillStyle = "#fff";
        ctx.fillText(`Person ${i + 1}`, x + 5 * scale, y + 16 * scale);
      });
      canvas.hidden = !editing;
      guidance.textContent=editing?(drawNew?'Drag from one corner to the opposite corner on the original photo to draw a rectangle.':'Drag inside the rectangle to move it, or drag its bottom-right corner to resize.'):'';
    }
    function stop() {
      editing = false;
      surface.dataset.personSelecting='false';
      mark.setAttribute("aria-pressed", "false");
      canvas.hidden = true;
    }
    function load() {
      try {
        persons = JSON.parse(input.value || "[]");
      } catch (_) {
        persons = [];
      }
      selected = 0;
      stop();
      render();
    }
    section.querySelector(".rp-add").onclick = () => {
      if (isBusy() || persons.length >= 8) return;
      persons.push({
        id: crypto.randomUUID(),
        rect: { x: 0.25, y: 0.15, width: 0.5, height: 0.7 },
        age: "",
        hair: "",
        mouth: "",
        clothing: "",
        marks: "",
        notes: "",
      });
      selected = persons.length - 1;
      save();
      render();
      editing = false;
      mark.click();
      drawNew=true;draw();
    };
    section.querySelector(".rp-remove").onclick = () => {
      if (isBusy()) return;
      persons.splice(selected, 1);
      selected = Math.max(0, selected - 1);
      save();
      render();
    };
    mark.onclick = () => {
      if (isBusy() || !persons.length) return;
      editing = !editing;
      drawNew=false;
      if (editing) stopPaint();
      mark.setAttribute("aria-pressed", String(editing));
      draw();
    };
    redraw.onclick=()=>{if(isBusy()||!persons.length)return;editing=true;drawNew=true;stopPaint();mark.setAttribute('aria-pressed','true');draw();};
    canvas.addEventListener('click',event=>{event.preventDefault();event.stopPropagation();});
    select.onchange = () => {
      selected = Number(select.value);
      render();
    };
    const point = (event) =>
      window.RestorationGeometry.normalizedPoint(
        event.clientX,
        event.clientY,
        canvas.getBoundingClientRect(),
      );
    canvas.addEventListener("pointerdown", (event) => {
      if (isBusy() || !persons[selected]) return;
      event.stopPropagation();
      event.preventDefault();
      canvas.setPointerCapture(event.pointerId);
      const p = point(event),
        r = persons[selected].rect,
        tolerance = 18 / Math.max(1, canvas.getBoundingClientRect().width);
      const corner =
        Math.abs(p.x - r.x - r.width) < tolerance &&
        Math.abs(p.y - r.y - r.height) < tolerance;
      drag = {
        p,
        rect: { ...r },
        mode: drawNew?'draw':corner
          ? "resize"
          : p.x >= r.x &&
              p.x <= r.x + r.width &&
              p.y >= r.y &&
              p.y <= r.y + r.height
            ? "move"
            : "draw",
      };
    });
    canvas.addEventListener("pointermove", (event) => {
      if (!drag) return;
      event.stopPropagation();
      const p = point(event),
        r = drag.rect;
      let next;
      if (drag.mode === "move")
        next = {
          ...r,
          x: Math.max(0, Math.min(1 - r.width, r.x + p.x - drag.p.x)),
          y: Math.max(0, Math.min(1 - r.height, r.y + p.y - drag.p.y)),
        };
      else if (drag.mode === "resize")
        next = {
          ...r,
          width: Math.max(0.01, p.x - r.x),
          height: Math.max(0.01, p.y - r.y),
        };
      else next = window.RestorationGeometry.rectangle(drag.p, p);
      if (next.width >= 0.01 && next.height >= 0.01) {
        persons[selected].rect = next;
        draw();
      }
    });
    for (const event of ["pointerup", "pointercancel", "lostpointercapture"])
      canvas.addEventListener(event, (e) => {
        e.stopPropagation();
        if (drag) {
          drag = null;
          drawNew=false;
          save();
        }
      });
    image.addEventListener("load", draw);
    window.addEventListener("resize", draw);
    load();
    return { load, stop, section };
  };
})();
