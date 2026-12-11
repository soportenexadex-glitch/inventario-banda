"use strict";
/* Servidor Inventario Banda de Música — Node + Express + SQLite (node:sqlite, sin compilados) */
const express = require("express");
const bcrypt = require("bcryptjs");
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const nodemailer = require("nodemailer");
const DatabaseSync = require("node:sqlite").DatabaseSync;
const PDFDocument = require("pdfkit");

/* Justificante PDF estilo "Proof of Delivery": título centrado, bloque de datos en
   dos columnas, tabla de prendas, términos y doble firma (descargable, enviable e imprimible) */
function generarJustificantePDF({brand, mov, nombre, email, fechaStr, items, firmaBuf, id, traje, remoto}){
  return new Promise((resolve, reject) => {
    const esDev = mov === "devolucion";
    const doc = new PDFDocument({size: "A4", margin: 40, info: {Title: `Justificante de ${esDev ? "devolución" : "entrega"} - ${nombre}`, Author: brand}});
    const chunks = [];
    doc.on("data", c => chunks.push(c));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
    const X = 40, W = doc.page.width - 80, NEGRO = "#000000", GRIS = "#eeeeee";
    let y = 45;

    // Título + marca
    doc.font("Helvetica-Bold").fontSize(17).fillColor(NEGRO)
      .text(esDev ? "JUSTIFICANTE DE DEVOLUCIÓN" : "JUSTIFICANTE DE ENTREGA", X, y, {width: W, align: "center"});
    y += 26;
    doc.font("Helvetica").fontSize(9).fillColor(NEGRO).text(brand, X, y, {width: W, align: "center"});
    y += 22;
    doc.fillColor(NEGRO);

    const celda = (x, yy, w, h, texto, {negrita = false, fondo = null, centrado = false, tam = 10} = {}) => {
      if (fondo) doc.rect(x, yy, w, h).fillAndStroke(fondo, NEGRO);
      else doc.rect(x, yy, w, h).stroke();
      let t = String(texto ?? "");
      const max = Math.max(8, Math.floor((w - 12) / (tam * 0.52)));
      if (t.length > max) t = t.slice(0, max - 1) + "⬦";
      // OJO: fillAndStroke deja el color de relleno activo y el texto lo hereda:
      // hay que fijar negro explícito o el texto sale del color del fondo.
      doc.font(negrita ? "Helvetica-Bold" : "Helvetica").fontSize(tam).fillColor(NEGRO);
      doc.text(t, x + 6, yy + 5, {width: w - 12, align: centrado ? "center" : "left"});
    };
    const filaDoble = (izq, der) => {
      celda(X, y, W / 2, 18, izq);
      celda(X + W / 2, y, W / 2, 18, der);
      y += 18;
    };

    const yCaja = y;
    // Cabecera de columnas
    celda(X, y, W / 2, 20, "Datos del integrante", {negrita: true, fondo: GRIS});
    celda(X + W / 2, y, W / 2, 20, "Datos del movimiento", {negrita: true, fondo: GRIS});
    y += 20;
    filaDoble(`Nombre: ${nombre}`, `Movimiento: ${esDev ? "Devolución" : "Entrega"}`);
    filaDoble(`Email: ${email}`, `Nº registro: #${id}`);
    filaDoble(`Fecha: ${fechaStr}`, `Estado del traje: ${traje || "—"}`);

    // Detalle de prendas
    celda(X, y, W, 20, "Detalle de prendas", {negrita: true, fondo: GRIS, centrado: true});
    y += 20;
    const cNo = 40, cPrenda = (W - 40) / 2, cDet = W - 40 - cPrenda;
    const filaTabla = (a, b, c, negrita = false, fondo = null) => {
      celda(X, y, cNo, 18, a, {negrita, fondo, centrado: true});
      celda(X + cNo, y, cPrenda, 18, b, {negrita, fondo});
      celda(X + cNo + cPrenda, y, cDet, 18, c, {negrita, fondo});
      y += 18;
    };
    filaTabla("Nº", "Prenda", "Talla / Valor", true, GRIS);
    const pares = items.map(it => {
      const i = String(it).indexOf(": ");
      return i < 0 ? [it, ""] : [String(it).slice(0, i), String(it).slice(i + 2)];
    });
    if (pares.length) pares.forEach((p, i) => filaTabla(String(i + 1), p[0], p[1]));
    else {
      doc.rect(X, y, W, 18).stroke();
      doc.font("Helvetica-Oblique").fontSize(10).fillColor(NEGRO).text("Sin prendas asignadas", X, y + 5, {width: W, align: "center"});
      doc.font("Helvetica");
      y += 18;
    }

    // Términos y condiciones
    celda(X, y, W, 20, "Términos y condiciones", {negrita: true, fondo: GRIS, centrado: true});
    y += 20;
    const terminos = [
      "El integrante es responsable de revisar las prendas en el momento de la entrega.",
      "Este documento sirve como confirmación: una vez firmado, el movimiento se considera completo.",
      "Cada parte debe conservar una copia firmada de este justificante.",
    ];
    doc.font("Helvetica").fontSize(9.5).fillColor(NEGRO);
    for (const t of terminos) {
      const linea = `⬢  ${t}`;
      doc.text(linea, X + 10, y + 2, {width: W - 20});
      y += doc.heightOfString(linea, {width: W - 20}) + 4;
    }

    // Firmas
    y += 10;
    const yFirmaImg = y;
    if (firmaBuf) { try { doc.image(firmaBuf, X + 20, yFirmaImg, {fit: [200, 70]}); } catch {} }
    y += 76;
    doc.moveTo(X + 20, y).lineTo(X + 220, y).stroke();
    doc.moveTo(X + 295, y).lineTo(X + 495, y).stroke();
    y += 5;
    doc.fontSize(9).fillColor(NEGRO);
    doc.text("Firma del integrante X", X + 20, y, {width: 200});
    doc.text("Firma del responsable X", X + 295, y, {width: 200});
    y += 20;
    if (remoto) {
      doc.fontSize(8.5).fillColor(NEGRO)
        .text("Firmado a través del enlace enviado por email.", X, y, {width: W, align: "center"});
      y += 14;
    }

    // Marco exterior + pie
    doc.rect(X, yCaja, W, y - yCaja).stroke();
    y += 12;
    doc.fontSize(8.5).fillColor(NEGRO)
      .text(`${brand} · Registro #${id} · ${fechaStr}`, X, y, {width: W, align: "center"});

    doc.end();
  });
}

const PORT = Number(process.argv[2]) || Number(process.env.PORT) || 3000;
const PKG_VERSION = (() => { try { return require("./package.json").version || ""; } catch { return ""; } })();

/* En la app de escritorio los datos viven en la carpeta del usuario (escribible),
   no junto al ejecutable. Si ANABEL_DATA no está definida, comportamiento normal. */
const DATA_DIR = process.env.ANABEL_DATA || __dirname;
const PUBDIR = process.env.ANABEL_DATA ? require("path").join(process.env.ANABEL_DATA, "public") : require("path").join(__dirname, "public");
try { require("fs").mkdirSync(DATA_DIR, {recursive:true}); } catch {}
(function(){
  try {
    const fsp = require("fs"), pt = require("path");
    if (process.env.ANABEL_DATA) {
      fsp.mkdirSync(PUBDIR, {recursive:true});
      // Primera vez: copiar también logo y carpetas (cpSync no funciona dentro del asar empaquetado)
      if (!fsp.existsSync(pt.join(PUBDIR, "index.html"))) {
        try { fsp.cpSync(pt.join(__dirname, "public"), PUBDIR, {recursive:true}); } catch {}
      }
      // Sincronizar SIEMPRE los ficheros de código, también en la app empaquetada:
      // leer del asar y escribir en datos/public (así la actualización cambia la interfaz).
      for (const f of ["index.html", "index-v1.html", "app.js", "styles.css", "styles-v1.css"]) {
        try {
          const origen = fsp.readFileSync(pt.join(__dirname, "public", f));
          fsp.writeFileSync(pt.join(PUBDIR, f), origen);
        } catch(e){ console.error("No se pudo sincronizar", f, e.message); }
      }
    }
  } catch(e){ console.error("No se pudo preparar public:", e.message); }
})();
const DB_FILE = require("path").join(DATA_DIR, "banda.db");
const db = new DatabaseSync(DB_FILE);

/* ---------- Esquema ---------- */
db.exec(`
PRAGMA journal_mode = WAL;
CREATE TABLE IF NOT EXISTS users(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  rol TEXT NOT NULL DEFAULT 'lector',
  perm_inventario INTEGER DEFAULT 0,
  perm_stock INTEGER DEFAULT 0,
  perm_eventos INTEGER DEFAULT 0,
  perm_usuarios INTEGER DEFAULT 0
);
CREATE TABLE IF NOT EXISTS roles(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  nombre TEXT UNIQUE NOT NULL,
  descripcion TEXT DEFAULT '',
  es_sistema INTEGER DEFAULT 0,
  creado_en INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS role_permissions(
  rol_id INTEGER NOT NULL,
  permiso TEXT NOT NULL,
  PRIMARY KEY (rol_id, permiso),
  FOREIGN KEY (rol_id) REFERENCES roles(id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS miembros(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  nombre TEXT NOT NULL,
  camisa TEXT DEFAULT '', chaqueta TEXT DEFAULT '', pantalon TEXT DEFAULT '',
  zapatos TEXT DEFAULT '', gorro TEXT DEFAULT '',
  pluma TEXT DEFAULT '—', cinturon TEXT DEFAULT '—',
  bandolera TEXT DEFAULT '—', coletero TEXT DEFAULT '—',
  incidencias TEXT DEFAULT '', cambios TEXT DEFAULT '',
  traje_estado TEXT DEFAULT 'Pendiente',
  convocado INTEGER DEFAULT 0
);
CREATE TABLE IF NOT EXISTS stock(
  categoria TEXT NOT NULL, talla TEXT NOT NULL, cantidad INTEGER DEFAULT 0,
  PRIMARY KEY (categoria, talla)
);
CREATE TABLE IF NOT EXISTS material_grupos(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  nombre TEXT UNIQUE NOT NULL,
  orden INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS material_items(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  grupo_id INTEGER NOT NULL REFERENCES material_grupos(id) ON DELETE CASCADE,
  nombre TEXT NOT NULL,
  cantidad INTEGER NOT NULL DEFAULT 0,
  orden INTEGER NOT NULL DEFAULT 0,
  activo INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS material_asignaciones(
  item_id INTEGER NOT NULL REFERENCES material_items(id) ON DELETE CASCADE,
  miembro_id INTEGER NOT NULL REFERENCES miembros(id) ON DELETE CASCADE,
  creado_en INTEGER NOT NULL,
  PRIMARY KEY (item_id, miembro_id)
);
CREATE TABLE IF NOT EXISTS eventos(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  fecha TEXT NOT NULL, titulo TEXT NOT NULL,
  lugar TEXT DEFAULT '', vestuario TEXT DEFAULT '', descripcion TEXT DEFAULT ''
);
CREATE TABLE IF NOT EXISTS asistencias(
  evento_id INTEGER NOT NULL, username TEXT NOT NULL, estado TEXT NOT NULL,
  PRIMARY KEY (evento_id, username)
);
CREATE TABLE IF NOT EXISTS sessions(
  token TEXT PRIMARY KEY, username TEXT NOT NULL, created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS config(
  clave TEXT PRIMARY KEY, valor TEXT NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS campos(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  clave TEXT UNIQUE NOT NULL, etiqueta TEXT NOT NULL,
  tipo TEXT NOT NULL DEFAULT 'select', opciones TEXT NOT NULL DEFAULT '[]',
  stock TEXT NOT NULL DEFAULT 'no', falta TEXT NOT NULL DEFAULT 'nunca',
  no_consume TEXT NOT NULL DEFAULT '[]', avisa_si_texto INTEGER DEFAULT 0,
  orden INTEGER DEFAULT 0, activo INTEGER DEFAULT 1
);
`);
/* Migración: convocado (marca de Inventario; Trajes solo muestra convocados) */
try { db.exec("ALTER TABLE miembros ADD COLUMN convocado INTEGER DEFAULT 0"); } catch {}
try { db.exec("UPDATE miembros SET convocado=0 WHERE convocado IS NULL"); } catch {}
db.exec(`
CREATE TABLE IF NOT EXISTS entregas(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  miembro_id INTEGER NOT NULL,
  fecha INTEGER NOT NULL,
  detalle TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '',
  firma TEXT NOT NULL DEFAULT '',
  email_enviado INTEGER DEFAULT 0,
  creado_por TEXT NOT NULL DEFAULT ''
);
`);
/* Migración: tipo de movimiento en entregas (entrega / devolucion) */
try { db.exec("ALTER TABLE entregas ADD COLUMN tipo TEXT DEFAULT 'entrega'"); } catch {}
try { db.exec("UPDATE entregas SET tipo='entrega' WHERE tipo IS NULL OR tipo=''"); } catch {}
/* Migración: firma remota por email (solicitud con enlace) */
try { db.exec("ALTER TABLE entregas ADD COLUMN estado TEXT DEFAULT 'firmado'"); } catch {}
try { db.exec("UPDATE entregas SET estado='firmado' WHERE estado IS NULL OR estado=''"); } catch {}
try { db.exec("ALTER TABLE entregas ADD COLUMN token TEXT"); } catch {}
try { db.exec("ALTER TABLE entregas ADD COLUMN expira_en INTEGER"); } catch {}
try { db.exec("ALTER TABLE entregas ADD COLUMN traje_al_firmar TEXT"); } catch {}
try { db.exec("CREATE UNIQUE INDEX IF NOT EXISTS idx_entregas_token ON entregas(token)"); } catch {}
/* Los justificantes guardados con plantillas viejas se eliminan: se regeneran al pedirlos */
try {
  const fdir = path.join(DATA_DIR, "firmas");
  if (fs.existsSync(fdir))
    for (const f of fs.readdirSync(fdir))
      if (/^justificante_\d+\.pdf$/.test(f)) { try { fs.unlinkSync(path.join(fdir, f)); } catch {} }
} catch {}
db.exec(`
CREATE TABLE IF NOT EXISTS auditoria(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  fecha INTEGER NOT NULL,
  usuario TEXT NOT NULL DEFAULT '',
  accion TEXT NOT NULL DEFAULT '',
  detalle TEXT NOT NULL DEFAULT ''
);
`);
try { db.exec("CREATE INDEX IF NOT EXISTS idx_auditoria_fecha ON auditoria(fecha DESC)"); } catch {}
/* Migración: email de contacto en la ficha del miembro */
try { db.exec("ALTER TABLE miembros ADD COLUMN email TEXT DEFAULT ''"); } catch {}
try { db.exec("UPDATE miembros SET email='' WHERE email IS NULL"); } catch {}
/* Migración: estado del traje (pestaña Trajes) */
try { db.exec("ALTER TABLE miembros ADD COLUMN traje_estado TEXT DEFAULT 'Pendiente'"); } catch {}
try { db.exec("UPDATE miembros SET traje_estado='Pendiente' WHERE traje_estado IS NULL OR traje_estado='' OR traje_estado NOT IN ('Entregado','No Entregado','Pendiente')"); } catch {}
/* Migración: vincular usuario <-> ficha de inventario + tabla de propuestas */
for (const col of ["nombre TEXT DEFAULT ''", "miembro_id INTEGER"]) {
  try { db.exec(`ALTER TABLE users ADD COLUMN ${col}`); } catch {}
}
db.exec(`
CREATE TABLE IF NOT EXISTS propuestas(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  miembro_id INTEGER NOT NULL, campo TEXT NOT NULL,
  valor_actual TEXT DEFAULT '', valor_nuevo TEXT NOT NULL,
  solicitado_por TEXT NOT NULL, estado TEXT NOT NULL DEFAULT 'pendiente',
  creado_en INTEGER NOT NULL, resuelto_en INTEGER
);
`);
/* Migración al formato del Excel: columna GALA + valores SI/S/N + A MEDIDA */
try { db.exec("ALTER TABLE miembros ADD COLUMN gala TEXT DEFAULT ''"); } catch {}
/* Migración: foto de evento para el calendario */
try { db.exec("ALTER TABLE eventos ADD COLUMN imagen TEXT DEFAULT NULL"); } catch {}
/* Migración: email, estado y verificación de usuarios + tokens de recuperación + solicitudes de registro + config SMTP */
for (const col of ["email TEXT DEFAULT ''", "estado TEXT DEFAULT 'activo'", "email_verificado INTEGER DEFAULT 0"]) {
  try { db.exec(`ALTER TABLE users ADD COLUMN ${col}`); } catch {}
}
/* Migración: foto de perfil de usuario (dataURL JPEG/PNG pequeña) */
try { db.exec("ALTER TABLE users ADD COLUMN foto TEXT DEFAULT NULL"); } catch {}
db.exec(`
CREATE TABLE IF NOT EXISTS password_resets(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL, token TEXT NOT NULL, expira_en INTEGER NOT NULL,
  usado INTEGER DEFAULT 0, creado_en INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS registro_solicitudes(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT NOT NULL, nombre TEXT NOT NULL, email TEXT NOT NULL,
  password_hash TEXT NOT NULL, estado TEXT NOT NULL DEFAULT 'pendiente',
  creado_en INTEGER NOT NULL, resuelto_en INTEGER, resuelto_por TEXT
);
CREATE TABLE IF NOT EXISTS smtp_config(
  clave TEXT PRIMARY KEY, valor TEXT NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS notificaciones(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  creado_en INTEGER NOT NULL,
  tipo TEXT NOT NULL DEFAULT 'info',
  titulo TEXT NOT NULL DEFAULT '',
  detalle TEXT NOT NULL DEFAULT '',
  destino TEXT NOT NULL DEFAULT 'admin',
  username TEXT,
  leido INTEGER NOT NULL DEFAULT 0
);
`);
try { db.exec("CREATE INDEX IF NOT EXISTS idx_notif_dest ON notificaciones(destino, username, leido, creado_en DESC)"); } catch {}
try { db.exec(`CREATE TABLE IF NOT EXISTS notif_leidas(
  username TEXT NOT NULL, notif_id INTEGER NOT NULL, leido_en INTEGER NOT NULL,
  PRIMARY KEY (username, notif_id)
)`); } catch {}
for (const k of ["pluma","cinturon","bandolera","coletero"]) {
  db.prepare(`UPDATE miembros SET ${k}='SI' WHERE ${k}='Asignado'`).run();
  db.prepare(`UPDATE miembros SET ${k}='S/N' WHERE ${k}='Falta'`).run();
  db.prepare(`UPDATE miembros SET ${k}='' WHERE ${k} IN ('No necesita','—')`).run();
}
for (const k of ["chaqueta","pantalon"]) {
  db.prepare(`UPDATE miembros SET ${k}='A MEDIDA' WHERE lower(trim(${k}))='a medida'`).run();
  db.prepare(`UPDATE miembros SET ${k}=upper(trim(${k})) WHERE ${k} LIKE ' %' OR ${k} LIKE '% '`).run();
}
for (const k of ["camisa","zapatos","gorro","gala","bandolera","coletero"]) {
  db.prepare(`UPDATE miembros SET ${k}=trim(${k}) WHERE ${k} LIKE ' %' OR ${k} LIKE '% '`).run();
}
db.prepare("UPDATE miembros SET gala=upper(gala) WHERE gala<>''").run();
/* Filas de stock para A MEDIDA (cantidad inicial = las ya asignadas) */
for (const cat of ["chaqueta","pantalon"]) {
  const n = db.prepare(`SELECT COUNT(*) c FROM miembros WHERE ${cat}='A MEDIDA'`).get().c;
  db.prepare("INSERT INTO stock(categoria,talla,cantidad) VALUES(?,?,?) ON CONFLICT(categoria,talla) DO NOTHING").run(cat, "A MEDIDA", n);
}
/* Limpieza: restos antiguos ("A medida" en minúsculas, invisibles en la tabla).
   Si nadie los usa se borran; si alguna ficha los referencia, se fusionan en "A MEDIDA". */
for (const cat of ["chaqueta","pantalon"]) {
  const vieja = db.prepare("SELECT cantidad FROM stock WHERE categoria=? AND talla='A medida'").get(cat);
  if (vieja) {
    const usada = db.prepare(`SELECT COUNT(*) c FROM miembros WHERE ${cat}='A medida'`).get().c;
    if (usada > 0)
      db.prepare("UPDATE stock SET cantidad=cantidad+? WHERE categoria=? AND talla='A MEDIDA'").run(vieja.cantidad, cat);
    db.prepare("DELETE FROM stock WHERE categoria=? AND talla='A medida'").run(cat);
  }
}

/* ---------- Configuración y campos de inventario dinámicos ---------- */
const DEF_CONFIG = {
  color_primario: "#5b21b6", color_dorado: "#b98a1c", color_fondo: "#f4efe4",
  ui_theme: "v2",
  brand_name: "Inventario Banda",
  tab_inventario: "Inventario", tab_stock: "Stock y Totales", tab_eventos: "Eventos", tab_admin: "Admin Panel",
  stock_block: "1",
  base_url: "http://localhost:3000",
  smtp_host: "", smtp_port: "587", smtp_secure: "false", smtp_user: "", smtp_pass: "", smtp_from: "",
};
function getConfig(){
  const o = {...DEF_CONFIG};
  for (const r of db.prepare("SELECT clave,valor FROM config").all()) o[r.clave] = r.valor;
  return o;
}
/* stock: tallas=una fila por opción | unidades=una sola fila | resumen=solo conteo | no=sin stock
   falta: se marca como falta solo "POR MEDIR" (vacío y S/N no cuentan como incidencia) | nunca */
const DEF_CAMPOS = [
  {clave:"camisa", etiqueta:"Camisas", tipo:"select", opciones:["26","28","30","32","XS","S","M","L","XL","2XL","3XL","4XL","5XL","6XL","S/N"], stock:"tallas", falta:"siempre", orden:1},
  {clave:"chaqueta", etiqueta:"Chaquetas", tipo:"select", opciones:["44S","46S","48S","52S","54S","46M","48M","50M","52M","54M","56M","58M","60M","62M","64M","66M","68M","52L","60L","A MEDIDA","POR MEDIR","S/N"], stock:"tallas", falta:"siempre", orden:2},
  {clave:"pantalon", etiqueta:"Pantalones", tipo:"select", opciones:["42XS","48S","34M","36M","38M","40M","42M","44M","46M","48M","50M","52M","54M","56M","58M","44L","48L","50L","A MEDIDA","S/N"], stock:"tallas", falta:"siempre", orden:3},
  {clave:"zapatos", etiqueta:"Zapatos", tipo:"select", opciones:[...Array.from({length:12},(_,i)=>String(37+i)),"S/N"], stock:"tallas", falta:"siempre", orden:4},
  {clave:"gorro", etiqueta:"Gorros", tipo:"select", opciones:Array.from({length:11},(_,i)=>String(54+i)), stock:"tallas", falta:"siempre", orden:5},
  {clave:"pluma", etiqueta:"Pluma", tipo:"select", opciones:["SI","S/N"], stock:"unidades", falta:"siempre", orden:6},
  {clave:"cinturon", etiqueta:"Cinturón", tipo:"select", opciones:["SI","S/N"], stock:"unidades", falta:"siempre", orden:7},
  {clave:"gala", etiqueta:"Gala", tipo:"select", opciones:["CORNETA","TAMBOR","BOMBO","S/N"], stock:"resumen", falta:"siempre", orden:8},
  {clave:"bandolera", etiqueta:"Bandolera", tipo:"select", opciones:["SI","S/N","A MEDIDA"], stock:"unidades", falta:"solo_sn", no_consume:["A MEDIDA"], orden:9},
  {clave:"coletero", etiqueta:"Coletero", tipo:"select", opciones:["SI","S/N"], stock:"unidades", falta:"solo_sn", orden:10},
  {clave:"incidencias", etiqueta:"Incidencias", tipo:"texto", opciones:[], stock:"no", falta:"nunca", avisa_si_texto:1, orden:11},
];
const NO_FISICOS = ["S/N","POR MEDIR"];
const claveValida = k => /^[a-z_]{2,20}$/.test(k || "");
/* Estados del traje (pestaña Trajes) */
const TRAJE_ESTADOS = ["Pendiente","No Entregado","Entregado"];
const trajeValido = v => TRAJE_ESTADOS.includes(String(v ?? "").trim());
function seedConfigCampos(){
  const ic = db.prepare("INSERT INTO config(clave,valor) VALUES(?,?) ON CONFLICT(clave) DO NOTHING");
  for (const [k,v] of Object.entries(DEF_CONFIG)) ic.run(k, v);
  const f = db.prepare("INSERT INTO campos(clave,etiqueta,tipo,opciones,stock,falta,no_consume,avisa_si_texto,orden) VALUES(?,?,?,?,?,?,?,?,?) ON CONFLICT(clave) DO NOTHING");
  for (const c of DEF_CAMPOS)
    f.run(c.clave, c.etiqueta, c.tipo, JSON.stringify(c.opciones), c.stock, c.falta, JSON.stringify(c.no_consume||[]), c.avisa_si_texto?1:0, c.orden);
}
function getCampos(){
  return db.prepare("SELECT * FROM campos WHERE activo=1 ORDER BY orden").all().map(c => ({
    ...c, opciones: JSON.parse(c.opciones||"[]"), no_consume: JSON.parse(c.no_consume||"[]"),
    avisa_si_texto: !!c.avisa_si_texto, activo: !!c.activo,
  }));
}
function asegurarStockCampo(def){
  if (def.stock === "tallas")
    for (const t of def.opciones.filter(t=>t && !NO_FISICOS.includes(t)))
      db.prepare("INSERT INTO stock(categoria,talla,cantidad) VALUES(?,?,0) ON CONFLICT(categoria,talla) DO NOTHING").run(def.clave, t);
  else if (def.stock === "unidades")
    db.prepare("INSERT INTO stock(categoria,talla,cantidad) VALUES('accesorios',?,0) ON CONFLICT(categoria,talla) DO NOTHING").run(def.clave);
}
seedConfigCampos();
for (const c of getCampos()) asegurarStockCampo(c);
/* Barrido genérico: borra filas de stock de tallas que ya no existen en las listas */
{
  const validas = {};
  for (const c of getCampos()) {
    if (c.stock === "tallas") validas[c.clave] = new Set(c.opciones);
    else if (c.stock === "unidades") (validas.accesorios = validas.accesorios || new Set()).add(c.clave);
  }
  for (const r of db.prepare("SELECT categoria,talla FROM stock").all())
    if (!validas[r.categoria]?.has(r.talla))
      db.prepare("DELETE FROM stock WHERE categoria=? AND talla=?").run(r.categoria, r.talla);
}

/* ---------- Email / SMTP ---------- */
let emailTransporter = null;
function emailLimpio(v){ return String(v || "").trim(); }
function smtpFrom(configBrand){
  try {
    const row = db.prepare("SELECT valor FROM smtp_config WHERE clave='from'").get();
    const f = emailLimpio(row?.valor);
    const brand = String(configBrand || "Inventario Banda").replace(/["\r\n<>]+/g, "").slice(0, 60) || "Inventario Banda";
    if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f)) return `"${brand}" <${f}>`;
  } catch {}
  try {
    const brand = String(configBrand || "Inventario Banda").replace(/["\r\n<>]+/g, "").slice(0, 60) || "Inventario Banda";
    const u = emailLimpio(emailTransporter?.options?.auth?.user);
    if (u) return `"${brand}" <${u}>`;
  } catch {}
  return undefined;
}
/* Email puro del remitente (para Reply-To y List-Unsubscribe) */
function smtpFromEmail(){
  try {
    const row = db.prepare("SELECT valor FROM smtp_config WHERE clave='from'").get();
    const f = emailLimpio(row?.valor);
    if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f)) return f;
  } catch {}
  try { return emailLimpio(emailTransporter?.options?.auth?.user) || ""; } catch { return ""; }
}
function textoDeHtml(html){
  return String(html || "").replace(/<style[\s\S]*?<\/style>/gi, " ").replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim();
}
async function initEmailTransporter(){
  const cfg = {};
  for (const r of db.prepare("SELECT clave,valor FROM smtp_config").all()) cfg[r.clave] = r.valor;
  if (!cfg.host || !cfg.port || !cfg.user || !cfg.pass) return null;
  emailTransporter = nodemailer.createTransport({
    host: cfg.host, port: Number(cfg.port), secure: cfg.secure === "true",
    auth: { user: cfg.user, pass: String(cfg.pass).replace(/\s+/g, "") },
    connectionTimeout: 15000, greetingTimeout: 15000, socketTimeout: 20000,
    tls: { rejectUnauthorized: false }
  });
  try { await emailTransporter.verify(); console.log("SMTP conectado:", cfg.host); } catch(e){ console.error("SMTP error:", e.message); emailTransporter = null; }
  return emailTransporter;
}
async function sendEmail({to, subject, html, text, attachments}){
  if (!emailTransporter) await initEmailTransporter();
  if (!emailTransporter) return {ok:false, error:"SMTP no configurado"};
  try {
    const from = smtpFrom(getConfig().brand_name) || emailTransporter.options.auth.user;
    const replyTo = smtpFromEmail() || emailTransporter.options.auth.user;
    const headers = {};
    // Buzones como Gmail/Outlook valoran un List-Unsubscribe válido aunque sean correos 1-a-1
    if (replyTo) headers["List-Unsubscribe"] = `<mailto:${replyTo}?subject=baja>`;
    const info = await emailTransporter.sendMail({ from, to, replyTo, subject, html, text: text || textoDeHtml(html) || subject, headers, ...(attachments ? {attachments} : {}) });
    return {ok:true, id: info?.messageId || null};
  } catch(e){ console.error("Error enviando email:", e); return {ok:false, error:e.message}; }
}

/* --- Control de stock al asignar: sin stock no se puede asignar (desactivable) --- */
/* S/N y vacío NO cuentan como falta: puede ser que la persona no lleve esa prenda (p. ej. coletero).
   Solo "POR MEDIR" cuenta como falta. */
function esFalta(def, v){
  if (def.falta === "nunca") return false;
  return v === "POR MEDIR";
}
function consumeCampo(def, valor){
  if (def.stock !== "tallas" && def.stock !== "unidades") return false;
  if (!valor || NO_FISICOS.includes(valor)) return false;
  return !(def.no_consume||[]).includes(valor);
}
function contarAsignadasCampo(def, valor, excluirId){
  const ex = excluirId ?? -1;
  return db.prepare(`SELECT COUNT(*) c FROM miembros WHERE "${def.clave}"=? AND id<>?`).get(valor, ex).c;
}
function stockCantidadCampo(def, valor){
  if (def.stock === "tallas")
    return db.prepare("SELECT cantidad FROM stock WHERE categoria=? AND talla=?").get(def.clave, valor)?.cantidad ?? 0;
  return db.prepare("SELECT cantidad FROM stock WHERE categoria='accesorios' AND talla=?").get(def.clave)?.cantidad ?? 0;
}
/* Devuelve mensaje de error si alguna asignación supera el stock, o null si hay sitio */
function validarStock(nuevos, excluirId){
  if (getConfig().stock_block !== "1") return null;
  const defs = Object.fromEntries(getCampos().map(c=>[c.clave,c]));
  for (const [campo, valor] of Object.entries(nuevos)){
    const def = defs[campo];
    if (!def || !consumeCampo(def, valor)) continue;
    const qty = stockCantidadCampo(def, valor);
    const asig = contarAsignadasCampo(def, valor, excluirId);
    if (asig + 1 > qty)
      return `Sin stock de ${def.etiqueta}${def.stock==="tallas" ? ` talla ${valor}` : ""}: hay ${qty} uds. y ya hay ${asig} asignadas. Regulariza el stock antes de asignar.`;
  }
  return null;
}

/* ---------- Seed (idempotente: seguro ante reintentos o arranques dobles) ---------- */
function seedRolesPermisos(){
  const permisos = [
    // Inventario
    "inventario.ver", "inventario.crear", "inventario.editar", "inventario.eliminar", "inventario.exportar",
    // Stock
    "stock.ver", "stock.crear", "stock.editar", "stock.eliminar", "stock.exportar",
    // Eventos
    "eventos.ver", "eventos.crear", "eventos.editar", "eventos.eliminar", "eventos.asistencia", "eventos.exportar",
    // Usuarios
    "usuarios.ver", "usuarios.crear", "usuarios.editar", "usuarios.eliminar", "usuarios.permisos",
    // Config
    "config.ver", "config.editar",
    // Campos
    "campos.ver", "campos.crear", "campos.editar", "campos.eliminar",
    // SMTP
    "smtp.ver", "smtp.editar",
    // Propuestas
    "propuestas.ver", "propuestas.crear", "propuestas.gestionar",
    // Registro
    "registro.ver", "registro.gestionar",
  ];

  // Roles del sistema
  const rolesSistema = [
    { nombre: "admin", descripcion: "Acceso total al sistema", permisos },
    { nombre: "editor", descripcion: "Gestiona inventario, stock y eventos", permisos: [
      "inventario.ver", "inventario.crear", "inventario.editar", "inventario.exportar",
      "stock.ver", "stock.crear", "stock.editar", "stock.exportar",
      "eventos.ver", "eventos.crear", "eventos.editar", "eventos.asistencia", "eventos.exportar",
      "propuestas.ver", "propuestas.crear",
      "campos.ver",
    ]},
    { nombre: "lector", descripcion: "Solo lectura y confirmar asistencia", permisos: [
      "inventario.ver", "stock.ver", "eventos.ver", "eventos.asistencia",
      "propuestas.ver", "propuestas.crear",
    ]},
  ];

  for (const r of rolesSistema) {
    const existe = db.prepare("SELECT id FROM roles WHERE nombre=?").get(r.nombre);
    let rolId;
    if (existe) {
      rolId = existe.id;
      db.prepare("DELETE FROM role_permissions WHERE rol_id=?").run(rolId);
    } else {
      rolId = db.prepare("INSERT INTO roles(nombre,descripcion,es_sistema,creado_en) VALUES(?,?,1,?)")
        .run(r.nombre, r.descripcion, Date.now()).lastInsertRowid;
    }
    const stmt = db.prepare("INSERT INTO role_permissions(rol_id,permiso) VALUES(?,?)");
    for (const p of r.permisos) stmt.run(rolId, p);
  }
}

/* Material inicial: grupos con instrumentos típicos de banda (solo si está vacío) */
const DEF_MATERIAL = [
  { grupo: "Viento metal", items: ["Trompeta", "Fliscorno", "Trompa", "Trombón", "Bombardino", "Tuba"] },
  { grupo: "Viento madera", items: ["Flauta travesera", "Oboe", "Clarinete", "Saxofón alto", "Saxofón tenor", "Saxofón barítono", "Fagot"] },
  { grupo: "Percusión", items: ["Caja", "Bombo", "Platillos", "Timbales", "Xilófono"] },
  { grupo: "Otros", items: [] },
];
function seedMaterial(){
  const n = db.prepare("SELECT COUNT(*) c FROM material_grupos").get().c;
  if (n > 0) return;
  let og = 0;
  for (const g of DEF_MATERIAL) {
    const r = db.prepare("INSERT INTO material_grupos(nombre,orden) VALUES(?,?)").run(g.grupo, ++og);
    let oi = 0;
    for (const nombre of g.items)
      db.prepare("INSERT INTO material_items(grupo_id,nombre,cantidad,orden) VALUES(?,?,?,?)").run(Number(r.lastInsertRowid), nombre, 2, ++oi);
  }
}

function seed(){
  try {
    seedRolesPermisos();
    seedMaterial();
    const n = db.prepare("SELECT COUNT(*) c FROM users").get().c;
    if (n === 0) {
      console.log("Creando datos iniciales...");
      const h = bcrypt.hashSync("admin123", 10);
      db.prepare("INSERT INTO users(username,password_hash,rol,perm_inventario,perm_stock,perm_eventos,perm_usuarios) VALUES('admin',?, 'admin',1,1,1,1)").run(h);
    }
    const ins = db.prepare("INSERT INTO stock(categoria,talla,cantidad) VALUES(?,?,?) ON CONFLICT(categoria,talla) DO NOTHING");
  for (const c of getCampos()) {
    if (c.stock === "tallas")
      for (const t of c.opciones.filter(t=>t && !NO_FISICOS.includes(t)))
        ins.run(c.clave, t, (c.clave==="camisa"&&t==="M")||(c.clave==="zapatos"&&t==="42") ? 1 : 3);
    else if (c.stock === "unidades") ins.run("accesorios", c.clave, 20);
  }
  const nm = db.prepare("SELECT COUNT(*) c FROM miembros").get().c;
  if (nm > 0) return;
  const m = db.prepare("INSERT INTO miembros(nombre,camisa,chaqueta,pantalon,zapatos,gorro,pluma,cinturon,gala,bandolera,coletero,incidencias,cambios) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)");
  m.run("Ana García","M","48M","40M","38","56","SI","SI","CORNETA","", "SI","","");
  m.run("Carlos Ruiz","L","52M","44M","42","58","","SI","TAMBOR","SI","","Pluma rota","");
  m.run("Lucía Fernández","S","46M","38M","37","55","SI","S/N","CORNETA","","SI","","");
  m.run("Pedro Sánchez","","54M","","43","","","","","","","Falta probarse","");
  const f = new Date(Date.now()+7*864e5).toISOString().slice(0,10);
  const e = db.prepare("INSERT INTO eventos(fecha,titulo,lugar,vestuario,descripcion) VALUES(?,?,?,?,?)").run(f,"Concierto Fiestas Patronales","Plaza Mayor","Gala completa","Llegar 30 min antes.");
  db.prepare("INSERT INTO asistencias(evento_id,username,estado) VALUES(?,?,?)").run(Number(e.lastInsertRowid),"admin","si");
  } catch(e){ console.error("Seed:", e.message); }
}
seed();

/* ---------- App ---------- */
const app = express();
app.use(express.json({limit:"25mb"}));

/* Sincronización: cada cambio con éxito sube un contador que los clientes
   consultan cada 2 s (petición minúscula). Solo entonces recargan datos. */
let revisionSync = 0;
app.use((req, res, next) => {
  // Marcar avisos como leídos no es un cambio de datos: no debe despertar al resto
  if (req.path.startsWith("/api/notificaciones")) return next();
  if (req.path.startsWith("/api/") && ["POST","PUT","DELETE","PATCH"].includes(req.method)) {
    res.on("finish", () => { if (res.statusCode < 400) revisionSync++; });
  }
  next();
});
app.get("/api/sync", (req, res) => res.json({ rev: revisionSync }));

/* Auth */
function getSession(req){
  const h = req.headers.authorization || "";
  const tok = h.startsWith("Bearer ") ? h.slice(7) : null;
  if (!tok) return null;
  const s = db.prepare("SELECT * FROM sessions WHERE token=?").get(tok);
  if (!s) return null;
  const u = db.prepare("SELECT id,username,nombre,email,foto,estado,miembro_id,rol,perm_inventario,perm_stock,perm_eventos,perm_usuarios FROM users WHERE username=?").get(s.username);
  if (!u) return null;
  // Obtener permisos del rol dinámicamente
  const perms = db.prepare("SELECT permiso FROM role_permissions WHERE rol_id=(SELECT id FROM roles WHERE nombre=?)").all(u.rol).map(r => r.permiso);
  u.permisos_dinamicos = perms;
  return u;
}
const auth = (req,res,next) => { const u = getSession(req); if(!u) return res.status(401).json({error:"No autenticado"}); req.user=u; next(); };

/* Verificar permiso dinámico */
function tienePermiso(user, permiso) {
  if (user.rol === "admin") return true;
  return user.permisos_dinamicos?.includes(permiso) === true;
}

const soloAdmin = (req,res,next) => {
  if (req.user.rol === "admin") return next();
  return res.status(403).json({error:"Solo el administrador puede modificar datos"});
};

/* Middleware para verificar permisos específicos */
const requirePermiso = (permiso) => (req,res,next) => {
  if (tienePermiso(req.user, permiso)) return next();
  return res.status(403).json({error:`Permiso requerido: ${permiso}`});
};

/* ---------- Notificaciones: campanita del usuario y del admin ----------
   El admin ve las suyas (destino admin/todos) MÁS todas las de los usuarios.
   Un integrante solo ve las suyas (su username o destino todos).
   Para futuras implementaciones: crear filas con crearNotificacion() y el
   frontend las muestra solo con los 4 IDs (#btn-notif, #badge-notif,
   #panel-notif, #lista-notif). */
app.get("/api/notificaciones", auth, (req,res) => {
  try {
    const lim = Math.max(1, Math.min(200, +((req.query || {}).limit) || 100));
    let rows;
    if (req.user.rol === "admin") {
      rows = db.prepare("SELECT * FROM notificaciones ORDER BY creado_en DESC LIMIT ?").all(lim);
    } else {
      // Avisos propios + generales (los generales se consideran leídos si están en notif_leidas)
      rows = db.prepare(`SELECT n.*, CASE WHEN n.destino='todos' AND l.notif_id IS NOT NULL THEN 1 ELSE n.leido END AS leido
        FROM notificaciones n LEFT JOIN notif_leidas l ON l.notif_id=n.id AND l.username=?
        WHERE n.destino='todos' OR (n.destino='usuario' AND n.username=?) ORDER BY n.creado_en DESC LIMIT ?`)
        .all(req.user.username, req.user.username, lim);
    }
    const no_leidas = rows.filter(r => !r.leido).length;
    res.json({items: rows, no_leidas});
  } catch(e){ res.status(500).json({error:"No se pudieron cargar los avisos"}); }
});
app.post("/api/notificaciones/:id/leer", auth, (req,res) => {
  const n = db.prepare("SELECT * FROM notificaciones WHERE id=?").get(req.params.id);
  if (!n) return res.status(404).json({error:"No encontrado"});
  if (req.user.rol !== "admin") {
    const propia = (n.destino === "usuario" && n.username === req.user.username) || n.destino === "todos";
    if (!propia) return res.status(403).json({error:"No es tu aviso"});
    if (n.destino === "todos") {
      // Aviso general: lectura por usuario (no borra el aviso de los demás)
      db.prepare("INSERT INTO notif_leidas(username,notif_id,leido_en) VALUES(?,?,?) ON CONFLICT(username,notif_id) DO NOTHING")
        .run(req.user.username, n.id, Date.now());
      return res.json({ok:true});
    }
  }
  db.prepare("UPDATE notificaciones SET leido=1 WHERE id=?").run(n.id);
  res.json({ok:true});
});
app.post("/api/notificaciones/leer-todas", auth, (req,res) => {
  if (req.user.rol === "admin") {
    db.prepare("UPDATE notificaciones SET leido=1 WHERE leido=0").run();
  } else {
    db.prepare("UPDATE notificaciones SET leido=1 WHERE leido=0 AND destino='usuario' AND username=?").run(req.user.username);
    const pendientes = db.prepare(`SELECT id FROM notificaciones WHERE destino='todos' AND id NOT IN
      (SELECT notif_id FROM notif_leidas WHERE username=?)`).all(req.user.username);
    const ins = db.prepare("INSERT INTO notif_leidas(username,notif_id,leido_en) VALUES(?,?,?) ON CONFLICT(username,notif_id) DO NOTHING");
    for (const p of pendientes) ins.run(req.user.username, p.id, Date.now());
  }
  res.json({ok:true});
});

/* Registro de auditoría: quién hizo qué y cuándo (nunca guardar secretos aquí) */
function registrar(accion, usuario, detalle){
  try {
    db.prepare("INSERT INTO auditoria(fecha,usuario,accion,detalle) VALUES(?,?,?,?)")
      .run(Date.now(), String(usuario || "?").slice(0,60), String(accion || "").slice(0,60), String(detalle ?? "").slice(0,500));
    db.exec("DELETE FROM auditoria WHERE id NOT IN (SELECT id FROM auditoria ORDER BY id DESC LIMIT 5000)");
  } catch {}
}

/* ---------- Notificaciones (campanita V1/V2) ----------
   Para futuras implementaciones: basta con llamar a crearNotificacion() en el
   endpoint nuevo con {tipo, titulo, detalle, destino, username} y añadir el tipo
   al mapa NOTIF_DESTINO del frontend (app.js) para que el clic abra la pantalla
   correcta. Tipos actuales: propuesta, firma, stock, miembro, evento,
   asistencia, registro, info.
   - destino 'admin': la ve el admin (además ve TODAS las de usuario).
   - destino 'usuario' + username: solo la ve ese usuario (y el admin).
   - destino 'todos': la ve todo el mundo. */
function crearNotificacion({tipo, titulo, detalle, destino, username}){
  try {
    const t = String(tipo || "info").slice(0,30);
    const ti = String(titulo || "").slice(0,140);
    if (!ti) return null;
    const de = String(detalle ?? "").slice(0,500);
    const dest = destino === "usuario" ? "usuario" : destino === "todos" ? "todos" : "admin";
    const un = dest === "usuario" && username ? String(username).slice(0,60) : null;
    if (dest === "usuario" && !un) return null;
    const r = db.prepare("INSERT INTO notificaciones(creado_en,tipo,titulo,detalle,destino,username) VALUES(?,?,?,?,?,?)")
      .run(Date.now(), t, ti, de, dest, un);
    // Poda: no acumular más de 2000 avisos ni más de 200 por usuario
    try {
      db.exec("DELETE FROM notificaciones WHERE id NOT IN (SELECT id FROM notificaciones ORDER BY id DESC LIMIT 2000)");
      if (un) db.exec("DELETE FROM notificaciones WHERE destino='usuario' AND username=" + JSON.stringify(un) + " AND id NOT IN (SELECT id FROM notificaciones WHERE destino='usuario' AND username=" + JSON.stringify(un) + " ORDER BY id DESC LIMIT 200)");
    } catch {}
    return Number(r.lastInsertRowid);
  } catch { return null; }
}
/* Usuarios vinculados a una ficha de inventario (para avisar al interesado) */
function usuariosDeMiembro(miembroId){
  try {
    if (!miembroId) return [];
    return db.prepare("SELECT username FROM users WHERE miembro_id=?").all(miembroId).map(r => r.username);
  } catch { return []; }
}
/* Todos los usuarios activos menos el que hace la acción (para difundir stock/eventos) */
function otrosUsuarios(excepto){
  try {
    return db.prepare("SELECT username, rol FROM users WHERE estado='activo'").all()
      .filter(u => u.username !== excepto).map(u => u.username);
  } catch { return []; }
}
function notificarUsuarios(usernames, base){
  const lista = [...new Set((usernames || []).filter(Boolean))].slice(0, 200);
  for (const un of lista) crearNotificacion({...base, destino: "usuario", username: un});
}
const pub = u => ({id:u.id, username:u.username, nombre:u.nombre||"", email:u.email||"", foto:u.foto||"", estado:u.estado||"activo", miembro_id:u.miembro_id||null, rol:u.rol,
  permisos:{inventario:!!u.perm_inventario, stock:!!u.perm_stock, eventos:!!u.perm_eventos, usuarios:!!u.perm_usuarios},
  permisos_dinamicos: u.permisos_dinamicos || []});

/* Login */
app.get("/api/health", (req,res) => res.json({ok:true, app:"inventario-banda", port:PORT, version:PKG_VERSION}));
app.post("/api/login", (req,res) => {
  const {username, password} = req.body || {};
  const u = db.prepare("SELECT * FROM users WHERE lower(username)=lower(?)").get((username||"").trim());
  if (!u || !bcrypt.compareSync(password||"", u.password_hash)) {
    registrar("sesion.login_fallo", (username||"").trim() || "?", "Intento de inicio de sesión fallido");
    return res.status(401).json({error:"Usuario o contraseña incorrectos"});
  }
  if (u.estado !== "activo") {
    registrar("sesion.login_fallo", u.username, "Cuenta no activa");
    return res.status(401).json({error:"Cuenta desactivada o pendiente de aprobación"});
  }
  const token = crypto.randomBytes(32).toString("hex");
  db.prepare("INSERT INTO sessions(token,username,created_at) VALUES(?,?,?)").run(token, u.username, Date.now());
  registrar("sesion.login", u.username, "Inicio de sesión");
  res.json({token, user: pub(u)});
});
app.get("/api/me", auth, (req,res) => res.json({user: pub(req.user)}));
app.post("/api/logout", auth, (req,res) => {
  const h = req.headers.authorization.slice(7);
  db.prepare("DELETE FROM sessions WHERE token=?").run(h);
  registrar("sesion.logout", req.user.username, "Cierre de sesión");
  res.json({ok:true});
});

/* Usuarios */
app.get("/api/users", auth, requirePermiso("usuarios.ver"), (req,res) => {
  const rows = db.prepare("SELECT id,username,nombre,email,foto,estado,miembro_id,rol,perm_inventario,perm_stock,perm_eventos,perm_usuarios FROM users ORDER BY username").all();
  res.json(rows.map(pub));
});
app.post("/api/users", auth, soloAdmin, (req,res) => {
  const {username, password, rol="lector", nombre="", email=""} = req.body || {};
  if (!username?.trim() || !password) return res.status(400).json({error:"Usuario y contraseña obligatorios"});
  if (!nombre?.trim()) return res.status(400).json({error:"El nombre y apellidos son obligatorios"});
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.status(400).json({error:"Email no válido"});
  // Validar que el rol existe
  const rolExiste = db.prepare("SELECT 1 FROM roles WHERE nombre=?").get(rol);
  if (!rolExiste) return res.status(400).json({error:"Rol no válido"});
  try {
    // Vincular con ficha existente del mismo nombre o crearla automáticamente (vacía)
    const ex = db.prepare("SELECT id FROM miembros WHERE lower(nombre)=lower(?)").get(nombre.trim());
    const mid = ex ? ex.id : Number(db.prepare("INSERT INTO miembros(nombre,traje_estado,convocado,camisa,chaqueta,pantalon,zapatos,gorro,pluma,cinturon,gala,bandolera,coletero,incidencias,cambios) VALUES(?,'Pendiente',0,'','','','','','','','','','','','')").run(nombre.trim()).lastInsertRowid);
    const r = db.prepare("INSERT INTO users(username,password_hash,nombre,email,miembro_id,rol,perm_inventario,perm_stock,perm_eventos,perm_usuarios) VALUES(?,?,?,?,?,?,?,?,?,?)")
      .run(username.trim(), bcrypt.hashSync(password,10), nombre.trim(), email.toLowerCase(), mid, rol, 0,0,0,0);
    registrar("usuario.crear", req.user.username, `Usuario "${username.trim()}" con rol ${rol}`);
    res.json({id:Number(r.lastInsertRowid), miembro_id:mid});
  } catch { res.status(400).json({error:"Ese usuario o email ya existe"}); }
});
app.patch("/api/users/:id", auth, soloAdmin, (req,res) => {
  const t = db.prepare("SELECT * FROM users WHERE id=?").get(req.params.id);
  if (!t) return res.status(404).json({error:"No existe"});
  if (t.username === req.user.username) return res.status(400).json({error:"No puedes editarte a ti mismo aquí"});
  const {rol, permisos, email, estado, nombre} = req.body || {};
  if (nombre !== undefined) {
    if (!String(nombre||"").trim()) return res.status(400).json({error:"El nombre no puede estar vacío"});
    db.prepare("UPDATE users SET nombre=? WHERE id=?").run(String(nombre).trim(), t.id);
  }
  if (rol) {
    const rolExiste = db.prepare("SELECT 1 FROM roles WHERE nombre=?").get(rol);
    if (!rolExiste) return res.status(400).json({error:"Rol no válido"});
    db.prepare("UPDATE users SET rol=? WHERE id=?").run(rol, t.id);
  }
  if (email !== undefined) {
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.status(400).json({error:"Email no válido"});
    db.prepare("UPDATE users SET email=? WHERE id=?").run(email.toLowerCase(), t.id);
  }
  if (estado !== undefined) db.prepare("UPDATE users SET estado=? WHERE id=?").run(estado, t.id);
  const rolFinal = rol || t.rol;
  if (permisos && rolFinal === "admin") db.prepare("UPDATE users SET perm_inventario=?,perm_stock=?,perm_eventos=?,perm_usuarios=? WHERE id=?")
    .run(+!!permisos.inventario, +!!permisos.stock, +!!permisos.eventos, +!!permisos.usuarios, t.id);
  else if (rolFinal !== "admin") db.prepare("UPDATE users SET perm_inventario=0,perm_stock=0,perm_eventos=0,perm_usuarios=0 WHERE id=?").run(t.id);
  const uc = [];
  if (nombre !== undefined && String(nombre).trim() !== (t.nombre||"")) uc.push(`nombre "${t.nombre||"—"}" → "${String(nombre).trim()}"`);
  if (rol && rol !== t.rol) uc.push(`rol ${t.rol} → ${rol}`);
  if (email !== undefined && (email||"").toLowerCase() !== (t.email||"")) uc.push(`email ${t.email||"—"} → ${email||"—"}`);
  if (estado !== undefined && estado !== t.estado) uc.push(`estado ${t.estado} → ${estado}`);
  registrar("usuario.editar", req.user.username, `Usuario "${t.username}"${uc.length ? ": " + uc.join(", ") : ""}`);
  res.json({ok:true});
});
app.post("/api/users/:id/password", auth, soloAdmin, (req,res) => {
  const {password} = req.body || {};
  if (!password) return res.status(400).json({error:"Falta contraseña"});
  db.prepare("UPDATE users SET password_hash=? WHERE id=?").run(bcrypt.hashSync(password,10), req.params.id);
  const tu = db.prepare("SELECT username FROM users WHERE id=?").get(req.params.id);
  registrar("usuario.password", req.user.username, `Contraseña cambiada a "${tu?.username || ("#" + req.params.id)}"`);
  res.json({ok:true});
});
/* Enviar email de recuperación al usuario (el admin provoca el reseteo) */
app.post("/api/users/:id/send-reset", auth, soloAdmin, async (req,res) => {
  const t = db.prepare("SELECT * FROM users WHERE id=?").get(req.params.id);
  if (!t) return res.status(404).json({error:"No existe"});
  if (!t.email) return res.status(400).json({error:"Ese usuario no tiene email configurado"});
  const token = crypto.randomBytes(32).toString("hex");
  const expira = Date.now() + 3600000; // 1 hora
  db.prepare("INSERT INTO password_resets(user_id,token,expira_en,creado_en) VALUES(?,?,?,?)").run(t.id, token, expira, Date.now());
  const cfg = getConfig();
  const enlace = `${cfg.base_url || "http://localhost:3000"}/#reset/${token}`;
  const r = await sendEmail({ to: t.email, subject: "Restablecer contraseña - " + cfg.brand_name, html: `
    <p>Hola ${t.nombre || t.username},</p>
    <p>El administrador te ha enviado este enlace para que crees una nueva contraseña de acceso:</p>
    <p><a href="${enlace}">${enlace}</a></p>
    <p>El enlace expira en 1 hora. Si no lo solicitaste, ignora este correo.</p>
  `, text: `Hola ${t.nombre || t.username}, crea tu nueva contraseña aquí: ${enlace} (expira en 1 hora)` });
  registrar("auth.restablecer", req.user.username, `Enlace enviado a "${t.username}" <${t.email}>${r.ok ? "" : " (email NO enviado)"}`);
  res.json({ok:r.ok, email: t.email, aviso: r.ok ? null : r.error});
});
app.delete("/api/users/:id", auth, soloAdmin, (req,res) => {
  const t = db.prepare("SELECT * FROM users WHERE id=?").get(req.params.id);
  if (!t) return res.status(404).json({error:"No existe"});
  if (t.username === req.user.username) return res.status(400).json({error:"No puedes eliminarte a ti mismo"});
  db.prepare("DELETE FROM users WHERE id=?").run(t.id);
  db.prepare("DELETE FROM sessions WHERE username=?").run(t.username);
  db.prepare("DELETE FROM asistencias WHERE username=?").run(t.username);
  registrar("usuario.eliminar", req.user.username, `Usuario "${t.username}" eliminado`);
  res.json({ok:true});
});

/* ---- Roles y Permisos (solo admin) ---- */
app.get("/api/roles", auth, soloAdmin, (req,res) => {
  const roles = db.prepare("SELECT * FROM roles ORDER BY es_sistema DESC, nombre").all();
  for (const r of roles) {
    r.permisos = db.prepare("SELECT permiso FROM role_permissions WHERE rol_id=?").all(r.id).map(p => p.permiso);
  }
  res.json(roles);
});

app.get("/api/roles/permisos-disponibles", auth, soloAdmin, (req,res) => {
  const categorias = {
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
  res.json(categorias);
});

app.post("/api/roles", auth, soloAdmin, (req,res) => {
  const {nombre, descripcion, permisos} = req.body || {};
  if (!nombre?.trim()) return res.status(400).json({error:"Nombre obligatorio"});
  const nombreNorm = nombre.trim().toLowerCase().replace(/[^a-z0-9_]/g,"_").slice(0,30);
  if (db.prepare("SELECT 1 FROM roles WHERE nombre=?").get(nombreNorm)) return res.status(400).json({error:"Ese rol ya existe"});
  const r = db.prepare("INSERT INTO roles(nombre,descripcion,es_sistema,creado_en) VALUES(?,?,0,?)")
    .run(nombreNorm, descripcion?.trim() || "", Date.now());
  const rolId = Number(r.lastInsertRowid);
  if (Array.isArray(permisos)) {
    const stmt = db.prepare("INSERT INTO role_permissions(rol_id,permiso) VALUES(?,?)");
    for (const p of permisos) stmt.run(rolId, p);
  }
  registrar("rol.crear", req.user.username, `Rol "${nombreNorm}" (${Array.isArray(permisos) ? permisos.length : 0} permisos)`);
  res.json({id: rolId, nombre: nombreNorm});
});

app.put("/api/roles/:id", auth, soloAdmin, (req,res) => {
  const rol = db.prepare("SELECT * FROM roles WHERE id=?").get(req.params.id);
  if (!rol) return res.status(404).json({error:"Rol no encontrado"});
  if (rol.es_sistema) return res.status(400).json({error:"No se pueden modificar roles del sistema"});
  const {descripcion, permisos} = req.body || {};
  if (descripcion !== undefined) db.prepare("UPDATE roles SET descripcion=? WHERE id=?").run(descripcion.trim(), rol.id);
  if (Array.isArray(permisos)) {
    db.prepare("DELETE FROM role_permissions WHERE rol_id=?").run(rol.id);
    const stmt = db.prepare("INSERT INTO role_permissions(rol_id,permiso) VALUES(?,?)");
    for (const p of permisos) stmt.run(rol.id, p);
  }
  registrar("rol.editar", req.user.username, `Rol "${rol.nombre}" actualizado`);
  res.json({ok:true});
});

app.delete("/api/roles/:id", auth, soloAdmin, (req,res) => {
  const rol = db.prepare("SELECT * FROM roles WHERE id=?").get(req.params.id);
  if (!rol) return res.status(404).json({error:"Rol no encontrado"});
  if (rol.es_sistema) return res.status(400).json({error:"No se pueden eliminar roles del sistema"});
  const enUso = db.prepare("SELECT 1 FROM users WHERE rol=?").get(rol.nombre);
  if (enUso) return res.status(400).json({error:"Hay usuarios con este rol, réasignalos primero"});
  db.prepare("DELETE FROM role_permissions WHERE rol_id=?").run(rol.id);
  db.prepare("DELETE FROM roles WHERE id=?").run(rol.id);
  registrar("rol.eliminar", req.user.username, `Rol "${rol.nombre}" eliminado`);
  res.json({ok:true});
});

/* Miembros */
app.get("/api/miembros", auth, requirePermiso("inventario.ver"), (req,res) => {
  res.json(db.prepare("SELECT * FROM miembros ORDER BY nombre").all());
});
app.post("/api/miembros", auth, requirePermiso("inventario.crear"), (req,res) => {
  const b = req.body || {};
  if (!b.nombre?.trim()) return res.status(400).json({error:"El nombre es obligatorio"});
  const claves = getCampos().map(x=>x.clave);
  const vals = {};
  for (const c of claves) vals[c] = c === "gala" && b[c] ? String(b[c]).trim().toUpperCase() : String(b[c] ?? "");
  const nuevos = Object.fromEntries(Object.entries(vals).filter(([,v])=>v));
  const err = validarStock(nuevos, -1);
  if (err) return res.status(400).json({error:err});
  const traje = trajeValido(b.traje_estado) ? String(b.traje_estado).trim() : "Pendiente";
  const conv = (b.convocado === true || b.convocado === 1 || b.convocado === "1") ? 1 : 0;
  const cols = ["nombre", ...claves, "traje_estado", "convocado", "cambios"];
  const params = [b.nombre.trim(), ...claves.map(c=>vals[c]), traje, conv, b.cambios||""];
  const r = db.prepare(`INSERT INTO miembros(${cols.join(",")}) VALUES(${cols.map(()=>"?" ).join(",")})`).run(...params);
  registrar("miembro.crear", req.user.username, `"${b.nombre.trim()}"`);
  res.json({id:Number(r.lastInsertRowid)});
});
app.put("/api/miembros/:id", auth, requirePermiso("inventario.editar"), (req,res) => {
  const b = req.body || {};
  const claves = getCampos().map(x=>x.clave);
  const vieja = db.prepare("SELECT * FROM miembros WHERE id=?").get(req.params.id);
  if (!vieja) return res.status(404).json({error:"Ficha no encontrada"});
  const vals = {};
  for (const c of claves) vals[c] = c === "gala" && b[c] !== undefined ? String(b[c] ?? "").trim().toUpperCase() : String(b[c] ?? "");
  const nuevos = {};
  for (const c of claves) if (vals[c] !== (vieja[c] ?? "")) nuevos[c] = vals[c];
  const err = validarStock(nuevos, vieja.id);
  if (err) return res.status(400).json({error:err});
  let trajeNuevo = vieja.traje_estado || "Pendiente";
  if (b.traje_estado !== undefined) {
    if (!trajeValido(b.traje_estado)) return res.status(400).json({error:"Estado de traje no válido"});
    trajeNuevo = String(b.traje_estado).trim();
  }
  let convNuevo = vieja.convocado ? 1 : 0;
  if (b.convocado !== undefined) convNuevo = (b.convocado === true || b.convocado === 1 || b.convocado === "1") ? 1 : 0;
  const noms = Object.fromEntries(getCampos().map(c => [c.clave, c.etiqueta]));
  const cm = [];
  if ((b.nombre ?? vieja.nombre) !== vieja.nombre) cm.push(`nombre "${vieja.nombre}" → "${b.nombre}"`);
  for (const k of Object.keys(nuevos)) cm.push(`${noms[k] || k}: "${vieja[k] ?? "—"}" → "${nuevos[k] || "—"}"`);
  if (trajeNuevo !== (vieja.traje_estado || "Pendiente")) cm.push(`traje ${vieja.traje_estado || "Pendiente"} → ${trajeNuevo}`);
  if (convNuevo !== (vieja.convocado ? 1 : 0)) cm.push(`convocado ${vieja.convocado ? "sí" : "no"} → ${convNuevo ? "sí" : "no"}`);
  if ((b.cambios ?? vieja.cambios ?? "") !== (vieja.cambios ?? "")) cm.push("cambios actualizados");
  const sets = ["nombre=?", ...claves.map(c=>`"${c}"=?`), "traje_estado=?", "convocado=?", "cambios=?"];
  db.prepare(`UPDATE miembros SET ${sets.join(",")} WHERE id=?`)
    .run(b.nombre ?? vieja.nombre, ...claves.map(c=>vals[c]), trajeNuevo, convNuevo, b.cambios ?? vieja.cambios ?? "", req.params.id);
  registrar("miembro.editar", req.user.username, `"${vieja.nombre}"${cm.length ? ": " + cm.join(", ") : " (sin cambios)"}`);
  if (cm.length) notificarUsuarios(usuariosDeMiembro(req.params.id).filter(u => u !== req.user.username),
    {tipo:"miembro", titulo:`👤 Tu ficha se actualizó`, detalle:cm.slice(0,3).join(" · ").slice(0,200)});
  res.json({ok:true});
});
app.delete("/api/miembros/:id", auth, requirePermiso("inventario.eliminar"), (req,res) => {
  const m = db.prepare("SELECT nombre FROM miembros WHERE id=?").get(req.params.id);
  db.prepare("DELETE FROM miembros WHERE id=?").run(req.params.id);
  registrar("miembro.eliminar", req.user.username, `"${m?.nombre || ("#" + req.params.id)}" eliminado`);
  res.json({ok:true});
});

/* Stock */
app.get("/api/stock", auth, requirePermiso("stock.ver"), (req,res) => {
  res.json(db.prepare("SELECT categoria,talla,cantidad FROM stock").all());
});
app.put("/api/stock", auth, requirePermiso("stock.editar"), (req,res) => {
  const {categoria, talla, cantidad} = req.body || {};
  if (!categoria || !talla) return res.status(400).json({error:"Faltan datos"});
  const defs = Object.fromEntries(getCampos().map(c=>[c.clave,c]));
  const okCat = (categoria === "accesorios" && defs[talla]?.stock === "unidades") ||
    (defs[categoria]?.stock === "tallas");
  if (!okCat) return res.status(400).json({error:"Categoría no válida"});
  if (String(talla).length > 30 || String(categoria).length > 30) return res.status(400).json({error:"Valor demasiado largo"});
  const ant = db.prepare("SELECT cantidad FROM stock WHERE categoria=? AND talla=?").get(categoria, talla)?.cantidad ?? 0;
  const nueva = Math.max(0, +cantidad||0);
  db.prepare("INSERT INTO stock(categoria,talla,cantidad) VALUES(?,?,?) ON CONFLICT(categoria,talla) DO UPDATE SET cantidad=excluded.cantidad")
    .run(categoria, talla, nueva);
  registrar("stock.editar", req.user.username, `${categoria}/${talla}: ${ant} → ${nueva}`);
  notificarUsuarios(otrosUsuarios(req.user.username),
    {tipo:"stock", titulo:`📦 Stock actualizado: ${categoria}/${talla}`, detalle:`${ant} → ${nueva} (por ${req.user.username})`});
  res.json({ok:true});
});

/* Material e instrumentos (funciona como Stock: grupos con artículos, stock y asignados) */
function materialGrupos(){
  return db.prepare("SELECT * FROM material_grupos ORDER BY orden").all().map(g => ({
    ...g,
    items: db.prepare("SELECT * FROM material_items WHERE grupo_id=? AND activo=1 ORDER BY orden").all(g.id),
  }));
}
app.get("/api/material", auth, requirePermiso("stock.ver"), (req,res) => {
  res.json(materialGrupos());
});
/* Catálogo (admin): grupos */
app.post("/api/material/grupos", auth, soloAdmin, (req,res) => {
  const {nombre} = req.body || {};
  if (!nombre?.trim()) return res.status(400).json({error:"Nombre obligatorio"});
  if (db.prepare("SELECT 1 FROM material_grupos WHERE nombre=?").get(nombre.trim())) return res.status(400).json({error:"Ese grupo ya existe"});
  const max = db.prepare("SELECT COALESCE(MAX(orden),0) m FROM material_grupos").get().m;
  const r = db.prepare("INSERT INTO material_grupos(nombre,orden) VALUES(?,?)").run(nombre.trim().slice(0,40), max+1);
  registrar("material.grupo.crear", req.user.username, `Grupo "${nombre.trim()}"`);
  res.json({id:Number(r.lastInsertRowid)});
});
app.put("/api/material/grupos/:id", auth, soloAdmin, (req,res) => {
  const g = db.prepare("SELECT * FROM material_grupos WHERE id=?").get(req.params.id);
  if (!g) return res.status(404).json({error:"Grupo no encontrado"});
  const {nombre} = req.body || {};
  if (!nombre?.trim()) return res.status(400).json({error:"Nombre obligatorio"});
  if (db.prepare("SELECT 1 FROM material_grupos WHERE nombre=? AND id<>?").get(nombre.trim(), g.id)) return res.status(400).json({error:"Ese grupo ya existe"});
  db.prepare("UPDATE material_grupos SET nombre=? WHERE id=?").run(nombre.trim().slice(0,40), g.id);
  registrar("material.grupo.editar", req.user.username, `Grupo "${g.nombre}" → "${nombre.trim()}"`);
  res.json({ok:true});
});
app.delete("/api/material/grupos/:id", auth, soloAdmin, (req,res) => {
  const g = db.prepare("SELECT * FROM material_grupos WHERE id=?").get(req.params.id);
  if (!g) return res.status(404).json({error:"Grupo no encontrado"});
  const n = db.prepare("SELECT COUNT(*) c FROM material_items WHERE grupo_id=? AND activo=1").get(g.id).c;
  if (n > 0) return res.status(400).json({error:"El grupo tiene material: muévelo o bórralo antes"});
  db.prepare("DELETE FROM material_grupos WHERE id=?").run(g.id);
  registrar("material.grupo.eliminar", req.user.username, `Grupo "${g.nombre}" eliminado`);
  res.json({ok:true});
});
/* Catálogo (admin): artículos */
app.post("/api/material/items", auth, soloAdmin, (req,res) => {
  const {grupo_id, nombre, cantidad} = req.body || {};
  const g = db.prepare("SELECT * FROM material_grupos WHERE id=?").get(grupo_id);
  if (!g) return res.status(400).json({error:"Grupo no válido"});
  if (!nombre?.trim()) return res.status(400).json({error:"Nombre obligatorio"});
  const max = db.prepare("SELECT COALESCE(MAX(orden),0) m FROM material_items WHERE grupo_id=?").get(g.id).m;
  const r = db.prepare("INSERT INTO material_items(grupo_id,nombre,cantidad,orden) VALUES(?,?,?,?)")
    .run(g.id, nombre.trim().slice(0,60), Math.max(0, +cantidad||0), max+1);
  registrar("material.crear", req.user.username, `"${nombre.trim()}" en "${g.nombre}" (stock ${Math.max(0, +cantidad||0)})`);
  res.json({id:Number(r.lastInsertRowid)});
});
app.put("/api/material/items/:id", auth, soloAdmin, (req,res) => {
  const it = db.prepare("SELECT * FROM material_items WHERE id=?").get(req.params.id);
  if (!it) return res.status(404).json({error:"Artículo no encontrado"});
  const {nombre, grupo_id, cantidad} = req.body || {};
  const sets = [], params = [], cambios = [];
  if (nombre !== undefined) {
    if (!String(nombre).trim()) return res.status(400).json({error:"Nombre obligatorio"});
    sets.push("nombre=?"); params.push(String(nombre).trim().slice(0,60));
    if (String(nombre).trim() !== it.nombre) cambios.push(`nombre "${it.nombre}" → "${String(nombre).trim()}"`);
  }
  if (grupo_id !== undefined) {
    const g = db.prepare("SELECT * FROM material_grupos WHERE id=?").get(grupo_id);
    if (!g) return res.status(400).json({error:"Grupo no válido"});
    const max = db.prepare("SELECT COALESCE(MAX(orden),0) m FROM material_items WHERE grupo_id=?").get(g.id).m;
    sets.push("grupo_id=?", "orden=?"); params.push(g.id, max+1);
    if (g.id !== it.grupo_id) cambios.push(`grupo → "${g.nombre}"`);
  }
  if (cantidad !== undefined) {
    sets.push("cantidad=?"); params.push(Math.max(0, +cantidad||0));
    if (+cantidad !== it.cantidad) cambios.push(`stock ${it.cantidad} → ${Math.max(0, +cantidad||0)}`);
  }
  if (!sets.length) return res.status(400).json({error:"Nada que cambiar"});
  db.prepare(`UPDATE material_items SET ${sets.join(",")} WHERE id=?`).run(...params, it.id);
  registrar("material.editar", req.user.username, `"${it.nombre}"${cambios.length ? ": " + cambios.join(", ") : ""}`);
  res.json({ok:true});
});
app.delete("/api/material/items/:id", auth, soloAdmin, (req,res) => {
  const it = db.prepare("SELECT * FROM material_items WHERE id=?").get(req.params.id);
  if (!it) return res.status(404).json({error:"Artículo no encontrado"});
  db.prepare("DELETE FROM material_asignaciones WHERE item_id=?").run(it.id);
  db.prepare("DELETE FROM material_items WHERE id=?").run(it.id);
  registrar("material.eliminar", req.user.username, `"${it.nombre}" eliminado`);
  res.json({ok:true});
});
/* Operativa (control de cantidades): cambiar stock */
app.put("/api/material/items/:id/stock", auth, requirePermiso("stock.editar"), (req,res) => {
  const it = db.prepare("SELECT * FROM material_items WHERE id=?").get(req.params.id);
  if (!it) return res.status(404).json({error:"Artículo no encontrado"});
  const {cantidad} = req.body || {};
  const nueva = Math.max(0, +cantidad||0);
  db.prepare("UPDATE material_items SET cantidad=? WHERE id=?").run(nueva, it.id);
  registrar("stock.editar", req.user.username, `Material "${it.nombre}": ${it.cantidad} → ${nueva}`);
  notificarUsuarios(otrosUsuarios(req.user.username),
    {tipo:"stock", titulo:`🎺 Material actualizado: ${it.nombre}`, detalle:`${it.cantidad} → ${nueva} (por ${req.user.username})`});
  res.json({ok:true});
});

/* Eventos */
app.get("/api/eventos", auth, requirePermiso("eventos.ver"), (req,res) => {
  const evs = db.prepare("SELECT * FROM eventos ORDER BY fecha").all();
  const as = db.prepare("SELECT evento_id,username,estado FROM asistencias").all();
  const map = {};
  for (const a of as) (map[a.evento_id] = map[a.evento_id] || {})[a.username] = a.estado;
  res.json(evs.map(e => ({...e, asistencias: map[e.id] || {}})));
});
app.post("/api/eventos", auth, requirePermiso("eventos.crear"), (req,res) => {
  const b = req.body || {};
  if (!b.titulo?.trim()) return res.status(400).json({error:"Falta título"});
  const fb = b.fecha || new Date().toISOString().slice(0,10);
  const r = db.prepare("INSERT INTO eventos(fecha,titulo,lugar,vestuario,descripcion) VALUES(?,?,?,?,?)")
    .run(fb, b.titulo.trim(), b.lugar||"", b.vestuario||"", b.descripcion||"");
  registrar("evento.crear", req.user.username, `"${b.titulo.trim()}" (${fb})`);
  notificarUsuarios(otrosUsuarios(req.user.username),
    {tipo:"evento", titulo:`📅 Nuevo evento: ${b.titulo.trim()}`, detalle:`${fb}${b.lugar ? " · " + b.lugar : ""}`});
  res.json({id:Number(r.lastInsertRowid)});
});
app.put("/api/eventos/:id", auth, requirePermiso("eventos.editar"), (req,res) => {
  const b = req.body || {};
  db.prepare("UPDATE eventos SET fecha=?,titulo=?,lugar=?,vestuario=?,descripcion=? WHERE id=?")
    .run(b.fecha||"", b.titulo||"", b.lugar||"", b.vestuario||"", b.descripcion||"", req.params.id);
  registrar("evento.editar", req.user.username, `"${b.titulo || ("#" + req.params.id)}"`);
  notificarUsuarios(otrosUsuarios(req.user.username),
    {tipo:"evento", titulo:`📅 Evento actualizado: ${b.titulo || "evento"}`, detalle:`${b.fecha || ""}${b.lugar ? " · " + b.lugar : ""}`});
  res.json({ok:true});
});
app.delete("/api/eventos/:id", auth, requirePermiso("eventos.eliminar"), (req,res) => {
  const ev = db.prepare("SELECT * FROM eventos WHERE id=?").get(req.params.id);
  if (ev?.imagen) { try { fs.unlinkSync(path.join(PUBDIR, ev.imagen)); } catch {} }
  db.prepare("DELETE FROM eventos WHERE id=?").run(req.params.id);
  db.prepare("DELETE FROM asistencias WHERE evento_id=?").run(req.params.id);
  registrar("evento.eliminar", req.user.username, `"${ev?.titulo || ("#" + req.params.id)}" eliminado`);
  notificarUsuarios(otrosUsuarios(req.user.username),
    {tipo:"evento", titulo:`🗑️ Evento cancelado: ${ev?.titulo || ""}`, detalle:`${ev?.fecha || ""}`});
  res.json({ok:true});
});
/* Foto de fondo de la casilla del calendario */
app.post("/api/eventos/:id/foto", auth, requirePermiso("eventos.editar"), (req,res) => {
  const ev = db.prepare("SELECT * FROM eventos WHERE id=?").get(req.params.id);
  if (!ev) return res.status(404).json({error:"Evento no encontrado"});
  const {data} = req.body || {};
  const m = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/=]+)$/.exec(data || "");
  if (!m) return res.status(400).json({error:"Imagen no válida (PNG/JPG/WEBP)"});
  const buf = Buffer.from(m[2], "base64");
  if (buf.length > 2*1024*1024) return res.status(400).json({error:"Imagen demasiado grande (máx 2 MB)"});
  const dir = path.join(PUBDIR, "eventos");
  fs.mkdirSync(dir, {recursive:true});
  const ext = m[1] === "jpeg" ? "jpg" : m[1];
  const rel = `eventos/${ev.id}.${ext}`;
  fs.writeFileSync(path.join(PUBDIR, rel), buf);
  if (ev.imagen && ev.imagen !== rel) { try { fs.unlinkSync(path.join(PUBDIR, ev.imagen)); } catch {} }
  db.prepare("UPDATE eventos SET imagen=? WHERE id=?").run(rel, ev.id);
  registrar("evento.foto", req.user.username, `Foto subida en "${ev.titulo}"`);
  res.json({ok:true, imagen:rel});
});
app.delete("/api/eventos/:id/foto", auth, requirePermiso("eventos.editar"), (req,res) => {
  const ev = db.prepare("SELECT * FROM eventos WHERE id=?").get(req.params.id);
  if (!ev) return res.status(404).json({error:"Evento no encontrado"});
  if (ev.imagen) { try { fs.unlinkSync(path.join(PUBDIR, ev.imagen)); } catch {} }
  db.prepare("UPDATE eventos SET imagen=NULL WHERE id=?").run(req.params.id);
  registrar("evento.foto", req.user.username, `Foto quitada de "${ev.titulo}"`);
  res.json({ok:true});
});
app.post("/api/eventos/:id/asistencia", auth, (req,res) => {
  const {estado} = req.body || {};
  if (!["si","no","pendiente"].includes(estado)) return res.status(400).json({error:"Estado inválido"});
  db.prepare("INSERT INTO asistencias(evento_id,username,estado) VALUES(?,?,?) ON CONFLICT(evento_id,username) DO UPDATE SET estado=excluded.estado")
    .run(req.params.id, req.user.username, estado);
  const ev = db.prepare("SELECT titulo FROM eventos WHERE id=?").get(req.params.id);
  registrar("evento.asistencia", req.user.username, `"${ev?.titulo || ("#" + req.params.id)}": ${estado}`);
  crearNotificacion({tipo:"asistencia", titulo:`${estado === "si" ? "✅" : estado === "no" ? "❌" : "❓"} ${req.user.username} responde "${estado}"`, detalle:`Evento "${ev?.titulo || req.params.id}"`, destino:"admin"});
  res.json({ok:true});
});

/* Propuestas de cambio de talla: el usuario propone, el admin aprueba/rechaza */
app.get("/api/propuestas", auth, requirePermiso("propuestas.ver"), (req,res) => {
  const base = "SELECT p.*, m.nombre AS miembro_nombre FROM propuestas p LEFT JOIN miembros m ON m.id=p.miembro_id";
  const rows = req.user.rol==="admin"
    ? db.prepare(base+" ORDER BY p.creado_en DESC").all()
    : db.prepare(base+" WHERE p.solicitado_por=? ORDER BY p.creado_en DESC").all(req.user.username);
  res.json(rows);
});
app.post("/api/propuestas", auth, requirePermiso("propuestas.crear"), (req,res) => {
  const me = db.prepare("SELECT miembro_id FROM users WHERE username=?").get(req.user.username);
  if (!me?.miembro_id) return res.status(400).json({error:"Tu usuario no está vinculado a ninguna ficha del inventario"});
  const defs = Object.fromEntries(getCampos().map(c=>[c.clave,c]));
  const {campo} = req.body || {};
  let {valor} = req.body || {};
  const def = defs[campo];
  if (!def || def.tipo !== "select") return res.status(400).json({error:"Campo inválido"});
  valor = String(valor ?? "").trim();
  if (def.opciones.length && def.opciones.every(o=>o === o.toUpperCase())) valor = valor.toUpperCase();
  if (!def.opciones.includes(valor)) return res.status(400).json({error:`Valor no válido para ${def.etiqueta}`});
  const m = db.prepare("SELECT * FROM miembros WHERE id=?").get(me.miembro_id);
  if (!m) return res.status(404).json({error:"Ficha no encontrada"});
  if ((m[campo]||"") === valor) return res.status(400).json({error:"Ya tienes esa talla asignada"});
  const sinStock = validarStock({[campo]: valor}, m.id);
  if (sinStock) return res.status(400).json({error:sinStock});
  db.prepare("DELETE FROM propuestas WHERE miembro_id=? AND campo=? AND estado='pendiente'").run(m.id, campo);
  const r = db.prepare("INSERT INTO propuestas(miembro_id,campo,valor_actual,valor_nuevo,solicitado_por,estado,creado_en) VALUES(?,?,?,?,?,'pendiente',?)")
    .run(m.id, campo, m[campo]||"", valor, req.user.username, Date.now());
  registrar("propuesta.crear", req.user.username, `${def.etiqueta} en "${m.nombre}": "${m[campo] || "—"}" → "${valor}"`);
  crearNotificacion({tipo:"propuesta", titulo:`📝 Nueva propuesta de ${m.nombre}`, detalle:`${def.etiqueta}: "${m[campo] || "—"}" → "${valor}" (de ${req.user.username})`, destino:"admin"});
  res.json({id:Number(r.lastInsertRowid)});
});
app.post("/api/propuestas/:id/aprobar", auth, requirePermiso("propuestas.gestionar"), (req,res) => {
  const p = db.prepare("SELECT * FROM propuestas WHERE id=?").get(req.params.id);
  if (!p) return res.status(404).json({error:"Propuesta no encontrada"});
  if (p.estado !== "pendiente") return res.status(400).json({error:"Ya fue resuelta"});
  if (!claveValida(p.campo) || !getCampos().some(c=>c.clave===p.campo && c.tipo==="select")) return res.status(400).json({error:"Campo inválido"});
  const sinStock = validarStock({[p.campo]: p.valor_nuevo}, p.miembro_id);
  if (sinStock) return res.status(400).json({error:sinStock});
  db.prepare(`UPDATE miembros SET "${p.campo}"=? WHERE id=?`).run(p.valor_nuevo, p.miembro_id);
  db.prepare("UPDATE propuestas SET estado='aprobado', resuelto_en=? WHERE id=?").run(Date.now(), p.id);
  const mnA = db.prepare("SELECT nombre FROM miembros WHERE id=?").get(p.miembro_id);
  registrar("propuesta.aprobar", req.user.username, `"${mnA?.nombre || ("#" + p.miembro_id)}" ${p.campo} → "${p.valor_nuevo}"`);
  crearNotificacion({tipo:"propuesta", titulo:`✅ Tu propuesta fue aprobada`, detalle:`${p.campo} → "${p.valor_nuevo}" en "${mnA?.nombre || ""}"`, destino:"usuario", username:p.solicitado_por});
  res.json({ok:true});
});
app.post("/api/propuestas/:id/rechazar", auth, requirePermiso("propuestas.gestionar"), (req,res) => {
  const p = db.prepare("SELECT * FROM propuestas WHERE id=?").get(req.params.id);
  if (!p) return res.status(404).json({error:"Propuesta no encontrada"});
  if (p.estado !== "pendiente") return res.status(400).json({error:"Ya fue resuelta"});
  db.prepare("UPDATE propuestas SET estado='rechazado', resuelto_en=? WHERE id=?").run(Date.now(), p.id);
  const mnR = db.prepare("SELECT nombre FROM miembros WHERE id=?").get(p.miembro_id);
  registrar("propuesta.rechazar", req.user.username, `"${mnR?.nombre || ("#" + p.miembro_id)}" ${p.campo} → "${p.valor_nuevo}"`);
  crearNotificacion({tipo:"propuesta", titulo:`❌ Tu propuesta fue rechazada`, detalle:`${p.campo} → "${p.valor_nuevo}" en "${mnR?.nombre || ""}"`, destino:"usuario", username:p.solicitado_por});
  res.json({ok:true});
});

/* Prendas asignadas a un miembro (para el detalle de la entrega) */
function itemsAsignadosMiembro(m){
  const out = [];
  for (const c of getCampos()){
    const v = String(m[c.clave] ?? "").trim();
    if (!v || NO_FISICOS.includes(v)) continue;
    if (c.stock === "unidades" && (c.no_consume||[]).includes(v)) continue;
    out.push(`${c.etiqueta}: ${v}`);
  }
  return out;
}

/* ---------- Entregas con firma presencial ---------- */
app.get("/api/entregas", auth, requirePermiso("inventario.ver"), (req,res) => {
  try { db.exec(`UPDATE entregas SET estado='expirado' WHERE estado IN ('enviado','pendiente') AND expira_en IS NOT NULL AND expira_en < ${Date.now()}`); } catch {}
  res.json(db.prepare("SELECT e.*, m.nombre AS miembro_nombre FROM entregas e LEFT JOIN miembros m ON m.id=e.miembro_id ORDER BY e.fecha DESC").all());
});

/* Completa una firma (presencial o por enlace): guarda firma, PDF y envía confirmación */
async function finalizarFirma(e, buf, trajeNuevo, remoto, fechaStr){
  const dir = path.join(DATA_DIR, "firmas");
  fs.mkdirSync(dir, {recursive:true});
  fs.writeFileSync(path.join(dir, `entrega_${e.id}.png`), buf);
  db.prepare("UPDATE entregas SET firma=? WHERE id=?").run(`firmas/entrega_${e.id}.png`, e.id);
  const m = db.prepare("SELECT * FROM miembros WHERE id=?").get(e.miembro_id);
  if (!m) throw new Error("Miembro no encontrado");
  if (e.email && e.email !== (m.email || "")) db.prepare("UPDATE miembros SET email=? WHERE id=?").run(e.email, m.id);
  if (trajeNuevo) db.prepare("UPDATE miembros SET traje_estado=? WHERE id=?").run(trajeNuevo, m.id);
  const items = itemsAsignadosMiembro(m);
  db.prepare("UPDATE entregas SET detalle=? WHERE id=?").run(JSON.stringify(items), e.id);
  const cfg = getConfig();
  const esDev = (e.tipo || "entrega") === "devolucion";
  const modoTxt = remoto ? "a través del enlace enviado a tu correo" : "presencialmente";
  const pdfBuf = await generarJustificantePDF({brand: cfg.brand_name || "Inventario Banda", mov: e.tipo || "entrega",
    nombre: m.nombre, email: e.email, fechaStr, items, firmaBuf: buf, id: e.id,
    traje: trajeNuevo || m.traje_estado || "Pendiente", remoto});
  fs.writeFileSync(path.join(dir, `justificante_${e.id}.pdf`), pdfBuf);
  const lista = items.length ? items.map(i => `<li>${i}</li>`).join("") : "<li>Sin prendas asignadas</li>";
  const brand = cfg.brand_name || "Inventario Banda";
  const env = await sendEmail({
    to: e.email,
    subject: `Confirmación de ${esDev ? "devolución" : "entrega"} de inventario - ${brand}`,
    html: `<p>Hola ${m.nombre},</p><p>Confirmamos que has ${esDev ? "devuelto" : "recibido"} ${modoTxt} tu inventario de ${brand} el ${fechaStr}:</p><ul>${lista}</ul><p>Firmado por ti ${modoTxt === "presencialmente" ? "en el momento de la entrega" : "mediante el enlace"}. Se adjunta el justificante en PDF.</p><p style="color:#666;font-size:12px">Este es un correo automático de ${brand}. Si no esperabas este mensaje, puedes ignorarlo. Para darte de baja responde a este correo indicando tu nombre.</p>`,
    text: `Hola ${m.nombre}, confirmamos que has ${esDev ? "devuelto" : "recibido"} tu inventario de ${brand} el ${fechaStr} ${modoTxt}: ${items.join(", ") || "sin prendas"}. Firmado por ti. Se adjunta el justificante en PDF. Si no esperabas este mensaje, ignóralo.`,
    attachments: [{filename: `justificante_${e.id}.pdf`, content: pdfBuf}],
  });
  db.prepare("UPDATE entregas SET email_enviado=? WHERE id=?").run(env.ok ? 1 : 0, e.id);
  return env;
}

/* Email con el enlace de firma (se usa al solicitar y al reenviar) */
async function emailSolicitudFirma(e, miembroNombre, items){
  const cfg = getConfig();
  const brand = cfg.brand_name || "Inventario Banda";
  const esDev = (e.tipo || "entrega") === "devolucion";
  const enlace = `${cfg.base_url || "http://localhost:3000"}/#/firmar/${e.token}`;
  const limite = new Date(e.expira_en).toLocaleDateString("es-ES", {day:"2-digit",month:"2-digit",year:"numeric"});
  const escH = s => String(s ?? "").replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;");
  const lista = items.length ? items.map(i => `<li>${escH(i)}</li>`).join("") : "<li>Sin prendas asignadas</li>";
  const accion = esDev ? "devolución" : "entrega";
  return sendEmail({
    to: e.email,
    subject: `${brand}: firma tu justificante de ${accion} (hasta el ${limite})`,
    html: `<p>Hola ${escH(miembroNombre)},</p>`
      + `<p>Te escribe ${escH(brand)} para que firmes la ${accion} de tu inventario:</p><ul>${lista}</ul>`
      + `<p style="margin:22px 0"><a href="${enlace}" style="display:inline-block;background:#1a73e8;color:#ffffff;text-decoration:none;padding:12px 22px;border-radius:8px;font-weight:bold">Firmar justificante</a></p>`
      + `<p>El enlace estará disponible hasta el ${limite}.</p>`
      + `<p style="color:#666;font-size:12px">Si el botón no funciona, copia esta dirección en tu navegador:<br>${enlace}</p>`
      + `<p style="color:#666;font-size:12px">Este es un correo automático de ${escH(brand)}. Si no esperabas este mensaje, puedes ignorarlo. Para darte de baja responde a este correo indicando tu nombre.</p>`,
    text: `Hola ${miembroNombre}, te escribe ${brand} para que firmes la ${accion} de tu inventario (${items.join(", ") || "sin prendas"}).\n\nFírmalo aquí: ${enlace}\nDisponible hasta el ${limite}.\n\nSi no esperabas este mensaje, ignóralo.`,
  });
}
app.post("/api/entregas", auth, requirePermiso("inventario.editar"), async (req,res) => {
  const {miembro_id, firma, email, marcar_entregado, tipo} = req.body || {};
  const mov = tipo === "devolucion" ? "devolucion" : "entrega";
  const m = db.prepare("SELECT * FROM miembros WHERE id=?").get(miembro_id);
  if (!m) return res.status(404).json({error:"Miembro no encontrado"});
  const fx = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(firma || "");
  if (!fx) return res.status(400).json({error:"Falta la firma"});
  const buf = Buffer.from(fx[1], "base64");
  if (!buf.length || buf.length > 1024*1024) return res.status(400).json({error:"Firma no válida"});
  const mail = String(email || "").trim().toLowerCase();
  if (!mail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mail)) return res.status(400).json({error:"Email no válido"});
  const items = itemsAsignadosMiembro(m);
  const ahora = Date.now();
  const r = db.prepare("INSERT INTO entregas(miembro_id,tipo,fecha,detalle,email,creado_por) VALUES(?,?,?,?,?,?)")
    .run(m.id, mov, ahora, JSON.stringify(items), mail, req.user.username);
  const id = Number(r.lastInsertRowid);
  const trajeNuevo = marcar_entregado ? (mov === "devolucion" ? "Pendiente" : "Entregado") : null;
  try {
    const fechaStr = new Date(ahora).toLocaleString("es-ES");
    var env = await finalizarFirma({id, miembro_id: m.id, tipo: mov, email: mail}, buf, trajeNuevo, false, fechaStr);
  } catch(e){ return res.status(500).json({error:"No se pudo guardar la firma"}); }
  const audExtra = env.ok ? (env.id ? ' (email enviado, id ' + env.id + ')' : ' (email enviado)') : ' (email NO enviado)';
  registrar(mov === "devolucion" ? "entrega.devolucion" : "entrega.entrega", req.user.username, `${mov === "devolucion" ? "Devolución" : "Entrega"} a "${m.nombre}" <${mail}>${audExtra}`);
  notificarUsuarios(usuariosDeMiembro(m.id).filter(u => u !== req.user.username),
    {tipo:"firma", titulo: mov === "devolucion" ? `📤 Tu devolución quedó registrada` : `📥 Tu entrega quedó registrada`, detalle:`"${m.nombre}" · firmada por ${req.user.username}`});
  res.json({id, email_enviado: env.ok, aviso: env.ok ? null : env.error});
});
/* Solicitar firma por email: crea el justificante en estado enviado/pendiente con enlace único */
app.post("/api/entregas/solicitar", auth, requirePermiso("inventario.editar"), async (req,res) => {
  const {miembro_id, email, tipo, marcar} = req.body || {};
  const mov = tipo === "devolucion" ? "devolucion" : "entrega";
  const m = db.prepare("SELECT * FROM miembros WHERE id=?").get(miembro_id);
  if (!m) return res.status(404).json({error:"Miembro no encontrado"});
  const mail = String(email || "").trim().toLowerCase();
  if (!mail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mail)) return res.status(400).json({error:"Email no válido"});
  const items = itemsAsignadosMiembro(m);
  const ahora = Date.now();
  const token = crypto.randomBytes(32).toString("hex");
  const expira = ahora + 7*24*3600*1000;
  const trajeAlFirmar = marcar ? (mov === "devolucion" ? "Pendiente" : "Entregado") : null;
  const fake = {id: null, miembro_id: m.id, tipo: mov, email: mail, token, expira_en: expira};
  const env = await emailSolicitudFirma(fake, m.nombre, items);
  const estado = env.ok ? "enviado" : "pendiente";
  const r = db.prepare("INSERT INTO entregas(miembro_id,tipo,fecha,detalle,email,token,expira_en,estado,traje_al_firmar,creado_por) VALUES(?,?,?,?,?,?,?,?,?,?)")
    .run(m.id, mov, ahora, JSON.stringify(items), mail, token, expira, estado, trajeAlFirmar, req.user.username);
  registrar("entrega.solicitar", req.user.username, `${mov === "devolucion" ? "Devolución" : "Entrega"} a "${m.nombre}" <${mail}> (${estado}${env.ok && env.id ? ", id " + env.id : ""})`);
  notificarUsuarios(usuariosDeMiembro(m.id).filter(u => u !== req.user.username),
    {tipo:"firma", titulo:`✍️ Tienes una firma pendiente`, detalle:`${mov === "devolucion" ? "Devolución" : "Entrega"} de "${m.nombre}" · revisa tu email (${estado})`});
  res.json({id: Number(r.lastInsertRowid), estado, email_enviado: env.ok, aviso: env.ok ? null : env.error});
});
/* Reenviar solicitud de firma (renueva la caducidad a 7 días) */
app.post("/api/entregas/:id/reenviar", auth, requirePermiso("inventario.editar"), async (req,res) => {
  const row = db.prepare("SELECT e.*, m.nombre AS miembro_nombre FROM entregas e LEFT JOIN miembros m ON m.id=e.miembro_id WHERE e.id=?").get(req.params.id);
  if (!row || !row.token || row.estado === "firmado") return res.status(400).json({error:"No se puede reenviar"});
  let items = [];
  try { const d = JSON.parse(row.detalle || "[]"); if (Array.isArray(d)) items = d; } catch {}
  const expira = Date.now() + 7*24*3600*1000;
  const env = await emailSolicitudFirma({...row, expira_en: expira}, row.miembro_nombre || "", items);
  const estado = env.ok ? "enviado" : "pendiente";
  db.prepare("UPDATE entregas SET expira_en=?, estado=? WHERE id=?").run(expira, estado, row.id);
  registrar("entrega.reenvio", req.user.username, `"${row.miembro_nombre || ("#" + row.id)}" <${row.email}> (${estado}${env.ok && env.id ? ", id " + env.id : ""})`);
  notificarUsuarios(usuariosDeMiembro(row.miembro_id).filter(u => u !== req.user.username),
    {tipo:"firma", titulo:`↻ Te reenviaron la solicitud de firma`, detalle:`"${row.miembro_nombre || ""}" · revisa tu email (${estado})`});
  res.json({estado, email_enviado: env.ok, aviso: env.ok ? null : env.error});
});
/* Enlace de firma para compartir manualmente (p. ej. por WhatsApp) */
app.post("/api/entregas/:id/enlace", auth, requirePermiso("inventario.editar"), (req,res) => {
  const row = db.prepare("SELECT e.*, m.nombre AS miembro_nombre FROM entregas e LEFT JOIN miembros m ON m.id=e.miembro_id WHERE e.id=?").get(req.params.id);
  if (!row || !row.token || row.estado === "firmado") return res.status(400).json({error:"No hay enlace que copiar"});
  const cfg = getConfig();
  const enlace = `${cfg.base_url || "http://localhost:3000"}/#/firmar/${row.token}`;
  registrar("entrega.enlace", req.user.username, `Enlace copiado para "${row.miembro_nombre || ("#" + row.id)}"`);
  res.json({enlace});
});
/* Firma remota por enlace (página pública, sin login) */
app.get("/api/firmar/:token", (req,res) => {
  const row = db.prepare("SELECT e.*, m.nombre AS miembro_nombre FROM entregas e LEFT JOIN miembros m ON m.id=e.miembro_id WHERE e.token=?").get(req.params.token);
  if (!row || !row.token) return res.status(404).json({error:"Enlace no válido"});
  if (row.estado === "firmado") return res.status(410).json({error:"Este justificante ya está firmado"});
  if (row.expira_en && Date.now() > row.expira_en) {
    db.prepare("UPDATE entregas SET estado='expirado' WHERE id=?").run(row.id);
    return res.status(410).json({error:"El enlace ha caducado. Pide uno nuevo al administrador."});
  }
  let items = [];
  try { const d = JSON.parse(row.detalle || "[]"); if (Array.isArray(d)) items = d; } catch {}
  res.json({miembro: row.miembro_nombre || "", tipo: row.tipo || "entrega", email: row.email || "", items, expira_en: row.expira_en});
});
app.post("/api/firmar/:token", async (req,res) => {
  const row = db.prepare("SELECT * FROM entregas WHERE token=?").get(req.params.token);
  if (!row || !row.token) return res.status(404).json({error:"Enlace no válido"});
  if (row.estado === "firmado") return res.status(410).json({error:"Este justificante ya está firmado"});
  if (row.expira_en && Date.now() > row.expira_en) {
    db.prepare("UPDATE entregas SET estado='expirado' WHERE id=?").run(row.id);
    return res.status(410).json({error:"El enlace ha caducado. Pide uno nuevo al administrador."});
  }
  const fx = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec((req.body || {}).firma || "");
  if (!fx) return res.status(400).json({error:"Falta la firma"});
  const buf = Buffer.from(fx[1], "base64");
  if (!buf.length || buf.length > 1024*1024) return res.status(400).json({error:"Firma no válida"});
  const ahora = Date.now();
  db.prepare("UPDATE entregas SET estado='firmado', fecha=? WHERE id=?").run(ahora, row.id);
  const fechaStr = new Date(ahora).toLocaleString("es-ES");
  try {
    const fin = await finalizarFirma({...row, estado: "firmado"}, buf, row.traje_al_firmar, true, fechaStr);
    const m = db.prepare("SELECT nombre FROM miembros WHERE id=?").get(row.miembro_id);
    registrar("entrega." + (row.tipo === "devolucion" ? "devolucion" : "entrega"), (m?.nombre || row.email || "enlace"), `Firma a "${m?.nombre || ("#" + row.miembro_id)}" (por enlace)${fin.ok ? (fin.id ? " (email enviado, id " + fin.id + ")" : " (email enviado)") : " (email NO enviado)"}`);
    crearNotificacion({tipo:"firma", titulo:`🖊️ "${m?.nombre || row.email || "Alguien"}" firmó su justificante`, detalle:`${row.tipo === "devolucion" ? "Devolución" : "Entrega"} firmada por enlace`, destino:"admin"});
    res.json({ok:true});
  } catch(e){ console.error("POST /api/firmar/:token:", e); res.status(500).json({error:"No se pudo guardar la firma"}); }
});
app.get("/api/entregas/:id/firma", auth, requirePermiso("inventario.ver"), (req,res) => {
  const e = db.prepare("SELECT firma FROM entregas WHERE id=?").get(req.params.id);
  if (!e?.firma) return res.status(404).json({error:"Sin firma"});
  const full = path.join(DATA_DIR, e.firma);
  const base = path.join(DATA_DIR, "firmas") + path.sep;
  if (!full.startsWith(base) || !fs.existsSync(full)) return res.status(404).json({error:"Sin firma"});
  res.sendFile(full);
});
/* Justificante PDF de la entrega/devolución: se descarga, se adjunta por email y se imprime.
   Si el registro es anterior a esta función, se genera al momento. */
app.get("/api/entregas/:id/pdf", auth, requirePermiso("inventario.ver"), async (req,res) => {
  const e = db.prepare("SELECT * FROM entregas WHERE id=?").get(req.params.id);
  if (!e) return res.status(404).json({error:"No encontrado"});
  const rel = `firmas/justificante_${e.id}.pdf`;
  const full = path.join(DATA_DIR, rel);
  if (!fs.existsSync(full)) {
    try {
      const m = db.prepare("SELECT * FROM miembros WHERE id=?").get(e.miembro_id);
      if (!m) return res.status(404).json({error:"No encontrado"});
      let firmaBuf = null;
      if (e.firma) { try { firmaBuf = fs.readFileSync(path.join(DATA_DIR, e.firma)); } catch {} }
      let items = [];
      try { const d = JSON.parse(e.detalle || "[]"); if (Array.isArray(d)) items = d; } catch {}
      const cfg = getConfig();
      const buf = await generarJustificantePDF({brand: cfg.brand_name || "Inventario Banda", mov: e.tipo || "entrega",
        nombre: m.nombre, email: e.email, fechaStr: new Date(e.fecha).toLocaleString("es-ES"), items, firmaBuf, id: e.id, traje: m.traje_estado || "Pendiente"});
      fs.mkdirSync(path.dirname(full), {recursive:true});
      fs.writeFileSync(full, buf);
    } catch { return res.status(500).json({error:"No se pudo generar el justificante"}); }
  }
  res.setHeader("Content-Type", "application/pdf");
  res.setHeader("Content-Disposition", `attachment; filename="justificante_${e.id}.pdf"`);
  res.sendFile(full);
});
/* Email de contacto de un miembro: el suyo o el de su usuario vinculado */
app.get("/api/miembros/:id/email", auth, requirePermiso("inventario.ver"), (req,res) => {
  const m = db.prepare("SELECT * FROM miembros WHERE id=?").get(req.params.id);
  if (!m) return res.status(404).json({error:"No encontrado"});
  const u = db.prepare("SELECT email FROM users WHERE miembro_id=?").get(m.id);
  res.json({email: m.email || u?.email || ""});
});

/* ---------- Recuperación de contraseña ---------- */
app.post("/api/auth/forgot-password", (req,res) => {
  const {email} = req.body || {};
  if (!email) return res.status(400).json({error:"Email requerido"});
  const u = db.prepare("SELECT * FROM users WHERE email=? AND estado='activo'").get(email.toLowerCase());
  // Siempre respondemos OK para no revelar si el email existe
  if (!u) { registrar("auth.recuperar", email.toLowerCase(), "Solicitud de recuperación (email no registrado)"); return res.json({ok:true, mensaje:"Si el email existe, recibirás instrucciones"}); }
  const token = crypto.randomBytes(32).toString("hex");
  const expira = Date.now() + 3600000; // 1 hora
  db.prepare("INSERT INTO password_resets(user_id,token,expira_en,creado_en) VALUES(?,?,?,?)").run(u.id, token, expira, Date.now());
  const cfg = getConfig();
  const enlace = `${cfg.base_url || "http://localhost:3000"}/#reset/${token}`;
  sendEmail({ to: u.email, subject: "Recuperar contraseña - " + cfg.brand_name, html: `
    <p>Hola ${u.nombre || u.username},</p>
    <p>Has solicitado recuperar tu contraseña. Pulsa el enlace para crear una nueva:</p>
    <p><a href="${enlace}">${enlace}</a></p>
    <p>El enlace expira en 1 hora. Si no fuiste tú, ignora este correo.</p>
  `, text: `Recuperar contraseña: ${enlace} (expira en 1 hora)` });
  registrar("auth.recuperar", u.email, "Solicitud de recuperación");
  res.json({ok:true, mensaje:"Si el email existe, recibirás instrucciones"});
});
app.post("/api/auth/reset-password", (req,res) => {
  const {token, password} = req.body || {};
  if (!token || !password) return res.status(400).json({error:"Token y contraseña requeridos"});
  const pr = db.prepare("SELECT * FROM password_resets WHERE token=? AND usado=0 AND expira_en>?").get(token, Date.now());
  if (!pr) return res.status(400).json({error:"Token inválido o expirado"});
  const u = db.prepare("SELECT * FROM users WHERE id=?").get(pr.user_id);
  if (!u) return res.status(400).json({error:"Usuario no encontrado"});
  db.prepare("UPDATE users SET password_hash=? WHERE id=?").run(bcrypt.hashSync(password,10), u.id);
  db.prepare("UPDATE password_resets SET usado=1 WHERE id=?").run(pr.id);
  registrar("auth.restablecer", u.username, "Contraseña restablecida");
  res.json({ok:true, mensaje:"Contraseña actualizada"});
});
/* Cambiar la propia contraseña (cualquier usuario autenticado) */
app.post("/api/auth/cambiar-password", auth, (req,res) => {
  const {actual, nueva} = req.body || {};
  const u = db.prepare("SELECT * FROM users WHERE id=?").get(req.user.id);
  if (!u) return res.status(401).json({error:"No autenticado"});
  if (!actual || !bcrypt.compareSync(String(actual), u.password_hash)) return res.status(400).json({error:"La contraseña actual no es correcta"});
  if (!nueva || String(nueva).length < 6) return res.status(400).json({error:"La nueva contraseña debe tener al menos 6 caracteres"});
  db.prepare("UPDATE users SET password_hash=? WHERE id=?").run(bcrypt.hashSync(String(nueva), 10), u.id);
  registrar("usuario.password", u.username, "Contraseña cambiada por el propio usuario");
  res.json({ok:true, mensaje:"Contraseña actualizada"});
});
/* Editar la propia cuenta: nombre, email, usuario y foto (la contraseña va aparte) */
app.put("/api/auth/cuenta", auth, (req,res) => {
  const {nombre, email, username, foto} = req.body || {};
  const u = db.prepare("SELECT * FROM users WHERE id=?").get(req.user.id);
  if (!u) return res.status(401).json({error:"No autenticado"});
  const cambios = [];
  if (nombre !== undefined) {
    if (!String(nombre || "").trim()) return res.status(400).json({error:"El nombre no puede estar vacío"});
    if (String(nombre).trim() !== (u.nombre || "")) { db.prepare("UPDATE users SET nombre=? WHERE id=?").run(String(nombre).trim(), u.id); cambios.push("nombre"); }
  }
  if (email !== undefined) {
    const e = String(email || "").trim().toLowerCase();
    if (e && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) return res.status(400).json({error:"Email no válido"});
    if (e && db.prepare("SELECT 1 FROM users WHERE lower(email)=? AND id<>?").get(e, u.id)) return res.status(400).json({error:"Ese email ya lo usa otra cuenta"});
    if (e !== (u.email || "")) { db.prepare("UPDATE users SET email=? WHERE id=?").run(e, u.id); cambios.push("email"); }
  }
  if (username !== undefined) {
    const n = String(username || "").trim();
    if (!n) return res.status(400).json({error:"El usuario no puede estar vacío"});
    if (!/^[A-Za-z0-9._-]{3,30}$/.test(n)) return res.status(400).json({error:"Usuario no válido (3-30 caracteres: letras, números, . _ -)"});
    if (n.toLowerCase() !== String(u.username).toLowerCase() && db.prepare("SELECT 1 FROM users WHERE lower(username)=?").get(n.toLowerCase())) return res.status(400).json({error:"Ese usuario ya existe"});
    if (n !== u.username) {
      db.prepare("UPDATE users SET username=? WHERE id=?").run(n, u.id);
      db.prepare("UPDATE sessions SET username=? WHERE username=?").run(n, u.username);
      cambios.push("usuario");
    }
  }
  if (foto !== undefined) {
    const f = String(foto || "");
    if (f && !/^data:image\/(png|jpeg|gif);base64,[A-Za-z0-9+/=]+$/.test(f)) return res.status(400).json({error:"Foto no válida"});
    if (f && f.length > 400000) return res.status(400).json({error:"Foto demasiado grande (máx. ~300 KB)"});
    db.prepare("UPDATE users SET foto=? WHERE id=?").run(f || null, u.id);
    cambios.push("foto");
  }
  registrar("usuario.editar", u.username, `Cuenta propia${cambios.length ? ": " + cambios.join(", ") : " (sin cambios)"}`);
  res.json({ok:true, mensaje:"Cuenta actualizada"});
});

/* ---------- Solicitudes de registro ---------- */
app.post("/api/auth/register-request", (req,res) => {
  const {username, nombre, email, password} = req.body || {};
  if (!username?.trim() || !nombre?.trim() || !email?.trim() || !password) return res.status(400).json({error:"Todos los campos son obligatorios"});
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.status(400).json({error:"Email no válido"});
  if (db.prepare("SELECT 1 FROM users WHERE username=?").get(username.trim())) return res.status(400).json({error:"El usuario ya existe"});
  if (db.prepare("SELECT 1 FROM users WHERE email=?").get(email.toLowerCase())) return res.status(400).json({error:"El email ya está registrado"});
  if (db.prepare("SELECT 1 FROM registro_solicitudes WHERE username=?").get(username.trim())) return res.status(400).json({error:"Ya hay una solicitud pendiente para este usuario"});
  if (db.prepare("SELECT 1 FROM registro_solicitudes WHERE email=?").get(email.toLowerCase())) return res.status(400).json({error:"Ya hay una solicitud pendiente para este email"});
  const hash = bcrypt.hashSync(password, 10);
  const r = db.prepare("INSERT INTO registro_solicitudes(username,nombre,email,password_hash,creado_en) VALUES(?,?,?,?,?)")
    .run(username.trim(), nombre.trim(), email.toLowerCase(), hash, Date.now());
  registrar("registro.solicitar", username.trim(), `Solicitud de "${nombre.trim()}" <${email.toLowerCase()}>`);
  crearNotificacion({tipo:"registro", titulo:`🆕 Solicitud de registro: ${username.trim()}`, detalle:`"${nombre.trim()}" <${email.toLowerCase()}> · pendiente de aprobar`, destino:"admin"});
  res.json({ok:true, mensaje:"Solicitud enviada. El administrador la revisará y te notificará por email."});
});
app.get("/api/admin/registro-solicitudes", auth, soloAdmin, (req,res) => {
  res.json(db.prepare("SELECT * FROM registro_solicitudes ORDER BY creado_en DESC").all());
});
app.post("/api/admin/registro-solicitudes/:id/aprobar", auth, soloAdmin, (req,res) => {
  const s = db.prepare("SELECT * FROM registro_solicitudes WHERE id=?").get(req.params.id);
  if (!s) return res.status(404).json({error:"Solicitud no encontrada"});
  if (s.estado !== "pendiente") return res.status(400).json({error:"Ya fue resuelta"});
  try {
    const mid = Number(db.prepare("INSERT INTO miembros(nombre) VALUES(?)").run(s.nombre).lastInsertRowid);
    const r = db.prepare("INSERT INTO users(username,password_hash,nombre,email,miembro_id,rol,estado,email_verificado) VALUES(?,?,?,?,?,'lector','activo',1)")
      .run(s.username, s.password_hash, s.nombre, s.email, mid);
    db.prepare("UPDATE registro_solicitudes SET estado='aprobado', resuelto_en=?, resuelto_por=? WHERE id=?").run(Date.now(), req.user.username, s.id);
    // Enviar email de bienvenida
    const cfg = getConfig();
    const enlace = `${cfg.base_url || "http://localhost:3000"}`;
    sendEmail({ to: s.email, subject: "Tu cuenta ha sido aprobada - " + cfg.brand_name, html: `
      <p>Hola ${s.nombre},</p>
      <p>Tu solicitud de registro ha sido <strong>aprobada</strong>. Ya puedes acceder con tu usuario y contraseña.</p>
      <p><a href="${enlace}">Acceder a ${cfg.brand_name}</a></p>
    `, text: `Cuenta aprobada. Accede en ${enlace}` });
    registrar("registro.aprobar", req.user.username, `Usuario "${s.username}" creado`);
    res.json({ok:true, mensaje:"Usuario creado y email enviado"});
  } catch(e) { res.status(400).json({error:"Error al crear usuario: " + e.message}); }
});
app.post("/api/admin/registro-solicitudes/:id/rechazar", auth, soloAdmin, (req,res) => {
  const s = db.prepare("SELECT * FROM registro_solicitudes WHERE id=?").get(req.params.id);
  if (!s) return res.status(404).json({error:"Solicitud no encontrada"});
  if (s.estado !== "pendiente") return res.status(400).json({error:"Ya fue resuelta"});
  db.prepare("UPDATE registro_solicitudes SET estado='rechazado', resuelto_en=?, resuelto_por=? WHERE id=?").run(Date.now(), req.user.username, s.id);
  registrar("registro.rechazar", req.user.username, `Solicitud de "${s.username}" rechazada`);
  sendEmail({ to: s.email, subject: "Solicitud rechazada - " + getConfig().brand_name, html: `
    <p>Hola ${s.nombre},</p>
    <p>Lamentablemente tu solicitud de registro ha sido <strong>rechazada</strong>.</p>
    <p>Si crees que es un error, contacta con el administrador.</p>
  `, text: "Solicitud rechazada" });
  res.json({ok:true, mensaje:"Solicitud rechazada"});
});

/* ---------- Configuración SMTP ---------- */
app.get("/api/admin/smtp", auth, soloAdmin, (req,res) => {
  const cfg = {}; for (const r of db.prepare("SELECT clave,valor FROM smtp_config").all()) cfg[r.clave] = r.valor;
  res.json(cfg);
});
/* IPs locales del equipo (para componer la URL base accesible en la red local) */
app.get("/api/admin/red-local", auth, soloAdmin, (req,res) => {
  try {
    const ifs = require("os").networkInterfaces();
    const out = [];
    for (const [nombre, dirs] of Object.entries(ifs)) {
      for (const d of dirs || []) {
        if (d.family === "IPv4" && !d.internal && d.address) out.push({nombre, ip: d.address});
      }
    }
    res.json(out);
  } catch(e){ res.status(500).json({error:"No se pudo detectar la red"}); }
});
/* --- Modo servidor: estado y arranque automático con Windows --- */
const RUN_KEY = "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run";
const RUN_NAME = "InventarioBanda";
function autoarranqueEstado(){
  if (process.platform !== "win32") return {disponible:false, activo:false, motivo:"Solo disponible en Windows"};
  if (!process.env.ANABEL_EXE) return {disponible:false, activo:false, motivo:"Ejecutable no detectado en este modo"};
  try {
    require("child_process").execSync(`reg query "${RUN_KEY}" /v "${RUN_NAME}"`, {stdio:["ignore","pipe","ignore"]});
    return {disponible:true, activo:true, exe:process.env.ANABEL_EXE};
  } catch { return {disponible:true, activo:false, exe:process.env.ANABEL_EXE}; }
}
app.get("/api/sistema/servidor", auth, soloAdmin, (req,res) => {
  res.json({port:PORT, esCliente:!!leerCliente(), autoarranque:autoarranqueEstado()});
});
app.put("/api/sistema/autoarranque", auth, soloAdmin, (req,res) => {
  const {activo} = req.body || {};
  const exe = process.env.ANABEL_EXE;
  if (process.platform !== "win32" || !exe) return res.status(400).json({error:"Arranque automático no disponible en este modo"});
  try {
    // Arranque en segundo plano: sin ventana, solo bandeja (el servidor funciona igual)
    if (activo) require("child_process").execSync(`reg add "${RUN_KEY}" /v "${RUN_NAME}" /t REG_SZ /d "\\"${exe}\\" --servidor" /f`, {stdio:["ignore","pipe","pipe"]});
    else require("child_process").execSync(`reg delete "${RUN_KEY}" /v "${RUN_NAME}" /f`, {stdio:["ignore","pipe","pipe"]});
    registrar("sistema.autoarranque", req.user.username, activo ? "Activado arranque con Windows" : "Desactivado arranque con Windows");
    res.json({ok:true, ...autoarranqueEstado()});
  } catch(e){ res.status(500).json({error:"No se pudo cambiar el arranque automático"}); }
});
/* --- Modo cliente: este equipo usa el servidor central en vez de base propia --- */
const CLIENTE_FILE = require("path").join(DATA_DIR, "cliente.json");
/* Acepta "192.168.1.50", "localhost:3000", "http://..." y normaliza a URL completa */
function normalizarUrlCliente(u) {
  let s = String(u || "").trim().replace(/\s+/g, "").replace(/\/+$/, "");
  if (!s) return "";
  if (!/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(s)) {
    s = s.includes(":") ? "http://" + s : "http://" + s + ":3000";
  } else if (/^http:\/\/[^/:]+$/.test(s)) {
    s = s + ":3000";
  }
  return s;
}
function leerCliente(){
  try {
    const j = JSON.parse(require("fs").readFileSync(CLIENTE_FILE, "utf8").trim());
    const s = normalizarUrlCliente(String(j?.servidor || ""));
    if (/^https?:\/\/[^\/\s]+(:\d+)?$/.test(s)) return s;
  } catch {}
  return null;
}
async function probarServidor(url){
  try {
    const r = await fetch(String(url).replace(/\/+$/, "") + "/api/health", {signal: AbortSignal.timeout(8000)});
    if (!r.ok) return null;
    const d = await r.json().catch(() => null);
    return (d && d.app === "inventario-banda") ? d : null;
  } catch { return null; }
}
app.get("/api/sistema/cliente", auth, soloAdmin, (req,res) => {
  res.json({servidor: leerCliente()});
});
app.post("/api/sistema/cliente/probar", auth, soloAdmin, async (req,res) => {
  const {url} = req.body || {};
  const s = normalizarUrlCliente(url);
  if (!/^https?:\/\/[^\/\s]+(:\d+)?$/.test(s)) return res.status(400).json({error:"Dirección no válida (ej. 192.168.1.50)"});
  if (esUrlPropia(s)) return res.status(400).json({error:"Esa dirección es este mismo servidor."});
  const d = await probarServidor(s);
  if (!d) return res.status(400).json({error:"No se pudo contactar con ese servidor"});
  res.json({ok:true, port: d.port});
});
/* ¿Esa URL es este mismo servidor? (un servidor nunca debe apuntarse a sí mismo) */
function esUrlPropia(urlNormalizada){
  try {
    const u = new URL(urlNormalizada);
    const host = u.hostname.toLowerCase();
    const puerto = u.port ? +u.port : (u.protocol === "https:" ? 443 : 80);
    if (puerto !== PORT) return false;
    if (["localhost", "127.0.0.1", "::1"].includes(host)) return true;
    const ifs = require("os").networkInterfaces();
    for (const dirs of Object.values(ifs)) for (const d of dirs || []) {
      if (d.family === "IPv4" && d.address && d.address.toLowerCase() === host) return true;
    }
  } catch {}
  return false;
}
app.put("/api/sistema/cliente", auth, soloAdmin, async (req,res) => {
  const {servidor, forzar} = req.body || {};
  const s = normalizarUrlCliente(servidor);
  if (!/^https?:\/\/[^\/\s]+(:\d+)?$/.test(s)) return res.status(400).json({error:"Dirección no válida (ej. 192.168.1.50)"});
  if (esUrlPropia(s)) return res.status(400).json({error:"Esa dirección es este mismo servidor: un servidor no puede ser cliente de sí mismo."});
  if (!forzar && !(await probarServidor(s))) return res.status(400).json({error:"Ese servidor no responde. Comprueba la dirección o guarda de todas formas.", noResponde:true});
  try {
    require("fs").writeFileSync(CLIENTE_FILE, JSON.stringify({servidor:s}));
    registrar("sistema.cliente", req.user.username, `Modo cliente → ${s}`);
    res.json({ok:true, servidor:s});
  } catch(e){ res.status(500).json({error:"No se pudo guardar"}); }
});
app.delete("/api/sistema/cliente", auth, soloAdmin, (req,res) => {
  try { require("fs").unlinkSync(CLIENTE_FILE); } catch {}
  registrar("sistema.cliente", req.user.username, "Vuelta a modo local");
  res.json({ok:true, servidor:null});
});
app.put("/api/admin/smtp", auth, soloAdmin, (req,res) => {
  const b = req.body || {};
  const actual = {};
  for (const r of db.prepare("SELECT clave,valor FROM smtp_config").all()) actual[r.clave] = r.valor;
  const finalUser = emailLimpio(b.user !== undefined ? b.user : actual.user);
  const finalFrom = emailLimpio(b.from !== undefined ? b.from : actual.from);
  const finalHost = emailLimpio(b.host !== undefined ? b.host : actual.host).toLowerCase();
  // En Gmail el remitente debe coincidir con la cuenta autenticada (salvo alias verificado en Gmail)
  if (finalHost.includes("gmail") && finalUser && finalFrom && finalUser.toLowerCase() !== finalFrom.toLowerCase()) {
    return res.status(400).json({error:"El remitente (from) debe ser igual al usuario SMTP en Gmail. Pon el mismo correo en ambos campos o el correo acabará en spam."});
  }
  const campos = ["host","port","secure","user","pass","from"];
  for (const k of campos) {
    if (b[k] === undefined) continue;
    // la contraseña de aplicación de Gmail se muestra como "xxxx xxxx xxxx xxxx": quitar espacios
    const v = k === "pass" ? String(b[k]).replace(/\s+/g, "") : String(b[k]);
    db.prepare("INSERT INTO smtp_config(clave,valor) VALUES(?,?) ON CONFLICT(clave) DO UPDATE SET valor=excluded.valor").run(k, v);
  }
  initEmailTransporter();
  registrar("smtp.guardar", req.user.username, "Configuración SMTP actualizada");
  res.json({ok:true});
});
app.post("/api/admin/smtp/test", auth, soloAdmin, async (req,res) => {
  const {to} = req.body || {};
  if (!to) return res.status(400).json({error:"Email destino requerido"});
  const brand = getConfig().brand_name || "Inventario Banda";
  const r = await sendEmail({ to, subject: brand + ": prueba de correo", html: `<p>Hola,</p><p>Este es un correo de prueba de ${brand}. Si lo ves en spam, marca "No es spam" y añade el remitente a tus contactos.</p>`, text: `Hola, este es un correo de prueba de ${brand}. Si lo ves en spam, marca "No es spam" y añade el remitente a tus contactos.` });
  if (r.ok) { registrar("smtp.probar", req.user.username, `Email de prueba a ${to}`); res.json({ok:true}); } else res.status(500).json({error:r.error});
});

/* ---------- Copia de seguridad: exportar / importar todos los datos ---------- */
const BACKUP_TABLES = ["users","roles","role_permissions","miembros","stock","material_grupos","material_items","material_asignaciones","eventos","asistencias","config","campos","propuestas","entregas","auditoria","registro_solicitudes","password_resets","smtp_config"];
// Orden de inserción: primero las tablas de las que dependen las demás
const BACKUP_INSERT_ORDER = ["config","smtp_config","campos","roles","users","miembros","stock","material_grupos","material_items","material_asignaciones","eventos","role_permissions","asistencias","propuestas","entregas","auditoria","registro_solicitudes","password_resets"];
const BACKUP_DELETE_ORDER = [...BACKUP_INSERT_ORDER].reverse();
app.get("/api/admin/backup", auth, soloAdmin, (req,res) => {
  try {
    const tables = {};
    for (const t of BACKUP_TABLES) {
      try { tables[t] = db.prepare(`SELECT * FROM "${t}"`).all(); }
      catch { tables[t] = []; }
    }
    // Archivos: logo, fotos de eventos y firmas (no están en la BD)
    const files = [];
    const addFile = (rel, base) => {
      try {
        const full = path.join(base, rel);
        const st = fs.statSync(full);
        if (!st.isFile() || st.size > 5*1024*1024) return;
        files.push({ path: rel, data: fs.readFileSync(full).toString("base64") });
      } catch {}
    };
    addFile("logo.png", PUBDIR);
    for (const ev of (tables.eventos || [])) if (ev.imagen) addFile(ev.imagen, PUBDIR);
    for (const en of (tables.entregas || [])) {
      if (en.firma) addFile(en.firma, DATA_DIR);
      addFile(`firmas/justificante_${en.id}.pdf`, DATA_DIR);
    }
    registrar("copia.exportar", req.user.username, "Copia descargada");
    res.json({ app:"inventario-banda", kind:"backup", version:1, exported_at:Date.now(), tables, files });
  } catch(e){ res.status(500).json({error:"No se pudo generar la copia: " + e.message}); }
});
app.post("/api/admin/restore", auth, soloAdmin, (req,res) => {
  const b = req.body || {};
  if (b.kind !== "backup" || !b.tables || typeof b.tables !== "object")
    return res.status(400).json({error:"Archivo no válido: no es una copia de seguridad"});
  try {
    db.exec("BEGIN");
    try {
      for (const t of BACKUP_DELETE_ORDER) { try { db.exec(`DELETE FROM "${t}"`); } catch {} }
      try { db.exec("DELETE FROM sessions"); } catch {} // obliga a iniciar sesión de nuevo
      for (const t of BACKUP_INSERT_ORDER) {
        const rows = b.tables[t];
        if (!Array.isArray(rows) || !rows.length) continue;
        let cols;
        try { cols = db.prepare(`PRAGMA table_info("${t}")`).all().map(c => c.name); }
        catch { continue; } // la tabla no existe en esta versión: se omite
        if (!cols.length) continue;
        const stmt = db.prepare(`INSERT INTO "${t}"(${cols.map(c=>`"${c}"`).join(",")}) VALUES(${cols.map(() => "?").join(",")})`);
        for (const row of rows) stmt.run(...cols.map(c => (row[c] === undefined ? null : row[c])));
      }
      for (const t of BACKUP_INSERT_ORDER) {
        try { db.exec(`UPDATE sqlite_sequence SET seq=(SELECT COALESCE(MAX(id),0) FROM "${t}") WHERE name='${t}'`); } catch {}
      }
      db.exec("COMMIT");
    } catch(e) { try { db.exec("ROLLBACK"); } catch {} throw e; }
    // Restaurar archivos: solo rutas seguras (logo y fotos en public, firmas en datos).
    // Los justificantes NO se restauran: se regeneran con la plantilla vigente al pedirlos.
    for (const f of (Array.isArray(b.files) ? b.files : [])) {
      const rel = String(f.path || "");
      if (rel.startsWith("firmas/justificante_")) continue;
      if (!/^(logo\.png|eventos\/[A-Za-z0-9_.-]+|firmas\/(entrega|justificante)_[0-9]+\.(png|pdf))$/.test(rel)) continue;
      if (typeof f.data !== "string" || !f.data.length || f.data.length > 7*1024*1024) continue;
      try {
        const buf = Buffer.from(f.data, "base64");
        if (!buf.length || buf.length > 5*1024*1024) continue;
        const full = path.join(rel.startsWith("firmas/") ? DATA_DIR : PUBDIR, rel);
        fs.mkdirSync(path.dirname(full), { recursive:true });
        fs.writeFileSync(full, buf);
      } catch {}
    }
    res.json({ok:true});
    registrar("copia.restaurar", req.user?.username, "Copia restaurada");
  } catch(e){ res.status(400).json({error:"No se pudo restaurar: " + e.message}); }
});

/* ---------- Auditoría: quién hizo qué ---------- */
app.get("/api/admin/auditoria", auth, soloAdmin, (req,res) => {
  res.json(db.prepare("SELECT * FROM auditoria ORDER BY id DESC LIMIT 500").all());
});
app.delete("/api/admin/auditoria", auth, soloAdmin, (req,res) => {
  db.exec("DELETE FROM auditoria");
  registrar("auditoria.vaciar", req.user.username, "Registro vaciado");
  res.json({ok:true});
});

/* ---------- Inicializar email al arrancar ---------- */
initEmailTransporter();
app.get("/api/config", auth, (req,res) => res.json(getConfig()));
app.put("/api/config", auth, soloAdmin, (req,res) => {
  const b = req.body || {};
  const permitidas = Object.keys(DEF_CONFIG);
  const up = db.prepare("INSERT INTO config(clave,valor) VALUES(?,?) ON CONFLICT(clave) DO UPDATE SET valor=excluded.valor");
  for (const k of permitidas) {
    if (b[k] === undefined) continue;
    let v = String(b[k]).slice(0, 60);
    if (k.startsWith("color_") && !/^#[0-9a-fA-F]{6}$/.test(v)) return res.status(400).json({error:`Color no válido: ${k}`});
    if (k === "stock_block") v = v === "1" ? "1" : "0";
    if (k === "ui_theme") v = v === "v1" ? "v1" : "v2";
    up.run(k, v);
  }
  registrar("config.guardar", req.user.username, `Ajustes: ${permitidas.filter(k => b[k] !== undefined).join(", ")}`);
  res.json(getConfig());
});
app.get("/api/campos", auth, (req,res) => res.json(getCampos()));
app.post("/api/campos", auth, soloAdmin, (req,res) => {
  const b = req.body || {};
  const clave = String(b.clave || b.etiqueta || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g,"").replace(/[^a-z_]/g,"_").replace(/_+/g,"_").replace(/^_|_$/g,"").slice(0,20);
  if (!claveValida(clave)) return res.status(400).json({error:"Nombre de campo inválido"});
  if (!b.etiqueta?.trim()) return res.status(400).json({error:"Falta la etiqueta"});
  const tipo = b.tipo === "texto" ? "texto" : "select";
  const stock = ["tallas","unidades","resumen","no"].includes(b.stock) ? b.stock : "no";
  const falta = ["siempre","solo_sn","nunca"].includes(b.falta) ? b.falta : "nunca";
  const opciones = tipo === "select" ? [...new Set((Array.isArray(b.opciones)?b.opciones:String(b.opciones||"").split(",")).map(o=>String(o).trim().toUpperCase()).filter(o=>o && o.length<=30))].slice(0,60) : [];
  if (tipo === "select" && !opciones.length) return res.status(400).json({error:"Indica al menos una opción"});
  const no_consume = [...new Set((b.no_consume||[]).map(o=>String(o).trim()).filter(o=>o))].filter(o=>opciones.includes(o));
  try {
    db.exec(`ALTER TABLE miembros ADD COLUMN "${clave}" TEXT DEFAULT ''`);
  } catch(e) { /* ya existe */ }
  const maxOrden = db.prepare("SELECT COALESCE(MAX(orden),0) m FROM campos").get().m;
  try {
    const r = db.prepare("INSERT INTO campos(clave,etiqueta,tipo,opciones,stock,falta,no_consume,avisa_si_texto,orden) VALUES(?,?,?,?,?,?,?,?,?)")
      .run(clave, b.etiqueta.trim().slice(0,40), tipo, JSON.stringify(opciones), stock, falta, JSON.stringify(no_consume), b.avisa_si_texto?1:0, Number(b.orden)||maxOrden+1);
    const def = {clave, opciones, stock, no_consume};
    asegurarStockCampo(def);
    registrar("campo.crear", req.user.username, `Sección "${b.etiqueta.trim()}" (${clave})`);
    res.json({id:Number(r.lastInsertRowid), clave});
  } catch { res.status(400).json({error:"Ese campo ya existe"}); }
});
app.put("/api/campos/:id", auth, soloAdmin, (req,res) => {
  const c = db.prepare("SELECT * FROM campos WHERE id=?").get(req.params.id);
  if (!c) return res.status(404).json({error:"Campo no encontrado"});
  const b = req.body || {};
  const sets = [], params = [];
  if (b.etiqueta?.trim()) { sets.push("etiqueta=?"); params.push(b.etiqueta.trim().slice(0,40)); }
  if (Number.isInteger(+b.orden) || b.orden) { sets.push("orden=?"); params.push(+b.orden||0); }
  if (["siempre","solo_sn","nunca"].includes(b.falta)) { sets.push("falta=?"); params.push(b.falta); }
  if (b.avisa_si_texto !== undefined) { sets.push("avisa_si_texto=?"); params.push(b.avisa_si_texto?1:0); }
  if (b.opciones !== undefined && c.tipo === "select") {
    const opciones = [...new Set((Array.isArray(b.opciones)?b.opciones:String(b.opciones).split(",")).map(o=>String(o).trim().toUpperCase()).filter(o=>o && o.length<=30))].slice(0,60);
    if (!opciones.length) return res.status(400).json({error:"Indica al menos una opción"});
    sets.push("opciones=?"); params.push(JSON.stringify(opciones));
  }
  if (b.no_consume !== undefined) {
    const ops = JSON.parse(db.prepare("SELECT opciones FROM campos WHERE id=?").get(c.id).opciones);
    const nc = [...new Set((b.no_consume||[]).map(o=>String(o).trim()).filter(o=>o))].filter(o=>ops.includes(o));
    sets.push("no_consume=?"); params.push(JSON.stringify(nc));
  }
  if (!sets.length) return res.status(400).json({error:"Nada que cambiar"});
  db.prepare(`UPDATE campos SET ${sets.join(",")} WHERE id=?`).run(...params, c.id);
  registrar("campo.editar", req.user.username, `Sección "${c.etiqueta}" (${c.clave})`);
  const def = getCampos().find(x=>x.clave===c.clave);
  if (def) {
    asegurarStockCampo(def);
    const validas = def.stock === "tallas" ? new Set(def.opciones) : null;
    if (validas) for (const r of db.prepare("SELECT talla FROM stock WHERE categoria=?").all(c.clave))
      if (!validas.has(r.talla)) db.prepare("DELETE FROM stock WHERE categoria=? AND talla=?").run(c.clave, r.talla);
  }
  res.json({ok:true});
});
app.delete("/api/campos/:id", auth, soloAdmin, (req,res) => {
  const c = db.prepare("SELECT * FROM campos WHERE id=?").get(req.params.id);
  if (!c) return res.status(404).json({error:"Campo no encontrado"});
  const n = db.prepare("SELECT COUNT(*) c FROM campos WHERE activo=1").get().c;
  if (n <= 1) return res.status(400).json({error:"No se puede eliminar el último campo"});
  db.prepare("UPDATE campos SET activo=0 WHERE id=?").run(c.id);
  registrar("campo.eliminar", req.user.username, `Sección "${c.etiqueta}" (${c.clave}) oculta`);
  res.json({ok:true});
});
/* Logo: subida en base64 (se guarda como public/logo.png) */
app.post("/api/logo", auth, soloAdmin, (req,res) => {
  const {data} = req.body || {};
  const m = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/=]+)$/.exec(data || "");
  if (!m) return res.status(400).json({error:"Imagen no válida (PNG/JPG/WEBP)"});
  const buf = Buffer.from(m[2], "base64");
  if (buf.length > 2*1024*1024) return res.status(400).json({error:"Imagen demasiado grande (máx 2 MB)"});
  fs.writeFileSync(path.join(PUBDIR, "logo.png"), buf);
  registrar("logo.subir", req.user.username, "Logo actualizado");
  res.json({ok:true});
});
app.delete("/api/logo", auth, soloAdmin, (req,res) => {
  try { fs.unlinkSync(path.join(PUBDIR, "logo.png")); } catch {}
  registrar("logo.quitar", req.user.username, "Logo quitado");
  res.json({ok:true});
});

/* Estáticos (sin caché para que los cambios se vean al recargar) */
app.use((req,res,next) => { res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate"); next(); });
app.use(express.static(path.join(PUBDIR), {index:false}));
app.use(express.static(path.join(__dirname, "public"), {index:false})); // respaldo: archivos empaquetados
/* Diseño de la interfaz elegido en Apariencia: v2 (nueva) o v1 (anterior) */
function paginaInicio(){
  let tema = "v2";
  try { tema = getConfig().ui_theme === "v1" ? "v1" : "v2"; } catch {}
  const nombre = tema === "v1" ? "index-v1.html" : "index.html";
  const enDatos = path.join(PUBDIR, nombre);
  return fs.existsSync(enDatos) ? enDatos : path.join(__dirname, "public", nombre);
}
app.get("*", (req,res) => {
  if (req.path.startsWith("/api/")) return res.status(404).json({error:"No encontrado"});
  res.sendFile(paginaInicio());
});

const _server = app.listen(PORT, "0.0.0.0", () => console.log(`🎺 Inventario Banda en http://localhost:${PORT}  (BD: banda.db)`));
/* Cierre ordenado (lo usa la app de escritorio al salir; en standalone, señales) */
async function cerrarBackend(){
  try { if (typeof _server.closeIdleConnections === "function") _server.closeIdleConnections(); } catch {}
  try { await new Promise(r => _server.close(r)); } catch {}
  try { db.close(); } catch {}
}
module.exports = { cerrar: cerrarBackend };
if (!process.versions.electron) {
  const _salir = () => cerrarBackend().then(() => process.exit(0)).catch(() => process.exit(0));
  process.on("SIGTERM", _salir);
  process.on("SIGINT", _salir);
}
