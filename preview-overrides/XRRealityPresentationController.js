// Preview-only WebXR presentation authority. The host XR loop supplies the clock.
import * as THREE from 'three';

const TARGET = Object.freeze({ ar: 0, vr: 1 });
const clamp = (n) => Math.max(0, Math.min(1, n));
const smooth = (t) => t * t * (3 - 2 * t);

export class XRRealityPresentationController {
    constructor({ renderer, scene, background, getSection, getSkills, getNative, getBoxArt, commit, now = () => performance.now() }) {
        Object.assign(this, { renderer, scene, background, getSection, getSkills, getNative, getBoxArt, commit, now });
        this.phase = 'outside-session';
        this.kind = null;
        this.target = null;
        this.coverage = 0;
        this.startCoverage = 0;
        this.startedAt = 0;
        this.durationMs = 760;
        this.revision = 0;
        this.previousBackground = null;
        this.previousClear = null;
        this.opaqueBackground = new THREE.Color(0x061c38);
        this.sample = { grid: 0, sky: 0, stars: 0, section: 1, skills: 1, native: 1, boxArt: 1, focus: 0 };
        this.dispatch = {
            'transition-to-ar': (time) => this.step(time),
            'transition-to-vr': (time) => this.step(time),
            'stable-vr': () => this.apply(0),
            'stable-ar': () => this.apply(0),
        };
    }

    enter(kind) {
        this.previousBackground = this.scene.background;
        this.previousClear = { color: this.renderer.getClearColor(new THREE.Color()).clone(), alpha: this.renderer.getClearAlpha() };
        this.kind = kind;
        this.target = kind;
        this.coverage = TARGET[kind];
        this.phase = `stable-${kind}`;
        this.apply(0);
    }

    request(kind) {
        if (this.phase === 'outside-session' || kind === this.target || TARGET[kind] == null) return false;
        this.advance(this.now());
        this.target = kind;
        this.startCoverage = this.coverage;
        this.startedAt = this.now();
        this.phase = `transition-to-${kind}`;
        this.scene.background = null;
        this.revision += 1;
        return true;
    }

    advance(now = this.now()) {
        this.dispatch[this.phase]?.(now);
    }

    step(now) {
        const distance = Math.abs(TARGET[this.target] - this.startCoverage);
        const t = clamp((now - this.startedAt) / Math.max(1, this.durationMs * distance));
        this.coverage = this.startCoverage + (TARGET[this.target] - this.startCoverage) * smooth(t);
        this.apply(Math.sin(Math.PI * t));
        if (t < 1) return;
        this.coverage = TARGET[this.target];
        this.kind = this.target;
        this.phase = `stable-${this.kind}`;
        this.apply(0);
        this.commit(this.kind);
    }

    apply(focus) {
        const v = clamp(this.coverage);
        const s = this.sample;
        // Each composition has its own profile. Grid is completely absent in AR.
        s.grid = 0.55 * smooth(v) * (1 - 0.24 * focus);
        s.sky = 0.025 + 0.595 * smooth(v);
        s.stars = 0.30 + 0.38 * smooth(v) * (1 - 0.38 * focus);
        s.section = 0.78 + 0.22 * smooth(v) - 0.22 * focus;
        s.skills = 0.82 + 0.18 * smooth(v) - 0.16 * focus;
        s.native = 0.62 + 0.30 * smooth(v) - 0.12 * focus;
        s.boxArt = 0.78 + 0.22 * smooth(v) - 0.22 * focus;
        s.focus = focus;
        // A scene background color guarantees an opaque full-view backstop in VR;
        // during a switch the XR framebuffer alpha reveals the compositor.
        this.scene.background = this.phase === 'stable-vr' ? this.opaqueBackground : null;
        this.renderer.setClearColor(0x000000, v);
        this.background.grid.material.opacity = s.grid;
        this.background.grid.visible = s.grid > 0.001;
        this.background.gridFocus?.setRealityPresentation(s.grid, focus, this.background.grid);
        this.background.sky.material.opacity = s.sky;
        this.background.stars.material.opacity = s.stars;
        this.getSection?.()?.setRealityPresentation?.(s.section, focus);
        this.getSkills?.()?.setRealityPresentation?.(s.skills, focus);
        this.getNative()?.setRealityPresentation?.(s.native, focus);
        this.getBoxArt()?.setRealityPresentation?.(s.boxArt, focus);
    }

    exit() {
        this.phase = 'outside-session';
        this.kind = null;
        this.target = null;
        this.revision += 1;
        this.getSection?.()?.setRealityPresentation?.(1, 0);
        this.getSkills?.()?.setRealityPresentation?.(1, 0);
        this.getNative()?.setRealityPresentation?.(1, 0);
        this.getBoxArt()?.setRealityPresentation?.(1, 0);
        this.background.gridFocus?.setRealityPresentation(0, 0, this.background.grid);
        this.scene.background = this.previousBackground;
        this.previousBackground = null;
        const prior = this.previousClear;
        this.previousClear = null;
        if (prior) this.renderer.setClearColor(prior.color, prior.alpha);
    }

    report() {
        return { phase: this.phase, kind: this.kind, target: this.target,
            revision: this.revision, coverage: this.coverage,
            clearAlpha: this.renderer.getClearAlpha(),
            sceneBackground: this.scene.background?.getHexString?.() ?? null,
            physicalMode: this.renderer.xr.getSession()?.mode ?? null,
            blendMode: this.renderer.xr.getSession()?.environmentBlendMode ?? null,
            tracks: { ...this.sample } };
    }
}
