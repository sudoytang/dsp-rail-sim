import * as THREE from "three";

// A single draw call per belt. Local XY is the orbit plane, Z is its thickness.
export function swarm(radius: number, p: THREE.Vector3Like, q: THREE.Vector3Like, color: string, slot: number) {
  const count = 1700;
  const geometry = new THREE.BufferGeometry();
  const xyz = new Float32Array(count * 3);
  let seed = slot * 173 + 19;
  const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  for (let i = 0; i < count; i++) {
    // Stratify along the orbit so clusters don't merge into oversized sparks.
    const a = (i + random()) / count * Math.PI * 2;
    const r = radius * (1 + (((i * .618034 + random() * .12) % 1) - .5) * .024);
    xyz.set([r * Math.cos(a), r * Math.sin(a), radius * (random() - .5) * .009], i * 3);
  }
  geometry.setAttribute("position", new THREE.BufferAttribute(xyz, 3));
  const material = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { tint: { value: new THREE.Color(color) }, gain: { value: 1 }, pixelRatio: { value: Math.min(window.devicePixelRatio, 2) } },
    vertexShader: `
      uniform float pixelRatio;
      void main() {
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
        // Use a shared zoom factor, independent of particle depth.
        float zoom = clamp(38. / max(1., length(cameraPosition)), 0.8, 5.);
        gl_PointSize = pixelRatio * 4.4 * zoom;
      }`,
    fragmentShader: `
      uniform vec3 tint;
      uniform float gain;
      void main() {
        vec2 p = abs(gl_PointCoord - .5);
        float edge = max(p.y, dot(p, vec2(.8660254, .5))) - .175;
        float aa = .55 * fwidth(edge);
        float core = 1. - smoothstep(-aa, aa, edge);
        float glow = exp(-16. * max(edge, 0.));
        gl_FragColor = vec4(mix(tint, vec3(1.), .13 * core), gain * (.52 * core + .13 * glow));
        #include <colorspace_fragment>
      }`
  });
  const points = new THREE.Points(geometry, material);
  const x = new THREE.Vector3().copy(p), y = new THREE.Vector3().copy(q);
  const plane = new THREE.Group();
  plane.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, x.clone().cross(y)));
  plane.add(points);
  return { plane, points };
}
