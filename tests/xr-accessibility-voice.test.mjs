import test from 'node:test';
import assert from 'node:assert/strict';
import { XRVoiceSessionCoordinator } from '../../source/site/src/xr/voice/XRVoiceSessionCoordinator.js';
import { XRLocalVoiceOutputTransport } from '../../source/site/src/xr/voice/XRLocalVoiceOutputTransport.js';

const flush = () => new Promise((resolve) => setImmediate(resolve));

function audio() {
    const sources = [];
    const param = { setValueAtTime() {} };
    const position = { positionX: param, positionY: param, positionZ: param };
    const context = {
        state: 'running', currentTime: 0, destination: {},
        listener: { ...position, forwardX: param, forwardY: param, forwardZ: param,
            upX: param, upY: param, upZ: param },
        createPanner: () => ({ ...position, connect() {} }),
        createGain: () => ({ gain: { value: 1 }, connect() {} }),
        createDynamicsCompressor: () => ({ threshold: { value: 0 }, knee: { value: 0 },
            ratio: { value: 0 }, attack: { value: 0 }, release: { value: 0 }, connect() {} }),
        createBufferSource: () => {
            const source = { connect() {}, disconnect() {}, start() { sources.push(source); },
                stop() { source.onended?.(); } };
            return source;
        },
        decodeAudioData: async () => ({ duration: 1 }),
        resume: async () => undefined, close: async () => undefined,
    };
    return { context, sources };
}

test('controller and hand semantic hover share accessibility voice without interrupting environmental speech', async () => {
    const { context, sources } = audio();
    const requested = [];
    const scope = new EventTarget();
    scope.navigator = { language: 'en-US' };
    const transport = new XRLocalVoiceOutputTransport({
        contextFactory: () => context,
        render: async (request) => { requested.push(request.text); return new ArrayBuffer(4); },
    });
    const coordinator = new XRVoiceSessionCoordinator({ scope, outputTransport: transport });
    const hover = (sourceId, targetId, label, action = 'hover-start') => {
        const event = new Event('jamos:xr-semantic-interaction');
        event.detail = { action, sourceId, targetId,
            target: { id: targetId, kind: 'spatial-card', label } };
        scope.dispatchEvent(event);
    };
    coordinator.beginSession({ environmentMode: 'tutorial' });
    coordinator.setAccessibilityMode(true);
    coordinator.setVoiceAssistanceEnabled(true);
    const tutorial = coordinator.speak('tutorial', 'Welcome to XR');
    await flush();
    hover('controller:right', 'card-1', 'Projects');
    assert.equal(coordinator.announceAccessibilityFocus({ label: 'Projects', text: 'Spotlight summary' }), false);
    hover('controller:right', 'card-1', 'Projects');
    hover('hand:right', 'card-2', 'Skills');
    assert.equal(transport.owner, 'tutorial');
    assert.deepEqual(transport.getSnapshot().queueOwners, ['accessibility']);
    sources[0].onended();
    await flush();
    assert.equal(await tutorial, true);
    assert.deepEqual(requested, ['Welcome to XR', 'Skills']);
    hover('hand:right', 'card-2', 'Skills', 'hover-end');
    hover('hand:right', 'card-2', 'Skills');
    await flush();
    assert.deepEqual(requested, ['Welcome to XR', 'Skills', 'Skills']);
    coordinator.setVoiceAssistanceEnabled(false);
    assert.equal(transport.state, 'idle');
    assert.equal(coordinator.environmentMode, 'tutorial');
    hover('controller:right', 'card-3', 'About');
    assert.equal(requested.length, 3);
    coordinator.dispose();
});

test('replacement speech preserves ducking state through the transport handoff', async () => {
    const { context, sources } = audio();
    const states = [];
    const transport = new XRLocalVoiceOutputTransport({ contextFactory: () => context,
        render: async () => new ArrayBuffer(4), onStateChange: (snapshot) => states.push(snapshot.state) });
    const first = transport.speak({ owner: 'accessibility', text: 'Old hover' });
    const second = transport.speak({ owner: 'tutorial', text: 'Primary narration' });
    await flush();
    assert.equal(await first, false);
    assert.deepEqual(states.slice(0, 2), ['starting', 'starting']);
    assert.equal(transport.state, 'speaking');
    sources[0].onended();
    assert.equal(await second, true);
    transport.dispose();
});
