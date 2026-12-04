# Arquitectura de trabajo de kimedio (v1, 5-dic-2026)

Estado: propuesta de mother, pendiente del OK de April. Solo describe lo ya decidido o lo montado; lo marcado [POR DEFINIR] lo decide April.

## 1. Piezas y quién toca qué

| Pieza | Dónde vive | Quién la toca | Cómo llega a producción |
|---|---|---|---|
| Web (kimedio.es) | repo `kmymedio-tech/kimedio-web` | mother (diseño y código), Cursor (subidas hasta migrar) | rama `produccion` → Hostinger (despliegue desde Git) |
| Ale (guía IA) | repo `kimedio-guia-ale` → Railway (`guia.kimedio.es`) | mother / Cursor | despliegue de Railway, con frase de April |
| Datos (scraping, histogramas) | PC de April + Postgres | Cursor (hasta migrar) | nivel 3, con frase |
| Diario, decisiones, documentos | Proyecto «km y medio» de Claude + `documentation/` del PC | **solo mother escribe el diario** | — |

## 2. Ramas (web)
- `produccion`: es EXACTAMENTE lo que está en kimedio.es. Solo se actualiza con la frase de April y hora. Es el punto de vuelta atrás (el commit anterior).
- `main`: trabajo aprobado, listo para pasar a `produccion`.
- `diseno-*` / `arquitectura-*` / `tarea-*`: trabajo en curso; nunca se despliega.
- Hostinger se conecta solo a `produccion` y con el despliegue automático DESACTIVADO (cada subida es un clic de April tras su frase).

## 3. Niveles de permiso (ya vigentes)
1. Solo lectura. 2. Local (ramas de trabajo, el PC). 3. Producción (kimedio.es, Railway, Postgres real): frase literal de April con hora, una sola vez, vale 2 h.
Nunca se piden ni se escriben claves en el chat.

## 4. Comprobaciones automáticas (GitHub Actions, gratis en el plan actual)
`scripts/check_paquete.py`, que se ejecuta en cada cambio hacia `produccion`/`main` y en las ramas `diseno-*`. Falla (rojo) si:
- falta un archivo de la web o `home_data.json` está roto o vacío;
- `index.html` lleva `noindex` o `robots.txt` bloquea todo;
- hay `.env`, `.bak`, `.zip`, claves privadas o patrones de claves en el repo;
- `index.html` enlaza archivos que no existen.
Avisa (amarillo) si aparece «hay mesa» o porcentajes de ocupación en texto visible.
Alcance: comprueba el PAQUETE, no el aspecto. El aspecto lo compara April con capturas a 390 px («igual»).
Pendiente: pruebas visuales automáticas (Playwright: capturas de home/ficha/mapa a 390 y 360 px) y pruebas de Ale (ver sección 6).

## 5. Tablero
GitHub Issues con hitos (1 Web y Ale en vivo · 2 Ale en serio · 3 Migración · 4 Crecimiento · 5 App) y etiquetas (diseño, ale, infra, legal, datos, bloqueado-april, p0). April solo mira el tablero y responde a las que llevan «bloqueado-april».
GitHub Projects (vista de tablero) se activa en dos clics desde la web de GitHub: Projects → New project → «Board» → añadir los Issues. No se puede crear desde las sesiones de Claude (GraphQL bloqueado).

## 6. Ale: revisión de conversaciones (hito 2)
[POR DEFINIR por April: cifra de volumen y presupuesto mensual de IA.] Propuesta:
- guardar transcripciones (sin datos personales) en Postgres y revisar semanalmente: preguntas sin respuesta, respuestas que citan un local fuera de CANDIDATOS, quejas;
- un conjunto fijo de 30–50 preguntas de prueba que se repite tras cada cambio de prompt (ya hay base en `voz_ia_kimedio_ejemplos` y `prompt_ia_kimedio_v3`);
- alertas de gasto (tope 1 USD/día ya puesto; falta la tabla `ale_gasto_diario`).

## 7. Herramientas evaluadas

### Skill de auditoría de seguridad de Cloudflare (`cloudflare/security-audit-skill`, MIT)
- Qué es: skill para agentes de código que audita el CÓDIGO FUENTE por fases (reconocimiento, búsqueda por sub-agentes, validación adversaria de cada hallazgo, informe JSON). Cubre web/auth, cliente, APIs, nube/despliegue, cadena de suministro y integraciones de IA/LLM.
- Encaja con: el repo de Ale (FastAPI, claves, CORS, tope de gasto, prompt injection) y la web (cliente, dependencias, despliegue).
- Cautelas: es pesada (varios agentes en paralelo = muchos tokens); una sola pasada encuentra solo parte de los fallos; ejecutar código del proyecto exige un entorno aislado sin red, y sin él se queda en «por validar»; no menciona Python/FastAPI de forma específica.
- Veredicto: **SÍ, pero puntual**, no en cada cambio: una pasada sobre `kimedio-guia-ale` antes de conectar el modelo real (hito 2) y otra sobre la web antes de publicitar. Instalar es descargar código de GitHub (`npx skills add …`): lo hace April en su PC, o me da permiso explícito; no se instala sola. Coste en tokens: medir con una pasada pequeña primero.

### Paperclip (`paperclipai/paperclip`, MIT)
- Qué es: «empresa de agentes»: servidor Node 24 + base de datos (Postgres), panel con organigrama de agentes, tareas con objetivos, presupuestos por agente con tope, rutinas programadas, aprobaciones. Soporta Claude Code, Codex, Cursor, Gemini, etc. Parte de sus funciones aún son experimentales (chat de agente, conectores).
- Veredicto: **NO ahora.** Añade un servidor y una capa más que mantener, con riesgo de gasto, justo cuando el objetivo es salir el domingo con poco coste. Hoy tenemos lo equivalente más ligero: Issues + hitos (tablero), GitHub Actions (rutinas y comprobaciones), niveles de permiso y mother como coordinadora.
- Cuándo reconsiderarlo (criterios): ≥3 agentes con trabajo recurrente (p. ej. agente de GEO/SEO, agente del modelo matemático, agente de diseño) Y necesidad de topes de gasto por agente. Entonces se prueba en una carpeta aparte con tope bajo.
- Aprovechable ya, sin instalarlo: la idea de ticket único por trabajo, tope de presupuesto por tarea y aprobación humana antes de cerrar.

### Lo que dijo el vídeo («audita tu proyecto y el arnés»)
La idea útil: auditar también el «arnés» (las reglas, permisos, hooks y documentos con los que trabaja Claude), no solo el código. Aplicable: revisar trimestralmente `AGENTS.md`, `MANUAL`, niveles de permiso y comprobaciones automáticas.

## 8. Migración Cursor → Claude Code (hito 3)
No antes del domingo. Orden: (1) Claude Code en el PC conectado a GitHub y Hostinger; (2) el repo de la web como carpeta de trabajo; (3) Cursor baja a plan mínimo solo cuando una subida real haya salido bien con el flujo nuevo. Los archivos `ENTRADA_CURSOR.md`/`COLA_AUTO.txt` se jubilan cuando Claude Code ejecute directamente en el PC.

## 9. Presupuesto (a revisar cada lunes)
Hoy ~80 €/mes entre Cursor y Claude. Reglas: no subir de plan hasta ver el consumo real; no bajar Cursor hasta la primera subida limpia; tope de IA de Ale 1 USD/día hasta que April fije el mensual.
