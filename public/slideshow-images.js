// Small previews use existing thumbnails; playback upgrades them to full quality.
function loadSlideshowImage(image, slide, fullQuality = false) {
  const original = String(slide.path || slide.src || '');
  const thumbnail = String(slide.thumbnail_path || (/^\/uploads\/[^/]+$/.test(original)
    ? original.replace('/uploads/', '/uploads/thumb-') : original));
  const request = {};
  image.slideshowRequest = request;
  image.decoding = 'async';
  image.dataset.preview = String(thumbnail !== original);
  image.onerror = () => {
    if (image.slideshowRequest !== request) return;
    image.onerror = null;
    image.dataset.preview = 'false';
    image.src = original;
  };
  image.src = thumbnail;
  if (fullQuality && thumbnail !== original) {
    const full = new Image();
    full.decoding = 'async';
    full.onload = () => {
      if (image.slideshowRequest !== request) return;
      image.onerror = null;
      image.dataset.preview = 'false';
      image.src = original;
    };
    full.src = original;
  }
}
