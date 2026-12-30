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
replaceOnce('        this.validatePromptViewport = snapshot => snapshot.policy === VIEWPORT_POLICY.HANDHELD_LANDSCAPE\n            && this.loginContainer && !booted ? validateBootPrompt(snapshot, this.loginContainer) : "valid";',
    `        this.validatePromptViewport = snapshot => {
            if (!this.loginContainer || booted) return "valid";
            if (snapshot.policy === VIEWPORT_POLICY.XR_BROWSER)
                return xrWelcomePlan ? validateXRBrowserWelcome(xrWelcomePlan,
                    { hello: helloWrap, logo: jamosWrap, controls: controlsWrap, stage: stageWrap }) : "xr-browser-welcome-uncommitted";
            return snapshot.policy === VIEWPORT_POLICY.HANDHELD_LANDSCAPE
                ? validateBootPrompt(snapshot, this.loginContainer) : "valid";
        };`);
replaceOnce('window.__JAMOS_VIEWPORT_REPORT__ = () => ({ ...viewportCoordinator.report,',
    'installXRBrowserLayout({ request: requestWebPresentation, active: isXRBrowserWebFlatSurfaceActive });\nwindow.__JAMOS_VIEWPORT_REPORT__ = () => ({ ...viewportCoordinator.report,');
// Resolve all anchors before writing either output.
copyFileSync(resolve(preview, 'preview-overrides/xr-browser-layout.mjs'), resolve(source, 'site/src/XRBrowserLayout.mjs'));
writeFileSync(path, main);
