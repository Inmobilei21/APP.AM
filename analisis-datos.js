// Datos para el análisis financiero trimestral de una empresa: a partir de los saldos acumulados al final de cada
// trimestre (base de AMCOMTA), monta el Balance y la PyG del modelo PYMES y saca las masas que usan los indicadores.
// Los indicadores, sus referencias y los comentarios se calculan en la app (public/analisis-financiero.js).
const cuentasAnuales = require("./cuentas-anuales");
const r2 = n => Math.round((Number(n) || 0) * 100) / 100;

function periodo(saldosAcumulados) {
  const saldos = { ...saldosAcumulados };
  // Resultado del periodo (grupos 6 y 7) a la 129, como si se regularizara a esa fecha
  const resultado = Object.entries(saldos).filter(([c]) => /^[67]/.test(c)).reduce((s, [, v]) => s + v, 0);
  saldos["1290"] = r2((saldos["1290"] || 0) + resultado);
  const B = cuentasAnuales.balance(saldos), P = cuentasAnuales.pyg(saldosAcumulados);
  const a = code => B.activo.find(l => l.code === code)?.value || 0, p = code => B.pasivo.find(l => l.code === code)?.value || 0, g = code => P.lineas.find(l => l.code === code)?.value || 0;
  const pos = prefix => r2(Object.entries(saldosAcumulados).filter(([c]) => c.startsWith(prefix)).reduce((s, [, v]) => s + v, 0));
  return {
    // Balance
    activoNoCorriente: a("A"), activoCorriente: a("B"), existencias: a("B.I"), clientes: a("B.II.1"), deudores: a("B.II"),
    inversionesCP: r2(a("B.III") + a("B.IV")), periodificacionesCP: a("B.V"), efectivo: a("B.VI"), activo: r2(a("A") + a("B")),
    patrimonioNeto: p("PA"), fondosPropios: p("PA1"), capital: p("PA1.I"), reservas: r2(p("PA1.III") + p("PA1.V")), subvenciones: p("PA3"),
    pasivoNoCorriente: p("PB"), pasivoCorriente: p("PC"), pasivo: r2(p("PB") + p("PC")),
    deudaFinancieraLP: r2(p("PB.II") + p("PB.III")), deudaFinancieraCP: r2(p("PC.II") + p("PC.III")),
    proveedores: p("PC.IV.1"), acreedoresComerciales: p("PC.IV"),
    // PyG (gastos en positivo)
    ventas: g("1"), aprovisionamientos: r2(-g("4") - g("2")), otrosIngresos: r2(g("3") + g("5") + g("9") + g("10")), personal: -g("6"), otrosGastos: -g("7"),
    amortizacion: -g("8"), deterioros: g("11"), otrosResultados: g("12"), resultadoExplotacion: g("A"), ingresosFinancieros: g("13"),
    gastosFinancieros: -g("14"), resultadoFinanciero: g("B"), resultadoAntesImpuestos: g("C"), impuesto: -g("18"), resultado: g("D"),
    ebitda: r2(g("A") - g("8") - g("11")),
    // Extra para la gestión: compras (600-602, 607) y cobros pendientes en efectos (431)
    compras: r2(pos("600") + pos("601") + pos("602") + pos("607")),
    cuadra: Math.abs(B.totalActivo - B.totalPasivo) < 1,
    balance: { activo: B.activo, pasivo: B.pasivo, totalActivo: B.totalActivo, totalPasivo: B.totalPasivo },
    pyg: P.lineas
  };
}

// { años: { 2026: { ultimoMes, actualizado, trimestres: { 1: {...}, 2: {...} } } } }
function build(years) {
  const años = {};
  for (const [year, data] of Object.entries(years || {})) {
    const trimestres = {};
    for (const [q, saldos] of Object.entries(data.trimestres || {})) trimestres[q] = periodo(saldos);
    años[year] = { ultimoMes: data.ultimoMes || 0, actualizado: data.actualizado || "", trimestres };
  }
  return años;
}

module.exports = { build, periodo };
