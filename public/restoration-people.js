(function () {
  "use strict";
  // LAN sites served over HTTP lack randomUUID, but support getRandomValues.
  function personId() {
    if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
    const bytes = crypto.getRandomValues(new Uint8Array(16));
    bytes[6] = (bytes[6] & 15) | 64;
    bytes[8] = (bytes[8] & 63) | 128;
    const hex = [...bytes].map(value => value.toString(16).padStart(2, '0')).join('');
    return `${hex.slice(0,8)}-${hex.slice(8,12)}-${hex.slice(12,16)}-${hex.slice(16,20)}-${hex.slice(20)}`;
  }
  const tools=[],toolbars=[];
  const paths={selectPerson:'M3 8V3h5M16 3h5v5M21 16v5h-5M8 21H3v-5M12 6a3 3 0 1 0 0 6 3 3 0 0 0 0-6ZM7 18v-1a5 5 0 0 1 10 0v1',instructions:'M5 3h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2h-8l-6 4v-4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2ZM7 8h10M7 12h7',pointer:'M5 3l14 10-7 1-4 7Z',brush:'M14 4l6 6M13 5l5-3 4 4-3 5-9 9-5-5ZM4 16c-3 0-1 5-3 6 4 0 7-1 7-4',eraser:'M15 3l7 7-10 11H7l-6-6ZM6 10l8 8M12 21h10',undo:'M9 5L3 11l6 6M3 11h11a6 6 0 0 1 6 6',redo:'M15 5l6 6-6 6M21 11H10a6 6 0 0 0-6 6',trash:'M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7M14 10v7',fit:'M3 9V3h6M15 3h6v6M21 15v6h-6M9 21H3v-6',person:'M12 13a5 5 0 1 0 0-10 5 5 0 0 0 0 10ZM3 22v-2a6 6 0 0 1 6-6h6a6 6 0 0 1 6 6v2',addPerson:'M9 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM2 21v-2a5 5 0 0 1 5-5h4M18 12v8M14 16h8',rectangle:'M3 3h18v18H3ZM3 8h1M3 16h1M20 8h1M20 16h1',move:'M12 2v20M2 12h20M9 5l3-3 3 3M9 19l3 3 3-3M5 9l-3 3 3 3M19 9l3 3-3 3',spark:'M12 2l2 7 8 3-8 3-2 7-2-7-8-3 8-3ZM20 2v4M18 4h4',check:'M4 12l5 5L20 6',close:'M5 5l14 14M5 19L19 5',zoomIn:'M10 4a6 6 0 1 0 0 12 6 6 0 0 0 0-12ZM15 15l7 7M10 7v6M7 10h6',zoomOut:'M10 4a6 6 0 1 0 0 12 6 6 0 0 0 0-12ZM15 15l7 7M7 10h6'};
  function decorate(button,icon,en,vi,shortcut='') {
    button.classList.add('rm-icon-tool');button.removeAttribute('data-i18n-ui');
    const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('aria-hidden','true');svg.setAttribute('focusable','false');
    const shape=document.createElementNS(svg.namespaceURI,'path');shape.setAttribute('d',paths[icon]);svg.append(shape);button.replaceChildren(svg);
    const item={button,en,vi,shortcut};tools.push(item);translate(item);return button;
  }
  function translate(item){const label=document.documentElement.lang==='vi'?item.vi:item.en;item.button.setAttribute('aria-label',label);item.button.title=label+(item.shortcut?` (${item.shortcut})`:'');item.button.dataset.tooltip=item.button.title;}
  function toolbar(container,label){
    container.setAttribute('role','toolbar');container.setAttribute('aria-label',label);
    toolbars.push({container,label});
    const buttons=()=>[...container.querySelectorAll('button')].filter(button=>!button.disabled&&!button.hidden);
    const sync=()=>{const all=buttons(),current=all.find(button=>button===document.activeElement)||all.find(button=>button.tabIndex===0)||all[0];container.querySelectorAll('button').forEach(button=>button.tabIndex=button===current?0:-1);};
    container.addEventListener('keydown',event=>{if(!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Home','End'].includes(event.key))return;const all=buttons();if(!all.length)return;event.preventDefault();event.stopPropagation();const index=all.indexOf(document.activeElement);const next=event.key==='Home'?0:event.key==='End'?all.length-1:(index+(['ArrowLeft','ArrowUp'].includes(event.key)?-1:1)+all.length)%all.length;all[next].focus();sync();});
    container.addEventListener('focusin',sync);new MutationObserver(sync).observe(container,{subtree:true,childList:true,attributes:true,attributeFilter:['disabled','hidden']});sync();
  }
  new MutationObserver(()=>{tools.forEach(translate);toolbars.forEach(({container,label})=>container.setAttribute('aria-label',document.documentElement.lang==='vi'?({'Photo editing tools':'Công cụ chỉnh ảnh','Person selection tools':'Công cụ chọn người'}[label]||label):label));}).observe(document.documentElement,{attributes:true,attributeFilter:['lang']});
  window.RestorationToolbar={decorate,toolbar};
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
      '<summary>Person-specific instructions</summary><p class="rm-help">Select people already in the photo by drawing a rectangle around each one. This creates instruction regions; it does not add people to the image. Details are facts you provide, not inferred traits. Generative results can change identity; review each face.</p><input id="restorePeople" type="hidden" value="[]"><select class="rm-select rp-select" aria-label="Selected person"></select><div class="rm-repair-tools"><button type="button" class="btn rp-add">Select another person</button><button type="button" class="btn rp-mark" aria-pressed="false">Adjust rectangle</button><button type="button" class="btn rp-remove">Remove person selection</button></div><div class="rp-fields"></div>';
    settings.appendChild(section);
    const references = document.createElement("details");
    references.hidden = true;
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
    const guidance=document.createElement('p');guidance.className='rm-help rp-drag-guidance';guidance.id='restorePersonDragGuidance';guidance.setAttribute('role','status');section.querySelector('.rm-repair-tools').after(guidance);
    const redraw=document.createElement('button');redraw.type='button';redraw.className='btn rp-draw';redraw.textContent='Draw rectangle';section.querySelector('.rm-repair-tools').append(redraw);
    guidance.setAttribute('aria-live','polite');
    canvas.setAttribute('aria-describedby',guidance.id);
    canvas.tabIndex=0;canvas.setAttribute('role','group');canvas.setAttribute('aria-label','Person rectangle. Arrow keys move, Shift and arrows resize, Escape finishes.');
    let drawNew=false;
    let persons = [],
      selected = 0,
      editing = false,
      drag = null;
    const input = section.querySelector("input"),
      select = section.querySelector("select"),
      fields = section.querySelector(".rp-fields"),
      mark = section.querySelector(".rp-mark");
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
      if (key !== 'age') field.dataset.promptContext = 'facts';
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
    function selectionLabel(index) {
      return `${document.documentElement.lang==='vi'?'Vùng chọn':'Selection'} ${index+1}`;
    }
    function updateSelectionLabels() {
      select.replaceChildren(...persons.map((person,i)=>new Option(selectionLabel(i),String(i))));
      if(!persons.length)select.add(new Option(document.documentElement.lang==='vi'?'Chưa chọn người':'No people selected',''));
      select.value = String(selected);
    }
    function render() {
      updateSelectionLabels();
      fields.hidden = !persons.length;
      mark.disabled = !persons.length;
      select.disabled = !persons.length;
      redraw.disabled = !image.naturalWidth;
      section.querySelector('.rp-add').disabled=persons.length>=8||!image.naturalWidth;
      section.querySelector(".rp-remove").disabled = !persons.length;
      for (const field of section.querySelectorAll("[data-field]"))
        field.value = persons[selected]?.[field.dataset.field] || "";
      draw();
    }
    function draw() {
      canvas.hidden = !editing;
      surface.dataset.personSelecting=String(editing);
      canvas.width = Math.max(1, image.naturalWidth);
      canvas.height = Math.max(1, image.naturalHeight);
      const ctx = canvas.getContext("2d"),
        scale = canvas.width / Math.max(1, surface.getBoundingClientRect().width);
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
        let label=select.options[i]?.textContent||selectionLabel(i);
        const labelWidth=Math.min(190*scale,canvas.width-x);
        while(label.length>1&&ctx.measureText(label).width>labelWidth-10*scale)label=label.slice(0,-2)+'…';
        ctx.fillRect(x, y, labelWidth, 22 * scale);
        ctx.fillStyle = "#fff";
        ctx.fillText(label, x + 5 * scale, y + 16 * scale);
        if(i===selected){ctx.fillStyle='#fff';ctx.fillRect(x+w-4*scale,y+h-4*scale,8*scale,8*scale);ctx.strokeStyle='#172033';ctx.lineWidth=scale;ctx.strokeRect(x+w-4*scale,y+h-4*scale,8*scale,8*scale);ctx.lineWidth=2*scale;}
      });
      canvas.hidden = !editing;
      guidance.textContent=editing?(drawNew?'Drag from one corner to the opposite corner on the original photo to draw a rectangle.':'Drag inside the rectangle to move it, or drag its bottom-right corner to resize.'):'';
      canvas.title=guidance.textContent;
      redraw.setAttribute('aria-pressed',String(editing&&drawNew));
    }
    function stop() {
      editing = false;
      drag = null; drawNew = false;
      surface.dataset.personSelecting='false';
      mark.setAttribute("aria-pressed", "false");
      redraw.setAttribute('aria-pressed','false');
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
        id: personId(),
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
      if(editing)canvas.focus({preventScroll:true});
    };
    function startDrawing() {
      if(isBusy()||!image.naturalWidth)return;
      editing=true;drawNew=true;stopPaint();
      mark.setAttribute('aria-pressed','true');draw();canvas.focus({preventScroll:true});
    }
    redraw.onclick=startDrawing;
    canvas.addEventListener('keydown',event=>{
      if(!editing||isBusy()||!persons[selected])return;
      if(event.key==='Escape'){event.preventDefault();event.stopPropagation();stop();mark.focus();return;}
      if(!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(event.key))return;
      event.preventDefault();event.stopPropagation();const r=persons[selected].rect,step=(event.ctrlKey||event.metaKey) ? .001 : .01;
      const dx=event.key==='ArrowLeft'?-step:event.key==='ArrowRight'?step:0,dy=event.key==='ArrowUp'?-step:event.key==='ArrowDown'?step:0;
      if(event.shiftKey){r.width=Math.max(.01,Math.min(1-r.x,r.width+dx));r.height=Math.max(.01,Math.min(1-r.y,r.height+dy));}
      else{r.x=Math.max(0,Math.min(1-r.width,r.x+dx));r.y=Math.max(0,Math.min(1-r.height,r.y+dy));}
      drawNew=false;save();render();
    });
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
      if (!editing || isBusy() || (event.pointerType === "mouse" && event.button !== 0)) return;
      if(!persons[selected])section.querySelector(".rp-add").click();
      if(!persons[selected])return;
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
          width: Math.min(1-r.x,Math.max(0.01, p.x - r.x)),
          height: Math.min(1-r.y,Math.max(0.01, p.y - r.y)),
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
          render();
        }
      });
    image.addEventListener("load", render);
    window.addEventListener("resize", draw);
    if(window.ResizeObserver)new ResizeObserver(draw).observe(surface);
    decorate(section.querySelector('.rp-add'),'selectPerson','Select another person','Chọn người khác','P');
    section.querySelector('.rp-add').setAttribute('aria-description','Draw a selection around another person already in the photo. This does not add a new person to the image.');
    decorate(mark,'move','Move or resize person rectangle','Di chuyển hoặc đổi kích thước khung người');
    decorate(redraw,'rectangle','Draw person rectangle','Vẽ khung người');
    decorate(section.querySelector('.rp-remove'),'trash','Remove person selection','Bỏ vùng chọn người');
    toolbar(section.querySelector('.rm-repair-tools'),'Person selection tools');
    load();
    return { load, stop, startDrawing, section };
  };
})();
