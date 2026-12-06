// Revisión automática del cierre anual con la contabilidad real (base de AMCOMTA del cliente).
// Paso 1 · Aplicación del resultado del ejercicio anterior:
//   1. La 129 tenía a 01/01 el resultado del ejercicio anterior: ¿se ha aplicado (llevado a reservas, remanente,
//      resultados negativos, dividendos…) y la 129 ha quedado sin ese saldo?
//   2. Reserva legal (art. 274 LSC): con beneficio, el 10 % va a la 112 hasta que alcance el 20 % del capital social.
//   3. Acta de aprobación de las cuentas: aviso (no bloquea) si no hay ninguna en la carpeta ACTAS del cliente.
// Cada incidencia lleva un id fijo para que, al volver a revisar, conserve lo que se marcó como corregido.
module.exports = function cierreRevision({ amcomta, davRequest, parseDavEntries, webdavProperties }) {
  const eur = value => new Intl.NumberFormat("es-ES", { style: "currency", currency: "EUR" }).format(value);
  const day = iso => { const [y, m, d] = String(iso).split("-"); return d ? `${d}/${m}/${y}` : iso; };
  const norm = s => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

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

  async function aplicacionResultado(client) {
    const record = await amcomta.load(client).catch(() => null);
    if (!record) return { incidents: [{ id: "sin-contabilidad", text: "No se puede revisar: la empresa no tiene la contabilidad conectada", where: "Sube su base de datos de AMCOMTA en la ficha del cliente y vuelve a revisar este proceso" }], info: [] };
    if (!record.patrimonio) return { incidents: [{ id: "sin-datos", text: "No se puede revisar: hay que volver a subir la base de datos de AMCOMTA", where: "La base guardada es anterior a esta revisión" }], info: [] };
    const ej = Number(record.ejercicio) || new Date().getFullYear(), prev = ej - 1, cuentas = record.patrimonio.cuentas || [];
    const sum = (prefix, field) => Math.round(cuentas.filter(c => c.cuenta.startsWith(prefix)).reduce((s, c) => s + (Number(c[field]) || 0), 0) * 100) / 100;
    const incidents = [], info = [`Base de AMCOMTA de «${record.empresa || client}», ejercicio ${ej}${record.actualizado ? ` (actualizada el ${day(record.actualizado.slice(0, 10))})` : ""}.`];

    // 1) Resultado del ejercicio anterior en la 129 a 01/01 y lo aplicado durante el ejercicio
    const open129 = sum("129", "apertura"), mov129 = sum("129", "movimientos"), pendiente = Math.round((open129 + mov129) * 100) / 100;
    const beneficio = open129 < 0 ? -open129 : 0, perdida = open129 > 0 ? open129 : 0;
    const asientos = (record.patrimonio.aplicacion || []);
    if (Math.abs(open129) < 0.01) {
      info.push(`La cuenta 129 no tenía saldo a 01/01/${ej}: no hay resultado de ${prev} pendiente de aplicar.`);
      const open121 = sum("121", "apertura");
      if (open121 > 0.01) info.push(`Resultados negativos de ejercicios anteriores (121) a 01/01/${ej}: ${eur(open121)} pendientes de compensar.`);
    } else {
      info.push(`Resultado de ${prev} en la 129 a 01/01/${ej}: ${beneficio ? `beneficio de ${eur(beneficio)}` : `pérdida de ${eur(perdida)}`}.`);
      if (Math.abs(pendiente) >= 0.01) {
        const aplicado = Math.round((Math.abs(open129) - Math.abs(pendiente)) * 100) / 100;
        incidents.push({ id: "resultado-sin-aplicar", text: aplicado > 0.01 ? `Resultado de ${prev} aplicado solo en parte` : `Resultado de ${prev} sin aplicar`, where: `Cuenta 129 · saldo a 01/01/${ej}: ${eur(Math.abs(open129))} (${beneficio ? "beneficio" : "pérdida"}) · pendiente de aplicar: ${eur(Math.abs(pendiente))}${aplicado > 0.01 ? ` · aplicado: ${eur(aplicado)}` : ""}` });
      } else {
        for (const a of asientos) {
          const destinos = a.lineas.filter(l => !l.cuenta.startsWith("129")).map(l => `${l.cuenta.slice(0, 3)} ${l.nombre ? `${l.nombre} ` : ""}${eur(Math.abs(l.importe))}`);
          info.push(`Aplicado el ${day(a.fecha)} (asiento ${a.asiento}): ${destinos.join(" · ") || "sin contrapartida en cuentas de patrimonio"}.`);
        }
      }
    }

    // 2) Reserva legal: 10 % del beneficio hasta que la 112 llegue al 20 % del capital social
    if (beneficio) {
      const capital = -(sum("100", "apertura") + sum("100", "movimientos"));
      const reservaPrevia = -sum("112", "apertura"), dotada = -sum("112", "movimientos");
      const objetivo = Math.round(capital * 0.2 * 100) / 100;
      if (capital <= 0.01) incidents.push({ id: "sin-capital", text: "No se puede comprobar la reserva legal: no hay capital social en la cuenta 100", where: `Revisa la cuenta 100 en la contabilidad de ${ej}`, warning: true });
      else if (reservaPrevia >= objetivo - 0.01) info.push(`Reserva legal: la 112 (${eur(reservaPrevia)}) ya alcanzaba el 20 % del capital (${eur(objetivo)}); no hacía falta dotarla.`);
      else {
        const necesaria = Math.round(Math.min(beneficio * 0.1, objetivo - reservaPrevia) * 100) / 100;
        const detalle = `Cuenta 112 · a 01/01/${ej}: ${eur(reservaPrevia)} (${(reservaPrevia / capital * 100).toFixed(2).replace(".", ",")} % del capital de ${eur(capital)}) · obligatorio dotar ${eur(necesaria)} · dotado: ${eur(dotada)}`;
        if (Math.abs(pendiente) >= 0.01 && dotada < 0.01) info.push(`Reserva legal: al aplicar el resultado hay que dotar ${eur(necesaria)} a la 112 (10 % del beneficio, hasta el 20 % del capital).`);
        else if (dotada < necesaria - 0.01) incidents.push({ id: "reserva-legal", text: "Reserva legal dotada por debajo del mínimo obligatorio", where: detalle });
        else info.push(`Reserva legal correcta: dotados ${eur(dotada)} (mínimo obligatorio ${eur(necesaria)}).`);
      }
    }

    // 3) Acta de aprobación de las cuentas del ejercicio anterior (solo aviso)
    try {
      const files = await actaFiles(client);
      const acta = (files || []).find(f => { const n = norm(f); return n.includes(String(prev)) || (n.includes(String(ej)) && /aprob|junta|ordinaria|cuentas|resultado/.test(n)); });
      if (acta) info.push(`Acta vinculada: ACTAS/${acta}.`);
      else incidents.push({ id: "acta", text: `No hay acta de aprobación de las cuentas de ${prev} vinculada`, where: files === null ? "El cliente no tiene carpeta ACTAS en el servidor" : `No se ha encontrado en la carpeta ACTAS del cliente un acta de ${prev} (o de ${ej} con la aprobación de cuentas)`, warning: true });
    } catch { incidents.push({ id: "acta", text: "No se ha podido comprobar si está el acta de aprobación", where: "No se ha podido leer la carpeta ACTAS del servidor", warning: true }); }

    return { incidents, info };
  }

  const STEPS = { 0: aplicacionResultado };
  return { review: (step, client) => (STEPS[step] ? STEPS[step](client) : null), steps: Object.keys(STEPS).map(Number) };
};
