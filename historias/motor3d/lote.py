# Uso: python3 lote.py guion.txt idx1,idx2,...  -> JSON de requests para generate_audio_batch
import sys, json, hacer
m, p, e = hacer.leer(sys.argv[1])
ids = [int(x) for x in sys.argv[2].split(",")]
print(json.dumps([{"index": i, "params": {"model": "text2speech_v2", "variant": "elevenlabs", "voice_type": "preset", "voice_id": "d8ba9f14-8a24-44db-932b-99e16c45bd32", "prompt": e[i]["texto"]}} for i in ids], ensure_ascii=False))
