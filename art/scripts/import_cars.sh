#!/bin/zsh
# Rebuild every car in public/models/cars from the licensed sources in art/sources.
# usage: art/scripts/import_cars.sh [car ...]
set -e
root=${0:A:h:h:h}; blender=${BLENDER:-/Applications/Blender.app/Contents/MacOS/Blender}
src=${CAR_SOURCES:-$root/art/sources}; out=${CAR_OUT:-$root/public/models/cars}; mkdir -p $out
typeset -A id=(r34 f040d64e rx7 45cb02e6 evo ee88ad94 supra d316c7fe s15 303d09ec r32 8810e677
  charger 2f2d42ab mustang 4223fcc8 lykan 231de715 daytona 05b3cdd5 s2000 f1a1ee2e eclipse 2e1a3699)
for car in ${@:-${(k)id}}; do
  donor=(); [[ $car == (r34|s15|charger|lykan|eclipse) ]] && donor=($src/$id[evo].glb)
  $blender -b --python $root/art/scripts/import_cars.py -- $car $src/$id[$car].glb $out/$car.glb $donor 2>&1 | grep -E '^\[car\]|Error|Traceback|line [0-9]' &
done
wait
