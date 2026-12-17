// La web de ProPymes (www.propymesasesores.es) conectada con la app del despacho, sin Wix:
//
//  · Consultas: el formulario de contacto y el de «Trabaja con nosotros» de la web llegan aquí
//    (POST /api/web/consulta, reenviado por el servidor de la web con la cabecera X-Web-Clave).
//    Se guardan en la app (Gestión › Web › Consultas), los documentos adjuntos en el servidor de archivos
//    («CONSULTAS WEB/…» o «CANDIDATURAS WEB/…») y se avisa a los administradores (aviso «consultas»).
//  · Blog: los artículos se guardan aquí (blog-web.json). Gestión › Web › Blog permite leer, corregir,
//    pedir cambios a la IA y publicar. La web lee los publicados en GET /api/web/blog (público).
//    La tarea semanal deja un borrador con POST /api/web/blog/borrador (con la clave) y llega un aviso «web».
//  · POST /api/web/aviso { titulo, texto }: aviso «web» a los administradores (con la clave).
//
// Clave compartida con la web: WEB_ADJUNTOS_CLAVE (la misma en los dos servicios de Railway).
// IA para «Pedir cambios»: ANTHROPIC_API_KEY (la del lector de facturas); ANTHROPIC_BLOG_MODEL para otro modelo.
"use strict";
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const { limpiarHtml } = require("./html-limpio");

const MAX_ARCHIVOS = 5, MAX_TOTAL = 20 * 1024 * 1024;
const MODELO = process.env.ANTHROPIC_BLOG_MODEL || "claude-opus-5-5";

// Tipo real por los primeros bytes: PDF, fotos (JPG, PNG, WebP, HEIC), Word y Excel.
function tipoReal(b, nombre) {
  const ext = String(nombre || "").toLowerCase().split(".").pop();
  if (b.subarray(0, 5).toString("latin1") === "%PDF-") return { ext: "pdf", mime: "application/pdf" };
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { ext: "jpg", mime: "image/jpeg" };
  if (b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return { ext: "png", mime: "image/png" };
  if (b.subarray(0, 4).toString("latin1") === "RIFF" && b.subarray(8, 12).toString("latin1") === "WEBP") return { ext: "webp", mime: "image/webp" };
  if (b.subarray(4, 8).toString("latin1") === "ftyp" && /^(heic|heix|hevc|heim|heis|mif1|msf1)$/.test(b.subarray(8, 12).toString("latin1"))) return { ext: "heic", mime: "image/heic" };
  const zip = b[0] === 0x50 && b[1] === 0x4b && b[2] === 0x03 && b[3] === 0x04;
  const ole = b.subarray(0, 8).equals(Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]));
  if (zip && ext === "docx") return { ext, mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" };
  if (zip && ext === "xlsx") return { ext, mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" };
  if (ole && ext === "doc") return { ext, mime: "application/msword" };
  if (ole && ext === "xls") return { ext, mime: "application/vnd.ms-excel" };
  return null;
}
const error = (status, mensaje) => Object.assign(new Error(mensaje), { status });

module.exports = function createWebDespacho({ dataDirectory, loadCollection, saveCollection, davRequest, push, adminIds, json, readJson, requireUser, clave = process.env.WEB_ADJUNTOS_CLAVE }) {
  const blogFile = path.join(dataDirectory, "blog-web.json"), consultasFile = path.join(dataDirectory, "consultas-web.json");
  const linea = (v, n = 200) => String(v == null ? "" : v).replace(/[\u0000-\u001f]+/g, " ").trim().slice(0, n);
  const texto = (v, n = 6000) => String(v == null ? "" : v).replace(/\r\n?/g, "\n").replace(/[\u0000-\u0009\u000b-\u001f]+/g, " ").trim().slice(0, n);
  const seguro = v => linea(v, 80).replace(/[\\/:*?"<>|%]/g, "_").replace(/^\.+/, "").trim();
  const dos = n => String(n).padStart(2, "0");
  const sello = () => {
    const m = new Date(new Date().toLocaleString("en-US", { timeZone: "Europe/Madrid" }));
    return `${m.getFullYear()}-${dos(m.getMonth() + 1)}-${dos(m.getDate())} ${dos(m.getHours())}${dos(m.getMinutes())}`;
  };
  const nuevoId = () => crypto.randomBytes(6).toString("hex");
  const claveValida = valor => {
    if (!clave || !valor) return false;
    const a = crypto.createHash("sha256").update(String(clave)).digest(), b = crypto.createHash("sha256").update(String(valor)).digest();
    return crypto.timingSafeEqual(a, b);
  };
  async function carpeta(ruta) {
    try { await davRequest(ruta, { method: "MKCOL" }); }
    catch (e) { if (e.status !== 405) throw e; }   // 405: ya existe
  }
  function leerCuerpo(req, limite) {
    return new Promise((ok, mal) => {
      const trozos = []; let tam = 0, excedido = false;
      req.on("data", c => { tam += c.length; if (tam > limite) excedido = true; else trozos.push(c); });
      req.on("end", () => {
        if (excedido) return mal(error(413, "Los archivos superan los 20 MB en total."));
        try { ok(JSON.parse(Buffer.concat(trozos).toString("utf8") || "{}")); } catch { mal(error(400, "Datos no válidos")); }
      });
      req.on("error", () => mal(error(400, "Error de lectura")));
    });
  }

  // ------------------------------------------------------------------ Blog
  let semillaHecha = false;
  function articulos() {
    if (!semillaHecha) {
      semillaHecha = true;
      if (!fs.existsSync(blogFile)) {   // primera vez: los artículos que había en la web y el borrador del calendario 2027
        try { saveCollection(blogFile, JSON.parse(fs.readFileSync(path.join(__dirname, "blog-semilla.json"), "utf8"))); } catch (e) { console.error("Blog: semilla", e.message); }
      }
    }
    return loadCollection(blogFile);
  }
  const slugDe = (titulo, usados) => {
    let base = String(titulo || "articulo").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80).replace(/-+$/, "") || "articulo";
    let s = base, n = 2;
    while (usados.has(s)) s = `${base}-${n++}`;
    return s;
  };
  const palabras = html => String(html || "").replace(/<[^>]+>/g, " ").split(/\s+/).filter(Boolean).length;
  const resumen = a => ({ id: a.id, titulo: a.titulo, extracto: a.extracto, estado: a.estado, editado: a.editado, publicado: a.publicado || "",
    minutos: Math.max(1, Math.round(palabras(a.html) / 200)), slug: a.slug, portada: a.portada || "", ocupado: Boolean(enCurso(a)) });
  // Peticiones de cambios a la IA: se guardan en el artículo con su estado («en_curso», «hecho», «error»).
  const enCurso = a => (a.peticiones || []).find(p => p.estado === "en_curso" && Date.now() - new Date(p.fecha).getTime() < 10 * 60e3);
  const detalle = a => ({ ...resumen(a), html: a.html, peticiones: (a.peticiones || []).slice(-10).reverse(), ocupado: Boolean(enCurso(a)) });
  function buscar(id) { const lista = articulos(), a = lista.find(x => x.id === id); if (!a) throw error(404, "No se encuentra el artículo."); return { lista, a }; }
  function aplicar(a, { titulo, extracto, html, portada }) {
    if (titulo !== undefined) { const t = linea(titulo, 200); if (!t) throw error(400, "Falta el título."); a.titulo = t; }
    if (extracto !== undefined) a.extracto = linea(extracto, 500);
    if (portada !== undefined) a.portada = /^https:\/\/[^\s"<>]+$/i.test(String(portada).trim()) ? String(portada).trim() : "";
    if (html !== undefined) { const h = limpiarHtml(html); if (!h.replace(/<[^>]+>/g, "").trim()) throw error(400, "El artículo quedaría vacío."); a.html = h; }
    a.editado = new Date().toISOString();
  }
  function guardarArticulo(id, cambios, { comprobar = false } = {}) {
    const { lista, a } = buscar(id);
    if (comprobar && enCurso(a)) throw error(409, "La IA está haciendo cambios en este artículo. Espere a que termine para guardar.");
    aplicar(a, cambios); saveCollection(blogFile, lista); return a;
  }
  function crearBorrador(d) {
    const lista = articulos();
    const a = { id: nuevoId(), slug: "", titulo: "", tituloSeo: "", extracto: "", html: "", portada: "", estado: "borrador", creado: new Date().toISOString(), publicado: "", editado: "" };
    aplicar(a, { titulo: d.titulo, extracto: d.extracto || "", html: d.html, portada: d.portada || "" });
    a.slug = slugDe(a.titulo, new Set(lista.map(x => x.slug)));
    lista.push(a); saveCollection(blogFile, lista);
    push.notify(adminIds(null), "web", { title: "Borrador nuevo para revisar", body: `${a.titulo} · Gestión › Web › Blog`, url: "/", tag: `borrador-${a.id}` });
    return a;
  }
  // Avisa a la web para que el blog se actualice al momento (si no, lo recoge en 5 minutos).
  const WEB = (process.env.WEB_PROPYMES_URL || "https://www.propymesasesores.es").replace(/\/+$/, "");
  function avisarWeb() {
    if (!clave) return;
    fetch(`${WEB}/api/blog/actualizar`, { method: "POST", headers: { "X-Web-Clave": clave }, signal: AbortSignal.timeout(10e3) }).catch(() => {});
  }
  // Avisa a los clientes con cuenta en la app de ProPymes (los que tengan activado ese aviso).
  function avisarClientesPP(aviso) {
    const pp = (process.env.PP_APP_URL || "https://app.propymesasesores.es").replace(/\/+$/, ""), claveP = process.env.PP_PUENTE_CLAVE;
    if (!claveP) return;
    fetch(`${pp}/api/puente/avisos-clientes`, { method: "POST", headers: { "Content-Type": "application/json", "X-Clave": claveP }, body: JSON.stringify(aviso), signal: AbortSignal.timeout(10e3) }).catch(() => {});
  }
  function publicar(id, user) {
    const { lista, a } = buscar(id);
    if (!a.titulo) throw error(400, "Falta el título.");
    if (enCurso(a)) throw error(409, "La IA está haciendo cambios en este artículo. Espere a que termine para publicarlo.");
    const primera = a.estado !== "publicado";
    a.estado = "publicado";
    if (!a.publicado) a.publicado = new Date().toISOString();
    if (!a.slug) a.slug = slugDe(a.titulo, new Set(lista.filter(x => x !== a).map(x => x.slug)));
    a.editado = new Date().toISOString();
    saveCollection(blogFile, lista);
    avisarWeb();
    if (primera) avisarClientesPP({ tipo: "blog", titulo: "Nuevo artículo en el blog", texto: a.titulo });
    push.notify(adminIds(null), "web", { title: primera ? "Artículo publicado en la web" : "Artículo actualizado en la web", body: `${a.titulo} · ${user.name}`, url: "/", tag: `post-${a.id}` });
    return a;
  }

  // «Pedir cambios a la IA»: devuelve el artículo completo corregido (título, extracto y cuerpo en HTML).
  async function cambiosIa(a, instrucciones) {
    if (!process.env.ANTHROPIC_API_KEY) throw error(503, "Falta ANTHROPIC_API_KEY en Railway.");
    const esquema = { type: "object", additionalProperties: false, required: ["titulo", "extracto", "html", "resumen"],
      properties: { titulo: { type: "string" }, extracto: { type: "string" }, html: { type: "string" }, resumen: { type: "string" } } };
    const r = await fetch("https://api.anthropic.com/v1/messages", { method: "POST", signal: AbortSignal.timeout(170e3),
      headers: { "content-type": "application/json", "x-api-key": process.env.ANTHROPIC_API_KEY, "anthropic-version": "2023-06-01", "anthropic-beta": "server-side-fallback-2026-07-01" },
      body: JSON.stringify({
        model: MODELO, max_tokens: 16000, fallbacks: "default",
        output_config: { effort: "medium", format: { type: "json_schema", schema: esquema } },
        system: "Editas artículos del blog de ProPymes Asesores, una asesoría fiscal, contable, laboral y jurídica para pymes y autónomos en Jaén. " +
          "Aplica exactamente los cambios que pide el despacho y deja igual todo lo demás. Mantén el trato de usted, el tono claro y el español de España. " +
          "No inventes datos, cifras, plazos ni normas: si un cambio pedido exige un dato que no tienes, no lo pongas y dilo en «resumen». " +
          "El cuerpo va en HTML usando solo <p>, <h2>, <h3>, <ul>, <ol>, <li>, <blockquote>, <strong>, <em>, <a href> y <br>. " +
          "El título, de 60 caracteres como máximo. «resumen»: una o dos frases sobre qué has cambiado.",
        messages: [{ role: "user", content: `ARTÍCULO ACTUAL\nTítulo: ${a.titulo}\nExtracto: ${a.extracto}\n\nCuerpo (HTML):\n${a.html}\n\nCAMBIOS QUE PIDE EL DESPACHO:\n${instrucciones}` }],
      }) });
    const datos = await r.json().catch(() => ({}));
    if (!r.ok) throw error(502, datos.error?.message || `La IA respondió ${r.status}`);
    if (datos.stop_reason === "refusal") throw error(422, "La IA no ha podido hacer este cambio. Pruebe a pedirlo de otra forma.");
    if (datos.stop_reason === "max_tokens") throw error(502, "El artículo es demasiado largo para cambiarlo de una vez. Pida cambios más concretos.");
    const salida = (datos.content || []).filter(b => b.type === "text").map(b => b.text).join("");
    let res; try { res = JSON.parse(salida); } catch { throw error(502, "La IA no devolvió el artículo completo. Inténtelo otra vez."); }
    guardarArticulo(a.id, { titulo: res.titulo, extracto: res.extracto, html: res.html });
    return linea(res.resumen, 400);
  }
  // La petición se apunta, se contesta enseguida y la IA trabaja en segundo plano: aunque se cierre la app,
  // el cambio se termina, queda en el historial del artículo y llega un aviso al que lo pidió.
  function pedirCambios(id, instrucciones, user) {
    const { lista, a } = buscar(id);
    if (enCurso(a)) throw error(409, "La IA ya está haciendo otros cambios en este artículo. Espere a que termine.");
    const p = { id: nuevoId(), fecha: new Date().toISOString(), instrucciones, estado: "en_curso", resumen: "", por: user.name };
    a.peticiones = [...(a.peticiones || []), p].slice(-30);
    saveCollection(blogFile, lista);
    const terminar = (cambios) => {
      const { lista: l2, a: a2 } = buscar(id), q = (a2.peticiones || []).find(x => x.id === p.id);
      if (q) Object.assign(q, cambios, { terminado: new Date().toISOString() });
      saveCollection(blogFile, l2);
      return a2;
    };
    cambiosIa(a, instrucciones).then(resumenIa => {
      const a2 = terminar({ estado: "hecho", resumen: resumenIa });
      push.notify(user.id, "web", { title: "Cambios hechos en el artículo", body: `${a2.titulo}${resumenIa ? ` · ${resumenIa}` : ""}`.slice(0, 280), url: "/", tag: `ia-${id}` });
    }).catch(e => {
      console.error("Blog IA:", e.message);
      const a2 = terminar({ estado: "error", resumen: e.message || "No se pudieron hacer los cambios." });
      push.notify(user.id, "web", { title: "No se pudieron hacer los cambios", body: `${a2.titulo} · ${e.message || ""}`.slice(0, 280), url: "/", tag: `ia-${id}` });
    });
    return detalle(buscar(id).a);
  }

  // ------------------------------------------------------------------ Consultas
  async function nuevaConsulta(d) {
    const tipo = d.tipo === "candidatura" ? "candidatura" : "contacto";
    const c = { id: nuevoId(), tipo, fecha: new Date().toISOString(), estado: "nueva",
      nombre: linea(d.nombre, 120), email: linea(d.email, 160), telefono: linea(d.telefono, 40), empresa: linea(d.empresa, 160),
      servicio: linea(d.servicio, 120), mensaje: texto(d.mensaje, 6000), origen: linea(d.origen, 200), carpeta: "", archivos: [] };
    if (!c.nombre) throw error(400, "Falta el nombre.");
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(c.email)) throw error(400, "El correo no es válido.");
    if (tipo === "contacto" && !c.mensaje) throw error(400, "Falta el mensaje.");
    const archivos = Array.isArray(d.archivos) ? d.archivos : [];
    if (archivos.length > MAX_ARCHIVOS) throw error(400, `Como máximo ${MAX_ARCHIVOS} archivos.`);
    let total = 0;
    const listos = archivos.map((a, i) => {
      const datos = Buffer.from(String(a && a.data || ""), "base64");
      total += datos.length;
      const t = datos.length ? tipoReal(datos, a.nombre) : null;
      if (!t) throw error(415, `«${linea(a && a.nombre, 80)}» no es un PDF, una foto, un Word o un Excel.`);
      return { datos, tipo: t, nombre: `${seguro(String(a.nombre || "").replace(/\.[^.]+$/, "")) || `documento ${i + 1}`}.${t.ext}` };
    });
    if (total > MAX_TOTAL) throw error(413, "Los archivos superan los 20 MB en total.");
    if (listos.length) {
      const raiz = tipo === "candidatura" ? "CANDIDATURAS WEB" : "CONSULTAS WEB";
      c.carpeta = `${raiz}/${sello()} ${seguro(c.nombre) || "visitante"}`;
      await carpeta(raiz); await carpeta(c.carpeta);
      const usados = new Set();
      for (const a of listos) {
        let nombre = a.nombre, n = 2;
        while (usados.has(nombre.toLowerCase())) nombre = a.nombre.replace(/(\.[^.]+)$/, ` (${n++})$1`);
        usados.add(nombre.toLowerCase());
        await davRequest(`${c.carpeta}/${nombre}`, { method: "PUT", headers: { "Content-Type": a.tipo.mime, "Content-Length": String(a.datos.length) }, body: a.datos });
        c.archivos.push(nombre);
      }
      const txt = Buffer.from([`${tipo === "candidatura" ? "Candidatura" : "Consulta"} recibida desde www.propymesasesores.es`, `Fecha: ${sello()}`, "",
        `Nombre: ${c.nombre}`, `Correo: ${c.email}`, c.telefono ? `Teléfono: ${c.telefono}` : null, c.empresa ? `Empresa: ${c.empresa}` : null,
        c.servicio ? `${tipo === "candidatura" ? "Área" : "Servicio"}: ${c.servicio}` : null, "", c.mensaje, "", "Documentos:", ...c.archivos.map(n => `- ${n}`)]
        .filter(x => x !== null).join("\r\n"), "utf8");
      await davRequest(`${c.carpeta}/${tipo}.txt`, { method: "PUT", headers: { "Content-Type": "text/plain; charset=utf-8", "Content-Length": String(txt.length) }, body: txt });
    }
    const lista = loadCollection(consultasFile);
    lista.unshift(c);
    saveCollection(consultasFile, lista.slice(0, 2000));
    const docs = c.archivos.length ? ` · ${c.archivos.length} documento${c.archivos.length === 1 ? "" : "s"}` : "";
    push.notify(adminIds(null), "consultas", {
      title: `${tipo === "candidatura" ? "Candidatura" : "Consulta web"} · ${c.nombre}`,
      body: `${c.servicio ? `${c.servicio} · ` : ""}${c.mensaje.replace(/\s+/g, " ").slice(0, 140)}${docs}`.slice(0, 280),
      url: "/", tag: `consulta-${c.id}`,
    });
    return c;
  }

  // ------------------------------------------------------------------ Rutas
  const conClave = (req, res) => {
    if (!clave) { json(res, 503, { error: "Falta WEB_ADJUNTOS_CLAVE" }); return false; }
    // «X-Web-Token» es la misma clave con otro nombre: así la tarea semanal del blog la recibe guardada como secreto de red.
    if (!claveValida(req.headers["x-web-clave"] || req.headers["x-web-token"])) { json(res, 401, { error: "No autorizado" }); return false; }
    return true;
  };
  const fallo = res => e => json(res, e.status && e.status < 600 ? e.status : 502, { error: e.message || "No se pudo completar." });

  return {
    handle(req, res, requestPath) {
      // --- Para la web y la tarea semanal ---
      if (requestPath === "/api/web/blog" && req.method === "GET") {
        const publicados = articulos().filter(a => a.estado === "publicado")
          .map(a => ({ slug: a.slug, titulo: a.titulo, tituloSeo: a.tituloSeo || "", extracto: a.extracto, html: a.html, portada: a.portada || "", publicado: a.publicado, editado: a.editado }));
        json(res, 200, { articulos: publicados }); return true;
      }
      if (requestPath === "/api/web/blog/borrador" && req.method === "POST") {
        if (!conClave(req, res)) return true;
        leerCuerpo(req, 600000).then(d => json(res, 201, { creado: true, id: crearBorrador(d).id })).catch(fallo(res)); return true;
      }
      // Corregir un borrador (solo borradores) desde la tarea semanal, con la clave.
      const mb = requestPath.match(/^\/api\/web\/blog\/borrador\/([\w-]+)$/);
      if (mb && req.method === "GET") { if (!conClave(req, res)) return true; try { json(res, 200, detalle(buscar(mb[1]).a)); } catch (e) { fallo(res)(e); } return true; }
      if (mb && req.method === "PUT") {
        if (!conClave(req, res)) return true;
        leerCuerpo(req, 600000).then(d => {
          const { a } = buscar(mb[1]); if (a.estado === "publicado") throw error(409, "Ese artículo ya está publicado: se corrige desde la app.");
          const g = guardarArticulo(mb[1], d, { comprobar: true });
          json(res, 200, { guardado: true, id: g.id, titulo: g.titulo });
        }).catch(fallo(res)); return true;
      }
      if (requestPath === "/api/web/consulta" && req.method === "POST") {
        if (!conClave(req, res)) return true;
        leerCuerpo(req, MAX_TOTAL * 1.4 + 200000).then(nuevaConsulta).then(c => json(res, 201, { recibida: true, archivos: c.archivos })).catch(fallo(res)); return true;
      }
      if (requestPath === "/api/web/aviso" && req.method === "POST") {
        if (!conClave(req, res)) return true;
        leerCuerpo(req, 16384).then(d => {
          const titulo = linea(d.titulo, 120); if (!titulo) throw error(400, "Falta el título");
          push.notify(adminIds(null), "web", { title: titulo, body: linea(d.texto, 280), url: "/", tag: `web-${linea(d.etiqueta, 80) || Date.now()}` });
          json(res, 200, { avisado: true });
        }).catch(fallo(res)); return true;
      }

      // --- Gestión › Web (solo administración) ---
      if (!requestPath.startsWith("/api/gestion-web/")) return false;
      const user = requireUser(req, res); if (!user) return true;
      if (user.role !== "admin") { json(res, 403, { error: "Acceso reservado a administración." }); return true; }
      const err = fallo(res);
      if (requestPath === "/api/gestion-web/consultas" && req.method === "GET") {
        const lista = loadCollection(consultasFile);
        json(res, 200, { consultas: lista.slice(0, 300), nuevas: lista.filter(c => c.estado === "nueva").length }); return true;
      }
      let m = requestPath.match(/^\/api\/gestion-web\/consultas\/([\w-]+)$/);
      if (m && req.method === "PUT") {
        readJson(req, 4096).then(d => {
          const lista = loadCollection(consultasFile), c = lista.find(x => x.id === m[1]); if (!c) throw error(404, "No se encuentra la consulta.");
          c.estado = d.estado === "atendida" ? "atendida" : "nueva"; c.atendidaPor = c.estado === "atendida" ? user.name : ""; c.atendidaEn = c.estado === "atendida" ? new Date().toISOString() : "";
          saveCollection(consultasFile, lista); json(res, 200, c);
        }).catch(err); return true;
      }
      if (requestPath === "/api/gestion-web/blog" && req.method === "GET") {
        const lista = articulos().slice().sort((a, b) => String(b.editado || b.creado).localeCompare(String(a.editado || a.creado)));
        json(res, 200, { borradores: lista.filter(a => a.estado !== "publicado").map(resumen), publicados: lista.filter(a => a.estado === "publicado").map(resumen) }); return true;
      }
      m = requestPath.match(/^\/api\/gestion-web\/blog\/([\w-]+)(?:\/(ia|publicar|retirar))?$/);
      if (!m) { json(res, 404, { error: "No encontrado" }); return true; }
      const [, id, accion] = m;
      try {
        if (!accion && req.method === "GET") { json(res, 200, detalle(buscar(id).a)); return true; }
        if (!accion && req.method === "PUT") { readJson(req, 600000).then(d => json(res, 200, detalle(guardarArticulo(id, d, { comprobar: true })))).catch(err); return true; }
        if (!accion && req.method === "DELETE") {
          const { lista, a } = buscar(id); if (a.estado === "publicado") throw error(400, "Primero retírelo de la web.");
          saveCollection(blogFile, lista.filter(x => x !== a)); json(res, 200, { borrado: true }); return true;
        }
        if (accion === "ia" && req.method === "POST") {
          readJson(req, 20000).then(d => {
            const instrucciones = texto(d.instrucciones, 4000); if (!instrucciones) throw error(400, "Escriba qué quiere cambiar.");
            json(res, 202, pedirCambios(id, instrucciones, user));
          }).catch(err); return true;
        }
        if (accion === "publicar" && req.method === "POST") { json(res, 200, detalle(publicar(id, user))); return true; }
        if (accion === "retirar" && req.method === "POST") {
          const { lista, a } = buscar(id); a.estado = "borrador"; a.editado = new Date().toISOString(); saveCollection(blogFile, lista); avisarWeb(); json(res, 200, detalle(a)); return true;
        }
      } catch (e) { err(e); return true; }
      json(res, 405, { error: "Método no permitido" }); return true;
    },
  };
};
