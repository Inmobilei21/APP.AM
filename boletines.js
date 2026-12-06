// Novedades oficiales para el despacho: BOE (nacional y lo que afecte a Andalucía/Jaén), BOJA, Ayuntamiento y
// Diputación de Jaén. Se leen las fuentes oficiales directamente (no la prensa) y se filtran por las materias de
// nuestros servicios: fiscal, laboral, mercantil y contable, y ayudas a empresas y autónomos.
// Lo ya leído de cada boletín se guarda en DATA_DIR/boletines.json: un BOE o un BOJA ya publicado no cambia.
const fs = require("fs");
const path = require("path");

const DAYS = 60;           // antigüedad máxima de lo que se muestra
const MAX_ITEMS = 120;     // novedades que se envían a la app
const UA = "Mozilla/5.0 APP-AM/1.0 (novedades del despacho)";

module.exports = function boletines({ dataDirectory }) {
  const file = path.join(dataDirectory, "boletines.json");
  // Al cambiar los filtros se sube RULES y lo guardado se vuelve a leer con las reglas nuevas
  const RULES = 3;
  let store = (() => { try { const v = JSON.parse(fs.readFileSync(file, "utf8")); if (v.rules !== RULES) throw 0; return { rules: RULES, boe: v.boe || {}, boja: v.boja || {} }; } catch { return { rules: RULES, boe: {}, boja: {} }; } })();
  const persist = () => { try { fs.mkdirSync(dataDirectory, { recursive: true }); const tmp = file + ".tmp"; fs.writeFileSync(tmp, JSON.stringify(store)); fs.renameSync(tmp, file); } catch {} };
  let cache = { expires: 0, items: [] }, running = null;

  // ---------- Clasificación por materias
  const norm = s => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  const TOPICS = [
    ["Fiscal", /\b(impuest\w*|tribut\w*|fiscal\w*|iva|irpf|aeat|agencia estatal de administracion tributaria|aduan\w*|catastr\w*|sucesiones|donaciones|transmisiones patrimoniales|actos juridicos documentados|modelo \d{3}|autoliquidaci\w*|estimacion objetiva|retencion\w*|verifactu|facturacion|facturas?|recaudaci\w*|deuda tributaria|ibi|plusvalia|incremento de valor de los terrenos|ordenanzas? fiscal\w*|tasas?|precios? public\w*|vehiculos de traccion mecanica|construcciones, instalaciones y obras|actividades economicas|beneficios fiscales|bonificaci\w*)\b/],
    ["Laboral", /\b(seguridad social|cotizaci\w*|salario minimo|interprofesional|estatuto de los trabajadores|contrat\w* (de trabajo|laboral\w*)|convenio colectivo|relacion laboral|desempleo|prestaci\w*|trabajadores autonomos|trabajo autonomo|autonomos|reta|jubilaci\w*|incapacidad|prevencion de riesgos|mutuas?|sepe|jornada|permisos? (retribuido|de nacimiento|parental)|expedientes? de regulacion|erte|empleo)\b/],
    ["Mercantil y contable", /\b(sociedades de capital|registro mercantil|registros mercantiles|mercantil\w*|icac|instituto de contabilidad|contabilidad|contable\w*|cuentas anuales|auditor\w*|plan general de contabilidad|concursal|insolvencia|codigo de comercio|cooperativas?|proteccion de datos|blanqueo de capitales|emprendedores|crecimiento empresarial|morosidad)\b/],
    ["Ayudas y subvenciones", /\b(subvenci\w*|ayudas?|bases reguladoras|incentivos?|kit digital|financiacion)\b.*\b(empresa\w*|autonom\w*|pymes?|comercio\w*|emprend\w*|industria\w*|agrari\w*|agricultor\w*|olivar|hosteler\w*|turism\w*|contratacion|empleo|digitalizaci\w*|economia social)\b/]
  ];
  // Lo que nunca interesa aunque coincida alguna palabra (personal, oposiciones, universidades…)
  const NOISE = /\b(universidad\w*|oposici\w*|proceso selectivo|plazas?|nombramient\w*|nombra |ceses?|cesa |concurso de meritos|libre designacion|tribunal calificador|premios?|autoridad portuaria|confederacion hidrografica|cambios del euro|mercado de tabacos|labores del tabaco|personal docente|profesorado|becas?|mesa de contratacion|plan de estudios|universitari\w*|investigacion|predoctoral\w*|deport\w*|festejos|cultur\w*|museo\w*|belen\w*|navidad|cofradia\w*|turnos? de oficio|funcion publica|recursos humanos|empleo publico|personal funcionario|bolsa de empleo|patrimonio historico|camara de cuentas|fiscalizaci\w*|intervencion general|financiacion autonomica|participacion de las entidades locales|concesion directa de una subvencion|convalidacion|cuestion de inconstitucionalidad|recurso de inconstitucionalidad|consejo general del poder judicial|centro especial de empleo|ministerio fiscal|carrera fiscal|fiscalia\w*|politica energetica|cesion (parcial )?de la cartera|emision, acunacion|concesion directa de subvenciones)\b/;
  // Convenios entre administraciones o con entidades (no los convenios colectivos de trabajo)
  const AGREEMENT = /por (la|el) que se publica (el|la) (convenio|adenda|acuerdo de colaboracion)|^convenio |adenda/;
  // Algo de otra provincia andaluza que no sea Jaén
  const OTHER_PROVINCE = /\b(almeria|cadiz|cordoba|granada|huelva|malaga|sevilla)\b/;
  const topicsOf = text => { const t = norm(text); if (NOISE.test(t) || (AGREEMENT.test(t) && !/convenio colectivo/.test(t)) || (OTHER_PROVINCE.test(t) && !/\bjaen\b/.test(t))) return []; return TOPICS.filter(([, re]) => re.test(t)).map(([name]) => name); };
  const scopeOf = (text, base) => /\bjaen\b/.test(norm(text)) ? "Jaén" : /\bandaluc/.test(norm(text)) && base === "Nacional" ? "Andalucía" : base;

  const get = async (url, { json = false, latin1 = false } = {}) => {
    const response = await fetch(url, { headers: { "User-Agent": UA, ...(json ? { Accept: "application/json" } : {}) }, signal: AbortSignal.timeout(20000) });
    if (response.status === 404) return null;
    if (!response.ok) throw new Error(`${url} ${response.status}`);
    if (json) return response.json();
    const buffer = Buffer.from(await response.arrayBuffer());
    return latin1 ? new TextDecoder("latin1").decode(buffer) : buffer.toString("utf8");
  };
  const decode = s => String(s || "").replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1").replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16))).replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d))).replace(/\s+/g, " ").trim();
  const pool = async (list, size, worker) => { const out = []; let i = 0; await Promise.all(Array.from({ length: Math.min(size, list.length) }, async () => { while (i < list.length) { const item = list[i++]; try { out.push(await worker(item)); } catch {} } })); return out; };
  const ymd = date => date.toISOString().slice(0, 10).replace(/-/g, "");

  // ---------- BOE: sumario diario (API de datos abiertos)
  const arr = x => Array.isArray(x) ? x : x ? [x] : [];
  const BOE_DEPARTMENTS = /hacienda|inclusion, seguridad social|trabajo y economia social|economia, comercio y empresa|jefatura del estado|comunidad autonoma de andalucia/;
  const BOE_DEFAULT = /hacienda|inclusion, seguridad social|trabajo y economia social|jefatura del estado|comunidad autonoma de andalucia/;
  // Repeticiones y avisos sin contenido propio: extractos de una orden ya publicada, correcciones, anuncios con solo el nombre del organismo
  const REPEAT = t => /^(extracto|correccion de errores|correccion de errata)/.test(norm(t)) || (t === t.toLocaleUpperCase("es") && !/ por (la|el) que /i.test(t));
  function boeItems(json, day) {
    const out = [];
    for (const diario of arr(json?.data?.sumario?.diario)) for (const seccion of arr(diario.seccion)) {
      const code = String(seccion.codigo || "");
      if (!["1", "3", "5B"].includes(code)) continue;
      for (const dep of arr(seccion.departamento || seccion.texto?.departamento)) {
        const depName = String(dep.nombre || ""), depNorm = norm(depName);
        const groups = [...arr(dep.epigrafe || dep.texto?.epigrafe).map(ep => [ep.nombre || "", arr(ep.item)]), ["", arr(dep.item || dep.texto?.item)]];
        for (const [epigrafe, items] of groups) for (const item of items) {
          const title = String(item.titulo || ""), text = `${title} ${epigrafe}`;
          if (REPEAT(title) && code !== "1") continue;
          let topics = topicsOf(text);
          const andalucia = /comunidad autonoma de andalucia/.test(depNorm), local = /\b(jaen|andaluc)/.test(norm(title));
          // Normas de otras comunidades autónomas, tribunales y Cortes: fuera (Andalucía sí)
          if (/^comunidad (autonoma|foral)|^ciudad autonoma|tribunal constitucional|cortes generales|consejo general del poder judicial|tribunal supremo/.test(depNorm) && !andalucia) continue;
          if (code === "1") {
            // Disposiciones generales: de los ministerios de nuestras materias, leyes y reales decretos-leyes, o con materia nuestra
            if (!topics.length && !(BOE_DEFAULT.test(depNorm) && !NOISE.test(norm(text)) && !AGREEMENT.test(norm(title)) && (/jefatura del estado|andalucia/.test(depNorm) || /\b(orden|real decreto)\b/.test(norm(title))))) continue;
            if (/cierre del ejercicio|presupuesto de gastos|gastos publicos/.test(norm(text))) continue;
          } else if (code === "3") {
            if (!topics.length) continue;
            // Convenios colectivos: solo los sectoriales (los de una empresa concreta no)
            if (/convenio colectivo/.test(norm(title)) && !/\b(sector|sectorial|estatal|ambito estatal)\b/.test(norm(title)) && !local) continue;
            if (!BOE_DEPARTMENTS.test(depNorm) && !local) continue;
          } else if (!(local && topics.length)) continue; // anuncios: solo los de Jaén/Andalucía de nuestras materias
          if (!topics.length) topics = /jefatura/.test(depNorm) ? ["Normativa"] : /hacienda/.test(depNorm) ? ["Fiscal"] : /seguridad social|trabajo/.test(depNorm) ? ["Laboral"] : ["Normativa"];
          const link = item.url_html || `https://www.boe.es/diario_boe/txt.php?id=${item.identificador}`;
          out.push({ id: item.identificador, title, link, pdf: item.url_pdf?.texto || item.url_pdf || "", date: `${day.slice(0, 4)}-${day.slice(4, 6)}-${day.slice(6, 8)}`, bulletin: "BOE", source: andalucia ? "BOE · Comunidad Autónoma de Andalucía" : `BOE · ${titleCase(depName)}`, section: code === "1" ? "Disposición general" : code === "3" ? "Otras disposiciones" : "Anuncio", scope: andalucia ? "Andalucía" : scopeOf(title, "Nacional"), topics, important: code === "1" });
        }
      }
    }
    return out;
  }
  const titleCase = s => String(s || "").toLocaleLowerCase("es").replace(/(^|\s|\()(\p{L})/gu, (m, a, b) => a + b.toLocaleUpperCase("es")).replace(/\b(De|Del|La|Las|Los|Y|E|El|En|Para|Con)\b/g, w => w.toLocaleLowerCase("es"));
  async function loadBoe() {
    const today = new Date(), days = [];
    for (let i = 0; i < DAYS; i++) { const d = new Date(today.getTime() - i * 864e5); days.push(ymd(d)); }
    const missing = days.filter(day => !store.boe[day] || (day === ymd(today) && !store.boe[day].length));
    await pool(missing, 4, async day => { const json = await get(`https://www.boe.es/datosabiertos/api/boe/sumario/${day}`, { json: true }); store.boe[day] = json ? boeItems(json, day) : []; });
    for (const day of Object.keys(store.boe)) if (!days.includes(day)) delete store.boe[day];
    return days.flatMap(day => store.boe[day] || []);
  }

  // ---------- BOJA: secciones 1 (disposiciones generales) y 3 (otras disposiciones) de cada boletín
  const BOJA_CONSEJERIAS = /economia, hacienda|empleo, empresa y trabajo autonomo|hacienda y financiacion|agencia tributaria de andalucia/;
  function bojaPage(html, number, section) {
    const date = (html.match(/Bolet[ií]n n[uú]mero\s+\d+\s+de\s+(\d{2})\/(\d{2})\/(\d{4})/i) || []).slice(1);
    if (date.length !== 3) return { date: "", items: [] };
    const iso = `${date[2]}-${date[1]}-${date[0]}`, items = [];
    const year = date[2];
    const start = html.indexOf("content-main-summary"), body = html.slice(start > 0 ? start : 0);
    let consejeria = "";
    const re = /<p class="h5[^"]*">([\s\S]*?)<\/p>|<div class="item[^"]*">\s*<p>([\s\S]*?)<\/p>[\s\S]*?href="(\/boja\/\d{4}\/\d+\/\d+)"/g;
    let m;
    while ((m = re.exec(body))) {
      if (m[1] !== undefined) { consejeria = decode(m[1]); continue; }
      const title = decode(m[2]), consNorm = norm(consejeria);
      if (REPEAT(title)) continue;
      let topics = topicsOf(`${title} ${section === "1" ? consejeria : ""}`);
      if (section === "1" && !topics.length && BOJA_CONSEJERIAS.test(consNorm) && !NOISE.test(norm(title)) && !AGREEMENT.test(norm(title))) topics = /empleo|trabajo/.test(consNorm) ? ["Laboral"] : ["Fiscal"];
      if (!topics.length) continue;
      if (section === "3" && /convenio colectivo/.test(norm(title)) && !/\b(sector|sectorial|provincia|provincial|jaen)\b/.test(norm(title))) continue;
      items.push({ id: `BOJA-${year}-${number}-${m[3].split("/").pop()}`, title, link: `https://www.juntadeandalucia.es${m[3]}`, date: iso, bulletin: "BOJA", source: `BOJA · ${titleCase(consejeria) || "Junta de Andalucía"}`, section: section === "1" ? "Disposición general" : "Otras disposiciones", scope: scopeOf(title, "Andalucía"), topics, important: section === "1" });
    }
    return { date: iso, items };
  }
  async function loadBoja() {
    const feed = await get("https://www.juntadeandalucia.es/boja/distribucion/boja.xml");
    const latest = Math.max(0, ...[...String(feed || "").matchAll(/Bolet[ií]n n[uú]mero (\d+) de/g)].map(m => Number(m[1])));
    const year = new Date().getFullYear();
    if (!latest) return Object.values(store.boja).flatMap(b => b.items || []);
    const limit = Date.now() - DAYS * 864e5, numbers = [];
    for (let n = latest; n > 0 && n > latest - 50; n--) numbers.push(n);
    const missing = numbers.filter(n => !store.boja[`${year}-${n}`]);
    await pool(missing, 3, async n => {
      const [s1, s3] = await Promise.all([get(`https://www.juntadeandalucia.es/boja/${year}/${n}/s51.html`), get(`https://www.juntadeandalucia.es/boja/${year}/${n}/s54.html`)]);
      const a = s1 ? bojaPage(s1, n, "1") : { date: "", items: [] }, b = s3 ? bojaPage(s3, n, "3") : { date: "", items: [] };
      if (a.date || b.date) store.boja[`${year}-${n}`] = { date: a.date || b.date, items: [...a.items, ...b.items] };
    });
    for (const [key, value] of Object.entries(store.boja)) if (!value.date || Date.parse(value.date) < limit - 7 * 864e5) delete store.boja[key];
    return Object.values(store.boja).flatMap(b => b.items || []);
  }

  // ---------- Ayuntamiento de Jaén (canal RSS de noticias) y Diputación de Jaén (novedades de su web)
  // Ayuntamiento y Diputación: solo tributos locales, ordenanzas, presupuestos, recaudación y ayudas a empresas y autónomos
  const LOCAL = /\b(impuest\w*|tribut\w*|fiscal\w*|ordenanzas?|tasas?|ibi|plusvalia|recaudaci\w*|padron\w*|bonificaci\w*|presupuestos?|contribuyente\w*|gestion tributaria|catastr\w*|fraccion\w*|domiciliaci\w*)\b|\b(subvenci\w*|ayudas?|incentivos?)\b.*\b(empresa\w*|autonom\w*|pymes?|comercio\w*|emprend\w*|hosteler\w*|contratacion)\b|\bplan de empleo\b/;
  const localTopics = title => { const t = norm(title); if (NOISE.test(t) || !LOCAL.test(t)) return []; const topics = topicsOf(title); return topics.length ? topics : [/subvenci|ayuda|incentiv/.test(t) ? "Ayudas y subvenciones" : /empleo/.test(t) ? "Laboral" : "Fiscal"]; };
  async function loadAyuntamiento() {
    const xml = await get("https://www.aytojaen.es/portal/p_26_RSS_Noticias.jsp?codbusqueda=2&language=es", { latin1: true });
    return [...String(xml || "").matchAll(/<item>([\s\S]*?)<\/item>/gi)].map(m => {
      const tag = name => decode((m[1].match(new RegExp(`<${name}[^>]*>([\\s\\S]*?)<\\/${name}>`, "i")) || [])[1]);
      const title = tag("title"), date = new Date(tag("pubDate"));
      return { id: `AYTO-${tag("link")}`, title, link: tag("link").replace(/^http:/, "https:"), date: Number.isFinite(date.getTime()) ? new Date(date.getTime() + 12 * 36e5).toISOString().slice(0, 10) : "", bulletin: "Jaén", source: "Ayuntamiento de Jaén", section: "Noticia municipal", scope: "Jaén", topics: localTopics(title), important: /ordenanza|impuesto|tasa|presupuesto/.test(norm(title)) };
    }).filter(item => item.topics.length && item.date);
  }
  // Fecha de una noticia de la Diputación a partir de su identificador (UUID de tipo 1, que lleva la hora de creación)
  const uuidDate = uid => { const p = String(uid).split("-"); if (p.length < 3 || p[2][0] !== "1") return ""; const t = BigInt(`0x${p[2].slice(1)}${p[1]}${p[0]}`); const ms = Number((t - 122192928000000000n) / 10000n); return ms > 0 ? new Date(ms).toISOString().slice(0, 10) : ""; };
  async function loadDiputacion() {
    const pages = await Promise.all(["https://www.dipujaen.es/", "https://www.dipujaen.es/diputacion/dipujaen/_area-de-actualidad/listado-novedades.html"].map(url => get(url).catch(() => "")));
    const seen = new Set(), out = [];
    for (const html of pages) for (const m of String(html || "").matchAll(/href="([^"]*noticias\/detalles\.html\?+t=([^"&]+)&(?:amp;)?uid=([0-9a-f-]{36}))"/gi)) {
      if (seen.has(m[3])) continue; seen.add(m[3]);
      let title = ""; try { title = decodeURIComponent(m[2].replace(/\+/g, " ")); } catch { continue; }
      const topics = localTopics(title), date = uuidDate(m[3]);
      if (!topics.length || !date) continue;
      out.push({ id: `DIPU-${m[3]}`, title, link: new URL(decode(m[1]), "https://www.dipujaen.es/").href, date, bulletin: "Jaén", source: "Diputación de Jaén", section: "Noticia provincial", scope: "Jaén", topics, important: /recaudaci|impuesto|tasa|ordenanza|subvenci|ayuda/.test(norm(title)) });
    }
    return out;
  }

  // ---------- Todo junto
  async function refresh() {
    const results = await Promise.allSettled([loadBoe(), loadBoja(), loadAyuntamiento(), loadDiputacion()]);
    results.forEach((r, i) => { if (r.status === "rejected") console.error("Novedades oficiales:", ["BOE", "BOJA", "Ayuntamiento", "Diputación"][i], r.reason?.message || r.reason); });
    persist();
    const limit = Date.now() - DAYS * 864e5, seen = new Set();
    const items = results.flatMap(r => r.status === "fulfilled" ? r.value : []).filter(item => item.title && Date.parse(item.date) >= limit && !seen.has(item.id) && seen.add(item.id))
      .sort((a, b) => b.date.localeCompare(a.date) || Number(b.important) - Number(a.important));
    if (!items.length && results.every(r => r.status === "rejected")) throw new Error("Sin novedades");
    return items.slice(0, MAX_ITEMS).map(item => ({ ...item, topic: item.topics[0], filters: [item.bulletin, item.scope, ...item.topics] }));
  }
  async function getNews(force = false) {
    if (!force && cache.expires > Date.now()) return cache.items;
    if (!running) running = refresh().then(items => { cache = { expires: Date.now() + 60 * 60 * 1000, items }; return items; }).finally(() => { running = null; });
    return running;
  }
  // Se prepara al arrancar para que la primera visita no espere a leer todos los boletines
  setTimeout(() => getNews().catch(() => {}), 5000);
  return { getNews };
};
