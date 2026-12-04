// Busca las tasas del BCV y de Binance P2P y actualiza rates.json.
// Lo ejecuta GitHub Actions cada 30 minutos (ver .github/workflows/tasas.yml).
import { readFile, writeFile } from "node:fs/promises";

const UA = { "User-Agent": "Mozilla/5.0 (brecha-ve; +https://github.com)", "Accept": "application/json" };

async function getJSON(url) {
  for (let intento = 1; intento <= 3; intento++) {
    try {
      const r = await fetch(url, { headers: UA, signal: AbortSignal.timeout(15000) });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return await r.json();
    } catch (e) {
      console.warn(`Falló ${url} (intento ${intento}): ${e.message}`);
      if (intento < 3) await new Promise(res => setTimeout(res, 3000 * intento));
    }
  }
  return null;
}

const num = v => { const n = Number(v); return Number.isFinite(n) && n > 0 ? n : null; };

const prev = JSON.parse(await readFile("rates.json", "utf8"));
const [usd, eur, p2p] = await Promise.all([
  getJSON("https://ve.dolarapi.com/v1/dolares/oficial"),
  getJSON("https://ve.dolarapi.com/v1/euros/oficial"),
  getJSON("https://criptoya.com/api/binancep2p/USDT/VES/5"),
]);

const ask = num(p2p?.ask), bid = num(p2p?.bid);
const bcv = num(usd?.promedio), euro = num(eur?.promedio);
if (![bcv, euro, ask, bid].every(v => v !== null)) {
  console.error("Fuentes incompletas: se conservan las tasas y su fecha original.");
  process.exit(1);
}

// Hora de Venezuela (UTC-4) en ISO
const ahora = new Date(Date.now() - 4 * 3600e3).toISOString().slice(0, 19) + "-04:00";
const fechaBCV = String(usd.fechaActualizacion || "").slice(0, 10);
const next = {
  bcv, eur: euro, p2p: (ask + bid) / 2, ask, bid,
  fechaBCV: /^\d{4}-\d{2}-\d{2}$/.test(fechaBCV) ? fechaBCV : prev.fechaBCV,
  actualizado: ahora,
};

// Un punto por hora UTC, sin fabricar datos de horas sin consulta.
const hora = t => Math.floor(Date.parse(t) / 3600000);
const hist = Array.isArray(prev.hist) ? [...prev.hist] : [];
const ultimo = hist[hist.length - 1];
const punto = { t: ahora, bcv: next.bcv, p2p: next.p2p };
if (ultimo && hora(ultimo.t) === hora(ahora)) hist[hist.length - 1] = punto;
else hist.push(punto);
next.hist = hist.slice(-168);

await writeFile("rates.json", JSON.stringify(next, null, 1) + "\n");
const brecha = ((next.p2p / next.bcv - 1) * 100).toFixed(1);
console.log(`BCV ${next.bcv} · EUR ${next.eur} · P2P ${next.p2p} · brecha ${brecha}%`);
