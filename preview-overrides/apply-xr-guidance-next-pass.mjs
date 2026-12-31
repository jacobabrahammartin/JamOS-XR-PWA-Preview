// Preview-only, fail-closed XR guidance integration pass.
// Applied AFTER xr-environmental-pass, xr-accessibility-tts, hand-pose, wrist-mode bridge.
// No write ever targets the pinned JamOS-XR repository.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const base = process.argv[2] ?? 'source';
const audit = [];
function replace(path, oldText, newText, tag) {
    const full = join(base, path);
    const current = readFileSync(full, 'utf8');
    const count = current.split(oldText).length - 1;
    if (count !== 1)
        throw new Error(tag + ': expected exactly one source anchor in ' + path + ', got ' + count);
    writeFileSync(full, current.replace(oldText, newText), 'utf8');
    audit.push(tag);
}

// #region XR button local-space collision authority
replace('site/src/XRSpatialUIPrimitives.js',
    '            root.updateWorldMatrix(true, false);\n            hit.position.copy(root.getWorldPosition(TMP_VEC3_0));\n            hit.quaternion.copy(root.getWorldQuaternion(TMP_QUAT_0));\n            hit.scale.copy(root.getWorldScale(TMP_VEC3_1));',
    '            // The hit is already a child of root. World transform copying here\n            // doubled translation, rotation, and scale, placing the ray target\n            // away from the visible button on the Quest controller ray.\n            hit.position.set(0, 0, 0);\n            hit.quaternion.identity();\n            hit.scale.set(1, 1, 1);\n            root.updateWorldMatrix(true, false);',
    'button-hit-local-transform');
// #endregion

// #region Stable guidance pose derived from the authored environmental slot
replace('site/src/SpatialSectionTutorialGuide.js',
    '        if (this.target) {\n            this.target.getWorldPosition(TMP_V0);\n            this.target.getWorldQuaternion(TMP_Q0);\n            this.desiredPosition.copy(TMP_V0).add(TMP_V2.copy(this.anchorOffset).applyQuaternion(TMP_Q0));\n            this.desiredLookAt.copy(TMP_V0);\n        }\n        this.position.lerp(this.desiredPosition, 1 - Math.exp(-8 * Math.max(0.001, dt)));\n        void camera;\n        // The tether points at the subject; the readable face points at the viewer.\n        if (camera) {\n            camera.getWorldPosition(TMP_V2);\n            this.lookAt(TMP_V2);\n        }',
    '        // Placement is exclusively owned by XRGuidanceRuntime and the stable\n        // XROverlayPanelSlot. Never chase an individual card or pivot at HMD.\n        void dt;\n        void camera;',
    'tutorial-no-camera-pivot');
// Remove large offset from previous pass even for transitional uses.
replace('site/src/SpatialSectionTutorialGuide.js',
    '    anchorOffset = new THREE.Vector3(1.48, 0.12, 0.20);',
    '    anchorOffset = new THREE.Vector3(0, 0, 0.14);',
    'tutorial-near-environment-anchor');
replace('site/src/XRAgentGuidancePresenter.js',
    '    anchorOffset = new THREE.Vector3(1.48, 0.12, 0.20);',
    '    anchorOffset = new THREE.Vector3(0, 0, 0.14);',
    'agent-near-environment-anchor');
replace('site/src/XRAgentGuidancePresenter.js',
    '        if (this.anchor) {\n            this.anchor.getWorldQuaternion(TMP_ROTATION);\n            this.anchor.getWorldPosition(this.desiredPosition).add(TMP_OFFSET.copy(this.anchorOffset).applyQuaternion(TMP_ROTATION));\n        }\n        this.position.lerp(this.desiredPosition, 1 - Math.exp(-7 * Math.max(0.001, dt)));\n        if (camera) {\n            camera.getWorldPosition(TMP_VIEW);\n            this.lookAt(TMP_VIEW);\n        }\n        this.panel.update();',
    '        // XRGuidanceRuntime owns the settled front-stage pose. No second\n        // target or camera follow writer is allowed during guide presentation.\n        void dt;\n        void camera;\n        this.panel.update();',
    'agent-single-pose-owner');
replace('site/src/main.js',
    '        getRailAnchor: getXRGuidanceRailAnchor,\n        getAboutAnchor: getXRGuidanceAboutAnchor,',
    '        getRailAnchor: getXRGuidanceRailAnchor,\n        getAboutAnchor: getXRGuidanceAboutAnchor,\n        getGuidanceAnchor: () => getXRFrontStageAnchor("XROverlayPanelSlot"),',
    'guidance-anchor-from-env-slot');
// #endregion

// #region Central XR target admission: per-control, per-mode, and active ancestor
replace('site/src/XRGuidanceRuntime.js',
    "import { attachXRInteractionTarget, detachXRInteractionTarget } from './XRInteractionTargets.js';",
    "import { attachXRInteractionTarget, detachXRInteractionTarget, notifyXRInteractionTargetStateChanged } from './XRInteractionTargets.js';",
    'target-invalidation-import');
replace('site/src/XRGuidanceRuntime.js',
    '    buttonHandles = [];\n    visibleWanted = false;',
    "    buttonHandles = [];\n    interactionBindings = [];\n    farewellActive = false;\n    farewellDissolveRemaining = -1;\n    farewellRevision = 0;\n    guidancePosePosition = new THREE.Vector3();\n    guidancePoseQuaternion = new THREE.Quaternion();\n    guidancePoseOffset = new THREE.Vector3(0, 0, 0.14);\n    guidancePoseOffsetScratch = new THREE.Vector3();\n    visibleWanted = false;",
    'guidance-binding-and-pose-state');
replace('site/src/XRGuidanceRuntime.js',
    '        this.buttons.set(handle.hit, action);\n        this.buttonHandles.push(handle);\n        attachXRInteractionTarget(handle.hit, {',
    '        this.buttons.set(handle.hit, action);\n        this.buttonHandles.push(handle);\n        const family = handle.root.parent === this.tutorialManager?.guide ? "tutorial"\n            : handle.root.parent === this.agent?.presenter?.panel ? "agent" : "voice";\n        (this.interactionBindings ??= []).push({ handle, family });\n        handle.hit.userData.jamosXRInputActive = this.tutorialManager ? false : true;\n        attachXRInteractionTarget(handle.hit, {',
    'guidance-target-family');
replace('site/src/XRGuidanceRuntime.js',
    '            kind: "guidance-button",\n            object: handle.hit,',
    '            kind: "guidance-button",\n            isEnabled: () => this.isControlEligible(handle, family),\n            object: handle.hit,',
    'guidance-target-eligibility-gate');
replace('site/src/XRGuidanceRuntime.js',
    '    getInteractiveRoots() {\n        const active = this.visibleWanted',
    '    isControlEligible(handle, family) {\n        const eligible = this.visibleWanted && this.visible\n            && (family === "tutorial" ? this.tutorialActive && this.tutorialManager.guide.visible\n                : family === "agent" ? this.agentActive && this.agent.presenter.visible\n                : this.voiceModeActive && this.voiceButton.root.visible);\n        if (!eligible) return false;\n        let parent = handle.hit;\n        while (parent && parent !== this.parent) {\n            if (parent.visible === false) return false;\n            parent = parent.parent;\n        }\n        return true;\n    }\n    syncControlEligibility(reason = "guidance-mode-change") {\n        for (const { handle, family } of this.interactionBindings) {\n            const active = this.isControlEligible(handle, family);\n            if (handle.hit.userData.jamosXRInputActive === active) continue;\n            handle.hit.userData.jamosXRInputActive = active;\n            notifyXRInteractionTargetStateChanged(handle.hit, reason);\n        }\n    }\n    syncGuidancePlacement() {\n        const anchor = this.options.getGuidanceAnchor?.();\n        if (!anchor?.isObject3D) return;\n        anchor.updateWorldMatrix(true, false);\n        anchor.getWorldQuaternion(this.guidancePoseQuaternion);\n        anchor.getWorldPosition(this.guidancePosePosition);\n        this.guidancePosePosition.add(this.guidancePoseOffsetScratch.copy(this.guidancePoseOffset).applyQuaternion(this.guidancePoseQuaternion));\n        const guide = this.tutorialManager.guide;\n        if (guide.position.distanceToSquared(this.guidancePosePosition) > 0.0000005)\n            guide.position.copy(this.guidancePosePosition);\n        if (1 - Math.abs(guide.quaternion.dot(this.guidancePoseQuaternion)) > 0.000001)\n            guide.quaternion.copy(this.guidancePoseQuaternion);\n        const agent = this.agent.presenter;\n        if (agent.position.distanceToSquared(this.guidancePosePosition) > 0.0000005)\n            agent.position.copy(this.guidancePosePosition);\n        if (1 - Math.abs(agent.quaternion.dot(this.guidancePoseQuaternion)) > 0.000001)\n            agent.quaternion.copy(this.guidancePoseQuaternion);\n    }\n    getInteractiveRoots() {\n        const active = this.visibleWanted',
    'guidance-local-eligibility-and-pose');
replace('site/src/XRGuidanceRuntime.js',
    '        this.syncTutorial(target, activeLabel, activeDescription);\n        this.syncAgent(target, activeLabel, activeDescription);\n        this.syncTTSOrb(target);',
    '        this.syncTutorial(target, activeLabel, activeDescription);\n        this.syncAgent(target, activeLabel, activeDescription);\n        this.syncGuidancePlacement();\n        this.syncControlEligibility("guidance-presentation-state");\n        this.syncTTSOrb(target);',
    'guidance-pose-before-active-hit');
replace('site/src/XRGuidanceRuntime.js',
    '        this.tutorialManager.visible = this.tutorialActive;\n        if (!this.tutorialActive)\n            return;',
    '        this.tutorialManager.visible = this.tutorialActive;\n        if (!this.tutorialActive) {\n            this.tutorialManager.guide.visible = false;\n            return;\n        }',
    'tutorial-no-stale-panel');
replace('site/src/XRGuidanceRuntime.js',
    '        this.syncVoiceControlPresentation();\n    }\n    setAgentActive(active) {',
    '        this.syncVoiceControlPresentation();\n        this.syncControlEligibility("tutorial-activation");\n    }\n    setAgentActive(active) {',
    'tutorial-mode-target-notification');
replace('site/src/XRGuidanceRuntime.js',
    '        this.syncVoiceControlPresentation();\n    }\n    setAccessibilityMode(active, reason = ',
    '        this.syncVoiceControlPresentation();\n        this.syncControlEligibility("agent-activation");\n    }\n    setAccessibilityMode(active, reason = ',
    'agent-mode-target-notification');
replace('site/src/XRGuidanceRuntime.js',
    '            this.visible = false;\n            this.clearPulseTimers();',
    '            this.visible = false;\n            this.syncControlEligibility("guidance-hidden");\n            this.clearPulseTimers();',
    'hide-invalidate-guidance-input');
replace('site/src/XRGuidanceRuntime.js',
    '        this.visible = true;\n        this.syncVoiceControlPresentation();\n    }\n    setRoute(route) {',
    '        this.visible = true;\n        this.syncVoiceControlPresentation();\n        this.syncControlEligibility("guidance-visible");\n    }\n    setRoute(route) {',
    'show-invalidate-guidance-input');
// #endregion

// #region Speech farewell: mode Off releases guide, system voice gets curtain call
replace('site/src/XRGuidanceRuntime.js',
    '    syncGuidancePlacement() {',
    '    beginTutorialFarewell(speak) {\n        const revision = ++this.farewellRevision;\n        this.farewellActive = true;\n        this.farewellDissolveRemaining = -1;\n        this.visibleWanted = true;\n        this.visible = true;\n        this.ttsOrb.setRequestedVisible(true);\n        Promise.resolve().then(() => speak()).catch(() => false).finally(() => {\n            if (revision === this.farewellRevision)\n                this.farewellDissolveRemaining = 0.45;\n        });\n    }\n    syncGuidancePlacement() {',
    'farewell-system-owned-voice');
replace('site/src/XRGuidanceRuntime.js',
    '        const hasActiveGuidance = this.tutorialActive\n            || this.agentActive',
    '        const hasActiveGuidance = this.farewellActive\n            || this.tutorialActive\n            || this.agentActive',
    'farewell-keep-presenter-awake');
replace('site/src/XRGuidanceRuntime.js',
    '        this.ttsOrb.update(dt, this.options.camera);',
    '        this.ttsOrb.update(dt, this.options.camera);\n        if (this.farewellActive && this.farewellDissolveRemaining >= 0) {\n            this.farewellDissolveRemaining = Math.max(0, this.farewellDissolveRemaining - Math.max(0, dt));\n            this.ttsOrb.orb.scale.setScalar(Math.max(0.001, this.farewellDissolveRemaining / 0.45));\n            if (this.farewellDissolveRemaining === 0) {\n                this.ttsOrb.setRequestedVisible(false);\n                this.farewellActive = false;\n                this.farewellDissolveRemaining = -1;\n                this.options.onFarewellFinished?.();\n            }\n        }',
    'farewell-finite-dissolve');
replace('site/src/XRGuidanceRuntime.js',
    '        const shouldShow = this.tutorialActive\n            || this.agentActive',
    '        const shouldShow = this.farewellActive || this.tutorialActive\n            || this.agentActive',
    'farewell-orb-visible');
replace('site/src/main.js',
    '        onStopTutorial: () => { try {',
    '        onFarewellFinished: () => {\n            pass69123WakeXRPresenters(["guidance-presenter"], "guidance-state", "tutorial-farewell-finished");\n            pass69123ReconcilePresenterActivities("guidance-state", "tutorial-farewell-finished");\n        },\n        onStopTutorial: () => { try {',
    'farewell-guidance-activity-settle');
replace('site/src/main.js',
    '    const guidanceActive = immersive && (environmentBrainActive || accessibilityActive);',
    '    const guidanceActive = immersive && (environmentBrainActive || accessibilityActive || xrGuidanceRuntime?.farewellActive === true);',
    'farewell-guidance-presenter-lifetime');
replace('site/src/main.js',
    '            const guidanceActive = immersive && (tutorialActive || agentActive || accessibilityActive);',
    '            const guidanceActive = immersive && (tutorialActive || agentActive || accessibilityActive || runtime.farewellActive);',
    'farewell-tick-guidance-lifetime');
replace('site/src/XRGuidanceRuntime.js',
    '        if (!this.visibleWanted) {\n            this.overlayKind = \'none\';',
    '        if (!this.visibleWanted) {\n            this.farewellRevision += 1;\n            this.farewellActive = false;\n            this.farewellDissolveRemaining = -1;\n            this.ttsOrb.orb.scale.setScalar(1);\n            this.overlayKind = \'none\';',
    'farewell-session-cleanup');
replace('site/src/XRGuidanceRuntime.js',
    '        this.tutorialActive = !!active;\n        if (!this.tutorialActive) {',
    '        this.tutorialActive = !!active;\n        if (this.tutorialActive) {\n            this.farewellRevision += 1;\n            this.farewellActive = false;\n            this.farewellDissolveRemaining = -1;\n            this.ttsOrb.orb.scale.setScalar(1);\n        }\n        if (!this.tutorialActive) {',
    'farewell-rearm-on-new-tutorial');
// #endregion

// #region Existing authored Settings mode controls; preserve other settings intents
replace('site/src/xr/presenters/XRSettingsAccessibilityAuthoredPresenter.js',
    "nodeName: 'XR_settings_panel__Row01_Tutorial_Mode__Toggle', initialToggleValue: true",
    "nodeName: 'XR_settings_panel__Row01_Tutorial_Mode__Toggle', initialToggleValue: false",
    'tutorial-toggle-default-off');
replace('site/src/xr/presenters/XRSettingsAccessibilityAuthoredPresenter.js',
    "nodeName: 'XR_settings_panel__Row02_Autonomous_Mode__Toggle', initialToggleValue: true",
    "nodeName: 'XR_settings_panel__Row02_Autonomous_Mode__Toggle', initialToggleValue: false",
    'agent-toggle-default-off');
replace('site/src/main.js',
    "    const accepted = await presenter.requestOpen(token);\n    if (accepted && panelKind === 'settings')\n        syncXRDeveloperModeControlPreviews(false);",
    "    const accepted = await presenter.requestOpen(token);\n    if (accepted && panelKind === 'settings') {\n        syncXRDeveloperModeControlPreviews(false);\n        presenter.setControlPreviewValue('settings', 'tutorial-mode', desiredExperienceMode === 'tutorial', false);\n        presenter.setControlPreviewValue('settings', 'autonomous-mode', desiredExperienceMode === 'automated', false);\n    }",
    'settings-toggles-reconcile-on-open');
replace('site/src/main.js',
    "            if (intent.panelKind === 'accessibility' && intent.controlType === 'toggle') {",
    "            if (intent.panelKind === 'settings' && intent.controlType === 'toggle'\n                && (intent.controlId === 'tutorial-mode' || intent.controlId === 'autonomous-mode')) {\n                const previousMode = desiredExperienceMode;\n                const nextMode = intent.toggleValue\n                    ? (intent.controlId === 'tutorial-mode' ? 'tutorial' : 'automated') : 'off';\n                applyExplicitExperienceMode(nextMode, 'authored-settings-mode-toggle', {\n                    source: 'XRSettingsAccessibilityAuthoredPresenter', xrNativeMeshPanel: true,\n                });\n                xrSettingsAccessibilityPresenter?.setControlPreviewValue('settings', 'tutorial-mode', nextMode === 'tutorial', true);\n                xrSettingsAccessibilityPresenter?.setControlPreviewValue('settings', 'autonomous-mode', nextMode === 'automated', true);\n                if (previousMode === 'tutorial' && nextMode === 'off') {\n                    ensureXRGuidanceRuntime().beginTutorialFarewell(() =>\n                        ensureXRVoiceSessionCoordinator().speak('system',\n                            'I hope I have been helpful. Enjoy exploring Jam OS XR.', { priority: 'system' }));\n                    pass69123WakeXRPresenters(['guidance-presenter'], 'guidance-state', 'tutorial-settings-curtain-call');\n                    pass69123ReconcilePresenterActivities('guidance-state', 'tutorial-settings-curtain-call');\n                }\n            }\n            if (intent.panelKind === 'accessibility' && intent.controlType === 'toggle') {",
    'authored-settings-environment-mode-commit');
// #endregion

// #region Autonomous authored GLB wake, visibility & hit eligibility
replace('site/src/main.js',
    '    const panelOpen = immersive && (\n        xrImmersiveOverlayKind === \'experience-mode\'',
    "    const panelOpen = immersive && (\n        (xrImmersiveOverlayKind === 'none' && agentActive)\n        || xrImmersiveOverlayKind === 'experience-mode'",
    'agent-control-panel-presenter-wake');
replace('site/src/xr/presenters/XRAgentTTSDeactivatePanelPresenter.js',
    "import { attachXRInteractionTarget, detachXRInteractionTarget } from '../../XRInteractionTargets.js';",
    "import { attachXRInteractionTarget, detachXRInteractionTarget, notifyXRInteractionTargetStateChanged } from '../../XRInteractionTargets.js';",
    'agent-hit-invalidation-import');
replace('site/src/xr/presenters/XRAgentTTSDeactivatePanelPresenter.js',
    '        this.root.userData.jamosXRAgentTTSPanelVisible = canShow;\n        if (canShow !== this.committedVisible) {',
    '        this.root.userData.jamosXRAgentTTSPanelVisible = canShow;\n        if (canShow !== this.committedVisible) {\n            for (const hit of this.hitTargets) {\n                hit.userData.jamosXRInputActive = canShow;\n                notifyXRInteractionTargetStateChanged(hit, "agent-tts-panel-presentation");\n            }',
    'agent-glb-hit-target-lifecycle');

// #endregion

// #region Exclusive directional input ownership; no second raycast loop
replace('site/src/main.js',
    'function updateXRImmersiveThumbstickNavigation(now, xrInput) {',
    'const xrUtilitySurfaceDirectionalLease = new Map();\nfunction updateXRImmersiveThumbstickNavigation(now, xrInput) {',
    'utility-joystick-lease-by-source');
replace('site/src/main.js',
    '    const activeRailPresenter = getActiveImmersiveRailPresenter();\n    const railPresenterVisible = !!(activeRailPresenter && activeRailPresenter.visible !== false);',
    '    // Only the central semantic hover can claim a utility surface. Keep the\n    // resulting lease until stick neutral, even across transient ray loss.\n    const focusTargetPrefixes = ["xr-settings-", "xr-accessibility-", "xr-system-overview-",\n        "xr-playlist-", "guidance-button-", "xr-agent-tts-"];\n    const liveFocusSources = new Set();\n    let utilityOwnsStick = false;\n    for (const controller of playlistControllers) {\n        const sourceId = resolveXRImmersiveJoystickSourceId(controller);\n        liveFocusSources.add(sourceId);\n        const targetId = String(controller.lastTargetId ?? "");\n        const ownsSurface = focusTargetPrefixes.some((prefix) => targetId.startsWith(prefix));\n        const magnitude = Math.max(Math.abs(Number(controller.thumbstickX) || 0),\n            Math.abs(Number(controller.thumbstickY) || 0));\n        if (ownsSurface)\n            xrUtilitySurfaceDirectionalLease.set(sourceId, targetId);\n        else if (magnitude <= XR_IMMERSIVE_STICK_DEADZONE)\n            xrUtilitySurfaceDirectionalLease.delete(sourceId);\n        utilityOwnsStick = utilityOwnsStick || xrUtilitySurfaceDirectionalLease.has(sourceId);\n    }\n    for (const sourceId of xrUtilitySurfaceDirectionalLease.keys()) {\n        if (!liveFocusSources.has(sourceId)) xrUtilitySurfaceDirectionalLease.delete(sourceId);\n    }\n    if (utilityOwnsStick) {\n        releaseXRImmersiveJoystickLease("xr-utility-panel-controller-focus");\n        return;\n    }\n    const activeRailPresenter = getActiveImmersiveRailPresenter();\n    const railPresenterVisible = !!(activeRailPresenter && activeRailPresenter.visible !== false);',
    'focus-owns-directional-input');
// #endregion




// #region Finite XR frosted-glass prompt presentation
// Reuse each guide's existing glass mesh. A short settled transition avoids
// costly fullscreen blur passes and never creates an input-blocking overlay.
replace('site/src/SpatialSectionTutorialGuide.js',
    '    currentStep = null;\n    target = null;',
    '    currentStep = null;\n    frostProgress = 0;\n    target = null;',
    'tutorial-frost-progress');
replace('site/src/SpatialSectionTutorialGuide.js',
    '        this.currentStep = step;\n        this.target = step?.target ?? null;',
    '        this.currentStep = step;\n        this.frostProgress = 0;\n        this.target = step?.target ?? null;',
    'tutorial-frost-new-prompt');
replace('site/src/SpatialSectionTutorialGuide.js',
    '        // Placement is exclusively owned by XRGuidanceRuntime and the stable\n        // XROverlayPanelSlot. Never chase an individual card or pivot at HMD.\n        void dt;\n        void camera;',
    '        // Animate only while an active prompt moves into its settled Aqua frost.\n        const next = Math.min(1, this.frostProgress + Math.max(0, dt) / 0.24);\n        if (next !== this.frostProgress) {\n            this.frostProgress = next;\n            const easing = next * next * (3 - 2 * next);\n            this.shell.material.opacity = THREE.MathUtils.lerp(0.22, 0.72, easing);\n            this.shell.material.color.setRGB(\n                THREE.MathUtils.lerp(0.02, 0.11, easing),\n                THREE.MathUtils.lerp(0.12, 0.28, easing),\n                THREE.MathUtils.lerp(0.22, 0.38, easing));\n        }\n        // Pose is exclusively owned by XRGuidanceRuntime. No HMD pivot.\n        void camera;',
    'tutorial-frost-finite-transition');
replace('site/src/SpatialAutonomousAgentPanel.js',
    '    statusText;\n    constructor() {',
    '    statusText;\n    frostProgress = 0;\n    constructor() {',
    'agent-frost-progress');
replace('site/src/SpatialAutonomousAgentPanel.js',
    '    setCopy(title, body) {\n        this.titleText.update(title);',
    '    setCopy(title, body) {\n        this.frostProgress = 0;\n        this.titleText.update(title);',
    'agent-frost-new-prompt');
replace('site/src/SpatialAutonomousAgentPanel.js',
    '    update() {\n        this.primaryButton.updateWorldHit();',
    '    update(dt = 1 / 60) {\n        const next = Math.min(1, this.frostProgress + Math.max(0, dt) / 0.24);\n        if (next !== this.frostProgress) {\n            this.frostProgress = next;\n            const easing = next * next * (3 - 2 * next);\n            this.shell.material.opacity = THREE.MathUtils.lerp(0.22, 0.70, easing);\n            this.shell.material.color.setRGB(\n                THREE.MathUtils.lerp(0.02, 0.105, easing),\n                THREE.MathUtils.lerp(0.12, 0.265, easing),\n                THREE.MathUtils.lerp(0.22, 0.375, easing));\n        }\n        this.primaryButton.updateWorldHit();',
    'agent-frost-finite-transition');
replace('site/src/XRAgentGuidancePresenter.js',
    '        void dt;\n        void camera;\n        this.panel.update();',
    '        void camera;\n        this.panel.update(dt);',
    'agent-delta-frost-step');
// #endregion

console.log('XR_GUIDANCE_PREVIEW_PASS=' + JSON.stringify(audit));
