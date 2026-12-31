import assert from 'node:assert/strict';
import { test } from 'node:test';
import { XRBrowserDiscreteNavigationGesture as Gesture, resolveXRBrowserAxisPair } from '../preview-overrides/xr-browser-navigation.mjs';

// Trace every emitted command; comparing only the final focused card can hide
// repeated intermediate navigation and snap-back defects.
function replay(gesture, startMs, durationMs, frameMs, axes, options = {}) {
  const steps = [];
  for (let elapsed = 0; elapsed <= durationMs; elapsed += frameMs) {
    const intent = gesture.sample({
      ...axes, hand: 'right', layout: 'rail',
      allNeutral: Math.abs(axes.x) <= 0.28 && Math.abs(axes.y) <= 0.28,
      ...options, timeMs: startMs + elapsed,
    });
    if (intent.axisX || intent.axisY) steps.push([intent.axisX, intent.axisY]);
  }
  return steps;
}

test('one accepted horizontal flick per gesture at 72/90/120Hz; holding never repeats', () => {
  for (const hz of [72, 90, 120]) {
    const g = new Gesture(), dt = 1000 / hz;
    replay(g, 0, 150, dt, {x:0,y:0});
    assert.deepEqual(replay(g, 200, 2600, dt, {x:1,y:0}), [[1,0]], hz+'Hz held forward');
    replay(g, 2850, 150, dt, {x:0,y:0});
    assert.deepEqual(replay(g, 3100, 800, dt, {x:1,y:0}), [[1,0]], hz+'Hz second flick');
    replay(g, 4000, 150, dt, {x:0,y:0});
    assert.deepEqual(replay(g, 4200, 800, dt, {x:-1,y:0}), [[-1,0]], hz+'Hz reverse');
  }
});

test('rail uses X only; Y input and vertically dominant diagonals cannot move cards', () => {
  const g = new Gesture();
  replay(g,0,100,10,{x:0,y:0});
  assert.deepEqual(replay(g,120,250,10,{x:0,y:-1}),[]);
  assert.deepEqual(replay(g,390,250,10,{x:0.68,y:0.98}),[]);
  assert.deepEqual(replay(g,660,250,10,{x:-0.9,y:0.04}),[[-1,0]]);
});

test('grid X changes column, Y changes row; neutral rearm is required', () => {
  const g = new Gesture();
  replay(g,0,100,10,{x:0,y:0},{layout:'grid'});
  assert.deepEqual(replay(g,120,300,10,{x:0.9,y:0.1},{layout:'grid'}),[[1,0]]);
  replay(g,440,100,10,{x:0,y:0},{layout:'grid'});
  assert.deepEqual(replay(g,560,300,10,{x:0.1,y:-0.9},{layout:'grid'}),[[0,-1]]);
});

test('OS grip/window reposition or layout handoff cannot replay held joystick input', () => {
  const g = new Gesture();
  replay(g,0,100,10,{x:0,y:0});
  assert.deepEqual(replay(g,120,100,10,{x:1,y:0}),[[1,0]]);
  g.suspend('horizon-window-grip');
  assert.deepEqual(replay(g,240,600,10,{x:1,y:0}),[]);
  replay(g,860,100,10,{x:0,y:0});
  assert.deepEqual(replay(g,980,100,10,{x:1,y:0}),[[1,0]]);
});

test('Quest controller axis pair locks per connection, not per frame', () => {
  const initial=resolveXRBrowserAxisPair([0,0,0.9,-0.2]);
  assert.equal(initial.lockedPair,'secondary');
  const next=resolveXRBrowserAxisPair([0.95,0.8,0.2,0],initial.lockedPair);
  assert.equal(next.pair,'secondary');
  assert.equal(next.x,0.2);
  assert.equal(resolveXRBrowserAxisPair([0.8,-0.1]).pair,'primary');
});

test('XR Browser navigation never wraps at card boundaries', async () => {
  const { resolve } = await import('node:path');
  const { pathToFileURL } = await import('node:url');
  const source=process.env.JAMOS_SOURCE_PATH;
  if (!source) return; // Standalone pure-unit execution without checkout.
  const module=await import(pathToFileURL(resolve(source,'site/src/input/XRBrowserNavigationAuthority.js')).href);
  const authority=new module.XRBrowserNavigationAuthority();
  authority.configure({route:'home',layout:'rail',length:4,focusIndex:0});
  const sequence=[authority.getFocusIndex()];
  for (const delta of [-1,-1,1,1,1,1,1,-1]) {
    authority.step(delta,'test');
    sequence.push(authority.getFocusIndex());
  }
  assert.deepEqual(sequence,[0,0,0,1,2,3,3,3,2]);
  assert.equal(authority.commitExact(2.6,'fractional-hit').status,'rejected');
});
