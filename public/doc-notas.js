// Comentarios en documentos (PDF, Word, Excel…): «+» arriba a la derecha de la vista previa para dejar un comentario.
// Si un documento tiene un comentario sin ver, aparece una «!» encima en la lista. Se puede quitar, marcar como visto o dejar.
(() => {
  "use strict";
  if (window.__docNotas) return; window.__docNotas = true;
  const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const fecha = v => { try { return new Intl.DateTimeFormat("es-ES", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).format(new Date(v)); } catch { return ""; } };
  const api = async (url, opciones = {}) => {
    const r = await fetch(url, { credentials: "same-origin", cache: "no-store", ...opciones, headers: { "Content-Type": "application/json", ...(opciones.headers || {}) } });
    const d = await r.json().catch(() => ({})); if (!r.ok) throw new Error(d.error || "No se pudo guardar el comentario."); return d;
  };

  const est = document.createElement("style");
  est.textContent = `
.dn-alerta{position:absolute;top:6px;right:6px;z-index:3;width:22px;height:22px;border-radius:50%;background:#f59e0b;color:#fff!important;font:800 14px/22px Inter,system-ui,sans-serif!important;text-align:center;box-shadow:0 0 0 2px #fff,0 3px 8px rgba(0,0,0,.18);pointer-events:none}
.folder-card,.client-document-row{position:relative}
.client-document-row .dn-alerta{top:50%;right:auto;left:34px;transform:translateY(-120%)}
.dn-mas{position:relative;flex:0 0 auto;width:38px;height:38px;border-radius:50%;border:1px solid rgba(15,35,60,.14);background:#fff;color:#0f2846;font:600 24px/1 Inter,system-ui,sans-serif;display:inline-grid;place-items:center;cursor:pointer;margin-left:auto;margin-right:8px;box-shadow:0 2px 6px rgba(0,0,0,.06)}
.dn-mas:hover{background:#f3f5f8}
.dn-mas .dn-alerta{top:-6px;right:-6px;width:18px;height:18px;font-size:12px!important;line-height:18px!important}
.dn-mas.con-nota{font-size:17px}
.dn-panel{position:absolute;top:70px;right:16px;z-index:20;width:min(360px,calc(100% - 32px));background:#fff;border-radius:18px;box-shadow:0 20px 50px rgba(8,24,45,.28);border:1px solid rgba(15,35,60,.08);padding:16px;color:#0f2846;font-family:Inter,system-ui,sans-serif;animation:dnEntra .16s ease-out}
@keyframes dnEntra{from{opacity:0;transform:translateY(-6px)}to{opacity:1;transform:none}}
.dn-panel h4{margin:0 0 10px;font-size:15px;font-weight:700;display:flex;align-items:center;gap:8px}
.dn-panel h4 .dn-cerrar{margin-left:auto;width:28px;height:28px;border-radius:50%;border:0;background:#f1f3f6;color:#334;font-size:18px;line-height:1;cursor:pointer}
.dn-nota{background:#fff8eb;border:1px solid #fde3b0;border-radius:12px;padding:10px 12px;margin-bottom:12px}
.dn-nota.vista{background:#f3f6f9;border-color:#e2e8ef}
.dn-nota p{margin:0 0 6px;white-space:pre-wrap;font-size:14px;line-height:1.45}
.dn-nota small{color:#6b7787;font-size:12px}
.dn-panel textarea{width:100%;box-sizing:border-box;min-height:92px;border:1px solid #d6dde6;border-radius:12px;padding:10px 12px;font:14px/1.4 Inter,system-ui,sans-serif;resize:vertical;color:#0f2846}
.dn-panel textarea:focus{outline:2px solid rgba(37,99,235,.25);border-color:#93b4e8}
.dn-acciones{display:flex;flex-wrap:wrap;gap:8px;margin-top:10px;justify-content:flex-end}
.dn-acciones button{border:0;border-radius:999px;padding:9px 14px;font:600 13px Inter,system-ui,sans-serif;cursor:pointer;background:#eef1f5;color:#0f2846}
.dn-acciones .dn-principal{background:#0f2846;color:#fff}
.dn-acciones .dn-visto{background:#e7f6ee;color:#137a43}
.dn-acciones .dn-quitar{background:#fdecec;color:#b42318}
.dn-error{color:#b42318;font-size:12px;margin-top:6px}`;
  document.head.appendChild(est);

  // 1) Saber la ruta del documento que se abre (los archivos del servidor la llevan en su «handle»)
  let ultima = { ruta: "", nombre: "", t: 0 };
  try {
    const proto = typeof WebDavFileHandle !== "undefined" && WebDavFileHandle.prototype;
    if (proto && proto.getFile && !proto.__dn) {
      const original = proto.getFile;
      proto.getFile = function () { ultima = { ruta: this.path, nombre: this.name, t: Date.now() }; return original.apply(this, arguments); };
      proto.__dn = true;
    }
  } catch {}

  // Notas por carpeta (caché corta)
  const cache = new Map();
  async function notasDe(carpeta, forzar) {
    const c = cache.get(carpeta);
    if (!forzar && c && Date.now() - c.t < 20000) return c.p;
    const p = api(`/api/doc-notas?carpeta=${encodeURIComponent(carpeta)}`).then(d => d.notas || []).catch(() => []);
    cache.set(carpeta, { t: Date.now(), p }); return p;
  }
  const refrescar = () => { cache.clear(); pintarExplorador(true); pintarCliente(true); };

  // 2) «+» en la vista previa
  if (typeof window.openDocumentPreview === "function") {
    const abrir = window.openDocumentPreview;
    window.openDocumentPreview = function (file) {
      const r = abrir.apply(this, arguments);
      try { if (file && ultima.ruta && ultima.nombre === file.name && Date.now() - ultima.t < 120000) ponerBoton(ultima.ruta); } catch {}
      return r;
    };
  }
  async function ponerBoton(ruta) {
    const tarjeta = document.querySelector("#documentPreview .document-preview-card"), cab = tarjeta?.querySelector("header");
    if (!cab || cab.querySelector(".dn-mas")) return;
    const boton = document.createElement("button"); boton.type = "button"; boton.className = "dn-mas"; boton.textContent = "+";
    boton.setAttribute("aria-label", "Añadir comentario"); boton.title = "Añadir comentario";
    const cerrar = cab.querySelector("[data-close-preview]");
    cerrar ? cab.insertBefore(boton, cerrar) : cab.appendChild(boton);
    let nota = null;
    const pintarBoton = () => {
      boton.classList.toggle("con-nota", !!nota); boton.innerHTML = nota ? "💬" : "+";
      if (nota && !nota.visto) boton.insertAdjacentHTML("beforeend", '<span class="dn-alerta">!</span>');
      boton.title = nota ? "Ver comentario" : "Añadir comentario"; boton.setAttribute("aria-label", boton.title);
    };
    try { nota = (await api(`/api/doc-notas/nota?ruta=${encodeURIComponent(ruta)}`)).nota; } catch {}
    pintarBoton();
    // Al abrir un documento con comentario sin ver, se muestra directamente
    if (nota && !nota.visto) panel();
    boton.addEventListener("click", () => tarjeta.querySelector(".dn-panel") ? tarjeta.querySelector(".dn-panel").remove() : panel());

    function panel(editar) {
      tarjeta.querySelector(".dn-panel")?.remove();
      const p = document.createElement("div"); p.className = "dn-panel"; p.setAttribute("role", "dialog"); p.setAttribute("aria-label", "Comentario del documento");
      const formulario = !nota || editar;
      p.innerHTML = `<h4>${nota && !editar ? "Comentario" : nota ? "Editar comentario" : "Añadir comentario"}<button type="button" class="dn-cerrar" aria-label="Cerrar">×</button></h4>
        ${nota && !editar ? `<div class="dn-nota${nota.visto ? " vista" : ""}"><p>${esc(nota.texto)}</p><small>${esc(nota.autor)} · ${esc(fecha(nota.fecha))}${nota.visto ? ` · ✓ Visto${nota.vistoPor ? " por " + esc(nota.vistoPor) : ""}` : " · Sin ver"}</small></div>
          <div class="dn-acciones"><button type="button" class="dn-quitar">Quitar</button><button type="button" data-editar>Editar</button>${nota.visto ? '<button type="button" data-pendiente>Marcar sin ver</button>' : '<button type="button" class="dn-visto">✓ Visto</button>'}<button type="button" class="dn-principal" data-dejar>Dejar</button></div>`
        : `<textarea maxlength="2000" placeholder="Escribe un comentario sobre este documento…">${nota ? esc(nota.texto) : ""}</textarea>
          <div class="dn-acciones"><button type="button" data-cancelar>Cancelar</button><button type="button" class="dn-principal" data-guardar>Guardar</button></div>`}
        <div class="dn-error" hidden></div>`;
      tarjeta.appendChild(p);
      const error = m => { const e = p.querySelector(".dn-error"); e.textContent = m; e.hidden = false; };
      const hecho = n => { nota = n; pintarBoton(); p.remove(); refrescar(); };
      p.querySelector(".dn-cerrar").addEventListener("click", () => p.remove());
      if (formulario) {
        const t = p.querySelector("textarea"); setTimeout(() => t.focus(), 30);
        p.querySelector("[data-cancelar]").addEventListener("click", () => nota ? panel() : p.remove());
        p.querySelector("[data-guardar]").addEventListener("click", async () => {
          if (!t.value.trim()) return error("Escribe el comentario.");
          try { hecho((await api("/api/doc-notas/nota", { method: "POST", body: JSON.stringify({ ruta, texto: t.value }) })).nota); } catch (e) { error(e.message); }
        });
        return;
      }
      p.querySelector("[data-dejar]").addEventListener("click", () => p.remove());
      p.querySelector("[data-editar]").addEventListener("click", () => panel(true));
      const estado = accion => async () => { try { hecho((await api("/api/doc-notas/nota", { method: "POST", body: JSON.stringify({ ruta, accion }) })).nota); } catch (e) { error(e.message); } };
      p.querySelector(".dn-visto")?.addEventListener("click", estado("visto"));
      p.querySelector("[data-pendiente]")?.addEventListener("click", estado("pendiente"));
      p.querySelector(".dn-quitar").addEventListener("click", async () => {
        if (!confirm("¿Quitar el comentario de este documento?")) return;
        try { hecho((await api("/api/doc-notas/nota", { method: "DELETE", body: JSON.stringify({ ruta }) })).nota); } catch (e) { error(e.message); }
      });
    }
  }

  // 3) «!» en el explorador de carpetas del despacho
  const marca = (el, si) => { const a = el.querySelector(":scope > .dn-alerta"); if (si && !a) el.insertAdjacentHTML("beforeend", '<span class="dn-alerta" title="Comentario sin ver">!</span>'); if (!si && a) a.remove(); };
  async function pintarExplorador(forzar) {
    let entradas, carpeta;
    try { entradas = currentEntries; carpeta = currentDirectoryHandle?.path; } catch { return; }
    const tarjetas = document.querySelectorAll("#folderGrid .folder-card");
    if (!carpeta || !tarjetas.length || !Array.isArray(entradas)) return;
    const pendientes = (await notasDe(carpeta, forzar)).filter(n => !n.visto).map(n => n.ruta);
    tarjetas.forEach(t => {
      const e = entradas[Number(t.dataset.index)], ruta = e?.handle?.path; if (!ruta) return;
      marca(t, e.kind === "directory" ? pendientes.some(r => r.startsWith(ruta + "/")) : pendientes.includes(ruta));
    });
  }
  if (typeof window.renderEntries === "function") {
    const original = window.renderEntries;
    window.renderEntries = function () { const r = original.apply(this, arguments); setTimeout(() => pintarExplorador(), 0); return r; };
  }

  // 4) «!» en «Mis documentos» del cliente
  async function pintarCliente(forzar) {
    const lista = document.querySelector(".client-documents-list"); if (!lista) return;
    const filas = lista.querySelectorAll(".client-document-row"); if (!filas.length) return;
    let nombre = ""; try { nombre = clientPreviewName; } catch {}
    if (!nombre) return;
    const base = `CLIENTES/${nombre}`;
    const pendientes = new Set((await notasDe(base, forzar)).filter(n => !n.visto).map(n => {
      const partes = n.ruta.slice(base.length + 1).split("/"), archivo = partes.pop();
      return `${partes.length ? partes.join(" / ") : "Documentación"}|${archivo}`;
    }));
    filas.forEach(f => marca(f, pendientes.has(`${f.querySelector("small")?.textContent || ""}|${f.querySelector("strong")?.textContent || ""}`)));
  }
  let filasVistas = 0;
  setInterval(() => {
    const n = document.querySelectorAll(".client-documents-list .client-document-row").length;
    if (n !== filasVistas) { filasVistas = n; if (n) pintarCliente(); }
  }, 700);
})();
