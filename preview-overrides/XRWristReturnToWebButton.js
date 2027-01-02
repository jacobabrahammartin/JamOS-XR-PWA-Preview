import * as THREE from 'three';
import {
    attachXRInteractionTarget,
    detachXRInteractionTarget,
    notifyXRInteractionTargetStateChanged,
} from '../../XRInteractionTargets.js';
import { sharedJamOSXRAssetRegistry } from '../assets/JamOSXRAssetRegistry.js';
import { createXRWristGeneratedPillGeometry } from './XRWristMaterializationGeometry.js';
import { createXRWristGeneratedGlassMaterial } from './XRWristMaterials.js';

const ASSET_ID = 'xr-wrist-return-web-button';
const LOWER_LABEL_GAP = 0.006;
const BUTTON_SCALE_FACTOR = 0.72;
const FUNCTIONAL_SURFACE_DEPTH_METERS = 0.006;
const FUNCTIONAL_SURFACE_PADDING_METERS = 0.0025;
const FUNCTIONAL_SURFACE_FRONT_CLEARANCE_METERS = 0.001;
const CONTENT_ROTATION_Z = Object.freeze({ left: Math.PI, right: 0 });
const EMPTY_OBJECTS = Object.freeze([]);

function applyCardinalBasis(anchor, cardinal) {
    const radial = new THREE.Vector3(...cardinal.radial);
    const tangent = new THREE.Vector3(...cardinal.tangent);
    const localX = new THREE.Vector3(0, 0, -1);
    anchor.position.fromArray(cardinal.position);
    anchor.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(localX, tangent, radial));
}

function localBoundsFor(root) {
    root.updateWorldMatrix(true, true);
    const inverseRoot = new THREE.Matrix4().copy(root.matrixWorld).invert();
    const localMatrix = new THREE.Matrix4();
    const bounds = new THREE.Box3();
    const meshBox = new THREE.Box3();
    let hasBounds = false;
    root.traverse((object) => {
        if (!object?.isMesh || !object.geometry)
            return;
        object.geometry.computeBoundingBox?.();
        if (!object.geometry.boundingBox)
            return;
        object.updateWorldMatrix(true, false);
        localMatrix.multiplyMatrices(inverseRoot, object.matrixWorld);
        meshBox.copy(object.geometry.boundingBox).applyMatrix4(localMatrix);
        bounds.union(meshBox);
        hasBounds = true;
    });
    return hasBounds ? bounds : null;
}

function normalizedScaleForWidth(root, targetWidth) {
    const bounds = localBoundsFor(root);
    if (!bounds)
        return 1;
    const width = Math.max(1e-6, Math.abs(bounds.getSize(new THREE.Vector3()).x));
    return targetWidth / width;
}

function boundsRelativeTo(root, object) {
    root.updateWorldMatrix(true, true);
    object.updateWorldMatrix(true, true);
    const inverseRoot = new THREE.Matrix4().copy(root.matrixWorld).invert();
    const localMatrix = new THREE.Matrix4();
    const bounds = new THREE.Box3();
    const meshBox = new THREE.Box3();
    let hasBounds = false;
    object.traverse((mesh) => {
        if (!mesh?.isMesh || !mesh.geometry)
            return;
        mesh.geometry.computeBoundingBox?.();
        if (!mesh.geometry.boundingBox)
            return;
        mesh.updateWorldMatrix(true, false);
        localMatrix.multiplyMatrices(inverseRoot, mesh.matrixWorld);
        meshBox.copy(mesh.geometry.boundingBox).applyMatrix4(localMatrix);
        bounds.union(meshBox);
        hasBounds = true;
    });
    return hasBounds ? bounds : null;
}

function createFunctionalSurface() {
    const material = new THREE.MeshBasicMaterial({
        transparent: true,
        opacity: 0,
        colorWrite: false,
        depthWrite: false,
        depthTest: false,
        stencilWrite: false,
        toneMapped: false,
        side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), material);
    mesh.name = 'XRWrist_ReturnToJamOSWeb_FunctionalSurface';
    mesh.visible = false;
    mesh.frustumCulled = false;
    mesh.userData = {
        ...(mesh.userData ?? {}),
        jamosXRInputOnlyHitTarget: true,
        jamosXRNoRenderedPixels: true,
        jamosXRHitProxy: true,
        nonVisualInteractionProxy: true,
        jamosXRWristReturnToWeb: true,
        jamosXRInputActive: false,
        ignoreXRRaycast: true,
    };
    return mesh;
}

export class XRWristReturnToWebButton {
    constructor({ geometryAuthority, onRequest = null } = {}) {
        this.geometryAuthority = geometryAuthority;
        this.onRequest = typeof onRequest === 'function' ? onRequest : null;
        this.root = new THREE.Group();
        this.root.name = 'XRWristLowerReturnToWebPanel';
        this.root.visible = false;
        this.root.userData.jamosXRWristReturnToWebOwner = 'XRWristReturnToWebButton';
        this.labelAnchor = new THREE.Group();
        this.labelAnchor.name = 'XRWristLowerReturnToWebLabelAnchor';
        this.root.add(this.labelAnchor);
        this.labelMaterial = createXRWristGeneratedGlassMaterial();
        this.labelGeometry = null;
        this.label = null;
        this.buttonRoot = new THREE.Group();
        this.buttonRoot.name = 'XRWristReturnToWebButtonMount';
        this.labelAnchor.add(this.buttonRoot);
        this.instance = null;
        this.functionalSurface = createFunctionalSurface();
        this.buttonRoot.add(this.functionalSurface);
        this.snapshot = this.geometryAuthority?.getSnapshot?.() ?? null;
        this.boundHandedness = null;
        this.hostAvailable = false;
        this.availability = 'locked';
        this.prepared = false;
        this.unsubscribeGeometry = this.geometryAuthority?.subscribe?.((snapshot) => {
            this.snapshot = snapshot;
            this.layout();
        }) ?? null;
    }

    async prepare() {
        if (this.prepared)
            return true;
        const prototype = await sharedJamOSXRAssetRegistry.ensure(ASSET_ID);
        if (!prototype)
            return false;
        this.instance = sharedJamOSXRAssetRegistry.createInstance(ASSET_ID, {
            name: 'XRWristReturnToJamOSWeb_IndependentInstance',
            renderOrder: 52,
        });
        if (!this.instance)
            return false;
        this.instance.traverse((object) => {
            if (!object?.isMesh)
                return;
            object.frustumCulled = false;
            object.userData.jamosXRWristReturnToWebMesh = true;
        });
        this.buttonRoot.add(this.instance);
        this.prepared = true;
        this.attachInteraction();
        this.layout();
        return true;
    }

    layout() {
        if (!this.snapshot)
            return;
        const p = this.snapshot.profile;
        applyCardinalBasis(this.labelAnchor, this.snapshot.cardinals.east);
        const lowerOffset = -(p.pillLength + LOWER_LABEL_GAP);
        if (!this.labelGeometry || this.labelGeometry.userData?.jamosXRWristPillLength !== p.pillLength) {
            this.labelGeometry?.dispose?.();
            this.labelGeometry = createXRWristGeneratedPillGeometry(this.snapshot);
            this.labelGeometry.userData = {
                ...(this.labelGeometry.userData ?? {}),
                jamosXRWristPillLength: p.pillLength,
            };
            this.label?.geometry && (this.label.geometry = this.labelGeometry);
        }
        if (!this.label) {
            this.label = new THREE.Mesh(this.labelGeometry, this.labelMaterial);
            this.label.name = 'XRWristLowerReturnToWebGlassLabel';
            this.label.renderOrder = 46;
            this.label.frustumCulled = false;
            this.labelAnchor.add(this.label);
        }
        this.label.position.set(0, lowerOffset, 0);
        this.buttonRoot.position.set(0, lowerOffset, p.buttonSurfaceBias);
        this.buttonRoot.rotation.set(0, 0, CONTENT_ROTATION_Z[this.boundHandedness] ?? Math.PI);
        this.buttonRoot.scale.setScalar(1);
        if (this.instance) {
            this.instance.scale.setScalar(normalizedScaleForWidth(this.instance, p.buttonVisualWidth * BUTTON_SCALE_FACTOR));
            this.instance.updateMatrixWorld(true);
            const bounds = boundsRelativeTo(this.buttonRoot, this.instance);
            if (bounds) {
                const size = bounds.getSize(new THREE.Vector3());
                const center = bounds.getCenter(new THREE.Vector3());
                this.functionalSurface.position.set(
                    center.x,
                    center.y,
                    bounds.max.z + FUNCTIONAL_SURFACE_FRONT_CLEARANCE_METERS + FUNCTIONAL_SURFACE_DEPTH_METERS * 0.5,
                );
                this.functionalSurface.quaternion.identity();
                this.functionalSurface.scale.set(
                    Math.max(0.004, size.x + FUNCTIONAL_SURFACE_PADDING_METERS * 2),
                    Math.max(0.004, size.y + FUNCTIONAL_SURFACE_PADDING_METERS * 2),
                    FUNCTIONAL_SURFACE_DEPTH_METERS,
                );
                this.functionalSurface.updateMatrixWorld(true);
            }
        }
    }

    attachInteraction() {
        attachXRInteractionTarget(this.functionalSurface, {
            id: 'xr-wrist-return-to-web',
            kind: 'xr-wrist-return-to-web-button',
            object: this.functionalSurface,
            root: this.buttonRoot,
            layer: 'XR_UI_TARGETS',
            priority: 188,
            blocksRaycastBehind: true,
            acceptedModalities: ['controller', 'hand'],
            acceptedInteractionTypes: ['ray-hover', 'trigger-press', 'direct-poke'],
            hoverTarget: {
                id: 'xr-wrist-return-to-web',
                type: 'xr-wrist-return-to-web-button',
                source: 'XRWristReturnToWebButton',
            },
            directPoke: {
                regionRoot: this.buttonRoot,
                proximityMeters: 0.045,
                contactPaddingMeters: 0.003,
                pressDepthMeters: 0.004,
                releaseMeters: 0.020,
                behindReleaseMeters: 0.035,
                lateralPaddingMeters: 0.004,
                minApproachSpeedMetersPerSecond: 0.006,
                priority: 188,
            },
            isEnabled: () => this.isInteractionSurfaceActive(),
            activate: (context = {}) => {
                if (!this.isInteractionSurfaceActive())
                    return;
                this.setAvailability('locked');
                this.onRequest?.({
                    requestedMode: 'return-to-web',
                    source: 'xr-wrist-return-to-web-functional-surface',
                    sourceKind: context?.sourceKind ?? null,
                    interactionType: context?.interactionType ?? null,
                    pressingHandedness: context?.handedness ?? null,
                    wristHandedness: this.boundHandedness,
                });
            },
            onHoverChange: (hovered) => {
                this.root.userData.jamosXRWristReturnToWebHover = hovered === true;
            },
            onPressChange: (pressed) => {
                this.root.userData.jamosXRWristReturnToWebPressed = pressed === true;
            },
            getRaycastObjects: () => this.isInteractionSurfaceActive() ? [this.functionalSurface] : EMPTY_OBJECTS,
        });
    }

    setBoundHandedness(handedness) {
        this.boundHandedness = handedness === 'left' ? 'left' : handedness === 'right' ? 'right' : null;
        this.layout();
    }

    setHostAvailable(available) {
        this.hostAvailable = available === true;
        this.syncInteractionAvailability();
    }

    setVisible(visible) {
        this.root.visible = visible === true && this.prepared;
        this.syncInteractionAvailability();
    }

    setAvailability(availability) {
        this.availability = availability === 'ready' ? 'ready' : 'locked';
        this.syncInteractionAvailability();
    }

    isInteractionSurfaceActive() {
        return this.availability === 'ready'
            && this.hostAvailable
            && this.root.visible
            && this.prepared
            && this.instance !== null;
    }

    syncInteractionAvailability() {
        const active = this.isInteractionSurfaceActive();
        this.functionalSurface.visible = active;
        this.functionalSurface.userData.jamosXRInputActive = active;
        this.functionalSurface.userData.ignoreXRRaycast = !active;
        notifyXRInteractionTargetStateChanged(this.functionalSurface, `xr-wrist-return-to-web:${active ? 'active' : 'inactive'}`);
    }

    update() {
        this.syncInteractionAvailability();
    }

    reset() {
        this.setAvailability('locked');
        this.setVisible(false);
    }

    getDiagnostics() {
        return Object.freeze({
            prepared: this.prepared,
            availability: this.availability,
            hostAvailable: this.hostAvailable,
            visible: this.root.visible,
            interactive: this.isInteractionSurfaceActive(),
            placement: 'east-cardinal-lower-label-surface-bias',
            assetId: ASSET_ID,
        });
    }

    dispose() {
        detachXRInteractionTarget(this.functionalSurface);
        this.unsubscribeGeometry?.();
        this.unsubscribeGeometry = null;
        if (this.instance)
            sharedJamOSXRAssetRegistry.releaseInstance(this.instance);
        this.instance = null;
        this.labelGeometry?.dispose?.();
        this.labelMaterial.dispose();
        this.functionalSurface.geometry.dispose();
        this.functionalSurface.material.dispose();
        this.root.removeFromParent();
    }
}
