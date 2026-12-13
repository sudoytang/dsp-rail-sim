export const METERS_PER_AU = 40_000;
export const AU_PER_LIGHT_YEAR = 60;
export const METERS_PER_LIGHT_YEAR = METERS_PER_AU * AU_PER_LIGHT_YEAR;
export const STAR_STANDARD_RADIUS_M = 1_600;
export const ROCKY_RADIUS_M = 200;
export const GIANT_RADIUS_M = 800;
export const MIN_ELEVATION_DEG = 5;
export const MAX_ELEVATION_DEG = 60;
export const OCCLUSION_MARGIN_M = 120;
export const MAX_CLOUD_ORBITS = 20;
export const GAME_TICKS_PER_SECOND = 60;
export const SEARCH_INTERVAL_TICKS = 15;
export const SEARCH_TICK_SECONDS = SEARCH_INTERVAL_TICKS / GAME_TICKS_PER_SECOND;

export function gameTick(seconds: number): number {
  const tick = Math.floor(seconds * GAME_TICKS_PER_SECOND + 1e-8);
  if (!Number.isSafeInteger(tick) || seconds < 0) throw new Error("Invalid game time");
  return tick;
}
export const TAU = Math.PI * 2;
