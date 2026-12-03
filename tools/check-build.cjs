// Fails when generated files (compiled CSS, focused tool pages, portable build) are stale.
const {execFileSync}=require('node:child_process');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const root=path.resolve(__dirname,'..');
const tmp=path.join(os.tmpdir(),'web-audit-tailwind-check.css');
const cli=path.join(root,'node_modules','.bin','tailwindcss');
execFileSync(cli,['-c','tailwind.config.cjs','-i','assets/tailwind.src.css','-o',tmp,'--minify'],{cwd:root,stdio:'pipe'});
if(fs.readFileSync(tmp,'utf8')!==fs.readFileSync(path.join(root,'assets/tailwind.css'),'utf8'))
  throw Error('assets/tailwind.css is stale; run npm run build');
console.log('PASS: compiled Tailwind CSS matches source');
execFileSync(process.execPath,['tools/build-tool-pages.cjs','--check'],{cwd:root,stdio:'inherit'});
execFileSync(process.execPath,['tools/build-single-file.cjs','--check'],{cwd:root,stdio:'inherit'});
execFileSync(process.execPath,['tools/build-extension.cjs','--check'],{cwd:root,stdio:'inherit'});
