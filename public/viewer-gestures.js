(() => {
  'use strict';
  window.attachViewerGestures = (surface, { zoom, pan, reset }) => {
    const pointers = new Map();
    const geometry = () => {
      const points = [...pointers.values()];
      if (points.length < 2) return null;
      return { x:(points[0].x + points[1].x) / 2, y:(points[0].y + points[1].y) / 2, distance:Math.hypot(points[0].x - points[1].x, points[0].y - points[1].y) };
    };
    surface.style.touchAction = 'none';
    surface.addEventListener('wheel', event => {
      event.preventDefault();
      const delta = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? surface.clientHeight : 1);
      zoom(Math.exp(-Math.max(-120, Math.min(120, delta)) * .003), event.clientX, event.clientY);
    }, { passive:false });
    surface.addEventListener('pointerdown', event => {
      if (event.button !== 0 || event.target.closest('button,a,select')) return;
      pointers.set(event.pointerId, { x:event.clientX, y:event.clientY });
      surface.setPointerCapture(event.pointerId); event.preventDefault();
      surface.classList.add('viewer-panning');
    });
    surface.addEventListener('pointermove', event => {
      const previous = pointers.get(event.pointerId);
      if (!previous) return;
      const before = geometry();
      pointers.set(event.pointerId, { x:event.clientX, y:event.clientY });
      const after = geometry();
      if (before && after) {
        if (before.distance > 0 && after.distance > 0) zoom(after.distance / before.distance, before.x, before.y);
        pan(after.x - before.x, after.y - before.y);
      } else pan(event.clientX - previous.x, event.clientY - previous.y);
    });
    const clear = event => {
      pointers.delete(event.pointerId);
      if (!pointers.size) surface.classList.remove('viewer-panning');
    };
    for (const name of ['pointerup', 'pointercancel', 'lostpointercapture']) surface.addEventListener(name, clear);
    surface.addEventListener('dblclick', event => { if (!event.target.closest('button,a')) { event.preventDefault(); reset?.(); } });
    return () => { pointers.clear(); surface.classList.remove('viewer-panning'); };
  };
})();
