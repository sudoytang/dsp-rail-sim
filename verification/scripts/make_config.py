#!/usr/bin/env python3
"""params.json -> simulator SimulationConfig (v3), applying all calibrated transforms:
   - proper-rotation frame mapping M (sim = M . game, validated)
   - time-reversal transform: inc->180-inc, node+180, phase->180-phase, tilt->180-tilt
   - launcher lat/lon solved analytically in the transformed frame
   - retrogradeRotation for the host body (calibrated: this moon spins negative)
usage: python3 make_config.py data/params.json data/config.json [timeline.csv | bodyIdRetrograde]
  - with a timeline.csv (harness >= 0.1.7), the spin direction is detected automatically from the uRot series
  - with an integer body id, that body is marked retrograde
"""
import json, math, sys

params = json.load(open(sys.argv[1]))
out_path = sys.argv[2]
arg3 = sys.argv[3] if len(sys.argv) > 3 else None
timeline_path = arg3 if (arg3 and arg3.endswith(".csv")) else None
retro_id = arg3 if (arg3 and not arg3.endswith(".csv")) else None
D = math.pi/180
METERS_PER_AU = 40000.0

def cross(a,b): return (a[1]*b[2]-a[2]*b[1], a[2]*b[0]-a[0]*b[2], a[0]*b[1]-a[1]*b[0])
def dot(a,b): return sum(x*y for x,y in zip(a,b))
def norm(a):
    l=math.sqrt(dot(a,a)); return tuple(x/l for x in a)
def add(a,b): return tuple(x+y for x,y in zip(a,b))
def sub(a,b): return tuple(x-y for x,y in zip(a,b))
def scale(a,s): return tuple(x*s for x in a)
def qrot(q,v):
    x,y,z,w=q; ux,uy,uz=v
    tx=2*(y*uz-z*uy); ty=2*(z*ux-x*uz); tz=2*(x*uy-y*ux)
    return (ux+w*tx+y*tz-z*ty, uy+w*ty+z*tx-x*tz, uz+w*tz+x*ty-y*tx)
def basis(inc,node):
    I,N=inc*D,node*D
    P=(math.cos(N),math.sin(N),0.0); Q=(-math.sin(N)*math.cos(I),math.cos(N)*math.cos(I),math.sin(I))
    return norm(P),norm(Q),norm(cross(P,Q))

def detect_retrograde(timeline_path):
    """Measure the host body's spin direction from uRot samples ~100 s apart."""
    import csv as csvmod
    q0 = None
    t0 = None
    q1 = None
    for row in csvmod.DictReader(open(timeline_path)):
        try:
            q = (float(row['urx']), float(row['ury']), float(row['urz']), float(row['urw']))
        except (KeyError, ValueError):
            return None
        if abs(q[0]) + abs(q[1]) + abs(q[2]) + abs(q[3]) == 0:
            continue
        t = int(row['tick'])
        if q0 is None:
            q0, t0 = q, t
            continue
        if t - t0 >= 6000:  # >= 100 s of game time
            q1 = q
            break
    if q0 is None or q1 is None:
        return None
    v = (1.0, 0.0, 0.0)  # must be perpendicular to the spin axis
    u0 = qrot(q0, v)
    u1 = qrot(q1, v)
    qs = (params['planetURotX'], params['planetURotY'], params['planetURotZ'], params['planetURotW'])
    axis = norm(qrot(qs, (0.0, 1.0, 0.0)))
    def proj(u): return norm(sub(u, scale(axis, dot(u, axis))))
    a = proj(u0)
    b = proj(u1)
    return dot(cross(a, b), axis) < 0

bodies = params['systemBodies']
planet = params['planet']
by_id = {b['id']: b for b in bodies}

def det3(M):
    return (M[0][0]*(M[1][1]*M[2][2]-M[1][2]*M[2][1])
            - M[0][1]*(M[1][0]*M[2][2]-M[1][2]*M[2][0])
            + M[0][2]*(M[1][0]*M[2][1]-M[1][1]*M[2][0]))

CANDIDATES = [
    [[0,0,-1],[1,0,0],[0,1,0]],
    [[0,0,1],[-1,0,0],[0,-1,0]],
    [[0,0,1],[1,0,0],[0,-1,0]],
    [[0,0,-1],[-1,0,0],[0,1,0]],
]
def proper(M):
    return [[-x for x in row] for row in M] if det3(M) < 0 else M
def mat_map(M, v):   # sim -> game (validation direction)
    return tuple(sum(M[r][c]*v[r] for r in range(3)) for c in range(3))
def mat_inv(M, v):   # game -> sim
    return tuple(sum(M[r][c]*v[c] for c in range(3)) for r in range(3))

UP = (0.0,1.0,0.0)
best = None
for M0 in CANDIDATES:
    M = proper(M0)
    score = 0.0
    for b in bodies:
        gn = qrot((b['orbitRotX'],b['orbitRotY'],b['orbitRotZ'],b['orbitRotW']), UP)
        ga = qrot((b['spinRotX'],b['spinRotY'],b['spinRotZ'],b['spinRotW']), UP)
        P,Q,n = basis(b['orbitInclinationDeg'], b['orbitLongitudeDeg'])
        t = b['obliquityDeg']*D
        ax = norm(tuple(math.cos(t)*n[i]+math.sin(t)*Q[i] for i in range(3)))
        score += dot(mat_map(M,n), gn) + dot(mat_map(M,ax), ga)
    if best is None or score > best[0]:
        best = (score, M)
M = best[1]

def solve(b):
    n_game = qrot((b['orbitRotX'],b['orbitRotY'],b['orbitRotZ'],b['orbitRotW']), UP)
    a_game = qrot((b['spinRotX'],b['spinRotY'],b['spinRotZ'],b['spinRotW']), UP)
    n_sim = mat_inv(M, n_game)
    a_sim = mat_inv(M, a_game)
    inc = math.acos(max(-1,min(1,n_sim[2])))/D
    node = math.atan2(n_sim[0], -n_sim[1])/D
    P,Q,n = basis(inc,node)
    c = dot(a_sim, n)
    v = sub(a_sim, scale(n, c))
    q_comp = dot(v, Q)
    p_comp = dot(v, P)
    ob = math.atan2(math.sqrt(q_comp*q_comp + p_comp*p_comp), c)/D
    azim = math.atan2(p_comp, q_comp)/D
    # position phase at t=0
    if b['orbitAround'] == 0:
        r = norm((b['uPos']['x'],b['uPos']['y'],b['uPos']['z']))
    else:
        parent = next(x for x in bodies if x['number']==b['orbitAround'] and x['orbitAround']==0)
        r = norm(sub((b['uPos']['x'],b['uPos']['y'],b['uPos']['z']),
                     (parent['uPos']['x'],parent['uPos']['y'],parent['uPos']['z'])))
    r_sim = mat_inv(M, r)
    phase0 = math.atan2(dot(r_sim,Q), dot(r_sim,P))/D
    # time-reversal transform
    return dict(inc=180-inc, node=node+180, phase0=180-phase0, ob=180-ob, azim=-azim)

solved = {b['id']: solve(b) for b in bodies}

def body_kind(b):
    return 'giant' if b['realRadius'] >= 400 else 'rocky'
def parent_of(b):
    if b['orbitAround'] == 0: return None
    p = next(x for x in bodies if x['number']==b['orbitAround'] and x['orbitAround']==0)
    return f"body-{p['id']}"

cfg_bodies = []
for b in bodies:
    s = solved[b['id']]
    entry = dict(
        id=f"body-{b['id']}", kind=body_kind(b), name=b['name'], parentId=parent_of(b),
        orbit=dict(radiusM=b['orbitRadiusAU']*METERS_PER_AU, inclinationDeg=s['inc'],
                   ascendingNodeDeg=s['node'], periodSeconds=b['orbitalPeriodSec'],
                   initialPhaseDeg=s['phase0']),
        axialTiltDeg=s['ob'], tiltAzimuthDeg=s['azim'], rotationPeriodSeconds=b['rotationPeriodSec'])
    retro = None
    if timeline_path is not None:
        detected = detect_retrograde(timeline_path) if 'detected' not in globals() else globals()['detected']
        if 'detected' not in globals():
            globals()['detected'] = detected
            print(f"auto spin direction: {'retrograde' if detected else 'prograde'}")
        retro = bool(detected) and (b['id'] == planet['id'])
    elif retro_id is not None:
        retro = (b['id'] == int(retro_id))
    if retro:
        entry['retrogradeRotation'] = True
    cfg_bodies.append(entry)

# clouds: game plane unchanged in representation (static ring)
clouds = []
for o in params['orbits']:
    n = norm((o['upGame']['x'],o['upGame']['y'],o['upGame']['z']))
    n_sim = mat_inv(M, n)
    inc = math.acos(max(-1,min(1,n_sim[2])))/D
    node = math.atan2(n_sim[0], -n_sim[1])/D
    clouds.append(dict(id=f"cloud-{o['slot']}", slot=o['slot'], name=f"Swarm {o['slot']}",
                       radiusM=o['radius'], inclinationDeg=inc, ascendingNodeDeg=node, color="#60a5fa"))

# launchers: analytic lat/lon in the transformed body frame
host = solved[planet['id']]
P,Q,n = basis(host['inc'], host['node'])
tilt = host['ob']*D
azim = host['azim']*D
tiltDir = tuple(math.cos(azim)*Q[i]+math.sin(azim)*P[i] for i in range(3))
axis = norm(tuple(math.cos(tilt)*n[i]+math.sin(tilt)*tiltDir[i] for i in range(3)))
# equator frame must be orthonormal for any tilt azimuth (matches simulator bodyState)
eqx = norm(sub(P, scale(axis, dot(P, axis))))
eqy = cross(axis, eqx)
q0 = (params['planetURotX'],params['planetURotY'],params['planetURotZ'],params['planetURotW'])
launchers = []
for e in params['ejectors']:
    u0_g = norm(qrot(q0, norm((e['localPos']['x'],e['localPos']['y'],e['localPos']['z']))))
    u_sim = mat_inv(M, u0_g)
    lat = math.asin(max(-1,min(1,dot(u_sim,axis))))/D
    lon = math.atan2(dot(u_sim,eqy), dot(u_sim,eqx))/D
    launchers.append(dict(id=f"launcher-{e['ejectorId']}", name=f"Ejector {e['ejectorId']}",
                          bodyId=f"body-{planet['id']}", latitudeDeg=lat, longitudeDeg=lon,
                          targetOrbitSlot=e['targetOrbitSlot'], autoOrbit=e['autoOrbit']))

config = dict(version=3, star=dict(id="star", kind="star", name=params['starName'], radiusScale=params['starRadius']),
              bodies=cfg_bodies, clouds=clouds, launchers=launchers)
json.dump(config, open(out_path,'w'), indent=2)
print(f"wrote {out_path}; mapping M={M}; retro={retro_id if retro_id else 'auto'}")
for l in launchers:
    print(f"  {l['id']}: lat={l['latitudeDeg']:.3f} lon={l['longitudeDeg']:.3f}")
