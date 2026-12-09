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
window.actualizacion = {
  estado: () => ipcRenderer.invoke("upd-estado"),
  version: () => ipcRenderer.invoke("upd-version"),
  comprobar: () => ipcRenderer.invoke("upd-comprobar"),
  instalar: () => ipcRenderer.invoke("upd-instalar"),
  onCambio: (cb) => { try { ipcRenderer.on("upd:estado", (e, s) => { try { cb(s); } catch {} }); } catch {} },
};

// Puente de diagnóstico: errores de la ventana quedan en app.log
window.addEventListener("error", (e) => {
  try { ipcRenderer.invoke("ui-error", String((e && e.message) || e)); } catch {}
});
window.addEventListener("unhandledrejection", (e) => {
  try { ipcRenderer.invoke("ui-error", "rechazo: " + String((e && e.reason && (e.reason.message || e.reason)) || e)); } catch {}
});

// Insignia de conexión en la pantalla de login: a qué servidor estás conectado.
// IMPORTANTE: debe ser idempotente (no tocar el DOM si nada cambió) o el
// observador se re-dispara a sí mismo en bucle infinito y congela la ventana.
var ultimoBadge = null; // null | "off" | "on:<host>"
function ponerInsigniaConexion() {
  try {
    var login = document.getElementById("login-screen");
    var clave;
    if (!login || login.classList.contains("hidden") || location.protocol === "file:") clave = "off";
    else {
      var host = (location && location.host) || "";
      if (!host) clave = "off";
      else {
        var local = /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host);
        clave = "on:" + (local ? "este equipo" : host);
      }
    }
    if (clave === ultimoBadge) return; // sin cambios: no tocar el DOM
    ultimoBadge = clave;
    var b = document.getElementById("insignia-conexion");
    if (clave === "off") { if (b) b.remove(); return; }
    if (!b) {
      b = document.createElement("div");
      b.id = "insignia-conexion";
      b.style.cssText = "position:fixed;right:12px;bottom:12px;z-index:999;background:#1a7f37;color:#fff;padding:6px 12px;border-radius:20px;font-size:13px;font-weight:bold;box-shadow:0 2px 8px rgba(0,0,0,.2)";
      document.body.appendChild(b);
    }
    b.textContent = "🟢 Conectado: " + clave.slice(3);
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
  ponerInsigniaConexion();
  try {
    new MutationObserver(programarActualizacion).observe(document.documentElement,
      { childList: true, subtree: true, attributes: true, attributeFilter: ["class"] });
  } catch {}
});
