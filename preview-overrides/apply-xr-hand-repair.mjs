// PWA Preview-only XR hand repair: operates on the pinned source checkout.
// Preserves production source and the existing hand, bangle, ray and voxel owners.
import { readFileSync, writeFileSync, copyFileSync } from 'node:fs';
import { join } from 'node:path';

const root = process.argv[2] ?? 'source';

function replaceExact(path, before, after, occurrences = 1) {
    const file = join(root, path);
    const source = readFileSync(file, 'utf8');
    const count = source.split(before).length - 1;
    if (count !== occurrences)
        throw new Error(path + ': expected ' + occurrences + ' anchors, got ' + count + ': ' + before.slice(0, 90));
    writeFileSync(file, source.replaceAll(before, after), 'utf8');
}

function replaceSection(path, start, end, replacement) {
    const file = join(root, path);
    const source = readFileSync(file, 'utf8');
    const startIndex = source.indexOf(start);
    const endIndex = source.indexOf(end, startIndex + start.length);
    if (startIndex < 0 || endIndex < 0 || source.indexOf(start, startIndex + start.length) !== -1)
        throw new Error(path + ': section anchors not unique: ' + start);
    writeFileSync(file, source.slice(0, startIndex) + replacement + source.slice(endIndex), 'utf8');
}

// #region Controller physical-source continuity
const registry = 'site/src/xr/input/XRInputSourceRegistry.js';
replaceExact(registry,
    '    getRevision() {\n        return this.revision;\n    }',
    '    getRevision() {\n        return this.revision;\n    }\n\n' +
    '    // Existing per-session observation, shared with controller pose resolution.\n' +
    '    getPhysicalSources() {\n        return this.sessionSourceScratch;\n    }');
replaceExact(registry,
    'if (!source?.hand || seen.has(source))',
    'if (!source || seen.has(source)\n' +
    '                        || (!source.hand && !source.gripSpace && !source.targetRaySpace && !source.gamepad))',
    2);

const raycaster = 'site/src/XRInputRaycaster.js';
replaceExact(raycaster,
    '        this.sourceRegistry.updateFromSession(session, nowMs);\n        const usedSources = this.usedInputSourceScratch;',
    '        this.sourceRegistry.updateFromSession(session, nowMs);\n' +
    '        // Retain controller identity when Quest moves a physical controller\n' +
    '        // from inputSources into trackedSources during simultaneous tracking.\n' +
    '        // The registry already resolves physical presence: no second sampler.\n' +
    '        const physicalSources = this.sourceRegistry.getPhysicalSources();\n' +
    '        for (const source of physicalSources) {\n' +
    '            if (!source.hand && !inputSources.includes(source))\n' +
    '                inputSources.push(source);\n' +
    '        }\n' +
    '        const usedSources = this.usedInputSourceScratch;');
// #endregion

// #region Entry visibility: require an actual renderable hand and voxel map
const handRenderer = 'site/src/xr/hands/XRHolographicHandRenderer.js';
replaceExact(handRenderer,
    '        this.diagnosticJointWorldPosition = new THREE.Vector3();',
    '        this.diagnosticJointWorldPosition = new THREE.Vector3();\n' +
    '        this.coherenceWristWorldPosition = new THREE.Vector3();\n' +
    '        this.coherenceIndexWorldPosition = new THREE.Vector3();');

replaceExact(handRenderer,
    '    findControllerState(controllerStates, handedness) {',
    '    getEntryReadiness(handState) {\n' +
    '        const entry = this.entries.get(handState?.handedness);\n' +
    '        const currentRig = handState?.sourcePresent === true\n' +
    '            && handState?.visualRigState === XR_HAND_VISUAL_RIG_STATE.COMPLETE_CURRENT\n' +
    '            && Number(handState?.validJoints) === XR_HAND_JOINTS.length\n' +
    '            && Number(handState?.visualPoseEpoch) > 0;\n' +
    '        const loadedRig = entry?.root?.isObject3D === true\n' +
    '            && entry?.boneByJointName?.size === XR_HAND_JOINTS.length;\n' +
    '        const voxelPresenter = entry?.voxelPresenter;\n' +
    '        const voxelReady = voxelPresenter?.voxelMesh?.isMesh === true;\n' +
    '        const voxelUnavailable = typeof voxelPresenter?.lastBuildReason === "string"\n' +
    '            && voxelPresenter.lastBuildReason !== "not-built" && !voxelReady;\n' +
    '        const presentationReady = this.voxelMaterializationEnabled === true\n' +
    '            ? voxelReady || voxelUnavailable : true;\n' +
    '        return currentRig && loadedRig && presentationReady ? "ready" : "pending";\n' +
    '    }\n\n' +
    '    isSpatiallyCoherent(entry, handState) {\n' +
    '        const wristJoint = handState?.joints?.get?.("wrist");\n' +
    '        const indexJoint = handState?.joints?.get?.("index-finger-tip");\n' +
    '        const wristBone = entry?.boneByJointName?.get?.("wrist");\n' +
    '        const indexBone = entry?.boneByJointName?.get?.("index-finger-tip");\n' +
    '        if (!wristJoint?.valid || !indexJoint?.valid\n' +
    '            || !wristBone?.isBone || !indexBone?.isBone)\n' +
    '            return false;\n' +
    '        wristBone.getWorldPosition(this.coherenceWristWorldPosition);\n' +
    '        indexBone.getWorldPosition(this.coherenceIndexWorldPosition);\n' +
    '        return this.coherenceWristWorldPosition.distanceTo(wristJoint.position) <= 0.20\n' +
    '            && this.coherenceIndexWorldPosition.distanceTo(indexJoint.position) <= 0.28;\n' +
    '    }\n\n' +
    '    isCollapsedVisualRig(entry) {\n' +
    '        const wrist = entry?.boneByJointName?.get?.("wrist");\n' +
    '        const index = entry?.boneByJointName?.get?.("index-finger-tip");\n' +
    '        if (!wrist?.isBone || !index?.isBone)\n' +
    '            return true;\n' +
    '        wrist.getWorldPosition(this.coherenceWristWorldPosition);\n' +
    '        index.getWorldPosition(this.coherenceIndexWorldPosition);\n' +
    '        return this.coherenceWristWorldPosition.distanceTo(this.coherenceIndexWorldPosition) < 0.035;\n' +
    '    }\n\n' +
    '    findControllerState(controllerStates, handedness) {');

replaceSection(handRenderer,
    '    commitCompleteVisualRig(entry, state, controller, relationshipDt) {',
    '    withholdVisualRig(entry, state) {',
    '    commitCompleteVisualRig(entry, state, controller, relationshipDt) {\n' +
    '        const committed = this.controllerGrasp.commitTrackedVisualPose?.(\n' +
    '            entry, state, controller, relationshipDt,\n' +
    '        ) === true;\n' +
    '        const coherent = committed && this.isSpatiallyCoherent(entry, state)\n' +
    '            && !this.isCollapsedVisualRig(entry);\n' +
    '        if (coherent) {\n' +
    '            entry.committedVisualRigSourceEpoch = Number(state?.visualRigSourceEpoch ?? -1);\n' +
    '            entry.committedVisualPoseEpoch = Number(state?.visualPoseEpoch ?? -1);\n' +
    '            const graspPhase = this.controllerGrasp.getState?.(entry.side)?.phase ?? "free";\n' +
    '            return graspPhase === "free"\n' +
    '                ? "tracked-complete-live-free"\n' +
    '                : "tracked-complete-live-" + graspPhase;\n' +
    '        }\n' +
    '        if (committed) {\n' +
    '            entry.committedVisualRigSourceEpoch = -1;\n' +
    '            entry.committedVisualPoseEpoch = -1;\n' +
    '            return this.isCollapsedVisualRig(entry)\n' +
    '                ? "withheld-collapsed-live-pose"\n' +
    '                : "withheld-spatially-incoherent-live-pose";\n' +
    '        }\n' +
    '        const rawCommitCount = this.applyCompleteJointPose(entry, state);\n' +
    '        const rawCoherent = rawCommitCount === XR_HAND_JOINTS.length\n' +
    '            && this.isSpatiallyCoherent(entry, state)\n' +
    '            && !this.isCollapsedVisualRig(entry);\n' +
    '        if (rawCoherent) {\n' +
    '            entry.committedVisualRigSourceEpoch = Number(state?.visualRigSourceEpoch ?? -1);\n' +
    '            entry.committedVisualPoseEpoch = Number(state?.visualPoseEpoch ?? -1);\n' +
    '            return "tracked-complete-raw-fallback";\n' +
    '        }\n' +
    '        entry.committedVisualRigSourceEpoch = -1;\n' +
    '        entry.committedVisualPoseEpoch = -1;\n' +
    '        return rawCommitCount === XR_HAND_JOINTS.length\n' +
    '            ? (this.isCollapsedVisualRig(entry) ? "withheld-collapsed-raw-pose" : "withheld-spatially-incoherent-raw-pose")\n' +
    '            : "withheld-complete-commit-rejected";\n' +
    '    }\n\n');

// #region Controller-held independent optical validation and rigid continuity
replaceExact(handRenderer,
    "        this.coherenceIndexWorldPosition = new THREE.Vector3();",
    "        this.coherenceIndexWorldPosition = new THREE.Vector3();\n" +
    "        this.coherenceGripQuaternion = new THREE.Quaternion();\n" +
    "        this.coherenceGripWorldQuaternion = new THREE.Quaternion();\n" +
    "        this.coherenceGripWorldPosition = new THREE.Vector3();\n" +
    "        this.coherenceDefaultWristQuaternion = new THREE.Quaternion();\n" +
    "        this.coherenceOpticalWristInverse = new THREE.Quaternion();\n" +
    "        this.coherenceOpticalJointQuaternion = new THREE.Quaternion();\n" +
    "        this.coherenceOpticalJointPosition = new THREE.Vector3();\n" +
    "        this.coherenceJointPose = new Map();");
replaceSection(handRenderer,
    "    commitCompleteVisualRig(entry, state, controller, relationshipDt) {",
    "    withholdVisualRig(entry, state) {",
    "    commitCompleteVisualRig(entry, state, controller, relationshipDt) {\n        const heldController = controller?.sourcePresent === true && controller?.gripPosePhase === \"tracked\"\n            && this.controllerGrasp.getState?.(entry.side)?.heldPresentation?.physical?.state !== \"released\";\n        if (heldController) {\n            const outcome = this.commitControllerHeldArticulatedPose(entry, state, controller);\n            const accepted = outcome === \"controller-held-articulated\" || outcome === \"controller-held-continuity\";\n            entry.committedVisualRigSourceEpoch = accepted ? Number(state?.visualRigSourceEpoch ?? -1) : -1;\n            entry.committedVisualPoseEpoch = accepted ? Number(state?.visualPoseEpoch ?? -1) : -1;\n            return outcome;\n        }\n        const committed = this.controllerGrasp.commitTrackedVisualPose?.(\n            entry, state, controller, relationshipDt,\n        ) === true;\n        const coherent = committed && this.isSpatiallyCoherent(entry, state)\n            && !this.isCollapsedVisualRig(entry);\n        if (coherent) {\n            entry.committedVisualRigSourceEpoch = Number(state?.visualRigSourceEpoch ?? -1);\n            entry.committedVisualPoseEpoch = Number(state?.visualPoseEpoch ?? -1);\n            return \"tracked-complete-live\";\n        }\n        const rawCommitCount = committed ? 0 : this.applyCompleteJointPose(entry, state);\n        if (rawCommitCount === XR_HAND_JOINTS.length\n            && this.isSpatiallyCoherent(entry, state) && !this.isCollapsedVisualRig(entry)) {\n            entry.committedVisualRigSourceEpoch = Number(state?.visualRigSourceEpoch ?? -1);\n            entry.committedVisualPoseEpoch = Number(state?.visualPoseEpoch ?? -1);\n            return \"tracked-complete-raw-fallback\";\n        }\n        entry.committedVisualRigSourceEpoch = -1;\n        entry.committedVisualPoseEpoch = -1;\n        return \"withheld-incoherent-optical-pose\";\n    }\n\n");
replaceExact(handRenderer,
    "            entry.lastPoseEpoch = -1;\n            entry.lastPoseSource = \"none\";",
    "            entry.lastPoseEpoch = -1;\n            entry.lastPoseSource = \"none\";\n            entry.controllerHeldContinuity = null;");
replaceExact(handRenderer,
    "    withholdVisualRig(entry, state) {",
    "    isControllerHeldSamplePlausible(state, controller) {\n        const wrist = state?.joints?.get?.(\"wrist\");\n        const index = state?.joints?.get?.(\"index-finger-tip\");\n        return wrist?.valid === true && index?.valid === true\n            && controller?.gripPosePosition?.isVector3 === true\n            && wrist.position.distanceTo(controller.gripPosePosition) <= 0.23\n            && index.position.distanceTo(wrist.position) >= 0.035;\n    }\n\n    captureControllerHeldPose(entry, state, controller) {\n        if (controller?.sourcePresent !== true || controller?.gripPosePhase !== \"tracked\"\n            || !this.isControllerHeldSamplePlausible(state, controller)\n            || this.controllerGrasp.getState?.(entry.side)?.heldPresentation?.physical?.opticalTrust !== \"trusted\")\n            return;\n        const inverse = this.coherenceGripQuaternion.copy(controller.gripPoseQuaternion).invert();\n        const joints = new Map();\n        for (const name of XR_HAND_JOINTS) {\n            const joint = state.joints.get(name);\n            joints.set(name, {\n                position: joint.position.clone().sub(controller.gripPosePosition).applyQuaternion(inverse),\n                quaternion: inverse.clone().multiply(joint.quaternion),\n            });\n        }\n        entry.controllerHeldContinuity = {\n            handEpoch: state.visualRigSourceEpoch,\n            controllerEpoch: controller.controllerSourceEpoch,\n            joints,\n        };\n    }\n\n    commitControllerHeldContinuity(entry, state, controller) {\n        const cache = entry?.controllerHeldContinuity;\n        if (!cache || cache.handEpoch !== state?.visualRigSourceEpoch\n            || cache.controllerEpoch !== controller?.controllerSourceEpoch\n            || controller?.sourcePresent !== true || controller?.gripPosePhase !== \"tracked\"\n            || cache.joints.size !== XR_HAND_JOINTS.length)\n            return false;\n        return this.writeControllerRelativePose(entry, controller, cache.joints);\n    }\n\n    writeControllerRelativePose(entry, controller, joints) {\n        if (!entry?.jointParent?.isObject3D || joints?.size !== XR_HAND_JOINTS.length)\n            return false;\n        for (const name of XR_HAND_JOINTS)\n            if (!joints.get(name) || !entry.boneByJointName.get(name)?.isBone)\n                return false;\n        entry.jointParent.updateWorldMatrix(true, false);\n        this.parentInverse.copy(entry.jointParent.matrixWorld).invert();\n        for (const name of XR_HAND_JOINTS) {\n            const cached = joints.get(name);\n            const bone = entry.boneByJointName.get(name);\n            this.coherenceGripWorldPosition.copy(cached.position)\n                .applyQuaternion(controller.gripPoseQuaternion).add(controller.gripPosePosition);\n            this.coherenceGripWorldQuaternion.copy(controller.gripPoseQuaternion).multiply(cached.quaternion);\n            this.poseMatrix.compose(this.coherenceGripWorldPosition, this.coherenceGripWorldQuaternion, ONE);\n            this.poseMatrix.premultiply(this.parentInverse);\n            this.poseMatrix.decompose(bone.position, bone.quaternion, this.poseScale);\n            bone.scale.set(1, 1, 1);\n            bone.updateMatrix();\n        }\n        entry.root.updateMatrixWorld(true);\n        return !this.isCollapsedVisualRig(entry);\n    }\n\n    commitControllerHeldArticulatedPose(entry, state, controller) {\n        if (controller?.gripPosePhase !== \"tracked\" || controller?.sourcePresent !== true)\n            return \"unavailable\";\n        const wrist = state?.joints?.get?.(\"wrist\");\n        const index = state?.joints?.get?.(\"index-finger-tip\");\n        const geometryReady = this.controllerGrasp.hasPlausibleHandGeometry(state);\n        const cache = entry.controllerHeldContinuity;\n        const cacheCurrent = cache?.handEpoch === state.visualRigSourceEpoch\n            && cache?.controllerEpoch === controller.controllerSourceEpoch;\n        if (!geometryReady)\n            return cacheCurrent && this.commitControllerHeldContinuity(entry, state, controller)\n                ? \"controller-held-continuity\" : \"withheld-collapsed-controller-hand\";\n\n        const calibrated = this.isControllerHeldSamplePlausible(state, controller);\n        if (calibrated)\n            this.captureControllerHeldPose(entry, state, controller);\n        const currentCache = entry.controllerHeldContinuity;\n        const current = currentCache?.handEpoch === state.visualRigSourceEpoch\n            && currentCache?.controllerEpoch === controller.controllerSourceEpoch;\n        if (calibrated && current)\n            return this.writeControllerRelativePose(entry, controller, currentCache.joints)\n                ? \"controller-held-articulated\" : \"withheld-controller-pose\";\n\n        const solverState = this.controllerGrasp.getState?.(entry.side);\n        const wristOffset = current\n            ? currentCache.joints.get(\"wrist\")?.position\n            : solverState?.kinematics?.wristAnchorPosition;\n        const wristRotation = current\n            ? currentCache.joints.get(\"wrist\")?.quaternion\n            : this.coherenceDefaultWristQuaternion.copy(solverState?.kinematics?.bindToGripQuaternion ?? new THREE.Quaternion())\n                .multiply(solverState?.pose?.quaternions?.get?.(\"wrist\") ?? new THREE.Quaternion());\n        if (!wristOffset?.isVector3 || !wristRotation?.isQuaternion)\n            return \"withheld-controller-anchor-unavailable\";\n\n        const inverseWrist = this.coherenceOpticalWristInverse.copy(wrist.quaternion).invert();\n        const pose = this.coherenceJointPose;\n        pose.clear();\n        for (const name of XR_HAND_JOINTS) {\n            const joint = state.joints.get(name);\n            if (!joint?.valid)\n                return \"withheld-incomplete-controller-articulation\";\n            const position = this.coherenceOpticalJointPosition.copy(joint.position)\n                .sub(wrist.position).applyQuaternion(inverseWrist);\n            const quaternion = this.coherenceOpticalJointQuaternion.copy(inverseWrist)\n                .multiply(joint.quaternion);\n            pose.set(name, {\n                position: position.clone().applyQuaternion(wristRotation).add(wristOffset),\n                quaternion: wristRotation.clone().multiply(quaternion),\n            });\n        }\n        return this.writeControllerRelativePose(entry, controller, pose)\n            ? \"controller-held-articulated\" : \"withheld-controller-pose\";\n    }\n\n    withholdVisualRig(entry, state) {");
// #endregion

const handPresentation = 'site/src/xr/hands/XRHandPresentationAuthority.js';
replaceExact(handPresentation,
    '    observeModality(handState, sourceLane, nowMs) {',
    '    observeModality(handState, sourceLane, nowMs, entryReadiness = "ready") {');
replaceExact(handPresentation,
    '        const currentPoseCode = Number(\n            handState?.sourcePresent === true\n            && Number(handState?.validJoints ?? 0) > 0\n        );',
    '        const currentPoseCode = Number(\n' +
    '            handState?.sourcePresent === true\n' +
    '            && Number(handState?.validJoints ?? 0) > 0\n' +
    '            && (record.entryMaterializationPhase !== XR_HAND_ENTRY_MATERIALIZATION_PHASE.ARMED\n' +
    '                || entryReadiness === "ready")\n' +
    '        );');
// #endregion

// #region Anatomical palm helper: one living proxy and one command authority
const surface = 'site/src/xr/hands/XRHandSurfaceProxyRig.js';
replaceExact(surface,
    '    RIGHT_WRIST_ACTIVATED: "right-wrist-activated",',
    '    RIGHT_WRIST_ACTIVATED: "right-wrist-activated",\n' +
    '    PALM_HELPER_ACTIVATED: "palm-helper-activated",');

const thenarStart = '        let thenarCurrent = side.thenarAnchorCalibratedSourceEpoch === side.sourceEpoch;';
const thenarEnd = '        // The index control uses the sampled proximal-joint quaternion as the live';
const thenarReplacement = [
'        // Calibrate the contact volume once for this optical source. Its authored',
'        // anatomical frame follows the *current* wrist/thumb/palm joints, rather',
'        // than remaining at the calibration pose when the hand articulates.',
'        let thenarCurrent = false;',
'        if (thumbMeta) {',
'            const thumbProminenceReference = this.positionScratch.copy(thumbMeta.position);',
'            if (thumbProximal)',
'                thumbProminenceReference.lerp(thumbProximal.position, CALIBRATION_PROFILE.thenar.thumbProximalBlendRatio);',
'            if (side.thenarAnchorCalibratedSourceEpoch !== side.sourceEpoch) {',
'                const trackedRise = Math.max(',
'                    Number(thumbMeta.radius) || 0,',
'                    Number(thumbProximal?.radius) || 0,',
'                    Number(palmBasis.wrist.radius) || 0,',
'                    palmWidth * CALIBRATION_PROFILE.thenar.surfaceRiseRatio,',
'                );',
'                side.thenarSurfaceRiseMeters = clamp(',
'                    trackedRise, CALIBRATION_PROFILE.thenar.minSurfaceRise, CALIBRATION_PROFILE.thenar.maxSurfaceRise,',
'                );',
'                side.thenarLengthBasisMeters = palmBasis.wrist.position.distanceTo(thumbProminenceReference);',
'                side.thenarWidthBasisMeters = thumbProminenceReference.distanceTo(palmBasis.indexMeta.position);',
'            }',
'            const thenarCenterline = this.positionScratch2.copy(thumbProminenceReference)',
'                .lerp(palmBasis.indexMeta.position, CALIBRATION_PROFILE.thenar.transverseTowardIndexRatio)',
'                .addScaledVector(side.longitudinalAxis, palmWidth * CALIBRATION_PROFILE.thenar.longitudinalTowardFingersRatio);',
'            const thenarSurfacePoint = this.localScratch.copy(thenarCenterline)',
'                .addScaledVector(palmBasis.palmarNormal, side.thenarSurfaceRiseMeters);',
'            const thenarAxis = this.localScratch2.copy(thumbProximal?.position ?? thumbMeta.position)',
'                .sub(thumbMeta.position);',
'            if (thenarAxis.lengthSq() <= EPSILON)',
'                thenarAxis.copy(thumbMeta.position).sub(palmBasis.wrist.position);',
'            thenarCurrent = this.setAnchorFromWorldFrame(',
'                side, side.thenarAnchor, thenarSurfacePoint, thenarAxis, palmBasis.palmarNormal,',
'            );',
'            if (thenarCurrent)',
'                side.thenarAnchorCalibratedSourceEpoch = side.sourceEpoch;',
'        }',
'',
].join('\n');
replaceSection(surface, thenarStart, thenarEnd, thenarReplacement);
replaceExact(surface,
    '    consumeActivationEvents(out = []) {',
    '    publishPalmHelperContact(proxy, nowMs) {\n' +
    '        // A held, explicitly qualified contact is an edge, not continuous\n' +
    '        // materialization polling. Wrist activation keeps its own path.\n' +
    '        switch (proxy?.kind) {\n' +
    '            case XR_HAND_SURFACE_PROXY_KIND.THENAR_PROMINENCE:\n' +
    '                if (proxy.contact === XR_SURFACE_PROXY_CONTACT.HELD && proxy.activationArmed) {\n' +
    '                    proxy.activationArmed = false;\n' +
    '                    this.pendingEvents.push(Object.freeze({\n' +
    '                        type: XR_HAND_SURFACE_PROXY_EVENT.PALM_HELPER_ACTIVATED,\n' +
    '                        handedness: proxy.handedness,\n' +
    '                        atMs: nowMs,\n' +
    '                    }));\n' +
    '                }\n' +
    '                break;\n' +
    '            default: break;\n' +
    '        }\n' +
    '    }\n\n' +
    '    consumeActivationEvents(out = []) {');
replaceExact(surface,
    '                this.advanceContact(proxy, gap, nowMs);\n            }\n        }\n\n        for (const wristSide of SIDES) {',
    '                this.advanceContact(proxy, gap, nowMs);\n' +
    '                this.publishPalmHelperContact(proxy, nowMs);\n' +
    '            }\n        }\n\n        for (const wristSide of SIDES) {');

const runtime = 'site/src/xr/hands/XRImmersiveHandRuntimeAuthority.js';
replaceExact(runtime,
    'XRHandSurfaceProxyRig, XR_HAND_SURFACE_PROXY_KIND, XR_SURFACE_PROXY_CONTACT, XR_SURFACE_PROXY_ELIGIBILITY',
    'XRHandSurfaceProxyRig, XR_HAND_SURFACE_PROXY_KIND, XR_HAND_SURFACE_PROXY_EVENT, XR_SURFACE_PROXY_CONTACT, XR_SURFACE_PROXY_ELIGIBILITY');

replaceExact(runtime,
    '            && this.isManualPresentationGestureLaneOwned(handedness) !== true;\n    }\n\n    isWristProxyContactEnabled',
    '            && this.handSprawlGesture.getRecord(handedness)?.phase === XR_HAND_SPRAWL_GESTURE_PHASE.NEUTRAL\n' +
    '            && this.getEstablishedHandCaptureOwner(handedness) === "none";\n' +
    '    }\n\n    isWristProxyContactEnabled');

replaceExact(runtime,
    '            this.handPresentation.observeModality?.(hand, sourceLane, nowMs);',
    '            this.handPresentation.observeModality?.(\n' +
    '                hand, sourceLane, nowMs,\n' +
    '                this.holographicHands.getEntryReadiness?.(hand) ?? "ready",\n' +
    '            );');

replaceExact(runtime,
    '        for (let i = 0; i < this.surfaceProxyEvents.length; i++) {\n' +
    '            const event = this.surfaceProxyEvents[i];\n' +
    '            this.wristControlPresenter.requestWrist?.(event?.wristHandedness, event?.atMs ?? nowMs);\n' +
    '        }',
    '        for (let i = 0; i < this.surfaceProxyEvents.length; i++)\n' +
    '            this.consumeSurfaceProxyActivation(this.surfaceProxyEvents[i], nowMs);');

replaceExact(runtime,
    '    getEstablishedHandCaptureOwner(handedness) {',
    '    consumeSurfaceProxyActivation(event, nowMs) {\n' +
    '        switch (event?.type) {\n' +
    '            case XR_HAND_SURFACE_PROXY_EVENT.PALM_HELPER_ACTIVATED:\n' +
    '                // Reuse the existing one-frame reservation rather than\n' +
    '                // allowing a poke or grab to start during a visibility command.\n' +
    '                this.reconcileManualPresentationCommandLane(\n' +
    '                    event.handedness, true, event.atMs ?? nowMs,\n' +
    '                );\n' +
    '                this.handPresentation.toggleManualVisibility?.(\n' +
    '                    event.handedness, event.atMs ?? nowMs, "manual-palm-helper",\n' +
    '                );\n' +
    '                return "hand-visibility";\n' +
    '            case XR_HAND_SURFACE_PROXY_EVENT.LEFT_WRIST_ACTIVATED:\n' +
    '            case XR_HAND_SURFACE_PROXY_EVENT.RIGHT_WRIST_ACTIVATED:\n' +
    '                this.wristControlPresenter.requestWrist?.(event.wristHandedness, event.atMs ?? nowMs);\n' +
    '                return "wrist-control";\n' +
    '            default: return "unrecognized";\n' +
    '        }\n' +
    '    }\n\n' +
    '    getEstablishedHandCaptureOwner(handedness) {');
// #endregion


 // #region Per-side optical trust shared by physical ownership and hand presentation
 const grasp = 'site/src/xr/hands/XRControllerHandGraspSolver.js';
 replaceExact(grasp,
     '            hasPrevious: false,\n            previousPalm: new THREE.Vector3(),',
     '            hasPrevious: false,\n            opticalTrust: "untrusted",\n            trustedWrist: new THREE.Vector3(),\n            trustedHandEpoch: -1,\n            hasTrustedWrist: false,\n            previousPalm: new THREE.Vector3(),');
 replaceExact(grasp,
     '        physical.hasPrevious = false;\n        state.wristAnchorDistance = Number.POSITIVE_INFINITY;',
     '        physical.hasPrevious = false;\n        physical.opticalTrust = "untrusted";\n        physical.hasTrustedWrist = false;\n        state.wristAnchorDistance = Number.POSITIVE_INFINITY;');
 replaceExact(grasp,
     '    computeLabPhysicalRelationship(state, handState, controller, nowMs) {',
     "    hasPlausibleHandGeometry(handState) {\n        const joints = handState?.joints;\n        const wrist = joints?.get?.(\"wrist\");\n        const indexTip = joints?.get?.(\"index-finger-tip\");\n        const indexMeta = joints?.get?.(\"index-finger-metacarpal\");\n        const pinkyMeta = joints?.get?.(\"pinky-finger-metacarpal\");\n        if (![wrist, indexTip, indexMeta, pinkyMeta].every(joint =>\n            joint?.valid === true && [joint.position.x, joint.position.y, joint.position.z].every(Number.isFinite)))\n            return false;\n        const length = wrist.position.distanceTo(indexTip.position);\n        const width = indexMeta.position.distanceTo(pinkyMeta.position);\n        return length >= 0.035 && length <= 0.28 && width >= 0.02 && width <= 0.24;\n    }\n\n    classifyHeldOpticalTrust(state, handState, controller) {\n        const physical = state?.heldPresentation?.physical;\n        if (!physical || !this.hasPlausibleHandGeometry(handState)) {\n            if (physical) physical.opticalTrust = \"untrusted\";\n            return \"untrusted\";\n        }\n        const wrist = handState.joints.get(\"wrist\").position;\n        const epoch = Number(handState.visualRigSourceEpoch ?? -1);\n        if (physical.trustedHandEpoch !== epoch) {\n            physical.hasTrustedWrist = false;\n            physical.trustedHandEpoch = epoch;\n        }\n        const distance = wrist.distanceTo(controller.gripPosePosition);\n        const near = distance <= 0.23;\n        const continuous = physical.hasTrustedWrist\n            && wrist.distanceTo(physical.trustedWrist) <= 0.18;\n        const trusted = near || continuous;\n        physical.opticalTrust = trusted ? \"trusted\" : \"untrusted\";\n        if (trusted) {\n            physical.trustedWrist.copy(wrist);\n            physical.hasTrustedWrist = true;\n        }\n        return physical.opticalTrust;\n    }\n\n    computeLabPhysicalRelationship(state, handState, controller, nowMs) {");
 replaceExact(grasp,
     '        physical.trackingLossEnteredAtMs = 0;\n\n        // Relationship classification needs wrist',
     "        physical.trackingLossEnteredAtMs = 0;\n        if (this.classifyHeldOpticalTrust(state, handState, controller) !== \"trusted\") {\n            physical.hasPrevious = false;\n            const retained = physical.state === \"held\" || physical.state === \"release-candidate\"\n                ? \"held\" : physical.state === \"released\" ? \"released\" : \"unknown\";\n            this.setPhysicalPresentationState(state, retained, \"optical-untrusted-retain-physical-owner\", now);\n            return true;\n        }\n\n        // Relationship classification needs wrist");
 // #endregion


 // #region Prevent untrusted optical input from creating hand interaction starts
 replaceExact(runtime,
     '    getSurfaceProxyEligibility(handedness, hand) {',
     "    isOpticalHandInteractionTrusted(handedness, hand) {\n        const lane = this.input?.sourceRegistry?.getLane?.(handedness);\n        if (lane?.controllerPresent !== true)\n            return hand?.sourcePresent === true;\n        return hand?.sourcePresent === true\n            && hand?.visualRigState === \"complete-current\"\n            && this.holographicHands?.controllerGrasp?.getState?.(handedness)\n                ?.heldPresentation?.physical?.opticalTrust === \"trusted\";\n    }\n\n    getSurfaceProxyEligibility(handedness, hand) {");
 replaceExact(runtime,
     '        const lane = this.input?.sourceRegistry?.getLane?.(handedness) ?? null;\n        return lane?.ownerKind === "hand" && hand?.sourcePresent === true',
     '        const lane = this.input?.sourceRegistry?.getLane?.(handedness) ?? null;\n        if (!this.isOpticalHandInteractionTrusted(handedness, hand))\n            return XR_SURFACE_PROXY_ELIGIBILITY.SOURCE_UNAVAILABLE;\n        return lane?.ownerKind === "hand" && hand?.sourcePresent === true');
 replaceExact(runtime,
     '            const interactionReady = this.reconcileHandLane(hand, nowMs);',
     '            const interactionReady = this.reconcileHandLane(hand, nowMs)\n                && this.isOpticalHandInteractionTrusted(handedness, hand);');
 replaceExact(runtime,
     '                && Number(hand?.validJoints ?? 0) > 0;\n            if (manualSprawlEligible)',
     '                && Number(hand?.validJoints ?? 0) > 0\n                && this.isOpticalHandInteractionTrusted(handedness, hand);\n            if (manualSprawlEligible)');
 replaceExact(runtime,
     '        const active = coexistence.handInteractionActive\n            && this.handSessionPresentationPhase === XR_HAND_SESSION_PRESENTATION_PHASE.ACTIVE;',
     '        const active = coexistence.handInteractionActive\n            && this.isOpticalHandInteractionTrusted(handedness, handState)\n            && this.handSessionPresentationPhase === XR_HAND_SESSION_PRESENTATION_PHASE.ACTIVE;');
 // #endregion

// #region Fist-to-sprawl: timed anatomical proof, not derivative-rate guess
const sprawl = 'site/src/xr/hands/XRHandSprawlGestureResolver.js';
replaceExact(sprawl, '    maxSprawlCommitMs: 160,', '    maxSprawlCommitMs: 220,');
replaceExact(sprawl,
    '                    && opennessDelta >= PROFILE.minOpennessDelta\n' +
    '                    && record.peakExpansionVelocity >= PROFILE.minExpansionVelocityPerSecond;',
    '                    && opennessDelta >= PROFILE.minOpennessDelta;');
replaceExact(sprawl,
    '                const openedTooSlowly = metrics.openScore >= PROFILE.releaseOpenScore\n' +
    '                    && record.peakExpansionVelocity < PROFILE.minExpansionVelocityPerSecond;\n' +
    '                if (elapsed > PROFILE.maxSprawlCommitMs || openedTooSlowly) {',
    '                // The authorized opening interval already bounds speed; a\n' +
    '                // noisy velocity derivative cannot veto an anatomical commit.\n' +
    '                if (elapsed > PROFILE.maxSprawlCommitMs) {');
// #endregion

// #region Reversible distance-pointer lifecycle
const pointer = 'site/src/xr/hands/XRHandPointerLifecycleAuthority.js';
replaceExact(pointer,
    '            case target === "retracted" && record.phase === XR_HAND_POINTER_PHASE.EXTENDED:',
    '            case target === "retracted" && (\n' +
    '                record.phase === XR_HAND_POINTER_PHASE.EXTENDED\n' +
    '                || record.phase === XR_HAND_POINTER_PHASE.EXTENDING\n' +
    '            ):');
// The ray presenter already takes its retraction start from the *current*
// displayed reticle, so reversal retains visual continuity without new pose logic.
// #endregion


// #region Fixed grip-to-wrist authority and canonical full-rig render handoff
// This final transform supersedes the previous continually recaptured grip
// snapshot. Per-side attachment remains fixed until a genuine release or a
// source-epoch transition; optical data can update finger articulation only.
copyFileSync(
    'preview/preview-overrides/XRControllerHandAttachmentAuthority.js',
    join(root, 'site/src/xr/hands/XRControllerHandAttachmentAuthority.js'),
);

replaceExact(handRenderer,
    'import { XRControllerHandGraspSolver } from "./XRControllerHandGraspSolver.js";',
    'import { XRControllerHandGraspSolver } from "./XRControllerHandGraspSolver.js";\n' +
    'import { XRControllerHandAttachmentAuthority, XR_HELD_HAND_ATTACHMENT_RESULT } from "./XRControllerHandAttachmentAuthority.js";');
replaceExact(handRenderer,
    '        this.controllerGrasp = new XRControllerHandGraspSolver();',
    '        this.controllerGrasp = new XRControllerHandGraspSolver();\n' +
    '        this.controllerHeldAttachment = new XRControllerHandAttachmentAuthority();');
replaceExact(handRenderer,
    '        this.controllerGrasp.reset?.();',
    '        this.controllerGrasp.reset?.();\n' +
    '        this.controllerHeldAttachment.resetAll();', 2);

replaceSection(handRenderer,
    '    commitCompleteVisualRig(entry, state, controller, relationshipDt) {',
    '    isControllerHeldSamplePlausible(state, controller) {',
    [
        '    commitCompleteVisualRig(entry, state, controller, relationshipDt) {',
        '        const graspState = this.controllerGrasp.getState?.(entry.side);',
        '        const physical = graspState?.heldPresentation?.physical?.state ?? "unknown";',
        '        const heldResult = this.controllerHeldAttachment.commit(',
        '            entry, state, controller, graspState, this.controllerGrasp,',
        '        );',
        '        if (heldResult !== XR_HELD_HAND_ATTACHMENT_RESULT.FREE) {',
        '            const accepted = heldResult === XR_HELD_HAND_ATTACHMENT_RESULT.ATTACHED',
        '                || heldResult === XR_HELD_HAND_ATTACHMENT_RESULT.RETAINED;',
        '            entry.committedVisualRigSourceEpoch = accepted',
        '                ? Number(state?.visualRigSourceEpoch ?? -1) : -1;',
        '            entry.committedVisualPoseEpoch = accepted',
        '                ? Number(state?.visualPoseEpoch ?? -1) : -1;',
        '            return heldResult;',
        '        }',
        '',
        '        // A controller pose by itself does not establish a hand grip.',
        '        // Until ownership resolves, do not render a floor-jumped optical',
        '        // pose as an entirely separate holographic hand.',
        '        const controllerAvailable = controller?.sourcePresent === true',
        '            && controller?.gripPosePhase === "tracked";',
        '        if (controllerAvailable && physical !== "released") {',
        '            entry.committedVisualRigSourceEpoch = -1;',
        '            entry.committedVisualPoseEpoch = -1;',
        '            return "withheld-controller-relationship-unresolved";',
        '        }',
        '',
        '        const committed = this.controllerGrasp.commitTrackedVisualPose?.(',
        '            entry, state, controller, relationshipDt,',
        '        ) === true;',
        '        const coherent = committed && this.isSpatiallyCoherent(entry, state)',
        '            && !this.isCollapsedVisualRig(entry);',
        '        if (coherent) {',
        '            entry.committedVisualRigSourceEpoch = Number(state?.visualRigSourceEpoch ?? -1);',
        '            entry.committedVisualPoseEpoch = Number(state?.visualPoseEpoch ?? -1);',
        '            return "tracked-complete-live-free";',
        '        }',
        '        const rawCount = committed ? 0 : this.applyCompleteJointPose(entry, state);',
        '        if (rawCount === XR_HAND_JOINTS.length',
        '            && this.isSpatiallyCoherent(entry, state)',
        '            && !this.isCollapsedVisualRig(entry)) {',
        '            entry.committedVisualRigSourceEpoch = Number(state?.visualRigSourceEpoch ?? -1);',
        '            entry.committedVisualPoseEpoch = Number(state?.visualPoseEpoch ?? -1);',
        '            return "tracked-complete-raw-free";',
        '        }',
        '        entry.committedVisualRigSourceEpoch = -1;',
        '        entry.committedVisualPoseEpoch = -1;',
        '        return "withheld-incoherent-free-hand";',
        '    }',
        '',
    ].join('\n'));
replaceSection(handRenderer,
    '    isControllerHeldSamplePlausible(state, controller) {',
    '    withholdVisualRig(entry, state) {',
    '');
replaceExact(handRenderer,
    '                sourceSuppressed: this.suppressedHandedness.has(side),',
    '                sourceSuppressed: this.suppressedHandedness.has(side),\n' +
    '                heldAttachment: this.controllerHeldAttachment.getDiagnostics(side),');
// #endregion


// #region Canonical spatial credibility and event-driven hand provenance
// The sampler remains the sole optical-pose source. A complete cohort is not
// independently sufficient to authorize a visible world-space hand or gesture.
copyFileSync(
    'preview/preview-overrides/XRHandPoseCredibilityAuthority.js',
    join(root, 'site/src/xr/hands/XRHandPoseCredibilityAuthority.js'),
);
copyFileSync(
    'preview/preview-overrides/XRHandSceneProvenanceAuthority.js',
    join(root, 'site/src/xr/hands/XRHandSceneProvenanceAuthority.js'),
);

const sampler = 'site/src/xr/hands/XRHandJointSampler.js';
replaceExact(sampler, 'import * as THREE from "three";',
    'import * as THREE from "three";\n' +
    'import { XRHandPoseCredibilityAuthority } from "./XRHandPoseCredibilityAuthority.js";');
replaceExact(sampler,
    '    states = [this.left, this.right];',
    '    states = [this.left, this.right];\n' +
    '    poseCredibility = new XRHandPoseCredibilityAuthority(XR_HAND_JOINTS);');
replaceExact(sampler,
    '        sourcePresent: false,\n        phase: "unavailable",',
    '        sourcePresent: false,\n' +
    '        spatialCredibility: "withheld",\n' +
    '        spatialCredibilityReason: "awaiting-current-hand",\n' +
    '        spatialCredibilityEpoch: -1,\n' +
    '        phase: "unavailable",');
replaceExact(sampler,
    '        this.updateVisualRigState(state);\n        const trackingSignalValid',
    '        this.updateVisualRigState(state);\n' +
    '        this.poseCredibility.observe(state, nowMs);\n' +
    '        const trackingSignalValid');
replaceExact(sampler,
    '            samplingMode: state.samplingMode,',
    '            samplingMode: state.samplingMode,\n' +
    '            spatialCredibility: state.spatialCredibility,\n' +
    '            spatialCredibilityReason: state.spatialCredibilityReason,');
replaceExact(sampler,
    '    reset() {\n        this.detachSession();',
    '    reset() {\n        this.poseCredibility.reset();\n' +
    '        this.detachSession();');

replaceExact(handRenderer,
    'import { XRControllerHandAttachmentAuthority, XR_HELD_HAND_ATTACHMENT_RESULT } from "./XRControllerHandAttachmentAuthority.js";',
    'import { XRControllerHandAttachmentAuthority, XR_HELD_HAND_ATTACHMENT_RESULT } from "./XRControllerHandAttachmentAuthority.js";\n' +
    'import { XRHandSceneProvenanceAuthority } from "./XRHandSceneProvenanceAuthority.js";');
replaceExact(handRenderer,
    '        this.controllerHeldAttachment = new XRControllerHandAttachmentAuthority();',
    '        this.controllerHeldAttachment = new XRControllerHandAttachmentAuthority();\n' +
    '        this.handProvenance = new XRHandSceneProvenanceAuthority(scene);');
replaceExact(handRenderer,
    '            this.entries.set(side, entry);\n            this.scene?.add?.(entry.root);',
    '            this.entries.set(side, entry);\n            this.scene?.add?.(entry.root);\n' +
    '            this.handProvenance.watch(entry.skinnedMesh);');
replaceExact(handRenderer,
    '            && Number(handState?.visualPoseEpoch) > 0;',
    '            && Number(handState?.visualPoseEpoch) > 0\n' +
    '            && handState?.spatialCredibility !== "withheld";');

replaceExact(handRenderer,
    '        const poseSource = visualPresentationDormant\n' +
    '            ? "visual-rig-dormant-dematerialized"\n' +
    '            : this[updateMethod](entry, state, controller, entry.relationshipDt);',
    '        const poseSource = state?.spatialCredibility === "withheld"\n' +
    '            ? "withheld-spatial-pose-" + String(state?.spatialCredibilityReason ?? "unavailable")\n' +
    '            : visualPresentationDormant\n' +
    '                ? "visual-rig-dormant-dematerialized"\n' +
    '                : this[updateMethod](entry, state, controller, entry.relationshipDt);\n' +
    '        if (state?.spatialCredibility === "withheld") {\n' +
    '            entry.committedVisualRigSourceEpoch = -1;\n' +
    '            entry.committedVisualPoseEpoch = -1;\n' +
    '        }');

replaceExact(handRenderer,
    '        entry.voxelPresenter?.update?.(sample, entry.root.visible, entry.visualAuthorization);',
    '        entry.voxelPresenter?.update?.(sample, entry.root.visible, entry.visualAuthorization);\n' +
    '        this.handProvenance.watch(entry.voxelPresenter?.voxelMesh);\n' +
    '        this.handProvenance.observeHand(entry.side, state, entry,\n' +
    '            this.controllerGrasp.getState?.(entry.side), nowMs);');

replaceExact(handRenderer,
    '                heldAttachment: this.controllerHeldAttachment.getDiagnostics(side),',
    '                heldAttachment: this.controllerHeldAttachment.getDiagnostics(side),\n' +
    '                handProvenance: this.handProvenance.getDiagnostics(),');
replaceExact(handRenderer,
    '        this.entries.clear();',
    '        this.handProvenance.dispose();\n' +
    '        this.entries.clear();');

replaceExact(runtime,
    '    isOpticalHandInteractionTrusted(handedness, hand) {\n        const lane',
    '    isOpticalHandInteractionTrusted(handedness, hand) {\n' +
    '        if (hand?.spatialCredibility === "withheld") return false;\n' +
    '        const lane');
// #endregion


// #region Palmar controller surface evidence and fast credible release
// Evidence is sampled from tracked XR joints, never the controller-anchored
// visual hand. Keep this policy inside the EXISTING physical grasp solver.
replaceExact(grasp,
    'const LAB_PICKUP_HOLD_MS = 180;',
    'const LAB_PICKUP_HOLD_MS = 90;');
replaceExact(grasp,
    '            motionCorrelation: 0,\n            supportingInput: 0,',
    '            motionCorrelation: 0,\n' +
    '            palmarContact: 0,\n' +
    '            palmarSurfaceGapMeters: Number.POSITIVE_INFINITY,\n' +
    '            palmFacing: 0,\n' +
    '            wrapEvidence: 0,\n' +
    '            surfaceObservedAtMs: -1,\n' +
    '            surfaceModelRef: null,\n' +
    '            surfaceCachedScore: 0,\n' +
    '            surfaceCachedGap: Number.POSITIVE_INFINITY,\n' +
    '            surfaceLocalPalm: new THREE.Vector3(),\n' +
    '            surfaceLocalNormal: new THREE.Vector3(),\n' +
    '            supportingInput: 0,');
replaceExact(grasp,
    '        this.physicalControllerDelta = new THREE.Vector3();',
    '        this.physicalControllerDelta = new THREE.Vector3();\n' +
    '        this.physicalPalmNormal = new THREE.Vector3();\n' +
    '        this.physicalPalmToGrip = new THREE.Vector3();\n' +
    '        this.physicalGripLocalPalm = new THREE.Vector3();\n' +
    '        this.physicalGripLocalNormal = new THREE.Vector3();');
replaceExact(grasp,
    '        physical.motionCorrelation = 0;\n        physical.supportingInput = 0;',
    '        physical.motionCorrelation = 0;\n' +
    '        physical.palmarContact = 0;\n' +
    '        physical.palmarSurfaceGapMeters = Number.POSITIVE_INFINITY;\n' +
    '        physical.palmFacing = 0;\n' +
    '        physical.wrapEvidence = 0;\n' +
    '        physical.supportingInput = 0;');
replaceExact(grasp,
    '            if (!object?.isMesh || !object.geometry)\n                return;\n            const position = object.geometry.getAttribute?.("position");',
    '            if (!object?.isMesh || !object.geometry\n' +
    '                || object.userData?.jamosXRControllerEntryOverlay === true\n' +
    '                || object.userData?.jamosXRControllerEntryVoxel === true\n' +
    '                || object.userData?.jamosXRControllerEntryMeshMap === true\n' +
    '                || object.userData?.jamosXRControllerWireOverlay === true)\n' +
    '                return;\n' +
    '            const position = object.geometry.getAttribute?.("position");');

replaceExact(grasp,
    '    computeLabPhysicalRelationship(state, handState, controller, nowMs) {',
    [
        '    // #region Controller-facing palmar contact and wrap evidence',
        '    measurePhysicalPalmarContact(state, handState, controller, nowMs) {',
        '        const physical = state.heldPresentation.physical;',
        '        physical.palmarContact = 0;',
        '        physical.palmarSurfaceGapMeters = Number.POSITIVE_INFINITY;',
        '        physical.palmFacing = 0;',
        '        physical.wrapEvidence = 0;',
        '        const middleMeta = handState?.joints?.get?.("middle-finger-metacarpal");',
        '        if (!middleMeta?.valid || !middleMeta.quaternion?.isQuaternion',
        '            || !this.hasCurrentGripPose(controller)) return 0;',
        '',
        '        // WebXR joint -Y is outward through the palmar surface. A dorsal',
        '        // brush is not a controller grip; never infer this from the rendered GLB.',
        '        this.physicalPalmNormal.set(0, -1, 0)',
        '            .applyQuaternion(middleMeta.quaternion).normalize();',
        '        this.physicalPalmToGrip.copy(controller.gripPosePosition)',
        '            .sub(this.palmPosition);',
        '        const gripDistance = this.physicalPalmToGrip.length();',
        '        const facing = gripDistance > 1e-5',
        '            ? this.physicalPalmNormal.dot(this.physicalPalmToGrip) / gripDistance : 0;',
        '        physical.palmFacing = facing;',
        '        if (gripDistance > 0.19 || facing < 0.12',
        '            || !this.ensureControllerContactMeshCache(state, controller)) return 0;',
        '',
        '        this.gripWorldQuaternionInverse.copy(controller.gripPoseQuaternion).invert();',
        '        this.physicalGripLocalPalm.copy(this.palmPosition)',
        '            .sub(controller.gripPosePosition)',
        '            .applyQuaternion(this.gripWorldQuaternionInverse);',
        '        this.physicalGripLocalNormal.copy(this.physicalPalmNormal)',
        '            .applyQuaternion(this.gripWorldQuaternionInverse);',
        '        const cached = physical.surfaceModelRef === controller.controllerModel',
        '            && physical.surfaceObservedAtMs >= 0',
        '            && nowMs - physical.surfaceObservedAtMs < 32',
        '            && physical.surfaceLocalPalm.distanceTo(this.physicalGripLocalPalm) < 0.007',
        '            && physical.surfaceLocalNormal.dot(this.physicalGripLocalNormal) > 0.985;',
        '        if (cached) {',
        '            physical.palmarContact = physical.surfaceCachedScore;',
        '            physical.palmarSurfaceGapMeters = physical.surfaceCachedGap;',
        '            return physical.palmarContact;',
        '        }',
        '',
        '        physical.surfaceObservedAtMs = nowMs;',
        '        physical.surfaceModelRef = controller.controllerModel;',
        '        physical.surfaceLocalPalm.copy(this.physicalGripLocalPalm);',
        '        physical.surfaceLocalNormal.copy(this.physicalGripLocalNormal);',
        '        this.contactStartWorld.copy(this.palmPosition)',
        '            .addScaledVector(this.physicalPalmNormal, -0.025);',
        '        this.contactTipWorld.copy(this.palmPosition)',
        '            .addScaledVector(this.physicalPalmNormal, 0.105);',
        '        controller.controllerModel.updateWorldMatrix(true, true);',
        '        const hit = this.findHeldContactSurface(',
        '            state, this.contactStartWorld, this.contactTipWorld, 0.13,',
        '        );',
        '        if (!hit) {',
        '            physical.surfaceCachedScore = 0;',
        '            physical.surfaceCachedGap = Number.POSITIVE_INFINITY;',
        '            return 0;',
        '        }',
        '        const gap = Math.max(0, this.contactHitDistance - 0.025);',
        '        physical.palmarSurfaceGapMeters = gap;',
        '        physical.palmarContact = THREE.MathUtils.clamp(1 - gap / 0.070, 0, 1);',
        '        physical.surfaceCachedScore = physical.palmarContact;',
        '        physical.surfaceCachedGap = gap;',
        '        return physical.palmarContact;',
        '    }',
        '',
        '    measurePhysicalFingerWrap(state, handState, controller) {',
        '        const physical = state.heldPresentation.physical;',
        '        let nearFingers = 0;',
        '        for (const name of LIVE_FINGERTIPS) {',
        '            if (name === "thumb-tip") continue;',
        '            const tip = handState?.joints?.get?.(name);',
        '            if (!tip?.valid) continue;',
        '            // A finger must reach around the handle toward the palmar',
        '            // facing direction, not merely brush the same side as the palm.',
        '            const reach = this.physicalPalmNormal.dot(',
        '                this.physicalPalmToGrip.copy(tip.position).sub(this.palmPosition));',
        '            if (tip.position.distanceTo(controller.gripPosePosition) <= 0.12',
        '                && reach >= 0.028) nearFingers += 1;',
        '        }',
        '        const thumb = handState?.joints?.get?.("thumb-tip");',
        '        const thumbDistance = thumb?.valid',
        '            ? thumb.position.distanceTo(controller.gripPosePosition)',
        '            : Number.POSITIVE_INFINITY;',
        '        // Thumb controls may sit away from the handle. Do not demand a',
        '        // particular finger button or a single authored closed-fist shape.',
        '        const thumbEvidence = THREE.MathUtils.clamp((0.19 - thumbDistance) / 0.12, 0, 1);',
        '        physical.wrapEvidence = nearFingers >= 2 && thumbEvidence > 0',
        '            ? THREE.MathUtils.clamp((nearFingers / 4) * 0.65',
        '                + thumbEvidence * 0.35, 0, 1)',
        '            : 0;',
        '        return physical.wrapEvidence;',
        '    }',
        '',
        '    commitCrediblePalmarRelease(state, handState, controller, nowMs) {',
        '        const physical = state.heldPresentation.physical;',
        '        if (handState?.spatialCredibility !== "trusted"',
        '            || (physical.state !== "held" && physical.state !== "release-candidate")',
        '            || !this.hasPlausibleHandGeometry(handState)',
        '            || !this.computeTrackedPalmFrame(',
        '                handState, state.side, this.palmPosition, this.palmQuaternion))',
        '            return false;',
        '        const palmDistance = this.palmPosition.distanceTo(controller.gripPosePosition);',
        '        const wristDistance = handState.joints.get("wrist").position',
        '            .distanceTo(controller.gripPosePosition);',
        '        this.measurePhysicalPalmarContact(state, handState, controller, nowMs);',
        '        this.measurePhysicalFingerWrap(state, handState, controller);',
        '        const separated = wristDistance >= 0.12 && palmDistance >= 0.13',
        '            && physical.palmarContact < 0.18',
        '            && (physical.wrapEvidence < 0.5 || palmDistance >= 0.19);',
        '        if (!separated) return false;',
        '        if (physical.state !== "release-candidate")',
        '            this.setPhysicalPresentationState(state, "release-candidate",',
        '                "palmar-contact-separated-release-candidate", nowMs);',
        '        const age = this.physicalStateElapsedMs(physical, nowMs);',
        '        if (age >= 45)',
        '            this.setPhysicalPresentationState(state, "released",',
        '                "credible-palmar-separation-release", nowMs);',
        '        return true;',
        '    }',
        '    // #endregion',
        '',
        '    computeLabPhysicalRelationship(state, handState, controller, nowMs) {',
        '',
    ].join('\n'));

replaceExact(grasp,
    '        if (this.classifyHeldOpticalTrust(state, handState, controller) !== "trusted") {\n' +
    '            physical.hasPrevious = false;',
    '        if (this.classifyHeldOpticalTrust(state, handState, controller) !== "trusted") {\n' +
    '            physical.hasPrevious = false;\n' +
    '            if (this.commitCrediblePalmarRelease(state, handState, controller, now))\n' +
    '                return true;');

replaceExact(grasp,
    '        const palmDistance = this.palmPosition.distanceTo(this.gripWorldPosition);\n' +
    '        const distanceScore',
    '        const palmDistance = this.palmPosition.distanceTo(this.gripWorldPosition);\n' +
    '        this.measurePhysicalPalmarContact(state, handState, controller, now);\n' +
    '        this.measurePhysicalFingerWrap(state, handState, controller);\n' +
    '        const distanceScore');

replaceExact(grasp,
    '        const score = THREE.MathUtils.clamp(\n' +
    '            distanceScore * 0.48\n' +
    '            + enclosure * 0.34\n' +
    '            + correlation * 0.12\n' +
    '            + supportingInput * 0.06,',
    '        const score = THREE.MathUtils.clamp(\n' +
    '            physical.palmarContact * 0.45\n' +
    '            + physical.wrapEvidence * 0.43\n' +
    '            + correlation * 0.08\n' +
    '            + supportingInput * 0.04,');

replaceExact(grasp,
    '        if (current === "held" || current === "release-candidate") {\n' +
    '            if (score <= LAB_RELEASED_SCORE) {',
    '        if (current === "held" || current === "release-candidate") {\n' +
    '            if (this.commitCrediblePalmarRelease(state, handState, controller, now))\n' +
    '                return true;\n' +
    '            if (score <= LAB_RELEASED_SCORE) {');

replaceExact(grasp,
    '        if (score >= LAB_HELD_SCORE) {',
    '        if (score >= 0.52 && physical.palmarContact >= 0.25\n' +
    '            && physical.wrapEvidence >= 0.45) {');

replaceExact(grasp,
    '                heldPhysicalSupportingInput: Number(state?.heldPresentation?.physical?.supportingInput ?? 0),',
    '                heldPhysicalSupportingInput: Number(state?.heldPresentation?.physical?.supportingInput ?? 0),\n' +
    '                heldPalmarContact: Number(state?.heldPresentation?.physical?.palmarContact ?? 0),\n' +
    '                heldPalmarSurfaceGapMeters: Number(state?.heldPresentation?.physical?.palmarSurfaceGapMeters ?? Number.POSITIVE_INFINITY),\n' +
    '                heldPalmFacing: Number(state?.heldPresentation?.physical?.palmFacing ?? 0),\n' +
    '                heldWrapEvidence: Number(state?.heldPresentation?.physical?.wrapEvidence ?? 0),');
// #endregion


// #region Released hands resume their independent, spatially credible input lane
// Optical trust relative to an abandoned controller cannot veto genuine free
// hand interaction after the relationship has definitively transitioned away.
replaceExact(runtime,
    '        if (lane?.controllerPresent !== true)\n' +
    '            return hand?.sourcePresent === true;',
    '        if (lane?.controllerPresent !== true)\n' +
    '            return hand?.sourcePresent === true;\n' +
    '        const physicalState = this.holographicHands?.controllerGrasp\n' +
    '            ?.getState?.(handedness)?.heldPresentation?.physical?.state;\n' +
    '        if (physicalState === "released")\n' +
    '            return hand?.sourcePresent === true\n' +
    '                && hand?.visualRigState === "complete-current";');
// #endregion


// #region Controller VFX: idempotent model enrollment at source/pose boundaries
// The THREE XRControllerModelFactory loads profile descendants asynchronously.
// Existing childadded observers remain primary. On source connection and the
// first current grip pose, reconcile the root exactly once per transition so a
// late profile cannot leave the original wireframe material uninstalled.
replaceExact(raycaster,
    '                this.controllerWireframeVFX.controllerConnected(i, controllerConnectedAtMs);\n' +
    '                this.controllerEntryPresentation.controllerConnected(i, controllerConnectedAtMs);',
    '                this.controllerWireframeVFX.controllerConnected(i, controllerConnectedAtMs);\n' +
    '                this.controllerEntryPresentation.controllerConnected(i, controllerConnectedAtMs);\n' +
    '                this.synchronizeControllerModelPresentation(i, controllerModel,\n' +
    '                    "controller-source-connected", gripGroup);');
replaceExact(raycaster,
    '                if (nextGripPosePhase === XR_CONTROLLER_POSE_PHASE.TRACKED)\n' +
    '                    this.controllerEntryPresentation.controllerPoseTracked(entry.index, nowMs);',
    '                if (nextGripPosePhase === XR_CONTROLLER_POSE_PHASE.TRACKED) {\n' +
    '                    this.synchronizeControllerModelPresentation(entry.index,\n' +
    '                        entry.controllerModel, "controller-current-grip-pose", entry.gripGroup);\n' +
    '                    this.controllerEntryPresentation.controllerPoseTracked(entry.index, nowMs);\n' +
    '                }');
// #endregion


// #region Preserve an established palm grip while fingers articulate freely
// Acquisition requires wrap; an established hold does not require constant
// finger curl or button pressure. Separation is a different state transition.
replaceExact(grasp,
    '            if (score <= LAB_RELEASED_SCORE) {',
    '            if (score <= LAB_RELEASED_SCORE\n' +
    '                && physical.palmarContact < 0.18) {');
// #endregion


// #region Keep the verified held wrist during optical origin quarantine
// Spatially rejected finger samples cannot mutate the cached articulation,
// but the already validated rigid controller attachment continues to render.
// New gestures remain blocked until spatial credibility is restored.
const attachment = 'site/src/xr/hands/XRControllerHandAttachmentAuthority.js';
replaceExact(attachment,
    '        const geometryTrusted = cohortReady\n' +
    '            && graspState?.heldPresentation?.physical?.opticalTrust === "trusted"',
    '        const geometryTrusted = cohortReady\n' +
    '            && handState?.spatialCredibility !== "withheld"\n' +
    '            && graspState?.heldPresentation?.physical?.opticalTrust === "trusted"');

replaceExact(handRenderer,
    '        const poseSource = state?.spatialCredibility === "withheld"\n' +
    '            ? "withheld-spatial-pose-" + String(state?.spatialCredibilityReason ?? "unavailable")',
    '        const physical = this.controllerGrasp.getState?.(entry.side)\n' +
    '            ?.heldPresentation?.physical?.state ?? "unknown";\n' +
    '        const retainCredibleControllerAttachment = state?.spatialCredibility === "withheld"\n' +
    '            && (physical === "held" || physical === "release-candidate")\n' +
    '            && controller?.sourcePresent === true\n' +
    '            && controller?.gripPosePhase === "tracked"\n' +
    '            && this.controllerHeldAttachment.canRetain(entry.side, state, controller);\n' +
    '        const poseSource = state?.spatialCredibility === "withheld"\n' +
    '            && !retainCredibleControllerAttachment\n' +
    '            ? "withheld-spatial-pose-" + String(state?.spatialCredibilityReason ?? "unavailable")');

replaceExact(handRenderer,
    '        if (state?.spatialCredibility === "withheld") {\n' +
    '            entry.committedVisualRigSourceEpoch = -1;',
    '        if (state?.spatialCredibility === "withheld" && !retainCredibleControllerAttachment) {\n' +
    '            entry.committedVisualRigSourceEpoch = -1;');
// #endregion


// #region Spatial quarantine must also prevent acquisition of a false grab
// A withheld optical pose may preserve an existing legitimate hold but may not
// establish a new hand/controller relationship.
replaceExact(grasp,
    '        physical.trackingLossEnteredAtMs = 0;\n' +
    '        if (this.classifyHeldOpticalTrust(state, handState, controller) !== "trusted") {',
    '        physical.trackingLossEnteredAtMs = 0;\n' +
    '        if (handState?.spatialCredibility === "withheld") {\n' +
    '            physical.hasPrevious = false;\n' +
    '            const retained = physical.state === "held" || physical.state === "release-candidate"\n' +
    '                ? "held" : physical.state === "released" ? "released" : "unknown";\n' +
    '            this.setPhysicalPresentationState(state, retained,\n' +
    '                "spatial-pose-quarantined-retain-physical-owner", now);\n' +
    '            return true;\n' +
    '        }\n' +
    '        if (this.classifyHeldOpticalTrust(state, handState, controller) !== "trusted") {');
// #endregion


// #region Physical release invalidates grip calibration before visual rendering
// The canonical release event owns attachment invalidation; it must not wait for
// a complete, visible optical skeleton to be committed on a later XR frame.
replaceExact(handRenderer,
    '            const relationshipDt = this.controllerGrasp.observeTrackedRelationship?.(entry.side, state, controller, nowMs);\n' +
    '            if (Number.isFinite(relationshipDt))',
    '            const relationshipDt = this.controllerGrasp.observeTrackedRelationship?.(entry.side, state, controller, nowMs);\n' +
    '            const physical = this.controllerGrasp.getState?.(entry.side)\n' +
    '                ?.heldPresentation?.physical?.state ?? "unknown";\n' +
    '            if (physical === "released" || physical === "unknown")\n' +
    '                this.controllerHeldAttachment.resetSide(entry.side);\n' +
    '            if (Number.isFinite(relationshipDt))');
// #endregion

console.log('Applied scoped XR hand source, fixed grip attachment, anatomical helper and pointer repair.');
