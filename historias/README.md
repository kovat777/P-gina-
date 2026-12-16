# Historias 3D animadas (hechas con código)

Videos verticales (1080×1920, 30 fps) de más de 5 minutos. Personajes 3D de bloques
**actúan lo que cuenta el narrador**: caminan, se abrazan, lloran, se asustan, señalan;
hay barcos que se hunden, rayos, petróleo, multitudes y una cámara que siempre se mueve.
Los subtítulos aparecen palabra por palabra y la boca de cada personaje se mueve con la voz.

## Videos (`videos3d/`)

| # | Video | Voz |
|---|-------|-----|
| 01 | TDAH: lo que pasa dentro de una mente que no se detiene | Cillian (Higgsfield / ElevenLabs) |
| 02 | Maracaibo: el lago, el petróleo y el relámpago eterno | Cillian |
| 03 | Israel y Palestina: la historia completa explicada fácil | Cillian |
| 04 | La historia de la computación: del ábaco a la IA | Cillian |
| 05 | El Taj Mahal: la historia de amor más grande jamás construida | Cillian |
| 06 | Titanic: la noche que el mundo cambió | Kokoro (voz libre, local) |
| 07 | Inteligencia artificial: cómo funciona y qué viene | Kokoro |
| 08 | Chernóbil: la noche que un reactor explotó | Kokoro |

Los videos 06–08 usan la voz local Kokoro porque se terminaron los créditos de Higgsfield.
Para pasarlos a Cillian: generar un mp3 por escena (`audio/<nombre>/escNN.mp3`) y volver a renderizar.

## Cómo hacer un video nuevo

1. Escribir un guion en `guiones3d/` (ver los existentes como ejemplo):

```
titulo: ...
corto: TEXTO DE MARCA
musica: calma | misterio | epico | tension | aventura | espacio
acento: #ffd23f
personaje L: piel=#f1c27d | ropa=#3fa9f5 | estilo=corto | pelo=#6b3e1f

== set=aula | cam=medio | card=Conoce a Leo · 8 años | pizarra=2 + 2 = ?
> L escribe 0.9,0.6          (acción y posición x,z)
> L inquieto @45%            (cambia de acción al 45% de la escena)
> A camina -3,0 > 1.5,0      (camina de un punto a otro)
+ paloma -3,3.4,-3.6 vuela   (objeto x,y,z con animación)
Texto que narra la voz en esta escena.
```

2. Voz: si existe `audio/<nombre>/escNN.mp3` se usa (Cillian); si no, se genera con Kokoro.
   `python3 motor3d/lote.py guion.txt 0,1,2` imprime las peticiones para Higgsfield.
3. Renderizar:

```
cd motor3d && npm install
export TMP_RENDER=/tmp/render
python3 hacer.py ../guiones3d/mi-video.txt --workers 4
```

Vista rápida sin renderizar todo: `SOLOJSON=1 python3 hacer.py ...` y luego
`node fotos.js /tmp/render/mi-video.json salida 5 30 60` (fotogramas en PNG).

Voz Kokoro: descargar `kokoro-v1.0.onnx` y `voices-v1.0.bin` de
github.com/thewh1teagle/kokoro-onnx (releases, model-files-v1.0) a `voz/kokoro/` y `pip install kokoro-onnx`.

### Vocabulario

- **Escenarios (`set=`)**: estudio, parque, ciudad, ciudad_noche, oceano, oceano_noche, desierto, arena, espacio, luna, habitacion, aula, oficina, laboratorio, bunker, castillo, palacio, museo, calle_antigua, lago, nieve, selva, montanas, volcan, cerebro, ruinas.
- **Cámaras (`cam=`)**: cara:ID, cerca:ID, medio, general, aereo, lateral, orbita, seguir:ID, contrapicado, zoom, cielo.
- **Acciones**: habla, camina, corre, saluda, señala, señala_arriba, salta, celebra, triste, llora, sorprendido, asustado, enojado, piensa, abraza, enamorado, sienta, escribe, cae, duerme, baila, inquieto, distraido, aplaude, empuja, carga, reza, mira.
- **Objetos**: barco, velero, iceberg, lancha, cohete, auto, tren, avion, casa, casa_colonial, edificio, templo, cupula, taj_mahal, piramide, puente, muro, escombros, torre_petrolera, bomba_petroleo, mesa, silla, cama, laptop, telefono, computadora_antigua, chip, robot, trono, libro, cartel/pantalla/pizarra (texto=), bandera (colores=a/b), corazon, reloj, cerebro, nube, sol, luna, montana, volcan, arbol, palmera, olivo, paloma, globo, caja_regalo, estrella, microfono, cuadro, bloque.
- **Animaciones de objetos**: aparece, crece, flota, gira, late, navega, hunde, choca, despega, cae, vuela, bombea, reloj, tiembla, explota.
- **Efectos (`fx=`)**: corazones, confeti, lluvia, nieve, chispas, humo, polvo, burbujas, estrellas, ceniza, ideas, notas, dinero; además `rayos=1`, `flash=50%`, `sacudida=50%`, `multitud=20`.
- **Gráficos**: `card=Título · resaltado`, `num=13.000 km²` (contador animado), `panel=Texto`, `sub=subtítulo`.
