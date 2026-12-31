// Preview-only WebXR presentation mode bridge.
// AR and VR visual presentations share an AR-capable immersive session where
// passthrough is available. WebXR sessions themselves are never mutated.
// The pinned JamOS-XR repository is not changed.
import { readFileSync, writeFileSync, copyFileSync } from 'node:fs';
import { join } from 'node:path';

const root = process.argv[2] ?? 'source';
const replaceUnique = (path, from, to) => {
    const file = join(root, path);
    const source = readFileSync(file, 'utf8');
    const count = source.split(from).length - 1;
    if (count !== 1)
        throw new Error(path + ': expected unique XR mode anchor, got ' + count + ': ' + from.slice(0, 110));
    writeFileSync(file, source.replace(from, to), 'utf8');
};

// #region WebXR session negotiation
const sessionFile = 'site/src/XRSessionManager.js';
replaceUnique(sessionFile,
    '        const choices = this.buildSessionChoices(requestedKind);',
    '        const choices = this.buildPresentationSessionChoices(requestedKind);');
replaceUnique(sessionFile,
    '                session = await xr.requestSession(mode, candidate.sessionInit);',
    '                session = await xr.requestSession(candidate.sessionMode, candidate.sessionInit);');
replaceUnique(sessionFile,
    '        this.requestedSessionMode = mode;',
    '        this.requestedSessionMode = chosen.sessionMode;');
replaceUnique(sessionFile,
    '        this.passthroughState = requestedKind === "ar"\n' +
    '            ? (environmentBlendMode === "opaque" ? "blocked" : environmentBlendMode ? "active" : "unknown")\n' +
    '            : "not-applicable";',
    '        this.passthroughState = chosen.sessionMode === "immersive-ar"\n' +
    '            ? (environmentBlendMode === "opaque" ? "blocked" : environmentBlendMode ? "active" : "unknown")\n' +
    '            : "not-applicable";');
replaceUnique(sessionFile,
    '    buildSessionChoices(kind) {',
    '    // #region Physical session selection and logical presentation kind\n' +
    '    buildPresentationSessionChoices(kind) {\n' +
    '        const arCandidates = this.buildSessionChoices("ar").map((candidate) => ({\n' +
    '            ...candidate, sessionMode: "immersive-ar",\n' +
    '        }));\n' +
    '        const vrCandidates = this.buildSessionChoices("vr").map((candidate) => ({\n' +
    '            ...candidate, sessionMode: "immersive-vr",\n' +
    '        }));\n' +
    '        // Quest passthrough-backed sessions can display a fully opaque VR\n' +
    '        // environment AND transparent AR without ending the session.\n' +
    '        // Keep genuine immersive-vr as fallback for headsets without AR.\n' +
    '        return ({ ar: arCandidates, vr: [...arCandidates, ...vrCandidates] })[kind] ?? [];\n' +
    '    }\n\n' +
    '    setPresentationKind(kind) {\n' +
    '        const next = ({ ar: "ar", vr: "vr" })[kind] ?? null;\n' +
    '        switch (next && this.session) {\n' +
    '            case null:\n' +
    '            case false: return null;\n' +
    '            default:\n' +
    '                this.activeKind = next;\n' +
    '                return next;\n' +
    '        }\n' +
    '    }\n' +
    '    // #endregion\n\n' +
    '    buildSessionChoices(kind) {');
// #endregion

// #region Wrist mode selection remains inside the current XR session
const adapter = 'site/src/JamOSXRAdapter.js';
replaceUnique(adapter,
    '        const committedKind = sessionMode === "immersive-ar" ? "ar" : "vr";',
    '        // The requested visual kind is independent from the physical WebXR\n' +
    '        // session type. AR-capable sessions can present fully opaque VR.\n' +
    '        const committedKind = kind === "ar" ? "ar" : "vr";');

const priorMethod = [
'    handleWristModeSelection(detail = {}) {',
'        const requestedMode = detail?.requestedMode === \'ar\' || detail?.requestedMode === \'vr\'',
'            ? detail.requestedMode',
'            : null;',
'        const currentMode = this.opts.modeGate?.getMode?.() === \'xr-ar\'',
'            ? \'ar\'',
'            : this.opts.modeGate?.getMode?.() === \'xr-vr\'',
'                ? \'vr\'',
'                : null;',
'        if (!requestedMode || !this.sessionManager?.isActive?.() || requestedMode === currentMode)',
'            return Promise.resolve(false);',
'        if (this.wristModeTransitionPromise)',
'            return this.wristModeTransitionPromise;',
'',
'        this.wristModeTransitionPromise = (async () => {',
'            await this.exit();',
'            await this.enter(requestedMode);',
'            return true;',
'        })().catch((error) => {',
'            this.reportPanelIncident?.(\'XR wrist AR/VR mode switch failed\', error);',
'            return false;',
'        }).finally(() => {',
'            this.wristModeTransitionPromise = null;',
'        });',
'        return this.wristModeTransitionPromise;',
'    }'
].join('\n');
const revisedMethod = [
'    // #region XR bangle presentation switching — never ends an XRSession',
'    handleWristModeSelection(detail = {}) {',
'        const requestedKind = ({ ar: "ar", vr: "vr" })[detail?.requestedMode] ?? null;',
'        const currentKind = ({ "xr-ar": "ar", "xr-vr": "vr" })[',
'            this.opts.modeGate?.getMode?.()',
'        ] ?? null;',
'        const session = this.sessionManager?.getSession?.() ?? null;',
'        const physicalMode = this.sessionManager?.requestedSessionMode ?? null;',
'        const blend = String(this.sessionManager?.environmentBlendMode ?? "unknown");',
'        const route = !session || !requestedKind',
'            ? "unavailable"',
'            : currentKind === requestedKind',
'                ? "already-active"',
'                : physicalMode === "immersive-ar" && blend !== "opaque" && blend !== "unknown"',
'                    ? "switch-in-place"',
'                    : "physical-session-change-required";',
'        const handlers = {',
'            "already-active": () => Promise.resolve(false),',
'            "switch-in-place": () => Promise.resolve(this.commitWristPresentationKind(requestedKind, session)),',
'            "unavailable": () => Promise.resolve(false),',
'            "physical-session-change-required": () => {',
'                // Never turn a presentation-mode button into "Return to Web".',
'                // There is no reliable direct VR -> AR session-type mutation.',
'                this.notifyWristModeUnavailable(requestedKind, physicalMode);',
'                return Promise.resolve(false);',
'            },',
'        };',
'        return handlers[route]();',
'    }',
'',
'    commitWristPresentationKind(kind, session) {',
'        const mode = ({ ar: "xr-ar", vr: "xr-vr" })[kind];',
'        const alpha = ({ ar: 0, vr: 1 })[kind];',
'        this.sessionManager?.setPresentationKind?.(kind);',
'        this.opts.modeGate?.setMode?.(mode);',
'        this.opts.core?.setMode?.(mode);',
'        this.background?.setMode?.(kind);',
'        this.opts.renderer?.setClearColor?.(0x000000, alpha);',
'        this.refreshRuntimeUi?.(true);',
'        try {',
'            globalThis.dispatchEvent?.(new CustomEvent("jamos:xr-wrist-presentation-mode-changed", {',
'                detail: Object.freeze({ kind, mode, session, physicalMode: this.sessionManager?.requestedSessionMode }),',
'            }));',
'        } catch {}',
'        return true;',
'    }',
'',
'    notifyWristModeUnavailable(kind, physicalMode) {',
'        const detail = Object.freeze({',
'            requestedKind: kind, physicalMode, reason: "webxr-physical-mode-switch-unavailable",',
'        });',
'        try {',
'            globalThis.dispatchEvent?.(new CustomEvent("jamos:xr-wrist-presentation-mode-unavailable", { detail }));',
'        } catch {}',
'        try {',
'            console.warn("[JamOS XR] Bangle mode requires an AR-capable XR session; preserving current immersive session.", detail);',
'        } catch {}',
'    }',
'    // #endregion'
].join('\n');

replaceUnique(adapter, priorMethod, revisedMethod);
// #endregion

// The source pin includes the previous exit/re-enter unit assertion. Replace
// only that obsolete test with the Preview's new explicit no-exit contract.
copyFileSync('preview/preview-overrides/xr-wrist-mode-bridge.test.mjs',
    join(root, 'tests/xr-wrist-mode-switch.test.mjs'));
console.log('Applied Preview-only in-session AR/VR wrist presentation bridge.');
