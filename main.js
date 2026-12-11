"use strict";
/* Modo servidor: el backend funciona sin ventana.
   - Arranque normal (doble clic): abre la ventana como siempre.
   - Arranque con "--servidor": solo icono en la bandeja, sin ventana. La ventana
     se abre desde la bandeja o haciendo doble clic en la app (reutiliza el backend).
   Cerrar la ventana (X) vuelve a la bandeja; salir solo desde la bandeja. */
const { app, BrowserWindow, Tray, Menu, ipcMain, dialog } = require("electron");
const path = require("path");
const fs = require("fs");
const os = require("os");
const net = require("net");

function log(...a) { try { fs.appendFileSync(path.join(app.getPath("userData"), "app.log"), new Date().toISOString() + " " + a.join(" ") + "\n"); } catch {} }

/* Diagnóstico: si el proceso muere por una excepción no capturada, que quede en el log */
process.on("uncaughtException", e => { try { log("UNCAUGHT:", (e && e.stack) || e); } catch {} });
process.on("unhandledRejection", e => { try { log("UNHANDLED:", (e && (e.stack || e.message)) || e); } catch {} });

const PUERTO_SERVIDOR = 3000;
const MODO_FONDO = process.argv.includes("--servidor");
/* El instalador de cliente no incluye backend: este equipo solo puede ser cliente */
const SIN_BACKEND = !fs.existsSync(path.join(__dirname, "backend.js"));
const PAGINA_CONFIG = path.join(__dirname, "public", "cliente.html");
const URL_VALIDA = /^https?:\/\/[^\/\s]+(:\d+)?$/;
/* localhost/127.0.0.1 nunca es un central válido: en cliente no hay nada sirviendo ahí */
function esLoopback(s){
  try { return ["localhost", "127.0.0.1", "::1"].includes(new URL(s).hostname.toLowerCase()); }
  catch { return false; }
}
/* Acepta "192.168.1.50", "localhost:3000", "http://..." y normaliza a URL completa */
function normalizarUrl(u) {
  let s = String(u || "").trim().replace(/\s+/g, "").replace(/\/+$/, "");
  if (!s) return "";
  if (!/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(s)) {
    s = s.includes(":") ? "http://" + s : "http://" + s + ":3000";
  } else if (/^http:\/\/[^/:]+$/.test(s)) {
    s = s + ":3000";
  }
  return s;
}
function leerJsonSinBOM(f){
  try {
    return JSON.parse(fs.readFileSync(f, "utf8").trim());
  } catch { return null; }
}
/* Icono: empaquetado vive fuera del asar (extraResources), en desarrollo junto al código */
function rutaIcono(){
  const cands = [
    path.join(process.resourcesPath || "", "build", "icon.ico"),
    path.join(__dirname, "build", "icon.ico"),
  ];
  for (const c of cands) { try { if (c && fs.existsSync(c)) return c; } catch {} }
  return path.join(__dirname, "build", "icon.ico");
}

/* ¿Es nuestro backend el que responde en ese puerto? */
async function nuestroBackend(port) {
  return nuestroBackendUrl(`http://127.0.0.1:${port}`);
}
async function nuestroBackendUrl(base) {
  try {
    const r = await fetch(base.replace(/\/+$/, "") + "/api/health", {signal: AbortSignal.timeout(10000)});
    if (!r.ok) return false;
    const d = await r.json().catch(() => null);
    return !!(d && d.app === "inventario-banda");
  } catch { return false; }
}

function puertoOcupado(port) {
  return new Promise((resolve) => {
    const s = net.createServer();
    s.once("error", () => resolve(true));
    s.once("listening", () => s.close(() => resolve(false)));
    s.listen(port, "127.0.0.1");
  });
}

function freePort(start) {
  return new Promise((resolve) => {
    const tryPort = (p) => {
      const s = net.createServer();
      s.once("error", () => tryPort(p + 1));
      s.once("listening", () => s.close(() => resolve(p)));
      s.listen(p, "127.0.0.1");
    };
    tryPort(start);
  });
}

async function waitServer(url, tries = 120) {
  for (let i = 0; i < tries; i++) {
    try {
      const r = await fetch(url);
      if (r.ok) return true;
    } catch {}
    await new Promise(r => setTimeout(r, 250));
  }
  return false;
}

let win = null;
let tray = null;
let saliendo = false;
let backendMod = null;
let ventanaMostrada = false; // true en cuanto se muestra alguna ventana
let puerto = PUERTO_SERVIDOR;
let baseUrl = `http://127.0.0.1:${PUERTO_SERVIDOR}/`;
let mostrarConfig = false;
let paginaBackend = null; // última página de backend cargada (para "Volver")
let esCliente = false; // true: este equipo solo muestra el central, no gestiona base propia

function leerClienteArchivo(dataDir) {
  const j = leerJsonSinBOM(path.join(dataDir, "cliente.json"));
  const s = normalizarUrl(String(j?.servidor || ""));
  return URL_VALIDA.test(s) ? s : null;
}
function escribirClienteArchivo(dataDir, servidor) {
  fs.mkdirSync(dataDir, { recursive: true });
  fs.writeFileSync(path.join(dataDir, "cliente.json"), JSON.stringify({ servidor }));
}

function crearVentana() {
  win = new BrowserWindow({
    width: 1400, height: 900,
    autoHideMenuBar: true,
    title: "Inventario Banda",
    icon: rutaIcono(),
    backgroundColor: "#f4efe4",
    show: false,
    webPreferences: { preload: path.join(__dirname, "preload.js") },
  });
  // Cerrar (X) vuelve a la bandeja para no apagar el servidor; salir solo desde la bandeja
  win.on("close", (e) => {
    if (!saliendo) { e.preventDefault(); try { win.hide(); } catch {} }
  });
  win.on("closed", () => { win = null; });
  return win;
}

async function abrirVentana() {
  try {
    if (!win) {
      crearVentana();
      if (mostrarConfig) await win.loadFile(PAGINA_CONFIG);
      else { await win.loadURL(baseUrl); paginaBackend = baseUrl; }
    }
    if (win.isMinimized()) win.restore();
    win.show(); win.focus();
    ventanaMostrada = true;
  } catch (e) { log("ERROR abrir ventana:", e && e.message); }
}
async function mostrarConfiguracion() {
  mostrarConfig = true;
  if (!win) crearVentana();
  try { await win.loadFile(PAGINA_CONFIG); } catch (e) { log("ERROR config:", e && e.message); }
  try { if (win.isMinimized()) win.restore(); win.show(); win.focus(); ventanaMostrada = true; } catch {}
}

function actualizarBandeja() {
  if (!tray) return;
  try {
    const etiqueta = !esCliente ? "Inventario Banda (servidor activo)"
      : (mostrarConfig ? "Inventario Banda (cliente, sin conexión)" : ("Inventario Banda (cliente de " + String(baseUrl || "").replace(/\/+$/, "") + ")"));
    tray.setToolTip(etiqueta);
    tray.setContextMenu(Menu.buildFromTemplate([
      {label: "Abrir Inventario Banda", click: abrirVentana},
      {type: "separator"},
      esCliente ? {label: "Salir", click: salirDefinitivo}
                : {label: "Salir (apaga el servidor)", click: salirDefinitivo},
    ]));
  } catch (e) { log("AVISO tray:", e && e.message); }
}
function crearBandeja() {
  if (tray) { actualizarBandeja(); return; }
  try {
    tray = new Tray(rutaIcono());
    actualizarBandeja();
    tray.on("click", abrirVentana);
  } catch (e) { log("AVISO tray:", e && e.message); }
}

/* Salida garantizada: cierra backend y base, y fuerza el fin aunque algo se atasque */
function salirDefinitivo() {
  if (saliendo) { try { app.exit(0); } catch {} return; }
  saliendo = true;
  try { if (intervaloReintento) clearInterval(intervaloReintento); } catch {}
  setTimeout(() => { try { app.exit(0); } catch { try { process.exit(0); } catch {} } }, 2500);
  (async () => {
    try { if (tray) tray.destroy(); } catch {}
    try { if (backendMod && typeof backendMod.cerrar === "function") await backendMod.cerrar(); } catch (e) { log("AVISO cierre backend:", e && e.message); }
    try { app.quit(); } catch {}
  })();
}

/* ---------- Auto-actualización (GitHub releases, instalación silenciosa) ---------- */
let upd = { comprobando: false, disponible: null, descargando: false, progreso: 0, listo: false, archivo: null, error: null, versionActual: "" };
function repoUpdateCfg() {
  try {
    if (process.env.ANABEL_UPDATE_REPO) {
      const [owner, repo] = String(process.env.ANABEL_UPDATE_REPO).split("/");
      if (owner && repo) return { owner, repo };
    }
    const u = require("./package.json").updateRepo;
    if (u && u.owner && u.repo && !String(u.owner).includes("TU-")) return u;
  } catch {}
  return null;
}
function urlUpdateCfg(repo) {
  if (process.env.ANABEL_UPDATE_URL) return process.env.ANABEL_UPDATE_URL;
  return `https://api.github.com/repos/${repo.owner}/${repo.repo}/releases/latest`;
}
function updEmitir() {
  try {
    const { comprobando, disponible, descargando, progreso, listo, error } = upd;
    if (win && !win.isDestroyed()) win.webContents.send("upd:estado", { comprobando, disponible, descargando, progreso, listo, error, actual: upd.versionActual });
  } catch {}
}
async function updComprobar() {
  if (!app.isPackaged) { log("Updater: omitido en desarrollo"); return { ok: false, motivo: "dev" }; }
  const repo = repoUpdateCfg();
  if (!repo && !process.env.ANABEL_UPDATE_URL) { log("Updater: sin repo configurado"); return { ok: false, motivo: "sin-repo" }; }
  if (upd.comprobando || upd.descargando || upd.listo) return { ok: true };
  upd.comprobando = true; upd.error = null; updEmitir();
  try {
    const { comprobar } = require("./updater.js");
    const res = await comprobar(urlUpdateCfg(repo), upd.versionActual, SIN_BACKEND ? "cliente" : "servidor");
    if (!res.hay || !res.setupUrl) {
      if (res.hay && !res.setupUrl) { upd.error = "Hay versión nueva pero sin instalador publicado"; log("Updater:", upd.error); }
      else log("Updater: sin novedades");
    } else {
      // Con ventana: solo avisar, la descarga la pide el usuario.
      // Sin ventana (servidor en segundo plano): descargar e instalar solo.
      upd.disponible = res.version;
      upd.setupUrl = res.setupUrl;
      if (!ventanaMostrada) {
        log("Updater: disponible versión", res.version, "(sin ventana: descargando solo)");
        upd.comprobando = false; updEmitir();
        await updDescargar();
        return { ok: true };
      }
      log("Updater: disponible versión", res.version, "(pendiente de descarga)");
    }
  } catch (e) { upd.error = (e && e.message) || "error"; log("Updater error:", upd.error, e && e.detalle ? ("[" + e.detalle + "]") : ""); }
  upd.comprobando = false; updEmitir();
  return { ok: true };
}
/* Un clic: descarga y al terminar instala solo (reinicia la app) */
async function updActualizar() {
  if (upd.descargando) return { ok: true };
  if (!upd.disponible) return { ok: false, error: "No hay actualización pendiente" };
  if (!upd.listo) {
    const r = await updDescargar();
    if (!r.ok) return r;
  }
  return updInstalar({ avisar: false });
}
async function updDescargar() {
  if (upd.listo || upd.descargando || !upd.disponible || !upd.setupUrl) return { ok: false };
  upd.descargando = true; upd.error = null; upd.progreso = 0; updEmitir();
  try {
    const { descargar } = require("./updater.js");
    const dir = path.join(os.tmpdir(), "inventario-banda-update");
    fs.mkdirSync(dir, { recursive: true });
    const destino = path.join(dir, `Inventario Banda Setup ${upd.disponible}.exe`);
    if (fs.existsSync(destino)) { upd.listo = true; upd.archivo = destino; }
    else {
      await descargar(upd.setupUrl, destino, (p) => { upd.progreso = p; updEmitir(); });
      upd.listo = true; upd.archivo = destino;
    }
    log("Updater: lista versión", upd.disponible);
  } catch (e) { upd.error = (e && e.message) || "error"; log("Updater error:", upd.error, e && e.detalle ? ("[" + e.detalle + "]") : ""); }
  upd.descargando = false; updEmitir();
  return { ok: true };
}
async function updInstalar({ avisar } = {}) {
  if (!upd.listo || !upd.archivo || !fs.existsSync(upd.archivo)) return { ok: false, error: "No hay actualización descargada" };
  try {
    if (avisar && !MODO_FONDO && win && !win.isDestroyed()) {
      await dialog.showMessageBox(win, { type: "info", title: "Actualizando", message: `Instalando la versión ${upd.disponible}...`, detail: "La app se cerrará y se actualizará sola. No tienes que pulsar nada.", buttons: ["Vale"] });
    }
  } catch {}
  try { if (intervaloReintento) clearInterval(intervaloReintento); } catch {}
  try { if (tray) tray.destroy(); } catch {}
  try { if (backendMod && typeof backendMod.cerrar === "function") await backendMod.cerrar(); } catch (e) { log("AVISO cierre backend:", e && e.message); }
  const exeActual = app.getPath("exe");
  try {
    // El instalador corre 4 s después: tiempo de sobra para que este proceso termine.
    // Al acabar, se vuelve a abrir la app sola (sin asistente y sin tocar nada).
    // Se usa un .bat: pasar una orden con comillas a cmd desde Node las rompe.
    const bat = path.join(os.tmpdir(), "inventario-banda-instalar.bat");
    fs.writeFileSync(bat, [
      "@echo off",
      "ping -n 5 127.0.0.1 >nul",
      `"${upd.archivo}" /S`,
      "ping -n 10 127.0.0.1 >nul",
      `start "" "${exeActual}"`,
      "",
    ].join("\r\n"), "latin1");
    require("child_process").spawn("cmd", ["/c", bat], { detached: true, stdio: "ignore", windowsHide: true }).unref();
  } catch (e) { log("Updater instalar error:", e && e.message); return { ok: false, error: "No se pudo lanzar" }; }
  setTimeout(() => { try { app.exit(0); } catch {} }, 800);
  return { ok: true };
}

function registrarIPC(dataDir) {
  ipcMain.handle("cli-get", () => ({ servidor: leerClienteArchivo(dataDir), puedeVolver: !!paginaBackend }));
  ipcMain.handle("cli-probar", async (e, url) => {
    const s = normalizarUrl(url);
    if (!URL_VALIDA.test(s)) return { ok: false, error: "Dirección no válida (ej. 192.168.1.50 o http://192.168.1.50:3000)" };
    if (esLoopback(s)) return { ok: false, error: "Apunta a este mismo equipo (localhost). Usa la IP de red del servidor." };
    return (await nuestroBackendUrl(s)) ? { ok: true } : { ok: false, error: "Ese servidor no responde." };
  });
  ipcMain.handle("cli-set", async (e, url) => {
    const s = normalizarUrl(url);
    if (!URL_VALIDA.test(s)) return { ok: false, error: "Dirección no válida (ej. 192.168.1.50 o http://192.168.1.50:3000)" };
    if (esLoopback(s)) return { ok: false, error: "Apunta a este mismo equipo (localhost). Usa la IP de red del servidor." };
    if (!(await nuestroBackendUrl(s))) return { ok: false, error: "Ese servidor no responde. Comprueba la dirección." };
    try { escribirClienteArchivo(dataDir, s); } catch { return { ok: false, error: "No se pudo guardar." }; }
    baseUrl = s + "/";
    mostrarConfig = false;
    esCliente = true; actualizarBandeja();
    if (!win) crearVentana();
    try { await win.loadURL(baseUrl); } catch { return { ok: false, error: "Guardado, pero no se pudo cargar." }; }
    paginaBackend = baseUrl;
    log("Modo cliente activo:", baseUrl);
    return { ok: true };
  });
  ipcMain.handle("cli-retry", async () => {
    const c = leerClienteArchivo(dataDir);
    if (!c) return { ok: false, error: "No hay servidor configurado." };
    if (!(await nuestroBackendUrl(c))) return { ok: false, error: "Sigue sin conexión." };
    baseUrl = c + "/";
    mostrarConfig = false;
    esCliente = true; actualizarBandeja();
    if (!win) crearVentana();
    try { await win.loadURL(baseUrl); } catch { return { ok: false, error: "No se pudo cargar." }; }
    paginaBackend = baseUrl;
    return { ok: true };
  });
  ipcMain.handle("cli-volver", async () => {
    if (!paginaBackend) return { ok: false };
    mostrarConfig = false;
    baseUrl = paginaBackend;
    if (!win) crearVentana();
    try { await win.loadURL(baseUrl); } catch { return { ok: false }; }
    return { ok: true };
  });
  ipcMain.handle("cli-abrir", async () => { await mostrarConfiguracion(); return { ok: true }; });
  ipcMain.handle("ui-error", async (e, msg) => { log("UI-ERROR:", String(msg || "").slice(0, 500)); return { ok: true }; });
  ipcMain.handle("upd-estado", () => {
    const { comprobando, disponible, descargando, progreso, listo, error } = upd;
    return { comprobando, disponible, descargando, progreso, listo, error, actual: upd.versionActual };
  });
  ipcMain.handle("upd-version", () => ({ version: upd.versionActual }));
  ipcMain.handle("upd-comprobar", async () => updComprobar());
  ipcMain.handle("upd-actualizar", async () => updActualizar());
  ipcMain.handle("upd-instalar", async () => updInstalar({ avisar: true }));
}

let intervaloReintento = null;
function reintentoFondo(cliente) {
  if (intervaloReintento) clearInterval(intervaloReintento);
  intervaloReintento = setInterval(async () => {
    if (await nuestroBackendUrl(cliente)) {
      clearInterval(intervaloReintento); intervaloReintento = null;
      baseUrl = cliente + "/";
      mostrarConfig = false;
      log("Modo cliente activo (tras reintento):", baseUrl);
    }
  }, 60000);
}

async function start() {
  await app.whenReady();
  const gotLock = app.requestSingleInstanceLock();
  if (!gotLock) { app.quit(); return; }
  app.on("second-instance", abrirVentana);

  const dataDir = path.join(app.getPath("userData"), "datos");
  try { fs.mkdirSync(dataDir, { recursive: true }); } catch {}
  process.env.ANABEL_DATA = dataDir;
  process.env.ANABEL_EXE = app.getPath("exe");
  registrarIPC(dataDir);
  upd.versionActual = app.getVersion();
  // Comprobar actualización al arrancar y cada 6 h (también en modo cliente: el programa se actualiza igual)
  setTimeout(() => updComprobar().catch(() => {}), 20000);
  setInterval(() => updComprobar().catch(() => {}), 6 * 3600 * 1000);

  // Modo cliente estricto: con servidor configurado NUNCA se usa la base local
  const cliente = leerClienteArchivo(dataDir);
  let hayArchivoCliente = false;
  try { hayArchivoCliente = fs.existsSync(path.join(dataDir, "cliente.json")); } catch {}
  if (cliente) {
    log("Modo cliente: probando", cliente);
    if (await nuestroBackendUrl(cliente)) {
      baseUrl = cliente + "/";
      mostrarConfig = false;
      esCliente = true;
      crearBandeja();
      log("Modo cliente activo:", baseUrl);
      if (!MODO_FONDO) await abrirVentana();
      app.on("window-all-closed", () => {});
      return;
    }
    log("AVISO: servidor central no accesible, mostrando configuración (sin base local)");
    mostrarConfig = true;
    crearBandeja();
    if (!MODO_FONDO) await mostrarConfiguracion();
    else reintentoFondo(cliente);
    app.on("window-all-closed", () => {});
    return;
  }
  if (hayArchivoCliente) {
    // Hay cliente.json pero ilegible o sin URL válida: a configurar, nunca a local
    log("AVISO: cliente.json inválido, mostrando configuración (sin base local)");
    mostrarConfig = true;
    crearBandeja();
    if (!MODO_FONDO) await mostrarConfiguracion();
    app.on("window-all-closed", () => {});
    return;
  }
  if (SIN_BACKEND) {
    // Instalador de cliente: este equipo no tiene backend propio
    esCliente = true;
    log("Modo cliente (sin backend propio)");
    mostrarConfig = true;
    crearBandeja();
    if (!MODO_FONDO) await mostrarConfiguracion();
    app.on("window-all-closed", () => {});
    return;
  }

  if (await nuestroBackend(PUERTO_SERVIDOR)) {
    log("Reutilizando backend del modo servidor en puerto", PUERTO_SERVIDOR);
  } else if (!(await puertoOcupado(PUERTO_SERVIDOR))) {
    process.env.PORT = String(PUERTO_SERVIDOR);
    if (!SIN_BACKEND) {
      try {
        backendMod = require("./backend.js");
      } catch (e) {
        log("ERROR backend:", e && e.message);
      }
    }
  } else {
    // El 3000 lo ocupa otro programa: modo solo-local en otro puerto
    puerto = await freePort(PUERTO_SERVIDOR + 1);
    process.env.PORT = String(puerto);
    log("AVISO: puerto 3000 ocupado por otro programa, modo solo-local en", puerto);
    if (!SIN_BACKEND) {
      try {
        backendMod = require("./backend.js");
      } catch (e) {
        log("ERROR backend:", e && e.message);
      }
    }
  }

  app.on("will-quit", (e) => {
    if (saliendo) return; // ya estamos saliendo: dejar continuar
    e.preventDefault();
    salirDefinitivo();
  });

  crearBandeja();
  baseUrl = `http://127.0.0.1:${puerto}/`;
  log(MODO_FONDO ? "Modo fondo: servidor sin ventana en" : "Esperando backend en", baseUrl);
  const ok = await waitServer(`http://127.0.0.1:${puerto}/api/health`);
  if (!ok) log("AVISO: backend no respondió a tiempo");
  if (!MODO_FONDO) await abrirVentana();
  app.on("window-all-closed", () => {});
}

start().catch(e => { log("FATAL:", e && e.message); app.quit(); });
