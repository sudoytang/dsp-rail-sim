// The upstream modules are staged by build.py, never fetched by the browser.
#![allow(dead_code)]
#[path = "target/upstream/data/mod.rs"]
mod data;
#[path = "target/upstream/worldgen/mod.rs"]
mod worldgen;

use serde_json::json;
use std::cell::Cell;

#[no_mangle]
pub extern "C" fn generate(seed: i32, count: usize) -> u64 {
    assert!((0..100_000_000).contains(&seed) && (32..=64).contains(&count));
    let desc = data::game_desc::GameDesc {
        star_count: count,
        resource_multiplier: 1.,
        hive_initial_colonize: 1.,
        hive_max_density: 1.,
        use_actual_veins: false,
    };
    let habitable = Cell::new(0);
    let galaxy = worldgen::galaxy_gen::create_galaxy(seed, &desc, &habitable);
    let mut systems = Vec::new();
    for system in galaxy.stars {
        let s = &system.star;
        let mut planets = Vec::new();
        for p in system.get_planets() {
            planets.push(json!({
                "index": p.index, "parent": p.orbit_around.borrow().map(|q| q.index),
                "giant": p.is_gas_giant(), "radius": p.real_radius() as f64,
                "distance": p.get_orbital_radius() as f64, "period": p.get_orbital_period(),
                "inclination": p.get_orbit_inclination() as f64, "node": p.orbit_longitude as f64,
                "phase": p.orbit_phase as f64, "spin": p.get_rotation_period(),
                "tilt": p.get_obliquity() as f64, "rotation": p.rotation_phase as f64
            }));
        }
        systems.push(json!({
            "index": s.index, "name": system.name, "radius": s.get_radius() as f64,
            "luminosity": s.get_luminosity() as f64, "position": s.position, "planets": planets
        }));
    }
    // One isolated WASM instance per request. Its memory dies with the worker.
    let bytes = serde_json::to_vec(&systems).unwrap();
    let output = ((bytes.len() as u64) << 32) | (bytes.as_ptr() as u64);
    std::mem::forget(bytes);
    output
}
