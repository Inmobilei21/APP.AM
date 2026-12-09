// Gestión › Usuarios clientes: da acceso a un cliente a su área (app de ProPymes) y le envía las credenciales.
//   GET  /api/portal-clientes            → estado real de las cuentas (invitado, activo, bloqueado, último acceso)
//   POST /api/portal-clientes/invitar    { cliente, correo } → crea o rehace la cuenta (contraseña provisional) y manda el correo
//   POST /api/portal-clientes/bloquear   { cliente, bloqueado }
// Las cuentas viven en la app de ProPymes (PP_APP_URL, por defecto https://app.propymesasesores.es) y se gestionan con
// la clave compartida PP_PUENTE_CLAVE. El correo sale por SMTP: SMTP_HOST, SMTP_PORT (465), SMTP_USER, SMTP_PASS, SMTP_FROM.
"use strict";
const nodemailer = require("nodemailer");

const PROPYMES = "ProPymes Asesores", MOLINERO = "Asesoría Molinero";

module.exports = function createPortalClientes({ loadMetadata, json, readJson, requireUser }) {
  const PP = () => (process.env.PP_APP_URL || "https://app.propymesasesores.es").replace(/\/+$/, "");
  const identidad = c => c?.id || c?.name || "";
  const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const smtpListo = () => Boolean(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS);

  async function pp(cuerpo) {
    const clave = process.env.PP_PUENTE_CLAVE;
    if (!clave) throw Object.assign(new Error("Falta PP_PUENTE_CLAVE en Railway."), { status: 503 });
    const r = await fetch(`${PP()}/api/puente/cuentas-cliente`, { method: "POST", headers: { "Content-Type": "application/json", "X-Clave": clave }, body: JSON.stringify(cuerpo), signal: AbortSignal.timeout(15000) });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(d.error || `La app de clientes respondió ${r.status}.`), { status: r.status >= 500 ? 502 : r.status });
    return d;
  }
  function correoHtml({ nombre, usuario, password, despacho }) {
    const molinero = despacho === MOLINERO, color = "#07213d", url = PP();
    return `<!doctype html><html lang="es"><body style="margin:0;padding:0;background:#f4f1ec;font-family:Arial,Helvetica,sans-serif;color:#0b1d33">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f1ec;padding:28px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:18px;overflow:hidden">
<tr><td style="background:${color};padding:28px 30px;color:#ffffff">
<div style="font-size:12px;letter-spacing:3px;color:#d9c3a0;font-weight:bold">ÁREA DE CLIENTE</div>
<div style="font-size:24px;font-weight:bold;margin-top:8px">${esc(despacho)}</div></td></tr>
<tr><td style="padding:28px 30px 8px;font-size:15px;line-height:1.6">
<p style="margin:0 0 14px">Hola${nombre ? `, <b>${esc(nombre)}</b>` : ""}:</p>
<p style="margin:0 0 14px">Ya tienes acceso a tu área de cliente de ${esc(despacho)}. Desde ella puedes consultar tus documentos, enviarnos facturas y escribir a tu asesor.</p>
<p style="margin:0 0 8px">Estos son tus datos para entrar:</p>
<table role="presentation" cellpadding="0" cellspacing="0" style="width:100%;background:#f6f3ee;border-radius:12px;margin:0 0 18px"><tr><td style="padding:16px 18px;font-size:15px;line-height:1.9">
<span style="color:#6d7686">Usuario:</span> <b>${esc(usuario)}</b><br>
<span style="color:#6d7686">Contraseña provisional:</span> <b style="font-family:Consolas,Menlo,monospace;font-size:17px;letter-spacing:1px">${esc(password)}</b></td></tr></table>
<p style="margin:0 0 22px;text-align:center"><a href="${url}" style="display:inline-block;background:${color};color:#ffffff;text-decoration:none;font-weight:bold;padding:14px 26px;border-radius:12px">Entrar en mi área de cliente</a></p>
<p style="margin:0 0 14px">La primera vez que entres te pediremos que elijas <b>tu propia contraseña</b>. La provisional dejará de valer en ese momento.</p>
<p style="margin:0 0 14px;color:#4b5565;font-size:14px">En el móvil, abre el enlace y añádelo a la pantalla de inicio para tenerlo siempre a mano.</p>
<p style="margin:0 0 6px;color:#4b5565;font-size:14px">Si no esperabas este correo o tienes cualquier duda, responde a este mensaje y te ayudamos.</p></td></tr>
<tr><td style="padding:18px 30px 26px;border-top:1px solid #efe9df;font-size:12px;color:#9aa1ad">${esc(despacho)}${molinero ? "" : " · propymesasesores.es"} · Este mensaje contiene datos de acceso personales: no lo reenvíes.</td></tr>
</table></td></tr></table></body></html>`;
  }
  async function enviar({ para, nombre, usuario, password, despacho }) {
    const puerto = Number(process.env.SMTP_PORT || 465);
    const t = nodemailer.createTransport({ host: process.env.SMTP_HOST, port: puerto, secure: puerto === 465, auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS }, connectionTimeout: 15000 });
    const desde = process.env.SMTP_FROM || process.env.SMTP_USER;
    await t.sendMail({
      from: { name: despacho, address: desde }, to: para, replyTo: desde,
      subject: `Tu acceso al área de cliente de ${despacho}`,
      text: `Hola${nombre ? `, ${nombre}` : ""}:\n\nYa tienes acceso a tu área de cliente de ${despacho}.\n\nEntra en: ${PP()}\nUsuario: ${usuario}\nContraseña provisional: ${password}\n\nLa primera vez que entres te pediremos que elijas tu propia contraseña.\n\n${despacho}`,
      html: correoHtml({ nombre, usuario, password, despacho })
    });
  }

  return function handle(req, res, requestPath) {
    if (!requestPath.startsWith("/api/portal-clientes")) return false;
    const user = requireUser(req, res); if (!user) return true;
    if (user.role !== "admin") { req.resume(); json(res, 403, { error: "Acceso reservado a administradores." }); return true; }
    if (requestPath === "/api/portal-clientes" && req.method === "GET") {
      pp({ accion: "estado" }).then(lista => json(res, 200, { cuentas: lista, correo: smtpListo() })).catch(e => json(res, e.status || 502, { error: e.message }));
      return true;
    }
    if (requestPath === "/api/portal-clientes/invitar" && req.method === "POST") {
      readJson(req, 8192).then(async ({ cliente, correo }) => {
        const ficha = (loadMetadata().clients || []).find(c => identidad(c) === String(cliente || ""));
        if (!ficha) return json(res, 404, { error: "No se encuentra la ficha de este cliente." });
        if (!smtpListo()) return json(res, 503, { error: "Falta configurar el buzón de envío (SMTP) en Railway. Hasta entonces no se puede mandar el correo." });
        const despacho = ficha.office === MOLINERO ? MOLINERO : PROPYMES;
        const cuenta = await pp({ accion: "invitar", carpeta: identidad(ficha), correo, despacho });
        try {
          await enviar({ para: cuenta.usuario, nombre: ficha.name || identidad(ficha), usuario: cuenta.usuario, password: cuenta.password, despacho });
          return json(res, 200, { enviado: true, usuario: cuenta.usuario, despacho });
        } catch (e) {
          console.warn("[portal-clientes] No se pudo enviar el correo:", e.message);
          // La cuenta ya está creada: se devuelven los datos para dárselos al cliente por otra vía.
          return json(res, 200, { enviado: false, usuario: cuenta.usuario, password: cuenta.password, error: `No se pudo enviar el correo (${e.message}).` });
        }
      }).catch(e => json(res, e.status || 400, { error: e.message || "No se pudo invitar al cliente." }));
      return true;
    }
    // Cliente bloqueado por fallar la contraseña varias veces: el despacho lo desbloquea al momento.
    if (requestPath === "/api/portal-clientes/desbloquear-intentos" && req.method === "POST") {
      readJson(req, 4096).then(({ cliente }) => pp({ accion: "desbloquear-intentos", carpeta: String(cliente || "") }))
        .then(d => json(res, 200, d)).catch(e => json(res, e.status || 400, { error: e.message }));
      return true;
    }
    if (requestPath === "/api/portal-clientes/bloquear" && req.method === "POST") {
      readJson(req, 4096).then(({ cliente, bloqueado }) => pp({ accion: "bloquear", carpeta: String(cliente || ""), bloqueado: Boolean(bloqueado) }))
        .then(d => json(res, 200, d)).catch(e => json(res, e.status || 400, { error: e.message }));
      return true;
    }
    req.resume(); json(res, 404, { error: "No encontrado." }); return true;
  };
};
