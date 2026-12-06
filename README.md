# El Semáforo Chapín

**Guatemala, 340 municipios y cero explicaciones.**

Una página web humorística inspirada en el antiguo semáforo epidemiológico de Guatemala: los 340 municipios cambian de verde, amarillo y rojo al ritmo de una cancioncita de luces navideñas, siguiendo la secuencia exacta del video original.

🔗 **Sitio:** https://pandameteo-gt.github.io/semaforo-chapin/

> Proyecto artístico y humorístico. No representa alertas oficiales ni información epidemiológica vigente.

| Color | Significado oficial™ |
|---|---|
| 🟢 Verde | Todo tranquilo |
| 🟡 Amarillo | Ahí vamos |
| 🔴 Rojo | Se puso intenso |

---

## Funciones

- Reproducir/pausar, reiniciar, barra de progreso que se puede arrastrar, volumen y silencio.
- Bucle continuo (se puede desactivar).
- **Modo fiesta**: colores aleatorios en cada golpe del ritmo original, con un pulso visual según los graves. No sustituye al modo original; se apaga con el mismo botón.
- Frases humorísticas que se activan y desactivan.
- Tooltip con municipio, departamento, código y color actual (en el teléfono se toca el municipio).
- Contador en vivo de municipios verdes, amarillos y rojos.
- Exportar PNG de 3840 px de ancho.
- Compartir (menú nativo del teléfono o copia del enlace, con el segundo actual).
- Pantalla completa. En iPhone, donde Safari no la permite, se activa el modo presentación.
- Modo presentación sin controles (`P` o el botón del monitor; `Esc` o «Salir» para volver).
- Modo claro y oscuro (se recuerda en el navegador).
- Diseño adaptable: computadora, tablet, Android e iOS, en vertical u horizontal.

### Atajos de teclado

`Espacio` reproducir/pausar · `R` reiniciar · `M` silenciar · `F` pantalla completa · `P` presentación · `←` `→` ±5 s · `Esc` salir de la presentación

### Parámetros de URL

| Parámetro | Efecto |
|---|---|
| `?t=40` | Empieza en el segundo 40 |
| `?fiesta=1` | Abre en modo fiesta |
| `?presentacion=1` | Abre en modo presentación |
| `?frases=0` | Sin frases |
| `?bucle=0` | Sin bucle |
| `?tema=claro` / `?tema=oscuro` | Fuerza el tema |

Ejemplo: `https://pandameteo-gt.github.io/semaforo-chapin/?presentacion=1&tema=oscuro`

---

## Estructura

```
semaforo-chapin/
├── index.html
├── README.md
├── assets/
│   ├── css/styles.css
│   ├── js/
│   │   ├── app.js          interfaz, controles, tooltip, PNG, compartir
│   │   ├── map.js          D3 + SVG: un <path> por municipio (id="m-<codigo_mun>")
│   │   ├── animation.js    cronología y reloj maestro (audio.currentTime)
│   │   ├── audio.js        <audio>, carga local y análisis para el modo fiesta
│   │   └── vendor/d3.min.js   D3 v7.9.0 incluido (sin depender de CDN)
│   └── audio/semaforo-chapin.mp3
├── data/
│   ├── municipios.geojson      340 municipios, geometría completa
│   ├── timeline.json           cronología extraída del video
│   └── timeline_report.json    informe de calidad de la extracción
├── scripts/extract_timeline.py
└── .github/workflows/deploy.yml
```

Todas las rutas son relativas: funciona en `/semaforo-chapin/` de GitHub Pages y en cualquier subcarpeta.

---

## Cartografía

- `data/municipios.geojson` es la versión **completa** del GeoJSON entregado (WGS84), con sus 132 559 vértices. Solo se redondearon las coordenadas a 6 decimales (~0.1 m) y se quitaron los espacios, lo que reduce el archivo de 6.0 a 3.1 MB (0.9 MB comprimido). No se simplificó ni se movió ningún límite.
- Proyección Mercator (`d3.geoMercator().fitExtent`), conforme: respeta las formas y proporciones locales.
- Cada municipio es un `<path class="m">` independiente con `id="m-<codigo_mun>"` y los atributos `data-municipio`, `data-departamento`, `data-cod-dep` y `data-codigo`.
- Es SVG vectorial con `vector-effect: non-scaling-stroke`: se ve nítido en 4K y a cualquier zoom.
- Los lagos (Izabal, Atitlán, Amatitlán…) aparecen como huecos porque así vienen en la cartografía.

## Cómo se extrajo la animación

`scripts/extract_timeline.py` (Python + OpenCV + FFmpeg):

1. **Registro geográfico.** Se proyecta el GeoJSON en Mercator y se ajustan escala y desplazamiento al mapa del video: primero con la silueta del país (IoU = **0.971**) y luego afinando con las líneas de límite oscuras del video.
2. **Cambios de color.** La diferencia entre fotogramas marca **720 estados** (719 cambios), uno cada ~0.267 s (8 fotogramas a 30 fps, con un ajuste de 4 + 7 fotogramas cada ~5 s, tal cual en el original).
3. **Clasificación.** El video mide solo 368 × 368 px y está muy comprimido: la luminancia conserva los bordes, pero el color se corre. Por eso el amarillo se reconoce por la luminancia (Y alta) y el rojo y el verde por el canal Cr. Cada municipio se clasifica por voto mayoritario de sus píxeles interiores.
4. **Consenso.** El video repite en ciclo **20 mapas distintos**. Se agrupan los estados casi idénticos y cada municipio de cada mapa se decide por mayoría entre todas sus repeticiones (36 por mapa). Así se elimina el ruido de compresión. Acuerdo medio entre repeticiones: **96.3 %**.
5. **Audio.** La pista del video y `semaforo-chapin.mp3` se alinean por correlación cruzada: son idénticas, con desfase de 0.00 s.

**Duración.** La música dura 172.05 s, pero el video dura 185.97 s: sus últimos ~14 s siguen cambiando colores en silencio. Para conservar esa duración, `animation.js` usa `audio.currentTime` como reloj maestro mientras suena la música, sigue con `performance.now()` durante esa cola silenciosa y luego reinicia ambos en bucle. Sin audio, la animación funciona igual con el reloj interno.

### Formato de `timeline.json`

```jsonc
{
  "ids":   ["1420", "1601", ...],   // codigo_mun, mismo orden que los caracteres de cada mapa
  "t":     [0.0, 0.233, 0.5, ...],  // segundo en que empieza cada estado (reloj del audio)
  "seq":   [0, 1, 2, ..., 19, 0, ...], // qué mapa toca en cada estado
  "mapas": ["vrav...", ...],        // 20 mapas; un carácter por municipio: v/a/r
  "duracion_video": 185.967, "duracion_audio": 172.055, "desfase_audio": 0
}
```

### Municipios con identificación menos precisa

En el video, muchos municipios del altiplano y la bocacosta ocupan apenas de 2 a 5 píxeles, así que su color se contamina con el de sus vecinos. Se marcan como dudosos los que tienen **menos de 6 píxeles**, una **confianza media menor que 0.6** o un **acuerdo entre repeticiones menor que 0.8**. Son 55 en total; ninguno baja de 0.86 de acuerdo, y los 285 restantes son confiables. Todos se animan con su mejor estimación. El detalle completo está en `data/timeline_report.json`.

| Código | Municipio | Departamento | Píxeles | Confianza | Acuerdo |
|---|---|---|---|---|---|
| 913 | Almolonga | Quetzaltenango | 3 | 0.91 | 0.87 |
| 1102 | San Sebastián | Retalhuleu | 4 | 0.86 | 0.87 |
| 1216 | Catarina | San Marcos | 4 | 0.84 | 0.88 |
| 909 | San Juan Ostuncalco | Quetzaltenango | 5 | 0.91 | 0.88 |
| 923 | La Esperanza | Quetzaltenango | 2 | 0.89 | 0.89 |
| 302 | Jocotenango | Sacatepéquez | 2 | 0.93 | 0.89 |
| 908 | San Miguel Sigüila | Quetzaltenango | 3 | 0.90 | 0.89 |
| 410 | Santa Cruz Balanyá | Chimaltenango | 4 | 0.78 | 0.89 |
| 714 | Santa Cruz La Laguna | Sololá | 2 | 0.99 | 0.89 |
| 117 | Petapa | Guatemala | 5 | 0.89 | 0.90 |
| 907 | Cajolá | Quetzaltenango | 5 | 0.85 | 0.90 |
| 1333 | Petatán | Huehuetenango | 3 | 0.82 | 0.91 |
| 711 | Santa Catarina Palopó | Sololá | 2 | 0.90 | 0.91 |
| 1010 | San Antonio Suchitepéquez | Suchitepéquez | 5 | 0.89 | 0.92 |
| 1017 | Santo Tomas La Unión | Suchitepéquez | 3 | 0.85 | 0.92 |
| 1006 | Santo Domingo Suchitepéquez | Suchitepéquez | 4 | 0.92 | 0.92 |
| 702 | San José Chacayá | Sololá | 5 | 0.88 | 0.92 |
| 902 | Salcajá | Quetzaltenango | 5 | 0.84 | 0.93 |
| 708 | Concepción | Sololá | 4 | 0.90 | 0.93 |
| 307 | San Bartolomé Milpas Altas | Sacatepéquez | 5 | 0.92 | 0.93 |
| 710 | Panajachel | Sololá | 3 | 0.91 | 0.93 |
| 910 | San Mateo | Quetzaltenango | 2 | 0.93 | 0.93 |
| 1602 | Santa Cruz Verapaz | Alta Verapaz | 4 | 0.95 | 0.93 |
| 1004 | San Bernardino | Suchitepéquez | 3 | 0.96 | 0.93 |
| 314 | Alotenango | Sacatepéquez | 4 | 0.92 | 0.93 |
| 1219 | San Pablo | San Marcos | 3 | 0.86 | 0.95 |
| 611 | Guazacapán | Santa Rosa | 4 | 0.95 | 0.95 |
| 1224 | San José Ojetenam | San Marcos | 5 | 0.90 | 0.95 |
| 1012 | San Gabriel | Suchitepéquez | 4 | 0.95 | 0.95 |
| 1223 | Ixchiguán | San Marcos | 3 | 0.96 | 0.96 |
| 310 | Magdalena Milpas Altas | Sacatepéquez | 4 | 0.98 | 0.96 |
| 2010 | San Jacinto | Chiquimula | 5 | 0.96 | 0.96 |
| 1104 | San Martín Zapotitlán | Retalhuleu | 5 | 0.96 | 0.96 |
| 716 | San Marcos La Laguna | Sololá | 5 | 0.91 | 0.96 |
| 2202 | El Progreso | Jutiapa | 4 | 0.97 | 0.96 |
| 104 | San José del Golfo | Guatemala | 3 | 0.97 | 0.96 |
| 1019 | Pueblo Nuevo | Suchitepéquez | 3 | 0.98 | 0.96 |
| 1319 | Colotenango | Huehuetenango | 4 | 0.99 | 0.96 |
| 315 | San Antonio Aguas Calientes | Sacatepéquez | 2 | 0.98 | 0.96 |
| 114 | Amatitlán | Guatemala | 4 | 0.98 | 0.97 |
| 109 | San Pedro Sacatepéquez | Guatemala | 5 | 0.98 | 0.97 |
| 111 | San Raymundo | Guatemala | 5 | 0.98 | 0.98 |
| 1018 | Zunilito | Suchitepéquez | 3 | 0.91 | 0.98 |
| 311 | Santa María de Jesús | Sacatepéquez | 3 | 0.92 | 0.98 |
| 715 | San Pablo La Laguna | Sololá | 4 | 0.97 | 0.98 |
| 1902 | Estanzuela | Zacapa | 5 | 0.98 | 0.98 |
| 916 | Zunil | Quetzaltenango | 5 | 0.99 | 0.98 |
| 1201 | San Marcos | San Marcos | 3 | 1.00 | 0.99 |
| 1407 | Patzité | Quiché | 3 | 0.93 | 0.99 |
| 413 | San Andrés Itzapa | Chimaltenango | 3 | 0.98 | 0.99 |
| 918 | San Francisco La Unión | Quetzaltenango | 3 | 1.00 | 0.99 |
| 1403 | Chinique | Quiché | 4 | 0.99 | 0.99 |
| 707 | Santa Clara La Laguna | Sololá | 3 | 0.99 | 0.99 |
| 804 | San Andrés Xecul | Totonicapán | 5 | 0.97 | 1.00 |
| 703 | Santa María Visitación | Sololá | 5 | 0.98 | 1.00 |

---

## Modificar el proyecto

**Probar en local** (hace falta un servidor; abrir el archivo con doble clic no carga los datos):

```bash
cd semaforo-chapin
python -m http.server 8000
# abrir http://localhost:8000
```

> El servidor de Python no admite peticiones parciales (*Range*), así que el navegador puede no dejar adelantar la música. En GitHub Pages sí funciona.

**Regenerar la cronología** (por ejemplo, con otro video):

```bash
pip install numpy scipy opencv-python
python scripts/extract_timeline.py --video 1000429871.mp4 \
  --geojson data/municipios.geojson --audio assets/audio/semaforo-chapin.mp3 \
  --out data/timeline.json --report data/timeline_report.json
```

**Cambios frecuentes**

- Colores: variables `--c-v`, `--c-a` y `--c-r` al inicio de `assets/css/styles.css`.
- Frases: arreglo `FRASES` en `assets/js/app.js`.
- Etiquetas de colores: `NOMBRES` en `app.js` y los textos de los contadores en `index.html`.
- Música: reemplaza `assets/audio/semaforo-chapin.mp3`. Si falta, la página ofrece «Cargar audio local», que lee el archivo en el navegador sin subirlo.
- Resolución del PNG: `width: 3840` en `app.js`.
- Para que un municipio tenga un color fijo, edita su carácter en `mapas` de `timeline.json` (su posición es la de su código en `ids`).

## Publicación

Cada `push` a `main` ejecuta `.github/workflows/deploy.yml`, que publica el sitio en GitHub Pages (Settings → Pages → Source: **GitHub Actions**).

## Créditos y avisos

- Cartografía municipal aportada por el autor (340 municipios, WGS84).
- Música: melodía genérica de luces navideñas, publicada con autorización del autor del proyecto.
- [D3.js](https://d3js.org) v7, licencia ISC.
- Proyecto artístico, cómico y nostálgico, sin relación con el MSPAS ni con ninguna institución.
