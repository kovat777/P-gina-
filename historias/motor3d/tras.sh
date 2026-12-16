#!/bin/bash
# tras.sh PID guion...  -> espera a que termine PID y renderiza los guiones en serie
P=$1; shift
export TMP_RENDER=/tmp/claude-0/s/214572977880/scratchpad/render
cd /home/user/P-gina-/historias/motor3d
while kill -0 $P 2>/dev/null; do sleep 15; done
for g in "$@"; do echo "=== $g $(date +%T)"; python3 -W ignore hacer.py "$g" --workers 4 2>&1 | grep -v "frame [0-9]*/"; done
echo "=== FIN $(date +%T)"
