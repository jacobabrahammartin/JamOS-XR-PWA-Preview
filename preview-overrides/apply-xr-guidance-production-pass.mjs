import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const root = process.argv[2] ?? 'source';
const applied = [];
const replace = (path, before, after, name) => {
    const file = join(root, path);
    const source = readFileSync(file, 'utf8');
    const count = source.split(before).length - 1;
    if (count !== 1) throw new Error(`${name}: expected one anchor, found ${count}`);
    writeFileSync(file, source.replace(before, after));
    applied.push(name);
};
const replaceRegion = (path, start, end, next, name) => {
    const file = join(root, path);
    const source = readFileSync(file, 'utf8');
    const first = source.indexOf(start);
    const last = source.indexOf(end, first + start.length);
    if (first < 0 || last < 0 || source.indexOf(start, first + 1) !== -1
        || source.indexOf(end, last + 1) !== -1)
        throw new Error(`${name}: ambiguous source region`);
    writeFileSync(file, source.slice(0, first) + next + source.slice(last));
    applied.push(name);
};

replaceRegion('site/src/XRGuidanceRuntime.js',
    'function buildTutorialSteps(', 'function buildAgentSteps(',
    `const XR_TUTORIAL_SECTION_STEPS = Object.freeze({
    home: [
        ['XR orientation', 'The center card is your spotlight. Aim your controller ray or hand ray at a card, then select it.'],
        ['Move through cards', 'Use the XR rail navigation to move one card at a time. Point at a scrolling panel before moving the thumbstick to scroll that panel.'],
        ['Open and return', 'Select the focused card to explore. Use the XR Back control to return without losing your section.'],
    ],
    projects: [
        ['Projects rail', 'Move through the project cards and select a focused project to explore its media and details.'],
        ['Project folders', 'Use the folder action for the current project. Select documents, media, and nested folders with your controller or hand.'],
        ['Subsections and More', 'The More card offers additional project areas. Follow the XR dock actions to return to the project rail.'],
    ],
    about: [
        ['About timeline', 'Explore the spatial timeline. Aim at a year or entry and select it to focus that milestone.'],
        ['Move through years', 'Browse the timeline at its own pace, then use XR Back to return to the section rail.'],
    ],
    skills: [
        ['Skills', 'Browse each skill card in the XR spotlight and inspect its media and available dock actions.'],
        ['Explore further', 'Select the focused item for detail, then use XR Back to continue browsing.'],
    ],
    contact: [
        ['Contact', 'Browse the contact cards and focus the destination you want to inspect.'],
        ['Open a link', 'Select a contact action to open its external handoff, or use XR Back to keep exploring Jam OS XR.'],
    ],
    settings: [
        ['XR settings', 'Open the authored XR Settings panel. Point directly at a control to select it.'],
        ['Accessibility', 'Open the XR Accessibility panel for assistive options and voice assistance. Its controls are separate from environmental modes.'],
        ['Leave guidance', 'Turn Tutorial off in XR Settings whenever you wish. The guide will say goodbye and release its controls.'],
    ],
});
function buildTutorialSteps(route, target, activeLabel, activeDescription) {
    const section = routeTitle(route);
    const entries = XR_TUTORIAL_SECTION_STEPS[route] ?? XR_TUTORIAL_SECTION_STEPS.home;
    return entries.map(([title, body], index) => ({
        id: \`\${route}-xr-\${index}\`, object: target,
        title: index === 0 && activeLabel ? \`\${title}: \${activeLabel}\` : title,
        body: index === entries.length - 1 && activeDescription
            ? \`\${body} Current focus: \${activeDescription}\` : body,
        section, actionLabel: index === entries.length - 1 ? 'Done' : 'Next',
        secondaryLabel: 'Skip',
    }));
}
`,
    'xr-section-specific-tutorial-copy');

// One visual scale authority scales the shell, text, controls, and child hits.
replace('site/src/XRGuidanceRuntime.js',
    '        this.tutorialManager.position.set(0, 0, 0);',
    '        this.tutorialManager.guide.scale.setScalar(1.82);\n        this.agent.presenter.scale.setScalar(1.82);\n        this.tutorialManager.position.set(0, 0, 0);',
    'guidance-proportional-panel-and-hit-scale');

// Transmission with substantial surface roughness samples the rendered scene
// behind each bounded guidance shell. Keep text and hit children independent.
const frostedShell = `        this.shell.material.dispose();
        this.shell.material = new THREE.MeshPhysicalMaterial({
            color: 0x194c65, roughness: 0.72, metalness: 0,
            transmission: 0.52, thickness: 0.06, ior: 1.3,
            transparent: true, opacity: 0.72,
            depthTest: true, depthWrite: false, side: THREE.FrontSide,
            toneMapped: false,
        });
        this.shell.material.userData.jamosXRMaterialAuthority = 'xr-guidance-frosted-transmission';
        this.add(this.shell);`;
replace('site/src/SpatialSectionTutorialGuide.js',
    '        this.add(this.shell);', frostedShell, 'tutorial-local-frosted-transmission');
replace('site/src/SpatialAutonomousAgentPanel.js',
    '        this.add(this.shell);', frostedShell, 'autonomous-local-frosted-transmission');

// A real XR camera supplies listener pose; the reference camera is only the
// renderer entry point and can remain at its shell transform while immersed.
replace('site/src/XRGuidanceRuntime.js',
    'const V2 = new THREE.Vector3();\nconst Q0 = new THREE.Quaternion();',
    'const V2 = new THREE.Vector3();\nconst V3 = new THREE.Vector3();\nconst Q0 = new THREE.Quaternion();',
    'reused-listener-up-vector');
replace('site/src/main.js',
    '        camera: xrReferenceCamera,\n        ttsTransport: voiceSession.outputTransport,',
    '        camera: xrReferenceCamera,\n        getVoiceListenerCamera: () => renderer.xr.isPresenting\n            ? renderer.xr.getCamera(xrReferenceCamera) : xrReferenceCamera,\n        ttsTransport: voiceSession.outputTransport,',
    'live-xr-audio-listener-camera');
replace('site/src/XRGuidanceRuntime.js',
    '        this.ttsOrb.getWorldPosition(V0);\n        this.options.camera.getWorldPosition(V1);\n        this.options.camera.getWorldDirection(V2);\n        this.options.camera.getWorldQuaternion(Q0);\n        if (!this.ttsOrb.visible) V0.copy(V1).addScaledVector(V2, 0.4);\n        this.ttsTransport.setSpatialPose?.(\n            V0.toArray(), V1.toArray(), V2.toArray(),\n            new THREE.Vector3(0, 1, 0).applyQuaternion(Q0).toArray(),\n        );',
    '        const listenerCamera = this.options.getVoiceListenerCamera?.() ?? this.options.camera;\n        listenerCamera.updateWorldMatrix(true, false);\n        listenerCamera.getWorldPosition(V1);\n        listenerCamera.getWorldDirection(V2);\n        listenerCamera.getWorldQuaternion(Q0);\n        // Speech stays intelligible when right hand tracking briefly drops.\n        V0.copy(V1).addScaledVector(V2, 0.42);\n        V3.set(0, 1, 0).applyQuaternion(Q0);\n        this.ttsTransport.setSpatialPose?.(V0, V1, V2, V3);',
    'head-relative-speech-pose-without-frame-allocations');
replace('site/src/xr/voice/XRLocalVoiceOutputTransport.js',
    'const NOOP = () => undefined;',
    `const NOOP = () => undefined;
const readPoseAxis = (value, axis) => value?.isVector3 ? value.getComponent(axis) : value[axis];
function setPoseTriplet(node, prefix, value, time) {
    node[prefix + 'X']?.setValueAtTime(readPoseAxis(value, 0), time);
    node[prefix + 'Y']?.setValueAtTime(readPoseAxis(value, 1), time);
    node[prefix + 'Z']?.setValueAtTime(readPoseAxis(value, 2), time);
}`,
    'reused-audio-pose-helpers');
replace('site/src/xr/voice/XRLocalVoiceOutputTransport.js',
    `        this.pose = { emitter, listener, forward, up };
        if (!this.context) return;
        const time = this.context.currentTime;
        const set = (node, axes, values) => axes.forEach((axis, index) =>
            node[axis]?.setValueAtTime(values[index], time));
        set(this.panner, ['positionX', 'positionY', 'positionZ'], emitter);
        set(this.context.listener, ['positionX', 'positionY', 'positionZ'], listener);
        set(this.context.listener, ['forwardX', 'forwardY', 'forwardZ'], forward);
        set(this.context.listener, ['upX', 'upY', 'upZ'], up);`,
    `        const pose = this.pose ??= { emitter, listener, forward, up };
        pose.emitter = emitter;
        pose.listener = listener;
        pose.forward = forward;
        pose.up = up;
        if (!this.context) return;
        const time = this.context.currentTime;
        setPoseTriplet(this.panner, 'position', emitter, time);
        setPoseTriplet(this.context.listener, 'position', listener, time);
        setPoseTriplet(this.context.listener, 'forward', forward, time);
        setPoseTriplet(this.context.listener, 'up', up, time);`,
    'spatial-pose-vector-components');

// Keep the worker ready behind the initial chooser. The headset remains the
// inference device; the model is prepared before either mode speaks.
replace('site/src/xr/voice/XRLocalSpeechWorker.js',
    '    if (data.cancel) { latestId = 0; return; }',
    '    if (data.cancel) { latestId = 0; return; }\n    if (data.prepare) {\n        void model().then(() => self.postMessage({ id: data.id, ready: true }),\n            (error) => self.postMessage({ id: data.id, error: String(error?.message ?? error) }));\n        return;\n    }',
    'worker-explicit-model-preparation');
replace('site/src/xr/voice/XRLocalVoiceOutputTransport.js',
    '    worker = null;\n    pending = new Map();',
    '    worker = null;\n    pending = new Map();\n    preparation = null;\n    preparationSerial = -1;\n    inferenceTimeoutMs = 30000;\n    usesInjectedRender = false;',
    'transport-preparation-state');
replace('site/src/xr/voice/XRLocalVoiceOutputTransport.js',
    '        this.render = options.render ?? ((request) => this.renderLocal(request));',
    '        this.usesInjectedRender = typeof options.render === "function";\n        this.render = options.render ?? ((request) => this.renderLocal(request));',
    'injected-test-render-preparation-contract');
replace('site/src/xr/voice/XRLocalVoiceOutputTransport.js',
    '    getSpeechGain(buffer, volume = 1) {',
    `    prepare() {
        if (this.usesInjectedRender) return Promise.resolve(true);
        if (this.preparation) return this.preparation;
        const id = this.preparationSerial--;
        const task = this.render({ serial: id, prepare: true });
        let timer;
        const timeout = new Promise((_, reject) => {
            timer = setTimeout(() => reject(new Error('xr-local-model-preparation-timeout')), this.inferenceTimeoutMs);
        });
        this.preparation = Promise.race([task, timeout]).then(() => true, (error) => {
            this.lastError = String(error?.message ?? error);
            this.preparation = null;
            this.worker?.terminate?.();
            this.worker = null;
            this.pending.delete(id);
            throw error;
        }).finally(() => clearTimeout(timer));
        return this.preparation;
    }

    getSpeechGain(buffer, volume = 1) {`,
    'bounded-local-model-preparation');
replace('site/src/xr/voice/XRLocalVoiceOutputTransport.js',
    '            worker.postMessage({ id: request.serial, text: request.text, rate: request.rate });',
    '            worker.postMessage({ id: request.serial, text: request.text, rate: request.rate, prepare: request.prepare });',
    'worker-preparation-command');
replace('site/src/xr/voice/XRLocalVoiceOutputTransport.js',
    '                    this.render({ serial, text: item.text, rate: item.request.rate ?? 1 }), context.resume(),',
    '                    (this.usesInjectedRender\n                        ? this.render({ serial, text: item.text, rate: item.request.rate ?? 1 })\n                        : (async () => {\n                            await this.prepare();\n                            if (!isCurrent()) return null;\n                            let timer;\n                            try {\n                                return await Promise.race([\n                                    this.render({ serial, text: item.text, rate: item.request.rate ?? 1 }),\n                                    new Promise((_, reject) => { timer = setTimeout(() => reject(new Error("xr-local-inference-timeout")), this.inferenceTimeoutMs); }),\n                                ]);\n                            } finally { clearTimeout(timer); }\n                        })()), context.resume(),',
    'voice-request-prepares-before-inference');
replace('site/src/xr/voice/XRLocalVoiceOutputTransport.js',
    '                this.lastError = String(error?.message ?? error);\n                this.lastEndAt = Date.now();',
    '                this.lastError = String(error?.message ?? error);\n                if (this.lastError === "xr-local-inference-timeout") {\n                    this.worker?.terminate?.();\n                    this.worker = null;\n                    this.preparation = null;\n                    this.pending.clear();\n                }\n                this.lastEndAt = Date.now();',
    'bounded-worker-recovery');
replace('site/src/xr/voice/XRVoiceSessionCoordinator.js',
    "        this.publishSnapshot('session-began');",
    "        void Promise.resolve().then(() => this.outputTransport.prepare?.()).catch((error) => {\n            this.onError({ phase: 'local-model-preparation', error });\n        });\n        this.publishSnapshot('session-began');",
    'xr-session-voice-prewarm');

console.log('XR_GUIDANCE_PRODUCTION_PASS=' + JSON.stringify(applied));
