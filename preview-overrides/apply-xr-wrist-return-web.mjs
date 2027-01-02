import { readFileSync, writeFileSync, copyFileSync } from 'node:fs';
import { join } from 'node:path';

const root = process.argv[2] ?? 'source';

const replaceUnique = (relativePath, from, to) => {
    const path = join(root, relativePath);
    const source = readFileSync(path, 'utf8');
    const count = source.split(from).length - 1;
    if (count !== 1)
        throw new Error(relativePath + ': expected one unique anchor, got ' + count);
    writeFileSync(path, source.replace(from, to), 'utf8');
};

// #region Preview-only asset manifest entry
const manifestPath = 'site/src/xr/assets/JamOSXRAssetManifest.js';
const manifestAnchor = "    'xr-wrist-presenter': {";
const manifestEntry = [
    "    'xr-wrist-return-web-button': {",
    "        id: 'xr-wrist-return-web-button',",
    "        src: '/assets/xr/wrist/JamOS_Web_Bangle_Button_Blurred_Glass.glb',",
    "        kind: 'wrist-return-web-button',",
    "        owner: 'XRWristReturnToWebButton',",
    "        semanticRole: 'xr-wrist-return-to-jam-os-web',",
    "        activation: 'xr-wrist-control-presentation',",
    "        visibleWhen: 'canonical wrist presentation is ready and the lower bangle panel is presented',",
    "        dormantWhen: 'wrist controls are hidden, unavailable, or outside immersive XR',",
    "        disposePolicy: 'cache-hidden',",
    "        updatePolicy: 'dirty-only',",
    "        cullingPolicy: 'always-visible',",
    "        materialPolicy: 'preserve-authored',",
    "        instancePolicy: 'preserve-authored-hierarchy',",
    "    },",
].join('\n') + '\n';
replaceUnique(manifestPath, manifestAnchor, manifestEntry + manifestAnchor);
// #endregion

// #region Independent lower-panel presentation
const sourceButtonPath = 'site/src/xr/wrist/XRWristReturnToWebButton.js';
copyFileSync('preview/preview-overrides/XRWristReturnToWebButton.js', join(root, sourceButtonPath));

const canonicalPath = 'site/src/xr/wrist/XRWristCanonical4962Presentation.js';
replaceUnique(
    canonicalPath,
    "import { XRWristButtonVisuals } from './XRWristButtonVisuals.js';",
    "import { XRWristButtonVisuals } from './XRWristButtonVisuals.js';\nimport { XRWristReturnToWebButton } from './XRWristReturnToWebButton.js';",
);
replaceUnique(
    canonicalPath,
    [
        '        this.buttons = new XRWristButtonVisuals({',
        "            mount: this.controls.getButtonMount('east'),",
        '            geometryAuthority: this.geometryAuthority,',
        '            eventChannel: this.events,',
        '        });',
    ].join('\n'),
    [
        '        this.buttons = new XRWristButtonVisuals({',
        "            mount: this.controls.getButtonMount('east'),",
        '            geometryAuthority: this.geometryAuthority,',
        '            eventChannel: this.events,',
        '        });',
        '        this.returnToWebButton = new XRWristReturnToWebButton({',
        '            geometryAuthority: this.geometryAuthority,',
        '            onRequest: (detail) => this.onModeSelected?.(detail),',
        '        });',
    ].join('\n'),
);
replaceUnique(
    canonicalPath,
    '        this.root.add(this.presenter.root, this.skin.root, this.controls.root);',
    '        this.root.add(this.presenter.root, this.skin.root, this.controls.root, this.returnToWebButton.root);',
);
replaceUnique(
    canonicalPath,
    [
        '        this.preparePromise = Promise.all([',
        '            this.presenter.prepare(snapshot),',
        '            this.buttons.prepare(),',
        '        ]).then(([presenterInstance, buttonsReady]) => {',
    ].join('\n'),
    [
        '        void this.returnToWebButton.prepare();',
        '        this.preparePromise = Promise.all([',
        '            this.presenter.prepare(snapshot),',
        '            this.buttons.prepare(),',
        '        ]).then(([presenterInstance, buttonsReady]) => {',
    ].join('\n'),
);
replaceUnique(
    canonicalPath,
    '        this.buttons.update(now);\n        this.root.visible = current.phase !== XR_WRIST_PHASE.DORMANT;',
    '        this.buttons.update(now);\n        this.returnToWebButton.update(now);\n        this.root.visible = current.phase !== XR_WRIST_PHASE.DORMANT;',
);
replaceUnique(
    canonicalPath,
    '        }\n    }\n\n    reset(nowMs = performance.now(), reason = \'reset\') {',
    '        }\n        const returnButtonVisible = state?.phase === XR_WRIST_PHASE.PRESENTED;\n        this.returnToWebButton.setHostAvailable(this.boundHandedness !== null);\n        this.returnToWebButton.setAvailability(returnButtonVisible ? \'ready\' : \'locked\');\n        this.returnToWebButton.setVisible(returnButtonVisible);\n    }\n\n    reset(nowMs = performance.now(), reason = \'reset\') {',
);
replaceUnique(
    canonicalPath,
    '        this.pendingCommand = XR_WRIST_CANONICAL_PENDING_COMMAND.NONE;\n        this.machine.reset(nowMs, reason);',
    '        this.pendingCommand = XR_WRIST_CANONICAL_PENDING_COMMAND.NONE;\n        this.returnToWebButton.reset();\n        this.machine.reset(nowMs, reason);',
);
replaceUnique(
    canonicalPath,
    '            buttons: this.buttons.getDebugSnapshot?.() ?? null,',
    '            buttons: this.buttons.getDebugSnapshot?.() ?? null,\n            returnToWebButton: this.returnToWebButton.getDiagnostics?.() ?? null,',
);
replaceUnique(
    canonicalPath,
    '        this.buttons.dispose();\n        this.controls.dispose();',
    '        this.buttons.dispose();\n        this.returnToWebButton.dispose();\n        this.controls.dispose();',
);
// #endregion

// #region XR session exit routing
const adapterPath = 'site/src/JamOSXRAdapter.js';
replaceUnique(
    adapterPath,
    '        const requestedKind = ({ ar: "ar", vr: "vr" })[detail?.requestedMode] ?? null;',
    '        if (detail?.requestedMode === "return-to-web")\n            return this.handleWristReturnToWeb();\n        const requestedKind = ({ ar: "ar", vr: "vr" })[detail?.requestedMode] ?? null;',
);
replaceUnique(
    adapterPath,
    '    commitWristPresentationKind(kind, session) {',
    [
        '    handleWristReturnToWeb() {',
        '        if (this.wristReturnToWebPromise)',
        '            return this.wristReturnToWebPromise;',
        '        if (!this.sessionManager?.getSession?.())',
        '            return Promise.resolve(false);',
        '        this.wristReturnToWebPromise = Promise.resolve(this.exit())',
        '            .then(() => true)',
        '            .catch((error) => {',
        "                this.reportPanelIncident?.('XR return to Jam OS Web failed', error);",
        '                return false;',
        '            })',
        '            .finally(() => {',
        '                this.wristReturnToWebPromise = null;',
        '            });',
        '        return this.wristReturnToWebPromise;',
        '    }',
        '',
        '    commitWristPresentationKind(kind, session) {',
    ].join('\n'),
);
// #endregion

console.log('Applied Preview-only lower-label Return-to-Web bangle integration.');
