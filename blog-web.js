// Gestión › Blog: borradores del blog de la web de ProPymes (Wix Blog) para leerlos, corregirlos,
// pedir cambios a la IA y publicarlos desde la app, sin entrar en Wix.
// Variables en Railway (servicio APP.AM):
//   WIX_API_KEY  clave de API de Wix (permiso «Wix Blog»), creada por el propietario de la cuenta.
//   WIX_SITE_ID  sitio «ProPymes Asesores (web nueva)» (por defecto el de abajo).
//   ANTHROPIC_API_KEY  la misma del lector de facturas; ANTHROPIC_BLOG_MODEL para cambiar de modelo.
// Solo administradores. Al publicar, la web recoge el artículo en menos de 30 minutos.
"use strict";

const WIX = "https://www.wixapis.com";
const SITIO = process.env.WIX_SITE_ID || "863e167d-fa64-4337-a34e-240bce02c1e8";
const MODELO = process.env.ANTHROPIC_BLOG_MODEL || "claude-opus-5-5";

// ---------- Ricos (formato de Wix) ⇄ HTML sencillo (p, h2, h3, ul, ol, li, blockquote, strong, em, a, br) ----------
const esc = s => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
function htmlDeRico(nodes = []) {
  const texto = n => {
    let t = esc(n.textData?.text || "").replace(/\n/g, "<br>");
    for (const d of n.textData?.decorations || []) {
      if (d.type === "BOLD") t = `<strong>${t}</strong>`;
      else if (d.type === "ITALIC") t = `<em>${t}</em>`;
      else if (d.type === "LINK" && d.linkData?.link?.url) t = `<a href="${esc(d.linkData.link.url)}">${t}</a>`;
    }
    return t;
  };
  const hijos = n => (n.nodes || []).map(nodo).join("");
  const nodo = n => {
    switch (n.type) {
      case "TEXT": return texto(n);
      case "PARAGRAPH": { const h = hijos(n); return h.trim() ? `<p>${h}</p>` : ""; }
      case "HEADING": { const l = Math.min(Math.max(n.headingData?.level || 2, 2), 3); return `<h${l}>${hijos(n)}</h${l}>`; }
      case "BULLETED_LIST": return `<ul>${hijos(n)}</ul>`;
      case "ORDERED_LIST": return `<ol>${hijos(n)}</ol>`;
      case "LIST_ITEM": return `<li>${(n.nodes || []).map(x => (x.type === "PARAGRAPH" ? hijos(x) : nodo(x))).join(" ")}</li>`;
      case "BLOCKQUOTE": return `<blockquote>${hijos(n)}</blockquote>`;
      default: return "";
    }
  };
  return nodes.map(nodo).join("\n");
}
const desEsc = s => String(s).replace(/&nbsp;/g, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&");
function ricoDeHtml(html) {
  const nodos = []; let id = 0;
  const nid = () => `b${(++id).toString(36)}`;
  let bloque = null, lista = null, item = null;
  const marcas = { strong: 0, em: 0 }, enlaces = [];
  const destino = () => item || bloque;
  const abrirParrafo = () => { if (!destino()) { bloque = { type: "PARAGRAPH", id: nid(), nodes: [], paragraphData: {} }; nodos.push(bloque); } };
  const cerrarBloque = () => { bloque = null; };
  const anadirTexto = t => {
    if (!t) return;
    if (!destino()) { if (!t.trim()) return; abrirParrafo(); }
    const decorations = [];
    if (marcas.strong) decorations.push({ type: "BOLD", fontWeightValue: 700 });
    if (marcas.em) decorations.push({ type: "ITALIC", italicData: true });
    const url = enlaces[enlaces.length - 1];
    if (url) decorations.push({ type: "LINK", linkData: { link: { url, target: /^https?:\/\/(www\.)?propymesasesores\.es/.test(url) ? "SELF" : "BLANK" } } });
    const d = destino();
    const contenedor = item ? item.nodes[0] : d;
    contenedor.nodes.push({ type: "TEXT", id: "", nodes: [], textData: { text: t, decorations } });
  };
  const re = /<\s*(\/?)\s*([a-z0-9]+)([^>]*)>|([^<]+)/gi;
  let m;
  while ((m = re.exec(String(html || "")))) {
    if (m[4] !== undefined) { anadirTexto(desEsc(m[4].replace(/\s+/g, " "))); continue; }
    const cierre = m[1] === "/", tag = m[2].toLowerCase(), attrs = m[3] || "";
    if (["p", "div"].includes(tag)) { if (!item) { cerrarBloque(); if (!cierre) abrirParrafo(); } continue; }
    if (tag === "h1" || tag === "h2" || tag === "h3" || tag === "h4") {
      cerrarBloque(); lista = null; item = null;
      if (!cierre) { bloque = { type: "HEADING", id: nid(), nodes: [], headingData: { level: tag === "h3" || tag === "h4" ? 3 : 2 } }; nodos.push(bloque); }
      continue;
    }
    if (tag === "ul" || tag === "ol") {
      cerrarBloque(); item = null;
      if (cierre) lista = null;
      else { lista = { type: tag === "ul" ? "BULLETED_LIST" : "ORDERED_LIST", id: nid(), nodes: [], [tag === "ul" ? "bulletedListData" : "orderedListData"]: { indentation: 0 } }; nodos.push(lista); }
      continue;
    }
    if (tag === "li") {
      if (cierre) { item = null; continue; }
      if (!lista) { lista = { type: "BULLETED_LIST", id: nid(), nodes: [], bulletedListData: { indentation: 0 } }; nodos.push(lista); }
      item = { type: "LIST_ITEM", id: nid(), nodes: [{ type: "PARAGRAPH", id: nid(), nodes: [], paragraphData: {} }] };
      lista.nodes.push(item); continue;
    }
    if (tag === "blockquote") { cerrarBloque(); if (!cierre) { bloque = { type: "BLOCKQUOTE", id: nid(), nodes: [], blockquoteData: { indentation: 1 } }; nodos.push(bloque); } continue; }
    if (tag === "strong" || tag === "b") { marcas.strong += cierre ? -1 : 1; marcas.strong = Math.max(0, marcas.strong); continue; }
    if (tag === "em" || tag === "i") { marcas.em += cierre ? -1 : 1; marcas.em = Math.max(0, marcas.em); continue; }
    if (tag === "a") { if (cierre) enlaces.pop(); else { const h = /href\s*=\s*"([^"]*)"/i.exec(attrs) || /href\s*=\s*'([^']*)'/i.exec(attrs); enlaces.push(h && /^(https?:|mailto:|tel:)/i.test(desEsc(h[1])) ? desEsc(h[1]) : ""); } continue; }
    if (tag === "br") { anadirTexto("\n"); continue; }
  }
  // Las citas de Wix llevan párrafos dentro.
  for (const n of nodos) if (n.type === "BLOCKQUOTE") n.nodes = [{ type: "PARAGRAPH", id: nid(), nodes: n.nodes, paragraphData: {} }];
  return { nodes: nodos.filter(n => n.type.endsWith("LIST") ? n.nodes.length : (n.nodes || []).some(t => (t.textData?.text || "").trim() || t.nodes?.length)) };
}

module.exports = function createBlogWeb({ json, readJson, requireUser, push, adminIds }) {
  async function wix(method, path, body) {
    if (!process.env.WIX_API_KEY) { const e = new Error("Falta la clave WIX_API_KEY en Railway (APP.AM → Variables)."); e.status = 503; throw e; }
    const r = await fetch(WIX + path, { method, signal: AbortSignal.timeout(30e3),
      headers: { Authorization: process.env.WIX_API_KEY, "wix-site-id": SITIO, "Content-Type": "application/json" },
      body: body ? JSON.stringify(body) : undefined });
    const datos = await r.json().catch(() => ({}));
    if (!r.ok) { const e = new Error(r.status === 401 || r.status === 403 ? "Wix rechaza la clave WIX_API_KEY (revise que tenga el permiso del Blog)." : (datos.message || `Wix respondió ${r.status}`)); e.status = 502; throw e; }
    return datos;
  }
  const resumen = d => ({ id: d.id, titulo: d.title || "(sin título)", extracto: d.excerpt || "", editado: d.editedDate || d.createdDate || "",
    minutos: d.minutesToRead || 0, publicado: Boolean(d.firstPublishedDate), cambiosSinPublicar: Boolean(d.hasUnpublishedChanges) });
  const detalle = d => ({ ...resumen(d), html: htmlDeRico(d.richContent?.nodes || []) });
  async function leer(id) { return (await wix("GET", `/blog/v3/draft-posts/${encodeURIComponent(id)}?fieldsets=RICH_CONTENT`)).draftPost; }
  async function guardar(id, { titulo, extracto, html }) {
    const draftPost = {};
    if (titulo !== undefined) draftPost.title = String(titulo).trim().slice(0, 200);
    if (extracto !== undefined) draftPost.excerpt = String(extracto).trim().slice(0, 500);
    if (html !== undefined) { const rico = ricoDeHtml(html); if (!rico.nodes.length) { const e = new Error("El artículo quedaría vacío."); e.status = 400; throw e; } draftPost.richContent = rico; }
    await wix("PATCH", `/blog/v3/draft-posts/${encodeURIComponent(id)}`, { draftPost });
    return leer(id);
  }

  // Cambios pedidos con palabras: la IA devuelve el artículo completo corregido (título, extracto y cuerpo en HTML).
  async function cambiosIa(d, instrucciones) {
    if (!process.env.ANTHROPIC_API_KEY) { const e = new Error("Falta ANTHROPIC_API_KEY en Railway."); e.status = 503; throw e; }
    const actual = detalle(d);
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
        messages: [{ role: "user", content: `ARTÍCULO ACTUAL\nTítulo: ${actual.titulo}\nExtracto: ${actual.extracto}\n\nCuerpo (HTML):\n${actual.html}\n\nCAMBIOS QUE PIDE EL DESPACHO:\n${instrucciones}` }],
      }) });
    const datos = await r.json().catch(() => ({}));
    if (!r.ok) { const e = new Error(datos.error?.message || `La IA respondió ${r.status}`); e.status = 502; throw e; }
    if (datos.stop_reason === "refusal") { const e = new Error("La IA no ha podido hacer este cambio. Pruebe a pedirlo de otra forma."); e.status = 422; throw e; }
    const texto = (datos.content || []).filter(b => b.type === "text").map(b => b.text).join("");
    let res; try { res = JSON.parse(texto); } catch { const e = new Error("La IA no devolvió el artículo completo. Inténtelo otra vez."); e.status = 502; throw e; }
    const nuevo = await guardar(d.id, { titulo: res.titulo, extracto: res.extracto, html: res.html });
    return { ...detalle(nuevo), cambios: res.resumen || "" };
  }

  return {
    ricoDeHtml, htmlDeRico,
    handle(req, res, requestPath) {
      if (!requestPath.startsWith("/api/blog/")) return false;
      const user = requireUser(req, res); if (!user) return true;
      if (user.role !== "admin") { json(res, 403, { error: "Acceso reservado a administración." }); return true; }
      const m = requestPath.match(/^\/api\/blog\/borradores(?:\/([\w-]+))?(?:\/(publicar|ia))?$/);
      if (!m) { json(res, 404, { error: "No encontrado" }); return true; }
      const [, id, accion] = m;
      const fallo = error => json(res, error.status && error.status < 600 ? error.status : 502, { error: error.message || "No se pudo completar." });
      if (!id && req.method === "GET") {
        wix("GET", "/blog/v3/draft-posts?status=UNPUBLISHED&paging.limit=50")
          .then(d => json(res, 200, { borradores: (d.draftPosts || []).map(resumen), configurado: true }))
          .catch(e => e.status === 503 ? json(res, 200, { borradores: [], configurado: false, error: e.message }) : fallo(e));
        return true;
      }
      if (id && !accion && req.method === "GET") { leer(id).then(d => json(res, 200, detalle(d))).catch(fallo); return true; }
      if (id && !accion && req.method === "PUT") {
        readJson(req, 400000).then(b => guardar(id, b)).then(d => json(res, 200, detalle(d))).catch(fallo); return true;
      }
      if (id && accion === "ia" && req.method === "POST") {
        readJson(req, 20000).then(async b => {
          const instrucciones = String(b.instrucciones || "").trim().slice(0, 4000);
          if (!instrucciones) { const e = new Error("Escriba qué quiere cambiar."); e.status = 400; throw e; }
          return cambiosIa(await leer(id), instrucciones);
        }).then(d => json(res, 200, d)).catch(fallo); return true;
      }
      if (id && accion === "publicar" && req.method === "POST") {
        leer(id).then(async d => {
          await wix("POST", `/blog/v3/draft-posts/${encodeURIComponent(id)}/publish`, {});
          // El aviso «Artículo publicado en la web» lo envía la web cuando lo recoge (menos de 30 minutos).
          json(res, 200, { publicado: true, titulo: d.title });
        }).catch(fallo); return true;
      }
      json(res, 405, { error: "Método no permitido" }); return true;
    },
  };
};
