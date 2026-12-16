#!/bin/bash
# Uso: bajar.sh carpeta "NN url" ...
D=$1; shift; mkdir -p "$D"
for p in "$@"; do set -- $p; curl -sS --retry 3 -o "$D/esc$1.mp3" "$2"; done
ls "$D" | wc -l
