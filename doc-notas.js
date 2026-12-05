// Comentarios en documentos: «+» en la vista previa de un documento para dejar una nota.
// Un documento con nota sin ver muestra una «!» encima. La nota se puede quitar, marcar como vista o dejar.
// Se guardan por ruta del servidor (p. ej. CLIENTES/<cliente>/…/factura.pdf) y las comparten despacho y cliente.
// Un cliente (desde la app ProPymes por el puente) solo ve y toca las notas de su propia carpeta.
"use strict";
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

module.exports = function createDocNotas({ dataDirectory, json, readJson, requireUser }) {
  const archivo = path.join(dataDirectory, "doc-notas.json");
  const cargar = () => { try { const d = JSON.parse(fs.readFileSync(archivo, "utf8")); return d && typeof d === "object" && !Array.isArray(d) ? d : {}; } catch { return {}; } };
  const guardar = d => { fs.writeFileSync(archivo + ".tmp", JSON.stringify(d)); fs.renameSync(archivo + ".tmp", archivo); };
  const limpiaRuta = v => String(v || "").split("/").map(p => p.trim()).filter(Boolean).filter(p => p !== "." && p !== "..").join("/").slice(0, 600);
  const permitida = (user, ruta) => user.role !== "cliente" || ruta.startsWith(`CLIENTES/${String(user.id).slice(7)}/`);
  const publica = (ruta, n) => ({ ruta, id: n.id, texto: n.texto, autor: n.autor, deCliente: !!n.deCliente, fecha: n.fecha, visto: !!n.visto, vistoPor: n.vistoPor || "", vistoEn: n.vistoEn || "" });

  return function handle(req, res, requestPath) {
    if (!requestPath.startsWith("/api/doc-notas")) return false;
    const user = requireUser(req, res); if (!user) { req.resume(); return true; }
    const url = new URL(req.url, "http://localhost");

    // Notas de los documentos dentro de una carpeta (y sus subcarpetas)
    if (requestPath === "/api/doc-notas" && req.method === "GET") {
      const carpeta = limpiaRuta(url.searchParams.get("carpeta"));
      if (!carpeta || !permitida(user, carpeta + "/")) return json(res, 200, { notas: [] }), true;
      const todas = cargar(), notas = [];
      for (const [ruta, n] of Object.entries(todas)) if (ruta.startsWith(carpeta + "/") && permitida(user, ruta)) notas.push(publica(ruta, n));
      json(res, 200, { notas }); return true;
    }
    if (requestPath === "/api/doc-notas/nota" && req.method === "GET") {
      const ruta = limpiaRuta(url.searchParams.get("ruta"));
      if (!ruta || !permitida(user, ruta)) return json(res, 403, { error: "Documento no permitido." }), true;
      const n = cargar()[ruta]; json(res, 200, { nota: n ? publica(ruta, n) : null }); return true;
    }
    // Crear o cambiar la nota, marcarla como vista o quitarla
    if (requestPath === "/api/doc-notas/nota" && ["POST", "DELETE"].includes(req.method)) {
      readJson(req, 16384).then(body => {
        const ruta = limpiaRuta(body.ruta);
        if (!ruta || !permitida(user, ruta)) return json(res, 403, { error: "Documento no permitido." });
        const todas = cargar();
        if (req.method === "DELETE") { delete todas[ruta]; guardar(todas); return json(res, 200, { nota: null }); }
        if (body.accion === "visto" || body.accion === "pendiente") {
          const n = todas[ruta]; if (!n) return json(res, 404, { error: "Este documento ya no tiene comentario." });
          n.visto = body.accion === "visto"; n.vistoPor = n.visto ? (user.name || "") : ""; n.vistoEn = n.visto ? new Date().toISOString() : "";
          guardar(todas); return json(res, 200, { nota: publica(ruta, n) });
        }
        const texto = String(body.texto || "").trim().slice(0, 2000);
        if (!texto) return json(res, 400, { error: "Escribe el comentario." });
        const previa = todas[ruta];
        todas[ruta] = { id: previa?.id || crypto.randomUUID(), texto, autor: user.name || (user.role === "cliente" ? "Cliente" : "Despacho"), deCliente: user.role === "cliente", fecha: new Date().toISOString(), visto: false };
        guardar(todas); json(res, 200, { nota: publica(ruta, todas[ruta]) });
      }).catch(() => json(res, 400, { error: "Petición no válida." }));
      return true;
    }
    req.resume(); json(res, 404, { error: "No encontrado." }); return true;
  };
};
