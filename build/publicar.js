// Publica la versión actual como release de GitHub (instalador + kit).
// Uso: npm run publicar [-- --dry-run]   (necesita `gh` autenticado: gh auth login)
// En seco (--dry-run) solo muestra lo que haría, sin tocar GitHub.
const { execSync } = require("child_process");
const fs = require("fs");
const path = require("path");

const root = path.join(__dirname, "..");
const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
const dry = process.argv.includes("--dry-run");
const repo = pkg.updateRepo || {};
const tag = `v${pkg.version}`;
const installer = path.join(root, "dist", `Inventario Banda Setup ${pkg.version}.exe`);

function run(cmd) {
  if (dry) { console.log("[dry-run]", cmd); return ""; }
  return execSync(cmd, { stdio: "pipe" }).toString();
}

function main() {
  if (!repo.owner || !repo.repo || /TU-/.test(repo.owner)) throw new Error("Configura updateRepo en package.json (owner/repo de GitHub) antes de publicar.");
  if (!fs.existsSync(installer)) throw new Error(`Falta el instalador: ejecuta antes "npm run dist" (versión ${pkg.version}).`);
  const r = `${repo.owner}/${repo.repo}`;
  console.log(`Repo: ${r}  Tag: ${tag}`);
  if (!dry) {
    try { execSync("gh api user --jq .login", { stdio: "ignore" }); }
    catch { throw new Error("gh no está autenticado. Ejecuta: gh auth login"); }
  }
  // ¿existe ya el release? (en seco solo se muestra, sin preguntar)
  let existe = false;
  if (dry) run(`gh release view ${tag} --repo ${r}`);
  else {
    try { run(`gh release view ${tag} --repo ${r}`); existe = true; }
    catch { existe = false; }
  }
  if (!existe) {
    run(`gh release create ${tag} --repo ${r} --title "${tag}" --notes "Inventario Banda ${pkg.version}"`);
    console.log(dry ? "Se crearía el release." : "Release creado.");
  } else console.log("Release existente: se sube/actualiza el instalador.");
  const extra = ["activar-servidor.bat", "desactivar-servidor.bat", "configurar-cliente.bat", "LEEME-INSTALACION.txt"]
    .map(f => path.join(root, "dist", f)).filter(f => fs.existsSync(f));
  run(`gh release upload ${tag} "${installer}" ${extra.map(f => `"${f}"`).join(" ")} --repo ${r} --clobber`);
  console.log(dry ? "DRY-RUN OK (nada publicado)" : `Publicado ${tag} con instalador + kit.`);
}
try { main(); } catch (e) { console.error("ERROR:", e.message); process.exit(1); }
