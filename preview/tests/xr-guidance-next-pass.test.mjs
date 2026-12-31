import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const requireFromSource = createRequire(new URL('../../source/package.json', import.meta.url));
const THREE = requireFromSource('three');

const read = (file) => readFileSync('source/site/src/' + file,'utf8');

test('guidance buttons retain local-space colliders under scaled and rotated XR anchors', () => {
  const source = read('XRSpatialUIPrimitives.js');
  assert.match(source, /updateWorldHit:\s*\(\)\s*=>\s*\{[\s\S]*?hit\.position\.set\(0, 0, 0\)/);
  assert.doesNotMatch(source, /hit\.position\.copy\(root\.getWorldPosition/);
  const stage = new THREE.Group();
  stage.position.set(0.3, 1.58, -1.62);
  stage.rotation.set(0,0.24,0);
  stage.scale.setScalar(1.1);
  const button = new THREE.Group();
  button.position.set(0.18,-0.17,0.018);
  const hit = new THREE.Mesh(new THREE.BoxGeometry(0.22,0.066,0.064),new THREE.MeshBasicMaterial());
  button.add(hit);
  stage.add(button);
  stage.updateWorldMatrix(true,true);
  const world = button.getWorldPosition(new THREE.Vector3());
  const hitWorld = hit.getWorldPosition(new THREE.Vector3());
  assert.ok(world.distanceTo(hitWorld)<0.0001);
  const aim = world.clone().add(new THREE.Vector3(0,0,1));
  const ray=new THREE.Raycaster(aim,world.clone().sub(aim).normalize());
  assert.ok(ray.intersectObject(hit).length>0);
});
test('mode-dependent controller and hand targets expose strict visibility eligibility', () => {
  const source=read('XRGuidanceRuntime.js');
  assert.match(source,/syncControlEligibility/);
  assert.match(source,/notifyXRInteractionTargetStateChanged/);
  assert.match(source,/isControlEligible\(handle, family\)/);
  assert.match(source,/family === "tutorial"[\s\S]*?family === "agent"/);
  assert.match(source,/getGuidanceAnchor\?\.\(\)/);
  assert.match(source,/beginTutorialFarewell/);
});
test('guidance does not chase target or rotate toward headset',()=>{
 const tutorial=read('SpatialSectionTutorialGuide.js');
 const autonomous=read('XRAgentGuidancePresenter.js');
 assert.doesNotMatch(tutorial,/this\.lookAt\(TMP_V2\)/);
 assert.doesNotMatch(autonomous,/this\.lookAt\(TMP_VIEW\)/);
 const main=read('main.js');
 assert.match(main,/getGuidanceAnchor: \(\) => getXRFrontStageAnchor\("XROverlayPanelSlot"\)/);
 assert.match(main,/xr-utility-panel-controller-focus/);
});
test('authored control surface preserves existing GLB and correctly gates input',()=>{
 const panel=read('xr/presenters/XRAgentTTSDeactivatePanelPresenter.js');
 assert.match(panel,/notifyXRInteractionTargetStateChanged/);
 assert.match(panel,/jamosXRInputActive = canShow/);
 const main=read('main.js');
 assert.match(main,/\(xrImmersiveOverlayKind === 'none' && agentActive\)/);
 assert.match(main,/authored-settings-mode-toggle/);
});