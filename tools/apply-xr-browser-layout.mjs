import { readFileSync, writeFileSync, copyFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

// Fail closed on source drift. Only the preview's assembled output is edited.
const preview = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const source = resolve(process.argv[2] ?? 'source');
const path = resolve(source, 'site/src/main.js');
let main = readFileSync(path, 'utf8');
const replaceOnce = (before, after) => {
    if (main.split(before).length !== 2) throw new Error('XR Browser integration anchor is missing or ambiguous: ' + before.slice(0, 100));
    main = main.replace(before, after);
};
main = 'import { XR_BROWSER_LAYOUT_CSS, commitXRBrowserWelcome, validateXRBrowserWelcome, commitXRBrowserShell, installXRBrowserLayout } from "./XRBrowserLayout.mjs?v=xr-layout-1";\n' + main;
replaceOnce('return usesBrowserVerticalLayout() && advanceWebPresentation();',
    'return (usesBrowserVerticalLayout() || isXRBrowserWebFlatSurfaceActive()) && advanceWebPresentation();');
replaceOnce('function isDomUiAllowed() {\n    return !xrModeGate.isXR();\n}', `function syncXRBrowserCursorOwnershipBoundary(reason = 'cursor-ownership-boundary') {
    const mode = (() => { try { return String(xrModeGate.getMode()); } catch { return 'web'; } })();
    const immersive = mode === 'xr-vr' || mode === 'xr-ar';
    const transition = xrSessionPhase === 'entry' || xrSessionPhase === 'immersed'
        || (xrSessionPhase === 'exit' && immersive);
    const suppress = immersive || transition;
    const cursorNodes = [document.getElementById('custom-cursor'), document.getElementById('cursor-canvas')].filter(Boolean);
    const magnifierNodes = Array.from(document.querySelectorAll('.jamos-magnifier-root'));
    if (suppress) {
        try { magnifyingGlassCursor?.setActive?.(false); } catch { }
        try { magnifyingGlassCursor?.setRuntimeSuspended?.(true); } catch { }
        try { cursorSystem?.setExternalCursorVisualOwnerActive?.(false); } catch { }
        try { cursorSystem?.setTrailOriginOverride?.(null, null); } catch { }
        try { cursorSystem?.setVisible?.(false); } catch { }
        try { mouseWaterRippleEffect?.setEnabled?.(false); } catch { }
        try { mouseWaterRippleEffect?.setVisible?.(false); } catch { }
        try { mouseWaterRippleEffect?.setInteractionEnabled?.(false); } catch { }
        try { mouseWaterRippleEffect?.clearMagnifierLens?.(); } catch { }
        for (const node of [...cursorNodes, ...magnifierNodes]) {
            try {
                if (!node.dataset.jamosImmersiveCursorSuppressed) {
                    node.dataset.jamosImmersiveCursorSuppressed = 'true';
                    node.dataset.jamosImmersiveCursorPreviousVisibility = node.style.visibility || '';
                    node.dataset.jamosImmersiveCursorPreviousDisplay = node.style.display || '';
                }
                node.style.visibility = 'hidden';
                if (node.classList.contains('jamos-magnifier-root')) node.style.display = 'none';
            } catch { }
        }
        document.body.dataset.jamosWebCursorOwner = 'immersive-suppressed';
    }
    else {
        for (const node of [...cursorNodes, ...magnifierNodes]) {
            try {
                if (node.dataset.jamosImmersiveCursorSuppressed !== 'true') continue;
                node.style.visibility = node.dataset.jamosImmersiveCursorPreviousVisibility || '';
                node.style.display = node.dataset.jamosImmersiveCursorPreviousDisplay || '';
                delete node.dataset.jamosImmersiveCursorSuppressed;
                delete node.dataset.jamosImmersiveCursorPreviousVisibility;
                delete node.dataset.jamosImmersiveCursorPreviousDisplay;
            } catch { }
        }
        document.body.dataset.jamosWebCursorOwner = mode === 'xr-browser-web' ? 'xr-browser-web' : 'web';
    }
    document.body.dataset.jamosCursorBoundaryReason = String(reason);
}
let xrBrowserCursorBoundaryEventsInstalled = false;
function installXRBrowserCursorBoundaryEvents() {
    if (xrBrowserCursorBoundaryEventsInstalled) return;
    xrBrowserCursorBoundaryEventsInstalled = true;
    const sync = event => syncXRBrowserCursorOwnershipBoundary(event?.type || 'cursor-boundary-event');
    ['jamos:mode-change', 'jamos:xr-mode-change', 'jamos:xr-session-phase-change',
        'jamos:xr-ownership-transition', 'visibilitychange', 'pageshow'].forEach(type => {
        try { window.addEventListener(type, sync, { passive: true }); } catch { }
    });
    syncXRBrowserCursorOwnershipBoundary('cursor-boundary-installed');
}
installXRBrowserCursorBoundaryEvents();
function isDomUiAllowed() {
    return !xrModeGate.isXR();
}`);
replaceOnce('function usesBrowserVerticalLayout() {\n    return !xrModeGate.isXR() && !isXRBrowserWebSurfacePolicyActive()\n        && (layout === "rail" || layout === "grid");\n}',
    'function usesBrowserVerticalLayout() {\n    // XR Browser is a flat browser surface. It uses the measured browser rail/grid\n    // Y solver; only true immersive AR/VR uses the separate XR world presenter.\n    return !xrModeGate.isXR() && (layout === "rail" || layout === "grid");\n}');
replaceOnce('xrModeGate.setMode(immersiveMode);',
    "xrModeGate.setMode(immersiveMode);\n    syncXRBrowserCursorOwnershipBoundary('immersive-mode-committed');");
replaceOnce("body.classList.remove('jamos-xr-browser-web-active');\n        xrModeGate.setMode('web');",
    "body.classList.remove('jamos-xr-browser-web-active');\n        xrModeGate.setMode('web');\n        syncXRBrowserCursorOwnershipBoundary('web-mode-committed');");
replaceOnce('cursorSystem?.setVisible?.(cursorParams.visible !== false);',
    "cursorSystem?.setVisible?.(cursorParams.visible !== false);\n        syncXRBrowserCursorOwnershipBoundary('browser-owner-restore');");
replaceOnce("function applyXRBrowserWebShellFit(reason = 'xr-browser-web-shell-fit') {\n    const active = isXRBrowserWebFlatSurfaceActive();",
    "function applyXRBrowserWebShellFit(reason = 'xr-browser-web-shell-fit') {\n    const active = isXRBrowserWebFlatSurfaceActive();\n    commitXRBrowserShell({ active, snapshot: getWebLayoutViewport(), reason });");
// Its existing horizontal fit and input policy stay intact. Vertical geometry
// belongs to scoped CSS variables, including when this helper runs after boot.
replaceOnce('        const css = `\n      .boot-login-ui,', '        const css = `${XR_BROWSER_LAYOUT_CSS}\n      .boot-login-ui,');
replaceOnce('        const commitWelcomeScreenLayout = (snapshot) => {\n            const bootLayout = getBootLayout(snapshot);',
    `        let xrWelcomePlan = null;
        const commitWelcomeScreenLayout = (snapshot) => {
            if (snapshot.policy === VIEWPORT_POLICY.XR_BROWSER && this.loginContainer && !booted) {
                xrWelcomePlan = commitXRBrowserWelcome({ snapshot, root: this.loginContainer,
                    title: titleEl, hello: helloWrap, helloContent: helloHeaderContent,
                    logo: jamosWrap, logoHost, controls: controlsWrap, stage: stageWrap,
                    ripple, helloFx: helloWelcomeFx, logoFx, biosPresenter,
                    visualViewport: window.visualViewport, artworkAspect: welcomeHeaderAspect });
                biosDiagnostics.xrBrowserLayout = xrWelcomePlan;
                return true;
            }
            const bootLayout = getBootLayout(snapshot);`);
replaceOnce('            requestAnimationFrame(() => {\n                requestAnimationFrame(() => {\n                    this.loginContainer?.classList.add("visible");\n                });\n            });',
    '            requestAnimationFrame(() => {\n                requestAnimationFrame(() => {\n                    try {\n                        const initialWelcomeSnapshot = readJamOSViewport();\n                        if (initialWelcomeSnapshot.policy === VIEWPORT_POLICY.XR_BROWSER && !booted) {\n                            xrWelcomePlan = commitXRBrowserWelcome({ snapshot: initialWelcomeSnapshot, root: this.loginContainer,\n                                title: titleEl, hello: helloWrap, helloContent: helloHeaderContent,\n                                logo: jamosWrap, logoHost, controls: controlsWrap, stage: stageWrap,\n                                ripple, helloFx: helloWelcomeFx, logoFx, biosPresenter,\n                                visualViewport: window.visualViewport, artworkAspect: welcomeHeaderAspect });\n                            biosDiagnostics.xrBrowserLayout = xrWelcomePlan;\n                        }\n                    }\n                    catch { }\n                    this.loginContainer?.classList.add("visible");\n                });\n            });');
replaceOnce('        this.validatePromptViewport = snapshot => snapshot.policy === VIEWPORT_POLICY.HANDHELD_LANDSCAPE\n            && this.loginContainer && !booted ? validateBootPrompt(snapshot, this.loginContainer) : "valid";',
    `        this.validatePromptViewport = snapshot => {
            if (!this.loginContainer || booted) return "valid";
            if (snapshot.policy === VIEWPORT_POLICY.XR_BROWSER)
                return xrWelcomePlan ? validateXRBrowserWelcome(xrWelcomePlan,
                    { hello: helloWrap, logo: jamosWrap, controls: controlsWrap, stage: stageWrap }) : "xr-browser-welcome-uncommitted";
            return snapshot.policy === VIEWPORT_POLICY.HANDHELD_LANDSCAPE
                ? validateBootPrompt(snapshot, this.loginContainer) : "valid";
        };`);
replaceOnce('        }\n        try {\n            applyResolvedXRLayoutSnapshot();\n        }\n        catch { }\n        ensureZenithExpanders(r);',
    '        }\n        if (isXRBrowserWebSurfacePolicyActive() && !xrModeGate.isXR() && rail?.length) {\n            try {\n                commitXRBrowserCardAnchorNow("rail-construction");\n            }\n            catch { }\n        }\n        try {\n            applyResolvedXRLayoutSnapshot();\n        }\n        catch { }\n        ensureZenithExpanders(r);');
replaceOnce('function syncBrowserRouteAnchors() {\n    const commit = usesBrowserVerticalLayout() ? requestWebPresentation : restoreLegacyRouteAnchors;\n    commit();\n}',
    'function commitXRBrowserCardAnchorNow(reason = "xr-browser-card-anchor") {\n    if (!isXRBrowserWebSurfacePolicyActive() || xrModeGate.isXR() || !rail?.length) return false;\n    const snapshot = getWebLayoutViewport();\n    commitWebCardAnchor(snapshot);\n    rail.object3d.position.y = scrollState.currentWorldY = scrollState.targetWorldY;\n    return true;\n}\n\nfunction syncBrowserRouteAnchors() {\n    if (commitXRBrowserCardAnchorNow("route-anchor")) return;\n    const commit = usesBrowserVerticalLayout() ? requestWebPresentation : restoreLegacyRouteAnchors;\n    commit();\n}');
replaceOnce('window.__JAMOS_VIEWPORT_REPORT__ = () => ({ ...viewportCoordinator.report,',
    'installXRBrowserLayout({ request: requestWebPresentation, active: isXRBrowserWebFlatSurfaceActive });\nwindow.__JAMOS_VIEWPORT_REPORT__ = () => ({ ...viewportCoordinator.report,');
// Resolve all anchors before writing either output.
copyFileSync(resolve(preview, 'preview-overrides/xr-browser-layout.mjs'), resolve(source, 'site/src/XRBrowserLayout.mjs'));
writeFileSync(path, main);
