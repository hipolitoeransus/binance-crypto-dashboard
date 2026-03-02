/* ============================================================
   app.js  — CriptoCharts · Binance API + Comparativas + Heatmap
   ============================================================ */

'use strict';

// ── Config ──────────────────────────────────────────────────
const BINANCE_BASE = 'https://api.binance.com/api/v3';
const FUTURES_BASE = 'https://fapi.binance.com/fapi/v1';
const WS_LIQUID = 'wss://fstream.binance.com/ws/!forceOrder@arr';
const DAYS = 30;
const INTERVAL = '1d';

const ALL_PAIRS = [
  { value: 'BTCUSDT', label: 'BTC / USDT' },
  { value: 'ETHUSDT', label: 'ETH / USDT' },
  { value: 'BNBUSDT', label: 'BNB / USDT' },
  { value: 'SOLUSDT', label: 'SOL / USDT' },
  { value: 'XRPUSDT', label: 'XRP / USDT' },
  { value: 'ADAUSDT', label: 'ADA / USDT' },
  { value: 'DOGEUSDT', label: 'DOGE / USDT' },
  { value: 'AVAXUSDT', label: 'AVAX / USDT' },
  { value: 'DOTUSDT', label: 'DOT / USDT' },
  { value: 'LINKUSDT', label: 'LINK / USDT' },
  { value: 'MATICUSDT', label: 'MATIC / USDT' },
  { value: 'LTCUSDT', label: 'LTC / USDT' },
];

const CMP_COLORS = ['#f0b90b', '#1adba2', '#818cf8', '#fb923c', '#f472b6', '#34d399'];
const MAX_PAIRS = 6;
const LEVERAGES = [5, 10, 20, 50, 100];

// ── Estado ──────────────────────────────────────────────────
let priceChartInst = null;
let volChartInst = null;
let cmpPriceChart = null;
let cmpVolChart = null;
let currentSymbol = 'BTCUSDT';
let cmpMode = 'pct';
let cmpSlots = ['BTCUSDT', 'ETHUSDT'];

// Indicators state
let activeIndicators = {
  rsi: true,
  ema20: true,
  ema50: true
};
let lastPriceData = null;

// Heatmap state
let hmSymbol = 'BTCUSDT';
let activeLevs = new Set(LEVERAGES);
let hmWs = null;
let hmKlines = null;         // raw kline array
let hmGrid = null;         // Float32Array [cols × rows]
let hmRows = 160;   // Mayor resolución vertical
let hmPeriod = '30d';      // Default
let hmInterval = '1d';     // Default
let hmCols = 30;
let hmPriceMin = 0;
let hmPriceMax = 0;

// ── DOM ──────────────────────────────────────────────────────
const symbolSelect = document.getElementById('symbolSelect');
const refreshBtn = document.getElementById('refreshBtn');
const priceLoader = document.getElementById('priceLoader');
const volLoader = document.getElementById('volLoader');
const rsiAlert = document.getElementById('rsiAlert');
const lastUpdate = document.getElementById('lastUpdate');
const valPrice = document.getElementById('valPrice');
const valChange = document.getElementById('valChange');
const valHigh = document.getElementById('valHigh');
const valLow = document.getElementById('valLow');
const valVol = document.getElementById('valVol');
const priceLabel = document.getElementById('priceLabel');
const volLabel = document.getElementById('volLabel');
const cmpPairsEl = document.getElementById('cmpPairs');
const addPairBtn = document.getElementById('addPairBtn');
const cmpRefreshBtn = document.getElementById('cmpRefreshBtn');
const cmpLegend = document.getElementById('cmpLegend');
const cmpTableBody = document.getElementById('cmpTableBody');
const cmpPriceLoader = document.getElementById('cmpPriceLoader');
const cmpVolLoader = document.getElementById('cmpVolLoader');
const cmpPriceLabel = document.getElementById('cmpPriceLabel');

// Heatmap DOM
const hmSymbolSel = document.getElementById('hmSymbol');
const hmLoadBtn = document.getElementById('hmLoadBtn');
const hmCanvas = document.getElementById('hmCanvas');
const hmOverlay = document.getElementById('hmOverlay');
const hmLoader = document.getElementById('hmLoader');
const hmYAxis = document.getElementById('hmYAxis');
const hmXAxis = document.getElementById('hmXAxis');
const hmTooltip = document.getElementById('hmTooltip');
const hmWsBadge = document.getElementById('hmWsBadge');
const hmProfile = document.getElementById('hmProfile');
const liqFeed = document.getElementById('liqFeed');
const hmCurrentPrice = document.getElementById('hmCurrentPrice');
const hmHotLong = document.getElementById('hmHotLong');
const hmHotShort = document.getElementById('hmHotShort');
const hmTotalLiq = document.getElementById('hmTotalLiq');
const liqSearch = document.getElementById('liqSearch');
let liqFilter = '';

// ════════════════════════════════════════════
//  HELPERS
// ════════════════════════════════════════════

function fmtNum(n, d = 2) {
  if (n >= 1e9) return (n / 1e9).toFixed(2) + ' B';
  if (n >= 1e6) return (n / 1e6).toFixed(2) + ' M';
  if (n >= 1e3) return (n / 1e3).toFixed(2) + ' K';
  return n.toFixed(d);
}
function fmtPrice(p) {
  if (p >= 1000) return '$' + p.toLocaleString('es-ES', { maximumFractionDigits: 2 });
  if (p >= 1) return '$' + p.toFixed(4);
  return '$' + p.toFixed(6);
}
function baseCoin(sym) { return sym.replace('USDT', ''); }
function fmtDate(ts) {
  const d = new Date(ts);
  if (hmPeriod === '24h' || hmPeriod === '12h') {
    return d.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });
  }
  return d.toLocaleDateString('es-ES', { day: '2-digit', month: 'short' });
}
function hexAlpha(hex, a) {
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  return `rgba(${r},${g},${b},${a})`;
}

// ════════════════════════════════════════════
//  FETCH
// ════════════════════════════════════════════

async function fetchKlines(symbol, base = BINANCE_BASE, interval = '1d', limit = 31) {
  const res = await fetch(`${base}/klines?symbol=${symbol}&interval=${interval}&limit=${limit}`);
  if (!res.ok) throw new Error(`Binance error ${res.status} for ${symbol}`);
  return res.json();
}
async function fetchTicker(symbol) {
  const res = await fetch(`${BINANCE_BASE}/ticker/24hr?symbol=${symbol}`);
  if (!res.ok) throw new Error(`Binance error ${res.status}`);
  return res.json();
}

// ════════════════════════════════════════════
//  CHART DEFAULTS
// ════════════════════════════════════════════

Chart.defaults.color = '#6b7591';
Chart.defaults.font.family = "'Inter', sans-serif";
Chart.defaults.font.size = 12;
const GRID = 'rgba(255,255,255,0.05)';
const TIPBG = 'rgba(8,13,23,0.92)';

function chartOpts(yPos, yFmt, tooltipFmt, borderColor) {
  return {
    responsive: true, maintainAspectRatio: false,
    interaction: { mode: 'index', intersect: false },
    plugins: {
      legend: { display: false },
      tooltip: {
        backgroundColor: TIPBG,
        borderColor: hexAlpha(borderColor, 0.4), borderWidth: 1,
        padding: 14, titleColor: '#e8eaf0', bodyColor: borderColor,
        callbacks: { label: tooltipFmt },
      },
    },
    scales: {
      x: { grid: { color: GRID }, ticks: { maxTicksLimit: 8, color: '#6b7591' } },
      y: { position: yPos, grid: { color: GRID }, ticks: { color: '#6b7591', callback: yFmt } },
    },
  };
}

// ════════════════════════════════════════════
//  CALCULATIONS (Indicators)
// ════════════════════════════════════════════

function calcEMA(data, period) {
  const k = 2 / (period + 1);
  let ema = [data[0]];
  for (let i = 1; i < data.length; i++) {
    ema.push(data[i] * k + ema[i - 1] * (1 - k));
  }
  return ema;
}

function calcRSI(data, period = 14) {
  let rsi = new Array(data.length).fill(null);
  if (data.length <= period) return rsi;

  let gains = 0;
  let losses = 0;

  for (let i = 1; i <= period; i++) {
    const diff = data[i] - data[i - 1];
    if (diff >= 0) gains += diff;
    else losses -= diff;
  }

  let avgGain = gains / period;
  let avgLoss = losses / period;
  rsi[period] = 100 - (100 / (1 + avgGain / (avgLoss || 1)));

  for (let i = period + 1; i < data.length; i++) {
    const diff = data[i] - data[i - 1];
    const gain = diff >= 0 ? diff : 0;
    const loss = diff < 0 ? -diff : 0;

    avgGain = (avgGain * (period - 1) + gain) / period;
    avgLoss = (avgLoss * (period - 1) + loss) / period;
    rsi[i] = 100 - (100 / (1 + avgGain / (avgLoss || 1)));
  }
  return rsi;
}

function checkRsiAlert(rsiData) {
  if (!rsiAlert) return;
  const lastRsi = rsiData.filter(v => v !== null).pop();
  if (!lastRsi) {
    rsiAlert.classList.add('hidden');
    return;
  }

  if (lastRsi >= 70) {
    rsiAlert.textContent = `Atención: RSI en ${lastRsi.toFixed(2)} (Sobrecompra). Posible corrección bajista.`;
    rsiAlert.className = 'rsi-alert overbought';
    rsiAlert.classList.remove('hidden');
  } else if (lastRsi <= 30) {
    rsiAlert.textContent = `Atención: RSI en ${lastRsi.toFixed(2)} (Sobreventa). Posible rebote alcista.`;
    rsiAlert.className = 'rsi-alert oversold';
    rsiAlert.classList.remove('hidden');
  } else {
    rsiAlert.classList.add('hidden');
  }
}

// ════════════════════════════════════════════
//  SINGLE CHARTS
// ════════════════════════════════════════════

function buildPriceChart(labels, prices) {
  const ctx = document.getElementById('priceChart').getContext('2d');

  const datasets = [];

  // Main Price Line
  const grad = ctx.createLinearGradient(0, 0, 0, 320);
  grad.addColorStop(0, 'rgba(240,185,11,0.28)');
  grad.addColorStop(0.6, 'rgba(240,185,11,0.05)');
  grad.addColorStop(1, 'rgba(240,185,11,0)');

  datasets.push({
    label: 'Precio cierre',
    data: prices,
    borderColor: '#f0b90b',
    borderWidth: 2.5,
    pointBackgroundColor: '#f0b90b',
    pointRadius: 3,
    pointHoverRadius: 6,
    fill: true,
    backgroundColor: grad,
    tension: 0.35,
    yAxisID: 'y'
  });

  // EMA Indicators
  if (activeIndicators.ema20) {
    datasets.push({
      label: 'EMA 20',
      data: calcEMA(prices, 20),
      borderColor: '#818cf8',
      borderWidth: 1.5,
      pointRadius: 0,
      fill: false,
      tension: 0.35,
      yAxisID: 'y'
    });
  }

  if (activeIndicators.ema50) {
    datasets.push({
      label: 'EMA 50',
      data: calcEMA(prices, 50),
      borderColor: '#f472b6',
      borderWidth: 1.5,
      pointRadius: 0,
      fill: false,
      tension: 0.35,
      yAxisID: 'y'
    });
  }

  // RSI Indicator
  if (activeIndicators.rsi) {
    const rsiValues = calcRSI(prices, 14);
    datasets.push({
      label: 'RSI (14)',
      data: rsiValues,
      borderColor: '#1adba2',
      borderWidth: 1.5,
      pointRadius: 0,
      fill: false,
      tension: 0.35,
      yAxisID: 'yRsi'
    });
    checkRsiAlert(rsiValues);
  } else {
    if (rsiAlert) rsiAlert.classList.add('hidden');
  }

  if (priceChartInst) priceChartInst.destroy();
  priceChartInst = new Chart(ctx, {
    type: 'line',
    data: { labels, datasets },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      interaction: { mode: 'index', intersect: false },
      plugins: {
        legend: { display: false },
        tooltip: {
          backgroundColor: TIPBG,
          borderColor: 'rgba(255,255,255,0.1)',
          borderWidth: 1,
          padding: 14,
          titleColor: '#e8eaf0',
          callbacks: {
            label: (ctx) => {
              const label = ctx.dataset.label;
              const val = ctx.parsed.y;
              if (label === 'RSI (14)') return ` RSI: ${val.toFixed(2)}`;
              return ` ${label}: ${fmtPrice(val)}`;
            }
          },
        },
      },
      scales: {
        x: { grid: { color: GRID }, ticks: { maxTicksLimit: 8, color: '#6b7591' } },
        y: {
          position: 'right',
          grid: { color: GRID },
          ticks: { color: '#6b7591', callback: v => fmtPrice(v) }
        },
        yRsi: {
          display: activeIndicators.rsi,
          position: 'left',
          min: 0, max: 100,
          grid: { display: false },
          ticks: { color: '#1adba2', stepSize: 30, callback: v => v }
        }
      },
    },
  });
}

function buildVolChart(labels, volumes) {
  const ctx = document.getElementById('volumeChart').getContext('2d');
  const grad = ctx.createLinearGradient(0, 0, 0, 320);
  grad.addColorStop(0, 'rgba(26,219,162,0.85)');
  grad.addColorStop(1, 'rgba(26,219,162,0.15)');
  if (volChartInst) volChartInst.destroy();
  volChartInst = new Chart(ctx, {
    type: 'bar',
    data: {
      labels, datasets: [{
        label: 'Volumen (USDT)', data: volumes,
        backgroundColor: grad, borderRadius: 6, borderSkipped: false,
        hoverBackgroundColor: 'rgba(26,219,162,0.95)',
      }]
    },
    options: chartOpts('right', v => '$' + fmtNum(v), ctx => ' $' + fmtNum(ctx.parsed.y) + ' USDT', '#1adba2'),
  });
}

function hideLoader(...loaders) {
  setTimeout(() => loaders.forEach(l => l.classList.add('hidden')), 200);
}

function updateStats(klines, ticker) {
  const price = parseFloat(ticker.lastPrice);
  const change = parseFloat(ticker.priceChangePercent);
  const vol24h = parseFloat(ticker.quoteVolume);
  const highs = klines.slice(-DAYS).map(k => parseFloat(k[2]));
  const lows = klines.slice(-DAYS).map(k => parseFloat(k[3]));
  valPrice.textContent = fmtPrice(price);
  valHigh.textContent = fmtPrice(Math.max(...highs));
  valLow.textContent = fmtPrice(Math.min(...lows));
  valVol.textContent = '$' + fmtNum(vol24h);
  const sign = change >= 0 ? '+' : '';
  valChange.textContent = `${sign}${change.toFixed(2)}%`;
  valChange.className = 'stat-change ' + (change >= 0 ? 'up' : 'down');
  const base = baseCoin(currentSymbol);
  priceLabel.textContent = `Precio de cierre ${base} (USDT)`;
  volLabel.textContent = `Volumen quote ${base} (USDT)`;
}

async function loadSingle(symbol) {
  priceLoader.classList.remove('hidden');
  volLoader.classList.remove('hidden');
  refreshBtn.classList.add('loading'); refreshBtn.disabled = true;
  try {
    const [klines, ticker] = await Promise.all([fetchKlines(symbol), fetchTicker(symbol)]);
    const recent = klines.slice(-DAYS);
    const labels = recent.map(k => fmtDate(k[0]));
    const prices = recent.map(k => parseFloat(k[4]));

    lastPriceData = { labels, prices };

    buildPriceChart(labels, prices);
    buildVolChart(labels, recent.map(k => parseFloat(k[7])));
    updateStats(klines, ticker);
    lastUpdate.textContent = `Actualizado: ${new Date().toLocaleTimeString('es-ES')}`;
  } catch (err) {
    console.error(err);
    priceLoader.innerHTML = `<span style="color:#ff4d6d">⚠ ${err.message}</span>`;
    volLoader.innerHTML = `<span style="color:#ff4d6d">⚠ Error al cargar datos.</span>`;
    return;
  } finally { refreshBtn.classList.remove('loading'); refreshBtn.disabled = false; }
  hideLoader(priceLoader, volLoader);
}

// ════════════════════════════════════════════
//  COMPARATIVA
// ════════════════════════════════════════════

function buildSelectOptions(selected) {
  return ALL_PAIRS.map(p => `<option value="${p.value}"${p.value === selected ? ' selected' : ''}>${p.label}</option>`).join('');
}

function renderCmpPairs() {
  cmpPairsEl.innerHTML = '';
  cmpSlots.forEach((sym, idx) => {
    const color = CMP_COLORS[idx % CMP_COLORS.length];
    const slot = document.createElement('div');
    slot.className = 'pair-slot';
    slot.innerHTML = `
      <span class="pair-dot" style="color:${color};background:${color};left:12px;top:50%;transform:translateY(-50%);position:absolute;"></span>
      <select style="padding-left:32px;">${buildSelectOptions(sym)}</select>
      <button class="remove-pair-btn" data-idx="${idx}" ${cmpSlots.length <= 2 ? 'disabled' : ''} title="Eliminar">✕</button>
    `;
    slot.querySelector('select').addEventListener('change', e => { cmpSlots[idx] = e.target.value; });
    slot.querySelector('.remove-pair-btn').addEventListener('click', () => {
      if (cmpSlots.length <= 2) return;
      cmpSlots.splice(idx, 1); renderCmpPairs(); updateAddBtn();
    });
    cmpPairsEl.appendChild(slot);
  });
}

function updateAddBtn() { addPairBtn.disabled = cmpSlots.length >= MAX_PAIRS; }

addPairBtn.addEventListener('click', () => {
  if (cmpSlots.length >= MAX_PAIRS) return;
  const next = ALL_PAIRS.find(p => !cmpSlots.includes(p.value));
  cmpSlots.push(next ? next.value : ALL_PAIRS[0].value);
  renderCmpPairs(); updateAddBtn();
});

document.querySelectorAll('.pill').forEach(pill => {
  pill.addEventListener('click', () => {
    document.querySelectorAll('.pill').forEach(p => p.classList.remove('active'));
    pill.classList.add('active'); cmpMode = pill.dataset.mode;
    cmpPriceLabel.textContent = cmpMode === 'pct' ? 'Variación % desde el inicio del período' : 'Precio de cierre en USDT';
    if (window._lastCmpData) renderCmpCharts(window._lastCmpData, window._lastCmpLabels);
  });
});

function renderCmpCharts(datasets, labels) {
  const ctxP = document.getElementById('cmpPriceChart').getContext('2d');
  if (cmpPriceChart) cmpPriceChart.destroy();
  cmpPriceChart = new Chart(ctxP, {
    type: 'line',
    data: {
      labels, datasets: datasets.map((d, i) => {
        const color = CMP_COLORS[i % CMP_COLORS.length];
        const prices = d.closes;
        const data = cmpMode === 'pct' ? prices.map(v => +((v / prices[0] - 1) * 100).toFixed(4)) : prices;
        return {
          label: baseCoin(d.symbol), data, borderColor: color, backgroundColor: hexAlpha(color, 0.08),
          borderWidth: 2.5, pointRadius: 3, pointHoverRadius: 6, pointBackgroundColor: color, fill: false, tension: 0.35
        };
      })
    },
    options: {
      responsive: true, maintainAspectRatio: false, interaction: { mode: 'index', intersect: false },
      plugins: {
        legend: { display: true, labels: { color: '#9da3b4', boxWidth: 14, padding: 18 } },
        tooltip: {
          backgroundColor: TIPBG, borderColor: 'rgba(255,255,255,0.1)', borderWidth: 1, padding: 14, titleColor: '#e8eaf0',
          callbacks: {
            label: ctx => {
              const v = ctx.parsed.y;
              return ` ${ctx.dataset.label}: ${cmpMode === 'pct' ? (v >= 0 ? '+' : '') + v.toFixed(2) + '%' : fmtPrice(v)}`;
            }
          }
        },
      },
      scales: {
        x: { grid: { color: GRID }, ticks: { maxTicksLimit: 8, color: '#6b7591' } },
        y: { position: 'right', grid: { color: GRID }, ticks: { color: '#6b7591', callback: v => cmpMode === 'pct' ? (v >= 0 ? '+' : '') + v.toFixed(1) + '%' : fmtPrice(v) } },
      },
    },
  });

  const ctxV = document.getElementById('cmpVolChart').getContext('2d');
  if (cmpVolChart) cmpVolChart.destroy();
  cmpVolChart = new Chart(ctxV, {
    type: 'bar',
    data: {
      labels, datasets: datasets.map((d, i) => {
        const color = CMP_COLORS[i % CMP_COLORS.length];
        return { label: baseCoin(d.symbol), data: d.volumes, backgroundColor: hexAlpha(color, 0.7), borderRadius: 4, borderSkipped: false };
      })
    },
    options: {
      responsive: true, maintainAspectRatio: false, interaction: { mode: 'index', intersect: false },
      plugins: {
        legend: { display: true, labels: { color: '#9da3b4', boxWidth: 14, padding: 18 } },
        tooltip: {
          backgroundColor: TIPBG, borderColor: 'rgba(255,255,255,0.1)', borderWidth: 1, padding: 14, titleColor: '#e8eaf0',
          callbacks: { label: ctx => ` ${ctx.dataset.label}: $${fmtNum(ctx.parsed.y)}` }
        },
      },
      scales: {
        x: { grid: { color: GRID }, ticks: { maxTicksLimit: 8, color: '#6b7591' } },
        y: { position: 'right', grid: { color: GRID }, ticks: { color: '#6b7591', callback: v => '$' + fmtNum(v) } },
      },
    },
  });
}

function renderCmpLegendTable(datasets, tickers) {
  cmpLegend.innerHTML = '';
  datasets.forEach((d, i) => {
    const color = CMP_COLORS[i % CMP_COLORS.length];
    const ticker = tickers[i];
    const chg = parseFloat(ticker.priceChangePercent);
    const sign = chg >= 0 ? '+' : '';
    const chip = document.createElement('div');
    chip.className = 'legend-chip';
    chip.style.borderColor = hexAlpha(color, 0.4); chip.style.background = hexAlpha(color, 0.08); chip.style.color = color;
    chip.innerHTML = `<span class="chip-dot" style="background:${color};box-shadow:0 0 6px ${color};"></span>
      <span>${baseCoin(d.symbol)}/USDT</span>
      <span class="chip-chg ${chg >= 0 ? 'chip-up' : 'chip-down'}">${sign}${chg.toFixed(2)}%</span>`;
    cmpLegend.appendChild(chip);
  });
  cmpTableBody.innerHTML = '';
  datasets.forEach((d, i) => {
    const color = CMP_COLORS[i % CMP_COLORS.length];
    const ticker = tickers[i];
    const chg30 = ((d.closes.at(-1) / d.closes[0]) - 1) * 100;
    const vol30 = d.volumes.reduce((a, b) => a + b, 0);
    const high30 = Math.max(...d.highs);
    const low30 = Math.min(...d.lows);
    const sign30 = chg30 >= 0 ? '+' : '';
    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td><div class="pair-cell"><span class="pair-dot-cell" style="background:${color};box-shadow:0 0 5px ${color};"></span><strong>${baseCoin(d.symbol)}/USDT</strong></div></td>
      <td>${fmtPrice(parseFloat(ticker.lastPrice))}</td>
      <td class="${chg30 >= 0 ? 'chg-pos' : 'chg-neg'}">${sign30}${chg30.toFixed(2)}%</td>
      <td>${fmtPrice(high30)}</td>
      <td>${fmtPrice(low30)}</td>
      <td>$${fmtNum(vol30)}</td>`;
    cmpTableBody.appendChild(tr);
  });
}

async function loadCompare() {
  cmpPriceLoader.innerHTML = `<div class="spinner"></div><span>Cargando…</span>`;
  cmpVolLoader.innerHTML = `<div class="spinner"></div><span>Cargando…</span>`;
  cmpPriceLoader.classList.remove('hidden'); cmpVolLoader.classList.remove('hidden');
  cmpRefreshBtn.classList.add('loading'); cmpRefreshBtn.disabled = true;
  try {
    const syms = [...new Set(cmpSlots)];
    const results = await Promise.all(syms.map(async sym => {
      const [klines, ticker] = await Promise.all([fetchKlines(sym, BINANCE_BASE, '1d', 31), fetchTicker(sym)]);
      const recent = klines.slice(-DAYS);
      return {
        symbol: sym, closes: recent.map(k => parseFloat(k[4])), volumes: recent.map(k => parseFloat(k[7])),
        highs: recent.map(k => parseFloat(k[2])), lows: recent.map(k => parseFloat(k[3])),
        labels: recent.map(k => fmtDate(k[0])), ticker
      };
    }));
    window._lastCmpData = results; window._lastCmpLabels = results[0].labels;
    renderCmpCharts(results, results[0].labels);
    renderCmpLegendTable(results, results.map(r => r.ticker));
    lastUpdate.textContent = `Actualizado: ${new Date().toLocaleTimeString('es-ES')}`;
  } catch (err) {
    console.error(err);
    cmpPriceLoader.innerHTML = `<span style="color:#ff4d6d">⚠ ${err.message}</span>`;
    cmpVolLoader.innerHTML = `<span style="color:#ff4d6d">⚠ Error al cargar datos.</span>`;
    return;
  } finally { cmpRefreshBtn.classList.remove('loading'); cmpRefreshBtn.disabled = false; }
  hideLoader(cmpPriceLoader, cmpVolLoader);
}

// ════════════════════════════════════════════
//  HEATMAP DE LIQUIDACIONES
// ════════════════════════════════════════════

/**
 * Mapea un valor [0-1] a un color RGBA estilo heatmap
 * Paleta: negro → azul oscuro → verde → amarillo → naranja → rojo
 */
function heatColor(t) {
  // Gamma correction — compresses darks, boosts mids for max contrast
  const GAMMA = 0.38;
  t = Math.pow(Math.max(0, Math.min(1, t)), GAMMA);

  // Trading Different style: Discrete high-contrast stops
  const stops = [
    [0.00, [0, 0, 0], 0.00],       // background
    [0.10, [0, 250, 255], 0.50],   // Cyan (low intensity)
    [0.35, [26, 219, 162], 0.75],  // Green
    [0.65, [240, 185, 11], 0.90],  // Yellow
    [0.85, [255, 77, 109], 1.00],  // Red (highest heat)
  ];

  let i = 0;
  while (i < stops.length - 2 && t > stops[i + 1][0]) i++;

  const lo = stops[i], hi = stops[i + 1];
  const f = (t - lo[0]) / (hi[0] - lo[0]);

  const r = Math.round(lo[1][0] + (hi[1][0] - lo[1][0]) * f);
  const g = Math.round(lo[1][1] + (hi[1][1] - lo[1][1]) * f);
  const b = Math.round(lo[1][2] + (hi[1][2] - lo[1][2]) * f);
  const alpha = lo[2] + (hi[2] - lo[2]) * f;

  return `rgba(${r},${g},${b},${alpha.toFixed(2)})`;
}


/**
 * Calcula la grilla de intensidad de liquidaciones.
 * Para cada vela (columna) y cada nivel de precio (fila),
 * acumula el peso de posiciones abiertas en días anteriores
 * que se liquidarían en ese precio-nivel.
 */
function computeHeatGrid(klines, activeLevs, rows) {
  if (!klines || klines.length === 0) return null;

  const recent = klines;
  const cols = recent.length;

  // Rango de precios global con padding 5%
  const allH = recent.map(k => parseFloat(k[2]));
  const allL = recent.map(k => parseFloat(k[3]));
  const gHigh = Math.max(...allH) * 1.05;
  const gLow = Math.min(...allL) * 0.95;
  hmPriceMin = gLow;
  hmPriceMax = gHigh;

  const grid = new Float32Array(cols * rows); // [col * rows + row]

  // Para cada vela de apertura potencial (i) y cada vela posterior (j)
  // calculamos si el precio de esa vela liquida posiciones abiertas en i
  for (let i = 0; i < cols; i++) {
    const open = parseFloat(recent[i][1]);
    const vol = parseFloat(recent[i][7]); // quote volume como proxy de interés abierto
    const weight = Math.log1p(vol / 1e6);   // normalizar por millones de USDT

    for (const lev of activeLevs) {
      const longLiqPrice = open * (1 - 1 / lev);  // liq de longs
      const shortLiqPrice = open * (1 + 1 / lev);  // liq de shorts

      // Ultra-sharp lines for Trading Different style
      const sigma = (gHigh - gLow) / rows * (0.5 + 15 / lev);

      // relajar spread: posiciones no son solo del open, spread gaussiano
      for (let r = 0; r < rows; r++) {
        const price = gLow + (gHigh - gLow) * (1 - r / rows); // fila 0=precio alto

        // Contribución de longs liquidados
        const dLong = (price - longLiqPrice) / sigma;
        const wLong = Math.exp(-0.5 * dLong * dLong);

        // Contribución de shorts liquidados
        const dShort = (price - shortLiqPrice) / sigma;
        const wShort = Math.exp(-0.5 * dShort * dShort);

        // Repartir entre la vela de apertura y las siguientes (posiciones se mantienen abiertas)
        for (let j = i; j < cols; j++) {
          const decay = Math.exp(-(j - i) * 0.15); // decaimiento exponencial de posiciones abiertas
          grid[j * rows + r] += weight * (wLong + wShort) * decay;
        }
      }
    }
  }

  return { grid, cols, rows, labels: recent.map(k => fmtDate(k[0])), klines: recent };
}

/**
 * Renderiza la grilla en el canvas hmCanvas.
 */
function renderHeatmap(result) {
  if (!result) return;
  const { grid, cols, rows, klines: recent } = result;

  // Normalize
  let maxVal = 0;
  for (let i = 0; i < grid.length; i++) if (grid[i] > maxVal) maxVal = grid[i];
  if (maxVal === 0) return;

  // Update legend labels
  const hmLegHi = document.querySelector('.hm-leg-hi');
  if (hmLegHi) hmLegHi.textContent = fmtNum(maxVal * 1e6); // Back to USDT relative scale

  // Dimensiones canvas físicas
  const cw = hmCanvas.offsetWidth || 800;
  const ch = hmCanvas.offsetHeight || 420;
  hmCanvas.width = cw;
  hmCanvas.height = ch;

  const ctx = hmCanvas.getContext('2d');
  ctx.clearRect(0, 0, cw, ch);

  const cellW = cw / cols;
  const cellH = ch / rows;

  for (let c = 0; c < cols; c++) {
    for (let r = 0; r < rows; r++) {
      const val = grid[c * rows + r] / maxVal;
      ctx.fillStyle = heatColor(val);
      ctx.fillRect(Math.floor(c * cellW), Math.floor(r * cellH),
        Math.ceil(cellW) + 1, Math.ceil(cellH) + 1);
    }
  }
  // Draw Candlesticks (over heatmap)
  recent.forEach((k, c) => {
    const o = parseFloat(k[1]), h = parseFloat(k[2]), l = parseFloat(k[3]), cl = parseFloat(k[4]);
    const x = c * cellW + cellW * 0.15;
    const w = cellW * 0.7;
    const yO = ch * (1 - (o - hmPriceMin) / (hmPriceMax - hmPriceMin));
    const yH = ch * (1 - (h - hmPriceMin) / (hmPriceMax - hmPriceMin));
    const yL = ch * (1 - (l - hmPriceMin) / (hmPriceMax - hmPriceMin));
    const yC = ch * (1 - (cl - hmPriceMin) / (hmPriceMax - hmPriceMin));

    const isUp = cl >= o;
    const bodyColor = isUp ? '#26db62' : '#ff4d6d';

    // 1. Draw wick (thicker for visibility)
    ctx.strokeStyle = bodyColor;
    ctx.lineWidth = 2; // Thicker wicks
    ctx.beginPath(); ctx.moveTo(x + w / 2, yH); ctx.lineTo(x + w / 2, yL); ctx.stroke();

    // 2. Draw body (border for contrast)
    ctx.lineWidth = 1;
    ctx.strokeStyle = '#000000'; // Define outline
    ctx.fillStyle = bodyColor;
    ctx.fillRect(x, Math.min(yO, yC), w, Math.max(1, Math.abs(yO - yC)));
    ctx.strokeRect(x, Math.min(yO, yC), w, Math.max(1, Math.abs(yO - yC)));
  });
  ctx.setLineDash([]);

  // Render cumulative profile
  renderLiquidationProfile(result);
}

/**
 * Renderiza el perfil de liquidaciones acumulado (barras horizontales).
 */
function renderLiquidationProfile(result) {
  if (!result || !hmProfile) return;
  const { grid, cols, rows } = result;

  const cw = hmProfile.offsetWidth || 100;
  const ch = hmProfile.offsetHeight || 420;
  hmProfile.width = cw;
  hmProfile.height = ch;

  const ctx = hmProfile.getContext('2d');
  ctx.clearRect(0, 0, cw, ch);

  // Calcular suma por fila (acumulado)
  const rowSums = new Float32Array(rows);
  let maxPro = 0;
  for (let c = 0; c < cols; c++) {
    for (let r = 0; r < rows; r++) {
      rowSums[r] += grid[c * rows + r];
    }
  }
  for (let r = 0; r < rows; r++) if (rowSums[r] > maxPro) maxPro = rowSums[r];

  if (maxPro === 0) return;

  const barH = ch / rows;
  const currentPrice = parseFloat(window._lastTicker?.lastPrice || 0);
  const currentRow = Math.round(rows * (1 - (currentPrice - hmPriceMin) / (hmPriceMax - hmPriceMin)));

  // 1. DRAW BARS (Split coloring)
  for (let r = 0; r < rows; r++) {
    const val = rowSums[r] / maxPro;
    if (val < 0.01) continue;

    const isAbove = r < currentRow;
    ctx.fillStyle = isAbove ? 'rgba(180, 70, 255, 0.7)' : 'rgba(38, 219, 98, 0.7)';
    ctx.fillRect(0, r * barH, val * cw * 0.9, barH - 0.5);

    // Highlight peak levels (orange line)
    if (val > 0.8) {
      ctx.strokeStyle = '#f0b90b';
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(0, r * barH + barH / 2); ctx.lineTo(cw, r * barH + barH / 2); ctx.stroke();
    }
  }

  // 2. DRAW DISTRIBUTION CURVE (Gaussian-like)
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.4)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  for (let r = 0; r < rows; r++) {
    // Simple smoothing for the curve
    let sum = 0, count = 0;
    for (let k = -2; k <= 2; k++) {
      if (r + k >= 0 && r + k < rows) { sum += rowSums[r + k]; count++; }
    }
    const smoothVal = (sum / count) / maxPro;
    const x = smoothVal * cw * 1.1;
    const y = (r + 0.5) * barH;
    if (r === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  }
  ctx.stroke();

  // 3. Labels for significant levels
  ctx.fillStyle = '#ffffff';
  ctx.font = '10px sans-serif';
  for (let r = 0; r < rows; r++) {
    const val = rowSums[r] / maxPro;
    if (val > 0.85 && r % 3 === 0) {
      const price = hmPriceMax - (hmPriceMax - hmPriceMin) * (r / rows);
      ctx.fillText(fmtNum(price, 0), 5, r * barH + 10);
    }
  }
}

/**
 * Construye las etiquetas del eje Y (precios).
 */
function renderHmYAxis(rows = 8) {
  hmYAxis.innerHTML = '';
  for (let i = 0; i <= rows; i++) {
    const t = i / rows;
    const p = hmPriceMax - (hmPriceMax - hmPriceMin) * t;
    const div = document.createElement('div');
    div.className = 'hm-y-tick';
    div.textContent = fmtPrice(p);
    hmYAxis.appendChild(div);
  }
}

/**
 * Construye las etiquetas del eje X (fechas).
 */
function renderHmXAxis(labels) {
  hmXAxis.innerHTML = '';
  const step = Math.max(1, Math.floor(labels.length / 8));
  labels.forEach((lbl, i) => {
    const div = document.createElement('div');
    div.className = 'hm-x-tick';
    div.textContent = (i % step === 0 || i === labels.length - 1) ? lbl : '';
    hmXAxis.appendChild(div);
  });
}

/**
 * Calcula las métricas de info pills.
 */
function computeHmMetrics(result, ticker) {
  const { grid, cols, rows } = result;
  let maxVal = 0;
  for (let i = 0; i < grid.length; i++) if (grid[i] > maxVal) maxVal = grid[i];

  // Suma por fila para encontrar zonas calientes
  const rowSum = new Float32Array(rows);
  for (let c = 0; c < cols; c++)
    for (let r = 0; r < rows; r++)
      rowSum[r] += grid[c * rows + r];

  const currentPrice = parseFloat(ticker.lastPrice);
  const currentRow = Math.round(rows * (1 - (currentPrice - hmPriceMin) / (hmPriceMax - hmPriceMin)));

  // Zona caliente por encima del precio = liq de longs (precio cae hacia ella)
  let maxAbove = 0, rowAbove = currentRow;
  for (let r = 0; r < currentRow; r++) if (rowSum[r] > maxAbove) { maxAbove = rowSum[r]; rowAbove = r; }

  // Zona caliente por debajo del precio = liq de shorts (precio sube hacia ella)
  let maxBelow = 0, rowBelow = currentRow;
  for (let r = currentRow + 1; r < rows; r++) if (rowSum[r] > maxBelow) { maxBelow = rowSum[r]; rowBelow = r; }

  const priceAt = r => hmPriceMax - (hmPriceMax - hmPriceMin) * (r / rows);
  let total = 0;
  for (let i = 0; i < grid.length; i++) total += grid[i];

  hmCurrentPrice.textContent = fmtPrice(currentPrice);
  hmHotLong.textContent = fmtPrice(priceAt(rowAbove));
  hmHotShort.textContent = fmtPrice(priceAt(rowBelow));
  hmTotalLiq.textContent = isNaN(total) ? "0" : fmtNum(total, 0);

  // Update dynamic title
  const hmTitle = document.querySelector('.hm-card .chart-title');
  if (hmTitle) hmTitle.textContent = `Mapa de calor de liquidaciones estimadas — ${hmPeriod}`;
}

/**
 * Crosshair overlay del heatmap.
 */
function setupHmOverlay() {
  hmOverlay.addEventListener('mousemove', e => {
    if (!hmGrid) return;
    const rect = hmOverlay.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;
    const cw = hmOverlay.offsetWidth;
    const ch = hmOverlay.offsetHeight;

    const colIdx = Math.min(Math.floor(mx / cw * hmGrid.cols), hmGrid.cols - 1);
    const rowIdx = Math.min(Math.floor(my / ch * hmGrid.rows), hmGrid.rows - 1);
    const price = hmPriceMax - (hmPriceMax - hmPriceMin) * (rowIdx / hmGrid.rows);
    const date = hmGrid.labels[colIdx];
    const val = hmGrid.grid[colIdx * hmGrid.rows + rowIdx];
    let maxV = 0; for (let i = 0; i < hmGrid.grid.length; i++) if (hmGrid.grid[i] > maxV) maxV = hmGrid.grid[i];
    const intensity = maxV > 0 ? ((val / maxV) * 100).toFixed(1) : '0.0';

    // Crosshair
    const octx = hmOverlay.getContext('2d');
    hmOverlay.width = cw;
    hmOverlay.height = ch;
    octx.clearRect(0, 0, cw, ch);
    octx.strokeStyle = 'rgba(255,255,255,0.25)';
    octx.lineWidth = 1;
    octx.setLineDash([3, 3]);
    octx.beginPath(); octx.moveTo(mx, 0); octx.lineTo(mx, ch); octx.stroke();
    octx.beginPath(); octx.moveTo(0, my); octx.lineTo(cw, my); octx.stroke();
    octx.setLineDash([]);

    // Tooltip
    const wrap = hmOverlay.closest('.hm-canvas-area').parentElement;
    hmTooltip.style.display = 'block';
    hmTooltip.innerHTML = `<strong>${date}</strong><br>Precio: ${fmtPrice(price)}<br>Intensidad: ${intensity}%`;
    const tipX = mx + rect.left - wrap.getBoundingClientRect().left + 16;
    const tipY = my + rect.top - wrap.getBoundingClientRect().top - 10;
    hmTooltip.style.left = tipX + 'px';
    hmTooltip.style.top = tipY + 'px';
  });

  hmOverlay.addEventListener('mouseleave', () => {
    hmTooltip.style.display = 'none';
    const octx = hmOverlay.getContext('2d');
    octx.clearRect(0, 0, hmOverlay.width, hmOverlay.height);
  });
}

/**
 * Carga principal del heatmap.
 */
async function loadHeatmap() {
  hmLoader.innerHTML = `<div class="spinner"></div><span>Calculando liquidaciones…</span>`;
  hmLoader.classList.remove('hidden');
  hmLoadBtn.classList.add('loading'); hmLoadBtn.disabled = true;

  try {
    // Map period to interval and limit
    let limit = 30;
    let interval = '1d';
    if (hmPeriod === '12h') { limit = 144; interval = '5m'; }
    else if (hmPeriod === '24h') { limit = 96; interval = '15m'; }
    else if (hmPeriod === '3d') { limit = 72; interval = '1h'; }
    else if (hmPeriod === '7d') { limit = 84; interval = '2h'; }
    else if (hmPeriod === '90d') { limit = 90; interval = '1d'; }

    // Fetch futures first, fallback spot
    let klines;
    try {
      klines = await fetchKlines(hmSymbol, FUTURES_BASE, interval, limit);
    } catch (_) {
      klines = await fetchKlines(hmSymbol, BINANCE_BASE, interval, limit);
    }
    const ticker = await fetchTicker(hmSymbol);

    hmKlines = klines;
    window._lastTicker = ticker;
    const result = computeHeatGrid(klines, activeLevs, hmRows);
    hmGrid = result;

    renderHeatmap(result);
    renderHmYAxis(10);
    renderHmXAxis(result.labels);
    computeHmMetrics(result, ticker);

    lastUpdate.textContent = `Actualizado: ${new Date().toLocaleTimeString('es-ES')}`;
  } catch (err) {
    console.error(err);
    hmLoader.innerHTML = `<span style="color:#ff4d6d">⚠ ${err.message}</span>`;
    return;
  } finally {
    hmLoadBtn.classList.remove('loading'); hmLoadBtn.disabled = false;
  }
  setTimeout(() => hmLoader.classList.add('hidden'), 200);
}

// ── Redibuja al cambiar leverage sin rehacer fetch ──
function recomputeAndRender() {
  if (!hmKlines) return;
  const result = computeHeatGrid(hmKlines, activeLevs, hmRows);
  hmGrid = result;
  renderHeatmap(result);
  renderLiquidationProfile(result);
}

// ── Leverage pills ───────────────────────────────────────────
document.querySelectorAll('.lev-pill').forEach(pill => {
  pill.addEventListener('click', () => {
    const lev = parseInt(pill.dataset.lev);
    if (activeLevs.has(lev)) {
      if (activeLevs.size <= 1) return; // keep at least one active
      activeLevs.delete(lev);
      pill.classList.remove('active');
    } else {
      activeLevs.add(lev);
      pill.classList.add('active');
    }
    recomputeAndRender();
  });
});

hmLoadBtn.addEventListener('click', () => {
  hmSymbol = hmSymbolSel.value;
  loadHeatmap();
});
hmSymbolSel.addEventListener('change', () => {
  hmSymbol = hmSymbolSel.value;
});
if (liqSearch) {
  liqSearch.addEventListener('input', (e) => {
    liqFilter = e.target.value.trim().toUpperCase();
  });
}

// Period pills
const hmPeriodPills = document.getElementById('hmPeriodPills');
if (hmPeriodPills) {
  hmPeriodPills.addEventListener('click', (e) => {
    const btn = e.target.closest('.lev-pill');
    if (!btn) return;

    hmPeriod = btn.dataset.period;
    hmPeriodPills.querySelectorAll('.lev-pill').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');

    loadHeatmap();
  });
}

// ════════════════════════════════════════════
//  WEBSOCKET — LIQUIDACIONES EN VIVO
// ════════════════════════════════════════════

const MAX_FEED_ITEMS = 50;

function startLiqWs() {
  if (hmWs) { try { hmWs.close(); } catch (_) { } }

  hmWsBadge.textContent = '⬤ Conectando…';
  hmWsBadge.className = 'hm-ws-badge';

  hmWs = new WebSocket(WS_LIQUID);

  hmWs.onopen = () => {
    hmWsBadge.textContent = '⬤ En vivo';
    hmWsBadge.className = 'hm-ws-badge connected';
    // Remove placeholder
    const empty = liqFeed.querySelector('.liq-feed-empty');
    if (empty) empty.remove();
  };

  hmWs.onmessage = (evt) => {
    try {
      const msg = JSON.parse(evt.data);
      const o = msg.o || msg;                        // order object
      const side = o.S === 'BUY' ? 'short' : 'long';   // BUY = short liquidated (price went up)
      const sym = o.s;
      const px = parseFloat(o.p).toFixed(4);
      const qty = parseFloat(o.q);
      const usd = (parseFloat(o.p) * qty);

      // Filter logic
      if (liqFilter && !sym.includes(liqFilter)) return;

      const li = document.createElement('li');
      li.className = 'liq-item';
      li.innerHTML = `
        <span class="liq-side ${side}">${side}</span>
        <span class="liq-pair">${sym}</span>
        <span class="liq-price">@ $${parseFloat(px).toLocaleString('es-ES', { maximumFractionDigits: 4 })}</span>
        <span class="liq-amount">$${fmtNum(usd)}</span>
      `;
      liqFeed.insertBefore(li, liqFeed.firstChild);

      // Limitar items
      while (liqFeed.children.length > MAX_FEED_ITEMS) {
        liqFeed.removeChild(liqFeed.lastChild);
      }
    } catch (_) { }
  };

  hmWs.onerror = () => {
    hmWsBadge.textContent = '⬤ Error';
    hmWsBadge.className = 'hm-ws-badge error';
  };

  hmWs.onclose = () => {
    hmWsBadge.textContent = '⬤ Desconectado';
    hmWsBadge.className = 'hm-ws-badge';
    // Reconnect after 5s
    setTimeout(startLiqWs, 5000);
  };
}

// ════════════════════════════════════════════
//  TAB NAVIGATION
// ════════════════════════════════════════════

document.querySelectorAll('.tab-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    const tab = btn.dataset.tab;
    document.querySelectorAll('.tab-btn').forEach(b => { b.classList.remove('active'); b.setAttribute('aria-selected', 'false'); });
    document.querySelectorAll('.tab-panel').forEach(p => p.classList.remove('active'));
    btn.classList.add('active'); btn.setAttribute('aria-selected', 'true');
    document.getElementById(`tab-${tab}`).classList.add('active');

    if (tab === 'compare' && !window._lastCmpData) loadCompare();
    if (tab === 'heatmap' && !hmKlines) {
      loadHeatmap();
      startLiqWs();
    }
  });
});

// ════════════════════════════════════════════
//  EVENTS + LOADER HIDE
// ════════════════════════════════════════════

symbolSelect.addEventListener('change', () => { currentSymbol = symbolSelect.value; loadSingle(currentSymbol); });
refreshBtn.addEventListener('click', () => loadSingle(currentSymbol));
cmpRefreshBtn.addEventListener('click', () => loadCompare());

const origUpdate = Chart.prototype.update;
Chart.prototype.update = function (...args) {
  origUpdate.apply(this, args);
  const id = this.canvas?.id;
  if (id === 'priceChart') hideLoader(priceLoader);
  if (id === 'volumeChart') hideLoader(volLoader);
  if (id === 'cmpPriceChart') hideLoader(cmpPriceLoader);
  if (id === 'cmpVolChart') hideLoader(cmpVolLoader);
};

// Events Indicators
document.querySelectorAll('.indicator-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    const ind = btn.dataset.ind;
    activeIndicators[ind] = !activeIndicators[ind];
    btn.classList.toggle('active', activeIndicators[ind]);

    if (lastPriceData) {
      buildPriceChart(lastPriceData.labels, lastPriceData.prices);
    }
  });
});

// Resize handler para el heatmap
window.addEventListener('resize', () => {
  if (hmGrid) renderHeatmap(hmGrid);
});

// ════════════════════════════════════════════
//  INIT
// ════════════════════════════════════════════

renderCmpPairs();
updateAddBtn();
setupHmOverlay();
loadSingle(currentSymbol);
