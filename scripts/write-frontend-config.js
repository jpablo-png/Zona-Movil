const fs = require('node:fs');
const path = require('node:path');

const apiUrl = String(process.env.VITE_API_URL || '').trim().replace(/\/$/, '');
if (apiUrl && !/^https:\/\//i.test(apiUrl)) {
  throw new Error('VITE_API_URL debe ser una URL HTTPS del backend (o dejarse vacía para mismo origen).');
}
const output = `// Configuración pública del frontend. No incluir claves privadas.\nwindow.ZONA_MOVIL_API_URL = ${JSON.stringify(apiUrl)};\n`;
const target = path.join(__dirname, '..', 'frontend', 'public', 'config.js');
fs.mkdirSync(path.dirname(target), { recursive: true });
fs.writeFileSync(target, output, 'utf8');
console.log(`Configuración frontend escrita. API: ${apiUrl || 'mismo origen'}`);
