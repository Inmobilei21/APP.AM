// Vídeo vertical (reel) con la imagen de ProPymes Asesores: portada, diapositivas y cierre, unidas con fundidos.
// SVG → PNG con resvg (tipografía Inter incluida, el servidor no trae fuentes) → MP4 H.264 con ffmpeg (ffmpeg-static).
"use strict";
const fs = require("fs");
const path = require("path");
const os = require("os");
const { execFile } = require("child_process");
const { Resvg } = require("@resvg/resvg-js");
const ffmpeg = require("ffmpeg-static");

const W = 1080, H = 1920;
const FUENTES = path.dirname(require.resolve("@expo-google-fonts/inter/package.json"));
const fontFiles = ["Inter_400Regular.ttf", "Inter_600SemiBold.ttf", "Inter_800ExtraBold.ttf"].map(f => path.join(FUENTES, f));
const MARCA = "data:image/png;base64," + fs.readFileSync(path.join(__dirname, "pp-marca.png")).toString("base64");
const C = { marino: "#07213d", marino2: "#123b66", dorado: "#c9a46e", arena: "#e9d6b6", blanco: "#ffffff", gris: "#c9d6e6" };

const esc = s => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
// Corte de líneas aproximado por anchura media de carácter (Inter): suficiente para titulares y frases cortas.
function lineas(texto, tam, ancho, factor = 0.54) {
  const max = Math.max(8, Math.floor(ancho / (tam * factor))), out = [];
  for (const parrafo of String(texto || "").split(/\n+/)) {
    let l = "";
    for (const p of parrafo.split(/\s+/).filter(Boolean)) {
      if ((l + " " + p).trim().length > max && l) { out.push(l); l = p; } else l = (l + " " + p).trim();
    }
    if (l) out.push(l);
  }
  return out;
}
const bloque = (texto, { x, y, tam, peso = 400, color = C.blanco, ancho = W - 2 * x, alto = 1.22, factor, anchor = "start", maxLineas = 9 }) => {
  const ls = lineas(texto, tam, ancho, factor ?? (peso >= 700 ? 0.56 : 0.47)).slice(0, maxLineas);
  return { svg: ls.map((l, i) => `<text x="${x}" y="${y + i * tam * alto}" font-family="Inter" font-size="${tam}" font-weight="${peso}" fill="${color}" text-anchor="${anchor}">${esc(l)}</text>`).join(""), alto: ls.length * tam * alto };
};
function fondo(variante = 0) {
  return `<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${C.marino}"/><stop offset=".65" stop-color="#0d2e52"/><stop offset="1" stop-color="${C.marino2}"/></linearGradient>
    <radialGradient id="r" cx="1" cy="0" r="1"><stop offset="0" stop-color="#1d4e80" stop-opacity=".9"/><stop offset=".6" stop-color="#1d4e80" stop-opacity="0"/></radialGradient></defs>
    <rect width="${W}" height="${H}" fill="url(#g)"/><rect width="${W}" height="${H}" fill="url(#r)"/>
    <image href="${MARCA}" x="${variante % 2 ? -140 : 520}" y="${variante % 2 ? 1180 : 1150}" width="720" height="720" opacity=".07" transform="rotate(${variante % 2 ? 8 : -8} ${variante % 2 ? 220 : 880} 1510)"/>`;
}
const cabecera = (n, total) => `<image href="${MARCA}" x="80" y="96" width="78" height="78"/>
  <text x="176" y="128" font-family="Inter" font-size="30" font-weight="800" fill="${C.blanco}" letter-spacing="4">PROPYMES</text>
  <text x="176" y="164" font-family="Inter" font-size="22" font-weight="600" fill="${C.dorado}" letter-spacing="5">ASESORES LEGALES</text>
  ${total ? `<text x="${W - 80}" y="140" font-family="Inter" font-size="28" font-weight="600" fill="${C.gris}" text-anchor="end">${n}/${total}</text>` : ""}`;
const pie = `<rect x="80" y="${H - 190}" width="${W - 160}" height="2" fill="${C.dorado}" opacity=".5"/>
  <text x="80" y="${H - 128}" font-family="Inter" font-size="30" font-weight="600" fill="${C.arena}">propymesasesores.es</text>
  <text x="${W - 80}" y="${H - 128}" font-family="Inter" font-size="30" font-weight="600" fill="${C.arena}" text-anchor="end">Jaén</text>`;

// guion: { gancho, subtitulo, diapositivas: [{ titulo, texto }], cierre: { titulo, texto } }
function diapositivas(guion) {
  const ds = (guion.diapositivas || []).slice(0, 6), total = ds.length, out = [];
  // Portada
  {
    const t = bloque(guion.gancho, { x: 80, y: 760, tam: 92, peso: 800, alto: 1.12, maxLineas: 6 });
    const s = guion.subtitulo ? bloque(guion.subtitulo, { x: 80, y: 760 + t.alto + 50, tam: 44, peso: 400, color: C.gris, maxLineas: 4 }) : { svg: "" };
    out.push(`${fondo(0)}${cabecera()}<rect x="80" y="610" width="120" height="10" rx="5" fill="${C.dorado}"/>${t.svg}${s.svg}
      <text x="80" y="${H - 300}" font-family="Inter" font-size="34" font-weight="600" fill="${C.dorado}">Te lo contamos en un minuto ›</text>${pie}`);
  }
  ds.forEach((d, i) => {
    const num = `<text x="80" y="560" font-family="Inter" font-size="150" font-weight="800" fill="${C.dorado}" opacity=".9">${String(i + 1).padStart(2, "0")}</text>`;
    const t = bloque(d.titulo, { x: 80, y: 720, tam: 70, peso: 800, alto: 1.14, maxLineas: 4 });
    const x = bloque(d.texto, { x: 80, y: 720 + t.alto + 60, tam: 46, peso: 400, color: "#e6edf6", alto: 1.4, maxLineas: 9 });
    out.push(`${fondo(i + 1)}${cabecera(i + 1, total)}${num}${t.svg}${x.svg}${pie}`);
  });
  // Cierre
  {
    const c = guion.cierre || {};
    const t = bloque(c.titulo || "¿Te ayudamos?", { x: 80, y: 760, tam: 84, peso: 800, alto: 1.12, maxLineas: 4 });
    const x = bloque(c.texto || "Pide tu primera consulta en propymesasesores.es", { x: 80, y: 760 + t.alto + 50, tam: 46, color: C.gris, alto: 1.4, maxLineas: 5 });
    out.push(`${fondo(9)}${cabecera()}<image href="${MARCA}" x="80" y="430" width="200" height="200"/>${t.svg}${x.svg}
      <rect x="80" y="${H - 420}" width="${W - 160}" height="120" rx="60" fill="${C.dorado}"/>
      <text x="${W / 2}" y="${H - 343}" font-family="Inter" font-size="40" font-weight="800" fill="${C.marino}" text-anchor="middle">Escríbenos · propymesasesores.es</text>${pie}`);
  }
  return out.map(cuerpo => `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">${cuerpo}</svg>`);
}
const png = svg => new Resvg(svg, { fitTo: { mode: "width", value: W }, font: { fontFiles, loadSystemFonts: false, defaultFontFamily: "Inter" } }).render().asPng();
const correr = args => new Promise((ok, ko) => execFile(ffmpeg, args, { maxBuffer: 20 * 1024 * 1024 }, (e, so, se) => e ? ko(new Error((se || e.message).toString().split("\n").slice(-4).join(" "))) : ok()));

// Genera el MP4 y la portada (JPG) en destino/<base>.mp4 y destino/<base>.jpg. Devuelve la duración en segundos.
async function generarVideo(guion, destino, base) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "reel-"));
  try {
    const svgs = diapositivas(guion), F = 0.6;
    const dur = svgs.map((_, i) => i === 0 ? 3.6 : i === svgs.length - 1 ? 4.2 : 5);
    svgs.forEach((s, i) => fs.writeFileSync(path.join(tmp, `d${i}.png`), png(s)));
    fs.mkdirSync(destino, { recursive: true });
    fs.copyFileSync(path.join(tmp, "d0.png"), path.join(tmp, "portada.png"));
    const args = ["-y"];
    svgs.forEach((_, i) => args.push("-loop", "1", "-t", String(dur[i] + F), "-framerate", "30", "-i", path.join(tmp, `d${i}.png`)));
    args.push("-f", "lavfi", "-t", String(dur.reduce((a, b) => a + b, 0) + F), "-i", "anullsrc=channel_layout=stereo:sample_rate=44100");
    let filtro = svgs.map((_, i) => `[${i}:v]scale=${W}:${H},setsar=1,format=yuv420p,fps=30[v${i}]`).join(";"), ant = "v0", t = 0;
    for (let i = 1; i < svgs.length; i++) { t += dur[i - 1]; filtro += `;[${ant}][v${i}]xfade=transition=fade:duration=${F}:offset=${t.toFixed(2)}[x${i}]`; ant = `x${i}`; }
    args.push("-filter_complex", filtro, "-map", `[${ant}]`, "-map", `${svgs.length}:a`, "-shortest",
      "-c:v", "libx264", "-preset", "medium", "-crf", "20", "-pix_fmt", "yuv420p", "-profile:v", "high", "-r", "30",
      "-c:a", "aac", "-b:a", "128k", "-movflags", "+faststart", path.join(destino, `${base}.mp4`));
    await correr(args);
    await correr(["-y", "-i", path.join(tmp, "portada.png"), "-q:v", "3", path.join(destino, `${base}.jpg`)]);
    return Math.round(dur.reduce((a, b) => a + b, 0));
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
}
// Vista previa de una diapositiva (PNG) sin generar el vídeo.
const vistaPrevia = (guion, i = 0) => png(diapositivas(guion)[i] || diapositivas(guion)[0]);

module.exports = { generarVideo, vistaPrevia };
