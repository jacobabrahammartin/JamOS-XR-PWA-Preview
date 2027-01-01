import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../../source/node_modules/three/build/three.module.js';

import { XRInputSourceRegistry } from '../../source/site/src/xr/input/XRInputSourceRegistry.js';
import {
    XRHandSurfaceProxyRig, XR_HAND_SURFACE_PROXY_KIND,
    XR_HAND_SURFACE_PROXY_EVENT,
} from '../../source/site/src/xr/hands/XRHandSurfaceProxyRig.js';
import { XRImmersiveHandRuntimeAuthority } from '../../source/site/src/xr/hands/XRImmersiveHandRuntimeAuthority.js';
import { XRHandPointerLifecycleAuthority } from '../../source/site/src/xr/hands/XRHandPointerLifecycleAuthority.js';
import {
    XRHandPresentationAuthority, XR_HAND_PRESENTATION_PHASE,
} from '../../source/site/src/xr/hands/XRHandPresentationAuthority.js';
import { XRHandMaterializationEffect } from '../../source/site/src/xr/hands/XRHandMaterializationEffect.js';
import { XRHandDematerializationEffect } from '../../source/site/src/xr/hands/XRHandDematerializationEffect.js';
import { XRHolographicHandRenderer } from '../../source/site/src/xr/hands/XRHolographicHandRenderer.js';
import {
    XR_HAND_JOINTS, XR_HAND_VISUAL_RIG_STATE,
} from '../../source/site/src/xr/hands/XRHandJointSampler.js';

test('physical controller remains present and has one identity across WebXR source migration', () => {
    const registry = new XRInputSourceRegistry();
    const controller = { handedness: 'right', gripSpace: {}, gamepad: { buttons: [] } };
    const hand = { handedness: 'right', hand: new Map([['wrist', {}]]) };

    registry.updateFromSession({ inputSources: [controller], trackedSources: [] }, 100);
    const epoch = registry.getOwnerEpoch('right');
    assert.equal(registry.getLane('right').controllerPresent, true);

    registry.updateFromSession({ inputSources: [hand], trackedSources: [controller] }, 120);
    assert.equal(registry.getLane('right').controllerPresent, true);
    assert.equal(registry.getLane('right').handPresent, true);
    assert.equal(registry.getLane('right').controllerSource, controller);
    assert.equal(registry.getOwnerEpoch('right'), epoch);
    assert.deepEqual(registry.getPhysicalSources(), [hand, controller]);
});

test('entry effect waits for the complete rig, loaded GLB and prepared voxel mesh', () => {
    const renderer = new XRHolographicHandRenderer({ scene: null, presentationAuthority: null });
    const hand = {
        handedness: 'left', sourcePresent: true,
        validJoints: XR_HAND_JOINTS.length,
        visualRigState: XR_HAND_VISUAL_RIG_STATE.COMPLETE_CURRENT,
        visualPoseEpoch: 1,
    };
    assert.equal(renderer.getEntryReadiness(hand), 'pending');
    const entry = {
        root: { isObject3D: true },
        boneByJointName: { size: XR_HAND_JOINTS.length },
        voxelPresenter: { voxelMesh: { isMesh: true } },
    };
    renderer.entries.set('left', entry);
    assert.equal(renderer.getEntryReadiness(hand), 'ready');
    entry.voxelPresenter.voxelMesh = null;
    assert.equal(renderer.getEntryReadiness(hand), 'pending');
    entry.voxelPresenter.lastBuildReason = 'source-missing-skinned-attributes';
    assert.equal(renderer.getEntryReadiness(hand), 'ready');
    entry.voxelPresenter.voxelMesh = { isMesh: true };
    hand.validJoints -= 1;
    assert.equal(renderer.getEntryReadiness(hand), 'pending');
    renderer.entries.clear();
});

test('entry transition remains dematerialized until renderer confirms readiness', () => {
    const authority = new XRHandPresentationAuthority({
        materializationEffect: new XRHandMaterializationEffect({ durationMs: 200 }),
        dematerializationEffect: new XRHandDematerializationEffect({ durationMs: 200 }),
        eventTarget: { addEventListener() {}, removeEventListener() {} },
    });
    authority.reset(0);
    const hand = { handedness: 'left', sourcePresent: true, validJoints: 25, phase: 'tracked' };
    const lane = { ownerKind: 'controller', controllerPresent: true };
    authority.observeModality(hand, lane, 100, 'pending');
    assert.equal(authority.getRecord('left').phase, XR_HAND_PRESENTATION_PHASE.DEMATERIALIZED);
    assert.equal(authority.getRecord('left').commandCount, 0);
    authority.observeModality(hand, lane, 120, 'ready');
    assert.equal(authority.getRecord('left').phase, XR_HAND_PRESENTATION_PHASE.MATERIALIZING);
    assert.equal(authority.getRecord('left').commandCount, 1);
    authority.observeModality(hand, lane, 130, 'pending');
    assert.equal(authority.getRecord('left').commandCount, 1);
    authority.dispose();
});

test('palm helper emits one semantic activation per deliberate contact hold', () => {
    const rig = new XRHandSurfaceProxyRig({ scene: null });
    const palm = rig.getProxy('left', XR_HAND_SURFACE_PROXY_KIND.THENAR_PROMINENCE);
    rig.advanceContact(palm, 0, 100);
    rig.publishPalmHelperContact(palm, 100);
    assert.equal(rig.consumeActivationEvents([]).length, 0);

    rig.advanceContact(palm, 0, 200);
    rig.publishPalmHelperContact(palm, 200);
    rig.publishPalmHelperContact(palm, 220);
    const first = rig.consumeActivationEvents([]);
    assert.equal(first.length, 1);
    assert.equal(first[0].type, XR_HAND_SURFACE_PROXY_EVENT.PALM_HELPER_ACTIVATED);
    assert.equal(first[0].handedness, 'left');

    rig.advanceContact(palm, 0.5, 240);
    rig.advanceContact(palm, 0, 260);
    rig.advanceContact(palm, 0, 360);
    rig.publishPalmHelperContact(palm, 360);
    assert.equal(rig.consumeActivationEvents([]).length, 1);
    rig.dispose();
});

test('palm and wrist actions retain independent command owners', () => {
    const runtime = Object.create(XRImmersiveHandRuntimeAuthority.prototype);
    const calls = [];
    runtime.handPresentation = {
        toggleManualVisibility: (side, atMs, cause) => calls.push(['hand', side, cause]),
    };
    runtime.reconcileManualPresentationCommandLane = (side, owned) => calls.push(['lease', side, owned]);
    runtime.wristControlPresenter = {
        requestWrist: (side) => calls.push(['wrist', side]),
    };
    assert.equal(runtime.consumeSurfaceProxyActivation({
        type: XR_HAND_SURFACE_PROXY_EVENT.PALM_HELPER_ACTIVATED, handedness: 'right', atMs: 100,
    }, 100), 'hand-visibility');
    assert.equal(runtime.consumeSurfaceProxyActivation({
        type: XR_HAND_SURFACE_PROXY_EVENT.LEFT_WRIST_ACTIVATED, wristHandedness: 'left', atMs: 200,
    }, 200), 'wrist-control');
    assert.deepEqual(calls, [['lease', 'right', true], ['hand', 'right', 'manual-palm-helper'], ['wrist', 'left']]);
});

test('explicit pointer retraction is accepted before extension finishes', () => {
    const pointer = new XRHandPointerLifecycleAuthority();
    pointer.requestVisibility('left', 'extended', 100);
    assert.equal(pointer.getState('left').phase, 'extending');
    pointer.requestVisibility('left', 'retracted', 140);
    assert.equal(pointer.getState('left').phase, 'retracting');
    pointer.updateTransition(pointer.getState('left'), 500);
    assert.equal(pointer.getState('left').phase, 'retracted');
});

test('spatial coherence rejects floor-offset and collapsed controller-held hand poses', () => {
    const renderer = new XRHolographicHandRenderer({ scene: null, presentationAuthority: null });
    const root = new THREE.Group();
    const wrist = new THREE.Bone();
    const indexTip = new THREE.Bone();
    wrist.position.set(0, 1, 0);
    indexTip.position.set(0.05, 1.02, -0.12);
    root.add(wrist, indexTip);
    root.updateMatrixWorld(true);

    const entry = {
        root,
        boneByJointName: new Map([
            ['wrist', wrist],
            ['index-finger-tip', indexTip],
        ]),
    };
    const handState = {
        joints: new Map([
            ['wrist', { valid: true, position: new THREE.Vector3(0, 1, 0) }],
            ['index-finger-tip', { valid: true, position: new THREE.Vector3(0.05, 1.02, -0.12) }],
        ]),
    };

    assert.equal(renderer.isSpatiallyCoherent(entry, handState), true);
    assert.equal(renderer.isCollapsedVisualRig(entry), false);

    root.position.set(0, -0.85, 0);
    root.updateMatrixWorld(true);
    assert.equal(renderer.isSpatiallyCoherent(entry, handState), false);

    root.position.set(0, 0, 0);
    indexTip.position.copy(wrist.position);
    root.updateMatrixWorld(true);
    assert.equal(renderer.isCollapsedVisualRig(entry), true);
});

function buildControllerAttachedHand(side = 'right') {
    const renderer = new XRHolographicHandRenderer({ scene: null, presentationAuthority: null });
    const root = new THREE.Group();
    const jointParent = new THREE.Group();
    root.add(jointParent);
    const boneByJointName = new Map();
    const joints = new Map();
    for (let i = 0; i < XR_HAND_JOINTS.length; i++) {
        const name = XR_HAND_JOINTS[i];
        const bone = new THREE.Bone();
        jointParent.add(bone);
        boneByJointName.set(name, bone);
        joints.set(name, {
            valid: true,
            position: new THREE.Vector3((i % 5) * 0.008, 1.01 + i * 0.002, -0.025),
            quaternion: new THREE.Quaternion(),
        });
    }
    joints.get('wrist').position.set(0, 1, 0);
    joints.get('index-finger-metacarpal').position.set(0.04, 1.03, -0.01);
    joints.get('middle-finger-metacarpal').position.set(0, 1.04, -0.01);
    joints.get('pinky-finger-metacarpal').position.set(-0.04, 1.03, -0.01);
    joints.get('index-finger-tip').position.set(0.08, 1.04, -0.05);
    const entry = { side, root, jointParent, boneByJointName };
    const hand = {
        handedness: side, sourcePresent: true,
        visualRigState: XR_HAND_VISUAL_RIG_STATE.COMPLETE_CURRENT,
        visualRigSourceEpoch: 4, visualPoseEpoch: 7,
        validJoints: XR_HAND_JOINTS.length, joints,
    };
    const controller = {
        handedness: side, sourcePresent: true,
        gripPosePhase: 'tracked', controllerSourceEpoch: 2,
        gripPosePosition: new THREE.Vector3(0, 1, 0),
        gripPoseQuaternion: new THREE.Quaternion(),
    };
    const grasp = renderer.controllerGrasp.getState(side);
    grasp.heldPresentation.physical.state = 'held';
    grasp.heldPresentation.physical.opticalTrust = 'trusted';
    return { renderer, entry, hand, controller, grasp };
}

test('one fixed wrist attachment follows controller translation and rotation despite optical drift', () => {
    const { renderer, entry, hand, controller } = buildControllerAttachedHand();
    assert.equal(renderer.commitCompleteVisualRig(entry, hand, controller, 1 / 72),
        'controller-held-fixed-attachment');
    const attachment = renderer.controllerHeldAttachment;
    assert.equal(attachment.getDiagnostics('right').anchorCount, 1);
    const initialWrist = entry.boneByJointName.get('wrist').getWorldPosition(new THREE.Vector3());
    assert.ok(initialWrist.distanceTo(controller.gripPosePosition) < 0.001);

    // Move the physical controller while Quest's optical wrist remains stale.
    controller.gripPosePosition.set(0.45, 1.42, -0.32);
    controller.gripPoseQuaternion.setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI / 2);
    hand.joints.get('wrist').position.set(0.03, 1.01, -0.01);
    assert.equal(renderer.commitCompleteVisualRig(entry, hand, controller, 1 / 72),
        'controller-held-retained-articulation');
    const wrist = entry.boneByJointName.get('wrist').getWorldPosition(new THREE.Vector3());
    assert.ok(wrist.distanceTo(controller.gripPosePosition) < 0.001);
    assert.ok(entry.boneByJointName.get('wrist').getWorldQuaternion(new THREE.Quaternion())
        .angleTo(controller.gripPoseQuaternion) < 0.001);
    assert.equal(attachment.getDiagnostics('right').anchorCount, 1);

    // The tracked wrist jitters near its expected position. The attachment
    // stays fixed, while relative finger articulation is allowed to change.
    const originalFinger = entry.boneByJointName.get('index-finger-tip')
        .getWorldPosition(new THREE.Vector3());
    const oldWrist = hand.joints.get('wrist').position.clone();
    for (const joint of hand.joints.values()) {
        joint.position.sub(oldWrist).applyQuaternion(controller.gripPoseQuaternion)
            .add(controller.gripPosePosition);
    }
    for (const joint of hand.joints.values())
        joint.quaternion.copy(controller.gripPoseQuaternion);
    hand.joints.get('index-finger-tip').position.y += 0.018;
    assert.equal(renderer.commitCompleteVisualRig(entry, hand, controller, 1 / 72),
        'controller-held-fixed-attachment');
    assert.ok(entry.boneByJointName.get('wrist').getWorldPosition(new THREE.Vector3())
        .distanceTo(controller.gripPosePosition) < 0.001);
    assert.ok(entry.boneByJointName.get('index-finger-tip').getWorldPosition(new THREE.Vector3())
        .distanceTo(originalFinger) > 0.005);
    assert.equal(attachment.getDiagnostics('right').anchorCount, 1);
});

test('the skinned mesh vertex follows the locked wrist, not the drifting optical wrist', () => {
    const { renderer, entry, hand, controller } = buildControllerAttachedHand();
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0], 3));
    geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute([
        XR_HAND_JOINTS.indexOf('wrist'), 0, 0, 0,
    ], 4));
    geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute([1, 0, 0, 0], 4));
    const mesh = new THREE.SkinnedMesh(geometry, new THREE.MeshBasicMaterial());
    entry.root.add(mesh);
    const skeleton = new THREE.Skeleton(XR_HAND_JOINTS.map((name) => entry.boneByJointName.get(name)));
    entry.root.updateMatrixWorld(true);
    mesh.bind(skeleton);

    assert.equal(renderer.commitCompleteVisualRig(entry, hand, controller, 1 / 72),
        'controller-held-fixed-attachment');
    skeleton.update();
    const initialVertex = mesh.applyBoneTransform(0, new THREE.Vector3(0, 0, 0));

    controller.gripPosePosition.set(0.42, 1.28, -0.21);
    for (const joint of hand.joints.values())
        joint.position.set(0, 0, 0);
    assert.equal(renderer.commitCompleteVisualRig(entry, hand, controller, 1 / 72),
        'controller-held-retained-articulation');
    skeleton.update();
    const nextVertex = mesh.applyBoneTransform(0, new THREE.Vector3(0, 0, 0));
    assert.ok(nextVertex.clone().sub(initialVertex)
        .distanceTo(new THREE.Vector3(0.42, 0.28, -0.21)) < 0.001);
    geometry.dispose();
    mesh.material.dispose();
    skeleton.dispose();
});

test('a floor jump or collapsed optical cohort never relocates the attached GLB skeleton', () => {
    const { renderer, entry, hand, controller, grasp } = buildControllerAttachedHand();
    renderer.commitCompleteVisualRig(entry, hand, controller, 1 / 72);
    controller.gripPosePosition.set(0.27, 1.31, -0.1);
    for (const joint of hand.joints.values()) {
        joint.position.set(0, 0, 0);
    }
    grasp.heldPresentation.physical.opticalTrust = 'untrusted';
    assert.equal(renderer.commitCompleteVisualRig(entry, hand, controller, 1 / 72),
        'controller-held-retained-articulation');
    assert.ok(entry.boneByJointName.get('wrist').getWorldPosition(new THREE.Vector3())
        .distanceTo(controller.gripPosePosition) < 0.001);
    assert.ok(entry.boneByJointName.get('index-finger-tip').getWorldPosition(new THREE.Vector3())
        .distanceTo(entry.boneByJointName.get('wrist').getWorldPosition(new THREE.Vector3())) > 0.035);
});

test('a real set-down unlocks wrist and source migration invalidates cached attachment', () => {
    const { renderer, entry, hand, controller, grasp } = buildControllerAttachedHand();
    renderer.commitCompleteVisualRig(entry, hand, controller, 1 / 72);
    controller.controllerSourceEpoch = 3;
    grasp.heldPresentation.physical.opticalTrust = 'untrusted';
    assert.equal(renderer.commitCompleteVisualRig(entry, hand, controller, 1 / 72),
        'withheld-controller-held-awaiting-credible-anchor');
    assert.equal(renderer.controllerHeldAttachment.getDiagnostics('right').calibrated, false);

    grasp.heldPresentation.physical.state = 'released';
    for (const joint of hand.joints.values()) {
        joint.position.add(new THREE.Vector3(0.8, 0.1, 0.2));
    }
    assert.equal(renderer.commitCompleteVisualRig(entry, hand, controller, 1 / 72),
        'tracked-complete-live-free');
    assert.ok(entry.boneByJointName.get('wrist').getWorldPosition(new THREE.Vector3())
        .distanceTo(hand.joints.get('wrist').position) < 0.001);
});

test('unresolved held relationship cannot render a floor-positioned false hand', () => {
    const { renderer, entry, hand, controller, grasp } = buildControllerAttachedHand();
    grasp.heldPresentation.physical.state = 'unknown';
    for (const joint of hand.joints.values())
        joint.position.y -= 1;
    assert.equal(renderer.commitCompleteVisualRig(entry, hand, controller, 1 / 72),
        'withheld-controller-relationship-unresolved');
    assert.equal(entry.committedVisualPoseEpoch, -1);
});

test('optical floor jump retains held ownership and blocks raw hand gestures', () => {
    const renderer = new XRHolographicHandRenderer({ scene: null, presentationAuthority: null });
    const solver = renderer.controllerGrasp;
    const state = solver.getState('right');
    const joints = new Map();
    for (const name of XR_HAND_JOINTS)
        joints.set(name, { valid: true, position: new THREE.Vector3(0.02, 1.02, 0), quaternion: new THREE.Quaternion() });
    joints.get('wrist').position.set(0, 1, 0);
    joints.get('index-finger-metacarpal').position.set(0.04, 1.03, 0);
    joints.get('pinky-finger-metacarpal').position.set(-0.04, 1.03, 0);
    joints.get('middle-finger-metacarpal').position.set(0, 1.04, 0);
    joints.get('index-finger-tip').position.set(0.08, 1.04, -0.04);
    const hand = { handedness: 'right', sourcePresent: true,
        visualRigState: XR_HAND_VISUAL_RIG_STATE.COMPLETE_CURRENT,
        visualRigSourceEpoch: 1, validJoints: XR_HAND_JOINTS.length, joints };
    const controller = { sourcePresent: true, gripPosePhase: 'tracked',
        gripPosePosition: new THREE.Vector3(0, 1, 0),
        gripPoseQuaternion: new THREE.Quaternion() };
    assert.equal(solver.classifyHeldOpticalTrust(state, hand, controller), 'trusted');
    state.heldPresentation.physical.state = 'held';
    for (const joint of joints.values()) joint.position.y -= 1;
    assert.equal(solver.computeLabPhysicalRelationship(state, hand, controller, 500), true);
    assert.equal(state.heldPresentation.physical.state, 'held');
    assert.equal(state.heldPresentation.physical.opticalTrust, 'untrusted');

    const runtime = Object.create(XRImmersiveHandRuntimeAuthority.prototype);
    runtime.input = { sourceRegistry: { getLane: () => ({ controllerPresent: true }) } };
    runtime.holographicHands = renderer;
    assert.equal(runtime.isOpticalHandInteractionTrusted('right', hand), false);
    for (const joint of joints.values()) joint.position.y += 1;
    assert.equal(solver.classifyHeldOpticalTrust(state, hand, controller), 'trusted');
    assert.equal(runtime.isOpticalHandInteractionTrusted('right', hand), true);
});

test('credible continuous separation releases held controller; source rebound cannot inherit trust', () => {
    const renderer = new XRHolographicHandRenderer({ scene: null, presentationAuthority: null });
    const solver = renderer.controllerGrasp;
    const state = solver.getState('left');
    const joints = new Map();
    for (const name of XR_HAND_JOINTS)
        joints.set(name, { valid: true, position: new THREE.Vector3(0.01, 1.02, 0), quaternion: new THREE.Quaternion() });
    joints.get('wrist').position.set(0, 1, 0);
    joints.get('index-finger-metacarpal').position.set(0.04, 1.03, 0);
    joints.get('pinky-finger-metacarpal').position.set(-0.04, 1.03, 0);
    joints.get('middle-finger-metacarpal').position.set(0, 1.04, 0);
    joints.get('index-finger-tip').position.set(0.08, 1.04, -0.04);
    const hand = { sourcePresent: true, visualRigSourceEpoch: 1, joints, validJoints: XR_HAND_JOINTS.length };
    const controller = { sourcePresent: true, gripPosePhase: 'tracked',
        gripPosePosition: new THREE.Vector3(0, 1, 0),
        gripPoseQuaternion: new THREE.Quaternion() };
    assert.equal(solver.classifyHeldOpticalTrust(state, hand, controller), 'trusted');
    state.heldPresentation.physical.state = 'held';
    for (let step = 1; step <= 12; step++) {
        for (const joint of joints.values()) joint.position.x += 0.05;
        solver.computeLabPhysicalRelationship(state, hand, controller, step * 100);
    }
    assert.equal(state.heldPresentation.physical.opticalTrust, 'trusted');
    assert.equal(state.heldPresentation.physical.state, 'released');
    hand.visualRigSourceEpoch = 2;
    assert.equal(solver.classifyHeldOpticalTrust(state, hand, controller), 'untrusted');
});

test('curled index remains eligible for a held-hand fist command', () => {
    const solver = new XRHolographicHandRenderer({ scene: null, presentationAuthority: null }).controllerGrasp;
    const state = solver.getState('right');
    const joints = new Map([
        ['wrist', { valid: true, position: new THREE.Vector3(0, 1, 0) }],
        ['index-finger-tip', { valid: true, position: new THREE.Vector3(0.045, 1, 0) }],
        ['index-finger-metacarpal', { valid: true, position: new THREE.Vector3(0.03, 1, 0) }],
        ['pinky-finger-metacarpal', { valid: true, position: new THREE.Vector3(-0.03, 1, 0) }],
    ]);
    const hand = { visualRigSourceEpoch: 1, joints };
    const controller = { gripPosePosition: new THREE.Vector3(0, 1, 0) };
    assert.equal(solver.hasPlausibleHandGeometry(hand), true);
    assert.equal(solver.classifyHeldOpticalTrust(state, hand, controller), 'trusted');
    joints.get('index-finger-tip').position.set(0, 1, 0);
    assert.equal(solver.hasPlausibleHandGeometry(hand), false);
    assert.equal(solver.classifyHeldOpticalTrust(state, hand, controller), 'untrusted');
});
