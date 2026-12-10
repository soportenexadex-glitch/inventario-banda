const { spawnSync, execSync } = require("child_process");
const fs = require("fs");
const path = require("path");
const os = require("os");

function vivo() {
  try { return /notepad\.exe/i.test(execSync('tasklist /FI "IMAGENAME eq notepad.exe" /NH', { encoding: "utf8" })); } catch { return false; }
}
function mata() { try { execSync("taskkill /F /IM notepad.exe", { stdio: "ignore" }); } catch {} }

const casos = [];
const exeTemp = path.join(os.tmpdir(), "Carpeta Prueba", "Inventario Banda.exe");
fs.mkdirSync(path.dirname(exeTemp), { recursive: true });
fs.copyFileSync(path.join(process.env.WINDIR, "System32", "notepad.exe"), exeTemp);

const exeDocs = path.join("C:\\Users\\Joshua\\Documents\\Unreal Projects\\Anabel", "prueba start", "Inventario Banda.exe");
fs.mkdirSync(path.dirname(exeDocs), { recursive: true });
fs.copyFileSync(path.join(process.env.WINDIR, "System32", "notepad.exe"), exeDocs);

casos.push(["start notepad del sistema", `start "" notepad.exe`]);
casos.push(["start exe en Documentos", `start "" "${exeDocs}"`]);
casos.push(["start exe en TEMP", `start "" "${exeTemp}"`]);
casos.push(["ejecutar directo Documentos (sin start)", `"${exeDocs}"`]);

for (const [n, orden] of casos) {
  mata();
  const r = spawnSync("cmd", ["/c", orden], { encoding: "utf8", timeout: 5000 });
  const ok = vivo();
  console.log(`${ok ? "OK   " : "FALLO"} ${n}  status=${r.status} err=${JSON.stringify((r.stderr || "").trim().slice(0, 80))}`);
  mata();
}
fs.rmSync(path.dirname(exeTemp), { recursive: true, force: true });
fs.rmSync(path.dirname(exeDocs), { recursive: true, force: true });
