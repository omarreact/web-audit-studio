// Generates focused HTML entry points from the unchanged full Studio template.
const fs=require("node:fs"),path=require("node:path");
const root=path.resolve(__dirname,"..");
const modes=[
  [
    "website-audit",
    "Website Audit",
    "Scan a permitted website and review detected technology, accessibility and metadata findings.",
    "audit"
  ],
  [
    "ai-analysis",
    "AI Website Intelligence",
    "Analyze a captured site and export evidence-based intelligence.",
    "analysis"
  ],
  [
    "website-editor",
    "Website Editor",
    "Inspect, edit and preview captured website files.",
    "editor"
  ],
  [
    "html-converter",
    "HTML / CSS Converter",
    "Create a sanitized static HTML archive from captured content.",
    "html"
  ],
  [
    "wordpress-converter",
    "WordPress FSE Converter",
    "Generate experimental editable WordPress block-theme output.",
    "wordpress"
  ],
  [
    "nextjs-converter",
    "Next.js Converter",
    "Generate an experimental Next.js App Router static export.",
    "next"
  ],
  [
    "website-export",
    "Website Export",
    "Download captured assets, reports and available archive formats.",
    "export"
  ]
];
function generate(source,entry){
  const [slug,title,description,mode]=entry;
  return source.replace('<html lang="en" class="dark">',`<html lang="en" class="dark" data-tool="${mode}">`)
    .replace('<title>Web Audit Studio — Full Workspace</title>',`<title>${title} | Web Audit Studio</title>`)
    .replace('<link rel="stylesheet" href="assets/app.css">','<link rel="stylesheet" href="assets/app.css">\n<link rel="stylesheet" href="assets/tool-pages.css">')
    .replace('Web Audit Studio <span class="text-sky-400">/ Full Workspace</span>',`Web Audit Studio <span class="text-sky-400">/ ${title}</span>`)
    .replace('Public frontend reconnaissance · offline exports · editable workspace',description)
    .replace('<main class="max-w-[1920px] mx-auto p-3 md:p-5 space-y-4">',`<main class="max-w-[1920px] mx-auto p-3 md:p-5 space-y-4">\n<p class="tool-note">Load a permitted website, demo or authorized ZIP on this page. Each page has its own in-memory session; transfer captures via ZIP rather than expecting unsaved edits to follow links.</p>`)
    .replace('<div class="grid lg:grid-cols-[1fr_350px] gap-4">','<div id="toolStack" class="grid lg:grid-cols-[1fr_350px] gap-4">')
    .replace('<section class="surface rounded-xl overflow-hidden"><div class="px-4 py-3','<section id="toolWorkspace" class="surface rounded-xl overflow-hidden"><div class="px-4 py-3')
    .replace('<section class="surface rounded-xl p-4 md:p-5"><div class="flex justify-between gap-3 flex-wrap items-start">','<section id="toolExports" class="surface rounded-xl p-4 md:p-5"><div class="flex justify-between gap-3 flex-wrap items-start">')
    .replace('<script src="assets/app.js" defer></script>','<script src="assets/app.js" defer></script>\n<script src="assets/tool-pages.js" defer></script>');
}
const source=fs.readFileSync(path.join(root,"studio.html"),"utf8");
for(const entry of modes){const target=path.join(root,entry[0]+".html"), expected=generate(source,entry);if(process.argv.includes("--check")){if(fs.readFileSync(target,"utf8")!==expected)throw Error("Stale tool page: "+target);}else fs.writeFileSync(target,expected);}
console.log("Focused tool pages: "+modes.length);
