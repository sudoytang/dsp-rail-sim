#!/usr/bin/env python3
"""Phase 2: direct element solve + chirality validation + sim config emission."""
import json, math, sys

params = json.load(open(sys.argv[1] if len(sys.argv) > 1 else 'data/params-smoke3.json'))
D = math.pi / 180.0
METERS_PER_AU = 40000.0

def qrot(q, v):
    x, y, z, w = q
    ux, uy, uz = v
    tx = 2 * (y * uz - z * uy); ty = 2 * (z * ux - x * uz); tz = 2 * (x * uy - y * ux)
    return (ux + w*tx + y*tz - z*ty, uy + w*ty + z*tx - x*tz, uz + w*tz + x*ty - y*tx)

def cross(a, b): return (a[1]*b[2]-a[2]*b[1], a[2]*b[0]-a[0]*b[2], a[0]*b[1]-a[1]*b[0])
def dot(a, b): return sum(x*y for x, y in zip(a, b))
def norm(a):
    l = math.sqrt(dot(a, a)); return tuple(x/l for x in a)
def vadd(a, b): return tuple(x+y for x, y in zip(a, b))
def vsub(a, b): return tuple(x-y for x, y in zip(a, b))
def vscale(a, s): return tuple(x*s for x in a)
def vlen(a): return math.sqrt(dot(a, a))

def matT(M, v): return tuple(sum(M[r][c]*v[c] for c in range(3)) for r in range(3))
def mat(M, v): return tuple(sum(M[r][c]*v[r] for r in range(3)) for c in range(3))

def sim_basis(inc_deg, node_deg):
    I, N = inc_deg*D, node_deg*D
    P = (math.cos(N), math.sin(N), 0.0)
    Q = (-math.sin(N)*math.cos(I), math.cos(N)*math.cos(I), math.sin(I))
    return norm(P), norm(Q), norm(cross(P, Q))

def normal_to_elements(n):
    inc = math.acos(max(-1, min(1, n[2]))) / D
    node = math.atan2(n[0], -n[1]) / D
    return inc, node

UP = (0.0, 1.0, 0.0)
bodies = params['systemBodies']
star = params
planet = params['planet']

# Candidate mappings from phase 1 (equivalence class representatives)
CANDIDATES = [
    [[0, 0, -1], [1, 0, 0], [0, 1, 0]],
    [[0, 0, 1], [-1, 0, 0], [0, -1, 0]],
    [[0, 0, 1], [1, 0, 0], [0, -1, 0]],
    [[0, 0, -1], [-1, 0, 0], [0, 1, 0]],
]

def solve_body(b, M):
    """Derive sim elements for one body directly from exported game quaternions/positions."""
    n_game = qrot((b['orbitRotX'], b['orbitRotY'], b['orbitRotZ'], b['orbitRotW']), UP)
    a_game = qrot((b['spinRotX'], b['spinRotY'], b['spinRotZ'], b['spinRotW']), UP)
    n_sim = matT(M, n_game)
    a_sim = matT(M, a_game)
    inc, node = normal_to_elements(n_sim)
    P, Q, _ = sim_basis(inc, node)
    c = max(-1, min(1, dot(a_sim, n_sim)))
    s = dot(vsub(a_sim, vscale(n_sim, c)), Q)
    obliquity = math.atan2(s, c) / D
    return dict(id=b['id'], name=b['name'], inc=inc, node=node, obliquity=obliquity,
                P=P, Q=Q, n=n_sim, axis=a_sim)

def cloud_elements(up_game, M):
    inc, node = normal_to_elements(matT(M, tuple(up_game)))
    return inc, node

def body_center_at0(b, solved, by_id):
    """Sim-frame direction of body position at t=0 (local for satellites)."""
    if b['orbitAround'] == 0:
        r = norm((b['uPos']['x'], b['uPos']['y'], b['uPos']['z']))
    else:
        parent_id = parent_id_of(b)
        parent = by_id[parent_id]
        local = vsub((b['uPos']['x'], b['uPos']['y'], b['uPos']['z']),
                     (parent['uPos']['x'], parent['uPos']['y'], parent['uPos']['z']))
        r = norm(local)
    return matT(M, r)

def parent_id_of(b):
    if 'number' in b or has_number:
        for x in bodies:
            if x.get('number') == b['orbitAround'] and x['orbitAround'] == 0:
                return x['id']
    # fallback: the only giant in the system
    giants = [x['id'] for x in bodies if x['realRadius'] >= 400 and x['orbitAround'] == 0]
    if len(giants) == 1:
        return giants[0]
    raise RuntimeError(f'cannot resolve parent of body {b["id"]}')

# number field fallback (params may not export 'number'; check)
has_number = 'number' in bodies[0]

def run(M):
    solved = {b['id']: solve_body(b, M) for b in bodies}
    by_id = {b['id']: b for b in bodies}
    # initial phases
    for b in bodies:
        s = solved[b['id']]
        r = body_center_at0(b, s, by_id)
        s['phase0'] = math.atan2(dot(r, s['Q']), dot(r, s['P'])) / D
    # ejector directions on the local planet
    q = (planet['orbitRotX']*0 + params['planetURotX'], params['planetURotY'], params['planetURotZ'], params['planetURotW'])
    ej_dirs = []
    for e in params['ejectors']:
        lp = (e['localPos']['x'], e['localPos']['y'], e['localPos']['z'])
        u_game = qrot(q, norm(lp))
        u_sim = matT(M, u_game)
        s = solved[planet['id']]
        lat = math.asin(max(-1, min(1, dot(u_sim, s['axis'])))) / D
        ex, ey = s['P'], cross(s['axis'], s['P'])
        lon = math.atan2(dot(u_sim, ey), dot(u_sim, ex)) / D
        ej_dirs.append(dict(e=e, u_sim=u_sim, lat=lat, lon=lon))
    # cloud elements
    clouds = []
    for o in params['orbits']:
        inc, node = cloud_elements((o['upGame']['x'], o['upGame']['y'], o['upGame']['z']), M)
        clouds.append(dict(slot=o['slot'], radius=o['radius'], inc=inc, node=node))
    # chirality test: sim insertion vs game insertion
    scores = []
    ps = solved[planet['id']]
    center0 = None  # planet center at t=0 in sim frame
    if planet['orbitAround'] == 0:
        r = norm((planet['uPos']['x'], planet['uPos']['y'], planet['uPos']['z']))
        center0 = vscale(r, planet['orbitRadiusAU'] * METERS_PER_AU)
    else:
        parent = by_id[parent_id_of(planet)]
        pr = body_center_at0(parent, solved, by_id)
        p_center = vscale(pr, parent['orbitRadiusAU'] * METERS_PER_AU)
        lr = body_center_at0(planet, solved, by_id)
        center0 = vadd(p_center, vscale(lr, planet['orbitRadiusAU'] * METERS_PER_AU))
    for ed in ej_dirs:
        pos = vadd(center0, vscale(ed['u_sim'], planet['realRadius']))
        for c in clouds:
            P, Qc, n = sim_basis(c['inc'], c['node'])
            proj = vsub(pos, vscale(n, dot(pos, n)))
            if vlen(proj) < 1e-9: continue
            d = norm(proj)
            A = vscale(d, c['radius'])
            ang = math.atan2(dot(A, Qc), dot(A, Pc := P)) - math.pi/2
            ins = vscale(vadd(vscale(P, math.cos(ang)), vscale(Qc, math.sin(ang))), c['radius'])
            ins_game = mat(M, ins)
            game_ins = next(i for i in ed['e']['insertions'] if i['slot'] == c['slot'])
            gi = (game_ins['x'], game_ins['y'], game_ins['z'])
            scores.append(dot(norm(ins_game), norm(gi)))
    return solved, ej_dirs, clouds, scores

best = None
for M0 in CANDIDATES:
    # ±M fit all static dot-product checks identically; the physically correct
    # frame map is a PROPER rotation (det=+1): it preserves the chirality of the
    # game's cross-product insertion formula and the time evolution of orbits/spin.
    M = M0
    det = (M[0][0]*(M[1][1]*M[2][2]-M[1][2]*M[2][1])
           - M[0][1]*(M[1][0]*M[2][2]-M[1][2]*M[2][0])
           + M[0][2]*(M[1][0]*M[2][1]-M[1][1]*M[2][0]))
    if det < 0:
        M = [[-x for x in row] for row in M]
    solved, ej_dirs, clouds, scores = run(M)
    avg = sum(scores)/len(scores) if scores else 0
    sdet = -det  # sign flipped with M
    print(f"M={M} det={sdet:+d} insertion raw-dot avg={avg:.6f} min={min(scores) if scores else 0:.6f}")
    if best is None or avg > best[0]:
        best = (avg, M, solved, ej_dirs, clouds)

avg, M, solved, ej_dirs, clouds = best
print(f"\nCHOSEN M={M} (insertion raw-dot {avg:.6f})")
for ed in ej_dirs:
    print(f"  ejector {ed['e']['ejectorId']}: lat={ed['lat']:.3f} lon={ed['lon']:.3f} target={ed['e']['targetOrbitSlot']} auto={ed['e']['autoOrbit']}")
for c in clouds:
    print(f"  cloud slot {c['slot']}: radius={c['radius']} inc={c['inc']:.3f} node={c['node']:.3f}")

# Emit sim config
by_id = {b['id']: b for b in bodies}
def parent_of(b):
    if b['orbitAround'] == 0: return None
    return f"body-{parent_id_of(b)}"
cfg_bodies = []
for b in bodies:
    s = solved[b['id']]
    kind = 'giant' if (b['realRadius'] >= 400) else 'rocky'
    cfg_bodies.append(dict(
        id=f"body-{b['id']}", kind=kind, name=b['name'], parentId=parent_of(b),
        orbit=dict(radiusM=b['orbitRadiusAU']*METERS_PER_AU, inclinationDeg=s['inc'], ascendingNodeDeg=s['node'],
                   periodSeconds=b['orbitalPeriodSec'], initialPhaseDeg=s['phase0']),
        axialTiltDeg=s['obliquity'], rotationPeriodSeconds=b['rotationPeriodSec']))
config = dict(
    version=3,
    star=dict(id="star", kind="star", name=params['starName'], radiusScale=params['starRadius']),
    bodies=cfg_bodies,
    clouds=[dict(id=f"cloud-{c['slot']}", slot=c['slot'], name=f"Swarm {c['slot']}", radiusM=c['radius'],
                 inclinationDeg=c['inc'], ascendingNodeDeg=c['node'], color="#60a5fa") for c in clouds],
    launchers=[dict(id=f"launcher-{ed['e']['ejectorId']}", name=f"Ejector {ed['e']['ejectorId']}",
                    bodyId=f"body-{planet['id']}", latitudeDeg=ed['lat'], longitudeDeg=ed['lon'],
                    targetOrbitSlot=ed['e']['targetOrbitSlot'], autoOrbit=ed['e']['autoOrbit']) for ed in ej_dirs],
)
json.dump(config, open('data/sim-config-smoke3.json', 'w'), indent=2)
json.dump({'M': M}, open('data/mapping.json', 'w'))
print("\nwrote data/sim-config-smoke3.json and data/mapping.json")
