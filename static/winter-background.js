/* Pressboxd winter wallpaper: one repeated image, randomly sized and rotated. */
(() => {
  'use strict';

  const ID = 'pb-winter-background';
  const ASSET = '/static/winter-snowflake-v1.png';

  // Change these values to customize the seasonal wallpaper.
  const CELL_SIZE = 104; // Smaller = more snowflakes.
  const MIN_SIZE = 19;
  const MAX_SIZE = 71;
  const MIN_OPACITY = 0.10;
  const MAX_OPACITY = 0.25;
  const MAX_PIXELS = 8_000_000;

  if (!document.body || document.getElementById(ID)) return;

  // Keep the same random pattern throughout this browser tab's session.
  let seed = Math.floor(Math.random() * 0x100000000) >>> 0;
  try {
    const stored = sessionStorage.getItem('pb-winter-seed-v1');
    if (stored !== null && /^\d+$/.test(stored)) {
      seed = Number(stored) >>> 0;
    } else {
      sessionStorage.setItem('pb-winter-seed-v1', String(seed));
    }
  } catch (_) {
    // Storage can be blocked; a fresh random seed is a safe fallback.
  }

  // Independent deterministic randomness per cell, preserving the design
  // when the viewport changes size.
  function randomForCell(col, row) {
    let state = (seed ^ Math.imul(col + 1, 374761393) ^
      Math.imul(row + 1, 668265263)) >>> 0;
    return () => {
      state = (state + 0x6D2B79F5) >>> 0;
      let t = Math.imul(state ^ state >>> 15, state | 1);
      t ^= t + Math.imul(t ^ t >>> 7, t | 61);
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }

  const canvas = document.createElement('canvas');
  canvas.id = ID;
  canvas.setAttribute('aria-hidden', 'true');
  canvas.setAttribute('role', 'presentation');
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const snowflake = new Image();
  let frame = 0;
  let lastWidth = 0;
  let lastHeight = 0;
  let lastDpr = 0;

  function draw() {
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    if (!width || !height) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2,
      Math.sqrt(MAX_PIXELS / (width * height)));
    if (width === lastWidth && height === lastHeight && dpr === lastDpr) {
      return;
    }

    lastWidth = width;
    lastHeight = height;
    lastDpr = dpr;
    canvas.width = Math.max(1, Math.round(width * dpr));
    canvas.height = Math.max(1, Math.round(height * dpr));
    ctx.setTransform(canvas.width / width, 0, 0, canvas.height / height, 0, 0);
    ctx.clearRect(0, 0, width, height);
    ctx.imageSmoothingQuality = 'high';

    const columns = Math.ceil(width / CELL_SIZE);
    const rows = Math.ceil(height / CELL_SIZE);
    for (let row = 0; row < rows; row++) {
      for (let col = 0; col < columns; col++) {
        const random = randomForCell(col, row);
        // A little empty space and substantial jitter make a scattered
        // pattern rather than an obvious wallpaper grid.
        if (random() < 0.09) continue;
        const x = (col + 0.08 + random() * 0.84) * CELL_SIZE;
        const y = (row + 0.08 + random() * 0.84) * CELL_SIZE;
        if (x > width + MAX_SIZE / 2 || y > height + MAX_SIZE / 2) continue;

        const size = MIN_SIZE + Math.pow(random(), 1.35) * (MAX_SIZE - MIN_SIZE);
        const angle = random() * Math.PI * 2;
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(angle);
        ctx.globalAlpha = MIN_OPACITY + random() * (MAX_OPACITY - MIN_OPACITY);
        ctx.drawImage(snowflake, -size / 2, -size / 2, size, size);
        ctx.restore();
      }
    }
  }

  function scheduleDraw() {
    if (frame) return;
    frame = window.requestAnimationFrame(() => {
      frame = 0;
      draw();
    });
  }

  snowflake.onload = () => {
    if (document.getElementById(ID)) return;
    document.body.classList.add('pb-winter-background-active');
    document.body.appendChild(canvas);
    draw();
    window.addEventListener('resize', scheduleDraw, { passive: true });
    window.visualViewport?.addEventListener('resize', scheduleDraw, { passive: true });
  };
  snowflake.src = ASSET;
})();
