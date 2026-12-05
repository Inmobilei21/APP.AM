/* Fotos de perfil de los clientes (las ponen ellos en su app): se muestran en su tarjeta de la lista de
   clientes (Archivo › Clientes) en lugar del icono de carpeta. La foto está en CLIENTES/<cliente>/.foto-perfil.jpg */
(() => {
  let fotos = null, pedido = 0;
  async function cargar() {
    if (Date.now() - pedido < 60000 && fotos) return fotos;
    pedido = Date.now();
    try { const r = await fetch("/api/fotos-clientes", { credentials: "same-origin" }); fotos = r.ok ? await r.json() : {}; } catch { fotos = fotos || {}; }
    return fotos;
  }
  async function decorar() {
    const grid = document.querySelector("#folderGrid");
    if (!grid || !/cliente/.test(document.querySelector("#folderCount")?.textContent || "")) return;
    const cards = [...grid.querySelectorAll(".folder-card[data-client]:not([data-foto])")];
    if (!cards.length) return;
    const mapa = await cargar(), claves = Object.keys(mapa);
    if (!claves.length) return;
    for (const card of cards) {
      card.dataset.foto = "1";
      const nombre = card.querySelector("strong")?.textContent || "", clave = claves.find(k => k === nombre);
      if (!clave) continue;
      const img = document.createElement("img");
      img.className = "folder-avatar"; img.alt = ""; img.loading = "lazy";
      img.src = `/api/webdav/file?path=${encodeURIComponent(`CLIENTES/${clave}/.foto-perfil.jpg`)}&v=${mapa[clave]}`;
      img.onerror = () => img.remove();
      const icono = card.firstElementChild;
      img.onload = () => { if (icono && icono.parentNode === card) icono.style.display = "none"; };
      card.insertBefore(img, card.firstChild);
    }
  }
  const css = document.createElement("style");
  css.textContent = ".folder-card .folder-avatar{width:48px;height:48px;border-radius:50%;object-fit:cover;flex:none;box-shadow:0 0 0 3px #fff,0 0 0 4px #d8deea}";
  document.head.appendChild(css);
  new MutationObserver(() => decorar()).observe(document.documentElement, { childList: true, subtree: true });
})();
