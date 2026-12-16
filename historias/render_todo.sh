#!/bin/bash
# Renderiza todos los guiones que aún no tienen video en historias/videos/
cd "$(dirname "$0")/motor"
for g in ../guiones/*.txt; do
  n=$(basename "$g" .txt)
  if [ ! -f "../videos/$n.mp4" ]; then
    python3 -W ignore render.py "$g" || echo "ERROR en $n"
  fi
done
