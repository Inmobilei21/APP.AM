// Portada en PNG (1200×630) de los artículos del blog de ProPymes que no tienen foto.
// La web guarda la imagen para los datos estructurados (Google solo acepta JPG, PNG o WebP) y para compartir.
// GET /api/web/portada.png?titulo=…  (pública; mismo diseño que la portada SVG de la web)
"use strict";
const crypto = require("crypto");

module.exports = function createPortadaWeb() {
  let Resvg = null; try { ({ Resvg } = require("@resvg/resvg-js")); } catch {}
  const FUENTES = ["Inter_400Regular.ttf", "Inter_700Bold.ttf"].map(f => { try { return require.resolve(`@expo-google-fonts/inter/${f}`); } catch { return ""; } }).filter(Boolean);
  const cache = new Map();
  const escX = s => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  function svg(titulo) {
    const palabras = String(titulo).split(/\s+/).filter(Boolean), lineas = [];
    for (const w of palabras) { const u = lineas[lineas.length - 1]; if (u && (u + " " + w).length <= 24) lineas[lineas.length - 1] = u + " " + w; else lineas.push(w); }
    const l = lineas.slice(0, 4), tam = l.length > 3 ? 54 : 62, y0 = 315 - ((l.length - 1) * tam * 1.15) / 2;
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 630" width="1200" height="630">
<defs><linearGradient id="f" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#14345c"/><stop offset="1" stop-color="#07213d"/></linearGradient></defs>
<rect width="1200" height="630" fill="url(#f)"/><circle cx="1080" cy="560" r="300" fill="#c9a46e" opacity=".08"/><circle cx="1140" cy="80" r="160" fill="#c9a46e" opacity=".06"/>
<rect x="160" y="${y0 - tam - 34}" width="70" height="6" rx="3" fill="#c9a46e"/>
<text x="160" y="${y0 - tam - 50}" font-family="Inter" font-size="22" font-weight="700" letter-spacing="5" fill="#c9a46e">BLOG · PROPYMES ASESORES</text>
${l.map((t, i) => `<text x="160" y="${y0 + i * tam * 1.15}" font-family="Inter" font-weight="700" font-size="${tam}" fill="#ffffff">${escX(t)}</text>`).join("\n")}
<text x="160" y="560" font-family="Inter" font-size="22" fill="#dcc39a">www.propymesasesores.es · Jaén</text></svg>`;
  }
  return function handle(req, res, requestPath) {
    if (requestPath !== "/api/web/portada.png" || req.method !== "GET") return false;
    const titulo = String(new URL(req.url, "http://localhost").searchParams.get("titulo") || "").trim().slice(0, 160);
    if (!titulo || !Resvg) { res.writeHead(titulo ? 503 : 400, { "Content-Type": "text/plain; charset=utf-8" }); res.end("No disponible"); return true; }
    const clave = crypto.createHash("sha1").update(titulo).digest("hex");
    let png = cache.get(clave);
    if (!png) {
      png = new Resvg(svg(titulo), { font: { fontFiles: FUENTES, loadSystemFonts: false, defaultFontFamily: "Inter" } }).render().asPng();
      if (cache.size > 200) cache.clear();
      cache.set(clave, png);
    }
    res.writeHead(200, { "Content-Type": "image/png", "Content-Length": png.length, "Cache-Control": "public, max-age=86400" });
    res.end(png); return true;
  };
};
