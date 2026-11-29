#!/usr/bin/env python3
"""Compare game trajectory (timeline px/py/pz, gx/gy/gz) vs sim body centers over time."""
import json, math, sys, csv

params = json.load(open('data/params-smoke5.json'))
cfg = json.load(open('data/sim-config-smoke5.json'))
M = json.load(open('data/mapping.json'))['M']
D = math.pi/180
setupTick = params['setupTick']

def cross(a,b): return (a[1]*b[2]-a[2]*b[1], a[2]*b[0]-a[0]*b[2], a[0]*b[1]-a[1]*b[0])
def dot(a,b): return sum(x*y for x,y in zip(a,b))
def norm(a):
    l=math.sqrt(dot(a,a)); return tuple(x/l for x in a)
def add(a,b): return tuple(x+y for x,y in zip(a,b))
def sub(a,b): return tuple(x-y for x,y in zip(a,b))
def scale(a,s): return tuple(x*s for x in a)
def vlen(a): return math.sqrt(dot(a,a))

# sim -> game mapping: validation used mat(M,v) = M^T . v
def sim_to_game(v): return tuple(sum(M[r][c]*v[r] for r in range(3)) for c in range(3))

def basis(inc,node):
    I,N=inc*D,node*D
    P=(math.cos(N),math.sin(N),0.0); Q=(-math.sin(N)*math.cos(I),math.cos(N)*math.cos(I),math.sin(I))
    return norm(P),norm(Q),norm(cross(P,Q))

def sim_center(b, t):
    P,Q,n=basis(b['orbit']['inclinationDeg'], b['orbit']['ascendingNodeDeg'])
    ph=b['orbit']['initialPhaseDeg']*D + 2*math.pi*t/b['orbit']['periodSeconds']
    return scale(add(scale(P,math.cos(ph)), scale(Q,math.sin(ph))), b['orbit']['radiusM'])

bodies={b['id']:b for b in cfg['bodies']}
moon=bodies['body-102']; giant=bodies['body-101']

# sampled game rows (first per tick)
rows={}
with open('data/timeline-smoke5.csv') as f:
    for line in csv.DictReader(f):
        t=(int(line['tick'])-setupTick)/60
        if t>=0 and line['tick'] not in rows:
            rows[line['tick']]=line

print(" t_s   |giant err|  giant phase err   |moon err|   moon local phase err")
for tick, r in sorted(rows.items(), key=lambda kv: int(kv[0])):
    t=(int(tick)-setupTick)/60
    if abs(t-round(t/30)*30)>0.2: continue
    g_game=(float(r['gx']),float(r['gy']),float(r['gz']))
    p_game=(float(r['px']),float(r['py']),float(r['pz']))
    g_sim=sim_to_game(sim_center(giant,t))
    p_sim=sim_to_game(add(sim_center(giant,t), sim_center(moon,t)))
    # phase errors: angle between game and sim vectors, and signed in-plane advance
    g_err=vlen(sub(g_sim,g_game))
    p_err=vlen(sub(p_sim,p_game))
    # signed angle of giant around its orbit normal (game vs sim), to see direction
    Pg,Qg,ng=basis(giant['orbit']['inclinationDeg'],giant['orbit']['ascendingNodeDeg'])
    ng_game=tuple(sum(M[r][c]*ng[r] for r in range(3)) for c in range(3))
    def ang(v, P, Q): return math.atan2(dot(v,Q),dot(v,P))/D
    # convert game positions into sim frame: game->sim is M . game (buggy matT) = M.v
    def game_to_sim(v): return tuple(sum(M[r][c]*v[c] for c in range(3)) for r in range(3))
    gg=game_to_sim(g_game)
    ph_game=ang(gg,Pg,Qg); ph_sim=ang(sim_center(giant,t),Pg,Qg)
    dphase=(ph_game-ph_sim+180)%360-180
    # moon local phase
    moon_game_local=game_to_sim(sub(p_game,g_game))
    Pm,Qm,nm=basis(moon['orbit']['inclinationDeg'],moon['orbit']['ascendingNodeDeg'])
    phm_game=ang(moon_game_local,Pm,Qm); phm_sim=ang(sim_center(moon,t),Pm,Qm)
    dphm=(phm_game-phm_sim+180)%360-180
    print(f"{t:5.1f}  {g_err:10.1f}  {dphase:+7.2f} deg     {p_err:9.1f}  {dphm:+8.2f} deg")
