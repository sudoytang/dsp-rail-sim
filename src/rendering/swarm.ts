import * as THREE from "three";

// A single draw call per belt. Local XY is the orbit plane, Z is its thickness.
export function swarm(radius: number, p: THREE.Vector3Like, q: THREE.Vector3Like, color: string, slot: number, count: number) {
  const geometry = new THREE.BufferGeometry();
  const xyz = new Float32Array(count * 3);
  const light = new Float32Array(count);
  let seed = slot * 173 + 19;
  const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  const scatter = () => random() + random() + random() - 1.5;
  for (let i = 0; i < count; i++) {
    const a = random() * Math.PI * 2;
    const width = (i % 4 ? 0.042 : 0.105) * (1 + 0.23 * Math.sin(a * 7 + slot));
    const r = radius * (1 + scatter() * width);
    xyz.set([r * Math.cos(a), r * Math.sin(a), radius * scatter() * width * 0.42], i * 3);
    light[i] = random() ** 4;
  }
  geometry.setAttribute("position", new THREE.BufferAttribute(xyz, 3));
  geometry.setAttribute("light", new THREE.BufferAttribute(light, 1));
  const points = new THREE.Points(geometry, glow(color));
  const x = new THREE.Vector3().copy(p), y = new THREE.Vector3().copy(q);
  points.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, x.clone().cross(y)));
  const plane = new THREE.Group();
  plane.quaternion.copy(points.quaternion);
  points.quaternion.identity();
  plane.add(points);
  return { plane, points };
}

export function glow(color: string) {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { tint: { value: new THREE.Color(color) }, gain: { value: 1 }, pixelRatio: { value: Math.min(devicePixelRatio, 2) } },
    vertexShader: `
      attribute float light;
      varying float power;
      uniform float pixelRatio;
      void main() {
        vec4 eye = modelViewMatrix * vec4(position, 1.);
        gl_Position = projectionMatrix * eye;
        power = light;
        gl_PointSize = pixelRatio * (2.9 + light * 8.) * clamp(38. / max(1., -eye.z), .65, 2.);
      }`,
    fragmentShader: `
      uniform vec3 tint;
      uniform float gain;
      varying float power;
      void main() {
        vec2 v = gl_PointCoord - .5;
        float d = dot(v,v);
        float core = exp(-115. * d);
        float halo = exp(-20. * d);
        vec3 rgb = mix(tint, vec3(1.), .36 * core * power);
        gl_FragColor = vec4(rgb, gain * (.27 + power * .65) * (core + .16 * halo));
        #include <colorspace_fragment>
      }`
  });
}
