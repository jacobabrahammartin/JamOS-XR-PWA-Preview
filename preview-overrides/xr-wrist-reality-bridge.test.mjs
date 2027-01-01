import test from 'node:test';
import assert from 'node:assert/strict';

import { JamOSXRAdapter } from '../site/src/JamOSXRAdapter.js';
import { XRSessionManager } from '../site/src/XRSessionManager.js';

test('VR prefers an AR-capable physical XR session and retains native VR fallback', () => {
    const manager = new XRSessionManager(null);
    const choices = manager.buildPresentationSessionChoices('vr');
    assert.deepEqual(choices.map(c => c.sessionMode), [
        'immersive-ar', 'immersive-ar', 'immersive-vr', 'immersive-vr',
    ]);
    assert.deepEqual(manager.buildPresentationSessionChoices('ar').map(c => c.sessionMode), [
        'immersive-ar', 'immersive-ar',
    ]);
});

test('presentation-kind transitions do not mutate the physical XRSession mode', () => {
    const manager = new XRSessionManager(null);
    manager.session = {};
    manager.requestedSessionMode = 'immersive-ar';
    manager.activeKind = 'vr';
    assert.equal(manager.setPresentationKind('ar'), 'ar');
    assert.equal(manager.getActiveKind(), 'ar');
    assert.equal(manager.requestedSessionMode, 'immersive-ar');
    assert.equal(manager.setPresentationKind('unsupported'), null);
    assert.equal(manager.getActiveKind(), 'ar');
});

function makeAdapter(initialMode = 'xr-vr', physicalMode = 'immersive-ar', blend = 'alpha-blend') {
    const calls = [];
    let currentMode = initialMode;
    const session = {};
    const adapter = Object.create(JamOSXRAdapter.prototype);
    Object.assign(adapter, {
        sessionManager: {
            getSession: () => session,
            requestedSessionMode: physicalMode,
            environmentBlendMode: blend,
            setPresentationKind: (kind) => calls.push(['session-presentation', kind]),
        },
        opts: {
            modeGate: {
                getMode: () => currentMode,
                setMode: (mode) => { currentMode = mode; calls.push(['mode-gate', mode]); },
            },
            core: { setMode: (mode) => calls.push(['core', mode]) },
            renderer: { setClearColor: (color, alpha) => calls.push(['clear', color, alpha]) },
        },
        background: { setMode: (mode) => calls.push(['background', mode]) },
        realityPresentation: {
            target: initialMode === 'xr-ar' ? 'ar' : 'vr',
            request(kind) {
                this.target = kind;
                calls.push(['transition-request', kind]);
                return true;
            },
        },
        refreshRuntimeUi: (force) => calls.push(['refresh', force]),
        exit: () => { throw new Error('wrist must not call exit()'); },
        enter: () => { throw new Error('wrist must not call enter()'); },
        notifyWristModeUnavailable: (kind, actualMode) => calls.push(['unavailable', kind, actualMode]),
    });
    return { adapter, calls, session, getMode: () => currentMode };
}

test('wrist VR to AR keeps the XR session and exposes passthrough', async () => {
    const { adapter, calls, getMode } = makeAdapter('xr-vr');
    assert.equal(await adapter.handleWristModeSelection({ requestedMode: 'ar' }), true);
    assert.equal(getMode(), 'xr-vr');
    assert.deepEqual(calls, [['transition-request', 'ar']]);
    adapter.finishRealityPresentation('ar');
    assert.equal(getMode(), 'xr-ar');
    assert.deepEqual(calls, [
        ['transition-request', 'ar'],
        ['session-presentation', 'ar'],
        ['mode-gate', 'xr-ar'],
        ['core', 'xr-ar'],
        ['refresh', true],
    ]);
});

test('wrist AR to VR keeps the XR session and covers passthrough opaquely', async () => {
    const { adapter, calls, getMode } = makeAdapter('xr-ar');
    assert.equal(await adapter.handleWristModeSelection({ requestedMode: 'vr' }), true);
    assert.equal(getMode(), 'xr-ar');
    adapter.finishRealityPresentation('vr');
    assert.equal(getMode(), 'xr-vr');
    assert.deepEqual(calls, [
        ['transition-request', 'vr'],
        ['session-presentation', 'vr'],
        ['mode-gate', 'xr-vr'],
        ['core', 'xr-vr'],
        ['refresh', true],
    ]);
});

test('native VR-only fallback refuses the bangle switch without exiting XR', async () => {
    const { adapter, calls, getMode } = makeAdapter('xr-vr', 'immersive-vr', 'opaque');
    assert.equal(await adapter.handleWristModeSelection({ requestedMode: 'ar' }), false);
    assert.equal(getMode(), 'xr-vr');
    assert.deepEqual(calls, [['unavailable', 'ar', 'immersive-vr']]);
});

test('opaque AR compositor refuses a false AR claim without exiting XR', async () => {
    const { adapter, calls, getMode } = makeAdapter('xr-vr', 'immersive-ar', 'opaque');
    assert.equal(await adapter.handleWristModeSelection({ requestedMode: 'ar' }), false);
    assert.equal(getMode(), 'xr-vr');
    assert.deepEqual(calls, [['unavailable', 'ar', 'immersive-ar']]);
});

test('duplicate bangle selection and unrecognized events do not alter XR', async () => {
    const { adapter, calls } = makeAdapter('xr-vr');
    assert.equal(await adapter.handleWristModeSelection({ requestedMode: 'vr' }), false);
    assert.equal(await adapter.handleWristModeSelection({ requestedMode: 'web' }), false);
    assert.deepEqual(calls, []);
});
