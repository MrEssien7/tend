#!/bin/bash
# Draws every plant again: ./draw.sh <empty folder>, then python3 pack.py <that folder> ../src/plants
# Needs Blender as a Python module (pip install bpy, in its own environment) and about 15 minutes on a laptop.
set -e
OUT=${1:?where should the renders go?}; mkdir -p "$OUT"; cd "$(dirname "$0")"
for p in pothos spider snake trad anthurium ficus aloe cactus leafy; do
  python make.py $p "$OUT/$p.png" --w 1080 --h 1350 --s 30 --light studio
  for m in dry moist; do
    k=cut${m}_$p; [ $p = anthurium ] && k=cut$m
    python make.py $k "$OUT/${p}_$m.png" --w 1440 --h 1800 --s 30 --light day --border .12,.88,.25,.83
  done
done
python make.py empty "$OUT/empty.png" --w 1080 --h 1350 --s 28 --light studio
python hand.py finger "$OUT/finger.png" --w 2880 --h 3600 --s 32 --border .2,.5,.3,.72
python hand.py stick "$OUT/stick.png" --w 2880 --h 3600 --s 24 --border .15,.5,.05,.80
python soil.py dry "$OUT/soil_dry.png"; python soil.py wet "$OUT/soil_wet.png"
