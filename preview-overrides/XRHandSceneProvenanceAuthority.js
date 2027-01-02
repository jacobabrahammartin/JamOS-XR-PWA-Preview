import * as THREE from "three";

// #region Bounded, event-driven scene provenance (never a frame-wide scan)
const MAX_REPORTS = 12;
const MAX_CANDIDATES = 16;
const MIN_AUTO_CAPTURE_INTERVAL_MS = 1200;
const HAND_MATERIAL_NAMES = new Set([
    "Default_Material", "lambert2",
    "JamOSXRHolographicHandMaterial", "JamOSXRHandVoxelMaterial",
]);
const suspectName = /(?:^|[_: -])(?:hand|hands|palm|wrist|finger)(?:$|[_: -])|handMesh|handModel|holographicHand|XRHandPresence/i;

function visibleThroughParents(object) {
    for (let p = object; p; p = p.parent)
        if (p.visible !== true) return false;
    return true;
}

function parentPath(object) {
    const names = [];
    for (let p = object, count = 0; p && count < 12; p = p.parent, count++)
        names.push(p.name || p.type || p.uuid);
    return names;
}

function getMaterials(object) {
    const materials = Array.isArray(object.material) ? object.material : [object.material];
    return materials.filter(Boolean).map((m) => ({
        name: m.name || m.type,
        type: m.type,
        baseColor: m.color?.getHexString?.() ?? null,
        transparent: m.transparent === true,
        opacity: Number(m.opacity ?? 1),
        taggedHolographic: m.userData?.jamosXRHolographicHandPresentation === true,
    }));
}

function relatedToHand(object) {
    const materials = Array.isArray(object.material) ? object.material : [object.material];
    const skinnedHand = object.isSkinnedMesh === true
        && object.skeleton?.bones?.some((bone) => bone.name === "wrist");
    if (object.userData?.__jamosHandPresenceModel === true
        || object.userData?.jamosXRHolographicHandPresentation === true
        || object.userData?.jamosXRHandVoxelMaterialization === true
        || skinnedHand
        || materials.some((m) => m?.name === "JamOSXRHolographicHandMaterial"
            || m?.name === "JamOSXRHandVoxelMaterial"))
        return true;
    if (suspectName.test(object.name || "")) return true;
    for (let p = object.parent, depth = 0; p && depth < 5; p = p.parent, depth++)
        if (suspectName.test(p.name || "")) return true;
    return false;
}

function classify(object) {
    const m = Array.isArray(object.material) ? object.material : [object.material];
    if (object.userData?.__jamosHandPresenceModel === true)
        return "legacy-presence";
    if (object.userData?.jamosXRHandVoxelMaterialization === true)
        return "canonical-voxel-map";
    if (object.userData?.jamosXRHolographicHandPresentation === true)
        return "canonical-holographic-rig";
    if (m.some((item) => item?.name === "Default_Material" || item?.name === "lambert2"))
        return "possible-raw-gray-glb";
    return "unclassified-hand-renderable";
}
// #endregion

// #region Rendering proof and skinned world-space sampling
/**
 * Does not alter visibility, materials, bones, controller state, or input.
 * Instrumentation is attached only to discovered hand renderables. A complete
 * scene traversal occurs on an explicit request or a new origin anomaly, not
 * during the normal XR render frame.
 */
export class XRHandSceneProvenanceAuthority {
    constructor(scene) {
        this.scene = scene;
        this.observed = new Map();
        this.reports = [];
        this.lastAutoCaptureMs = -Infinity;
        this.previousOriginEpochBySide = new Map();
        this.positionScratch = new THREE.Vector3();
        this.requestHandler = (event) => this.capture(
            "developer-request", event?.detail ?? null, performance.now(),
        );
        globalThis.addEventListener?.("jamos:xr-hand-provenance-request", this.requestHandler);
        // Observe additions, not the entire scene on every XR frame. The authored
        // cyan rig is expected; a raw gray or legacy hand is provenance evidence.
        this.sceneAddHandler = (event) => {
            const child = event?.child;
            if (!child?.isObject3D) return;
            let unexpected = null;
            child.traverse((node) => {
                if (unexpected || (!node.isMesh && !node.isLineSegments)
                    || !relatedToHand(node)) return;
                const kind = classify(node);
                if (kind === "possible-raw-gray-glb" || kind === "legacy-presence")
                    unexpected = node;
            });
            if (unexpected)
                this.capture("unexpected-hand-renderable-attached", {
                    name: unexpected.name, uuid: unexpected.uuid,
                    kind: classify(unexpected),
                });
        };
        this.scene?.addEventListener?.("childadded", this.sceneAddHandler);
    }

    watch(object) {
        if (!object || this.observed.has(object.uuid)
            || (!object.isMesh && !object.isLineSegments))
            return;
        const previous = object.onBeforeRender;
        const entry = {
            object,
            previous,
            drawCount: 0,
            lastDrawAtMs: -1,
        };
        const handler = (renderer, scene, camera, geometry, material, group) => {
            entry.drawCount += 1;
            entry.lastDrawAtMs = performance.now();
            previous?.call(object, renderer, scene, camera, geometry, material, group);
        };
        entry.handler = handler;
        object.onBeforeRender = handler;
        this.observed.set(object.uuid, entry);
    }

    collectSceneCandidates() {
        const candidates = [];
        this.scene?.traverse?.((node) => {
            if (candidates.length >= MAX_CANDIDATES || (!node.isMesh && !node.isLineSegments))
                return;
            if (!relatedToHand(node)) return;
            this.watch(node);
            candidates.push(node);
        });
        return candidates;
    }

    sampleSkin(mesh) {
        const position = mesh.geometry?.getAttribute?.("position");
        if (!position || position.count < 1)
            return [];
        const samples = [0, Math.floor(position.count / 2), position.count - 1];
        mesh.updateWorldMatrix(true, false);
        return samples.map((index) => {
            this.positionScratch.fromBufferAttribute(position, index);
            if (mesh.isSkinnedMesh && typeof mesh.applyBoneTransform === "function") {
                mesh.skeleton?.update?.();
                mesh.applyBoneTransform(index, this.positionScratch);
            }
            return this.positionScratch.applyMatrix4(mesh.matrixWorld).toArray();
        });
    }

    describe(object) {
        const observed = this.observed.get(object.uuid);
        const wrist = object.isSkinnedMesh
            ? object.skeleton?.bones?.find?.((bone) => bone.name === "wrist")
            : null;
        object.updateWorldMatrix(true, false);
        return {
            kind: classify(object),
            name: object.name,
            uuid: object.uuid,
            side: /left|_0|l_hand/i.test(parentPath(object).join("/")) ? "left"
                : /right|_1|r_hand/i.test(parentPath(object).join("/")) ? "right" : "unknown",
            ancestors: parentPath(object),
            localPosition: object.position.toArray(),
            worldPosition: object.getWorldPosition(this.positionScratch).toArray(),
            wristWorldPosition: wrist?.getWorldPosition?.(this.positionScratch)?.toArray?.() ?? null,
            sampleSkinnedVerticesWorld: this.sampleSkin(object),
            visibleInScene: visibleThroughParents(object),
            material: getMaterials(object),
            renderSubmittedCount: observed?.drawCount ?? 0,
            lastRenderSubmittedAtMs: observed?.lastDrawAtMs ?? -1,
            flags: {
                legacy: object.userData?.__jamosHandPresenceModel === true,
                holographic: object.userData?.jamosXRHolographicHandPresentation === true,
                voxel: object.userData?.jamosXRHandVoxelMaterialization === true,
            },
        };
    }

    capture(reason, context = null, nowMs = performance.now()) {
        const report = {
            atMs: Number(nowMs) || 0,
            reason,
            context,
            renderables: this.collectSceneCandidates().map((mesh) => this.describe(mesh)),
        };
        this.reports.push(report);
        if (this.reports.length > MAX_REPORTS) this.reports.shift();
        // Explicit, opt-in event and dev console; never an XR-frame log stream.
        if (globalThis.CustomEvent && globalThis.dispatchEvent)
            globalThis.dispatchEvent(new CustomEvent("jamos:xr-hand-provenance-report", { detail: report }));
        globalThis.console?.info?.("[JamOS XR hand provenance]", report);
        return report;
    }

    observeHand(side, hand, entry, graspState, nowMs) {
        const reason = String(hand?.spatialCredibilityReason ?? "");
        if (!reason.includes("origin")) {
            // The next independent episode may have a different mesh owner.
            this.previousOriginEpochBySide.delete(side);
            return;
        }
        const epoch = Number(hand?.visualRigSourceEpoch ?? -1);
        const marker = side + ":" + epoch + ":" + reason;
        if (this.previousOriginEpochBySide.get(side) === marker
            || nowMs - this.lastAutoCaptureMs < MIN_AUTO_CAPTURE_INTERVAL_MS)
            return;
        this.previousOriginEpochBySide.set(side, marker);
        this.lastAutoCaptureMs = nowMs;
        this.capture("suspicious-origin-sample", {
            side,
            sourceEpoch: epoch,
            poseEpoch: Number(hand?.visualPoseEpoch ?? -1),
            spatialCredibility: hand?.spatialCredibility,
            spatialReason: reason,
            rawWrist: hand?.joints?.get?.("wrist")?.position?.toArray?.() ?? null,
            controllerRelationship: graspState?.heldPresentation?.physical?.state ?? "unknown",
            gripToWristAttachment: entry?.side ?? "unavailable",
            renderedPoseSource: entry?.lastPoseSource ?? "unavailable",
        }, nowMs);
    }

    getLastReport() {
        return this.reports[this.reports.length - 1] ?? null;
    }

    getDiagnostics() {
        return {
            reportsCaptured: this.reports.length,
            observedHandRenderables: this.observed.size,
            lastReport: this.getLastReport(),
            captureEvent: "jamos:xr-hand-provenance-request",
            reportEvent: "jamos:xr-hand-provenance-report",
        };
    }

    dispose() {
        globalThis.removeEventListener?.("jamos:xr-hand-provenance-request", this.requestHandler);
        this.scene?.removeEventListener?.("childadded", this.sceneAddHandler);
        for (const observed of this.observed.values())
            if (observed.object.onBeforeRender === observed.handler)
                observed.object.onBeforeRender = observed.previous;
        this.observed.clear();
        this.reports.length = 0;
    }
}
// #endregion
