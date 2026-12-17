// Gestión › Instagram (solo administración). Trabaja sobre la carpeta «videos-virales» del servidor
// (VIDEOS_VIRALES_RUTA, por defecto APP_AM_PRUEBAS/videos-virales), donde la IA hace los reels con el motor y las
// reglas de cada marca (marcas/<marca>/: ficha.md, marca/, ideas.md, proyectos/, salida/):
//  · Pendientes: los vídeos terminados de marcas/<marca>/salida/<tema>/<tema>.mp4 que aún no se han publicado.
//  · El texto de la publicación lo escribe la IA a partir del guion del vídeo (proyectos/<tema>/guion.txt) y la ficha
//    de la marca; se puede corregir. Se guarda también en salida/<tema>/instagram.txt.
//  · Publicar ya o programar. Lo publicado se lee de la propia cuenta de Instagram.
//  · Pedir un vídeo nuevo (tema de ideas.md o uno nuevo): queda en cola en marcas/<marca>/pedidos.md para que la IA
//    lo haga con el motor; al aparecer en salida, sale en Pendientes.
// API de Instagram: INSTAGRAM_TOKEN e INSTAGRAM_USER_ID. Vale el token del inicio de sesión de Instagram (empieza por «IG»,
// va contra graph.instagram.com y se renueva solo) o el token de usuario del sistema del inicio de sesión unificado de Meta
// (empieza por «EAA», va contra graph.facebook.com y no caduca; con este, INSTAGRAM_USER_ID es el id de la cuenta de Instagram).
// Instagram descarga el vídeo desde APP_PUBLIC_URL (por defecto https://app.asesoriamolinero.es)/ig-media/… (firmado).
"use strict";
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");

const MODELO = process.env.ANTHROPIC_INSTAGRAM_MODEL || process.env.ANTHROPIC_BLOG_MODEL || "claude-opus-5-5";
const IG_INSTAGRAM = "https://graph.instagram.com/v23.0", IG_FACEBOOK = "https://graph.facebook.com/v23.0";
// Token del inicio de sesión de Instagram («IG…») o de Meta / usuario del sistema («EAA…»).
const esTokenInstagram = t => /^IG/.test(String(t || ""));
const error = (status, message) => Object.assign(new Error(message), { status });
const MARCA_DEFECTO = "propymes";
const nombreValido = v => /^[a-z0-9][a-z0-9_-]{0,80}$/i.test(String(v || ""));

module.exports = function createInstagram({ dataDirectory, push, adminIds, json, readJson, requireUser, videosVirales }) {
  const file = path.join(dataDirectory, "instagram-vv.json"), tokenFile = path.join(dataDirectory, "instagram-token.json");
  // Restos del generador de vídeos de texto anterior: fuera.
  fs.rmSync(path.join(dataDirectory, "instagram.json"), { force: true });
  fs.rmSync(path.join(dataDirectory, "instagram"), { recursive: true, force: true });

  const publico = () => (process.env.APP_PUBLIC_URL || "https://app.asesoriamolinero.es").replace(/\/+$/, "");
  const cargar = () => { try { const d = JSON.parse(fs.readFileSync(file, "utf8")); return { videos: d.videos || {}, pedidos: d.pedidos || [] }; } catch { return { videos: {}, pedidos: [] }; } };
  const guardar = d => { fs.mkdirSync(dataDirectory, { recursive: true }); const t = `${file}.tmp`; fs.writeFileSync(t, JSON.stringify(d)); fs.renameSync(t, file); };
  function cambiarVideo(clave, cambios) { const d = cargar(), v = d.videos[clave] = { ...(d.videos[clave] || {}), ...cambios, editado: new Date().toISOString() }; guardar(d); return v; }
  const avisar = (title, body) => { try { push.notify(adminIds(null), "web", { title, body: String(body || "").slice(0, 200), url: "/", tag: `ig-${Date.now()}` }); } catch {} };

  // ---- Token de Instagram (se renueva solo; el renovado se guarda en el volumen) ----
  function token() {
    const env = String(process.env.INSTAGRAM_TOKEN || "").trim(); if (!env) return "";
    try { const t = JSON.parse(fs.readFileSync(tokenFile, "utf8")); if (t.base === crypto.createHash("sha256").update(env).digest("hex") && t.token) return t.token; } catch {}
    return env;
  }
  async function renovarToken() {
    const env = String(process.env.INSTAGRAM_TOKEN || "").trim(), t = token(); if (!t || !esTokenInstagram(t)) return;   // los de Meta no caducan
    let datos = {}; try { datos = JSON.parse(fs.readFileSync(tokenFile, "utf8")); } catch {}
    const base = crypto.createHash("sha256").update(env).digest("hex");
    if (datos.base === base && Date.now() - (datos.renovado || 0) < 6 * 864e5) return;
    try {
      const r = await fetch(`https://graph.instagram.com/refresh_access_token?grant_type=ig_refresh_token&access_token=${encodeURIComponent(t)}`, { signal: AbortSignal.timeout(20000) });
      const d = await r.json();
      if (r.ok && d.access_token) fs.writeFileSync(tokenFile, JSON.stringify({ base, token: d.access_token, renovado: Date.now() }), { mode: 0o600 });
      else console.warn("[instagram] No se pudo renovar el token:", d.error?.message || r.status);
    } catch (e) { console.warn("[instagram] Renovar token:", e.message); }
  }
  async function ig(ruta, { method = "GET", params = {} } = {}) {
    const t = token(); if (!t) throw error(503, "Falta conectar la cuenta de Instagram (INSTAGRAM_TOKEN en Railway).");
    const q = new URLSearchParams({ ...params, access_token: t });
    const base = esTokenInstagram(t) ? IG_INSTAGRAM : IG_FACEBOOK;
    const r = await fetch(`${base}/${ruta}${method === "GET" ? `?${q}` : ""}`, { method, signal: AbortSignal.timeout(30000), ...(method === "GET" ? {} : { body: q }) });
    const d = await r.json().catch(() => ({}));
    if (!r.ok || d.error) throw error(502, `Instagram: ${d.error?.error_user_msg || d.error?.message || r.status}`);
    return d;
  }
  let cuenta = null, cuentaAt = 0;
  async function miCuenta() {
    if (cuenta && Date.now() - cuentaAt < 30 * 60e3) return cuenta;
    const campos = "username,name,profile_picture_url,followers_count,media_count";
    let d;
    if (esTokenInstagram(token())) {
      d = await ig("me", { params: { fields: `user_id,${campos}` } });
    } else {
      // Token de Meta: «me» es el usuario del sistema, así que se lee la cuenta de Instagram por su id.
      let id = String(process.env.INSTAGRAM_USER_ID || "").trim();
      if (!id) {
        const p = await ig("me/accounts", { params: { fields: "instagram_business_account" } }).catch(() => ({}));
        id = (p.data || []).map(x => x.instagram_business_account?.id).find(Boolean) || "";
      }
      if (!id) throw error(503, "Falta INSTAGRAM_USER_ID en Railway (el id de la cuenta de Instagram).");
      d = { ...(await ig(id, { params: { fields: campos } })), user_id: id };
    }
    cuenta = { id: String(process.env.INSTAGRAM_USER_ID || d.user_id || d.id), username: d.username, foto: d.profile_picture_url || "", seguidores: d.followers_count };
    cuentaAt = Date.now(); return cuenta;
  }
  let publicadas = null, publicadasAt = 0;
  async function leerPublicadas(forzar) {
    if (!forzar && publicadas && Date.now() - publicadasAt < 5 * 60e3) return publicadas;
    const c = await miCuenta();
    const d = await ig(`${c.id}/media`, { params: { fields: "id,caption,media_type,thumbnail_url,media_url,permalink,timestamp,like_count,comments_count", limit: "24" } });
    publicadas = (d.data || []).map(m => ({ id: m.id, texto: m.caption || "", imagen: m.thumbnail_url || (m.media_type !== "VIDEO" ? m.media_url : ""), enlace: m.permalink, fecha: m.timestamp, megusta: m.like_count, comentarios: m.comments_count }));
    publicadasAt = Date.now(); return publicadas;
  }

  // ---- Lo que hay en la carpeta de la marca ----
  async function marcas() {
    return (await videosVirales.listar(["marcas"])).filter(e => e.carpeta && !e.nombre.startsWith("_")).map(e => e.nombre);
  }
  const cache = new Map();   // marca → { at, videos }
  async function videosDe(marca, forzar) {
    const c = cache.get(marca);
    if (!forzar && c && Date.now() - c.at < 60e3) return c.videos;
    const salida = (await videosVirales.listar(["marcas", marca, "salida"])).filter(e => e.carpeta);
    const videos = (await Promise.all(salida.map(async s => {
      try {
        const archivos = await videosVirales.listar(["marcas", marca, "salida", s.nombre]);
        const mp4 = archivos.find(a => !a.carpeta && /\.mp4$/i.test(a.nombre));
        if (!mp4) return null;
        return { tema: s.nombre, archivo: mp4.nombre, tam: mp4.tam, fecha: mp4.fecha, carrusel: archivos.some(a => a.carpeta && a.nombre === "carrusel") };
      } catch { return null; }
    }))).filter(Boolean).sort((a, b) => Date.parse(b.fecha || 0) - Date.parse(a.fecha || 0));
    cache.set(marca, { at: Date.now(), videos });
    return videos;
  }
  const claveDe = (marca, tema) => `${marca}/${tema}`;
  async function tituloDe(marca, tema) {
    try { return JSON.parse(await videosVirales.leerTexto(["marcas", marca, "proyectos", tema, "video.json"], 20000)).titulo || ""; } catch { return ""; }
  }
  // Temas de ideas.md: las líneas de lista, agrupadas por los títulos; las tachadas o con «hecho» cuentan como hechas.
  async function ideasDe(marca) {
    let texto = ""; try { texto = await videosVirales.leerTexto(["marcas", marca, "ideas.md"], 200000); } catch { return []; }
    const out = []; let grupo = "";
    for (const l of texto.split("\n")) {
      const h = l.match(/^#{1,4}\s+(.+)/); if (h) { grupo = h[1].replace(/[*_`]/g, "").trim(); continue; }
      const m = l.match(/^\s*(?:[-*+]|\d+[.)])\s+(?:\[([ xX])\]\s*)?(.+)/); if (!m) continue;
      let t = m[2].trim();
      const hecho = m[1]?.toLowerCase() === "x" || /~~.+~~/.test(t) || /\b(hecho|hecha)\b|✅|✔/i.test(t);
      t = t.replace(/~~/g, "").replace(/\*\*/g, "").replace(/`/g, "").replace(/\s*[—–-]\s*(hecho|hecha)\b.*$/i, "").replace(/\s*[✅✔].*$/, "").trim();
      if (t.length < 4) continue;
      out.push({ grupo, tema: t.slice(0, 300), hecho });
    }
    return out.slice(0, 400);
  }

  // ---- Texto de la publicación con IA (a partir del guion del vídeo y la ficha de la marca) ----
  const ESQUEMA = { type: "object", additionalProperties: false, required: ["texto", "hashtags"], properties: { texto: { type: "string" }, hashtags: { type: "array", items: { type: "string" } } } };
  async function escribirTexto(marca, tema, indicaciones = "", anterior = "") {
    if (!process.env.ANTHROPIC_API_KEY) throw error(503, "Falta ANTHROPIC_API_KEY en Railway.");
    const leer = async (partes, max) => { try { return await videosVirales.leerTexto(partes, max); } catch { return ""; } };
    const [guion, ficha, titulo] = await Promise.all([leer(["marcas", marca, "proyectos", tema, "guion.txt"], 8000), leer(["marcas", marca, "ficha.md"], 12000), tituloDe(marca, tema)]);
    if (!guion && !titulo) throw error(409, "Este vídeo no tiene guion en proyectos/: escribe el texto a mano.");
    const r = await fetch("https://api.anthropic.com/v1/messages", { method: "POST", signal: AbortSignal.timeout(120e3),
      headers: { "content-type": "application/json", "x-api-key": process.env.ANTHROPIC_API_KEY, "anthropic-version": "2023-06-01", "anthropic-beta": "server-side-fallback-2026-07-01" },
      body: JSON.stringify({ model: MODELO, max_tokens: 3000, fallbacks: "default",
        output_config: { effort: "low", format: { type: "json_schema", schema: ESQUEMA } },
        system: "Escribes el pie (caption) de Instagram para un reel ya hecho. Sigue la ficha de la marca (tono, a quién se dirige, cómo cierra) y lo que dice el vídeo; no inventes datos que no estén en el guion. " +
          "Español de España. «texto»: 2–4 párrafos cortos que enganchen desde la primera línea y aporten algo más que el vídeo, con 1–3 emojis sobrios; máx. 1100 caracteres, sin hashtags. «hashtags»: 6–10, sin «#», en minúsculas, sin espacios.",
        messages: [{ role: "user", content: `FICHA DE LA MARCA\n${ficha || "(sin ficha)"}\n\nTÍTULO DEL VÍDEO: ${titulo || tema}\n\nGUION (lo que dice la voz):\n${guion}${anterior ? `\n\nTEXTO ACTUAL:\n${anterior}` : ""}${indicaciones ? `\n\nCAMBIOS QUE PIDE EL DESPACHO:\n${indicaciones}` : ""}` }] }) });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw error(502, d.error?.message || `La IA respondió ${r.status}`);
    let g; try { g = JSON.parse((d.content || []).filter(b => b.type === "text").map(b => b.text).join("")); } catch { throw error(502, "La IA no devolvió el texto. Inténtalo otra vez."); }
    return { texto: String(g.texto || "").slice(0, 2000), hashtags: (g.hashtags || []).map(h => String(h).replace(/^#/, "").replace(/\s+/g, "").toLowerCase()).filter(Boolean).slice(0, 15) };
  }
  const textoCompleto = v => `${v.texto || ""}${v.hashtags?.length ? `\n\n${v.hashtags.map(h => `#${h}`).join(" ")}` : ""}`.trim();
  function separarTexto(t) {
    const lineas = String(t || "").trim().split("\n"), ultima = (lineas[lineas.length - 1] || "").trim();
    if (/^(#\S+\s*)+$/.test(ultima)) return { texto: lineas.slice(0, -1).join("\n").trim(), hashtags: ultima.split(/\s+/).map(h => h.replace(/^#/, "").toLowerCase()) };
    return { texto: String(t || "").trim(), hashtags: [] };
  }
  async function guardarEnServidor(marca, tema, v) { try { await videosVirales.escribir(["marcas", marca, "salida", tema, "instagram.txt"], textoCompleto(v) + "\n"); } catch (e) { console.warn("[instagram] instagram.txt:", e.message); } }
  // Textos pendientes: uno detrás de otro, en segundo plano.
  const enCola = new Set(); let escribiendo = false;
  async function procesarTextos() {
    if (escribiendo) return; escribiendo = true;
    try {
      while (enCola.size) {
        const clave = enCola.values().next().value; enCola.delete(clave);
        const [marca, tema] = clave.split("/"), v = cargar().videos[clave] || {};
        if (v.texto) continue;
        try {
          // Si ya hay instagram.txt en el servidor (escrito a mano o antes), se usa ese.
          let t = ""; try { t = await videosVirales.leerTexto(["marcas", marca, "salida", tema, "instagram.txt"], 6000); } catch {}
          const nuevo = t.trim() ? separarTexto(t) : await escribirTexto(marca, tema);
          const hecho = cambiarVideo(clave, { ...nuevo, errorTexto: "" });
          if (!t.trim()) await guardarEnServidor(marca, tema, hecho);
        } catch (e) { cambiarVideo(clave, { errorTexto: e.message }); console.warn("[instagram] texto", clave, e.message); }
      }
    } finally { escribiendo = false; }
  }

  // ---- Enlaces firmados para que Instagram descargue el vídeo (caducan a las 6 horas) ----
  const secreto = () => process.env.PP_PUENTE_CLAVE || process.env.WEB_ADJUNTOS_CLAVE || process.env.ANTHROPIC_API_KEY || "ig";
  const firma = (clave, exp) => crypto.createHmac("sha256", secreto()).update(`${clave}.${exp}`).digest("hex").slice(0, 32);
  function enlacePublico(marca, tema, archivo) {
    const exp = Math.floor(Date.now() / 1000) + 6 * 3600, clave = `${marca}/${tema}/${archivo}`;
    return `${publico()}/ig-media/${encodeURIComponent(marca)}/${encodeURIComponent(tema)}/${encodeURIComponent(archivo)}?exp=${exp}&sig=${firma(clave, exp)}`;
  }
  // ---- Copia local de los vídeos (volumen de la app) ----
  // El servidor de archivos va por Internet y cada trozo del vídeo tardaba en llegar: el vídeo se descarga entero una
  // vez y se sirve desde aquí (con «Range», como un archivo normal). Hasta CACHE_MAX; se borran los menos usados.
  const cacheDir = path.join(dataDirectory, "instagram-cache"), CACHE_MAX = Number(process.env.INSTAGRAM_CACHE_MB || 2500) * 1024 * 1024;
  const descargas = new Map();
  const nombreCache = (partes, tam) => crypto.createHash("sha1").update(`${partes.join("/")}|${tam || 0}`).digest("hex") + path.extname(partes[partes.length - 1]).toLowerCase();
  function limpiarCache() {
    try {
      const fs1 = fs.readdirSync(cacheDir).filter(f => !f.endsWith(".part")).map(f => { const st = fs.statSync(path.join(cacheDir, f)); return { f, tam: st.size, uso: st.atimeMs }; }).sort((a, b) => a.uso - b.uso);
      let total = fs1.reduce((t, x) => t + x.tam, 0);
      for (const x of fs1) { if (total <= CACHE_MAX) break; fs.rmSync(path.join(cacheDir, x.f), { force: true }); total -= x.tam; }
    } catch {}
  }
  function local(partes, tam) {
    fs.mkdirSync(cacheDir, { recursive: true });
    const f = path.join(cacheDir, nombreCache(partes, tam));
    if (fs.existsSync(f) && (!tam || fs.statSync(f).size === tam)) { const t = new Date(); try { fs.utimesSync(f, t, t); } catch {} return Promise.resolve(f); }
    if (descargas.has(f)) return descargas.get(f);
    const tarea = (async () => {
      const r = await videosVirales.leer(partes), tmp = `${f}.${process.pid}.part`, out = fs.createWriteStream(tmp), lector = r.body.getReader();
      try {
        for (;;) { const { done, value } = await lector.read(); if (done) break; if (!out.write(Buffer.from(value))) await new Promise(ok => out.once("drain", ok)); }
        await new Promise((ok, ko) => out.end(e => e ? ko(e) : ok()));
        if (tam && fs.statSync(tmp).size !== tam) throw new Error("La descarga del vídeo quedó incompleta.");
        fs.renameSync(tmp, f); limpiarCache(); return f;
      } catch (e) { out.destroy(); fs.rmSync(tmp, { force: true }); throw e; }
    })().finally(() => descargas.delete(f));
    descargas.set(f, tarea);
    return tarea;
  }
  async function enviarArchivo(req, res, partes, tam, tipo) {
    const f = await local(partes, tam), total = fs.statSync(f).size;
    const m = /^bytes=(\d*)-(\d*)$/.exec(String(req.headers.range || "").trim());
    const cab = { "Content-Type": tipo, "Accept-Ranges": "bytes", "Cache-Control": "private, max-age=3600" };
    if (m && (m[1] || m[2])) {
      let ini = m[1] ? Number(m[1]) : Math.max(0, total - Number(m[2])), fin = m[1] && m[2] ? Math.min(Number(m[2]), total - 1) : total - 1;
      if (ini >= total || ini > fin) { res.writeHead(416, { "Content-Range": `bytes */${total}` }); return res.end(); }
      res.writeHead(206, { ...cab, "Content-Length": fin - ini + 1, "Content-Range": `bytes ${ini}-${fin}/${total}` });
      if (req.method === "HEAD") return res.end();
      return fs.createReadStream(f, { start: ini, end: fin }).pipe(res);
    }
    res.writeHead(200, { ...cab, "Content-Length": total });
    if (req.method === "HEAD") return res.end();
    fs.createReadStream(f).pipe(res);
  }
  const enviarVideo = (req, res, partes, tam) => enviarArchivo(req, res, partes, tam, "video/mp4");
  // Se van copiando en segundo plano, uno detrás de otro, para que al darle a reproducir ya estén.
  let calentando = false;
  async function calentar(marca, lista) {
    if (calentando) return; calentando = true;
    try { for (const v of lista) { try { await local(["marcas", marca, "salida", v.tema, v.archivo], v.tam); } catch (e) { console.warn("[instagram] copia", v.tema, e.message); } } }
    finally { calentando = false; }
  }
  // Portada: la primera imagen del carrusel del vídeo (si la tiene).
  async function portadaDe(marca, tema) {
    const l = (await videosVirales.listar(["marcas", marca, "salida", tema, "carrusel"])).filter(e => !e.carpeta && /\.(png|jpe?g|webp)$/i.test(e.nombre)).sort((a, b) => a.nombre.localeCompare(b.nombre));
    if (!l.length) throw error(404, "Sin portada.");
    return l[0];
  }

  // ---- Publicar ----
  async function publicar(clave) {
    const [marca, tema] = clave.split("/"), v = cargar().videos[clave] || {};
    const video = (await videosDe(marca, true)).find(x => x.tema === tema);
    if (!video) throw error(404, "No se encuentra el vídeo en la carpeta salida.");
    const c = await miCuenta();
    const cont = await ig(`${c.id}/media`, { method: "POST", params: { media_type: "REELS", video_url: enlacePublico(marca, tema, video.archivo), caption: textoCompleto(v).slice(0, 2200), share_to_feed: "true" } });
    for (let i = 0; i < 60; i++) {
      await new Promise(r => setTimeout(r, 10000));
      const s = await ig(cont.id, { params: { fields: "status_code,status" } });
      if (s.status_code === "FINISHED") break;
      if (s.status_code === "ERROR" || s.status_code === "EXPIRED") throw error(502, `Instagram no pudo procesar el vídeo (${s.status || s.status_code}).`);
      if (i === 59) throw error(504, "Instagram tardó más de 10 minutos en procesar el vídeo.");
    }
    const pub = await ig(`${c.id}/media_publish`, { method: "POST", params: { creation_id: cont.id } });
    let enlace = ""; try { enlace = (await ig(pub.id, { params: { fields: "permalink" } })).permalink || ""; } catch {}
    cambiarVideo(clave, { estado: "publicado", publicado: new Date().toISOString(), igId: pub.id, enlace, programadoPara: "" });
    publicadas = null;
  }
  function lanzarPublicacion(clave) {
    cambiarVideo(clave, { estado: "publicando", error: "" });
    (async () => {
      try { await publicar(clave); avisar("Reel publicado en Instagram", clave.split("/")[1]); }
      catch (e) { console.warn("[instagram] publicar", clave, e.message); cambiarVideo(clave, { estado: "error", error: e.message }); avisar("No se pudo publicar en Instagram", `${clave.split("/")[1]} · ${e.message}`); }
    })();
  }
  setInterval(() => {
    if (!token()) return;
    for (const [clave, v] of Object.entries(cargar().videos)) if (v.estado === "programado" && v.programadoPara && Date.parse(v.programadoPara) <= Date.now()) { lanzarPublicacion(clave); break; }
  }, 60e3).unref?.();
  setTimeout(renovarToken, 20e3).unref?.(); setInterval(renovarToken, 12 * 3600e3).unref?.();

  // ---- Pedidos de vídeo (cola en marcas/<marca>/pedidos.md, que lee la IA que hace los vídeos) ----
  async function escribirPedidos(marca) {
    const l = cargar().pedidos.filter(p => p.marca === marca && p.estado === "en_cola");
    const md = `# Pedidos de vídeo desde la app\n\nLos pide el despacho desde Gestión › Instagram de la app de Asesoría Molinero. Hazlos en orden, uno por conversación,\nsiguiendo AGENTS.md y la ficha de la marca. Cuando el vídeo esté en salida/<tema>/, quítalo de esta lista.\n\n` +
      (l.length ? l.map(p => `- [ ] ${p.tema}${p.indicaciones ? ` — ${p.indicaciones.replace(/\n+/g, " ")}` : ""} (pedido el ${new Date(p.creado).toLocaleDateString("es-ES")} por ${p.por})`).join("\n") : "_(no hay pedidos)_") + "\n";
    await videosVirales.escribir(["marcas", marca, "pedidos.md"], md, "text/markdown; charset=utf-8");
  }

  return function handle(req, res, requestPath) {
    // Vídeo público y firmado para que Instagram lo descargue al publicar.
    if (requestPath.startsWith("/ig-media/") && ["GET", "HEAD"].includes(req.method)) {
      const m = requestPath.match(/^\/ig-media\/([^/]+)\/([^/]+)\/([^/]+\.mp4)$/), u = new URL(req.url, "http://x");
      let partes = null; try { partes = m && [decodeURIComponent(m[1]), decodeURIComponent(m[2]), decodeURIComponent(m[3])]; } catch {}
      const exp = Number(u.searchParams.get("exp")), sig = String(u.searchParams.get("sig") || "");
      const ok = partes && partes.every(x => x && !/[\\/]|^\.\.?$/.test(x)) && exp * 1000 > Date.now() && sig.length === 32 && crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(firma(partes.join("/"), exp)));
      if (!ok) { json(res, 403, { error: "Enlace no válido o caducado." }); return true; }
      videosDe(partes[0]).then(l => enviarVideo(req, res, ["marcas", partes[0], "salida", partes[1], partes[2]], l.find(x => x.tema === partes[1])?.tam))
        .catch(e => { if (!res.headersSent) json(res, e.status || 502, { error: e.message }); else res.end(); });
      return true;
    }
    if (!requestPath.startsWith("/api/instagram")) return false;
    const user = requireUser(req, res); if (!user) return true;
    if (user.role !== "admin") { req.resume(); json(res, 403, { error: "Acceso reservado a administradores." }); return true; }
    const url = new URL(req.url, "http://x"), marca = url.searchParams.get("marca") || MARCA_DEFECTO;
    if (!nombreValido(marca)) { req.resume(); json(res, 400, { error: "Marca no válida." }); return true; }
    const responder = (fn, ok = 200) => Promise.resolve().then(fn).then(d => json(res, ok, d)).catch(e => json(res, e.status || 400, { error: e.message || "No se pudo completar." }));

    if (requestPath === "/api/instagram" && req.method === "GET") {
      responder(async () => {
        let c = null, aviso = "";
        if (token()) { try { c = await miCuenta(); } catch (e) { aviso = e.message; } } else aviso = "Falta conectar la cuenta de Instagram.";
        const [lista, todas] = await Promise.all([videosDe(marca, url.searchParams.has("refrescar")), marcas().catch(() => [marca])]);
        let d = cargar();
        const faltan = lista.filter(v => !d.videos[claveDe(marca, v.tema)]?.titulo);
        if (faltan.length) { const ts = await Promise.all(faltan.map(v => tituloDe(marca, v.tema))); faltan.forEach((v, i) => { if (ts[i]) cambiarVideo(claveDe(marca, v.tema), { titulo: ts[i] }); }); d = cargar(); }
        const videos = lista.map(v => {
          const clave = claveDe(marca, v.tema), s = d.videos[clave] || {};
          if (!s.texto && !s.errorTexto && process.env.ANTHROPIC_API_KEY) enCola.add(clave);
          return { clave, tema: v.tema, titulo: s.titulo || v.tema.replace(/-/g, " "), fecha: v.fecha, carrusel: v.carrusel, estado: s.estado || "pendiente", texto: s.texto || "", hashtags: s.hashtags || [], escribiendo: !s.texto && enCola.has(clave), errorTexto: s.errorTexto || "", programadoPara: s.programadoPara || "", publicado: s.publicado || "", enlace: s.enlace || "", error: s.error || "", video: `/api/instagram/video?marca=${encodeURIComponent(marca)}&tema=${encodeURIComponent(v.tema)}`, portada: v.carrusel ? `/api/instagram/portada?marca=${encodeURIComponent(marca)}&tema=${encodeURIComponent(v.tema)}` : "" };
        });
        if (enCola.size) setTimeout(procesarTextos, 100);
        setTimeout(() => calentar(marca, lista.filter(v => !["publicado", "descartado"].includes(d.videos[claveDe(marca, v.tema)]?.estado))), 200);
        const hechos = new Set(lista.map(v => v.tema));
        const pedidos = d.pedidos.filter(p => p.marca === marca);
        return { cuenta: c, aviso, marca, marcas: todas, videos, pedidos, hechos: [...hechos], ia: Boolean(process.env.ANTHROPIC_API_KEY) };
      });
      return true;
    }
    if (requestPath === "/api/instagram/ideas" && req.method === "GET") { responder(async () => ({ ideas: await ideasDe(marca) })); return true; }
    if (requestPath === "/api/instagram/publicadas" && req.method === "GET") { responder(async () => ({ publicadas: await leerPublicadas(url.searchParams.has("refrescar")) })); return true; }
    if (requestPath === "/api/instagram/video" && ["GET", "HEAD"].includes(req.method)) {
      const tema = url.searchParams.get("tema") || "";
      if (!nombreValido(tema)) { json(res, 400, { error: "Vídeo no válido." }); return true; }
      videosDe(marca).then(l => { const v = l.find(x => x.tema === tema); if (!v) throw error(404, "No encontrado."); return enviarVideo(req, res, ["marcas", marca, "salida", tema, v.archivo], v.tam); })
        .catch(e => { if (!res.headersSent) json(res, e.status || 502, { error: e.message }); else res.end(); });
      return true;
    }
    if (requestPath === "/api/instagram/portada" && ["GET", "HEAD"].includes(req.method)) {
      const tema = url.searchParams.get("tema") || "";
      if (!nombreValido(tema)) { json(res, 400, { error: "Vídeo no válido." }); return true; }
      portadaDe(marca, tema).then(p => enviarArchivo(req, res, ["marcas", marca, "salida", tema, "carrusel", p.nombre], p.tam, /\.png$/i.test(p.nombre) ? "image/png" : /\.webp$/i.test(p.nombre) ? "image/webp" : "image/jpeg"))
        .catch(e => { if (!res.headersSent) json(res, e.status || 502, { error: e.message }); else res.end(); });
      return true;
    }
    if (requestPath === "/api/instagram/pedir" && req.method === "POST") {
      readJson(req, 8192).then(async ({ tema, indicaciones }) => {
        tema = String(tema || "").trim().slice(0, 300); if (!tema) throw error(400, "Elige un tema o escribe uno.");
        const d = cargar(), p = { id: crypto.randomBytes(6).toString("hex"), marca, tema, indicaciones: String(indicaciones || "").trim().slice(0, 1000), estado: "en_cola", creado: new Date().toISOString(), por: user.name };
        d.pedidos.unshift(p); d.pedidos = d.pedidos.slice(0, 200); guardar(d);
        await escribirPedidos(marca).catch(e => console.warn("[instagram] pedidos.md:", e.message));
        return p;
      }).then(p => json(res, 201, p)).catch(e => json(res, e.status || 400, { error: e.message }));
      return true;
    }
    const mp = requestPath.match(/^\/api\/instagram\/pedidos\/([0-9a-f]{12})$/);
    if (mp && req.method === "DELETE") {
      req.resume(); responder(async () => { const d = cargar(); d.pedidos = d.pedidos.filter(p => p.id !== mp[1]); guardar(d); await escribirPedidos(marca).catch(() => {}); return { ok: true }; });
      return true;
    }
    const m = requestPath.match(/^\/api\/instagram\/videos\/(texto|ia|publicar|programar|cancelar|descartar|recuperar)$/);
    if (!m) { req.resume(); json(res, 404, { error: "No encontrado." }); return true; }
    readJson(req, 64 * 1024).then(async body => {
      const tema = String(body.tema || ""); if (!nombreValido(tema)) throw error(400, "Vídeo no válido.");
      const clave = claveDe(marca, tema), v = cargar().videos[clave] || {}, accion = m[1];
      if (v.estado === "publicando" && accion !== "texto") throw error(409, "Se está publicando ahora mismo.");
      if (accion === "texto") {
        if (v.estado === "publicado") throw error(409, "Ya está publicado: los cambios se hacen en Instagram.");
        const nuevo = { texto: String(body.texto || "").slice(0, 2000), hashtags: (Array.isArray(body.hashtags) ? body.hashtags : String(body.hashtags || "").split(/[\s,]+/)).map(h => String(h).replace(/^#/, "").toLowerCase()).filter(Boolean).slice(0, 25), errorTexto: "" };
        const r = cambiarVideo(clave, nuevo); await guardarEnServidor(marca, tema, r); return r;
      }
      if (accion === "ia") {
        const instr = String(body.instrucciones || "").trim().slice(0, 1000);
        const nuevo = await escribirTexto(marca, tema, instr, v.texto ? textoCompleto(v) : "");
        const r = cambiarVideo(clave, { ...nuevo, errorTexto: "" }); await guardarEnServidor(marca, tema, r); return r;
      }
      if (accion === "publicar") {
        if (v.estado === "publicado") throw error(409, "Ya está publicado.");
        if (!v.texto) throw error(409, "Falta el texto de la publicación.");
        if (!token()) throw error(503, "Falta conectar la cuenta de Instagram.");
        lanzarPublicacion(clave); return cargar().videos[clave];
      }
      if (accion === "programar") {
        const t = Date.parse(body.fecha || ""); if (!t || t < Date.now() + 60e3) throw error(400, "Elige una fecha y hora futuras.");
        if (!v.texto) throw error(409, "Falta el texto de la publicación.");
        return cambiarVideo(clave, { estado: "programado", programadoPara: new Date(t).toISOString(), error: "" });
      }
      if (accion === "cancelar") return cambiarVideo(clave, { estado: "pendiente", programadoPara: "", error: "" });
      if (accion === "descartar") return cambiarVideo(clave, { estado: "descartado", programadoPara: "" });
      if (accion === "recuperar") return cambiarVideo(clave, { estado: "pendiente" });
      throw error(400, "Acción no válida.");
    }).then(d => json(res, 200, d)).catch(e => json(res, e.status || 400, { error: e.message }));
    return true;
  };
};
