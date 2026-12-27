/*
 * JamOS XR PWA Preview only — measured portrait chrome coordinator.
 *
 * This coordinator is event-driven. It does not run a frame loop, replace the
 * source player, replace the playlist, or alter the source rail. It writes one
 * small set of CSS variables after real layout or navigation changes.
 */

(() => {
  'use strict';

  // #region Presentation contracts
  const SELECTORS = Object.freeze({
    media: '#media-player-root',
    a11y: '#a11y-btn',
    ops: '#ops-btn',
    fullControls: '.mp-full-controls',
    miniControls: '.mp-mini-controls',
    playlist: '#playlist-ui-root',
    playlistHandle: '.pl-handle',
    title: '.title:not([data-jamos-welcome-header])',
    badge: '#badge-gif',
    activator: '#jamos-search-card-rail-open'
  });

  const VARIABLES = Object.freeze({
    audioTop: '--jamos-pwa-portrait-audio-top',
    playlistTop: '--jamos-pwa-portrait-playlist-top',
    titleTop: '--jamos-pwa-portrait-title-top',
    badgeTop: '--jamos-pwa-portrait-badge-top',
    activatorLeft: '--jamos-pwa-portrait-activator-left',
    activatorTop: '--jamos-pwa-portrait-activator-top'
  });

  const CONFIG = Object.freeze({
    // Mini mode sits directly below the utility buttons. Expanded mode keeps
    // the authored expanded-player band and lets the stack grow naturally.
    audioLiftMiniPx: 14,
    audioLiftExpandedPx: 0,
    miniPlayerGapPx: 2,
    audioToPlaylistGapPx: 2,
    playlistToTitleGapPx: 4,
    titleToLogoGapPx: 12,
    logoToCardGapPx: 12,
    orbSlotHeightPx: 72,
    badgeVisibleTopRatio: 100 / 250,
    badgeVisibleBottomRatio: 144 / 250,
    activatorControlWidthPx: 44,
    activatorControlGapPx: 8,
    viewportInsetPx: 6,
    authoredAudioTopFallbackPx: 56,
    collapsedPlaylistFallbackPx: 24,
    settleDelayMs: 420
  });

  const state = {
    active: false,
    scheduled: false,
    lastSignature: '',
    lastFrame: null,
    resizeObserver: null,
    mutationObserver: null,
    observed: new Set(),
    collapsedPlaylistHeight: Number.NaN,
    settleTimer: 0
  };
  // #endregion

  // #region Safe geometry primitives
  const clamp = (value, minimum, maximum) => Math.min(maximum, Math.max(minimum, value));

  const readNumber = (value, fallback = Number.NaN) => {
    const number = Number.parseFloat(value);
    return Number.isFinite(number) ? number : fallback;
  };

  const readComputedVariable = (element, name, fallback = Number.NaN) => {
    if (!element || !name) return fallback;
    try {
      return readNumber(getComputedStyle(element).getPropertyValue(name), fallback);
    } catch {
      return fallback;
    }
  };

  const setVariable = (element, name, value) => {
    if (!element || !name || !Number.isFinite(value)) return;
    const next = (Math.round(value * 100) / 100) + 'px';
    if (element.style.getPropertyValue(name) !== next)
      element.style.setProperty(name, next);
  };

  const validRect = rect => !!rect
    && Number.isFinite(rect.left)
    && Number.isFinite(rect.top)
    && Number.isFinite(rect.width)
    && Number.isFinite(rect.height)
    && rect.width > 0
    && rect.height > 0;

  const getViewport = () => {
    const visual = window.visualViewport;
    return Object.freeze({
      width: Math.max(1, Number(visual?.width || window.innerWidth)),
      height: Math.max(1, Number(visual?.height || window.innerHeight))
    });
  };

  const isPortraitPresentation = () => document.documentElement.dataset.jamosWebOrientation === 'portrait'
    && !document.body?.classList.contains('booting');

  const get = selector => {
    try {
      return document.querySelector(selector);
    } catch {
      return null;
    }
  };

  const getPlayerControl = media => {
    if (!media) return null;
    const selector = media.dataset.mpState === 'expanded'
      ? SELECTORS.fullControls
      : SELECTORS.miniControls;
    return media.querySelector(selector)
      || media.querySelector(SELECTORS.fullControls)
      || media.querySelector(SELECTORS.miniControls);
  };

  const getRailFrame = () => {
    const rail = window.__JAMOS_CARDRAIL__ || window.__JAMOS_RAIL__;
    const camera = window.__JAMOS_CAMERA__;

    if (!rail || typeof rail.getCardFramePageRect !== 'function')
      return state.lastFrame;

    try {
      const focusedIndex = typeof rail.getFocusedIndex === 'function'
        ? rail.getFocusedIndex()
        : Math.round(Number(rail.index) || 0);
      const result = rail.getCardFramePageRect(focusedIndex, camera);
      const raw = result?.rect || result;

      // CardRail returns { x, y, w, h }; normalize it before validation so the
      // Home card uses the same card-frame anchor as every other section.
      const frame = raw ? Object.freeze({
        left: Number(raw.left ?? raw.x),
        top: Number(raw.top ?? raw.y),
        width: Number(raw.width ?? raw.w),
        height: Number(raw.height ?? raw.h)
      }) : null;

      if (!validRect(frame))
        return state.lastFrame;

      state.lastFrame = frame;
      return frame;
    } catch {
      return state.lastFrame;
    }
  };
  // #endregion

  // #region Measured portrait chrome resolution
  const resolveUtilityBottom = () => {
    const utilityRects = [get(SELECTORS.a11y), get(SELECTORS.ops)]
      .map(element => element?.getBoundingClientRect?.())
      .filter(rect => Number.isFinite(rect?.bottom) && rect.bottom > 0);
    return utilityRects.reduce((bottom, rect) => Math.max(bottom, rect.bottom), 0);
  };

  const resolveAudioTop = (media, control) => {
    const body = document.body;
    const peek = body?.classList.contains('jamos-search-interface-peek') === true;
    const expanded = media?.dataset.mpState === 'expanded';
    const sourceVariable = peek
      ? '--jamos-search-peek-audio-top'
      : '--jamos-portrait-audio-top';
    const authoredValue = readComputedVariable(
      body,
      sourceVariable,
      CONFIG.authoredAudioTopFallbackPx
    );
    const authoredTop = Number.isFinite(authoredValue)
      ? authoredValue
      : CONFIG.authoredAudioTopFallbackPx;

    // Peek mode has its own search/keyboard-owned chrome band. Expanded mode
    // retains the authored expanded location. Only the compact player is
    // re-based against the actual utility-button bottom edge.
    if (!peek && !expanded) {
      const controlRect = control?.getBoundingClientRect?.();
      const mediaRect = media?.getBoundingClientRect?.();
      const utilityBottom = resolveUtilityBottom();
      const controlOffset = Number.isFinite(controlRect?.top)
        && Number.isFinite(mediaRect?.top)
        ? controlRect.top - mediaRect.top
        : Number.NaN;

      if (utilityBottom > 0 && Number.isFinite(controlOffset)) {
        const desiredControlTop = utilityBottom + CONFIG.miniPlayerGapPx;
        return Math.max(0, desiredControlTop - controlOffset);
      }
    }

    const lift = expanded ? CONFIG.audioLiftExpandedPx : CONFIG.audioLiftMiniPx;
    return Math.max(0, authoredTop - lift);
  };

  const resolveActivatorPose = (frame, activator, viewport) => {
    if (!frame || !activator) return null;

    const size = Math.max(
      30,
      activator.offsetWidth || activator.getBoundingClientRect()?.width || 38
    );
    const inset = Math.max(8, frame.width * 0.025);
    const controlLeft = frame.left + frame.width - inset - CONFIG.activatorControlWidthPx;
    const centerX = clamp(
      controlLeft - CONFIG.activatorControlGapPx - size * 0.5,
      size * 0.5 + CONFIG.viewportInsetPx,
      viewport.width - size * 0.5 - CONFIG.viewportInsetPx
    );
    const top = clamp(
      frame.top - size - CONFIG.activatorControlGapPx,
      CONFIG.viewportInsetPx,
      viewport.height - size - CONFIG.viewportInsetPx
    );

    return Object.freeze({ centerX, top, size });
  };

  const resolveOrbVisibility = () => {
    try {
      const orb = window.__JAMOS_TTS_ORB__;
      if (orb?.object3d?.visible === true || orb?.visible === true)
        return true;
    } catch {
      // The orb is optional; absence is a valid state.
    }
    return false;
  };

  const resolveBadgeTop = (badge, frame, titleBottom, orbVisible) => {
    if (!badge || !frame || !Number.isFinite(titleBottom))
      return null;

    const measuredWidth = badge.getBoundingClientRect?.().width || 0;
    const width = Math.max(
      1,
      readNumber(badge.style.width, 0) || measuredWidth || badge.offsetWidth || 132
    );
    const visibleTop = width * CONFIG.badgeVisibleTopRatio;
    const visibleBottom = width * CONFIG.badgeVisibleBottomRatio;

    // The logo follows the card top, not the magnifier top. This keeps it
    // hovering directly above the card while the card-following activator
    // remains horizontally consistent across Home and every other section.
    const desiredTop = frame.top - CONFIG.logoToCardGapPx - visibleBottom;
    const clearanceTop = titleBottom
      + (orbVisible ? CONFIG.orbSlotHeightPx : 0)
      + CONFIG.titleToLogoGapPx
      - visibleTop;

    // The optional TTS orb owns the title-to-logo slot. If it is visible, the
    // logo can only move down from the clearance line; it may never move back
    // into the title or orb.
    return Math.max(0, desiredTop, clearanceTop);
  };

  const deactivate = () => {
    if (!state.active) return;

    state.active = false;
    state.lastSignature = '';
    state.lastFrame = null;
    state.collapsedPlaylistHeight = Number.NaN;
    Object.values(VARIABLES).forEach(name => {
      document.documentElement.style.removeProperty(name);
    });
    delete document.documentElement.dataset.jamosPwaPortraitChrome;
  };

  const syncPortraitChrome = () => {
    if (!isPortraitPresentation()) {
      deactivate();
      return;
    }

    const media = get(SELECTORS.media);
    const control = getPlayerControl(media);
    const playlist = get(SELECTORS.playlist);
    const title = get(SELECTORS.title);
    const badge = get(SELECTORS.badge);
    const activator = get(SELECTORS.activator);

    if (!media || !control || !playlist || !title || !badge || !activator)
      return;

    const viewport = getViewport();
    const frame = getRailFrame();
    const activatorPose = resolveActivatorPose(frame, activator, viewport);

    // Keep source positioning in charge until the card frame is available.
    // This prevents a transient route handoff from painting the activator at 0px.
    if (!activatorPose)
      return;

    const html = document.documentElement;
    const audioTop = resolveAudioTop(media, control);

    state.active = true;
    html.dataset.jamosPwaPortraitChrome = 'active';
    setVariable(html, VARIABLES.audioTop, audioTop);

    const audioRect = control.getBoundingClientRect();
    if (!validRect(audioRect))
      return;

    const playlistTop = audioRect.bottom + CONFIG.audioToPlaylistGapPx;
    setVariable(html, VARIABLES.playlistTop, playlistTop);

    const playlistRect = playlist.getBoundingClientRect();
    const playlistHeight = playlistRect.height > 0
      ? playlistRect.height
      : (playlist.querySelector(SELECTORS.playlistHandle)?.offsetHeight || 18);
    const playlistExpanded = playlist.classList.contains('expanded');

    // Capture only the compact playlist footprint. Opening the list must
    // never become part of the normal title stack; the expanded list is an
    // overlay surface that grows over the stationary section title.
    if (!playlistExpanded && playlistHeight > 0)
      state.collapsedPlaylistHeight = playlistHeight;

    const collapsedPlaylistHeight = Number.isFinite(state.collapsedPlaylistHeight)
      ? state.collapsedPlaylistHeight
      : CONFIG.collapsedPlaylistFallbackPx;
    const titleTop = playlistTop
      + collapsedPlaylistHeight
      + CONFIG.playlistToTitleGapPx;
    setVariable(html, VARIABLES.titleTop, titleTop);

    const titleHeight = Math.max(
      1,
      title.offsetHeight || title.getBoundingClientRect().height || 20
    );
    const titleBottom = titleTop + titleHeight;

    setVariable(html, VARIABLES.activatorLeft, activatorPose.centerX);
    setVariable(html, VARIABLES.activatorTop, activatorPose.top);

    const orbVisible = resolveOrbVisibility();
    const badgeTop = resolveBadgeTop(badge, frame, titleBottom, orbVisible);
    if (Number.isFinite(badgeTop))
      setVariable(html, VARIABLES.badgeTop, badgeTop);

    const signature = [
      audioTop,
      playlistTop,
      playlistHeight,
      collapsedPlaylistHeight,
      playlistExpanded ? 1 : 0,
      titleTop,
      activatorPose.centerX,
      activatorPose.top,
      badgeTop,
      orbVisible ? 1 : 0
    ].map(value => Number.isFinite(value)
      ? Math.round(value * 10) / 10
      : 'na').join('|');

    if (signature === state.lastSignature)
      return;

    state.lastSignature = signature;
    window.dispatchEvent(new CustomEvent('jamos:pwa-portrait-chrome-change', {
      detail: Object.freeze({
        audioTop,
        playlistTop,
        playlistHeight,
        collapsedPlaylistHeight,
        playlistExpanded,
        titleTop,
        activator: activatorPose,
        badgeTop,
        orbVisible
      })
    }));
  };
  // #endregion

  // #region Event-driven lifecycle
  const schedule = () => {
    if (state.scheduled) return;
    state.scheduled = true;
    requestAnimationFrame(() => {
      state.scheduled = false;
      syncPortraitChrome();
    });
  };

  const observeElements = () => {
    if (typeof ResizeObserver === 'function' && !state.resizeObserver)
      state.resizeObserver = new ResizeObserver(() => schedule());

    const elements = [
      SELECTORS.media,
      SELECTORS.fullControls,
      SELECTORS.miniControls,
      SELECTORS.playlist,
      SELECTORS.playlistHandle,
      SELECTORS.title,
      SELECTORS.badge,
      SELECTORS.activator
    ].map(get).filter(Boolean);

    elements.forEach(element => {
      if (state.observed.has(element)) return;
      state.observed.add(element);
      state.resizeObserver?.observe(element);
    });
  };

  const handleInteraction = () => {
    observeElements();
    schedule();
    window.clearTimeout(state.settleTimer);
    state.settleTimer = window.setTimeout(schedule, CONFIG.settleDelayMs);
  };

  const install = () => {
    if (state.mutationObserver || window.__JAMOS_PWA_PORTRAIT_CHROME__)
      return;

    if (typeof MutationObserver === 'function') {
      state.mutationObserver = new MutationObserver(records => {
        const relevant = records.some(record => record.type === 'childList'
          || [
            'class',
            'data-jamos-web-orientation',
            'data-mp-state',
            'data-interface-peek',
            'data-layout',
            'data-manual-wheel',
            'hidden'
          ].includes(record.attributeName));

        if (relevant) {
          observeElements();
          schedule();
        }
      });

      state.mutationObserver.observe(document.documentElement, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: [
          'class',
          'data-jamos-web-orientation',
          'data-mp-state',
          'data-interface-peek',
          'data-layout',
          'data-manual-wheel',
          'hidden'
        ]
      });
    }

    [
      'media-player-layout',
      'jamos:playlist-collapsed',
      'jamos:playlist-expanded',
      'jamos:search-peek-chrome-change',
      'jamos:search-workspace-ownership',
      'jamos:portrait-layout-tuning',
      'jamos:section-enter',
      'jamos:section-exit',
      'jamos:more-menu-select',
      'jamos:projects-subdir-entered',
      'jamos:projects-subdir-exited'
    ].forEach(type => window.addEventListener(type, handleInteraction, { passive: true }));

    ['pointerup', 'touchend', 'wheel'].forEach(type => {
      window.addEventListener(type, handleInteraction, { passive: true });
    });

    window.addEventListener('resize', handleInteraction, { passive: true });
    window.addEventListener('orientationchange', handleInteraction, { passive: true });
    window.visualViewport?.addEventListener('resize', handleInteraction, { passive: true });
    window.visualViewport?.addEventListener('scroll', handleInteraction, { passive: true });
    window.addEventListener('hashchange', handleInteraction, { passive: true });
    window.addEventListener('load', handleInteraction, { once: true, passive: true });

    observeElements();
    schedule();
    window.setTimeout(handleInteraction, 160);
    window.setTimeout(handleInteraction, 520);

    window.__JAMOS_PWA_PORTRAIT_CHROME__ = Object.freeze({
      sync: handleInteraction,
      report: () => Object.freeze({
        active: state.active,
        signature: state.lastSignature,
        portrait: isPortraitPresentation(),
        audioTop: readComputedVariable(document.documentElement, VARIABLES.audioTop),
        playlistTop: readComputedVariable(document.documentElement, VARIABLES.playlistTop),
        titleTop: readComputedVariable(document.documentElement, VARIABLES.titleTop),
        badgeTop: readComputedVariable(document.documentElement, VARIABLES.badgeTop),
        activatorLeft: readComputedVariable(document.documentElement, VARIABLES.activatorLeft),
        activatorTop: readComputedVariable(document.documentElement, VARIABLES.activatorTop),
        cardFrame: state.lastFrame
      })
    });
  };
  // #endregion

  install();
})();
