// Cache decoded photos so revisiting a slide does not downgrade it to a thumbnail.
const slideshowDecodedImages = new Map();
// Use an existing preview only when it belongs to the displayed version.
function photoThumbnailPath(photo, filePath) {
  const icon = String(photo.icon_path || '');
  if (filePath === photo.original_path && icon.startsWith('/uploads/icons/')) return icon;
  if (filePath === photo.current_path && icon.startsWith('/uploads/thumb-')) return icon;
  return '';
}
function prepareSlideshowImage(path) {
  if (slideshowDecodedImages.has(path)) return slideshowDecodedImages.get(path);
  const ready = new Promise((resolve, reject) => {
    const resource = new Image(); resource.decoding = 'async';
    resource.onload = async () => {
      try { if (resource.decode) await resource.decode(); resolve(resource); }
      catch (error) { reject(error); }
    };
    resource.onerror = () => reject(new Error('Unable to load slide'));
    resource.src = path;
  });
  slideshowDecodedImages.set(path, ready);
  ready.catch(() => { if (slideshowDecodedImages.get(path) === ready) slideshowDecodedImages.delete(path); });
  while (slideshowDecodedImages.size > 8) slideshowDecodedImages.delete(slideshowDecodedImages.keys().next().value);
  return ready;
}
function loadSlideshowImage(image, slide, fullQuality = false, options = {}) {
  const original = String(slide.path || slide.src || '');
  const thumbnail = String(slide.thumbnail_path || (/^\/uploads\/[^/]+$/.test(original)
    ? original.replace('/uploads/', '/uploads/thumb-') : original));
  const target = `${fullQuality}:${original}:${thumbnail}`;
  if (image.slideshowTarget === target) return Promise.resolve(false);
  image.slideshowTarget = target;
  const request = {};
  image.slideshowRequest = request;
  image.decoding = 'async';
  if (!fullQuality) {
    image.dataset.preview = String(thumbnail !== original);
    image.onerror = () => {
      if (image.slideshowRequest !== request) return;
      const fallback = /^\/uploads\/[^/]+$/.test(original) ? original.replace('/uploads/', '/uploads/thumb-') : '';
      image.onerror = null;
      if (fallback && fallback !== thumbnail) image.src = fallback;
    };
    image.src = thumbnail;
    return Promise.resolve(true);
  }
  const show = (path, resource, preview) => {
    if (image.slideshowRequest !== request) return false;
    image.onerror = null;
    image.dataset.preview = String(preview);
    image.dataset.intrinsicWidth = String(resource.naturalWidth || 0);
    image.dataset.intrinsicHeight = String(resource.naturalHeight || 0);
    image.slideshowDisplayedOriginal = preview ? null : original;
    image.src = path;
    return true;
  };
  // Keep the previous photo on screen until the next full image is decoded.
  if (options.previewFirst !== false && !image.slideshowDisplayedOriginal && !(image.complete && image.naturalWidth) && thumbnail !== original && !slideshowDecodedImages.has(original)) {
    image.dataset.preview = 'true'; image.onerror = null; image.src = thumbnail;
  }
  return prepareSlideshowImage(original).then(resource => show(original, resource, false)).catch(async () => {
    if (image.slideshowRequest !== request) return false;
    if (thumbnail !== original) {
      try { return show(thumbnail, await prepareSlideshowImage(thumbnail), true); } catch (_) { }
    }
    image.slideshowTarget = null;
    return false;
  });
}
