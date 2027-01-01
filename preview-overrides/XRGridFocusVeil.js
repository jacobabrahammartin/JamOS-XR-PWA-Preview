import * as THREE from 'three';

// Reusable one-draw soft grid, aligned to the existing half-meter floor lattice.
export class XRGridFocusVeil {
    constructor(background) {
        this.geometry = new THREE.PlaneGeometry(96, 96);
        this.opacity = { value: 0 };
        this.focus = { value: 0 };
        this.material = new THREE.ShaderMaterial({
            uniforms: { uOpacity: this.opacity, uFocus: this.focus },
            vertexShader: `varying vec2 vGrid;
                void main() {
                    vGrid = position.xy;
                    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
                }`,
            fragmentShader: `uniform float uOpacity;
                uniform float uFocus;
                varying vec2 vGrid;
                void main() {
                    vec2 phase = abs(fract(vGrid * 2.0 + 0.5) - 0.5) * 0.5;
                    float distanceToLine = min(phase.x, phase.y);
                    float radius = mix(0.012, 0.095, uFocus);
                    float glow = 1.0 - smoothstep(0.0, radius * 2.5, distanceToLine);
                    float horizon = 1.0 - smoothstep(34.0, 47.0, length(vGrid));
                    gl_FragColor = vec4(0.25, 0.73, 1.0, glow * horizon * uOpacity);
                }`,
            transparent: true,
            depthWrite: false,
            depthTest: true,
            side: THREE.DoubleSide,
            toneMapped: false,
        });
        this.mesh = new THREE.Mesh(this.geometry, this.material);
        this.mesh.name = 'JAMOS_XR_GRID_TRANSITION_FOCUS';
        this.mesh.rotation.x = -Math.PI / 2;
        this.mesh.renderOrder = -998;
        this.mesh.visible = false;
        background.root.add(this.mesh);
    }

    setRealityPresentation(opacity, focus, grid) {
        this.opacity.value = opacity * focus * 0.50;
        this.focus.value = focus;
        this.mesh.visible = this.opacity.value > 0.001;
        this.mesh.position.set(grid.position.x, grid.position.y + 0.001, grid.position.z);
    }

    dispose() {
        this.mesh.removeFromParent();
        this.geometry.dispose();
        this.material.dispose();
    }
}
