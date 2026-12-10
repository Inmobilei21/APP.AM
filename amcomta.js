// Enlace con AMCOMTA: lee la base de datos de un cliente (.MDB de Access) y
// guarda un resumen con sus cuentas de proveedores y de gastos.
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");

module.exports = function ({ dataDirectory }) {
  const directory = path.join(dataDirectory, "contabilidad");
  const fileFor = client => path.join(directory, crypto.createHash("sha1").update(String(client).toLocaleLowerCase("es")).digest("hex") + ".json");
  const text = value => String(value ?? "").trim();
  const nif = value => {
    const clean = text(value).toUpperCase().replace(/[^A-Z0-9]/g, "");
    return clean.length > 9 && clean.startsWith("ES") ? clean.slice(2) : clean;
  };
  const isTrue = value => value === true || value === 1 || value === "1" || value === -1;
  const dateKey = (date, entry) => `${date instanceof Date ? date.toISOString().slice(0, 10) : text(date)}|${text(entry)}`;

  async function summarize(buffer) {
    const { default: MDBReader } = await import("mdb-reader");
    let db;
    try { db = new MDBReader(buffer); } catch { throw Object.assign(new Error("El archivo no es una base de datos de AMCOMTA válida (.MDB)."), { status: 400 }); }
    const names = new Set(db.getTableNames());
    if (!names.has("Cuentas") || !names.has("Fichas")) throw Object.assign(new Error("La base de datos no tiene las tablas de cuentas de AMCOMTA."), { status: 400 });
    const rows = (table, columns) => names.has(table) ? db.getTable(table).getData(columns ? { columns } : undefined) : [];
    const general = rows("General")[0] || {};
    const digits = Number(general["Dígitos Contabilidad"]) || 10;

    const accountNames = new Map();
    for (const row of rows("Cuentas", ["Código", "Nombre"])) {
      const code = text(row["Código"]);
      if (code.length === digits) accountNames.set(code, text(row.Nombre));
    }
    const records = new Map();
    for (const row of rows("Fichas", ["Código", "Nif", "Razón Social", "Contrapartida", "Código Postal"])) {
      const code = text(row["Código"]);
      if (code.length === digits) records.set(code, { nif: nif(row.Nif), nombre: text(row["Razón Social"]), gasto: text(row.Contrapartida), cp: text(row["Código Postal"]) });
    }

    // Histórico de facturas recibidas: NIF usado y cuenta de gasto habitual de cada proveedor.
    const supplierByEntry = new Map(), invoiceNif = new Map(), withholding = new Map();
    const customerByEntry = new Map(), customerNif = new Map();
    for (const row of rows("Facturas", ["Fecha", "Asiento", "Emitida", "Cuenta", "Cif", "Cuenta IRPF", "% IRPF", "ClavePercepcion"])) {
      if (isTrue(row.Emitida)) { const account = text(row.Cuenta);customerByEntry.set(dateKey(row.Fecha, row.Asiento), account);if (row.Cif && !customerNif.has(account)) customerNif.set(account, nif(row.Cif));continue; }
      const account = text(row.Cuenta), irpf = text(row["Cuenta IRPF"]);
      if (irpf && Number(row["% IRPF"])) {
        const key = `${irpf}|${Number(row["% IRPF"])}|${text(row.ClavePercepcion)}`, counter = withholding.get(account) || new Map();
        counter.set(key, (counter.get(key) || 0) + 1);withholding.set(account, counter);
      }
      supplierByEntry.set(dateKey(row.Fecha, row.Asiento), account);
      if (row.Cif && !invoiceNif.has(account)) invoiceNif.set(account, nif(row.Cif));
    }
    const usage = new Map(), expenseUsed = new Set(), incomeUsage = new Map(), customerUsage = new Map();
    for (const row of rows("Bases Factura", ["Fecha", "Asiento", "Emitida", "Cuenta"])) {
      if (isTrue(row.Emitida)) {
        const income = text(row.Cuenta); if (income) incomeUsage.set(income, (incomeUsage.get(income) || 0) + 1);
        const customer = customerByEntry.get(dateKey(row.Fecha, row.Asiento));
        if (customer && income) { const counter = customerUsage.get(customer) || new Map();counter.set(income, (counter.get(income) || 0) + 1);customerUsage.set(customer, counter); }
        continue;
      }
      const supplier = supplierByEntry.get(dateKey(row.Fecha, row.Asiento)), expense = text(row.Cuenta);
      if (!supplier || !expense) continue;
      expenseUsed.add(expense);
      const counter = usage.get(supplier) || new Map();
      counter.set(expense, (counter.get(expense) || 0) + 1);
      usage.set(supplier, counter);
    }

    const supplierCodes = new Set([...accountNames.keys(), ...records.keys()].filter(code => /^4[01]0/.test(code)));
    const proveedores = [...supplierCodes].sort().map(cuenta => {
      const record = records.get(cuenta) || {}, counter = usage.get(cuenta);
      const habitual = counter ? [...counter.entries()].sort((a, b) => b[1] - a[1])[0][0] : "";
      const irpf = withholding.get(cuenta), [retencion = "", tipoRetencion = "", clave = ""] = irpf ? [...irpf.entries()].sort((a, b) => b[1] - a[1])[0][0].split("|") : [];
      return { cuenta, nombre: record.nombre || accountNames.get(cuenta) || "", nif: record.nif || invoiceNif.get(cuenta) || "", gasto: record.gasto && accountNames.has(record.gasto) ? record.gasto : habitual, facturas: counter ? [...counter.values()].reduce((a, b) => a + b, 0) : 0, retencion, tipoRetencion: Number(tipoRetencion) || 0, clave };
    });
    const expenseCodes = new Set([...accountNames.keys()].filter(code => code.startsWith("6")));
    expenseUsed.forEach(code => { if (accountNames.has(code)) expenseCodes.add(code); });
    const gastos = [...expenseCodes].sort().map(cuenta => ({ cuenta, nombre: accountNames.get(cuenta) || "" }));
    // Cuentas de ingresos (grupo 7 y las usadas en facturas emitidas); la habitual, para proponerla en emitidas.
    const incomeCodes = new Set([...accountNames.keys()].filter(code => code.startsWith("7")));
    incomeUsage.forEach((count, code) => { if (accountNames.has(code)) incomeCodes.add(code); });
    const ingresos = [...incomeCodes].sort().map(cuenta => ({ cuenta, nombre: accountNames.get(cuenta) || "", facturas: incomeUsage.get(cuenta) || 0 }));
    // Clientes (cuentas 43…) con su NIF y la cuenta de ingresos que más usan en las facturas emitidas.
    const customerCodes = new Set([...accountNames.keys(), ...records.keys()].filter(code => /^43/.test(code)));
    const clientes = [...customerCodes].sort().map(cuenta => {
      const record = records.get(cuenta) || {}, counter = customerUsage.get(cuenta);
      const habitual = counter ? [...counter.entries()].sort((a, b) => b[1] - a[1])[0][0] : "";
      return { cuenta, nombre: record.nombre || accountNames.get(cuenta) || "", nif: record.nif || customerNif.get(cuenta) || "", ingreso: record.gasto && /^7/.test(record.gasto) && accountNames.has(record.gasto) ? record.gasto : habitual, facturas: counter ? [...counter.values()].reduce((a, b) => a + b, 0) : 0 };
    });
    const ingresoHabitual = [...incomeUsage.entries()].filter(([code]) => accountNames.has(code)).sort((a, b) => b[1] - a[1])[0]?.[0] || "";
    const retenciones = [...accountNames.keys()].filter(code => code.startsWith("4751")).sort().map(cuenta => ({ cuenta, nombre: accountNames.get(cuenta) || "" }));
    // Facturas recibidas con retención de IRPF: base de los borradores de los modelos 115 (alquileres) y 111.
    const money = (row, euro, plain) => { const value = row[euro] ?? row[plain]; return Math.round((Number(value) || 0) * 100) / 100; };
    const isoDay = value => value instanceof Date ? value.toISOString().slice(0, 10) : "";
    const retencionesIrpf = [];
    for (const row of rows("Facturas")) {
      if (isTrue(row.Emitida)) continue;
      const retencion = money(row, "IRPF Euro", "IRPF");
      if (!retencion) continue;
      const cuentaIrpf = text(row["Cuenta IRPF"]), clave = text(row.ClavePercepcion).toUpperCase(), cuentaNombre = accountNames.get(cuentaIrpf) || "";
      const tipo = clave === "X" || /ALQUILER|ARRENDAM/i.test(cuentaNombre) ? "alquiler" : clave === "G" || clave === "H" || /PROFESIONAL/i.test(cuentaNombre) ? "profesional" : "otro";
      const cuenta = text(row.Cuenta), record = records.get(cuenta) || {};
      retencionesIrpf.push({
        fecha: isoDay(row.Fecha), fechaFactura: isoDay(row["Fecha Factura"]) || isoDay(row.Fecha),
        numero: text(row["Número Factura"]), cuenta, nombre: text(row.Nombre) || record.nombre || accountNames.get(cuenta) || "", nif: nif(row.Cif) || record.nif || "",
        base: money(row, "Base IRPF Euro", "Base IRPF"), porcentaje: Number(row["% IRPF"]) || 0, retencion, cuentaIrpf, cuentaIrpfNombre: cuentaNombre, clave, tipo, cp: record.cp || ""
      });
    }
    retencionesIrpf.sort((a, b) => a.fecha.localeCompare(b.fecha) || a.nombre.localeCompare(b.nombre, "es"));
    const workerTable = rows("Trabajadores").map(row => ({ cuenta: text(row.Cuenta), nif: nif(row.Nif) }));
    const workerNif = cuenta => records.get(cuenta)?.nif || workerTable.find(worker => worker.cuenta === cuenta)?.nif || "";
    // Nóminas (modelo 111): asientos del diario con abono a la cuenta de retenciones del trabajo.
    // Percepciones = cargos a 640/641 del asiento; trabajadores = cuentas 465 abonadas en él.
    const retentionAccounts = [...accountNames.keys()].filter(code => code.startsWith("4751"));
    let workAccounts = retentionAccounts.filter(code => /TRABAJ|PERSONAL|NOMINA/i.test(accountNames.get(code) || ""));
    if (!workAccounts.length && accountNames.has("4751000000")) workAccounts = ["4751000000"];
    const workSet = new Set(workAccounts), entries = new Map();
    if (workSet.size) {
      for (const row of rows("Movimientos")) {
        const code = text(row.Cuenta);
        if (!workSet.has(code) && !/^64[01]/.test(code) && !code.startsWith("465")) continue;
        const key = `${isoDay(row.Fecha)}|${text(row.Asiento)}|${text(row.Contabilidad)}`, amount = money(row, "Importe Euro", "Importe"), debit = isTrue(row.Debe) || row.Debe === true;
        const entry = entries.get(key) || { fecha: isoDay(row.Fecha), asiento: text(row.Asiento), concepto: "", percepciones: 0, retencion: 0, trabajadores: new Map() };
        if (!entry.concepto) entry.concepto = text(row["Ampliación"]);
        if (workSet.has(code)) entry.retencion += debit ? -amount : amount;
        else if (/^64[01]/.test(code)) entry.percepciones += debit ? amount : -amount;
        else if (!debit && amount) { const worker = entry.trabajadores.get(code) || { nombre: accountNames.get(code) || code, liquido: 0 };worker.liquido += amount;entry.trabajadores.set(code, worker); }
        entries.set(key, entry);
      }
    }
    const nominas = [...entries.values()].filter(entry => entry.retencion > 0.004 && entry.asiento !== "0" && !/APERTURA|CIERRE|REGULARIZ/i.test(entry.concepto)).map(entry => ({ ...entry, percepciones: Math.round(entry.percepciones * 100) / 100, retencion: Math.round(entry.retencion * 100) / 100, trabajadores: [...entry.trabajadores].map(([cuenta, worker]) => ({ cuenta, nombre: worker.nombre, liquido: Math.round(worker.liquido * 100) / 100, nif: workerNif(cuenta), cp: records.get(cuenta)?.cp || "" })) })).sort((a, b) => a.fecha.localeCompare(b.fecha));
    const trabajadores = rows("Trabajadores").map(row => ({ codigo: text(row.Codigo), nombre: text(row.Nombre), cuenta: text(row.Cuenta), nif: nif(row.Nif), clave: text(row.ClavePercepcion) })).filter(worker => worker.nombre);
    // Modelo 123: asientos con abono a la cuenta 4751 de rendimientos del capital mobiliario (intereses,
    // dividendos). Base = cargos del asiento (gasto financiero o dividendo a pagar); si no hay, ret. / 19 %.
    const capitalAccounts = new Set(retentionAccounts.filter(code => /INTERES|CAPITAL|MOBILIARIO|DIVIDEND|RENDIM/i.test(accountNames.get(code) || "")));
    const capitalEntries = new Map();
    if (capitalAccounts.size) {
      for (const row of rows("Movimientos")) {
        const key = `${isoDay(row.Fecha)}|${text(row.Asiento)}|${text(row.Contabilidad)}`;
        const entry = capitalEntries.get(key) || { fecha: isoDay(row.Fecha), asiento: text(row.Asiento), concepto: "", base: 0, retencion: 0, cuentas: new Map() };
        const code = text(row.Cuenta), amount = money(row, "Importe Euro", "Importe"), debit = isTrue(row.Debe) || row.Debe === true;
        if (!entry.concepto) entry.concepto = text(row["Ampliación"]);
        if (capitalAccounts.has(code)) entry.retencion += debit ? -amount : amount;
        else if (debit) { entry.base += amount; entry.cuentas.set(code, accountNames.get(code) || code); }
        capitalEntries.set(key, entry);
      }
    }
    const capital = [...capitalEntries.values()].filter(entry => entry.retencion > 0.004 && entry.asiento !== "0" && !/APERTURA|CIERRE|REGULARIZ/i.test(entry.concepto)).map(entry => {
      const retencion = Math.round(entry.retencion * 100) / 100, base = Math.round((entry.base || retencion / 0.19) * 100) / 100;
      return { fecha: entry.fecha, asiento: entry.asiento, concepto: entry.concepto, base, retencion, porcentaje: base ? Math.round(retencion / base * 10000) / 100 : 0, cuentas: [...entry.cuentas].map(([cuenta, nombre]) => ({ cuenta, nombre })) };
    }).sort((a, b) => a.fecha.localeCompare(b.fecha));
    // Modelo 347: operaciones con cada cliente o proveedor por año y trimestre (fecha del asiento, IVA
    // incluido). No computan las facturas con retención de IRPF ni las de no residentes. Solo se
    // devuelven los terceros que superan 3.005,06 € en el año con la misma clave (A compras, B ventas).
    const fichas = new Map(rows("Fichas", ["Código", "Nif", "Razón Social", "Domicilio", "Código Postal", "Población", "Provincia", "País"]).map(row => [text(row["Código"]), row]));
    const groups = new Map();
    for (const row of rows("Facturas", ["Fecha", "Asiento", "Emitida", "Cuenta", "Varios", "Nombre", "Cif", "Número Factura", "Fecha Factura", "Total Factura Euro", "Total Euro", "IRPF Euro", "PaisIdentificacion", "TipoIdentificacion"])) {
      const fecha = isoDay(row.Fecha);if (!fecha) continue;
      const total = money(row, "Total Factura Euro", "Total Euro");if (!total) continue;
      const cuenta = text(row.Cuenta), ficha = fichas.get(cuenta) || {}, varios = isTrue(row.Varios) || row.Varios === true;
      const nifValue = nif(row.Cif) || (varios ? "" : nif(ficha.Nif));
      const pais = text(row.PaisIdentificacion).toUpperCase();
      let excluida = "";
      if (money(row, "IRPF Euro", "IRPF")) excluida = "retencion";
      else if (pais && pais !== "ES") excluida = "extranjero";
      const nombre = text(row.Nombre) || text(ficha["Razón Social"]) || accountNames.get(cuenta) || "";
      const clave = isTrue(row.Emitida) || row.Emitida === true ? "B" : "A";
      const id = nifValue || (varios ? `${cuenta}|${nombre.toUpperCase()}` : cuenta);
      const key = `${fecha.slice(0, 4)}|${clave}|${id}`;
      const group = groups.get(key) || { ejercicio: Number(fecha.slice(0, 4)), clave, id, cuenta, nombre, nif: nifValue, cp: text(ficha["Código Postal"]), poblacion: text(ficha["Población"]), domicilio: text(ficha.Domicilio), pais: pais && pais !== "ES" ? pais : "", trimestres: [0, 0, 0, 0], total: 0, excluido: 0, facturas: [] };
      const invoice = { fecha, numero: text(row["Número Factura"]), fechaFactura: isoDay(row["Fecha Factura"]) || fecha, total, excluida };
      group.facturas.push(invoice);
      if (excluida) group.excluido = Math.round((group.excluido + total) * 100) / 100;
      else { const q = Math.ceil(Number(fecha.slice(5, 7)) / 3) - 1;group.trimestres[q] = Math.round((group.trimestres[q] + total) * 100) / 100;group.total = Math.round((group.total + total) * 100) / 100; }
      groups.set(key, group);
    }
    const terceros347 = [...groups.values()].filter(group => group.total > 3005.06).map(group => ({ ...group, facturas: group.facturas.sort((a, b) => a.fecha.localeCompare(b.fecha)) })).sort((a, b) => a.ejercicio - b.ejercicio || a.clave.localeCompare(b.clave) || a.nombre.localeCompare(b.nombre, "es"));
    const inicio = general["Fecha Inicio"] instanceof Date ? general["Fecha Inicio"] : null;
    // Modelo 130: saldo de cada mes de las cuentas de gastos (grupo 6) e ingresos (grupo 7) y cargos a la 473,
    // sin los asientos de apertura, regularización (contra la 129) ni cierre.
    const pygEntries = new Map();
    for (const row of rows("Movimientos")) {
      const code = text(row.Cuenta);
      if (!/^[67]/.test(code) && !code.startsWith("129") && !code.startsWith("473")) continue;
      const fecha = isoDay(row.Fecha);if (!fecha) continue;
      const key = `${fecha}|${text(row.Asiento)}|${text(row.Contabilidad)}`;
      const entry = pygEntries.get(key) || { fecha, skip: text(row.Asiento) === "0", lines: [] };
      if (code.startsWith("129") || /APERTURA|CIERRE|REGULARIZ/i.test(text(row["Ampliación"]))) entry.skip = true;
      entry.lines.push({ code, amount: money(row, "Importe Euro", "Importe"), debit: isTrue(row.Debe) || row.Debe === true, concepto: text(row["Ampliación"]) });
      pygEntries.set(key, entry);
    }
    const years = new Map();pygEntries.forEach(entry => { const y = entry.fecha.slice(0, 4);years.set(y, (years.get(y) || 0) + 1); });
    const pygYear = String(inicio ? inicio.getUTCFullYear() : [...years].sort((a, b) => b[1] - a[1])[0]?.[0] || "");
    const pygAccounts = new Map(), pagosACuenta = [];
    for (const entry of pygEntries.values()) {
      if (entry.skip || entry.fecha.slice(0, 4) !== pygYear) continue;
      const month = Number(entry.fecha.slice(5, 7)) - 1;
      for (const line of entry.lines) {
        if (line.code.startsWith("473")) { if (line.amount) pagosACuenta.push({ fecha: entry.fecha, cuenta: line.code, concepto: line.concepto, importe: Math.round((line.debit ? line.amount : -line.amount) * 100) / 100 });continue; }
        const income = line.code.startsWith("7"), account = pygAccounts.get(line.code) || { cuenta: line.code, nombre: accountNames.get(line.code) || "", tipo: income ? "ingreso" : "gasto", meses: Array(12).fill(0) };
        account.meses[month] += (line.debit ? 1 : -1) * (income ? -1 : 1) * line.amount;
        pygAccounts.set(line.code, account);
      }
    }
    const resultados = [...pygAccounts.values()].map(account => ({ ...account, meses: account.meses.map(value => Math.round(value * 100) / 100) })).filter(account => account.meses.some(Boolean)).sort((a, b) => a.cuenta.localeCompare(b.cuenta));
    // Retenciones que le han practicado al cliente en sus facturas emitidas (casilla 06 del 130).
    const retencionesSoportadas = [];
    for (const row of rows("Facturas")) {
      if (!(isTrue(row.Emitida) || row.Emitida === true)) continue;
      const retencion = money(row, "IRPF Euro", "IRPF");if (!retencion) continue;
      const cuenta = text(row.Cuenta), record = records.get(cuenta) || {};
      retencionesSoportadas.push({ fecha: isoDay(row.Fecha), fechaFactura: isoDay(row["Fecha Factura"]) || isoDay(row.Fecha), numero: text(row["Número Factura"]), cuenta, nombre: text(row.Nombre) || record.nombre || accountNames.get(cuenta) || "", nif: nif(row.Cif) || record.nif || "", base: money(row, "Base IRPF Euro", "Base IRPF"), porcentaje: Number(row["% IRPF"]) || 0, retencion });
    }
    retencionesSoportadas.sort((a, b) => a.fecha.localeCompare(b.fecha));
    // Modelo 303 (IVA devengado): líneas de IVA de las facturas emitidas, compactas:
    // [fecha del asiento, nº factura, cliente, base, % IVA, cuota, % recargo, recargo].
    const issuedHead = new Map();
    const receivedHead = new Map();
    for (const row of rows("Facturas", ["Fecha", "Asiento", "Contabilidad", "Emitida", "Número Factura", "Nombre", "Cuenta", "Cif", "PaisIdentificacion", "Autofactura", "Neto", "Neto Euro", "Total", "Total Euro"])) {
      const key = `${isoDay(row.Fecha)}|${text(row.Asiento)}|${text(row.Contabilidad)}`, cuenta = text(row.Cuenta);
      const head = { numero: text(row["Número Factura"]), nombre: text(row.Nombre) || records.get(cuenta)?.nombre || accountNames.get(cuenta) || "", nif: nif(row.Cif) || records.get(cuenta)?.nif || "", pais: text(row.PaisIdentificacion).toUpperCase(), autofactura: isTrue(row.Autofactura) || row.Autofactura === true, neto: money(row, "Neto Euro", "Neto") || money(row, "Total Euro", "Total"), fecha: isoDay(row.Fecha), cuenta };
      if (isTrue(row.Emitida) || row.Emitida === true) issuedHead.set(key, head); else receivedHead.set(key, head);
    }
    const ivaEmitidas = [];
    for (const row of rows("Bases Factura", ["Fecha", "Asiento", "Contabilidad", "Emitida", "Base", "Base Euro", "% IVA", "Importe IVA", "Importe IVA Euro", "% Recargo", "Importe Recargo", "Importe Recargo Euro"])) {
      if (!(isTrue(row.Emitida) || row.Emitida === true)) continue;
      const fecha = isoDay(row.Fecha);if (!fecha) continue;
      const head = issuedHead.get(`${fecha}|${text(row.Asiento)}|${text(row.Contabilidad)}`) || { numero: "", nombre: "" };
      const base = money(row, "Base Euro", "Base"), cuota = money(row, "Importe IVA Euro", "Importe IVA"), recargo = money(row, "Importe Recargo Euro", "Importe Recargo");
      if (!base && !cuota && !recargo) continue;
      ivaEmitidas.push([fecha, head.numero, head.nombre, base, Number(row["% IVA"]) || 0, cuota, Number(row["% Recargo"]) || 0, recargo, head.autofactura ? 1 : 0]);
    }
    ivaEmitidas.sort((a, b) => a[0].localeCompare(b[0]));
    // IVA deducible: líneas de las facturas recibidas
    // [fecha, nº factura, proveedor, NIF, base, % IVA, cuota, bien de inversión (0/1), IVA no deducible, país].
    const ivaRecibidas = [];
    for (const row of rows("Bases Factura", ["Fecha", "Asiento", "Contabilidad", "Emitida", "Cuenta", "Base", "Base Euro", "% IVA", "Importe IVA", "Importe IVA Euro", "Inversion", "IvaNoDeducible", "ImporteIvaNoDeducible"])) {
      if (isTrue(row.Emitida) || row.Emitida === true) continue;
      const fecha = isoDay(row.Fecha);if (!fecha) continue;
      const head = receivedHead.get(`${fecha}|${text(row.Asiento)}|${text(row.Contabilidad)}`) || { numero: "", nombre: "", nif: "", pais: "" };
      const base = money(row, "Base Euro", "Base"), cuota = money(row, "Importe IVA Euro", "Importe IVA");
      if (!base && !cuota) continue;
      const inversion = isTrue(row.Inversion) || row.Inversion === true || text(row.Cuenta).startsWith("2");
      const noDeducible = isTrue(row.IvaNoDeducible) || row.IvaNoDeducible === true ? (Math.round((Number(row.ImporteIvaNoDeducible) || 0) * 100) / 100 || cuota) : 0;
      ivaRecibidas.push([fecha, head.numero, head.nombre, head.nif, base, Number(row["% IVA"]) || 0, cuota, inversion ? 1 : 0, noDeducible, head.pais]);
    }
    // Facturas recibidas sin IVA (al 0 %): las registradas sin bases de IVA y los asientos de proveedor (40x/41x) sin
    // cuenta de IVA ni registro de factura. Último campo: 1 = registro sin bases, 2 = solo asiento. No cambian el 303:
    // salen en el panel para revisarlas (pueden ser intracomunitarias o importaciones).
    const withBases = new Set();
    for (const row of rows("Bases Factura", ["Fecha", "Asiento", "Contabilidad", "Emitida", "Base", "Base Euro", "Importe IVA", "Importe IVA Euro"])) {
      if (isTrue(row.Emitida) || row.Emitida === true) continue;
      if (money(row, "Base Euro", "Base") || money(row, "Importe IVA Euro", "Importe IVA")) withBases.add(`${isoDay(row.Fecha)}|${text(row.Asiento)}|${text(row.Contabilidad)}`);
    }
    for (const [key, head] of receivedHead) {
      if (withBases.has(key) || !head.fecha || !head.neto) continue;
      ivaRecibidas.push([head.fecha, head.numero, head.nombre, head.nif, head.neto, 0, 0, 0, 0, head.pais, 1]);
    }
    const journal = new Map();
    for (const row of rows("Movimientos", ["Fecha", "Asiento", "Contabilidad", "Debe", "Cuenta", "Importe", "Importe Euro", "Ampliación", "Justificante"])) {
      const code = text(row.Cuenta);if (!/^(4[01]|47[27]|[26])/.test(code)) continue;
      const fecha = isoDay(row.Fecha);if (!fecha || text(row.Asiento) === "0") continue;
      const key = `${fecha}|${text(row.Asiento)}|${text(row.Contabilidad)}`;
      const entry = journal.get(key) || { fecha, lines: [] };
      entry.lines.push({ code, amount: money(row, "Importe Euro", "Importe"), debit: isTrue(row.Debe) || row.Debe === true, concepto: text(row["Ampliación"]), doc: text(row.Justificante) });
      journal.set(key, entry);
    }
    for (const [key, entry] of journal) {
      if (receivedHead.has(key) || issuedHead.has(key) || entry.lines.some(line => /^47[27]/.test(line.code))) continue;
      const supplier = entry.lines.find(line => /^4[01]/.test(line.code) && !line.debit), costs = entry.lines.filter(line => /^[26]/.test(line.code));
      if (!supplier || !costs.length || /AJUSTE|APERTURA|CIERRE|REGULARIZ/i.test(supplier.concepto)) continue;
      const base = Math.round(costs.reduce((sum, line) => sum + (line.debit ? line.amount : -line.amount), 0) * 100) / 100;if (!base) continue;
      const record = records.get(supplier.code) || {};
      ivaRecibidas.push([entry.fecha, supplier.doc || supplier.concepto, record.nombre || accountNames.get(supplier.code) || supplier.code, record.nif || "", base, 0, 0, costs.every(line => line.code.startsWith("2")) ? 1 : 0, 0, "", 2]);
    }
    ivaRecibidas.sort((a, b) => a[0].localeCompare(b[0]));
    // Cierre anual: cuentas de patrimonio (capital, reservas, resultados, dividendos) con su saldo de apertura a 01/01,
    // lo movido en el ejercicio (sin apertura, regularización ni cierre) y los asientos que tocan la 129 (aplicación del
    // resultado del ejercicio anterior). Importes con signo: positivo = saldo deudor, negativo = saldo acreedor.
    // También bancos (57) y proveedores, acreedores y clientes (40 a 43) para la conciliación y los saldos pendientes
    // y subvenciones (13), préstamos (17), inmovilizado (20, 21) y amortización acumulada (28) para los asientos de cierre
    const EQUITY = /^(10|11|12|13|17|20|21|28|526|557|57|40|41|42|43)/;
    // Asientos de diciembre con estas cuentas: periodificación de préstamos (17 → 52), amortización (68 / 28) e
    // imputación de subvenciones (130-132 → 746)
    const CLOSING = /^(17|52|68|28|13[0-2]|746|479)/;
    const equityEntries = new Map();
    for (const row of rows("Movimientos", ["Fecha", "Asiento", "Contabilidad", "Debe", "Cuenta", "Importe", "Importe Euro", "Ampliación"])) {
      const code = text(row.Cuenta), fecha = isoDay(row.Fecha);if (!fecha) continue;
      // Solo el ejercicio de la base: puede llevar movimientos de otros años, que no cuentan para los saldos
      if (pygYear && fecha.slice(0, 4) !== pygYear) continue;
      const key = `${fecha}|${text(row.Asiento)}|${text(row.Contabilidad)}`;
      let entry = equityEntries.get(key);
      if (!entry) { entry = { fecha, asiento: text(row.Asiento), concepto: "", pyg: false, lines: [] };equityEntries.set(key, entry); }
      const concepto = text(row["Ampliación"]);if (concepto && !entry.concepto) entry.concepto = concepto;
      if (/APERTURA/i.test(concepto)) entry.apertura = true;
      if (/CIERRE/i.test(concepto)) entry.cierre = true;
      if (/REGULARIZ/i.test(concepto)) entry.regularizacion = true;
      if (/^[67]/.test(code)) entry.pyg = true;
      if (code.length !== digits) continue;
      const signed = () => { const amount = money(row, "Importe Euro", "Importe"), debit = isTrue(row.Debe) || row.Debe === true;return Math.round((debit ? amount : -amount) * 100) / 100; };
      if (EQUITY.test(code)) entry.lines.push({ cuenta: code, importe: signed() });
      if (CLOSING.test(code) && fecha.slice(5, 7) === "12") (entry.closing ||= []).push({ cuenta: code, importe: signed() });
    }
    const diciembre = [];
    for (const entry of equityEntries.values()) {
      if (!entry.closing?.length || entry.asiento === "0" || entry.apertura || entry.cierre || entry.regularizacion || (entry.pyg && entry.lines.some(line => line.cuenta.startsWith("129")))) continue;
      diciembre.push({ fecha: entry.fecha, asiento: entry.asiento, concepto: entry.concepto, lineas: entry.closing });
    }
    const equity = new Map(), aplicacion = [];
    for (const entry of equityEntries.values()) {
      if (!entry.lines.length) continue;
      const tipo = entry.asiento === "0" || entry.apertura ? "apertura" : entry.cierre ? "cierre" : entry.regularizacion || (entry.pyg && entry.lines.some(line => line.cuenta.startsWith("129"))) ? "regularizacion" : "movimientos";
      for (const line of entry.lines) {
        const account = equity.get(line.cuenta) || { cuenta: line.cuenta, nombre: accountNames.get(line.cuenta) || "", apertura: 0, movimientos: 0, regularizacion: 0, cierre: 0 };
        account[tipo] = Math.round((account[tipo] + line.importe) * 100) / 100;equity.set(line.cuenta, account);
      }
      if (tipo === "movimientos" && entry.lines.some(line => line.cuenta.startsWith("129"))) aplicacion.push({ fecha: entry.fecha, asiento: entry.asiento, concepto: entry.concepto, lineas: entry.lines.map(line => ({ ...line, nombre: accountNames.get(line.cuenta) || "" })) });
    }
    const patrimonio = { cuentas: [...equity.values()].sort((a, b) => a.cuenta.localeCompare(b.cuenta)), aplicacion: aplicacion.sort((a, b) => a.fecha.localeCompare(b.fecha)), diciembre: diciembre.sort((a, b) => a.fecha.localeCompare(b.fecha)) };
    // Magnitudes para el tipo de cuentas anuales (arts. 257, 258 y 263 LSC; PGC PYMES): de cada año que haya en la base,
    // total activo al cierre (sin el asiento de cierre), importe neto de la cifra de negocios (grupo 70, sin regularización)
    // y número medio de trabajadores (subcuentas 465 abonadas en asientos de nómina, por mes). Del balance de apertura
    // sale además el activo al cierre del año anterior.
    const movimientos = rows("Movimientos", ["Fecha", "Asiento", "Contabilidad", "Debe", "Cuenta", "Importe", "Importe Euro", "Ampliación"]);
    const kinds = new Map();
    for (const row of movimientos) {
      const fecha = isoDay(row.Fecha);if (!fecha) continue;
      const key = `${fecha}|${text(row.Asiento)}|${text(row.Contabilidad)}`, code = text(row.Cuenta), concepto = text(row["Ampliación"]);
      const k = kinds.get(key) || { apertura: text(row.Asiento) === "0", cierre: false, reg: false, p129: false, pyg: false, nomina: false };
      if (/APERTURA/i.test(concepto)) k.apertura = true;if (/CIERRE/i.test(concepto)) k.cierre = true;if (/REGULARIZ/i.test(concepto)) k.reg = true;
      if (code.startsWith("129")) k.p129 = true;if (/^[67]/.test(code)) k.pyg = true;if (code.startsWith("640")) k.nomina = true;
      kinds.set(key, k);
    }
    const perYear = new Map();
    for (const row of movimientos) {
      const fecha = isoDay(row.Fecha), code = text(row.Cuenta);if (!fecha || code.length !== digits) continue;
      const k = kinds.get(`${fecha}|${text(row.Asiento)}|${text(row.Contabilidad)}`);if (!k || k.cierre) continue;
      const y = fecha.slice(0, 4), Y = perYear.get(y) || { saldos: new Map(), apertura: new Map(), cifra: 0, meses: new Map(), ultimoMes: 0 };perYear.set(y, Y);
      const amount = money(row, "Importe Euro", "Importe"), signed = isTrue(row.Debe) || row.Debe === true ? amount : -amount, month = Number(fecha.slice(5, 7));
      Y.ultimoMes = Math.max(Y.ultimoMes, month);
      if (/^[2-5]/.test(code)) { Y.saldos.set(code, (Y.saldos.get(code) || 0) + signed); if (k.apertura) Y.apertura.set(code, (Y.apertura.get(code) || 0) + signed); }
      if (code.startsWith("70") && !k.apertura && !k.reg && !(k.p129 && k.pyg)) Y.cifra -= signed;
      if (k.nomina && code.startsWith("465") && signed < 0) { const set = Y.meses.get(month) || new Set();set.add(code);Y.meses.set(month, set); }
    }
    const activoDe = saldos => Math.round([...saldos].reduce((s, [code, v]) => s + (/^[23]/.test(code) ? v : Math.max(0, v)), 0) * 100) / 100;
    const magnitudes = {};
    for (const [y, Y] of perYear) {
      const months = y < pygYear ? 12 : Math.max(1, Y.ultimoMes), workers = [...Y.meses.values()].reduce((s, set) => s + set.size, 0);
      magnitudes[y] = { activo: activoDe(Y.saldos), cifra: Math.round(Y.cifra * 100) / 100, trabajadores: Y.meses.size ? Math.round(workers / months * 100) / 100 : null, completo: y < pygYear || Y.ultimoMes === 12 };
    }
    for (const [y, Y] of perYear) { const prev = String(Number(y) - 1); if (Y.apertura.size && !magnitudes[prev]) magnitudes[prev] = { activo: activoDe(Y.apertura), cifra: null, trabajadores: null, completo: true, desdeApertura: true }; }
    // Cuentas anuales (Balance y PyG): saldos del ejercicio agrupados por los 4 primeros dígitos, sin el asiento de
    // cierre ni el de regularización (el resultado se suma a la 129 al montar el balance). «apertura» = asiento de
    // apertura, que es el balance al cierre del ejercicio anterior. Positivo = deudor.
    const saldos = {}, apertura = {}, porTrimestre = { 1: {}, 2: {}, 3: {}, 4: {} };let ultimoMes = 0;
    for (const row of movimientos) {
      const fecha = isoDay(row.Fecha), code = text(row.Cuenta);if (!fecha || code.length !== digits || (pygYear && fecha.slice(0, 4) !== pygYear)) continue;
      const k = kinds.get(`${fecha}|${text(row.Asiento)}|${text(row.Contabilidad)}`);if (!k || k.cierre || k.reg || (k.p129 && k.pyg)) continue;
      const amount = money(row, "Importe Euro", "Importe"), signed = isTrue(row.Debe) || row.Debe === true ? amount : -amount, key = code.slice(0, 4);
      saldos[key] = (saldos[key] || 0) + signed;
      if (k.apertura) apertura[key] = (apertura[key] || 0) + signed;
      const month = Number(fecha.slice(5, 7)), q = Math.ceil(month / 3);
      porTrimestre[q][key] = (porTrimestre[q][key] || 0) + signed;
      if (!k.apertura) ultimoMes = Math.max(ultimoMes, month);
    }
    // Saldos acumulados al final de cada trimestre (31/03, 30/06, 30/09 y 31/12), para el análisis trimestral
    const trimestres = {}, acumulado = {};
    for (const q of [1, 2, 3, 4]) {
      if (q > Math.ceil(Math.max(ultimoMes, 1) / 3)) break;
      for (const [key, value] of Object.entries(porTrimestre[q])) acumulado[key] = (acumulado[key] || 0) + value;
      trimestres[q] = { ...acumulado };
    }
    const round = map => Object.fromEntries(Object.entries(map).map(([key, value]) => [key, Math.round(value * 100) / 100]).filter(([, value]) => value));
    const cuentasAnuales = { ejercicio: pygYear, saldos: round(saldos), apertura: round(apertura), ultimoMes, trimestres: Object.fromEntries(Object.entries(trimestres).map(([q, map]) => [q, round(map)])) };
    return { empresa: text(general.Nombre), ejercicio: inicio ? inicio.getUTCFullYear() : "", digitos: digits, proveedores, clientes, gastos, ingresos, ingresoHabitual, retenciones, retencionesIrpf, nominas, trabajadores, terceros347, capital, resultados, resultadosEjercicio: pygYear, retencionesSoportadas, pagosACuenta, ivaEmitidas, ivaRecibidas, patrimonio, magnitudes, cuentasAnuales };
  }

  // Versión del resumen: al leer más datos de la base se sube y los resúmenes antiguos se
  // recalculan solos a partir del .MDB guardado, sin tener que volver a subirlo.
  const VERSION = 17;
  const mdbFor = client => fileFor(client).replace(/\.json$/, ".mdb");
  // ¿La empresa de la base es la del cliente elegido? (evita guardar la base de otro cliente)
  const words = value => String(value || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().replace(/[^A-Z0-9]+/g, " ")
    .replace(/\b(SOCIEDAD LIMITADA|SOCIEDAD ANONIMA|S L P|S L|S A|SLP|SLL|SL|SA|CB|SC|20\d\d)\b/g, " ").split(" ").filter(word => word.length > 1);
  function sameCompany(client, empresa) {
    const target = words(client), found = new Set(words(empresa));
    if (!target.length || !found.size) return true;
    return target.filter(word => found.has(word)).length / target.length >= 0.5;
  }
  async function save(client, buffer, user, force = false, archivo = "") {
    const summary = await summarize(buffer);
    if (!force && !sameCompany(client, summary.empresa)) throw Object.assign(new Error(`Esta base de datos es de «${summary.empresa}», no de «${client}».`), { status: 409, empresa: summary.empresa });
    let previous = null;try { previous = JSON.parse(fs.readFileSync(fileFor(client), "utf8")); } catch {}
    const record = { client, ...summary, archivo: text(archivo).slice(0, 120) || previous?.archivo || "", fichasNuevas: previous?.fichasNuevas || [], version: VERSION, actualizado: new Date().toISOString(), actualizadoPor: user?.name || "" };
    fs.mkdirSync(directory, { recursive: true });
    fs.writeFileSync(mdbFor(client), buffer);
    fs.writeFileSync(fileFor(client), JSON.stringify(record));
    try { rememberMagnitudes(client, summary.magnitudes); } catch {}
    try { rememberQuarters(client, summary.cuentasAnuales, record.actualizado); } catch {}
    return withNewAccounts(record);
  }
  async function load(client) {
    let record = null;
    try { record = JSON.parse(fs.readFileSync(fileFor(client), "utf8")); } catch { return null; }
    // Resumen antiguo sin su .MDB: si la base de esta empresa se subió por error con otro cliente
    // seleccionado, se aprovecha ese .MDB para no tener que volver a subirlo.
    if (record.version !== VERSION && !fs.existsSync(mdbFor(client))) {
      try {
        for (const name of fs.readdirSync(directory).filter(file => file.endsWith(".json"))) {
          const other = JSON.parse(fs.readFileSync(path.join(directory, name), "utf8")), mdb = path.join(directory, name.replace(/\.json$/, ".mdb"));
          if (other.client !== client && other.empresa && sameCompany(client, other.empresa) && !sameCompany(other.client, other.empresa) && fs.existsSync(mdb)) {
            fs.copyFileSync(mdb, mdbFor(client));
            record = { ...record, actualizado: other.actualizado, actualizadoPor: other.actualizadoPor };
            break;
          }
        }
      } catch (error) { console.error("Buscar base de AMCOMTA:", error.message); }
    }
    if (record.version !== VERSION && fs.existsSync(mdbFor(client))) {
      try {
        const summary = await summarize(fs.readFileSync(mdbFor(client)));
        record = { ...record, ...summary, version: VERSION };
        fs.writeFileSync(fileFor(client), JSON.stringify(record));
      } catch (error) { console.error("Recalcular base de AMCOMTA:", error.message); }
    }
    return withNewAccounts(record);
  }
  // Fichas creadas desde la app y aún no leídas de la base: se suman a los proveedores hasta que
  // AMCOMTA las tenga (al subir de nuevo el .MDB, la ficha de la base manda y la provisional desaparece).
  // Fichas creadas desde la app que aún no están en la base leída: se suman a proveedores (40/41) o a clientes (43).
  function withNewAccounts(record) {
    if (!record) return record;
    const known = new Set([...(record.proveedores || []), ...(record.clientes || [])].filter(item => !item.nueva).map(item => item.cuenta));
    const pending = (record.fichasNuevas || []).filter(item => !known.has(item.cuenta));
    const add = (list, isCustomer) => [...(list || []).filter(item => !item.nueva), ...pending.filter(item => /^43/.test(item.cuenta) === isCustomer).map(item => ({ ...item, nueva: true, facturas: 0, ...(isCustomer ? { ingreso: item.gasto } : {}) }))].sort((a, b) => a.cuenta.localeCompare(b.cuenta));
    return { ...record, fichasNuevas: pending, proveedores: add(record.proveedores, false), clientes: add(record.clientes, true) };
  }
  function addAccounts(client, fichas) {
    let record = null;try { record = JSON.parse(fs.readFileSync(fileFor(client), "utf8")); } catch { return null; }
    const list = new Map((record.fichasNuevas || []).map(item => [item.cuenta, item]));
    for (const item of fichas) {
      const cuenta = text(item.cuenta).replace(/\D/g, "");if (!/^4\d{5,11}$/.test(cuenta)) continue;
      // Queda «pendiente» hasta que el conector AMCOMTA del NAS la da de alta en la base del cliente.
      const previous = list.get(cuenta);
      list.set(cuenta, { cuenta, nombre: text(item.nombre).slice(0, 100), nif: nif(item.nif).slice(0, 20), gasto: text(item.gasto).replace(/\D/g, ""), tipoEntidad: text(item.tipoEntidad).slice(0, 20), modalidad: Number(item.modalidad) || 0, pais: text(item.pais).toUpperCase().slice(0, 2), creada: previous?.creada || new Date().toISOString(), estado: previous?.estado === "creada" ? "creada" : "pendiente", mensaje: previous?.estado === "creada" ? previous.mensaje : "", base: previous?.base || "" });
    }
    record.fichasNuevas = [...list.values()];
    fs.writeFileSync(fileFor(client), JSON.stringify(record));
    return withNewAccounts(record);
  }
  function remove(client) {
    for (const file of [fileFor(client), mdbFor(client)]) { try { fs.unlinkSync(file); } catch {} }
  }
  /* ---------- Conector AMCOMTA (NAS): fichas pendientes de crear en las bases y su resultado ---------- */
  const EU = new Set("AT BE BG CY CZ DE DK EE EL GR FI FR HR HU IE IT LT LU LV MT NL PL PT RO SE SI SK XI".split(" "));
  // Valores en las columnas de la tabla Fichas de AMCOMTA. TipoIdentificacion: 0 NIF español, 2 NIF-IVA (UE), 6 otro.
  // TipoEntidad: 1 en las fichas españolas de las bases revisadas, 2 en extranjeras y 0 sin determinar (pendiente de
  // confirmar con la prueba en AMCOMTA).
  function fichaCampos(item) {
    const pais = item.pais || "ES", foreign = pais !== "ES";
    return { Nif: item.nif || "", "Razón Social": item.nombre || "", Contrapartida: item.gasto || "", ModalidadFiscal: Number(item.modalidad) || 0, TipoEntidad: item.tipoEntidad === "sin" ? 0 : foreign ? 2 : 1, PaisIdentificacion: foreign ? pais : "", TipoIdentificacion: foreign ? (EU.has(pais) ? 2 : 6) : 0 };
  }
  const fichaId = (client, cuenta) => `${crypto.createHash("sha1").update(String(client).toLocaleLowerCase("es")).digest("hex").slice(0, 16)}:${cuenta}`;
  function records() {
    let files = [];try { files = fs.readdirSync(directory).filter(name => name.endsWith(".json")); } catch {}
    return files.map(name => { try { return JSON.parse(fs.readFileSync(path.join(directory, name), "utf8")); } catch { return null; } }).filter(Boolean);
  }
  function pendingFichas() {
    const out = [];
    for (const record of records()) {
      const known = new Set([...(record.proveedores || []), ...(record.clientes || [])].map(item => item.cuenta));
      for (const item of record.fichasNuevas || []) {
        if (known.has(item.cuenta) || !["pendiente", "esperando", undefined].includes(item.estado)) continue;
        out.push({ id: fichaId(record.client, item.cuenta), cliente: record.client, empresa: record.empresa || "", ejercicio: String(record.ejercicio || ""), archivo: record.archivo || "", cuenta: item.cuenta, nombreCuenta: item.nombre || "", campos: fichaCampos(item) });
      }
    }
    return out;
  }
  function fichaResult({ id, estado, mensaje, base }) {
    const [hash, cuenta] = String(id || "").split(":");if (!hash || !cuenta) return false;
    for (const record of records()) {
      if (fichaId(record.client, cuenta) !== `${hash}:${cuenta}`) continue;
      const item = (record.fichasNuevas || []).find(f => f.cuenta === cuenta);if (!item) return false;
      Object.assign(item, { estado: ["creada", "esperando", "error"].includes(estado) ? estado : "error", mensaje: text(mensaje).slice(0, 300), base: text(base).slice(0, 120), revisada: new Date().toISOString() });
      fs.writeFileSync(fileFor(record.client), JSON.stringify(record));return true;
    }
    return false;
  }
  // Reintentar una ficha con error (desde la app).
  function retryFicha(client, cuenta) {
    let record = null;try { record = JSON.parse(fs.readFileSync(fileFor(client), "utf8")); } catch { return null; }
    const item = (record.fichasNuevas || []).find(f => f.cuenta === cuenta);if (item) { item.estado = "pendiente";item.mensaje = ""; }
    fs.writeFileSync(fileFor(client), JSON.stringify(record));return withNewAccounts(record);
  }
  // ---------- Magnitudes de cada ejercicio (para el tipo de cuentas anuales): lo leído de cada base que se sube se guarda
  // por año en contabilidad/magnitudes.json, para tener n-2, n-1 y n aunque cada base sea de un solo ejercicio. Los valores
  // escritos a mano (años sin base o datos que la base no tiene, como la plantilla media) se guardan aparte y mandan.
  // Fuera de la carpeta «contabilidad», donde cada .json es la base de un cliente
  const magnitudesFile = () => path.join(dataDirectory, "contabilidad-magnitudes.json");
  const magKey = client => String(client).toLocaleLowerCase("es");
  const loadMagnitudes = () => { try { return JSON.parse(fs.readFileSync(magnitudesFile(), "utf8")) || {}; } catch { return {}; } };
  const saveMagnitudes = data => { fs.mkdirSync(dataDirectory, { recursive: true }); const tmp = magnitudesFile() + ".tmp"; fs.writeFileSync(tmp, JSON.stringify(data)); fs.renameSync(tmp, magnitudesFile()); };
  // Histórico trimestral por años: cada vez que se lee una base se guardan sus cortes trimestrales, así se conservan
  // los ejercicios anteriores aunque la base nueva solo traiga el año en curso.
  const quartersFile = () => path.join(dataDirectory, "contabilidad-trimestral.json");
  function loadQuarters() { try { return JSON.parse(fs.readFileSync(quartersFile(), "utf8")) || {}; } catch { return {}; } }
  function rememberQuarters(client, cuentas, actualizado) {
    if (!cuentas?.trimestres || !cuentas.ejercicio) return;
    const all = loadQuarters(), key = magKey(client), entry = all[key] || {};
    const value = { trimestres: cuentas.trimestres, ultimoMes: cuentas.ultimoMes || 0, actualizado: actualizado || "" };
    // Un año ya cerrado no se pisa con datos más cortos (p. ej. una base antigua con menos meses)
    const old = entry[cuentas.ejercicio];
    if (old && (old.ultimoMes || 0) > value.ultimoMes) return;
    if (JSON.stringify(old?.trimestres) === JSON.stringify(value.trimestres)) return;
    entry[cuentas.ejercicio] = value;all[key] = entry;
    fs.mkdirSync(path.dirname(quartersFile()), { recursive: true });fs.writeFileSync(quartersFile(), JSON.stringify(all));
  }
  async function quartersOf(client) {
    const record = await load(client).catch(() => null);
    if (record?.cuentasAnuales) try { rememberQuarters(client, record.cuentasAnuales, record.actualizado); } catch {}
    return { connected: Boolean(record), record, years: loadQuarters()[magKey(client)] || {} };
  }
  function rememberMagnitudes(client, magnitudes) {
    if (!magnitudes || !Object.keys(magnitudes).length) return;
    const all = loadMagnitudes(), entry = all[magKey(client)] || { auto: {}, manual: {} };let changed = false;
    for (const [year, values] of Object.entries(magnitudes)) {
      const old = entry.auto[year];
      // Un año completo leído de su propia base no se sustituye por el activo sacado de la apertura del año siguiente
      if (values.desdeApertura && old && !old.desdeApertura) continue;
      if (JSON.stringify(old) !== JSON.stringify(values)) { entry.auto[year] = values;changed = true; }
    }
    if (changed) { all[magKey(client)] = entry;saveMagnitudes(all); }
  }
  async function magnitudesOf(client) {
    const record = await load(client).catch(() => null);
    if (record?.magnitudes) rememberMagnitudes(client, record.magnitudes);
    if (record?.cuentasAnuales) try { rememberQuarters(client, record.cuentasAnuales, record.actualizado); } catch {}
    const entry = loadMagnitudes()[magKey(client)] || { auto: {}, manual: {} };
    return { connected: Boolean(record), ejercicio: Number(record?.ejercicio) || null, auto: entry.auto || {}, manual: entry.manual || {} };
  }
  function setManualMagnitude(client, year, field, value) {
    const all = loadMagnitudes(), entry = all[magKey(client)] || { auto: {}, manual: {} };
    entry.manual ||= {};const row = entry.manual[year] || {};
    if (value === null || value === "" || !Number.isFinite(Number(value))) delete row[field]; else row[field] = Math.round(Number(value) * 100) / 100;
    if (Object.keys(row).length) entry.manual[year] = row; else delete entry.manual[year];
    all[magKey(client)] = entry;saveMagnitudes(all);
    return entry.manual;
  }
  // Mayor de una cuenta leído directamente de la base guardada (para comprobar los saldos de la revisión del cierre).
  // Devuelve todos los movimientos de la cuenta, marcando los que no son del ejercicio de la base.
  async function mayor(client, cuenta) {
    const file = mdbFor(client);if (!fs.existsSync(file)) return null;
    const { default: MDBReader } = await import("mdb-reader");
    const db = new MDBReader(fs.readFileSync(file)), names = new Set(db.getTableNames());
    const general = names.has("General") ? db.getTable("General").getData()[0] || {} : {};
    const inicio = general["Fecha Inicio"] instanceof Date ? general["Fecha Inicio"] : null, ejercicio = inicio ? String(inicio.getUTCFullYear()) : "";
    const iso = value => value instanceof Date ? value.toISOString().slice(0, 10) : "";
    const nombre = names.has("Cuentas") ? text(db.getTable("Cuentas").getData({ columns: ["Código", "Nombre"] }).find(row => text(row["Código"]) === cuenta)?.Nombre) : "";
    const movimientos = (names.has("Movimientos") ? db.getTable("Movimientos").getData({ columns: ["Fecha", "Asiento", "Contabilidad", "Debe", "Cuenta", "Importe", "Importe Euro", "Ampliación"] }) : [])
      .filter(row => text(row.Cuenta) === cuenta)
      .map(row => { const amount = Math.round((Number(row["Importe Euro"] ?? row.Importe) || 0) * 100) / 100, debit = isTrue(row.Debe) || row.Debe === true, fecha = iso(row.Fecha), concepto = text(row["Ampliación"]);
        return { fecha, asiento: text(row.Asiento), contabilidad: text(row.Contabilidad), concepto, debe: debit ? amount : 0, haber: debit ? 0 : amount, fuera: Boolean(ejercicio && fecha.slice(0, 4) !== ejercicio), especial: text(row.Asiento) === "0" || /APERTURA|CIERRE|REGULARIZ/i.test(concepto) ? (/CIERRE/i.test(concepto) ? "cierre" : /REGULARIZ/i.test(concepto) ? "regularizacion" : "apertura") : "" }; })
      .sort((a, b) => a.fecha.localeCompare(b.fecha) || Number(a.asiento) - Number(b.asiento));
    return { cuenta, nombre, ejercicio, movimientos };
  }
  // Qué clientes tienen la contabilidad conectada (base subida) y cuándo se actualizó, para avisos en otras pantallas
  function status() {
    return Object.fromEntries(records().filter(record => record.client).map(record => [record.client, { empresa: record.empresa || "", ejercicio: record.ejercicio || "", actualizado: record.actualizado || "" }]));
  }
  return { save, load, remove, summarize, sameCompany, addAccounts, pendingFichas, fichaResult, retryFicha, status, mayor, magnitudesOf, setManualMagnitude, rememberMagnitudes, quartersOf };
};
