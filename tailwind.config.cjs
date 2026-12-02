/** Compiled replacement for the former Tailwind Play CDN runtime (not for production use). */
module.exports = {
  darkMode: 'class',
  content: ['./studio.html', './assets/app.js', './assets/tool-pages.js', './assets/ai-intelligence.js', './assets/html-converter.js', './assets/organized-export.js', './tools/build-tool-pages.cjs'],
  theme: { extend: { colors: { ink: '#0a101b', panel: '#111b2b', border: '#27354a', accent: '#38bdf8' } } },
  plugins: []
};
