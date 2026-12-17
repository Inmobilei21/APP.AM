/* Importar datos de las fichas de clientes desde el Excel del despacho («NOTIFICACIONES ELECTRÓNICAS Y FIRMAS DIGITALES»).
   Botón «Importar desde Excel» en Gestión → Clientes. Lee la hoja EMPRESAS (y la de cambios de cuenta bancaria), busca
   cada fila en las fichas por CIF o, si no, por nombre, y enseña qué se va a cambiar en cada cliente antes de guardar.
   Si una empresa del Excel no tiene ficha, se crea (con su carpeta). Por defecto solo rellena lo que está vacío en la ficha; se puede marcar «sobrescribir» para cambiar también lo que ya hay.
   Columnas de EMPRESAS (fila 4 en adelante): A nombre · B F/J · C CIF · H/I NIF y nombre del representante de la firma ·
   J correos de notificaciones · K correos DEHU · O certificado asociado · P-S domicilio social · U-AF datos bancarios ·
   AA observaciones · AG/AH representante de la empresa · AI/AJ acceso al Registro · AK/AL formulario de seguridad. */
(() => {
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const norm = s => String(s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9ñ]+/g, " ").trim();
  const txt = v => (v === null || v === undefined ? "" : v instanceof Date ? v.toISOString().slice(0, 10) : String(v)).replace(/\s+/g, " ").trim();
  const cifOf = v => txt(v).toUpperCase().replace(/[^0-9A-Z]/g, "");
  const ibanOf = v => txt(v).toUpperCase().replace(/[^0-9A-Z]/g, "");
  const companyKey = s => norm(s).replace(/\b(s l u|s l l|s l p|s l|s a u|s a|sl|sa|slu|slp|sll|sociedad limitada|sociedad anonima|c b|cb|s coop|scoop)\b/g, " ").replace(/\s+/g, " ").trim();
  const emails = v => [...new Set(txt(v).split(/[;,\s]+/).map(e => e.trim().toLowerCase()).filter(e => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e)))];
  // «GARRIDO MOLINA, JUANA» → «JUANA GARRIDO MOLINA»
  const personName = v => { const s = txt(v); const m = s.match(/^([^,]+),\s*(.+)$/); return m ? `${m[2]} ${m[1]}` : s; };

  // Provincia (nombre) → código de la lista de la app; municipio → nombre tal como está en la lista («Carolina, La»)
  function provinceCode(name) {
    const locations = window.SPAIN_LOCATIONS || {}, n = norm(name);if (!n) return "";
    for (const [code, p] of Object.entries(locations)) { const names = String(p.name).split("/").map(norm); if (names.includes(n) || norm(p.name) === n) return code; }
    for (const [code, p] of Object.entries(locations)) if (norm(p.name).includes(n) || n.includes(norm(p.name))) return code;
    return "";
  }
  function municipalityName(code, name) {
    const list = window.SPAIN_LOCATIONS?.[code]?.municipalities || [], n = norm(name);if (!n) return "";
    const flip = m => { const x = String(m).match(/^(.*),\s*(El|La|Los|Las|L'|Les|Lo|O|A|Os|As|Es|Sa|Ses)$/i); return x ? `${x[2]} ${x[1]}` : m; };
    return list.find(m => norm(m) === n || norm(flip(m)) === n) || list.find(m => norm(flip(m)).replace(/\b(el|la|los|las)\b/g, "").trim() === n.replace(/\b(el|la|los|las)\b/g, "").trim()) || txt(name);
  }

  async function loadXlsx() {
    if (window.XLSX) return;
    await new Promise((ok, ko) => { const s = document.createElement("script"); s.src = "/vendor/xlsx.full.min.js?v=0.18.5"; s.onload = ok; s.onerror = () => ko(new Error("No se ha podido cargar el lector de Excel.")); document.head.append(s); });
  }
  async function loadLocations() {
    if (window.SPAIN_LOCATIONS) return;
    await new Promise(ok => { const s = document.createElement("script"); s.src = "/spain-locations.js"; s.onload = ok; s.onerror = ok; document.head.append(s); });
  }

  function readWorkbook(buffer) {
    const wb = XLSX.read(buffer, { type: "array", cellDates: true });
    const sheet = wb.Sheets["EMPRESAS"] || wb.Sheets[wb.SheetNames[0]];
    const rows = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: "", raw: true }).slice(3).filter(r => txt(r[0]));
    const changesSheet = wb.SheetNames.find(n => /MODIFICACION/i.test(n));
    const newAccounts = new Map();
    if (changesSheet) for (const r of XLSX.utils.sheet_to_json(wb.Sheets[changesSheet], { header: 1, defval: "", raw: true }).slice(1)) {
      if (txt(r[0]) && ibanOf(r[3])) newAccounts.set(companyKey(r[0]), { iban: ibanOf(r[3]), bic: txt(r[4]).toUpperCase(), entidad: txt(r[5]) });
    }
    return rows.map(r => ({
      name: txt(r[0]), tipo: txt(r[1]).toUpperCase() === "F" ? "fisica" : "juridica", cif: cifOf(r[2]) || cifOf(r[19]),
      firmaNif: cifOf(r[7]), firmaNombre: personName(r[8]), firmaNifRaw: txt(r[7]), firmaNombreRaw: txt(r[8]), correosNotificaciones: emails(r[9]), correosDehu: emails(r[10]),
      certificado: txt(r[14]), domicilio: { address: txt(r[15]), postalCode: txt(r[16]).replace(/\D/g, "").padStart(5, "0").replace(/^0{5}$/, ""), municipality: txt(r[17]), province: txt(r[18]) },
      banco: { holder: txt(r[20]), cif: cifOf(r[21]), bic: txt(r[22]).toUpperCase(), ccc: txt(r[23]), iban: ibanOf(r[25]) || ibanOf(r[24]), name: txt(r[27]), address: txt(r[28]), postalCode: txt(r[29]).replace(/\D/g, "").padStart(5, "0").replace(/^0{5}$/, ""), municipality: txt(r[30]), province: txt(r[31]) },
      observaciones: txt(r[26]), representante: personName(r[32]), representanteNif: cifOf(r[33]),
      acceso: { username: txt(r[34]), password: txt(r[35]) }, seguridad: { username: txt(r[36]), password: txt(r[37]) },
      nuevaCuenta: newAccounts.get(companyKey(r[0])) || null
    }));
  }

  // Cambios que propone una fila del Excel sobre la ficha. Devuelve { record, changes: [etiquetas] }
  function proposal(client, row, overwrite) {
    const record = JSON.parse(JSON.stringify(client)), changes = [];
    const put = (obj, key, value, label) => { if (!value) return; const old = obj[key]; if (old === value) return; if (old && !overwrite) return; obj[key] = value; changes.push(label); };
    put(record, "cif", row.cif, "CIF");
    if (!record.personType || overwrite) { if (record.personType !== row.tipo) { record.personType = row.tipo; changes.push(row.tipo === "fisica" ? "Persona física" : "Persona jurídica"); } }
    const reg = record.commercialRegistry = record.commercialRegistry || {};
    put(reg, "certificateName", row.certificado, "Certificado");
    const addr = reg.registeredAddress = reg.registeredAddress || {}, provincia = provinceCode(row.domicilio.province);
    const domicilioAntes = changes.length;
    put(addr, "address", row.domicilio.address, "Domicilio");put(addr, "postalCode", row.domicilio.postalCode, "Domicilio");
    put(addr, "province", provincia, "Domicilio");put(addr, "municipality", provincia ? municipalityName(provincia, row.domicilio.municipality) : row.domicilio.municipality, "Domicilio");
    const bank = reg.bank = reg.bank || {}, bp = provinceCode(row.banco.province);
    put(bank, "holder", row.banco.holder, "Banco");put(bank, "cif", row.banco.cif, "Banco");put(bank, "bic", row.banco.bic, "Banco");put(bank, "ccc", row.banco.ccc, "Banco");
    put(bank, "name", row.banco.name, "Banco");put(bank, "address", row.banco.address, "Banco");put(bank, "postalCode", row.banco.postalCode, "Banco");
    put(bank, "province", bp, "Banco");put(bank, "municipality", bp ? municipalityName(bp, row.banco.municipality) : row.banco.municipality, "Banco");
    bank.ibans = Array.isArray(bank.ibans) ? bank.ibans.filter(Boolean) : [];
    const addIban = (iban, preferred) => { if (!iban) return; if (!bank.ibans.some(i => ibanOf(i) === iban)) { bank.ibans.push(iban); changes.push("IBAN"); } if (preferred || !bank.ibanPreferido) { if (ibanOf(bank.ibanPreferido) !== iban) { bank.ibanPreferido = iban; if (preferred) changes.push("Cuenta nueva preferida"); } } };
    addIban(row.banco.iban, false);
    if (row.nuevaCuenta) { addIban(row.nuevaCuenta.iban, true); if (row.nuevaCuenta.entidad) put(bank, "name", row.nuevaCuenta.entidad, "Banco"); if (row.nuevaCuenta.bic) put(bank, "bic", row.nuevaCuenta.bic, "Banco"); }
    const access = reg.access = reg.access || {}, security = reg.security = reg.security || {};
    put(access, "username", row.acceso.username, "Acceso al Registro");put(access, "password", row.acceso.password, "Acceso al Registro");
    put(security, "username", row.seguridad.username, "Formulario de seguridad");put(security, "password", row.seguridad.password, "Formulario de seguridad");
    if (row.observaciones && !String(reg.observations || "").includes(row.observaciones)) { reg.observations = [reg.observations, row.observaciones].filter(Boolean).join("\n");changes.push("Observaciones"); }
    // Contactos: correos de notificaciones electrónicas y de la DEHU
    record.contacts = Array.isArray(record.contacts) ? record.contacts : [];
    const known = new Set(record.contacts.map(c => String(c.email || "").toLowerCase()).filter(Boolean));
    for (const email of new Set([...row.correosNotificaciones, ...row.correosDehu])) {
      if (known.has(email)) continue;
      const both = row.correosNotificaciones.includes(email) && row.correosDehu.includes(email);
      record.contacts.push({ name: both ? "Notificaciones electrónicas y DEHU" : row.correosDehu.includes(email) ? "Notificaciones DEHU" : "Notificaciones electrónicas", phone: "", email, primary: false });
      known.add(email);changes.push("Contacto (correo)");
    }
    // Todos los correos van también al campo «Correos electrónicos» de la ficha, uno por línea
    const allEmails = [...new Set([...row.correosNotificaciones, ...row.correosDehu])];
    if (allEmails.length) {
      const lines = String(record.emails || "").split(/[\n;,]+/).map(x => x.trim()).filter(Boolean);
      for (const email of allEmails) if (!lines.some(line => line.toLowerCase() === email)) lines.push(email);
      if (lines.join("\n") !== String(record.emails || "").trim()) { record.emails = lines.join("\n");if (!changes.includes("Contacto (correo)")) changes.push("Correos"); }
    }
    // Administrador / representante: se añade como socio administrador si no está ya
    // Administradores: los de las columnas H/I (representante de la firma digital). Si hay varios en la celda
    // (separados por ; o /) se añaden todos. Si no hay, se usa el representante de la empresa (AG/AH).
    const split = v => String(v || "").split(/\s*[;/\n]\s*/).map(x => x.trim()).filter(Boolean);
    const firmaNames = split(row.firmaNombreRaw).map(personName), firmaNifs = split(row.firmaNifRaw).map(cifOf);
    const admins = firmaNames.length ? firmaNames.map((name, i) => ({ name, nif: firmaNifs[i] || (firmaNames.length === 1 ? row.firmaNif : "") })) : row.representante ? [{ name: row.representante, nif: row.representanteNif }] : [];
    const repName = admins[0]?.name || "", repNif = admins[0]?.nif || "";
    if (row.tipo === "juridica" && admins.length) {
      record.partners = Array.isArray(record.partners) ? record.partners : [];
      const found = admins.map(admin => {
        let partner = record.partners.find(p => (admin.nif && cifOf(p.dni) === admin.nif) || norm(p.name) === norm(admin.name));
        if (!partner) { partner = { id: crypto.randomUUID(), name: admin.name, dni: admin.nif, participation: null };record.partners.push(partner);changes.push("Administrador"); }
        else if (!partner.dni && admin.nif) { partner.dni = admin.nif;changes.push("DNI del administrador"); }
        return partner;
      });
      const partner = found[0];
      if (!record.administratorPartnerId || overwrite && record.administratorPartnerId !== partner.id) { if (record.administratorPartnerId !== partner.id) { record.administratorPartnerId = partner.id;if (!changes.includes("Administrador")) changes.push("Administrador"); } }
      if (!record.administrationType) record.administrationType = found.length > 1 ? "Administradores solidarios" : "Administrador único";
      // Lista de administradores de la ficha (un nombre por línea)
      const lines = String(record.administrators || "").split(/\n+/).map(x => x.trim()).filter(Boolean);
      for (const admin of admins) if (!lines.some(line => norm(line) === norm(admin.name))) lines.push(admin.name);
      if (lines.join("\n") !== String(record.administrators || "").trim()) record.administrators = lines.join("\n");
    } else if (row.tipo === "fisica" && repNif && !record.representativeNif) { record.representative = repName;record.representativeNif = repNif;changes.push("Representante"); }
    return { record, changes: [...new Set(changes)], domicilio: changes.length > domicilioAntes };
  }

  function match(clients, row) {
    if (row.cif) { const byCif = clients.find(c => cifOf(c.cif) === row.cif); if (byCif) return { client: byCif, how: "CIF" }; }
    const key = companyKey(row.name);
    const byName = clients.find(c => companyKey(c.name) === key || companyKey(c.id) === key);
    return byName ? { client: byName, how: "nombre" } : null;
  }

  async function open() {
    document.querySelector(".client-import-shell")?.remove();
    const shell = document.createElement("div");shell.className = "client-import-shell";
    shell.innerHTML = `<div class="client-import-backdrop" data-ci-close></div><section class="client-import" role="dialog" aria-modal="true" aria-label="Importar fichas desde Excel">
      <header><div><p class="eyebrow">GESTIÓN · CLIENTES</p><h2>Importar datos desde Excel</h2><small>Excel de notificaciones electrónicas y firmas digitales (hoja EMPRESAS).</small></div><button type="button" class="modal-close" data-ci-close aria-label="Cerrar">×</button></header>
      <div class="client-import-body"><label class="client-import-drop"><input type="file" accept=".xlsx,.xls" data-ci-file><strong>Elige el Excel</strong><span>Se leen domicilio social, datos bancarios, administrador o representante, correos de notificaciones, certificado y accesos al Registro Mercantil.</span></label>
      <label class="client-import-overwrite"><input type="checkbox" data-ci-overwrite> Sobrescribir los datos que ya tenga la ficha (si no, solo se rellena lo que está vacío)</label><div data-ci-result></div></div>
      <footer><small data-ci-summary></small><div><button type="button" class="secondary-button" data-ci-close>Cancelar</button><button type="button" class="primary blue-button" data-ci-apply disabled>Aplicar</button></div></footer></section>`;
    document.body.append(shell);
    const close = () => shell.remove();
    shell.querySelectorAll("[data-ci-close]").forEach(b => b.addEventListener("click", close));
    let rows = [], clients = [], plan = [];
    const result = shell.querySelector("[data-ci-result]"), apply = shell.querySelector("[data-ci-apply]"), summary = shell.querySelector("[data-ci-summary]"), overwrite = shell.querySelector("[data-ci-overwrite]");
    // Nombre válido para la ficha y su carpeta (sin puntos ni espacios al final ni caracteres que Windows no admite)
    const cleanName = name => txt(name).replace(/[\\/:*?"<>|]/g, " ").replace(/\s+/g, " ").replace(/[. ]+$/, "").trim();
    const build = () => {
      // Una entrada por cliente: si el Excel trae varias filas de la misma empresa, se suman sobre la misma ficha
      const working = clients.map(c => ({ ...c })), byId = new Map();
      plan = [];
      for (const row of rows) {
        let m = match(working, row), create = false;
        if (!m) {
          const name = cleanName(row.name);if (!name) continue;
          const blank = { id: name, name, cif: "", personType: row.tipo, periodicity: "trimestral", obligations: {}, active: true };
          working.push(blank);m = { client: blank, how: "ficha nueva" };create = true;
        }
        const id = m.client.id || m.client.name, p = proposal(m.client, row, overwrite.checked || create || Boolean(byId.get(id)?.create));
        Object.assign(m.client, p.record);
        let entry = byId.get(id);
        if (!entry) { entry = { row, match: m, create, record: m.client, changes: [], selected: false };byId.set(id, entry);plan.push(entry); }
        entry.changes = [...new Set([...entry.changes, ...p.changes])];entry.record = m.client;
        entry.selected = entry.create || entry.changes.length > 0;
      }
      const withChanges = plan.filter(p => !p.create && p.changes.length), same = plan.filter(p => !p.create && !p.changes.length), nuevas = plan.filter(p => p.create), listed = [...nuevas, ...withChanges];
      result.innerHTML = `<div class="client-import-stats"><span><b>${rows.length}</b> filas en el Excel</span><span class="ok"><b>${withChanges.length}</b> fichas con datos nuevos</span><span class="warn"><b>${nuevas.length}</b> fichas nuevas</span><span><b>${same.length}</b> ya al día</span></div>
        ${listed.length ? `<div class="client-import-table"><table><thead><tr><th><input type="checkbox" data-ci-all checked aria-label="Seleccionar todas"></th><th>Cliente</th><th>Encontrado por</th><th>Se rellena</th></tr></thead><tbody>${listed.map(p => `<tr><td><input type="checkbox" data-ci-row="${plan.indexOf(p)}" checked></td><td><strong>${esc(p.match.client.name)}</strong><small>${esc(p.match.client.cif || p.row.cif || "")}</small></td><td>${p.create ? '<span class="client-import-chip new">Ficha nueva</span>' : p.match.how}</td><td>${p.changes.map(c => `<span class="client-import-chip">${esc(c)}</span>`).join("")}</td></tr>`).join("")}</tbody></table></div>` : '<p class="client-import-empty">No hay datos nuevos que añadir a las fichas.</p>'}`;
      const sync = () => { const n = plan.filter(p => p.selected).length, c = plan.filter(p => p.selected && p.create).length; apply.disabled = !n; apply.textContent = n ? `Aplicar a ${n} ficha${n === 1 ? "" : "s"}` : "Aplicar"; summary.textContent = n ? `${c ? `Se crean ${c} ficha${c === 1 ? "" : "s"} nueva${c === 1 ? "" : "s"} con su carpeta. ` : ""}Se guardan en el servidor y las verá todo el despacho.` : ""; };
      result.querySelectorAll("[data-ci-row]").forEach(box => box.addEventListener("change", () => { plan[Number(box.dataset.ciRow)].selected = box.checked; sync(); }));
      result.querySelector("[data-ci-all]")?.addEventListener("change", e => { result.querySelectorAll("[data-ci-row]").forEach(box => { box.checked = e.target.checked; plan[Number(box.dataset.ciRow)].selected = e.target.checked; }); sync(); });
      sync();
    };
    // Carpeta del cliente nuevo con las subcarpetas habituales (igual que al darlo de alta a mano)
    async function createFolders(root, name) {
      const client = await root.getDirectoryHandle(name, { create: true }), folders = {};
      for (const f of defaultClientFolders) folders[f] = await client.getDirectoryHandle(f, { create: true });
      if (folders["CONTABILIDAD"]) { const year = await folders["CONTABILIDAD"].getDirectoryHandle(String(new Date().getFullYear()), { create: true }); for (const sub of ["1T", "2T", "3T", "4T", "BANCOS"]) await year.getDirectoryHandle(sub, { create: true }); }
    }
    shell.querySelector("[data-ci-file]").addEventListener("change", async e => {
      const file = e.target.files[0];if (!file) return;
      result.innerHTML = '<p class="client-import-empty">Leyendo el Excel…</p>';
      try {
        await Promise.all([loadXlsx(), loadLocations()]);
        rows = readWorkbook(new Uint8Array(await file.arrayBuffer()));
        clients = await getAllClientMetadata();
        if (!rows.length) throw new Error("No se han encontrado filas de clientes en la hoja EMPRESAS.");
        build();
      } catch (error) { result.innerHTML = `<p class="client-import-empty">${esc(error.message || "No se ha podido leer el Excel.")}</p>`; }
    });
    overwrite.addEventListener("change", () => { if (rows.length) build(); });
    apply.addEventListener("click", async () => {
      const todo = plan.filter(p => p.selected);if (!todo.length) return;
      apply.disabled = true;let done = 0, created = 0, failed = [], sinCarpeta = [];
      // Carpeta de clientes (servidor o carpeta conectada) para crear las de las fichas nuevas
      let root = null;
      if (todo.some(p => p.create)) { try { root = await getSavedHandle("clients-folder"); if (root && await root.requestPermission({ mode: "readwrite" }) !== "granted") root = null; } catch { root = null; } }
      for (const p of todo) {
        summary.textContent = `Guardando ${done + 1} de ${todo.length}…${p.create && root ? " (creando carpetas)" : ""}`;
        try {
          if (p.create) { if (root) { try { await createFolders(root, p.record.name); } catch { sinCarpeta.push(p.record.name); } } else sinCarpeta.push(p.record.name); }
          await saveClientMetadata(p.record); done++; if (p.create) created++;
        } catch (error) { failed.push(`${p.match.client.name}: ${error.message}`); }
      }
      result.innerHTML = `<div class="client-import-done"><strong>${done - created} ficha${done - created === 1 ? "" : "s"} actualizada${done - created === 1 ? "" : "s"}${created ? ` y ${created} nueva${created === 1 ? "" : "s"}` : ""}</strong>${failed.length ? `<p>No se pudieron guardar:</p><ul>${failed.map(f => `<li>${esc(f)}</li>`).join("")}</ul>` : "<p>Ya puedes revisarlas en Gestión → Clientes.</p>"}${sinCarpeta.length ? `<details class="client-import-missing"><summary>La ficha está creada, pero no se pudo crear la carpeta de ${sinCarpeta.length} cliente${sinCarpeta.length === 1 ? "" : "s"} (conecta la carpeta de Clientes y vuelve a importar, o créala al abrir su ficha y guardar)</summary><ul>${sinCarpeta.map(n => `<li>${esc(n)}</li>`).join("")}</ul></details>` : ""}</div>`;
      summary.textContent = "";apply.hidden = true;
      if (typeof renderManagement === "function" && document.querySelector("#managementCount")) try { renderManagement(); } catch {}
    });
  }
  window.openClientExcelImport = open;

  // Botón en la barra de Gestión → Clientes (se añade cuando aparece la pantalla)
  const addButton = () => {
    const toolbar = document.querySelector(".management-client-toolbar");
    if (!toolbar || toolbar.querySelector("[data-client-import]")) return;
    const button = document.createElement("button");button.type = "button";button.className = "client-import-button";button.dataset.clientImport = "";
    button.innerHTML = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><path d="M14 3v6h6M9 13l2 2 4-4"/></svg>Importar desde Excel';
    button.addEventListener("click", open);
    toolbar.append(button);
  };
  new MutationObserver(addButton).observe(document.body, { childList: true, subtree: true });
  addButton();
})();
