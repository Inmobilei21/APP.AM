/* Gestión › Usuarios clientes: «Invitar / Reenviar» crea la cuenta del cliente (contraseña provisional) y le manda
   el correo con sus datos; «Bloquear» le corta el acceso. La tabla muestra el estado real (servidor). */
(() => {
  const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  async function api(url, body) {
    const r = await fetch(url, body ? { method: "POST", headers: { "Content-Type": "application/json" }, credentials: "same-origin", body: JSON.stringify(body) } : { credentials: "same-origin" });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(d.error || `Error ${r.status}`);
    return d;
  }
  function aviso(titulo, html, botones = [{ texto: "Entendido" }]) {
    const w = document.createElement("div");
    w.style.cssText = "position:fixed;inset:0;z-index:9000;display:grid;place-items:center;padding:16px;background:rgba(7,22,40,.45)";
    w.innerHTML = `<div style="width:100%;max-width:460px;background:#fff;border-radius:20px;padding:24px;box-shadow:0 20px 50px rgba(7,22,40,.3);font:15px/1.5 inherit;color:#101a33">
      <h3 style="margin:0 0 10px;font-size:19px">${esc(titulo)}</h3><div style="color:#4b5565">${html}</div>
      <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:20px">${botones.map((b, i) => `<button data-i="${i}" type="button" style="padding:11px 16px;border-radius:12px;border:${b.principal ? "0" : "1px solid #d8deea"};background:${b.principal ? "#101f6b" : "#fff"};color:${b.principal ? "#fff" : "#101a33"};font:600 14px inherit;cursor:pointer">${esc(b.texto)}</button>`).join("")}</div></div>`;
    document.body.appendChild(w);
    return new Promise(resolve => w.querySelectorAll("[data-i]").forEach(b => b.onclick = () => { w.remove(); resolve(Number(b.dataset.i)); }));
  }
  const registros = () => { try { return clientPortalAccessRecords(); } catch { return {}; } };

  // Estado real desde el servidor → los registros que pinta la tabla.
  let sincronizando = false, ultimo = 0, bloqueos = new Map();
  // Aviso en la fila del cliente bloqueado por intentos fallidos, con botón para desbloquearlo.
  function marcarBloqueos() {
    document.querySelectorAll("[data-invite-client]").forEach(b => {
      const nombre = b.dataset.inviteClient, hasta = bloqueos.get(nombre), celda = b.parentElement, previo = celda?.querySelector(".pc-intentos");
      if (!hasta || hasta < Date.now()) { previo?.remove(); return; }
      if (previo) return;
      const d = document.createElement("div"); d.className = "pc-intentos";
      d.style.cssText = "margin-top:6px;font-size:12px;color:#b42318;display:flex;gap:6px;align-items:center;flex-wrap:wrap";
      d.innerHTML = `⚠ Bloqueado por intentos fallidos hasta las ${esc(new Date(hasta).toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" }))}<button type="button" data-unlock-client="${esc(nombre)}" style="border:1px solid #f1c4bf;background:#fff;color:#b42318;border-radius:999px;padding:3px 10px;font:600 12px inherit;cursor:pointer">Desbloquear</button>`;
      celda.appendChild(d);
    });
  }
  async function sincronizar(forzar) {
    if (sincronizando || (!forzar && Date.now() - ultimo < 15000)) return;
    sincronizando = true; ultimo = Date.now();
    try {
      const { cuentas } = await api("/api/portal-clientes"), actuales = registros(), porCarpeta = new Map(cuentas.map(c => [c.carpeta, c]));
      bloqueos = new Map(cuentas.filter(c => c.bloqueoIntentos).map(c => [c.carpeta, c.bloqueoIntentos]));
      let cambio = false;
      const nombres = [...document.querySelectorAll("[data-invite-client]")].map(b => b.dataset.inviteClient);
      for (const nombre of new Set([...nombres, ...porCarpeta.keys()])) {
        const c = porCarpeta.get(nombre), r = actuales[nombre] || {};
        const nuevo = c ? { email: c.usuario, status: c.bloqueado ? "blocked" : c.ultimoAcceso ? "active" : "invited", invitedAt: c.creado, lastAccess: c.ultimoAcceso } : { status: "none", lastAccess: "" };
        if (Object.entries(nuevo).some(([k, v]) => (r[k] || "") !== (v || ""))) { setPortalAccess(nombre, nuevo); cambio = true; }
      }
      if (cambio) renderClientUsers();
      marcarBloqueos();
    } catch (e) { console.warn("Usuarios clientes:", e.message); }
    sincronizando = false;
  }
  new MutationObserver(() => { if (document.querySelector("[data-invite-client]")) { sincronizar(false); if (bloqueos.size && !document.querySelector(".pc-intentos")) marcarBloqueos(); } }).observe(document.documentElement, { childList: true, subtree: true });

  document.addEventListener("click", async ev => {
    const des = ev.target.closest?.("[data-unlock-client]");
    if (des) {
      ev.preventDefault(); ev.stopImmediatePropagation();
      try { await api("/api/portal-clientes/desbloquear-intentos", { cliente: des.dataset.unlockClient }); bloqueos.delete(des.dataset.unlockClient); des.closest(".pc-intentos")?.remove(); aviso("Desbloqueado", "Ya puede volver a intentar entrar con su contraseña."); }
      catch (e) { aviso("No se pudo desbloquear", esc(e.message)); }
      return;
    }
    const inv = ev.target.closest?.("[data-invite-client]"), blo = ev.target.closest?.("[data-block-client]");
    if (!inv && !blo) return;
    ev.preventDefault(); ev.stopImmediatePropagation();
    const boton = inv || blo, nombre = inv ? inv.dataset.inviteClient : blo.dataset.blockClient;
    const fila = boton.closest("tr"), correo = (fila?.children[1]?.textContent || "").trim(), estado = registros()[nombre]?.status || "none";
    if (inv) {
      if (!correo || correo === "Sin correo configurado") return aviso("Falta el correo", "Añade primero un correo de acceso desde la ficha del cliente.");
      const yaTiene = estado !== "none";
      const ok = await aviso(yaTiene ? "Reenviar acceso" : "Dar acceso al cliente",
        `Se enviará a <b>${esc(correo)}</b> un correo con su usuario y una <b>contraseña provisional</b> para entrar en su área de cliente.${yaTiene ? "<br><br>La contraseña que tuviera hasta ahora dejará de valer." : ""} La primera vez que entre tendrá que elegir su propia contraseña.`,
        [{ texto: "Cancelar" }, { texto: yaTiene ? "Reenviar" : "Enviar invitación", principal: true }]);
      if (ok !== 1) return;
      const texto = boton.textContent; boton.disabled = true; boton.textContent = "Enviando…";
      try {
        const r = await api("/api/portal-clientes/invitar", { cliente: nombre, correo });
        await sincronizar(true);
        if (r.enviado) aviso("Invitación enviada", `Hemos enviado a <b>${esc(r.usuario)}</b> sus datos de acceso (${esc(r.despacho)}).`);
        else aviso("La cuenta está creada, pero el correo no salió", `${esc(r.error)}<br><br>Dale estos datos por otra vía:<br><b>Usuario:</b> ${esc(r.usuario)}<br><b>Contraseña provisional:</b> <code style="font-size:16px">${esc(r.password)}</code>`);
      } catch (e) { aviso("No se pudo invitar", esc(e.message)); }
      boton.disabled = false; boton.textContent = texto;
      return;
    }
    const bloquear = estado !== "blocked";
    if (bloquear && (await aviso("Bloquear acceso", `<b>${esc(nombre)}</b> no podrá entrar en su área de cliente hasta que lo desbloquees. Se cerrará su sesión si la tiene abierta.`, [{ texto: "Cancelar" }, { texto: "Bloquear", principal: true }])) !== 1) return;
    try { await api("/api/portal-clientes/bloquear", { cliente: nombre, bloqueado: bloquear }); await sincronizar(true); }
    catch (e) { aviso(bloquear ? "No se pudo bloquear" : "No se pudo desbloquear", esc(e.message)); }
  }, true);
})();
