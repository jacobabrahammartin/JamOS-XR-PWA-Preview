import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { XRLocalVoiceOutputTransport } from '../../../source/site/src/xr/voice/XRLocalVoiceOutputTransport.js';

test('a prepared worker is reused across XR speech requests', async () => {
    const commands = [];
    const worker = {
        postMessage(command) {
            commands.push(command);
            queueMicrotask(() => this.onmessage({ data: { id: command.id, ready: true } }));
        },
        terminate() {},
    };
    const transport = new XRLocalVoiceOutputTransport({ workerFactory: () => worker });
    assert.equal(await transport.prepare(), true);
    assert.equal(await transport.prepare(), true);
    assert.equal(commands.filter(({ prepare }) => prepare).length, 1);
    transport.dispose();
});

test('a timed out worker is retired and a later preparation can retry', async () => {
    let created = 0;
    let retired = 0;
    const transport = new XRLocalVoiceOutputTransport({ workerFactory: () => {
        const generation = ++created;
        return {
            postMessage(command) {
                if (generation === 2)
                    queueMicrotask(() => this.onmessage({ data: { id: command.id, ready: true } }));
            },
            terminate() { retired += 1; },
        };
    } });
    transport.inferenceTimeoutMs = 12;
    await assert.rejects(transport.prepare(), /xr-local-model-preparation-timeout/);
    assert.equal(retired, 1);
    assert.equal(await transport.prepare(), true);
    assert.equal(created, 2);
    transport.dispose();
});

test('guidance uses one proportional panel scale for visible controls and hit children', () => {
    const source = readFileSync('source/site/src/XRGuidanceRuntime.js', 'utf8');
    assert.match(source, /tutorialManager\.guide\.scale\.setScalar\(1\.82\)/);
    assert.match(source, /agent\.presenter\.scale\.setScalar\(1\.82\)/);
    assert.match(source, /getVoiceListenerCamera\?\.\(\)/);
    const tutorial = readFileSync('source/site/src/SpatialSectionTutorialGuide.js', 'utf8');
    const autonomous = readFileSync('source/site/src/SpatialAutonomousAgentPanel.js', 'utf8');
    assert.match(tutorial, /transmission: 0\.52, thickness: 0\.06/);
    assert.match(autonomous, /transmission: 0\.52, thickness: 0\.06/);
});
