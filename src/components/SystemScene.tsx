import { skyDome, photosphere, corona, planetMaterial } from "../rendering/stellar";
import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { Line2 } from "three/addons/lines/Line2.js";
import { LineGeometry } from "three/addons/lines/LineGeometry.js";
import { LineMaterial } from "three/addons/lines/LineMaterial.js";
import { bodyOrbitBasis } from "../simulation/dspPose";
import { launcherState, orbitalBasis, systemState } from "../simulation/astronomy";
import { physics } from "../simulation/dependencies";
import type { Snapshot } from "../simulation/live";
import type { BodyParameters, SimulationConfig, SystemState, VisibilityState } from "../simulation/types";
import { displayBodyRadius, displayCloudPoint, displayMoonOrbitRadius, displayOrbitRadius, displayStarRadius, toThree } from "../rendering/sceneScale";
import { Flights } from "../rendering/flights";
import { swarm } from "../rendering/swarm";
import { useAppStore } from "../state/store";
import type { Selection } from "../state/store";

const VISIBILITY_REFRESH_MS = 50;

interface WorldObjects {
  physical: boolean;
  sun: THREE.Group;
  orbits: Map<string, Line2>;
  root: THREE.Group;
  bodyMeshes: Map<string, THREE.Mesh<THREE.SphereGeometry, THREE.MeshStandardMaterial>>;
  moonOrbits: Map<string, Line2>;
  axes: Map<string, THREE.Line>;
  belts: Map<string, ReturnType<typeof swarm>>;
  lineMaterials: LineMaterial[];
  launchers: Map<string, { mesh: THREE.Mesh; upLine: THREE.Line; flights: Flights }>;
  pickables: THREE.Object3D[];
}

export function SystemScene() {
  const [labels, setLabels] = useState(false);
  const tags = useRef<HTMLDivElement>(null);
  const [physical, setPhysical] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<THREE.Scene | null>(null);
  const worldRef = useRef<WorldObjects | null>(null);
  const rendered = useRef<SimulationConfig | null>(null);
  const timeRef = useRef(useAppStore.getState().currentTimeSeconds);
  const config = useAppStore((state) => state.config);


  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const scene = new THREE.Scene();
    scene.background = new THREE.Color("#05070d");
    sceneRef.current = scene;
    const camera = new THREE.PerspectiveCamera(48, 1, 0.05, 2_000);
    camera.up.set(0, 0, 1);
    camera.position.set(17, -31, 19);
    const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;
    container.appendChild(renderer.domElement);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.07;
    controls.minDistance = 3;
    controls.maxDistance = 250;
    controls.update();

    scene.add(new THREE.AmbientLight("#5b6f99", 0.48));
    const light = new THREE.PointLight("#fff0d1", 850, 0, 1.6);
    scene.add(light);
    scene.add(createStarfield());
    scene.add(skyDome());

    const resize = () => {
      const width = container.clientWidth;
      const height = container.clientHeight;
      if (width === 0 || height === 0) return;
      renderer.setSize(width, height);
      camera.aspect = width / height;
      // Preserve horizontal framing when the side panels leave a portrait viewport.
      camera.zoom = Math.min(1, camera.aspect / 1.12);
      camera.updateProjectionMatrix();
      if (worldRef.current) updateLineResolution(worldRef.current, width, height);
    };
    const observer = new ResizeObserver(resize);
    observer.observe(container);
    resize();

    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let pointerDown = { x: 0, y: 0 };
    const onPointerDown = (event: PointerEvent) => { pointerDown = { x: event.clientX, y: event.clientY }; };
    const onPointerUp = (event: PointerEvent) => {
      if (Math.hypot(event.clientX - pointerDown.x, event.clientY - pointerDown.y) > 5) return;
      const bounds = renderer.domElement.getBoundingClientRect();
      pointer.set(((event.clientX - bounds.left) / bounds.width) * 2 - 1, -((event.clientY - bounds.top) / bounds.height) * 2 + 1);
      raycaster.setFromCamera(pointer, camera);
      const hit = worldRef.current ? raycaster.intersectObjects(worldRef.current.pickables, false)[0] : null;
      const data = hit?.object.userData.selection as Selection | undefined;
      if (data) useAppStore.getState().setSelection(data);
    };
    renderer.domElement.addEventListener("pointerdown", onPointerDown);
    renderer.domElement.addEventListener("pointerup", onPointerUp);

    let frame = 0;
    let motionTime = 0;
    let publishedTime = timeRef.current;
    let previousFrame: number | undefined;
    let lastPublish = 0;
    let lastVisibility = 0;
    let lastVisibilityTime = 0;
    let visibilityConfig: SimulationConfig | null = null;
    let basis = "";
    let revision = 0;
    let sent = -1;
    let pending = false;
    let worker: Worker | undefined;
    let dirty = true;
    let latestVisibilities: Record<string, VisibilityState> = {};
    const animate = (now: number) => {
      const delta = previousFrame === undefined ? 0 : Math.max(0, Math.min((now - previousFrame) / 1000, 0.2));
      previousFrame = now;
      const state = useAppStore.getState();
      if (state.playing) {
        timeRef.current += delta * state.playbackSpeed;
        // Keep decorative particles legible at 30×–1000× without slowing the simulation.
        motionTime += delta * Math.min(2, state.playbackSpeed);
        if (now - lastPublish > 100) {
          publishedTime = timeRef.current;
          state.setCurrentTime(publishedTime);
          lastPublish = now;
        }
      } else {
        if (publishedTime !== state.currentTimeSeconds) {
          // A manual seek starts a new timeline. Pausing alone keeps every trail.
          for (const visual of worldRef.current?.launchers.values() ?? []) visual.flights.clear();
          publishedTime = state.currentTimeSeconds;
          lastVisibility = -Infinity;
          revision++;
          dirty = true;
        }
        timeRef.current = state.currentTimeSeconds;
      }
      if (worldRef.current) {
        const currentConfig = useAppStore.getState().config;
        if (visibilityConfig !== currentConfig) {
          visibilityConfig = currentConfig;
          const key = physics(currentConfig);
          if (key !== basis) {
            basis = key;
            revision++;
            dirty = true;
            latestVisibilities = state.visibilities;
            lastVisibility = -Infinity;
          }
        }
        const system = systemState(currentConfig, timeRef.current);
        if (!currentConfig.launchers.length) {
          worker?.terminate();
          worker = undefined;
          pending = false;
        } else if (!pending && (dirty || state.playing || Math.abs(timeRef.current - lastVisibilityTime) > 1e-6)
          && now - lastVisibility > VISIBILITY_REFRESH_MS) {
          if (!worker) {
            worker = new Worker(new URL("../simulation/live.worker.ts", import.meta.url), { type: "module" });
            worker.onmessage = ({ data }: MessageEvent<Snapshot>) => {
              pending = false;
              const current = useAppStore.getState();
              if (data.revision !== revision || (current.config !== visibilityConfig && physics(current.config) !== basis)
                || (!current.playing && current.currentTimeSeconds !== data.time)) return;
              if ("error" in data) {
                current.setError(data.error);
                current.setPlaying(false);
                return;
              }
              latestVisibilities = data.result;
              current.setVisibilities(data.result);
            };
            worker.onerror = event => {
              state.setError(event.message);
              state.setPlaying(false);
              worker?.terminate();
              worker = undefined;
              sent = -1;
              pending = false;
            };
          }
          pending = true;
          dirty = false;
          lastVisibility = now;
          lastVisibilityTime = timeRef.current;
          worker.postMessage({ revision, time: lastVisibilityTime, config: sent === revision ? undefined : currentConfig });
          sent = revision;
        }
        updateWorld(worldRef.current, currentConfig, system, motionTime, latestVisibilities);
      }
      controls.update();
      renderer.render(scene, camera);
      const world = worldRef.current;
      if (world && tags.current) {
        const pos = new THREE.Vector3();
        for (const tag of tags.current.children as HTMLCollectionOf<HTMLElement>) {
          const id = tag.dataset.id!;
          const body = world.bodyMeshes.get(id);
          const belt = world.belts.get(id);
          if (body) pos.copy(body.position);
          else if (belt) pos.set(1, 0, 0).multiplyScalar(belt.plane.userData.radius).applyQuaternion(belt.plane.quaternion);
          else continue;
          pos.project(camera);
          tag.hidden = Math.abs(pos.z) > 1 || Math.abs(pos.x) > 1 || Math.abs(pos.y) > 1;
          tag.style.left = (1 + pos.x) * 50 + "%";
          tag.style.top = (1 - pos.y) * 50 + "%";
        }
      }
      frame = requestAnimationFrame(animate);
    };
    frame = requestAnimationFrame(animate);

    return () => {
      worker?.terminate();
      cancelAnimationFrame(frame);
      observer.disconnect();
      controls.dispose();
      renderer.domElement.removeEventListener("pointerdown", onPointerDown);
      renderer.domElement.removeEventListener("pointerup", onPointerUp);
      disposeObject(scene);
      renderer.dispose();
      renderer.domElement.remove();
      sceneRef.current = null;
    };
  }, []);

  useEffect(() => {
    const scene = sceneRef.current;
    if (!scene) return;
    const previous = worldRef.current;
    const before = rendered.current;
    rendered.current = config;
    if (previous && before && previous.physical === physical && geometry(before) === geometry(config)) {
      for (const c of config.clouds) previous.belts.get(c.id)!.points.material.uniforms.tint.value.set(c.color);
      return;
    }
    const width = containerRef.current?.clientWidth || 1;
    const height = containerRef.current?.clientHeight || 1;
    // Reparent live packets before disposing the old world, even when a target is cleared.
    worldRef.current = buildWorld(config, width, height, physical, previous);
    if (previous) {
      scene.remove(previous.root);
      disposeObject(previous.root);
    }
    scene.add(worldRef.current.root);
    timeRef.current = useAppStore.getState().currentTimeSeconds;
  }, [config, physical]);

  return (
    <div className="scene-wrap">
      <div className="scene" ref={containerRef} />
      {labels && <div className="scene-tags" ref={tags}>
        {config.bodies.map(b => <span key={b.id} data-id={b.id}>{b.name}</span>)}
        {config.clouds.map(c => <span style={{ borderColor: c.color }} key={c.id} data-id={c.id}>Orbit {c.slot}</span>)}
      </div>}
      <div className="scene-topline"><span className="live-pill"><i /> LIVE ORBITAL VIEW</span><button className="scale-mode" aria-pressed={labels} onClick={() => setLabels(!labels)}>Labels</button><button className="scale-mode" aria-pressed={physical} onClick={() => setPhysical(v => !v)}
          title="Switch between schematic and true distances. Markers are illustrative.">{physical ? "True scale" : "Compressed"} ⇄</button></div>
      <div className="scene-help">Drag to orbit · Scroll to zoom · Click to select</div>
    </div>
  );
}

function geometry(config: SimulationConfig) {
  return JSON.stringify([config.star.radiusScale, config.epochTick !== undefined,
    config.bodies.map(b => [b.id, b.kind, b.parentId, b.surfaceRadiusM, b.orbit.radiusM, b.orbit.inclinationDeg, b.orbit.ascendingNodeDeg]),
    config.clouds.map(c => [c.id, c.slot, c.radiusM, c.inclinationDeg, c.ascendingNodeDeg]),
    config.launchers.map(l => l.id)]);
}

function buildWorld(config: SimulationConfig, width: number, height: number, physical: boolean, previous: WorldObjects | null): WorldObjects {
  const root = new THREE.Group();
  const bodyMeshes = new Map<string, THREE.Mesh<THREE.SphereGeometry, THREE.MeshStandardMaterial>>();
  const moonOrbits = new Map<string, Line2>();
  const axes = new Map<string, THREE.Line>();
  const belts = new Map<string, ReturnType<typeof swarm>>();
  const lineMaterials: LineMaterial[] = [];
  const resolution = new THREE.Vector2(width, height);
  const pickables: THREE.Object3D[] = [];

  const sun = previous?.sun ?? new THREE.Group();
  if (!previous) {
    const star = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 32), photosphere());
    star.userData.selection = { type: "star", id: "star" };
    sun.add(star, corona(1));
  }
  sun.scale.setScalar(displayStarRadius(config, physical));
  root.add(sun);
  pickables.push(sun.children[0]);
  const orbits = new Map<string, Line2>();

  for (const body of config.bodies) {
    const basis = config.epochTick === undefined ? orbitalBasis(body.orbit.inclinationDeg, body.orbit.ascendingNodeDeg) : bodyOrbitBasis(body, config);
    const radius = body.parentId ? displayMoonOrbitRadius(body.orbit.radiusM, physical) : displayOrbitRadius(body.orbit.radiusM, physical);
    const key = JSON.stringify([radius, basis, body.parentId]);
    const old = previous?.orbits.get(body.id);
    const orbit = old?.userData.key === key ? old : createOrbitLine(radius, basis.p, basis.q, body.parentId ? "#3b4d63" : "#35465d", 0.85, resolution, lineMaterials, body.parentId ? 1 : 1.15);
    if (old === orbit) lineMaterials.push(orbit.material);
    orbit.userData.key = key;
    orbits.set(body.id, orbit);
    root.add(orbit);
    if (body.parentId) moonOrbits.set(body.id, orbit);
    const existing = previous?.bodyMeshes.get(body.id);
    const mesh = existing?.userData.kind === body.kind ? existing :
      new THREE.Mesh(new THREE.SphereGeometry(1, 32, 24), planetMaterial(body.kind === "giant"));
    mesh.userData.kind = body.kind;
    mesh.scale.setScalar(displayBodyRadius(body, physical));
    mesh.userData.selection = { type: "body", id: body.id };
    root.add(mesh);
    bodyMeshes.set(body.id, mesh);
    pickables.push(mesh);
    const axis = previous?.axes.get(body.id) ?? new THREE.Line(
      new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]), new THREE.LineBasicMaterial({ color: "#7dd3fc", transparent: true, opacity: 0.5 }));
    root.add(axis);
    axes.set(body.id, axis);
  }

  for (const cloud of config.clouds) {
    const basis = orbitalBasis(cloud.inclinationDeg, cloud.ascendingNodeDeg);
    const radius = displayOrbitRadius(cloud.radiusM, physical);
    const belt = previous?.belts.get(cloud.id) ?? swarm(1, basis.p, basis.q, cloud.color, cloud.slot);
    const x = toThree(basis.p), y = toThree(basis.q);
    belt.plane.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, x.clone().cross(y)));
    belt.points.material.uniforms.tint.value.set(cloud.color);
    belt.plane.scale.setScalar(radius);
    belt.plane.userData.radius = radius;
    root.add(belt.plane);
    belts.set(cloud.id, belt);
  }

  const launchers: WorldObjects["launchers"] = new Map();
  for (const item of config.launchers) {
    const kept = previous?.launchers.get(item.id);
    if (kept) {
      if (previous?.physical !== physical) kept.flights.clear();
      root.add(kept.mesh, kept.upLine, kept.flights.points);
      pickables.push(kept.mesh);
      launchers.set(item.id, kept);
      continue;
    }
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(0.16, 16, 12), new THREE.MeshBasicMaterial({ color: "#f8fafc" }));
    mesh.userData.selection = { type: "launcher", id: item.id };
    root.add(mesh);
    pickables.push(mesh);
    const upLine = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]),
      new THREE.LineBasicMaterial({ color: "#e2e8f0" }),
    );
    root.add(upLine);
    const flights = new Flights();
    root.add(flights.points);
    launchers.set(item.id, { mesh, upLine, flights });
  }
  return { sun, orbits, physical, root, bodyMeshes, moonOrbits, axes, belts, lineMaterials, launchers, pickables };
}

function updateWorld(world: WorldObjects, config: SimulationConfig, system: SystemState, motionTime: number, visibilities: Record<string, VisibilityState> | null): void {
  for (const body of config.bodies.filter((item) => item.parentId === null)) updateBody(world, system, body);
  for (const body of config.bodies.filter((item) => item.parentId !== null)) {
    updateBody(world, system, body);
    const parentMesh = world.bodyMeshes.get(body.parentId!);
    const orbit = world.moonOrbits.get(body.id);
    if (parentMesh && orbit) orbit.position.copy(parentMesh.position);
  }

  const selection = useAppStore.getState().selection;
  const focus = selection.type === "launcher" ? selection.id : null;
  const blockers = focus ? visibilities?.[focus]?.candidate?.blockedBy : undefined;
  for (const [id, mesh] of world.bodyMeshes) {
    const blocked = blockers?.includes(id);
    mesh.material.emissive.set(blocked ? "#ff593d" : "#2563eb");
    mesh.material.emissiveIntensity = blocked ? .8 : selection.type === "body" && selection.id === id ? .25 : 0;
  }
  const target = focus ? visibilities?.[focus]?.currentOrbitSlot || config.launchers.find(l => l.id === focus)?.targetOrbitSlot : 0;
  for (const cloud of config.clouds) {
    const belt = world.belts.get(cloud.id)!;
    const active = selection.type === "cloud" ? selection.id === cloud.id : target === cloud.slot;
    belt.points.material.uniforms.gain.value = active ? 1.45 : target || selection.type === "cloud" ? .54 : 1;
    belt.points.rotation.z = (motionTime * .024) % (2 * Math.PI);
  }
  for (const launcher of config.launchers) {
    const visual = world.launchers.get(launcher.id);
    const body = config.bodies.find((item) => item.id === launcher.bodyId);
    const bodyMesh = body ? world.bodyMeshes.get(body.id) : null;
    if (!visual || !body || !bodyMesh) continue;
    const state = launcherState(launcher, system);
    const up = toThree(state.up);
    const height = visibilities?.[launcher.id]?.state.outletHeight ?? 0;
    visual.mesh.scale.setScalar(world.physical ? 0.06 : 1);
    visual.mesh.position.copy(bodyMesh.position).addScaledVector(up,
      displayBodyRadius(body, world.physical) + (world.physical ? height / 4000 : 0.08));
    visual.upLine.position.copy(visual.mesh.position);
    setLinePoints(visual.upLine, new THREE.Vector3(), up.clone().multiplyScalar(world.physical ? .12 : 1.25));
    const visibility = visibilities?.[launcher.id];
    const cloud = config.clouds.find((item) => item.id === visibility?.currentCloudId);
    const insertion = visibility?.available && visibility.candidate?.available ? visibility.candidate.insertionPoint : null;
    const path = cloud && insertion ? {
      start: visual.mesh.position,
      end: displayCloudPoint(insertion, cloud.radiusM, world.physical),
      color: cloud.color,
    } : null;
    const gain = !focus || focus === launcher.id ? 1 : .24;
    visual.flights.update(motionTime, path, gain);
  }
}

function updateBody(world: WorldObjects, system: SystemState, body: BodyParameters): void {
  const mesh = world.bodyMeshes.get(body.id);
  const state = system.bodies.get(body.id);
  if (!mesh || !state) return;
  const physical = world.physical;
  const direction = toThree(state.center);
  if (body.parentId) direction.sub(toThree(system.bodies.get(body.parentId)!.center));
  direction.normalize();
  const parent = body.parentId ? world.bodyMeshes.get(body.parentId) : null;
  const radius = body.parentId ? displayMoonOrbitRadius(body.orbit.radiusM, physical) : displayOrbitRadius(body.orbit.radiusM, physical);
  mesh.position.copy(direction.multiplyScalar(radius));
  if (parent) mesh.position.add(parent.position);
  const axis = world.axes.get(body.id);
  if (axis) {
    axis.position.copy(mesh.position);
    const directionAxis = toThree(state.axis).multiplyScalar(displayBodyRadius(body, world.physical) * 1.8);
    setLinePoints(axis, directionAxis.clone().multiplyScalar(-1), directionAxis);
  }
}

function createOrbitLine(radius: number, p: { x: number; y: number; z: number }, q: { x: number; y: number; z: number }, color: string, opacity: number, resolution: THREE.Vector2, materials: LineMaterial[], linewidth: number): Line2 {
  const geometry = new LineGeometry();
  geometry.setPositions(orbitPositions(radius, p, q, 256));
  const material = new LineMaterial({ color, linewidth, transparent: true, opacity, resolution });
  materials.push(material);
  const line = new Line2(geometry, material);
  line.frustumCulled = false;
  return line;
}

function orbitPositions(radius: number, p: { x: number; y: number; z: number }, q: { x: number; y: number; z: number }, segments: number): number[] {
  const positions: number[] = [];
  for (let index = 0; index <= segments; index += 1) {
    const angle = (index / segments) * Math.PI * 2;
    positions.push(
      radius * (Math.cos(angle) * p.x + Math.sin(angle) * q.x),
      radius * (Math.cos(angle) * p.y + Math.sin(angle) * q.y),
      radius * (Math.cos(angle) * p.z + Math.sin(angle) * q.z),
    );
  }
  return positions;
}

function updateLineResolution(world: WorldObjects, width: number, height: number): void {
  for (const material of world.lineMaterials) material.resolution.set(width, height);
}

function setLinePoints(line: THREE.Line, start: THREE.Vector3, end: THREE.Vector3): void {
  const attribute = line.geometry.getAttribute("position") as THREE.BufferAttribute;
  attribute.setXYZ(0, start.x, start.y, start.z);
  attribute.setXYZ(1, end.x, end.y, end.z);
  attribute.needsUpdate = true;
  line.geometry.computeBoundingSphere();
}

function createStarfield(): THREE.Points {
  const positions = new Float32Array(18_000 * 3);
  const colors = new Float32Array(positions.length);
  let seed = 42;
  const random = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  for (let index = 0; index < 18_000; index += 1) {
    const radius = 320 + random() * 450;
    const theta = random() * Math.PI * 2;
    const phi = Math.acos(2 * random() - 1);
    const intensity = .025 + Math.pow(random(), 6) * 1.4;
    const tint = random();
    colors.set([intensity*(.55+tint*.55), intensity*.88, intensity*(1.6-tint)], index*3);
    positions[index * 3] = radius * Math.sin(phi) * Math.cos(theta);
    positions[index * 3 + 1] = radius * Math.sin(phi) * Math.sin(theta);
    positions[index * 3 + 2] = radius * Math.cos(phi);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  return new THREE.Points(geometry, new THREE.PointsMaterial({ vertexColors: true, size: 1.65, sizeAttenuation: true }));
}

function disposeObject(root: THREE.Object3D): void {
  const textures = new Set<THREE.Texture>();
  root.traverse((object) => {
    if (object instanceof THREE.Sprite || object instanceof THREE.Mesh || object instanceof THREE.Line || object instanceof THREE.Points) {
      if (!(object instanceof THREE.Sprite)) object.geometry.dispose();
      const materials = Array.isArray(object.material) ? object.material : [object.material];
      for (const material of materials) {
        if ("map" in material && material.map instanceof THREE.Texture) textures.add(material.map);
        material.dispose();
      }
    }
  });
  for (const texture of textures) texture.dispose();
}
