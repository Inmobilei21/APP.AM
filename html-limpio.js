// HTML sencillo de los artículos del blog (p, h2, h3, ul, ol, li, blockquote, strong, em, a, br).
// limpiarHtml deja solo esas etiquetas: lo que se escribe en el editor de la app o lo que devuelve la IA
// pasa por aquí antes de guardarse (se convierte a un árbol de bloques y se vuelve a escribir).
"use strict";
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

const limpiarHtml = html => htmlDeRico(ricoDeHtml(String(html || "").replace(/<(script|style)\b[\s\S]*?<\/\1\s*>/gi, "")).nodes);
module.exports = { htmlDeRico, ricoDeHtml, limpiarHtml };
