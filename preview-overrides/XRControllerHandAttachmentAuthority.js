import * as THREE from "three";
import { XR_HAND_JOINTS, XR_HAND_VISUAL_RIG_STATE } from "./XRHandJointSampler.js";

// #region Explicit per-side controller attachment states
export const XR_HELD_HAND_ATTACHMENT_RESULT = Object.freeze({
    FREE: "free",
    ATTACHED: "controller-held-fixed-attachment",
    RETAINED: "controller-held-retained-articulation",
    AWAITING_ANCHOR: "withheld-controller-held-awaiting-credible-anchor",
    AWAITING_ARTICULATION: "withheld-controller-held-awaiting-articulation",
    INVALID_GRIP: "withheld-controller-held-invalid-grip",
    INVALID_RIG: "withheld-controller-held-invalid-rig",
});
const HELD_STATES = new Set(["held", "release-candidate"]);
const MIN_FINGER_SPAN_METERS = 0.025;
const MAX_WRIST_DEVIATION_METERS = 0.105;
const MAX_WRIST_ROTATION_RADIANS = 1.0;
const FINITE_COMPONENTS = Object.freeze(["x", "y", "z"]);

function validPosition(position) {
    return position?.isVector3 === true
        && FINITE_COMPONENTS.every((component) => Number.isFinite(position[component]));
}

function validOrientation(quaternion) {
    return quaternion?.isQuaternion === true
        && Number.isFinite(quaternion.x)
        && Number.isFinite(quaternion.y)
        && Number.isFinite(quaternion.z)
        && Number.isFinite(quaternion.w)
        && quaternion.lengthSq() > 0.5;
}

function makeJointCohort() {
    return new Map(XR_HAND_JOINTS.map((name) => [
        name,
        { position: new THREE.Vector3(), quaternion: new THREE.Quaternion() },
    ]));
}

function createAttachment(side) {
    return {
        side,
        handEpoch: -1,
        controllerEpoch: -1,
        calibrated: false,
        articulated: false,
        anchorCount: 0,
        lastReason: "unattached",
        gripLocalWristPosition: new THREE.Vector3(),
        gripLocalWristQuaternion: new THREE.Quaternion(),
        wristLocalJoints: makeJointCohort(),
        candidateJoints: makeJointCohort(),
    };
}
// #endregion

// #region Stable attachment with independent optical finger articulation
/**
 * One calibrated wrist-to-grip transform per held source epoch. Optical wrists
 * cannot translate or rotate a held hand after calibration; optical joint
 * samples may only change the shape expressed in that wrist's local frame.
 *
 * The class writes only the existing 25 GLB bones. It never creates another
 * mesh, hand model, scene root, controller proxy or interaction owner.
 */
export class XRControllerHandAttachmentAuthority {
    constructor() {
        this.records = new Map([
            ["left", createAttachment("left")],
            ["right", createAttachment("right")],
        ]);
        this.inverseGrip = new THREE.Quaternion();
        this.inverseOpticalWrist = new THREE.Quaternion();
        this.anchoredWristPosition = new THREE.Vector3();
        this.anchoredWristQuaternion = new THREE.Quaternion();
        this.worldJointPosition = new THREE.Vector3();
        this.worldJointQuaternion = new THREE.Quaternion();
        this.parentInverse = new THREE.Matrix4();
        this.poseMatrix = new THREE.Matrix4();
        this.poseScale = new THREE.Vector3();
        this.unitScale = new THREE.Vector3(1, 1, 1);
    }

    resetSide(side) {
        const record = this.records.get(side);
        if (!record)
            return;
        record.handEpoch = -1;
        record.controllerEpoch = -1;
        record.calibrated = false;
        record.articulated = false;
        record.lastReason = "source-or-hold-reset";
    }

    resetAll() {
        for (const side of this.records.keys())
            this.resetSide(side);
    }

    canRetain(side, hand, controller) {
        const r = this.records.get(side);
        return r?.calibrated === true && r.articulated === true
            && r.handEpoch === Number(hand?.visualRigSourceEpoch ?? -1)
            && r.controllerEpoch === Number(controller?.controllerSourceEpoch ?? -1);
    }

    getDiagnostics(side) {
        const record = this.records.get(side);
        return record
            ? {
                side,
                handEpoch: record.handEpoch,
                controllerEpoch: record.controllerEpoch,
                calibrated: record.calibrated,
                articulated: record.articulated,
                anchorCount: record.anchorCount,
                lastReason: record.lastReason,
            }
            : null;
    }

    hasCompleteCohort(entry, handState) {
        if (handState?.sourcePresent !== true
            || handState?.visualRigState !== XR_HAND_VISUAL_RIG_STATE.COMPLETE_CURRENT
            || Number(handState?.validJoints) !== XR_HAND_JOINTS.length
            || entry?.boneByJointName?.size !== XR_HAND_JOINTS.length
            || entry?.jointParent?.isObject3D !== true)
            return false;

        return XR_HAND_JOINTS.every((name) => {
            const joint = handState.joints?.get?.(name);
            return joint?.valid === true
                && validPosition(joint.position)
                && validOrientation(joint.quaternion)
                && entry.boneByJointName.get(name)?.isBone === true;
        });
    }

    hasCurrentControllerPose(controller) {
        return controller?.sourcePresent === true
            && controller?.gripPosePhase === "tracked"
            && validPosition(controller.gripPosePosition)
            && validOrientation(controller.gripPoseQuaternion);
    }

    prepareEpoch(record, handState, controller) {
        const handEpoch = Number(handState?.visualRigSourceEpoch ?? -1);
        const controllerEpoch = Number(controller?.controllerSourceEpoch ?? -1);
        if (record.handEpoch === handEpoch && record.controllerEpoch === controllerEpoch)
            return;

        this.resetSide(record.side);
        record.handEpoch = handEpoch;
        record.controllerEpoch = controllerEpoch;
        record.lastReason = "source-epoch-bound";
    }

    updateAnchorFromCredibleWrist(record, handState, controller) {
        const wrist = handState.joints.get("wrist");
        this.inverseGrip.copy(controller.gripPoseQuaternion).invert();
        record.gripLocalWristPosition.copy(wrist.position)
            .sub(controller.gripPosePosition)
            .applyQuaternion(this.inverseGrip);
        record.gripLocalWristQuaternion.copy(this.inverseGrip)
            .multiply(wrist.quaternion)
            .normalize();
        record.calibrated = true;
        record.anchorCount += 1;
        record.lastReason = "fixed-wrist-calibrated-once";
    }

    resolveAnchoredWrist(record, controller) {
        this.anchoredWristPosition.copy(record.gripLocalWristPosition)
            .applyQuaternion(controller.gripPoseQuaternion)
            .add(controller.gripPosePosition);
        this.anchoredWristQuaternion.copy(controller.gripPoseQuaternion)
            .multiply(record.gripLocalWristQuaternion)
            .normalize();
    }

    sampleFingerArticulation(record, entry, handState, graspSolver, graspState) {
        if (!this.hasCompleteCohort(entry, handState)
            || graspState?.heldPresentation?.physical?.opticalTrust !== "trusted"
            || graspSolver?.hasPlausibleHandGeometry?.(handState) !== true)
            return false;

        const wrist = handState.joints.get("wrist");
        const index = handState.joints.get("index-finger-tip");
        if (wrist.position.distanceTo(this.anchoredWristPosition) > MAX_WRIST_DEVIATION_METERS
            || wrist.quaternion.angleTo(this.anchoredWristQuaternion) > MAX_WRIST_ROTATION_RADIANS
            || index.position.distanceTo(wrist.position) < MIN_FINGER_SPAN_METERS)
            return false;

        this.inverseOpticalWrist.copy(wrist.quaternion).invert();
        for (const name of XR_HAND_JOINTS) {
            const joint = handState.joints.get(name);
            const candidate = record.candidateJoints.get(name);
            candidate.position.copy(joint.position)
                .sub(wrist.position)
                .applyQuaternion(this.inverseOpticalWrist);
            candidate.quaternion.copy(this.inverseOpticalWrist)
                .multiply(joint.quaternion)
                .normalize();
        }

        // Commit an entirely valid 25-joint snapshot, never a partial skeleton.
        for (const name of XR_HAND_JOINTS) {
            const candidate = record.candidateJoints.get(name);
            const active = record.wristLocalJoints.get(name);
            active.position.copy(candidate.position);
            active.quaternion.copy(candidate.quaternion);
        }
        record.articulated = true;
        record.lastReason = "finger-articulation-current";
        return true;
    }

    commitCachedCohort(entry, record) {
        if (!record.articulated || entry?.jointParent?.isObject3D !== true)
            return false;

        entry.jointParent.updateWorldMatrix(true, false);
        this.parentInverse.copy(entry.jointParent.matrixWorld).invert();
        for (const name of XR_HAND_JOINTS) {
            const relative = record.wristLocalJoints.get(name);
            const bone = entry.boneByJointName.get(name);
            this.worldJointPosition.copy(relative.position)
                .applyQuaternion(this.anchoredWristQuaternion)
                .add(this.anchoredWristPosition);
            this.worldJointQuaternion.copy(this.anchoredWristQuaternion)
                .multiply(relative.quaternion);
            this.poseMatrix.compose(
                this.worldJointPosition, this.worldJointQuaternion, this.unitScale,
            ).premultiply(this.parentInverse);
            this.poseMatrix.decompose(bone.position, bone.quaternion, this.poseScale);
            bone.scale.set(1, 1, 1);
            bone.updateMatrix();
        }
        entry.root.updateMatrixWorld(true);
        return true;
    }

    commit(entry, handState, controller, graspState, graspSolver) {
        const record = this.records.get(entry?.side);
        const relationship = graspState?.heldPresentation?.physical?.state ?? "unknown";
        if (!record)
            return XR_HELD_HAND_ATTACHMENT_RESULT.INVALID_RIG;
        if (!HELD_STATES.has(relationship)) {
            this.resetSide(entry.side);
            return XR_HELD_HAND_ATTACHMENT_RESULT.FREE;
        }
        if (!this.hasCurrentControllerPose(controller)) {
            record.lastReason = "grip-pose-unavailable";
            return XR_HELD_HAND_ATTACHMENT_RESULT.INVALID_GRIP;
        }

        this.prepareEpoch(record, handState, controller);
        const cohortReady = this.hasCompleteCohort(entry, handState);
        const geometryTrusted = cohortReady
            && graspState?.heldPresentation?.physical?.opticalTrust === "trusted"
            && graspSolver?.hasPlausibleHandGeometry?.(handState) === true;
        if (!record.calibrated) {
            if (!geometryTrusted
                || handState.joints.get("wrist").position
                    .distanceTo(controller.gripPosePosition) > 0.23) {
                record.lastReason = "awaiting-credible-wrist";
                return XR_HELD_HAND_ATTACHMENT_RESULT.AWAITING_ANCHOR;
            }
            this.updateAnchorFromCredibleWrist(record, handState, controller);
        }

        this.resolveAnchoredWrist(record, controller);
        // Only the optical-finger snapshot changes. The controller-to-wrist
        // position/quaternion never change during an established hold.
        const currentArticulation = geometryTrusted
            && this.sampleFingerArticulation(record, entry, handState, graspSolver, graspState);
        if (!record.articulated) {
            record.lastReason = "awaiting-first-credible-articulation";
            return XR_HELD_HAND_ATTACHMENT_RESULT.AWAITING_ARTICULATION;
        }
        if (!this.commitCachedCohort(entry, record)) {
            record.lastReason = "full-rig-commit-rejected";
            return XR_HELD_HAND_ATTACHMENT_RESULT.INVALID_RIG;
        }
        return currentArticulation
            ? XR_HELD_HAND_ATTACHMENT_RESULT.ATTACHED
            : XR_HELD_HAND_ATTACHMENT_RESULT.RETAINED;
    }
}
// #endregion
