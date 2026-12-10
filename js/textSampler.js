/**
 * Offscreen text-to-dots sampler for [SISTER_NAME], "HAPPY BIRTHDAY", and optional [AGE].
 * Handles portrait mobile (stacked beneath portrait), desktop, and short landscape (beside portrait).
 */
(function (global) {
  'use strict';

  const DroneShow = (global.DroneShow = global.DroneShow || {});

  function sampleTextBlock(lines, box, targetCount, colorPref) {
    if (!lines || lines.length === 0 || box.w < 20 || box.h < 12) return [];

    const scale = 2;
    const cw = Math.max(40, Math.round(box.w * scale));
    const ch = Math.max(24, Math.round(box.h * scale));
    const off = document.createElement('canvas');
    off.width = cw;
    off.height = ch;
    const ctx = off.getContext('2d', { willReadFrequently: true });

    const lineCount = lines.length;
    const paddingX = cw * 0.04;
    const maxLineW = cw - paddingX * 2;
    let fontSize = Math.floor((ch / lineCount) * 0.78);

    // Shrink fontSize until every line fits inside maxLineW
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const fontFamily = '"Segoe Script", "Snell Roundhand", "Apple Chancery", "Lucida Handwriting", "Brush Script MT", cursive';

    for (let iter = 0; iter < 16; iter++) {
      ctx.font = `600 ${fontSize}px ${fontFamily}`;
      let widest = 0;
      for (let i = 0; i < lineCount; i++) {
        const w = ctx.measureText(lines[i]).width;
        if (w > widest) widest = w;
      }
      if (widest <= maxLineW || fontSize <= 14) break;
      fontSize = Math.floor(fontSize * Math.min(0.9, maxLineW / widest));
    }

    ctx.clearRect(0, 0, cw, ch);
    ctx.fillStyle = '#ffffff';
    ctx.font = `600 ${fontSize}px ${fontFamily}`;

    const lineHeight = fontSize * 1.18;
    const totalTextH = lineHeight * lineCount;
    const startY = ch * 0.5 - totalTextH * 0.5 + lineHeight * 0.5;

    for (let i = 0; i < lineCount; i++) {
      ctx.fillText(lines[i], cw * 0.5, startY + i * lineHeight);
    }

    const imgData = ctx.getImageData(0, 0, cw, ch).data;

    // Collect filled pixels first on a 1px check or adaptive step binary search
    function extractAtStep(step) {
      const pts = [];
      for (let y = step * 0.5; y < ch; y += step) {
        const yi = Math.min(ch - 1, Math.round(y));
        const row = yi * cw;
        for (let x = step * 0.5; x < cw; x += step) {
          const xi = Math.min(cw - 1, Math.round(x));
          const a = imgData[(row + xi) * 4 + 3];
          if (a < 105) continue;
          const alphaNorm = a / 255;
          pts.push({
            x: box.x + (x / cw) * box.w,
            y: box.y + (y / ch) * box.h,
            intensity: 0.78 + 0.22 * alphaNorm,
            colorBucket: colorPref,
          });
        }
      }
      return pts;
    }

    let lo = 1.4;
    let hi = 10.0;
    let best = extractAtStep(3.0);
    for (let iter = 0; iter < 9; iter++) {
      const mid = (lo + hi) * 0.5;
      const cand = extractAtStep(mid);
      best = cand;
      if (Math.abs(cand.length - targetCount) <= Math.max(18, targetCount * 0.06)) break;
      if (cand.length > targetCount) lo = mid;
      else hi = mid;
    }

    return best;
  }

  /**
   * Compute layout boxes and sample [SISTER_NAME], "Happy Birthday", and optional [AGE].
   */
  function sampleBirthdayText(vw, vh, portraitRect, textBudget, config) {
    const isLandscapeCompact = vw > vh && vh < 560;
    const isMobile = vw < config.mobileBreakpoint;

    const rawName = (config.sisterName || 'Sister').trim();
    const cleanName = rawName.charAt(0).toUpperCase() + rawName.slice(1);
    const cleanAge = (config.age || '').toString().trim();
    const hasAge = cleanAge.length > 0;

    let nameBox;
    let greetingBox;
    let ageBox = null;
    let greetingLines;

    if (isLandscapeCompact) {
      // Short landscape phone: portrait on left, "Happy Birthday" above name in upper-right
      const rightX = Math.max(portraitRect.x + portraitRect.w + 18, vw * 0.45);
      const rightW = Math.max(150, vw - rightX - Math.max(76, vw * 0.11));
      greetingLines = ['Happy', 'Birthday'];
      greetingBox = {
        x: rightX,
        y: vh * 0.12,
        w: rightW,
        h: hasAge ? vh * 0.21 : vh * 0.25,
      };
      nameBox = {
        x: rightX,
        y: greetingBox.y + greetingBox.h + vh * 0.015,
        w: rightW,
        h: vh * 0.15,
      };
      if (hasAge) {
        ageBox = {
          x: rightX,
          y: nameBox.y + nameBox.h + vh * 0.015,
          w: rightW,
          h: vh * 0.11,
        };
      }
    } else {
      // Portrait mobile & desktop: "Happy Birthday" first beneath portrait, then name strictly ABOVE finale card
      const portraitBottom = portraitRect.y + portraitRect.h;
      const boxW = isMobile ? Math.min(vw * 0.92, 400) : Math.min(vw * 0.64, 620);
      const boxX = (vw - boxW) * 0.5;

      const availableBottom = vh * (isMobile ? 0.625 : 0.68);
      const availH = Math.max(76, availableBottom - portraitBottom - 2);

      const greetH = Math.min(availH * (hasAge ? 0.45 : 0.56), isMobile ? 64 : 74);
      const nameH = Math.min(availH * 0.42, isMobile ? 48 : 62);
      const gap = Math.min(6, availH * 0.04);

      greetingLines = isMobile ? ['Happy', 'Birthday'] : ['Happy Birthday'];
      greetingBox = {
        x: boxX,
        y: portraitBottom + gap,
        w: boxW,
        h: greetH,
      };

      nameBox = {
        x: boxX,
        y: greetingBox.y + greetingBox.h + gap * 0.4,
        w: boxW,
        h: nameH,
      };

      if (hasAge) {
        ageBox = {
          x: (vw - Math.min(boxW * 0.42, 140)) * 0.5,
          y: nameBox.y + nameBox.h + gap * 0.4,
          w: Math.min(boxW * 0.42, 140),
          h: Math.min(availH * 0.24, isMobile ? 34 : 38),
        };
      }
    }

    const nameBudget = Math.round(textBudget * (hasAge ? 0.34 : 0.40));
    const greetBudget = Math.round(textBudget * (hasAge ? 0.50 : 0.60));
    const ageBudget = hasAge ? Math.max(70, textBudget - nameBudget - greetBudget) : 0;

    const namePoints = sampleTextBlock([cleanName], nameBox, nameBudget, 2); // Gold-warm tint
    const greetingPoints = sampleTextBlock(greetingLines, greetingBox, greetBudget, 0); // Warm white
    const agePoints = hasAge ? sampleTextBlock([cleanAge], ageBox, ageBudget, 1) : []; // Peach/gold pulse

    return {
      namePoints,
      greetingPoints,
      agePoints,
      boxes: { nameBox, greetingBox, ageBox },
    };
  }

  DroneShow.TextSampler = {
    sampleBirthdayText,
  };
})(window);
