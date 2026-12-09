const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

// Read package.json
const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8'));

// Get version
const version = pkg.version;

// Get unpacked app directory
const unpackedDir = path.join(__dirname, '..', 'dist', 'win-unpacked');
if (!fs.existsSync(unpackedDir)) {
  console.error('Unpacked app directory not found. Run "npm run pack" first.');
  process.exit(1);
}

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

const estimatedSizeKb = Math.ceil(getDirSize(unpackedDir) / 1024);

// Read template
const templatePath = path.join(__dirname, 'nsis-template.nsi');
let template = fs.readFileSync(templatePath, 'utf8');

// Replace placeholders
const replacements = {
  '{{PRODUCT_NAME}}': 'Inventario Banda',
  '{{PRODUCT_FILENAME}}': 'Inventario Banda',
  '{{APP_FILENAME}}': 'Inventario Banda',
  '{{APP_DESCRIPTION}}': 'Inventario Banda de Musica - App de escritorio Windows',
  '{{VERSION}}': version,
  '{{APP_ID}}': 'com.banda.inventario',
  '{{APP_UNPACKED_DIR}}': unpackedDir.replace(/\\/g, '\\\\'),
  '{{ESTIMATED_SIZE}}': estimatedSizeKb.toString(),
  '{{BUILD_RESOURCES_DIR}}': path.join(__dirname, '..', 'build').replace(/\\/g, '\\\\'),
  '{{PROJECT_DIR}}': path.join(__dirname, '..').replace(/\\/g, '\\\\'),
};

Object.entries(replacements).forEach(([key, value]) => {
  template = template.replace(new RegExp(key, 'g'), value);
});

// Write generated script
const outputPath = path.join(__dirname, 'installer-generated.nsi');
fs.writeFileSync(outputPath, template);
console.log(`Generated NSIS script: ${outputPath}`);
console.log(`Estimated size: ${estimatedSizeKb} KB`);

// Run makensis directly with the generated script
const nsisPath = path.join(process.env.LOCALAPPDATA, 'electron-builder', 'Cache', 'nsis', 'nsis-3.0.4.1', 'Bin', 'makensis.exe');
if (!fs.existsSync(nsisPath)) {
  // Try to find makensis
  const possiblePaths = [
    path.join(process.env.ProgramFiles, 'NSIS', 'makensis.exe'),
    path.join(process.env.ProgramFiles, 'NSIS', 'Bin', 'makensis.exe'),
    path.join(process.env['ProgramFiles(x86)'], 'NSIS', 'makensis.exe'),
  ];
  for (const p of possiblePaths) {
    if (fs.existsSync(p)) {
      console.log(`Using NSIS at: ${p}`);
      execSync(`"${p}" "${outputPath}"`, { stdio: 'inherit' });
      console.log('Installer created successfully!');
      return;
    }
  }
  console.error('makensis.exe not found');
  process.exit(1);
}

console.log(`Using NSIS at: ${nsisPath}`);
execSync(`"${nsisPath}" "${outputPath}"`, { stdio: 'inherit' });

// Copy installer to dist folder
const distDir = path.join(__dirname, '..', 'dist');
const installerName = `Inventario Banda Setup ${version}.exe`;
const srcInstaller = path.join(__dirname, installerName);
const destInstaller = path.join(distDir, installerName);
if (fs.existsSync(srcInstaller)) {
  fs.copyFileSync(srcInstaller, destInstaller);
  console.log(`Installer copied to: ${destInstaller}`);
} else {
  console.log(`Note: Installer created at ${srcInstaller}`);
}

// Kit de instalación sin comandos: scripts + hoja de ruta junto al Setup
for (const f of ["activar-servidor.bat", "desactivar-servidor.bat", "configurar-cliente.bat", "LEEME-INSTALACION.txt"]) {
  const src = path.join(__dirname, '..', f);
  if (fs.existsSync(src)) {
    fs.copyFileSync(src, path.join(distDir, f));
    console.log(`Kit copiado: ${f}`);
  } else {
    console.log(`AVISO: no encontrado ${f}`);
  }
}

console.log('Installer created successfully!');