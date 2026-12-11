// Puente entre la pantalla de configuración y el proceso principal.
// No requiere backend ni login: es el ajuste del propio equipo.
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("ajustesServidor", {
  get: () => ipcRenderer.invoke("cli-get"),
  probar: (url) => ipcRenderer.invoke("cli-probar", url),
  guardar: (url) => ipcRenderer.invoke("cli-set", url),
  reintentar: () => ipcRenderer.invoke("cli-retry"),
  volver: () => ipcRenderer.invoke("cli-volver"),
  abrir: () => ipcRenderer.invoke("cli-abrir"),
});

// Actualizaciones: estado, comprobación manual e instalación (solo app instalada)
// OJO: con contextIsolation hay que usar contextBridge; asignar window.actualizacion
// directamente deja el puente invisible para la página (por eso no salía el aviso).
contextBridge.exposeInMainWorld("actualizacion", {
  estado: () => ipcRenderer.invoke("upd-estado"),
  version: () => ipcRenderer.invoke("upd-version"),
  comprobar: () => ipcRenderer.invoke("upd-comprobar"),
  actualizar: () => ipcRenderer.invoke("upd-actualizar"),
  instalar: () => ipcRenderer.invoke("upd-instalar"),
  onCambio: (cb) => { try { ipcRenderer.on("upd:estado", (e, s) => { try { cb(s); } catch {} }); } catch {} },
});

// Puente de diagnóstico: errores de la ventana quedan en app.log
window.addEventListener("error", (e) => {
  try { ipcRenderer.invoke("ui-error", String((e && e.message) || e)); } catch {}
});
window.addEventListener("unhandledrejection", (e) => {
  try { ipcRenderer.invoke("ui-error", "rechazo: " + String((e && e.reason && (e.reason.message || e.reason)) || e)); } catch {}
});

// Insignia persistente abajo a la derecha: a qué estás conectado y versión de ambos.
// IMPORTANTE: debe ser idempotente (no tocar el DOM si nada cambió) o el
// observador se re-dispara a sí mismo en bucle infinito y congela la ventana.
var ultimoBadge = null; // null | "off" | texto visible
var verApp = "", verSrv = "";
function pedirVersiones() {
  try {
    ipcRenderer.invoke("upd-version").then(function (r) {
      var v = (r && r.version) ? String(r.version) : "";
      if (v && v !== verApp) { verApp = v; programarActualizacion(); }
    }).catch(function () {});
  } catch {}
  try {
    if (location.protocol === "file:") return;
    fetch(location.origin + "/api/health").then(function (r) { return r.json().catch(function () { return null; }); }).then(function (d) {
      var v = "";
      if (d) v = d.version ? String(d.version) : (d.app === "inventario-banda" ? "?" : "");
      if (v && v !== verSrv) { verSrv = v; programarActualizacion(); }
    }).catch(function () {});
  } catch {}
}
function textoInsignia() {
  if (location.protocol === "file:") return null;
  var host = (location && location.host) || "";
  if (!host) return null;
  var local = /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host);
  var h = local ? "este equipo" : host;
  var v = (verApp && verSrv && verApp !== verSrv) ? ("app v" + verApp + " · srv v" + verSrv)
    : ("v" + (verSrv || verApp || "?"));
  return "🟢 " + h + " · " + v;
}
function ponerInsigniaConexion() {
  try {
    var clave = textoInsignia();
    if (clave === ultimoBadge) return; // sin cambios: no tocar el DOM
    ultimoBadge = clave;
    var b = document.getElementById("insignia-conexion");
    if (!clave) { if (b) b.remove(); return; }
    if (!b) {
      b = document.createElement("div");
      b.id = "insignia-conexion";
      b.style.cssText = "position:fixed;right:18px;bottom:18px;z-index:999;background:rgba(22,17,31,.94);color:#e9e4f2;border:1px solid rgba(255,255,255,.13);padding:7px 13px;border-radius:999px;font-size:12px;font-weight:600;letter-spacing:.01em;box-shadow:0 8px 26px rgba(5,4,10,.32);cursor:pointer;backdrop-filter:blur(6px)";
      b.title = "Actualizaciones: pulsa para comprobar";
      b.onclick = function(){ try { window.dispatchEvent(new CustomEvent("upd:abrir")); } catch {} };
      document.body.appendChild(b);
    }
    b.textContent = clave;
  } catch {}
}
function ponerEngranaje() {
  try {
    if (document.getElementById("btn-engranaje-servidor")) return;
    const login = document.getElementById("login-screen");
    const card = document.querySelector("#login-screen .login-card");
    if (!login || !card || login.classList.contains("hidden")) return;
    const b = document.createElement("button");
    b.id = "btn-engranaje-servidor";
    b.className = "ghost small";
    b.textContent = "⚙️ Servidor";
    b.style.cssText = "margin-top:8px";
    b.onclick = () => ipcRenderer.invoke("cli-abrir");
    card.appendChild(b);
  } catch {}
}
// El observador se limita a 1 pasada cada 150 ms: ni en el peor caso puede saturar.
var obsProgramado = false;
function programarActualizacion() {
  if (obsProgramado) return;
  obsProgramado = true;
  setTimeout(function(){
    obsProgramado = false;
    ponerEngranaje();
    ponerInsigniaConexion();
  }, 150);
}
window.addEventListener("DOMContentLoaded", () => {
  ponerEngranaje();
  pedirVersiones();
  ponerInsigniaConexion();
  try { setInterval(pedirVersiones, 5 * 60 * 1000); } catch {}
  try {
    new MutationObserver(programarActualizacion).observe(document.documentElement,
      { childList: true, subtree: true, attributes: true, attributeFilter: ["class"] });
  } catch {}
});
