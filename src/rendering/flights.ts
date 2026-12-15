import * as THREE from "three";

const duration = 1.5;
const interval = 0.75;
const samples = 48;
const trailFraction = 0.12;
const capacity = 4;
type Path = { start: THREE.Vector3; end: THREE.Vector3; color: string };

// Animation time is capped separately from game time. Each visual packet keeps
// its own trajectory, including when the Ejector switches to another orbit.
export class Flights {
  private packets: { start: THREE.Vector3; end: THREE.Vector3; tint: THREE.Color; born: number }[] = [];
  private next = 0;
  private positions = new THREE.Float32BufferAttribute(new Float32Array(capacity * samples * 3), 3);
  private colors = new THREE.Float32BufferAttribute(new Float32Array(capacity * samples * 3), 3);
  readonly points = new THREE.Points(new THREE.BufferGeometry(), new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { gain: { value: 1 }, pixelRatio: { value: Math.min(globalThis.devicePixelRatio || 1, 2) } },
    vertexShader: `
      attribute vec3 tint;
      attribute float strength;
      uniform float pixelRatio;
      varying vec3 hue;
      varying float power;
      void main() {
        hue = tint;
        power = strength;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
        gl_PointSize = pixelRatio * (3.8 + 3.2 * power);
      }`,
    fragmentShader: `
      varying vec3 hue;
      varying float power;
      uniform float gain;
      void main() {
        vec2 p = gl_PointCoord - .5;
        float d = dot(p,p);
        float core = exp(-75. * d);
        gl_FragColor = vec4(mix(hue, vec3(1.), .68 * core * power), gain * power * (core + .15 * exp(-18. * d)));
        #include <colorspace_fragment>
      }`
  }));

  constructor() {
    const strength = Float32Array.from({ length: capacity * samples }, (_, i) => {
      const u = (i % samples) / (samples - 1);
      // A bright leading spark followed by a narrow, orbit-colored afterglow.
      return .4 * Math.exp(-18 * u) + .6 * (1 - u) ** 1.6;
    });
    this.points.geometry.setAttribute("strength", new THREE.BufferAttribute(strength, 1));
    this.points.geometry.setAttribute("position", this.positions);
    this.points.geometry.setAttribute("tint", this.colors);
    this.points.frustumCulled = false;
    this.points.visible = false;
  }

  clear() {
    this.packets.length = 0;
    this.next = 0;
    this.points.visible = false;
  }

  update(now: number, path: Path | null, gain: number) {
    while (this.packets.length && now - this.packets[0].born >= duration) this.packets.shift();
    if (path && now >= this.next) {
      this.packets.push({ start: path.start.clone(), end: path.end.clone(), tint: new THREE.Color(path.color), born: now });
      this.next = now + interval;
    }
    this.points.visible = this.packets.length > 0;
    this.points.material.uniforms.gain.value = gain;
    let index = 0;
    for (const { start, end, tint, born } of this.packets) {
      const progress = (now - born) / duration;
      for (let i = 0; i < samples; i++) {
        const t = progress - trailFraction * i / (samples - 1);
        if (t < 0) break;
        this.positions.setXYZ(index, start.x + (end.x - start.x) * t,
          start.y + (end.y - start.y) * t, start.z + (end.z - start.z) * t);
        this.colors.setXYZ(index++, tint.r, tint.g, tint.b);
      }
    }
    this.points.geometry.setDrawRange(0, index);
    if (index) this.positions.needsUpdate = this.colors.needsUpdate = true;
  }
}
