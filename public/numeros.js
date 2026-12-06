/* Formato de números de toda la aplicación: 0.000,00 (punto de miles también con 4 cifras: 1.234,56 €).
   El formato español del navegador no pone el punto en números de 4 cifras (1234,56); aquí se fuerza siempre.
   Afecta a Intl.NumberFormat y a toLocaleString con idioma español. Va antes que el resto de scripts. */
(() => {
  const Base = Intl.NumberFormat;
  if (Base.__miles) return;
  const lang = l => { const s = Array.isArray(l) ? l[0] : l; return typeof s === "string" ? s : ""; };
  const esp = l => /^es\b/i.test(lang(l));
  let always = false;
  try { always = new Base("es-ES", { useGrouping: "always" }).format(1234) === "1.234"; } catch {}
  // Navegadores antiguos sin «always»: se añade el punto a los enteros de 4 cifras que el formato deja sin él
  const fix = text => String(text).replace(/(^|[^\d.,])(\d)(\d{3})(?!\d)/g, "$1$2.$3");
  function NumberFormat(locales, options) {
    if (!esp(locales) || options?.useGrouping === false) return new Base(locales, options);
    if (always) return new Base(locales, { ...(options || {}), useGrouping: options?.useGrouping ?? "always" });
    const f = new Base(locales, options);
    return new Proxy(f, { get(target, key) {
      if (key === "format") return value => fix(target.format(value));
      if (key === "formatToParts") return value => { const parts = target.formatToParts(value), ints = parts.filter(p => p.type === "integer"); if (ints.length === 1 && ints[0].value.length === 4) { const i = parts.indexOf(ints[0]); parts.splice(i, 1, { type: "integer", value: ints[0].value[0] }, { type: "group", value: "." }, { type: "integer", value: ints[0].value.slice(1) }); } return parts; };
      const v = target[key]; return typeof v === "function" ? v.bind(target) : v;
    } });
  }
  NumberFormat.prototype = Base.prototype;
  NumberFormat.supportedLocalesOf = Base.supportedLocalesOf.bind(Base);
  NumberFormat.__miles = true;
  Intl.NumberFormat = NumberFormat;
  const toLocale = Number.prototype.toLocaleString;
  Number.prototype.toLocaleString = function (locales, options) { return esp(locales) ? new Intl.NumberFormat(locales, options).format(Number(this)) : toLocale.call(this, locales, options); };
})();
