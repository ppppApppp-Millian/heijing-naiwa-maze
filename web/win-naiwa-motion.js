/* Plays the original 奶娃笑声.mp4 motion on the repaired 奶娃照片 cutout.
 * The hidden WebM supplies both the original laugh audio and the currentTime
 * clock. Each video frame selects a matching affine motion transform sampled
 * from that frame's silhouette, and the clean photo texture is redrawn on a
 * transparent 380x480 canvas. */
(function () {
  'use strict';

  const DATA = window.NaiwaLaughMotionData;
  if (!DATA || !Array.isArray(DATA.frames) || !DATA.frames.length) return;

  function makeEntry(canvasId, modalId, videoId, photoId) {
    const canvas = document.getElementById(canvasId);
    const modal = document.getElementById(modalId);
    const video = document.getElementById(videoId);
    const photo = document.getElementById(photoId);
    if (!canvas || !modal || !photo) return null;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    canvas.width = DATA.width;
    canvas.height = DATA.height;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    return {
      canvasId: canvasId, modal: modal, video: video, photo: photo, canvas: canvas, ctx: ctx,
      visible: false, startedAt: 0, clockLocked: false, framesDrawn: 0, lastFrame: -1,
      sourceReady: false, sourceRequested: false, lastTransform: DATA.frames[0]
    };
  }

  const entries = [
    makeEntry('win-naiwa-motion', 'win-modal', 'laugh-video', 'win-naiwa-photo'),
    makeEntry('coop-win-naiwa-motion', 'coop-win-modal', 'coop-laugh-video', 'coop-win-naiwa-photo')
  ].filter(Boolean);
  if (!entries.length) return;

  function requestSource(entry) {
    const img = entry.photo;
    if (entry.sourceReady || img.complete && img.naturalWidth > 0) {
      entry.sourceReady = img.complete && img.naturalWidth > 0;
      if (entry.sourceReady) return;
    }
    if (entry.sourceRequested) return;
    entry.sourceRequested = true;
    try { img.loading = 'eager'; } catch (err) {}
    const loaded = function () {
      entry.sourceRequested = false;
      entry.sourceReady = !!(img.complete && img.naturalWidth > 0);
    };
    img.addEventListener('load', loaded, { once: true });
    img.addEventListener('error', function () { entry.sourceRequested = false; }, { once: true });
    if (typeof img.decode === 'function') {
      img.decode().then(function () { entry.sourceReady = true; }).catch(function () {
        if (img.complete && img.naturalWidth > 0) entry.sourceReady = true;
      });
    }
  }

  function drawFrame(entry, timeSeconds) {
    if (!entry.sourceReady) return;
    let t = Number(timeSeconds);
    if (!Number.isFinite(t) || t < 0) t = 0;
    const wrapped = ((t % DATA.duration) + DATA.duration) % DATA.duration;
    const index = Math.min(DATA.frameCount - 1, Math.max(0, Math.floor(wrapped * DATA.fps)));
    const m = DATA.frames[index];
    const ctx = entry.ctx;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, DATA.width, DATA.height);
    // canvas matrix: x' = a*x + c*y + e, y' = b*x + d*y + f
    ctx.setTransform(m[0], m[1], m[2], m[3], m[4], m[5]);
    ctx.drawImage(entry.photo, 0, 0);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    entry.lastFrame = index;
    entry.lastTransform = m;
    entry.framesDrawn += 1;
  }

  function tick(now) {
    window.requestAnimationFrame(tick);
    for (let i = 0; i < entries.length; i++) {
      const entry = entries[i];
      const open = !entry.modal.hidden;
      if (!open) {
        if (entry.visible) { entry.visible = false; entry.clockLocked = false; }
        continue;
      }
      if (!entry.visible) {
        entry.visible = true;
        entry.startedAt = now;
        entry.clockLocked = false;
        entry.framesDrawn = 0;
        entry.lastFrame = -1;
        requestSource(entry);
      }
      if (!entry.sourceReady) {
        if (entry.photo.complete && entry.photo.naturalWidth > 0) entry.sourceReady = true;
        continue;
      }
      let t;
      if (entry.video) {
        const vt = Number(entry.video.currentTime);
        if (entry.clockLocked || (Number.isFinite(vt) && vt > 0.035)) { entry.clockLocked = true; t = vt; }
        else t = (now - entry.startedAt) / 1000;
      } else {
        t = (now - entry.startedAt) / 1000;
      }
      drawFrame(entry, t);
    }
  }

  window.HeijingNaiwaMotion = {
    getState: function () {
      return {
        fps: DATA.fps, duration: DATA.duration, frameCount: DATA.frameCount, width: DATA.width, height: DATA.height,
        entries: entries.map(function (e) {
          return {
            canvasId: e.canvasId, open: !e.modal.hidden, sourceReady: e.sourceReady, naturalWidth: e.photo.naturalWidth, naturalHeight: e.photo.naturalHeight,
            framesDrawn: e.framesDrawn, lastFrame: e.lastFrame, videoTime: e.video ? Number(e.video.currentTime.toFixed(3)) : 0, clockLocked: e.clockLocked,
            lastTransform: e.lastTransform.slice()
          };
        })
      };
    }
  };

  window.requestAnimationFrame(tick);
})();