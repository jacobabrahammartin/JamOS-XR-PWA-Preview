import * as THREE from "three";

// #region Spatial credibility policy
// The visual rig's COMPLETE_CURRENT cohort means complete, not physically
// credible. Keep that distinction explicit: this authority does not replace
// the sampler, mutate joint poses, or acquire controller ownership.
export const XR_HAND_SPATIAL_CREDIBILITY = Object.freeze({
    TRUSTED: "trusted",
    WITHHELD: "withheld",
});
const MAX_PLAUSIBLE_WRIST_SPEED_MPS = 4.5;
const MOTION_SLACK_METERS = 0.085;
const ORIGIN_RADIUS_METERS = 0.16;
const ORIGIN_DISCONTINUITY_METERS = 0.25;
const RECOVERY_WINDOW_MS = 110;
const RECOVERY_COHERENCE_METERS = 0.085;
const REACQUIRE_MOVEMENT_METERS = 0.075;
const MAX_SAMPLE_AGE_MS = 160;
const DIAGNOSTIC_CAPACITY = 12;
const finiteVector = (v) => v?.isVector3 === true
    && Number.isFinite(v.x) && Number.isFinite(v.y) && Number.isFinite(v.z);

function createSide(side) {
    return {
        side,
        sourceEpoch: -1,
        status: XR_HAND_SPATIAL_CREDIBILITY.WITHHELD,
        reason: "awaiting-current-hand",
        known: false,
        lastAcceptedAtMs: -1,
        lastAcceptedWrist: new THREE.Vector3(),
        candidateStartedAtMs: -1,
        candidateSamples: 0,
        candidateOrigin: new THREE.Vector3(),
        candidateLast: new THREE.Vector3(),
        withheldCount: 0,
        trustedCount: 0,
        diagnostics: [],
    };
}
// #endregion

// #region Per-side optical-world-space evidence
export class XRHandPoseCredibilityAuthority {
    constructor(jointNames) {
        this.jointNames = jointNames;
        this.sides = new Map([["left", createSide("left")], ["right", createSide("right")]]);
    }

    reset() {
        for (const side of ["left", "right"])
            this.sides.set(side, createSide(side));
    }

    record(state, hand, status, reason, nowMs, eventKind = "sample") {
        state.status = status;
        state.reason = reason;
        hand.spatialCredibility = status;
        hand.spatialCredibilityReason = reason;
        hand.spatialCredibilityEpoch = state.sourceEpoch;
        if (status === XR_HAND_SPATIAL_CREDIBILITY.WITHHELD) {
            state.withheldCount += 1;
            const latest = state.diagnostics[state.diagnostics.length - 1];
            if (latest?.reason !== reason || latest?.sourceEpoch !== state.sourceEpoch) {
                const wrist = hand?.joints?.get?.("wrist")?.position;
                state.diagnostics.push({
                    atMs: nowMs,
                    kind: eventKind,
                    reason,
                    sourceEpoch: state.sourceEpoch,
                    wrist: finiteVector(wrist) ? wrist.toArray() : null,
                });
                if (state.diagnostics.length > DIAGNOSTIC_CAPACITY)
                    state.diagnostics.shift();
            }
        } else {
            state.trustedCount += 1;
        }
        return status;
    }

    isPlausibleCohort(hand) {
        if (hand?.sourcePresent !== true || hand?.validJoints !== this.jointNames.length)
            return false;
        for (const name of this.jointNames) {
            const joint = hand.joints?.get?.(name);
            if (joint?.valid !== true || !finiteVector(joint.position)
                || joint.quaternion?.isQuaternion !== true
                || !Number.isFinite(joint.quaternion.x)
                || !Number.isFinite(joint.quaternion.y)
                || !Number.isFinite(joint.quaternion.z)
                || !Number.isFinite(joint.quaternion.w))
                return false;
        }

        const wrist = hand.joints.get("wrist").position;
        const index = hand.joints.get("index-finger-tip").position;
        const indexMeta = hand.joints.get("index-finger-metacarpal").position;
        const pinkyMeta = hand.joints.get("pinky-finger-metacarpal").position;
        const length = wrist.distanceTo(index);
        const breadth = indexMeta.distanceTo(pinkyMeta);
        return length >= 0.03 && length <= 0.28
            && breadth >= 0.018 && breadth <= 0.24;
    }

    markTrusted(record, hand, wrist, nowMs, reason) {
        record.known = true;
        record.lastAcceptedAtMs = nowMs;
        record.lastAcceptedWrist.copy(wrist);
        record.candidateStartedAtMs = -1;
        record.candidateSamples = 0;
        return this.record(record, hand, XR_HAND_SPATIAL_CREDIBILITY.TRUSTED, reason, nowMs);
    }

    markCandidate(record, hand, wrist, nowMs, reason) {
        const ongoing = record.candidateStartedAtMs >= 0
            && nowMs - record.candidateStartedAtMs <= 750
            && wrist.distanceTo(record.candidateLast) <= RECOVERY_COHERENCE_METERS;

        if (!ongoing) {
            record.candidateStartedAtMs = nowMs;
            record.candidateSamples = 0;
            record.candidateOrigin.copy(wrist);
        }
        record.candidateSamples += 1;
        record.candidateLast.copy(wrist);
        const elapsed = nowMs - record.candidateStartedAtMs;
        const moved = wrist.distanceTo(record.candidateOrigin);
        const originSuspect = wrist.length() < ORIGIN_RADIUS_METERS;
        const restored = record.candidateSamples >= 3 && elapsed >= RECOVERY_WINDOW_MS
            && (!originSuspect || moved >= REACQUIRE_MOVEMENT_METERS);
        return restored
            ? this.markTrusted(record, hand, wrist, nowMs, "reacquired-spatial-continuity")
            : this.record(record, hand, XR_HAND_SPATIAL_CREDIBILITY.WITHHELD, reason, nowMs, "reacquiring");
    }

    observe(hand, nowMs = performance.now()) {
        const record = this.sides.get(hand?.handedness);
        if (!record)
            return XR_HAND_SPATIAL_CREDIBILITY.WITHHELD;
        const now = Number(nowMs) || 0;
        const epoch = Number(hand.visualRigSourceEpoch ?? -1);
        if (record.sourceEpoch !== epoch) {
            record.sourceEpoch = epoch;
            record.known = false;
            record.lastAcceptedAtMs = -1;
            record.candidateStartedAtMs = -1;
            record.candidateSamples = 0;
        }
        if (!this.isPlausibleCohort(hand))
            return this.record(record, hand, XR_HAND_SPATIAL_CREDIBILITY.WITHHELD,
                "incomplete-or-anatomically-implausible", now);

        const wrist = hand.joints.get("wrist").position;
        const initialOrigin = !record.known && wrist.length() < ORIGIN_RADIUS_METERS;
        if (!record.known)
            return initialOrigin
                ? this.markCandidate(record, hand, wrist, now, "unproven-origin-pose")
                : this.markTrusted(record, hand, wrist, now, "initial-current-pose");

        const elapsedMs = Math.max(0, now - record.lastAcceptedAtMs);
        const displacement = wrist.distanceTo(record.lastAcceptedWrist);
        const physicalBound = MOTION_SLACK_METERS
            + MAX_PLAUSIBLE_WRIST_SPEED_MPS * Math.min(elapsedMs, MAX_SAMPLE_AGE_MS) / 1000;
        const originJump = wrist.length() < ORIGIN_RADIUS_METERS
            && record.lastAcceptedWrist.length() > ORIGIN_DISCONTINUITY_METERS;
        if (originJump)
            return this.markCandidate(record, hand, wrist, now, "discontinuous-origin-pose");
        if (elapsedMs <= MAX_SAMPLE_AGE_MS && displacement > physicalBound)
            return this.markCandidate(record, hand, wrist, now, "implausible-wrist-velocity");
        return this.markTrusted(record, hand, wrist, now, "spatial-continuity");
    }

    getDiagnostics(side) {
        const s = this.sides.get(side);
        return s ? {
            side: s.side, sourceEpoch: s.sourceEpoch, status: s.status,
            reason: s.reason, lastAcceptedAtMs: s.lastAcceptedAtMs,
            lastAcceptedWrist: s.known ? s.lastAcceptedWrist.toArray() : null,
            pendingSamples: s.candidateSamples,
            withheldCount: s.withheldCount, trustedCount: s.trustedCount,
            recentAnomalies: s.diagnostics.slice(),
        } : null;
    }
}
// #endregion
