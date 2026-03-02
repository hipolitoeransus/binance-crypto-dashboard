# 📊 CriptoCharts — Binance API Dashboard

Dashboard web de análisis técnico para criptomonedas, con datos en tiempo real de la **API pública de Binance**. Sin backend propio, sin claves de API, sin autenticación.

---

## 🚀 Inicio rápido

```bash
# Desde la carpeta del proyecto
python -m http.server 8765
```

Abrí el navegador en **[http://localhost:8765](http://localhost:8765)**.

> No usar `file://` directamente — el navegador bloquea las peticiones fetch a APIs externas desde rutas locales.

---

## 📁 Estructura del proyecto

```
test-btc/
├── index.html   # Estructura HTML y 3 pestañas
├── style.css    # Diseño dark-mode, animaciones, heatmap
└── app.js       # Lógica de datos, gráficos y WebSocket
```

---

## 🗂️ Pestañas

### 📈 Análisis individual

| Elemento | Descripción |
|---|---|
| Selector de par | BTC, ETH, BNB, SOL, XRP, ADA, DOGE, AVAX |
| Stats en tiempo real | Precio actual · Máx 30d · Mín 30d · Vol 24h |
| Gráfico de cotización | Línea de precio de cierre diario (30 días), relleno degradado |
| Gráfico de volumen | Barras de volumen en USDT por día |

**Endpoints usados:**
```
GET https://api.binance.com/api/v3/klines?symbol=BTCUSDT&interval=1d&limit=31
GET https://api.binance.com/api/v3/ticker/24hr?symbol=BTCUSDT
```

---

### ⚖️ Comparativa

Compara de **2 a 6 pares** simultáneamente en el mismo gráfico.

| Elemento | Descripción |
|---|---|
| Slots de pares | Color único por par, botón añadir/eliminar |
| Modo % normalizado | Variación relativa desde el día 1 del período (escala comparable) |
| Modo precio absoluto | Valores reales en USDT |
| Gráfico de volumen comparado | Barras agrupadas por par y día |
| Tabla de resumen | Precio actual, variación 30d, máx/mín 30d, volumen total |

> El modo **% normalizado** es ideal para comparar activos con precios muy distintos (ej. BTC ~$65K vs DOGE ~$0.10).

---

### 🔥 Mapa de liquidaciones

#### Heatmap estimado (histórico)

Muestra la **concentración estimada de liquidaciones** por nivel de precio en los últimos 30 días.

**Algoritmo:**
1. Se obtienen las velas diarias del par seleccionado.
2. Para cada vela, se calculan los niveles de liquidación de *longs* y *shorts* según los apalancamientos activos:
   - `Liq. long  = precio_apertura × (1 − 1/leverage)`
   - `Liq. short = precio_apertura × (1 + 1/leverage)`
3. Se aplica una **función gaussiana** alrededor de cada nivel, con sigma proporcional al rango de precios e inversamente proporcional al apalancamiento.
4. Las posiciones se "mantienen abiertas" con **decaimiento exponencial** hacia velas futuras.
5. El volumen de la vela actúa como peso (mayor volumen = más posiciones abiertas).

**Controles:**
- Selector de par (futuros de Binance, fallback a spot)
- Filtro de apalancamiento: **5× 10× 20× 50× 100×** — activar/desactivar recalcula instantáneamente sin rehacer el fetch
- Crosshair interactivo con tooltip (fecha, precio, intensidad %)

**Escala de colores:**

| Color | Intensidad |
|---|---|
| Negro / Azul oscuro | Muy baja |
| Verde / Amarillo | Media |
| Naranja / Rojo | Alta — zonas calientes |

**Métricas:**
- **Precio actual** — desde ticker 24h
- **Zona caliente long** — fila de mayor densidad por encima del precio (longs atrapados hacia abajo)
- **Zona caliente short** — fila de mayor densidad por debajo del precio (shorts atrapados hacia arriba)
- **Liq. total estimadas** — suma normalizada de toda la grilla

> ⚠️ El heatmap es una **estimación estadística**, no datos reales de libro de órdenes. Binance no expone el historial de liquidaciones sin autenticación.

---

#### ⚡ Liquidaciones en tiempo real (WebSocket)

Conexión directa al stream público de futuros de Binance:

```
wss://fstream.binance.com/ws/!forceOrder@arr
```

Muestra liquidaciones forzadas de **todos los pares** en tiempo real:
- Lado: `LONG` (verde) o `SHORT` (rojo)
- Par liquidado
- Precio de ejecución
- Tamaño en USDT

El badge **⬤ En vivo** confirma la conexión. Si se pierde, reconecta automáticamente cada 5 segundos.

---

## 🛠️ Tecnologías

| Tecnología | Uso |
|---|---|
| HTML5 / CSS3 | Estructura y diseño dark-mode |
| JavaScript ES2022 | Lógica de datos, cálculos, renderizado |
| [Chart.js 4.4](https://www.chartjs.org/) | Gráficos de línea y barra |
| Canvas 2D API | Heatmap de liquidaciones (renderizado directo) |
| Fetch API | Datos históricos de Binance REST |
| WebSocket API | Stream de liquidaciones en tiempo real |
| [API Binance](https://binance-docs.github.io/apidocs/) | Fuente de datos (pública, sin auth) |
| Python `http.server` | Servidor local de desarrollo |

---

## 📡 Endpoints de la API de Binance utilizados

| Endpoint | Datos |
|---|---|
| `GET /api/v3/klines` | Velas OHLCV diarias (precio, volumen) |
| `GET /api/v3/ticker/24hr` | Precio actual, variación 24h, volumen |
| `GET /fapi/v1/klines` | Velas de futuros (heatmap, con fallback a spot) |
| `WSS fstream.binance.com/ws/!forceOrder@arr` | Stream de liquidaciones en tiempo real |

Todos son endpoints **públicos** que no requieren API key.

---

## ⚙️ Personalización

| Variable en `app.js` | Descripción | Valor por defecto |
|---|---|---|
| `DAYS` | Días de historial | `30` |
| `INTERVAL` | Intervalo de velas | `'1d'` |
| `hmRows` | Número de franjas de precio en el heatmap | `120` |
| `CMP_COLORS` | Paleta de colores comparativa | 6 colores |
| `MAX_PAIRS` | Máximo de pares en comparativa | `6` |
| `MAX_FEED_ITEMS` | Items máximos en el feed de liquidaciones | `50` |
