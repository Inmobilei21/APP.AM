// Vídeos virales: la «matriz» está en el servidor de archivos, fuera de la carpeta de la app
// (VIDEOS_VIRALES_RUTA, por defecto «Privada AMF/videos-virales»), con una subcarpeta por marca en marcas/<marca>.
// Este módulo lee esa carpeta con las mismas credenciales WebDAV de la app (rutas absolutas desde la raíz del servidor).
"use strict";

module.exports = function createVideosVirales({ webdavBaseUrl, davHeaders }) {
  const BASE = String(process.env.VIDEOS_VIRALES_RUTA || "Privada AMF/videos-virales").split("/").filter(Boolean);
  const url = partes => `${webdavBaseUrl}/${[...BASE, ...partes].map(encodeURIComponent).join("/")}`;
  const PROPS = '<?xml version="1.0" encoding="utf-8"?><d:propfind xmlns:d="DAV:"><d:prop><d:resourcetype/><d:getcontentlength/><d:getcontenttype/><d:getlastmodified/></d:prop></d:propfind>';
  const dec = v => { try { return decodeURIComponent(v); } catch { return v; } };
  async function listar(partes) {
    const r = await fetch(url(partes), { method: "PROPFIND", headers: davHeaders({ Depth: "1", "Content-Type": "application/xml" }), body: PROPS, signal: AbortSignal.timeout(20000) });
    if (!r.ok && r.status !== 207) throw Object.assign(new Error(`El servidor respondió ${r.status} en ${[...BASE, ...partes].join("/")}`), { status: r.status });
    const xml = await r.text(), base = new URL(url(partes)).pathname.replace(/\/+$/, "");
    return [...xml.matchAll(/<(?:[^:>]+:)?response\b[^>]*>([\s\S]*?)<\/(?:[^:>]+:)?response>/gi)].map(m => {
      const b = m[1], val = n => (b.match(new RegExp(`<(?:[^:>]+:)?${n}[^>]*>([\\s\\S]*?)<\\/(?:[^:>]+:)?${n}>`, "i")) || [])[1] || "";
      const href = dec(val("href")).replace(/\/+$/, "");
      return { nombre: href.split("/").pop(), carpeta: /<(?:[^:>]+:)?collection\b/i.test(b), tam: Number(val("getcontentlength")) || 0, fecha: val("getlastmodified"), propia: href === dec(base) };
    }).filter(e => !e.propia && e.nombre && !e.nombre.startsWith("#") && !/^@eaDir$/i.test(e.nombre));
  }
  async function leerTexto(partes, max = 60000) {
    const r = await fetch(url(partes), { headers: davHeaders(), signal: AbortSignal.timeout(20000) });
    if (!r.ok) throw Object.assign(new Error(`El servidor respondió ${r.status}`), { status: r.status });
    return (await r.text()).slice(0, max);
  }
  // Lectura en flujo (vídeos), con «Range» para poder saltar dentro del vídeo.
  async function leer(partes, extra = {}) {
    const r = await fetch(url(partes), { headers: davHeaders(extra), signal: AbortSignal.timeout(300000) });
    if (!r.ok) throw Object.assign(new Error(`El servidor respondió ${r.status}`), { status: r.status });
    return r;
  }
  async function escribir(partes, datos, tipo = "text/plain; charset=utf-8") {
    const cuerpo = Buffer.isBuffer(datos) ? datos : Buffer.from(String(datos), "utf8");
    const r = await fetch(url(partes), { method: "PUT", headers: davHeaders({ "Content-Type": tipo, "Content-Length": String(cuerpo.length) }), body: cuerpo, signal: AbortSignal.timeout(60000) });
    if (!r.ok && ![201, 204].includes(r.status)) throw Object.assign(new Error(`El servidor respondió ${r.status} al guardar`), { status: r.status });
  }

  // Diagnóstico al arrancar (VIDEOS_VIRALES_DIAG=1): estructura y documentos de la matriz en el registro.
  async function diagnostico() {
    const log = (...a) => console.log("[videos-virales]", ...a);
    // Qué ve la app desde la raíz del servidor y desde su propia carpeta
    log("WEBDAV_ROOT:", process.env.WEBDAV_ROOT || "(sin definir)", "· base:", webdavBaseUrl.replace(/\/\/[^/]*@/, "//"));
    for (const [n, u] of [["raíz", `${webdavBaseUrl}/`], ["carpeta de la app", `${webdavBaseUrl}/${String(process.env.WEBDAV_ROOT || "").split("/").filter(Boolean).map(encodeURIComponent).join("/")}/`], ["Privada AMF/", `${webdavBaseUrl}/${encodeURIComponent("Privada AMF")}/`], ["videos-virales/", `${url([])}/`]]) {
      try {
        const r = await fetch(u, { method: "PROPFIND", headers: davHeaders({ Depth: "1", "Content-Type": "application/xml" }), body: PROPS, signal: AbortSignal.timeout(20000) });
        const xml = await r.text();
        log(`${n}: ${r.status}`, [...xml.matchAll(/<(?:[^:>]+:)?href[^>]*>([\s\S]*?)<\/(?:[^:>]+:)?href>/gi)].map(m => dec(m[1])).slice(0, 40).join(" · ").slice(0, 3000));
      } catch (e) { log(`${n}: ${e.message}`); }
    }
    try {
      const raiz = await listar([]);
      log("raíz:", raiz.map(e => e.nombre + (e.carpeta ? "/" : ` (${e.tam})`)).join(" · "));
      for (const sub of ["marcas", "motor", "referencias"]) {
        try { log(`${sub}:`, (await listar([sub])).map(e => e.nombre + (e.carpeta ? "/" : ` (${e.tam})`)).join(" · ")); } catch (e) { log(`${sub}: ${e.message}`); }
      }
      for (const m of ["propymes", "_plantilla"]) {
        try {
          const ms = await listar(["marcas", m]); log(`marcas/${m}:`, ms.map(e => e.nombre + (e.carpeta ? "/" : ` (${e.tam})`)).join(" · "));
          try { log(`marcas/${m}/marca:`, (await listar(["marcas", m, "marca"])).map(e => e.nombre + (e.carpeta ? "/" : ` (${e.tam})`)).join(" · ")); } catch {}
        } catch (e) { log(`marcas/${m}: ${e.message}`); }
      }
      const proyectos = await listar(["marcas", "propymes", "proyectos"]);
      log("proyectos propymes:", proyectos.map(e => e.nombre).join(" · "));
      for (const p of proyectos.filter(e => e.carpeta).slice(0, 3)) {
        const fs1 = await listar(["marcas", "propymes", "proyectos", p.nombre]);
        log(`proyecto ${p.nombre}:`, fs1.map(e => e.nombre + (e.carpeta ? "/" : ` (${e.tam})`)).join(" · "));
        for (const c of fs1.filter(e => e.carpeta)) { try { log(`  ${p.nombre}/${c.nombre}:`, (await listar(["marcas", "propymes", "proyectos", p.nombre, c.nombre])).map(e => e.nombre + (e.carpeta ? "/" : ` (${e.tam})`)).join(" · ")); } catch {} }
      }
      try {
        const sal = await listar(["marcas", "propymes", "salida"]);
        log("SALIDA propymes:", sal.map(e => e.nombre + (e.carpeta ? "/" : ` (${e.tam})`)).join(" · "));
        for (const c of sal.filter(e => e.carpeta)) log(`SALIDA ${c.nombre}:`, (await listar(["marcas", "propymes", "salida", c.nombre])).map(e => e.nombre + (e.carpeta ? "/" : ` (${e.tam})`)).join(" · "));
      } catch (e) { log("SALIDA:", e.message); }
      const docs = ["COMO-SE-HACE.md", "AGENTS.md", "maquina.md", "CLAUDE.md"];
      for (const d of docs) {
        try { const t = await leerTexto([d]); t.split("\n").forEach((l, i) => log(`${d}#${String(i + 1).padStart(3, "0")}| ${l}`)); } catch (e) { log(`${d}: ${e.message}`); }
      }
      // Documentos de la marca y de un proyecto
      try {
        for (const e of (await listar(["marcas", "propymes", "marca"])).filter(e => !e.carpeta && /\.(md|txt|json)$/i.test(e.nombre)))
          (await leerTexto(["marcas", "propymes", "marca", e.nombre], 20000)).split("\n").forEach((l, i) => log(`marca/${e.nombre}#${String(i + 1).padStart(3, "0")}| ${l}`));
      } catch {}
      try {
        const p = proyectos.find(e => e.carpeta);
        if (p) for (const e of (await listar(["marcas", "propymes", "proyectos", p.nombre])).filter(e => !e.carpeta && /^(guion\.txt|notas\.md|video\.json|subtitulos\.txt|efectos\.txt)$/i.test(e.nombre)))
          (await leerTexto(["marcas", "propymes", "proyectos", p.nombre, e.nombre], 20000)).split("\n").forEach((l, i) => log(`${p.nombre}/${e.nombre}#${String(i + 1).padStart(3, "0")}| ${l}`));
      } catch {}
      log("fin del diagnóstico");
    } catch (e) { log("no se puede leer la matriz:", e.message); }
  }
  if (process.env.VIDEOS_VIRALES_DIAG === "1") setTimeout(diagnostico, 8000).unref?.();

  return { listar, leerTexto, leer, escribir, url };
};
