/**
 * Typed-array drone particle engine + confetti dot shower.
 * Zero per-particle objects and zero allocations inside the frame loop.
 */
(function (global) {
  'use strict';

  const DroneShow = (global.DroneShow = global.DroneShow || {});

  const ROLE_PORTRAIT = 0;
  const ROLE_NAME = 1;
  const ROLE_GREETING = 2;
  const ROLE_AGE = 3;
  const ROLE_STAR = 4;

  function clamp(v, min, max) {
    return v < min ? min : v > max ? max : v;
  }

  function hash01(i, salt) {
    const x = Math.sin((i + 1) * 12.9898 + salt * 78.233) * 43758.5453;
    return x - Math.floor(x);
  }

  class DroneParticleSystem {
    constructor(config) {
      this.config = config;
      this.count = 0;
      this.activeDrawCount = 0;
      this.vw = 0;
      this.vh = 0;
      this.portraitRect = { x: 0, y: 0, w: 300, h: 400 };
      this.centerX = 0;
      this.centerY = 0;
      this.sphereRadius = 140;

      // Typed-array buffers (reallocated only on resize / photo re-sample, never per frame)
      this.px = new Float32Array(0);
      this.py = new Float32Array(0);
      this.vx = new Float32Array(0);
      this.vy = new Float32Array(0);

      this.spX = new Float32Array(0);
      this.spY = new Float32Array(0);
      this.spZ = new Float32Array(0);

      this.swirlAngle = new Float32Array(0);
      this.swirlRad = new Float32Array(0);
      this.swirlSpeed = new Float32Array(0);

      this.tx = new Float32Array(0);
      this.ty = new Float32Array(0);
      this.standbyX = new Float32Array(0);
      this.standbyY = new Float32Array(0);

      this.delay = new Float32Array(0);
      this.streamDelay = new Float32Array(0);
      this.streamSpread = new Float32Array(0);
      this.baseSize = new Float32Array(0);
      this.baseAlpha = new Float32Array(0);
      this.twinklePhase = new Float32Array(0);
      this.colorBucket = new Uint8Array(0);
      this.role = new Uint8Array(0);
      this.drawOrder = new Uint32Array(0);

      // Finale confetti dot shower pool
      this.confettiCount = config.confettiCount || 90;
      this.cfActive = false;
      this.cfX = new Float32Array(this.confettiCount);
      this.cfY = new Float32Array(this.confettiCount);
      this.cfVx = new Float32Array(this.confettiCount);
      this.cfVy = new Float32Array(this.confettiCount);
      this.cfPhase = new Float32Array(this.confettiCount);
      this.cfSize = new Float32Array(this.confettiCount);
      this.cfColor = new Uint8Array(this.confettiCount);

      this.qualityScale = 1.0;
    }

    /**
     * Build particle arrays from sampled portrait points, text points, and extra sky stars.
     * Preserves normalized screen positions smoothly if rebuilding on resize/orientation change.
     */
    buildFromSamples(portraitSample, textSample, vw, vh, preserveMotion) {
      const prevVw = this.vw || vw;
      const prevVh = this.vh || vh;
      const hadPrev = preserveMotion && this.count > 0;
      const prevPx = hadPrev ? this.px : null;
      const prevPy = hadPrev ? this.py : null;
      const prevCount = this.count;

      this.vw = vw;
      this.vh = vh;
      this.portraitRect = portraitSample.rect;
      const isLandscapeCompact = vw > vh && vh < 560;
      this.centerX = isLandscapeCompact ? vw * 0.5 : vw * 0.5;
      this.centerY = vw < this.config.mobileBreakpoint ? vh * 0.42 : vh * 0.45;
      this.sphereRadius = Math.min(vw, vh) * (vw < this.config.mobileBreakpoint ? 0.30 : 0.24);

      const pPts = portraitSample.points;
      const nPts = textSample.namePoints;
      const gPts = textSample.greetingPoints;
      const aPts = textSample.agePoints;

      const coreCount = pPts.length + nPts.length + gPts.length + aPts.length;
      const extraStarCount = Math.max(40, Math.round(coreCount * this.config.extraStarRatio));
      const total = coreCount + extraStarCount;

      this._allocate(total);
      this.count = total;
      this.activeDrawCount = total;

      // Sort portrait points by polar angle from portrait center for smooth sphere->face unfolding
      const pcx = this.portraitRect.x + this.portraitRect.w * 0.5;
      const pcy = this.portraitRect.y + this.portraitRect.h * 0.45;
      const maxDist = Math.hypot(this.portraitRect.w * 0.5, this.portraitRect.h * 0.55) || 1;

      const sortedPortrait = pPts.slice().sort((a, b) => {
        const angA = Math.atan2(a.y - pcy, a.x - pcx);
        const angB = Math.atan2(b.y - pcy, b.x - pcx);
        return angA - angB;
      });

      // Precompute Fibonacci sphere points sorted by azimuth angle so pairing avoids crossings
      const fib = new Array(total);
      const goldenAngle = Math.PI * (3 - Math.sqrt(5));
      for (let i = 0; i < total; i++) {
        const y = 1 - (i / (total - 1 || 1)) * 2;
        const r = Math.sqrt(Math.max(0, 1 - y * y));
        const theta = goldenAngle * i;
        const sx = Math.cos(theta) * r;
        const sz = Math.sin(theta) * r;
        fib[i] = { sx, sy: y, sz, az: Math.atan2(y, sx) };
      }
      fib.sort((a, b) => a.az - b.az);

      const isMobile = vw < this.config.mobileBreakpoint;
      const dotBase = isMobile ? this.config.dotBaseSizeMobile : this.config.dotBaseSizeDesktop;
      const isPhotoColor = this.config.colorMode === 'photo';

      let idx = 0;

      // 1. Portrait particles
      for (let i = 0; i < sortedPortrait.length; i++, idx++) {
        const pt = sortedPortrait[i];
        const f = fib[idx];
        this.role[idx] = ROLE_PORTRAIT;
        this.tx[idx] = pt.x;
        this.ty[idx] = pt.y;
        this.standbyX[idx] = pt.x;
        this.standbyY[idx] = pt.y;

        const dist = Math.hypot(pt.x - pcx, pt.y - pcy);
        const normDist = clamp(dist / maxDist, 0, 1);
        // Outward ripple from center of face (~0..2.1s stagger)
        this.delay[idx] = normDist * 1.9 + hash01(idx, 1) * 0.25;

        const tone = Math.pow(pt.intensity, 0.92);
        this.baseSize[idx] = dotBase * (0.68 + 0.56 * tone);
        this.baseAlpha[idx] = 0.28 + 0.72 * tone;

        if (isPhotoColor) {
          const rq = Math.min(5, Math.round((pt.r / 255) * 5));
          const gq = Math.min(5, Math.round((pt.g / 255) * 5));
          const bq = Math.min(5, Math.round((pt.b / 255) * 5));
          this.colorBucket[idx] = rq * 36 + gq * 6 + bq;
        } else {
          let cIdx = 0;
          if (pt.intensity > 0.70) cIdx = 0; // warm white
          else if (pt.intensity > 0.46) cIdx = (i % 5 === 0) ? 2 : 1; // peach + gold
          else if (pt.intensity > 0.25) cIdx = (i % 4 === 0) ? 3 : 1; // peach/rose
          else cIdx = 2; // subtle gold rim/hair sheen
          this.colorBucket[idx] = cIdx;
        }

        this._assignMotionSeeds(idx, f, total);
      }

      // 2. Text particles ([SISTER_NAME], "HAPPY BIRTHDAY", [AGE])
      const textGroups = [
        { pts: nPts, role: ROLE_NAME, box: textSample.boxes.nameBox },
        { pts: gPts, role: ROLE_GREETING, box: textSample.boxes.greetingBox },
        { pts: aPts, role: ROLE_AGE, box: textSample.boxes.ageBox },
      ];

      for (const group of textGroups) {
        const pts = group.pts;
        if (!pts || pts.length === 0) continue;
        const bx = group.box ? group.box.x : 0;
        const bw = group.box ? Math.max(1, group.box.w) : vw;

        for (let i = 0; i < pts.length; i++, idx++) {
          const pt = pts[i];
          const f = fib[idx];
          this.role[idx] = group.role;
          this.tx[idx] = pt.x;
          this.ty[idx] = pt.y;

          // Standby star scatter across the sky (no edge clamping lines) while portrait reveals
          this.standbyX[idx] = 22 + hash01(idx, 11) * (vw - 44);
          this.standbyY[idx] = 26 + hash01(idx, 12) * (vh * 0.82);

          // Left-to-right staggered glide when forming text
          const xFrac = clamp((pt.x - bx) / bw, 0, 1);
          this.delay[idx] = xFrac * 1.1 + hash01(idx, 2) * 0.16;

          this.baseSize[idx] = dotBase * (group.role === ROLE_AGE ? 1.15 : 0.98);
          this.baseAlpha[idx] = pt.intensity;
          this.colorBucket[idx] = pt.colorBucket;

          this._assignMotionSeeds(idx, f, total);
        }
      }

      // 3. Extra ambient sky star particles
      for (let i = 0; i < extraStarCount; i++, idx++) {
        const f = fib[idx];
        this.role[idx] = ROLE_STAR;
        const sx = 12 + hash01(idx, 21) * (vw - 24);
        const sy = 16 + hash01(idx, 22) * (vh * 0.84);
        this.tx[idx] = sx;
        this.ty[idx] = sy;
        this.standbyX[idx] = sx;
        this.standbyY[idx] = sy;
        this.delay[idx] = hash01(idx, 23) * 1.5;
        this.baseSize[idx] = dotBase * (0.50 + hash01(idx, 24) * 0.55);
        this.baseAlpha[idx] = 0.25 + hash01(idx, 25) * 0.45;
        this.colorBucket[idx] = (i % 3 === 0 ? 2 : 0);
        this._assignMotionSeeds(idx, f, total);
      }

      // Build batched draw order grouped by colorBucket
      const orderArr = new Uint32Array(total);
      for (let i = 0; i < total; i++) orderArr[i] = i;
      orderArr.sort((a, b) => this.colorBucket[a] - this.colorBucket[b]);
      this.drawOrder = orderArr;

      // Initialize or remap current positions
      for (let i = 0; i < total; i++) {
        if (hadPrev && i < prevCount) {
          this.px[i] = (prevPx[i] / prevVw) * vw;
          this.py[i] = (prevPy[i] / prevVh) * vh;
        } else {
          this.px[i] = -50 - hash01(i, 31) * 120;
          this.py[i] = vh + 40 + hash01(i, 32) * 120;
        }
      }

      this._initConfetti(vw, vh);
    }

    _allocate(n) {
      this.px = new Float32Array(n);
      this.py = new Float32Array(n);
      this.vx = new Float32Array(n);
      this.vy = new Float32Array(n);
      this.spX = new Float32Array(n);
      this.spY = new Float32Array(n);
      this.spZ = new Float32Array(n);
      this.swirlAngle = new Float32Array(n);
      this.swirlRad = new Float32Array(n);
      this.swirlSpeed = new Float32Array(n);
      this.tx = new Float32Array(n);
      this.ty = new Float32Array(n);
      this.standbyX = new Float32Array(n);
      this.standbyY = new Float32Array(n);
      this.delay = new Float32Array(n);
      this.streamDelay = new Float32Array(n);
      this.streamSpread = new Float32Array(n);
      this.baseSize = new Float32Array(n);
      this.baseAlpha = new Float32Array(n);
      this.twinklePhase = new Float32Array(n);
      this.colorBucket = new Uint8Array(n);
      this.role = new Uint8Array(n);
    }

    _assignMotionSeeds(idx, f, total) {
      this.spX[idx] = f.sx;
      this.spY[idx] = f.sy;
      this.spZ[idx] = f.sz;

      this.swirlAngle[idx] = hash01(idx, 5) * Math.PI * 2;
      this.swirlRad[idx] = this.sphereRadius * (0.45 + Math.pow(hash01(idx, 6), 0.7) * 1.18);
      this.swirlSpeed[idx] = (0.65 + hash01(idx, 7) * 1.15) * (hash01(idx, 8) > 0.5 ? 1 : 0.8);

      // Stream order distributed smoothly across 0..2.1s of the 4s stream phase
      this.streamDelay[idx] = (idx / (total || 1)) * 1.75 + hash01(idx, 9) * 0.45;
      this.streamSpread[idx] = (hash01(idx, 10) - 0.5) * 2;
      this.twinklePhase[idx] = hash01(idx, 14) * Math.PI * 2;
    }

    _initConfetti(vw, vh) {
      for (let i = 0; i < this.confettiCount; i++) {
        this.cfX[i] = hash01(i, 41) * vw;
        this.cfY[i] = -20 - hash01(i, 42) * vh * 0.85;
        this.cfVx[i] = (hash01(i, 43) - 0.5) * 26;
        this.cfVy[i] = 44 + hash01(i, 44) * 58;
        this.cfPhase[i] = hash01(i, 45) * Math.PI * 2;
        this.cfSize[i] = 1.6 + hash01(i, 46) * 2.1;
        this.cfColor[i] = i % 4;
      }
    }

    resetForReplay() {
      this.cfActive = false;
      this._initConfetti(this.vw, this.vh);
      for (let i = 0; i < this.count; i++) {
        this.px[i] = -60 - hash01(i, 31) * 140;
        this.py[i] = this.vh + 40 + hash01(i, 32) * 140;
        this.vx[i] = 0;
        this.vy[i] = 0;
      }
    }

    snapToTime(t) {
      // Simulate a few quick steps when jumping via ?debug=1 so particles land cleanly
      this.resetForReplay();
      const tl = this.config.timeline;
      if (t >= tl.swirlEnd) {
        for (let i = 0; i < this.count; i++) {
          const r = this.role[i];
          let gx = this.tx[i];
          let gy = this.ty[i];
          if (r === ROLE_NAME && t < tl.nameAppearAt) {
            gx = this.standbyX[i];
            gy = this.standbyY[i];
          } else if (r === ROLE_GREETING && t < tl.greetingAppearAt) {
            gx = this.standbyX[i];
            gy = this.standbyY[i];
          } else if (r === ROLE_AGE && t < tl.ageAppearAt) {
            gx = this.standbyX[i];
            gy = this.standbyY[i];
          }
          this.px[i] = gx;
          this.py[i] = gy;
          this.vx[i] = 0;
          this.vy[i] = 0;
        }
      } else {
        for (let step = 0; step < 24; step++) {
          this.update(t, 0.04, false);
        }
      }
      this.cfActive = t >= tl.finaleCardAt;
    }

    update(t, dt, reducedMotion) {
      if (this.count === 0) return;

      const tl = this.config.timeline;
      const safeDt = Math.min(dt, 0.05);
      const vw = this.vw;
      const vh = this.vh;
      const cx = this.centerX;
      const cy = this.centerY;
      const R = this.sphereRadius;

      // Smooth time constants
      const isStream = t < tl.streamEnd;
      const isSphere = t >= tl.streamEnd && t < tl.sphereEnd;
      const isSwirl = t >= tl.sphereEnd && t < tl.swirlEnd;
      const isPortrait = t >= tl.swirlEnd;

      // 3D sphere rotation (slow Y spin + slight tilt)
      const rotY = (t - tl.streamEnd) * 0.58;
      const cosY = Math.cos(rotY);
      const sinY = Math.sin(rotY);
      const tiltX = 0.24;
      const cosT = Math.cos(tiltX);
      const sinT = Math.sin(tiltX);
      const fov = R * 3.8;

      // Stream Bezier control points (lower-left -> arching wave -> sphere center)
      const p0x = -60;
      const p0y = vh + 40;
      const p1x = vw * 0.20;
      const p1y = vh * 0.84;
      const p2x = vw * 0.72;
      const p2y = vh * 0.24;
      const p3x = cx;
      const p3y = cy;

      const springK = reducedMotion ? 8 : 26;
      const damping = Math.exp(-7.2 * safeDt);

      for (let i = 0; i < this.count; i++) {
        const r = this.role[i];
        let targetX = this.tx[i];
        let targetY = this.ty[i];

        if (reducedMotion) {
          // Calm fade/settle directly at portrait/text targets
          if (r === ROLE_NAME && t < tl.nameAppearAt) {
            targetX = this.standbyX[i];
            targetY = this.standbyY[i];
          } else if (r === ROLE_GREETING && t < tl.greetingAppearAt) {
            targetX = this.standbyX[i];
            targetY = this.standbyY[i];
          } else if (r === ROLE_AGE && t < tl.ageAppearAt) {
            targetX = this.standbyX[i];
            targetY = this.standbyY[i];
          }
          const lerpF = 1 - Math.exp(-3.5 * safeDt);
          this.px[i] += (targetX - this.px[i]) * lerpF;
          this.py[i] += (targetY - this.py[i]) * lerpF;
          continue;
        }

        if (isStream) {
          // Flowing curved drone swarm from lower-left
          const travel = Math.max(0.8, tl.streamEnd - this.streamDelay[i]);
          const u = clamp((t - this.streamDelay[i]) / travel, 0, 1);
          // Ease out cubic along Bezier
          const eu = 1 - Math.pow(1 - u, 2.2);
          const inv = 1 - eu;
          const bx =
            inv * inv * inv * p0x +
            3 * inv * inv * eu * p1x +
            3 * inv * eu * eu * p2x +
            eu * eu * eu * p3x;
          const by =
            inv * inv * inv * p0y +
            3 * inv * inv * eu * p1y +
            3 * inv * eu * eu * p2y +
            eu * eu * eu * p3y;

          const ribbonW = (1 - eu * 0.55) * Math.min(vw, vh) * 0.12;
          const wave = Math.sin(eu * 9.0 - t * 2.8 + this.twinklePhase[i]) * ribbonW * 0.45;
          targetX = bx + this.streamSpread[i] * ribbonW + wave;
          targetY = by + this.streamSpread[i] * ribbonW * 0.55 - wave * 0.4;

          const follow = 1 - Math.exp(-11.0 * safeDt);
          this.px[i] += (targetX - this.px[i]) * follow;
          this.py[i] += (targetY - this.py[i]) * follow;
          this.vx[i] = 0;
          this.vy[i] = 0;
        } else if (isSphere) {
          // 3D Fibonacci sphere projection
          const x0 = this.spX[i];
          const y0 = this.spY[i];
          const z0 = this.spZ[i];

          // Rotate around Y
          const rx = x0 * cosY + z0 * sinY;
          const rz1 = -x0 * sinY + z0 * cosY;
          // Slight tilt around X
          const ry = y0 * cosT - rz1 * sinT;
          const rz = y0 * sinT + rz1 * cosT;

          const persp = fov / (fov - rz * R);
          targetX = cx + rx * R * persp;
          targetY = cy + ry * R * persp;

          const ax = (targetX - this.px[i]) * 24;
          const ay = (targetY - this.py[i]) * 24;
          this.vx[i] = (this.vx[i] + ax * safeDt) * Math.exp(-6.8 * safeDt);
          this.vy[i] = (this.vy[i] + ay * safeDt) * Math.exp(-6.8 * safeDt);
          this.px[i] += this.vx[i] * safeDt;
          this.py[i] += this.vy[i] * safeDt;
        } else if (isSwirl) {
          // Dissolve into swirling curl-noise orbital cloud
          const sElapsed = t - tl.sphereEnd;
          const swirlGrow = 0.72 + 0.55 * Math.sin(clamp(sElapsed / (tl.swirlEnd - tl.sphereEnd), 0, 1) * Math.PI * 0.65);
          const ang = this.swirlAngle[i] + sElapsed * this.swirlSpeed[i] * 1.35;
          const rad = this.swirlRad[i] * swirlGrow;
          const curlX = Math.sin(this.py[i] * 0.012 + t * 2.1) * 28;
          const curlY = Math.cos(this.px[i] * 0.012 - t * 1.9) * 24;

          targetX = cx + Math.cos(ang) * rad + curlX;
          targetY = cy + Math.sin(ang) * rad * 0.82 + curlY;

          const ax = (targetX - this.px[i]) * 16;
          const ay = (targetY - this.py[i]) * 16;
          this.vx[i] = (this.vx[i] + ax * safeDt) * Math.exp(-5.0 * safeDt);
          this.vy[i] = (this.vy[i] + ay * safeDt) * Math.exp(-5.0 * safeDt);
          this.px[i] += this.vx[i] * safeDt;
          this.py[i] += this.vy[i] * safeDt;
        } else if (isPortrait) {
          // Morph outward from center into portrait, then standby->text
          let holdInSwirl = false;
          if (r === ROLE_PORTRAIT) {
            const localT = t - tl.swirlEnd - this.delay[i] * 0.75;
            if (localT < 0) {
              holdInSwirl = true;
            } else {
              // Lock crisp onto sampled photo coordinates so facial details stay razor-sharp
              targetX = this.tx[i];
              targetY = this.ty[i];
            }
          } else if (r === ROLE_NAME) {
            const localT = t - tl.nameAppearAt - this.delay[i] * 0.65;
            if (localT < 0) {
              targetX = this.standbyX[i] + Math.sin(t * 0.7 + this.twinklePhase[i]) * 6;
              targetY = this.standbyY[i] + Math.cos(t * 0.6 + this.twinklePhase[i]) * 5;
            } else {
              targetX = this.tx[i];
              targetY = this.ty[i];
            }
          } else if (r === ROLE_GREETING) {
            const localT = t - tl.greetingAppearAt - this.delay[i] * 0.65;
            if (localT < 0) {
              targetX = this.standbyX[i] + Math.sin(t * 0.7 + this.twinklePhase[i]) * 6;
              targetY = this.standbyY[i] + Math.cos(t * 0.6 + this.twinklePhase[i]) * 5;
            } else {
              targetX = this.tx[i];
              targetY = this.ty[i];
            }
          } else if (r === ROLE_AGE) {
            const localT = t - tl.ageAppearAt - this.delay[i] * 0.5;
            if (localT < 0) {
              targetX = this.standbyX[i];
              targetY = this.standbyY[i];
            } else {
              targetX = this.tx[i];
              targetY = this.ty[i];
            }
          } else {
            // Extra sky stars drift calmly into sky
            targetX = this.tx[i] + Math.sin(t * 0.45 + this.twinklePhase[i]) * 3;
            targetY = this.ty[i] + Math.cos(t * 0.40 + this.twinklePhase[i]) * 3;
          }

          if (holdInSwirl) {
            const ang = this.swirlAngle[i] + (t - tl.sphereEnd) * this.swirlSpeed[i] * 1.1;
            const rad = this.swirlRad[i] * 1.12;
            targetX = cx + Math.cos(ang) * rad;
            targetY = cy + Math.sin(ang) * rad * 0.85;
            const ax = (targetX - this.px[i]) * 14;
            const ay = (targetY - this.py[i]) * 14;
            this.vx[i] = (this.vx[i] + ax * safeDt) * Math.exp(-5.0 * safeDt);
            this.vy[i] = (this.vy[i] + ay * safeDt) * Math.exp(-5.0 * safeDt);
            this.px[i] += this.vx[i] * safeDt;
            this.py[i] += this.vy[i] * safeDt;
          } else {
            const ax = (targetX - this.px[i]) * springK;
            const ay = (targetY - this.py[i]) * springK;
            this.vx[i] = (this.vx[i] + ax * safeDt) * damping;
            this.vy[i] = (this.vy[i] + ay * safeDt) * damping;
            this.px[i] += this.vx[i] * safeDt;
            this.py[i] += this.vy[i] * safeDt;
          }
        }
      }

      // Finale confetti dot shower
      this.cfActive = !reducedMotion && t >= tl.finaleCardAt;
      if (this.cfActive) {
        const cfCount = Math.floor(this.confettiCount * this.qualityScale);
        for (let i = 0; i < cfCount; i++) {
          this.cfX[i] += (this.cfVx[i] + Math.sin(t * 2.2 + this.cfPhase[i]) * 18) * safeDt;
          this.cfY[i] += this.cfVy[i] * safeDt;
          if (this.cfY[i] > vh + 12) {
            this.cfY[i] = -14;
            this.cfX[i] = hash01(i + Math.floor(t * 7), 41) * vw;
          }
        }
      }
    }

    draw(ctx, sky, t, portraitDotFade, reducedMotion) {
      if (this.count === 0) return;

      const tl = this.config.timeline;
      const isSphere = !reducedMotion && t >= tl.streamEnd && t < tl.sphereEnd;
      const isSwirl = !reducedMotion && t >= tl.sphereEnd && t < tl.swirlEnd;
      const isStream = !reducedMotion && t < tl.streamEnd;
      const glowScale = this.config.glowScale * (this.qualityScale < 0.8 ? 0.85 : 1.0);

      // Sphere projection helpers for depth-based brightness & dot sizing
      const rotY = (t - tl.streamEnd) * 0.58;
      const cosY = Math.cos(rotY);
      const sinY = Math.sin(rotY);
      const tiltX = 0.24;
      const cosT = Math.cos(tiltX);
      const sinT = Math.sin(tiltX);

      const isPhotoColor = this.config.colorMode === 'photo' && sky.photoSprites;
      const palette = sky.paletteSprites;

      const order = this.drawOrder;
      const total = this.count;
      const agePulse = 1 + 0.16 * Math.sin(t * 3.8);

      ctx.save();
      ctx.globalCompositeOperation = 'source-over';

      // Fade dots in cleanly on reduced-motion start
      const introFade = reducedMotion ? clamp(t / 1.4, 0, 1) : 1;

      for (let k = 0; k < total; k++) {
        // Keep ALL portrait and text dots intact; only trim extra ambient sky stars if quality drops
        const i = order[k];
        const r = this.role[i];
        if (this.qualityScale < 0.8 && r === ROLE_STAR && (k & 1) === 1) {
          continue;
        }

        const x = this.px[i];
        const y = this.py[i];
        if (x < -24 || x > this.vw + 24 || y < -24 || y > this.vh + 24) continue;

        let size = this.baseSize[i];
        let alpha = this.baseAlpha[i] * introFade;

        if (isStream) {
          size = (this.vw < this.config.mobileBreakpoint ? 1.1 : 1.35);
          alpha = 0.75 + 0.25 * Math.sin(t * 4.5 + this.twinklePhase[i]);
        } else if (isSphere) {
          const x0 = this.spX[i];
          const y0 = this.spY[i];
          const z0 = this.spZ[i];
          const rz1 = -x0 * sinY + z0 * cosY;
          const rz = y0 * sinT + rz1 * cosT; // -1 (back) to +1 (front)
          const depth = (rz + 1) * 0.5;
          size = (this.vw < this.config.mobileBreakpoint ? 0.85 : 1.1) * (0.58 + 0.85 * depth);
          alpha = 0.22 + 0.78 * depth;
        } else if (isSwirl) {
          size = (this.vw < this.config.mobileBreakpoint ? 1.0 : 1.25) * (0.7 + 0.4 * Math.sin(t * 3.0 + this.twinklePhase[i]));
          alpha = 0.48 + 0.45 * Math.sin(t * 3.4 + this.twinklePhase[i]);
        } else {
          // Portrait & typography phase
          if (r === ROLE_PORTRAIT) {
            const tw = 0.93 + 0.07 * Math.sin(t * 2.4 + this.twinklePhase[i]);
            alpha *= tw * portraitDotFade;
          } else if (r === ROLE_NAME) {
            if (t < tl.nameAppearAt) {
              alpha = 0.35 + 0.22 * Math.sin(t * 2.2 + this.twinklePhase[i]);
              size *= 0.78;
            } else {
              const settle = clamp((t - tl.nameAppearAt) / 1.1, 0, 1);
              alpha *= (0.45 + 0.55 * settle) * (0.90 + 0.10 * Math.sin(t * 3.0 + this.twinklePhase[i]));
            }
          } else if (r === ROLE_GREETING) {
            if (t < tl.greetingAppearAt) {
              alpha = 0.32 + 0.20 * Math.sin(t * 2.0 + this.twinklePhase[i]);
              size *= 0.76;
            } else {
              const settle = clamp((t - tl.greetingAppearAt) / 1.1, 0, 1);
              alpha *= (0.45 + 0.55 * settle) * (0.92 + 0.08 * Math.sin(t * 2.8 + this.twinklePhase[i]));
            }
          } else if (r === ROLE_AGE) {
            if (t < tl.ageAppearAt) {
              alpha = 0.30;
              size *= 0.72;
            } else {
              size *= agePulse;
              alpha *= 0.90 + 0.10 * Math.sin(t * 3.8);
            }
          } else {
            // Extra sky stars twinkle gently
            alpha *= 0.65 + 0.35 * Math.sin(t * 1.9 + this.twinklePhase[i]);
          }
        }

        if (alpha <= 0.02) continue;

        const rad = size * glowScale;
        const bucket = this.colorBucket[i];
        const usePhotoBucket = isPhotoColor && r === ROLE_PORTRAIT && !isStream && !isSphere && !isSwirl;
        const sprite = usePhotoBucket
          ? sky.photoSprites.get(bucket)
          : (palette[bucket % palette.length] || palette[0]);
        ctx.globalAlpha = alpha > 1 ? 1 : alpha;
        ctx.drawImage(sprite, x - rad, y - rad, rad * 2, rad * 2);
      }

      // Draw finale confetti dot shower
      if (this.cfActive) {
        const cfCount = Math.floor(this.confettiCount * this.qualityScale);
        const palette = sky.paletteSprites;
        for (let i = 0; i < cfCount; i++) {
          const flutter = 0.55 + 0.45 * Math.sin(t * 5.4 + this.cfPhase[i]);
          ctx.globalAlpha = 0.38 + 0.52 * flutter;
          const r = this.cfSize[i] * 2.2;
          const sp = palette[this.cfColor[i] % palette.length];
          ctx.drawImage(sp, this.cfX[i] - r, this.cfY[i] - r, r * 2, r * 2);
        }
      }

      ctx.globalAlpha = 1;
      ctx.restore();
    }
  }

  DroneShow.Particles = {
    DroneParticleSystem,
  };
})(window);
