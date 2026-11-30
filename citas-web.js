// Avisos de citas de la web de ProPymes (Cal.com → notificación en la app del despacho).
// Cal.com llama a POST /api/citas/calcom cada vez que alguien reserva, cambia o cancela una cita
// de «Primera consulta». Se comprueba la firma (cabecera X-Cal-Signature-256, HMAC-SHA256 del cuerpo
// con el secreto CALCOM_WEBHOOK_SECRET, que se pone igual en Cal.com y en Railway) y se avisa a los
// administradores con una notificación (tipo «citas», que cada uno puede desactivar en «Mi cuenta»).
// La web pública (APP_PP/web) enlaza la reserva; el webhook de Cal.com apunta a este servidor.
"use strict";
const crypto = require("crypto");

const EVENTOS = {
  BOOKING_CREATED: "Nueva cita",
  BOOKING_REQUESTED: "Cita pendiente de confirmar",
  BOOKING_RESCHEDULED: "Cita cambiada",
  BOOKING_CANCELLED: "Cita cancelada",
};

function cuando(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleString("es-ES", { timeZone: "Europe/Madrid", weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
}

function firmaValida(secreto, cuerpo, cabecera) {
  if (!secreto || !cabecera) return false;
  const esperada = crypto.createHmac("sha256", secreto).update(cuerpo).digest("hex");
  const a = Buffer.from(esperada), b = Buffer.from(String(cabecera).trim().toLowerCase());
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

module.exports = function createCitas({ push, adminIds, json, tipo = "citas", secreto = process.env.CALCOM_WEBHOOK_SECRET }) {
  function aviso(evento) {
    const titulo = EVENTOS[evento.triggerEvent];
    if (!titulo) return false;                       // otros eventos (p. ej. MEETING_ENDED): sin aviso
    const p = evento.payload || {};
    const asistente = (p.attendees || [])[0] || {};
    const r = p.responses || {};
    const telefono = r.attendeePhoneNumber?.value || r.phone?.value || "";
    const nota = p.additionalNotes || r.notes?.value || "";
    const partes = [cuando(p.startTime), asistente.name || r.name?.value, telefono, nota].filter(Boolean);
    push.notify(adminIds(null), tipo, {
      title: `${titulo} · web`,
      body: partes.join(" · ").slice(0, 280),
      url: "/", tag: `cita-${p.uid || p.bookingId || Date.now()}`,
    });
    return true;
  }

  return {
    aviso,
    handle(req, res, requestPath) {
      if (requestPath !== "/api/citas/calcom") return false;
      if (req.method !== "POST") { json(res, 405, { error: "Solo POST" }); return true; }
      if (!secreto) { json(res, 503, { error: "Falta CALCOM_WEBHOOK_SECRET" }); return true; }
      const trozos = []; let total = 0;
      req.on("data", c => { total += c.length; if (total <= 256 * 1024) trozos.push(c); });
      req.on("end", () => {
        const cuerpo = Buffer.concat(trozos);
        if (total > 256 * 1024) { json(res, 413, { error: "Demasiado grande" }); return; }
        if (!firmaValida(secreto, cuerpo, req.headers["x-cal-signature-256"])) { json(res, 401, { error: "Firma no válida" }); return; }
        let evento;
        try { evento = JSON.parse(cuerpo.toString("utf8")); } catch { json(res, 400, { error: "JSON no válido" }); return; }
        if (evento.triggerEvent === "PING") { json(res, 200, { ok: true, ping: true }); return; }
        json(res, 200, { ok: true, avisado: aviso(evento) });
      });
      req.on("error", () => json(res, 400, { error: "Error de lectura" }));
      return true;
    },
  };
};
