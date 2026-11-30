// Documentos que adjunta un visitante en el formulario de contacto de la web de ProPymes.
// La web (servidor de www.propymesasesores.es) los reenvía a POST /api/web/adjuntos con la cabecera
// X-Web-Clave (variable WEB_ADJUNTOS_CLAVE, la misma en los dos servicios de Railway).
// Se guardan en el servidor de archivos, en «CONSULTAS WEB/<fecha hora> <nombre>/», junto a un
// consulta.txt con los datos del formulario, y se avisa a los administradores (aviso «consultas»).
// Con la misma clave, POST /api/web/aviso { titulo, texto } envía un aviso «web» a los administradores:
// artículo nuevo publicado en el blog, borradores listos para revisar, etc.
"use strict";
const crypto = require("crypto");

const CARPETA = "CONSULTAS WEB";
const MAX_ARCHIVOS = 5, MAX_TOTAL = 20 * 1024 * 1024;

// Tipo real por los primeros bytes: PDF, fotos (JPG, PNG, WebP, HEIC), Word y Excel.
function tipoReal(b, nombre) {
  const ext = String(nombre || "").toLowerCase().split(".").pop();
  if (b.subarray(0, 5).toString("latin1") === "%PDF-") return { ext: "pdf", mime: "application/pdf" };
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { ext: "jpg", mime: "image/jpeg" };
  if (b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return { ext: "png", mime: "image/png" };
  if (b.subarray(0, 4).toString("latin1") === "RIFF" && b.subarray(8, 12).toString("latin1") === "WEBP") return { ext: "webp", mime: "image/webp" };
  if (b.subarray(4, 8).toString("latin1") === "ftyp" && /^(heic|heix|hevc|heim|heis|mif1|msf1)$/.test(b.subarray(8, 12).toString("latin1"))) return { ext: "heic", mime: "image/heic" };
  // Office moderno (zip) y antiguo (OLE): se respeta la extensión si es de Word o Excel.
  const zip = b[0] === 0x50 && b[1] === 0x4b && b[2] === 0x03 && b[3] === 0x04;
  const ole = b.subarray(0, 8).equals(Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]));
  if (zip && ext === "docx") return { ext, mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" };
  if (zip && ext === "xlsx") return { ext, mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" };
  if (ole && ext === "doc") return { ext, mime: "application/msword" };
  if (ole && ext === "xls") return { ext, mime: "application/vnd.ms-excel" };
  return null;
}

module.exports = function createWebAdjuntos({ davRequest, push, adminIds, json, clave = process.env.WEB_ADJUNTOS_CLAVE }) {
  const limpio = (v, n = 200) => String(v == null ? "" : v).replace(/[\u0000-\u001f]+/g, " ").trim().slice(0, n);
  const seguro = v => limpio(v, 80).replace(/[\\/:*?"<>|%]/g, "_").replace(/^\.+/, "").trim();
  const dos = n => String(n).padStart(2, "0");
  const sello = () => {
    const m = new Date(new Date().toLocaleString("en-US", { timeZone: "Europe/Madrid" }));
    return `${m.getFullYear()}-${dos(m.getMonth() + 1)}-${dos(m.getDate())} ${dos(m.getHours())}${dos(m.getMinutes())}`;
  };
  async function carpeta(ruta) {
    try { await davRequest(ruta, { method: "MKCOL" }); }
    catch (error) { if (error.status !== 405) throw error; }   // 405: ya existe
  }
  const claveValida = valor => {
    if (!clave || !valor) return false;
    const a = crypto.createHash("sha256").update(String(clave)).digest(), b = crypto.createHash("sha256").update(String(valor)).digest();
    return crypto.timingSafeEqual(a, b);
  };

  async function guardar(cuerpo) {
    const archivos = Array.isArray(cuerpo.archivos) ? cuerpo.archivos : [];
    if (!archivos.length || archivos.length > MAX_ARCHIVOS) { const e = new Error(`Entre 1 y ${MAX_ARCHIVOS} archivos.`); e.status = 400; throw e; }
    let total = 0;
    const listos = archivos.map((a, i) => {
      const datos = Buffer.from(String(a && a.data || ""), "base64");
      total += datos.length;
      const tipo = datos.length ? tipoReal(datos, a.nombre) : null;
      if (!tipo) { const e = new Error(`«${limpio(a && a.nombre, 80)}» no es un PDF, una foto, un Word o un Excel.`); e.status = 415; throw e; }
      const base = seguro(String(a.nombre || "").replace(/\.[^.]+$/, "")) || `documento ${i + 1}`;
      return { datos, tipo, nombre: `${base}.${tipo.ext}` };
    });
    if (total > MAX_TOTAL) { const e = new Error("Los archivos superan los 20 MB en total."); e.status = 413; throw e; }

    const campos = Array.isArray(cuerpo.campos) ? cuerpo.campos.slice(0, 20).map(c => [limpio(c && c[0], 80), limpio(c && c[1], 4000)]) : [];
    const quien = seguro(cuerpo.nombre) || seguro(cuerpo.email) || "visitante";
    const ruta = `${CARPETA}/${sello()} ${quien}`;
    await carpeta(CARPETA);
    await carpeta(ruta);
    const usados = new Set();
    for (const a of listos) {
      let nombre = a.nombre, n = 2;
      while (usados.has(nombre.toLowerCase())) nombre = a.nombre.replace(/(\.[^.]+)$/, ` (${n++})$1`);
      usados.add(nombre.toLowerCase());
      await davRequest(`${ruta}/${nombre}`, { method: "PUT", headers: { "Content-Type": a.tipo.mime, "Content-Length": String(a.datos.length) }, body: a.datos });
      a.guardado = nombre;
    }
    const txt = [`Consulta recibida desde el formulario de contacto de www.propymesasesores.es`, `Fecha: ${sello()}`, "",
      ...campos.filter(([, v]) => v).map(([k, v]) => `${k}: ${v}`), "", "Documentos:", ...listos.map(a => `- ${a.guardado}`)].join("\r\n");
    const txtBuf = Buffer.from(txt, "utf8");
    await davRequest(`${ruta}/consulta.txt`, { method: "PUT", headers: { "Content-Type": "text/plain; charset=utf-8", "Content-Length": String(txtBuf.length) }, body: txtBuf });
    push.notify(adminIds(null), "consultas", {
      title: `Consulta web · ${listos.length} documento${listos.length === 1 ? "" : "s"}`,
      body: `${limpio(cuerpo.nombre, 60) || limpio(cuerpo.email, 60)}${cuerpo.servicio ? ` · ${limpio(cuerpo.servicio, 60)}` : ""} · ${CARPETA}`.slice(0, 200),
      url: "/", tag: `consulta-${ruta}`,
    });
    return { guardado: true, carpeta: ruta, archivos: listos.map(a => a.guardado) };
  }

  function aviso(req, res) {
    const trozos = []; let tam = 0;
    req.on("data", c => { tam += c.length; if (tam <= 16384) trozos.push(c); });
    req.on("end", () => {
      let d;
      try { d = JSON.parse(Buffer.concat(trozos).toString("utf8")); } catch { json(res, 400, { error: "Datos no válidos" }); return; }
      const titulo = limpio(d.titulo, 120);
      if (!titulo) { json(res, 400, { error: "Falta el título" }); return; }
      push.notify(adminIds(null), "web", { title: titulo, body: limpio(d.texto, 280), url: "/", tag: `web-${limpio(d.etiqueta, 80) || Date.now()}` });
      json(res, 200, { avisado: true });
    });
    req.on("error", () => json(res, 400, { error: "Error de lectura" }));
  }

  return {
    handle(req, res, requestPath) {
      if (requestPath === "/api/web/aviso") {
        if (req.method !== "POST") { json(res, 405, { error: "Solo POST" }); return true; }
        if (!clave) { json(res, 503, { error: "Falta WEB_ADJUNTOS_CLAVE" }); return true; }
        if (!claveValida(req.headers["x-web-clave"])) { json(res, 401, { error: "No autorizado" }); return true; }
        aviso(req, res); return true;
      }
      if (requestPath !== "/api/web/adjuntos") return false;
      if (req.method !== "POST") { json(res, 405, { error: "Solo POST" }); return true; }
      if (!clave) { json(res, 503, { error: "Falta WEB_ADJUNTOS_CLAVE" }); return true; }
      if (!claveValida(req.headers["x-web-clave"])) { json(res, 401, { error: "No autorizado" }); return true; }
      const trozos = []; let tam = 0, excedido = false;
      req.on("data", c => { tam += c.length; if (tam > MAX_TOTAL * 1.4 + 200000) excedido = true; else trozos.push(c); });
      req.on("end", () => {
        if (excedido) { json(res, 413, { error: "Los archivos superan los 20 MB en total." }); return; }
        let cuerpo;
        try { cuerpo = JSON.parse(Buffer.concat(trozos).toString("utf8")); } catch { json(res, 400, { error: "Datos no válidos" }); return; }
        guardar(cuerpo).then(r => json(res, 201, r))
          .catch(error => json(res, error.status && error.status < 600 ? error.status : 502, { error: error.message || "No se pudieron guardar los documentos." }));
      });
      req.on("error", () => json(res, 400, { error: "Error de lectura" }));
      return true;
    },
  };
};
