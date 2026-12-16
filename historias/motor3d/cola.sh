#!/bin/bash
# Renderiza en serie los guiones pasados como argumentos (espera a que no haya otro render activo)
export TMP_RENDER=/tmp/claude-0/s/214572977880/scratchpad/render
cd /home/user/P-gina-/historias/motor3d
while pgrep -f "hacer.py ../guiones3d/01-tdah" >/dev/null; do sleep 20; done
for g in "$@"; do
  echo "=== $g $(date +%T)"
  python3 -W ignore hacer.py "$g" --workers 4 2>&1 | grep -v "frame [0-9]*/" 
done
echo "=== FIN $(date +%T)"
