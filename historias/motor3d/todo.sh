#!/bin/bash
# Renderiza en serie todos los guiones pasados
export TMP_RENDER=/tmp/claude-0/s/214572977880/scratchpad/render
cd /home/user/P-gina-/historias/motor3d
for g in "$@"; do echo "=== $g $(date +%T)"; python3 -W ignore hacer.py "$g" --workers 4 2>&1 | grep -v "frame [0-9]*/"; done
echo "=== FIN $(date +%T)"
