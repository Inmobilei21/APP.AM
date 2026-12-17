const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
require("./public/numeros.js"); // importes siempre con punto de miles: 1.234,56 €
const invoiceReader = require("./invoice-reader");

const root = path.join(__dirname, "public");
const types = { ".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webmanifest": "application/manifest+json; charset=utf-8", ".json": "application/json; charset=utf-8" };
const newsTopicsQuery = '(fiscal OR tributario OR impuestos OR AEAT OR "Agencia Tributaria" OR Hacienda OR IVA OR IRPF OR "Impuesto sobre Sociedades" OR ICAC OR "Seguridad Social" OR Sucesiones OR Donaciones OR Patrimonio OR "Transmisiones Patrimoniales" OR autonómico OR BOE) ("entrada en vigor" OR reforma OR modifica OR aprueba OR "nueva normativa" OR "nuevo procedimiento" OR "nuevas obligaciones" OR "nuevos plazos") when:60d';
const newsSourceGroups = [
  ["eleconomista.es", "expansion.com", "cincodias.elpais.com", "autonomosyemprendedor.es"],
  ["iberley.es", "noticias.juridicas.com", "legaltoday.com", "confilegal.com"],
  ["economistjurist.es", "elderecho.com", "diariojuridico.com", "fiscal-impuestos.com"],
  ["economistas.es", "aedaf.es", "agenciatributaria.gob.es", "boe.es"],
  ["juntadeandalucia.es", "andaluciatrade.es", "hacienda.gob.es", "seg-social.es"],
  ["europapress.es", "rtve.es", "elmundo.es", "abc.es"]
];
let newsCache = { expires: 0, articles: [] };

function decodeXml(value = "") {
  return value.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1").replace(/<[^>]+>/g, "").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").trim();
}
function xmlTag(item, tag) {
  const match = item.match(new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tag}>`, "i"));
  return decodeXml(match?.[1] || "");
}
function newsTopic(title) {
  if(/ICAC|cuentas? anuales?|contabilidad|contable/i.test(title)) return "Contabilidad e ICAC";
  if(/sucesiones|donaciones|patrimonio|transmisiones patrimoniales|\bITP\b|\bAJD\b|actos jur[ií]dicos|auton[oó]mic|Junta de|Generalitat|Xunta|Comunidad de Madrid|Andaluc[ií]a|Catalu|Valencian|Arag[oó]n|Castilla|Extremadura|Galicia|Murcia|Canarias|Baleares|Asturias|Cantabria|La Rioja|Navarra|Pa[ií]s Vasco|Diputaci[oó]n Foral|tributos cedidos/i.test(title)) return "Autonómicos";
  if(/IRPF|renta/i.test(title)) return "IRPF";
  if(/IVA/i.test(title)) return "IVA";
  if(/AEAT|Hacienda|Agencia Tributaria/i.test(title)) return "AEAT";
  return "Normativa fiscal";
}
function googleNewsArticleId(url) {
  try {
    const parsed = new URL(url);
    const match = parsed.pathname.match(/\/(?:rss\/)?articles\/([^/?]+)/i);
    return match?.[1] || "";
  } catch { return ""; }
}
function tagAttribute(tag, name) {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return decodeXml(tag.match(new RegExp(`${escaped}=["']([^"']+)["']`, "i"))?.[1] || "");
}
async function originalArticleUrl(url) {
  const articleId = googleNewsArticleId(url);
  if (!articleId) return url;
  try {
    const page = await fetch(url, { headers: { "User-Agent": "Mozilla/5.0 APP-AM/1.0" }, signal: AbortSignal.timeout(6000) });
    const html = await page.text();
    const escapedId = articleId.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const tag = html.match(new RegExp(`<[^>]+data-n-a-id=["']${escapedId}["'][^>]*>`, "i"))?.[0] || "";
    const signature = tagAttribute(tag, "data-n-a-sg");
    const timestamp = Number(tagAttribute(tag, "data-n-a-ts"));
    if (!signature || !timestamp) return url;
    const request = ["garturlreq", [["X", "X", ["X", "X"], null, null, 1, 1, "ES:es", null, 1, null, null, null, null, null, 0, 1], "X", "X", 1, [1, 1, 1], 1, 1, null, 0, 0, null, 0], articleId, timestamp, signature];
    const body = new URLSearchParams({ "f.req": JSON.stringify([[["Fbv4je", JSON.stringify(request)]]]) }).toString();
    const response = await fetch("https://news.google.com/_/DotsSplashUi/data/batchexecute", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8", "User-Agent": "Mozilla/5.0 APP-AM/1.0" },
      body,
      signal: AbortSignal.timeout(6000)
    });
    const raw = await response.text();
    const jsonStart = raw.indexOf("[[");
    if (jsonStart < 0) return url;
    const result = JSON.parse(JSON.parse(raw.slice(jsonStart))[0][2]);
    return /^https?:\/\//i.test(result?.[1]) ? result[1] : url;
  } catch { return url; }
}
async function articleMetadata(url) {
  const link = await originalArticleUrl(url);
  try {
    const response = await fetch(link, { redirect: "follow", headers: { "User-Agent": "Mozilla/5.0 APP-AM/1.0" }, signal: AbortSignal.timeout(6000) });
    const html = await response.text();
    const first = html.match(/<meta[^>]+(?:property|name)=["']og:image["'][^>]+content=["']([^"']+)/i);
    const second = html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["']og:image["']/i);
    const image = decodeXml(first?.[1] || second?.[1] || "");
    const isGooglePlaceholder = /(?:news\.google|googleusercontent|gstatic|google\.com)/i.test(image);
    return { link, image: /^https?:\/\//i.test(image) && !isGooglePlaceholder ? image : "" };
  } catch { return { link, image: "" }; }
}
async function fetchNewsFeed(domains) {
  const sources = domains.map(domain => `site:${domain}`).join(" OR ");
  const query = `${newsTopicsQuery} (${sources})`;
  const url = `https://news.google.com/rss/search?q=${encodeURIComponent(query)}&hl=es&gl=ES&ceid=ES:es`;
  const response = await fetch(url, { headers: { "User-Agent": "Mozilla/5.0 APP-AM/1.0" }, signal: AbortSignal.timeout(20000) });
  if (!response.ok) throw new Error("News source unavailable");
  const xml = await response.text();
  return [...xml.matchAll(/<item>([\s\S]*?)<\/item>/gi)].map(match => {
    const item = match[1], title = xmlTag(item, "title"), source = xmlTag(item, "source");
    const escapedSource = source.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return { title: title.replace(new RegExp(`\\s+-\\s+${escapedSource}$`, "i"), ""), link: xmlTag(item, "link"), source, date: xmlTag(item, "pubDate"), topic: newsTopic(title) };
  }).filter(article => article.title && article.link);
}

function isRegulatoryNews(article){
  const title=String(article.title||"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase();
  const subject=/\b(fiscal|tributari\w*|impuest\w*|iva|irpf|aeat|hacienda|icac|verifactu|cotizaci\w*|seguridad social|factura\w*|contab\w*|cuentas anuales|recaudaci\w*|declaraci\w*)\b/.test(title);
  const change=/\b(reforma\w*|modific\w*|aprueb\w*|aprobad\w*|decreto\w*|ley|reglament\w*|normativ\w*|novedad\w*|prorrog\w*|ampli\w*|cambi\w*|obligacion\w*|resolucion\w*|instruccion\w*)\b|entra\w* en vigor|nuevo\w* (plazo\w*|procedimiento\w*|modelo\w*|criterio\w*|requisito\w*|sistema\w*)/.test(title);
  const noise=/\b(opinion|entrevista|patrocinad\w*|cotiza en bolsa|beneficios record)\b/.test(title);
  const extranjero=/\b(mexic\w*|cdmx|colombi\w*|bogota|medellin|dian|argentin\w*|buenos aires|afip|arca|chile\w*|santiago de chile|peru\w*|lima|sunat|ecuador\w*|venezol\w*|venezuela|uruguay\w*|paraguay\w*|bolivia\w*|guatemal\w*|costa rica|panama\w*|honduras|salvador\w*|nicaragu\w*|dominican\w*|puerto rico|cuba\w*|latinoameric\w*|iberoameric\w*|estados unidos|eeuu|ee\.uu|irs|reino unido|portugal|francia|italia|alemania|pesos?|sat|cfdi|isr|uvt|soles)\b/.test(title+" "+String(article.source||"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase())||/\.(mx|co|ar|cl|pe|ec|ve|uy|py|bo|gt|cr|pa|hn|sv|ni|do|us)(\/|$)|\/(america|latam|mexico|colombia|argentina)\//i.test(String(article.link||""));
  const date=Date.parse(article.date);
  return subject&&change&&!noise&&!extranjero&&Number.isFinite(date)&&date<=Date.now()+86400000&&date>=Date.now()-60*86400000;
}

async function getNews(force = false) {
  if (!force && newsCache.expires > Date.now()) return newsCache.articles;
  const results = await Promise.allSettled(newsSourceGroups.map(fetchNewsFeed));
  const combined = results.flatMap(result => result.status === "fulfilled" ? result.value : []);
  if (!combined.length) throw new Error("News unavailable");
  const seen = new Set();
  const articles = combined.filter(isRegulatoryNews).sort((a,b) => new Date(b.date) - new Date(a.date)).filter(article => {
    const key = article.title.toLocaleLowerCase("es").replace(/\s+/g, " ").trim();
    if (seen.has(key)) return false;
    seen.add(key);return true;
  }).slice(0, 26);
  const enriched = (await Promise.all(articles.map(async article => ({ ...article, ...await articleMetadata(article.link) })))).filter(article => {
    // Fuera las ediciones de otros países (dominios .mx, .co, .ar…) una vez conocido el enlace real
    let host = "";try { host = new URL(article.link).hostname; } catch {}
    return !/\.(mx|co|ar|cl|pe|ec|ve|uy|py|bo|gt|cr|pa|hn|sv|ni|do|us)$/i.test(host) && !/\/(america|latam|mexico|colombia|argentina)\//i.test(article.link);
  }).slice(0, 18);
  newsCache = { expires: Date.now() + 30 * 60 * 1000, articles: enriched };
  return enriched;
}

function passwordMatches(candidate) {
  const expected = process.env.RECORDS_PASSWORD || "1234";
  if (typeof candidate !== "string") return false;
  const left = Buffer.from(candidate), right = Buffer.from(expected);
  return left.length === right.length && crypto.timingSafeEqual(left, right);
}

function readJson(req, limit = 4096) {
  return new Promise((resolve, reject) => {
    let body = "";
    req.on("data", chunk => { body += chunk;if (body.length > limit) reject(new Error("Payload too large")); });
    req.on("end", () => { try { resolve(Object.assign(JSON.parse(body || "{}"), req.ppForzar || {})); } catch (error) { reject(error); } });
    req.on("error", reject);
  });
}
function readBuffer(req, limit = 100 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];let size = 0;
    req.on("data", chunk => { size += chunk.length;if (size > limit) { reject(new Error("Archivo demasiado grande"));req.destroy();return; }chunks.push(chunk); });
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

const team = [
  { id: "manuel", name: "Manuel Molinero", role: "admin" },
  { id: "alvaro", name: "Álvaro Molinero", role: "admin" },
  { id: "francisco", name: "Francisco Molinero", role: "user" },
  { id: "araceli", name: "Araceli Frías", role: "user" },
  { id: "jesus", name: "Jesús Carratalá", role: "user" }
];
const dataDirectory = process.env.DATA_DIR || (fs.existsSync("/data") ? "/data" : path.join(__dirname, ".data"));
const usersFile = path.join(dataDirectory, "users.json");
const sessionsFile = path.join(dataDirectory, "sessions.json");
const messagesFile = path.join(dataDirectory, "messages.json");
const tasksFile = path.join(dataDirectory, "tasks.json");
const billingFile = path.join(dataDirectory, "billing.json");
const billingReadsFile = path.join(dataDirectory, "billing-reads.json");
const sessionDuration = 30 * 24 * 60 * 60 * 1000;
const applicationVersion = process.env.RAILWAY_GIT_COMMIT_SHA || process.env.RAILWAY_DEPLOYMENT_ID || "local";
const sessions = new Map();

function loadUsers() {
  try {
    const saved = JSON.parse(fs.readFileSync(usersFile, "utf8"));
    return team.map(member => ({ ...(saved.find(user => user.id === member.id) || {}), ...member }));
  } catch { return team.map(member => ({ ...member, salt: "", passwordHash: "" })); }
}
function saveUsers(users) {
  fs.mkdirSync(dataDirectory, { recursive: true });
  const temporary = `${usersFile}.tmp`;
  fs.writeFileSync(temporary, JSON.stringify(users, null, 2), { mode: 0o600 });
  fs.renameSync(temporary, usersFile);
}
function loadSessions() {
  try {
    const saved = JSON.parse(fs.readFileSync(sessionsFile, "utf8"));
    for (const [token, session] of Object.entries(saved)) {
      if (session?.userId && Number(session.expires) > Date.now()) sessions.set(token, session);
    }
  } catch {}
}
function saveSessions() {
  fs.mkdirSync(dataDirectory, { recursive: true });
  const active = Object.fromEntries([...sessions].filter(([, session]) => Number(session.expires) > Date.now()));
  const temporary = `${sessionsFile}.tmp`;
  fs.writeFileSync(temporary, JSON.stringify(active, null, 2), { mode: 0o600 });
  fs.renameSync(temporary, sessionsFile);
}
function createSession(userId) {
  const token = crypto.randomBytes(32).toString("hex");
  sessions.set(token, { userId, expires: Date.now() + sessionDuration });
  saveSessions();
  return token;
}
loadSessions();
function hashPassword(password, salt = crypto.randomBytes(16).toString("hex")) {
  return { salt, passwordHash: crypto.scryptSync(password, salt, 64).toString("hex") };
}
function secureEqual(left, right) {
  const a = Buffer.from(left || "", "hex"), b = Buffer.from(right || "", "hex");
  return a.length === b.length && a.length > 0 && crypto.timingSafeEqual(a, b);
}
function cookieValue(req, name) {
  const item = (req.headers.cookie || "").split(";").map(value => value.trim()).find(value => value.startsWith(`${name}=`));
  return item ? decodeURIComponent(item.slice(name.length + 1)) : "";
}
function currentUser(req) {
  if (req.ppCliente) return req.ppCliente;
  const token = cookieValue(req, "app_am_session"), session = sessions.get(token);
  if (!session) return null;
  if (session.expires < Date.now()) { sessions.delete(token);saveSessions();return null; }
  return loadUsers().find(user => user.id === session.userId) || null;
}
function publicUser(user) { return { id: user.id, name: user.name, role: user.role, passwordSet: Boolean(user.passwordHash) }; }
function json(res, status, body, headers = {}) {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...headers });
  res.end(JSON.stringify(body));
}
const loginFailures = new Map();
function validPassword(password) { return typeof password === "string" && password.length >= 4 && password.length <= 128; }
function loadCollection(file) {
  try { const saved = JSON.parse(fs.readFileSync(file, "utf8"));return Array.isArray(saved) ? saved : []; }
  catch { return []; }
}
function saveCollection(file, records) {
  fs.mkdirSync(dataDirectory, { recursive: true });
  const temporary = `${file}.tmp`;
  fs.writeFileSync(temporary, JSON.stringify(records, null, 2), { mode: 0o600 });
  fs.renameSync(temporary, file);
}
function teamMember(value) {
  const key = String(value || "").trim().toLocaleLowerCase("es");
  return team.find(member => member.id === key || member.name.toLocaleLowerCase("es") === key) || null;
}
function clientChatParticipant(value) {
  const id = cleanText(value, 180);
  if (!id.startsWith("client:") || id.length <= 7) return null;
  return { id, name: id.slice(7), role: "client" };
}
function chatParticipant(value) { return teamMember(value) || clientChatParticipant(value); }
function cleanText(value, maximum = 500) { return String(value || "").trim().slice(0, maximum); }

const webdavBaseUrl = (process.env.WEBDAV_URL || "https://servidor.asesoriamolinero.es").replace(/\/+$/, "");
const webdavRoot = "/" + String(process.env.WEBDAV_ROOT || "APP_AM_PRUEBAS").split("/").filter(Boolean).map(encodeURIComponent).join("/");
const webdavProperties = '<?xml version="1.0" encoding="utf-8"?><d:propfind xmlns:d="DAV:"><d:prop><d:resourcetype/><d:getcontentlength/><d:getcontenttype/><d:getlastmodified/></d:prop></d:propfind>';
const metadataFile = path.join(dataDirectory, "app-metadata.json");
// Control de declaraciones compartido: { clave: { data, updatedAt, updatedBy } }
const declarationsFile = path.join(dataDirectory, "declaraciones.json");
const DECLARATION_KEY = /^app-am-declaration-[^\n]{1,300}$/;
function loadDeclarations() {
  try { const saved = JSON.parse(fs.readFileSync(declarationsFile, "utf8")); return saved && typeof saved === "object" && !Array.isArray(saved) ? saved : {}; }
  catch { return {}; }
}

// Incidencias de la revisión automática del cierre anual → una tarea para el encargado del cliente que las engloba.
// Se crea al haber incidencias pendientes, se actualiza con cada revisión y se da por finalizada cuando no queda ninguna.
function syncAnnualReviewTask(year, clientKey, state, user) {
  const run = Array.isArray(state.autoReviews) ? state.autoReviews[state.autoReviews.length - 1] : null;
  const groups = (run?.results || []).map(result => ({ task: cleanText(result.task, 160), items: (result.incidents || []).filter(item => item && !item.done && !item.warning) })).filter(group => group.items.length);
  const pending = groups.reduce((sum, group) => sum + group.items.length, 0);
  const taskId = `annual-review-${year}-${String(clientKey).normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 100)}`;
  if (!clientIsLegalEntity(clientKey)) return purgeNonLegalAnnualTasks();
  const tasks = loadCollection(tasksFile), index = tasks.findIndex(task => task.id === taskId), existing = tasks[index];
  if (!pending && !existing) return;
  const meta = loadMetadata().clients.find(item => (item.id || item.name) === clientKey || item.name === clientKey);
  const clientName = meta?.name || clientKey;
  const assigned = teamMember(meta?.manager) || teamMember(existing?.assignedId) || teamMember(user.id);
  if (!assigned) return;
  // Solo el encabezado: cierre anual y empresa (el detalle de las incidencias está en la revisión del cierre)
  const description = `Cierres anuales ${year} · ${clientName}`;
  const status = !pending ? "done" : existing?.status === "progress" ? "progress" : "pending";
  if (existing && existing.description === description && existing.status === status && existing.assignedId === assigned.id) return;
  const now = new Date(), due = new Date(now.getTime() + 15 * 864e5).toISOString().slice(0, 10);
  const task = { ...(existing || { id: taskId, startDate: now.toISOString(), finalDate: due, creatorId: user.id }), client: clientName, assignedId: assigned.id, assigned: assigned.name, concept: "Cuentas Anuales", customConcept: `Incidencias del cierre anual ${year}`, description, status, sourceType: "annualAutoReview", sourceClientId: clientKey, sourceYear: Number(year), updatedAt: now.toISOString() };
  if (index >= 0) tasks[index] = task; else tasks.push(task);
  saveCollection(tasksFile, tasks);
}

// Cierres anuales solo para personas jurídicas: «Tipo de persona» del perfil del cliente; si falta, el NIF
// (los de persona física empiezan por número o por X, Y, Z, K, L o M). Igual que en la tabla de la app.
function clientIsLegalEntity(clientKey, clients = loadMetadata().clients) {
  const meta = clients.find(item => (item.id || item.name) === clientKey || item.name === clientKey);
  if (!meta) return true;
  if (meta.personType === "juridica") return true;
  if (meta.personType === "fisica") return false;
  return /^[ABCDEFGHJNPQRSUVW]\d{7}[0-9A-J]$/.test(String(meta.cif || "").toUpperCase().replace(/[^0-9A-Z]/g, ""));
}
const ANNUAL_TASK_TYPES = new Set(["annualAutoReview", "annualCorrection"]);
// Quita las tareas del cierre anual (incidencias y correcciones) de los clientes que no son personas jurídicas
function purgeNonLegalAnnualTasks() {
  const clients = loadMetadata().clients, tasks = loadCollection(tasksFile);
  const kept = tasks.filter(task => !ANNUAL_TASK_TYPES.has(task.sourceType) || clientIsLegalEntity(task.sourceClientId || task.client, clients));
  if (kept.length !== tasks.length) saveCollection(tasksFile, kept);
}
try { purgeNonLegalAnnualTasks(); } catch {}

// Tareas de incidencias creadas antes con todo el desglose: se dejan solo con el encabezado
try {
  const tasks = loadCollection(tasksFile); let changed = false;
  for (const task of tasks) if (task.sourceType === "annualAutoReview" && /\n/.test(task.description || "")) { task.description = String(task.description).split("\n")[0]; changed = true; }
  if (changed) saveCollection(tasksFile, tasks);
} catch {}

// ---------- Tipo de cuentas anuales y memoria
const ccaaTipo = require("./ccaa-tipo");
async function magnitudesResponse(client, year) {
  const mags = await amcomta.magnitudesOf(client);
  const n = year || mags.ejercicio || new Date().getFullYear();
  const años = [n - 2, n - 1, n].map(String).map(y => {
    const auto = mags.auto[y] || {}, manual = mags.manual[y] || {}, row = { year: y, fuente: {} };
    for (const f of ["activo", "cifra", "trabajadores"]) {
      if (manual[f] !== undefined) { row[f] = manual[f]; row.fuente[f] = "manual"; }
      else if (auto[f] !== undefined && auto[f] !== null) { row[f] = auto[f]; row.fuente[f] = auto.desdeApertura ? "apertura" : "amcomta"; }
      else row[f] = null;
    }
    row.incompleto = auto.completo === false;
    return row;
  });
  const years = Object.fromEntries(años.map(r => [r.year, r]));
  const meta = loadMetadata().clients.find(c => (c.id || c.name) === client || c.name === client) || {};
  return { client, connected: mags.connected, ejercicio: n, años, ...ccaaTipo.classify(years, n), años, tipoManual: meta.annualAccountsType || "", tipos: ccaaTipo.TYPES, limites: ccaaTipo.LIMITS };
}
const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
let spainLocations = null;
function provinceName(code) {
  if (!code) return "";
  try {
    if (!spainLocations) { const source = fs.readFileSync(path.join(root, "spain-locations.js"), "utf8"); spainLocations = JSON.parse(source.slice(source.indexOf("{"), source.lastIndexOf("}") + 1)); }
    return spainLocations[code]?.name || String(code);
  } catch { return String(code); }
}
const annualAttachmentsFile = () => path.join(dataDirectory, "cierres-adjuntos.json");
function loadAnnualAttachments() { try { const v = JSON.parse(fs.readFileSync(annualAttachmentsFile(), "utf8")); return v && typeof v === "object" ? v : {}; } catch { return {}; } }
async function buildMemoria(client, year) {
  const JSZip = require("jszip");
  const meta = loadMetadata().clients.find(c => (c.id || c.name) === client || c.name === client) || { name: client };
  const address = meta.commercialRegistry?.registeredAddress || {}, provincia = provinceName(address.province);
  let state = {};try { state = JSON.parse(fs.readFileSync(path.join(dataDirectory, "cierres-anuales.json"), "utf8"))?.[year]?.[meta.id || meta.name] || {}; } catch {}
  const longDate = iso => { const [y, m, d] = String(iso || "").split("-").map(Number); return d ? `${d} de ${MESES[m - 1]} de ${y}` : ""; };
  const organos = { "administrador único": "El Administrador Único", "administradores mancomunados": "Los Administradores Mancomunados", "administradores solidarios": "Los Administradores Solidarios", "consejo de administración": "El Consejo de Administración" };
  const type = String(meta.administrationType || "").trim(), admins = String(meta.administrators || "").split(/\s*(?:[,;]|\sy\s)\s*/).filter(Boolean);
  const fields = {
    EJERCICIO: String(year), EJERCICIO_ANTERIOR: String(year - 1), DENOMINACION: meta.name || client, CIF: meta.cif || "",
    FECHA_CONSTITUCION: longDate(meta.constitutionDate), DOMICILIO: [address.address, [address.postalCode, address.municipality].filter(Boolean).join(" "), provincia && provincia !== address.municipality ? `(${provincia})` : ""].filter(Boolean).join(", ").replace(/, \(/, " ("),
    OBJETO_SOCIAL: meta.corporatePurpose || "", REGISTRO: provincia, TOMO: "", FOLIO: "", HOJA: "",
    LOCALIDAD: address.municipality || "", FECHA_FORMULACION: longDate(state.formulationDate),
    ORGANO_ADMINISTRACION: organos[type.toLocaleLowerCase("es")] || type || "El órgano de administración",
    FIRMAS: admins.length ? admins.map(name => `Fdo.: ${name}`).join("          ") : "Fdo.: "
  };
  const BLANK = "……………………";
  const xmlEscape = v => String(v).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const zip = await JSZip.loadAsync(fs.readFileSync(path.join(__dirname, "plantillas", "memoria-pymes.docx")));
  for (const name of Object.keys(zip.files).filter(n => /^word\/(document|header\d*|footer\d*)\.xml$/.test(n))) {
    const xml = await zip.file(name).async("string");
    zip.file(name, xml.replace(/\{\{([A-Z_]+)\}\}/g, (m, key) => xmlEscape(fields[key] || BLANK)));
  }
  const buffer = await zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
  return { buffer, filename: `MEMORIA ${year} ${meta.name || client}.docx` };
}

function requireUser(req, res) {
  const user = currentUser(req);
  if (!user) json(res, 401, { error: "La sesión ha caducado." });
  return user;
}
function cleanDavPath(value = "") {
  const parts = String(value).split("/").filter(Boolean).map(part => decodeURIComponent(part));
  if (parts.some(part => part === "." || part === ".." || part.includes("\\") || part.includes("\0"))) throw new Error("Ruta no válida");
  return parts;
}
function davUrl(value = "") {
  const suffix = cleanDavPath(value).map(encodeURIComponent).join("/");
  return `${webdavBaseUrl}${webdavRoot}${suffix ? "/" + suffix : ""}`;
}
function davHeaders(extra = {}) {
  const username = process.env.WEBDAV_USERNAME || "", password = process.env.WEBDAV_PASSWORD || "";
  return { Authorization: `Basic ${Buffer.from(`${username}:${password}`).toString("base64")}`, ...extra };
}
async function davRequest(value, options = {}) {
  if (!process.env.WEBDAV_USERNAME || !process.env.WEBDAV_PASSWORD) {
    const error = new Error("Faltan las credenciales WebDAV en Railway.");error.status = 503;throw error;
  }
  const response = await fetch(davUrl(value), { ...options, headers: davHeaders(options.headers || {}), redirect: "manual", signal: AbortSignal.timeout(20000) });
  if (!response.ok && ![207, 201, 204].includes(response.status)) {
    const error = new Error(response.status === 401 ? "Las credenciales WebDAV no son correctas." : `El servidor WebDAV respondió ${response.status}.`);
    error.status = response.status === 401 ? 502 : response.status;throw error;
  }
  return response;
}
function xmlDecode(value = "") {
  return value.replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'");
}
function xmlValue(block, name) {
  return xmlDecode(block.match(new RegExp(`<(?:[^:>]+:)?${name}[^>]*>([\\s\\S]*?)<\\/(?:[^:>]+:)?${name}>`, "i"))?.[1] || "").trim();
}
const webdavPdfCache = new Map();
async function listDavPdfs(rootPath) {
  const files = [], queue = [{ path: rootPath, rel: "", depth: 0 }];
  const join = (parent, name) => [parent, name].filter(Boolean).join("/");
  async function visit(item) {
    const response = await davRequest(item.path, { method: "PROPFIND", headers: { Depth: "1", "Content-Type": "application/xml" }, body: webdavProperties });
    for (const entry of parseDavEntries(await response.text(), item.path)) {
      const path = join(item.path, entry.name), rel = join(item.rel, entry.name);
      if (entry.kind === "directory") { if (item.depth < 6) queue.push({ path, rel, depth: item.depth + 1 }); }
      else if (/\.pdf$/i.test(entry.name)) files.push({ path, rel, name: entry.name, modified: entry.modified });
    }
  }
  // Hasta 8 carpetas a la vez.
  const running = new Set();
  while (queue.length || running.size) {
    while (queue.length && running.size < 8) { const task = visit(queue.shift()).catch(() => {}).finally(() => running.delete(task));running.add(task); }
    if (running.size) await Promise.race(running);
  }
  return files;
}
// Aviso de cambios para que la app se actualice sola: cada escritura sube la revisión de su apartado y la app la
// consulta cada pocos segundos (GET /api/changes). Las carpetas de declaraciones que se están usando se revisan cada
// 3 minutos por si alguien añade un PDF directamente en el servidor, sin pasar por la app.
const changes = { rev: 1, areas: {} };
let connectorStatus = { visto: "", version: "", bases: [] };
function markChanged(area) { changes.rev++;changes.areas[area] = changes.rev;if (area === "archivos") webdavPdfCache.clear(); }
const pdfWatch = new Map();
const pdfSignature = files => files.map(file => `${file.path}|${file.modified || ""}`).sort().join("\n");
setInterval(async () => {
  for (const [davPath, watch] of pdfWatch) {
    if (Date.now() - watch.used > 30 * 60 * 1000) { pdfWatch.delete(davPath);continue; }
    try {
      const files = await listDavPdfs(davPath), signature = pdfSignature(files);
      if (watch.signature && signature !== watch.signature) { markChanged("archivos");webdavPdfCache.set(davPath, { files, at: Date.now() }); }
      watch.signature = signature;
    } catch {}
  }
}, 3 * 60 * 1000).unref();
function parseDavEntries(xml, requestedPath) {
  const requestedParts = cleanDavPath(requestedPath), requestedName = requestedParts.at(-1) || decodeURIComponent(webdavRoot.split("/").at(-1));
  const blocks = [...xml.matchAll(/<(?:[^:>]+:)?response\b[^>]*>([\s\S]*?)<\/(?:[^:>]+:)?response>/gi)].map(match => match[1]);
  const entries = blocks.map(block => {
    const href = xmlValue(block, "href");
    let pathname = "";try { pathname = decodeURIComponent(new URL(href, webdavBaseUrl).pathname.replace(/\/+$/, "")); } catch { pathname = decodeURIComponent(href.replace(/\/+$/, "")); }
    const name = pathname.split("/").filter(Boolean).at(-1) || requestedName;
    const directory = /<(?:[^:>]+:)?collection\b/i.test(block);
    return { name, kind: directory ? "directory" : "file", size: Number(xmlValue(block, "getcontentlength")) || 0, type: xmlValue(block, "getcontenttype"), modified: xmlValue(block, "getlastmodified") };
  });
  return entries.filter((entry, index) => !(index === 0 && entry.name === requestedName));
}
function loadMetadata() {
  try { const saved = JSON.parse(fs.readFileSync(metadataFile, "utf8"));return { clients: saved.clients || [], signatures: saved.signatures || [] }; }
  catch { return { clients: [], signatures: [] }; }
}
// Las fichas de clientes se identifican por el nombre de su carpeta en CLIENTES del servidor.
// Una ficha con otro nombre que corresponde a una carpeta (mismo nombre sin puntos ni "S.L." o mismo CIF)
// se renombra a la carpeta o, si la carpeta ya tiene ficha, se fusiona con ella y se borra.
const clientFolderKey = value => String(value || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().replace(/[^A-Z0-9]+/g, " ")
  .replace(/\b(SOCIEDAD LIMITADA PROFESIONAL|SOCIEDAD LIMITADA LABORAL|SOCIEDAD LIMITADA UNIPERSONAL|SOCIEDAD LIMITADA|SOCIEDAD ANONIMA|S L P|S L L|S L U|S A U|S L|S A|SLP|SLL|SLU|SAU|SL|SA|C B|CB|S C|SC|SCOOP)\b/g, " ").replace(/\s+/g, "");
const clientCif = value => String(value || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
const isEmptyValue = value => value === undefined || value === null || value === "" || (Array.isArray(value) && !value.length) || (typeof value === "object" && !Array.isArray(value) && !Object.keys(value).length);
function reconcileClientsWithFolders(metadata, folders) {
  const folderSet = new Set(folders), keyed = new Map();
  for (const folder of folders) { const key = clientFolderKey(folder); keyed.set(key, keyed.has(key) ? null : folder); }
  const byFolder = new Map(), others = [], changes = [];
  for (const client of metadata.clients) {
    if (client && folderSet.has(client.id) && !byFolder.has(client.id)) byFolder.set(client.id, client);else others.push(client);
  }
  const kept = [];
  for (const client of others) {
    const identity = client?.id || client?.name || "", cif = clientCif(client?.cif);
    let folder = keyed.get(clientFolderKey(identity)) || keyed.get(clientFolderKey(client?.name)) || null;
    if (!folder && cif) folder = [...byFolder.entries()].find(([, record]) => clientCif(record.cif) === cif)?.[0] || null;
    if (!folder) { kept.push(client); continue; }
    const target = byFolder.get(folder);
    if (target) {
      for (const [key, value] of Object.entries(client)) if (!["id", "name"].includes(key) && isEmptyValue(target[key]) && !isEmptyValue(value)) target[key] = value;
      changes.push(`"${identity}" fusionada con la carpeta "${folder}" y borrada`);
    } else {
      byFolder.set(folder, { ...client, id: folder, name: folder });
      changes.push(`"${identity}" renombrada a la carpeta "${folder}"`);
    }
    for (const signature of metadata.signatures) if (signature.client === identity) signature.client = folder;
  }
  metadata.clients = [...byFolder.values(), ...kept];
  return changes;
}
let clientFolderSync = { at: 0, running: null };
function syncClientsWithFolders() {
  if (clientFolderSync.running) return clientFolderSync.running;
  if (Date.now() - clientFolderSync.at < 5 * 60 * 1000 || !process.env.WEBDAV_USERNAME) return Promise.resolve();
  clientFolderSync.running = davRequest("CLIENTES", { method: "PROPFIND", headers: { Depth: "1", "Content-Type": "application/xml" }, body: webdavProperties })
    .then(async response => {
      const folders = parseDavEntries(await response.text(), "CLIENTES").filter(entry => entry.kind === "directory").map(entry => entry.name);
      clientFolderSync.at = Date.now();
      if (!folders.length) return;
      const metadata = loadMetadata(), changes = reconcileClientsWithFolders(metadata, folders);
      if (changes.length) { saveMetadata(metadata); console.log("Fichas de clientes unificadas con sus carpetas:", changes.join("; ")); }
    })
    .catch(error => console.error("No se pudieron comparar las fichas con las carpetas de clientes:", error.message))
    .finally(() => { clientFolderSync.running = null; });
  return clientFolderSync.running;
}
function saveMetadata(data) {
  fs.mkdirSync(dataDirectory, { recursive: true });
  const temporary = `${metadataFile}.tmp`;fs.writeFileSync(temporary, JSON.stringify(data, null, 2), { mode: 0o600 });fs.renameSync(temporary, metadataFile);
}


function signatureDaysUntilExpiry(value) {
  const match = String(value || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return null;
  const now = new Date(), today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  return Math.round((Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])) - today) / 86400000);
}
function signatureRenewalTaskId(signature) {
  const source = String(signature.id || signature.document || signature.client || "") + "|" + String(signature.expiry || "");
  return "signature-renewal-" + crypto.createHash("sha1").update(source).digest("hex").slice(0, 20);
}
function reconcileUrgentSignatureTasks() {
  const signatures = loadMetadata().signatures || [], tasks = loadCollection(tasksFile);
  let changed = false;
  const renewalOwner = teamMember("alvaro");
  for (const task of tasks) {
    if (task.sourceType === "signatureRenewal" && (task.assignedId !== renewalOwner.id || task.assigned !== renewalOwner.name)) {
      task.assignedId = renewalOwner.id;task.assigned = renewalOwner.name;task.updatedAt = new Date().toISOString();changed = true;
    }
  }
  for (const signature of signatures) {
    const expiry = cleanText(signature.expiry, 10), days = signatureDaysUntilExpiry(expiry);
    if (!signature.client || days === null) continue;
    const currentSource = String(signature.id || signature.document || signature.client);
    for (const task of tasks) {
      if (task.sourceType === "signatureRenewal" && task.sourceSignatureId === currentSource && task.sourceSignatureExpiry !== expiry && task.status !== "done") {
        task.status = "done";task.completedAt = new Date().toISOString();task.completedBy = "Sistema";changed = true;
      }
    }
    if (days < 0 || days > 10) continue;
    const id = signatureRenewalTaskId(signature);
    if (tasks.some(task => task.id === id)) continue;
    const assigned = teamMember("alvaro");
    tasks.push({
      id,
      client: cleanText(signature.client, 180),
      assignedId: assigned.id,
      assigned: assigned.name,
      creatorId: "system",
      concept: "Firmas digitales",
      customConcept: "Renovar firma digital",
      description: "Renovar la firma digital de " + cleanText(signature.client, 180) + " antes de su caducidad (" + expiry.split("-").reverse().join("/") + ").",
      startDate: new Date().toISOString(),
      finalDate: expiry,
      status: "pending",
      sourceType: "signatureRenewal",
      sourceSignatureId: currentSource,
      sourceSignatureExpiry: expiry,
      updatedAt: new Date().toISOString()
    });
    changed = true;
  }
  if (changed) saveCollection(tasksFile, tasks);
  return tasks;
}
const appIcon = Buffer.from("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", "base64");

reconcileUrgentSignatureTasks();
setInterval(reconcileUrgentSignatureTasks, 60 * 60 * 1000).unref();

const amcomta = require("./amcomta")({ dataDirectory });
const boletines = require("./boletines")({ dataDirectory });
const push = require("./push")({ dataDirectory, json, readJson, requireUser });
const adminIds = (except) => loadUsers().filter(item => item.role === "admin" && item.id !== except).map(item => item.id);
const preview = text => String(text || "").replace(/\s+/g, " ").trim().slice(0, 140);
// ---- Avisos a su hora (tareas con «Avisarme» y recordatorios del calendario con hora) ----
const calendarFile = path.join(dataDirectory, "calendario.json"), remindersSentFile = path.join(dataDirectory, "avisos-enviados.json");
// Fecha y hora de Madrid («2026-10-30», «12:00») → instante exacto, con horario de verano incluido.
function madridTime(date, time) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(date || "")), t = /^(\d{2}):(\d{2})$/.exec(String(time || ""));
  if (!m || !t) return NaN;
  const wanted = Date.UTC(+m[1], +m[2] - 1, +m[3], +t[1], +t[2]);
  const offset = instant => { const p = Object.fromEntries(new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Madrid", hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }).formatToParts(instant).map(x => [x.type, x.value])); return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute) - instant; };
  let instant = wanted - offset(wanted); instant = wanted - offset(instant); return instant;
}
function checkReminders() {
  try {
    const now = Date.now(), sent = new Map(loadCollection(remindersSentFile).map(item => [item.key, item.at])), due = [];
    for (const task of loadCollection(tasksFile)) {
      if (!task?.remindAt || task.status === "done" || !task.assignedId) continue;
      const [date, time] = String(task.remindAt).split("T"), at = madridTime(date, time);
      due.push({ key: `tarea:${task.id}:${task.remindAt}`, at, users: [task.assignedId], title: `⏰ ${task.client || "Tarea"}`, body: task.description || task.workTitle || task.customConcept || "Tienes un aviso de esta tarea", url: "/#ir=tareas", tag: `aviso-${task.id}` });
    }
    const everyone = loadUsers().map(item => item.id);
    for (const item of loadCollection(calendarFile)) {
      if (!item?.time || !item.date) continue;
      const at = madridTime(item.date, item.time), member = item.assigned ? teamMember(item.assigned) : null;
      due.push({ key: `agenda:${item.id}:${item.date}T${item.time}`, at, users: member ? [member.id] : everyone, title: `⏰ ${item.title || "Recordatorio"}`, body: [item.time, item.notes].filter(Boolean).join(" · ") || "Recordatorio del calendario", url: "/#ir=calendario", tag: `agenda-${item.id}` });
    }
    let changed = false;
    for (const item of due) {
      if (!Number.isFinite(item.at) || item.at > now || now - item.at > 15 * 60 * 1000 || sent.has(item.key)) continue;
      push.notify(item.users, "recordatorios", { title: item.title, body: preview(item.body), url: item.url, tag: item.tag });
      sent.set(item.key, now); changed = true;
    }
    if (changed) saveCollection(remindersSentFile, [...sent].filter(([, at]) => now - at < 7 * 864e5).map(([key, at]) => ({ key, at })));
  } catch (error) { console.error("Avisos:", error.message); }
}
setInterval(checkReminders, 30 * 1000).unref?.();
// Cada mañana laborable a las 9:00 (hora de Madrid), aviso al móvil de cada persona con sus tareas que vencen hoy,
// mañana o están atrasadas.
function checkDueTasks() {
  try {
    const parts = Object.fromEntries(new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Madrid", hourCycle: "h23", weekday: "short", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }).formatToParts(new Date()).map(x => [x.type, x.value]));
    if (["Sat", "Sun"].includes(parts.weekday) || Number(parts.hour) < 9 || Number(parts.hour) >= 12) return;
    const today = `${parts.year}-${parts.month}-${parts.day}`, next = new Date(Date.UTC(+parts.year, +parts.month - 1, +parts.day + 1)).toISOString().slice(0, 10);
    const sent = new Map(loadCollection(remindersSentFile).map(item => [item.key, item.at])), byUser = new Map(); let changed = false;
    for (const task of loadCollection(tasksFile)) {
      if (!task?.assignedId || task.status === "done" || !task.finalDate || task.finalDate > next) continue;
      const list = byUser.get(task.assignedId) || { hoy: [], manana: [], tarde: [] };
      (task.finalDate < today ? list.tarde : task.finalDate === today ? list.hoy : list.manana).push(task); byUser.set(task.assignedId, list);
    }
    for (const [userId, list] of byUser) {
      const key = `vencimientos:${userId}:${today}`; if (sent.has(key)) continue;
      const total = list.hoy.length + list.manana.length + list.tarde.length;
      const body = [list.tarde.length && `${list.tarde.length} atrasada${list.tarde.length === 1 ? "" : "s"}`, list.hoy.length && `${list.hoy.length} vence${list.hoy.length === 1 ? "" : "n"} hoy`, list.manana.length && `${list.manana.length} mañana`].filter(Boolean).join(" · ");
      const first = [...list.tarde, ...list.hoy, ...list.manana][0];
      push.notify(userId, "vencimientos", { title: `📋 ${total} tarea${total === 1 ? "" : "s"} por cumplir`, body: `${body}${first ? ` — ${first.client || ""}${first.description ? `: ${first.description}` : ""}` : ""}`.slice(0, 280), url: "/#ir=tareas", tag: `vencimientos-${today}` });
      sent.set(key, Date.now()); changed = true;
    }
    if (changed) { const now = Date.now(); saveCollection(remindersSentFile, [...sent].filter(([, at]) => now - at < 7 * 864e5).map(([key, at]) => ({ key, at }))); }
  } catch (error) { console.error("Tareas por cumplir:", error.message); }
}
setInterval(checkDueTasks, 60 * 1000).unref?.();
const presupuestos = require("./presupuestos")({ dataDirectory, davRequest, json, readJson, readBuffer, requireUser, cleanText, loadCollection, saveCollection, billingFile, notify: (type, payload) => push.notify(adminIds(), type, payload) });
// Citas reservadas en la web (Cal.com): aviso a los administradores.
const citasWeb = require("./citas-web")({ push, adminIds, json });
// La web de ProPymes sin Wix: consultas y candidaturas de sus formularios, y su blog (Gestión › Web).
const puentePP = require("./puente-pp")({ json, readJson, loadCollection, messagesFile, push, adminIds });
const videosVirales = require("./videos-virales")({ webdavBaseUrl, davHeaders });
const instagram = require("./instagram")({ dataDirectory, push, adminIds, json, readJson, requireUser, videosVirales });
const portalClientes = require("./portal-clientes")({ loadMetadata, json, readJson, requireUser });
const webDespacho = require("./web-despacho")({ dataDirectory, loadCollection, saveCollection, davRequest, push, adminIds, json, readJson, requireUser });
const firmasDocs = require("./firmas-docs")({ dataDirectory, json, readJson, requireUser, loadMetadata, davRequest, push, adminIds });
const portadaWeb = require("./portada-web")();
const docNotas = require("./doc-notas")({ dataDirectory, json, readJson, requireUser });
const portalDocs = require("./portal-docs")({ dataDirectory, davRequest, parseDavEntries, webdavProperties, loadMetadata });
const cuentasAnuales = require("./cuentas-anuales");
const analisisDatos = require("./analisis-datos");
const finanzas = require("./finanzas");
const cierreRevision = require("./cierre-revision")({ amcomta, davRequest, parseDavEntries, webdavProperties, loadDeclarations, loadMetadata });

http.createServer((req, res) => {
  const requestPath = req.url.split("?")[0];
  if (puentePP(req, res, requestPath)) return;
  if (requestPath === "/api/changes" && req.method === "GET") { if (!requireUser(req, res)) return;return json(res, 200, changes); }
  // Escrituras que avisan a las demás pantallas abiertas (cuando terminan).
  if (["POST", "PUT", "DELETE"].includes(req.method)) {
    const area = requestPath.startsWith("/api/presupuestos") || requestPath.startsWith("/api/p/") ? "presupuestos" : requestPath === "/api/libros" ? "libros" : requestPath.startsWith("/api/billing") && requestPath !== "/api/billing/read" ? "facturacion" : requestPath.startsWith("/api/metadata/") ? "clientes" : requestPath.startsWith("/api/contabilidad/") ? "contabilidad" : requestPath.startsWith("/api/cierres/") ? "cierres" : "";
    if (area) res.on("finish", () => { if (res.statusCode < 400) markChanged(area); });
  }
  if (requestPath.startsWith("/api/push/") && push.handle(req, res, requestPath)) return;
  if (portadaWeb(req, res, requestPath)) return;
  if (citasWeb.handle(req, res, requestPath)) return;
  if (webDespacho.handle(req, res, requestPath)) return;
  if (portalClientes(req, res, requestPath)) return;
  if (instagram(req, res, requestPath)) return;
  if (docNotas(req, res, requestPath)) return;
  if (firmasDocs(req, res, requestPath)) return;
  // Agenda compartida del calendario (antes solo vivía en cada navegador)
  if (requestPath === "/api/calendario" && ["GET", "PUT"].includes(req.method)) {
    if (!requireUser(req, res)) return;
    if (req.method === "GET") return json(res, 200, { items: loadCollection(calendarFile) });
    return readJson(req, 512 * 1024).then(({ items }) => {
      if (!Array.isArray(items)) return json(res, 400, { error: "Agenda no válida." });
      const clean = items.slice(0, 3000).filter(item => item && typeof item.id === "string").map(item => ({ id: cleanText(item.id, 80), title: cleanText(item.title, 100), date: cleanText(item.date, 10), time: cleanText(item.time, 5), type: cleanText(item.type, 30), assigned: cleanText(item.assigned, 80), notes: cleanText(item.notes, 400) }));
      saveCollection(calendarFile, clean); return json(res, 200, { items: clean });
    }).catch(() => json(res, 400, { error: "No se pudo guardar la agenda." }));
  }
  if ((requestPath.startsWith("/api/presupuestos") || requestPath.startsWith("/api/p/")) && presupuestos(req, res, requestPath)) return;
  if (requestPath === "/api/version" && req.method === "GET") {
    return json(res, 200, { version: applicationVersion });
  }
  if (requestPath === "/api/webdav/status" && req.method === "GET") {
    if (!requireUser(req, res)) return;
    return davRequest("", { method: "PROPFIND", headers: { Depth: "0", "Content-Type": "application/xml" }, body: webdavProperties })
      .then(() => json(res, 200, { connected: true }))
      .catch(error => json(res, error.status || 502, { connected: false, error: error.message }));
  }
  if (requestPath === "/api/webdav/list" && req.method === "GET") {
    if (!requireUser(req, res)) return;
    const davPath = new URL(req.url, "http://localhost").searchParams.get("path") || "";
    return davRequest(davPath, { method: "PROPFIND", headers: { Depth: "1", "Content-Type": "application/xml" }, body: webdavProperties })
      .then(async response => json(res, 200, { entries: parseDavEntries(await response.text(), davPath) }))
      .catch(error => json(res, error.status || 502, { error: error.message }));
  }
  // Todos los PDF de una carpeta y sus subcarpetas en una sola petición (para buscar declaraciones).
  // Se recorre en paralelo y se guarda unos minutos; «refresh=1» obliga a volver a leerla.
  if (requestPath === "/api/webdav/pdfs" && req.method === "GET") {
    if (!requireUser(req, res)) return;
    const params = new URL(req.url, "http://localhost").searchParams, davPath = params.get("path") || "";
    const cached = webdavPdfCache.get(davPath);
    const watch = pdfWatch.get(davPath) || { signature: "", used: 0 };watch.used = Date.now();pdfWatch.set(davPath, watch);
    if (cached && !params.get("refresh") && Date.now() - cached.at < 5 * 60 * 1000) return json(res, 200, { files: cached.files, at: cached.at });
    return listDavPdfs(davPath).then(files => { webdavPdfCache.set(davPath, { files, at: Date.now() });watch.signature = pdfSignature(files); json(res, 200, { files, at: Date.now() }); })
      .catch(error => json(res, error.status || 502, { error: error.message }));
  }
  if (requestPath === "/api/webdav/stat" && req.method === "GET") {
    if (!requireUser(req, res)) return;
    const davPath = new URL(req.url, "http://localhost").searchParams.get("path") || "";
    return davRequest(davPath, { method: "PROPFIND", headers: { Depth: "0", "Content-Type": "application/xml" }, body: webdavProperties })
      .then(() => json(res, 200, { exists: true }))
      .catch(error => json(res, error.status === 404 ? 404 : (error.status || 502), { exists: false, error: error.message }));
  }
  if (requestPath === "/api/webdav/directory" && req.method === "POST") {
    if (!requireUser(req, res)) return;
    return readJson(req, 8192).then(({ path: davPath }) => davRequest(davPath, { method: "MKCOL" }))
      .then(() => json(res, 201, { created: true }))
      .catch(error => {
        if (error.status === 405) return json(res, 200, { created: false, exists: true });
        return json(res, error.status || 502, { error: error.message });
      });
  }
  if (requestPath === "/api/webdav/file" && req.method === "GET") {
    if (!requireUser(req, res)) return;
    const davPath = new URL(req.url, "http://localhost").searchParams.get("path") || "";
    return davRequest(davPath, { method: "GET" }).then(async response => {
      const data = Buffer.from(await response.arrayBuffer());
      res.writeHead(200, { "Content-Type": response.headers.get("content-type") || "application/octet-stream", "Content-Length": data.length, "Cache-Control": "private, no-store" });res.end(data);
    }).catch(error => json(res, error.status || 502, { error: error.message }));
  }
  if (requestPath.startsWith("/api/webdav/") && ["PUT", "POST", "DELETE"].includes(req.method)) { webdavPdfCache.clear();res.on("finish", () => markChanged("archivos")); }
  if (requestPath === "/api/webdav/file" && req.method === "PUT") {
    if (!requireUser(req, res)) return;
    const davPath = new URL(req.url, "http://localhost").searchParams.get("path") || "";
    return readBuffer(req).then(data => davRequest(davPath, { method: "PUT", headers: { "Content-Type": req.headers["content-type"] || "application/octet-stream", "Content-Length": String(data.length) }, body: data }))
      .then(() => json(res, 200, { saved: true }))
      .catch(error => json(res, error.status || 502, { error: error.message }));
  }
  if (requestPath === "/api/documentos-pendientes" && req.method === "GET") {
    if (!requireUser(req, res)) return;
    const params = new URL(req.url, "http://localhost").searchParams;
    return portalDocs.pending(cleanText(params.get("client"), 200), params.has("refresh"))
      .then(result => json(res, 200, { clients: result }))
      .catch(error => json(res, error.status || 502, { error: error.message }));
  }
  // Compras de vehículos de los clientes con sistema propio (p. ej. compraventa de vehículos siniestrados)
  // Ventas de vehículos: cada venta se une a su compra (por bastidor o matrícula) para el margen del REBU.
  if (requestPath === "/api/vehiculos/ventas" && ["POST", "DELETE"].includes(req.method)) {
    const user = requireUser(req, res);if (!user) return;
    const file = path.join(dataDirectory, "compras-vehiculos.json");
    return readJson(req, 512 * 1024).then(({ client: target, ventas, id }) => {
      const owner = cleanText(target, 200), list = loadCollection(file), now = new Date().toISOString();
      if (!owner) return json(res, 400, { error: "Datos no válidos." });
      if (req.method === "DELETE") { const item = list.find(x => x.client === owner && x.id === id); if (item) { delete item.venta; item.updatedAt = now; saveCollection(file, list); } return json(res, 200, { removed: Boolean(item) }); }
      if (!Array.isArray(ventas)) return json(res, 400, { error: "Datos no válidos." });
      let linked = 0; const missing = [];
      for (const raw of ventas.slice(0, 500)) {
        const bastidor = cleanText(raw.bastidor, 30).toUpperCase(), matricula = cleanText(raw.matricula, 20).toUpperCase();
        const item = list.find(x => x.client === owner && raw.id && x.id === raw.id) || list.find(x => x.client === owner && bastidor && x.bastidor === bastidor) || list.find(x => x.client === owner && matricula && x.matricula === matricula);
        if (!item) { missing.push(cleanText(raw.numero, 60) || matricula || bastidor); continue; }
        item.venta = { fecha: cleanText(raw.fecha, 10), numero: cleanText(raw.numero, 60), importe: Number(raw.importe) || 0, comprador: cleanText(raw.comprador, 160), nif: cleanText(raw.nif, 20).toUpperCase(), archivo: cleanText(raw.archivo, 300), ruta: cleanText(raw.ruta, 400), carpeta: cleanText(raw.carpeta, 400), registradaPor: user.name, registradaEn: now };
        if (!item.matricula && matricula) item.matricula = matricula; if (!item.bastidor && bastidor) item.bastidor = bastidor;
        item.updatedAt = now; linked++;
      }
      saveCollection(file, list); return json(res, 200, { linked, missing });
    }).catch(() => json(res, 400, { error: "No se pudieron guardar las ventas de vehículos." }));
  }
  if (requestPath === "/api/vehiculos" && ["GET", "POST"].includes(req.method)) {
    const user = requireUser(req, res);if (!user) return;
    const file = path.join(dataDirectory, "compras-vehiculos.json"), client = cleanText(new URL(req.url, "http://x").searchParams.get("client"), 200);
    if (req.method === "GET") return json(res, 200, { items: loadCollection(file).filter(item => !client || item.client === client) });
    return readJson(req, 512 * 1024).then(({ client: target, items }) => {
      const owner = cleanText(target, 200);
      if (!owner || !Array.isArray(items)) return json(res, 400, { error: "Datos no válidos." });
      const list = loadCollection(file), now = new Date().toISOString(); let added = 0, updated = 0;
      for (const raw of items.slice(0, 500)) {
        const item = { client: owner, fecha: cleanText(raw.fecha, 10), contrato: cleanText(raw.contrato, 60), matricula: cleanText(raw.matricula, 20).toUpperCase(), modelo: cleanText(raw.modelo, 120), bastidor: cleanText(raw.bastidor, 30).toUpperCase(), nombre: cleanText(raw.nombre, 160), cif: cleanText(raw.cif, 20).toUpperCase(), precio: Number(raw.precio) || 0, regimen: raw.regimen === "rebu" ? "rebu" : "general", tipoDocumento: raw.tipoDocumento === "contrato" ? "contrato" : "factura", archivo: cleanText(raw.archivo, 300), ruta: cleanText(raw.ruta, 400), carpeta: cleanText(raw.carpeta, 400) };
        const same = list.find(x => x.client === owner && ((item.bastidor && x.bastidor === item.bastidor) || (item.contrato && x.contrato === item.contrato && x.fecha === item.fecha)));
        if (same) { for (const [k, v] of Object.entries(item)) if (v !== "" && v !== 0) same[k] = v; Object.assign(same, { updatedAt: now, updatedBy: user.name }); updated++; } else { list.push({ id: crypto.randomUUID(), ...item, createdAt: now, createdBy: user.name }); added++; }
      }
      saveCollection(file, list); return json(res, 200, { added, updated });
    }).catch(() => json(res, 400, { error: "No se pudieron guardar las compras de vehículos." }));
  }
  // Cambiar el nombre de un cliente (por si se escribió mal): se renombra su carpeta del servidor y se actualizan
  // su ficha y todo lo que lo nombra (firmas, tareas, facturación, inspecciones, chat de cliente y declaraciones).
  if (requestPath === "/api/clientes/renombrar" && req.method === "POST") {
    const user = requireUser(req, res);if (!user) return;
    return readJson(req, 4096).then(async ({ from, to }) => {
      const oldName = cleanText(from, 200), newName = cleanText(to, 200).replace(/\s+/g, " ").replace(/[. ]+$/, "");
      if (!oldName || !newName) return json(res, 400, { error: "Indica el nombre nuevo." });
      if (/[\\/:*?"<>|]/.test(newName)) return json(res, 400, { error: "El nombre contiene caracteres que Windows no permite (\\ / : * ? \" < > |)." });
      if (oldName === newName) return json(res, 200, { renamed: false });
      const metadata = loadMetadata(), record = metadata.clients.find(c => c.id === oldName);
      if (!record) return json(res, 404, { error: "No se encontró la ficha del cliente." });
      const sameFolder = oldName.toLocaleLowerCase("es") === newName.toLocaleLowerCase("es");
      if (!sameFolder && metadata.clients.some(c => c.id === newName || String(c.name || "").toLocaleLowerCase("es") === newName.toLocaleLowerCase("es"))) return json(res, 409, { error: `Ya existe un cliente llamado «${newName}».` });
      // 1. Carpeta del servidor (si no hay WebDAV configurado, como en pruebas, solo se cambian los datos)
      if (process.env.WEBDAV_USERNAME) {
        try { await davRequest(`CLIENTES/${oldName}`, { method: "MOVE", headers: { Destination: davUrl(`CLIENTES/${newName}`), Overwrite: "F" } }); }
        catch (error) {
          if (error.status === 404) { /* sin carpeta: se renombra solo la ficha */ }
          else if (error.status === 412) return json(res, 409, { error: `Ya hay una carpeta «${newName}» en CLIENTES. Cámbiale el nombre o elige otro.` });
          else return json(res, 502, { error: `No se pudo renombrar la carpeta en el servidor: ${error.message}` });
        }
      }
      const oldPrefix = `CLIENTES/${oldName}/`, newPrefix = `CLIENTES/${newName}/`, movePath = p => typeof p === "string" && p.startsWith(oldPrefix) ? newPrefix + p.slice(oldPrefix.length) : p;
      Object.assign(record, { id: newName, name: newName, renamedFrom: [...(record.renamedFrom || []), oldName], renamedAt: new Date().toISOString(), renamedBy: user.name });
      for (const list of ["portalDocuments", "portalFolders"]) if (Array.isArray(record[list])) record[list] = record[list].map(item => ({ ...item, path: movePath(item.path) }));
      for (const signature of metadata.signatures) if (signature.client === oldName) signature.client = newName;
      saveMetadata(metadata);
      const swap = (file, fields) => { const list = loadCollection(file); let n = 0; for (const item of list) for (const f of fields) if (item && item[f] === oldName) { item[f] = newName; n++; } if (n) saveCollection(file, list); };
      swap(tasksFile, ["client"]); swap(billingFile, ["client"]); swap(path.join(dataDirectory, "inspections.json"), ["client"]);
      const messages = loadCollection(messagesFile); let changedMessages = false;
      for (const m of messages) {
        if (m.clientName === oldName) { m.clientName = newName; changedMessages = true; }
        for (const f of ["senderId", "recipientId"]) if (m[f] === `client:${oldName}`) { m[f] = `client:${newName}`; changedMessages = true; }
        if (m.senderName === oldName) m.senderName = newName;
      }
      if (changedMessages) saveCollection(messagesFile, messages);
      const declarations = loadDeclarations(), suffix = `-${oldName}`; let changedDeclarations = 0;
      for (const key of Object.keys(declarations)) if (key.endsWith(suffix)) { const target = key.slice(0, -suffix.length) + `-${newName}`; if (!declarations[target]) { declarations[target] = { ...declarations[key], updatedAt: new Date().toISOString(), updatedBy: user.name }; delete declarations[key]; changedDeclarations++; } }
      if (changedDeclarations) { fs.mkdirSync(dataDirectory, { recursive: true }); fs.writeFileSync(declarationsFile, JSON.stringify(declarations), { mode: 0o600 }); }
      clientFolderSync.at = 0;
      console.log(`Cliente renombrado por ${user.name}: «${oldName}» → «${newName}»`);
      return json(res, 200, { renamed: true, client: record });
    }).catch(error => json(res, 400, { error: error.message || "No se pudo cambiar el nombre." }));
  }
  if (requestPath.startsWith("/api/metadata/") && ["GET", "PUT"].includes(req.method)) {
    if (!requireUser(req, res)) return;
    const kind = requestPath.slice("/api/metadata/".length);
    if (!['clients','signatures'].includes(kind)) return json(res, 404, { error: "Tipo de datos no válido." });
    if (req.method === "GET") {
      if (kind === "signatures") reconcileUrgentSignatureTasks();
      return (kind === "clients" ? syncClientsWithFolders() : Promise.resolve()).then(() => json(res, 200, loadMetadata()[kind]));
    }
    return readJson(req, 256 * 1024).then(record => {
      if (!record?.id || typeof record.id !== "string") return json(res, 400, { error: "Falta el identificador." });
      if (kind === 'clients' && record.personType === 'juridica' && record.partners !== undefined) {
        const types = ['Administrador único', 'Administradores solidarios', 'Administradores mancomunados'];
        const valid = types.includes(record.administrationType) && Array.isArray(record.partners) && Array.isArray(record.contacts)
          && record.partners.every(p => p && typeof p.name === 'string' && typeof p.dni === 'string' && (p.participation === null || (typeof p.participation === 'number' && Number.isFinite(p.participation) && p.participation >= 0 && p.participation <= 100)))
          && record.contacts.every(c => c && typeof c.name === 'string' && typeof c.phone === 'string' && typeof c.email === 'string' && typeof c.primary === 'boolean')
          && record.contacts.filter(c => c.primary).length <= 1;
        if (!valid) return json(res, 400, { error: 'Revisa los socios, porcentajes y el contacto principal.' });
      }
      if (kind === 'clients' && record.personType === 'juridica' && record.administratorPartnerId !== undefined) {
        const selected = record.partners?.find(p => p.id === record.administratorPartnerId);
        if (record.administratorPartnerId && (!selected || !selected.name.trim())) return json(res, 400, { error: 'Selecciona un socio administrador válido.' });
        record.administrators = selected?.name || '';
        record.representative = selected?.name || '';
        record.representativeNif = (selected?.dni || '').toUpperCase();
      }
      const metadata = loadMetadata(), index = metadata[kind].findIndex(item => item.id === record.id);
      if (index >= 0) metadata[kind][index] = record;else metadata[kind].push(record);
      saveMetadata(metadata);if (kind === "signatures") reconcileUrgentSignatureTasks();return json(res, 200, record);
    }).catch(() => json(res, 400, { error: "No se pudieron guardar los datos." }));
  }
  if (requestPath === "/api/auth/status" && req.method === "GET") {
    const user = currentUser(req), users = loadUsers();
    return json(res, 200, { user: user ? publicUser(user) : null, needsSetup: !users.some(item => item.passwordHash), users: users.map(publicUser) });
  }
  if (requestPath === "/api/auth/setup" && req.method === "POST") {
    return readJson(req).then(({ userId, password, setupPassword }) => {
      const users = loadUsers();
      if (users.some(item => item.passwordHash)) return json(res, 409, { error: "La configuración inicial ya está completada." });
      const expected = process.env.ADMIN_SETUP_PASSWORD || process.env.RECORDS_PASSWORD;
      if (!expected) return json(res, 503, { error: "Falta configurar la clave privada de alta en Railway." });
      const supplied = Buffer.from(String(setupPassword || "")), target = Buffer.from(expected);
      if (supplied.length !== target.length || !crypto.timingSafeEqual(supplied, target)) return json(res, 401, { error: "La clave de configuración no es correcta." });
      const user = users.find(item => item.id === userId && item.role === "admin");
      if (!user) return json(res, 400, { error: "Seleccione a Manuel o Álvaro." });
      if (!validPassword(password)) return json(res, 400, { error: "La contraseña debe tener entre 4 y 128 caracteres." });
      Object.assign(user, hashPassword(password));saveUsers(users);
      const token = createSession(user.id);
      return json(res, 200, { user: publicUser(user) }, { "Set-Cookie": `app_am_session=${token}; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=2592000` });
    }).catch(() => json(res, 400, { error: "No se pudo completar la configuración." }));
  }
  if (requestPath === "/api/auth/login" && req.method === "POST") {
    return readJson(req).then(({ userId, password }) => {
      // Freno a los intentos a ciegas (contraseñas cortas): 10 fallos seguidos del mismo usuario bloquean 15 minutos.
      const key = String(userId || ""), now = Date.now(), tries = loginFailures.get(key);
      if (tries && tries.until > now) return json(res, 429, { error: "Demasiados intentos fallidos. Espera 15 minutos o pide a un administrador que revise la contraseña." });
      const fail = () => { const t = loginFailures.get(key) || { count: 0, until: 0 }; t.count++; if (t.count >= 10) { t.count = 0; t.until = now + 15 * 60 * 1000; } loginFailures.set(key, t); return json(res, 401, { error: "Usuario o contraseña incorrectos." }); };
      const user = loadUsers().find(item => item.id === userId);
      if (!user?.passwordHash || !validPassword(password)) return fail();
      const candidate = crypto.scryptSync(password, user.salt, 64).toString("hex");
      if (!secureEqual(candidate, user.passwordHash)) return fail();
      loginFailures.delete(key);
      const token = createSession(user.id);
      return json(res, 200, { user: publicUser(user) }, { "Set-Cookie": `app_am_session=${token}; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=2592000` });
    }).catch(() => json(res, 400, { error: "No se pudo iniciar sesión." }));
  }
  if (requestPath === "/api/auth/logout" && req.method === "POST") {
    sessions.delete(cookieValue(req, "app_am_session"));
    saveSessions();
    return json(res, 200, { ok: true }, { "Set-Cookie": "app_am_session=; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=0" });
  }
  if (requestPath === "/api/users" && req.method === "GET") {
    const user = currentUser(req);
    return user?.role === "admin" ? json(res, 200, loadUsers().map(publicUser)) : json(res, 403, { error: "Acceso reservado a administradores." });
  }
  if (requestPath.startsWith("/api/users/") && req.method === "PUT") {
    const admin = currentUser(req);
    if (admin?.role !== "admin") return json(res, 403, { error: "Acceso reservado a administradores." });
    const userId = decodeURIComponent(requestPath.slice("/api/users/".length));
    return readJson(req).then(({ password }) => {
      if (!validPassword(password)) return json(res, 400, { error: "La contraseña debe tener entre 4 y 128 caracteres." });
      const users = loadUsers(), user = users.find(item => item.id === userId);
      if (!user) return json(res, 404, { error: "Usuario no encontrado." });
      Object.assign(user, hashPassword(password));saveUsers(users);
      let sessionsChanged = false;
      for (const [token, session] of sessions) if (session.userId === user.id && user.id !== admin.id) { sessions.delete(token);sessionsChanged = true; }
      if (sessionsChanged) saveSessions();
      return json(res, 200, publicUser(user));
    }).catch(() => json(res, 400, { error: "No se pudo guardar la contraseña." }));
  }
  if (requestPath === "/api/chat/messages" && req.method === "GET") {
    const user = requireUser(req, res);if (!user) return;
    const other = chatParticipant(new URL(req.url, "http://localhost").searchParams.get("with"));
    if (!other || other.id === user.id) return json(res, 400, { error: "Seleccione una conversación válida." });
    const messages = loadCollection(messagesFile).filter(message =>
      (message.senderId === user.id && message.recipientId === other.id) ||
      (message.senderId === other.id && message.recipientId === user.id)
    ).sort((a,b) => String(a.createdAt).localeCompare(String(b.createdAt)));
    return json(res, 200, messages);
  }
  if (requestPath === "/api/chat/messages" && req.method === "POST") {
    const user = requireUser(req, res);if (!user) return;
    return readJson(req).then(({ recipientId, text }) => {
      const recipient = chatParticipant(recipientId), body = cleanText(text, 500);
      if (!recipient || recipient.id === user.id) return json(res, 400, { error: "Destinatario no válido." });
      if (!body) return json(res, 400, { error: "Escriba un mensaje." });
      const messages = loadCollection(messagesFile), createdAt = new Date().toISOString();
      const message = { id: crypto.randomUUID(), senderId: user.id, recipientId: recipient.id, text: body, createdAt };
      messages.push(message);saveCollection(messagesFile, messages.slice(-10000));
      push.notify(recipient.id, "chat", { title: user.name, body: preview(body), url: "/#ir=chat", tag: `chat-${user.id}` });
      return json(res, 201, message);
    }).catch(() => json(res, 400, { error: "No se pudo enviar el mensaje." }));
  }
  // Adjuntos del chat (fotos y PDF): se guardan en DATA_DIR/chat-adjuntos y solo los ven emisor y destinatario
  if (requestPath === "/api/chat/attachments" && req.method === "POST") {
    const user = requireUser(req, res);if (!user) return;
    let name = "archivo", caption = "", recipientId = "";
    try { name = path.basename(decodeURIComponent(String(req.headers["x-file-name"] || "archivo"))).slice(0, 160) || "archivo"; } catch {}
    try { caption = cleanText(decodeURIComponent(String(req.headers["x-caption"] || "")), 500); } catch {}
    try { recipientId = decodeURIComponent(String(req.headers["x-recipient"] || "")); } catch {}
    const recipient = chatParticipant(recipientId);
    if (!recipient || recipient.id === user.id) return json(res, 400, { error: "Destinatario no válido." });
    const type = String(req.headers["content-type"] || "").split(";")[0].trim().toLowerCase();
    const isImage = /^image\/(jpeg|png|webp|gif|heic|heif)$/.test(type), isPdf = type === "application/pdf" || /\.pdf$/i.test(name);
    if (!isImage && !isPdf) return json(res, 415, { error: "Solo se pueden enviar fotos o PDF." });
    return readBuffer(req, 15 * 1024 * 1024 + 1024).then(buffer => {
      if (!buffer.length) return json(res, 400, { error: "El archivo está vacío." });
      if (buffer.length > 15 * 1024 * 1024) return json(res, 413, { error: "El archivo supera los 15 MB." });
      const folder = path.join(dataDirectory, "chat-adjuntos");fs.mkdirSync(folder, { recursive: true });
      const id = crypto.randomUUID();fs.writeFileSync(path.join(folder, id), buffer);
      const attachment = { id, name, type: isPdf ? "application/pdf" : type, size: buffer.length, kind: isPdf ? "pdf" : "image" };
      const messages = loadCollection(messagesFile), createdAt = new Date().toISOString();
      const message = { id: crypto.randomUUID(), senderId: user.id, recipientId: recipient.id, text: caption || (isPdf ? `📄 ${name}` : "📷 Foto"), autoText: !caption, attachment, createdAt };
      messages.push(message);saveCollection(messagesFile, messages.slice(-10000));
      push.notify(recipient.id, "chat", { title: user.name, body: preview(message.text), url: "/#ir=chat", tag: `chat-${user.id}` });
      return json(res, 201, message);
    }).catch(() => json(res, 400, { error: "No se pudo enviar el archivo." }));
  }
  if (requestPath.startsWith("/api/chat/attachments/") && req.method === "GET") {
    const user = requireUser(req, res);if (!user) return;
    const id = requestPath.split("/").pop();
    if (!/^[0-9a-f-]{36}$/i.test(id)) return json(res, 404, { error: "Archivo no encontrado." });
    const message = loadCollection(messagesFile).find(item => item.attachment?.id === id);
    const deCliente = String(message?.senderId || "").startsWith("client:") || String(message?.recipientId || "").startsWith("client:");
    if (!message || (message.senderId !== user.id && message.recipientId !== user.id && !deCliente)) return json(res, 404, { error: "Archivo no encontrado." });
    const file = path.join(dataDirectory, "chat-adjuntos", id);
    if (!fs.existsSync(file)) return json(res, 404, { error: "Archivo no encontrado." });
    res.writeHead(200, { "Content-Type": message.attachment.type || "application/octet-stream", "Cache-Control": "private, max-age=86400", "Content-Disposition": `inline; filename*=UTF-8''${encodeURIComponent(message.attachment.name)}` });
    return fs.createReadStream(file).pipe(res);
  }
  if (requestPath === "/api/chat/read" && req.method === "POST") {
    const user = requireUser(req, res);if (!user) return;
    return readJson(req).then(({ withUserId }) => {
      const other = chatParticipant(withUserId);
      if (!other || other.id === user.id) return json(res, 400, { error: "Conversación no válida." });
      const messages = loadCollection(messagesFile), readAt = new Date().toISOString();let changed = false;
      for (const message of messages) if (message.senderId === other.id && message.recipientId === user.id && !message.readAt) { message.readAt = readAt;changed = true; }
      if (changed) saveCollection(messagesFile, messages);
      return json(res, 200, { read: true });
    }).catch(() => json(res, 400, { error: "No se pudo marcar la conversación como leída." }));
  }
  // Fotos de perfil de los clientes (las ponen ellos en la app de ProPymes): carpeta → fecha.
  if (requestPath === "/api/fotos-clientes" && req.method === "GET") {
    if (!requireUser(req, res)) return;
    try { return json(res, 200, JSON.parse(fs.readFileSync(path.join(dataDirectory, "fotos-clientes.json"), "utf8")) || {}); } catch { return json(res, 200, {}); }
  }
  // Puente con ProPymes: la app de PP usa el servidor de archivos a través de esta app (solo CLIENTES/…).
  // Con la clave compartida PP_PUENTE_CLAVE. Cuerpo: { method, path, depth, contentType, data (base64) }.
  if (requestPath === "/api/puente/dav" && req.method === "POST") {
    const clave = String(process.env.PP_PUENTE_CLAVE || ""), dada = Buffer.from(String(req.headers["x-clave"] || ""));
    if (!clave || dada.length !== Buffer.byteLength(clave) || !crypto.timingSafeEqual(dada, Buffer.from(clave))) { req.resume(); return json(res, 403, { error: "No autorizado." }); }
    return readJson(req, 30 * 1024 * 1024).then(async input => {
      const method = String(input.method || "").toUpperCase();
      if (!["PROPFIND", "GET", "PUT", "MKCOL", "DELETE"].includes(method)) return json(res, 400, { error: "Operación no permitida." });
      let partes; try { partes = cleanDavPath(input.path); } catch { return json(res, 400, { error: "Ruta no válida." }); }
      if (partes[0] !== "CLIENTES" || partes.length < 2) return json(res, 403, { error: "Solo la carpeta CLIENTES." });
      const esFoto = partes.length === 3 && partes[2] === ".foto-perfil.jpg";
      if (method === "DELETE" && !esFoto) return json(res, 403, { error: "Solo se puede borrar la foto de perfil." });
      const headers = {};
      if (input.depth !== undefined) headers.Depth = String(input.depth) === "0" ? "0" : "1";
      if (input.contentType) headers["Content-Type"] = String(input.contentType).slice(0, 120);
      const options = { method, headers };
      if (method === "PROPFIND") options.body = webdavProperties;
      if (method === "PUT") { const datos = Buffer.from(String(input.data || ""), "base64"); options.body = datos; headers["Content-Length"] = String(datos.length); }
      try {
        const r = await davRequest(partes.join("/"), options), cuerpo = Buffer.from(await r.arrayBuffer());
        // Foto de perfil que pone el cliente desde la app de ProPymes: se apunta para mostrarla en su carpeta.
        if (esFoto && (method === "PUT" || method === "DELETE")) {
          const fotos = (() => { try { return JSON.parse(fs.readFileSync(path.join(dataDirectory, "fotos-clientes.json"), "utf8")) || {}; } catch { return {}; } })();
          if (method === "PUT") fotos[partes[1]] = Date.now(); else delete fotos[partes[1]];
          fs.mkdirSync(dataDirectory, { recursive: true }); fs.writeFileSync(path.join(dataDirectory, "fotos-clientes.json"), JSON.stringify(fotos));
        }
        return json(res, 200, { status: r.status, contentType: r.headers.get("content-type") || "", data: cuerpo.toString("base64") });
      } catch (error) { return json(res, 200, { status: error.status || 502, error: error.message }); }
    }).catch(() => json(res, 400, { error: "Petición no válida." }));
  }
  // Puente con ProPymes: los clientes de la demo de ProPymes escriben a Álvaro Molinero.
  // Sin sesión, pero solo con la clave compartida PP_PUENTE_CLAVE (si no está definida, queda desactivado).
  if (requestPath === "/api/puente/propymes" && req.method === "POST") {
    const clave = String(process.env.PP_PUENTE_CLAVE || ""), dada = Buffer.from(String(req.headers["x-clave"] || ""));
    if (!clave || dada.length !== Buffer.byteLength(clave) || !crypto.timingSafeEqual(dada, Buffer.from(clave))) { req.resume(); return json(res, 403, { error: "No autorizado." }); }
    const ahora = Date.now(), lista = (global.__puentePP = (global.__puentePP || []).filter(t => ahora - t < 60 * 60 * 1000));
    if (lista.length >= 120) { req.resume(); return json(res, 429, { error: "Demasiados mensajes." }); }
    lista.push(ahora);
    return readJson(req, 16 * 1024).then(input => {
      const cliente = cleanText(input.cliente, 80) || "Cliente", nombre = cleanText(input.nombre, 80), correo = cleanText(input.correo, 120), telefono = cleanText(input.telefono, 30), servicio = cleanText(input.servicio, 120), texto = cleanText(input.texto, 500);
      if (!texto && !correo) return json(res, 400, { error: "Mensaje vacío." });
      const lineas = input.tipo === "solicitud"
        ? ["📩 Solicitud de información (ProPymes · demo)", servicio && `Servicio: ${servicio}`, `Nombre: ${nombre || cliente}`, correo && `Correo: ${correo}`, `Teléfono: ${telefono || "no indicado"}`]
        : ["💬 Mensaje desde la demo de ProPymes", texto, nombre && nombre !== cliente && `Nombre: ${nombre}`, correo && `Correo: ${correo}`, telefono && `Teléfono: ${telefono}`];
      const quien = `${cliente} (ProPymes)`, recipient = teamMember("alvaro");
      const messages = loadCollection(messagesFile), message = { id: crypto.randomUUID(), senderId: `client:${quien}`, senderName: quien, clientName: quien, recipientId: recipient.id, text: lineas.filter(Boolean).join("\n").slice(0, 900), origen: "propymes-demo", createdAt: new Date().toISOString() };
      messages.push(message);saveCollection(messagesFile, messages.slice(-10000));
      push.notify(recipient.id, "clientes", { title: quien, body: preview(message.text), url: "/#ir=chat", tag: `cliente-${quien}` });
      return json(res, 201, { ok: true });
    }).catch(() => json(res, 400, { error: "No se pudo enviar el mensaje." }));
  }
  if (requestPath === "/api/client-chat/messages" && req.method === "GET") {
    if (!requireUser(req, res)) return;
    const url = new URL(req.url, "http://localhost"), clientName = cleanText(url.searchParams.get("client"), 160), employee = teamMember(url.searchParams.get("with"));
    if (!clientName || !employee || employee.id === "manuel") return json(res, 400, { error: "Conversación no válida." });
    const clientId = `client:${clientName}`, messages = loadCollection(messagesFile).filter(message =>
      (message.senderId === clientId && message.recipientId === employee.id) || (message.senderId === employee.id && message.recipientId === clientId)
    ).sort((a,b) => String(a.createdAt).localeCompare(String(b.createdAt)));
    return json(res, 200, messages);
  }
  if (requestPath === "/api/client-chat/messages" && req.method === "POST") {
    if (!requireUser(req, res)) return;
    return readJson(req).then(({ client, recipientId, text }) => {
      const clientName = cleanText(client, 160), recipient = teamMember(recipientId), body = cleanText(text, 500);
      if (!clientName || !recipient || recipient.id === "manuel") return json(res, 400, { error: "Destinatario no válido." });
      if (!body) return json(res, 400, { error: "Escriba un mensaje." });
      const messages = loadCollection(messagesFile), message = { id: crypto.randomUUID(), senderId: `client:${clientName}`, senderName: clientName, clientName, recipientId: recipient.id, text: body, createdAt: new Date().toISOString() };
      messages.push(message);saveCollection(messagesFile, messages.slice(-10000));
      push.notify(recipient.id, "clientes", { title: `${clientName} · cliente`, body: preview(body), url: "/#ir=chat", tag: `cliente-${clientName}` });
      return json(res, 201, message);
    }).catch(() => json(res, 400, { error: "No se pudo enviar el mensaje." }));
  }
  // Adjuntos que envía el cliente desde su área (fotos y PDF, en base64)
  if (requestPath === "/api/client-chat/attachments" && req.method === "POST") {
    if (!requireUser(req, res)) return;
    return readJson(req, 21 * 1024 * 1024).then(({ client, recipientId, name, type, data, caption }) => {
      const clientName = cleanText(client, 160), recipient = teamMember(recipientId);
      if (!clientName || !recipient || recipient.id === "manuel") return json(res, 400, { error: "Destinatario no válido." });
      const fileName = path.basename(String(name || "archivo")).slice(0, 160) || "archivo", mime = String(type || "").toLowerCase();
      const isImage = /^image\/(jpeg|png|webp|gif|heic|heif)$/.test(mime), isPdf = mime === "application/pdf" || /\.pdf$/i.test(fileName);
      if (!isImage && !isPdf) return json(res, 415, { error: "Solo se pueden enviar fotos o PDF." });
      const buffer = Buffer.from(String(data || ""), "base64");
      if (!buffer.length) return json(res, 400, { error: "El archivo está vacío." });
      if (buffer.length > 15 * 1024 * 1024) return json(res, 413, { error: "El archivo supera los 15 MB." });
      const folder = path.join(dataDirectory, "chat-adjuntos");fs.mkdirSync(folder, { recursive: true });
      const id = crypto.randomUUID();fs.writeFileSync(path.join(folder, id), buffer);
      const note = cleanText(caption, 500);
      const attachment = { id, name: fileName, type: isPdf ? "application/pdf" : mime, size: buffer.length, kind: isPdf ? "pdf" : "image" };
      const messages = loadCollection(messagesFile), message = { id: crypto.randomUUID(), senderId: `client:${clientName}`, senderName: clientName, clientName, recipientId: recipient.id, text: note || (isPdf ? `📄 ${fileName}` : "📷 Foto"), autoText: !note, attachment, createdAt: new Date().toISOString() };
      messages.push(message);saveCollection(messagesFile, messages.slice(-10000));return json(res, 201, message);
    }).catch(() => json(res, 400, { error: "No se pudo enviar el archivo." }));
  }
  if (requestPath === "/api/client-chat/read" && req.method === "POST") {
    if (!requireUser(req, res)) return;
    return readJson(req).then(({ client, withUserId }) => {
      const clientName = cleanText(client, 160), employee = teamMember(withUserId);if (!clientName || !employee || employee.id === "manuel") return json(res, 400, { error: "Conversación no válida." });
      const clientId = `client:${clientName}`, messages = loadCollection(messagesFile), readAt = new Date().toISOString();let changed = false;
      for (const message of messages) if (message.senderId === employee.id && message.recipientId === clientId && !message.readAt) { message.readAt = readAt;changed = true; }
      if (changed) saveCollection(messagesFile, messages);return json(res, 200, { read: true });
    }).catch(() => json(res, 400, { error: "No se pudo marcar la conversación como leída." }));
  }
  // Mensajes del chat interno sin leer, agrupados por remitente: la app los enseña en un aviso al entrar
  if (requestPath === "/api/chat/unread" && req.method === "GET") {
    const user = requireUser(req, res);if (!user) return;
    const groups = new Map();
    for (const message of loadCollection(messagesFile)) {
      if (message.recipientId !== user.id || message.readAt || String(message.senderId).startsWith("client:")) continue;
      const sender = teamMember(message.senderId);if (!sender) continue;
      if (!groups.has(sender.id)) groups.set(sender.id, { senderId: sender.id, senderName: sender.name, messages: [] });
      groups.get(sender.id).messages.push({ id: message.id, text: message.text, createdAt: message.createdAt, attachment: message.attachment ? { kind: message.attachment.kind, name: message.attachment.name } : null });
    }
    return json(res, 200, [...groups.values()].map(group => ({ ...group, messages: group.messages.sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt))).slice(-20) })).sort((a, b) => String(b.messages.at(-1).createdAt).localeCompare(String(a.messages.at(-1).createdAt))));
  }
  if (requestPath === "/api/chat/recent" && req.method === "GET") {
    const user = requireUser(req, res);if (!user) return;
    const latest = new Map();
    for (const message of loadCollection(messagesFile)) {
      if (message.senderId !== user.id && message.recipientId !== user.id) continue;
      const otherId = message.senderId === user.id ? message.recipientId : message.senderId;
      const previous = latest.get(otherId);
      if (!previous || String(previous.createdAt) < String(message.createdAt)) latest.set(otherId, message);
    }
    const messages = loadCollection(messagesFile);
    return json(res, 200, [...latest.entries()].map(([otherId, message]) => ({
      otherId,
      message,
      unreadCount: messages.filter(item => item.senderId === otherId && item.recipientId === user.id && !item.readAt).length
    })).sort((a,b) => String(b.message.createdAt).localeCompare(String(a.message.createdAt))));
  }

  if (requestPath === "/api/suggestions" || requestPath === "/api/suggestions/read" || requestPath === "/api/suggestions/reply") {
    const user=requireUser(req,res);if(!user)return;
    const file=path.join(dataDirectory,"suggestions.json"),readsFile=path.join(dataDirectory,"suggestion-reads.json");
    if(requestPath==="/api/suggestions" && req.method==="POST"){
      return readJson(req,32*1024).then(input=>{
        if(typeof input.id!=="string"||!/^[a-zA-Z0-9-]{10,80}$/.test(input.id)||typeof input.area!=="string"||!input.area.trim()||input.area.length>80||typeof input.idea!=="string"||!input.idea.trim()||input.idea.length>4000)return json(res,400,{error:"Selecciona un área y explica tu idea (máximo 4.000 caracteres)."});
        const entries=loadCollection(file),existing=entries.find(e=>e.id===input.id);
        if(existing)return existing.proposerId===user.id?json(res,200,existing):json(res,409,{error:"Identificador duplicado."});
        const entry={id:input.id,proposerId:user.id,proposer:user.name,area:input.area.trim(),idea:input.idea.trim(),createdAt:new Date().toISOString()};
        entries.push(entry);saveCollection(file,entries);
        push.notify(adminIds(user.id),"sugerencias",{title:`Sugerencia de ${user.name}`,body:preview(`${entry.area}: ${entry.idea}`),url:"/#ir=sugerencias",tag:"sugerencias"});
        return json(res,201,entry);
      }).catch(()=>json(res,400,{error:"No se pudo guardar la sugerencia. Vuelve a intentarlo."}));
    }
    if(user.role!=="admin")return json(res,403,{error:"Acceso reservado a administración."});
    if(requestPath==="/api/suggestions" && req.method==="GET"){
      const read=new Set(loadCollection(readsFile).find(r=>r.userId===user.id)?.ids||[]);
      const entries=loadCollection(file).reverse().map(e=>({...e,unread:!read.has(e.id)}));
      return json(res,200,{entries,unreadCount:entries.filter(e=>e.unread).length});
    }
    if(requestPath==="/api/suggestions/read" && req.method==="POST"){
      return readJson(req,32*1024).then(input=>{
        if(!Array.isArray(input.ids)||input.ids.length>100)return json(res,400,{error:"Selección no válida."});
        const valid=new Set(loadCollection(file).map(e=>e.id)),reads=loadCollection(readsFile);
        let record=reads.find(r=>r.userId===user.id);if(!record){record={userId:user.id,ids:[]};reads.push(record)}
        record.ids=[...new Set([...record.ids,...input.ids.filter(id=>valid.has(id))])];
        saveCollection(readsFile,reads);return json(res,200,{read:true});
      }).catch(()=>json(res,400,{error:"No se pudo actualizar el aviso."}));
    }
    // Responder una sugerencia: la respuesta llega al chat de quien la propuso y queda anotada en la sugerencia.
    if(requestPath==="/api/suggestions/reply" && req.method==="POST"){
      return readJson(req,16*1024).then(input=>{
        const text=cleanText(input.text,420),entries=loadCollection(file),entry=entries.find(e=>e.id===input.id);
        if(!entry)return json(res,404,{error:"La sugerencia ya no existe."});
        if(!text)return json(res,400,{error:"Escribe la respuesta."});
        const recipient=chatParticipant(entry.proposerId);
        if(!recipient||recipient.id===user.id)return json(res,400,{error:"No se puede responder a una sugerencia propia."});
        const idea=entry.idea.replace(/\s+/g," ").trim(),cita=idea.length>70?idea.slice(0,67)+"…":idea,createdAt=new Date().toISOString();
        const messages=loadCollection(messagesFile),message={id:crypto.randomUUID(),senderId:user.id,recipientId:recipient.id,text:`💡 Sobre tu sugerencia «${cita}»:\n${text}`.slice(0,500),createdAt};
        messages.push(message);saveCollection(messagesFile,messages.slice(-10000));
        entry.replies=[...(entry.replies||[]),{byId:user.id,by:user.name,text,createdAt}];saveCollection(file,entries);
        const reads=loadCollection(readsFile);let record=reads.find(r=>r.userId===user.id);if(!record){record={userId:user.id,ids:[]};reads.push(record)}
        if(!record.ids.includes(entry.id)){record.ids.push(entry.id);saveCollection(readsFile,reads)}
        push.notify(recipient.id,"chat",{title:user.name,body:preview(`Sobre tu sugerencia: ${text}`),url:"/#ir=chat",tag:`chat-${user.id}`});
        return json(res,200,{...entry,unread:false});
      }).catch(()=>json(res,400,{error:"No se pudo enviar la respuesta."}));
    }
    return json(res,405,{error:"Método no permitido."});
  }
  // Otros contactos: agenda propia del despacho (proveedores, notarías, organismos…), independiente de los clientes.
  if (requestPath === "/api/otros-contactos") {
    const user = requireUser(req, res);if (!user) return;
    const file = path.join(dataDirectory, "otros-contactos.json"), KINDS = ["telefono", "movil", "email", "web", "direccion", "otro"];
    if (req.method === "GET") return json(res, 200, { contacts: loadCollection(file) });
    if (req.method === "POST") return readJson(req, 64 * 1024).then(input => {
      const name = cleanText(input.name, 160), area = cleanText(input.area, 80), description = cleanText(input.description, 1000);
      if (!name || !area || !description) return json(res, 400, { error: "Indica el nombre, el área y la descripción." });
      const details = (Array.isArray(input.details) ? input.details : []).slice(0, 30).map(d => ({ kind: KINDS.includes(d?.kind) ? d.kind : "otro", label: cleanText(d?.label, 60), value: cleanText(d?.value, 300) })).filter(d => d.value);
      const list = loadCollection(file), now = new Date().toISOString(), existing = input.id && list.find(c => c.id === input.id);
      const contact = { ...(existing || { id: crypto.randomUUID(), createdAt: now, createdBy: user.name }), name, area, description, details, updatedAt: now, updatedBy: user.name };
      if (existing) list[list.indexOf(existing)] = contact; else list.push(contact);
      saveCollection(file, list);return json(res, existing ? 200 : 201, contact);
    }).catch(() => json(res, 400, { error: "No se pudo guardar el contacto." }));
    if (req.method === "DELETE") {
      const id = new URL(req.url, "http://x").searchParams.get("id"), list = loadCollection(file), rest = list.filter(c => c.id !== id);
      if (rest.length === list.length) return json(res, 404, { error: "El contacto ya no existe." });
      saveCollection(file, rest);return json(res, 200, { deleted: true });
    }
    return json(res, 405, { error: "Método no permitido." });
  }

  if (requestPath === "/api/billing" && req.method === "GET") {
    const user = requireUser(req, res);if (!user) return;
    const entries = loadCollection(billingFile).sort((a,b) => String(b.createdAt).localeCompare(String(a.createdAt)));
    const lastRead = loadCollection(billingReadsFile).find(item => item.userId === user.id)?.readAt || "";
    const unreadCount = entries.filter(item => item.employeeId !== user.id && String(item.createdAt) > lastRead).length;
    return json(res, 200, { entries, unreadCount });
  }
  if (requestPath === "/api/billing" && req.method === "POST") {
    const user = requireUser(req, res);if (!user) return;
    return readJson(req, 64 * 1024).then(({ date, client, description, hours }) => {
      const workDate = cleanText(date, 10), clientName = cleanText(client, 160), workDescription = cleanText(description, 1500), duration = cleanText(hours, 8);
      const allowedHours = new Set([...Array.from({ length: 24 }, (_, index) => String((index + 1) / 2)), "12+"]);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(workDate)) return json(res, 400, { error: "Indique una fecha válida." });
      if (!workDescription) return json(res, 400, { error: "Describa el trabajo realizado." });
      if (!allowedHours.has(duration)) return json(res, 400, { error: "Seleccione unas horas válidas." });
      const entries = loadCollection(billingFile);
      const entry = { id: crypto.randomUUID(), date: workDate, client: clientName, description: workDescription, hours: duration, employeeId: user.id, employee: user.name, createdAt: new Date().toISOString() };
      entries.push(entry);saveCollection(billingFile, entries.slice(-10000));
      push.notify(adminIds(user.id), "facturacion", { title: "Nuevo trabajo para facturar", body: preview(`${user.name}${clientName ? ` · ${clientName}` : ""}: ${workDescription}`), url: "/#ir=facturacion", tag: "facturacion" });
      return json(res, 201, entry);
    }).catch(() => json(res, 400, { error: "No se pudo guardar el trabajo para facturación." }));
  }
  if (requestPath === "/api/billing/read" && req.method === "POST") {
    const user = requireUser(req, res);if (!user) return;
    const reads = loadCollection(billingReadsFile), index = reads.findIndex(item => item.userId === user.id);
    const record = { userId: user.id, readAt: new Date().toISOString() };
    if (index >= 0) reads[index] = record;else reads.push(record);
    saveCollection(billingReadsFile, reads);return json(res, 200, { read: true });
  }

  // Cierres anuales compartidos por todo el despacho: { "2026": { "<cliente>": estado } } en DATA_DIR/cierres-anuales.json
  // Tipo de cuentas anuales: magnitudes de n-2, n-1 y n (de las bases de AMCOMTA y lo escrito a mano) y su clasificación
  if (requestPath === "/api/contabilidad/magnitudes" && ["GET", "PUT"].includes(req.method)) {
    if (!requireUser(req, res)) return;
    if (req.method === "PUT") return readJson(req, 4096).then(({ client, year, field, value }) => {
      if (!cleanText(client, 200) || !/^\d{4}$/.test(String(year)) || !["activo", "cifra", "trabajadores"].includes(field)) return json(res, 400, { error: "Datos no válidos." });
      amcomta.setManualMagnitude(cleanText(client, 200), String(year), field, value);
      return magnitudesResponse(cleanText(client, 200), null).then(result => json(res, 200, result));
    }).catch(() => json(res, 400, { error: "No se pudo guardar el dato." }));
    const params = new URL(req.url, "http://x").searchParams, client = cleanText(params.get("client"), 200);
    if (!client) return json(res, 400, { error: "Indica el cliente." });
    return magnitudesResponse(client, Number(params.get("year")) || null).then(result => json(res, 200, result)).catch(error => { console.error("Magnitudes:", error.message); json(res, 500, { error: "No se pudo calcular el tipo de cuentas anuales." }); });
  }
  // Finanzas del área de cliente: ventas, compras, cobros y pagos pendientes y contactos, sacados de su contabilidad
  if (requestPath === "/api/finanzas" && req.method === "GET") {
    if (!requireUser(req, res)) return;
    const client = cleanText(new URL(req.url, "http://x").searchParams.get("client"), 200);
    if (!client) return json(res, 400, { error: "Indica el cliente." });
    return amcomta.load(client).then(record => json(res, 200, finanzas.build(record))).catch(error => { console.error("Finanzas:", error.message); json(res, 500, { error: "No se pudieron leer los datos de la contabilidad." }); });
  }
  // Análisis financiero trimestral: masas, Balance y PyG al cierre de cada trimestre de cada año guardado
  if (requestPath === "/api/analisis" && req.method === "GET") {
    if (!requireUser(req, res)) return;
    const client = cleanText(new URL(req.url, "http://x").searchParams.get("client"), 200);
    if (!client) return json(res, 400, { error: "Indica el cliente." });
    return amcomta.quartersOf(client).then(({ connected, record, years }) => {
      const meta = loadMetadata().clients.find(c => (c.id || c.name) === client || c.name === client) || {};
      json(res, 200, { connected, empresa: record?.empresa || meta.name || client, cif: meta.cif || "", actualizado: record?.actualizado || "", ejercicio: record?.cuentasAnuales?.ejercicio || "", años: analisisDatos.build(years) });
    }).catch(error => { console.error("Análisis financiero:", error.message); json(res, 500, { error: "No se pudo preparar el análisis financiero." }); });
  }
  // Configuración del análisis de cada cliente: sector, indicadores elegidos y comentarios de cada informe
  if (requestPath === "/api/analisis/config") {
    if (!requireUser(req, res)) return;
    const file = path.join(dataDirectory, "analisis-config.json");
    const loadAll = () => { try { return JSON.parse(fs.readFileSync(file, "utf8")) || {}; } catch { return {}; } };
    const client = cleanText(new URL(req.url, "http://x").searchParams.get("client"), 200);
    if (!client) return json(res, 400, { error: "Indica el cliente." });
    if (req.method === "GET") return json(res, 200, loadAll()[client] || {});
    if (req.method === "PUT") return readJson(req, 256 * 1024).then(input => {
      if (!input || typeof input !== "object" || Array.isArray(input)) return json(res, 400, { error: "Datos no válidos." });
      const all = loadAll();all[client] = { sector: cleanText(input.sector, 40), indicadores: Array.isArray(input.indicadores) ? input.indicadores.map(id => cleanText(id, 40)).filter(Boolean).slice(0, 80) : null, comparar: cleanText(input.comparar, 20), comentarios: input.comentarios && typeof input.comentarios === "object" ? input.comentarios : {}, updatedAt: new Date().toISOString() };
      fs.mkdirSync(dataDirectory, { recursive: true });fs.writeFileSync(file, JSON.stringify(all));
      return json(res, 200, all[client]);
    }).catch(() => json(res, 400, { error: "No se pudo guardar." }));
    return json(res, 405, { error: "Método no permitido." });
  }
  // Balance y PyG (modelo PYMES) con la contabilidad del cliente, y los saldos para proponer la aplicación del resultado
  if (requestPath === "/api/cierres/cuentas" && req.method === "GET") {
    if (!requireUser(req, res)) return;
    const client = cleanText(new URL(req.url, "http://x").searchParams.get("client"), 200);
    if (!client) return json(res, 400, { error: "Indica el cliente." });
    return amcomta.load(client).then(record => {
      if (!record) return json(res, 200, { connected: false });
      const result = cuentasAnuales.build(record);
      if (!result) return json(res, 200, { connected: true, needsUpload: true });
      const s = record.cuentasAnuales.saldos || {}, sum = re => Math.round(Object.entries(s).filter(([c]) => re.test(c)).reduce((t, [, v]) => t + v, 0) * 100) / 100;
      return json(res, 200, { connected: true, empresa: record.empresa, actualizado: record.actualizado, ...result, patrimonio: { capital: -sum(/^10[0-2]/), reservaLegal: -sum(/^112/), negativos: sum(/^121/), remanente: -sum(/^120/) } });
    }).catch(error => { console.error("Cuentas anuales:", error.message); json(res, 500, { error: "No se pudieron leer las cuentas de la contabilidad." }); });
  }
  // Documentos del cierre anual adjuntados desde la app (acta firmada, acuse…): se guardan en el servidor, uno por
  // documento y cliente. Los datos (nombre, tamaño, quién y cuándo) van en cierres-adjuntos.json.
  if (requestPath === "/api/cierres/adjunto") {
    const user = requireUser(req, res); if (!user) return;
    const params = new URL(req.url, "http://x").searchParams, year = String(params.get("year") || ""), client = cleanText(params.get("client"), 200), doc = String(params.get("doc") || "");
    if (!/^\d{4}$/.test(year) || !client || !/^[a-zA-Z]{2,40}$/.test(doc)) return json(res, 400, { error: "Datos no válidos." });
    const folder = path.join(dataDirectory, "cierres-adjuntos", year, crypto.createHash("sha1").update(client).digest("hex").slice(0, 20)), file = path.join(folder, `${doc}.bin`);
    const all = loadAnnualAttachments(), entry = all[year]?.[client]?.[doc];
    const cleanName = value => String(value || "").replace(/[\\/:*?"<>|\x00-\x1f]/g, " ").replace(/\s+/g, " ").trim().slice(0, 160);
    if (req.method === "GET") {
      if (!entry || !fs.existsSync(file)) return json(res, 404, { error: "No hay documento adjunto." });
      res.writeHead(200, { "Content-Type": entry.type || "application/pdf", "Content-Disposition": `${params.get("download") ? "attachment" : "inline"}; filename*=UTF-8''${encodeURIComponent(entry.name)}`, "Cache-Control": "no-store" });
      return fs.createReadStream(file).pipe(res);
    }
    const store = () => { fs.mkdirSync(path.dirname(annualAttachmentsFile()), { recursive: true }); fs.writeFileSync(annualAttachmentsFile(), JSON.stringify(all)); };
    if (req.method === "POST") {
      const name = cleanName(params.get("name")), type = String(req.headers["content-type"] || "application/pdf").split(";")[0].slice(0, 100);
      if (!name) return json(res, 400, { error: "Indica el nombre del documento." });
      return readBuffer(req, 40 * 1024 * 1024).then(buffer => {
        if (!buffer.length) return json(res, 400, { error: "El archivo está vacío." });
        fs.mkdirSync(folder, { recursive: true }); fs.writeFileSync(file, buffer);
        ((all[year] ||= {})[client] ||= {})[doc] = { name, type, size: buffer.length, at: new Date().toISOString(), by: user.name || "" };
        store(); return json(res, 200, all[year][client][doc]);
      }).catch(() => json(res, 400, { error: "No se pudo adjuntar el documento (máximo 40 MB)." }));
    }
    if (req.method === "PUT") return readJson(req, 4096).then(input => {
      const name = cleanName(input?.name);
      if (!entry || !name) return json(res, 400, { error: "No se pudo cambiar el nombre." });
      entry.name = name; store(); return json(res, 200, entry);
    }).catch(() => json(res, 400, { error: "No se pudo cambiar el nombre." }));
    if (req.method === "DELETE") {
      try { fs.unlinkSync(file); } catch {}
      if (all[year]?.[client]) { delete all[year][client][doc]; store(); }
      return json(res, 200, { ok: true });
    }
    return json(res, 405, { error: "Método no permitido." });
  }
  // Memoria de las cuentas anuales (modelo PYMES del despacho) con los datos del cliente
  if (requestPath === "/api/cierres/memoria" && req.method === "GET") {
    if (!requireUser(req, res)) return;
    const params = new URL(req.url, "http://x").searchParams, client = cleanText(params.get("client"), 200), year = Number(params.get("year")) || new Date().getFullYear();
    if (!client) return json(res, 400, { error: "Indica el cliente." });
    return buildMemoria(client, year).then(({ buffer, filename }) => {
      res.writeHead(200, { "Content-Type": "application/vnd.openxmlformats-officedocument.wordprocessingml.document", "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(filename)}`, "Cache-Control": "no-store" });
      res.end(buffer);
    }).catch(error => { console.error("Memoria:", error.message); json(res, 500, { error: "No se pudo generar la memoria." }); });
  }
  // Revisión automática del cierre con la contabilidad real: un paso concreto (de momento, 0 = aplicación del resultado)
  if (requestPath === "/api/cierres/revision" && req.method === "GET") {
    if (!requireUser(req, res)) return;
    const params = new URL(req.url, "http://x").searchParams, client = cleanText(params.get("client"), 200), step = Number(params.get("paso"));
    if (!client || !cierreRevision.steps.includes(step)) return json(res, 400, { error: "Paso de revisión no disponible." });
    return cierreRevision.review(step, client).then(result => json(res, 200, result)).catch(error => { console.error("Revisión del cierre:", error.message); json(res, 500, { error: "No se pudo revisar con la contabilidad." }); });
  }
  if (requestPath === "/api/cierres" || requestPath.startsWith("/api/cierres/")) {
    const user = requireUser(req, res); if (!user) return;
    const file = path.join(dataDirectory, "cierres-anuales.json");
    const load = () => { try { const v = JSON.parse(fs.readFileSync(file, "utf8")); return v && typeof v === "object" && !Array.isArray(v) ? v : {}; } catch { return {}; } };
    const save = data => { fs.mkdirSync(dataDirectory, { recursive: true }); const tmp = file + ".tmp"; fs.writeFileSync(tmp, JSON.stringify(data), { mode: 0o600 }); fs.renameSync(tmp, file); };
    if (requestPath === "/api/cierres" && req.method === "GET") {
      const year = String(new URL(req.url, "http://x").searchParams.get("year") || "");
      if (!/^\d{4}$/.test(year)) return json(res, 400, { error: "Año no válido." });
      // Con los documentos adjuntados desde la app de cada cliente
      const result = load()[year] || {}, attachments = loadAnnualAttachments()[year] || {};
      for (const [client, docs] of Object.entries(attachments)) if (Object.keys(docs).length) result[client] = { ...(result[client] || {}), adjuntos: docs };
      return json(res, 200, result);
    }
    const match = requestPath.match(/^\/api\/cierres\/(\d{4})\/(.+)$/);
    if (match && req.method === "PUT") {
      const year = match[1], client = cleanText(decodeURIComponent(match[2]), 200);
      if (!client) return json(res, 400, { error: "Cliente no válido." });
      return readJson(req, 256 * 1024).then(state => {
        if (!state || typeof state !== "object" || Array.isArray(state)) return json(res, 400, { error: "Datos no válidos." });
        const data = load(); data[year] = data[year] || {};
        const previous = data[year][client] || {};
        delete state.adjuntos; // los adjuntos se guardan aparte (cierres-adjuntos.json)
        // Una vez iniciado, el cierre no vuelve a quedar sin iniciar por un guardado de otra pantalla desactualizada
        if (previous.started && !state.started) { state.started = true; state.startedDate = state.startedDate || previous.startedDate || ""; }
        data[year][client] = { ...state, updatedAt: new Date().toISOString() };
        save(data);
        try { syncAnnualReviewTask(year, client, data[year][client], user); } catch (error) { console.error("Tarea de incidencias del cierre", error); }
        return json(res, 200, data[year][client]);
      }).catch(() => json(res, 400, { error: "No se pudo guardar el cierre." }));
    }
    return json(res, 404, { error: "No encontrado." });
  }

  if (requestPath === "/api/inspections" && ["GET","POST"].includes(req.method)) {
    const user=requireUser(req,res);if(!user)return;
    const inspectionsFile=path.join(dataDirectory,"inspections.json");
    if(req.method==="GET")return json(res,200,loadCollection(inspectionsFile));
    return readJson(req,256*1024).then(input=>{
      const safe=value=>typeof value==="string"&&value.trim()&&value.length<=140&&!/[\\/:*?"<>|\x00-\x1f]/.test(value)&&!/[. ]$/.test(value);
      const date=value=>typeof value==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(value)&&Number.isFinite(Date.parse(value))&&new Date(value).toISOString().slice(0,10)===value;
      if(!/^[a-zA-Z0-9-]{10,80}$/.test(input.id||"")||!safe(input.client)||!safe(input.reference)||!date(input.notificationDate)||!date(input.deadline)||input.deadline<input.notificationDate||!Number.isInteger(input.year)||input.year<2000||input.year>2200||!safe(input.filename))return json(res,400,{error:"Revisa cliente, referencia y fechas."});
      const assigned=teamMember(input.assignedId||user.id);
      if(!assigned)return json(res,400,{error:"Selecciona un trabajador válido."});
      const records=loadCollection(inspectionsFile);
      const existing=records.find(r=>r.id===input.id);
      if(existing)return json(res,200,existing);
      if(records.some(r=>r.client===input.client&&r.year===input.year&&r.reference.toLocaleLowerCase("es")===input.reference.toLocaleLowerCase("es")))return json(res,409,{error:"Ya existe una notificación con esa referencia para este cliente y año."});
      const record={id:input.id,assignedId:assigned.id,assigned:assigned.name,client:input.client,reference:input.reference,notificationDate:input.notificationDate,deadline:input.deadline,year:input.year,filename:input.filename,folder:"Notificación ("+input.reference+")",creatorId:user.id,createdAt:new Date().toISOString(),taskId:"inspection-"+input.id};
      const tasks=loadCollection(tasksFile);
      if(!tasks.some(task=>task.id===record.taskId)){
        tasks.push({id:record.taskId,client:record.client,assignedId:assigned.id,assigned:assigned.name,creatorId:user.id,concept:"Inspecciones",customConcept:"Notificación "+record.reference,description:"Atender notificación "+record.reference+"\nDocumentación: "+record.client+"/DECLARACIONES/"+record.year+"/"+record.folder,startDate:record.notificationDate,finalDate:record.deadline,status:"pending",sourceType:"inspection",sourceInspectionId:record.id,updatedAt:record.createdAt});
        saveCollection(tasksFile,tasks);
      }
      records.push(record);saveCollection(inspectionsFile,records);return json(res,201,record);
    }).catch(()=>json(res,400,{error:"No se pudo guardar la notificación y su tarea. Puedes volver a intentarlo."}));
  }

  // Documentos adjuntos a una tarea: se guardan en el servidor, cada uno con su id; la tarea lleva la lista
  // (attachments: [{ id, name, size, type }]).
  if (requestPath === "/api/tasks/adjunto") {
    const user = requireUser(req, res);if (!user) return;
    const params = new URL(req.url, "http://x").searchParams, taskId = cleanText(params.get("task"), 160), fileId = String(params.get("id") || "");
    if (!taskId || /[\\/]|\.\./.test(taskId)) return json(res, 400, { error: "Tarea no válida." });
    const folder = path.join(dataDirectory, "tareas-adjuntos", crypto.createHash("sha1").update(taskId).digest("hex").slice(0, 24));
    const safeId = /^[a-z0-9]{6,40}$/.test(fileId) ? fileId : "";
    if (req.method === "POST") {
      const name = String(params.get("name") || "").replace(/[\\/:*?"<>|\x00-\x1f]/g, " ").replace(/\s+/g, " ").trim().slice(0, 180);
      if (!name) return json(res, 400, { error: "Indica el nombre del documento." });
      const type = String(req.headers["content-type"] || "application/octet-stream").split(";")[0].slice(0, 100);
      return readBuffer(req, 40 * 1024 * 1024).then(buffer => {
        if (!buffer.length) return json(res, 400, { error: "El archivo está vacío." });
        const id = crypto.randomBytes(9).toString("hex");
        fs.mkdirSync(folder, { recursive: true });
        fs.writeFileSync(path.join(folder, `${id}.bin`), buffer);
        const meta = { id, name, size: buffer.length, type, at: new Date().toISOString(), by: user.name || "" };
        fs.writeFileSync(path.join(folder, `${id}.json`), JSON.stringify(meta));
        return json(res, 200, meta);
      }).catch(() => json(res, 400, { error: "No se pudo adjuntar el documento (máximo 40 MB)." }));
    }
    if (!safeId) return json(res, 400, { error: "Documento no válido." });
    const file = path.join(folder, `${safeId}.bin`), metaFile = path.join(folder, `${safeId}.json`);
    if (req.method === "GET") {
      let meta = null;try { meta = JSON.parse(fs.readFileSync(metaFile, "utf8")); } catch {}
      if (!meta || !fs.existsSync(file)) return json(res, 404, { error: "El documento ya no está disponible." });
      // Solo se abren dentro del navegador los tipos seguros; el resto se descarga
      const inline = /^(application\/pdf|image\/(png|jpeg|gif|webp)|text\/plain)$/.test(meta.type) && !params.get("download");
      res.writeHead(200, { "Content-Type": inline ? meta.type : "application/octet-stream", "Content-Disposition": `${inline ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(meta.name)}`, "X-Content-Type-Options": "nosniff", "Cache-Control": "no-store" });
      return fs.createReadStream(file).pipe(res);
    }
    if (req.method === "DELETE") { for (const f of [file, metaFile]) try { fs.unlinkSync(f); } catch {} return json(res, 200, { ok: true }); }
    return json(res, 405, { error: "Método no permitido." });
  }
  if (requestPath === "/api/tasks" && req.method === "GET") {
    const user = requireUser(req, res);if (!user) return;
    try { purgeNonLegalAnnualTasks(); } catch {} // si se ha cambiado el tipo de persona de un cliente
    const tasks = loadCollection(tasksFile);
    return json(res, 200, user.role === "admin" ? tasks : tasks.filter(task => task.assignedId === user.id));
  }
  if (requestPath.startsWith("/api/tasks/") && requestPath !== "/api/tasks/sync" && ["PUT", "DELETE"].includes(req.method)) {
    const user = requireUser(req, res);if (!user) return;
    const taskId = cleanText(decodeURIComponent(requestPath.slice("/api/tasks/".length)), 160);
    if (!taskId) return json(res, 400, { error: "Tarea no válida." });
    const tasks = loadCollection(tasksFile), index = tasks.findIndex(task => task.id === taskId);
    if (req.method === "DELETE") {
      const existing = tasks[index];
      if (!existing) return json(res, 200, { deleted: true });
      if (user.role !== "admin" && existing.assignedId !== user.id) return json(res, 403, { error: "No puede eliminar esta tarea." });
      tasks.splice(index, 1);saveCollection(tasksFile, tasks);
      // Con la tarea se borran sus documentos adjuntos
      try { fs.rmSync(path.join(dataDirectory, "tareas-adjuntos", crypto.createHash("sha1").update(taskId).digest("hex").slice(0, 24)), { recursive: true, force: true }); } catch {}
      return json(res, 200, { deleted: true });
    }
    return readJson(req, 256 * 1024).then(task => {
      // Una pantalla con datos antiguos no puede volver a crear la tarea del cierre de un cliente que no es persona jurídica
      if (ANNUAL_TASK_TYPES.has(task.sourceType) && !clientIsLegalEntity(task.sourceClientId || task.client)) return json(res, 200, { ...task, id: taskId, discarded: true });
      const assigned = teamMember(task.assignedId || task.assigned);
      if (!assigned) return json(res, 400, { error: "Seleccione un encargado válido." });
      if (user.role !== "admin" && assigned.id !== user.id) return json(res, 403, { error: "No puede reasignar esta tarea." });
      const saved = { ...task, id: taskId, assignedId: assigned.id, assigned: assigned.name, creatorId: cleanText(task.creatorId || user.id, 80), updatedAt: new Date().toISOString() };
      if (index >= 0) tasks[index] = saved;else tasks.push(saved);
      saveCollection(tasksFile, tasks);return json(res, 200, saved);
    }).catch(() => json(res, 400, { error: "No se pudo guardar la tarea." }));
  }
  if (requestPath === "/api/declaraciones" && req.method === "GET") {
    if (!requireUser(req, res)) return;
    const since = String(new URL(req.url, "http://localhost").searchParams.get("since") || "");
    const all = loadDeclarations(), records = {};
    for (const [key, record] of Object.entries(all)) if (!since || String(record.updatedAt || "") > since) records[key] = record;
    return json(res, 200, { records, now: new Date().toISOString() });
  }
  if (requestPath === "/api/declaraciones" && req.method === "PUT") {
    const user = requireUser(req, res);if (!user) return;
    return readJson(req, 8 * 1024 * 1024).then(({ records }) => {
      if (!records || typeof records !== "object" || Array.isArray(records)) return json(res, 400, { error: "Datos de declaraciones no válidos." });
      const all = loadDeclarations(), now = new Date().toISOString(), saved = {};
      for (const [key, value] of Object.entries(records).slice(0, 5000)) {
        if (!DECLARATION_KEY.test(key) || !value || typeof value !== "object" || Array.isArray(value)) continue;
        // Se combinan los campos con lo que ya hubiera para no perder lo que otro haya anotado en la misma fila.
        all[key] = { data: { ...(all[key]?.data || {}), ...value }, updatedAt: now, updatedBy: user.name || user.id };
        saved[key] = all[key];
      }
      fs.mkdirSync(dataDirectory, { recursive: true });
      const temporary = `${declarationsFile}.tmp`;
      fs.writeFileSync(temporary, JSON.stringify(all), { mode: 0o600 });
      fs.renameSync(temporary, declarationsFile);
      return json(res, 200, { records: saved, now });
    }).catch(() => json(res, 400, { error: "No se pudieron guardar las declaraciones." }));
  }
  if (requestPath === "/api/tasks/sync" && req.method === "PUT") {
    const user = requireUser(req, res);if (!user) return;
    return readJson(req, 1024 * 1024).then(({ tasks }) => {
      if (!Array.isArray(tasks)) return json(res, 400, { error: "Listado de tareas no válido." });
      const current = loadCollection(tasksFile), normalized = tasks.slice(0, 5000).map(task => {
        const assigned = teamMember(task.assignedId || task.assigned);
        if (!task?.id || !assigned) return null;
        if (user.role !== "admin" && assigned.id !== user.id) return null;
        return { ...task, id: cleanText(task.id, 160), assignedId: assigned.id, assigned: assigned.name, creatorId: cleanText(task.creatorId || user.id, 80), updatedAt: new Date().toISOString() };
      }).filter(Boolean);
      let saved;
      if (user.role === "admin") saved = normalized;
      else saved = [...current.filter(task => task.assignedId !== user.id), ...normalized];
      saveCollection(tasksFile, saved);
      // Aviso a quien recibe una tarea nueva o reasignada (no a quien se la asigna a sí mismo).
      const before = new Map(current.map(task => [task.id, task.assignedId]));
      for (const task of saved) if (task.assignedId !== user.id && before.get(task.id) !== task.assignedId && task.status !== "done")
        push.notify(task.assignedId, "tareas", { title: `Nueva tarea de ${user.name}`, body: preview([task.client, task.description || task.title].filter(Boolean).join(": ") || "Tienes una tarea nueva"), url: "/#ir=tareas", tag: `tarea-${task.id}` });
      return json(res, 200, user.role === "admin" ? saved : saved.filter(task => task.assignedId === user.id));
    }).catch(() => json(res, 400, { error: "No se pudieron guardar las tareas." }));
  }
  if (requestPath === "/api/facturas/lector" && req.method === "GET") {
    if (!requireUser(req, res)) return;
    return json(res, 200, invoiceReader.readerStatus());
  }
  // Libros de facturas (emitidas y recibidas) que se guardan al confirmar «Procesar facturas»: los usan los
  // borradores de las declaraciones, sobre todo en clientes sin contabilidad de AMCOMTA.
  if (requestPath === "/api/libros" && ["GET", "POST", "DELETE"].includes(req.method)) {
    const user = requireUser(req, res);if (!user) return;
    const params = new URL(req.url, "http://localhost").searchParams;
    const client = cleanText(params.get("client"), 200);
    if (!client) return json(res, 400, { error: "Selecciona un cliente." });
    const dir = path.join(dataDirectory, "libros"), file = path.join(dir, crypto.createHash("sha1").update(client.toLocaleLowerCase("es")).digest("hex") + ".json");
    const load = () => { try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch { return { client, years: {} }; } };
    const store = data => { fs.mkdirSync(dir, { recursive: true });fs.writeFileSync(file + ".tmp", JSON.stringify(data));fs.renameSync(file + ".tmp", file); };
    const year = String(params.get("year") || "").replace(/\D/g, "").slice(0, 4);
    if (req.method === "GET") { const data = load(), book = data.years[year] || {};return json(res, 200, { client, year, emitidas: book.emitidas || [], recibidas: book.recibidas || [], years: Object.keys(data.years).sort() }); }
    if (req.method === "DELETE") {
      const data = load(), kind = params.get("kind") === "recibidas" ? "recibidas" : "emitidas", id = String(params.get("id") || "");
      if (data.years[year]?.[kind]) { data.years[year][kind] = data.years[year][kind].filter(item => item.id !== id);store(data); }
      return json(res, 200, { deleted: true });
    }
    return readJson(req, 20 * 1024 * 1024).then(body => {
      const kind = body.kind === "recibidas" ? "recibidas" : "emitidas", records = Array.isArray(body.records) ? body.records.slice(0, 5000) : [];
      const data = load();let added = 0, updated = 0;
      for (const raw of records) {
        const fecha = String(raw.fecha || "");if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha)) continue;
        const money = value => Math.round((Number(value) || 0) * 100) / 100;
        const record = { id: cleanText(raw.id, 200), numero: cleanText(raw.numero, 60), fecha, nombre: cleanText(raw.nombre, 200), nif: cleanText(raw.nif, 20), base: money(raw.base), cuota: money(raw.cuota), recargo: money(raw.recargo), retencion: money(raw.retencion), retencionPct: money(raw.retencionPct), total: money(raw.total), concepto: cleanText(raw.concepto, 300), cuenta: cleanText(raw.cuenta, 20), archivo: cleanText(raw.archivo, 240), ruta: cleanText(raw.ruta, 400), intracom: raw.intracom === true, isp: raw.isp === true, clave349: /^[EMHATSIRDC]$/.test(String(raw.clave349 || "")) ? raw.clave349 : "", lineas: (Array.isArray(raw.lineas) ? raw.lineas.slice(0, 20) : []).map(line => ({ base: money(line.base), tipo: money(line.tipo), cuota: money(line.cuota) })), guardado: new Date().toISOString(), por: user.name || "" };
        if (!record.id) continue;
        const book = (data.years[fecha.slice(0, 4)] ||= {}), list = (book[kind] ||= []), index = list.findIndex(item => item.id === record.id);
        if (index >= 0) { list[index] = record;updated++; } else { list.push(record);added++; }
        list.sort((a, b) => a.fecha.localeCompare(b.fecha) || a.numero.localeCompare(b.numero, "es", { numeric: true }));
      }
      store(data);
      json(res, 200, { added, updated });
    }).catch(error => json(res, 400, { error: error.message === "Payload too large" ? "Demasiadas facturas de una vez." : "No se han podido guardar las facturas." }));
  }
  if (requestPath === "/api/contabilidad/fichas" && req.method === "POST") {
    if (!requireUser(req, res)) return;
    return readJson(req).then(({ client, fichas }) => {
      client = cleanText(client, 200);
      if (!client || !Array.isArray(fichas)) return json(res, 400, { error: "Datos incompletos." });
      const record = amcomta.addAccounts(client, fichas.slice(0, 200));
      return record ? json(res, 200, record) : json(res, 404, { error: "El cliente no tiene base de AMCOMTA." });
    }).catch(() => json(res, 400, { error: "No se han podido guardar las cuentas." }));
  }
  // Conector AMCOMTA del NAS: con su propia clave (variable AMCOMTA_CONNECTOR_TOKEN en Railway y en el contenedor).
  if (requestPath.startsWith("/api/conector/amcomta/") && req.method === "POST") {
    const token = process.env.AMCOMTA_CONNECTOR_TOKEN || "", sent = String(req.headers.authorization || "").replace(/^Bearer\s+/i, "");
    if (!token) return json(res, 503, { error: "Falta AMCOMTA_CONNECTOR_TOKEN en el servidor." });
    if (!sent || sent.length !== token.length || !crypto.timingSafeEqual(Buffer.from(sent), Buffer.from(token))) return json(res, 401, { error: "Clave del conector no válida." });
    return readJson(req, 512 * 1024).then(body => {
      if (requestPath === "/api/conector/amcomta/estado") {
        connectorStatus = { visto: new Date().toISOString(), version: cleanText(body.version, 20), bases: (Array.isArray(body.bases) ? body.bases : []).slice(0, 500).map(b => ({ archivo: cleanText(b.archivo, 120), empresa: cleanText(b.empresa, 160), ejercicio: cleanText(b.ejercicio, 4), abierta: b.abierta === true })) };
        return json(res, 200, { fichas: amcomta.pendingFichas() });
      }
      if (requestPath === "/api/conector/amcomta/resultado") { const ok = amcomta.fichaResult(body);if (ok) markChanged("contabilidad");return json(res, ok ? 200 : 404, { ok }); }
      return json(res, 404, { error: "No encontrado." });
    }).catch(() => json(res, 400, { error: "Petición no válida." }));
  }
  if (requestPath === "/api/conector/amcomta" && req.method === "GET") {
    if (!requireUser(req, res)) return;
    return json(res, 200, { configurado: Boolean(process.env.AMCOMTA_CONNECTOR_TOKEN), ...connectorStatus });
  }
  if (requestPath === "/api/contabilidad/fichas/reintentar" && req.method === "POST") {
    if (!requireUser(req, res)) return;
    return readJson(req).then(({ client, cuenta }) => { const record = amcomta.retryFicha(cleanText(client, 200), String(cuenta || "").replace(/\D/g, ""));return record ? json(res, 200, record) : json(res, 404, { error: "No encontrado." }); }).catch(() => json(res, 400, { error: "Petición no válida." }));
  }
  if (requestPath === "/api/contabilidad/mayor" && req.method === "GET") {
    if (!requireUser(req, res)) return;
    const params = new URL(req.url, "http://x").searchParams, client = cleanText(params.get("client"), 200), cuenta = String(params.get("cuenta") || "").replace(/\D/g, "").slice(0, 14);
    if (!client || !cuenta) return json(res, 400, { error: "Indica el cliente y la cuenta." });
    return amcomta.mayor(client, cuenta).then(result => result ? json(res, 200, result) : json(res, 404, { error: "No hay base de AMCOMTA guardada de este cliente." })).catch(error => { console.error("Mayor:", error.message); json(res, 500, { error: "No se pudo leer el mayor de la base." }); });
  }
  if (requestPath === "/api/contabilidad/estado" && req.method === "GET") {
    if (!requireUser(req, res)) return;
    try { return json(res, 200, amcomta.status()); } catch { return json(res, 200, {}); }
  }
  if (requestPath === "/api/contabilidad/base" && ["GET", "POST", "DELETE"].includes(req.method)) {
    const user = requireUser(req, res);if (!user) return;
    const params = new URL(req.url, "http://localhost").searchParams;
    const client = cleanText(params.get("client"), 200);
    if (!client) return json(res, 400, { error: "Selecciona un cliente." });
    if (req.method === "DELETE") { amcomta.remove(client); return json(res, 200, { deleted: true }); }
    if (req.method === "GET") return amcomta.load(client).then(record => json(res, 200, record || { client, proveedores: [], gastos: [] })).catch(() => json(res, 200, { client, proveedores: [], gastos: [] }));
    return readBuffer(req, 300 * 1024 * 1024)
      .then(buffer => { let archivo = "";try { archivo = decodeURIComponent(String(req.headers["x-file-name"] || "")); } catch {} return amcomta.save(client, buffer, user, params.get("force") === "1", archivo); })
      .then(record => json(res, 200, record))
      .catch(error => { console.error("Base de AMCOMTA:", error.message); json(res, error.status || 400, { error: error.status ? error.message : "No se pudo leer la base de datos de AMCOMTA.", empresa: error.empresa }); });
  }
  if (requestPath === "/api/facturas/leer" && req.method === "POST") {
    if (!requireUser(req, res)) return;
    let name = "factura";
    try { name = decodeURIComponent(String(req.headers["x-file-name"] || "factura")).slice(0, 200); } catch {}
    let client = "";
    try { client = cleanText(decodeURIComponent(String(req.headers["x-client"] || "")), 160); } catch {}
    const contentType = String(req.headers["content-type"] || "").split(";")[0].trim();
    return readBuffer(req, invoiceReader.MAX_FILE_BYTES + 1024)
      .then(buffer => { let clientNif = "", tipo = ""; try { clientNif = cleanText(decodeURIComponent(String(req.headers["x-client-nif"] || "")), 20); tipo = String(req.headers["x-invoice-type"] || "").toLowerCase(); } catch {} return invoiceReader.readInvoice(buffer, name, contentType, client, { nif: clientNif, tipo, vehiculos: req.headers["x-vehiculos"] === "1" }); })
      .then(result => json(res, 200, result))
      .catch(error => { console.error("Lector de facturas:", error.message); json(res, error.status && error.status < 600 ? (error.status >= 500 ? 502 : error.status) : 502, { error: error.message || "No se pudo leer la factura." }); });
  }
  if (req.url.split("?")[0] === "/api/verify-record-password" && req.method === "POST") {
    return readJson(req).then(({password}) => {
      const valid = passwordMatches(password);
      res.writeHead(valid ? 204 : 401, valid ? {} : { "Content-Type": "application/json; charset=utf-8" });
      res.end(valid ? undefined : JSON.stringify({ error: "La contraseña no es correcta." }));
    }).catch(() => {
      res.writeHead(400, { "Content-Type": "application/json; charset=utf-8" });
      res.end(JSON.stringify({ error: "No se pudo comprobar la contraseña." }));
    });
  }
  if (req.url.split("?")[0] === "/api/news") {
    // Novedades oficiales (BOE, BOJA, Ayuntamiento y Diputación de Jaén). La lectura de prensa (getNews) queda para «Noticias».
    const force = new URL(req.url, "http://localhost").searchParams.has("refresh");
    return boletines.getNews(force).then(articles => {
      res.writeHead(200, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
      res.end(JSON.stringify(articles));
    }).catch(() => {
      res.writeHead(503, { "Content-Type": "application/json; charset=utf-8" });
      res.end(JSON.stringify([]));
    });
  }
  const pathname = req.url === "/" ? "/index.html" : req.url.split("?")[0];
  const file = path.join(root, pathname);
  if (!file.startsWith(root)) return res.writeHead(403).end("Forbidden");
  fs.readFile(file, (error, data) => {
    if (error) return res.writeHead(404).end("Not found");
    // Imágenes y tipos de letra con versión (?v=…): se guardan en el móvil y no se vuelven a descargar en cada arranque
    const fija = /[?&]v=/.test(req.url) && /\.(png|jpe?g|webp|svg|ico|woff2?)$/i.test(file);
    res.writeHead(200, { "Content-Type": types[path.extname(file)] || "application/octet-stream", "Cache-Control": fija ? "public, max-age=31536000, immutable" : "no-cache, must-revalidate" });
    res.end(data);
  });
}).listen(process.env.PORT || 3000);
