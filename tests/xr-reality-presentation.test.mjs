import test from 'node:test';
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const source = process.env.JAMOS_SOURCE_PATH ?? 'source-work';
const url = pathToFileURL(resolve(source, 'site/src/xr/presentation/XRRealityPresentationController.js'));
const { XRRealityPresentationController } = await import(url.href);
const { XRBackgroundManager } = await import(pathToFileURL(resolve(source, 'site/src/XRBackgroundManager.js')).href);

test('direct VR is covered and bangle reversal remains inside the session', () => {
    let time = 0;
    let backgroundColor = null;
    const session = { mode: 'immersive-ar', environmentBlendMode: 'alpha-blend' };
    const calls = [];
    const renderer = {
        xr: { getSession: () => session },
        getClearAlpha: () => 0,
        setClearColor: () => { throw new Error('XR alpha-blend clear cannot establish VR coverage'); },
    };
    const background = new XRBackgroundManager();
    const gridFocus = background.gridFocus;
    const section = { setRealityPresentation: (opacity, focus) => { section.opacity = opacity; section.focus = focus; } };
    const skills = { setRealityPresentation: (opacity, focus) => { skills.opacity = opacity; skills.focus = focus; } };
    const scene = { get background() { return backgroundColor; },
        set background(value) { backgroundColor = value; } };
    const controller = new XRRealityPresentationController({ renderer, scene, background,
        getSection: () => section, getSkills: () => skills,
        getNative: () => null, getBoxArt: () => null, commit: (kind) => calls.push(kind), now: () => time });

    controller.enter('vr');
    assert.equal(controller.report().phase, 'stable-vr');
    assert.equal(renderer.getClearAlpha(), 0);
    assert.equal(scene.background, null);
    assert.equal(background.realityBackdrop.coverage.value, 1);
    assert.equal(background.realityBackdrop.mesh.visible, true);
    assert.equal(background.realityBackdrop.mesh.geometry, background.sky.geometry);
    assert.equal(background.realityBackdrop.material.transparent, false);
    assert.equal(background.realityBackdrop.material.blending, 0);
    assert.equal(background.realityBackdrop.material.depthWrite, false);
    assert.equal(controller.request('ar'), true);
    time = 380;
    controller.advance(time);
    assert.ok(background.realityBackdrop.coverage.value > 0 && background.realityBackdrop.coverage.value < 1);
    assert.ok(gridFocus.opacity.value > 0 && gridFocus.focus.value > 0);
    const intermediate = background.realityBackdrop.coverage.value;
    assert.equal(controller.request('vr'), true);
    assert.equal(controller.coverage, intermediate);
    time = 1000;
    controller.advance(time);
    assert.equal(background.realityBackdrop.coverage.value, 1);
    assert.equal(controller.report().phase, 'stable-vr');
    assert.equal(session.mode, 'immersive-ar');
    assert.deepEqual(calls, ['vr']);
    assert.equal(controller.request('ar'), true);
    time = 2000;
    controller.advance(time);
    assert.equal(background.realityBackdrop.coverage.value, 0);
    assert.equal(background.realityBackdrop.mesh.visible, false);
    assert.equal(background.grid.material.opacity, 0);
    assert.equal(background.grid.visible, false);
    assert.equal(gridFocus.opacity.value, 0);
    assert.ok(section.opacity > 0 && skills.opacity > 0);
    assert.equal(scene.background, null);
    assert.deepEqual(calls, ['vr', 'ar']);
    controller.exit();
    assert.equal(controller.report().phase, 'outside-session');
    background.dispose();
});
