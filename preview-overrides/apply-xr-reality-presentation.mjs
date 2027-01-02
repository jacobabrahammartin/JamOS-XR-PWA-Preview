// Applies the Preview-only reality presentation layer after the wrist bridge.
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const root = process.argv[2] ?? 'source';
const replace = (path, before, after) => {
    const file = join(root, path);
    const source = readFileSync(file, 'utf8');
    const occurrences = source.split(before).length - 1;
    if (occurrences !== 1) throw new Error(`${path}: expected one integration anchor; found ${occurrences}: ${before.slice(0, 80)}`);
    writeFileSync(file, source.replace(before, after));
};

mkdirSync(join(root, 'site/src/xr/presentation'), { recursive: true });
copyFileSync('preview/preview-overrides/XRRealityPresentationController.js',
    join(root, 'site/src/xr/presentation/XRRealityPresentationController.js'));
copyFileSync('preview/preview-overrides/XRBoxArtFocusMaterial.js',
    join(root, 'site/src/xr/presentation/XRBoxArtFocusMaterial.js'));
copyFileSync('preview/preview-overrides/XRGridFocusVeil.js',
    join(root, 'site/src/xr/presentation/XRGridFocusVeil.js'));
copyFileSync('preview/preview-overrides/XRRealityBackdrop.js',
    join(root, 'site/src/xr/presentation/XRRealityBackdrop.js'));

const environment = 'site/src/XRBackgroundManager.js';
replace(environment, 'import * as THREE from "three";',
    'import * as THREE from "three";\nimport { XRGridFocusVeil } from "./xr/presentation/XRGridFocusVeil.js";\nimport { XRRealityBackdrop } from "./xr/presentation/XRRealityBackdrop.js";');
replace(environment, '        this.root.add(this.stars);',
    '        this.root.add(this.stars);\n        this.gridFocus = new XRGridFocusVeil(this);\n        this.realityBackdrop = new XRRealityBackdrop(this);');
replace(environment, '    dispose() {\n        this.grid.geometry.dispose();',
    '    dispose() {\n        this.gridFocus.dispose();\n        this.realityBackdrop.dispose();\n        this.grid.geometry.dispose();');

const adapter = 'site/src/JamOSXRAdapter.js';
replace(adapter, 'import { XRBackgroundManager } from "./XRBackgroundManager.js";',
    'import { XRBackgroundManager } from "./XRBackgroundManager.js";\nimport { XRRealityPresentationController } from "./xr/presentation/XRRealityPresentationController.js";');
replace(adapter, '    rendererClearSnapshot = null;', '    rendererClearSnapshot = null;\n    realityPresentation = null;');
replace(adapter,
    '        const currentKind = ({ "xr-ar": "ar", "xr-vr": "vr" })[\n            this.opts.modeGate?.getMode?.()\n        ] ?? null;',
    '        const currentKind = this.realityPresentation?.target ?? ({ "xr-ar": "ar", "xr-vr": "vr" })[\n            this.opts.modeGate?.getMode?.()\n        ] ?? null;');
replace(adapter,
    '        const alpha = ({ ar: 0, vr: 1 })[kind];\n        this.sessionManager?.setPresentationKind?.(kind);\n        this.opts.modeGate?.setMode?.(mode);\n        this.opts.core?.setMode?.(mode);\n        this.background?.setMode?.(kind);\n        this.opts.renderer?.setClearColor?.(0x000000, alpha);\n        this.refreshRuntimeUi?.(true);',
    '        return this.realityPresentation?.request(kind) ?? false;');
replace(adapter,
    '    notifyWristModeUnavailable(kind, physicalMode) {',
    '    finishRealityPresentation(kind) {\n        const mode = ({ ar: "xr-ar", vr: "xr-vr" })[kind];\n        this.sessionManager?.setPresentationKind?.(kind);\n        this.opts.modeGate?.setMode?.(mode);\n        this.opts.core?.setMode?.(mode);\n        this.refreshRuntimeUi?.(true);\n        try {\n            const session = this.opts.renderer?.xr?.getSession?.() ?? null;\n            const detail = Object.freeze({ kind, mode, session, physicalMode: this.sessionManager?.requestedSessionMode });\n            globalThis.dispatchEvent?.(new CustomEvent("jamos:xr-wrist-presentation-mode-changed", { detail }));\n        } catch {}\n    }\n\n    notifyWristModeUnavailable(kind, physicalMode) {');
// The original bridge emits at request time; the settled event is now emitted
// by finishRealityPresentation after the finite transition completes.
replace(adapter,
    '        try {\n            globalThis.dispatchEvent?.(new CustomEvent("jamos:xr-wrist-presentation-mode-changed", {\n                detail: Object.freeze({ kind, mode, session, physicalMode: this.sessionManager?.requestedSessionMode }),\n            }));\n        } catch {}\n        return true;',
    '        return true;');
replace(adapter,
    '        const mode = ({ ar: "xr-ar", vr: "xr-vr" })[kind];\n        return this.realityPresentation?.request(kind) ?? false;\n        return true;',
    '        void session;\n        return this.realityPresentation?.request(kind) ?? false;');
replace(adapter,
    '        this.background.setMode(committedKind === "ar" ? "ar" : "vr");',
    '        this.background.setMode(committedKind === "ar" ? "ar" : "vr");\n        this.realityPresentation = new XRRealityPresentationController({\n            renderer: this.opts.renderer, scene: this.opts.scene, background: this.background,\n            getSection: () => this.opts.getXRSectionVisuals?.(),\n            getSkills: () => this.opts.getXRSkillsBackdrop?.(),\n            getNative: () => this.opts.getXRNativeSceneVisuals?.(),\n            getBoxArt: () => this.opts.getXRIndexedBoxArtPresenter?.(),\n            commit: (next) => this.finishRealityPresentation(next),\n        });');
replace(adapter,
    '            this.opts.renderer.setClearColor(0x000000, committedKind === "ar" ? 0 : 1);',
    '            this.realityPresentation?.enter(committedKind);');
replace(adapter,
    '    onEnd() {',
    '    onEnd() {\n        this.realityPresentation?.exit();\n        this.realityPresentation = null;');
replace(adapter,
    '            this.opts.renderer.render(this.opts.scene, this.opts.camera);',
    '            this.realityPresentation?.advance(now);\n            this.opts.renderer.render(this.opts.scene, this.opts.camera);');
replace(adapter,
    '    // PASS69.391 — the XR host bridge swaps the already-existing shared XR',
    '    getRealityPresentationReport() { return this.realityPresentation?.report() ?? { phase: "outside-session" }; }\n    // PASS69.391 — the XR host bridge swaps the already-existing shared XR');

const main = 'site/src/main.js';
replace(main,
    '        renderer,\n        // Pass 69.11: the XR adapter receives ONLY the XR scene shell.',
    '        renderer,\n        getXRSectionVisuals: () => xrSectionVisuals,\n        getXRSkillsBackdrop: () => xrSkillsBackdrop,\n        getXRNativeSceneVisuals: () => xrNativeSceneVisuals,\n        getXRIndexedBoxArtPresenter: () => xrIndexedBoxArtPresenter,\n        // Pass 69.11: the XR adapter receives ONLY the XR scene shell.');

const native = 'site/src/xr/XRNativeSceneVisuals.js';
replace(native, '    mode = "vr";',
    '    mode = "vr";\n    realityOpacity = 1;\n    setRealityPresentation(opacity) { this.realityOpacity = opacity; }');
replace(native, '        this.uOpacity.value += (this.targetOpacity - this.uOpacity.value) * k;',
    '        this.uOpacity.value += (this.targetOpacity * this.realityOpacity - this.uOpacity.value) * k;');

const section = 'site/src/SectionVisualsSystem.js';
replace(section, 'export class SectionVisualsSystem {\n    root;',
    'export class SectionVisualsSystem {\n    root;\n    realityOpacity = 1;\n    realityFocus = 0;\n    setRealityPresentation(opacity, focus) {\n        this.realityOpacity = opacity;\n        this.realityFocus = focus;\n    }');
replace(section, '        const opacityScale = this.presentationMode === \'desktop\' ? this.currentState.opacity : Math.max(this.currentState.opacity, this.presentationMode === \'ar\' ? 0.64 : 0.80);',
    '        const opacityScale = (this.presentationMode === \'desktop\' ? this.currentState.opacity : Math.max(this.currentState.opacity, this.presentationMode === \'ar\' ? 0.64 : 0.80)) * this.realityOpacity;');
replace(section, '        this.globalUniforms.uDistortion.value = this.currentState.distortion;',
    '        this.globalUniforms.uDistortion.value = this.currentState.distortion * (1 - 0.25 * this.realityFocus);');

const skills = 'site/src/SkillsBackdropSystem.js';
replace(skills, 'export class SkillsBackdropSystem {\n    root;',
    'export class SkillsBackdropSystem {\n    root;\n    realityOpacity = 1;\n    realityFocus = 0;\n    setRealityPresentation(opacity, focus) {\n        this.realityOpacity = opacity;\n        this.realityFocus = focus;\n    }');
replace(skills, '        this.globalUniforms.uDistortion.value = this.distortion;',
    '        this.globalUniforms.uDistortion.value = this.distortion * (1 - 0.20 * this.realityFocus);');
replace(skills, '                    mat.uniforms.uOpacity.value = weight;',
    '                    mat.uniforms.uOpacity.value = weight * this.realityOpacity;');

const box = 'site/src/xr/presenters/XRIndexedBoxArtPresenter.js';
replace(box, "import * as THREE from 'three';",
    "import * as THREE from 'three';\nimport { createXRBoxArtFocusMaterial } from '../presentation/XRBoxArtFocusMaterial.js';");
replace(box, '    selectionEpoch = 0;',
    '    selectionEpoch = 0;\n    realitySource = null;\n    realityBaseScale = new THREE.Vector3(1, 1, 1);\n    realityFocusUniform = { value: 0 };\n    realityMaterials = [];\n    realityMeshes = [];\n    realityOpacity = 1;\n    realityFocus = 0;\n    setRealityPresentation(opacity, focus) {\n        this.realityOpacity = opacity;\n        this.realityFocus = focus;\n        this.realityFocusUniform.value = focus;\n        const instance = this.activeInstance;\n        if (!instance) return;\n        if (instance !== this.realitySource) this.prepareRealityMaterials(instance);\n        this.realityMaterials.forEach(({ material, baseOpacity }) => {\n            material.opacity = baseOpacity * opacity;\n        });\n        instance.scale.copy(this.realityBaseScale).multiplyScalar(1 + 0.014 * focus);\n    }\n    prepareRealityMaterials(instance) {\n        this.releaseRealityMaterials();\n        this.realitySource = instance;\n        this.realityBaseScale.copy(instance.scale);\n        instance.traverse((node) => {\n            if (!node.isMesh || !node.material) return;\n            const original = node.material;\n            this.realityMeshes.push({ node, original });\n            const clone = (source) => {\n                const material = createXRBoxArtFocusMaterial(source, this.realityFocusUniform);\n                this.realityMaterials.push({ material, baseOpacity: source.opacity });\n                return material;\n            };\n            node.material = Array.isArray(original) ? original.map(clone) : clone(original);\n        });\n    }\n    releaseRealityMaterials() {\n        this.realityMeshes.forEach(({ node, original }) => { node.material = original; });\n        this.realityMeshes.length = 0;\n        this.realityMaterials.forEach(({ material }) => material.dispose());\n        this.realityMaterials.length = 0;\n        this.realitySource = null;\n    }');
replace(box, '    releaseCommittedSource(reason) {',
    '    releaseCommittedSource(reason) {\n        this.releaseRealityMaterials();');
replace(box, '        this.activeInstance = loaded.instance;',
    '        this.activeInstance = loaded.instance;\n        this.setRealityPresentation(this.realityOpacity, this.realityFocus);');

// The wrist bridge's early assertion verifies the pre-transition implementation.
// Its full-suite fixture follows the settled presentation authority after this pass.
copyFileSync('preview/preview-overrides/xr-wrist-reality-bridge.test.mjs',
    join(root, 'tests/xr-wrist-mode-switch.test.mjs'));

console.log('Applied Preview-only XR reality coverage and composition tracks.');
