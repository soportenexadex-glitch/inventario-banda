/* Inventario Banda — cliente contra servidor (Express + SQLite) */
"use strict";

/* Las tallas y columnas vienen del servidor (panel admin → campos). */

const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
const esc = s => String(s ?? "").replace(/[&<>"']/g, c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));

let ME = null, MIEMBROS = [], STOCK = {}, EVENTOS = [], USERS = [], PROPS = [], ROLES = [], ENTREGAS = [], MATERIAL = [], NOTIFS = [];
let CONFIG = {}, CAMPOS = [];
const NO_FIS = ["S/N","POR MEDIR"];
const campoPorClave = k => CAMPOS.find(c=>c.clave===k);
function shade(hex, amt){
  const n = hex.replace("#","");
  if (!/^[0-9a-fA-F]{6}$/.test(n)) return hex;
  const v = i => Math.max(0, Math.min(255, parseInt(n.slice(i,i+2),16) + amt));
  return "#" + [0,2,4].map(i=>v(i).toString(16).padStart(2,"0")).join("");
}
function applyConfig(){
  const st = document.documentElement.style;
  st.setProperty("--primary", CONFIG.color_primario || "#5b21b6");
  st.setProperty("--primary-d", shade(CONFIG.color_primario || "#5b21b6", -30));
  st.setProperty("--gold", CONFIG.color_dorado || "#b98a1c");
  st.setProperty("--bg", CONFIG.color_fondo || "#f4efe4");
  const brandName = CONFIG.brand_name || "Inventario Banda";
  const names = {inventario:CONFIG.tab_inventario||"Inventario", stock:CONFIG.tab_stock||"Stock y Totales",
    calendario:CONFIG.tab_eventos||"Eventos", admin:CONFIG.tab_admin||"Admin Panel"};
  for (const [k,v] of Object.entries(names)){
    const el = document.querySelector(`[data-tabname="${k}"]`);
    if (el) el.textContent = v;
  }
  const brand = document.querySelector(".brand span");
  if (brand) brand.textContent = brandName;
  document.querySelectorAll(".auth-brand span").forEach(el => { el.textContent = brandName; });
  const loginBrand = document.querySelector("#login-brand");
  if (loginBrand) loginBrand.textContent = brandName;
  document.title = names.inventario + " — " + brandName;
  const pageTitle = document.querySelector("#page-title");
  if (pageTitle) pageTitle.textContent = brandName;
}
const token = () => localStorage.getItem("bandaToken");

async function api(path, opts={}){
  const ctrl = new AbortController();
  const timer = setTimeout(() => { try { ctrl.abort("timeout"); } catch {} }, 30000);
  try {
    const r = await fetch(path, {
      ...opts,
      signal: opts.signal || ctrl.signal,
      headers: {"Content-Type":"application/json", ...(token()?{Authorization:"Bearer "+token()}:{}), ...(opts.headers||{})},
      body: opts.body ? JSON.stringify(opts.body) : undefined,
    });
    const data = await r.json().catch(()=>({}));
    if (!r.ok) throw new Error(data.error || ("Error "+r.status));
    return data;
  } catch(e){
    if (e && (e.name === "AbortError" || e === "timeout" || String(e).includes("timeout"))) throw new Error("Sin respuesta del servidor (revisa la conexión)");
    throw e;
  } finally { clearTimeout(timer); }
}

/* ---------- Auth ---------- */
async function refreshAuth(){
  try {
    if (!token()) throw 0;
    const {user} = await api("/api/me");
    ME = user;
  } catch { ME = null; localStorage.removeItem("bandaToken"); }
  $("#login-screen").classList.toggle("hidden", !!ME);
  $("#app").classList.toggle("hidden", !ME);
  if (firmaToken){
    // Enlace público de firma: se muestra solo la pantalla de firma, sin login ni app
    $("#login-screen").classList.add("hidden");
    $("#app").classList.add("hidden");
    showScreen("#firmar-screen");
    initFirmaPublica(firmaToken);
    return;
  }
  if (resetToken){
    // Enlace de recuperación: solo la pantalla de cambio, sin login ni app
    $("#login-screen").classList.add("hidden");
    $("#app").classList.add("hidden");
    mostrarReset();
    return;
  }
  if (ME){
    const rolActual = $("#current-rol");
    if (rolActual) {
      $("#current-user").textContent = ME.nombre || ME.username;
      rolActual.textContent = ME.rol || "";
    } else {
      // Diseño v1: nombre y rol en la misma línea
      $("#current-user").textContent = `👤 ${ME.nombre || ME.username} (${ME.rol})`;
    }
    const av = $("#current-avatar");
    if (ME.foto) { av.src = ME.foto; av.classList.remove("hidden"); } else { av.removeAttribute("src"); av.classList.add("hidden"); }
    const admin = ME.rol === "admin";
    $("#tabbtn-admin").classList.toggle("hidden", !admin);
    // Mostrar solo las pestañas que el rol puede ver
    const puedeVer = p => admin || (ME.permisos_dinamicos || []).includes(p);
    const tabsVisibles = [
      ["inventario", "inventario.ver"],
      ["trajes", "inventario.ver"],
      ["justificantes", "inventario.ver"],
      ["stock", "stock.ver"],
      ["material", "stock.ver"],
      ["calendario", "eventos.ver"],
    ];
    let primera = null;
    for (const [t, p] of tabsVisibles) {
      const ver = puedeVer(p);
      document.querySelector(`.tabs button[data-tab="${t}"]`).classList.toggle("hidden", !ver);
      if (ver && !primera) primera = t;
    }
    $("#tabbtn-misprops").classList.toggle("hidden", admin || !puedeVer("eventos.ver"));
    $$(".tabs button").forEach(x=>x.classList.remove("active"));
    $$(".tab-panel").forEach(p=>p.classList.add("hidden"));
    if (primera) {
      const btnPrimera = document.querySelector(`.tabs button[data-tab="${primera}"]`);
      btnPrimera.classList.add("active");
      $("#tab-"+primera).classList.remove("hidden");
      setPageHeader(btnPrimera);
    }
    await reloadAll();
  }
}
$("#btn-login").onclick = async () => {
  try {
    const d = await api("/api/login", {method:"POST", body:{username:$("#login-user").value.trim(), password:$("#login-pass").value}});
    localStorage.setItem("bandaToken", d.token);
    $("#login-error").textContent = ""; $("#login-pass").value = "";
    await refreshAuth();
  } catch(e){ $("#login-error").textContent = e.message; }
};
$("#login-pass")?.addEventListener("keydown", e => { if (e.key==="Enter") $("#btn-login").click(); });
$("#btn-refrescar-login")?.addEventListener("click", () => location.reload());
$("#btn-logout").onclick = () => {
  // Primero se suelta la sesión en pantalla (nunca espera al servidor)...
  const t = token();
  try { localStorage.removeItem("bandaToken"); } catch {}
  ME = null;
  refreshAuth().catch(()=>{});
  // ...y después se avisa al servidor en segundo plano
  if (t) api("/api/logout", {method:"POST"}).catch(()=>{});
};
/* ----- Aviso de actualización abajo a la IZQUIERDA (en todas las ventanas) -----
   El proceso principal avisa de lo que ya ha detectado, y además esta ventana
   comprueba el servidor de actualizaciones por su cuenta: así el aviso sale aunque
   la comprobación del proceso principal no llegue (red/antivirus) o la ventana
   se abra después. Para no saturar el límite de consultas, como mucho se
   comprueba una vez cada 15 min (salvo comprobación manual). */
(function(){
  const A = window.actualizacion || null;
  const API_ULTIMA = "https://api.github.com/repos/soportenexadex-glitch/inventario-banda/releases/latest";
  let toast = null, publicada = null, verApp = null, est = null, ultimoChequeoUpd = 0;

  function crear() {
    toast = document.createElement("div");
    toast.id = "upd-toast";
    toast.style.cssText = "position:fixed;left:18px;bottom:18px;z-index:9999;background:#1d1629;color:#f6f1e7;padding:15px 17px;border-radius:14px;border:1px solid rgba(201,162,39,.32);border-left:4px solid #c9a227;box-shadow:0 16px 40px rgba(8,6,14,.38);font-size:13.5px;line-height:1.5;max-width:350px";
    document.body.appendChild(toast);
  }
  function mostrar(html) {
    if (!document.body) return;
    if (!toast || !toast.isConnected) crear();
    toast.innerHTML = html; toast.style.display = "";
    const b = toast.querySelector("[data-upd-actualizar]");
    if (b) b.onclick = () => actualizarAhora(b);
    const bi = toast.querySelector("[data-upd-instalar]");
    if (bi) bi.onclick = () => { bi.disabled = true; bi.textContent = "Instalando..."; A && A.instalar(); };
  }
  function ocultar() { if (toast) toast.style.display = "none"; }

  async function actualizarAhora(btn) {
    btn.disabled = true; btn.textContent = "Actualizando...";
    if (!A) { btn.textContent = "Actualizar ahora"; btn.disabled = false; return abrirModalUpd(); }
    try {
      await A.comprobar().catch(() => null);
      const r = await A.actualizar().catch(e => ({ ok: false, error: (e && e.message) || "error" }));
      if (r && r.ok) return; // a partir de aquí manda el estado de descarga del proceso principal
      mostrar(`⚠️ No se pudo actualizar solo${r && r.error ? ": " + esc(r.error) : "."}<br>
        <a href="https://github.com/soportenexadex-glitch/inventario-banda/releases/latest" target="_blank">Descargar la actualización</a>`);
    } catch (e) {
      mostrar(`⚠️ No se pudo actualizar: ${esc(e && e.message)}`);
    }
  }

  function pinta() {
    if (est && est.listo) return mostrar(`🎺 Actualización ${esc(est.disponible || publicada || "")} lista.<br><button data-upd-instalar class="primary small" style="margin-top:8px">Reiniciar y actualizar</button>`);
    if (est && est.disponible && est.descargando) return mostrar(`⬇️ Descargando actualización ${esc(est.disponible)}... ${est.progreso || 0}%`);
    if ((est && est.disponible) || publicada) return mostrar(`🎺 <b>Nueva actualización disponible, pulse aquí para reiniciar e instalar la update.</b><br><button data-upd-actualizar class="primary small" style="margin-top:8px">Actualizar ahora</button>`);
    ocultar();
  }

  async function versionEstaApp() {
    if (verApp) return verApp;
    if (A) { try { const v = await A.version(); if (v && v.version) { verApp = String(v.version); return verApp; } } catch {} }
    try {
      const r = await fetch(location.origin + "/api/health");
      const d = await r.json();
      if (d && d.app === "inventario-banda" && d.version) verApp = String(d.version);
    } catch {}
    return verApp;
  }
  function masNueva(a, b) {
    const pa = String(a || "").split(".").map(x => parseInt(x, 10) || 0);
    const pb = String(b || "").split(".").map(x => parseInt(x, 10) || 0);
    for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
      const d = (pa[i] || 0) - (pb[i] || 0);
      if (d) return d > 0;
    }
    return false;
  }
  async function comprobarAqui(forzado) {
    // Freno anti-saturación: las vueltas a la ventana no comprueban más de 1 vez / 15 min
    const ahora = Date.now();
    if (!forzado && ahora - ultimoChequeoUpd < 15 * 60 * 1000) return;
    ultimoChequeoUpd = ahora;
    try {
      const ctl = new AbortController();
      const t = setTimeout(() => { try { ctl.abort(); } catch {} }, 10000);
      let d = null;
      try {
        const r = await fetch(API_ULTIMA, { headers: { Accept: "application/vnd.github+json" }, signal: ctl.signal, cache: "no-store" });
        d = await r.json().catch(() => null);
      } finally { clearTimeout(t); }
      const v = String((d && (d.tag_name || d.name)) || "").trim().replace(/^v/i, "");
      if (!/^\d+\.\d+\.\d+$/.test(v)) return;
      const act = await versionEstaApp();
      if (!act) return;
      publicada = masNueva(v, act) ? v : null;
      pinta();
    } catch {}
  }

  if (A) {
    A.onCambio((s) => { if (!s) return; est = s; pinta(); });
    A.estado().then((s) => { if (!s) return; est = s; pinta(); }).catch(() => {});
  }
  comprobarAqui(true);
  try { setInterval(() => comprobarAqui(false), 6 * 3600 * 1000); } catch {}
  document.addEventListener("visibilitychange", () => { if (!document.hidden) comprobarAqui(false); });
})();
/* ----- Menú de actualizaciones (para todos): se abre al pulsar la insignia inferior ----- */
window.addEventListener("upd:abrir", () => abrirModalUpd());
async function abrirModalUpd(){
  const A = window.actualizacion;
  if (!A) return;
  let verApp = "?", verSrv = "?", est = null;
  try { const v = await A.version().catch(() => null); if (v && v.version) verApp = String(v.version); } catch {}
  try {
    const r = await fetch(location.origin + "/api/health").catch(() => null);
    const d = r ? await r.json().catch(() => null) : null;
    if (d && d.app === "inventario-banda") verSrv = d.version ? String(d.version) : "?";
  } catch {}
  try { est = await A.estado().catch(() => null); } catch {}
  const estadoTxt = !est ? "" : est.error ? ("❌ " + est.error)
    : est.listo ? `✅ Versión ${est.disponible} descargada y lista.`
    : est.disponible ? (est.descargando ? `⬇️ Descargando ${est.disponible}... ${est.progreso || 0}%` : `🎺 <b>Nueva actualización disponible, pulse aquí para actualizar.</b>`)
    : (est.comprobando ? "Comprobando..." : "Estás al día.");
  openInfo("🎺 Actualizaciones", `
    <p>Esta app: <b>v${esc(verApp)}</b><br>Servidor: <b>${verSrv === "?" ? "?" : "v" + esc(verSrv)}</b></p>
    <p id="upd-m-estado" class="muted">${estadoTxt}</p>
    <div style="display:flex;gap:8px;flex-wrap:wrap">
      <button id="upd-m-check" class="ghost small">Comprobar ahora</button>
      ${est && est.disponible && !est.listo ? `<button id="upd-m-go" class="primary small">Actualizar ahora</button>` : ""}
      ${est && est.listo ? `<button id="upd-m-go" class="primary small">Reiniciar y actualizar</button>` : ""}
    </div>`);
  $("#upd-m-check").onclick = async () => {
    $("#upd-m-estado").textContent = "Comprobando...";
    try { await A.comprobar(); } catch(e){ $("#upd-m-estado").textContent = "❌ " + e.message; return; }
    abrirModalUpd();
  };
  const bgo = $("#upd-m-go");
  if (bgo) bgo.onclick = async () => {
    bgo.disabled = true; bgo.textContent = "Actualizando...";
    try { await A.actualizar(); } catch(e){ $("#upd-m-estado").textContent = "❌ " + e.message; }
  };
}

/* ----- Navegación login / recuperar / registro ----- */
function showScreen(id){
  $$("#login-screen, #forgot-screen, #reset-screen, #register-screen, #firmar-screen").forEach(el=>el.classList.add("hidden"));
  $(id).classList.remove("hidden");
}
$("#btn-forgot").onclick = () => { showScreen("#forgot-screen"); $("#forgot-email").value=""; $("#forgot-error").textContent=""; $("#forgot-ok").textContent=""; };
$("#btn-forgot-back").onclick = () => showScreen("#login-screen");
$("#btn-reg-back").onclick = () => showScreen("#login-screen");
$("#btn-reset-back").onclick = () => showScreen("#login-screen");
$("#btn-register").onclick = () => { showScreen("#register-screen"); ["reg-user","reg-name","reg-email","reg-pass","reg-pass2"].forEach(id=>$("#"+id).value=""); $("#reg-error").textContent=""; $("#reg-ok").textContent=""; };

/* ----- Recuperar contraseña ----- */
$("#btn-forgot-send").onclick = async () => {
  const email = $("#forgot-email").value.trim();
  $("#forgot-error").textContent=""; $("#forgot-ok").textContent="";
  if (!email) return $("#forgot-error").textContent="Email requerido";
  try {
    await api("/api/auth/forgot-password", {method:"POST", body:{email}});
    $("#forgot-ok").textContent = "Si el email existe, recibirás instrucciones en breve.";
  } catch(e){ $("#forgot-error").textContent = e.message; }
};

/* ----- Mi cuenta: nombre, email, usuario, foto y contraseña ----- */
$("#btn-micuenta").onclick = () => {
  openModal(`Mi cuenta — ${esc(ME?.username || "")}`, `
    <div style="display:flex;gap:12px;align-items:center;margin-bottom:8px">
      <img id="mc-prev" src="${esc(ME?.foto || "")}" style="width:64px;height:64px;border-radius:50%;object-fit:cover;background:#eee;${ME?.foto ? "" : "display:none"}" onerror="this.style.display='none'">
      <label style="flex:1">Foto de perfil<input id="mc-foto" type="file" accept="image/*"></label>
    </div>
    <div class="grid2">
      <label>Nombre y apellidos<input id="mc-nombre" value="${esc(ME?.nombre || "")}"></label>
      <label>Email<input id="mc-email" type="email" value="${esc(ME?.email || "")}"></label>
    </div>
    <label>Usuario (para entrar)<input id="mc-user" value="${esc(ME?.username || "")}"></label>
    <hr>
    <p class="muted" style="margin:4px 0">Cambiar contraseña (opcional):</p>
    <label>Contraseña actual<input id="mc-actual" type="password" autocomplete="current-password"></label>
    <div class="grid2">
      <label>Nueva (mín. 6)<input id="mc-nueva" type="password" autocomplete="new-password"></label>
      <label>Repetir nueva<input id="mc-nueva2" type="password" autocomplete="new-password"></label>
    </div>
    <p id="mc-error" class="error"></p>`, async () => {
      const nombre = $("#mc-nombre").value.trim(), email = $("#mc-email").value.trim(), username = $("#mc-user").value.trim();
      const a = $("#mc-actual").value, n1 = $("#mc-nueva").value, n2 = $("#mc-nueva2").value;
      $("#mc-error").textContent = "";
      if (!nombre) { $("#mc-error").textContent = "El nombre no puede estar vacío."; return false; }
      if (username && !/^[A-Za-z0-9._-]{3,30}$/.test(username)) { $("#mc-error").textContent = "Usuario no válido (3-30: letras, números, . _ -)."; return false; }
      if ((n1 || n2) && (!a || n1 !== n2 || n1.length < 6)) { $("#mc-error").textContent = n1 !== n2 ? "Las nuevas no coinciden." : (!a ? "Escribe tu contraseña actual." : "Mínimo 6 caracteres."); return false; }
      let foto = null;
      const f = $("#mc-foto").files[0];
      if (f) {
        try { foto = await leerFotoPerfil(f); }
        catch(e){ $("#mc-error").textContent = "No se pudo leer la foto."; return false; }
      }
      try {
        await api("/api/auth/cuenta", {method:"PUT", body:{nombre, email, username, ...(foto !== null ? {foto} : {})}});
        if (n1) await api("/api/auth/cambiar-password", {method:"POST", body:{actual:a, nueva:n1}});
        await refreshAuth();
        alert("Cuenta actualizada. ✅");
      } catch(e){ $("#mc-error").textContent = e.message; return false; }
    });
  $("#mc-foto").onchange = async () => {
    const f = $("#mc-foto").files[0];
    if (!f) return;
    try {
      const p = $("#mc-prev");
      p.src = await leerFotoPerfil(f);
      p.style.display = "";
    } catch { alert("No se pudo leer la foto."); }
  };
};
/* Lee un archivo de imagen y lo reduce a un JPEG pequeño para el perfil */
function leerFotoPerfil(f){
  return new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => {
      const img = new Image();
      img.onload = () => {
        try {
          const max = 256, k = Math.min(1, max / Math.max(img.width, img.height));
          const cv = document.createElement("canvas");
          cv.width = Math.max(1, Math.round(img.width * k));
          cv.height = Math.max(1, Math.round(img.height * k));
          cv.getContext("2d").drawImage(img, 0, 0, cv.width, cv.height);
          res(cv.toDataURL("image/jpeg", 0.82));
        } catch(e){ rej(e); }
      };
      img.onerror = rej;
      img.src = r.result;
    };
    r.onerror = rej;
    r.readAsDataURL(f);
  });
}
/* ----- Restablecer contraseña ----- */
let resetToken = null;
function mostrarReset(){
  $("#reset-pass").value = ""; $("#reset-pass2").value = "";
  $("#reset-error").textContent = "";
  $("#reset-form").classList.remove("hidden");
  $("#reset-done").classList.add("hidden");
  showScreen("#reset-screen");
}
$("#btn-reset-save").onclick = async () => {
  const p1 = $("#reset-pass").value, p2 = $("#reset-pass2").value;
  $("#reset-error").textContent="";
  if (!p1 || p1 !== p2) return $("#reset-error").textContent = "Las contraseñas no coinciden";
  if (!resetToken) return $("#reset-error").textContent = "Token inválido";
  try {
    await api("/api/auth/reset-password", {method:"POST", body:{token:resetToken, password:p1}});
    $("#reset-form").classList.add("hidden");
    $("#reset-done").classList.remove("hidden");
  } catch(e){ $("#reset-error").textContent = e.message; }
};
$("#btn-reset-goto").onclick = () => { location.hash = ""; location.reload(); };

/* ----- Registro ----- */
$("#btn-reg-send").onclick = async () => {
  const u = $("#reg-user").value.trim(), n = $("#reg-name").value.trim(), e = $("#reg-email").value.trim(), p1 = $("#reg-pass").value, p2 = $("#reg-pass2").value;
  $("#reg-error").textContent=""; $("#reg-ok").textContent="";
  if (!u || !n || !e || !p1 || !p2) return $("#reg-error").textContent = "Todos los campos son obligatorios";
  if (p1 !== p2) return $("#reg-error").textContent = "Las contraseñas no coinciden";
  try {
    await api("/api/auth/register-request", {method:"POST", body:{username:u, nombre:n, email:e, password:p1}});
    $("#reg-ok").textContent = "Solicitud enviada. El administrador la revisará y te notificará por email.";
    setTimeout(() => showScreen("#login-screen"), 2000);
  } catch(e){ $("#reg-error").textContent = e.message; }
};

/* ----- Comprobar token de reset / firma en URL ----- */
let firmaToken = null;
(function(){
  const h = location.hash;
  if (h.startsWith("#reset/")){ resetToken = h.slice(7); mostrarReset(); }
  else if (h.startsWith("#/firmar/")){ firmaToken = h.slice(9); }
})();

/* Solo el admin edita. El resto solo visualiza (y confirma su asistencia). */
const tiene = p => !!ME && (ME.rol === "admin" || (ME.permisos_dinamicos || []).includes(p));
const can = seccion => tiene(seccion + ".ver");

/* ---------- Datos ---------- */
function stockObj(rows){
  const o = {};
  for (const r of rows) (o[r.categoria] = o[r.categoria] || {})[r.talla] = r.cantidad;
  return o;
}
async function reloadAll(silencioso = false){
  // Refresco de fondo: si el servidor no responde, no se toca nada (no vaciar la pantalla)
  if (silencioso) {
    const vivo = await fetch("/api/health", { cache: "no-store" }).then(r => r.ok).catch(() => false);
    if (!vivo) throw new Error("Sin conexión con el servidor");
  }
  // Se lee el contador de cambios ANTES de los datos: si alguien cambia algo
  // mientras se cargan, el siguiente tic (2 s) lo volverá a detectar.
  let revLeida = null;
  try {
    const s = await fetch("/api/sync", { cache: "no-store" }).then(r => r.json());
    if (typeof s.rev === "number") revLeida = s.rev;
  } catch {}
  try { CONFIG = await api("/api/config"); } catch { CONFIG = {}; }
  try { CAMPOS = await api("/api/campos"); } catch { CAMPOS = []; }
  applyConfig();
  const [mi, st, ev, us, pr, en, mt, nt] = await Promise.all([
    api("/api/miembros").catch(()=>[]), api("/api/stock").catch(()=>[]), api("/api/eventos").catch(()=>[]), api("/api/users").catch(()=>[]), api("/api/propuestas").catch(()=>[]), api("/api/entregas").catch(()=>[]), api("/api/material").catch(()=>[]), api("/api/notificaciones").catch(()=>({items:[]})),
  ]);
  let roles = [];
  try { roles = (ME && ME.rol === "admin") ? await api("/api/roles") : []; } catch { roles = []; }
  const firma = JSON.stringify([mi, st, ev, us, pr, en, mt, roles, CONFIG, CAMPOS, (nt.items||[]).map(n=>[n.id,n.leido])]);
  const cambio = firma !== ultimaFirma;
  MIEMBROS = mi; STOCK = stockObj(st); EVENTOS = ev; USERS = us; PROPS = pr; ENTREGAS = en; MATERIAL = mt; ROLES = roles;
  NOTIFS = Array.isArray(nt.items) ? nt.items : [];
  ultimaFirma = firma;
  if (revLeida !== null) ultimaRev = revLeida;
  // En refresco de fondo solo se repinta si algo cambió: así no se pierde
  // el scroll ni parpadea la pantalla cada pocos segundos.
  if (!silencioso || cambio) renderAll();
  return cambio;
}

/* ---------- Refresco: automático, al cambiar de pestaña y botón manual ---------- */
let ultimaFirma = null;
let ultimaRev = null;
let ultimoFull = 0;
let refrescando = false;

function estaEditando(){
  try {
    if (document.querySelector("#modal:not(.hidden)")) return true;
    const a = document.activeElement;
    if (!a) return false;
    const t = a.tagName;
    if ((t === "INPUT" || t === "TEXTAREA" || t === "SELECT") && !a.disabled) return true;
    return !!a.isContentEditable;
  } catch { return false; }
}

async function refrescarDatos({ forzar = false } = {}){
  if (!ME || refrescando) return false;
  if (!forzar && (document.hidden || estaEditando())) return false;
  refrescando = true;
  try { return await reloadAll(true); }
  catch { return false; }
  finally { refrescando = false; }
}

// Sincronización: se pregunta al servidor cada 2 s si ha cambiado algo
// (una petición minúscula); solo entonces se recargan los datos.
setInterval(async () => {
  if (!ME || document.hidden || refrescando) return;
  try {
    const r = await fetch("/api/sync", { cache: "no-store" });
    if (!r.ok) throw new Error("sin sync");
    const d = await r.json();
    if (typeof d.rev !== "number") throw new Error("sin rev");
    if (ultimaRev === null) { ultimaRev = d.rev; return; }
    if (d.rev !== ultimaRev) await refrescarDatos();
  } catch {
    // Servidor antiguo sin /api/sync: refresco completo como máximo cada 5 s
    if (Date.now() - ultimoFull >= 5000) { ultimoFull = Date.now(); await refrescarDatos(); }
  }
}, 2000);
// Al volver a la ventana (alt-tab, minimizar/restaurar) se refresca al momento.
window.addEventListener("focus", () => { if (ME) refrescarDatos(); });
document.addEventListener("visibilitychange", () => { if (!document.hidden && ME) refrescarDatos(); });

$("#btn-refrescar").onclick = async () => {
  const b = $("#btn-refrescar");
  const texto = b.textContent;
  b.disabled = true; b.textContent = "🔄 Actualizando…";
  let cambio = false;
  try { cambio = await reloadAll(true); } catch (e) { /* sin conexión: se deja igual */ }
  b.disabled = false;
  b.textContent = cambio ? "✅ Actualizado" : "✅ Al día";
  setTimeout(() => { b.textContent = texto; }, 1400);
};

/* ---------- Tabs (principales + sub-pestañas del panel admin) ---------- */
function setPageHeader(btn){
  if (!btn) return;
  const titulo = document.querySelector("#view-title");
  const sub = document.querySelector("#view-sub");
  if (titulo) titulo.textContent = btn.dataset.title || btn.textContent.replace(/\s+/g, " ").trim();
  if (sub) sub.textContent = btn.dataset.subtitle || "";
}
$$(".tabs button").forEach(b => b.onclick = () => {
  $$(".tabs button").forEach(x=>x.classList.remove("active")); b.classList.add("active");
  $$(".tab-panel").forEach(p=>p.classList.add("hidden"));
  $("#tab-"+b.dataset.tab).classList.remove("hidden");
  setPageHeader(b);
  refrescarDatos(); // al cambiar de ventana, datos frescos
});
$$(".subtabs button").forEach(b => b.onclick = () => {
  $$(".subtabs button").forEach(x=>x.classList.remove("active")); b.classList.add("active");
  $$(".sub-panel").forEach(p=>p.classList.add("hidden"));
  $("#sub-"+b.dataset.sub).classList.remove("hidden");
  const subTitulo = document.querySelector("#view-sub");
  if (subTitulo) subTitulo.textContent = b.dataset.title || b.textContent.replace(/\s+/g, " ").trim();
  if (b.dataset.sub === "apariencia") renderApariencia();
  if (b.dataset.sub === "smtp") renderSMTP();
  if (b.dataset.sub === "servidor") renderServidor();
  if (b.dataset.sub === "registro") renderRegistroSolicitudes();
  if (b.dataset.sub === "campos") renderCampos();
  if (b.dataset.sub === "roles") renderRoles();
  if (b.dataset.sub === "copia") renderBackup();
  if (b.dataset.sub === "material") renderMaterialAdmin();
  if (b.dataset.sub === "auditoria") renderAuditoria();
if (b.dataset.sub === "usuarios") renderUsuarios();
  refrescarDatos(); // al cambiar de ventana, datos frescos
});

/* ---------- Notificaciones: campanita V1/V2 (y futuras interfaces) ----------
   El HTML solo necesita: #btn-notif (botón), #badge-notif (contador),
   #panel-notif (desplegable) y #lista-notif (contenido). Este código no depende
   del diseño: funciona en v1, v2 y cualquiera que conserve esos 4 IDs.
   Para futuras implementaciones: añade el tipo al mapa NOTIF_DESTINO con la
   pestaña (y subpestaña) que debe abrir al pulsar el aviso. */
const NOTIF_DESTINO = {
  propuesta:  n => (ME?.rol === "admin" ? {tab:"admin", sub:"solicitudes"} : {tab:"misprops"}),
  firma:      n => ({tab:"trajes"}),
  justificante:n => ({tab:"justificantes"}),
  stock:      n => ({tab:"stock"}),
  material:   n => ({tab:"material"}),
  miembro:    n => ({tab:"inventario"}),
  evento:     n => ({tab:"calendario"}),
  asistencia: n => (ME?.rol === "admin" ? {tab:"calendario"} : {tab:"calendario"}),
  registro:   n => ({tab:"admin", sub:"registro"}),
  info:       n => ({}),
};
const NOTIF_ICONO = {propuesta:"📝", firma:"✍️", justificante:"🧾", stock:"📦", material:"🎺", miembro:"👤", evento:"📅", asistencia:"📋", registro:"🆕", info:"🔔"};
function tiempoNotif(t){
  if (!t) return "";
  const s = Math.max(0, (Date.now() - t) / 1000);
  if (s < 60) return "ahora mismo";
  if (s < 3600) { const m = Math.floor(s/60); return `hace ${m} min`; }
  if (s < 86400) { const h = Math.floor(s/3600); return `hace ${h} h`; }
  const d = Math.floor(s/86400);
  if (d === 1) return "ayer";
  if (d < 30) return `hace ${d} días`;
  return new Date(t).toLocaleDateString("es-ES", {day:"2-digit", month:"2-digit"});
}
function renderNotificaciones(){
  const badge = $("#badge-notif"), lista = $("#lista-notif");
  if (!badge || !lista) return; // diseño sin campanita: no se rompe nada
  const sinLeer = NOTIFS.filter(n => !n.leido).length;
  badge.textContent = sinLeer > 99 ? "99+" : String(sinLeer);
  badge.classList.toggle("hidden", sinLeer === 0);
  const btn = $("#btn-notif");
  if (btn) btn.classList.toggle("con-nuevas", sinLeer > 0);
  lista.innerHTML = NOTIFS.length ? NOTIFS.slice(0, 60).map(n => `
    <button class="notif-item${n.leido ? "" : " nueva"}" data-notif="${n.id}">
      <span class="notif-icono">${esc(NOTIF_ICONO[n.tipo] || "🔔")}</span>
      <span class="notif-texto"><strong>${esc(n.titulo || "Aviso")}</strong>
      ${n.detalle ? `<small>${esc(n.detalle)}</small>` : ""}
      <small class="muted">${esc(tiempoNotif(n.creado_en))}${n.destino === "admin" ? " · 👑 admin" : ""}</small></span>
      ${n.leido ? "" : '<span class="notif-punto" title="Sin leer"></span>'}
    </button>`).join("")
    : `<p class="muted" style="padding:14px 6px;text-align:center">🔕 Sin avisos.<br>Te avisaremos aquí de firmas, stock, eventos y propuestas.</p>`;
  lista.querySelectorAll("[data-notif]").forEach(el => el.onclick = () => pulsarNotif(+el.dataset.notif));
}
async function pulsarNotif(id){
  const n = NOTIFS.find(x => x.id === id);
  try {
    await api("/api/notificaciones/" + id + "/leer", {method:"POST", body:{}});
    if (n) n.leido = 1;
    renderNotificaciones();
  } catch {}
  if (!n) return;
  const dest = (NOTIF_DESTINO[n.tipo] || NOTIF_DESTINO.info)(n);
  if (dest.tab) {
    const btn = document.querySelector(`.tabs button[data-tab="${dest.tab}"]`);
    if (btn && !btn.classList.contains("hidden")) btn.click();
    if (dest.sub) {
      const sub = document.querySelector(`.subtabs button[data-sub="${dest.sub}"]`);
      if (sub) sub.click();
    }
  }
  const panel = $("#panel-notif");
  if (panel) panel.classList.add("hidden");
}
function alternarNotif(forzar){
  const panel = $("#panel-notif");
  if (!panel) return;
  const mostrar = forzar !== undefined ? forzar : panel.classList.contains("hidden");
  panel.classList.toggle("hidden", !mostrar);
}
$("#btn-notif") && ($("#btn-notif").onclick = e => { e.stopPropagation(); alternarNotif(); });
$("#btn-notif-leer") && ($("#btn-notif-leer").onclick = async () => {
  try { await api("/api/notificaciones/leer-todas", {method:"POST", body:{}}); } catch {}
  NOTIFS.forEach(n => n.leido = 1);
  renderNotificaciones();
});
document.addEventListener("click", e => {
  const panel = $("#panel-notif");
  if (panel && !panel.classList.contains("hidden") && !e.target.closest(".notif-wrap")) alternarNotif(false);
});
document.addEventListener("keydown", e => { if (e.key === "Escape") alternarNotif(false); });

/* ---------- Modal ---------- */
let modalOk = null;
function openModal(title, html, onOk){
  $("#modal-title").textContent = title; $("#modal-body").innerHTML = html;
  $("#modal-ok").classList.remove("hidden"); $("#modal-ok").textContent = "Guardar";
  $("#modal-cancel").textContent = "Cancelar";
  $("#modal").classList.remove("hidden"); modalOk = onOk;
  const f = $("#modal-body input, #modal-body select"); if (f) f.focus();
}
/* Modal informative: solo botón Cerrar */
function openInfo(title, html){
  $("#modal-title").textContent = title; $("#modal-body").innerHTML = html;
  $("#modal-ok").classList.add("hidden");
  $("#modal-cancel").textContent = "Cerrar";
  $("#modal").classList.remove("hidden"); modalOk = null;
}
$("#modal-cancel").onclick = () => { $("#modal").classList.add("hidden"); setTimeout(() => refrescarDatos(), 200); };
$("#modal-ok").onclick = async () => {
  try {
    if (modalOk && await modalOk() !== false) $("#modal").classList.add("hidden");
  } catch(e){ alert(e.message || "Error al guardar"); }
};

/* ---------- Desplegables: la rueda no los cierra ---------- */
// Los <select> nativos se cierran si la página o la tabla hacen scroll con la rueda.
// Mientras un desplegable está abierto se bloquea el scroll del fondo para que no
// se cierre; solo se cierra al elegir opción o al pulsar fuera (blur).
// La rueda sobre el propio select sigue pasando para recorrer la lista de opciones.
(function(){
  let abierto = null;
  const esSelect = el => !!(el && el.tagName === "SELECT");
  document.addEventListener("click", e => {
    const t = e.target && e.target.closest ? e.target.closest("select") : null;
    if (t && document.contains(t)) abierto = (abierto === t) ? null : t; // clic alterna
  }, true);
  document.addEventListener("keydown", e => {
    const ae = document.activeElement;
    if (!esSelect(ae)) return;
    if (["Enter"," ","ArrowDown","ArrowUp"].includes(e.key)) abierto = ae;
    else if (["Escape","Tab"].includes(e.key)) abierto = null;
  }, true);
  document.addEventListener("change", e => {
    if (esSelect(e.target)) abierto = null; // al elegir, se cierra solo
  }, true);
  document.addEventListener("focusout", e => {
    if (esSelect(e.target)) abierto = null; // al pulsar fuera, se cierra solo
  }, true);
  document.addEventListener("wheel", e => {
    if (!abierto || !document.contains(abierto)) return;
    const t = e.target;
    const sobreElSelect = t === abierto || (t.closest && t.closest("select") === abierto);
    if (!sobreElSelect) { e.preventDefault(); e.stopPropagation(); } // no cerrar por scroll del fondo
    // sobre el propio select: se deja pasar para recorrer la lista de opciones
  }, { passive:false, capture:true });
})();

/* ---------- Inventario (columnas dinámicas desde el panel admin) ---------- */
function esFaltaCli(def, v){
  if (!def) return false;
  if (def.falta === "nunca") return false;
  // S/N y vacío NO cuentan como falta: puede ser que la persona no lleve esa prenda.
  // Solo "POR MEDIR" cuenta como falta.
  return v === "POR MEDIR";
}
function incompleto(m){
  return CAMPOS.some(c => esFaltaCli(c, m[c.clave])) ||
    CAMPOS.some(c => c.avisa_si_texto && (m[c.clave]||"").trim() !== "");
}
const selCampo = (def,val) => {
  const opts = ["", ...def.opciones];
  if (val && !opts.includes(val)) opts.push(val); // conserva valores heredados
  return `<select data-campo="${def.clave}">${opts.map(t=>`<option value="${esc(t)}" ${t===val?"selected":""}>${t===""?"—":esc(t)}</option>`).join("")}</select>`;
};
const inputCampo = (def,val) => `<input class="txt" data-texto="${def.clave}" value="${esc(val||"")}" placeholder="—" disabled>`;

async function saveMiembro(m){
  await api("/api/miembros/"+m.id, {method:"PUT", body:m});
}

/* ---------- Ordenación del inventario (clic en cabecera) ---------- */
let invSort = {col:null, dir:1};
let filtroStock = null; // {clave, talla} — salto desde una falta de stock en Solicitudes
/* ¿Tiene esta persona asignado ese artículo/talla? (mismo criterio que los contadores) */
function coincideAsignacion(m, clave, talla){
  const def = campoPorClave(clave);
  if (!def) return false;
  if (def.stock === "tallas") return (m[clave]||"") === talla;
  if (def.stock === "unidades"){
    const v = m[clave];
    return !!(v && !NO_FIS.includes(v) && !(def.no_consume||[]).includes(v));
  }
  return false;
}
/* Ir al inventario mostrando solo a quién tiene asignado ese artículo/talla */
function irAAsignados(clave, talla){
  filtroStock = {clave, talla};
  $("#search").value = "";
  $("#filter-falta").value = "";
  document.querySelector('.tabs button[data-tab="inventario"]').click();
  renderInventario();
}
function ordenables(campo){
  const def = campoPorClave(campo);
  // Incidencias y cualquier campo de texto libre no se ordenan
  return !!(def && def.tipo === "select");
}
function ordenarMiembros(){
  const s = invSort;
  if (!s.col || !ordenables(s.col)) return MIEMBROS;
  const def = campoPorClave(s.col);
  const val = m => {
    const v = String(m[s.col] ?? "").trim();
    const i = def.opciones.indexOf(v);
    return i < 0 ? Number.MAX_SAFE_INTEGER : i; // los vacíos siempre al final
  };
  return MIEMBROS.slice().sort((a,b) => {
    const va = val(a), vb = val(b);
    if (va < vb) return -1 * s.dir;
    if (va > vb) return 1 * s.dir;
    return a.nombre.localeCompare(b.nombre, "es"); // desempate alfabético
  });
}
const flecha = col => invSort.col === col ? (invSort.dir === 1 ? " ▲" : " ▼") : "";

function renderInventario(){
  const q = ($("#search").value||"").toLowerCase(), f = $("#filter-falta").value;
  $("#inv-head").innerHTML = `<th data-col="nombre" class="th-sort">Nombre${flecha("nombre")}</th>` +
    CAMPOS.map(c => `<th data-col="${esc(c.clave)}" class="${ordenables(c.clave) ? "th-sort" : "th-nosort"}">${esc(c.etiqueta)}${ordenables(c.clave) ? flecha(c.clave) : ""}</th>`).join("") + `<th class="th-conv th-nosort">Convocados</th><th></th>`;
  $("#inv-head").querySelectorAll("th.th-sort").forEach(th => {
    th.onclick = () => {
      const col = th.dataset.col;
      if (invSort.col === col) invSort.dir = -invSort.dir;
      else invSort = {col, dir: 1};
      renderInventario();
    };
  });
  const tb = $("#tabla-miembros tbody"); tb.innerHTML = "";
  const editable = tiene("inventario.editar");
  const puedeCrear = tiene("inventario.crear");
  const puedeBorrar = tiene("inventario.eliminar");
  const puedeProponer = tiene("propuestas.crear");
  $("#btn-nuevo").style.display = puedeCrear ? "" : "none";
  $("#btn-export").style.display = tiene("inventario.exportar") ? "" : "none";
  document.querySelector(".file-label").style.display = puedeCrear ? "" : "none";
  $("#count-miembros").textContent = `👥 ${MIEMBROS.length} personas`;
  const chip = $("#chip-filtro-stock");
  if (filtroStock){
    const def = campoPorClave(filtroStock.clave);
    chip.innerHTML = `🔎 ${esc(def?.etiqueta||filtroStock.clave)} ${esc(filtroStock.talla||"")} <b>✕</b>`;
    chip.classList.remove("hidden");
    chip.onclick = () => { filtroStock = null; renderInventario(); };
  } else chip.classList.add("hidden");
  const nota = $("#nota-propuesta");
  if (!editable && puedeProponer && ME.miembro_id){
    nota.classList.remove("hidden");
    nota.textContent = "👤 Esta es tu ficha (marcada en verde): puedes proponer cambios de tus tallas y el admin los aprobará.";
  } else nota.classList.add("hidden");
  ordenarMiembros()
    .filter(m => !q || m.nombre.toLowerCase().includes(q) || CAMPOS.map(c=>m[c.clave]||"").join(" ").toLowerCase().includes(q))
    .filter(m => f==="falta" ? incompleto(m) : f==="completo" ? !incompleto(m) : true)
    .filter(m => !filtroStock || coincideAsignacion(m, filtroStock.clave, filtroStock.talla))
    .forEach(m => {
      const esMia = !editable && puedeProponer && ME.miembro_id === m.id;
      const tr = document.createElement("tr");
      if (incompleto(m)) tr.classList.add("falta");
      if (esMia) tr.classList.add("mia");
      tr.innerHTML = `<td><input class="nombre" value="${esc(m.nombre)}" disabled></td>` +
        CAMPOS.map(c => `<td>${c.tipo === "select" ? selCampo(c, m[c.clave]) : inputCampo(c, m[c.clave])}</td>`).join("") +
        `<td class="td-conv"><input type="checkbox" data-conv title="Convocado" ${+m.convocado===1?"checked":""} ${editable?"":"disabled"}></td>` +
        `<td style="white-space:nowrap">${puedeBorrar?`<button class="danger small" data-del>✕</button>`:esMia?`<span class="pill ok">👤 Tu ficha</span>`:""}</td>`;
      if (editable){
        tr.querySelector(".nombre").disabled = false;
        tr.querySelectorAll("select[data-campo]").forEach(s=>s.disabled=false);
        tr.querySelectorAll("input[data-texto]").forEach(i=>i.disabled=false);
        const commit = async () => { try{ await saveMiembro(m); const st=await api("/api/stock"); STOCK=stockObj(st); renderStock(); renderSolicitudes(); }catch(e){ alert(e.message); await reloadAll(); } };
        tr.querySelector(".nombre").onchange = e => { m.nombre=e.target.value; commit(); };
        tr.querySelector("[data-conv]").onchange = e => { m.convocado = e.target.checked?1:0; commit().then(renderTrajes); };
        tr.querySelectorAll("select[data-campo]").forEach(s => s.onchange = () => { m[s.dataset.campo]=s.value; commit(); });
        tr.querySelectorAll("input[data-texto]").forEach(i => i.onchange = () => { m[i.dataset.texto]=i.value; commit().then(renderInventario); });
        const del = tr.querySelector("[data-del]");
        if (del) del.onclick = async () => { if (confirm(`¿Eliminar a ${m.nombre}?`)){ try { await api("/api/miembros/"+m.id,{method:"DELETE"}); await reloadAll(); } catch(e){ alert(e.message); } } };
      } else if (esMia){
        // El usuario solo propone cambios de SUS desplegables; el admin los aprueba
        tr.querySelectorAll("select[data-campo]").forEach(s => s.onchange = () => {
          const campo = s.dataset.campo, nuevo = s.value;
          s.value = m[campo] || "";
          if ((m[campo]||"") === nuevo) return;
          proponerCambio(m, campo, nuevo);
        });
      } else {
        tr.querySelectorAll("select").forEach(s=>s.disabled=true);
      }
      tb.appendChild(tr);
    });
}
function proponerCambio(m, campo, nuevo){
  const actual = m[campo] || "—";
  const etiqueta = campoPorClave(campo)?.etiqueta || campo;
  openModal("Proponer cambio de talla", `
    <p><strong>${esc(m.nombre)}</strong> · ${esc(etiqueta)}</p>
    <p style="font-size:1.2em">${esc(actual)} ➜ <strong>${esc(nuevo||"—")}</strong></p>
    <p class="muted">No se aplica directamente: se enviará al administrador para que lo apruebe en Solicitudes.</p>`, async () => {
      await api("/api/propuestas",{method:"POST",body:{campo, valor:nuevo}});
      PROPS = await api("/api/propuestas"); renderSolicitudes();
      alert("Propuesta enviada al administrador. ✅");
    });
}
$("#search").oninput = renderInventario;
$("#filter-falta").onchange = renderInventario;

$("#btn-nuevo").onclick = () => {
  if (!tiene("inventario.crear")) return alert("Sin permiso para crear fichas.");
  openModal("Añadir persona", `
    <label>Nombre y apellidos<input id="f-nombre"></label>
    <div class="grid2">
      ${CAMPOS.map(c => c.tipo === "select"
        ? `<label>${esc(c.etiqueta)}<select id="f-${c.clave}"><option value="">—</option>${c.opciones.map(t=>`<option>${esc(t)}</option>`).join("")}</select></label>`
        : `<label>${esc(c.etiqueta)}<input id="f-${c.clave}"></label>`).join("")}
    </div>`, async () => {
      const nombre = $("#f-nombre").value.trim();
      if (!nombre){ alert("El nombre es obligatorio."); return false; }
      const body = {nombre, cambios:""};
      for (const c of CAMPOS) body[c.clave] = $("#f-"+c.clave).value;
      await api("/api/miembros", {method:"POST", body});
      await reloadAll();
    });
};

$("#btn-export").onclick = () => {
  const head = ["NOMBRE", ...CAMPOS.map(c=>c.etiqueta.toUpperCase())];
  const rows = MIEMBROS.map(m=>["nombre", ...CAMPOS.map(c=>c.clave)].map(k=>m[k]));
  const csv = [head,...rows].map(r=>r.map(v=>`"${String(v??"").replace(/"/g,'""')}"`).join(";")).join("\n");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob(["\ufeff"+csv],{type:"text/csv"}));
  a.download = "inventario_banda.csv"; a.click();
};
/* CSV: parte una línea respetando comillas dobles ("" = comilla literal) */
function parseCSVLine(line, d){
  const out = []; let cur = "", q = false;
  for (let i = 0; i < line.length; i++){
    const ch = line[i];
    if (q){
      if (ch === '"'){ if (line[i+1] === '"'){ cur += '"'; i++; } else q = false; }
      else cur += ch;
    }
    else if (ch === '"') q = true;
    else if (ch === d){ out.push(cur); cur = ""; }
    else cur += ch;
  }
  out.push(cur);
  return out;
}
/* Detecta el separador (; , tab |) por el que más columnas produce */
function detectarDelim(muestra){
  let mejor = ";", mejorN = 0;
  for (const d of [";", ",", "\t", "|"]){
    const n = muestra.reduce((a, l) => a + parseCSVLine(l, d).length, 0);
    if (n > mejorN){ mejorN = n; mejor = d; }
  }
  return mejor;
}
$("#file-import").onchange = e => {
  const f = e.target.files[0]; if (!f) return;
  const r = new FileReader();
  r.onload = async () => {
    try {
      // Excel en español guarda en Windows-1252, no en UTF-8: probar UTF-8 estricto y caer a 1252
      let text;
      try { text = new TextDecoder("utf-8", {fatal:true}).decode(r.result); }
      catch { text = new TextDecoder("windows-1252").decode(r.result); }
      text = text.replace(/^\ufeff/, "");
      const lines = text.split(/\r?\n/).filter(l=>l.trim());
      if (lines.length < 2){ alert("El CSV está vacío o no tiene filas de datos."); return; }
      const delim = detectarDelim(lines.slice(0, Math.min(5, lines.length)));
      const filas = lines.map(l => parseCSVLine(l, delim).map(x=>x.trim()));
      const head = filas[0].map(h => h.replace(/^"|"$/g, "").trim().toUpperCase());
      // Mapear columnas por nombre de cabecera (NOMBRE + etiquetas); si no cuadra, por posición
      const idxNombre = head.indexOf("NOMBRE");
      const idxPorCampo = CAMPOS.map(c => head.indexOf(c.etiqueta.toUpperCase()));
      const get = (fila, i, respaldo) => (i >= 0 && i < fila.length ? fila[i] : (respaldo ?? "")).trim();
      let ok = 0, fallos = 0;
      for (const c of filas.slice(1)){
        const nombre = (idxNombre >= 0 ? get(c, idxNombre, "") : get(c, 0, "")).replace(/^"|"$/g, "");
        if (!nombre){ fallos++; continue; }
        try{
          const body = {nombre, cambios:""};
          CAMPOS.forEach((cp, i)=>{ body[cp.clave] = get(c, idxPorCampo[i], c[i+1] || "").replace(/^"|"$/g, ""); });
          await api("/api/miembros",{method:"POST",body});
          ok++;
        }catch(err){ fallos++; console.warn(err); }
      }
      alert(`Importación terminada: ${ok} persona(s) añadida(s)${fallos ? `, ${fallos} fila(s) con errores (ver consola F12)` : ""}.`);
    } finally {
      e.target.value=""; await reloadAll();
    }
  };
  r.readAsArrayBuffer(f);
};

/* ---------- Trajes (listado de nombres + estado de entrega) ---------- */
const TRAJE_ESTADOS = ["Pendiente","No Entregado","Entregado"];
const TRAJE_CLASE = {"Entregado":"traje-entregado","No Entregado":"traje-no","Pendiente":"traje-pend"};
function renderTrajes(){
  const puedeEditar = tiene("inventario.editar");
  const q = ($("#search-trajes").value||"").toLowerCase(), f = $("#filter-traje").value;
  // Solo aparecen los marcados como convocados en Inventario
  const convocados = MIEMBROS.filter(m => +m.convocado === 1);
  const lista = convocados.slice().sort((a,b)=>a.nombre.localeCompare(b.nombre,"es"))
    .filter(m => !q || m.nombre.toLowerCase().includes(q))
    .filter(m => !f || (m.traje_estado||"Pendiente")===f);
  const nE = convocados.filter(m=>(m.traje_estado||"Pendiente")==="Entregado").length;
  const nP = convocados.filter(m=>(m.traje_estado||"Pendiente")==="Pendiente").length;
  const nN = convocados.filter(m=>(m.traje_estado||"Pendiente")==="No Entregado").length;
  $("#count-trajes").textContent = `👔 ${convocados.length} convocados · ✅ ${nE} entregados · 🟠 ${nP} pendientes · ❌ ${nN} no entregados`;
  $("#btn-export-trajes").style.display = tiene("inventario.exportar") ? "" : "none";
  $("#label-import-trajes").style.display = tiene("inventario.editar") ? "" : "none";
  const tb = $("#tabla-trajes tbody"); tb.innerHTML = "";
  if (!convocados.length) tb.innerHTML = `<tr><td colspan="3" class="muted" style="text-align:center;padding:20px">Nadie marcado como convocado. Márcalos en Inventario con la casilla ✓.</td></tr>`;
  lista.forEach(m => {
    const est = m.traje_estado || "Pendiente";
    const nJ = ENTREGAS.filter(e => e.miembro_id === m.id).length;
    const tr = document.createElement("tr");
    tr.innerHTML = `<td><strong>${esc(m.nombre)}</strong></td>` +
      `<td>${puedeEditar
        ? `<select data-traje class="sel-traje ${TRAJE_CLASE[est]||""}">${TRAJE_ESTADOS.map(o=>`<option ${o===est?"selected":""}>${o}</option>`).join("")}</select>`
        : `<span class="pill ${est==="Entregado"?"ok":est==="No Entregado"?"falta":"traje-pend"}">${esc(est)}</span>`}</td>` +
      `<td style="white-space:nowrap">${puedeEditar ? `<button class="small" data-firmar title="Firmar presencialmente">✍️ Firmar</button> <button class="small ghost" data-solicitar title="Solicitar firma por email">✉️</button> ` : ""}<button class="small ghost" data-reg="${m.id}" title="Ver todos sus justificantes">📋 Registros${nJ?` (${nJ})`:""}</button></td>`;
    const s = tr.querySelector("[data-traje]");
    if (s){
      s.onchange = async () => {
        const anterior = m.traje_estado || "Pendiente";
        m.traje_estado = s.value;
        try { await saveMiembro(m); renderTrajes(); }
        catch(e){ m.traje_estado = anterior; alert(e.message); renderTrajes(); }
      };
    }
    const f = tr.querySelector("[data-firmar]");
    if (f) f.onclick = () => formFirma(m);
    const fsol = tr.querySelector("[data-solicitar]");
    if (fsol) fsol.onclick = () => formSolicitudFirma(m);
    const rg = tr.querySelector("[data-reg]");
    if (rg) rg.onclick = () => verRegistros(m.id);
    tb.appendChild(tr);
  });
}
$("#search-trajes").oninput = renderTrajes;
$("#filter-traje").onchange = renderTrajes;

$("#btn-export-trajes").onclick = () => {
  const head = ["NOMBRE","TRAJE"];
  const rows = MIEMBROS.filter(m => +m.convocado === 1).slice().sort((a,b)=>a.nombre.localeCompare(b.nombre,"es"))
    .map(m=>[m.nombre, m.traje_estado||"Pendiente"]);
  const csv = [head,...rows].map(r=>r.map(v=>`"${String(v??"").replace(/"/g,'""')}"`).join(";")).join("\n");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob(["\ufeff"+csv],{type:"text/csv"}));
  a.download = "trajes_banda.csv"; a.click();
};
$("#file-import-trajes").onchange = e => {
  const f = e.target.files[0]; if (!f) return;
  if (!tiene("inventario.editar")){ alert("Sin permiso para editar."); e.target.value=""; return; }
  const r = new FileReader();
  r.onload = async () => {
    try {
      // Igual que en inventario: UTF-8 estricto y caída a Windows-1252 (Excel en español)
      let text;
      try { text = new TextDecoder("utf-8", {fatal:true}).decode(r.result); }
      catch { text = new TextDecoder("windows-1252").decode(r.result); }
      text = text.replace(/^\ufeff/, "");
      const lines = text.split(/\r?\n/).filter(l=>l.trim());
      if (lines.length < 2){ alert("El CSV está vacío o no tiene filas de datos."); return; }
      const delim = detectarDelim(lines.slice(0, Math.min(5, lines.length)));
      const filas = lines.map(l => parseCSVLine(l, delim).map(x=>x.trim()));
      const head = filas[0].map(h => h.replace(/^"|"$/g, "").trim().toUpperCase());
      const idxNombre = head.indexOf("NOMBRE");
      let idxTraje = head.indexOf("TRAJE");
      if (idxTraje < 0) idxTraje = head.indexOf("ESTADO");
      if (idxTraje < 0) idxTraje = head.indexOf("ESTADO DEL TRAJE");
      if (idxNombre < 0 || idxTraje < 0){ alert("El CSV debe tener columnas NOMBRE y TRAJE."); return; }
      const normEstado = v => TRAJE_ESTADOS.find(o => o.toLowerCase() === String(v ?? "").trim().toLowerCase()) || null;
      let ok = 0, fallos = 0;
      const errores = [];
      for (const c of filas.slice(1)){
        const nombre = (c[idxNombre] || "").replace(/^"|"$/g, "").trim();
        const estadoTxt = (c[idxTraje] || "").replace(/^"|"$/g, "");
        if (!nombre){ fallos++; continue; }
        const m = MIEMBROS.find(x => x.nombre.toLowerCase() === nombre.toLowerCase());
        const est = normEstado(estadoTxt);
        if (!m){ fallos++; errores.push(nombre + " (no encontrado)"); continue; }
        if (!est){ fallos++; errores.push(nombre + " (estado inválido: " + estadoTxt + ")"); continue; }
        if ((m.traje_estado || "Pendiente") === est){ ok++; continue; }
        try{
          await api("/api/miembros/"+m.id,{method:"PUT",body:{...m, traje_estado:est}});
          m.traje_estado = est; ok++;
        }catch(err){ fallos++; errores.push(nombre + " (" + err.message + ")"); }
      }
      alert(`Importación terminada: ${ok} estado(s) actualizado(s)${fallos ? `, ${fallos} fila(s) con errores: ` + errores.slice(0,10).join("; ") + (errores.length>10?"…":"") : ""}.`);
    } finally {
      e.target.value=""; await reloadAll();
    }
  };
  r.readAsArrayBuffer(f);
};

/* Prendas asignadas a un miembro (para el detalle de la entrega) */
function itemsAsignados(m){
  const out = [];
  for (const c of CAMPOS){
    const v = String(m[c.clave] ?? "").trim();
    if (!v || NO_FIS.includes(v)) continue;
    if (c.stock === "unidades" && (c.no_consume||[]).includes(v)) continue;
    out.push(`${c.etiqueta}: ${v}`);
  }
  return out;
}
/* Pad de firma: dibujar con dedo o ratón */
function montarPad(padId = "firma-pad", btnId = "firma-limpiar"){
  const cv = document.getElementById(padId);
  const ctx = cv.getContext("2d");
  const dpr = window.devicePixelRatio || 1;
  const w = cv.clientWidth, h = 180;
  cv.width = w * dpr; cv.height = h * dpr;
  ctx.scale(dpr, dpr);
  ctx.lineWidth = 2.5; ctx.lineCap = "round"; ctx.lineJoin = "round"; ctx.strokeStyle = "#1e1b4b";
  let dibujando = false, hayTinta = false, last = null;
  const pos = e => { const r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  cv.addEventListener("pointerdown", e => { dibujando = true; hayTinta = true; last = pos(e); try { cv.setPointerCapture(e.pointerId); } catch {} });
  cv.addEventListener("pointermove", e => { if (!dibujando) return; e.preventDefault(); const p = pos(e); ctx.beginPath(); ctx.moveTo(last[0], last[1]); ctx.lineTo(p[0], p[1]); ctx.stroke(); last = p; });
  const fin = () => { dibujando = false; };
  cv.addEventListener("pointerup", fin);
  cv.addEventListener("pointercancel", fin);
  document.getElementById(btnId).onclick = () => { ctx.clearRect(0, 0, w, h); hayTinta = false; };
  return { dataURL: () => cv.toDataURL("image/png"), hayTinta: () => hayTinta };
}
/* Firmar movimiento presencial (entrega o devolución) + email de confirmación al integrante */
async function formFirma(m, tipoIni){
  let email = "";
  try { email = (await api("/api/miembros/"+m.id+"/email")).email || ""; } catch {}
  const items = itemsAsignados(m);
  const esDevIni = tipoIni === "devolucion";
  openModal(`Firmar — ${m.nombre}`, `
    <p class="muted">Movimiento:</p>
    <div class="perms" style="margin:0 0 8px">
      <label><input type="radio" name="f-tipo" value="entrega" ${esDevIni?"":"checked"}> 📥 Entrega (recibe)</label>
      <label><input type="radio" name="f-tipo" value="devolucion" ${esDevIni?"checked":""}> 📤 Devolución (devuelve)</label>
    </div>
    <p class="muted" id="f-items-lbl">Recibe:</p>
    <p>${items.length ? items.map(i=>`<span class="pill ok" style="margin:2px">${esc(i)}</span>`).join("") : `<span class="muted">Sin prendas asignadas</span>`}</p>
    <label>Email del integrante<input id="f-ent-email" type="email" value="${esc(email)}" placeholder="nombre@email.com"></label>
    <label>Firma aquí (dedo o ratón)<canvas id="firma-pad"></canvas></label>
    <div class="modal-actions" style="justify-content:flex-start;margin:4px 0 0"><button type="button" id="firma-limpiar" class="ghost small">Limpiar firma</button></div>
    <label><input type="checkbox" id="f-ent-traje" checked style="width:auto"> <span id="f-ent-traje-lbl">Marcar traje como Entregado</span></label>
    <p class="muted">Se guarda la firma, se genera el justificante en PDF y se envía por correo al integrante.</p>`, async () => {
      const tipo = (document.querySelector('input[name="f-tipo"]:checked')||{}).value === "devolucion" ? "devolucion" : "entrega";
      const mail = $("#f-ent-email").value.trim();
      if (!mail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mail)){ alert("Email no válido."); return false; }
      if (!pad.hayTinta()){ alert("Falta la firma."); return false; }
      const r = await api("/api/entregas",{method:"POST",body:{miembro_id:m.id, firma:pad.dataURL(), email:mail, marcar_entregado:$("#f-ent-traje").checked, tipo}});
      await reloadAll();
      alert(r.email_enviado ? `Movimiento guardado y correo enviado a ${mail}. ✅` : `Movimiento guardado, pero el correo no se pudo enviar: ${r.aviso || "SMTP sin configurar"}.`);
    });
  const syncTipo = () => {
    const t = (document.querySelector('input[name="f-tipo"]:checked')||{}).value === "devolucion" ? "devolucion" : "entrega";
    $("#f-items-lbl").textContent = t === "devolucion" ? "Devuelve:" : "Recibe:";
    $("#f-ent-traje-lbl").textContent = t === "devolucion" ? "Marcar traje como Pendiente" : "Marcar traje como Entregado";
  };
  document.querySelectorAll('input[name="f-tipo"]').forEach(x => x.onchange = syncTipo);
  syncTipo();
  const pad = montarPad();
}
/* Solicitar firma por email: se envía un enlace válido 7 días para firmar a distancia */
async function formSolicitudFirma(m){
  let email = "";
  try { email = (await api("/api/miembros/"+m.id+"/email")).email || ""; } catch {}
  const items = itemsAsignados(m);
  openModal(`Solicitar firma — ${m.nombre}`, `
    <p class="muted">Movimiento:</p>
    <div class="perms" style="margin:0 0 8px">
      <label><input type="radio" name="f-sol-tipo" value="entrega" checked> 📥 Entrega (recibe)</label>
      <label><input type="radio" name="f-sol-tipo" value="devolucion"> 📤 Devolución (devuelve)</label>
    </div>
    <p class="muted">Prendas:</p>
    <p>${items.length ? items.map(i=>`<span class="pill ok" style="margin:2px">${esc(i)}</span>`).join("") : `<span class="muted">Sin prendas asignadas</span>`}</p>
    <label>Email del integrante<input id="f-sol-email" type="email" value="${esc(email)}" placeholder="nombre@email.com"></label>
    <label><input type="checkbox" id="f-sol-traje" checked style="width:auto"> <span id="f-sol-traje-lbl">Al firmar: marcar traje como Entregado</span></label>
    ${/localhost|127\.0\.0\.1/.test(CONFIG.base_url || "") ? `<p class="error">⚠️ La URL base es local (${esc(CONFIG.base_url || "http://localhost:3000")}): el enlace solo funcionará en este equipo y es más probable que el correo acabe en spam. Cámbiala en Admin → SMTP por la dirección pública o de red.</p>` : ""}
    <p class="muted">Se enviará un email con un enlace válido durante 7 días para firmar. Podrás reenviarlo o copiar el enlace desde Justificantes.</p>`, async () => {
      const tipo = (document.querySelector('input[name="f-sol-tipo"]:checked')||{}).value === "devolucion" ? "devolucion" : "entrega";
      const mail = $("#f-sol-email").value.trim();
      if (!mail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mail)){ alert("Email no válido."); return false; }
      const r = await api("/api/entregas/solicitar",{method:"POST",body:{miembro_id:m.id, email:mail, tipo, marcar:$("#f-sol-traje").checked}});
      await reloadAll();
      alert(r.email_enviado ? `Solicitud enviada a ${mail}. ✅` : `Solicitud creada pero el correo no se pudo enviar (${r.aviso || "SMTP sin configurar"}). Quedó como pendiente: podrás reenviarla desde Justificantes.`);
    });
  const syncTipoSol = () => {
    const t = (document.querySelector('input[name="f-sol-tipo"]:checked')||{}).value === "devolucion" ? "devolucion" : "entrega";
    $("#f-sol-traje-lbl").textContent = t === "devolucion" ? "Al firmar: marcar traje como Pendiente" : "Al firmar: marcar traje como Entregado";
  };
  document.querySelectorAll('input[name="f-sol-tipo"]').forEach(x => x.onchange = syncTipoSol);
  syncTipoSol();
}

/* Firma remota: página pública que se abre desde el enlace del email (sin login) */
async function initFirmaPublica(token){
  const err = m => { $("#firmar-error").textContent = m; };
  err(""); $("#firmar-ok").textContent = "";
  $("#firmar-body").classList.add("hidden");
  let d;
  try {
    const r = await fetch("/api/firmar/" + token);
    d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(d.error || "Enlace no válido");
  } catch(e){ err(e.message); return; }
  const esDev = (d.tipo || "entrega") === "devolucion";
  $("#firmar-titulo").textContent = esDev ? "Firmar devolución" : "Firmar entrega";
  $("#firmar-sub").textContent = `${d.miembro} · Caduca: ${new Date(d.expira_en).toLocaleDateString("es-ES",{day:"2-digit",month:"2-digit",year:"numeric"})}`;
  $("#firmar-items").innerHTML = d.items?.length
    ? d.items.map(i => `<span class="pill ok" style="margin:2px">${esc(i)}</span>`).join("")
    : `<span class="muted">Sin prendas asignadas</span>`;
  $("#firmar-email").textContent = d.email || "—";
  $("#firmar-body").classList.remove("hidden");
  const pad = montarPad("firma-pad-pub", "firma-limpiar-pub");
  $("#firmar-enviar").onclick = async () => {
    err(""); $("#firmar-ok").textContent = "";
    if (!pad.hayTinta()){ err("Falta la firma."); return; }
    $("#firmar-enviar").disabled = true;
    try {
      const r = await fetch("/api/firmar/" + token, {method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify({firma:pad.dataURL()})});
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || "No se pudo guardar la firma");
      $("#firmar-body").classList.add("hidden");
      $("#firmar-ok").textContent = "✅ ¡Gracias! Tu firma ha quedado registrada. Ya puedes cerrar esta página.";
    } catch(e2){ err(e2.message); }
    finally { $("#firmar-enviar").disabled = false; }
  };
}

/* Vista previa del justificante en pantalla, con descarga e impresión directa */
/* Copiar texto al portapapeles (con alternativa para navegadores antiguos) */
async function copiarAlPortapapeles(texto){
  try {
    await navigator.clipboard.writeText(texto);
    return true;
  } catch {
    try {
      const ta = document.createElement("textarea");
      ta.value = texto; ta.style.position = "fixed"; ta.style.opacity = "0";
      document.body.appendChild(ta); ta.select();
      const ok = document.execCommand("copy");
      ta.remove();
      return ok;
    } catch { return false; }
  }
}
async function descargarPDF(id){
  try {
    const r = await fetch(`/api/entregas/${id}/pdf`, {headers:{Authorization:"Bearer "+token()}});
    if (!r.ok) throw new Error();
    const blob = await r.blob();
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `justificante_${id}.pdf`; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  } catch { alert("No se pudo descargar el justificante."); }
}
function imprimirRecibo(){
  document.body.classList.add("print-receipt");
  const done = () => { document.body.classList.remove("print-receipt"); window.removeEventListener("afterprint", done); };
  window.addEventListener("afterprint", done);
  window.print();
  setTimeout(() => document.body.classList.remove("print-receipt"), 1500);
}
async function verJustificante(id){
  const e = ENTREGAS.find(x => x.id === +id);
  if (!e) return;
  const m = MIEMBROS.find(x => x.id === e.miembro_id);
  const nombre = e.miembro_nombre || m?.nombre || "";
  const esDev = (e.tipo || "entrega") === "devolucion";
  let items = [];
  try { const d = JSON.parse(e.detalle || "[]"); if (Array.isArray(d)) items = d; } catch {}
  let firmaURL = "";
  try {
    const r = await fetch(`/api/entregas/${e.id}/firma`, {headers:{Authorization:"Bearer "+token()}});
    if (r.ok) firmaURL = URL.createObjectURL(await r.blob());
  } catch {}
  openInfo(`Justificante ${esDev ? "de devolución" : "de entrega"} — ${nombre}`, `
    <div class="recibo">
      <h2 style="text-align:center">${esc(CONFIG.brand_name || "Inventario Banda")}</h2>
      <p style="text-align:center" class="muted">Justificante de ${esDev ? "devolución" : "entrega"} de inventario</p>
      <p><strong>Integrante:</strong> ${esc(nombre)}<br>
      <strong>Email:</strong> ${esc(e.email || "—")}<br>
      <strong>Fecha:</strong> ${esc(new Date(e.fecha).toLocaleString("es-ES"))}<br>
      <strong>Movimiento:</strong> ${esDev ? "Devolución" : "Entrega"}</p>
      <p><strong>Prendas:</strong></p>
      ${items.length ? `<ul>${items.map(i => `<li>${esc(i)}</li>`).join("")}</ul>` : `<p class="muted">Sin prendas asignadas</p>`}
      <p><strong>Firma:</strong><br>${firmaURL ? `<img class="firma" src="${firmaURL}">` : `<span class="muted">(sin firma archivada)</span>`}</p>
      <p class="muted" style="font-size:.8em;text-align:center">Firmado presencialmente · Registro #${e.id}</p>
      <div class="modal-actions no-print" style="justify-content:flex-start">
        <button class="primary small" id="recibo-imprimir">🖨 Imprimir</button>
        <button class="ghost small" id="recibo-pdf">⬇ Descargar PDF</button>
      </div>
    </div>`);
  $("#recibo-imprimir").onclick = imprimirRecibo;
  $("#recibo-pdf").onclick = () => descargarPDF(e.id);
}
/* Historial de justificantes de un integrante, agrupados en entregas y devoluciones */
function verRegistros(mid){
  const m = MIEMBROS.find(x => x.id === +mid);
  const lista = ENTREGAS.filter(e => e.miembro_id === +mid).sort((a,b)=>b.fecha-a.fecha);
  const nombre = m?.nombre || lista[0]?.miembro_nombre || "—";
  const puedeEditar = tiene("inventario.editar");
  const fmtF = t => t ? new Date(t).toLocaleString("es-ES",{day:"2-digit",month:"2-digit",hour:"2-digit",minute:"2-digit",year:"numeric"}) : "—";
  const bloque = (tipo, titulo, icono) => {
    const rows = lista.filter(e => (e.tipo || "entrega") === tipo);
    let h = `<h4 style="margin:8px 0 4px">${icono} ${titulo} (${rows.length})</h4>`;
    if (!rows.length) return h + `<p class="muted">Ninguna.</p>`;
    return h + rows.map(e => {
      const est = e.estado || "firmado";
      const [pillCls, pillTxt] = ESTADOS_JUST[est] || ESTADOS_JUST.firmado;
      let items = [];
      try { const d = JSON.parse(e.detalle || "[]"); if (Array.isArray(d)) items = d; } catch {}
      return `<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;padding:7px 2px;border-bottom:1px solid var(--line)">
        <div><strong>${esc(fmtF(e.fecha))}</strong> <span class="pill ${pillCls}">${pillTxt}</span><br>
        <span class="muted" title="${esc(items.join(" · ") || "Sin prendas")}">${items.length ? esc(items.length + (items.length === 1 ? " prenda" : " prendas")) : "Sin prendas"}</span></div>
        <div style="white-space:nowrap">${est === "firmado"
          ? `<button class="small ghost" data-rv="${e.id}" title="Ver justificante">👁</button> <button class="small ghost" data-rp="${e.id}" title="Descargar PDF">🧾</button>`
          : (puedeEditar ? `<button class="small ghost" data-rr="${e.id}" title="Reenviar solicitud por email">↻</button>` : "")}</div>
      </div>`;
    }).join("");
  };
  openInfo(`📋 Registros — ${esc(nombre)}`,
    bloque("entrega", "Entregas", "📥") + bloque("devolucion", "Devoluciones", "📤"));
  $("#modal-body").querySelectorAll("[data-rv]").forEach(b => b.onclick = () => verJustificante(+b.dataset.rv));
  $("#modal-body").querySelectorAll("[data-rp]").forEach(b => b.onclick = () => descargarPDF(+b.dataset.rp));
  $("#modal-body").querySelectorAll("[data-rr]").forEach(b => b.onclick = () => reenviarJustificante(+b.dataset.rr, () => verRegistros(mid)));
}
/* Reenvía una solicitud de firma pendiente o expirada (renueva el enlace 7 días) */
async function reenviarJustificante(id, trasOk){
  if (!confirm("¿Reenviar la solicitud de firma? El enlace se renueva por 7 días.")) return;
  try {
    const r = await api(`/api/entregas/${id}/reenviar`,{method:"POST",body:{}});
    await reloadAll();
    if (typeof trasOk === "function") trasOk();
    alert(r.email_enviado ? "Solicitud reenviada. ✅" : `No se pudo enviar el correo: ${r.aviso || "SMTP sin configurar"}.`);
  } catch(err){ alert(err.message); }
}

/* ---------- Justificantes: historial de entregas y devoluciones firmadas ---------- */
const ESTADOS_JUST = {
  firmado: ["ok", "✓ Firmado"],
  enviado: ["aviso", "✉️ Enviado"],
  pendiente: ["aviso", "⏳ Pendiente"],
  expirado: ["falta", "⌛ Expirado"],
};
function estadoJust(e){ return e.estado || "firmado"; }
function renderJustificantes(){
  const puedeEditar = tiene("inventario.editar");
  const q = ($("#search-just").value||"").toLowerCase(), f = $("#filter-just").value, fe = $("#filter-just-est").value;
  const lista = ENTREGAS.slice().sort((a,b)=>b.fecha-a.fecha)
    .filter(e => !q || (e.miembro_nombre||"").toLowerCase().includes(q))
    .filter(e => !f || (e.tipo||"entrega")===f)
    .filter(e => !fe || estadoJust(e)===fe);
  const nE = ENTREGAS.filter(e=>(e.tipo||"entrega")==="entrega").length;
  const nD = ENTREGAS.filter(e=>(e.tipo||"entrega")==="devolucion").length;
  $("#count-just").textContent = `🧾 ${ENTREGAS.length} justificantes · 📥 ${nE} entregas · 📤 ${nD} devoluciones`;
  const tb = $("#tabla-just tbody"); tb.innerHTML = "";
  if (!lista.length) tb.innerHTML = `<tr><td colspan="6" class="muted" style="text-align:center;padding:20px">No hay justificantes todavía. Se crean al firmar entregas o devoluciones en Trajes, o al solicitar firmas por email.</td></tr>`;
  lista.forEach(e => {
    const esDev = (e.tipo || "entrega") === "devolucion";
    const est = estadoJust(e);
    const [pillCls, pillTxt] = ESTADOS_JUST[est] || ESTADOS_JUST.firmado;
    let items = [];
    try { const d = JSON.parse(e.detalle || "[]"); if (Array.isArray(d)) items = d; } catch {}
    const tr = document.createElement("tr");
    tr.innerHTML = `<td style="white-space:nowrap">${esc(new Date(e.fecha).toLocaleString("es-ES",{day:"2-digit",month:"2-digit",hour:"2-digit",minute:"2-digit"}))}</td>
      <td><strong>${esc(e.miembro_nombre || "—")}</strong></td>
      <td><span class="pill ${esDev ? "traje-pend" : "ok"}">${esDev ? "📤 Devolución" : "📥 Entrega"}</span>${e.email_enviado ? "" : ` <span class="pill falta" title="El correo no se pudo enviar">sin email</span>`}</td>
      <td><span class="pill ${pillCls}">${pillTxt}</span></td>
      <td class="muted" title="${esc(items.join(" · ") || "Sin prendas")}">${items.length ? esc(items.length + (items.length === 1 ? " prenda" : " prendas")) : "—"}</td>
      <td style="white-space:nowrap">${est === "firmado"
        ? `<button class="small ghost" data-verjust="${e.id}" title="Ver justificante">👁 Ver</button> <button class="small ghost" data-pdfjust="${e.id}" title="Descargar PDF">🧾 PDF</button>`
        : (puedeEditar && ["enviado","pendiente","expirado"].includes(est) ? `${est !== "expirado" ? `<button class="small ghost" data-copiar="${e.id}" title="Copiar enlace de firma para enviarlo por WhatsApp u otro medio">📋 Enlace</button> ` : ""}<button class="small ghost" data-reenviar="${e.id}" title="Reenviar solicitud por email">↻ Reenviar</button>` : `<span class="muted">—</span>`)}</td>`;
    const vj = tr.querySelector("[data-verjust]");
    if (vj) vj.onclick = () => verJustificante(e.id);
    const pj = tr.querySelector("[data-pdfjust]");
    if (pj) pj.onclick = () => descargarPDF(e.id);
    const cj = tr.querySelector("[data-copiar]");
    if (cj) cj.onclick = async () => {
      try {
        const r = await api(`/api/entregas/${e.id}/enlace`,{method:"POST",body:{}});
        const ok = await copiarAlPortapapeles(r.enlace);
        await reloadAll();
        alert(ok ? "Enlace copiado al portapapeles. ✅" : "Enlace listo (cópialo manualmente):\n" + r.enlace);
      } catch(err){ alert(err.message); }
    };
    const rj = tr.querySelector("[data-reenviar]");
    if (rj) rj.onclick = () => reenviarJustificante(e.id);
    tb.appendChild(tr);
  });
}
$("#search-just").oninput = renderJustificantes;
$("#filter-just").onchange = renderJustificantes;
$("#filter-just-est").onchange = renderJustificantes;

/* ---------- Stock (bloques dinámicos desde el panel admin) ---------- */
const asigCuenta = (clave, valor) => MIEMBROS.filter(m=>(m[clave]||"")===valor).length;
/* Nombres de quien tiene asignado ese artículo/talla (mismo criterio que el contador) */
function asigNombres(clave, valor, esTallas){
  return MIEMBROS
    .filter(m => esTallas
      ? (m[clave]||"") === valor
      : (m[clave] && !NO_FIS.includes(m[clave]) && !(campoPorClave(clave)?.no_consume||[]).includes(m[clave])))
    .map(m => m.nombre)
    .sort((a,b) => a.localeCompare(b, "es"));
}
/* Muestra el listado de personas asignadas */
function verAsignados(tipo, clave, valor){
  const def = campoPorClave(clave);
  const etiqueta = def?.etiqueta || clave;
  const nombres = asigNombres(clave, valor, tipo === "tallas");
  const donde = tipo === "tallas" ? `la talla ${valor}` : `este artículo`;
  openInfo(`${etiqueta} — ${nombres.length} persona${nombres.length===1?"":"s"} con ${donde}`,
    nombres.length
      ? `<ul class="lista-asignados">${nombres.map(n=>`<li>${esc(n)}</li>`).join("")}</ul>`
      : `<p class="muted">Nadie tiene ${donde} asignado.</p>`);
}
/* Celda del contador "Asignada": clickable si hay alguien */
const celdaAsig = (n, tipo, clave, valor) => n
  ? `<td class="celda-asig"><button class="link-asig" data-ver-asig data-tipo="${tipo}" data-clave="${esc(clave)}" data-valor="${esc(valor)}" title="Ver quién lo tiene asignado">${n}</button></td>`
  : `<td>0</td>`;

/* Orden de los bloques en Stock y Totales.
   Zapatos y gorros van a ancho completo (ocupan toda la rejilla, como lo de arriba). */
const STOCK_ORDEN = ["camisa","chaqueta","pantalon","zapatos","gorro","pluma","cinturon","coletero","bandolera","gala"];
const STOCK_ANCHO_COMPLETO = new Set(["camisa","chaqueta","pantalon","zapatos","gorro"]);

function renderStock(){
  const editable = tiene("stock.editar");
  let totStock=0, totAsig=0; const resumen=[];
  const grid = $("#stock-grid"); grid.innerHTML = "";
  const bloques = CAMPOS.filter(c=>c.stock !== "no").slice().sort((a,b)=>{
    const ia = STOCK_ORDEN.indexOf(a.clave), ib = STOCK_ORDEN.indexOf(b.clave);
    return (ia<0?999:ia) - (ib<0?999:ib) || a.orden-b.orden;
  });
  for (const c of bloques){
    const block = document.createElement("div"); block.className = "stock-block";
    if (STOCK_ANCHO_COMPLETO.has(c.clave)) block.classList.add("ancho-completo");
    if (c.stock === "tallas"){
      let sS=0, sA=0;
      const filas = c.opciones.filter(t=>t && !NO_FIS.includes(t)).map(t=>{
        const st = +(STOCK[c.clave]?.[t] ?? 0), a = asigCuenta(c.clave, t), disp = st-a;
        sS+=st; sA+=a;
        return `<tr><td><strong>${esc(t)}</strong></td>
          <td><input type="number" min="0" class="stock-input" data-cat="${esc(c.clave)}" data-talla="${esc(t)}" value="${st}" ${editable?"":"disabled"}></td>
          ${celdaAsig(a, "tallas", c.clave, t)}<td class="${disp<0?"neg":"pos"}">${disp}</td>
          <td>${disp<0?'<span class="pill falta">FALTA '+(-disp)+'</span>':disp===0?'<span class="pill aviso">Justo</span>':'<span class="pill ok">OK</span>'}</td></tr>`;
      }).join("");
      totStock+=sS; totAsig+=sA; resumen.push({label:c.etiqueta, stock:sS, asig:sA});
      block.innerHTML = `<h3>${esc(c.etiqueta)}</h3><div class="stock-scroll"><table><thead><tr><th>Talla</th><th>Stock</th><th>Asignada</th><th>Disponible</th><th>Estado</th></tr></thead><tbody>${filas}</tbody></table></div>`;
      block.querySelectorAll("input.stock-input").forEach(inp => inp.onchange = async () => {
        await api("/api/stock",{method:"PUT",body:{categoria:inp.dataset.cat,talla:inp.dataset.talla,cantidad:+inp.value||0}});
        const st2=await api("/api/stock"); STOCK=stockObj(st2); renderStock(); renderSolicitudes();
      });
    } else if (c.stock === "unidades"){
      const as = MIEMBROS.filter(m=>{ const v=m[c.clave]; return v && !NO_FIS.includes(v) && !(c.no_consume||[]).includes(v); }).length;
      const st = +(STOCK.accesorios?.[c.clave] ?? 0), disp = st-as;
      totStock+=st; totAsig+=as; resumen.push({label:c.etiqueta, stock:st, asig:as});
      block.innerHTML = `<h3>${esc(c.etiqueta)} (unidades)</h3><div class="stock-scroll"><table><thead><tr><th>Artículo</th><th>Stock</th><th>Asignado</th><th>Disponible</th><th>Estado</th></tr></thead><tbody>
        <tr><td><strong>${esc(c.etiqueta)}</strong></td>
        <td><input type="number" min="0" class="stock-input" value="${st}" ${editable?"":"disabled"}></td>
        ${celdaAsig(as, "unidades", c.clave, c.clave)}<td class="${disp<0?"neg":"pos"}">${disp}</td>
        <td>${disp<0?'<span class="pill falta">FALTA '+(-disp)+'</span>':disp===0?'<span class="pill aviso">Justo</span>':'<span class="pill ok">OK</span>'}</td></tr></tbody></table></div>`;
      block.querySelector("input").onchange = async e => {
        await api("/api/stock",{method:"PUT",body:{categoria:"accesorios",talla:c.clave,cantidad:+e.target.value||0}});
        const st2=await api("/api/stock"); STOCK=stockObj(st2); renderStock(); renderSolicitudes();
      };
    } else if (c.stock === "resumen"){
      const counts = {};
      for (const m of MIEMBROS){ const v=(m[c.clave]||"").trim(); counts[v||"—"]=(counts[v||"—"]||0)+1; }
      const faltan = MIEMBROS.filter(m=>esFaltaCli(c, m[c.clave])).length;
      const filas = c.opciones.map(o=>`<tr><td><strong>${esc(o)}</strong></td><td>${counts[o]||0}</td></tr>`).join("") +
        Object.entries(counts).filter(([k])=>!c.opciones.includes(k) && k!=="—").map(([k,n])=>`<tr><td><strong>${esc(k)}</strong></td><td>${n}</td></tr>`).join("") +
        `<tr><td><strong>Faltan</strong></td><td class="${faltan?"neg":"pos"}">${faltan}</td></tr>
         <tr><td><strong>TOTAL</strong></td><td><strong>${MIEMBROS.length-faltan}</strong></td></tr>`;
      block.innerHTML = `<h3>${esc(c.etiqueta)} (resumen)</h3><div class="stock-scroll"><table><thead><tr><th>Tipo</th><th>Asignadas</th></tr></thead><tbody>${filas}</tbody></table></div>`;
    }
    grid.appendChild(block);
  }
  // Clic en el número de "Asignada" → listado de personas
  grid.querySelectorAll("[data-ver-asig]").forEach(btn => btn.onclick = () => {
    verAsignados(btn.dataset.tipo, btn.dataset.clave, btn.dataset.valor);
  });
  $("#cards-resumen").innerHTML = `
    <div class="card"><span class="muted">Total prendas (stock)</span><b>${totStock}</b></div>
    <div class="card"><span class="muted">Total asignado</span><b>${totAsig}</b></div>
    <div class="card"><span class="muted">Total por asignar</span><b class="${totStock-totAsig<0?"neg":"pos"}">${totStock-totAsig}</b></div>
    <div class="card"><span class="muted">Miembros</span><b>${MIEMBROS.length}</b></div>
    ` + resumen.map(r=>`<div class="card"><span class="muted">${esc(r.label)}</span><b>${r.asig} / ${r.stock}</b><span class="muted">asig. / stock (disp: ${r.stock-r.asig})</span></div>`).join("");
}

/* ---------- Material e instrumentos (control de cantidades, sin asignaciones) ---------- */
function renderMaterial(){
  const editable = tiene("stock.editar");
  let totUnidades=0;
  const grid = $("#material-grid"); grid.innerHTML = "";
  for (const g of MATERIAL){
    const block = document.createElement("div"); block.className = "stock-block";
    let sU=0;
    const filas = (g.items||[]).map(t => {
      const st = +t.cantidad||0;
      sU+=st;
      return `<tr><td><strong>${esc(t.nombre)}</strong></td>
        <td><input type="number" min="0" class="stock-input" data-mat="${t.id}" value="${st}" ${editable?"":"disabled"}></td></tr>`;
    }).join("");
    totUnidades+=sU;
    block.innerHTML = `<h3>${esc(g.nombre)}</h3><div class="stock-scroll"><table><thead><tr><th>Artículo</th><th>Cantidad</th></tr></thead><tbody>${filas || `<tr><td colspan="2" class="muted" style="text-align:center">Sin artículos en este grupo</td></tr>`}</tbody></table></div>`;
    block.querySelectorAll("input.stock-input").forEach(inp => inp.onchange = async () => {
      try { await api("/api/material/items/"+inp.dataset.mat+"/stock",{method:"PUT",body:{cantidad:+inp.value||0}}); await reloadMaterial(); }
      catch(e){ alert(e.message); await reloadMaterial(); }
    });
    grid.appendChild(block);
  }
  const nArt = MATERIAL.reduce((a,g)=>a+(g.items||[]).length,0);
  $("#cards-resumen-mat").innerHTML = `
    <div class="card"><span class="muted">Total unidades</span><b>${totUnidades}</b></div>
    <div class="card"><span class="muted">Artículos</span><b>${nArt}</b></div>
    <div class="card"><span class="muted">Grupos</span><b>${MATERIAL.length}</b></div>`;
}
async function reloadMaterial(){
  try { MATERIAL = await api("/api/material"); } catch { MATERIAL = []; }
  renderMaterial(); renderSolicitudes();
}

/* ---------- Panel admin: Material (grupos y catálogo) ---------- */
async function renderMaterialAdmin(){
  const box = $("#lista-material-admin");
  box.innerHTML = `<p class="muted">Cargando...</p>`;
  let grupos = [];
  try { grupos = await api("/api/material"); }
  catch(e){ box.innerHTML = `<p class="error">Error: ${esc(e.message)}</p>`; return; }
  $("#btn-nuevo-grupo").onclick = () => formGrupo(null);
  $("#btn-nuevo-material").onclick = () => formMaterialItem(null, grupos[0]?.id);
  box.innerHTML = grupos.length ? grupos.map(g => `
    <div class="sol-card propuesta" style="margin-bottom:12px">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">
        <div><strong>${esc(g.nombre)}</strong> <span class="muted">(${(g.items||[]).length} artículos)</span></div>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <button class="primary small" data-mg-add="${g.id}">+ Artículo</button>
          <button class="small" data-mg-edit="${g.id}">✏️</button>
          <button class="danger small" data-mg-del="${g.id}">✕</button>
        </div>
      </div>
      ${(g.items||[]).length ? `<div class="table-wrap" style="margin-top:8px;max-height:220px"><table><thead><tr><th>Artículo</th><th>Stock</th><th>Asignados</th><th></th></tr></thead><tbody>` +
        g.items.map(it => `<tr><td><strong>${esc(it.nombre)}</strong></td><td>${it.cantidad}</td><td>${it.asignados||0}</td>
          <td style="white-space:nowrap"><button class="small" data-mi-edit="${it.id}" data-g="${g.id}">✏️</button> <button class="danger small" data-mi-del="${it.id}">✕</button></td></tr>`).join("") + `</tbody></table></div>`
        : `<p class="muted">Sin artículos en este grupo.</p>`}
    </div>`).join("") : `<p class="muted">No hay grupos. Crea el primero con "+ Nuevo grupo".</p>`;
  box.querySelectorAll("[data-mg-add]").forEach(b => b.onclick = () => formMaterialItem(null, +b.dataset.mgAdd));
  box.querySelectorAll("[data-mg-edit]").forEach(b => b.onclick = () => formGrupo(grupos.find(x=>x.id===+b.dataset.mgEdit)));
  box.querySelectorAll("[data-mg-del]").forEach(b => b.onclick = async () => {
    if (!confirm("¿Eliminar este grupo? Solo se puede si no tiene artículos.")) return;
    try { await api("/api/material/grupos/"+b.dataset.mgDel,{method:"DELETE"}); await recargarMaterialAdmin(); }
    catch(e){ alert(e.message); }
  });
  box.querySelectorAll("[data-mi-edit]").forEach(b => {
    let item = null;
    for (const g of grupos){ const f = (g.items||[]).find(x=>x.id===+b.dataset.miEdit); if (f){ item = {...f, grupo_id:g.id}; break; } }
    b.onclick = () => formMaterialItem(item, +b.dataset.g);
  });
  box.querySelectorAll("[data-mi-del]").forEach(b => b.onclick = async () => {
    if (!confirm("¿Eliminar este artículo del catálogo? Se quitarán también sus asignaciones.")) return;
    try { await api("/api/material/items/"+b.dataset.miDel,{method:"DELETE"}); await recargarMaterialAdmin(); }
    catch(e){ alert(e.message); }
  });
}
async function recargarMaterialAdmin(){
  try { MATERIAL = await api("/api/material"); } catch { MATERIAL = []; }
  renderMaterialAdmin(); renderMaterial(); renderSolicitudes();
}
function formGrupo(g){
  const isNew = !g;
  openModal(isNew?"Nuevo grupo":"Editar grupo", `
    <label>Nombre del grupo<input id="g-nombre" value="${esc(g?.nombre||"")}" placeholder="Ej: Viento metal"></label>
    ${isNew?"":`<p class="muted">Los artículos del grupo se conservan.</p>`}`, async () => {
    const nombre = $("#g-nombre").value.trim();
    if (!nombre){ alert("Falta el nombre."); return false; }
    if (isNew) await api("/api/material/grupos",{method:"POST",body:{nombre}});
    else await api("/api/material/grupos/"+g.id,{method:"PUT",body:{nombre}});
    await recargarMaterialAdmin();
  });
}
async function formMaterialItem(it, grupoIdDef){
  const isNew = !it;
  let grupos = [];
  try { grupos = await api("/api/material"); } catch {}
  if (!grupos.length){ alert("Crea primero un grupo."); return; }
  const gid = it?.grupo_id ?? grupoIdDef ?? grupos[0].id;
  openModal(isNew?"Nuevo artículo":"Editar artículo", `
    <label>Nombre<input id="mi-nombre" value="${esc(it?.nombre||"")}" placeholder="Ej: Trompeta"></label>
    <div class="grid2">
      <label>Grupo<select id="mi-grupo">${grupos.map(g=>`<option value="${g.id}" ${g.id===gid?"selected":""}>${esc(g.nombre)}</option>`).join("")}</select></label>
      <label>Stock (unidades)<input id="mi-stock" type="number" min="0" value="${it?.cantidad ?? 1}"></label>
    </div>
    ${isNew?"":`<p class="muted">Asignados actualmente: ${it.asignados||0}. Si bajas el stock por debajo, se marcará como falta.</p>`}`, async () => {
    const nombre = $("#mi-nombre").value.trim();
    if (!nombre){ alert("Falta el nombre."); return false; }
    if (isNew) await api("/api/material/items",{method:"POST",body:{nombre, grupo_id:+$("#mi-grupo").value, cantidad:+$("#mi-stock").value||0}});
    else await api("/api/material/items/"+it.id,{method:"PUT",body:{nombre, grupo_id:+$("#mi-grupo").value, cantidad:+$("#mi-stock").value||0}});
    await recargarMaterialAdmin();
  });
}

/* ---------- Solicitudes ---------- */
const etiqCampo = campo => campoPorClave(campo)?.etiqueta || campo;
function calcular(){
  const s = [];
  for (const c of CAMPOS){
    if (c.stock === "tallas"){
      const asig = {};
      for (const m of MIEMBROS){ const t = m[c.clave]; if (t && !NO_FIS.includes(t)) asig[t] = (asig[t]||0)+1; }
      for (const t of c.opciones.filter(t=>t && !NO_FIS.includes(t))){
        const disp = (+(STOCK[c.clave]?.[t] ?? 0)) - (asig[t]||0);
        if (disp<0) s.push({tipo:"stock", clave:c.clave, talla:t, titulo:`Faltan ${-disp} uds. de ${c.etiqueta} talla ${t}`, detalle:`Stock: ${STOCK[c.clave]?.[t] ?? 0} · Asignadas: ${asig[t]||0}`});
      }
    } else if (c.stock === "unidades"){
      const as = MIEMBROS.filter(m=>{ const v = m[c.clave]; return v && !NO_FIS.includes(v) && !(c.no_consume||[]).includes(v); }).length;
      const disp = (+(STOCK.accesorios?.[c.clave] ?? 0)) - as;
      if (disp<0) s.push({tipo:"stock", clave:c.clave, talla:null, titulo:`Faltan ${-disp} uds. de ${c.etiqueta}`, detalle:`Más asignados que unidades en stock.`});
    }
  }
  for (const m of MIEMBROS){
    const f = [];
    for (const c of CAMPOS){
      if (c.tipo === "texto" || c.falta === "nunca") continue;
      // S/N y vacío no cuentan como incidencia; solo "POR MEDIR"
      if ((m[c.clave] || "") === "POR MEDIR") f.push(`${c.etiqueta} por medir`);
    }
    const avisos = CAMPOS.filter(c=>c.avisa_si_texto && (m[c.clave]||"").trim() !== "");
    if (f.length) s.push({tipo:"persona", titulo:`${m.nombre}: falta ${f.join(", ")}`, detalle: avisos.length ? avisos.map(c=>`${c.etiqueta}: ${m[c.clave]}`).join(" · ") : "Por medir."});
    else if (avisos.length) s.push({tipo:"persona", titulo:`${m.nombre}: ${avisos[0].etiqueta.toLowerCase()}`, detalle:avisos.map(c=>`${c.etiqueta}: ${m[c.clave]}`).join(" · ")});
  }
  return s;
}
function renderMisProps(){
  const mias = PROPS.filter(p=>p.solicitado_por===ME.username);
  const pend = mias.filter(p=>p.estado==="pendiente").length;
  const b = $("#badge-mis"); b.textContent = pend; b.classList.toggle("hidden", pend===0);
  const fmtFecha = t => t ? new Date(t).toLocaleString("es-ES",{day:"2-digit",month:"2-digit",hour:"2-digit",minute:"2-digit"}) : "";
  $("#lista-misprops").innerHTML = mias.length ? mias.map(p=>`
    <div class="sol-card propuesta"><strong>${esc(etiqCampo(p.campo))}</strong>
    <span class="pill aviso">${esc(p.valor_actual||"—")} ➜ ${esc(p.valor_nuevo)}</span>
    ${p.estado==="pendiente"?'<span class="pill aviso">⏳ pendiente</span>':p.estado==="aprobado"?'<span class="pill ok">✅ aprobada</span>':'<span class="pill falta">❌ rechazada'}</span><br>
    <span class="muted">${fmtFecha(p.creado_en)}</span></div>`).join("")
    : `<p class="muted">Aún no has propuesto ningún cambio. Hazlo desde tu ficha en Inventario.</p>`;
}
function renderSolicitudes(){
  if (!ME || ME.rol !== "admin") return; // el panel completo es solo de admin
  const s = calcular();
  const pendientes = PROPS.filter(p=>p.estado==="pendiente");
  const total = s.length + pendientes.length;
  const b = $("#badge-sol"); b.textContent = total; b.classList.toggle("hidden", total===0);

  const fmtFecha = t => t ? new Date(t).toLocaleString("es-ES",{day:"2-digit",month:"2-digit",hour:"2-digit",minute:"2-digit"}) : "";
  let html = "";
  html += `<h3>📝 Propuestas de cambio de talla (${pendientes.length} pendientes)</h3>`;
  html += pendientes.length ? pendientes.map(p=>`
    <div class="sol-card propuesta">
      <strong>${esc(p.miembro_nombre||"")} · ${esc(etiqCampo(p.campo))}</strong>
      <span class="pill aviso">${esc(p.valor_actual||"—")} ➜ ${esc(p.valor_nuevo)}</span><br>
      <span class="muted">Solicitado por ${esc(p.solicitado_por)} · ${fmtFecha(p.creado_en)}</span>
      <div class="prop-actions">
        <button class="primary small" data-aprobar="${p.id}">✅ Aprobar y aplicar</button>
        <button class="danger small" data-rechazar="${p.id}">❌ Rechazar</button>
      </div>
    </div>`).join("")
    : `<p class="muted">No hay propuestas pendientes.</p>`;
  const resueltas = PROPS.filter(p=>p.estado!=="pendiente").slice(0,5);
  if (resueltas.length) html += `<details><summary class="muted">Últimas resueltas (${resueltas.length})</summary>` +
    resueltas.map(p=>`${esc(p.miembro_nombre)} · ${esc(etiqCampo(p.campo))} ➜ ${esc(p.valor_nuevo)} — <strong>${p.estado==="aprobado"?"✅ aprobada":"❌ rechazada"}</strong>`).join("<br>") + `</details>`;

  html += `<h3>⚠️ Faltas automáticas (${s.length})</h3>`;
  html += s.length ? s.map((x,i)=>`<div class="sol-card ${x.tipo}${x.clave?" clickable":""}"${x.clave?` data-falta="${i}"`:""}><strong>${esc(x.titulo)}</strong><br><span class="muted">${esc(x.detalle)}${x.clave?" · 👆 clic para ver a quién está asignado":""}</span></div>`).join("")
    : `<p class="muted">✅ No hay faltas. Todo el vestuario está cubierto.</p>`;
  const box = $("#lista-solicitudes"); box.innerHTML = html;
  box.querySelectorAll("[data-falta]").forEach(el => el.onclick = () => {
    const x = s[+el.dataset.falta];
    if (x?.clave) irAAsignados(x.clave, x.talla);
  });
  box.querySelectorAll("[data-aprobar]").forEach(btn => btn.onclick = async () => {
    await api("/api/propuestas/"+btn.dataset.aprobar+"/aprobar",{method:"POST"});
    const [mi, pr] = await Promise.all([api("/api/miembros"), api("/api/propuestas")]);
    MIEMBROS = mi; PROPS = pr; renderInventario(); renderStock(); renderSolicitudes();
  });
  box.querySelectorAll("[data-rechazar]").forEach(btn => btn.onclick = async () => {
    if (!confirm("¿Rechazar esta propuesta?")) return;
    await api("/api/propuestas/"+btn.dataset.rechazar+"/rechazar",{method:"POST"});
    PROPS = await api("/api/propuestas"); renderSolicitudes();
  });
}
$("#btn-print-sol").onclick = () => window.print();

/* ---------- Eventos: calendario mensual ---------- */
const MESES = ["enero","febrero","marzo","abril","mayo","junio","julio","agosto","septiembre","octubre","noviembre","diciembre"];
const hoyISO = () => new Date().toISOString().slice(0,10);
let calY = new Date().getFullYear(), calM = new Date().getMonth(), calSel = hoyISO();
const iso = (y,m,d) => `${y}-${String(m+1).padStart(2,"0")}-${String(d).padStart(2,"0")}`;
const chipClass = v => v==="Gala completa" ? "gala" : v==="Ensayo" ? "ensayo" : v==="Media gala" ? "media" : "";

function eventoCard(ev){
  const puedeEditar = tiene("eventos.editar");
  const puedeBorrar = tiene("eventos.eliminar");
  const vals = Object.values(ev.asistencias||{});
  const n = s => vals.filter(v=>v===s).length;
  const mi = ev.asistencias[ME.username] || "sin responder";
  const card = document.createElement("div"); card.className = "evento-card";
  if (ev.imagen) card.style.backgroundImage = `linear-gradient(180deg, rgba(20,10,30,.15), rgba(20,10,30,.85)), url('${esc(ev.imagen)}?t=${ev.id}')`;
  card.innerHTML = `
    <div class="fecha">📅 ${esc(ev.fecha)} — ${esc(ev.titulo)}</div>
    <div>📍 ${esc(ev.lugar||"—")} · 👔 Vestuario: ${esc(ev.vestuario||"—")}</div>
    <div class="muted">${esc(ev.descripcion||"")}</div>
    <div class="contador">✅ ${n("si")} · ❌ ${n("no")} · ❓ ${n("pendiente")} — Mi estado: <strong>${esc(mi)}</strong></div>
    <div class="asist">
      <button data-r="si" class="${mi==="si"?"seleccionado primary":""}">✅ Asisto</button>
      <button data-r="no" class="${mi==="no"?"seleccionado":""}">❌ No asisto</button>
      <button data-r="pendiente" class="${mi==="pendiente"?"seleccionado":""}">❓ Pendiente</button>
      ${puedeEditar?`<button class="ghost small" data-edit>✏️ Editar</button>`:""}${puedeBorrar?`<button class="danger small" data-del>Eliminar</button>`:""}
    </div>
    ${puedeEditar?`<details><summary class="muted">Ver respuestas (${vals.length})</summary>${Object.entries(ev.asistencias||{}).map(([k,v])=>`${esc(k)}: ${esc(v)}`).join("<br>")||"—"}</details>`:""}`;
  card.querySelectorAll("[data-r]").forEach(btn => btn.onclick = async () => {
    await api(`/api/eventos/${ev.id}/asistencia`,{method:"POST",body:{estado:btn.dataset.r}});
    EVENTOS = await api("/api/eventos"); renderEventos();
  });
  const ed = card.querySelector("[data-edit]"), del = card.querySelector("[data-del]");
  if (ed) ed.onclick = () => formEvento(ev);
  if (del) del.onclick = async () => { if (confirm("¿Eliminar evento?")){ await api("/api/eventos/"+ev.id,{method:"DELETE"}); EVENTOS=await api("/api/eventos"); renderEventos(); } };
  return card;
}

function renderEventos(){
  const puedeCrear = tiene("eventos.crear");
  $("#btn-nuevo-evento").style.display = puedeCrear ? "" : "none";
  $("#cal-label").textContent = `${MESES[calM]} ${calY}`;

  // Agrupar eventos por fecha
  const porFecha = {};
  for (const ev of EVENTOS) (porFecha[ev.fecha] = porFecha[ev.fecha] || []).push(ev);

  // Rejilla del mes (semana empieza en lunes)
  const grid = $("#cal-grid"); grid.innerHTML = "";
  ["L","M","X","J","V","S","D"].forEach(d => { const h = document.createElement("div"); h.className="cal-dow"; h.textContent=d; grid.appendChild(h); });
  const first = (new Date(calY, calM, 1).getDay() + 6) % 7; // 0=lunes
  const days = new Date(calY, calM+1, 0).getDate();
  const prevDays = new Date(calY, calM, 0).getDate();
  const total = Math.ceil((first + days) / 7) * 7;
  for (let i = 0; i < total; i++){
    const cell = document.createElement("div");
    const dayNum = i - first + 1;
    let fecha, otro = false;
    if (dayNum < 1){ fecha = iso(calM===0?calY-1:calY, calM===0?11:calM-1, prevDays+dayNum); otro = true; }
    else if (dayNum > days){ fecha = iso(calM===11?calY+1:calY, calM===11?0:calM+1, dayNum-days); otro = true; }
    else fecha = iso(calY, calM, dayNum);
    cell.className = "cal-day" + (otro?" other":"") + (fecha===hoyISO()?" today":"") + (fecha===calSel?" selected":"");
    const evs = porFecha[fecha] || [];
    const conFoto = evs.find(e=>e.imagen);
    if (conFoto){
      cell.classList.add("con-foto");
      cell.style.backgroundImage = `url('${esc(conFoto.imagen)}?t=${conFoto.id}')`;
    }
    cell.innerHTML = `<span class="cal-num">${Number(fecha.slice(8))}</span>` +
      (evs.length ? `<span class="cal-titulo">${esc(evs[0].titulo)}</span>` : "") +
      (evs.length>1 ? `<span class="cal-more">+${evs.length-1} más</span>` : "");
    if (!otro) cell.onclick = () => { calSel = fecha; renderEventos(); };
    else cell.onclick = () => { // saltar al mes vecino
      if (dayNum < 1){ calM--; if (calM<0){calM=11;calY--;} } else { calM++; if (calM>11){calM=0;calY++;} }
      calSel = fecha; renderEventos();
    };
    grid.appendChild(cell);
  }

  // Detalle del día seleccionado
  const delDia = porFecha[calSel] || [];
  const [Y,M,D] = calSel.split("-").map(Number);
  $("#cal-day-title").textContent = `📌 ${D} de ${MESES[M-1]} de ${Y} (${delDia.length})`;
  const det = $("#cal-day-detail"); det.innerHTML = "";
  if (!delDia.length) det.innerHTML = `<p class="muted">Sin eventos este día.${puedeCrear?" Pulsa “+ Nuevo evento” para añadir uno.":""}</p>`;
  [...delDia].sort((a,b)=>a.titulo.localeCompare(b.titulo)).forEach(ev => det.appendChild(eventoCard(ev)));

  // Próximos eventos
  const list = $("#lista-eventos"); list.innerHTML = "";
  const prox = EVENTOS.filter(e=>e.fecha>=hoyISO()).sort((a,b)=>a.fecha.localeCompare(b.fecha)||a.titulo.localeCompare(b.titulo)).slice(0,6);
  if (!prox.length) list.innerHTML = `<p class="muted">No hay próximos eventos.</p>`;
  prox.forEach(ev => {
    const vals = Object.values(ev.asistencias||{});
    const d = document.createElement("div"); d.className = "mini-ev";
    d.innerHTML = `<strong>${esc(ev.fecha)} — ${esc(ev.titulo)}</strong><span class="muted">✅ ${vals.filter(v=>v==="si").length} · ❌ ${vals.filter(v=>v==="no").length} · ❓ ${vals.filter(v=>v==="pendiente").length}</span>`;
    d.onclick = () => { const [y,m,dd] = ev.fecha.split("-").map(Number); calY=y; calM=m-1; calSel=ev.fecha; renderEventos(); };
    list.appendChild(d);
  });
}
$("#cal-prev").onclick = () => { calM--; if (calM<0){calM=11;calY--;} renderEventos(); };
$("#cal-next").onclick = () => { calM++; if (calM>11){calM=0;calY++;} renderEventos(); };
$("#cal-today").onclick = () => { const t=new Date(); calY=t.getFullYear(); calM=t.getMonth(); calSel=hoyISO(); renderEventos(); };
function formEvento(ev, fechaDef){
  const isNew = !ev;
  ev = ev || {fecha: fechaDef || calSel || new Date().toISOString().slice(0,10), titulo:"", lugar:"", vestuario:"Gala completa", descripcion:""};
  openModal(isNew?"Nuevo evento":"Editar evento", `
    <label>Título<input id="e-tit" value="${esc(ev.titulo)}"></label>
    <div class="grid2"><label>Fecha<input id="e-fecha" type="date" value="${esc(ev.fecha)}"></label>
    <label>Lugar<input id="e-lugar" value="${esc(ev.lugar)}"></label></div>
    <label>Vestuario<select id="e-vest"><option ${ev.vestuario==="Gala completa"?"selected":""}>Gala completa</option><option ${ev.vestuario==="Ensayo"?"selected":""}>Ensayo</option><option ${ev.vestuario==="Media gala"?"selected":""}>Media gala</option><option ${ev.vestuario==="Otro"?"selected":""}>Otro</option></select></label>
    <label>Descripción<textarea id="e-desc">${esc(ev.descripcion)}</textarea></label>
    <label>Foto de la casilla del calendario (opcional)<input type="file" id="e-foto" accept="image/png,image/jpeg,image/webp"></label>
    <div><img id="e-foto-prev" src="${ev.imagen?esc(ev.imagen)+"?t="+ev.id:""}" alt="sin foto" onerror="this.style.display='none'" style="max-height:110px;border-radius:8px;padding:4px;background:#fff"></div>
    <button type="button" id="e-foto-del" class="ghost small ${ev.imagen?"":"hidden"}">Quitar foto</button>
    <p class="muted">La foto cubre toda la casilla del día en el calendario, con el título encima.</p>`, async () => {
      if (!$("#e-tit").value.trim()){ alert("Pon un título."); return false; }
      const body = {titulo:$("#e-tit").value.trim(), fecha:$("#e-fecha").value, lugar:$("#e-lugar").value, vestuario:$("#e-vest").value, descripcion:$("#e-desc").value};
      if (isNew) await api("/api/eventos",{method:"POST",body});
      else await api("/api/eventos/"+ev.id,{method:"PUT",body});
      const f = $("#e-foto").files[0];
      if (f){
        const data = await new Promise(res => { const r = new FileReader(); r.onload = () => res(r.result); r.readAsDataURL(f); });
        const rl = await fetch(`/api/eventos/${ev.id}/foto`, {method:"POST", headers:{"Content-Type":"application/json", Authorization:"Bearer "+token()}, body:JSON.stringify({data})});
        if (!rl.ok) alert((await rl.json()).error || "Error al subir la foto");
      }
      EVENTOS = await api("/api/eventos"); renderEventos();
    });
  $("#e-foto-del").onclick = async () => {
    if (!confirm("¿Quitar la foto de este evento?")) return;
    await api(`/api/eventos/${ev.id}/foto`,{method:"DELETE"});
    EVENTOS = await api("/api/eventos"); renderEventos();
  };
}
$("#btn-nuevo-evento").onclick = () => formEvento(null, calSel);

/* ---------- Usuarios ---------- */
function renderUsuarios(){
  const puede = can("usuarios");
  $("#btn-nuevo-usuario").style.display = puede ? "" : "none";
  const tb = $("#tabla-usuarios tbody"); tb.innerHTML = "";
  const sb = $("#ap-stockblock");
  if (sb) {
    sb.checked = CONFIG.stock_block === "1";
    sb.onchange = async () => {
      await api("/api/config",{method:"PUT",body:{stock_block:sb.checked?"1":"0"}});
      CONFIG.stock_block = sb.checked ? "1" : "0";
      alert(sb.checked ? "Bloqueo por stock activado." : "Bloqueo por stock desactivado.");
    };
  }
  USERS.forEach(x => {
    const tr = document.createElement("tr");
    const rolDef = ROLES.find(r => r.nombre === x.rol);
    const acceso = x.rol === "admin"
      ? `<span class="pill aviso">✏️ Edición total</span>`
      : rolDef
        ? `<span class="pill ok">🔐 ${esc(x.rol)} · ${rolDef.permisos.length} permisos</span>`
        : `<span class="pill falta">⚠️ Rol desconocido: ${esc(x.rol)}</span>`;
    const opcionesRol = (ROLES.length ? ROLES : [{nombre:"admin"},{nombre:"editor"},{nombre:"lector"}])
      .map(r => `<option value="${esc(r.nombre)}" ${x.rol === r.nombre ? "selected" : ""}>${esc(r.nombre)}${r.es_sistema ? " (sistema)" : ""}</option>`).join("");
    tr.innerHTML = `<td><strong>${esc(x.username)}</strong>${x.username===ME.username?" (tú)":""}</td>
      <td>${esc(x.nombre||"—")}</td>
      <td>${puede&&x.username!==ME.username?`<select data-rol>${opcionesRol}</select>`:esc(x.rol)}</td>
      <td>${acceso}</td>
      <td>${puede&&x.username!==ME.username?`<button class="small" data-edit title="Editar usuario">✏️</button> <button class="small" data-pw title="Cambiar contraseña">🔑</button> <button class="danger small" data-del title="Eliminar">✕</button>`:""}</td>`;
    const sr = tr.querySelector("[data-rol]");
    if (sr) sr.onchange = async () => {
      try {
        await api("/api/users/"+x.id,{method:"PATCH",body:{rol:sr.value}});
        USERS = await api("/api/users"); renderUsuarios();
      } catch(e){ alert(e.message); renderUsuarios(); }
    };
    const ed = tr.querySelector("[data-edit]");
    if (ed) ed.onclick = () => formUsuario(x);
    const pw = tr.querySelector("[data-pw]"), del = tr.querySelector("[data-del]");
    if (pw) pw.onclick = async () => { const np = prompt(`Nueva contraseña para ${x.username}:`); if (np){ await api(`/api/users/${x.id}/password`,{method:"POST",body:{password:np}}); alert("Contraseña actualizada."); } };
    if (del) del.onclick = async () => { if (confirm(`¿Eliminar usuario ${x.username}?`)){ await api("/api/users/"+x.id,{method:"DELETE"}); USERS=await api("/api/users"); renderUsuarios(); } };
    tb.appendChild(tr);
  });
}
function formUsuario(x){
  const roles = ROLES.length ? ROLES : [{nombre:"admin"},{nombre:"editor"},{nombre:"lector"}];
  openModal(`Editar usuario — ${x.username}`, `
    <label>Usuario (no se puede cambiar)<input value="${esc(x.username)}" disabled></label>
    <label>Nombre y apellidos<input id="ue-nombre" value="${esc(x.nombre||"")}" placeholder="Ej: Ana García"></label>
    <label>Email<input id="ue-email" type="email" value="${esc(x.email||"")}" placeholder="nombre@email.com"></label>
    <div class="grid2">
      <label>Rol<select id="ue-rol">${roles.map(r=>`<option value="${esc(r.nombre)}" ${x.rol===r.nombre?"selected":""}>${esc(r.nombre)}${r.es_sistema?" (sistema)":""}</option>`).join("")}</select></label>
      <label>Estado<select id="ue-estado"><option value="activo" ${x.estado==="desactivado"?"":"selected"}>Activo</option><option value="desactivado" ${x.estado==="desactivado"?"selected":""}>Desactivado</option></select></label>
    </div>
    <div class="modal-actions" style="justify-content:flex-start;margin:8px 0 0"><button type="button" id="ue-reset" class="ghost small">📧 Enviar enlace de recuperación</button></div>
    <p class="muted">El enlace permite al usuario crear una contraseña nueva (válido 1 hora). Requiere SMTP configurado y email en el usuario.</p>`, async () => {
      const nombre = $("#ue-nombre").value.trim();
      if (!nombre){ alert("El nombre no puede estar vacío."); return false; }
      const email = $("#ue-email").value.trim();
      await api("/api/users/"+x.id,{method:"PATCH",body:{nombre, email, rol:$("#ue-rol").value, estado:$("#ue-estado").value}});
      USERS = await api("/api/users"); renderUsuarios();
    });
  $("#ue-reset").onclick = async () => {
    if (!x.email){ alert("Este usuario no tiene email configurado. Guárdalo primero."); return; }
    if (!confirm(`¿Enviar enlace de recuperación a ${x.email}?`)) return;
    try {
      const r = await api(`/api/users/${x.id}/send-reset`,{method:"POST",body:{}});
      alert(r.email_enviado ? `Email enviado a ${r.email}. ✅` : `No se pudo enviar: ${r.aviso || "SMTP sin configurar"}.`);
    } catch(e){ alert(e.message); }
  };
}
$("#btn-nuevo-usuario").onclick = async () => {
  const roles = await api("/api/roles");
  openModal("Añadir usuario", `
    <label>Usuario (para entrar)<input id="u-n" placeholder="Ej: ana.garcia"></label>
    <label>Nombre y apellidos<input id="u-nombre" placeholder="Ej: Ana García"></label>
    <label>Contraseña<input id="u-p" type="password"></label>
    <label>Repetir contraseña<input id="u-p2" type="password"></label>
    <label>Rol<select id="u-r">${roles.map(r=>`<option value="${esc(r.nombre)}">${esc(r.nombre)}${r.es_sistema?' (sistema)':''}</option>`).join("")}</select></label>
    <p class="muted">La persona se <strong>añade automáticamente al Inventario</strong> con ese nombre (o se vincula a su ficha si ya existe). Solo el rol <strong>admin</strong> puede modificar datos.</p>`, async () => {
      const n = $("#u-n").value.trim(), p = $("#u-p").value, p2 = $("#u-p2").value, nombre = $("#u-nombre").value.trim();
      if (!n || !p){ alert("Usuario y contraseña obligatorios."); return false; }
      if (p !== p2){ alert("Las contraseñas no coinciden."); return false; }
      if (!nombre){ alert("El nombre y apellidos son obligatorios."); return false; }
      await api("/api/users",{method:"POST",body:{username:n,password:p,nombre,rol:$("#u-r").value}});
      const [us, mi] = await Promise.all([api("/api/users"), api("/api/miembros")]);
      USERS = us; MIEMBROS = mi; renderUsuarios(); renderInventario(); renderStock(); renderSolicitudes();
    });
};
$("#btn-actualizar-usuarios").onclick = async e => {
  const b = e.currentTarget; b.disabled = true;
  try { USERS = await api("/api/users"); renderUsuarios(); }
  catch(err){ alert(err.message); }
  finally { b.disabled = false; }
};

const PERM_CATS = {
  inventario: ["inventario.ver", "inventario.crear", "inventario.editar", "inventario.eliminar", "inventario.exportar"],
  stock: ["stock.ver", "stock.crear", "stock.editar", "stock.eliminar", "stock.exportar"],
  eventos: ["eventos.ver", "eventos.crear", "eventos.editar", "eventos.eliminar", "eventos.asistencia", "eventos.exportar"],
  usuarios: ["usuarios.ver", "usuarios.crear", "usuarios.editar", "usuarios.eliminar", "usuarios.permisos"],
  config: ["config.ver", "config.editar"],
  campos: ["campos.ver", "campos.crear", "campos.editar", "campos.eliminar"],
  smtp: ["smtp.ver", "smtp.editar"],
  propuestas: ["propuestas.ver", "propuestas.crear", "propuestas.gestionar"],
  registro: ["registro.ver", "registro.gestionar"],
};
const PERM_LABELS = {
  "inventario.ver":"Ver inventario", "inventario.crear":"Crear fichas", "inventario.editar":"Editar fichas", "inventario.eliminar":"Eliminar fichas", "inventario.exportar":"Exportar inventario",
  "stock.ver":"Ver stock", "stock.crear":"Crear stock", "stock.editar":"Editar stock", "stock.eliminar":"Eliminar stock", "stock.exportar":"Exportar stock",
  "eventos.ver":"Ver eventos", "eventos.crear":"Crear eventos", "eventos.editar":"Editar eventos", "eventos.eliminar":"Eliminar eventos", "eventos.asistencia":"Gestionar asistencia", "eventos.exportar":"Exportar eventos",
  "usuarios.ver":"Ver usuarios", "usuarios.crear":"Crear usuarios", "usuarios.editar":"Editar usuarios", "usuarios.eliminar":"Eliminar usuarios", "usuarios.permisos":"Gestionar permisos",
  "config.ver":"Ver config", "config.editar":"Editar config",
  "campos.ver":"Ver campos", "campos.crear":"Crear campos", "campos.editar":"Editar campos", "campos.eliminar":"Eliminar campos",
  "smtp.ver":"Ver SMTP", "smtp.editar":"Editar SMTP",
  "propuestas.ver":"Ver propuestas", "propuestas.crear":"Crear propuestas", "propuestas.gestionar":"Gestionar propuestas",
  "registro.ver":"Ver solicitudes registro", "registro.gestionar":"Gestionar solicitudes registro",
};

async function renderRoles(){
  const box = $("#lista-roles");
  box.innerHTML = `<p class="muted">Cargando...</p>`;
  try {
    const roles = await api("/api/roles");
    let html = "";
    for (const r of roles) {
      const esSistema = r.es_sistema === 1;
      html += `<div class="sol-card ${esSistema?'':'propuesta'}" style="margin-bottom:12px">
        <div style="display:flex;justify-content:space-between;align-items:flex-start;flex-wrap:wrap;gap:8px">
          <div>
            <strong>${esc(r.nombre)}</strong>${esSistema?' <span class="pill aviso">Sistema</span>':''}
            <br><span class="muted">${esc(r.descripcion||"—")}</span>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap">
            ${!esSistema?`<button class="primary small" data-edit="${r.id}">✏️ Editar</button>
            <button class="danger small" data-del="${r.id}">✕ Eliminar</button>`:''}
          </div>
        </div>
        <div style="margin-top:10px;display:flex;flex-wrap:wrap;gap:6px">
          ${r.permisos.map(p => `<span class="pill ok" title="${esc(PERM_LABELS[p]||p)}">${esc(PERM_LABELS[p]||p)}</span>`).join("")}
        </div>
      </div>`;
    }
    box.innerHTML = html || `<p class="muted">No hay roles definidos.</p>`;
    // Asignar handler al botón "Añadir rol" después de renderizar
    const btnNuevo = $("#btn-nuevo-rol");
    if (btnNuevo) btnNuevo.onclick = () => formRol(null);
    box.querySelectorAll("[data-edit]").forEach(btn => btn.onclick = () => formRol(roles.find(x=>x.id===+btn.dataset.edit)));
    box.querySelectorAll("[data-del]").forEach(btn => btn.onclick = async () => {
      if (!confirm("¿Eliminar este rol? No se puede deshacer.")) return;
      await api("/api/roles/"+btn.dataset.del,{method:"DELETE"});
      try { ROLES = await api("/api/roles"); } catch {}
      renderRoles();
      renderUsuarios();
    });
  } catch(e){ box.innerHTML = `<p class="error">Error: ${e.message}</p>`; }
}

function formRol(rol){
  const isNew = !rol;
  const todosPermisos = Object.values(PERM_CATS).flat();
  const checked = rol?.permisos || [];
  const html = `
    <label>Nombre del rol<input id="r-nombre" value="${esc(rol?.nombre||"")}" placeholder="Ej: coordinador" ${isNew?"":"readonly"}></label>
    <label>Descripción<textarea id="r-desc" placeholder="Describe para qué sirve este rol">${esc(rol?.descripcion||"")}</textarea></label>
    <p class="muted">Selecciona los permisos para este rol:</p>
    <div style="max-height:350px;overflow:auto;display:flex;flex-wrap:wrap;gap:8px;padding:8px;background:#f8fafc;border-radius:8px;border:1px solid var(--line)">
      ${Object.entries(PERM_CATS).map(([cat, perms]) => `
        <fieldset style="border:1px solid var(--line);border-radius:8px;padding:8px 12px;min-width:200px;flex:1">
          <legend style="font-weight:600;color:var(--primary);text-transform:capitalize">${esc(cat)}</legend>
          ${perms.map(p => `
            <label style="display:flex;align-items:center;gap:6px;margin:4px 0;font-size:.9em">
              <input type="checkbox" value="${esc(p)}" ${checked.includes(p)?"checked":""} style="width:auto">
              <span>${esc(PERM_LABELS[p]||p)}</span>
            </label>
          `).join("")}
        </fieldset>
      `).join("")}
    </div>
  `;
  openModal(isNew?"Nuevo rol":"Editar rol", html, async () => {
    const nombre = $("#r-nombre").value.trim().toLowerCase().replace(/[^a-z0-9_]/g,"_").slice(0,30);
    if (!nombre){ alert("Falta el nombre del rol."); return false; }
    const descripcion = $("#r-desc").value.trim();
    const permisos = [...$("#modal-body").querySelectorAll('input[type="checkbox"]:checked')].map(x=>x.value);
    if (!isNew && rol.es_sistema && permisos.length !== todosPermisos.length) {
      if (!confirm("Vas a modificar los permisos de un rol del sistema. ¿Continuar?")) return false;
    }
    if (isNew) await api("/api/roles",{method:"POST",body:{nombre,descripcion,permisos}});
    else await api("/api/roles/"+rol.id,{method:"PUT",body:{descripcion,permisos}});
    renderRoles();
    await reloadUsuariosYRefresh();
  });
}

async function reloadUsuariosYRefresh(){
  USERS = await api("/api/users");
  try { ROLES = await api("/api/roles"); } catch {}
  renderUsuarios();
}

/* ---------- Panel admin: apariencia ---------- */
function renderApariencia(){
  const box = $("#form-apariencia");
  box.innerHTML = `
    <label>Diseño de la interfaz
      <select id="ap-tema">
        <option value="v2" ${CONFIG.ui_theme !== "v1" ? "selected" : ""}>v2 · Nueva (actual)</option>
        <option value="v1" ${CONFIG.ui_theme === "v1" ? "selected" : ""}>v1 · Anterior (clásica)</option>
      </select>
    </label>
    <p class="muted" style="margin-top:-2px">El diseño se aplica a todos los equipos al guardar. Al cambiarlo, la ventana se recargará.</p>
    <div class="grid2">
      <label>Color principal<input type="color" id="ap-primario" value="${esc(CONFIG.color_primario||"#5b21b6")}"></label>
      <label>Color dorado<input type="color" id="ap-dorado" value="${esc(CONFIG.color_dorado||"#b98a1c")}"></label>
      <label>Color de fondo<input type="color" id="ap-fondo" value="${esc(CONFIG.color_fondo||"#f4efe4")}"></label>
    </div>
    <div class="grid2">
      <label>Nombre junto al logo<input id="ap-brand" value="${esc(CONFIG.brand_name||"")}" placeholder="Inventario Banda"></label>
      <label>Nombre pestaña inventario<input id="ap-tab-inv" value="${esc(CONFIG.tab_inventario||"")}" placeholder="Inventario"></label>
      <label>Nombre pestaña stock<input id="ap-tab-stock" value="${esc(CONFIG.tab_stock||"")}" placeholder="Stock y Totales"></label>
      <label>Nombre pestaña eventos<input id="ap-tab-ev" value="${esc(CONFIG.tab_eventos||"")}" placeholder="Eventos"></label>
      <label>Nombre panel admin<input id="ap-tab-adm" value="${esc(CONFIG.tab_admin||"")}" placeholder="Admin Panel"></label>
    </div>
    <label>Logo de la web (PNG/JPG, máx 2 MB)<input type="file" id="ap-logo" accept="image/png,image/jpeg,image/webp"></label>
    <div><img id="ap-logo-prev" src="logo.png?t=${Date.now()}" alt="sin logo" onerror="this.style.display='none'" style="max-height:80px;background:#fff;border-radius:8px;padding:4px"></div>
    <div class="modal-actions" style="justify-content:flex-start">
      <button id="ap-save" class="primary">💾 Guardar apariencia</button>
      <button id="ap-del-logo" class="ghost">Quitar logo</button>
    </div>
    <p class="muted">El logo aparece en la cabecera y en el inicio de sesión. Los colores se aplican al instante.</p>`;
  $("#ap-save").onclick = async () => {
    const f = $("#ap-logo").files[0];
    if (f){
      const data = await new Promise(res => { const r = new FileReader(); r.onload = () => res(r.result); r.readAsDataURL(f); });
      const rl = await fetch("/api/logo", {method:"POST", headers:{"Content-Type":"application/json", Authorization:"Bearer "+token()}, body:JSON.stringify({data})});
      if (!rl.ok){ alert((await rl.json()).error || "Error al subir el logo"); return; }
    }
    const temaAntes = CONFIG.ui_theme === "v1" ? "v1" : "v2";
    CONFIG = await api("/api/config",{method:"PUT",body:{
      color_primario:$("#ap-primario").value, color_dorado:$("#ap-dorado").value, color_fondo:$("#ap-fondo").value,
      brand_name:$("#ap-brand").value.trim(),
      tab_inventario:$("#ap-tab-inv").value.trim(), tab_stock:$("#ap-tab-stock").value.trim(),
      tab_eventos:$("#ap-tab-ev").value.trim(), tab_admin:$("#ap-tab-adm").value.trim(),
      ui_theme:$("#ap-tema").value,
      stock_block:$("#ap-stockblock").checked?"1":"0"}});
    applyConfig(); renderApariencia();
    document.querySelector("#brand-logo")?.remove();
    document.querySelector(".brand")?.insertAdjacentHTML("afterbegin", `<img src="logo.png?t=${Date.now()}" id="brand-logo" alt="" onerror="this.remove()"> `);
    if ((CONFIG.ui_theme === "v1" ? "v1" : "v2") !== temaAntes) {
      alert("Diseño cambiado. La ventana se recargará para aplicarlo.");
      location.reload();
      return;
    }
    alert("Apariencia guardada. ✅");
  };
  $("#ap-del-logo").onclick = async () => {
    if (!confirm("¿Quitar el logo?")) return;
    await api("/api/logo",{method:"DELETE"}); renderApariencia();
  };
}

/* ---------- Panel admin: SMTP ---------- */
function renderSMTP(){
  const box = $("#form-smtp");
  box.innerHTML = `
    <div class="grid2">
      <label>Servidor (host)<input id="smtp-host" placeholder="smtp.gmail.com"></label>
      <label>Puerto<input id="smtp-port" type="number" placeholder="587"></label>
      <label>Usuario<input id="smtp-user" placeholder="tu@email.com"></label>
      <label>Contraseña (o app password)<input id="smtp-pass" type="password" placeholder="••••••"></label>
    </div>
    <div class="grid2">
      <label><input type="checkbox" id="smtp-secure" style="width:auto"> TLS/SSL (true para 465, false para 587)</label>
      <label>Email remitente (from)<input id="smtp-from" placeholder="Inventario Banda <noreply@dominio.com>"></label>
    </div>
    <div class="grid2">
      <label style="position:relative">URL pública de la app (para los enlaces de firma y recuperación)<input id="smtp-baseurl" placeholder="http://localhost:3000"></label>
      <div class="modal-actions" style="justify-content:flex-start;align-items:end"><button type="button" id="smtp-detectar" class="ghost small" title="Detectar la IP de este equipo en la red local">🌐 Detectar mi IP</button></div>
    </div>
    <p id="smtp-baseurl-aviso" style="display:none;color:var(--danger);font-weight:700">⚠️ La URL es localhost: los enlaces solo funcionarán en este equipo y casi seguro acabarán en spam. Pulsa "🌐 Detectar mi IP" y guarda.</p>
    <p class="muted">Los enlaces que van por correo usan esta dirección. Si pone <code>localhost</code>, solo funcionarán en este equipo: pon la dirección pública o de red (ej. <code>http://192.168.1.50:3000</code>) para que se puedan abrir desde otros móviles u ordenadores. Además los enlaces a localhost suelen acabar en spam.</p>
    <div class="modal-actions" style="justify-content:flex-start; margin-top:12px">
      <button id="smtp-save" class="primary">💾 Guardar y probar</button>
    </div>
    <div class="grid2">
      <label>Email destino de la prueba<input id="smtp-test-to" type="email" placeholder="destino@email.com"></label>
      <div class="modal-actions" style="justify-content:flex-start; align-items:end"><button id="smtp-test" class="ghost">📧 Enviar email de prueba</button></div>
    </div>
    <p class="muted">Gmail exige una <strong>contraseña de aplicación</strong> (no la normal): actívala en tu cuenta de Google con la verificación en 2 pasos y pégala aquí (los espacios se quitan solos). Puerto 465 con TLS/SSL activado, o 587 con TLS/SSL desactivado.</p>
    <p id="smtp-msg" class="muted"></p>`;
  const cfg = {}; for (const r of (CONFIG.smtp||[])) {} // se rellena abajo
  // Cargar config actual
  api("/api/admin/smtp").then(d => {
    ["host","port","secure","user","pass","from"].forEach(k => { const el = $("#smtp-"+k); if (el && d[k]) el.value = d[k]; });
    if (d.secure === "true") $("#smtp-secure").checked = true;
  }).catch(()=>{});
  const bu = $("#smtp-baseurl");
  if (bu && !bu.value) bu.value = CONFIG.base_url || "http://localhost:3000";
  const avisarBaseUrl = () => {
    const av = $("#smtp-baseurl-aviso");
    if (!av) return;
    const v = ($("#smtp-baseurl")?.value || "").trim().toLowerCase();
    av.style.display = (!v || v.includes("localhost") || v.includes("127.")) ? "" : "none";
  };
  if (bu) bu.addEventListener("input", avisarBaseUrl);
  avisarBaseUrl();
  const bdet = $("#smtp-detectar");
  if (bdet) bdet.onclick = async () => {
    bdet.disabled = true;
    try {
      const redes = await api("/api/admin/red-local");
      if (!redes.length) { alert("No se detectó ninguna IP de red local."); return; }
      const puerto = location.port || "3000";
      const ip = redes[0].ip;
      bu.value = `http://${ip}:${puerto}`;
      alert(`IP detectada: ${ip}\n\nSi el móvil está en el mismo wifi, podrá abrir los enlaces. Guárdala con "Guardar y probar".`);
    } catch(e){ alert(e.message); }
    finally { bdet.disabled = false; }
  };
  $("#smtp-save").onclick = async () => {
    const host = $("#smtp-host").value.trim();
    const user = $("#smtp-user").value.trim();
    const from = $("#smtp-from").value.trim();
    if (host.toLowerCase().includes("gmail") && user && from && user.toLowerCase() !== from.toLowerCase()) {
      if (!confirm("El remitente no coincide con el usuario SMTP.\n\nEn Gmail esto hace que los correos acaben en spam (o se rechacen). Lo recomendable es poner el mismo correo en ambos campos.\n\n¿Guardar de todas formas?")) return;
    }
    const buv0 = ($("#smtp-baseurl")?.value || "").trim().toLowerCase();
    if (buv0.includes("localhost") || buv0.includes("127.")) {
      if (!confirm("La URL sigue siendo localhost: los enlaces no se podrán abrir desde el móvil y suelen acabar en spam.\n\n¿Guardar de todas formas?")) return;
    }
    const body = {
      host,
      port: $("#smtp-port").value || "587",
      secure: $("#smtp-secure").checked ? "true" : "false",
      user,
      pass: $("#smtp-pass").value,
      from
    };
    try {
      await api("/api/admin/smtp", {method:"PUT", body});
      const buv = ($("#smtp-baseurl")?.value || "").trim();
      if (buv && buv !== (CONFIG.base_url || "")) CONFIG = await api("/api/config",{method:"PUT",body:{base_url:buv}});
      $("#smtp-msg").textContent = "Configuración guardada. Probando conexión...";
      const r = await sendTestEmail();
      $("#smtp-msg").textContent = r.ok ? "✅ Configuración guardada y email de prueba enviado" : "❌ " + r.error;
    } catch(e){ $("#smtp-msg").textContent = "❌ " + (e.message || e); }
  };
  $("#smtp-test").onclick = async () => {
    $("#smtp-msg").textContent = "Enviando email de prueba...";
    const r = await sendTestEmail();
    $("#smtp-msg").textContent = r.ok ? "✅ Email de prueba enviado" : "❌ " + r.error;
  };
  if (ME?.email) { const tt = $("#smtp-test-to"); if (tt && !tt.value) tt.value = ME.email; }
}
async function sendTestEmail(){
  const el = document.querySelector("#smtp-test-to");
  const to = (el?.value || "").trim() || ME?.email || "";
  if (!to) return {ok:false, error:"Indica un email destino para la prueba"};
  try {
    await api("/api/admin/smtp/test", {method:"POST", body:{to}});
    return {ok:true};
  } catch(e){ return {ok:false, error:e.message}; }
}

/* ---------- Panel admin: Servidor y acceso en red (modo servidor) ---------- */
async function renderServidor(){
  const box = $("#info-servidor");
  box.innerHTML = `<p class="muted">Cargando...</p>`;
  try {
    const [srv, redes] = await Promise.all([
      api("/api/sistema/servidor"),
      api("/api/admin/red-local").catch(() => []),
    ]);
    const cli = await api("/api/sistema/cliente").catch(() => ({servidor:null}));
    // ¿Este equipo es cliente? Se mira el ajuste LOCAL (no el del servidor al que estamos conectados)
    let shellCliente = null;
    try { shellCliente = window.ajustesServidor ? await window.ajustesServidor.get().catch(() => null) : null; } catch {}
    if (shellCliente && shellCliente.servidor) {
      box.innerHTML = `
        <div class="cards">
          <div class="card"><span class="muted">Este equipo</span><b>📥 Cliente</b></div>
          <div class="card"><span class="muted">Servidor central</span><b>${esc(shellCliente.servidor)}</b></div>
        </div>
        <p class="muted">Este equipo solo muestra los datos del servidor central: aquí no hay nada del servidor que tocar. Para cambiar de servidor usa el engranaje ⚙️ del login o <code>configurar-cliente.bat</code>.</p>
        <div id="srv-upd"></div>`;
      await pintarUpd();
      return;
    }
    const puerto = srv.port || 3000;
    const gestionando = location.host || ("localhost:" + puerto);
    const esCliente = !!srv.esCliente;
    const urls = (redes || []).map(x => `http://${x.ip}:${puerto}`);
    const aa = srv.autoarranque || {};
    box.innerHTML = `
      <div class="cards">
        <div class="card"><span class="muted">Gestionando</span><b>${esc(gestionando)}</b></div>
        <div class="card"><span class="muted">Puerto del servidor</span><b>${puerto}</b></div>
        <div class="card"><span class="muted">Arranque con Windows</span><b>${aa.activo ? "✅ Activado" : "❌ Desactivado"}</b></div>
      </div>
      ${esCliente ? `<p style="color:var(--danger);font-weight:700">⚠️ Este equipo está en modo cliente: lo de esta pantalla se aplica al servidor central (${esc(gestionando)}), no a este equipo.</p>` : ""}
      <h4>Acceso desde otros PCs de la red</h4>
      ${urls.length
        ? `<p>Los demás integrantes entran con su usuario desde el navegador, sin instalar nada:</p><ul>${urls.map(u => `<li><code>${u}</code></li>`).join("")}</ul>`
        : `<p class="muted">No se detectó ninguna IP de red local.</p>`}
      <p class="muted">Requisitos: este PC encendido y sin suspenderse, todos en la misma red (wifi), y permitir el acceso la primera vez que Windows lo pregunte (firewall).</p>
      <h4>Arranque automático</h4>
      ${aa.disponible
        ? `<label style="display:flex;gap:8px;align-items:center"><input type="checkbox" id="srv-auto" style="width:auto" ${aa.activo ? "checked" : ""}> Iniciar el servidor en segundo plano al encender Windows</label>
           <p class="muted">El servidor y la base de datos funcionan sin abrir ninguna ventana (solo queda el icono en la bandeja). La ventana se abre desde la bandeja o con doble clic en la app.</p>`
        : `<p class="muted">⚠️ Arranque automático no disponible en este modo${aa.motivo ? ": " + esc(aa.motivo) : ""}.</p>`}
      <p id="srv-msg" class="muted"></p>
      <div id="srv-upd"></div>
      ${esCliente ? `<p class="muted">Este equipo es cliente: su modo se cambia desde su pantalla de configuración (engranaje ⚙️ del login) o con configurar-cliente.bat, no desde aquí (esto editaría el servidor central).</p>`
      : `<h4>Modo de este equipo</h4>
      <p>Ahora mismo: <b>${cli.servidor ? "cliente de " + esc(cli.servidor) : "servidor local (usa su propia base de datos)"}</b></p>
      <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:end">
        <label>Servidor central<input id="srv-cli-url" placeholder="http://192.168.1.50:3000" value="${esc(cli.servidor || "")}" style="min-width:260px"></label>
        <div class="modal-actions" style="justify-content:flex-start"><button id="srv-cli-probar" class="ghost small">Probar</button><button id="srv-cli-guardar" class="primary small">Usar como servidor</button>${cli.servidor ? `<button id="srv-cli-quitar" class="danger small">Volver a modo local</button>` : ""}</div>
      </div>
      <p class="muted">Al guardar, reinicia la app: la ventana cargará del servidor central. Con servidor configurado, este equipo nunca usa su base propia: si el central no responde verás la pantalla de configuración. El engranaje ⚙️ Servidor del login permite cambiarlo sin ser admin.</p>`}
      <p id="srv-cli-msg" class="muted"></p>`;
    const chk = $("#srv-auto");
    if (chk) chk.onchange = async () => {
      $("#srv-msg").textContent = "Aplicando...";
      try {
        await api("/api/sistema/autoarranque", {method:"PUT", body:{activo:chk.checked}});
        $("#srv-msg").textContent = chk.checked ? "✅ La app arrancará sola con Windows" : "✅ Arranque automático desactivado";
        renderServidor();
      } catch(e){ $("#srv-msg").textContent = "❌ " + e.message; chk.checked = !chk.checked; }
    };
    const probarCli = $("#srv-cli-probar");
    if (probarCli) probarCli.onclick = async () => {
      const url = $("#srv-cli-url").value.trim();
      $("#srv-cli-msg").textContent = "Probando conexión...";
      try {
        await api("/api/sistema/cliente/probar", {method:"POST", body:{url}});
        $("#srv-cli-msg").textContent = "✅ Servidor accesible";
      } catch(e){ $("#srv-cli-msg").textContent = "❌ " + e.message; }
    };
    const guardarCli = $("#srv-cli-guardar");
    if (guardarCli) guardarCli.onclick = async () => {
      const url = $("#srv-cli-url").value.trim();
      $("#srv-cli-msg").textContent = "Guardando...";
      const guardar = async (forzar) => {
        try {
          await api("/api/sistema/cliente", {method:"PUT", body:{url, forzar}});
          $("#srv-cli-msg").textContent = "✅ Guardado. Reinicia la app para usar el servidor central.";
          renderServidor();
        } catch(e){
          if (e.message && e.message.includes("no responde") && !forzar) {
            if (confirm(e.message + "\n\n¿Guardar de todas formas?")) guardar(true);
            else $("#srv-cli-msg").textContent = "No guardado.";
          } else $("#srv-cli-msg").textContent = "❌ " + e.message;
        }
      };
      guardar(false);
    };
    const quitarCli = $("#srv-cli-quitar");
    if (quitarCli) quitarCli.onclick = async () => {
      if (!confirm("¿Volver a modo local (usar la base de datos de este equipo)?")) return;
      try {
        await api("/api/sistema/cliente", {method:"DELETE"});
        $("#srv-cli-msg").textContent = "✅ Modo local. Reinicia la app.";
        renderServidor();
      } catch(e){ $("#srv-cli-msg").textContent = "❌ " + e.message; }
    };
    // Actualizaciones (solo app instalada; en navegador no existe window.actualizacion)
    await pintarUpd();
  } catch(e){ box.innerHTML = `<p class="muted">❌ ${esc(e.message)}</p>`; }
}
async function pintarUpd(){
  // Funciona en app instalada, ventanas viejas (sin puente) e incluso navegadores:
  // la comprobación contra el servidor de actualizaciones es directa; solo las acciones usan el puente si existe.
  const box = $("#srv-upd");
  if (!box) return;
  const tienePuente = !!window.actualizacion;
  let verApp = "?";
  try {
    if (tienePuente) {
      const v = await window.actualizacion.version().catch(() => null);
      if (v && v.version) verApp = String(v.version);
    }
  } catch {}
  let verSrv = "?";
  try {
    const r = await fetch(location.origin + "/api/health").catch(() => null);
    const d = r ? await r.json().catch(() => null) : null;
    if (d && d.app === "inventario-banda" && d.version) verSrv = String(d.version);
  } catch {}
  let ultima = null, urlSrv = null, urlCli = null, errorRed = false;
  try {
    const ctl = new AbortController();
    const t = setTimeout(() => { try { ctl.abort(); } catch {} }, 10000);
    let d = null;
    try {
      const r = await fetch("https://api.github.com/repos/soportenexadex-glitch/inventario-banda/releases/latest", { headers: { Accept: "application/vnd.github+json" }, signal: ctl.signal });
      d = await r.json().catch(() => null);
    } finally { clearTimeout(t); }
    if (d && /^v?\d+\.\d+\.\d+$/.test(String(d.tag_name || ""))) {
      ultima = String(d.tag_name).replace(/^v/, "");
      for (const a of (d.assets || [])) {
        if (!/setup.*\.exe$/i.test(a.name || "") || !a.browser_download_url) continue;
        if (/servidor/i.test(a.name)) urlSrv = a.browser_download_url;
        else if (!urlCli) urlCli = a.browser_download_url;
      }
    } else errorRed = true;
  } catch { errorRed = true; }
  const hayNueva = !!(ultima && verApp !== "?" && compararVersionesUpd(ultima, verApp) > 0);
  const hayNuevaSrv = !!(ultima && verSrv !== "?" && compararVersionesUpd(ultima, verSrv) > 0);
  try {
    box.innerHTML = '<h4>Actualizaciones</h4>'
      + "<p>Esta app: <b>" + (verApp === "?" ? "?" : "v" + esc(verApp)) + "</b> · Servidor: <b>" + (verSrv === "?" ? "?" : "v" + esc(verSrv)) + "</b>" + (ultima ? " · Última: <b>v" + esc(ultima) + "</b>" : "") + "</p>"
      + '<div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">'
      + '<button id="srv-upd-check" class="ghost small">Comprobar actualizaciones</button>'
      + (tienePuente && hayNueva ? '<button id="srv-upd-go" class="primary small">Actualizar ahora</button>' : "")
      + '<span id="srv-upd-msg" class="muted">' + (errorRed ? "⚠️ Sin conexión con el servidor de actualizaciones." : "") + "</span>"
      + "</div>"
      + (!tienePuente && ultima ? "<p>Hay versión nueva (<b>v" + esc(ultima) + "</b>). Para instalarla abre la <b>app instalada</b> en este equipo (ahí sale el aviso) o descárgala: " + (urlSrv ? '<a href="' + esc(urlSrv) + '">Servidor</a>' : "") + (urlSrv && urlCli ? " · " : "") + (urlCli ? '<a href="' + esc(urlCli) + '">Cliente</a>' : "") + "</p>" : "")
      + (tienePuente ? "<p class=\"muted\">Al abrir la app se comprueba solo y te avisa abajo a la derecha si hay versión nueva. Tú decides cuándo pulsar \"Actualizar ahora\": descarga, reinicia e instala sin asistente.</p>" : "<p class=\"muted\">Si ves este aviso es que esta ventana no puede actualizar sola (es un navegador o una app anterior a la 2.33). Instala la app actual desde los enlaces de arriba.</p>")
      + (hayNuevaSrv ? "<p style=\"color:var(--danger);font-weight:700\">⚠️ El servidor va por la v" + esc(verSrv) + " y hay una v" + esc(ultima) + ": actualízalo para no quedarse atrás.</p>" : "");
    document.getElementById("srv-upd-check").onclick = async () => {
      document.getElementById("srv-upd-msg").textContent = "Comprobando...";
      try { if (tienePuente) await window.actualizacion.comprobar(); } catch(e){ document.getElementById("srv-upd-msg").textContent = "❌ " + e.message; return; }
      await pintarUpd();
      const m2 = document.getElementById("srv-upd-msg");
      if (m2) m2.textContent = ultima ? ("Última: v" + ultima) : (errorRed ? "⚠️ Sin conexión con el servidor de actualizaciones. Revisa tu internet e inténtalo de nuevo." : "✅ Estás al día");
    };
    const bgo = document.getElementById("srv-upd-go");
    if (bgo) bgo.onclick = async () => {
      bgo.disabled = true; bgo.textContent = "Actualizando...";
      try { await window.actualizacion.actualizar(); await pintarUpd(); }
      catch(e){ const m2 = document.getElementById("srv-upd-msg"); if (m2) m2.textContent = "❌ " + e.message; }
    };
  } catch {}
}
function compararVersionesUpd(a, b){
  const pa = String(a || "").split(".").map(x => parseInt(x, 10) || 0);
  const pb = String(b || "").split(".").map(x => parseInt(x, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] || 0) - (pb[i] || 0);
    if (d !== 0) return d > 0 ? 1 : -1;
  }
  return 0;
}

/* ---------- Panel admin: Solicitudes de registro ---------- */
async function renderRegistroSolicitudes(){
  const box = $("#lista-reg-solicitudes");
  box.innerHTML = `<p class="muted">Cargando...</p>`;
  try {
    const sols = await api("/api/admin/registro-solicitudes");
    if (!sols.length) { box.innerHTML = `<p class="muted">No hay solicitudes pendientes.</p>`; return; }
    box.innerHTML = sols.map(s => `
      <div class="sol-card ${s.estado}">
        <strong>${esc(s.nombre)}</strong> — <code>${esc(s.username)}</code> — ${esc(s.email)}<br>
        <span class="muted">Solicitada: ${new Date(s.creado_en).toLocaleString()}</span>
        ${s.estado==="pendiente" ? `
          <div class="prop-actions">
            <button class="primary small" data-aprobar="${s.id}">✅ Aprobar y crear usuario</button>
            <button class="danger small" data-rechazar="${s.id}">❌ Rechazar</button>
          </div>` : `<span class="pill ${s.estado==='aprobado'?'ok':'falta'}">${s.estado}</span>`}
      </div>`).join("");
    box.querySelectorAll("[data-aprobar]").forEach(btn => btn.onclick = async () => {
      await api("/api/admin/registro-solicitudes/"+btn.dataset.aprobar+"/aprobar", {method:"POST"});
      renderRegistroSolicitudes();
      try {
        const [us, mi] = await Promise.all([api("/api/users"), api("/api/miembros")]);
        USERS = us; MIEMBROS = mi; renderUsuarios(); renderInventario();
      } catch {}
    });
    box.querySelectorAll("[data-rechazar]").forEach(btn => btn.onclick = async () => {
      if (!confirm("¿Rechazar esta solicitud? Se notificará al solicitante.")) return;
      await api("/api/admin/registro-solicitudes/"+btn.dataset.rechazar+"/rechazar", {method:"POST"});
      renderRegistroSolicitudes();
    });
  } catch(e){ box.innerHTML = `<p class="error">Error: ${e.message}</p>`; }
}

/* ---------- Panel admin: Copia de seguridad ---------- */
function renderBackup(){
  const box = $("#form-copia");
  box.innerHTML = `
    <p class="muted">Guarda <strong>todos los datos</strong> (usuarios, roles, inventario, stock, eventos, asistencias, configuración, fotos y logo) en un archivo para restaurarlos después: al reinstalar, al cambiar de equipo o en una versión futura. Sin esta copia, al desinstalar se pierden los datos.</p>
    <div class="modal-actions" style="justify-content:flex-start">
      <button id="bk-export" class="primary">⬇ Exportar copia</button>
      <label class="ghost file-label">⬆ Importar copia<input type="file" id="bk-file" accept=".json,application/json" hidden></label>
    </div>
    <p id="bk-msg" class="muted"></p>`;
  $("#bk-export").onclick = async () => {
    $("#bk-msg").textContent = "Generando copia...";
    try {
      const data = await api("/api/admin/backup");
      const fecha = new Date().toISOString().slice(0,10);
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([JSON.stringify(data)],{type:"application/json"}));
      a.download = `copia_banda_${fecha}.json`; a.click();
      $("#bk-msg").textContent = "✅ Copia descargada.";
    } catch(e){ $("#bk-msg").textContent = "❌ " + e.message; }
  };
  $("#bk-file").onchange = e => {
    const f = e.target.files[0]; if (!f) return;
    const r = new FileReader();
    r.onload = async () => {
      try {
        const data = JSON.parse(String(r.result));
        if (data.kind !== "backup" || !data.tables) throw new Error("No es un archivo de copia válido.");
        const n = Object.values(data.tables).reduce((a,t)=>a+(Array.isArray(t)?t.length:0),0);
        if (!confirm(`Se van a reemplazar TODOS los datos actuales por los de la copia (${n} registros). ¿Continuar?`)) return;
        $("#bk-msg").textContent = "Restaurando...";
        await api("/api/admin/restore",{method:"POST",body:data});
        alert("Copia restaurada. Vuelve a iniciar sesión.");
        localStorage.removeItem("bandaToken"); location.reload();
      } catch(err){ alert(err.message); }
      finally { e.target.value=""; }
    };
    r.readAsText(f);
  };
}

/* ---------- Panel admin: Auditoría ---------- */
const AUD_ACCIONES = {
  "sesion.login": "🔑 Inicio de sesión", "sesion.login_fallo": "⚠️ Login fallido", "sesion.logout": "🚪 Cierre de sesión",
  "usuario.crear": "👤 Usuario creado", "usuario.editar": "👤 Usuario editado", "usuario.password": "🔑 Contraseña cambiada", "usuario.eliminar": "👤 Usuario eliminado",
  "rol.crear": "🔐 Rol creado", "rol.editar": "🔐 Rol editado", "rol.eliminar": "🔐 Rol eliminado",
  "miembro.crear": "➕ Ficha creada", "miembro.editar": "✏️ Ficha editada", "miembro.eliminar": "✕ Ficha eliminada",
  "stock.editar": "📦 Stock actualizado",
  "evento.crear": "📅 Evento creado", "evento.editar": "📅 Evento editado", "evento.eliminar": "📅 Evento eliminado", "evento.foto": "🖼 Foto de evento", "evento.asistencia": "✅ Asistencia marcada",
  "propuesta.crear": "📝 Propuesta creada", "propuesta.aprobar": "✅ Propuesta aprobada", "propuesta.rechazar": "❌ Propuesta rechazada",
  "auth.recuperar": "🔑 Recuperación solicitada", "auth.restablecer": "🔑 Contraseña restablecida",
  "registro.solicitar": "📝 Registro solicitado", "registro.aprobar": "✅ Registro aprobado", "registro.rechazar": "❌ Registro rechazado",
  "smtp.guardar": "📧 SMTP guardado", "smtp.probar": "📧 SMTP probado",
  "sistema.autoarranque": "🖥️ Arranque automático", "sistema.cliente": "🖥️ Modo cliente",
  "config.guardar": "🎨 Ajustes guardados",
  "campo.crear": "🧩 Sección creada", "campo.editar": "🧩 Sección editada", "campo.eliminar": "🧩 Sección eliminada",
  "logo.subir": "🖼 Logo subido", "logo.quitar": "🖼 Logo quitado",
  "entrega.entrega": "🤝 Entrega firmada", "entrega.devolucion": "↩️ Devolución firmada",
  "entrega.solicitar": "📨 Firma solicitada", "entrega.reenvio": "↻ Solicitud reenviada", "entrega.enlace": "🔗 Enlace copiado",
  "material.grupo.crear": "📦 Grupo creado", "material.grupo.editar": "📦 Grupo editado", "material.grupo.eliminar": "📦 Grupo eliminado",
  "material.crear": "📦 Material creado", "material.editar": "📦 Material editado", "material.eliminar": "📦 Material eliminado",
  "copia.exportar": "💾 Copia descargada", "copia.restaurar": "💾 Copia restaurada",
  "auditoria.vaciar": "🧾 Registro vaciado",
};
const fmtAudFecha = t => t ? new Date(t).toLocaleString("es-ES",{day:"2-digit",month:"2-digit",hour:"2-digit",minute:"2-digit",second:"2-digit"}) : "—";
async function renderAuditoria(){
  let rows = [];
  try { rows = await api("/api/admin/auditoria"); }
  catch(e){ $("#tabla-auditoria tbody").innerHTML = `<tr><td colspan="4" class="error">Error: ${esc(e.message)}</td></tr>`; return; }
  const accs = [...new Set(rows.map(r => r.accion))].sort();
  $("#filter-aud").innerHTML = `<option value="">Todas las acciones</option>` + accs.map(a => `<option value="${esc(a)}">${esc(AUD_ACCIONES[a] || a)}</option>`).join("");
  const pintar = () => {
    const q = ($("#search-aud").value || "").toLowerCase(), f = $("#filter-aud").value;
    const tb = $("#tabla-auditoria tbody"); tb.innerHTML = "";
    const list = rows.filter(r =>
      (!f || r.accion === f) &&
      (!q || `${r.usuario} ${r.accion} ${AUD_ACCIONES[r.accion]||""} ${r.detalle}`.toLowerCase().includes(q)));
    tb.innerHTML = list.length ? list.map(r => `<tr>
      <td style="white-space:nowrap">${esc(fmtAudFecha(r.fecha))}</td>
      <td><strong>${esc(r.usuario)}</strong></td>
      <td>${esc(AUD_ACCIONES[r.accion] || r.accion)}</td>
      <td class="muted">${esc(r.detalle || "—")}</td>
    </tr>`).join("") : `<tr><td colspan="4" class="muted" style="text-align:center;padding:16px">Sin registros con ese filtro.</td></tr>`;
  };
  $("#search-aud").oninput = pintar;
  $("#filter-aud").onchange = pintar;
  pintar();
  $("#btn-aud-export").onclick = () => {
    const head = ["FECHA","USUARIO","ACCION","DETALLE"];
    const csvRows = rows.map(r => [fmtAudFecha(r.fecha), r.usuario, AUD_ACCIONES[r.accion] || r.accion, r.detalle || ""]);
    const csv = [head, ...csvRows].map(x => x.map(v => `"${String(v ?? "").replace(/"/g, '""')}"`).join(";")).join("\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob(["\ufeff" + csv], {type: "text/csv"}));
    a.download = "auditoria_banda.csv"; a.click();
  };
  $("#btn-aud-vaciar").onclick = async () => {
    if (!confirm("¿Vaciar todo el registro de auditoría? Esta acción también quedará registrada.")) return;
    await api("/api/admin/auditoria", {method: "DELETE"});
    renderAuditoria();
  };
}

/* ---------- Panel admin: secciones del inventario ---------- */
const STOCK_TXT = {tallas:"Por talla", unidades:"Por unidades", resumen:"Resumen", no:"Sin control"};
const FALTA_TXT = {siempre:"Vacío o S/N", solo_sn:"Solo S/N", nunca:"Nunca"};
function renderCampos(){
  const tb = $("#tabla-campos tbody"); tb.innerHTML = "";
  [...CAMPOS].sort((a,b)=>a.orden-b.orden).forEach(c => {
    const tr = document.createElement("tr");
    tr.innerHTML = `<td>${c.orden}</td><td><strong>${esc(c.etiqueta)}</strong><br><span class="muted">${esc(c.clave)}</span></td>
      <td>${c.tipo==="select"?"Desplegable":"Texto"}</td><td>${STOCK_TXT[c.stock]||c.stock}</td><td>${FALTA_TXT[c.falta]||c.falta}</td>
      <td class="muted">${c.tipo==="select" ? esc(c.opciones.join(", ")) : "—"}</td>
      <td style="white-space:nowrap"><button class="small" data-edit>✏️</button> <button class="danger small" data-del>✕</button></td>`;
    tr.querySelector("[data-edit]").onclick = () => formCampo(c);
    tr.querySelector("[data-del]").onclick = async () => {
      if (!confirm(`¿Ocultar la sección "${c.etiqueta}"? No se borran sus datos.`)) return;
      await api("/api/campos/"+c.id,{method:"DELETE"});
      CAMPOS = await api("/api/campos"); await reloadAll();
    };
    tb.appendChild(tr);
  });
}
function formCampo(c){
  const isNew = !c;
  c = c || {tipo:"select", stock:"tallas", falta:"siempre", opciones:[], no_consume:[], orden:(CAMPOS.reduce((a,x)=>Math.max(a,x.orden),0)+1)};
  openModal(isNew?"Nueva sección":"Editar sección", `
    <label>Etiqueta (nombre de la columna)<input id="c-etiq" value="${esc(c.etiqueta||"")}"></label>
    <div class="grid2">
      <label>Tipo<select id="c-tipo" ${c.id?"disabled":""}><option value="select" ${c.tipo==="select"?"selected":""}>Desplegable</option><option value="texto" ${c.tipo==="texto"?"selected":""}>Texto libre</option></select></label>
      <label>Control de stock<select id="c-stock" ${c.id?"disabled":""}><option value="tallas" ${c.stock==="tallas"?"selected":""}>Por talla</option><option value="unidades" ${c.stock==="unidades"?"selected":""}>Por unidades</option><option value="resumen" ${c.stock==="resumen"?"selected":""}>Resumen</option><option value="no" ${c.stock==="no"?"selected":""}>Sin control</option></select></label>
      <label>Falta si<select id="c-falta"><option value="siempre" ${c.falta==="siempre"?"selected":""}>Vacío o S/N</option><option value="solo_sn" ${c.falta==="solo_sn"?"selected":""}>Solo S/N</option><option value="nunca" ${c.falta==="nunca"?"selected":""}>Nunca</option></select></label>
      <label>Orden<input id="c-orden" type="number" value="${c.orden??""}"></label>
    </div>
    <label>Opciones del desplegable (separadas por comas)<textarea id="c-opts" placeholder="S, M, L, XL">${esc((c.opciones||[]).join(", "))}</textarea></label>
    <label>No consumen stock (separadas por comas, p. ej. A MEDIDA)<input id="c-nocons" value="${esc((c.no_consume||[]).join(", "))}"></label>
    ${c.id?"":'<p class="muted">El tipo y el control de stock no se pueden cambiar después de crear la sección.</p>'}`, async () => {
      const etiqueta = $("#c-etiq").value.trim();
      if (!etiqueta){ alert("Falta la etiqueta."); return false; }
      const body = {etiqueta, falta:$("#c-falta").value, orden:+$("#c-orden").value||0,
        opciones:$("#c-opts").value.split(",").map(o=>o.trim()).filter(o=>o),
        no_consume:$("#c-nocons").value.split(",").map(o=>o.trim()).filter(o=>o)};
      if (isNew){ body.tipo = $("#c-tipo").value; body.stock = $("#c-stock").value; }
      const r = await fetch("/api/campos"+(isNew?"":"/"+c.id), {method:isNew?"POST":"PUT",
        headers:{"Content-Type":"application/json", Authorization:"Bearer "+token()}, body:JSON.stringify(body)});
      if (!r.ok){ alert((await r.json()).error || "Error"); return false; }
      CAMPOS = await api("/api/campos"); await reloadAll(); renderCampos();
    });
}
$("#btn-nuevo-campo").onclick = () => formCampo(null);

function renderAll(){ renderInventario(); renderTrajes(); renderJustificantes(); renderStock(); renderMaterial(); renderSolicitudes(); renderMisProps(); renderEventos(); renderUsuarios(); renderNotificaciones(); }
refreshAuth();
