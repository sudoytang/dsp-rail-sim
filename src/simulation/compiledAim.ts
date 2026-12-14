import { orbitalBasis } from "./astronomy";
import { MAX_ELEVATION_DEG, MIN_ELEVATION_DEG } from "./constants";
import { degreesToRadians } from "./units";
import type { LauncherParameters, SimulationConfig, SystemState } from "./types";
import { canOcclude, rayBlocksPoint } from "./visibility";

const lower = Math.sin(degreesToRadians(MIN_ELEVATION_DEG));
const upper = Math.sin(degreesToRadians(MAX_ELEVATION_DEG));

// Compile the constant site coordinates, orbit normals and blocker list once.
// Reuse scratch vectors for scalar scans. They never escape into a UI snapshot.
export function compileAim(config: SimulationConfig, launcher: LauncherParameters) {
  const latitude = degreesToRadians(launcher.latitudeDeg);
  const longitude = degreesToRadians(launcher.longitudeDeg);
  const x = Math.cos(latitude) * Math.cos(longitude);
  const y = Math.cos(latitude) * Math.sin(longitude);
  const z = Math.sin(latitude);
  const blockers = config.bodies.filter(b => canOcclude(config, launcher.bodyId, b.id));
  const normals = new Map(config.clouds.map(c =>
    [c.slot, { ...orbitalBasis(c.inclinationDeg, c.ascendingNodeDeg).normal, radius: c.radiusM }]));
  const start = { x: 0, y: 0, z: 0 };
  const aim = { x: 0, y: 0, z: 0 };
  const result = { sine: 0, available: false };

  return (system: SystemState, slot: number, height: number) => {
    result.available = false;
    result.sine = 0;
    const normal = normals.get(slot);
    if (!normal) return result;
    const body = system.bodies.get(launcher.bodyId)!;
    const { equatorX: a, equatorY: b, axis } = body;
    const ux = x*a.x + y*b.x + z*axis.x;
    const uy = x*a.y + y*b.y + z*axis.y;
    const uz = x*a.z + y*b.z + z*axis.z;
    const r = body.radiusM + height;
    start.x = body.center.x + r*ux;
    start.y = body.center.y + r*uy;
    start.z = body.center.z + r*uz;

    // Rotating the in-plane projection by -90 degrees equals start x normal.
    const ix = start.y*normal.z - start.z*normal.y;
    const iy = start.z*normal.x - start.x*normal.z;
    const iz = start.x*normal.y - start.y*normal.x;
    const length = Math.sqrt(ix*ix + iy*iy + iz*iz);
    if (length < 1e-9) return result;
    const scale = normal.radius / length;
    const dx = ix*scale - start.x;
    const dy = iy*scale - start.y;
    const dz = iz*scale - start.z;
    const inv = 1 / Math.sqrt(dx*dx + dy*dy + dz*dz);
    aim.x = dx*inv;
    aim.y = dy*inv;
    aim.z = dz*inv;
    result.sine = ux*aim.x + uy*aim.y + uz*aim.z;
    if (result.sine < lower || result.sine > upper) return result;
    for (const body of blockers) {
      const other = system.bodies.get(body.id)!;
      if (rayBlocksPoint(start, aim, other.center, other.radiusM)) return result;
    }
    result.available = true;
    return result;
  };
}
