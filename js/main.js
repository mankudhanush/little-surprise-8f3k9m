/**
 * Birthday Drone Light Show — Master Controller, Timeline & Configuration
 * Edit the CONFIG object below to customize names, message, photo, colors, and timings.
 */
(function (global) {
  'use strict';

  /** =========================================================================
   *  CONFIG — Every tunable setting in one place
   *  ========================================================================= */
  const CONFIG = {
    // --- Personalization ---
    sisterName: 'Pravali', // Shown in glowing dots & birthday message
    age: '', // Optional age turning (e.g. '16'), or leave '' to omit
    senderName: 'Manku', // Signature on final card
    message:
      'When no one was there for me, you were.\n' +
      'In my lowest days, when I felt lost,\n' +
      'you stayed with me and held me up.\n' +
      'I will never forget your help.\n\n' +
      'Whatever happens in life,\n' +
      'whatever the situation,\n' +
      'I will always be there for you,\n' +
      'just like you were there for me.\n\n' +
      'I love you Akki, always.',
    typingSpeedMs: 45, // Handwriting/typewriter speed in ms per character

    // --- Media ---
    photoPath: 'WhatsApp Image 2026-12-10 at 14.11.23.jpeg',
    useEmbeddedPhotoData: true, // Uses assets/photo-data.js automatically if present (works via file://)
    musicPath: 'assets/music.mp3', // Optional royalty-free music file
    enableMusic: true, // Set false to skip loading assets/music.mp3
    musicVolume: 0.55,
    musicFadeInSeconds: 2.6,

    // --- Sky & Palette ---
    skyTop: '#060412', // Deep midnight indigo-navy
    skyMid: '#12092e', // Night violet-navy
    skyHorizon: '#25114a', // Deep purple horizon
    horizonGlow: 'rgba(154, 78, 224, 0.24)',
    moonColor: '#fff6e6',
    starCount: 130,

    // Color mode for portrait dots: 'photo' (accurate original colors), 'warm', or 'mono'
    colorMode: 'photo',
    dotColors: {
      warmWhite: '#fffaf0',
      peach: '#ffc69d',
      gold: '#ffd87a',
      rose: '#ffadc2',
    },
    fireworkColors: ['#fff5dc', '#ffbc8a', '#ffd56b', '#ff8fb1', '#c29eff', '#9df0ff'],

    // --- Particle Counts & Dot Appearance ---
    maxParticlesMobile: 7500,
    maxParticlesDesktop: 11500,
    mobileBreakpoint: 768,
    dotBaseSizeMobile: 1.05,
    dotBaseSizeDesktop: 1.28,
    glowScale: 1.55, // Crisp tight LED dot sprite radius multiplier (no shadowBlur used)
    glowAlpha: 0.42,
    extraStarRatio: 0.07, // Extra standby drones that settle as twinkling stars
    confettiCount: 92,

    // --- Photo-to-Dots Tuning ---
    portraitWidthRatioMobile: 0.68,
    portraitWidthRatioDesktop: 0.31,
    portraitMaxWidthPx: 410,
    portraitMaxHeightRatioMobile: 0.37, // Leaves generous room for cursive Happy Birthday + name above finale card
    portraitMaxHeightRatioDesktop: 0.43,
    portraitCenterYMobile: 0.305,
    portraitCenterYDesktop: 0.32,
    photoSampleStep: 0, // 0 = adaptive step targeting maxParticles; >0 = manual grid step
    photoGridMode: 'hex', // 'hex' or 'square'
    photoContrast: 1.12,
    photoGamma: 0.90,
    edgeBoost: 0.14, // Gentle edge clarity on eyes, lips & hairline without hotspot blotches
    bgRemovalSensitivity: 0.24, // Border/wall color distance tolerance
    bgLuminanceThreshold: 0, // 0 = auto border-matte; set >0 (e.g. 0.14) for dark studio backdrops
    hairRimStrength: 0.14, // Keeps dark wavy hair visible against night sky
    vignetteInner: 0.62,
    vignetteOuter: 0.98,
    cropFocusY: 0.40, // Keeps head framed well during cover-crop

    // --- Timeline (in seconds, ~35s total) ---
    timeline: {
      streamEnd: 4.0, // 0-4s: drones stream in from lower-left
      sphereEnd: 9.0, // 4-9s: rotating 3D Fibonacci sphere
      swirlEnd: 12.0, // 9-12s: dissolving swirl cloud
      portraitCaptionEnd: 18.2, // "Meet the birthday star" fades out before greeting arrives
      greetingAppearAt: 18.6, // "HAPPY BIRTHDAY" forms in dots first
      nameAppearAt: 20.8, // [SISTER_NAME] forms in dots after greeting
      ageAppearAt: 22.6, // Optional [AGE] pulses in dots
      fireworksStartAt: 12.5, // Edge fireworks start framing the portrait
      finaleCardAt: 26.0, // Glassy birthday message card fades in
      grandVolleyAt: 27.6, // Grand firework volley + confetti dot shower
      interactiveAt: 33.5, // Show Replay/Mute + tap sky to launch fireworks
      totalDuration: 35.0,
    },

    // --- Fireworks & Behavior Flags ---
    showIntroCaptions: false, // Set true to show "Your brother at 2am" / "And somehow..." intro captions
    fireworkInterval: 1.65,
    fireworkVolleyCount: 6,
    fireworkScale: 1.0,
    revealRealPhoto: false, // Default false: smoothly dissolves dots into original photo in finale if true
    enableAdaptiveQuality: true,
    fpsDropThreshold: 45,
    fpsDropDuration: 2.0,
    maxDpr: 2,
  };

  /** =========================================================================
   *  Application State
   *  ========================================================================= */
  const DroneShow = global.DroneShow || {};
  const { SkyBackdrop, makeGlowSprite } = DroneShow.Sky;
  const { loadPhotoImage, computePortraitRect, samplePortrait } = DroneShow.PhotoSampler;
  const { sampleBirthdayText } = DroneShow.TextSampler;
  const { DroneParticleSystem } = DroneShow.Particles;
  const { FireworksSystem } = DroneShow.Fireworks;

  const canvas = document.getElementById('sky-canvas');
  const ctx = canvas.getContext('2d', { alpha: false });

  const startScreen = document.getElementById('start-screen');
  const startHeading = document.getElementById('start-heading');
  const startSub = document.getElementById('start-sub');
  const startBtn = document.getElementById('start-btn');
  const errorBox = document.getElementById('error-box');

  const captionBox = document.getElementById('caption-box');
  const captionMain = document.getElementById('caption-main');
  const captionSub = document.getElementById('caption-sub');

  const finaleCard = document.getElementById('finale-card');
  const finaleHeading = document.getElementById('finale-heading');
  const finaleMessage = document.getElementById('finale-message');
  const finaleSign = document.getElementById('finale-sign');
  const finaleActions = document.getElementById('finale-actions');
  const replayBtn = document.getElementById('replay-btn');
  const finaleMuteBtn = document.getElementById('finale-mute-btn');
  const topMuteBtn = document.getElementById('top-mute-btn');
  const wishHint = document.getElementById('wish-hint');

  const debugPanel = document.getElementById('debug-panel');
  const debugStats = document.getElementById('debug-stats');
  const debugPhotoToggle = document.getElementById('debug-photo-toggle');

  const searchParams = new URLSearchParams(global.location.search);
  const isDebugMode = searchParams.get('debug') === '1';
  const reducedMotionQuery = global.matchMedia('(prefers-reduced-motion: reduce)');
  let reducedMotion = reducedMotionQuery.matches;

  let vw = 0;
  let vh = 0;
  let dpr = 1;
  let loadedImg = null;
  let lastPortraitSample = null;
  let realPhotoOverlayCanvas = null;

  const sky = new SkyBackdrop(CONFIG);
  const particles = new DroneParticleSystem(CONFIG);
  const fireworks = new FireworksSystem(CONFIG, makeGlowSprite);

  // Playback state
  let isStarted = false;
  let isReady = false;
  let elapsed = 0;
  let bgClock = 0;
  let lastRafTs = 0;
  let activeCaptionKey = '';
  let finaleShown = false;
  let actionsShown = false;
  let interactiveEnabled = false;

  // FPS & Adaptive Quality state
  let fpsFrameCount = 0;
  let fpsAccum = 0;
  let currentFps = 60;
  let lowFpsAccum = 0;
  let debugAccum = 0;

  // Audio state
  let audioEl = null;
  let audioReady = false;
  let isMuted = false;
  let musicFadeProgress = 0;

  // Finale card typewriter state
  const CARD_FADE_MS = 850;
  let typeSegments = [];
  let typingPhase = 'idle'; // 'idle' | 'fading_in' | 'typing' | 'done'
  let cardFadeElapsedMs = 0;
  let typeSegIdx = 0;
  let typeCharIdx = 0;
  let typingAccumMs = 0;
  let nextCharDelayMs = 0;

  /** =========================================================================
   *  DOM Text Setup & Audio Helpers
   *  ========================================================================= */
  function splitGraphemes(str) {
    if (typeof Intl !== 'undefined' && typeof Intl.Segmenter === 'function') {
      const seg = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
      return Array.from(seg.segment(str), (s) => s.segment);
    }
    return Array.from(str);
  }

  function createTypewriterSlot(el, fullText, inlineWrap) {
    el.textContent = '';
    const wrap = document.createElement('span');
    wrap.className = inlineWrap ? 'type-wrap type-wrap-inline' : 'type-wrap';

    const reserve = document.createElement('span');
    reserve.className = 'type-reserve';
    reserve.textContent = fullText;

    const live = document.createElement('span');
    live.className = 'type-live';
    live.setAttribute('aria-hidden', 'true');

    const textSpan = document.createElement('span');
    textSpan.className = 'type-text';

    const cursor = document.createElement('span');
    cursor.className = 'type-cursor hidden';

    live.appendChild(textSpan);
    live.appendChild(cursor);
    wrap.appendChild(reserve);
    wrap.appendChild(live);
    el.appendChild(wrap);

    return {
      text: fullText,
      graphemes: splitGraphemes(fullText),
      textSpan,
      cursor,
    };
  }

  function initPersonalText() {
    const cleanName = (CONFIG.sisterName || 'you').trim();
    startHeading.textContent = `Something for you, ${cleanName}...`;

    const headingText = `Happy Birthday, ${cleanName} ! 🎂`;
    const bodyText = CONFIG.message;
    const signText = `- ${CONFIG.senderName}`;

    typeSegments = [
      createTypewriterSlot(finaleHeading, headingText, false),
      createTypewriterSlot(finaleMessage, bodyText, false),
      createTypewriterSlot(finaleSign, signText, true),
    ];

    if (reducedMotion) {
      completeTypingInstant();
    } else {
      resetTypingText();
    }
  }

  function resetTypingText() {
    typingPhase = 'idle';
    cardFadeElapsedMs = 0;
    typeSegIdx = 0;
    typeCharIdx = 0;
    typingAccumMs = 0;
    nextCharDelayMs = 0;
    for (let i = 0; i < typeSegments.length; i++) {
      const seg = typeSegments[i];
      seg.textSpan.textContent = '';
      seg.cursor.classList.add('hidden');
      seg.cursor.classList.remove('is-done');
    }
  }

  function completeTypingInstant() {
    typingPhase = 'done';
    for (let i = 0; i < typeSegments.length; i++) {
      const seg = typeSegments[i];
      seg.textSpan.textContent = seg.text;
      seg.cursor.classList.add('hidden');
      seg.cursor.classList.remove('is-done');
    }
  }

  function startTyping() {
    if (typingPhase === 'typing' || typingPhase === 'done') return;
    if (reducedMotion) {
      completeTypingInstant();
      return;
    }
    typingPhase = 'typing';
    typeSegIdx = 0;
    typeCharIdx = 0;
    typingAccumMs = 0;
    nextCharDelayMs = 0;
    if (typeSegments.length > 0) {
      typeSegments[0].cursor.classList.remove('hidden', 'is-done');
    }
  }

  function stepTypewriter(dt) {
    if (typingPhase === 'fading_in') {
      cardFadeElapsedMs += dt * 1000;
      if (cardFadeElapsedMs >= CARD_FADE_MS) {
        startTyping();
      }
      return;
    }

    if (typingPhase !== 'typing') return;

    typingAccumMs += dt * 1000;
    while (typingAccumMs >= nextCharDelayMs && typingPhase === 'typing') {
      typingAccumMs -= nextCharDelayMs;
      const seg = typeSegments[typeSegIdx];
      if (!seg) {
        typingPhase = 'done';
        break;
      }

      if (typeCharIdx < seg.graphemes.length) {
        const prevCh = typeCharIdx > 0 ? seg.graphemes[typeCharIdx - 1] : '';
        const ch = seg.graphemes[typeCharIdx];
        typeCharIdx++;
        seg.textSpan.textContent += ch;

        let delay = CONFIG.typingSpeedMs;
        if (ch === '.' || ch === ',' || ch === '!' || ch === '?') {
          delay += 400;
        } else if (ch === '\n' && prevCh !== '\n' && prevCh !== '.') {
          delay += 400;
        }
        nextCharDelayMs = delay;
      }

      if (typeCharIdx >= seg.graphemes.length) {
        if (typeSegIdx < typeSegments.length - 1) {
          seg.cursor.classList.add('hidden');
          typeSegIdx++;
          typeCharIdx = 0;
          typeSegments[typeSegIdx].cursor.classList.remove('hidden', 'is-done');
          nextCharDelayMs = CONFIG.typingSpeedMs + 400;
        } else {
          typingPhase = 'done';
          seg.cursor.classList.add('is-done');
        }
      }
    }
  }

  function showFriendlyError(type, detail) {
    startBtn.classList.add('hidden');
    startSub.classList.add('hidden');
    errorBox.classList.remove('hidden');

    if (type === 'SECURITY_ERROR') {
      errorBox.innerHTML =
        '<strong>Browser blocked photo pixels on file://</strong><br>' +
        'Run a local server in this folder, or generate <code>assets/photo-data.js</code> so double-clicking works:' +
        '<code>python3 -m http.server 8000</code>' +
        '<code>npx serve .</code>' +
        '<code>node scripts/make-photo-data.js</code>';
    } else {
      errorBox.innerHTML =
        '<strong>Photo could not be loaded</strong><br>' +
        `Check that <code>${escapeHtml(CONFIG.photoPath)}</code> exists in the project folder.` +
        (detail ? `<br><small>${escapeHtml(detail)}</small>` : '');
    }
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
  }

  function initOptionalAudio() {
    if (!CONFIG.enableMusic || !CONFIG.musicPath) return;
    try {
      const el = new Audio();
      el.loop = true;
      el.preload = 'metadata';
      el.volume = 0;

      el.addEventListener('canplaythrough', () => {
        audioReady = true;
        topMuteBtn.classList.remove('hidden');
        finaleMuteBtn.classList.remove('hidden');
        updateMuteUI();
      });

      el.addEventListener('error', () => {
        audioReady = false;
        topMuteBtn.classList.add('hidden');
        finaleMuteBtn.classList.add('hidden');
      });

      el.src = CONFIG.musicPath;
      audioEl = el;
    } catch (_) {
      audioReady = false;
    }
  }

  function startAudioWithFade() {
    if (!audioEl || !audioReady) return;
    try {
      audioEl.muted = isMuted;
      audioEl.volume = 0;
      musicFadeProgress = 0;
      const p = audioEl.play();
      if (p && typeof p.catch === 'function') {
        p.catch(() => { });
      }
    } catch (_) { }
  }

  function toggleMute() {
    isMuted = !isMuted;
    if (audioEl) {
      audioEl.muted = isMuted;
    }
    updateMuteUI();
  }

  function updateMuteUI() {
    const label = isMuted ? 'Sound off' : 'Sound on';
    topMuteBtn.querySelector('.mute-label').textContent = label;
    topMuteBtn.setAttribute('aria-pressed', String(isMuted));
    topMuteBtn.setAttribute('aria-label', isMuted ? 'Unmute background music' : 'Mute background music');

    finaleMuteBtn.textContent = isMuted ? 'Unmute' : 'Mute';
    finaleMuteBtn.setAttribute('aria-pressed', String(isMuted));
  }

  /** =========================================================================
   *  Layout & Sampling
   *  ========================================================================= */
  function buildRealPhotoMaskCanvas(img, sample) {
    if (!img || !sample) return null;
    const { rect, crop } = sample;
    const c = document.createElement('canvas');
    const w = Math.max(40, Math.round(rect.w));
    const h = Math.max(40, Math.round(rect.h));
    c.width = w;
    c.height = h;
    const rctx = c.getContext('2d');

    rctx.drawImage(img, crop.sx, crop.sy, crop.sw, crop.sh, 0, 0, w, h);

    // Apply soft elliptical vignette cutout strictly inside canvas bounds so edges never clip
    rctx.globalCompositeOperation = 'destination-in';
    rctx.save();
    rctx.translate(w * 0.5, h * 0.46);
    rctx.scale(1, h / w);
    const rx = w * 0.48;
    const g = rctx.createRadialGradient(0, 0, rx * 0.38, 0, 0, rx);
    g.addColorStop(0, 'rgba(0,0,0,1)');
    g.addColorStop(0.62, 'rgba(0,0,0,0.85)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    rctx.fillStyle = g;
    rctx.beginPath();
    rctx.arc(0, 0, rx, 0, Math.PI * 2);
    rctx.fill();
    rctx.restore();
    rctx.globalCompositeOperation = 'source-over';
    return c;
  }

  function rebuildScene(preserveMotion) {
    vw = Math.max(240, document.documentElement.clientWidth || global.innerWidth);
    vh = Math.max(320, document.documentElement.clientHeight || global.innerHeight);
    dpr = Math.min(global.devicePixelRatio || 1, CONFIG.maxDpr);

    canvas.width = Math.round(vw * dpr);
    canvas.height = Math.round(vh * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    sky.resize(vw, vh, dpr);
    fireworks.resize(vw, vh);

    if (!loadedImg) return;

    const isSmallScreen = vw < CONFIG.mobileBreakpoint || Math.min(vw, vh) < 560;
    const maxTotal = isSmallScreen ? CONFIG.maxParticlesMobile : CONFIG.maxParticlesDesktop;
    const textBudget = isSmallScreen ? 1050 : 1450;
    const portraitBudget = Math.max(1200, Math.round((maxTotal - textBudget) * (1 - CONFIG.extraStarRatio)));

    const portraitRect = computePortraitRect(vw, vh, loadedImg.naturalWidth, loadedImg.naturalHeight, CONFIG);
    const portraitSample = samplePortrait(loadedImg, portraitRect, portraitBudget, CONFIG);
    const textSample = sampleBirthdayText(vw, vh, portraitRect, textBudget, CONFIG);

    lastPortraitSample = portraitSample;
    realPhotoOverlayCanvas = CONFIG.revealRealPhoto ? buildRealPhotoMaskCanvas(loadedImg, portraitSample) : null;

    particles.buildFromSamples(portraitSample, textSample, vw, vh, preserveMotion);
  }

  /** =========================================================================
   *  Caption & Finale State Updates
   *  ========================================================================= */
  function setCaption(key, mainText, subText) {
    if (activeCaptionKey === key) return;
    activeCaptionKey = key;

    if (!mainText) {
      captionBox.classList.remove('is-visible');
      return;
    }

    captionBox.classList.remove('is-visible');
    // Force reflow cleanly so fade/slide animates when switching caption lines
    void captionBox.offsetWidth;
    captionMain.textContent = mainText;
    captionSub.textContent = subText || '';
    captionSub.classList.toggle('hidden', !subText);
    captionBox.classList.add('is-visible');
  }

  function updateTimelineUI(t) {
    const tl = CONFIG.timeline;

    if (reducedMotion) {
      if (t < 3.0) {
        setCaption('rm_intro', 'Meet the birthday star', '');
      } else {
        setCaption('none', '', '');
      }
      if (t >= 3.2 && !finaleShown) {
        showFinaleCard();
      }
      if (t >= 4.2 && !actionsShown) {
        showFinaleActions();
      }
      return;
    }

    if (CONFIG.showIntroCaptions && t >= 0.15 && t < tl.streamEnd - 0.15) {
      setCaption('stream', 'Your brother at 2am', "let's do something unnecessary..");
    } else if (CONFIG.showIntroCaptions && t >= tl.streamEnd + 0.25 && t < tl.sphereEnd - 0.2) {
      setCaption('sphere', 'And somehow...', 'it turned interesting..');
    } else if (t >= tl.swirlEnd + 0.3 && t < tl.portraitCaptionEnd) {
      setCaption('portrait', 'Meet the birthday star', '');
    } else {
      setCaption('none', '', '');
    }

    if (t >= tl.finaleCardAt && !finaleShown) {
      showFinaleCard();
    }
    if (t >= tl.interactiveAt && !actionsShown && (reducedMotion || typingPhase === 'done')) {
      showFinaleActions();
    }
  }

  function showFinaleCard() {
    finaleShown = true;
    if (reducedMotion) {
      completeTypingInstant();
    } else {
      resetTypingText();
      typingPhase = 'fading_in';
    }
    finaleCard.classList.remove('hidden');
    requestAnimationFrame(() => {
      finaleCard.classList.add('is-visible');
    });
  }

  function showFinaleActions() {
    actionsShown = true;
    interactiveEnabled = true;
    finaleActions.classList.remove('hidden');
    if (!reducedMotion) {
      wishHint.classList.remove('hidden');
    }
  }

  function resetShowUI() {
    activeCaptionKey = '';
    captionBox.classList.remove('is-visible');
    finaleShown = false;
    actionsShown = false;
    interactiveEnabled = false;
    finaleCard.classList.remove('is-visible');
    finaleCard.classList.add('hidden');
    finaleActions.classList.add('hidden');
    wishHint.classList.add('hidden');
    if (reducedMotion) {
      completeTypingInstant();
    } else {
      resetTypingText();
    }
  }

  /** =========================================================================
   *  Main Animation Loop
   *  ========================================================================= */
  function tick(ts) {
    requestAnimationFrame(tick);

    if (document.hidden) {
      lastRafTs = 0;
      return;
    }

    if (!lastRafTs) {
      lastRafTs = ts;
      return;
    }

    const rawDt = (ts - lastRafTs) / 1000;
    lastRafTs = ts;
    const dt = Math.min(rawDt, 0.05);
    bgClock += dt;

    // FPS & adaptive quality monitoring
    if (isStarted && rawDt > 0 && rawDt < 0.25) {
      fpsFrameCount++;
      fpsAccum += rawDt;
      if (fpsAccum >= 0.5) {
        currentFps = Math.round(fpsFrameCount / fpsAccum);
        fpsFrameCount = 0;
        fpsAccum = 0;

        if (CONFIG.enableAdaptiveQuality) {
          if (currentFps < CONFIG.fpsDropThreshold) {
            lowFpsAccum += 0.5;
            if (lowFpsAccum >= CONFIG.fpsDropDuration && particles.qualityScale > 0.55) {
              particles.qualityScale = particles.qualityScale > 0.8 ? 0.72 : 0.55;
              lowFpsAccum = 0;
            }
          } else {
            lowFpsAccum = Math.max(0, lowFpsAccum - 0.25);
          }
        }
      }
    }

    // Smooth music fade-in
    if (audioEl && audioReady && isStarted && !isMuted && musicFadeProgress < 1) {
      musicFadeProgress = Math.min(1, musicFadeProgress + dt / CONFIG.musicFadeInSeconds);
      try {
        audioEl.volume = CONFIG.musicVolume * musicFadeProgress;
      } catch (_) { }
    }

    // Advance show clock
    if (isStarted) {
      elapsed += dt;
      if (finaleShown) {
        stepTypewriter(dt);
      }
      updateTimelineUI(elapsed);
      particles.update(elapsed, dt, reducedMotion);
      fireworks.update(
        elapsed,
        dt,
        lastPortraitSample ? lastPortraitSample.rect : { x: 0, y: 0, w: vw, h: vh },
        particles.qualityScale,
        reducedMotion
      );
    }

    // Render frame
    const starRatio = isStarted ? particles.qualityScale : 1.0;
    sky.drawBackdrop(ctx, bgClock, starRatio);

    if (isStarted && isReady) {
      const tl = CONFIG.timeline;
      let portraitDotFade = 1;

      if (CONFIG.revealRealPhoto && elapsed >= tl.finaleCardAt && lastPortraitSample) {
        if (!realPhotoOverlayCanvas && loadedImg) {
          realPhotoOverlayCanvas = buildRealPhotoMaskCanvas(loadedImg, lastPortraitSample);
        }
        if (realPhotoOverlayCanvas) {
          const revealT = Math.min(1, (elapsed - tl.finaleCardAt) / 3.2);
          portraitDotFade = 1 - revealT * 0.78;
          ctx.save();
          ctx.globalAlpha = revealT * 0.90;
          ctx.drawImage(
            realPhotoOverlayCanvas,
            lastPortraitSample.rect.x + lastPortraitSample.shiftX,
            lastPortraitSample.rect.y
          );
          ctx.restore();
        }
      }

      particles.draw(ctx, sky, elapsed, portraitDotFade, reducedMotion);
      fireworks.draw(ctx, elapsed, particles.qualityScale);
    }

    // Debug HUD refresh (~4 Hz)
    if (isDebugMode) {
      debugAccum += dt;
      if (debugAccum >= 0.22) {
        debugAccum = 0;
        debugStats.textContent =
          `FPS: ${currentFps} | Dots: ${particles.count} (q=${particles.qualityScale.toFixed(2)}) | ` +
          `t=${elapsed.toFixed(1)}s | ${describePhase(elapsed)}`;
      }
    }
  }

  function describePhase(t) {
    const tl = CONFIG.timeline;
    if (!isStarted) return 'start';
    if (t < tl.streamEnd) return 'stream';
    if (t < tl.sphereEnd) return 'sphere';
    if (t < tl.swirlEnd) return 'swirl';
    if (t < Math.min(tl.greetingAppearAt, tl.nameAppearAt)) return 'portrait';
    if (t < tl.finaleCardAt) return 'text+portrait';
    return 'finale';
  }

  /** =========================================================================
   *  Events, Start, Replay & Debug Controls
   *  ========================================================================= */
  function beginShow() {
    if (!isReady) return;
    isStarted = true;
    elapsed = 0;
    resetShowUI();
    particles.resetForReplay();
    fireworks.reset();
    startScreen.classList.add('is-fading');
    startAudioWithFade();

    if (reducedMotion) {
      particles.snapToTime(CONFIG.timeline.ageAppearAt + 0.5);
    }
  }

  function replayShow() {
    if (!isReady) return;
    elapsed = 0;
    resetShowUI();
    particles.resetForReplay();
    fireworks.reset();
    if (reducedMotion) {
      particles.snapToTime(CONFIG.timeline.ageAppearAt + 0.5);
    }
  }

  function jumpToPhase(targetSeconds) {
    if (!isReady) return;
    if (!isStarted) {
      isStarted = true;
      startScreen.classList.add('is-fading');
    }
    resetShowUI();
    elapsed = targetSeconds;
    particles.snapToTime(targetSeconds);
    fireworks.reset();
    if (targetSeconds >= CONFIG.timeline.fireworksStartAt) {
      fireworks.nextAutoTime = targetSeconds + 0.2;
    }
    if (targetSeconds >= CONFIG.timeline.grandVolleyAt) {
      fireworks.volleyTriggered = false; // Trigger volley right away for preview
    }
    updateTimelineUI(targetSeconds);
  }

  function setupEvents() {
    startBtn.addEventListener('click', beginShow);
    replayBtn.addEventListener('click', replayShow);
    topMuteBtn.addEventListener('click', toggleMute);
    finaleMuteBtn.addEventListener('click', toggleMute);
    finaleCard.addEventListener('transitionend', (e) => {
      if (!document.hidden && e.target === finaleCard && e.propertyName === 'opacity' && typingPhase === 'fading_in') {
        startTyping();
      }
    });

    // Interactive "make a wish" tap fireworks after finale (or anytime after interactiveAt)
    canvas.addEventListener('pointerdown', (e) => {
      if (!isStarted || !interactiveEnabled || reducedMotion) return;
      const rect = canvas.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;
      fireworks.launchTo(x, y, null, CONFIG.fireworkScale * 1.05);
    });

    // Resize / orientation change: recompute layout & particle targets cleanly
    let resizeTimer = 0;
    function scheduleResize() {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => {
        rebuildScene(true);
      }, 90);
    }
    global.addEventListener('resize', scheduleResize);
    global.addEventListener('orientationchange', scheduleResize);

    // Pause cleanly on background tab
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        lastRafTs = 0;
        if (audioEl && audioReady && !audioEl.paused) {
          try { audioEl.pause(); } catch (_) { }
        }
      } else {
        lastRafTs = 0;
        if (audioEl && audioReady && isStarted && !isMuted) {
          try {
            const p = audioEl.play();
            if (p && p.catch) p.catch(() => { });
          } catch (_) { }
        }
      }
    });

    if (reducedMotionQuery && reducedMotionQuery.addEventListener) {
      reducedMotionQuery.addEventListener('change', (e) => {
        reducedMotion = e.matches;
        if (reducedMotion) {
          completeTypingInstant();
        }
      });
    }

    if (isDebugMode) {
      document.body.classList.add('is-debug');
      debugPanel.classList.remove('hidden');
      debugPanel.querySelectorAll('[data-jump]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const t = parseFloat(btn.getAttribute('data-jump')) || 0;
          jumpToPhase(t);
        });
      });
      debugPhotoToggle.addEventListener('click', () => {
        CONFIG.revealRealPhoto = !CONFIG.revealRealPhoto;
        debugPhotoToggle.textContent = `Photo: ${CONFIG.revealRealPhoto ? 'On' : 'Off'}`;
        if (CONFIG.revealRealPhoto && loadedImg && lastPortraitSample && !realPhotoOverlayCanvas) {
          realPhotoOverlayCanvas = buildRealPhotoMaskCanvas(loadedImg, lastPortraitSample);
        }
      });
    }
  }

  /** =========================================================================
   *  Bootstrap
   *  ========================================================================= */
  async function boot() {
    initPersonalText();
    setupEvents();
    initOptionalAudio();

    // Initial backdrop size right away so stars twinkle behind start screen
    rebuildScene(false);
    requestAnimationFrame(tick);

    try {
      const { img } = await loadPhotoImage(CONFIG);
      loadedImg = img;
      rebuildScene(false);
      isReady = true;

      // Optional quick jump parameter for testing/debugging (e.g. ?debug=1&jump=28)
      const jumpParam = searchParams.get('jump');
      if (isDebugMode && jumpParam !== null) {
        const jt = parseFloat(jumpParam);
        if (!Number.isNaN(jt)) {
          jumpToPhase(jt);
        }
      }
    } catch (err) {
      if (err && err.code === 'SECURITY_ERROR') {
        showFriendlyError('SECURITY_ERROR');
      } else {
        showFriendlyError('LOAD_ERROR', err ? err.message : '');
      }
    }
  }

  boot();
})(window);
