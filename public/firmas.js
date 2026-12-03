/* Documentos para firmar.
   - Despacho: Gestión › Firmas → firma de ProPymes, enviar un documento a un cliente y ver pendientes/firmados.
   - Cliente (app ProPymes): aviso con triángulo rojo que bota; al pulsarlo lee el documento, firma con el dedo
     y se lleva la copia firmada en PDF. Al firmar, el aviso desaparece. Servidor: firmas-docs.js (/api/firmas/…). */
(function () {
  "use strict";
  if (window.__firmasDocs) return; window.__firmasDocs = true;
  const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const usuario = () => { try { return signedInUser || null; } catch { return null; } };
  const esCliente = () => usuario()?.role === "cliente";
  const esDespacho = () => { const u = usuario(); return !!u && u.role !== "cliente"; };
  const dia = iso => iso ? new Date(iso).toLocaleDateString("es-ES", { day: "numeric", month: "short", year: "numeric" }) : "";
  async function api(url, opciones = {}) {
    const r = await fetch(url, { credentials: "same-origin", cache: "no-store", ...opciones, headers: { "Content-Type": "application/json", ...(opciones.headers || {}) } });
    if (!r.ok) { const d = await r.json().catch(() => ({})); throw new Error(d.error || "No se pudo completar la operación."); }
    return (r.headers.get("content-type") || "").includes("json") ? r.json() : r.blob();
  }
  const TRIANGULO = '<svg viewBox="0 0 48 44" aria-hidden="true"><path d="M21.4 3.5a3 3 0 0 1 5.2 0l19.6 34a3 3 0 0 1-2.6 4.5H4.4a3 3 0 0 1-2.6-4.5Z" fill="#dc2626"/><rect x="21.6" y="13" width="4.8" height="15" rx="2.4" fill="#fff"/><circle cx="24" cy="34" r="2.8" fill="#fff"/></svg>';

  const css = document.createElement("style");
  css.textContent = `
@keyframes fdBota{0%,100%{transform:translateY(0)}18%{transform:translateY(-7px)}32%{transform:translateY(0)}44%{transform:translateY(-3px)}56%{transform:translateY(0)}}
@keyframes fdEntra{from{opacity:0;transform:translateY(16px)}to{opacity:1;transform:none}}
.fd-tri{display:inline-block;width:40px;height:37px;flex:0 0 auto;animation:fdBota 1.8s ease-in-out infinite;filter:drop-shadow(0 4px 6px rgba(220,38,38,.35))}.fd-tri svg{width:100%;height:100%;display:block}
.fd-aviso{position:fixed;left:12px;right:12px;bottom:calc(env(safe-area-inset-bottom,0px) + 104px);z-index:950;display:flex;align-items:center;gap:14px;padding:14px 16px;border-radius:20px;background:#fff;border:1.5px solid #fecaca;box-shadow:0 14px 34px rgba(7,33,61,.22);font-family:Inter,system-ui,sans-serif;color:#07213d;text-align:left;cursor:pointer;animation:fdEntra .3s ease-out;width:auto;max-width:560px;margin:0 auto}
.fd-aviso strong{display:block;font-size:15px;line-height:1.25;color:#b91c1c}.fd-aviso small{display:block;margin-top:3px;font-size:13px;line-height:1.3;color:#334155}
.fd-aviso b{margin-left:auto;font-size:26px;color:#b91c1c;font-weight:400}
@media(min-width:900px){.fd-aviso{left:auto;right:28px;bottom:28px;width:420px}}
.fd-capa{position:fixed;inset:0;z-index:100000;background:#f4f1ec;display:flex;flex-direction:column;font-family:Inter,system-ui,sans-serif;color:#07213d;animation:fdEntra .22s ease-out}
.fd-cab{display:flex;align-items:center;gap:12px;padding:calc(env(safe-area-inset-top,0px) + 14px) 18px 14px;background:#07213d;color:#fff}
.fd-cab .fd-cab-t{flex:1;min-width:0;display:block!important}.fd-cab-t i{display:block!important;font-style:normal;font-size:11px!important;letter-spacing:.14em;color:#d8bf98!important;font-weight:700}.fd-cab-t b{display:block!important;font-size:16px!important;color:#fff!important;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.fd-x{width:38px;height:38px;border-radius:50%;border:0;background:rgba(255,255,255,.14);color:#fff;font-size:22px;line-height:1;cursor:pointer;flex:0 0 auto}
.fd-cuerpo{flex:1;overflow:auto;-webkit-overflow-scrolling:touch;padding:18px 16px calc(env(safe-area-inset-bottom,0px) + 30px)}
.fd-hoja{max-width:760px;margin:0 auto;background:#fff;border-radius:22px;box-shadow:0 10px 30px rgba(7,33,61,.08);padding:26px 22px}
.fd-hoja .marca{font-size:11px;font-weight:700;letter-spacing:.2em;color:#b08a55}.fd-hoja h2{margin:8px 0 6px;font-size:21px;line-height:1.25;color:#07213d}
.fd-hoja .raya{width:56px;height:3px;background:#c9a46e;border-radius:3px;margin:12px 0 16px}
.fd-hoja p{margin:0 0 10px;font-size:15px;line-height:1.55;color:#1f2937}.fd-hoja h3{margin:18px 0 8px;font-size:13px;letter-spacing:.08em;color:#07213d}
.fd-hoja ul{margin:0 0 10px;padding-left:20px}.fd-hoja li{font-size:15px;line-height:1.5;margin-bottom:6px;color:#1f2937}.fd-hoja li::marker{color:#c9a46e}
.fd-firmas{display:grid;grid-template-columns:1fr 1fr;gap:14px;margin-top:22px}
@media(max-width:620px){.fd-firmas{grid-template-columns:1fr}}
.fd-caja{border:1.5px solid #e7ddcf;border-radius:16px;background:#fbfaf7;padding:12px 14px}.fd-caja>small{display:block;font-size:11px;letter-spacing:.12em;font-weight:700;color:#6b7280;margin-bottom:6px}
.fd-caja .img{height:120px;display:grid;place-items:center;border-bottom:1.5px solid #d9ccb6;margin-bottom:8px}.fd-caja .img img{max-width:100%;max-height:112px}.fd-caja .img em{color:#9ca3af;font-size:13px}
.fd-caja .pie strong{display:block;font-size:14px}.fd-caja .pie span{display:block;font-size:13px;color:#475569;margin-top:2px}
.fd-lienzo{position:relative;height:150px;border-bottom:1.5px solid #d9ccb6;margin-bottom:8px;touch-action:none;background:#fff;border-radius:12px 12px 0 0}
.fd-lienzo canvas{position:absolute;inset:0;width:100%;height:100%;cursor:crosshair;touch-action:none}
.fd-lienzo .guia{position:absolute;inset:0;display:grid;place-items:center;color:#b8a78a;font-size:15px;pointer-events:none}
.fd-lienzo button{position:absolute;top:6px;right:6px;border:0;background:#f1ece4;color:#07213d;border-radius:999px;padding:5px 11px;font:600 12px Inter,system-ui,sans-serif;cursor:pointer}
.fd-campos{display:grid;gap:8px;margin-top:8px}.fd-campos label{display:grid;gap:4px;font-size:12px;font-weight:600;color:#475569}
.fd-campos input{padding:10px 12px;border:1.5px solid #d6dde6;border-radius:12px;font:16px Inter,system-ui,sans-serif;color:#07213d;background:#fff}
.fd-acepto{display:flex;gap:10px;align-items:flex-start;margin:18px 0 12px;font-size:14px;line-height:1.4;color:#1f2937}.fd-acepto input{width:20px;height:20px;margin-top:1px;accent-color:#07213d;flex:0 0 auto}
.fd-boton{display:block;width:100%;border:0;border-radius:16px;padding:16px;background:#07213d;color:#fff;font:700 16px Inter,system-ui,sans-serif;cursor:pointer}.fd-boton:disabled{opacity:.55}
.fd-boton.arena{background:#e9d6b6;color:#07213d}.fd-boton+.fd-boton{margin-top:10px}
body #documentPreview{z-index:100005!important}
.fd-error{color:#b91c1c;font-size:14px;margin:8px 0 0;min-height:1em}
.fd-hecho{text-align:center;padding:30px 10px}.fd-hecho .ok{width:76px;height:76px;border-radius:50%;background:#e7f6ee;color:#16a34a;display:grid;place-items:center;font-size:40px;margin:0 auto 16px}
.fd-hecho h2{margin:0 0 8px}.fd-hecho p{color:#475569;margin:0 0 22px}
.fd-firmado{display:flex;align-items:center;gap:10px;padding:10px 12px;border-radius:12px;background:#e7f6ee;color:#14532d;font-size:14px;margin-top:14px}
/* Gestión */
.fg-panel{margin-top:14px;border:1px solid var(--line,#e5e7eb);border-radius:var(--radius,18px);background:#fff;padding:20px 22px}
.fg-grid{display:grid;grid-template-columns:minmax(0,1.4fr) minmax(0,1fr);gap:18px;align-items:start}@media(max-width:900px){.fg-grid{grid-template-columns:1fr}}
.fg-panel h3{margin:0 0 12px;font-size:16px;color:#0b2340}.fg-form{display:grid;gap:12px}.fg-form label{display:grid;gap:6px;font-weight:600;font-size:13px;color:#0b2340}
.fg-form select,.fg-form input[type=text],.fg-form input:not([type]),.fg-form textarea{width:100%;padding:10px 12px;border:1.5px solid var(--line,#e5e7eb);border-radius:12px;font:15px/1.45 inherit;font-family:inherit;background:#fbfaf7;box-sizing:border-box}
.fg-form textarea{min-height:300px;resize:vertical}.fg-form .ayuda{font-weight:400;font-size:12px;color:var(--muted,#6b7280)}
.fg-check{display:flex!important;flex-direction:row;align-items:center;gap:8px;font-weight:600}.fg-check input{width:18px;height:18px}
.fg-botones{display:flex;gap:10px;flex-wrap:wrap;align-items:center}
.fg-b{border:1px solid var(--line,#e5e7eb);background:#fff;border-radius:999px;padding:9px 16px;font:inherit;font-weight:600;cursor:pointer;color:#0b2340}.fg-b.prin{background:#0b2340;color:#fff;border-color:#0b2340}.fg-b.pel{color:#b42318;border-color:#f1c4bf}
.fg-firma{height:130px;border:1.5px dashed #d9ccb6;border-radius:14px;display:grid;place-items:center;background:#fbfaf7;margin-bottom:10px}.fg-firma img{max-height:118px;max-width:90%}.fg-firma em{color:#9ca3af}
.fg-lista{display:grid;gap:8px}.fg-fila{display:flex;align-items:center;gap:12px;padding:12px 14px;border:1px solid var(--line,#e5e7eb);border-radius:14px;background:#fbfaf7}
.fg-fila .t{flex:1;min-width:0}.fg-fila strong{display:block;font-size:14px;color:#0b2340}.fg-fila small{color:var(--muted,#6b7280);font-size:12.5px}
.fg-est{padding:3px 10px;border-radius:999px;font-size:12px;font-weight:700;white-space:nowrap}.fg-est.pen{background:#fdecec;color:#b42318}.fg-est.ok{background:#e7f6ee;color:#1f7a4d}
.fg-msg{font-size:13px;color:var(--muted,#6b7280)}.fg-msg.mal{color:#b42318}.fg-msg.bien{color:#1f7a4d}
.fg-modal{position:fixed;inset:0;z-index:100001;background:rgba(7,33,61,.5);display:grid;place-items:center;padding:16px}.fg-modal>div{background:#fff;border-radius:20px;padding:20px;width:min(560px,100%)}
.fg-modal .fd-lienzo{height:220px;border:1.5px solid #e7ddcf;border-radius:14px}`;
  document.head.appendChild(css);

  // ---------- Lienzo de firma (dedo o ratón) ----------
  function lienzo(contenedor) {
    contenedor.innerHTML = '<canvas></canvas><span class="guia">Firme aquí</span><button type="button">Borrar</button>';
    const c = contenedor.querySelector("canvas"), g = contenedor.querySelector(".guia"), ctx = c.getContext("2d");
    let trazos = 0, abajo = false, ultimo = null;
    const ajustar = () => { const r = c.getBoundingClientRect(), k = window.devicePixelRatio || 1; if (!r.width) return; c.width = r.width * k; c.height = r.height * k; ctx.setTransform(k, 0, 0, k, 0, 0); ctx.lineCap = "round"; ctx.lineJoin = "round"; ctx.strokeStyle = "#0b2340"; ctx.lineWidth = 2.6; trazos = 0; g.hidden = false; };
    const punto = e => { const r = c.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
    c.addEventListener("pointerdown", e => { e.preventDefault(); c.setPointerCapture(e.pointerId); abajo = true; ultimo = punto(e); ctx.beginPath(); ctx.arc(ultimo.x, ultimo.y, 1.2, 0, 7); ctx.fillStyle = "#0b2340"; ctx.fill(); g.hidden = true; trazos++; });
    c.addEventListener("pointermove", e => { if (!abajo) return; e.preventDefault(); const p = punto(e); ctx.beginPath(); ctx.moveTo(ultimo.x, ultimo.y); ctx.lineTo(p.x, p.y); ctx.stroke(); ultimo = p; trazos++; });
    const fin = () => { abajo = false; }; c.addEventListener("pointerup", fin); c.addEventListener("pointercancel", fin);
    contenedor.querySelector("button").addEventListener("click", ajustar);
    requestAnimationFrame(ajustar);
    return {
      vacio: () => trazos < 6,
      png() { // recorta a lo dibujado
        const { width: w, height: h } = c, d = ctx.getImageData(0, 0, w, h).data; let x0 = w, y0 = h, x1 = 0, y1 = 0;
        for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (d[(y * w + x) * 4 + 3] > 10) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
        if (x1 <= x0) return "";
        const m = 12, o = document.createElement("canvas"); o.width = x1 - x0 + 2 * m; o.height = y1 - y0 + 2 * m;
        o.getContext("2d").drawImage(c, x0 - m, y0 - m, o.width, o.height, 0, 0, o.width, o.height); return o.toDataURL("image/png");
      }
    };
  }
  function textoHtml(texto) {
    const bloques = []; let lista = null;
    for (const linea of String(texto).split("\n")) {
      const l = linea.trim();
      if (/^-\s+/.test(l)) { if (!lista) { lista = []; bloques.push(lista); } lista.push(l.replace(/^-\s+/, "")); continue; }
      lista = null; if (!l) continue;
      bloques.push(l === l.toUpperCase() && /[A-ZÁÉÍÓÚÑ]{4}/.test(l) ? { h: l } : { p: l });
    }
    return bloques.map(b => Array.isArray(b) ? `<ul>${b.map(i => `<li>${esc(i)}</li>`).join("")}</ul>` : b.h ? `<h3>${esc(b.h)}</h3>` : `<p>${esc(b.p)}</p>`).join("");
  }
  async function verPdf(id, nombre) {
    const blob = await api(`/api/firmas/${encodeURIComponent(id)}/pdf`);
    const file = new File([blob], nombre || "documento-firmado.pdf", { type: "application/pdf" });
    if (typeof openDocumentPreview === "function") openDocumentPreview(file);
    else { const u = URL.createObjectURL(file); window.open(u, "_blank"); }
  }

  // ================= CLIENTE =================
  let pendientes = [], firmados = [], cargandoCliente = false;
  async function cargarCliente() {
    if (!esCliente() || cargandoCliente) return; cargandoCliente = true;
    try { const d = await api("/api/firmas/mias"); pendientes = d.pendientes || []; firmados = d.firmados || []; } catch {} finally { cargandoCliente = false; }
    pintarAviso();
    if (/ir=firmas/.test(location.hash) && pendientes.length) { history.replaceState(null, "", location.pathname + location.search); abrirFirma(pendientes[0].id); }
  }
  const CAPAS = ".fd-capa,#documentPreview,.ppf-shell,.client-chat-overlay,.client-documents-overlay,.login2,.pp-pwd,.app-update-notice,.pp-reader,.client-unavailable-overlay";
  function pintarAviso() {
    let a = document.querySelector(".fd-aviso");
    const ver = esCliente() && pendientes.length && !document.querySelector(CAPAS);
    if (!ver) { a?.remove(); return; }
    const primero = pendientes.find(p => p.importante) || pendientes[0];
    const texto = pendientes.length > 1 ? `${pendientes.length} documentos pendientes de firma` : (primero.importante ? "Documento importante pendiente de firma" : "Documento pendiente de firma");
    if (!a) { a = document.createElement("button"); a.type = "button"; a.className = "fd-aviso"; a.addEventListener("click", () => abrirFirma((pendientes.find(p => p.importante) || pendientes[0]).id)); document.body.appendChild(a); }
    const html = `<span class="fd-tri">${TRIANGULO}</span><span><strong>${esc(texto)}</strong><small>${esc(primero.titulo)} · Toca para firmar</small></span><b>›</b>`;
    if (a.dataset.html !== html) { a.innerHTML = html; a.dataset.html = html; }
  }
  async function abrirFirma(id) {
    document.querySelector(".fd-capa")?.remove(); document.querySelector(".fd-aviso")?.remove();
    const capa = document.createElement("div"); capa.className = "fd-capa"; capa.setAttribute("role", "dialog"); capa.setAttribute("aria-modal", "true");
    capa.innerHTML = `<div class="fd-cab"><span class="fd-tri" style="width:30px;height:28px">${TRIANGULO}</span><span class="fd-cab-t"><i>PENDIENTE DE FIRMA</i><b>Cargando…</b></span><button type="button" class="fd-x" aria-label="Cerrar">×</button></div><div class="fd-cuerpo"><div class="fd-hoja"><p>Cargando el documento…</p></div></div>`;
    document.body.appendChild(capa);
    const cerrar = () => { capa.remove(); cargarCliente(); };
    capa.querySelector(".fd-x").addEventListener("click", cerrar);
    let d;
    try { d = await api(`/api/firmas/${encodeURIComponent(id)}`); } catch (e) { capa.querySelector(".fd-hoja").innerHTML = `<p class="fd-error">${esc(e.message)}</p>`; return; }
    const f = d.firmante || {}, firmado = d.estado === "firmado";
    capa.querySelector(".fd-cab-t b").textContent = d.titulo;
    if (firmado) { capa.querySelector(".fd-cab-t i").textContent = "DOCUMENTO FIRMADO"; capa.querySelector(".fd-cab .fd-tri").remove(); }
    capa.querySelector(".fd-hoja").innerHTML = `<div class="marca">PROPYMES ASESORES</div><h2>${esc(d.titulo)}</h2><div class="raya"></div>${textoHtml(d.texto)}
      <div class="fd-firmas">
        <div class="fd-caja"><small>POR EL DESPACHO</small><div class="img">${d.firmaDespacho ? `<img src="${esc(d.firmaDespacho)}" alt="Firma de ProPymes Asesores">` : "<em>Firma de ProPymes Asesores</em>"}</div><div class="pie"><strong>ProPymes Asesores</strong></div></div>
        <div class="fd-caja"><small>POR EL CLIENTE</small>${firmado ? `<div class="img"><img src="${esc(d.firmaCliente)}" alt="Firma del cliente"></div>` : '<div class="fd-lienzo"></div>'}
          <div class="pie"><strong>${esc(f.juridica ? f.empresa : (f.administrador || f.empresa))}</strong>${f.juridica ? `<span>Fdo.: ${esc(f.administrador || "")}${f.administradorNif ? " · " + esc(f.administradorNif) : ""}</span>` : (f.nif ? `<span>${esc(f.nif)}</span>` : "")}</div>
          ${!firmado && f.juridica ? `<div class="fd-campos"><label>Nombre de quien firma (administrador)<input data-adm value="${esc(f.administrador || "")}" autocomplete="name"></label><label>NIF de quien firma<input data-nif value="${esc(f.administradorNif || "")}" autocapitalize="characters"></label></div>` : ""}
        </div>
      </div>
      ${firmado ? `<div class="fd-firmado">✓ Firmado el ${esc(dia(d.firmadoEn))}</div><button type="button" class="fd-boton arena" data-pdf style="margin-top:16px">Ver copia firmada (PDF)</button>`
        : `<label class="fd-acepto"><input type="checkbox" data-acepto><span>He leído el documento y lo acepto${f.juridica ? ` en nombre de ${esc(f.empresa)}` : ""}.</span></label><button type="button" class="fd-boton" data-firmar>Firmar documento</button><p class="fd-error" data-error></p>`}`;
    if (firmado) { capa.querySelector("[data-pdf]").addEventListener("click", () => verPdf(d.id, `${d.titulo} (firmado).pdf`).catch(e => alert(e.message))); return; }
    const firma = lienzo(capa.querySelector(".fd-lienzo")), error = capa.querySelector("[data-error]"), boton = capa.querySelector("[data-firmar]");
    const nombre = capa.querySelector(".fd-caja:last-child .pie span");
    capa.querySelector("[data-adm]")?.addEventListener("input", e => { if (nombre) nombre.textContent = `Fdo.: ${e.target.value}${capa.querySelector("[data-nif]").value ? " · " + capa.querySelector("[data-nif]").value.toUpperCase() : ""}`; });
    capa.querySelector("[data-nif]")?.addEventListener("input", () => capa.querySelector("[data-adm]").dispatchEvent(new Event("input")));
    boton.addEventListener("click", async () => {
      error.textContent = "";
      if (firma.vacio()) return error.textContent = "Firma en el recuadro con el dedo.";
      if (!capa.querySelector("[data-acepto]").checked) return error.textContent = "Marca que has leído y aceptas el documento.";
      const adm = capa.querySelector("[data-adm]")?.value.trim() || "";
      if (f.juridica && !adm) return error.textContent = "Escribe el nombre de quien firma.";
      boton.disabled = true; boton.textContent = "Firmando…";
      try {
        const r = await api(`/api/firmas/${encodeURIComponent(d.id)}/firmar`, { method: "POST", body: JSON.stringify({ firma: firma.png(), acepto: true, administrador: adm, administradorNif: capa.querySelector("[data-nif]")?.value.trim() || "" }) });
        pendientes = pendientes.filter(p => p.id !== d.id);
        capa.querySelector(".fd-cab-t i").textContent = "DOCUMENTO FIRMADO"; capa.querySelector(".fd-cab .fd-tri")?.remove();
        capa.querySelector(".fd-hoja").innerHTML = `<div class="fd-hecho"><div class="ok">✓</div><h2>Documento firmado</h2><p>Gracias. Tu asesor ya lo tiene y queda guardado en tu carpeta.</p><button type="button" class="fd-boton arena" data-pdf>Ver copia firmada (PDF)</button><button type="button" class="fd-boton" data-cerrar>Cerrar</button></div>`;
        capa.querySelector("[data-pdf]").addEventListener("click", () => verPdf(r.id, `${r.titulo} (firmado).pdf`).catch(e => alert(e.message)));
        capa.querySelector("[data-cerrar]").addEventListener("click", cerrar);
        if (pendientes.length) { const sig = document.createElement("button"); sig.type = "button"; sig.className = "fd-boton"; sig.textContent = "Firmar el siguiente documento"; sig.addEventListener("click", () => abrirFirma(pendientes[0].id)); capa.querySelector(".fd-hecho").appendChild(sig); }
      } catch (e) { error.textContent = e.message; boton.disabled = false; boton.textContent = "Firmar documento"; }
    });
  }
  // Documentos firmados dentro de «Mis documentos»
  function firmadosEnDocumentos() {
    const lista = document.querySelector(".client-documents-list");
    if (!lista || !firmados.length || lista.querySelector(".fd-en-docs") || lista.querySelector(".client-documents-loading")) return;
    const sec = document.createElement("div"); sec.className = "fd-en-docs";
    sec.innerHTML = firmados.map(x => `<button type="button" class="client-document-row" data-fd="${esc(x.id)}"><span class="file-type-icon file-logo pdf"><img src="/icons/pdf.png?v=1" alt="" draggable="false"></span><span><strong>${esc(x.titulo)}</strong><small>Firmado el ${esc(dia(x.firmadoEn))}</small></span><b>Ver</b></button>`).join("");
    lista.prepend(sec);
    sec.querySelectorAll("[data-fd]").forEach(b => b.addEventListener("click", () => abrirFirma(b.dataset.fd)));
  }

  // ================= DESPACHO: Gestión › Firmas =================
  let datos = null, enviando = false;
  const panel = () => document.querySelector('[data-management-panel="firmas"]');
  function pestaña() {
    const nav = document.querySelector(".management-tabs"); if (!nav) return;
    const existe = nav.querySelector('[data-management-tab="firmas"]');
    if (!esDespacho() || typeof openManagementSection !== "function") { existe?.remove(); return; }
    if (existe) return;
    const tab = document.createElement("button"); tab.type = "button"; tab.setAttribute("role", "tab"); tab.dataset.managementTab = "firmas"; tab.setAttribute("aria-selected", "false");
    tab.innerHTML = 'Firmas<span class="management-tab-alert" data-fd-alert hidden></span>';
    tab.addEventListener("click", () => openManagementSection("firmas"));
    const ig = nav.querySelector('[data-management-tab="instagram"]'), ref = (ig || nav.querySelector("[data-management-tab]"))?.nextElementSibling || null;
    nav.insertBefore(tab, ref);
    const refPanel = document.querySelector('[data-management-panel="suggestions"]');
    if (refPanel && !panel()) { const p = document.createElement("div"); p.dataset.managementPanel = "firmas"; p.hidden = true; refPanel.before(p); }
  }
  if (typeof openManagementSection === "function") {
    const previo = openManagementSection;
    openManagementSection = function (name) { const r = previo.apply(this, arguments); if (name === "firmas") cargarDespacho(); return r; };
  }
  async function cargarDespacho() {
    const p = panel(); if (!p) return;
    if (!datos) p.innerHTML = '<section class="fg-panel"><p class="fg-msg">Cargando…</p></section>';
    try { datos = await api("/api/firmas"); } catch (e) { p.innerHTML = `<section class="fg-panel"><p class="fg-msg mal">${esc(e.message)}</p></section>`; return; }
    pintarDespacho();
  }
  function marcarPestaña() { const b = document.querySelector("[data-fd-alert]"), n = (datos?.docs || []).filter(d => d.estado === "pendiente").length; if (b) { b.hidden = !n; b.textContent = n || ""; } }
  function pintarDespacho() {
    const p = panel(); if (!p || !datos) return;
    const borrador = (() => { try { return JSON.parse(sessionStorage.getItem("fdBorrador") || "null"); } catch { return null; } })();
    const pl = datos.plantillas[0];
    const pend = datos.docs.filter(d => d.estado === "pendiente"), firm = datos.docs.filter(d => d.estado === "firmado");
    const fila = d => `<div class="fg-fila"><div class="t"><strong>${esc(d.titulo)}</strong><small>${esc(d.firmante?.empresa || d.carpeta)} · ${d.estado === "firmado" ? "firmado el " + esc(dia(d.firmadoEn)) : "enviado el " + esc(dia(d.creado))}${d.importante ? " · ⚠️ importante" : ""}</small></div>
      <span class="fg-est ${d.estado === "firmado" ? "ok" : "pen"}">${d.estado === "firmado" ? "Firmado" : "Pendiente"}</span>
      ${d.estado === "firmado" ? `<button type="button" class="fg-b" data-ver="${esc(d.id)}">Ver PDF</button>` : `<button type="button" class="fg-b pel" data-anular="${esc(d.id)}">Anular</button>`}</div>`;
    p.innerHTML = `<section class="management-workspace-head"><div><p class="eyebrow">DOCUMENTOS PARA FIRMAR</p><h2>Firmas de clientes</h2><p>Envía a un cliente un documento importante o pendiente. Le aparece un aviso en la app de ProPymes, lo firma con el dedo y el PDF firmado se guarda en su carpeta (DOCUMENTOS FIRMADOS).</p></div></section>
      <div class="fg-grid">
        <section class="fg-panel"><h3>Enviar un documento para firmar</h3><div class="fg-form">
          <label>Cliente<select data-cliente><option value="">Elige el cliente…</option>${datos.clientes.map(c => `<option value="${esc(c.carpeta)}"${borrador?.carpeta === c.carpeta ? " selected" : ""}>${esc(c.empresa)}</option>`).join("")}</select></label>
          <label>Modelo<select data-plantilla>${datos.plantillas.map(x => `<option value="${esc(x.id)}">${esc(x.titulo || "Documento en blanco")}</option>`).join("")}</select></label>
          <label>Título<input data-titulo value="${esc(borrador?.titulo ?? pl.titulo)}"></label>
          <label>Texto del documento <span class="ayuda">Se rellenan solos: {empresa}, {nif}, {administrador}, {fecha}. Las líneas en MAYÚSCULAS son apartados y las que empiezan por «- » son puntos de una lista.</span><textarea data-texto>${esc(borrador?.texto ?? pl.texto)}</textarea></label>
          <label class="fg-check"><input type="checkbox" data-importante${borrador?.importante === false ? "" : " checked"}> Muy importante (aviso destacado)</label>
          <div class="fg-botones"><button type="button" class="fg-b" data-previa>Vista previa (PDF)</button><button type="button" class="fg-b prin" data-enviar>Enviar al cliente</button><span class="fg-msg" data-msg></span></div>
        </div></section>
        <div style="display:grid;gap:18px">
          <section class="fg-panel"><h3>Firma de ProPymes</h3><div class="fg-firma" data-firma-despacho><em>Cargando…</em></div>
            <div class="fg-botones"><button type="button" class="fg-b prin" data-dibujar>Dibujar firma</button><label class="fg-b" style="display:inline-block">Subir imagen<input type="file" accept="image/png,image/jpeg" data-subir hidden></label><button type="button" class="fg-b pel" data-quitar-firma hidden>Quitar</button></div>
            <p class="fg-msg" style="margin-top:8px">Aparece en todos los documentos, en el lado del despacho.</p></section>
          <section class="fg-panel"><h3>Pendientes de firma (${pend.length})</h3><div class="fg-lista">${pend.map(fila).join("") || '<p class="fg-msg">No hay documentos pendientes.</p>'}</div></section>
          <section class="fg-panel"><h3>Firmados (${firm.length})</h3><div class="fg-lista">${firm.map(fila).join("") || '<p class="fg-msg">Todavía no hay documentos firmados.</p>'}</div></section>
        </div>
      </div>`;
    marcarPestaña();
    const $ = s => p.querySelector(s), msg = (t, cl = "") => { const m = $("[data-msg]"); m.textContent = t; m.className = "fg-msg " + cl; };
    const valores = () => ({ carpeta: $("[data-cliente]").value, titulo: $("[data-titulo]").value.trim(), texto: $("[data-texto]").value, importante: $("[data-importante]").checked });
    const recordar = () => { try { sessionStorage.setItem("fdBorrador", JSON.stringify(valores())); } catch {} };
    p.querySelectorAll("[data-cliente],[data-titulo],[data-texto],[data-importante]").forEach(e => e.addEventListener("input", recordar));
    $("[data-plantilla]").addEventListener("change", e => { const x = datos.plantillas.find(y => y.id === e.target.value); if (!x) return; if ($("[data-texto]").value.trim() && !confirm("¿Cambiar el texto por el de este modelo?")) return; $("[data-titulo]").value = x.titulo; $("[data-texto]").value = x.texto; recordar(); });
    $("[data-previa]").addEventListener("click", async () => {
      try { msg("Preparando…"); const blob = await api("/api/firmas/vista-previa", { method: "POST", body: JSON.stringify(valores()) }); msg(""); openDocumentPreview(new File([blob], (valores().titulo || "documento") + ".pdf", { type: "application/pdf" })); } catch (e) { msg(e.message, "mal"); }
    });
    $("[data-enviar]").addEventListener("click", async () => {
      const v = valores(); if (enviando) return;
      if (!v.carpeta) return msg("Elige el cliente.", "mal");
      if (!datos.hayFirmaDespacho && !confirm("Todavía no has puesto la firma de ProPymes. ¿Enviar igualmente? (se añadirá en el PDF cuando la pongas antes de que firme el cliente)")) return;
      enviando = true; msg("Enviando…");
      try { await api("/api/firmas", { method: "POST", body: JSON.stringify(v) }); try { sessionStorage.removeItem("fdBorrador"); } catch {} await cargarDespacho(); const m = panel()?.querySelector("[data-msg]"); if (m) { m.textContent = "✓ Enviado. Al cliente le aparecerá el aviso para firmar."; m.className = "fg-msg bien"; } }
      catch (e) { msg(e.message, "mal"); } finally { enviando = false; }
    });
    p.querySelectorAll("[data-ver]").forEach(b => b.addEventListener("click", () => { const d = datos.docs.find(x => x.id === b.dataset.ver); verPdf(b.dataset.ver, d ? `${d.titulo} - ${d.firmante?.empresa || ""}.pdf` : undefined).catch(e => alert(e.message)); }));
    p.querySelectorAll("[data-anular]").forEach(b => b.addEventListener("click", async () => { if (!confirm("¿Anular este documento? Al cliente le dejará de salir el aviso.")) return; try { await api(`/api/firmas/${encodeURIComponent(b.dataset.anular)}`, { method: "DELETE" }); cargarDespacho(); } catch (e) { alert(e.message); } }));
    // Firma del despacho
    const caja = $("[data-firma-despacho]"), quitar = $("[data-quitar-firma]");
    const verFirma = img => { caja.innerHTML = img ? `<img src="${esc(img)}" alt="Firma de ProPymes">` : "<em>Sin firma todavía</em>"; quitar.hidden = !img; datos.hayFirmaDespacho = !!img; };
    api("/api/firmas/firma-despacho").then(r => verFirma(r.imagen)).catch(() => verFirma(""));
    const guardarFirma = async img => { try { const r = await api("/api/firmas/firma-despacho", { method: "PUT", body: JSON.stringify({ imagen: img }) }); verFirma(r.imagen); } catch (e) { alert(e.message); } };
    quitar.addEventListener("click", () => confirm("¿Quitar la firma de ProPymes?") && guardarFirma(""));
    $("[data-dibujar]").addEventListener("click", () => {
      const m = document.createElement("div"); m.className = "fg-modal";
      m.innerHTML = '<div><h3 style="margin:0 0 10px;color:#0b2340">Firma de ProPymes</h3><div class="fd-lienzo"></div><div class="fg-botones" style="justify-content:flex-end;margin-top:12px"><button type="button" class="fg-b" data-cancelar>Cancelar</button><button type="button" class="fg-b prin" data-ok>Guardar firma</button></div></div>';
      document.body.appendChild(m); const l = lienzo(m.querySelector(".fd-lienzo"));
      m.querySelector("[data-cancelar]").addEventListener("click", () => m.remove());
      m.querySelector("[data-ok]").addEventListener("click", () => { if (l.vacio()) return alert("Dibuja la firma en el recuadro."); guardarFirma(l.png()); m.remove(); });
    });
    $("[data-subir]").addEventListener("change", e => {
      const f = e.target.files[0]; if (!f) return;
      const img = new Image(); img.onload = () => { const k = Math.min(1, 900 / img.width), c = document.createElement("canvas"); c.width = img.width * k; c.height = img.height * k; c.getContext("2d").drawImage(img, 0, 0, c.width, c.height); guardarFirma(c.toDataURL("image/png")); URL.revokeObjectURL(img.src); };
      img.src = URL.createObjectURL(f);
    });
  }

  // ---------- Arranque ----------
  let quien = "";
  setInterval(() => {
    const u = usuario(), clave = u ? `${u.role}:${u.id}` : "";
    if (clave !== quien) { quien = clave; pendientes = []; firmados = []; datos = null; document.querySelector(".fd-aviso")?.remove(); if (esCliente()) cargarCliente(); else if (esDespacho()) api("/api/firmas").then(d => { datos = d; marcarPestaña(); }).catch(() => {}); }
    pestaña(); pintarAviso(); firmadosEnDocumentos();
  }, 700);
  setInterval(() => { if (esCliente() && !document.hidden) cargarCliente(); }, 60000);
  document.addEventListener("visibilitychange", () => { if (!document.hidden && esCliente()) cargarCliente(); });
})();
