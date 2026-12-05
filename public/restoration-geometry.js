(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.RestorationGeometry = factory();
})(typeof globalThis === "object" ? globalThis : this, function () {
  "use strict";
  const clamp = (value) => Math.max(0, Math.min(1, value));
  function normalizedPoint(
    clientX,
    clientY,
    rect,
    { zoom = 1, panX = 0, panY = 0 } = {},
  ) {
    if (!(rect.width > 0 && rect.height > 0 && zoom > 0))
      throw new Error("Invalid image viewport");
    return {
      x: clamp((clientX - rect.left - panX) / (rect.width * zoom)),
      y: clamp((clientY - rect.top - panY) / (rect.height * zoom)),
    };
  }
  function rectangle(a, b) {
    return {
      x: Math.min(a.x, b.x),
      y: Math.min(a.y, b.y),
      width: Math.abs(a.x - b.x),
      height: Math.abs(a.y - b.y),
    };
  }
  return { normalizedPoint, rectangle, clamp };
});
