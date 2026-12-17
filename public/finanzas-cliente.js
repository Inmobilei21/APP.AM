/* Área de cliente · Finanzas (prueba en Asesoría Molinero; todavía no en ProPymes).
   Entrada «Finanzas» en el inicio del cliente. Dentro: Resumen, Ventas, Compras y Contactos con los datos de su
   contabilidad (los que ya ha contabilizado el despacho), y «Escanear» para hacer una foto o elegir un documento y
   mandarlo al despacho (se guarda en su carpeta CONTABILIDAD/<año>/<trimestre>). Crear facturas, tickets y
   presupuestos desde aquí queda para más adelante: los botones salen como «Próximamente». */
(() => {
  if (typeof renderClientPreview !== "function") return;
  const esPP = () => Boolean(document.querySelector('link[href*="pp-theme.css"]')) || document.body.classList.contains("pp-propymes");
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const eur = v => `${new Intl.NumberFormat("es-ES", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Math.abs(v) < .005 ? 0 : v)} €`;
  const corto = v => Math.abs(v) >= 1000 ? `${new Intl.NumberFormat("es-ES", { maximumFractionDigits: Math.abs(v) >= 100000 ? 0 : 1 }).format(v / 1000)} k` : new Intl.NumberFormat("es-ES", { maximumFractionDigits: 0 }).format(v);
  const fecha = iso => { const [y, m, d] = String(iso || "").slice(0, 10).split("-"); return d ? `${d}/${m}/${y}` : ""; };
  const MESES = ["E", "F", "M", "A", "M", "J", "J", "A", "S", "O", "N", "D"];
  const svg = (d, w = 1.9) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
  const I = {
    finanzas: '<path d="M3 20h18"/><rect x="5" y="11" width="3.4" height="6.5" rx="1"/><rect x="10.3" y="6" width="3.4" height="11.5" rx="1"/><rect x="15.6" y="9" width="3.4" height="8.5" rx="1"/>',
    volver: '<path d="m15 6-6 6 6 6"/>', flecha: '<path d="m9 6 6 6-6 6"/>',
    resumen: '<path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.8V21h14V9.8"/>',
    ventas: '<path d="M6 2h9l4 4v16H6Z"/><path d="M9 12h6M9 16h4"/>',
    compras: '<path d="M6 3h12v18l-3-2-3 2-3-2-3 2Z"/><path d="M9 8h6M9 12h6"/>',
    contactos: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><path d="M16 4.5a3.5 3.5 0 0 1 0 7M21.5 20a6.5 6.5 0 0 0-4-6"/>',
    escanear: '<path d="M4 8V6a2 2 0 0 1 2-2h2M16 4h2a2 2 0 0 1 2 2v2M20 16v2a2 2 0 0 1-2 2h-2M8 20H6a2 2 0 0 1-2-2v-2"/><path d="M8 12h8"/>',
    factura: '<path d="M6 2h9l4 4v16H6Z"/><path d="M14 2v5h5M9 13h6M9 17h6"/>',
    ticket: '<path d="M6 3h12v18l-3-2-3 2-3-2-3 2Z"/><path d="M9 8h6M9 12h6M9 16h3"/>',
    presupuesto: '<path d="M6 2h9l4 4v16H6Z"/><path d="M9 11h6M9 15h6M9 19h3"/>',
    rectificativa: '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/>',
    camara: '<path d="M4 8h3l1.5-2h7L17 8h3a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1Z"/><circle cx="12" cy="13" r="3.5"/>',
    galeria: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="1.8"/><path d="m21 16-5-5-8 8"/>',
    cobro: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>', persona: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
    ok: '<path d="m5 12.5 4.5 4.5L19 7.5"/>'
  };
  const estado = { cliente: "", datos: null, vista: "resumen", filtro: "todos", buscar: "" };

  // ------------------------------------------------------------------ Gráficos de barras por mes
  function barras(series, { alto = 170, oscuro = false } = {}) {
    const ancho = 640, pad = { l: 46, r: 6, t: 10, b: 24 }, w = ancho - pad.l - pad.r, h = alto - pad.t - pad.b;
    const max = Math.max(1, ...series.flatMap(s => s.valores.map(v => Math.max(0, v))));
    const paso = w / 12, bw = Math.min(26, (paso - 6) / series.length), y = v => pad.t + h - Math.max(0, v) / max * h;
    const eje = oscuro ? "rgba(255,255,255,.16)" : "#e6e9f1", texto = oscuro ? "rgba(255,255,255,.62)" : "#8a93a6";
    return `<svg class="fz-chart" viewBox="0 0 ${ancho} ${alto}" role="img" aria-label="Importes por mes">
      ${[0, .5, 1].map(t => `<line x1="${pad.l}" x2="${ancho - pad.r}" y1="${y(max * t)}" y2="${y(max * t)}" stroke="${eje}"/><text x="${pad.l - 8}" y="${y(max * t) + 4}" font-size="11" text-anchor="end" fill="${texto}">${corto(max * t)}</text>`).join("")}
      ${MESES.map((m, i) => `<text x="${pad.l + paso * i + paso / 2}" y="${alto - 6}" font-size="11" text-anchor="middle" fill="${texto}">${m}</text>${series.map((s, si) => { const v = s.valores[i] || 0; if (v <= 0) return ""; const x = pad.l + paso * i + paso / 2 - (series.length * bw) / 2 + si * bw; return `<rect x="${x + 1}" y="${y(v)}" width="${bw - 2}" height="${Math.max(2, pad.t + h - y(v))}" rx="3" fill="${s.color}"><title>${eur(v)}</title></rect>`; }).join("")}`).join("")}
    </svg>`;
  }

  // ------------------------------------------------------------------ Vistas
  const vacio = (titulo, texto) => `<div class="fz-vacio"><span>${svg(I.finanzas)}</span><strong>${titulo}</strong><p>${texto}</p></div>`;
  const sinDatos = () => vacio("Tu contabilidad todavía no está conectada", "Cuando el despacho conecte tu contabilidad verás aquí tus ventas, compras y cobros pendientes. Mientras tanto puedes escanear y enviarnos tus facturas.");
  const titulo = (t, extra = "") => `<div class="fz-titulo"><h3>${t}</h3>${extra}</div>`;
  const filaFactura = f => `<li class="fz-fila"><span class="fz-fila-ic">${svg(I.factura, 1.8)}</span><span class="fz-fila-txt"><b>${esc(f.nombre || "Sin nombre")}</b><small>${esc(f.numero || "Sin número")}</small></span><span class="fz-fila-imp"><b>${eur(f.total)}</b><small>${fecha(f.fecha)}</small></span></li>`;
  const accion = (id, icono, texto, pronto) => `<button type="button" class="fz-accion${pronto ? " pronto" : ""}" data-fz-accion="${id}"><span>${svg(I[icono])}</span><b>${texto}</b>${pronto ? "<em>Próximamente</em>" : ""}</button>`;
  const nota = d => `<p class="fz-nota">Datos de tu contabilidad del ejercicio ${d.ejercicio}${d.actualizado ? `, actualizada el ${fecha(d.actualizado)}` : ""}. Importes sin IVA en los gráficos; las facturas se muestran con IVA.</p>`;

  function vistaResumen(d) {
    if (!d?.connected) return sinDatos() + `<div class="fz-acciones claro">${accion("escanear", "escanear", "Escanear")}</div>`;
    const resultado = d.ventas.total - d.compras.total;
    return `<section class="fz-card"><button type="button" class="fz-card-cab" data-fz-ir="ventas"><h3>Ventas</h3>${svg(I.flecha, 2.2)}</button><div class="fz-cifra"><span class="fz-punto navy"></span><b>${eur(d.ventas.total)}</b></div>${barras([{ valores: d.ventas.meses, color: "#0A1A3F" }])}</section>
      <section class="fz-card"><div class="fz-card-cab"><h3>Ventas y gastos</h3></div>
        <div class="fz-doble"><div><span class="fz-punto navy"></span><small>Ventas</small><b>${eur(d.ventas.total)}</b></div><div><span class="fz-punto acero"></span><small>Gastos</small><b>${eur(d.compras.total)}</b></div></div>
        ${barras([{ valores: d.ventas.meses, color: "#0A1A3F" }, { valores: d.compras.meses, color: "#9AA9CC" }])}
        <div class="fz-resultado ${resultado >= 0 ? "pos" : "neg"}"><span>Diferencia entre ventas y gastos</span><b>${eur(resultado)}</b></div></section>
      <div class="fz-tiles"><button type="button" class="fz-tile" data-fz-ir="ventas"><small>Pendiente de cobro</small><b>${eur(d.pendienteCobro.total)}</b><span>${d.pendienteCobro.detalle.length} cliente${d.pendienteCobro.detalle.length === 1 ? "" : "s"}</span></button>
        <button type="button" class="fz-tile" data-fz-ir="compras"><small>Pendiente de pago</small><b>${eur(d.pendientePago.total)}</b><span>${d.pendientePago.detalle.length} proveedor${d.pendientePago.detalle.length === 1 ? "" : "es"}</span></button></div>
      <section class="fz-card"><button type="button" class="fz-card-cab" data-fz-ir="contactos"><h3>Contactos</h3>${svg(I.flecha, 2.2)}</button><button type="button" class="fz-linea" data-fz-ir="contactos"><span class="fz-fila-ic">${svg(I.persona, 1.8)}</span><b>${d.contactos.length} contacto${d.contactos.length === 1 ? "" : "s"}</b>${svg(I.flecha, 2)}</button></section>${nota(d)}`;
  }
  function vistaMovimientos(d, tipo) {
    const ventas = tipo === "ventas", bloque = d?.connected ? (ventas ? d.ventas : d.compras) : null, pendiente = d?.connected ? (ventas ? d.pendienteCobro : d.pendientePago) : null;
    const acciones = ventas
      ? accion("escanear", "escanear", "Escanear") + accion("factura", "factura", "Factura", true) + accion("ticket", "ticket", "Ticket", true) + accion("presupuesto", "presupuesto", "Presupuesto", true)
      : accion("escanear", "escanear", "Escanear") + accion("compra", "factura", "Compra", true) + accion("ticket", "ticket", "Ticket", true) + accion("rectificativa", "rectificativa", "Rectificativa", true);
    const cabecera = `<section class="fz-oscuro">${bloque ? `<div class="fz-oscuro-cifras"><div><small>${ventas ? "Ventas" : "Compras y gastos"} ${d.ejercicio}</small><b>${eur(bloque.total)}</b></div><div><small>${ventas ? "Pendiente de cobro" : "Pendiente de pago"}</small><b>${eur(pendiente.total)}</b></div></div>${barras([{ valores: bloque.meses, color: ventas ? "#ffffff" : "#B9C5E6" }], { oscuro: true, alto: 190 })}` : `<p class="fz-oscuro-vacio">Tu contabilidad todavía no está conectada. Puedes escanear y enviarnos tus ${ventas ? "facturas emitidas" : "facturas y tickets de compra"}.</p>`}<div class="fz-acciones">${acciones}</div></section>`;
    if (!bloque) return cabecera;
    return `${cabecera}
      <section class="fz-card"><div class="fz-card-cab"><h3>${ventas ? "Pendiente de cobro" : "Pendiente de pago"}</h3><b class="fz-total">${eur(pendiente.total)}</b></div>
        ${pendiente.detalle.length ? `<ul class="fz-lista">${pendiente.detalle.slice(0, 8).map(c => `<li class="fz-fila"><span class="fz-fila-ic ambar">${svg(I.cobro, 1.8)}</span><span class="fz-fila-txt"><b>${esc(c.nombre || c.cuenta)}</b></span><span class="fz-fila-imp"><b>${eur(c.importe)}</b></span></li>`).join("")}</ul>${pendiente.detalle.length > 8 ? `<p class="fz-mas">y ${pendiente.detalle.length - 8} más</p>` : ""}` : `<p class="fz-ok">${svg(I.ok, 2.4)} No hay ${ventas ? "cobros" : "pagos"} pendientes</p>`}</section>
      <section class="fz-card"><div class="fz-card-cab"><h3>${ventas ? "Últimas facturas" : "Últimas compras"}</h3><span class="fz-cuenta">${bloque.numFacturas} en el año</span></div>
        ${bloque.facturas.length ? `<ul class="fz-lista">${bloque.facturas.slice(0, 25).map(filaFactura).join("")}</ul>` : `<p class="fz-ok">Todavía no hay ${ventas ? "facturas emitidas" : "compras"} contabilizadas.</p>`}</section>${nota(d)}`;
  }
  function vistaContactos(d) {
    if (!d?.connected) return sinDatos();
    const q = estado.buscar.trim().toLocaleLowerCase("es");
    const lista = d.contactos.filter(c => (estado.filtro === "todos" || c.tipo === estado.filtro) && (!q || `${c.nombre} ${c.nif}`.toLocaleLowerCase("es").includes(q)));
    const n = t => d.contactos.filter(c => c.tipo === t).length;
    return `<section class="fz-card"><label class="fz-buscar"><span>⌕</span><input type="search" data-fz-buscar placeholder="Buscar por nombre o NIF…" value="${esc(estado.buscar)}" autocomplete="off"></label>
      <div class="fz-filtros">${[["todos", `Todos (${d.contactos.length})`], ["cliente", `Clientes (${n("cliente")})`], ["proveedor", `Proveedores (${n("proveedor")})`]].map(([id, t]) => `<button type="button" data-fz-filtro="${id}" class="${estado.filtro === id ? "on" : ""}">${t}</button>`).join("")}</div>
      ${lista.length ? `<ul class="fz-lista">${lista.slice(0, 200).map(c => `<li class="fz-fila"><span class="fz-fila-ic ${c.tipo === "cliente" ? "" : "acero"}">${svg(I.persona, 1.8)}</span><span class="fz-fila-txt"><b>${esc(c.nombre)}</b><small>${esc(c.nif || "Sin NIF")}</small></span><em class="fz-chip ${c.tipo}">${c.tipo === "cliente" ? "Cliente" : "Proveedor"}</em></li>`).join("")}</ul>${lista.length > 200 ? `<p class="fz-mas">y ${lista.length - 200} más: usa el buscador</p>` : ""}` : '<p class="fz-ok">No hay contactos que coincidan.</p>'}</section>`;
  }

  // ------------------------------------------------------------------ Capa de Finanzas
  const PESTANAS = [["resumen", "Resumen", "resumen"], ["ventas", "Ventas", "ventas"], ["compras", "Compras", "compras"], ["contactos", "Contactos", "contactos"]];
  function pintar() {
    const capa = document.querySelector(".fz-overlay"); if (!capa) return;
    capa.querySelectorAll("[data-fz-vista]").forEach(b => b.classList.toggle("on", b.dataset.fzVista === estado.vista));
    const cuerpo = capa.querySelector(".fz-cuerpo"), d = estado.datos;
    if (!d) { cuerpo.innerHTML = '<p class="fz-cargando">Cargando tus datos…</p>'; return; }
    if (d.error) { cuerpo.innerHTML = vacio("No se han podido cargar los datos", esc(d.error)); return; }
    cuerpo.innerHTML = estado.vista === "resumen" ? vistaResumen(d) : estado.vista === "contactos" ? vistaContactos(d) : vistaMovimientos(d, estado.vista);
    cuerpo.scrollTop = 0;
  }
  function ir(vista) { estado.vista = vista; pintar(); document.querySelector(".fz-overlay")?.scrollTo?.(0, 0); }
  async function abrir() {
    document.querySelector(".fz-overlay")?.remove();
    const cliente = typeof clientPreviewName === "string" ? clientPreviewName : "";
    Object.assign(estado, { cliente, datos: null, vista: "resumen", filtro: "todos", buscar: "" });
    const capa = document.createElement("div"); capa.className = "fz-overlay";
    capa.innerHTML = `<header class="fz-cab"><button type="button" class="fz-volver" data-fz-cerrar aria-label="Volver al inicio">${svg(I.volver, 2.2)}<span>Inicio</span></button><div><small>ÁREA DE CLIENTE</small><h2>Finanzas</h2></div><img src="/splash-logo.png?v=3" alt="Asesoría Molinero"></header>
      <nav class="fz-tabs" aria-label="Apartados de Finanzas">${PESTANAS.map(([id, t, ic]) => `<button type="button" data-fz-vista="${id}">${svg(I[ic], 1.8)}<span>${t}</span></button>`).join("")}</nav>
      <main class="fz-cuerpo"></main>`;
    document.body.append(capa); requestAnimationFrame(() => capa.classList.add("on"));
    capa.addEventListener("click", e => {
      const t = e.target;
      if (t.closest("[data-fz-cerrar]")) return capa.remove();
      const v = t.closest("[data-fz-vista]"); if (v) return ir(v.dataset.fzVista);
      const i = t.closest("[data-fz-ir]"); if (i) return ir(i.dataset.fzIr);
      const f = t.closest("[data-fz-filtro]"); if (f) { estado.filtro = f.dataset.fzFiltro; return pintar(); }
      const a = t.closest("[data-fz-accion]"); if (a) return a.dataset.fzAccion === "escanear" ? escanear(estado.vista === "ventas" ? "emitida" : "recibida") : pronto(a.querySelector("b").textContent);
    });
    capa.addEventListener("input", e => {
      if (!e.target.matches("[data-fz-buscar]")) return;
      estado.buscar = e.target.value; const pos = e.target.selectionStart; pintar();
      const nuevo = capa.querySelector("[data-fz-buscar]"); nuevo?.focus(); try { nuevo?.setSelectionRange(pos, pos); } catch {}
    });
    pintar();
    try { estado.datos = await apiJson(`/api/finanzas?client=${encodeURIComponent(cliente)}`); }
    catch (error) { estado.datos = { error: error.message || "Inténtalo de nuevo en unos minutos." }; }
    if (capa.isConnected) pintar();
  }
  function pronto(nombre) {
    aviso(`${nombre}: próximamente`, "Muy pronto podrás crear este documento desde aquí. De momento puedes escanearlo y enviárnoslo, y el despacho lo contabiliza.");
  }
  function aviso(titulo, texto) {
    document.querySelector(".fz-aviso")?.remove();
    const el = document.createElement("div"); el.className = "fz-aviso";
    el.innerHTML = `<section role="dialog" aria-modal="true"><strong>${esc(titulo)}</strong><p>${esc(texto)}</p><button type="button">Entendido</button></section>`;
    document.body.append(el); el.addEventListener("click", e => { if (e.target === el || e.target.closest("button")) el.remove(); });
  }

  // ------------------------------------------------------------------ Escanear y enviar al despacho
  const TIPOS = { recibida: ["Factura o ticket de compra", "FACTURA RECIBIDA"], emitida: ["Factura emitida (venta)", "FACTURA EMITIDA"], otro: ["Otro documento", "DOCUMENTO"] };
  function escanear(tipoInicial) {
    document.querySelector(".fz-escaner")?.remove();
    let archivos = [], tipo = tipoInicial;
    const hoja = document.createElement("div"); hoja.className = "fz-escaner";
    hoja.innerHTML = `<section role="dialog" aria-modal="true" aria-label="Escanear documento"><i class="fz-asa"></i><header><div><small>ENVIAR AL DESPACHO</small><h3>Escanear documento</h3></div><button type="button" data-fz-esc-cerrar aria-label="Cerrar">×</button></header>
      <div class="fz-esc-botones"><label><input type="file" accept="image/*" capture="environment" data-fz-esc-foto hidden><span>${svg(I.camara)}</span><b>Hacer foto</b><small>Con la cámara del móvil</small></label><label><input type="file" accept="image/*,application/pdf" multiple data-fz-esc-archivo hidden><span>${svg(I.galeria)}</span><b>Elegir archivo</b><small>Fotos o PDF, varios a la vez</small></label></div>
      <label class="fz-esc-tipo">¿Qué es?<select data-fz-esc-tipo>${Object.entries(TIPOS).map(([id, [t]]) => `<option value="${id}" ${id === tipo ? "selected" : ""}>${t}</option>`).join("")}</select></label>
      <ul class="fz-esc-lista" data-fz-esc-lista></ul><p class="fz-esc-msg" data-fz-esc-msg></p>
      <button type="button" class="fz-esc-enviar" data-fz-esc-enviar disabled>Enviar al despacho</button></section>`;
    document.body.append(hoja); requestAnimationFrame(() => hoja.classList.add("on"));
    const lista = hoja.querySelector("[data-fz-esc-lista]"), enviar = hoja.querySelector("[data-fz-esc-enviar]"), msg = hoja.querySelector("[data-fz-esc-msg]");
    const cerrar = () => { archivos.forEach(a => a.url && URL.revokeObjectURL(a.url)); hoja.remove(); };
    const listar = () => {
      lista.innerHTML = archivos.map((a, i) => `<li>${a.url ? `<img src="${a.url}" alt="">` : `<span class="fz-esc-pdf">PDF</span>`}<span><b>${esc(a.file.name)}</b><small>${a.file.size < 1048576 ? `${Math.max(1, Math.round(a.file.size / 1024))} KB` : `${(a.file.size / 1048576).toFixed(1).replace(".", ",")} MB`}</small></span><button type="button" data-fz-esc-quitar="${i}" aria-label="Quitar">×</button></li>`).join("");
      enviar.disabled = !archivos.length; enviar.textContent = archivos.length > 1 ? `Enviar ${archivos.length} documentos al despacho` : "Enviar al despacho";
    };
    const anadir = files => { for (const file of files || []) archivos.push({ file, url: file.type.startsWith("image/") ? URL.createObjectURL(file) : "" }); msg.textContent = ""; listar(); };
    hoja.addEventListener("change", e => {
      if (e.target.matches("[data-fz-esc-foto],[data-fz-esc-archivo]")) { anadir(e.target.files); e.target.value = ""; }
      if (e.target.matches("[data-fz-esc-tipo]")) tipo = e.target.value;
    });
    hoja.addEventListener("click", async e => {
      if (e.target === hoja || e.target.closest("[data-fz-esc-cerrar]")) return cerrar();
      const q = e.target.closest("[data-fz-esc-quitar]"); if (q) { const [a] = archivos.splice(Number(q.dataset.fzEscQuitar), 1); if (a?.url) URL.revokeObjectURL(a.url); return listar(); }
      if (!e.target.closest("[data-fz-esc-enviar]") || !archivos.length) return;
      enviar.disabled = true; msg.className = "fz-esc-msg";
      try {
        const total = archivos.length;
        for (let i = 0; i < total; i++) { enviar.textContent = `Enviando ${i + 1} de ${total}…`; await subir(archivos[i].file, tipo, i); }
        hoja.querySelector("section").innerHTML = `<div class="fz-esc-hecho"><span>${svg(I.ok, 2.6)}</span><strong>${total > 1 ? `${total} documentos enviados` : "Documento enviado"}</strong><p>El despacho ya lo tiene en tu carpeta de contabilidad y lo contabilizará. Lo verás reflejado aquí cuando esté registrado.</p><button type="button" class="fz-esc-enviar" data-fz-esc-cerrar>Hecho</button></div>`;
        archivos = [];
      } catch (error) { msg.className = "fz-esc-msg error"; msg.textContent = `No se ha podido enviar: ${error.message || "revisa la conexión"}. Vuelve a intentarlo.`; listar(); }
    });
  }
  // Se guarda en CLIENTES/<cliente>/CONTABILIDAD/<año>/<trimestre>T con un nombre que el despacho reconoce
  async function subir(file, tipo, indice) {
    const raiz = await getSavedHandle("clients-folder");
    if (!raiz) throw new Error("no hay conexión con la carpeta de clientes");
    const ahora = new Date(), anio = String(ahora.getFullYear()), trimestre = `${Math.ceil((ahora.getMonth() + 1) / 3)}T`;
    let dir = await raiz.getDirectoryHandle(estado.cliente);
    for (const nombre of ["CONTABILIDAD", anio, trimestre]) dir = await dir.getDirectoryHandle(nombre, { create: true });
    const p = n => String(n).padStart(2, "0"), ext = (file.name.match(/\.[a-z0-9]{2,5}$/i)?.[0] || (file.type === "application/pdf" ? ".pdf" : ".jpg")).toLowerCase();
    const nombre = `${TIPOS[tipo][1]} escaneada ${anio}-${p(ahora.getMonth() + 1)}-${p(ahora.getDate())} ${p(ahora.getHours())}${p(ahora.getMinutes())}${p(ahora.getSeconds())}${indice ? `-${indice + 1}` : ""}${ext}`;
    const handle = await dir.getFileHandle(nombre, { create: true }), w = await handle.createWritable();
    await w.write(file); await w.close();
  }

  // ------------------------------------------------------------------ Entradas en el inicio del cliente
  function entradas() {
    if (!document.body.classList.contains("client-preview-mode")) { document.querySelector(".fz-overlay")?.remove(); document.querySelector(".fz-escaner")?.remove(); return; }
    if (esPP()) return;
    document.querySelectorAll(".c2-flota").forEach(flota => {
      if (flota.querySelector("[data-fz-abrir]")) return;
      const fila = document.createElement("button"); fila.type = "button"; fila.className = "c2-fila fz-fila-inicio"; fila.dataset.fzAbrir = "";
      fila.innerHTML = `<span class="c2-ic c2-ic-navy">${svg(I.finanzas)}</span><span class="c2-txt"><b>Finanzas</b><small>Ventas, compras y cobros de tu empresa</small></span><i class="c2-flecha">${svg(I.flecha, 2)}</i>`;
      fila.addEventListener("click", abrir);
      const analisis = flota.querySelector("[data-pc-analisis]");
      if (analisis) { const hr = document.createElement("hr"); analisis.previousElementSibling?.tagName === "HR" ? analisis.previousElementSibling.before(document.createElement("hr"), fila) : analisis.before(fila, hr); }
      else flota.append(document.createElement("hr"), fila);
    });
    document.querySelectorAll(".cd2-flota").forEach(flota => {
      if (flota.querySelector("[data-fz-abrir]") || flota.querySelector("[data-pp-avisos]")) return;
      const boton = document.createElement("button"); boton.type = "button"; boton.className = "cd2-acc fz-acc"; boton.dataset.fzAbrir = "";
      boton.innerHTML = `<span class="cd2-ic" style="background:#0A1A3F;color:#fff">${svg(I.finanzas)}</span><span><b>Finanzas</b><small>Ventas, compras y cobros</small></span><i class="cd2-fl">${svg(I.flecha, 2)}</i>`;
      boton.addEventListener("click", abrir);
      flota.append(boton);
    });
  }
  let pendiente = false;
  new MutationObserver(() => { if (!pendiente) { pendiente = true; requestAnimationFrame(() => { pendiente = false; entradas(); }); } }).observe(document.body, { childList: true, subtree: true });
  window.openClientFinances = abrir;
})();
