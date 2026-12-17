// Finanzas del área de cliente: resumen de ventas, compras, cobros pendientes y contactos de una empresa, sacado de
// su contabilidad (base de AMCOMTA). Solo lectura: son los datos que ya ha contabilizado el despacho.
const r2 = n => Math.round((Number(n) || 0) * 100) / 100;

// Agrupa las líneas de IVA (una por tipo de IVA) en una fila por factura
function facturas(lineas, recibidas) {
  const map = new Map();
  for (const l of lineas || []) {
    const fecha = l[0], numero = String(l[1] || ""), nombre = String(l[2] || "");
    const base = recibidas ? l[4] : l[3], cuota = recibidas ? l[6] : l[5], recargo = recibidas ? 0 : l[7];
    const key = `${fecha}|${numero}|${nombre}`;
    const f = map.get(key) || { fecha, numero, nombre, base: 0, iva: 0, total: 0 };
    f.base = r2(f.base + (Number(base) || 0)); f.iva = r2(f.iva + (Number(cuota) || 0) + (Number(recargo) || 0)); f.total = r2(f.base + f.iva);
    map.set(key, f);
  }
  return [...map.values()].sort((a, b) => b.fecha.localeCompare(a.fecha) || b.numero.localeCompare(a.numero));
}
function porMes(lista, year) {
  const meses = Array(12).fill(0);
  for (const f of lista) if (String(f.fecha).slice(0, 4) === String(year)) { const m = Number(String(f.fecha).slice(5, 7)) - 1; if (m >= 0 && m < 12) meses[m] = r2(meses[m] + f.base); }
  return meses;
}

function build(record) {
  if (!record) return { connected: false };
  const year = String(record.resultadosEjercicio || record.ejercicio || new Date().getFullYear());
  const emitidas = facturas(record.ivaEmitidas, false), recibidas = facturas(record.ivaRecibidas, true);
  let ventasMes = porMes(emitidas, year), gastosMes = porMes(recibidas, year);
  // Sin registro de facturas, se usan las cuentas de ventas (70) y de compras y gastos (60 y 62) de la contabilidad
  const cuentasMes = re => { const meses = Array(12).fill(0); for (const c of record.resultados || []) if (re.test(c.cuenta)) c.meses.forEach((v, i) => { meses[i] = r2(meses[i] + v); }); return meses; };
  if (!ventasMes.some(Boolean)) ventasMes = cuentasMes(/^70/);
  if (!gastosMes.some(Boolean)) gastosMes = cuentasMes(/^6[02]/);
  // Saldos pendientes: clientes (43) deudores = pendiente de cobro; proveedores y acreedores (40, 41) acreedores = pendiente de pago
  const saldo = c => r2((Number(c.apertura) || 0) + (Number(c.movimientos) || 0) + (Number(c.regularizacion) || 0));
  const cuentas = record.patrimonio?.cuentas || [];
  const cobro = cuentas.filter(c => /^43/.test(c.cuenta)).map(c => ({ cuenta: c.cuenta, nombre: c.nombre, importe: saldo(c) })).filter(c => c.importe > 0.005).sort((a, b) => b.importe - a.importe);
  const pago = cuentas.filter(c => /^4[01]/.test(c.cuenta)).map(c => ({ cuenta: c.cuenta, nombre: c.nombre, importe: -saldo(c) })).filter(c => c.importe > 0.005).sort((a, b) => b.importe - a.importe);
  const contacto = tipo => c => ({ tipo, cuenta: c.cuenta, nombre: c.nombre || "", nif: c.nif || "" });
  const ultimoMes = Math.max(0, ...ventasMes.map((v, i) => (v ? i + 1 : 0)), ...gastosMes.map((v, i) => (v ? i + 1 : 0)));
  return {
    connected: true, empresa: record.empresa || "", ejercicio: Number(year), actualizado: record.actualizado || "", ultimoMes,
    ventas: { total: r2(ventasMes.reduce((a, b) => a + b, 0)), meses: ventasMes, facturas: emitidas.slice(0, 60), numFacturas: emitidas.length },
    compras: { total: r2(gastosMes.reduce((a, b) => a + b, 0)), meses: gastosMes, facturas: recibidas.slice(0, 60), numFacturas: recibidas.length },
    pendienteCobro: { total: r2(cobro.reduce((s, c) => s + c.importe, 0)), detalle: cobro.slice(0, 40) },
    pendientePago: { total: r2(pago.reduce((s, c) => s + c.importe, 0)), detalle: pago.slice(0, 40) },
    contactos: [...(record.clientes || []).map(contacto("cliente")), ...(record.proveedores || []).map(contacto("proveedor"))].filter(c => c.nombre)
  };
}

module.exports = { build };
