import test from 'node:test';
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const source = process.env.JAMOS_SOURCE_PATH ?? 'source-work';
const url = pathToFileURL(resolve(source, 'site/src/xr/presentation/XRRealityPresentationController.js'));
const { XRRealityPresentationController } = await import(url.href);

test('direct VR is covered and bangle reversal remains inside the session', () => {
    let time = 0;
    let alpha = 0;
    let backgroundColor = null;
    const session = { mode: 'immersive-ar', environmentBlendMode: 'alpha-blend' };
    const calls = [];
    const renderer = {
        xr: { getSession: () => session },
        getClearAlpha: () => alpha,
        getClearColor: () => ({ clone: () => ({}) }),
        setClearColor: (_color, value) => { alpha = value; },
    };
    const material = () => ({ opacity: 0 });
    const gridFocus = { setRealityPresentation: (opacity, focus) => { gridFocus.opacity = opacity; gridFocus.focus = focus; } };
    const background = { root: {}, grid: { material: material(), visible: true }, gridFocus,
        sky: { material: material() }, stars: { material: material() } };
    const section = { setRealityPresentation: (opacity, focus) => { section.opacity = opacity; section.focus = focus; } };
    const skills = { setRealityPresentation: (opacity, focus) => { skills.opacity = opacity; skills.focus = focus; } };
    const scene = { get background() { return backgroundColor; },
        set background(value) { backgroundColor = value; } };
    const controller = new XRRealityPresentationController({ renderer, scene, background,
        getSection: () => section, getSkills: () => skills,
        getNative: () => null, getBoxArt: () => null, commit: (kind) => calls.push(kind), now: () => time });

    controller.enter('vr');
    assert.equal(controller.report().phase, 'stable-vr');
    assert.equal(alpha, 1);
    assert.ok(scene.background?.isColor);
    assert.equal(controller.request('ar'), true);
    time = 380;
    controller.advance(time);
    assert.ok(alpha > 0 && alpha < 1);
    assert.ok(gridFocus.opacity > 0 && gridFocus.focus > 0);
    const intermediate = alpha;
    assert.equal(controller.request('vr'), true);
    assert.equal(controller.coverage, intermediate);
    time = 1000;
    controller.advance(time);
    assert.equal(alpha, 1);
    assert.equal(controller.report().phase, 'stable-vr');
    assert.equal(session.mode, 'immersive-ar');
    assert.deepEqual(calls, ['vr']);
    assert.equal(controller.request('ar'), true);
    time = 2000;
    controller.advance(time);
    assert.equal(alpha, 0);
    assert.equal(background.grid.material.opacity, 0);
    assert.equal(background.grid.visible, false);
    assert.equal(gridFocus.opacity, 0);
    assert.ok(section.opacity > 0 && skills.opacity > 0);
    assert.equal(scene.background, null);
    assert.deepEqual(calls, ['vr', 'ar']);
    controller.exit();
    assert.equal(controller.report().phase, 'outside-session');
});
