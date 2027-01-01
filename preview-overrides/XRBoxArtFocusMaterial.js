// One owned clone per indexed box-art material; compiled once, sampled only during a switch.
export function createXRBoxArtFocusMaterial(source, focusUniform) {
    const material = source.clone();
    material.transparent = true;
    material.depthWrite = source.depthWrite;
    if (material.map) {
        const originalCompile = material.onBeforeCompile;
        material.onBeforeCompile = (shader, renderer) => {
            originalCompile.call(material, shader, renderer);
            shader.uniforms.uJamosRealityBlur = focusUniform;
            shader.fragmentShader = shader.fragmentShader.replace(
                '#include <map_fragment>',
                `#ifdef USE_MAP
                    vec4 jamosMapSample = texture2D(map, vMapUv);
                    if (uJamosRealityBlur > 0.001) {
                        vec2 jamosBlurStep = vec2(0.0018) * uJamosRealityBlur;
                        jamosMapSample = (
                            jamosMapSample * 4.0 +
                            texture2D(map, vMapUv + vec2(jamosBlurStep.x, 0.0)) +
                            texture2D(map, vMapUv - vec2(jamosBlurStep.x, 0.0)) +
                            texture2D(map, vMapUv + vec2(0.0, jamosBlurStep.y)) +
                            texture2D(map, vMapUv - vec2(0.0, jamosBlurStep.y))
                        ) * 0.125;
                    }
                    diffuseColor *= jamosMapSample;
                #endif`
            ).replace('void main() {', 'uniform float uJamosRealityBlur;\nvoid main() {');
        };
        const originalKey = material.customProgramCacheKey.bind(material);
        material.customProgramCacheKey = () => `${originalKey()}-jamos-reality-map-focus-v1`;
    }
    return material;
}
