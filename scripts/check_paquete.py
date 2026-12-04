#!/usr/bin/env python3
"""Comprobaciones automaticas del paquete web de kimedio (se ejecuta en GitHub Actions
y se puede ejecutar a mano: python3 scripts/check_paquete.py [carpeta]).
Solo lee archivos; no toca nada. Sale con codigo 1 si algo falla."""
import json, os, re, subprocess, sys

raiz = sys.argv[1] if len(sys.argv) > 1 else "."
errores, avisos = [], []

def err(m): errores.append(m)
def aviso(m): avisos.append(m)
def leer(n):
    p = os.path.join(raiz, n)
    return open(p, encoding="utf-8", errors="replace").read() if os.path.isfile(p) else None

# 1) archivos obligatorios
for f in ["index.html", "robots.txt", "sitemap.xml", "home_data.json", "ale-config.js", "ale-home.js", "map-kimedio.js", "estado-hora.js", "geo-config.js"]:
    if not os.path.isfile(os.path.join(raiz, f)):
        err(f"falta {f}")

# 2) Google desbloqueado
idx = leer("index.html") or ""
if re.search(r'<meta[^>]+name=["\']robots["\'][^>]+noindex', idx, re.I):
    err("index.html lleva noindex (Google bloqueado)")
if not re.search(r'<meta[^>]+name=["\']robots["\'][^>]+index', idx, re.I):
    aviso("index.html no declara meta robots index,follow")
rb = leer("robots.txt") or ""
if re.search(r"^\s*Disallow:\s*/\s*$", rb, re.M):
    err("robots.txt bloquea todo (Disallow: /)")
if "sitemap" not in rb.lower():
    aviso("robots.txt no enlaza el sitemap")

# 3) sin secretos ni basura rastreada
try:
    ficheros = subprocess.check_output(["git", "-C", raiz, "ls-files"], text=True).splitlines()
except Exception:
    ficheros = [os.path.relpath(os.path.join(d, f), raiz) for d, _, fs in os.walk(raiz) for f in fs if ".git" not in d]
for f in ficheros:
    b = os.path.basename(f)
    if b.startswith(".env") or ".bak" in b or b.endswith((".zip", ".pem", ".key")):
        err(f"archivo que no debe subirse: {f}")
PAT = [r"sk-ant-[A-Za-z0-9_-]{20,}", r"sk-[A-Za-z0-9]{32,}", r"AIza[0-9A-Za-z_-]{35}", r"-----BEGIN [A-Z ]*PRIVATE KEY-----", r"ghp_[A-Za-z0-9]{30,}", r"railway-verify=[0-9a-f]{20,}"]
for f in ficheros:
    if f.endswith((".webp", ".png", ".jpg", ".jpeg", ".json")) and not f.endswith("ale-config.json"):
        continue
    t = leer(f)
    if not t: continue
    for p in PAT:
        if re.search(p, t):
            err(f"posible secreto en {f} (patron {p[:18]}...)")
# la clave de Google Maps del navegador es publica por diseno (geo-config.js); no se marca

# 4) datos
hd = leer("home_data.json")
if hd:
    try:
        d = json.loads(hd)
        if not isinstance(d, list) or len(d) < 1000:
            err(f"home_data.json con pocas filas ({len(d) if isinstance(d, list) else 'no es lista'})")
        elif not all("id" in x and "nombre" in x for x in d[:50]):
            err("home_data.json: filas sin id/nombre")
    except Exception as e:
        err(f"home_data.json no es JSON valido: {e}")

# 5) referencias locales de index.html que no existen
for m in set(re.findall(r'(?:src|href)=["\']([^"\':#?]+\.(?:js|css|json|webp|png|jpg|svg))', idx)):
    if not os.path.exists(os.path.join(raiz, m)):
        err(f"index.html enlaza {m} pero no existe")

# 6) palabras prohibidas en la web publica (decision del 2-dic)
vis = re.sub(r"<script[\s\S]*?</script>|<style[\s\S]*?</style>", "", idx)
for p, nom in [(r"\bhay mesa\b", "«hay mesa»"), (r"\d+\s?%\s*(?:de\s+)?(?:ocupaci|lleno)", "porcentaje de ocupacion")]:
    if re.search(p, vis, re.I):
        aviso(f"texto visible con {nom} (revisar con la regla «suele haber sitio»)")

for a in avisos: print("AVISO:", a)
for e in errores: print("ERROR:", e)
print(f"\nResultado: {len(errores)} errores, {len(avisos)} avisos")
sys.exit(1 if errores else 0)
