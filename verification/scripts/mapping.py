#!/usr/bin/env python3
"""Solve the sim<->game coordinate mapping from params.json calibration data.

For each candidate orthogonal axis-mapping M (48 signed permutations), check whether
game-frame vectors (from exported quaternions) equal M * sim-frame vectors (from the
simulator's orbitalBasis formulas applied to the game's exported orbital elements).
The best M must fit ALL bodies with |dot| ~ 1 on both orbit normal and spin axis.
"""
import json, math, sys, itertools

params = json.load(open(sys.argv[1] if len(sys.argv) > 1 else 'data/params-smoke3.json'))
D = math.pi / 180.0

def qrot(q, v):
    x, y, z, w = q
    ux, uy, uz = v
    # v' = q * v * q^-1 (standard Hamilton formula, matches Unity component layout)
    tx = 2 * (y * uz - z * uy)
    ty = 2 * (z * ux - x * uz)
    tz = 2 * (x * uy - y * ux)
    return (
        ux + w * tx + y * tz - z * ty,
        uy + w * ty + z * tx - x * tz,
        uz + w * tz + x * ty - y * tx,
    )

def cross(a, b):
    return (a[1]*b[2]-a[2]*b[1], a[2]*b[0]-a[0]*b[2], a[0]*b[1]-a[1]*b[0])

def dot(a, b): return sum(x*y for x, y in zip(a, b))
def norm(a):
    l = math.sqrt(dot(a, a)); return tuple(x/l for x in a)

def sim_basis_normal(inc_deg, node_deg):
    """Simulator orbitalBasis: P=(cosN,sinN,0), Q=(-sinN*cosI, cosN*cosI, sinI), n=P x Q."""
    I, N = inc_deg*D, node_deg*D
    P = (math.cos(N), math.sin(N), 0.0)
    Q = (-math.sin(N)*math.cos(I), math.cos(N)*math.cos(I), math.sin(I))
    n = cross(P, Q)
    return norm(n), norm(P), norm(Q)

def sim_axis(inc_deg, node_deg, ob_deg):
    n, P, Q = sim_basis_normal(inc_deg, node_deg)
    t = ob_deg * D
    return norm(tuple(math.cos(t)*n[i] + math.sin(t)*Q[i] for i in range(3)))

UP = (0.0, 1.0, 0.0)
bodies = params['systemBodies']

# 48 signed permutation matrices
def matrices():
    mats = []
    for perm in itertools.permutations(range(3)):
        for signs in itertools.product([1, -1], repeat=3):
            M = [[0]*3 for _ in range(3)]
            for col, row in enumerate(perm):
                M[row][col] = signs[col]
            mats.append(M)
    return mats

def matT(M, v):  # M transpose * v
    return tuple(sum(M[r][c]*v[c] for c in range(3)) for r in range(3))
def mat(M, v):
    return tuple(sum(M[r][c]*v[r] for r in range(3)) for c in range(3))

results = []
for M in matrices():
    score = 0.0
    for b in bodies:
        gn = qrot((b['orbitRotX'], b['orbitRotY'], b['orbitRotZ'], b['orbitRotW']), UP)
        ga = qrot((b['spinRotX'], b['spinRotY'], b['spinRotZ'], b['spinRotW']), UP)
        sn, P, Q = sim_basis_normal(b['orbitInclinationDeg'], b['orbitLongitudeDeg'])
        sa = sim_axis(b['orbitInclinationDeg'], b['orbitLongitudeDeg'], b['obliquityDeg'])
        score += abs(dot(mat(M, sn), gn)) + abs(dot(mat(M, sa), ga))
    results.append((score, M))

results.sort(key=lambda r: -r[0])
best_score, best_M = results[0]
print(f"top candidates (max possible = {2*len(bodies)}):")
for s, M in results[:4]:
    det = round(sum(M[i][j]*(M[(i+1)%3][(j+1)%3]*M[(i+2)%3][(j+2)%3]-M[(i+1)%3][(j+2)%3]*M[(i+2)%3][(j+1)%3]) for i in range(1) for j in range(3)))
    # proper determinant
    det = M[0][0]*(M[1][1]*M[2][2]-M[1][2]*M[2][1]) - M[0][1]*(M[1][0]*M[2][2]-M[1][2]*M[2][0]) + M[0][2]*(M[1][0]*M[2][1]-M[1][1]*M[2][0])
    print(f"  score={s:.6f} det={det:+d} M={[''.join('+-'[0] if False else str(x) for x in row) for row in M]}")

M = best_M
print(f"\nbest M = {M}, score {best_score:.6f} / {2*len(bodies)}")
print("per-body residuals (|dot|, want ~1):")
for b in bodies:
    gn = qrot((b['orbitRotX'], b['orbitRotY'], b['orbitRotZ'], b['orbitRotW']), UP)
    ga = qrot((b['spinRotX'], b['spinRotY'], b['spinRotZ'], b['spinRotW']), UP)
    sn, P, Q = sim_basis_normal(b['orbitInclinationDeg'], b['orbitLongitudeDeg'])
    sa = sim_axis(b['orbitInclinationDeg'], b['orbitLongitudeDeg'], b['obliquityDeg'])
    d1 = dot(mat(M, sn), gn); d2 = dot(mat(M, sa), ga)
    print(f"  {b['name']:12s} orbitNormal={d1:+.6f} spinAxis={d2:+.6f}")
