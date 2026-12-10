/**
 * Photo-to-dots sampler.
 * Cover-crops the photo onto an offscreen canvas, detects smooth background
 * regions from border patches + edge-bounded flood matte, computes luminance,
 * local contrast and Sobel edges, and samples on an adaptive hex/square grid.
 */
(function (global) {
  'use strict';

  const DroneShow = (global.DroneShow = global.DroneShow || {});

  function clamp(v, min, max) {
    return v < min ? min : v > max ? max : v;
  }

  /**
   * Load an HTMLImageElement from embedded data URI (if present & enabled)
   * or from the configured file path.
   */
  function loadPhotoImage(config) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      let triedFallback = false;

      const useDataUri =
        config.useEmbeddedPhotoData &&
        typeof global.__PHOTO_DATA_URI__ === 'string' &&
        global.__PHOTO_DATA_URI__.length > 32;

      img.onload = () => resolve({ img, source: img.src.startsWith('data:') ? 'embedded' : 'file' });
      img.onerror = () => {
        if (!triedFallback && useDataUri && config.photoPath) {
          triedFallback = true;
          img.src = config.photoPath;
          return;
        }
        const err = new Error(`Could not load photo: ${config.photoPath}`);
        err.code = 'PHOTO_LOAD_ERROR';
        reject(err);
      };

      img.src = useDataUri ? global.__PHOTO_DATA_URI__ : config.photoPath;
    });
  }

  /**
   * Compute portrait layout rectangle on screen, keeping aspect ratio and
   * leaving clean room above for reel captions and below for dot typography.
   */
  function computePortraitRect(vw, vh, imgW, imgH, config) {
    const isMobile = vw < config.mobileBreakpoint;
    const isLandscapeCompact = vw > vh && vh < 560;
    const imgAspect = imgW > 0 && imgH > 0 ? imgW / imgH : 0.75;
    // Clamp slightly so ultra-wide/ultra-tall photos stay well-proportioned
    const targetAspect = clamp(imgAspect, 0.62, 1.1);

    let boxW;
    let boxH;
    let centerX = vw * 0.5;
    let centerY;

    if (isLandscapeCompact) {
      boxH = vh * 0.66;
      boxW = boxH * targetAspect;
      if (boxW > vw * 0.38) {
        boxW = vw * 0.38;
        boxH = boxW / targetAspect;
      }
      centerX = vw * 0.25;
      centerY = vh * 0.52;
    } else {
      boxW = isMobile
        ? vw * config.portraitWidthRatioMobile
        : Math.min(vw * config.portraitWidthRatioDesktop, config.portraitMaxWidthPx);

      boxH = boxW / targetAspect;
      const maxH = vh * (isMobile ? config.portraitMaxHeightRatioMobile : config.portraitMaxHeightRatioDesktop);
      if (boxH > maxH) {
        boxH = maxH;
        boxW = boxH * targetAspect;
      }
      centerY = vh * (isMobile ? config.portraitCenterYMobile : config.portraitCenterYDesktop);
    }

    return {
      x: centerX - boxW * 0.5,
      y: centerY - boxH * 0.5,
      w: boxW,
      h: boxH,
      aspect: targetAspect,
    };
  }

  /**
   * Analyze photo pixels and generate normalized + screen-mapped dot targets.
   * Throws an Error with code = 'SECURITY_ERROR' when canvas is tainted (file://).
   */
  function samplePortrait(img, rect, targetCount, config) {
    const workW = 360;
    const workH = Math.max(160, Math.round(workW / rect.aspect));

    const off = document.createElement('canvas');
    off.width = workW;
    off.height = workH;
    const ctx = off.getContext('2d', { willReadFrequently: true });

    // Cover-crop source image into (workW, workH) biased toward cropFocusY
    const srcAspect = img.naturalWidth / img.naturalHeight;
    const dstAspect = workW / workH;
    let sx = 0;
    let sy = 0;
    let sw = img.naturalWidth;
    let sh = img.naturalHeight;

    if (srcAspect > dstAspect) {
      sw = img.naturalHeight * dstAspect;
      sx = (img.naturalWidth - sw) * 0.5;
    } else if (srcAspect < dstAspect) {
      sh = img.naturalWidth / dstAspect;
      sy = (img.naturalHeight - sh) * clamp(config.cropFocusY, 0, 1);
    }

    ctx.drawImage(img, sx, sy, sw, sh, 0, 0, workW, workH);

    let imageData;
    try {
      imageData = ctx.getImageData(0, 0, workW, workH);
    } catch (err) {
      if (err && (err.name === 'SecurityError' || /tainted|cross-origin/i.test(err.message))) {
        const secErr = new Error('Canvas tainted while reading photo pixels via file://');
        secErr.code = 'SECURITY_ERROR';
        throw secErr;
      }
      throw err;
    }

    const rgba = imageData.data;
    const totalPx = workW * workH;
    const lum = new Float32Array(totalPx);
    const rArr = new Float32Array(totalPx);
    const gArr = new Float32Array(totalPx);
    const bArr = new Float32Array(totalPx);

    for (let i = 0, p = 0; i < totalPx; i++, p += 4) {
      const r = rgba[p] / 255;
      const g = rgba[p + 1] / 255;
      const b = rgba[p + 2] / 255;
      rArr[i] = r;
      gArr[i] = g;
      bArr[i] = b;
      lum[i] = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    }

    // 1. Sobel gradient magnitude (normalized 0..1)
    const edge = new Float32Array(totalPx);
    for (let y = 1; y < workH - 1; y++) {
      const row = y * workW;
      for (let x = 1; x < workW - 1; x++) {
        const idx = row + x;
        const tl = lum[idx - workW - 1];
        const tc = lum[idx - workW];
        const tr = lum[idx - workW + 1];
        const ml = lum[idx - 1];
        const mr = lum[idx + 1];
        const bl = lum[idx + workW - 1];
        const bc = lum[idx + workW];
        const br = lum[idx + workW + 1];

        const gx = -tl + tr - 2 * ml + 2 * mr - bl + br;
        const gy = -tl - 2 * tc - tr + bl + 2 * bc + br;
        edge[idx] = clamp(Math.hypot(gx, gy) * 0.75, 0, 1);
      }
    }

    // 2. Local mean (5x5 separable box blur) for high-pass detail crispness
    const tmpMean = new Float32Array(totalPx);
    const localMean = new Float32Array(totalPx);
    for (let y = 0; y < workH; y++) {
      const row = y * workW;
      for (let x = 0; x < workW; x++) {
        let sum = 0;
        let cnt = 0;
        for (let dx = -2; dx <= 2; dx++) {
          const xx = x + dx;
          if (xx >= 0 && xx < workW) {
            sum += lum[row + xx];
            cnt++;
          }
        }
        tmpMean[row + x] = sum / cnt;
      }
    }
    for (let y = 0; y < workH; y++) {
      const row = y * workW;
      for (let x = 0; x < workW; x++) {
        let sum = 0;
        let cnt = 0;
        for (let dy = -2; dy <= 2; dy++) {
          const yy = y + dy;
          if (yy >= 0 && yy < workH) {
            sum += tmpMean[yy * workW + x];
            cnt++;
          }
        }
        localMean[row + x] = sum / cnt;
      }
    }

    // 3. Auto-detect background palette from smooth border patches
    const bgPatches = detectBorderBackgroundPatches(rArr, gArr, bArr, lum, edge, workW, workH);

    // 4. Edge-bounded BFS from border pixels matching detected wall/background
    const fgMask = buildSubjectMask(rArr, gArr, bArr, lum, edge, bgPatches, workW, workH, config);

    // 5. Compute per-pixel score (brightness/importance) combining luminance,
    //    contrast/gamma, Sobel edges, high-pass detail, hair rim and elliptical vignette.
    const intensity = new Float32Array(totalPx);
    const contrast = config.photoContrast;
    const gamma = config.photoGamma;
    const edgeBoost = config.edgeBoost;
    const hairRim = config.hairRimStrength;

    for (let y = 0; y < workH; y++) {
      const ny = y / (workH - 1);
      // Elliptical portrait vignette focused gently around face/upper shoulders
      const vy = (ny - 0.44) / 0.54;
      for (let x = 0; x < workW; x++) {
        const idx = y * workW + x;
        const fg = fgMask[idx];
        if (fg <= 0.04) {
          intensity[idx] = 0;
          continue;
        }

        const nx = x / (workW - 1);
        const vx = (nx - 0.5) / 0.48;
        const vr = Math.hypot(vx, vy);
        const vig = 1 - smoothstep(config.vignetteInner, config.vignetteOuter, vr);
        if (vig <= 0.02) {
          intensity[idx] = 0;
          continue;
        }

        const lRaw = lum[idx];
        const lContrast = clamp((lRaw - 0.5) * contrast + 0.5, 0, 1);
        const lAdj = Math.pow(lContrast, gamma);

        const detail = lum[idx] - localMean[idx];
        const e = edge[idx];

        // Keep dark hair silhouettes & curly wave highlights visible without blotchy halos
        const isDarkHairZone = lRaw < 0.22 && ny < 0.90;
        const hairLift = isDarkHairZone ? Math.max(0, Math.min(0.45, e * 0.45) + Math.max(0, detail) * 0.6) * hairRim : 0;

        // Subtle crispness along true facial feature edges (eyes, brows, lips, bindi) without white hotspots
        const detailBoost = Math.max(0, detail) * 0.14;
        const edgeTerm = Math.min(0.42, e) * edgeBoost;
        let score = lAdj * 0.92 + edgeTerm + detailBoost + hairLift;

        // Preserve smooth natural shading on midtone skin & neck
        if (lRaw > 0.16 && lRaw < 0.65) {
          score = Math.max(score, lAdj * 0.85 + edgeTerm * 0.5);
        }

        intensity[idx] = clamp(score * fg * vig, 0, 1);
      }
    }

    // 6. Adaptive hex/square grid sampling to match targetCount cleanly (no random jitter for crisp detail)
    const minScore = 0.06;
    const useHex = config.photoGridMode !== 'square';

    function sampleAtStep(step) {
      const pts = [];
      const dy = useHex ? step * 0.8660254 : step;
      let rowIdx = 0;
      for (let y = step * 0.5; y < workH - 0.5; y += dy, rowIdx++) {
        const yi = Math.min(workH - 1, Math.round(y));
        const xOffset = useHex && (rowIdx & 1) ? step * 0.5 : 0;
        for (let x = step * 0.5 + xOffset; x < workW - 0.5; x += step) {
          const xi = Math.min(workW - 1, Math.round(x));
          const idx = yi * workW + xi;
          const val = intensity[idx];
          if (val < minScore) continue;

          const u = clamp(x / workW, 0, 1);
          const v = clamp(y / workH, 0, 1);

          pts.push({
            u,
            v,
            x: rect.x + u * rect.w,
            y: rect.y + v * rect.h,
            intensity: val,
            lum: lum[idx],
            edge: edge[idx],
            r: Math.round(rArr[idx] * 255),
            g: Math.round(gArr[idx] * 255),
            b: Math.round(bArr[idx] * 255),
          });
        }
      }
      return pts;
    }

    let chosenPts;
    if (config.photoSampleStep > 0) {
      chosenPts = sampleAtStep(config.photoSampleStep);
    } else {
      let lo = 1.15;
      let hi = 7.5;
      chosenPts = sampleAtStep(2.2);
      for (let iter = 0; iter < 9; iter++) {
        const mid = (lo + hi) * 0.5;
        const candidate = sampleAtStep(mid);
        chosenPts = candidate;
        if (Math.abs(candidate.length - targetCount) <= targetCount * 0.035) break;
        if (candidate.length > targetCount) {
          lo = mid;
        } else {
          hi = mid;
        }
      }
    }

    // Center the subject horizontally around the portrait box center so off-center
    // backgrounds don't push the face off-axis; return shiftX so revealRealPhoto matches.
    let weightSum = 0;
    let uWeighted = 0;
    for (let i = 0; i < chosenPts.length; i++) {
      const p = chosenPts[i];
      if (p.v < 0.68) {
        const w = p.intensity * p.intensity;
        weightSum += w;
        uWeighted += p.u * w;
      }
    }
    const meanU = weightSum > 0 ? uWeighted / weightSum : 0.5;
    const shiftU = clamp(0.5 - meanU, -0.14, 0.14);
    const shiftX = shiftU * rect.w;
    if (Math.abs(shiftX) > 1) {
      for (let i = 0; i < chosenPts.length; i++) {
        chosenPts[i].x += shiftX;
      }
    }

    return {
      points: chosenPts,
      rect,
      shiftX,
      crop: { sx, sy, sw, sh },
      workW,
      workH,
    };
  }

  function smoothstep(edge0, edge1, x) {
    const t = clamp((x - edge0) / (edge1 - edge0 || 1), 0, 1);
    return t * t * (3 - 2 * t);
  }

  function detectBorderBackgroundPatches(rArr, gArr, bArr, lum, edge, w, h) {
    const anchors = [
      [0.05, 0.05, true],
      [0.50, 0.04, true],
      [0.95, 0.05, true],
      [0.04, 0.26, false],
      [0.96, 0.26, false],
      [0.04, 0.55, false],
      [0.96, 0.55, false],
      [0.05, 0.88, false],
      [0.95, 0.88, false],
    ];

    const patches = [];
    const topPatches = [];

    for (const [ax, ay, isTop] of anchors) {
      const cx = Math.round(ax * (w - 1));
      const cy = Math.round(ay * (h - 1));
      let sr = 0, sg = 0, sb = 0, sl = 0, se = 0, cnt = 0;
      for (let dy = -3; dy <= 3; dy++) {
        const y = clamp(cy + dy, 0, h - 1);
        for (let dx = -3; dx <= 3; dx++) {
          const x = clamp(cx + dx, 0, w - 1);
          const idx = y * w + x;
          sr += rArr[idx];
          sg += gArr[idx];
          sb += bArr[idx];
          sl += lum[idx];
          se += edge[idx];
          cnt++;
        }
      }
      const p = {
        r: sr / cnt,
        g: sg / cnt,
        b: sb / cnt,
        lum: sl / cnt,
        avgEdge: se / cnt,
        isTop,
      };
      if (isTop && p.avgEdge < 0.09) topPatches.push(p);
      if (p.avgEdge < 0.08) patches.push(p);
    }

    if (topPatches.length === 0) {
      return patches.slice(0, 2);
    }

    // Keep side/bottom smooth patches only if consistent with top backdrop luminance
    const topMeanLum = topPatches.reduce((a, b) => a + b.lum, 0) / topPatches.length;
    const result = [...topPatches];
    for (const p of patches) {
      if (p.isTop) continue;
      if (Math.abs(p.lum - topMeanLum) < 0.24) {
        result.push(p);
      }
    }
    return result;
  }

  function colorDistToPatches(r, g, b, patches) {
    let minD = 999;
    for (let i = 0; i < patches.length; i++) {
      const p = patches[i];
      // Weight chroma warmth difference (R-G, G-B) so warm skin is cleanly separated from neutral walls
      const dr = r - p.r;
      const dg = g - p.g;
      const db = b - p.b;
      const dRg = (r - g) - (p.r - p.g);
      const dGb = (g - b) - (p.g - p.b);
      const d = Math.sqrt(dr * dr + dg * dg + db * db + 1.6 * (dRg * dRg + dGb * dGb));
      if (d < minD) minD = d;
    }
    return minD;
  }

  function buildSubjectMask(rArr, gArr, bArr, lum, edge, bgPatches, w, h, config) {
    const total = w * h;
    const isBg = new Uint8Array(total);
    const tol = config.bgRemovalSensitivity;
    const hasCustomLum = config.bgLuminanceThreshold > 0;

    if (bgPatches.length > 0) {
      const visited = new Uint8Array(total);
      const queue = new Int32Array(total);
      let head = 0;
      let tail = 0;

      const trySeed = (x, y) => {
        const idx = y * w + x;
        if (visited[idx]) return;
        visited[idx] = 1;
        if (edge[idx] > 0.14) return;
        const d = colorDistToPatches(rArr[idx], gArr[idx], bArr[idx], bgPatches);
        if (d < tol * 1.15) {
          isBg[idx] = 1;
          queue[tail++] = idx;
        }
      };

      for (let x = 0; x < w; x++) {
        trySeed(x, 0);
        trySeed(x, h - 1);
      }
      for (let y = 0; y < h; y++) {
        trySeed(0, y);
        trySeed(w - 1, y);
      }

      while (head < tail) {
        const idx = queue[head++];
        const x = idx % w;
        const y = (idx - x) / w;

        const neighbors = [
          x > 0 ? idx - 1 : -1,
          x < w - 1 ? idx + 1 : -1,
          y > 0 ? idx - w : -1,
          y < h - 1 ? idx + w : -1,
        ];

        for (let k = 0; k < 4; k++) {
          const nIdx = neighbors[k];
          if (nIdx < 0 || visited[nIdx]) continue;
          visited[nIdx] = 1;

          // Stop flood at crisp edges or distinct foreground hues (skin, hair, clothes)
          if (edge[nIdx] > 0.14) continue;
          const d = colorDistToPatches(rArr[nIdx], gArr[nIdx], bArr[nIdx], bgPatches);
          if (d < tol) {
            isBg[nIdx] = 1;
            queue[tail++] = nIdx;
          }
        }
      }
    }

    // Optional explicit luminance cutoff (mostly for dark-studio photos)
    if (hasCustomLum) {
      for (let i = 0; i < total; i++) {
        if (lum[i] < config.bgLuminanceThreshold && edge[i] < 0.12) {
          isBg[i] = 1;
        }
      }
    }

    // Smooth 3x3 feather on foreground mask (1 = subject, 0 = background)
    const fg = new Float32Array(total);
    for (let y = 0; y < h; y++) {
      const row = y * w;
      for (let x = 0; x < w; x++) {
        let sum = 0;
        let cnt = 0;
        for (let dy = -1; dy <= 1; dy++) {
          const yy = y + dy;
          if (yy < 0 || yy >= h) continue;
          for (let dx = -1; dx <= 1; dx++) {
            const xx = x + dx;
            if (xx < 0 || xx >= w) continue;
            sum += isBg[yy * w + xx] ? 0 : 1;
            cnt++;
          }
        }
        fg[row + x] = sum / cnt;
      }
    }
    return fg;
  }

  DroneShow.PhotoSampler = {
    loadPhotoImage,
    computePortraitRect,
    samplePortrait,
  };
})(window);
