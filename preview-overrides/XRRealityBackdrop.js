import * as THREE from 'three';

// The compositor clears alpha to zero for immersive-ar. This opaque-list draw
// writes coverage into the actual XR framebuffer before all UI and scene art.
// Reuse the existing sky geometry; do not generate geometry on XR frames.
export class XRRealityBackdrop {
    constructor(background) {
        this.coverage = { value: 0 };
        this.color = { value: new THREE.Color(0x061c38) };
        this.material = new THREE.ShaderMaterial({
            uniforms: { uCoverage: this.coverage, uColor: this.color },
            vertexShader: `void main() {
                gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
            }`,
            fragmentShader: `uniform float uCoverage;
                uniform vec3 uColor;
                void main() {
                    gl_FragColor = vec4(uColor, 1.0);
                    #include <colorspace_fragment>
                    // Match the original sky color, then premultiply for XR.
                    gl_FragColor = vec4(gl_FragColor.rgb * uCoverage, uCoverage);
                }`,
            transparent: false,
            blending: THREE.NoBlending,
            depthTest: false,
            depthWrite: false,
            side: THREE.BackSide,
            toneMapped: false,
        });
        this.mesh = new THREE.Mesh(background.sky.geometry, this.material);
        this.mesh.name = 'JAMOS_XR_REALITY_FRAMEBUFFER_BACKSTOP';
        this.mesh.renderOrder = -1001;
        this.mesh.visible = false;
        background.root.add(this.mesh);
    }

    setCoverage(value) {
        this.coverage.value = value;
        this.mesh.visible = value > 0;
    }

    hide() {
        this.coverage.value = 0;
        this.mesh.visible = false;
    }

    dispose() {
        this.mesh.removeFromParent();
        this.material.dispose();
    }
}
