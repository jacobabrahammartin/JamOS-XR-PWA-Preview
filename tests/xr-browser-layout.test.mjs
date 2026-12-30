import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolveXRBrowserBounds, resolveXRBrowserWelcome, validateXRBrowserWelcome } from '../preview-overrides/xr-browser-layout.mjs';

test('welcome maintains the approved order across panel sizes and long titles', () => {
    for (const width of [320, 500, 720, 1024, 1440, 1920]) {
        for (const height of [320, 495, 600, 850, 1070]) {
            for (const titleHeight of [28, 54]) {
                const bounds = resolveXRBrowserBounds({ width, height });
                const plan = resolveXRBrowserWelcome(bounds, { titleHeight });
                assert.equal(validateXRBrowserWelcome(plan), 'valid', `${width}x${height}`);
                assert.ok(plan.hello.width <= bounds.width);
                assert.ok(plan.logo.width <= bounds.width);
                assert.ok(plan.controls.width <= bounds.width);
            assert.equal(plan.scroll, false);
            assert.ok(plan.contentBottom <= bounds.bottom + 1, `${width}x${height} overflow`);
            }
        }
    }
});
test('browser keyboard changes visible bounds without changing camera dimensions', () => {
    const snapshot = Object.freeze({ width: 1024, height: 768 });
    assert.deepEqual(resolveXRBrowserBounds(snapshot, { width: 1024, height: 420, offsetTop: 12, scale: 1 }),
        { left: 0, top: 12, right: 1024, bottom: 432, width: 1024, height: 420 });
    assert.equal(snapshot.height, 768);
    assert.equal(resolveXRBrowserBounds(snapshot, { width: 512, height: 384, scale: 2 }).width, 1024);
});
test('invalid band ordering is reported instead of silently accepted', () => {
    const plan = resolveXRBrowserWelcome({ left: 0, top: 0, right: 1024, bottom: 768, width: 1024, height: 768 });
    assert.equal(validateXRBrowserWelcome({ ...plan, logo: { ...plan.logo, top: 0 } }), 'xr-browser-welcome-band-overlap');
});
