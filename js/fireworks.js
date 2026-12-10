/**
 * Pre-allocated fireworks engine supporting realistic crisp-streaked sphere,
 * ring, heart, willow, and sparkleRing bursts with edge-safe auto-launches
 * and tap-to-launch ("make a wish") mode.
 */
(function (global) {
  'use strict';

  const DroneShow = (global.DroneShow = global.DroneShow || {});

  const BURST_TYPES = ['sphere', 'ring', 'heart', 'willow', 'sparkleRing'];
  const TRAIL_LEN = 10;

  function rand(min, max) {
    return min + Math.random() * (max - min);
  }

  /**
   * Build a tiny crisp 16x16 pinpoint flare sprite (razor-sharp white-hot core,
   * minimal tight rim) so firework sparks never look blurry or bloated.
   */
  function makeCrispSparkSprite(hex) {
    const size = 16;
    const half = size * 0.5;
    const clean = hex.replace('#', '');
    const n = parseInt(clean, 16);
    const r = (n >> 16) & 255;
    const g = (n >> 8) & 255;
    const b = n & 255;

    const c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    const gctx = c.getContext('2d');
    const grad = gctx.createRadialGradient(half, half, 0, half, half, half);
    grad.addColorStop(0.0, '#ffffff');
    grad.addColorStop(0.32, `rgba(${r}, ${g}, ${b}, 0.98)`);
    grad.addColorStop(0.55, `rgba(${r}, ${g}, ${b}, 0.32)`);
    grad.addColorStop(0.85, `rgba(${r}, ${g}, ${b}, 0)`);
    grad.addColorStop(1.0, 'rgba(0, 0, 0, 0)');
    gctx.fillStyle = grad;
    gctx.fillRect(0, 0, size, size);
    return { sprite: c, hex: `rgb(${r}, ${g}, ${b})` };
  }

  class FireworksSystem {
    constructor(config) {
      this.config = config;
      this.vw = 0;
      this.vh = 0;

      const palette = config.fireworkColors || [
        '#fff5dc',
        '#ffbc8a',
        '#ffd56b',
        '#ff8fb1',
        '#c29eff',
        '#9df0ff',
      ];
      this.colorEntries = palette.map(makeCrispSparkSprite);

      // Subtle central burst flash pool
      this.maxFlashes = 16;
      this.flashes = new Array(this.maxFlashes);
      for (let i = 0; i < this.maxFlashes; i++) {
        this.flashes[i] = { active: false, x: 0, y: 0, life: 0, maxLife: 0.16, colorIdx: 0 };
      }
      this.flashCursor = 0;

      this.maxRockets = 24;
      this.rockets = new Array(this.maxRockets);
      for (let i = 0; i < this.maxRockets; i++) {
        this.rockets[i] = {
          active: false,
          x: 0,
          y: 0,
          tx: new Float32Array(TRAIL_LEN),
          ty: new Float32Array(TRAIL_LEN),
          head: 0,
          len: 0,
          vx: 0,
          vy: 0,
          targetY: 0,
          burstType: 'sphere',
          colorIdx: 0,
          scale: 1,
        };
      }
      this.rocketCursor = 0;

      // Pre-allocated spark ring buffer with 7-point trail history (zero per-frame allocations)
      this.maxSparks = 1800;
      this.sparks = new Array(this.maxSparks);
      for (let i = 0; i < this.maxSparks; i++) {
        this.sparks[i] = {
          active: false,
          x: 0,
          y: 0,
          tx: new Float32Array(TRAIL_LEN),
          ty: new Float32Array(TRAIL_LEN),
          head: 0,
          len: 0,
          vx: 0,
          vy: 0,
          life: 0,
          maxLife: 1,
          gravity: 75,
          drag: 0.94,
          size: 1.4,
          colorIdx: 0,
          twinkle: false,
          trailAlpha: 0.65,
          trailWidth: 1.2,
          phase: 0,
        };
      }
      this.sparkCursor = 0;

      this.burstCounter = 0;
      this.nextAutoTime = config.timeline.fireworksStartAt;
      this.volleyTriggered = false;
    }

    resize(vw, vh) {
      this.vw = vw;
      this.vh = vh;
    }

    reset() {
      for (let i = 0; i < this.maxRockets; i++) this.rockets[i].active = false;
      for (let i = 0; i < this.maxSparks; i++) this.sparks[i].active = false;
      for (let i = 0; i < this.maxFlashes; i++) this.flashes[i].active = false;
      this.nextAutoTime = this.config.timeline.fireworksStartAt;
      this.volleyTriggered = false;
      this.burstCounter = 0;
    }

    /**
     * Launch an auto-firework safely along edges / upper corners outside the portrait face.
     */
    launchEdgeSafe(portraitRect, forceType) {
      const vw = this.vw;
      const vh = this.vh;
      if (vw < 100 || vh < 100) return;

      const isLeft = (this.burstCounter & 1) === 0;
      const leftSpace = portraitRect.x;
      const rightSpace = vw - (portraitRect.x + portraitRect.w);

      let targetX;
      let targetY;

      if (leftSpace > 56 && rightSpace > 56) {
        targetX = isLeft
          ? rand(Math.max(46, leftSpace * 0.22), leftSpace * 0.84)
          : rand(portraitRect.x + portraitRect.w + rightSpace * 0.16, Math.min(vw - 46, vw - rightSpace * 0.22));
        targetY = rand(vh * 0.14, vh * 0.42);
      } else {
        targetX = isLeft ? rand(vw * 0.11, vw * 0.25) : rand(vw * 0.75, vw * 0.89);
        targetY = rand(vh * 0.14, Math.max(vh * 0.23, portraitRect.y + portraitRect.h * 0.22));
      }

      const burstType = forceType || BURST_TYPES[this.burstCounter % BURST_TYPES.length];
      this.burstCounter++;
      this.launchTo(targetX, targetY, burstType, this.config.fireworkScale);
    }

    /**
     * Launch a rocket from bottom skyline toward (targetX, targetY).
     */
    launchTo(targetX, targetY, forceType, scaleMul) {
      const r = this.rockets[this.rocketCursor];
      this.rocketCursor = (this.rocketCursor + 1) % this.maxRockets;

      const startX = targetX + rand(-this.vw * 0.05, this.vw * 0.05);
      const startY = this.vh * 0.94;
      const travelTime = rand(0.46, 0.70);
      const gravity = 160;

      const dx = targetX - startX;
      const dy = targetY - startY;
      r.active = true;
      r.x = startX;
      r.y = startY;
      r.tx.fill(startX);
      r.ty.fill(startY);
      r.head = 0;
      r.len = 1;
      r.vx = dx / travelTime;
      r.vy = (dy - 0.5 * gravity * travelTime * travelTime) / travelTime;
      r.targetY = targetY;
      r.burstType = forceType || BURST_TYPES[(this.burstCounter++) % BURST_TYPES.length];
      r.colorIdx = Math.floor(Math.random() * this.colorEntries.length);
      r.scale = scaleMul || 1;
    }

    _spawnSpark(x, y, vx, vy, maxLife, gravity, drag, size, colorIdx, twinkle, trailAlpha, trailWidth) {
      const s = this.sparks[this.sparkCursor];
      this.sparkCursor = (this.sparkCursor + 1) % this.maxSparks;
      s.active = true;
      s.x = x;
      s.y = y;
      s.tx[0] = x;
      s.ty[0] = y;
      s.head = 0;
      s.len = 1;
      s.vx = vx;
      s.vy = vy;
      s.life = 0;
      s.maxLife = maxLife;
      s.gravity = gravity;
      s.drag = drag;
      s.size = size;
      s.colorIdx = colorIdx;
      s.twinkle = twinkle;
      s.trailAlpha = trailAlpha;
      s.trailWidth = trailWidth;
      s.phase = Math.random() * Math.PI * 2;
    }

    _explode(x, y, burstType, colorIdx, scaleMul) {
      const isMobile = this.vw < this.config.mobileBreakpoint;
      const baseSpd = (isMobile ? 132 : 196) * scaleMul;
      const secondColor = (colorIdx + 2) % this.colorEntries.length;

      // Crisp brief burst flash at center
      const fl = this.flashes[this.flashCursor];
      this.flashCursor = (this.flashCursor + 1) % this.maxFlashes;
      fl.active = true;
      fl.x = x;
      fl.y = y;
      fl.life = 0;
      fl.maxLife = 0.15;
      fl.colorIdx = colorIdx;

      if (burstType === 'sphere') {
        const n = 84;
        for (let i = 0; i < n; i++) {
          // Uniform 3D spherical distribution projected to 2D for realistic chrysanthemum shell
          const ang = Math.random() * Math.PI * 2;
          const z = Math.random() * 2 - 1;
          const radial = Math.sqrt(Math.max(0, 1 - z * z));
          const spd = baseSpd * (0.65 + Math.random() * 0.42);
          this._spawnSpark(
            x,
            y,
            Math.cos(ang) * radial * spd,
            Math.sin(ang) * radial * spd,
            rand(1.15, 1.75),
            78,
            0.952,
            rand(1.2, 1.55),
            i % 4 === 0 ? secondColor : colorIdx,
            i % 4 === 0,
            0.82,
            1.45
          );
        }
      } else if (burstType === 'ring') {
        const n = 60;
        const tilt = rand(-0.36, 0.36);
        for (let i = 0; i < n; i++) {
          const a = (i / n) * Math.PI * 2;
          const vx0 = Math.cos(a) * baseSpd * 0.92;
          const vy0 = Math.sin(a) * baseSpd * 0.62;
          const vx = vx0 * Math.cos(tilt) - vy0 * Math.sin(tilt);
          const vy = vx0 * Math.sin(tilt) + vy0 * Math.cos(tilt);
          this._spawnSpark(x, y, vx, vy, rand(1.15, 1.55), 54, 0.954, 1.4, colorIdx, true, 0.80, 1.4);
        }
        // Fine inner pistil burst
        for (let i = 0; i < 24; i++) {
          const a = (i / 24) * Math.PI * 2;
          const spd = baseSpd * rand(0.24, 0.36);
          this._spawnSpark(x, y, Math.cos(a) * spd, Math.sin(a) * spd, rand(0.85, 1.15), 44, 0.946, 1.2, secondColor, true, 0.65, 1.15);
        }
      } else if (burstType === 'heart') {
        const n = 68;
        const heartScale = baseSpd * 0.052;
        for (let i = 0; i < n; i++) {
          const t = (i / n) * Math.PI * 2;
          const hx = 16 * Math.pow(Math.sin(t), 3);
          const hy = -(13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t));
          this._spawnSpark(
            x,
            y,
            hx * heartScale * rand(0.96, 1.04),
            hy * heartScale * rand(0.96, 1.04),
            rand(1.25, 1.75),
            38,
            0.955,
            1.4,
            3, // Crisp rose-pink heart
            true,
            0.78,
            1.4
          );
        }
      } else if (burstType === 'willow') {
        const n = 76;
        const goldIdx = 2; // Golden weeping brocade
        for (let i = 0; i < n; i++) {
          const a = Math.random() * Math.PI * 2;
          const spd = baseSpd * rand(0.48, 1.04);
          this._spawnSpark(
            x,
            y,
            Math.cos(a) * spd,
            Math.sin(a) * spd - 14,
            rand(1.85, 2.55),
            92,
            0.954,
            1.3,
            i % 3 === 0 ? 1 : goldIdx,
            false,
            0.88,
            1.55
          );
        }
      } else {
        // sparkleRing: crisp dual concentric glitter rings
        for (let ring = 0; ring < 2; ring++) {
          const count = ring === 0 ? 38 : 24;
          const rSpd = baseSpd * (ring === 0 ? 0.88 : 0.44);
          const col = ring === 0 ? colorIdx : secondColor;
          for (let i = 0; i < count; i++) {
            const a = (i / count) * Math.PI * 2 + ring * 0.14;
            this._spawnSpark(
              x,
              y,
              Math.cos(a) * rSpd,
              Math.sin(a) * rSpd,
              rand(1.05, 1.45),
              48,
              0.952,
              1.25,
              col,
              true,
              0.68,
              1.2
            );
          }
        }
      }
    }

    update(t, dt, portraitRect, qualityScale, reducedMotion) {
      if (reducedMotion) return;
      const safeDt = Math.min(dt, 0.05);
      const tl = this.config.timeline;

      // Auto fireworks during 12.5s..35s
      if (t >= tl.fireworksStartAt && t <= tl.totalDuration + 0.5) {
        if (t >= this.nextAutoTime) {
          this.launchEdgeSafe(portraitRect);
          const jitter = rand(0.75, 1.25);
          this.nextAutoTime = t + this.config.fireworkInterval * jitter;
        }
      }

      // Grand firework volley during finale
      if (!this.volleyTriggered && t >= tl.grandVolleyAt) {
        this.volleyTriggered = true;
        const volleyN = Math.max(3, Math.round(this.config.fireworkVolleyCount * qualityScale));
        for (let i = 0; i < volleyN; i++) {
          const frac = (i + 0.5) / volleyN;
          const tx = this.vw * (0.10 + frac * 0.80);
          const nearCenter = Math.abs(tx - (portraitRect.x + portraitRect.w * 0.5)) < portraitRect.w * 0.42;
          const ty = nearCenter ? this.vh * rand(0.11, 0.18) : this.vh * rand(0.16, 0.34);
          this.launchTo(tx, ty, BURST_TYPES[i % BURST_TYPES.length], this.config.fireworkScale * 1.08);
        }
      }

      // Update flashes
      for (let i = 0; i < this.maxFlashes; i++) {
        const fl = this.flashes[i];
        if (!fl.active) continue;
        fl.life += safeDt;
        if (fl.life >= fl.maxLife) fl.active = false;
      }

      // Update rockets + trail ring buffer
      for (let i = 0; i < this.maxRockets; i++) {
        const r = this.rockets[i];
        if (!r.active) continue;
        r.vy += 160 * safeDt;
        r.x += r.vx * safeDt;
        r.y += r.vy * safeDt;

        r.head = (r.head + 1) % TRAIL_LEN;
        r.tx[r.head] = r.x;
        r.ty[r.head] = r.y;
        if (r.len < TRAIL_LEN) r.len++;

        if (r.vy >= 0 || r.y <= r.targetY) {
          r.active = false;
          this._explode(r.x, r.y, r.burstType, r.colorIdx, r.scale);
        }
      }

      // Update sparks + 7-point trail ring buffer
      const dragPow = safeDt * 60;
      for (let i = 0; i < this.maxSparks; i++) {
        const s = this.sparks[i];
        if (!s.active) continue;
        s.life += safeDt;
        if (s.life >= s.maxLife) {
          s.active = false;
          continue;
        }
        const dragFactor = Math.pow(s.drag, dragPow);
        s.vx *= dragFactor;
        s.vy = s.vy * dragFactor + s.gravity * safeDt;
        s.x += s.vx * safeDt;
        s.y += s.vy * safeDt;

        s.head = (s.head + 1) % TRAIL_LEN;
        s.tx[s.head] = s.x;
        s.ty[s.head] = s.y;
        if (s.len < TRAIL_LEN) s.len++;
      }
    }

    draw(ctx, t, qualityScale) {
      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.globalCompositeOperation = 'lighter';

      // 1. Crisp mortar rocket trails
      for (let i = 0; i < this.maxRockets; i++) {
        const r = this.rockets[i];
        if (!r.active || r.len < 2) continue;
        const entry = this.colorEntries[r.colorIdx];
        for (let seg = 0; seg < r.len - 1; seg++) {
          const i0 = (r.head - seg + TRAIL_LEN) % TRAIL_LEN;
          const i1 = (r.head - seg - 1 + TRAIL_LEN) % TRAIL_LEN;
          const frac = 1 - seg / (r.len - 1);
          ctx.globalAlpha = frac * 0.85;
          ctx.strokeStyle = seg === 0 ? '#ffffff' : entry.hex;
          ctx.lineWidth = 0.7 + frac * 1.1;
          ctx.beginPath();
          ctx.moveTo(r.tx[i0], r.ty[i0]);
          ctx.lineTo(r.tx[i1], r.ty[i1]);
          ctx.stroke();
        }
        ctx.globalAlpha = 0.95;
        ctx.drawImage(entry.sprite, r.x - 3, r.y - 3, 6, 6);
      }

      // 2. Brief sharp burst core flash
      for (let i = 0; i < this.maxFlashes; i++) {
        const fl = this.flashes[i];
        if (!fl.active) continue;
        const p = fl.life / fl.maxLife;
        const alpha = (1 - p) * (1 - p) * 0.65;
        const rad = 10 + p * 12;
        ctx.globalAlpha = alpha;
        ctx.drawImage(this.colorEntries[fl.colorIdx].sprite, fl.x - rad, fl.y - rad, rad * 2, rad * 2);
      }

      // 3. Tapered crisp firework spark trails + pinpoint heads
      const stride = qualityScale < 0.7 ? 2 : 1;
      for (let i = 0; i < this.maxSparks; i += stride) {
        const s = this.sparks[i];
        if (!s.active) continue;
        const progress = s.life / s.maxLife;
        let fade = 1 - progress * progress;
        if (s.twinkle) {
          fade *= 0.45 + 0.55 * Math.sin(t * 24 + s.phase);
        }
        if (fade <= 0.03) continue;

        const entry = this.colorEntries[s.colorIdx];

        // Multi-segment tapered comet streak
        if (s.len >= 2) {
          for (let seg = 0; seg < s.len - 1; seg++) {
            const i0 = (s.head - seg + TRAIL_LEN) % TRAIL_LEN;
            const i1 = (s.head - seg - 1 + TRAIL_LEN) % TRAIL_LEN;
            const frac = 1 - seg / (s.len - 1);
            const segAlpha = fade * s.trailAlpha * frac;
            if (segAlpha <= 0.02) break;
            ctx.globalAlpha = segAlpha;
            ctx.strokeStyle = seg === 0 ? '#fff9ee' : entry.hex;
            ctx.lineWidth = s.trailWidth * (0.35 + 0.65 * frac);
            ctx.beginPath();
            ctx.moveTo(s.tx[i0], s.ty[i0]);
            ctx.lineTo(s.tx[i1], s.ty[i1]);
            ctx.stroke();
          }
        }

        // Pinpoint white-hot head (tiny & sharp, never a fuzzy blob)
        const rad = s.size * (1.2 + (1 - progress) * 0.35);
        ctx.globalAlpha = Math.min(1, fade);
        ctx.drawImage(entry.sprite, s.x - rad, s.y - rad, rad * 2, rad * 2);
      }

      ctx.globalAlpha = 1;
      ctx.restore();
    }
  }

  DroneShow.Fireworks = {
    FireworksSystem,
  };
})(window);
