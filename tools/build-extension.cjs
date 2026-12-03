// Copies the shared engine into extension/lib and writes extension/files.json (the file list the website
// uses to package the extension ZIP). Run with --check in CI to fail on stale copies.
const fs = require('node:fs'), path = require('node:path');
const root = path.resolve(__dirname, '..'), ext = path.join(root, 'extension');
const copies = { 'lib/mirror-core.js': 'assets/mirror-core.js', 'lib/offline-shim.js': 'assets/offline-shim.js', 'lib/jszip.min.js': 'vendor/jszip.min.js' };
const check = process.argv.includes('--check');
for (const [to, from] of Object.entries(copies)) {
  const want = fs.readFileSync(path.join(root, from));
  const target = path.join(ext, to);
  if (check) { if (!fs.existsSync(target) || !fs.readFileSync(target).equals(want)) throw Error('extension/' + to + ' is stale; run npm run build'); }
  else { fs.mkdirSync(path.dirname(target), { recursive: true }); fs.writeFileSync(target, want); }
}
const walk = dir => fs.readdirSync(dir, { withFileTypes: true }).flatMap(d => d.isDirectory() ? walk(path.join(dir, d.name)) : [path.join(dir, d.name)]);
const files = walk(ext).map(f => path.relative(ext, f).split(path.sep).join('/')).filter(f => f !== 'files.json').sort();
const list = JSON.stringify({ files }, null, 2) + '\n';
const listPath = path.join(ext, 'files.json');
if (check) { if (!fs.existsSync(listPath) || fs.readFileSync(listPath, 'utf8') !== list) throw Error('extension/files.json is stale; run npm run build'); console.log('PASS: extension bundle is current'); }
else { fs.writeFileSync(listPath, list); console.log('Updated extension (' + files.length + ' files)'); }
