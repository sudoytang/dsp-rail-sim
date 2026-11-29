#!/usr/bin/env bash
# Decompile selected DSP game types with ilspycmd for behavior-model verification.
set -u
export DOTNET_ROOT="$HOME/.dotnet"
export PATH="$HOME/.dotnet:$HOME/.dotnet/tools:$PATH"
export DOTNET_SYSTEM_GLOBALIZATION_INVARIANT=1 DOTNET_ROLL_FORWARD=LatestMajor
ROOT="$(cd "$(dirname "$0")" && pwd)"
DLL="$ROOT/refs/managed/Assembly-CSharp.dll"
OUT="$ROOT/decompiled"
mkdir -p "$OUT"

TYPES=(
  EjectorComponent
  EjectorDesc
  DysonSwarm
  DysonSphere
  DysonSail
  GameMain
  GameData
  PlanetData
  StarData
  PlanetFactory
  EntityData
  GameHistoryData
  AstroData
  PlanetGen
)

for t in "${TYPES[@]}"; do
  if ilspycmd -t "$t" "$DLL" > "$OUT/$t.cs" 2>"$OUT/$t.err"; then
    echo "OK   $t ($(wc -l < "$OUT/$t.cs") lines)"
  else
    echo "FAIL $t: $(head -c 200 "$OUT/$t.err")"
  fi
done
