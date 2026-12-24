"""Build with rustup target add wasm32-unknown-unknown and python generator/build.py."""
from pathlib import Path
import shutil
import subprocess
import sys

root = Path(__file__).resolve().parent
revision = "c050ff02ac59923ae318e04c613c98ecf92ee9f8"
repo = Path(sys.argv[1]).resolve() if len(sys.argv) > 1 else root / "target/source"
if not repo.exists():
    subprocess.run(["git", "clone", "https://github.com/DoubleUTH/DSP-Seed-Finder.git", repo], check=True)
    subprocess.run(["git", "checkout", "--detach", revision], cwd=repo, check=True)
if subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=repo).decode().strip() != revision:
    raise ValueError("Wrong upstream revision")
if subprocess.check_output(["git", "status", "--porcelain"], cwd=repo):
    raise ValueError("Expected clean upstream checkout")
stage = root / "target/upstream"
for module in ("data", "worldgen"):
    shutil.copytree(repo / "src" / module, stage / module, dirs_exist_ok=True)
planet = stage / "data/planet.rs"
planet.write_text(planet.read_text(encoding="utf8").replace("    fn get_orbit_inclination(",
                  "    pub fn get_orbit_inclination("), encoding="utf8")
# DSP uses a single-precision gas multiplier and exposes raw luminosity.
planet.write_text(planet.read_text(encoding="utf8").replace("if gas_giant {\n                    0.2\n",
                  "if gas_giant {\n                    0.2_f32 as f64\n"), encoding="utf8")
# Round the quarter-power once, avoiding the WASM powf approximation.
planet.write_text(planet.read_text(encoding="utf8").replace("self.get_orbital_radius().powf(0.25) as f64",
                  "(self.get_orbital_radius() as f64).sqrt().sqrt() as f32 as f64"), encoding="utf8")
star = stage / "data/star.rs"
star.write_text(star.read_text(encoding="utf8").replace(
    "(real.powf(0.33) * 1000.0).round_ties_even() / 1000.0", "real"), encoding="utf8")
# Compatibility corrections measured against the loaded 64-star test save.
def patch(path, substitutions):
    source = path.read_text(encoding="utf8")
    for old, new in substitutions.items():
        if old not in source:
            raise ValueError("Unexpected upstream source")
        source = source.replace(old, new)
    path.write_text(source, encoding="utf8")


patch(planet, {
    "if self.star.star_type == StarType::NeutronStar {":
        "if matches!(self.star.star_type, StarType::NeutronStar | StarType::BlackHole) {",
})
patch(star, {
    "SpectrType::M => -3_f32": "SpectrType::M => -2.4_f32",
    "StarType::WhiteDwarf => 0.04 * self.age_num1": "StarType::WhiteDwarf => 0.04 * self.age_num2",
    "(mass_exponent as f64 + (mass_factor - 0.5) * 0.2 + 1.0) as f32":
        "mass_exponent + ((mass_factor - 0.5) * 0.2) as f32 + 1.0",
    "(1.0 + mass_random2 * 5.0) as f32": "1.0 + mass_random2 as f32 * 5.0",
    "(7.0 + mass_random1 * 11.0) as f32": "7.0 + mass_random1 as f32 * 11.0",
    "(18.0 + mass_random1 * mass_random2 * 30.0) as f32": "18.0 + (mass_random1 * mass_random2) as f32 * 30.0",
    "self.get_unmodified_mass() * 2.5 * self.age_num2": "self.get_unmodified_mass() * (2.5 * self.age_num2)",
    "self.get_unmodified_mass() * 0.2 * self.age_num1": "self.get_unmodified_mass() * (0.2 * self.age_num1)",
})
target = "wasm32-unknown-unknown"
subprocess.run(["cargo", "build", "--locked", "--release", "--target", target], cwd=root, check=True)
shutil.copyfile(root / "target" / target / "release/orbital_catalog.wasm",
                root.parent / "src/simulation/catalog.wasm")
shutil.copyfile(repo / "LICENSE.txt", root / "Apache-2.0.txt")
