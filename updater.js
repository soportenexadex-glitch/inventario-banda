// Auto-actualización sin dependencias: comprueba el último release de GitHub,
// descarga el Setup y lo deja listo para instalación silenciosa al reiniciar.
const fs = require("fs");
const path = require("path");
const stream = require("stream");
const { promisify } = require("util");

function compararVersiones(a, b) {
  const pa = String(a || "").split(".").map(x => parseInt(x, 10) || 0);
  const pb = String(b || "").split(".").map(x => parseInt(x, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] || 0) - (pb[i] || 0);
    if (d !== 0) return d > 0 ? 1 : -1;
  }
  return 0;
}

async function comprobar(apiUrl, actual, sabor) {
  // Mensajes para el usuario: neutros (nunca se nombra el proveedor).
  // El detalle técnico viaja en err.detalle y lo registra el proceso principal.
  let r = null;
  try {
    r = await fetch(apiUrl, {
      headers: { "User-Agent": "InventarioBanda", "Accept": "application/vnd.github+json" },
      signal: AbortSignal.timeout(15000),
    });
  } catch (e) {
    const err = new Error("Sin conexión con el servidor de actualizaciones");
    err.detalle = "red: " + (e && e.cause ? String(e.cause) : String((e && e.message) || e));
    throw err;
  }
  if (!r.ok) {
    const err = new Error("Sin conexión con el servidor de actualizaciones");
    err.detalle = "HTTP " + r.status;
    throw err;
  }
  const d = await r.json().catch(() => ({}));
  const version = String(d.tag_name || d.name || "").trim().replace(/^v/i, "");
  if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error("respuesta sin versión válida");
  const assets = (d.assets || []).filter(a => /setup.*\.exe$/i.test(a.name || ""));
  // Cada sabor descarga SU instalador (hay uno de servidor y otro de cliente)
  const asset = sabor === "cliente"
    ? assets.find(a => !/servidor/i.test(a.name))
    : assets.find(a => /servidor/i.test(a.name));
  const elegido = asset || (!sabor ? assets[0] : null) || {};
  return {
    hay: compararVersiones(version, actual) > 0,
    version,
    notas: String(d.body || "").slice(0, 2000),
    setupUrl: elegido.browser_download_url || null,
    tamano: elegido.size || 0,
  };
}

async function descargar(url, destino, onProgreso) {
  let r = null;
  try {
    r = await fetch(url, { headers: { "User-Agent": "InventarioBanda" }, signal: AbortSignal.timeout(60000) });
  } catch (e) {
    const err = new Error("No se pudo descargar la actualización");
    err.detalle = "red: " + (e && e.cause ? String(e.cause) : String((e && e.message) || e));
    throw err;
  }
  if (!r.ok || !r.body) {
    const err = new Error("No se pudo descargar la actualización");
    err.detalle = "HTTP " + (r && r.status);
    throw err;
  }
  const total = Number(r.headers.get("content-length")) || 0;
  await fs.promises.mkdir(path.dirname(destino), { recursive: true });
  const f = fs.createWriteStream(destino);
  let hecho = 0;
  const { Readable } = require("stream");
  const contar = new (require("stream").Transform)({
    transform(trozo, _enc, cb) {
      hecho += trozo.length;
      try { if (onProgreso) onProgreso(total ? Math.round((hecho / total) * 100) : 0); } catch {}
      cb(null, trozo);
    },
  });
  await promisify(stream.pipeline)(Readable.fromWeb(r.body), contar, f);
  if (total && hecho !== total) { const err = new Error("No se pudo descargar la actualización"); err.detalle = `incompleta (${hecho}/${total})`; throw err; }
  return destino;
}

module.exports = { compararVersiones, comprobar, descargar };
