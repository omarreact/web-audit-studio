// Syntax-checks every first-party JavaScript file (no bundler, so node --check is the compiler gate).
const {execFileSync}=require('node:child_process');
const fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'..');
const dirs=['assets','siteforge','cloudflare','cloudflare/site-save','cloudflare/site-save/src','tools','tests','extension'];
let n=0;
for(const dir of dirs)for(const f of fs.readdirSync(path.join(root,dir))){
  if(!/\.(c|m)?js$/.test(f)||f==='tailwind.css')continue;
  execFileSync(process.execPath,['--check',path.join(dir,f)],{cwd:root,stdio:'inherit'});n++;
}
console.log(`PASS: ${n} JavaScript files parse`);
