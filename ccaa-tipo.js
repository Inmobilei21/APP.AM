// Tipo de cuentas anuales según el tamaño de la sociedad (n-2, n-1 y n).
// · Ley de Sociedades de Capital (RDL 1/2010, texto consolidado): art. 257 (balance, ECPN y memoria abreviados) y
//   art. 261, art. 258 (cuenta de pérdidas y ganancias abreviada) y art. 263 (exención de auditoría).
// · PGC PYMES (RD 1515/2007): art. 2 (mismos límites que el art. 257 LSC) y art. 4 (microempresas).
// Regla común: hay que cumplir al menos 2 de las 3 circunstancias a la fecha de cierre durante dos ejercicios consecutivos
// para tener la condición, y se pierde si se dejan de cumplir durante dos ejercicios consecutivos. En el primer ejercicio
// social basta con cumplirlas a su cierre.
const LIMITS = {
  micro: { activo: 1000000, cifra: 2000000, trabajadores: 10, ref: "Art. 4 RD 1515/2007 (microempresas)" },
  pymes: { activo: 4000000, cifra: 8000000, trabajadores: 50, ref: "Art. 257 y 261 LSC · art. 2 RD 1515/2007" },
  pyg: { activo: 11400000, cifra: 22800000, trabajadores: 250, ref: "Art. 258 LSC" },
  auditoria: { activo: 2850000, cifra: 5700000, trabajadores: 50, ref: "Art. 263 LSC" }
};
const TYPES = {
  micro: "Microempresa · PGC PYMES (criterios de microempresas)",
  pymes: "PYMES · PGC PYMES (balance, PyG, ECPN y memoria abreviados)",
  abreviadas: "Abreviadas · PGC (balance, ECPN y memoria abreviados)",
  "normal-pyg": "Normales · PGC con cuenta de pérdidas y ganancias abreviada",
  normal: "Normales · PGC (modelos normales)"
};

// ¿Cumple en un año al menos 2 de las 3? true / false / null (faltan datos para saberlo)
function meets(values, limit) {
  if (!values) return null;
  const checks = ["activo", "cifra", "trabajadores"].map(k => values[k] === null || values[k] === undefined || values[k] === "" ? null : Number(values[k]) <= limit[k]);
  const yes = checks.filter(c => c === true).length, no = checks.filter(c => c === false).length;
  return yes >= 2 ? true : no >= 2 ? false : null;
}
// Condición en n: si n y n-1 coinciden, esa; si no, se mantiene la que había (la de n-2). Sin datos suficientes, provisional.
function status(m) {
  const [m2, m1, m0] = m;
  if (m0 === null) return { value: null, provisional: true };
  if (m1 === null) return { value: m0, provisional: true };
  if (m0 === m1) return { value: m0, provisional: false };
  if (m2 === null) return { value: m1, provisional: true };
  return { value: m2, provisional: false };
}

function classify(years, n) {
  const ys = [n - 2, n - 1, n].map(String), rows = ys.map(y => ({ year: y, ...(years[y] || {}) }));
  const result = {};
  for (const [key, limit] of Object.entries(LIMITS)) {
    const m = rows.map(r => meets(years[r.year], limit));
    result[key] = { ...status(m), cumple: Object.fromEntries(ys.map((y, i) => [y, m[i]])), limites: limit };
  }
  let tipo = null;
  if (result.pymes.value === null) tipo = null;
  else if (result.micro.value) tipo = "micro";
  else if (result.pymes.value) tipo = "pymes";
  else if (result.pyg.value) tipo = "normal-pyg";
  else tipo = "normal";
  const provisional = tipo && (result.pymes.provisional || (tipo === "micro" && result.micro.provisional));
  return { ejercicio: n, años: rows, tipo, etiqueta: tipo ? TYPES[tipo] : "Faltan datos para calcularlo", provisional: Boolean(provisional),
    auditoria: result.auditoria.value === null ? null : !result.auditoria.value, detalle: result };
}

module.exports = { classify, LIMITS, TYPES };
