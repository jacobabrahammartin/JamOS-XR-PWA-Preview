import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const buttonSource = readFileSync(new URL('./XRWristReturnToWebButton.js', import.meta.url), 'utf8');
const patchSource = readFileSync(new URL('./apply-xr-wrist-return-web.mjs', import.meta.url), 'utf8');

test('return-to-web button remains a separate lower-label surface', () => {
    assert.match(buttonSource, /XRWristLowerReturnToWebPanel/);
    assert.match(buttonSource, /createXRWristGeneratedPillGeometry/);
    assert.match(buttonSource, /buttonSurfaceBias/);
    assert.match(buttonSource, /xr-wrist-return-to-web/);
    assert.match(buttonSource, /acceptedModalities: \['controller', 'hand'\]/);
});

test('return-to-web routing never enters the AR/VR presentation route', () => {
    assert.match(patchSource, /requestedMode === "return-to-web"/);
    assert.match(patchSource, /handleWristReturnToWeb/);
    assert.match(patchSource, /Promise\.resolve\(this\.exit\(\)\)/);
    assert.doesNotMatch(patchSource, /setPresentationKind\(['"]return-to-web/);
});
