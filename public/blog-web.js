/* Gestión › Blog: los borradores del blog de www.propymesasesores.es (Wix) se leen, se corrigen a mano o se pide
   a la IA qué cambiar, y se publican desde aquí. Servidor: blog-web.js (/api/blog/…). Solo administración. */
(function(){
  if(typeof openManagementSection!=="function")return;
  const esc=v=>escapeHtml(String(v??""));
  const fecha=iso=>iso?new Date(iso).toLocaleString("es-ES",{day:"numeric",month:"short",hour:"2-digit",minute:"2-digit"}):"";
  let lista=[],configurado=true,aviso="",abierto=null,sucio=false;

  const css=`.bw-panel{margin-top:18px;border:1px solid var(--line);border-radius:var(--radius);background:#fff;padding:20px 22px}
.bw-vacio{color:var(--muted);text-align:center;padding:34px 10px}.bw-vacio strong{display:block;color:var(--ink,#1c2433);font-size:15px;margin-bottom:6px}
.bw-lista{display:grid;gap:12px}.bw-item{display:grid;grid-template-columns:1fr auto;gap:6px 16px;align-items:center;text-align:left;width:100%;padding:16px 18px;border:1px solid var(--line);border-radius:14px;background:#fbfaf7;cursor:pointer;font:inherit;color:inherit}
.bw-item:hover{border-color:#c9a46e;background:#fff}.bw-item strong{font-size:15.5px}.bw-item small{color:var(--muted)}.bw-item p{grid-column:1/-1;margin:0;color:#4b556b;font-size:13.5px}
.bw-item b{font-weight:600;color:#0b2340;white-space:nowrap}.bw-etq{display:inline-block;margin-left:8px;padding:2px 8px;border-radius:999px;background:#fff4e0;color:#94713e;font-size:11.5px;font-weight:600;vertical-align:middle}
.bw-top{display:flex;gap:10px;align-items:center;justify-content:space-between;flex-wrap:wrap;margin-bottom:14px}.bw-top .secondary-button{white-space:nowrap}
.bw-campos{display:grid;gap:12px}.bw-campos label{display:grid;gap:6px;font-weight:600;font-size:13px;color:#0b2340}
.bw-campos input,.bw-campos textarea{width:100%;padding:11px 13px;border:1.5px solid var(--line);border-radius:12px;font:15px/1.45 inherit;font-family:inherit;background:#fbfaf7}
.bw-campos input{font-size:17px;font-weight:600}.bw-cuenta{font-weight:500;color:var(--muted);font-size:12px}.bw-cuenta.mal{color:#b42318}
.bw-art{min-height:340px;max-height:62vh;overflow:auto;padding:18px 22px;border:1.5px solid var(--line);border-radius:12px;background:#fff;font:15.5px/1.7 Georgia,"Times New Roman",serif;color:#1c2433;outline:none}
.bw-art:focus{border-color:#c9a46e;box-shadow:0 0 0 4px rgba(201,164,110,.15)}.bw-art h2{font-size:21px;margin:22px 0 8px;color:#0b2340}.bw-art h3{font-size:18px;margin:18px 0 6px;color:#0b2340}
.bw-art p{margin:0 0 12px}.bw-art ul,.bw-art ol{margin:0 0 12px;padding-left:22px}.bw-art li{margin:4px 0}.bw-art a{color:#14345c}
.bw-ayuda{margin:4px 0 0;color:var(--muted);font-size:12.5px;font-weight:400}
.bw-ia{margin-top:16px;padding:16px 18px;border-radius:14px;background:linear-gradient(135deg,#f7f2ea,#fbf8f3);border:1px solid #e7ddcf}
.bw-ia strong{display:block;color:#0b2340;margin-bottom:4px}.bw-ia textarea{width:100%;min-height:84px;margin:8px 0 10px;padding:11px 13px;border:1.5px solid #e7ddcf;border-radius:12px;font:14.5px/1.45 inherit;font-family:inherit;background:#fff}
.bw-ia-fila{display:flex;gap:10px;align-items:center;flex-wrap:wrap}.bw-estado{font-size:13px;color:var(--muted)}.bw-estado.ok{color:#1f7a4d}.bw-estado.mal{color:#b42318}
.bw-acciones{display:flex;gap:10px;justify-content:flex-end;align-items:center;flex-wrap:wrap;margin-top:16px;padding-top:14px;border-top:1px solid var(--line)}
@media(max-width:760px){.bw-panel{padding:16px}.bw-item{grid-template-columns:1fr}.bw-acciones .blue-button,.bw-acciones .secondary-button{flex:1}.bw-art{padding:14px 14px;max-height:none}}`;
  const st=document.createElement("style");st.textContent=css;document.head.appendChild(st);

  /* ---------- Pestaña y panel en Gestión ---------- */
  function ensureTab(){
    const nav=document.querySelector(".management-tabs");if(!nav||nav.querySelector('[data-management-tab="blog"]'))return;
    const sug=nav.querySelector('[data-management-tab="suggestions"]'),tab=document.createElement("button");
    tab.type="button";tab.setAttribute("role","tab");tab.dataset.managementTab="blog";tab.setAttribute("aria-selected","false");tab.innerHTML='Blog<span class="management-tab-alert" data-blog-alert hidden></span>';
    tab.addEventListener("click",()=>openManagementSection("blog"));nav.insertBefore(tab,sug||null);
    const sugPanel=document.querySelector('[data-management-panel="suggestions"]');
    if(sugPanel&&!document.querySelector('[data-management-panel="blog"]')){const panel=document.createElement("div");panel.dataset.managementPanel="blog";panel.hidden=true;sugPanel.before(panel)}
    contarBorradores();
  }
  new MutationObserver(ensureTab).observe(document.documentElement,{childList:true,subtree:true});ensureTab();
  const previous=openManagementSection;
  openManagementSection=function(name){const r=previous.apply(this,arguments);if(name==="blog")render();return r};

  let contando=false;
  async function contarBorradores(){
    if(contando||typeof signedInUser==="undefined"||signedInUser?.role!=="admin")return;contando=true;
    try{const d=await apiJson("/api/blog/borradores");const n=(d.borradores||[]).length,b=document.querySelector("[data-blog-alert]");if(b){b.hidden=!n;b.textContent=n||""}}catch{}finally{setTimeout(()=>{contando=false},60000)}
  }

  const panel=()=>document.querySelector('[data-management-panel="blog"]');
  function cabecera(){return `<section class="management-workspace-head"><div><p class="eyebrow">BLOG DE LA WEB</p><h2>Borradores del blog</h2><p>Lea cada artículo antes de publicarlo en www.propymesasesores.es. Puede corregirlo a mano o escribir qué quiere cambiar y la IA lo reescribe.</p></div></section>`}

  async function render(){
    const p=panel();if(!p)return;if(abierto){return}
    p.innerHTML=cabecera()+`<section class="bw-panel"><p class="bw-vacio">Cargando borradores…</p></section>`;
    try{const d=await apiJson("/api/blog/borradores");lista=d.borradores||[];configurado=d.configurado!==false;aviso=d.error||""}catch(e){lista=[];configurado=true;aviso=e.message}
    const b=document.querySelector("[data-blog-alert]");if(b){b.hidden=!lista.length;b.textContent=lista.length||""}
    dibujarLista();
  }
  function dibujarLista(){
    const p=panel();if(!p)return;abierto=null;
    let cuerpo;
    if(!configurado)cuerpo=`<div class="bw-vacio"><strong>Falta conectar el blog de Wix</strong>${esc(aviso)}</div>`;
    else if(aviso)cuerpo=`<div class="bw-vacio"><strong>No se pudieron cargar los borradores</strong>${esc(aviso)}</div>`;
    else if(!lista.length)cuerpo=`<div class="bw-vacio"><strong>No hay borradores pendientes</strong>Cada lunes llega uno nuevo; le avisaremos en la app.</div>`;
    else cuerpo=`<div class="bw-lista">${lista.map(x=>`<button type="button" class="bw-item" data-bw-id="${esc(x.id)}"><strong>${esc(x.titulo)}${x.publicado?'<span class="bw-etq">Cambios sin publicar</span>':""}</strong><b>Revisar ›</b>${x.extracto?`<p>${esc(x.extracto)}</p>`:""}<small>Editado ${esc(fecha(x.editado))}${x.minutos?` · ${x.minutos} min de lectura`:""}</small></button>`).join("")}</div>`;
    p.innerHTML=cabecera()+`<section class="bw-panel">${cuerpo}</section>`;
    p.querySelectorAll("[data-bw-id]").forEach(b=>b.addEventListener("click",()=>abrir(b.dataset.bwId)));
  }

  async function abrir(id){
    const p=panel();if(!p)return;abierto=id;sucio=false;
    p.innerHTML=cabecera()+`<section class="bw-panel"><p class="bw-vacio">Abriendo el artículo…</p></section>`;
    let d;try{d=await apiJson(`/api/blog/borradores/${encodeURIComponent(id)}`)}catch(e){p.querySelector(".bw-panel").innerHTML=`<div class="bw-vacio"><strong>No se pudo abrir</strong>${esc(e.message)}</div>`;abierto=null;return}
    p.innerHTML=cabecera()+`<section class="bw-panel">
      <div class="bw-top"><button type="button" class="secondary-button" data-bw-volver>‹ Todos los borradores</button><small class="bw-estado" data-bw-guardado></small></div>
      <div class="bw-campos">
        <label>Título <span class="bw-cuenta" data-bw-cuenta></span><input data-bw-titulo maxlength="200" value="${esc(d.titulo)}"></label>
        <label>Extracto (sale en el listado del blog y en Google)<textarea data-bw-extracto rows="2" maxlength="500">${esc(d.extracto)}</textarea></label>
        <label>Artículo<div class="bw-art" contenteditable="true" spellcheck="true" data-bw-art>${d.html}</div><p class="bw-ayuda">Puede escribir directamente sobre el texto. Negrita: Ctrl+B (⌘B en Mac).</p></label>
      </div>
      <div class="bw-ia"><strong>✨ ¿Quiere que cambie algo?</strong><span class="bw-ayuda">Escríbalo con sus palabras, por ejemplo: «quita el apartado de Verifactu», «añade que la oficina cierra en agosto» o «hazlo más corto».</span>
        <textarea data-bw-instr placeholder="Escriba aquí los cambios…"></textarea>
        <div class="bw-ia-fila"><button type="button" class="secondary-button" data-bw-ia>Pedir cambios a la IA</button><span class="bw-estado" data-bw-ia-estado></span></div></div>
      <div class="bw-acciones"><button type="button" class="secondary-button" data-bw-guardar>Guardar cambios</button><button type="button" class="primary blue-button" data-bw-publicar>Publicar en la web</button></div>
    </section>`;
    const q=s=>p.querySelector(s),titulo=q("[data-bw-titulo]"),extracto=q("[data-bw-extracto]"),art=q("[data-bw-art]"),guardado=q("[data-bw-guardado]");
    const cuenta=()=>{const n=titulo.value.trim().length,c=q("[data-bw-cuenta]");c.textContent=`${n}/60`;c.classList.toggle("mal",n>60)};cuenta();
    const marcar=()=>{sucio=true;guardado.className="bw-estado";guardado.textContent="Cambios sin guardar"};
    titulo.addEventListener("input",()=>{cuenta();marcar()});extracto.addEventListener("input",marcar);art.addEventListener("input",marcar);
    const datos=()=>({titulo:titulo.value,extracto:extracto.value,html:art.innerHTML});
    const pintar=n=>{titulo.value=n.titulo;extracto.value=n.extracto;art.innerHTML=n.html;cuenta();sucio=false};
    async function guardar(){const n=await apiJson(`/api/blog/borradores/${encodeURIComponent(id)}`,{method:"PUT",body:JSON.stringify(datos())});pintar(n);guardado.className="bw-estado ok";guardado.textContent="Guardado";return n}
    q("[data-bw-volver]").addEventListener("click",()=>{if(sucio&&!confirm("Hay cambios sin guardar. ¿Salir sin guardarlos?"))return;abierto=null;render()});
    q("[data-bw-guardar]").addEventListener("click",async e=>{const b=e.currentTarget;b.disabled=true;try{await guardar()}catch(err){guardado.className="bw-estado mal";guardado.textContent=err.message}finally{b.disabled=false}});
    q("[data-bw-ia]").addEventListener("click",async e=>{
      const b=e.currentTarget,est=q("[data-bw-ia-estado]"),instr=q("[data-bw-instr]").value.trim();
      if(!instr){est.className="bw-estado mal";est.textContent="Escriba primero qué quiere cambiar.";return}
      b.disabled=true;est.className="bw-estado";est.textContent="La IA está reescribiendo el artículo… (puede tardar 1–2 minutos)";
      try{if(sucio)await guardar();const n=await apiJson(`/api/blog/borradores/${encodeURIComponent(id)}/ia`,{method:"POST",body:JSON.stringify({instrucciones:instr})});
        pintar(n);q("[data-bw-instr]").value="";est.className="bw-estado ok";est.textContent=`Hecho. ${n.cambios||""} Revíselo antes de publicar.`;guardado.className="bw-estado ok";guardado.textContent="Guardado";art.scrollTop=0}
      catch(err){est.className="bw-estado mal";est.textContent=err.message}finally{b.disabled=false}});
    q("[data-bw-publicar]").addEventListener("click",async e=>{
      if(!confirm(`¿Publicar «${titulo.value.trim()}» en www.propymesasesores.es?`))return;
      const b=e.currentTarget;b.disabled=true;guardado.className="bw-estado";guardado.textContent="Publicando…";
      try{if(sucio)await guardar();await apiJson(`/api/blog/borradores/${encodeURIComponent(id)}/publicar`,{method:"POST",body:"{}"});
        abierto=null;await render();const p2=panel();if(p2){const ok=document.createElement("p");ok.className="bw-estado ok";ok.style.margin="0 0 12px";ok.textContent="✓ Publicado. Aparecerá en la web en menos de 30 minutos.";p2.querySelector(".bw-panel")?.prepend(ok)}}
      catch(err){guardado.className="bw-estado mal";guardado.textContent=err.message;b.disabled=false}});
  }
})();
