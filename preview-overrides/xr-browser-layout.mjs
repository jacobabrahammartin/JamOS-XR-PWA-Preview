// #region Geometry contracts — CSS pixels, independent of camera/buffer pixels
const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));
const finite = (n, fallback = 0) => Number.isFinite(n) ? n : fallback;
export function resolveXRBrowserBounds(snapshot, visual = null) {
    const scaleIsOne = Math.abs(finite(visual?.scale, 1) - 1) < .01;
    const left = scaleIsOne ? Math.max(0, finite(visual?.offsetLeft)) : 0;
    const top = scaleIsOne ? Math.max(0, finite(visual?.offsetTop)) : 0;
    const right = Math.min(snapshot.width, left + (scaleIsOne ? finite(visual?.width, snapshot.width) : snapshot.width));
    const bottom = Math.min(snapshot.height, top + (scaleIsOne ? finite(visual?.height, snapshot.height) : snapshot.height));
    return Object.freeze({ left, top, right, bottom, width: Math.max(1, right - left), height: Math.max(1, bottom - top) });
}

export function resolveXRBrowserWelcome(bounds, { titleHeight = 28, controlsHeight = 120, artworkAspect = 17.7 } = {}) {
    const inset = clamp(bounds.width * .02, 12, 24);
    const width = Math.min(1100, Math.max(1, bounds.width - inset * 2));
    const preferredGap = clamp(bounds.height * .018, 10, 20);
    const helloWidth = Math.min(960, width);
    const preferredHelloHeight = Math.max(32, Math.min(bounds.height * .14, helloWidth / artworkAspect + 16));
    const preferredLogoHeight = clamp(bounds.height * .13, 48, 112);
    const logoWidth = Math.min(width * .68, 580);
    const title = { top: bounds.top + inset, height: Math.max(24, titleHeight) };
    const minimumGap = 6;
    const minimumStageHeight = 48;
    const titleBottom = title.top + title.height;
    const contentStart = titleBottom + preferredGap;
    const available = Math.max(1, bounds.bottom - inset - contentStart);
    const safeControlsHeight = Math.max(72, finite(controlsHeight, 120));
    const visualHeight = preferredHelloHeight + preferredLogoHeight;
    const gapBudget = minimumGap * 3;
    const minimumVisualHeight = Math.max(1, available - safeControlsHeight - minimumStageHeight - gapBudget);
    const visualScale = clamp(minimumVisualHeight / visualHeight, .42, 1);
    const gap = available >= visualHeight + safeControlsHeight + minimumStageHeight + preferredGap * 3
        ? preferredGap
        : minimumGap;
    const helloHeight = preferredHelloHeight * visualScale;
    const logoHeight = preferredLogoHeight * visualScale;
    const remainingForControlsAndStage = Math.max(1, bounds.bottom - inset - (contentStart + helloHeight + gap + logoHeight + gap));
    const controlsHeightResolved = Math.min(safeControlsHeight,
        Math.max(64, remainingForControlsAndStage - minimumStageHeight - gap));
    const hello = { top: contentStart, width: helloWidth, height: helloHeight };
    const logo = { top: hello.top + hello.height + gap, width: logoWidth, height: logoHeight };
    const controls = { top: logo.top + logo.height + gap, width: Math.min(width, 340), height: controlsHeightResolved };
    const stageTop = controls.top + controls.height + gap;
    const stage = { top: stageTop, width, height: Math.max(1, bounds.bottom - inset - stageTop) };
    return Object.freeze({ bounds, width, inset, gap, title, hello, logo, controls, stage,
        contentBottom: stage.top + stage.height + inset, visualScale, scroll: false });
}

export function validateXRBrowserWelcome(plan, nodes = null) {
    const bands = [plan.title, plan.hello, plan.logo, plan.controls, plan.stage];
    return bands.slice(1).some((band, index) => band.top < bands[index].top + bands[index].height + plan.gap - .5)
        ? 'xr-browser-welcome-band-overlap'
        : bands.some(band => !Number.isFinite(band.top) || !(band.height > 0))
            ? 'xr-browser-welcome-invalid-geometry'
            : nodes && [nodes.hello, nodes.logo, nodes.controls, nodes.stage].some((node, i) =>
                getComputedStyle(node).display !== 'none'
                && Math.abs(node.offsetTop - (bands[i + 1].top - plan.bounds.top)) > 2)
                ? 'xr-browser-welcome-position-overwritten' : 'valid';
}
// #endregion

// #region Scoped presentation — animations retain ownership of transforms
export const XR_BROWSER_LAYOUT_CSS = `
html[data-jamos-xr-layout="active"] body:not(.jamos-search-card-rail-active):not(.modal-active):not(.so-system-overview-open) .title:not([data-jamos-welcome-header]) {
  top: var(--xr-title-top) !important;
  max-width: var(--xr-chrome-width) !important;
}
html[data-jamos-xr-layout="active"] body:not(.jamos-search-card-rail-active):not(.modal-active):not(.so-system-overview-open) #media-player-root {
  top: var(--xr-media-top) !important;
  max-width: var(--xr-chrome-width) !important;
}
html[data-jamos-xr-layout="active"] body:not(.jamos-search-card-rail-active):not(.modal-active):not(.so-system-overview-open) #playlist-ui-root {
  top: var(--xr-playlist-top) !important;
  max-width: var(--xr-chrome-width) !important;
}
html[data-jamos-xr-layout="active"] body:not(.booting):not(.jamos-search-card-rail-active):not(.modal-active):not(.so-system-overview-open) #badge-gif {
  top: var(--xr-badge-top) !important;
}
html[data-jamos-xr-layout="active"] :is(#ops-btn,#a11y-btn) { top: var(--xr-utility-top) !important; }
html[data-jamos-xr-layout="active"] #main-hud { bottom: var(--xr-hud-bottom) !important; }
html[data-jamos-xr-layout="active"] .title[data-jamos-welcome-header] {
  width: var(--xr-welcome-title-width) !important; max-width: var(--xr-welcome-title-width) !important;
  font-size: clamp(14px,1.7vw,20px); line-height: 1.35;
}
.boot-login-ui[data-welcome-xr="active"] {
  overflow: hidden; overscroll-behavior: none;
  transform: translate(-50%, 0) scale(1) !important;
  transform-origin: 50% 0%;
}
.boot-login-ui[data-welcome-xr="active"].bios-active {
  top: var(--boot-bios-center) !important;
  transform: translate(-50%, -50%) scale(1) !important;
  transform-origin: 50% 50%;
}
.boot-login-ui[data-welcome-xr="active"] > :is(.boot-hello-wrap,.boot-jamos-wrap,.boot-controls-wrap,.boot-stage-wrap) {
  position: absolute; margin: 0; flex: none;
}
.boot-login-ui[data-welcome-xr="active"] .boot-stage-wrap { overflow: hidden; }
.boot-login-ui[data-welcome-xr="active"] > .boot-bios-wrap {
  position: absolute; left: 50%; top: 50%; transform: translate(-50%,-50%);
}
`;

export function commitXRBrowserWelcome({ snapshot, root, title, hello, helloContent, logo, logoHost, controls, stage, ripple,
    helloFx, logoFx, biosPresenter, visualViewport, artworkAspect }) {
    const bounds = resolveXRBrowserBounds(snapshot, visualViewport);
    const width = Math.min(1100, Math.max(1, bounds.width - clamp(bounds.width * .02, 12, 24) * 2));
    document.documentElement.style.setProperty('--xr-welcome-title-width', width + 'px');
    title?.setAttribute('data-jamos-welcome-header', 'active');
    // Reserve the full title before typing starts, including a possible second line.
    const titleReserve = Math.ceil(40 * clamp(bounds.width * .017, 14, 20) * .65 / width)
        * clamp(bounds.width * .017, 14, 20) * 1.35;
    const plan = resolveXRBrowserWelcome(bounds, { titleHeight: Math.max(title?.offsetHeight || 0, titleReserve),
        controlsHeight: controls.offsetHeight || 120, artworkAspect });
    root.dataset.welcomeXr = 'active';
    root.dataset.welcomeHandheld = 'false';
    Object.assign(root.style, { left: `${bounds.left + bounds.width / 2}px`, top: `${bounds.top}px`,
        width: width + 'px', maxWidth: width + 'px', height: bounds.height + 'px', gap: '0px' });
    root.style.transform = 'translate(-50%, 0) scale(1)';
    root.style.transformOrigin = '50% 0%';
    root.style.setProperty('--boot-bios-center', `${bounds.top + bounds.height / 2}px`);
    root.style.setProperty('--boot-bios-handoff-offset-y', '0px');
    root.style.setProperty('--boot-bios-logo-size', `${Math.round(Math.min(320, width * .54, bounds.height * .46))}px`);
    title?.style.setProperty('--jamos-welcome-title-top', `${plan.title.top}px`);
    helloContent && (helloContent.style.top = '0px');
    [[hello, plan.hello], [logo, plan.logo], [controls, plan.controls], [stage, plan.stage]].forEach(([node, band]) => {
        Object.assign(node.style, { top: `${band.top - bounds.top}px`, left: `${(width - band.width) / 2}px`,
            width: band.width + 'px', maxWidth: band.width + 'px', marginTop: '0px' });
        node !== controls && (node.style.height = band.height + 'px');
    });
    logoHost.style.transform = 'scale(1)';
    if (ripple) {
        const w = Math.round(plan.stage.width), h = Math.round(plan.stage.height);
        const changed = ripple.setSize(w, h, { fitEntrance: true, poolWidthPx: w * .82 });
        Object.assign(ripple.domElement.style, { width: w + 'px', height: h + 'px', left: '50%', top: '50%',
            transform: 'translate(-50%,-50%)' });
        changed && !ripple.isStarted && ripple.prewarm();
    }
    helloFx?.resize(); logoFx?.resize();
    biosPresenter?.resize() && biosPresenter.renderOnce();
    return plan;
}
// #endregion

// #region Measured shell bands and finite event lifecycle
const collapsedHeights = new WeakMap();
const get = id => document.getElementById(id);
const height = node => node && getComputedStyle(node).display !== 'none' && getComputedStyle(node).visibility !== 'hidden'
    ? node.offsetHeight : 0;
let resizeObserver;
let mutationObserver;
let requestLayout;
let isActive;
const observed = new Set();
export function installXRBrowserLayout({ request, active }) {
    requestLayout = request; isActive = active;
    const schedule = () => {
        if (isActive()) requestLayout();
        else commitXRBrowserShell({ active: false });
    };
    resizeObserver = new ResizeObserver(schedule);
    mutationObserver = new MutationObserver(records => {
        records.some(record => record.type === 'childList' || record.target === document.body
            || record.target.matches?.('#media-player-root,#playlist-ui-root,.title,#main-hud')) && schedule();
    });
    ['media-player-layout','jamos:playlist-expanded','jamos:playlist-collapsed','jamos:boot-sequence-complete',
        'jamos:section-enter','jamos:section-exit','jamos:search-workspace-ownership','jamos:xr-session-phase-change','pageshow']
        .forEach(type => window.addEventListener(type, schedule, { passive: true }));
    window.visualViewport?.addEventListener('resize', schedule, { passive: true });
    window.visualViewport?.addEventListener('scroll', schedule, { passive: true });
    document.fonts?.addEventListener('loadingdone', schedule);
}

export function commitXRBrowserShell({ active, snapshot, reason }) {
    const html = document.documentElement;
    if (!active) {
        delete html.dataset.jamosXrLayout;
        resizeObserver?.disconnect(); mutationObserver?.disconnect(); observed.clear();
        return;
    }
    html.dataset.jamosXrLayout = 'active';
    mutationObserver?.observe(document.body, { subtree: true, childList: true, attributes: true,
        attributeFilter: ['class','hidden','data-mp-state','data-jamos-player-entered'] });
    const bounds = resolveXRBrowserBounds(snapshot, window.visualViewport);
    const gap = 8, inset = 16;
    const utilities = [get('a11y-btn'),get('ops-btn')];
    const utilityHeight = Math.max(...utilities.map(height), 0);
    const media = get('media-player-root');
    const control = media?.querySelector(media.dataset.mpState === 'expanded' ? '.mp-full-controls' : '.mp-mini-controls');
    const mediaTop = bounds.top + inset + utilityHeight + (utilityHeight ? gap : 0);
    // Account for the player's intrinsic control offset rather than its animation rect.
    const mediaOffset = control && media ? control.getBoundingClientRect().top - media.getBoundingClientRect().top : 0;
    const playlistTop = mediaTop + height(control) + gap;
    const playlist = get('playlist-ui-root');
    const playlistHeight = height(playlist);
    playlist && !playlist.classList.contains('expanded') && collapsedHeights.set(playlist, playlistHeight);
    const compactHeight = playlist ? (collapsedHeights.get(playlist) ?? height(playlist.querySelector('.pl-handle'))) : 0;
    const titleTop = playlistTop + compactHeight + gap;
    const title = document.querySelector('.title');
    const badge = get('badge-gif');
    const badgeWidth = badge?.offsetWidth || 132;
    const titleBottom = titleTop + (title?.offsetHeight || 24);
    const orb = window.__JAMOS_TTS_ORB__;
    const orbHeight = orb?.object3d?.visible === true || orb?.visible === true ? 72 : 0;
    const badgeTop = titleBottom + gap + orbHeight - badgeWidth * (100 / 250);
    const properties = { '--xr-utility-top': bounds.top + inset, '--xr-media-top': mediaTop - mediaOffset,
        '--xr-playlist-top': playlistTop, '--xr-title-top': titleTop, '--xr-badge-top': badgeTop,
        '--xr-hud-bottom': snapshot.height - bounds.bottom + inset, '--xr-chrome-width': Math.min(680, bounds.width - inset * 2) };
    Object.entries(properties).forEach(([key,value]) => {
        const next = value + 'px';
        html.style.getPropertyValue(key) !== next && html.style.setProperty(key, next);
    });
    [...utilities,media,control,playlist,get('main-hud'),title,badge].filter(Boolean).forEach(node => {
        if (observed.has(node) || !resizeObserver) return;
        observed.add(node); resizeObserver.observe(node);
    });
    const canvas = get('app')?.getBoundingClientRect();
    const report = { reason, bounds, titleTop, playlistTop, mediaTop, compactPlaylistHeight: compactHeight,
        canvas: canvas && { left: canvas.left, top: canvas.top, width: canvas.width, height: canvas.height } };
    window.__JAMOS_XR_BROWSER_LAYOUT_REPORT__ = () => ({ ...report,
        input: window.__JAMOS_INPUT_OWNERSHIP_REPORT__?.() ?? null,
        alignment: window.__JAMOS_XR_BROWSER_WEB_INPUT_ALIGNMENT_REPORT__?.('layout-validation') ?? null });
}
// #endregion
