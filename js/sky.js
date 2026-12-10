/**
 * Night sky backdrop, moon, twinkling stars, procedural city skyline,
 * and pre-rendered radial glow sprites (zero shadowBlur in frame loop).
 */
(function (global) {
  'use strict';

  const DroneShow = (global.DroneShow = global.DroneShow || {});

  function createRng(seed) {
    let s = seed >>> 0;
    return function () {
      s = (s * 1664525 + 1013904223) >>> 0;
      return s / 4294967296;
    };
  }

  /**
   * Build a crisp 24x24 offscreen LED-dot glow sprite (sharp core + tight subtle halo)
   * so closely packed portrait dots stay razor-sharp instead of blurring together.
   */
  function makeGlowSprite(coreHex, glowRgb, haloAlpha) {
    const size = 24;
    const half = size * 0.5;
    const c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    const gctx = c.getContext('2d');

    const grad = gctx.createRadialGradient(half, half, 0, half, half, half);
    grad.addColorStop(0.0, coreHex);
    grad.addColorStop(0.36, `rgba(${glowRgb}, 0.98)`);
    grad.addColorStop(0.56, `rgba(${glowRgb}, ${Math.min(0.65, haloAlpha * 0.58)})`);
    grad.addColorStop(0.80, `rgba(${glowRgb}, ${haloAlpha * 0.14})`);
    grad.addColorStop(1.0, `rgba(${glowRgb}, 0)`);

    gctx.fillStyle = grad;
    gctx.fillRect(0, 0, size, size);
    return c;
  }

  function hexToRgbTuple(hex) {
    const clean = hex.replace('#', '');
    const full =
      clean.length === 3
        ? clean[0] + clean[0] + clean[1] + clean[1] + clean[2] + clean[2]
        : clean;
    const num = parseInt(full, 16);
    const r = (num >> 16) & 255;
    const g = (num >> 8) & 255;
    const b = num & 255;
    return `${r}, ${g}, ${b}`;
  }

  function buildPaletteSprites(config) {
    if (config.colorMode === 'mono') {
      return [
        makeGlowSprite('#ffffff', '255, 250, 242', config.glowAlpha),
        makeGlowSprite('#fff8ed', '238, 228, 214', config.glowAlpha * 0.9),
        makeGlowSprite('#f4ecdf', '214, 204, 192', config.glowAlpha * 0.8),
        makeGlowSprite('#ffffff', '255, 245, 224', config.glowAlpha),
      ];
    }

    // Default 'warm' mode: warm white, peach, gold, blush rose
    const c = config.dotColors;
    return [
      makeGlowSprite('#ffffff', hexToRgbTuple(c.warmWhite), config.glowAlpha),
      makeGlowSprite('#fff4e8', hexToRgbTuple(c.peach), config.glowAlpha),
      makeGlowSprite('#fff8dd', hexToRgbTuple(c.gold), config.glowAlpha),
      makeGlowSprite('#fff1f5', hexToRgbTuple(c.rose), config.glowAlpha * 0.92),
    ];
  }

  /**
   * Lazy 6x6x6 (216-color) sprite table for accurate photo-color dot rendering.
   * Only creates sprites for quantized buckets actually used by the sampled photo.
   */
  function buildPhotoColorSprites(config) {
    const cache = new Array(216);
    const step = 255 / 5;
    return {
      get(idx) {
        let sp = cache[idx];
        if (sp) return sp;
        const rq = Math.floor(idx / 36);
        const rem = idx % 36;
        const gq = Math.floor(rem / 6);
        const bq = rem % 6;
        const r = Math.min(255, Math.round(rq * step));
        const g = Math.min(255, Math.round(gq * step));
        const b = Math.min(255, Math.round(bq * step));
        // Slight luminous core lift so colors glow gently like LEDs without washing out hues
        const cr = Math.min(255, Math.round(r * 0.82 + 255 * 0.18));
        const cg = Math.min(255, Math.round(g * 0.82 + 255 * 0.18));
        const cb = Math.min(255, Math.round(b * 0.82 + 255 * 0.18));
        sp = makeGlowSprite(`rgb(${cr}, ${cg}, ${cb})`, `${r}, ${g}, ${b}`, config.glowAlpha);
        cache[idx] = sp;
        return sp;
      },
    };
  }

  class SkyBackdrop {
    constructor(config) {
      this.config = config;
      this.vw = 0;
      this.vh = 0;
      this.dpr = 1;
      this.cacheCanvas = document.createElement('canvas');
      this.cacheCtx = this.cacheCanvas.getContext('2d');
      this.stars = [];
      this.starSprite = makeGlowSprite('#ffffff', '235, 224, 255', 0.72);
      this.paletteSprites = buildPaletteSprites(config);
      this.photoSprites = config.colorMode === 'photo' ? buildPhotoColorSprites(config) : null;
      this.reducedSprites = false;
    }

    refreshSprites() {
      this.paletteSprites = buildPaletteSprites(this.config);
      if (this.config.colorMode === 'photo' && !this.photoSprites) {
        this.photoSprites = buildPhotoColorSprites(this.config);
      }
    }

    resize(vw, vh, dpr) {
      this.vw = vw;
      this.vh = vh;
      this.dpr = dpr;

      this.cacheCanvas.width = Math.max(1, Math.round(vw * dpr));
      this.cacheCanvas.height = Math.max(1, Math.round(vh * dpr));
      const c = this.cacheCtx;
      c.setTransform(dpr, 0, 0, dpr, 0, 0);

      // 1. Night sky gradient (deep navy -> midnight indigo -> deep purple horizon)
      const skyGrad = c.createLinearGradient(0, 0, 0, vh);
      skyGrad.addColorStop(0.0, this.config.skyTop);
      skyGrad.addColorStop(0.58, this.config.skyMid);
      skyGrad.addColorStop(1.0, this.config.skyHorizon);
      c.fillStyle = skyGrad;
      c.fillRect(0, 0, vw, vh);

      // 2. Faint purple horizon glow (fills full canvas so radial falloff never clips into a line)
      const glowRadius = Math.max(vw * 0.78, vh * 0.56);
      const horizonGrad = c.createRadialGradient(
        vw * 0.5,
        vh * 1.04,
        vw * 0.04,
        vw * 0.5,
        vh * 1.04,
        glowRadius
      );
      horizonGrad.addColorStop(0, this.config.horizonGlow);
      horizonGrad.addColorStop(0.5, 'rgba(98, 42, 165, 0.09)');
      horizonGrad.addColorStop(1, 'rgba(20, 10, 42, 0)');
      c.fillStyle = horizonGrad;
      c.fillRect(0, 0, vw, vh);

      // 3. Soft glowing crescent/full-halo moon in upper right
      const isMobile = vw < this.config.mobileBreakpoint;
      const moonX = vw * (isMobile ? 0.79 : 0.84);
      const moonY = vh * (isMobile ? 0.13 : 0.15);
      const moonR = isMobile ? Math.max(14, vw * 0.036) : Math.max(18, Math.min(27, vw * 0.019));

      const moonHalo = c.createRadialGradient(moonX, moonY, moonR * 0.4, moonX, moonY, moonR * 5.2);
      moonHalo.addColorStop(0, 'rgba(255, 244, 224, 0.28)');
      moonHalo.addColorStop(0.35, 'rgba(218, 192, 255, 0.10)');
      moonHalo.addColorStop(1, 'rgba(20, 10, 42, 0)');
      c.fillStyle = moonHalo;
      c.beginPath();
      c.arc(moonX, moonY, moonR * 5.2, 0, Math.PI * 2);
      c.fill();

      c.save();
      c.fillStyle = this.config.moonColor;
      c.beginPath();
      c.arc(moonX, moonY, moonR, 0, Math.PI * 2);
      c.fill();
      // Subtle lunar mare shading
      c.globalCompositeOperation = 'source-atop';
      c.fillStyle = 'rgba(195, 178, 168, 0.16)';
      c.beginPath();
      c.arc(moonX - moonR * 0.25, moonY - moonR * 0.15, moonR * 0.42, 0, Math.PI * 2);
      c.fill();
      c.beginPath();
      c.arc(moonX + moonR * 0.28, moonY + moonR * 0.22, moonR * 0.3, 0, Math.PI * 2);
      c.fill();
      c.restore();

      // 4. Procedural city skyline silhouette at bottom
      this._drawSkyline(c, vw, vh);

      // 5. Generate twinkling star field (staying above skyline)
      const rng = createRng(20261211);
      this.stars = [];
      for (let i = 0; i < this.config.starCount; i++) {
        this.stars.push({
          x: rng() * vw,
          y: rng() * (vh * 0.84),
          r: 0.7 + rng() * 1.45,
          baseAlpha: 0.22 + rng() * 0.55,
          speed: 0.8 + rng() * 2.1,
          phase: rng() * Math.PI * 2,
        });
      }
    }

    _drawSkyline(c, vw, vh) {
      const rng = createRng(91402);
      const maxBuildH = Math.min(vh * 0.115, 118);
      const minBuildH = Math.min(vh * 0.036, 32);

      // Back silhouette layer (slightly lighter purple-slate for depth)
      c.fillStyle = '#12092a';
      let bx = -10;
      while (bx < vw + 10) {
        const bw = 22 + rng() * 38;
        const bh = minBuildH + rng() * (maxBuildH * 0.92 - minBuildH);
        c.fillRect(bx, vh - bh, bw + 1, bh + 2);
        bx += bw * (0.72 + rng() * 0.22);
      }

      // Front silhouette layer + tiny lit windows
      const frontBuildings = [];
      let fx = -6;
      while (fx < vw + 8) {
        const bw = 18 + rng() * 34;
        const bh = minBuildH * 0.75 + rng() * (maxBuildH * 0.82 - minBuildH * 0.75);
        const by = vh - bh;
        frontBuildings.push({ x: fx, y: by, w: bw, h: bh });
        fx += bw * (0.82 + rng() * 0.18);
      }

      c.fillStyle = '#070411';
      for (const b of frontBuildings) {
        c.fillRect(b.x, b.y, b.w + 1, b.h + 2);
        // Occasional spire / rooftop box
        if (rng() > 0.74) {
          const rw = b.w * 0.35;
          const rh = 4 + rng() * 7;
          c.fillRect(b.x + (b.w - rw) * 0.5, b.y - rh, rw, rh + 1);
        }
      }

      // Tiny warm/cool lit windows (sparse and subtle)
      for (const b of frontBuildings) {
        if (b.w < 16 || b.h < 28) continue;
        const cols = Math.max(1, Math.floor((b.w - 6) / 6));
        const rows = Math.max(1, Math.floor((b.h - 10) / 8));
        for (let r = 0; r < rows; r++) {
          for (let col = 0; col < cols; col++) {
            if (rng() > 0.14) continue;
            const wx = b.x + 4 + col * 6;
            const wy = b.y + 6 + r * 8;
            if (wx + 2.5 > b.x + b.w - 2) continue;
            const warm = rng() > 0.22;
            const alpha = 0.24 + rng() * 0.44;
            c.fillStyle = warm
              ? `rgba(255, 214, 152, ${alpha.toFixed(2)})`
              : `rgba(190, 206, 255, ${(alpha * 0.8).toFixed(2)})`;
            c.fillRect(wx, wy, 2.2, 3.2);
          }
        }
      }
    }

    drawBackdrop(ctx, timeSec, starLimitRatio) {
      ctx.drawImage(this.cacheCanvas, 0, 0, this.vw, this.vh);

      const count = Math.floor(this.stars.length * (starLimitRatio ?? 1));
      const sprite = this.starSprite;
      for (let i = 0; i < count; i++) {
        const s = this.stars[i];
        const tw = 0.55 + 0.45 * Math.sin(timeSec * s.speed + s.phase);
        ctx.globalAlpha = s.baseAlpha * tw;
        const sz = s.r * 3.8;
        ctx.drawImage(sprite, s.x - sz, s.y - sz, sz * 2, sz * 2);
      }
      ctx.globalAlpha = 1;
    }
  }

  DroneShow.Sky = {
    SkyBackdrop,
    makeGlowSprite,
  };
})(window);
