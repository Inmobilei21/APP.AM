// Gestión › Instagram (solo administración), siempre con la imagen de ProPymes Asesores.
//  · Generar un reel desde un artículo del blog o un tema nuevo: la IA escribe el guion y el texto de la publicación,
//    y el servidor monta el vídeo (instagram-video.js). Queda «pendiente» para revisarlo.
//  · Publicar ya o programar fecha y hora. Lo publicado se lee de la propia cuenta de Instagram.
// API de Instagram con inicio de sesión de Instagram (graph.instagram.com):
//   INSTAGRAM_TOKEN (token de la cuenta de ProPymes; se renueva solo cada semana) e INSTAGRAM_USER_ID (opcional).
// Instagram descarga el vídeo desde una dirección pública: APP_PUBLIC_URL (por defecto https://app.asesoriamolinero.es)
//   /ig-media/<código>.mp4 (código aleatorio por publicación).
// IA: ANTHROPIC_API_KEY; ANTHROPIC_INSTAGRAM_MODEL o ANTHROPIC_BLOG_MODEL para otro modelo.
"use strict";
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const { generarVideo } = require("./instagram-video");

const MODELO = process.env.ANTHROPIC_INSTAGRAM_MODEL || process.env.ANTHROPIC_BLOG_MODEL || "claude-opus-5-5";
const IG = "https://graph.instagram.com/v23.0";
const error = (status, message) => Object.assign(new Error(message), { status });

module.exports = function createInstagram({ dataDirectory, loadCollection, saveCollection, push, adminIds, json, readJson, requireUser }) {
  const file = path.join(dataDirectory, "instagram.json"), carpeta = path.join(dataDirectory, "instagram");
  const tokenFile = path.join(dataDirectory, "instagram-token.json");
  const blogFile = path.join(dataDirectory, "blog-web.json");
  const publico = () => (process.env.APP_PUBLIC_URL || "https://app.asesoriamolinero.es").replace(/\/+$/, "");
  const lista = () => loadCollection(file);
  const guardar = l => saveCollection(file, l);
  const nuevoId = () => crypto.randomBytes(8).toString("hex");
  const avisar = (title, body) => { try { push.notify(adminIds(null), "web", { title, body: String(body || "").slice(0, 200), url: "/", tag: `ig-${Date.now()}` }); } catch {} };
  function cambiar(id, cambios) {
    const l = lista(), p = l.find(x => x.id === id); if (!p) return null;
    Object.assign(p, typeof cambios === "function" ? cambios(p) || {} : cambios, { editado: new Date().toISOString() });
    guardar(l); return p;
  }

  // ---- Token (se renueva solo; el renovado se guarda en el volumen) ----
  function token() {
    const env = String(process.env.INSTAGRAM_TOKEN || "").trim(); if (!env) return "";
    try { const t = JSON.parse(fs.readFileSync(tokenFile, "utf8")); if (t.base === crypto.createHash("sha256").update(env).digest("hex") && t.token) return t.token; } catch {}
    return env;
  }
  async function renovarToken() {
    const env = String(process.env.INSTAGRAM_TOKEN || "").trim(), t = token(); if (!t) return;
    let datos = {}; try { datos = JSON.parse(fs.readFileSync(tokenFile, "utf8")); } catch {}
    const base = crypto.createHash("sha256").update(env).digest("hex");
    if (datos.base === base && Date.now() - (datos.renovado || 0) < 6 * 864e5) return;
    try {
      const r = await fetch(`https://graph.instagram.com/refresh_access_token?grant_type=ig_refresh_token&access_token=${encodeURIComponent(t)}`, { signal: AbortSignal.timeout(20000) });
      const d = await r.json();
      if (r.ok && d.access_token) { fs.writeFileSync(tokenFile, JSON.stringify({ base, token: d.access_token, renovado: Date.now(), caduca: Date.now() + (d.expires_in || 0) * 1000 }), { mode: 0o600 }); }
      else console.warn("[instagram] No se pudo renovar el token:", d.error?.message || r.status);
    } catch (e) { console.warn("[instagram] Renovar token:", e.message); }
  }
  async function ig(ruta, { method = "GET", params = {} } = {}) {
    const t = token(); if (!t) throw error(503, "Falta conectar la cuenta de Instagram (INSTAGRAM_TOKEN en Railway).");
    const q = new URLSearchParams({ ...params, access_token: t });
    const r = await fetch(`${IG}/${ruta}${method === "GET" ? `?${q}` : ""}`, { method, signal: AbortSignal.timeout(30000), ...(method === "GET" ? {} : { body: q }) });
    const d = await r.json().catch(() => ({}));
    if (!r.ok || d.error) throw error(502, `Instagram: ${d.error?.error_user_msg || d.error?.message || r.status}`);
    return d;
  }
  let cuenta = null, cuentaAt = 0;
  async function miCuenta() {
    if (cuenta && Date.now() - cuentaAt < 30 * 60e3) return cuenta;
    const d = await ig("me", { params: { fields: "user_id,username,name,profile_picture_url,followers_count,media_count" } });
    cuenta = { id: String(process.env.INSTAGRAM_USER_ID || d.user_id || d.id), username: d.username, nombre: d.name || "", foto: d.profile_picture_url || "", seguidores: d.followers_count, publicaciones: d.media_count };
    cuentaAt = Date.now(); return cuenta;
  }
  let publicadas = null, publicadasAt = 0;
  async function leerPublicadas(forzar) {
    if (!forzar && publicadas && Date.now() - publicadasAt < 5 * 60e3) return publicadas;
    const c = await miCuenta();
    const d = await ig(`${c.id}/media`, { params: { fields: "id,caption,media_type,media_product_type,thumbnail_url,media_url,permalink,timestamp,like_count,comments_count", limit: "24" } });
    publicadas = (d.data || []).map(m => ({ id: m.id, texto: m.caption || "", tipo: m.media_product_type || m.media_type, imagen: m.thumbnail_url || (m.media_type === "IMAGE" || m.media_type === "CAROUSEL_ALBUM" ? m.media_url : ""), enlace: m.permalink, fecha: m.timestamp, megusta: m.like_count, comentarios: m.comments_count }));
    publicadasAt = Date.now(); return publicadas;
  }

  // ---- Guion con IA ----
  const ESQUEMA = { type: "object", additionalProperties: false, required: ["gancho", "subtitulo", "diapositivas", "cierre", "texto", "hashtags"],
    properties: {
      gancho: { type: "string" }, subtitulo: { type: "string" },
      diapositivas: { type: "array", items: { type: "object", additionalProperties: false, required: ["titulo", "texto"], properties: { titulo: { type: "string" }, texto: { type: "string" } } } },
      cierre: { type: "object", additionalProperties: false, required: ["titulo", "texto"], properties: { titulo: { type: "string" }, texto: { type: "string" } } },
      texto: { type: "string" }, hashtags: { type: "array", items: { type: "string" } } } };
  const sinHtml = h => String(h || "").replace(/<\/(p|h2|h3|li)>/gi, "\n").replace(/<[^>]+>/g, "").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/\n{3,}/g, "\n\n").trim();
  async function escribirGuion({ tema, articulo, indicaciones, anterior }) {
    if (!process.env.ANTHROPIC_API_KEY) throw error(503, "Falta ANTHROPIC_API_KEY en Railway.");
    const fuente = articulo ? `ARTÍCULO DEL BLOG EN EL QUE SE BASA\nTítulo: ${articulo.titulo}\nExtracto: ${articulo.extracto || ""}\n\n${sinHtml(articulo.html).slice(0, 9000)}` : `TEMA: ${tema}`;
    const previo = anterior ? `\n\nGUION ACTUAL (cámbialo según las indicaciones y deja igual lo demás):\n${JSON.stringify(anterior)}` : "";
    const r = await fetch("https://api.anthropic.com/v1/messages", { method: "POST", signal: AbortSignal.timeout(170e3),
      headers: { "content-type": "application/json", "x-api-key": process.env.ANTHROPIC_API_KEY, "anthropic-version": "2023-06-01", "anthropic-beta": "server-side-fallback-2026-07-01" },
      body: JSON.stringify({ model: MODELO, max_tokens: 6000, fallbacks: "default",
        output_config: { effort: "medium", format: { type: "json_schema", schema: ESQUEMA } },
        system: "Escribes reels de Instagram para ProPymes Asesores, asesoría fiscal, contable, laboral y jurídica para pymes y autónomos en Jaén. " +
          "El reel son diapositivas de texto sobre fondo azul marino con la marca. Tono cercano y claro, tuteando, español de España, sin tecnicismos innecesarios. " +
          "No inventes datos, cifras, plazos ni normas que no estén en la fuente; si algo depende del caso, dilo. " +
          "Límites estrictos: «gancho» (pregunta o frase que engancha) máx. 60 caracteres; «subtitulo» máx. 90; de 3 a 5 «diapositivas», cada «titulo» máx. 40 y cada «texto» máx. 170; " +
          "«cierre»: «titulo» máx. 40 y «texto» máx. 140, invitando a escribirnos o pedir consulta. " +
          "«texto» es el pie de la publicación: 2–4 párrafos cortos, con 1–3 emojis sobrios y una llamada a la acción (propymesasesores.es o mensaje directo), máx. 1200 caracteres, sin hashtags. " +
          "«hashtags»: de 8 a 12, sin «#», en minúsculas, mezclando generales (autonomos, pymes, asesoriafiscal) y locales (jaen).",
        messages: [{ role: "user", content: `${fuente}${indicaciones ? `\n\nINDICACIONES DEL DESPACHO:\n${indicaciones}` : ""}${previo}` }] }) });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw error(502, d.error?.message || `La IA respondió ${r.status}`);
    if (d.stop_reason === "refusal") throw error(422, "La IA no ha podido preparar este tema. Prueba con otro enfoque.");
    let g; try { g = JSON.parse((d.content || []).filter(b => b.type === "text").map(b => b.text).join("")); } catch { throw error(502, "La IA no devolvió el guion completo. Inténtalo otra vez."); }
    g.hashtags = (g.hashtags || []).map(h => String(h).replace(/^#/, "").replace(/\s+/g, "").toLowerCase()).filter(Boolean).slice(0, 15);
    return g;
  }
  const guionDe = g => ({ gancho: g.gancho, subtitulo: g.subtitulo, diapositivas: g.diapositivas, cierre: g.cierre });

  // ---- Trabajos en segundo plano (la app puede cerrarse) ----
  async function montar(id) {
    const p = lista().find(x => x.id === id); if (!p) return;
    const segundos = await generarVideo(p.guion, carpeta, p.archivo);
    cambiar(id, { estado: p.programadoPara ? "programado" : "pendiente", duracion: segundos, videoAt: Date.now(), videoDesactualizado: false, error: "" });
  }
  function trabajo(id, fn, okTitulo) {
    cambiar(id, { trabajando: true, error: "" });
    (async () => {
      try { await fn(); const p = cambiar(id, { trabajando: false }); if (okTitulo && p) avisar(okTitulo, p.titulo); }
      catch (e) { console.warn("[instagram]", e.message); const p = cambiar(id, p => ({ trabajando: false, error: e.message, estado: p.estado === "generando" ? "error" : p.estado === "publicando" ? "error" : p.estado })); if (p) avisar("Instagram: algo ha fallado", `${p.titulo} · ${e.message}`); }
    })();
  }
  function generar({ blogId, tema, indicaciones }, user, auto = false) {
    let articulo = null;
    if (blogId) { articulo = loadCollection(blogFile).find(a => a.id === blogId); if (!articulo) throw error(404, "No se encuentra ese artículo del blog."); }
    tema = String(tema || "").trim().slice(0, auto ? 4000 : 300);
    if (!articulo && !tema) throw error(400, "Elige un artículo del blog o escribe un tema.");
    const p = { id: nuevoId(), archivo: crypto.randomBytes(18).toString("hex"), auto, titulo: articulo ? articulo.titulo : auto ? "Tema nuevo elegido por la IA" : tema, origen: articulo ? { blogId: articulo.id } : { tema: auto ? "" : tema },
      indicaciones: String(indicaciones || "").slice(0, 1000), estado: "generando", creado: new Date().toISOString(), por: user.name, guion: null, texto: "", hashtags: [], historial: [] };
    const l = lista(); l.unshift(p); guardar(l);
    trabajo(p.id, async () => {
      const g = await escribirGuion({ tema, articulo, indicaciones: p.indicaciones });
      cambiar(p.id, { guion: guionDe(g), texto: g.texto, hashtags: g.hashtags, titulo: g.gancho || p.titulo });
      await montar(p.id);
      cambiar(p.id, x => x.origen?.tema === "" ? { origen: { tema: g.gancho } } : null);
    }, auto ? "Nuevo reel preparado para revisar" : "Reel listo para revisar");
    return p;
  }
  async function publicar(id) {
    const p = lista().find(x => x.id === id); if (!p) throw error(404, "No encontrado.");
    if (!fs.existsSync(path.join(carpeta, `${p.archivo}.mp4`))) throw error(409, "Falta el vídeo: vuelve a generarlo.");
    cambiar(id, { estado: "publicando" });
    const c = await miCuenta(), caption = `${p.texto || ""}${p.hashtags?.length ? `\n\n${p.hashtags.map(h => `#${h}`).join(" ")}` : ""}`.slice(0, 2200);
    const cont = await ig(`${c.id}/media`, { method: "POST", params: { media_type: "REELS", video_url: `${publico()}/ig-media/${p.archivo}.mp4`, cover_url: `${publico()}/ig-media/${p.archivo}.jpg`, caption, share_to_feed: "true" } });
    for (let i = 0; i < 60; i++) {   // Instagram procesa el vídeo: hasta ~5 minutos
      await new Promise(r => setTimeout(r, 5000));
      const s = await ig(cont.id, { params: { fields: "status_code,status" } });
      if (s.status_code === "FINISHED") break;
      if (s.status_code === "ERROR" || s.status_code === "EXPIRED") throw error(502, `Instagram no pudo procesar el vídeo (${s.status || s.status_code}).`);
      if (i === 59) throw error(504, "Instagram tarda demasiado en procesar el vídeo. Inténtalo más tarde.");
    }
    const pub = await ig(`${c.id}/media_publish`, { method: "POST", params: { creation_id: cont.id } });
    let enlace = ""; try { enlace = (await ig(pub.id, { params: { fields: "permalink" } })).permalink || ""; } catch {}
    cambiar(id, { estado: "publicado", publicado: new Date().toISOString(), igId: pub.id, enlace, programadoPara: "" });
    publicadas = null; setTimeout(rellenar, 5000);
  }
  // Vídeos ya preparados, como en la calderera: siempre hay LISTOS reels pendientes de revisar (con su texto y
  // hashtags). Primero, artículos del blog que aún no tienen vídeo; cuando se acaban, la IA elige un tema nuevo.
  // Uno cada vez y como mucho MAX_DIA al día. INSTAGRAM_AUTO=no lo desactiva; INSTAGRAM_LISTOS cambia cuántos.
  const LISTOS = Math.max(0, Math.min(10, Number(process.env.INSTAGRAM_LISTOS || 3))), MAX_DIA = 4;
  function rellenar() {
    try {
      if (process.env.INSTAGRAM_AUTO === "no" || !process.env.ANTHROPIC_API_KEY || !LISTOS) return;
      const l = lista();
      if (l.some(p => p.estado === "generando")) return;
      // Si el último intento automático falló hace poco, se espera (no se acumulan errores).
      if (l.some(p => p.auto && p.estado === "error" && Date.now() - Date.parse(p.creado) < 3 * 3600e3)) return;
      if (l.filter(p => ["pendiente", "generando"].includes(p.estado)).length >= LISTOS) return;
      const hoy = new Date().toISOString().slice(0, 10);
      if (l.filter(p => p.auto && String(p.creado).startsWith(hoy)).length >= MAX_DIA) return;
      const usados = new Set(l.map(p => p.origen?.blogId).filter(Boolean));
      const art = loadCollection(blogFile).filter(a => a.estado === "publicado" && a.titulo && !usados.has(a.id))
        .sort((a, b) => String(b.publicado || "").localeCompare(String(a.publicado || "")))[0];
      const robot = { name: "Automático" };
      if (art) generar({ blogId: art.id }, robot, true);
      else {
        const vistos = [...l.map(p => p.titulo), ...loadCollection(blogFile).map(a => a.titulo)].filter(Boolean).slice(0, 60);
        generar({ tema: "Elige tú un tema útil y actual para autónomos y pymes de España (fiscal, contable, laboral o mercantil), distinto de estos ya tratados: " + vistos.join(" · ") }, robot, true);
      }
    } catch (e) { console.warn("[instagram] preparar vídeos:", e.message); }
  }
  setTimeout(rellenar, 45e3).unref?.(); setInterval(rellenar, 15 * 60e3).unref?.();
  // Programadas: se revisan cada minuto.
  setInterval(() => {
    for (const p of lista()) if (p.estado === "programado" && !p.trabajando && p.programadoPara && Date.parse(p.programadoPara) <= Date.now()) trabajo(p.id, () => publicar(p.id), "Reel publicado en Instagram");
  }, 60e3).unref?.();
  setTimeout(renovarToken, 20e3).unref?.(); setInterval(renovarToken, 12 * 3600e3).unref?.();

  const vista = p => ({ ...p, archivo: undefined, video: p.guion && !["generando"].includes(p.estado) && fs.existsSync(path.join(carpeta, `${p.archivo}.mp4`)) ? `/ig-media/${p.archivo}.mp4?v=${p.videoAt || 0}` : "", portada: fs.existsSync(path.join(carpeta, `${p.archivo}.jpg`)) ? `/ig-media/${p.archivo}.jpg?v=${p.videoAt || 0}` : "" });

  return function handle(req, res, requestPath) {
    // Vídeo y portada públicos (con código aleatorio) para que Instagram los descargue.
    if (requestPath.startsWith("/ig-media/") && ["GET", "HEAD"].includes(req.method)) {
      const m = requestPath.match(/^\/ig-media\/([0-9a-f]{36})\.(mp4|jpg)$/);
      const f = m && path.join(carpeta, `${m[1]}.${m[2]}`);
      if (!f || !fs.existsSync(f)) { json(res, 404, { error: "No encontrado." }); return true; }
      const tam = fs.statSync(f).size, tipo = m[2] === "mp4" ? "video/mp4" : "image/jpeg", rango = /bytes=(\d*)-(\d*)/.exec(req.headers.range || "");
      if (rango && m[2] === "mp4") {
        const ini = rango[1] ? Number(rango[1]) : 0, fin = rango[2] ? Math.min(Number(rango[2]), tam - 1) : tam - 1;
        res.writeHead(206, { "Content-Type": tipo, "Content-Length": fin - ini + 1, "Content-Range": `bytes ${ini}-${fin}/${tam}`, "Accept-Ranges": "bytes", "Cache-Control": "public, max-age=300" });
        if (req.method === "HEAD") return res.end(), true;
        fs.createReadStream(f, { start: ini, end: fin }).pipe(res); return true;
      }
      res.writeHead(200, { "Content-Type": tipo, "Content-Length": tam, "Accept-Ranges": "bytes", "Cache-Control": "public, max-age=300" });
      if (req.method === "HEAD") return res.end(), true;
      fs.createReadStream(f).pipe(res); return true;
    }
    if (!requestPath.startsWith("/api/instagram")) return false;
    const user = requireUser(req, res); if (!user) return true;
    if (user.role !== "admin") { req.resume(); json(res, 403, { error: "Acceso reservado a administradores." }); return true; }
    const responder = (fn, ok = 200) => Promise.resolve().then(fn).then(d => json(res, ok, d)).catch(e => json(res, e.status || 400, { error: e.message || "No se pudo completar." }));

    if (requestPath === "/api/instagram" && req.method === "GET") {
      responder(async () => {
        let c = null, aviso = "";
        if (token()) { try { c = await miCuenta(); } catch (e) { aviso = e.message; } } else aviso = "Falta conectar la cuenta de Instagram.";
        const temas = loadCollection(blogFile).filter(a => a.titulo).sort((a, b) => String(b.publicado || b.editado || "").localeCompare(String(a.publicado || a.editado || "")))
          .map(a => ({ id: a.id, titulo: a.titulo, estado: a.estado, fecha: a.publicado || a.editado || "" }));
        return { cuenta: c, aviso, ia: Boolean(process.env.ANTHROPIC_API_KEY), auto: process.env.INSTAGRAM_AUTO !== "no" && Boolean(process.env.ANTHROPIC_API_KEY) ? LISTOS : 0, posts: lista().map(vista), temas };
      });
      return true;
    }
    if (requestPath === "/api/instagram/publicadas" && req.method === "GET") { responder(async () => ({ publicadas: await leerPublicadas(new URL(req.url, "http://x").searchParams.has("refrescar")) })); return true; }
    if (requestPath === "/api/instagram/generar" && req.method === "POST") { readJson(req, 8192).then(b => vista(generar(b, user))).then(d => json(res, 202, d)).catch(e => json(res, e.status || 400, { error: e.message })); return true; }

    const m = requestPath.match(/^\/api\/instagram\/([0-9a-f]{16})(?:\/(ia|video|publicar|programar|cancelar))?$/);
    if (!m) { req.resume(); json(res, 404, { error: "No encontrado." }); return true; }
    const [, id, accion] = m, p = lista().find(x => x.id === id);
    if (!p) { req.resume(); json(res, 404, { error: "No encontrado." }); return true; }
    const ocupado = () => { if (p.trabajando || ["generando", "publicando"].includes(p.estado)) throw error(409, "Se está trabajando en este reel. Espera a que termine."); };
    if (!accion && req.method === "DELETE") {
      responder(() => { if (p.estado === "publicando") throw error(409, "Se está publicando ahora mismo."); guardar(lista().filter(x => x.id !== id)); for (const e of ["mp4", "jpg"]) fs.rmSync(path.join(carpeta, `${p.archivo}.${e}`), { force: true }); setTimeout(rellenar, 5000); return { ok: true }; });
      return true;
    }
    if (!accion && req.method === "PUT") {
      readJson(req, 64 * 1024).then(b => {
        ocupado(); if (p.estado === "publicado") throw error(409, "Ya está publicado en Instagram: los cambios se hacen allí.");
        const c = {};
        if (typeof b.texto === "string") c.texto = b.texto.slice(0, 2000);
        if (Array.isArray(b.hashtags)) c.hashtags = b.hashtags.map(h => String(h).replace(/^#/, "").replace(/\s+/g, "").toLowerCase()).filter(Boolean).slice(0, 25);
        if (b.guion && typeof b.guion === "object") { c.guion = guionDe(b.guion); c.videoDesactualizado = true; }
        return vista(cambiar(id, c));
      }).then(d => json(res, 200, d)).catch(e => json(res, e.status || 400, { error: e.message }));
      return true;
    }
    if (accion === "video" && req.method === "POST") { responder(() => { ocupado(); if (!p.guion) throw error(409, "Este reel no tiene guion."); trabajo(id, () => montar(id), "Vídeo actualizado"); return vista(lista().find(x => x.id === id)); }, 202); req.resume(); return true; }
    if (accion === "ia" && req.method === "POST") {
      readJson(req, 8192).then(({ instrucciones }) => {
        ocupado(); instrucciones = String(instrucciones || "").trim().slice(0, 1000); if (!instrucciones) throw error(400, "Escribe qué quieres cambiar.");
        const articulo = p.origen?.blogId ? loadCollection(blogFile).find(a => a.id === p.origen.blogId) : null;
        cambiar(id, x => ({ historial: [...(x.historial || []), { fecha: new Date().toISOString(), instrucciones, por: user.name }].slice(-20) }));
        trabajo(id, async () => {
          const g = await escribirGuion({ tema: p.origen?.tema || p.titulo, articulo, indicaciones: instrucciones, anterior: { ...p.guion, texto: p.texto, hashtags: p.hashtags } });
          cambiar(id, { guion: guionDe(g), texto: g.texto, hashtags: g.hashtags, titulo: g.gancho || p.titulo });
          await montar(id);
        }, "Cambios hechos en el reel");
        return vista(lista().find(x => x.id === id));
      }).then(d => json(res, 202, d)).catch(e => json(res, e.status || 400, { error: e.message }));
      return true;
    }
    if (accion === "publicar" && req.method === "POST") { req.resume(); responder(() => { ocupado(); if (p.estado === "publicado") throw error(409, "Ya está publicado."); if (p.videoDesactualizado) throw error(409, "Has cambiado el guion: actualiza el vídeo antes de publicar."); token() || (() => { throw error(503, "Falta conectar la cuenta de Instagram."); })(); trabajo(id, () => publicar(id), "Reel publicado en Instagram"); return vista(lista().find(x => x.id === id)); }, 202); return true; }
    if (accion === "programar" && req.method === "POST") {
      readJson(req, 4096).then(({ fecha }) => {
        ocupado(); const t = Date.parse(fecha || "");
        if (!t || t < Date.now() + 60e3) throw error(400, "Elige una fecha y hora futuras.");
        if (p.videoDesactualizado) throw error(409, "Has cambiado el guion: actualiza el vídeo antes de programarlo.");
        setTimeout(rellenar, 5000);
        return vista(cambiar(id, { estado: "programado", programadoPara: new Date(t).toISOString() }));
      }).then(d => json(res, 200, d)).catch(e => json(res, e.status || 400, { error: e.message }));
      return true;
    }
    if (accion === "cancelar" && req.method === "POST") { req.resume(); responder(() => { ocupado(); return vista(cambiar(id, { estado: p.estado === "programado" || p.estado === "error" ? "pendiente" : p.estado, programadoPara: "", error: "" })); }); return true; }
    req.resume(); json(res, 405, { error: "Operación no permitida." }); return true;
  };
};
