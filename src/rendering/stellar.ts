import * as THREE from "three";

// Object-space noise keeps the photosphere and the dust lane fixed when orbiting.
const noise = `
float hash(vec3 p) {
  p = fract(p * .1031);
  p += dot(p, p.yzx + 33.33);
  return fract((p.x + p.y) * p.z);
}
float noise3(vec3 p) {
  vec3 i = floor(p), f = fract(p);
  f = f*f*(3.-2.*f);
  vec2 a = vec2(0.,1.);
  return mix(mix(mix(hash(i),hash(i+a.yxx),f.x),
                 mix(hash(i+a.xyx),hash(i+a.yyx),f.x),f.y),
             mix(mix(hash(i+a.xxy),hash(i+a.yxy),f.x),
                 mix(hash(i+a.xyy),hash(i+a.yyy),f.x),f.y),f.z);
}
float dust(vec3 p) {
  return .53*noise3(p)+.27*noise3(p*2.17)+.14*noise3(p*4.6)+.06*noise3(p*10.1);
}`;

const vertexShader = `
varying vec3 vLocal;
varying vec3 vNormalView;
varying vec3 vEye;
void main(){
  vLocal = normal;
  vNormalView = normalMatrix * normal;
  vec4 view = modelViewMatrix * vec4(position, 1.);
  vEye = -view.xyz;
  gl_Position = projectionMatrix * view;
}`;

export function skyDome() {
  const material = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, vertexShader,
    fragmentShader: `
    varying vec3 vLocal;
    ${noise}
    void main(){
      vec3 p = normalize(vLocal);
      float clouds = dust(p*9.);
      float fine = dust(p*54.);
      float plane = dot(p,normalize(vec3(.68,.91,.73))) + .16*(clouds-.5);
      float band = exp(-abs(plane)*8.);
      float dustLane = smoothstep(.0,.07,abs(plane+.06*(fine-.5)));
      vec3 hue = mix(vec3(.13,.31,.44),vec3(.42,.24,.48),smoothstep(-.6,.3,p.x));
      float light = 1.45*band*(.25+.75*dustLane)*clouds*clouds*(.35+fine);
      gl_FragColor = vec4(vec3(.012,.023,.049) + hue*(light+.09*clouds),1.);
    }`,
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(1000, 48, 24), material);
  sky.renderOrder = -100;
  return sky;
}

export function photosphere() {
  return new THREE.ShaderMaterial({
    vertexShader,
    fragmentShader: `
    varying vec3 vLocal;
    varying vec3 vNormalView;
    varying vec3 vEye;
    ${noise}
    void main(){
      float facing = max(0.,dot(normalize(vNormalView), normalize(vEye)));
      float grain = dust(normalize(vLocal)*11.);
      vec3 edge = vec3(1.,.40,.09);
      vec3 core = vec3(1.,1.,.94);
      gl_FragColor = vec4(mix(edge,core,clamp(.83*sqrt(facing)+.39*grain-.04,0.,1.)),1.);
    }`,
  });
}

export function corona(radius: number) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 512;
  const ctx = canvas.getContext("2d")!;
  const gradient = ctx.createRadialGradient(256,256,0,256,256,256);
  gradient.addColorStop(0, "#ffeddc");
  gradient.addColorStop(.16, "#ffcb79");
  gradient.addColorStop(.19, "#ff9b4275");
  gradient.addColorStop(.26, "#ff76233c");
  gradient.addColorStop(.48, "#fa623215");
  gradient.addColorStop(1, "#ff602000");
  ctx.fillStyle = gradient;
  ctx.fillRect(0,0,512,512);
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({
    map: new THREE.CanvasTexture(canvas), blending: THREE.AdditiveBlending,
    depthWrite: false, transparent: true, toneMapped: false,
  }));
  sprite.scale.setScalar(radius * 12);
  return sprite;
}

export function planetMaterial(giant: boolean) {
  const material = new THREE.MeshStandardMaterial({ roughness: .8 });
  material.customProgramCacheKey = () => giant ? "banded" : "ocean";
  material.onBeforeCompile = shader => {
    shader.fragmentShader = noise + "\n" + shader.fragmentShader.replace("#include <color_fragment>", `
      #include <color_fragment>
      vec3 p = normalize(vPositionLocal);
      float n = dust(p * 7.);
      ${giant ? `
      float bands = .5 + .5*sin(p.y * 42. + n * 4.);
      diffuseColor.rgb = mix(vec3(.38,.12,.055), vec3(.97,.72,.43), .45*bands + .55*n);
      ` : `
      diffuseColor.rgb = mix(vec3(.012,.08,.26),vec3(.07,.42,.33),smoothstep(.48,.54,n));
      diffuseColor.rgb = mix(diffuseColor.rgb,vec3(.85,.93,1.),smoothstep(.58,.78,dust(p*16.)));
      `}
    `).replace("#include <opaque_fragment>", `
      float rim = 1. - max(0.,dot(normalize(vViewPosition),normal));
      outgoingLight += pow(rim,3.) * ${giant ? "vec3(.68,.34,.14)" : "vec3(.08,.55,1.2)"};
      #include <opaque_fragment>
    `);
    shader.vertexShader = "varying vec3 vPositionLocal;\n" + shader.vertexShader.replace(
      "#include <begin_vertex>", "#include <begin_vertex>\nvPositionLocal = position;");
    shader.fragmentShader = "varying vec3 vPositionLocal;\n" + shader.fragmentShader;
  };
  return material;
}
