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

  // Verificación en dos pasos de los clientes de PP: el código de 6 cifras sale por el correo de esta app (SMTP).
  const smtpListo = () => Boolean(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS);
  const escH = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const enviosCodigo = [];
  async function mandarCodigo({ para, codigo, nombre, despacho, minutos }) {
    const nodemailer = require("nodemailer"), puerto = Number(process.env.SMTP_PORT || 465);
    const t = nodemailer.createTransport({ host: process.env.SMTP_HOST, port: puerto, secure: puerto === 465, auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS }, connectionTimeout: 15000 });
    const html = `<div style="font-family:Arial,Helvetica,sans-serif;background:#f4f1ec;padding:28px 12px"><div style="max-width:480px;margin:0 auto;background:#fff;border-radius:18px;overflow:hidden">
<div style="background:#07213d;color:#e9d6b6;padding:18px 24px;font-weight:bold;letter-spacing:2px;font-size:13px">${escH(despacho).toUpperCase()}</div>
<div style="padding:26px 24px;color:#1f2937;font-size:15px;line-height:1.5"><p style="margin:0 0 12px">Hola${nombre ? `, ${escH(nombre)}` : ""}:</p>
<p style="margin:0 0 18px">Este es tu código para entrar en tu área de cliente:</p>
<div style="font-size:34px;font-weight:bold;letter-spacing:10px;color:#07213d;background:#f6f1e8;border-radius:14px;padding:16px;text-align:center">${escH(codigo)}</div>
<p style="margin:18px 0 0;color:#4b5565;font-size:14px">Caduca en ${Number(minutos) || 10} minutos. Si no has sido tú, ignora este correo y avisa al despacho.</p></div></div></div>`;
    await t.sendMail({ from: process.env.SMTP_FROM || process.env.SMTP_USER, to: para, subject: `${codigo} es tu código de acceso · ${despacho}`,
      text: `Tu código para entrar en tu área de cliente de ${despacho}: ${codigo}\nCaduca en ${Number(minutos) || 10} minutos. Si no has sido tú, ignora este correo.`, html });
  }

  return function handle(req, res, requestPath) {
    if (requestPath === "/api/puente/correo-estado" && req.method === "GET") {
      if (!claveOk(req)) { json(res, 403, { error: "No autorizado." }); return true; }
      json(res, 200, { listo: smtpListo() }); return true;
    }
    // «He olvidado mi contraseña» de un cliente de PP: correo con el enlace para crear una nueva.
    if (requestPath === "/api/puente/recuperar-correo" && req.method === "POST") {
      if (!claveOk(req)) { req.resume(); json(res, 403, { error: "No autorizado." }); return true; }
      if (!smtpListo()) { req.resume(); json(res, 503, { error: "Falta el correo de salida (SMTP)." }); return true; }
      const ahora = Date.now(); while (enviosCodigo.length && ahora - enviosCodigo[0] > 3600000) enviosCodigo.shift();
      if (enviosCodigo.length >= 300) { req.resume(); json(res, 429, { error: "Demasiados correos enviados." }); return true; }
      readJson(req, 4096).then(async ({ para, enlace, nombre, despacho }) => {
        const pp = PP();
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(para || "")) || !/^https:\/\/[^\s"'<>]+\/recuperar\?t=[0-9a-f]{64}$/.test(String(enlace || ""))) return json(res, 400, { error: "Datos no válidos." });
        enviosCodigo.push(ahora);
        const nodemailer = require("nodemailer"), puerto = Number(process.env.SMTP_PORT || 465), desp = String(despacho || "ProPymes Asesores").slice(0, 60);
        const t = nodemailer.createTransport({ host: process.env.SMTP_HOST, port: puerto, secure: puerto === 465, auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS }, connectionTimeout: 15000 });
        const html = `<div style="font-family:Arial,Helvetica,sans-serif;background:#f4f1ec;padding:28px 12px"><div style="max-width:480px;margin:0 auto;background:#fff;border-radius:18px;overflow:hidden">
<div style="background:#07213d;color:#e9d6b6;padding:18px 24px;font-weight:bold;letter-spacing:2px;font-size:13px">${escH(desp).toUpperCase()}</div>
<div style="padding:26px 24px;color:#1f2937;font-size:15px;line-height:1.5"><p style="margin:0 0 12px">Hola${nombre ? `, ${escH(String(nombre).slice(0, 120))}` : ""}:</p>
<p style="margin:0 0 20px">Has pedido crear una contraseña nueva para tu área de cliente. Pulsa el botón y elígela en la app:</p>
<p style="text-align:center;margin:0 0 20px"><a href="${escH(enlace)}" style="display:inline-block;background:#07213d;color:#fff;text-decoration:none;font-weight:bold;padding:14px 26px;border-radius:12px">Crear contraseña nueva</a></p>
<p style="margin:0 0 8px;color:#4b5565;font-size:14px">El enlace caduca en 30 minutos y solo sirve una vez.</p>
<p style="margin:0;color:#4b5565;font-size:14px">Si no lo has pedido tú, ignora este correo: tu contraseña no cambia.</p></div></div></div>`;
        await t.sendMail({ from: process.env.SMTP_FROM || process.env.SMTP_USER, to: String(para).slice(0, 160), subject: `Crear una contraseña nueva · ${desp}`,
          text: `Has pedido crear una contraseña nueva para tu área de cliente de ${desp}.\nAbre este enlace (caduca en 30 minutos): ${enlace}\nSi no lo has pedido tú, ignora este correo.`, html });
        void pp; json(res, 200, { enviado: true });
      }).catch(e => { console.warn("[puente-pp] enlace de contraseña:", e.message); if (!res.headersSent) json(res, 502, { error: "No se pudo enviar el correo." }); });
      return true;
    }
    if (requestPath === "/api/puente/codigo-correo" && req.method === "POST") {
      if (!claveOk(req)) { req.resume(); json(res, 403, { error: "No autorizado." }); return true; }
      if (!smtpListo()) { req.resume(); json(res, 503, { error: "Falta el correo de salida (SMTP)." }); return true; }
      const ahora = Date.now(); while (enviosCodigo.length && ahora - enviosCodigo[0] > 3600000) enviosCodigo.shift();
      if (enviosCodigo.length >= 300) { req.resume(); json(res, 429, { error: "Demasiados códigos enviados." }); return true; }
      readJson(req, 4096).then(async ({ para, codigo, nombre, despacho, minutos }) => {
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(para || "")) || !/^\d{6}$/.test(String(codigo || ""))) return json(res, 400, { error: "Datos no válidos." });
        enviosCodigo.push(ahora);
        await mandarCodigo({ para: String(para).slice(0, 160), codigo: String(codigo), nombre: String(nombre || "").slice(0, 120), despacho: String(despacho || "ProPymes Asesores").slice(0, 60), minutos });
        json(res, 200, { enviado: true });
      }).catch(e => { console.warn("[puente-pp] código por correo:", e.message); if (!res.headersSent) json(res, 502, { error: "No se pudo enviar el correo." }); });
      return true;
    }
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
