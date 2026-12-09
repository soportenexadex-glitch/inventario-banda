const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

// Read package.json
const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8'));
const version = pkg.version;

// Calculate estimated size (in KB)
function getDirSize(dir) {
  let size = 0;
  const files = fs.readdirSync(dir);
  for (const file of files) {
    const filePath = path.join(dir, file);
    const stats = fs.statSync(filePath);
    if (stats.isDirectory()) {
      size += getDirSize(filePath);
    } else {
      size += stats.size;
    }
  }
  return size;
}

function findMakensis() {
  const candidates = [
    path.join(process.env.LOCALAPPDATA, 'electron-builder', 'Cache', 'nsis', 'nsis-3.0.4.1', 'Bin', 'makensis.exe'),
    path.join(process.env.ProgramFiles, 'NSIS', 'makensis.exe'),
    path.join(process.env.ProgramFiles, 'NSIS', 'Bin', 'makensis.exe'),
    path.join(process.env['ProgramFiles(x86)'], 'NSIS', 'makensis.exe'),
  ];
  for (const p of candidates) if (p && fs.existsSync(p)) return p;
  return null;
}

// Sabores: servidor (completo + arranque automático) y cliente (sin backend, pide IP)
const SABORES = [
  {
    id: "servidor",
    installerName: `Inventario Banda Servidor Setup ${version}.exe`,
    subdir: "Inventario Banda",
    appId: "com.banda.inventario",
    unpackedDir: path.join(__dirname, '..', 'dist', 'win-unpacked'),
    defines: "/DMODO_SERVIDOR",
    nsiOut: path.join(__dirname, 'installer-generado-servidor.nsi'),
  },
  {
    id: "cliente",
    installerName: `Inventario Banda Setup ${version}.exe`,
    subdir: "Inventario Banda Cliente",
    appId: "com.banda.inventario.cliente",
    unpackedDir: path.join(__dirname, '..', 'dist-client', 'win-unpacked'),
    defines: "/DMODO_CLIENTE",
    nsiOut: path.join(__dirname, 'installer-generado-cliente.nsi'),
  },
];

const makensis = findMakensis();
if (!makensis) { console.error('makensis.exe not found'); process.exit(1); }
console.log(`Using NSIS at: ${makensis}`);

const templatePath = path.join(__dirname, 'nsis-template.nsi');
const templateBase = fs.readFileSync(templatePath, 'utf8');
const distDir = path.join(__dirname, '..', 'dist');

for (const s of SABORES) {
  if (!fs.existsSync(s.unpackedDir)) {
    console.error(`Falta ${s.unpackedDir}. Ejecuta antes el pack correspondiente (npm run dist).`);
    process.exit(1);
  }
  const estimatedSizeKb = Math.ceil(getDirSize(s.unpackedDir) / 1024);
  const replacements = {
    '{{PRODUCT_NAME}}': 'Inventario Banda',
    '{{PRODUCT_FILENAME}}': 'Inventario Banda',
    '{{INSTALLER_NAME}}': s.installerName,
    '{{INSTALL_SUBDIR}}': s.subdir,
    '{{APP_FILENAME}}': 'Inventario Banda',
    '{{APP_DESCRIPTION}}': 'Inventario Banda de Musica - App de escritorio Windows',
    '{{VERSION}}': version,
    '{{APP_ID}}': s.appId,
    '{{APP_UNPACKED_DIR}}': s.unpackedDir.replace(/\\/g, '\\\\'),
    '{{ESTIMATED_SIZE}}': estimatedSizeKb.toString(),
    '{{BUILD_RESOURCES_DIR}}': path.join(__dirname, '..', 'build').replace(/\\/g, '\\\\'),
    '{{PROJECT_DIR}}': path.join(__dirname, '..').replace(/\\/g, '\\\\'),
  };
  let template = templateBase;
  Object.entries(replacements).forEach(([key, value]) => {
    template = template.replace(new RegExp(key, 'g'), value);
  });
  // Sin definir: sin marcador pendiente
  const pendientes = template.match(/\{\{[A-Z_]+\}\}/g);
  if (pendientes) { console.error(`Marcadores sin sustituir en ${s.id}:`, [...new Set(pendientes)].join(", ")); process.exit(1); }
  fs.writeFileSync(s.nsiOut, template);
  console.log(`[${s.id}] script: ${s.nsiOut} (${estimatedSizeKb} KB)`);
  execSync(`"${makensis}" ${s.defines} "${s.nsiOut}"`, { stdio: 'inherit' });
  const srcInstaller = path.join(__dirname, s.installerName);
  const destInstaller = path.join(distDir, s.installerName);
  if (fs.existsSync(srcInstaller)) {
    fs.copyFileSync(srcInstaller, destInstaller);
    fs.unlinkSync(srcInstaller);
    console.log(`[${s.id}] copiado a: ${destInstaller}`);
  } else {
    console.error(`[${s.id}] no se generó ${srcInstaller}`);
    process.exit(1);
  }
}

// Kit de instalación sin comandos: scripts + hoja de ruta junto a los Setup
for (const f of ["activar-servidor.bat", "desactivar-servidor.bat", "configurar-cliente.bat", "LEEME-INSTALACION.txt", "PUBLICAR-ACTUALIZACIONES.md"]) {
  const src = path.join(__dirname, '..', f);
  if (fs.existsSync(src)) {
    fs.copyFileSync(src, path.join(distDir, f));
    console.log(`Kit copiado: ${f}`);
  } else {
    console.log(`AVISO: no encontrado ${f}`);
  }
}

console.log('Installers created successfully!');
