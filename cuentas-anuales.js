// Balance y Cuenta de Pérdidas y Ganancias del modelo PYMES (PGC PYMES, RD 1515/2007) a partir de los saldos de la
// base de AMCOMTA (agrupados por los 4 primeros dígitos; positivo = deudor). Cada partida se rellena con las cuentas
// de su prefijo; si un prefijo encaja en varias, gana el más largo. Algunas cuentas van al activo o al pasivo según
// el signo de su saldo (p. ej. 551, 555 o 4700/4750 cuando quedan al revés).

const r2 = n => Math.round((Number(n) || 0) * 100) / 100;

// [código de la partida, texto, nivel, cuentas]. Una cuenta con «-» delante resta (va en negativo en el activo, p. ej.
// amortizaciones), pero eso ya lo da el signo del saldo: aquí todas suman su saldo deudor en el activo y el acreedor
// en el patrimonio neto y pasivo.
const ACTIVO = [
  ["A", "A) ACTIVO NO CORRIENTE", 0],
  ["A.I", "I. Inmovilizado intangible", 1, ["20", "280", "290"]],
  ["A.II", "II. Inmovilizado material", 1, ["21", "23", "281", "291"]],
  ["A.III", "III. Inversiones inmobiliarias", 1, ["22", "282", "292"]],
  ["A.IV", "IV. Inversiones en empresas del grupo y asociadas a largo plazo", 1, ["2403", "2404", "2413", "2414", "2423", "2424", "2493", "2494", "293", "2943", "2944", "2953", "2954"]],
  ["A.V", "V. Inversiones financieras a largo plazo", 1, ["24", "25", "26", "2945", "2955", "297", "298"]],
  ["A.VI", "VI. Activos por impuesto diferido", 1, ["474"]],
  ["B", "B) ACTIVO CORRIENTE", 0],
  ["B.I", "I. Existencias", 1, ["30", "31", "32", "33", "34", "35", "36", "39", "407"]],
  ["B.II", "II. Deudores comerciales y otras cuentas a cobrar", 1],
  ["B.II.1", "1. Clientes por ventas y prestaciones de servicios", 2, ["43", "490", "4935"]],
  ["B.II.2", "2. Accionistas (socios) por desembolsos exigidos", 2, ["5580"]],
  ["B.II.3", "3. Otros deudores", 2, ["44", "460", "470", "471", "472", "544"]],
  ["B.III", "III. Inversiones en empresas del grupo y asociadas a corto plazo", 1, ["5303", "5304", "5313", "5314", "5323", "5324", "5333", "5334", "5343", "5344", "5353", "5354", "5393", "5394", "5523", "5524", "593", "5943", "5944", "5953", "5954"]],
  ["B.IV", "IV. Inversiones financieras a corto plazo", 1, ["53", "540", "541", "542", "543", "545", "546", "547", "548", "549", "5525", "5590", "5593", "565", "566", "5945", "5955", "597", "598"]],
  ["B.V", "V. Periodificaciones a corto plazo", 1, ["480", "567"]],
  ["B.VI", "VI. Efectivo y otros activos líquidos equivalentes", 1, ["57"]]
];
const PASIVO = [
  ["PA", "A) PATRIMONIO NETO", 0],
  ["PA1", "A-1) Fondos propios", 1],
  ["PA1.I", "I. Capital", 2],
  ["PA1.I.1", "1. Capital escriturado", 3, ["100", "101", "102"]],
  ["PA1.I.2", "2. (Capital no exigido)", 3, ["1030", "1040"]],
  ["PA1.II", "II. Prima de emisión", 2, ["110"]],
  ["PA1.III", "III. Reservas", 2, ["112", "113", "114", "115", "119"]],
  ["PA1.IV", "IV. (Acciones y participaciones en patrimonio propias)", 2, ["108", "109"]],
  ["PA1.V", "V. Resultados de ejercicios anteriores", 2, ["120", "121"]],
  ["PA1.VI", "VI. Otras aportaciones de socios", 2, ["118"]],
  ["PA1.VII", "VII. Resultado del ejercicio", 2, ["129"]],
  ["PA1.VIII", "VIII. (Dividendo a cuenta)", 2, ["557"]],
  ["PA2", "A-2) Ajustes en patrimonio neto", 1, ["133", "1340", "137"]],
  ["PA3", "A-3) Subvenciones, donaciones y legados recibidos", 1, ["130", "131", "132"]],
  ["PB", "B) PASIVO NO CORRIENTE", 0],
  ["PB.I", "I. Provisiones a largo plazo", 1, ["14"]],
  ["PB.II", "II. Deudas a largo plazo", 1],
  ["PB.II.1", "1. Deudas con entidades de crédito", 2, ["1605", "170"]],
  ["PB.II.2", "2. Acreedores por arrendamiento financiero", 2, ["1625", "174"]],
  ["PB.II.3", "3. Otras deudas a largo plazo", 2, ["15", "1615", "1635", "171", "172", "173", "175", "176", "177", "178", "179", "180", "185", "189"]],
  ["PB.III", "III. Deudas con empresas del grupo y asociadas a largo plazo", 1, ["1603", "1604", "1613", "1614", "1623", "1624", "1633", "1634"]],
  ["PB.IV", "IV. Pasivos por impuesto diferido", 1, ["479"]],
  ["PB.V", "V. Periodificaciones a largo plazo", 1, ["181"]],
  ["PC", "C) PASIVO CORRIENTE", 0],
  ["PC.I", "I. Provisiones a corto plazo", 1, ["499", "529"]],
  ["PC.II", "II. Deudas a corto plazo", 1],
  ["PC.II.1", "1. Deudas con entidades de crédito", 2, ["5105", "520", "527"]],
  ["PC.II.2", "2. Acreedores por arrendamiento financiero", 2, ["5125", "524"]],
  ["PC.II.3", "3. Otras deudas a corto plazo", 2, ["1034", "1044", "190", "192", "194", "50", "5115", "5135", "5145", "521", "522", "523", "525", "526", "528", "551", "5525", "555", "5565", "5566", "5595", "5598", "560", "561", "569"]],
  ["PC.III", "III. Deudas con empresas del grupo y asociadas a corto plazo", 1, ["5103", "5104", "5113", "5114", "5123", "5124", "5133", "5134", "5143", "5144", "5563", "5564"]],
  ["PC.IV", "IV. Acreedores comerciales y otras cuentas a pagar", 1],
  ["PC.IV.1", "1. Proveedores", 2, ["400", "401", "403", "404", "405", "406"]],
  ["PC.IV.2", "2. Otros acreedores", 2, ["41", "438", "465", "466", "475", "476", "477"]],
  ["PC.V", "V. Periodificaciones a corto plazo", 1, ["485", "568"]]
];
// Cuentas que van a un lado u otro según su saldo: [prefijo, partida si es deudor, partida si es acreedor]
const SEGUN_SIGNO = [["551", "B.IV", "PC.II.3"], ["5525", "B.IV", "PC.II.3"], ["555", "B.IV", "PC.II.3"], ["4700", "B.II.3", "PC.IV.2"], ["4708", "B.II.3", "PC.IV.2"], ["4709", "B.II.3", "PC.IV.2"], ["4750", "B.II.3", "PC.IV.2"], ["4751", "B.II.3", "PC.IV.2"], ["4752", "B.II.3", "PC.IV.2"], ["4758", "B.II.3", "PC.IV.2"], ["44", "B.II.3", "PC.IV.2"], ["41", "B.II.3", "PC.IV.2"], ["460", "B.II.3", "PC.IV.2"], ["465", "B.II.3", "PC.IV.2"], ["57", "B.VI", "PC.II.1"]];

// PyG PYMES. Importes con signo: ingresos en positivo, gastos en negativo (= saldo acreedor).
const PYG = [
  ["1", "1. Importe neto de la cifra de negocios", ["700", "701", "702", "703", "704", "705", "706", "708", "709"]],
  ["2", "2. Variación de existencias de productos terminados y en curso de fabricación", ["6930", "71", "7930"]],
  ["3", "3. Trabajos realizados por la empresa para su activo", ["73"]],
  ["4", "4. Aprovisionamientos", ["600", "601", "602", "606", "607", "608", "609", "61", "6931", "6932", "6933", "7931", "7932", "7933"]],
  ["5", "5. Otros ingresos de explotación", ["74", "75"]],
  ["6", "6. Gastos de personal", ["64", "7950", "7957"]],
  ["7", "7. Otros gastos de explotación", ["62", "631", "634", "636", "639", "65", "694", "695", "794", "7954"]],
  ["8", "8. Amortización del inmovilizado", ["68"]],
  ["9", "9. Imputación de subvenciones de inmovilizado no financiero y otras", ["746"]],
  ["10", "10. Excesos de provisiones", ["7951", "7952", "7955", "7956"]],
  ["11", "11. Deterioro y resultado por enajenaciones del inmovilizado", ["670", "671", "672", "690", "691", "692", "770", "771", "772", "790", "791", "792"]],
  ["12", "12. Otros resultados", ["678", "778"]],
  ["A", "A) RESULTADO DE EXPLOTACIÓN (1+2+3+4+5+6+7+8+9+10+11+12)", null, ["1", "2", "3", "4", "5", "6", "7", "8", "9", "10", "11", "12"]],
  ["13", "13. Ingresos financieros", ["760", "761", "762", "767", "769"]],
  ["14", "14. Gastos financieros", ["660", "661", "662", "664", "665", "669"]],
  ["15", "15. Variación de valor razonable en instrumentos financieros", ["663", "763"]],
  ["16", "16. Diferencias de cambio", ["668", "768"]],
  ["17", "17. Deterioro y resultado por enajenaciones de instrumentos financieros", ["666", "667", "673", "675", "696", "697", "698", "699", "766", "773", "775", "796", "797", "798", "799"]],
  ["B", "B) RESULTADO FINANCIERO (13+14+15+16+17)", null, ["13", "14", "15", "16", "17"]],
  ["C", "C) RESULTADO ANTES DE IMPUESTOS (A+B)", null, ["A", "B"]],
  ["18", "18. Impuestos sobre beneficios", ["630", "633", "638"]],
  ["D", "D) RESULTADO DEL EJERCICIO (C+18)", null, ["C", "18"]]
];

function bestMatch(cuenta, lines) {
  let best = null, length = 0;
  for (const [code, , , prefixes] of lines) for (const prefix of prefixes || []) if (cuenta.startsWith(prefix) && prefix.length > length) { best = code; length = prefix.length; }
  return best;
}

function balance(saldos) {
  const amounts = {}, unmatched = {};
  const add = (code, value) => { amounts[code] = r2((amounts[code] || 0) + value); };
  for (const [cuenta, saldo] of Object.entries(saldos)) {
    if (!/^[1-5]/.test(cuenta) || !saldo) continue;
    const dual = SEGUN_SIGNO.filter(([prefix]) => cuenta.startsWith(prefix)).sort((a, b) => b[0].length - a[0].length)[0];
    let code;
    if (dual) {
      const own = bestMatch(cuenta, [...ACTIVO, ...PASIVO]);
      // La cuenta tiene su sitio natural; solo se cambia de lado si el saldo es del signo contrario
      const naturalActivo = own && ACTIVO.some(line => line[0] === own);
      code = saldo > 0 ? (naturalActivo ? own : dual[1]) : (naturalActivo ? dual[2] : own || dual[2]);
    } else code = bestMatch(cuenta, [...ACTIVO, ...PASIVO]);
    if (!code) { unmatched[cuenta] = saldo; continue; }
    add(code, ACTIVO.some(line => line[0] === code) ? saldo : -saldo);
  }
  // Totales: cada partida suma las que cuelgan de ella (A.I, A.II… de A; PA1.I.1 de PA1.I, etc.)
  const tree = lines => lines.map(([code, label, level]) => {
    let value;
    if (code === "PA") value = r2(["PA1", "PA2", "PA3"].reduce((s, c) => s + totalOf(lines, c), 0));
    else value = totalOf(lines, code);
    return { code, label, level, value };
  });
  function totalOf(lines, code) {
    if (code === "PA1") return r2(lines.filter(l => /^PA1\.[IVX]+$/.test(l[0])).reduce((s, l) => s + totalOf(lines, l[0]), 0));
    const prefix = code + ".", kids = lines.filter(l => l[0].startsWith(prefix) && !l[0].slice(prefix.length).includes("."));
    return kids.length ? r2(kids.reduce((s, l) => s + totalOf(lines, l[0]), 0)) : amounts[code] || 0;
  }
  const activo = tree(ACTIVO), pasivo = tree(PASIVO);
  const totalActivo = r2(totalOf(ACTIVO, "A") + totalOf(ACTIVO, "B"));
  const totalPasivo = r2(pasivo.find(l => l.code === "PA").value + totalOf(PASIVO, "PB") + totalOf(PASIVO, "PC"));
  return { activo, pasivo, totalActivo, totalPasivo, sinClasificar: unmatched };
}

function pyg(saldos) {
  const amounts = {}, unmatched = {};
  const lines = PYG.filter(line => line[2]);
  for (const [cuenta, saldo] of Object.entries(saldos)) {
    if (!/^[67]/.test(cuenta) || !saldo) continue;
    let code = bestMatch(cuenta, lines.map(([c, l, p]) => [c, l, 0, p]));
    // Lo que no encaja en ninguna partida: gastos a «Otros gastos de explotación» e ingresos a «Otros ingresos»
    if (!code) { unmatched[cuenta] = saldo; code = cuenta.startsWith("6") ? "7" : "5"; }
    amounts[code] = r2((amounts[code] || 0) - saldo);
  }
  const value = code => { const line = PYG.find(l => l[0] === code); return line[3] ? r2(line[3].reduce((s, c) => s + value(c), 0)) : amounts[code] || 0; };
  return { lineas: PYG.map(([code, label, prefixes]) => ({ code, label, total: !prefixes, value: value(code) })), resultado: value("D"), sinClasificar: unmatched };
}

function build(record) {
  const data = record?.cuentasAnuales;
  if (!data) return null;
  const saldos = { ...data.saldos };
  // El resultado del ejercicio (grupos 6 y 7) pasa a la 129, como en el asiento de regularización
  const resultado = Object.entries(saldos).filter(([c]) => /^[67]/.test(c)).reduce((s, [, v]) => s + v, 0);
  saldos["1290"] = r2((saldos["1290"] || 0) + resultado);
  const anterior = Object.keys(data.apertura || {}).length ? balance(data.apertura) : null;
  return { ejercicio: Number(data.ejercicio) || null, balance: balance(saldos), balanceAnterior: anterior, pyg: pyg(data.saldos) };
}

module.exports = { build, balance, pyg };
