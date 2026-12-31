import {readFileSync,writeFileSync,copyFileSync} from 'node:fs';
import {resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const src=resolve(process.argv[2]??'source');
const mainPath=resolve(src,'site/src/main.js');
const cardPath=resolve(src,'site/src/CardRail.js');
const specs=[
  {
    "file": "main",
    "kind": "prepend",
    "after": "import { XRBrowserDiscreteNavigationGesture, resolveXRBrowserAxisPair } from './XRBrowserNavigationGesture.mjs?v=xr-browser-nav-1';\n"
  },
  {
    "file": "main",
    "kind": "replace",
    "before": "const xrWebControllerInputRuntime = {",
    "after": "const xrBrowserDiscreteNavigationGesture = new XRBrowserDiscreteNavigationGesture();\nconst suspendXRBrowserDiscreteNavigation = reason => xrBrowserDiscreteNavigationGesture.suspend(reason);\nconst xrWebControllerInputRuntime = {"
  },
  {
    "file": "main",
    "kind": "replace",
    "before": "function resetXRWebControllerNavTiming() {",
    "after": "function resetXRWebControllerNavTiming() {\n    suspendXRBrowserDiscreteNavigation('navigation-timing-reset');"
  },
  {
    "file": "main",
    "kind": "replace",
    "before": "    xrWebControllerInputRuntime.enabled = nextEnabled;\n    resetXRWebControllerNavTiming();",
    "after": "    xrWebControllerInputRuntime.enabled = nextEnabled;\n    // Ownership can be reasserted on each poll; do not discard the held gesture.\n    if (changed && !nextEnabled) rail?.clearXRBrowserFocusedIndex?.();\n    if (changed) resetXRWebControllerNavTiming();"
  },
  {
    "file": "main",
    "kind": "replace",
    "before": "    layout = next;\n    syncHandheldProjectGestureSurface();",
    "after": "    layout = next;\n    if (isXRBrowserWebRuntimeMode()) suspendXRBrowserDiscreteNavigation('layout-changed');\n    syncHandheldProjectGestureSurface();"
  },
  {
    "file": "main",
    "kind": "replace",
    "before": "    const snapshot = xrBrowserNavigationAuthority.getSnapshot();\n    const maxIndex = Math.max(0, length - 1);",
    "after": "    const snapshot = xrBrowserNavigationAuthority.getSnapshot();\n    if (isXRBrowserWebRuntimeMode() && (snapshot.route !== String(route ?? 'home')\n        || snapshot.layout !== layout || snapshot.length !== length)) {\n        suspendXRBrowserDiscreteNavigation('route-or-card-collection-changed');\n    }\n    const maxIndex = Math.max(0, length - 1);"
  },
  {
    "file": "main",
    "kind": "span",
    "before": "function resolveXRWebAxes(axes) {",
    "end": "\n// Developer-only diagnostics for strict Quest/HMD controller surface input.",
    "after": "function resolveXRWebAxes(axes, state) {\n    // Lock the controller's physical X/Y pair on its first meaningful motion.\n    const mapped = resolveXRBrowserAxisPair(axes, state?.axesProfile ?? null);\n    if (state && mapped.lockedPair) state.axesProfile = mapped.lockedPair;\n    return mapped;\n}"
  },
  {
    "file": "main",
    "kind": "replace",
    "before": "    state.connected = false;\n    state.axesX = 0;\n    state.axesY = 0;",
    "after": "    state.connected = false;\n    state.axesProfile = null;\n    state.axesX = 0;\n    state.axesY = 0;"
  },
  {
    "file": "main",
    "kind": "replace",
    "before": "        const thumbAxes = resolveXRWebAxes(gamepad.axes);",
    "after": "        const thumbAxes = resolveXRWebAxes(gamepad.axes, state);"
  },
  {
    "file": "main",
    "kind": "span",
    "before": "function resolveXRWebNavigationIntent(controller, layoutMode) {",
    "end": "\nfunction syncXRBrowserNavigationAuthority(",
    "after": "function resolveXRWebNavigationIntent(controller, layoutMode, allNeutral, now) {\n    return xrBrowserDiscreteNavigationGesture.sample({\n        hand: controller?.hand ?? null,\n        x: controller?.axesX ?? 0, y: controller?.axesY ?? 0,\n        layout: layoutMode, allNeutral, timeMs: now,\n    });\n}"
  },
  {
    "file": "main",
    "kind": "replace",
    "before": "    const existingMagnitude = existing ? Math.max(Math.abs(existing.axesX), Math.abs(existing.axesY)) : 0;",
    "after": "    const existingMagnitude = existing ? (layout === 'rail' ? Math.abs(existing.axesX) : Math.max(Math.abs(existing.axesX), Math.abs(existing.axesY))) : 0;"
  },
  {
    "file": "main",
    "kind": "replace",
    "before": "    const strongest = connected\n        .slice()\n        .sort((a, b) => Math.max(Math.abs(b.axesX), Math.abs(b.axesY)) - Math.max(Math.abs(a.axesX), Math.abs(a.axesY)))[0] ?? null;",
    "after": "    // Rail controller ownership uses horizontal magnitude only.\n    const magnitude = state => layout === 'rail' ? Math.abs(state.axesX)\n        : Math.max(Math.abs(state.axesX), Math.abs(state.axesY));\n    const strongest = connected.slice().sort((a, b) => magnitude(b) - magnitude(a))[0] ?? null;"
  },
  {
    "file": "main",
    "kind": "replace",
    "before": "    const direction = intent.axisX || intent.axisY;\n    if (!direction)\n        return;",
    "after": "    const direction = intent.leaseDirection;\n    if (!direction)\n        return;"
  },
  {
    "file": "main",
    "kind": "replace",
    "before": "    xrWebControllerInputRuntime.joystickLeaseHand = controller.hand;\n    xrWebControllerInputRuntime.joystickLeaseAxis = layout === 'grid'\n        ? (intent.axisX ? 'x' : 'y')\n        : intent.railSourceAxis;",
    "after": "    xrWebControllerInputRuntime.joystickLeaseHand = intent.sourceHand ?? controller.hand;\n    xrWebControllerInputRuntime.joystickLeaseAxis = intent.leaseAxis;"
  },
  {
    "file": "main",
    "kind": "replace",
    "before": "    if (firstAcquire) {\n        xrWebControllerInputRuntime.joystickLeaseStartedAtMs = now;",
    "after": "    if (firstAcquire) {\n        xrWebControllerInputRuntime.joystickStartHoverKey = makeXRWebHoverKey(\n            hoverSemanticToRailHit(xrWebControllerInputRuntime.hover));\n        xrWebControllerInputRuntime.postJoystickHoverBlockKey = null;\n        xrWebControllerInputRuntime.joystickLeaseStartedAtMs = now;"
  },
  {
    "file": "main",
    "kind": "replace",
    "before": "    // A ray that stayed parked on the old card must earn a fresh dwell after the",
    "after": "    // A stationary ray is not a new hover intent after stick navigation.\n    xrWebControllerInputRuntime.postJoystickHoverBlockKey = xrWebControllerInputRuntime.joystickStartHoverKey;\n    xrWebControllerInputRuntime.joystickStartHoverKey = null;\n    // A ray that stayed parked on the old card must earn a fresh dwell after the"
  },
  {
    "file": "main",
    "kind": "replace",
    "before": "function applyXRWebHoverParity(railBridge, hit, force = false) {\n    const now =",
    "after": "function applyXRWebHoverParity(railBridge, hit, force = false) {\n    if (isXRBrowserWebRuntimeMode() && !xrWebControllerInputRuntime.joystickLeaseActive\n        && xrWebControllerInputRuntime.postJoystickHoverBlockKey) {\n        const hoverKey = makeXRWebHoverKey(hit);\n        if (hoverKey === xrWebControllerInputRuntime.postJoystickHoverBlockKey) return;\n        xrWebControllerInputRuntime.postJoystickHoverBlockKey = null;\n    }\n    const now ="
  },
  {
    "file": "main",
    "kind": "replace",
    "before": "    const navIntent = navController\n        ? resolveXRWebNavigationIntent(navController, layout === 'grid' ? 'grid' : 'rail')\n        : null;\n    const hasJoystickNavigationIntent = !!navIntent && (!!navIntent.axisX || (layout === 'grid' && !!navIntent.axisY));\n    if (navController && navIntent && hasJoystickNavigationIntent) {\n        acquireXRBrowserWebJoystickLease(navController, navIntent, now);\n    }\n    else if (xrWebControllerInputRuntime.joystickLeaseActive && areXRWebControllerStatesNeutral(states)) {\n        releaseXRBrowserWebJoystickLease('neutral-return');\n    }",
    "after": "    const sticksNeutral = states.every(state => !state.connected ||\n        (Math.abs(state.axesX) <= 0.28 && Math.abs(state.axesY) <= 0.28));\n    // The OS may own grip to move the browser window; the page must never\n    // infer a navigation step from that gesture or a stale held stick.\n    const osGripActive = states.some(state => state.connected && state.grip.pressed);\n    const navIntent = osGripActive\n        ? suspendXRBrowserDiscreteNavigation('horizon-browser-window-grip')\n        : resolveXRWebNavigationIntent(navController, layout === 'grid' ? 'grid' : 'rail', sticksNeutral, now);\n    if (navController && navIntent.leaseActive) {\n        acquireXRBrowserWebJoystickLease(navController, navIntent, now);\n    }\n    else if (xrWebControllerInputRuntime.joystickLeaseActive && !navIntent.leaseActive) {\n        releaseXRBrowserWebJoystickLease(osGripActive ? 'horizon-window-grip' : 'neutral-return');\n    }"
  },
  {
    "file": "main",
    "kind": "span",
    "before": "        // ── Pass 47: GRIP is its own raycast navigation method, distinct from trigger.",
    "end": "        const triggerSwipeActive = state.trigger.pressed",
    "after": "        // Browser-window grip belongs to Horizon OS. XR Browser navigation\n        // never captures or drags CardRail using this button.\n"
  },
  {
    "file": "main",
    "kind": "span",
    "before": "    if (navController && navIntent) {\n        if (navIntent.axisX &&",
    "end": "\n    if (xrWebControllerInputRuntime.grabActiveHand && !states.find(",
    "after": "    // One exact navigation intent per physical deflection; no timed repeats.\n    if (navIntent.axisX || navIntent.axisY) {\n        applyXRBrowserWebThumbstickNavigation(navIntent.axisX, navIntent.axisY);\n    }"
  },
  {
    "file": "main",
    "kind": "span",
    "before": "    if (xrWebControllerInputRuntime.grabActiveHand && !states.find(",
    "end": "\n}\nfunction pollXRBrowserWebModalInput(",
    "after": ""
  },
  {
    "file": "main",
    "kind": "replace",
    "before": "    const maxIndex = Math.max(0, rail.length - 1);\n    const targetIndex = Math.min(maxIndex, Math.max(0, Number.isInteger(index) ? index : 0));\n    hoveredIndex = targetIndex;",
    "after": "    const maxIndex = Math.max(0, rail.length - 1);\n    const targetIndex = Math.min(maxIndex, Math.max(0, Number.isInteger(index) ? index : 0));\n    if (isXRBrowserWebRuntimeMode()) rail.setXRBrowserFocusedIndex?.(targetIndex);\n    hoveredIndex = targetIndex;"
  },
  {
    "file": "main",
    "kind": "replace",
    "before": "    const index = mode === \"grid\"\n        ? row * Math.max(1, rail.gridCols) + (rail.getGridFocusColumn?.() ?? 0)\n        : Math.round(rail.index);",
    "after": "    const index = mode === \"grid\"\n        ? row * Math.max(1, rail.gridCols) + (rail.getGridFocusColumn?.() ?? 0)\n        : (isXRBrowserWebRuntimeMode() ? xrBrowserNavigationAuthority.getFocusIndex() : Math.round(rail.index));"
  },
  {
    "file": "main",
    "kind": "replace",
    "before": "    const cardIndex = typeof hit.cardIndex === 'number' ? Math.round(hit.cardIndex) : -1;",
    "after": "    const cardIndex = isXRBrowserWebRuntimeMode()\n        ? (Number.isInteger(hit.cardIndex) ? hit.cardIndex : -1)\n        : (typeof hit.cardIndex === 'number' ? Math.round(hit.cardIndex) : -1);"
  },
  {
    "file": "main",
    "kind": "replace",
    "before": "    const idx = Number.isFinite(Number(hit.cardIndex)) ? Math.round(Number(hit.cardIndex)) : -1;",
    "after": "    const idx = Number.isInteger(hit.cardIndex) ? hit.cardIndex : -1;"
  },
  {
    "file": "main",
    "kind": "replace",
    "before": "        cardIndex: Number.isFinite(hover.cardIndex) ? Math.max(0, Math.round(hover.cardIndex)) : -1,",
    "after": "        cardIndex: Number.isInteger(hover.cardIndex) && hover.cardIndex >= 0 ? hover.cardIndex : -1,"
  },
  {
    "file": "main",
    "kind": "replace",
    "before": "        xrBrowserWebInputDiagnosticsRuntime.lastPollBlockedReason = blockedReason;",
    "after": "        xrBrowserWebInputDiagnosticsRuntime.lastPollBlockedReason = blockedReason;\n        suspendXRBrowserDiscreteNavigation('input-blocked');"
  },
  {
    "file": "card",
    "kind": "replace",
    "before": "    setIndex(i) {",
    "after": "    // Only flat XR Browser assigns this exact committed focus override.\n    // Visual easing and drag position cannot choose the logical spotlight.\n    setXRBrowserFocusedIndex(index) {\n        if (!Number.isInteger(index) || index < 0 || index >= this.#cards.length) return false;\n        this._xrBrowserFocusIndex = index;\n        return true;\n    }\n    clearXRBrowserFocusedIndex() { this._xrBrowserFocusIndex = null; }\n    setIndex(i) {"
  },
  {
    "file": "card",
    "kind": "replace",
    "before": "        if (this.layout === \"grid\") {\n            if (typeof hoveredIndex === \"number\" && hoveredIndex >= 0 && hoveredIndex < this.#cards.length) {\n                center = hoveredIndex;\n                this._gridCenterIndex = hoveredIndex;\n                this._gridFocusRow = Math.floor(center / Math.max(1, this.gridCols));",
    "after": "        if (this.layout === \"grid\") {\n            if (Number.isInteger(this._xrBrowserFocusIndex)) {\n                center = THREE.MathUtils.clamp(this._xrBrowserFocusIndex, 0, maxIdx);\n                this._gridCenterIndex = center;\n                this._gridFocusRow = Math.floor(center / Math.max(1, this.gridCols));\n            }\n            else if (typeof hoveredIndex === \"number\" && hoveredIndex >= 0 && hoveredIndex < this.#cards.length) {\n                center = hoveredIndex;\n                this._gridCenterIndex = hoveredIndex;\n                this._gridFocusRow = Math.floor(center / Math.max(1, this.gridCols));"
  },
  {
    "file": "card",
    "kind": "replace",
    "before": "            const railCenter = (typeof hoveredIndex === \"number\" && hoveredIndex >= 0 && hoveredIndex < this.#cards.length)\n                ? hoveredIndex\n                : Math.round(this.index);",
    "after": "            const railCenter = Number.isInteger(this._xrBrowserFocusIndex)\n                ? THREE.MathUtils.clamp(this._xrBrowserFocusIndex, 0, maxIdx)\n                : ((typeof hoveredIndex === \"number\" && hoveredIndex >= 0 && hoveredIndex < this.#cards.length)\n                    ? hoveredIndex : Math.round(this.index));"
  },
  {
    "file": "main",
    "kind": "replace",
    "before": "    if (shouldSuppressXRBrowserWebRailNavigation(states, now)) {\n        clearXRBrowserWebRailHoverState",
    "after": "    if (shouldSuppressXRBrowserWebRailNavigation(states, now)) {\n        suspendXRBrowserDiscreteNavigation('temporary-rail-navigation-suppression');\n        clearXRBrowserWebRailHoverState"
  },
  {
    "file": "main",
    "kind": "replace",
    "before": "    const target = THREE.MathUtils.clamp(Math.round(hover.cardIndex), 0, Math.max(0, rail.length - 1));",
    "after": "    const target = Number.isInteger(hover.cardIndex) && hover.cardIndex >= 0 && hover.cardIndex < rail.length ? hover.cardIndex : -1;"
  },
  {
    "file": "main",
    "kind": "replace",
    "before": "                    if (target !== currentFocus) {",
    "after": "                    if (target >= 0 && target !== currentFocus) {"
  }
];
function apply(text,file){
 for(const spec of specs.filter(spec=>spec.file===file)){
  if(spec.kind==='prepend'){text=spec.after+text;continue;}
  const count=text.split(spec.before).length-1;
  if(count!==1)throw Error('XR Browser navigation source drift ('+file+'): expected one anchor, found '+count+' at '+spec.before.slice(0,110));
  if(spec.kind==='replace'){text=text.replace(spec.before,spec.after);continue;}
  const index=text.indexOf(spec.before);
  const finish=text.indexOf(spec.end,index+spec.before.length);
  if(finish<0||text.split(spec.end).length!==2)throw Error('XR Browser navigation span drift: '+spec.before.slice(0,110));
  text=text.slice(0,index)+spec.after+text.slice(finish);
 }
 return text;
}
const nextMain=apply(readFileSync(mainPath,'utf8'),'main');
const nextCard=apply(readFileSync(cardPath,'utf8'),'card');
// Source files are written only after BOTH integrations pass every anchor.
copyFileSync(resolve(root,'preview-overrides/xr-browser-navigation.mjs'),resolve(src,'site/src/XRBrowserNavigationGesture.mjs'));
writeFileSync(mainPath,nextMain);
writeFileSync(cardPath,nextCard);
