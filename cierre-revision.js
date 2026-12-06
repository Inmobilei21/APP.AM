// Revisión automática del cierre anual con la contabilidad real (base de AMCOMTA del cliente) y los datos de la app.
// Cada paso devuelve { incidents, info }. Cada incidencia lleva un id fijo para que, al volver a revisar, conserve lo
// marcado como corregido. Tipos: normal (hay que corregirla), confirm (hay que confirmar que está bien: «Correcta»)
// y warning (aviso que no bloquea ni cuenta como pendiente).
//   Paso 0 · Aplicación del resultado anterior: 129 a 01/01, pérdidas de la 121 a compensar, reserva legal y acta.
//   Paso 1 · Facturas emitidas al 100 %: numeración correlativa y conciliación con el 303 de cada trimestre y el 390.
//   Paso 2 · Conciliación de bancos: subcuentas de la 572 con su saldo, para confirmar una a una.
//   Paso 3 · Saldos pendientes de proveedores, acreedores y clientes (cuentas 400 a 439).
module.exports = function cierreRevision({ amcomta, davRequest, parseDavEntries, webdavProperties, loadDeclarations, loadMetadata }) {
  const eur = value => new Intl.NumberFormat("es-ES", { style: "currency", currency: "EUR" }).format(Math.abs(value) < 0.005 ? 0 : value);
  const day = iso => { const [y, m, d] = String(iso).slice(0, 10).split("-"); return d ? `${d}/${m}/${y}` : iso; };
  const norm = s => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  const r2 = n => Math.round((Number(n) || 0) * 100) / 100;
  const num = v => { if (typeof v === "number") return Number.isFinite(v) ? v : 0; const s = String(v ?? "").trim(); if (!s) return 0; const n = Number(s.includes(",") || /^-?\d{1,3}(\.\d{3})+$/.test(s) ? s.replace(/\./g, "").replace(",", ".") : s); return Number.isFinite(n) ? n : 0; };
  const has = v => v !== undefined && v !== null && String(v).trim() !== "";

  async function base(client) {
    const record = await amcomta.load(client).catch(() => null);
    if (!record) return { error: { incidents: [{ id: "sin-contabilidad", text: "No se puede revisar: la empresa no tiene la contabilidad conectada", where: "Sube su base de datos de AMCOMTA en la ficha del cliente y vuelve a revisar este proceso" }], info: [] } };
    if (!record.patrimonio) return { error: { incidents: [{ id: "sin-datos", text: "No se puede revisar: hay que volver a subir la base de datos de AMCOMTA", where: "La base guardada es anterior a esta revisión" }], info: [] } };
    const ej = Number(record.ejercicio) || new Date().getFullYear(), cuentas = record.patrimonio.cuentas || [];
    const sum = (prefix, field) => r2(cuentas.filter(c => c.cuenta.startsWith(prefix)).reduce((s, c) => s + (Number(c[field]) || 0), 0));
    const saldo = c => r2((Number(c.apertura) || 0) + (Number(c.movimientos) || 0) + (Number(c.regularizacion) || 0)); // antes del asiento de cierre
    const header = `Base de AMCOMTA de «${record.empresa || client}», ejercicio ${ej}${record.actualizado ? ` (actualizada el ${day(record.actualizado)})` : ""}.`;
    return { record, ej, cuentas, sum, saldo, header };
  }

  async function actaFiles(client) {
    const files = [], queue = [`CLIENTES/${client}/ACTAS`];
    for (let guard = 0; queue.length && guard < 60; guard++) {
      const dir = queue.shift();
      const response = await davRequest(dir, { method: "PROPFIND", headers: { Depth: "1", "Content-Type": "application/xml" }, body: webdavProperties });
      if (response.status === 404) { if (guard === 0) return null; continue; }
      if (!response.ok) throw new Error(`WebDAV ${response.status}`);
      for (const entry of parseDavEntries(await response.text(), dir)) {
        if (entry.kind === "directory") queue.push(`${dir}/${entry.name}`);
        else if (!entry.name.startsWith(".")) files.push(`${dir}/${entry.name}`.slice(`CLIENTES/${client}/ACTAS/`.length));
      }
    }
    return files;
  }

  // ---------- Paso 0 · Aplicación del resultado del ejercicio anterior
  async function aplicacionResultado(client) {
    const b = await base(client); if (b.error) return b.error;
    const { record, ej, sum } = b, prev = ej - 1, incidents = [], info = [b.header];
    const open129 = sum("129", "apertura"), mov129 = sum("129", "movimientos"), pendiente = r2(open129 + mov129);
    const beneficio = open129 < 0 ? -open129 : 0, perdida = open129 > 0 ? open129 : 0;
    if (Math.abs(open129) < 0.01) info.push(`La cuenta 129 no tenía saldo a 01/01/${ej}: no hay resultado de ${prev} pendiente de aplicar.`);
    else {
      info.push(`Resultado de ${prev} en la 129 a 01/01/${ej}: ${beneficio ? `beneficio de ${eur(beneficio)}` : `pérdida de ${eur(perdida)}`}.`);
      if (Math.abs(pendiente) >= 0.01) {
        const aplicado = r2(Math.abs(open129) - Math.abs(pendiente));
        incidents.push({ id: "resultado-sin-aplicar", text: aplicado > 0.01 ? `Resultado de ${prev} aplicado solo en parte` : `Resultado de ${prev} sin aplicar`, where: `Cuenta 129 · saldo a 01/01/${ej}: ${eur(Math.abs(open129))} (${beneficio ? "beneficio" : "pérdida"}) · pendiente de aplicar: ${eur(Math.abs(pendiente))}${aplicado > 0.01 ? ` · aplicado: ${eur(aplicado)}` : ""}` });
      } else for (const a of record.patrimonio.aplicacion || []) {
        const destinos = a.lineas.filter(l => !l.cuenta.startsWith("129")).map(l => `${l.cuenta.slice(0, 3)} ${l.nombre ? `${l.nombre} ` : ""}${eur(Math.abs(l.importe))}`);
        info.push(`Aplicado el ${day(a.fecha)} (asiento ${a.asiento}): ${destinos.join(" · ") || "sin contrapartida en cuentas de patrimonio"}.`);
      }
    }
    // Pérdidas de ejercicios anteriores (121): solo si tiene saldo. El beneficio de la 129 de inicio debe dejarla a 0.
    const open121 = sum("121", "apertura");
    if (open121 > 0.01) {
      if (!beneficio) info.push(`La 121 tenía ${eur(open121)} de pérdidas de ejercicios anteriores a 01/01/${ej}; no hay beneficio de ${prev} para compensarlas.`);
      else {
        const necesario = r2(Math.min(beneficio, open121)), compensado = r2(-sum("121", "movimientos"));
        if (compensado < necesario - 0.01) incidents.push({ id: "compensar-121", text: `Pérdidas de ejercicios anteriores (121) sin compensar con el beneficio de ${prev}`, where: `Cuenta 121 · saldo a 01/01/${ej}: ${eur(open121)} · hay que compensar ${eur(necesario)} · compensado: ${eur(Math.max(0, compensado))}` });
        else info.push(`Pérdidas de ejercicios anteriores (121) compensadas: ${eur(compensado)}${compensado < open121 - 0.01 ? ` (quedan ${eur(r2(open121 - compensado))})` : " (queda a 0)"}.`);
      }
    }
    // Reserva legal (criterio del despacho): primero se compensan las pérdidas de ejercicios anteriores (121) y el 10 %
    // se calcula sobre el beneficio que queda, hasta que la 112 llegue al 20 % del capital social (cuenta 100).
    // Dotar de más no es problema; dotar de menos es un aviso.
    if (beneficio) {
      const capital = -(sum("100", "apertura") + sum("100", "movimientos")), reservaPrevia = -sum("112", "apertura"), dotada = -sum("112", "movimientos");
      const objetivo = r2(capital * 0.2), compensar = open121 > 0.01 ? r2(Math.min(beneficio, open121)) : 0, baseReserva = r2(beneficio - compensar);
      const calculo = compensar ? `10 % de ${eur(baseReserva)}, que es el beneficio de ${eur(beneficio)} menos ${eur(compensar)} de pérdidas compensadas` : `10 % del beneficio de ${eur(beneficio)}`;
      if (capital <= 0.01) incidents.push({ id: "sin-capital", text: "No se puede comprobar la reserva legal: no hay capital social en la cuenta 100", where: `Revisa la cuenta 100 en la contabilidad de ${ej}`, warning: true });
      else if (reservaPrevia >= objetivo - 0.01) info.push(`Reserva legal: la 112 (${eur(reservaPrevia)}) ya alcanzaba el 20 % del capital (${eur(objetivo)}); no hacía falta dotarla.`);
      else if (baseReserva < 0.01) info.push(`Reserva legal: todo el beneficio de ${prev} se destina a compensar pérdidas de ejercicios anteriores; no hay que dotarla este año.`);
      else {
        const necesaria = r2(Math.min(baseReserva * 0.1, objetivo - reservaPrevia));
        if (Math.abs(pendiente) >= 0.01 && dotada < 0.01) info.push(`Reserva legal: al aplicar el resultado hay que dotar ${eur(necesaria)} a la 112 (${calculo}, hasta el 20 % del capital).`);
        else if (dotada < necesaria - 0.01) incidents.push({ id: "reserva-legal", text: "Reserva legal dotada por debajo del mínimo", where: `Cuenta 112 · a 01/01/${ej}: ${eur(reservaPrevia)} (${(reservaPrevia / capital * 100).toFixed(2).replace(".", ",")} % del capital de ${eur(capital)}) · mínimo: ${eur(necesaria)} (${calculo}) · dotado: ${eur(dotada)}`, warning: true });
        else info.push(`Reserva legal correcta: dotados ${eur(dotada)} (mínimo ${eur(necesaria)}: ${calculo}).`);
      }
    }
    // Acta de aprobación de las cuentas (aviso)
    try {
      const files = await actaFiles(client);
      const acta = (files || []).find(f => { const n = norm(f); return n.includes(String(prev)) || (n.includes(String(ej)) && /aprob|junta|ordinaria|cuentas|resultado/.test(n)); });
      if (acta) info.push(`Acta vinculada: ACTAS/${acta}.`);
      else incidents.push({ id: "acta", confirm: true, text: `No hay acta de aprobación de las cuentas de ${prev} vinculada`, where: files === null ? "El cliente no tiene carpeta ACTAS en el servidor" : `No se ha encontrado en la carpeta ACTAS del cliente un acta de ${prev} (o de ${ej} con la aprobación de cuentas)`, warning: true });
    } catch { incidents.push({ id: "acta", confirm: true, text: "No se ha podido comprobar si está el acta de aprobación", where: "No se ha podido leer la carpeta ACTAS del servidor", warning: true }); }
    return { incidents, info };
  }

  // ---------- Paso 1 · Facturas emitidas al 100 %
  // Serie y número de una factura: el número correlativo es el último grupo de cifras que no sea el año
  // («25/2026» → serie «#/2026», nº 25; «F-0025» → serie «F-#», nº 25; «2026-025» → serie «2026-#», nº 25).
  function serieNumero(numero, ej) {
    const s = String(numero || "").trim(); if (!s) return null;
    const runs = [...s.matchAll(/\d+/g)];if (!runs.length) return null;
    // Fuera los grupos que son el año con 4 cifras (2025, 2026, 2027); el resto es la serie y el número
    const years = new Set([String(ej), String(ej - 1), String(ej + 1)]);
    let candidates = runs.length > 1 ? runs.filter(m => !years.has(m[0])) : runs;
    if (!candidates.length) candidates = runs;
    const pick = candidates[candidates.length - 1];
    return { serie: s.slice(0, pick.index) + "#" + s.slice(pick.index + pick[0].length), numero: Number(pick[0]), ancho: pick[0].length, texto: s, plantilla: [s.slice(0, pick.index), s.slice(pick.index + pick[0].length)] };
  }
  const QUARTER_303 = [["150", "151", "152", null], ["165", "166", "167", null], ["01", "02", "03", 4], ["153", "154", "155", null], ["04", "05", "06", 10], ["07", "08", "09", 21], ["14", null, "15", null]];
  function declared303(v) {
    let bases = 0, cuotas = 0;
    for (const [b, r, c, fixed] of QUARTER_303) {
      const baseValue = num(v[b]); bases += baseValue;
      const rate = fixed ?? (r ? num(v[r]) : 0);
      cuotas += has(v[c]) ? num(v[c]) : baseValue * rate / 100;
    }
    return { bases: r2(bases), cuotas: r2(cuotas), exentas: r2(["59", "60", "120", "122", "123", "124"].reduce((s, k) => s + num(v[k]), 0)) };
  }
  function declaration(keys) { const all = loadDeclarations(); for (const key of keys) if (all[key]?.data) return all[key].data; return null; }
  async function facturasEmitidas(client) {
    const b = await base(client); if (b.error) return b.error;
    const { record, ej } = b, incidents = [], info = [b.header];
    const lines = (record.ivaEmitidas || []).filter(l => String(l[0]).startsWith(String(ej)) && !l[8]); // sin autofacturas
    // Una entrada por factura (número + fecha)
    const facturas = new Map();
    for (const [fecha, numero, nombre, baseImp, pct, cuota] of lines) {
      const key = `${numero}|${fecha}`, f = facturas.get(key) || { fecha, numero, nombre, base: 0, cuota: 0 };
      f.base = r2(f.base + (Number(baseImp) || 0)); f.cuota = r2(f.cuota + (Number(cuota) || 0)); facturas.set(key, f);
    }
    info.push(`${facturas.size} facturas emitidas en ${ej} en la contabilidad.`);
    // 1) Numeración correlativa por serie
    const series = new Map(), sinNumero = [];
    for (const f of facturas.values()) {
      const p = serieNumero(f.numero, ej); if (!p) { sinNumero.push(f); continue; }
      const s = series.get(p.serie) || { serie: p.serie, plantilla: p.plantilla, ancho: p.ancho, numeros: new Map() };
      s.numeros.set(p.numero, [...(s.numeros.get(p.numero) || []), f]); series.set(p.serie, s);
    }
    for (const s of series.values()) {
      const nums = [...s.numeros.keys()].sort((a, c) => a - c), min = nums[0], max = nums[nums.length - 1];
      const fmt = n => s.plantilla[0] + String(n).padStart(s.ancho, "0") + s.plantilla[1];
      const missing = []; for (let n = min; n <= max && missing.length <= 200; n++) if (!s.numeros.has(n)) missing.push(n);
      const duplicated = nums.filter(n => s.numeros.get(n).length > 1);
      const label = `${fmt(min)} a ${fmt(max)}`;
      if (missing.length) incidents.push({ id: `correlativo-${s.serie}-${missing.slice(0, 30).join(",")}`, text: `Saltos en la numeración de la serie ${s.plantilla[0]}…${s.plantilla[1]}: ${missing.length === 1 ? "falta la factura" : `faltan ${missing.length} facturas`} ${missing.slice(0, 12).map(fmt).join(", ")}${missing.length > 12 ? "…" : ""}`, where: `Serie del ${label} (${nums.length} facturas). Si están anuladas o rectificadas, márcalo como corregido y explícalo en el comentario` });
      else info.push(`Serie ${label}: ${nums.length} facturas, numeración correlativa sin saltos.`);
      if (duplicated.length) incidents.push({ id: `duplicadas-${s.serie}-${duplicated.join(",")}`, text: `Facturas con el número repetido en la serie: ${duplicated.slice(0, 10).map(fmt).join(", ")}`, where: duplicated.slice(0, 5).map(n => s.numeros.get(n).map(f => `${fmt(n)} del ${day(f.fecha)} (${eur(f.base)})`).join(" y ")).join(" · ") });
    }
    if (sinNumero.length) incidents.push({ id: "sin-numero", text: `${sinNumero.length} factura${sinNumero.length === 1 ? "" : "s"} emitida${sinNumero.length === 1 ? "" : "s"} sin número`, where: sinNumero.slice(0, 5).map(f => `${day(f.fecha)} · ${f.nombre || "sin cliente"} · ${eur(f.base)}`).join(" · ") });
    // 2) Conciliación con el 303 de cada trimestre (lo declarado en la app) y con el 390
    const meta = loadMetadata().clients.find(c => (c.id || c.name) === client || c.name === client);
    const ids = [...new Set([client, meta?.id, meta?.name].filter(Boolean))];
    const today = new Date().toISOString().slice(0, 10);
    let anyDeclared = false, totalBase = 0, totalExentas = 0;
    for (let q = 1; q <= 4; q++) {
      const from = `${ej}-${String(q * 3 - 2).padStart(2, "0")}-01`, to = `${ej}-${String(q * 3).padStart(2, "0")}-31`;
      const qLines = lines.filter(l => l[0] >= from && l[0] <= to);
      const contBase = r2(qLines.filter(l => Number(l[4]) > 0).reduce((s, l) => s + (Number(l[3]) || 0), 0)), contCuota = r2(qLines.reduce((s, l) => s + (Number(l[5]) || 0), 0));
      const contExentas = r2(qLines.filter(l => !(Number(l[4]) > 0)).reduce((s, l) => s + (Number(l[3]) || 0), 0));
      totalBase += contBase; totalExentas += contExentas;
      const ended = to < today, data = declaration(ids.map(id => `app-am-declaration-${ej}-303-${q}T-${id}`)), v = data?.m303?.v;
      const filled = v && Object.values(v).some(has);
      if (!filled) { if (ended && (contBase || contCuota)) incidents.push({ id: `303-${q}T-sin-datos`, text: `No hay 303 del ${q}T de ${ej} en la app para conciliar`, where: `Facturado en la contabilidad: base ${eur(contBase)} · IVA ${eur(contCuota)}`, warning: true }); continue; }
      anyDeclared = true;
      const d = declared303(v), diffBase = r2(contBase - d.bases), diffCuota = r2(contCuota - d.cuotas);
      if (Math.abs(diffBase) > 1 || Math.abs(diffCuota) > 1) incidents.push({ id: `303-${q}T-${d.bases}-${d.cuotas}`, text: `La facturación del ${q}T no coincide con el 303 declarado`, where: `Contabilidad: base ${eur(contBase)} · IVA ${eur(contCuota)} — 303: base ${eur(d.bases)} · IVA ${eur(d.cuotas)} — diferencia: base ${eur(diffBase)} · IVA ${eur(diffCuota)}` });
      else info.push(`${q}T conciliado con el 303: base ${eur(contBase)} · IVA ${eur(contCuota)}.`);
      if (Math.abs(r2(contExentas - d.exentas)) > 1 && (contExentas || d.exentas)) info.push(`${q}T · operaciones sin IVA: ${eur(contExentas)} en la contabilidad y ${eur(d.exentas)} en las casillas informativas del 303 (59, 60, 120, 122…). Revisa si alguna es exenta interior.`);
    }
    const d390 = declaration(ids.map(id => `app-am-declaration-${ej}-390-4T-${id}`)), v390 = d390?.m390?.v;
    if (v390 && has(v390["108"])) {
      const declared = r2(num(v390["108"])), cont = r2(totalBase + totalExentas);
      if (Math.abs(cont - declared) > 1) incidents.push({ id: `390-${declared}`, text: `El volumen de operaciones del 390 no coincide con la facturación del año`, where: `Contabilidad: ${eur(cont)} — 390 (casilla 108): ${eur(declared)} — diferencia: ${eur(r2(cont - declared))}` });
      else info.push(`390 conciliado: volumen de operaciones ${eur(declared)}.`);
    } else if (anyDeclared) info.push(v390 ? "El 390 de la app se calcula de los 303: queda conciliado si lo están los trimestres." : `No hay 390 de ${ej} en la app.`);
    return { incidents, info };
  }

  // ---------- Paso 2 · Conciliación de bancos: cada subcuenta de la 572 con su saldo, para confirmarla
  async function bancos(client) {
    const b = await base(client); if (b.error) return b.error;
    const { ej, cuentas, saldo } = b, incidents = [], info = [b.header];
    const banks = cuentas.filter(c => c.cuenta.startsWith("572"));
    if (!banks.length) return { incidents: [{ id: "sin-572", text: "No hay subcuentas de bancos (572) con movimientos en la contabilidad", where: `Ejercicio ${ej}`, warning: true }], info };
    for (const c of banks) {
      const s = saldo(c);
      incidents.push({ id: `banco-${c.cuenta}`, cuenta: c.cuenta, confirm: true, text: `${c.nombre || "Banco"} · ${c.cuenta}`, where: `Saldo en contabilidad: ${eur(Math.abs(s))}${s < -0.01 ? " ACREEDOR (revisa si es un descubierto o un error)" : ""} · cotéjalo con el extracto a 31/12/${ej} y márcalo como correcto` });
    }
    info.push(`${banks.length} cuenta${banks.length === 1 ? "" : "s"} de bancos. Saldo total: ${eur(r2(banks.reduce((t, c) => t + saldo(c), 0)))}.`);
    return { incidents, info };
  }

  // ---------- Paso 3 · Saldos pendientes de proveedores, acreedores y clientes (400 a 439)
  async function saldosPendientes(client) {
    const b = await base(client); if (b.error) return b.error;
    const { ej, cuentas, saldo } = b, incidents = [], info = [b.header];
    const list = cuentas.filter(c => /^4[0-3]/.test(c.cuenta));
    let ceros = 0;
    for (const c of list.sort((a, d) => Math.abs(saldo(d)) - Math.abs(saldo(a)))) {
      const s = saldo(c), apertura = r2(c.apertura), name = `${c.cuenta}${c.nombre ? ` · ${c.nombre}` : ""}`;
      if (Math.abs(s) < 0.01) { ceros++; continue; }
      const proveedor = /^4[01]/.test(c.cuenta), cliente = /^43/.test(c.cuenta), tipo = proveedor ? "proveedor/acreedor" : cliente ? "cliente" : "cuenta";
      if ((proveedor && s > 0.01) || (cliente && s < -0.01)) incidents.push({ id: `naturaleza-${c.cuenta}`, cuenta: c.cuenta, text: `Saldo ${s > 0 ? "deudor" : "acreedor"} en una cuenta de ${tipo}: no corresponde con su naturaleza`, where: `${name} · saldo ${s > 0 ? "deudor" : "acreedor"} de ${eur(Math.abs(s))}` });
      else if (Math.abs(apertura) >= 0.01 && Math.abs(s - apertura) < 0.01 && Math.abs(r2(c.movimientos)) < 0.01) incidents.push({ id: `deterioro-${c.cuenta}`, cuenta: c.cuenta, confirm: true, text: `Posible deterioro: el saldo no se ha movido desde el 01/01/${ej}`, where: `${name} · ${eur(Math.abs(s))} sin cobrar ni pagar en todo el ejercicio` });
      else incidents.push({ id: `pendiente-${c.cuenta}`, cuenta: c.cuenta, confirm: true, text: `Saldo pendiente de ${cliente ? "cobro" : "pago"}`, where: `${name} · ${eur(Math.abs(s))}` });
    }
    info.push(`${list.length} cuentas revisadas (400 a 439): ${ceros} con saldo 0 (correctas) y ${list.length - ceros} con saldo.`);
    return { incidents, info };
  }

  // ---------- Asientos de cierre a 31/12 (pasos 4, 5 y 6)
  // Busca en los asientos de diciembre los que cargan unas cuentas y abonan otras. Devuelve los del 31/12 y los del resto del mes.
  function closingEntries(b, debit, credit) {
    const list = (b.record.patrimonio.diciembre || []).filter(e => e.lineas.some(l => debit.test(l.cuenta) && l.importe > 0) && e.lineas.some(l => credit.test(l.cuenta) && l.importe < 0));
    const amount = e => r2(e.lineas.filter(l => debit.test(l.cuenta) && l.importe > 0).reduce((s, l) => s + l.importe, 0));
    const at31 = list.filter(e => e.fecha === `${b.ej}-12-31`);
    return { at31, others: list.filter(e => e.fecha !== `${b.ej}-12-31`), amount, total: r2(list.reduce((s, e) => s + amount(e), 0)) };
  }
  const describe = (entries, amount) => entries.map(e => `${day(e.fecha)} (asiento ${e.asiento}${e.concepto ? ` · ${e.concepto}` : ""}): ${eur(amount(e))}`).join(" · ");

  // Paso 4 · Periodificación de préstamos: a 31/12, la parte de la 170 que vence el año siguiente pasa a la 520
  async function periodificacion(client) {
    const b = await base(client); if (b.error) return b.error;
    const { ej, cuentas, saldo } = b, incidents = [], info = [b.header];
    const largo = cuentas.filter(c => c.cuenta.startsWith("170")), saldo170 = r2(-largo.reduce((s, c) => s + saldo(c), 0));
    const saldo520 = r2(-cuentas.filter(c => c.cuenta.startsWith("520")).reduce((s, c) => s + saldo(c), 0));
    const found = closingEntries(b, /^170/, /^52/);
    if (Math.abs(saldo170) < 0.01 && !found.at31.length && !found.others.length) { info.push(`La cuenta 170 no tiene saldo en ${ej}: no hay préstamos a largo plazo que periodificar.`); return { incidents, info }; }
    info.push(`Préstamos a largo plazo (170): ${eur(saldo170)} · deudas a corto plazo (520): ${eur(saldo520)}.`);
    if (found.at31.length) info.push(`Periodificación a 31/12/${ej}: ${describe(found.at31, found.amount)}.`);
    else if (found.others.length) incidents.push({ id: "periodificacion-fecha", text: `El asiento de periodificación del préstamo no está a 31/12/${ej}`, where: `Hecho el ${describe(found.others, found.amount)}`, warning: true });
    else incidents.push({ id: "periodificacion", text: `No hay asiento de periodificación del préstamo a 31/12/${ej}`, where: `Cuenta 170 · saldo a largo plazo: ${eur(saldo170)} · hay que reclasificar a la 520 la parte que vence en ${ej + 1} (según el cuadro de amortización del préstamo)` });
    for (const c of largo.filter(c => saldo(c) > 0.01)) incidents.push({ id: `170-deudor-${c.cuenta}`, cuenta: c.cuenta, text: "Préstamo a largo plazo con saldo deudor", where: `${c.cuenta}${c.nombre ? ` · ${c.nombre}` : ""} · ${eur(saldo(c))}: se ha reclasificado o pagado de más` });
    return { incidents, info };
  }

  // Paso 5 · Dotación de amortización: asiento de amortización al cierre (cargo en 68, abono en 28)
  async function amortizacion(client) {
    const b = await base(client); if (b.error) return b.error;
    const { ej, cuentas, saldo } = b, incidents = [], info = [b.header];
    const inmovilizado = r2(cuentas.filter(c => /^2[01]/.test(c.cuenta) && !c.cuenta.startsWith("210")).reduce((s, c) => s + saldo(c), 0));
    const acumulada = r2(-cuentas.filter(c => c.cuenta.startsWith("28")).reduce((s, c) => s + saldo(c), 0));
    const found = closingEntries(b, /^68/, /^28/);
    if (inmovilizado < 0.01 && !found.at31.length && !found.others.length) { info.push(`No hay inmovilizado amortizable (20 y 21, sin terrenos) en ${ej}.`); return { incidents, info }; }
    info.push(`Inmovilizado amortizable: ${eur(inmovilizado)} · amortización acumulada (28): ${eur(acumulada)}${inmovilizado > 0.01 ? ` (${Math.min(100, acumulada / inmovilizado * 100).toFixed(2).replace(".", ",")} %)` : ""}.`);
    if (found.at31.length) info.push(`Amortización a 31/12/${ej}: ${describe(found.at31, found.amount)}.`);
    else if (found.others.length) info.push(`Amortización registrada en diciembre: ${describe(found.others, found.amount)}.`);
    else if (acumulada >= inmovilizado - 0.01) info.push("El inmovilizado está totalmente amortizado: no hace falta dotar más amortización.");
    else incidents.push({ id: "amortizacion", text: `No hay asiento de amortización al cierre de ${ej}`, where: `Inmovilizado amortizable: ${eur(inmovilizado)} · amortización acumulada: ${eur(acumulada)} · falta el asiento de 31/12 (cargo en 68 y abono en 28)` });
    return { incidents, info };
  }

  // Paso 6 · Imputación de subvenciones: al cierre, la parte del año de las 130/131/132 pasa a resultados (746)
  async function subvenciones(client) {
    const b = await base(client); if (b.error) return b.error;
    const { ej, cuentas, saldo } = b, incidents = [], info = [b.header];
    const subv = cuentas.filter(c => /^13[0-2]/.test(c.cuenta)), total = r2(-subv.reduce((s, c) => s + saldo(c), 0));
    const found = closingEntries(b, /^13[0-2]/, /^746/);
    if (Math.abs(total) < 0.01 && !found.at31.length && !found.others.length) { info.push(`Las cuentas 130, 131 y 132 no tienen saldo en ${ej}: no hay subvenciones que imputar.`); return { incidents, info }; }
    info.push(`Subvenciones, donaciones y legados (130/131/132): ${eur(total)}${subv.length ? ` · ${subv.filter(c => Math.abs(saldo(c)) >= 0.01).map(c => `${c.cuenta}${c.nombre ? ` ${c.nombre}` : ""} ${eur(Math.abs(saldo(c)))}`).join(" · ")}` : ""}.`);
    if (found.at31.length) info.push(`Imputación a resultados a 31/12/${ej}: ${describe(found.at31, found.amount)}.`);
    else if (found.others.length) incidents.push({ id: "subvenciones-fecha", text: `La imputación de subvenciones no está a 31/12/${ej}`, where: `Hecha el ${describe(found.others, found.amount)}`, warning: true });
    else incidents.push({ id: "subvenciones", text: `No hay asiento de imputación de subvenciones a resultados al cierre de ${ej}`, where: `Cuentas 130/131/132 · saldo: ${eur(total)} · falta el asiento de 31/12 (cargo en 130/131/132 y abono en 746) por la parte que corresponde al año` });
    return { incidents, info };
  }

  const STEPS = { 0: aplicacionResultado, 1: facturasEmitidas, 2: bancos, 3: saldosPendientes, 4: periodificacion, 5: amortizacion, 6: subvenciones };
  return { review: (step, client) => (STEPS[step] ? STEPS[step](client) : null), steps: Object.keys(STEPS).map(Number) };
};
