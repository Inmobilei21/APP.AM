// Puente con la app de ProPymes (clientes con cuenta propia). Todo se lleva desde esta app:
//  · El chat del cliente: la app de PP reenvía aquí sus peticiones de chat con las cabeceras X-Clave (PP_PUENTE_CLAVE)
//    y X-Pp-Cliente (su carpeta). Solo se permiten las rutas del chat de cliente y siempre con SU cliente.
//  · Las respuestas del despacho a un cliente (destinatario «client:<carpeta>») se avisan a su móvil a través de PP.
//  · POST /api/puente/aviso-despacho {titulo, texto}: avisos de PP para el equipo (p. ej. documento enviado por un cliente).
"use strict";
const crypto = require("crypto");

module.exports = function createPuentePP({ json, readJson, loadCollection, messagesFile, push, adminIds }) {
  const PP = () => (process.env.PP_APP_URL || "https://app.propymesasesores.es").replace(/\/+$/, "");
  const claveOk = req => {
    const clave = String(process.env.PP_PUENTE_CLAVE || ""), dada = Buffer.from(String(req.headers["x-clave"] || ""));
    return Boolean(clave) && dada.length === Buffer.byteLength(clave) && crypto.timingSafeEqual(dada, Buffer.from(clave));
  };
  // Respuestas del despacho a clientes → aviso en el móvil del cliente (app de PP).
  if (push && !push.__puentePP) {
    const original = push.notify.bind(push);
    push.notify = (userIds, type, payload = {}) => {
      const lista = [].concat(userIds).filter(Boolean), normales = lista.filter(i => !String(i).startsWith("client:"));
      if (normales.length) original(normales, type, payload);
      const clave = process.env.PP_PUENTE_CLAVE;
      for (const i of lista.filter(i => String(i).startsWith("client:"))) {
        if (!clave) continue;
        fetch(`${PP()}/api/puente/avisos-clientes`, { method: "POST", headers: { "Content-Type": "application/json", "X-Clave": clave }, signal: AbortSignal.timeout(10000),
          body: JSON.stringify({ tipo: "chat", carpeta: String(i).slice(7), titulo: `${payload.title || "Tu asesor"} te ha escrito`, texto: payload.body || "", url: "/#ir=chat" }) }).catch(() => {});
      }
    };
    push.__puentePP = true;
  }

  return function handle(req, res, requestPath) {
    if (requestPath === "/api/puente/aviso-despacho" && req.method === "POST") {
      if (!claveOk(req)) { req.resume(); json(res, 403, { error: "No autorizado." }); return true; }
      readJson(req, 8192).then(({ titulo, texto }) => {
        push.notify(adminIds(null), "clientes", { title: String(titulo || "Aviso de un cliente").slice(0, 90), body: String(texto || "").slice(0, 160), url: "/" });
        json(res, 200, { ok: true });
      }).catch(() => json(res, 400, { error: "Petición no válida." }));
      return true;
    }
    const cabecera = req.headers["x-pp-cliente"];
    if (!cabecera) return false;
    if (!claveOk(req)) { req.resume(); json(res, 403, { error: "No autorizado." }); return true; }
    let carpeta = "";
    try { carpeta = decodeURIComponent(String(cabecera)).trim().slice(0, 160); } catch {}
    if (!carpeta) { req.resume(); json(res, 400, { error: "Cliente no válido." }); return true; }
    const user = { id: `client:${carpeta}`, name: carpeta, role: "cliente" };
    const url = new URL(req.url, "http://localhost");
    if (requestPath === "/api/client-chat/messages" && req.method === "GET") {
      url.searchParams.set("client", carpeta); req.url = url.pathname + url.search; req.ppCliente = user; return false;
    }
    // Mensajes del despacho que el cliente aún no ha leído (para el contador, como en WhatsApp), por asesor.
    if (requestPath === "/api/client-chat/unread" && req.method === "GET") {
      const porAsesor = {};
      for (const m of loadCollection(messagesFile)) if (m.recipientId === user.id && !m.readAt) porAsesor[m.senderId] = (porAsesor[m.senderId] || 0) + 1;
      json(res, 200, { total: Object.values(porAsesor).reduce((a, b) => a + b, 0), porAsesor });
      return true;
    }
    if (["/api/client-chat/messages", "/api/client-chat/attachments", "/api/client-chat/read"].includes(requestPath) && req.method === "POST") {
      req.ppForzar = { client: carpeta }; req.ppCliente = user; return false;
    }
    // Comentarios en documentos: el módulo limita al cliente a su propia carpeta.
    if (requestPath.startsWith("/api/firmas/")) { req.ppCliente = user; return false; }
    if (requestPath.startsWith("/api/doc-notas")) { req.ppCliente = user; return false; }
    if (requestPath.startsWith("/api/chat/attachments/") && req.method === "GET") {
      const id = requestPath.split("/").pop();
      const m = loadCollection(messagesFile).find(item => item.attachment?.id === id);
      if (!m || (m.senderId !== user.id && m.recipientId !== user.id)) { json(res, 404, { error: "Archivo no encontrado." }); return true; }
      req.ppCliente = user; return false;
    }
    req.resume(); json(res, 403, { error: "No permitido." }); return true;
  };
};
