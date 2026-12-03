// Documentos para firmar: desde Gestión › Firmas el despacho envía a un cliente un documento importante
// (p. ej. la autorización para usar su certificado de firma digital). El cliente lo ve en la app de ProPymes
// con un aviso (triángulo rojo), lo lee, firma con el dedo y se lleva la copia firmada en PDF.
// El PDF firmado se guarda también en su carpeta del servidor: CLIENTES/<cliente>/DOCUMENTOS FIRMADOS.
"use strict";
const fs = require("fs");
const path = require("path");
const zlib = require("zlib");
const crypto = require("crypto");

const PLANTILLAS = [
  {
    id: "autorizacion-firma",
    titulo: "Autorización para el uso del certificado de firma digital",
    texto: `{empresa}, con NIF {nif}, representada por {administrador}{administradorNifTexto}, AUTORIZA a PROPYMES ASESORES a utilizar el certificado electrónico de firma digital de la empresa, custodiado por el despacho, exclusivamente para las actuaciones que se indican a continuación y siempre dentro del encargo profesional.

EL DESPACHO PODRÁ
- Presentar declaraciones y autoliquidaciones tributarias ante la Agencia Tributaria, la Hacienda autonómica y los ayuntamientos.
- Presentar las cuentas anuales y la legalización de libros en el Registro Mercantil.
- Consultar y descargar las notificaciones electrónicas (DEHú, Agencia Tributaria, Seguridad Social) e informar de ellas al cliente.
- Solicitar certificados: de estar al corriente de obligaciones, censales, de situación y similares.
- Presentar escritos, alegaciones y recursos en procedimientos tributarios acordados previamente con el cliente.
- Realizar los trámites laborales y de Seguridad Social encargados (Sistema RED, Contrat@, Certific@).

EL DESPACHO NO PODRÁ
- Firmar contratos, préstamos, avales ni ningún documento que obligue al cliente frente a terceros.
- Realizar operaciones bancarias ni disponer de fondos del cliente.
- Solicitar aplazamientos o fraccionamientos de deudas sin el consentimiento expreso del cliente.
- Cambiar datos bancarios, domicilio fiscal o representantes sin autorización previa.
- Ceder el certificado a terceros ni utilizarlo fuera del encargo profesional.

VIGENCIA Y REVOCACIÓN
Esta autorización tiene vigencia indefinida mientras dure la relación profesional y puede revocarse en cualquier momento por escrito o desde la app. El despacho custodiará el certificado con las medidas de seguridad adecuadas y tratará los datos conforme a la normativa de protección de datos.

Fecha: {fecha}.`
  },
  { id: "en-blanco", titulo: "", texto: "" }
];

module.exports = function createFirmasDocs({ dataDirectory, json, readJson, requireUser, loadMetadata, davRequest, push, adminIds }) {
  const archivo = path.join(dataDirectory, "firmas-docs.json"), firmaDespachoArchivo = path.join(dataDirectory, "firma-despacho.png");
  const cargar = () => { try { const d = JSON.parse(fs.readFileSync(archivo, "utf8")); return Array.isArray(d) ? d : []; } catch { return []; } };
  const guardar = l => { fs.writeFileSync(archivo + ".tmp", JSON.stringify(l)); fs.renameSync(archivo + ".tmp", archivo); };
  const firmaDespacho = () => { try { return "data:image/png;base64," + fs.readFileSync(firmaDespachoArchivo).toString("base64"); } catch { return ""; } };
  const esCliente = u => u.role === "cliente";
  const carpetaDe = u => String(u.id).slice(7);
  const fechaLarga = d => new Intl.DateTimeFormat("es-ES", { day: "numeric", month: "long", year: "numeric", timeZone: "Europe/Madrid" }).format(d);
  const fechaHora = d => new Intl.DateTimeFormat("es-ES", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Madrid" }).format(d);
  const pngValido = v => typeof v === "string" && /^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(v) && v.length < 1.5e6;

  function datosCliente(carpeta) {
    const c = (loadMetadata().clients || []).find(x => x.id === carpeta || x.name === carpeta) || {};
    const juridica = c.personType === "juridica" || /\b(S\.?L\.?|S\.?A\.?|SLU|SLP|C\.?B\.?)\b/i.test(carpeta);
    const empresa = String(c.name || c.id || carpeta).trim();
    const administrador = String(juridica ? (c.representative || c.administrators || "") : (c.representative || empresa)).trim();
    return { empresa, nif: String(c.cif || "").toUpperCase(), administrador, administradorNif: String(c.representativeNif || "").toUpperCase(), juridica };
  }
  function rellenar(texto, f) {
    return String(texto).replace(/\{empresa\}/g, f.empresa).replace(/\{nif\}/g, f.nif || "_________")
      .replace(/\{administrador\}/g, f.administrador || "su administrador")
      .replace(/\{administradorNifTexto\}/g, f.administradorNif ? `, con NIF ${f.administradorNif}` : "")
      .replace(/\{administradorNif\}/g, f.administradorNif || "").replace(/\{fecha\}/g, fechaLarga(new Date()));
  }
  const resumen = d => ({ id: d.id, carpeta: d.carpeta, titulo: d.titulo, importante: !!d.importante, estado: d.estado, creado: d.creado, creadoPor: d.creadoPor, firmadoEn: d.firmadoEn || "", firmante: d.firmante, guardadoEn: d.guardadoEn || "" });

  // ---------- PDF: la página se dibuja en SVG, se pasa a imagen con resvg y se mete en un PDF ----------
  let Resvg = null; try { ({ Resvg } = require("@resvg/resvg-js")); } catch {}
  const FUENTES = ["Inter_400Regular.ttf", "Inter_600SemiBold.ttf", "Inter_700Bold.ttf"].map(f => { try { return require.resolve(`@expo-google-fonts/inter/${f}`); } catch { return ""; } }).filter(Boolean);
  const xml = v => String(v ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  function partir(texto, max) {
    const out = [];
    for (const parrafo of String(texto).split("\n")) {
      if (!parrafo.trim()) { out.push(""); continue; }
      const vineta = /^\s*-\s+/.test(parrafo), palabras = parrafo.replace(/^\s*-\s+/, "").split(/\s+/);
      let linea = "", primera = true;
      const ancho = max - (vineta ? 3 : 0);
      for (const p of palabras) {
        if ((linea + " " + p).trim().length > ancho && linea) { out.push({ t: linea, vineta, primera }); linea = p; primera = false; }
        else linea = (linea + " " + p).trim();
      }
      if (linea) out.push({ t: linea, vineta, primera });
    }
    return out;
  }
  function paginasSvg(d) {
    const W = 1240, H = 1754, M = 110, cuerpo = 22, alto = 32, max = Math.floor((W - 2 * M) / (cuerpo * 0.5));
    const lineas = partir(d.texto, max), paginas = [];
    let y, svg;
    const nueva = () => {
      if (svg) paginas.push(svg);
      svg = [`<rect width="${W}" height="${H}" fill="#fff"/>`, `<rect x="0" y="0" width="${W}" height="14" fill="#07213d"/>`,
        `<text x="${M}" y="100" font-family="Inter" font-weight="700" font-size="22" fill="#b08a55" letter-spacing="4">PROPYMES ASESORES</text>`];
      y = 140;
      if (!paginas.length) {
        for (const l of partir(d.titulo.toUpperCase(), Math.floor((W - 2 * M) / (34 * 0.6)))) { if (l) { svg.push(`<text x="${M}" y="${y + 34}" font-family="Inter" font-weight="700" font-size="34" fill="#07213d">${xml(l.t)}</text>`); y += 48; } }
        svg.push(`<rect x="${M}" y="${y + 18}" width="90" height="4" fill="#c9a46e"/>`); y += 60;
      }
    };
    nueva();
    for (const l of lineas) {
      if (y > H - 150) nueva();
      if (!l) { y += alto * 0.6; continue; }
      const titulo = !l.vineta && l.t === l.t.toUpperCase() && /[A-ZÁÉÍÓÚÑ]{4}/.test(l.t);
      if (titulo) y += 10;
      const x = M + (l.vineta ? 34 : 0);
      if (l.vineta && l.primera) svg.push(`<circle cx="${M + 12}" cy="${y + alto / 2 + 4}" r="5" fill="#c9a46e"/>`);
      svg.push(`<text x="${x}" y="${y + cuerpo + 6}" font-family="Inter" font-weight="${titulo ? 700 : 400}" font-size="${titulo ? 23 : cuerpo}" fill="${titulo ? "#07213d" : "#1f2937"}"${titulo ? ' letter-spacing="1.5"' : ""}>${xml(l.t)}</text>`);
      y += alto + (titulo ? 6 : 0);
    }
    // Bloque de firmas
    if (y > H - 360) nueva();
    y += 42;
    const bw = (W - 2 * M - 40) / 2, bh = 220, f = d.firmante || {};
    const caja = (x, etiqueta, img, lineasPie) => {
      svg.push(`<text x="${x}" y="${y}" font-family="Inter" font-weight="600" font-size="20" fill="#6b7280" letter-spacing="2">${xml(etiqueta)}</text>`);
      svg.push(`<rect x="${x}" y="${y + 16}" width="${bw}" height="${bh}" rx="18" fill="#fbfaf7" stroke="#e5ddd0" stroke-width="2"/>`);
      if (img) svg.push(`<image x="${x + 20}" y="${y + 30}" width="${bw - 40}" height="${bh - 110}" preserveAspectRatio="xMidYMid meet" href="${img}"/>`);
      svg.push(`<line x1="${x + 24}" y1="${y + bh - 70}" x2="${x + bw - 24}" y2="${y + bh - 70}" stroke="#c9b99e" stroke-width="2"/>`);
      lineasPie.forEach((t, i) => svg.push(`<text x="${x + 24}" y="${y + bh - 38 + i * 28}" font-family="Inter" font-weight="${i ? 400 : 600}" font-size="${i ? 18 : 20}" fill="#07213d">${xml(t)}</text>`));
    };
    caja(M, "POR EL DESPACHO", d.firmaDespacho, ["ProPymes Asesores"]);
    caja(M + bw + 40, "POR EL CLIENTE", d.firmaCliente, f.juridica ? [f.empresa, `Fdo.: ${f.administrador || ""}${f.administradorNif ? " · " + f.administradorNif : ""}`] : [f.administrador || f.empresa, f.administradorNif || f.nif || ""]);
    y += bh + 62;
    if (d.firmadoEn) svg.push(`<text x="${M}" y="${Math.min(y, H - 36)}" font-family="Inter" font-size="16" fill="#6b7280">Firmado electrónicamente en la app de ProPymes el ${xml(fechaHora(new Date(d.firmadoEn)))} · Ref. ${xml(d.id.slice(0, 8).toUpperCase())}</text>`);
    paginas.push(svg);
    return paginas.map(p => `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">${p.join("")}</svg>`);
  }
  // PNG RGBA → RGB sin filtros (lo que entiende un PDF directamente)
  function pngARgb(png) {
    let i = 8, w = 0, h = 0, tipo = 0; const idat = [];
    while (i < png.length) {
      const len = png.readUInt32BE(i), nombre = png.toString("ascii", i + 4, i + 8), datos = png.subarray(i + 8, i + 8 + len);
      if (nombre === "IHDR") { w = datos.readUInt32BE(0); h = datos.readUInt32BE(4); tipo = datos[9]; }
      else if (nombre === "IDAT") idat.push(datos);
      i += 12 + len;
    }
    const bpp = tipo === 6 ? 4 : 3, crudo = zlib.inflateSync(Buffer.concat(idat)), fila = w * bpp, out = Buffer.alloc(w * h * 3);
    let prev = Buffer.alloc(fila), p = 0;
    for (let yy = 0; yy < h; yy++) {
      const f = crudo[p++], cur = Buffer.from(crudo.subarray(p, p + fila)); p += fila;
      for (let x = 0; x < fila; x++) {
        const a = x >= bpp ? cur[x - bpp] : 0, b = prev[x], c = x >= bpp ? prev[x - bpp] : 0;
        let v = cur[x];
        if (f === 1) v += a; else if (f === 2) v += b; else if (f === 3) v += (a + b) >> 1;
        else if (f === 4) { const pa = Math.abs(b - c), pb = Math.abs(a - c), pc = Math.abs(a + b - 2 * c); v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
        cur[x] = v & 255;
      }
      for (let x = 0; x < w; x++) { const o = (yy * w + x) * 3; out[o] = cur[x * bpp]; out[o + 1] = cur[x * bpp + 1]; out[o + 2] = cur[x * bpp + 2]; }
      prev = cur;
    }
    return { w, h, rgb: zlib.deflateSync(out, { level: 9 }) };
  }
  function crearPdf(d) {
    if (!Resvg) throw new Error("No se puede generar el PDF en este servidor.");
    const imgs = paginasSvg(d).map(svg => pngARgb(new Resvg(svg, { fitTo: { mode: "zoom", value: 2 }, background: "#ffffff", font: { fontFiles: FUENTES, loadSystemFonts: false, defaultFontFamily: "Inter" } }).render().asPng()));
    const objetos = [], n = imgs.length;
    objetos[1] = "<< /Type /Catalog /Pages 2 0 R >>";
    objetos[2] = `<< /Type /Pages /Count ${n} /Kids [${imgs.map((_, k) => `${3 + k * 3} 0 R`).join(" ")}] >>`;
    const partes = [];
    imgs.forEach((im, k) => {
      const pag = 3 + k * 3, cont = pag + 1, img = pag + 2, flujo = "q 595.28 0 0 841.89 0 0 cm /Im0 Do Q";
      objetos[pag] = `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595.28 841.89] /Resources << /XObject << /Im0 ${img} 0 R >> >> /Contents ${cont} 0 R >>`;
      objetos[cont] = `<< /Length ${flujo.length} >>\nstream\n${flujo}\nendstream`;
      objetos[img] = { cab: `<< /Type /XObject /Subtype /Image /Width ${im.w} /Height ${im.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /FlateDecode /Length ${im.rgb.length} >>\nstream\n`, datos: im.rgb };
    });
    partes.push(Buffer.from("%PDF-1.4\n%\xE2\xE3\xCF\xD3\n", "binary"));
    const offsets = []; let pos = partes[0].length;
    for (let k = 1; k < objetos.length; k++) {
      offsets[k] = pos; const o = objetos[k];
      const b = typeof o === "string" ? Buffer.from(`${k} 0 obj\n${o}\nendobj\n`, "binary") : Buffer.concat([Buffer.from(`${k} 0 obj\n${o.cab}`, "binary"), o.datos, Buffer.from("\nendstream\nendobj\n")]);
      partes.push(b); pos += b.length;
    }
    let xref = `xref\n0 ${objetos.length}\n0000000000 65535 f \n`;
    for (let k = 1; k < objetos.length; k++) xref += `${String(offsets[k]).padStart(10, "0")} 00000 n \n`;
    partes.push(Buffer.from(`${xref}trailer\n<< /Size ${objetos.length} /Root 1 0 R >>\nstartxref\n${pos}\n%%EOF\n`));
    return Buffer.concat(partes);
  }
  const nombrePdf = d => `${d.titulo.replace(/[\\/:*?"<>|]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 90)} (firmado ${new Date(d.firmadoEn).toISOString().slice(0, 10)}).pdf`;
  async function guardarEnServidor(d, pdf) {
    const carpeta = `CLIENTES/${d.carpeta}/DOCUMENTOS FIRMADOS`;
    try { await davRequest(carpeta, { method: "MKCOL" }); } catch {}
    const ruta = `${carpeta}/${nombrePdf(d)}`;
    await davRequest(ruta, { method: "PUT", headers: { "Content-Type": "application/pdf", "Content-Length": String(pdf.length) }, body: pdf });
    return ruta;
  }
  function avisarCliente(d) {
    const pp = (process.env.PP_APP_URL || "https://app.propymesasesores.es").replace(/\/+$/, ""), clave = process.env.PP_PUENTE_CLAVE;
    if (!clave) return;
    fetch(`${pp}/api/puente/avisos-clientes`, { method: "POST", headers: { "Content-Type": "application/json", "X-Clave": clave }, signal: AbortSignal.timeout(10e3),
      body: JSON.stringify({ carpeta: d.carpeta, tipo: "firmas", titulo: d.importante ? "⚠️ Documento importante para firmar" : "Tienes un documento para firmar", texto: d.titulo, url: "/#ir=firmas" }) }).catch(() => {});
  }
  function enviarPdf(res, d) {
    try {
      const pdf = crearPdf(d);
      res.writeHead(200, { "Content-Type": "application/pdf", "Content-Length": pdf.length, "Content-Disposition": `inline; filename*=UTF-8''${encodeURIComponent(d.estado === "firmado" ? nombrePdf(d) : d.titulo + ".pdf")}`, "Cache-Control": "no-store" });
      res.end(pdf);
    } catch (e) { json(res, 500, { error: e.message }); }
  }

  return function handle(req, res, requestPath) {
    if (!requestPath.startsWith("/api/firmas")) return false;
    const user = requireUser(req, res); if (!user) { req.resume(); return true; }
    const partes = requestPath.split("/").filter(Boolean), id = partes[2] && !["mias", "firma-despacho", "vista-previa"].includes(partes[2]) ? partes[2] : "";
    const docs = cargar(), d = id ? docs.find(x => x.id === id) : null;
    if (id && (!d || (esCliente(user) && d.carpeta !== carpetaDe(user)))) { req.resume(); json(res, 404, { error: "Documento no encontrado." }); return true; }

    // ----- Cliente -----
    if (requestPath === "/api/firmas/mias" && req.method === "GET") {
      if (!esCliente(user)) return json(res, 200, { pendientes: [], firmados: [] }), true;
      const mios = docs.filter(x => x.carpeta === carpetaDe(user) && x.estado !== "anulado");
      json(res, 200, { pendientes: mios.filter(x => x.estado === "pendiente").map(resumen), firmados: mios.filter(x => x.estado === "firmado").map(resumen) }); return true;
    }
    if (d && partes.length === 3 && req.method === "GET") {
      json(res, 200, { ...resumen(d), texto: d.texto, firmaDespacho: d.firmaDespacho || firmaDespacho(), firmaCliente: d.firmaCliente || "" }); return true;
    }
    if (d && partes[3] === "pdf" && req.method === "GET") { enviarPdf(res, { ...d, firmaDespacho: d.firmaDespacho || firmaDespacho() }); return true; }
    if (d && partes[3] === "firmar" && req.method === "POST") {
      if (!esCliente(user)) { req.resume(); json(res, 403, { error: "Solo el cliente puede firmar este documento." }); return true; }
      readJson(req, 2e6).then(async body => {
        if (d.estado !== "pendiente") return json(res, 409, { error: "Este documento ya está firmado." });
        if (!pngValido(body.firma)) return json(res, 400, { error: "Falta la firma." });
        if (!body.acepto) return json(res, 400, { error: "Marca que has leído y aceptas el documento." });
        const administrador = String(body.administrador || "").trim().slice(0, 120), administradorNif = String(body.administradorNif || "").trim().toUpperCase().slice(0, 20);
        if (d.firmante.juridica && !administrador) return json(res, 400, { error: "Escribe el nombre de quien firma en nombre de la empresa." });
        Object.assign(d, { estado: "firmado", firmaCliente: body.firma, firmaDespacho: firmaDespacho(), firmadoEn: new Date().toISOString(),
          firmante: { ...d.firmante, administrador: administrador || d.firmante.administrador, administradorNif: administradorNif || d.firmante.administradorNif },
          ip: String(req.headers["x-forwarded-for"] || req.socket.remoteAddress || "").split(",")[0].trim().slice(0, 60) });
        guardar(docs);
        json(res, 200, resumen(d));
        push.notify(adminIds(null), "clientes", { title: `${d.firmante.empresa} ha firmado`, body: d.titulo, url: "/", tag: `firma-${d.id}` });
        try { d.guardadoEn = await guardarEnServidor(d, crearPdf(d)); guardar(docs); } catch (e) { console.warn("[firmas] no se pudo guardar el PDF firmado:", e.message); }
      }).catch(() => json(res, 400, { error: "Petición no válida." }));
      return true;
    }
    if (esCliente(user)) { req.resume(); json(res, 403, { error: "Esta parte es solo para el despacho." }); return true; }

    // ----- Despacho -----
    if (requestPath === "/api/firmas" && req.method === "GET") {
      const clientes = (loadMetadata().clients || []).filter(c => c.id && c.active !== false).map(c => ({ carpeta: c.id, ...datosCliente(c.id) })).sort((a, b) => a.empresa.localeCompare(b.empresa, "es"));
      json(res, 200, { docs: docs.filter(x => x.estado !== "anulado").map(resumen).reverse(), plantillas: PLANTILLAS, clientes, hayFirmaDespacho: !!firmaDespacho() }); return true;
    }
    if (requestPath === "/api/firmas/firma-despacho") {
      if (req.method === "GET") { const f = firmaDespacho(); json(res, 200, { imagen: f }); return true; }
      if (req.method === "PUT") {
        readJson(req, 2e6).then(({ imagen }) => {
          if (imagen === "") { try { fs.unlinkSync(firmaDespachoArchivo); } catch {} return json(res, 200, { imagen: "" }); }
          if (!pngValido(imagen)) return json(res, 400, { error: "La firma debe ser una imagen PNG." });
          fs.writeFileSync(firmaDespachoArchivo, Buffer.from(imagen.split(",")[1], "base64")); json(res, 200, { imagen });
        }).catch(() => json(res, 400, { error: "Petición no válida." }));
        return true;
      }
    }
    if (requestPath === "/api/firmas/vista-previa" && req.method === "POST") {
      readJson(req, 200000).then(body => {
        const firmante = datosCliente(String(body.carpeta || ""));
        enviarPdf(res, { id: "vista-previa", titulo: String(body.titulo || "Documento").slice(0, 160), texto: rellenar(String(body.texto || "").slice(0, 20000), firmante), firmante, firmaDespacho: firmaDespacho(), estado: "pendiente" });
      }).catch(() => json(res, 400, { error: "Petición no válida." }));
      return true;
    }
    if (requestPath === "/api/firmas" && req.method === "POST") {
      readJson(req, 200000).then(body => {
        const carpeta = String(body.carpeta || "").trim().slice(0, 200), titulo = String(body.titulo || "").trim().slice(0, 160), texto = String(body.texto || "").trim().slice(0, 20000);
        if (!carpeta || /[\\/]/.test(carpeta)) return json(res, 400, { error: "Elige el cliente." });
        if (!titulo || !texto) return json(res, 400, { error: "Escribe el título y el texto del documento." });
        const firmante = datosCliente(carpeta);
        const nuevo = { id: crypto.randomUUID(), carpeta, titulo, texto: rellenar(texto, firmante), importante: !!body.importante, estado: "pendiente", creado: new Date().toISOString(), creadoPor: user.name || "", firmante };
        docs.push(nuevo); guardar(docs); avisarCliente(nuevo); json(res, 200, resumen(nuevo));
      }).catch(() => json(res, 400, { error: "Petición no válida." }));
      return true;
    }
    if (d && partes.length === 3 && req.method === "DELETE") {
      if (d.estado === "firmado") { json(res, 409, { error: "Un documento firmado no se puede anular desde aquí." }); return true; }
      d.estado = "anulado"; guardar(docs); json(res, 200, { ok: true }); return true;
    }
    req.resume(); json(res, 404, { error: "No encontrado." }); return true;
  };
};
