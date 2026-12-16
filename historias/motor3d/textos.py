import sys, json, hacer
m, p, e = hacer.leer(sys.argv[1])
for i, s in enumerate(e):
    print(f"{i:02d} [{len(s['texto'])}] {s['texto']}")
print("TOTAL", sum(len(s['texto']) for s in e))
