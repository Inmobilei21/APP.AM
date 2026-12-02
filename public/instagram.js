/* Gestión › Instagram (solo administración). Los reels salen de la carpeta «videos-virales» del servidor
   (marcas/<marca>/salida): pendientes de publicar con su texto, programados, publicados y pedir vídeos nuevos
   (temas de ideas.md o nuevos, que la IA hace con el motor). Servidor: instagram.js (/api/instagram/…). */
(function(){
  if(typeof openManagementSection!=="function")return;
  const esc=v=>escapeHtml(String(v??""));
  const fecha=iso=>iso?new Date(iso).toLocaleString("es-ES",{weekday:"short",day:"numeric",month:"short",hour:"2-digit",minute:"2-digit"}):"";
  const dia=iso=>iso?new Date(iso).toLocaleDateString("es-ES",{day:"numeric",month:"short"}):"";
  const NOMBRES={propymes:"ProPymes",lacalderera:"La Calderera","la-calderera":"La Calderera","asesoria-molinero":"Asesoría Molinero"};
  const nombreMarca=m=>NOMBRES[m]||m.replace(/-/g," ");
  const ESTADOS={pendiente:["Pendiente","pen"],programado:["Programado","pro"],publicando:["Publicando…","gen"],publicado:["Publicado","ok"],error:["Error al publicar","mal"],descartado:["Descartado","gen"]};
  let marca=(()=>{try{return localStorage.getItem("igMarca")||"propymes"}catch{return "propymes"}})();
  let seccion="pendientes",datos={videos:[],pedidos:[],marcas:[],cuenta:null,aviso:""},ideas=null,publicadas=null,abierto=null,sucio=false,sondeo=null;

  const css=`.ig-sub{display:flex;gap:8px;flex-wrap:wrap;margin:16px 0 0}.ig-sub button{border:1px solid var(--line);background:#fff;border-radius:999px;padding:8px 16px;font:inherit;font-weight:600;cursor:pointer;color:#0b2340}
.ig-sub button.on{background:#0b2340;color:#fff;border-color:#0b2340}.ig-sub span{display:inline-block;min-width:20px;margin-left:6px;padding:0 6px;border-radius:999px;background:#c9a46e;color:#fff;font-size:12px;line-height:20px;text-align:center}
.ig-panel{margin-top:14px;border:1px solid var(--line);border-radius:var(--radius);background:#fff;padding:20px 22px}
.ig-marca{display:flex;align-items:center;gap:8px;margin-top:12px;font-size:13px;color:var(--muted)}.ig-marca select{padding:6px 10px;border-radius:10px;border:1px solid var(--line);font:inherit;background:#fff}
.ig-cuenta{display:flex;align-items:center;gap:10px;padding:8px 14px 8px 8px;border-radius:999px;background:#f6f1e8;color:#0b2340;font-weight:600;text-decoration:none}.ig-cuenta img{width:36px;height:36px;border-radius:50%;object-fit:cover}.ig-cuenta small{display:block;font-weight:500;color:#6b7280;font-size:12px}
.ig-aviso{padding:12px 16px;border-radius:12px;background:#fff7e8;border:1px solid #f0dcb4;color:#7a5a1f;margin-bottom:14px;font-size:14px}
.ig-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(200px,1fr));gap:14px}
.ig-card{display:grid;align-content:start;text-align:left;padding:0;border:1px solid var(--line);border-radius:16px;background:#fbfaf7;cursor:pointer;font:inherit;color:inherit;overflow:hidden}
.ig-card:hover{border-color:#c9a46e}.ig-mini{position:relative;display:block;width:100%;aspect-ratio:4/5;background:#07213d center/cover no-repeat}.ig-mini i{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);width:48px;height:48px;border-radius:50%;background:rgba(7,33,61,.72);color:#fff;display:grid;place-items:center;font-style:normal;font-size:18px;padding-left:3px;box-sizing:border-box}
.ig-card .t{padding:10px 12px 12px}.ig-card strong{display:block;font-size:14px;line-height:1.3;color:#0b2340}.ig-card small{color:var(--muted);font-size:12px}
.ig-pie{margin:6px 0;font-size:12.5px;line-height:1.4;color:#4b556b;display:-webkit-box;-webkit-line-clamp:4;-webkit-box-orient:vertical;overflow:hidden;white-space:pre-line}.ig-pie.esp{color:#94713e;font-style:italic}
.ig-est{display:inline-block;margin:0 0 6px;padding:2px 9px;border-radius:999px;font-size:11.5px;font-weight:700}.ig-est.gen{background:#eef2f8;color:#14345c}.ig-est.pen{background:#fff4e0;color:#94713e}.ig-est.pro{background:#e9f3ff;color:#1d4e80}.ig-est.ok{background:#e7f6ee;color:#1f7a4d}.ig-est.mal{background:#fdeceb;color:#b42318}
.ig-vacio{color:var(--muted);text-align:center;padding:34px 10px}.ig-vacio strong{display:block;color:#1c2433;font-size:15px;margin-bottom:6px}
.ig-ed{display:grid;grid-template-columns:minmax(240px,340px) 1fr;gap:22px;align-items:start}
.ig-video video{width:100%;border-radius:16px;background:#07213d;display:block}
.ig-campos{display:grid;gap:12px}.ig-campos>label{display:grid;gap:6px;font-weight:600;font-size:13px;color:#0b2340}
.ig-campos textarea,.ig-campos input,.ig-pedir textarea,.ig-pedir input[type=text],.ig-pedir input:not([type]){width:100%;padding:11px 13px;border:1.5px solid var(--line);border-radius:12px;font-size:15px;line-height:1.45;font-family:inherit;background:#fbfaf7}
.ig-ia{padding:14px 16px;border-radius:14px;background:linear-gradient(135deg,#f7f2ea,#fbf8f3);border:1px solid #e7ddcf}.ig-ia strong{display:block;color:#0b2340;margin-bottom:6px}.ig-ia textarea{min-height:64px;margin-bottom:10px;background:#fff}
.ig-botones{display:flex;gap:10px;flex-wrap:wrap;align-items:center;padding-top:14px;border-top:1px solid var(--line)}.ig-botones .izq{margin-right:auto}
.ig-prog{display:flex;gap:8px;align-items:center;flex-wrap:wrap}.ig-prog input{width:auto;padding:8px 10px;border:1.5px solid var(--line);border-radius:10px;font:inherit}
.ig-estado{font-size:13px;color:var(--muted)}.ig-estado.mal{color:#b42318}
.ig-peligro{border:1px solid #f1c4bf;background:#fff;color:#b42318;border-radius:10px;padding:9px 14px;font:inherit;cursor:pointer}
.ig-pedir{display:grid;gap:14px;max-width:760px}.ig-pedir>label{display:grid;gap:6px;font-weight:600;font-size:13px;color:#0b2340}
.ig-modo{display:flex;gap:8px;flex-wrap:wrap}.ig-modo button{flex:1;min-width:200px;text-align:left;padding:14px 16px;border:1.5px solid var(--line);border-radius:14px;background:#fff;font:inherit;cursor:pointer}.ig-modo button.on{border-color:#c9a46e;background:#fbf6ee}.ig-modo b{display:block;color:#0b2340}.ig-modo small{color:var(--muted)}
.ig-ideas{max-height:360px;overflow:auto;border:1px solid var(--line);border-radius:12px;padding:6px}.ig-ideas h4{margin:10px 8px 4px;font-size:12px;letter-spacing:.06em;color:#94713e;text-transform:uppercase}
.ig-ideas label{display:flex;gap:10px;align-items:flex-start;font-weight:500;padding:8px;border-radius:10px;cursor:pointer;font-size:14px;color:#1c2433}.ig-ideas label:hover{background:#faf6ef}.ig-ideas input{width:auto;margin-top:3px}.ig-ideas .hecho{color:var(--muted)}.ig-ideas .hecho em{font-style:normal;font-size:11px;margin-left:6px;padding:1px 7px;border-radius:999px;background:#eef2f8}
.ig-cola{margin-top:10px}.ig-cola h3{font-size:15px;margin:0 0 10px;color:#0b2340}.ig-cola ul{list-style:none;margin:0;padding:0}.ig-cola li{display:flex;gap:10px;align-items:center;justify-content:space-between;padding:10px 12px;border:1px solid var(--line);border-radius:12px;margin-bottom:8px;font-size:14px}
.ig-pub{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:12px}.ig-pub a{display:grid;gap:6px;text-decoration:none;color:inherit}.ig-pub span{aspect-ratio:4/5;border-radius:12px;background:#07213d center/cover no-repeat}.ig-pub small{color:var(--muted);font-size:12px}
@media(max-width:600px){.ig-grid{grid-template-columns:1fr 1fr;gap:10px}.ig-card strong{font-size:13px}.ig-pie{-webkit-line-clamp:3}}
@media(max-width:860px){.ig-ed{grid-template-columns:1fr}.ig-video{max-width:320px}.ig-panel{padding:16px}.ig-campos textarea,.ig-campos input,.ig-pedir textarea,.ig-pedir input{font-size:16px}.ig-botones>*{flex:1}}`;
  const st=document.createElement("style");st.textContent=css;document.head.appendChild(st);

  /* ---------- Pestaña (solo administración), la segunda para verla en el móvil ---------- */
  const esAdmin=()=>typeof signedInUser!=="undefined"&&signedInUser?.role==="admin";
  function ensureTab(){
    const nav=document.querySelector(".management-tabs");if(!nav)return;
    const existe=nav.querySelector('[data-management-tab="instagram"]');
    if(!esAdmin()){existe?.remove();return}
    if(existe)return;
    const ref=nav.querySelector('[data-management-tab]')?.nextElementSibling||null,tab=document.createElement("button");
    tab.type="button";tab.setAttribute("role","tab");tab.dataset.managementTab="instagram";tab.setAttribute("aria-selected","false");tab.innerHTML='Instagram<span class="management-tab-alert" data-ig-alert hidden></span>';
    tab.addEventListener("click",()=>openManagementSection("instagram"));nav.insertBefore(tab,ref);
    const refPanel=document.querySelector('[data-management-panel="suggestions"]');
    if(refPanel&&!document.querySelector('[data-management-panel="instagram"]')){const panel=document.createElement("div");panel.dataset.managementPanel="instagram";panel.hidden=true;refPanel.before(panel)}
    cargar(false);
  }
  new MutationObserver(ensureTab).observe(document.documentElement,{childList:true,subtree:true});ensureTab();
  const previous=openManagementSection;
  openManagementSection=function(name){const r=previous.apply(this,arguments);if(name==="instagram")render();else parar();return r};

  const panel=()=>document.querySelector('[data-management-panel="instagram"]');
  const de=e=>datos.videos.filter(v=>e.includes(v.estado));
  const pendientes=()=>de(["pendiente","error","publicando"]),programados=()=>de(["programado"]),publicadosMios=()=>de(["publicado"]);
  function marcar(){const b=document.querySelector("[data-ig-alert]"),n=pendientes().length;if(b){b.hidden=!n;b.textContent=n>99?"99+":String(n||"")}}
  let cargando=false;
  async function cargar(pintar=true,refrescar=false){if(cargando||!esAdmin())return;cargando=true;try{datos=await apiJson(`/api/instagram?marca=${encodeURIComponent(marca)}${refrescar?"&refrescar=1":""}`);marcar();if(pintar)render()}catch(e){datos={...datos,aviso:e.message};if(pintar)render()}finally{cargando=false}}
  function parar(){clearInterval(sondeo);sondeo=null}
  function vigilar(){
    parar();const ocupado=datos.videos.some(v=>v.escribiendo||v.estado==="publicando");
    if(ocupado)sondeo=setInterval(async()=>{if(!panel()||panel().hidden)return parar();await cargar(!(abierto&&sucio)&&seccion!=="pedir");if(!datos.videos.some(v=>v.escribiendo||v.estado==="publicando"))parar()},5000);
  }

  function cabecera(){
    const c=datos.cuenta,np=pendientes().length,ng=programados().length,nc=(datos.pedidos||[]).filter(p=>p.estado==="en_cola").length;
    return `<section class="management-workspace-head"><div><p class="eyebrow">VÍDEOS VIRALES · INSTAGRAM</p><h2>Instagram · ${esc(nombreMarca(marca))}</h2><p>Los reels que hace la IA con tu motor y la imagen de la marca: revísalos, publícalos o prográmalos, y pide nuevos.</p>
      ${(datos.marcas||[]).length>1?`<label class="ig-marca">Marca <select data-ig-marca>${datos.marcas.map(m=>`<option value="${esc(m)}"${m===marca?" selected":""}>${esc(nombreMarca(m))}</option>`).join("")}</select></label>`:""}
      <div class="ig-sub" role="tablist">
        <button type="button" data-ig-sec="pendientes" class="${seccion==="pendientes"?"on":""}">Pendientes${np?`<span>${np}</span>`:""}</button>
        <button type="button" data-ig-sec="programados" class="${seccion==="programados"?"on":""}">Programados${ng?`<span>${ng}</span>`:""}</button>
        <button type="button" data-ig-sec="publicados" class="${seccion==="publicados"?"on":""}">Publicados</button>
        <button type="button" data-ig-sec="pedir" class="${seccion==="pedir"?"on":""}">＋ Pedir vídeo${nc?`<span>${nc}</span>`:""}</button></div></div>
      ${c?`<a class="ig-cuenta" href="https://www.instagram.com/${esc(c.username)}/" target="_blank" rel="noopener">${c.foto?`<img src="${esc(c.foto)}" alt="">`:""}<span>@${esc(c.username)}<small>${c.seguidores!=null?`${c.seguidores} seguidores`:"Cuenta conectada"}</small></span></a>`:""}</section>`;
  }
  function montar(cuerpo){
    const p=panel();if(!p)return null;
    p.innerHTML=cabecera()+`<section class="ig-panel">${datos.aviso&&!datos.cuenta?`<div class="ig-aviso">${esc(datos.aviso)} Puedes revisar los vídeos y sus textos; para publicar hay que conectar la cuenta.</div>`:""}${cuerpo}</section>`;
    p.querySelectorAll("[data-ig-sec]").forEach(b=>b.addEventListener("click",()=>{if(abierto&&sucio&&!confirm("Hay cambios sin guardar. ¿Salir sin guardarlos?"))return;abierto=null;sucio=false;seccion=b.dataset.igSec;render()}));
    p.querySelector("[data-ig-marca]")?.addEventListener("change",e=>{marca=e.target.value;try{localStorage.setItem("igMarca",marca)}catch{}abierto=null;ideas=null;cargar(true)});
    return p;
  }
  const tarjeta=v=>{const [t,c]=ESTADOS[v.estado]||[v.estado,"gen"];return `<button type="button" class="ig-card" data-ig-tema="${esc(v.tema)}"><span class="ig-mini" style="${v.portada?`background-image:url('${esc(v.portada)}')`:""}"><i>▶</i></span><div class="t"><span class="ig-est ${c}">${esc(t)}</span><strong>${esc(v.titulo)}</strong>${v.texto?`<p class="ig-pie">${esc(v.texto)}</p>`:`<p class="ig-pie esp">${v.errorTexto?esc(v.errorTexto):v.escribiendo?"La IA está escribiendo el texto…":"Sin texto todavía"}</p>`}<small>${v.estado==="programado"?`Sale el ${esc(fecha(v.programadoPara))}`:v.estado==="publicado"?`Publicado el ${esc(fecha(v.publicado))}`:`Hecho el ${esc(dia(v.fecha))}`}</small></div></button>`};

  function render(){
    const p=panel();if(!p)return;
    if(abierto){const v=datos.videos.find(x=>x.tema===abierto);if(v)return editor(v);abierto=null}
    if(seccion==="pedir")return pedir();
    if(seccion==="publicados")return verPublicados();
    const l=seccion==="programados"?programados():pendientes();
    const vacio=seccion==="programados"?`<div class="ig-vacio"><strong>No hay vídeos programados</strong>Abre un vídeo pendiente y elige día y hora en «Programar».</div>`
      :`<div class="ig-vacio"><strong>No hay vídeos pendientes</strong>Los vídeos terminados de videos-virales › marcas › ${esc(marca)} › salida aparecen aquí. Pide uno nuevo en «＋ Pedir vídeo».</div>`;
    const descartados=de(["descartado"]);
    const root=montar((l.length?`<div class="ig-grid">${l.map(tarjeta).join("")}</div>`:vacio)+(seccion==="pendientes"&&descartados.length?`<p class="ig-estado" style="margin-top:16px">${descartados.length} descartado${descartados.length>1?"s":""} <button type="button" class="secondary-button" data-ig-ver-desc>Ver</button></p><div data-ig-desc hidden class="ig-grid" style="margin-top:10px">${descartados.map(tarjeta).join("")}</div>`:""));
    root?.querySelector("[data-ig-ver-desc]")?.addEventListener("click",()=>{root.querySelector("[data-ig-desc]").hidden=false});
    root?.querySelectorAll("[data-ig-tema]").forEach(b=>b.addEventListener("click",()=>{abierto=b.dataset.igTema;sucio=false;render()}));
    vigilar();
  }

  async function pedir(){
    let modo="ideas";
    const pintar=()=>{
      const cola=(datos.pedidos||[]).filter(p=>p.estado==="en_cola");
      const lista=ideas===null?'<p class="ig-estado">Cargando los temas de ideas.md…</p>':!ideas.length?'<p class="ig-estado">No hay temas en ideas.md de esta marca.</p>'
        :(()=>{let g=null,h="";for(const [i,t] of ideas.entries()){if(t.grupo!==g){g=t.grupo;h+=g?`<h4>${esc(g)}</h4>`:""}h+=`<label class="${t.hecho?"hecho":""}"><input type="radio" name="igIdea" value="${i}"><span>${esc(t.tema)}${t.hecho?"<em>ya hecho</em>":""}</span></label>`}return `<div class="ig-ideas">${h}</div>`})();
      const root=montar(`<div class="ig-pedir">
        <div class="ig-modo"><button type="button" data-modo="ideas" class="${modo==="ideas"?"on":""}"><b>Un tema de la lista</b><small>De ideas.md de ${esc(nombreMarca(marca))}</small></button><button type="button" data-modo="nuevo" class="${modo==="nuevo"?"on":""}"><b>Un tema nuevo</b><small>Escribe de qué quieres el vídeo</small></button></div>
        ${modo==="ideas"?lista:`<label>Tema<input data-ig-tema-nuevo maxlength="300" placeholder="Ej.: Qué pasa si presentas el IVA un día tarde"></label>`}
        <label>Indicaciones (opcional)<textarea data-ig-ind rows="3" maxlength="1000" placeholder="Ej.: con personajes, más corto, para hostelería…"></textarea></label>
        <div class="ig-botones"><span class="ig-estado izq">El vídeo lo hace la IA con tu motor (voz, subtítulos y efectos) y las reglas de la marca. Queda en la cola y, cuando esté en salida, aparece en Pendientes.</span><button type="button" class="primary blue-button" data-ig-pedir>Pedir vídeo</button></div>
        <div class="ig-cola"><h3>En cola (${cola.length})</h3>${cola.length?`<ul>${cola.map(p=>`<li><span><b>${esc(p.tema)}</b>${p.indicaciones?`<br><small>${esc(p.indicaciones)}</small>`:""}<br><small>${esc(fecha(p.creado))} · ${esc(p.por)}</small></span><button type="button" class="ig-peligro" data-ig-quitar="${p.id}">Quitar</button></li>`).join("")}</ul>`:'<p class="ig-estado">No hay vídeos pedidos.</p>'}</div></div>`);
      root.querySelectorAll("[data-modo]").forEach(b=>b.addEventListener("click",()=>{modo=b.dataset.modo;pintar()}));
      root.querySelectorAll("[data-ig-quitar]").forEach(b=>b.addEventListener("click",async()=>{try{await apiJson(`/api/instagram/pedidos/${b.dataset.igQuitar}?marca=${encodeURIComponent(marca)}`,{method:"DELETE"});await cargar(false);pintar()}catch(e){alert(e.message)}}));
      root.querySelector("[data-ig-pedir]").addEventListener("click",async ev=>{
        const b=ev.currentTarget,est=root.querySelector(".ig-estado.izq");let tema="";
        if(modo==="ideas"){const r=root.querySelector('input[name="igIdea"]:checked');tema=r?ideas[Number(r.value)].tema:""}else tema=root.querySelector("[data-ig-tema-nuevo]").value.trim();
        if(!tema){est.textContent=modo==="ideas"?"Elige un tema de la lista.":"Escribe el tema.";est.classList.add("mal");return}
        b.disabled=true;
        try{await apiJson(`/api/instagram/pedir?marca=${encodeURIComponent(marca)}`,{method:"POST",body:JSON.stringify({tema,indicaciones:root.querySelector("[data-ig-ind]").value})});await cargar(false);pintar()}
        catch(e){est.textContent=e.message;est.classList.add("mal");b.disabled=false}
      });
    };
    pintar();
    if(ideas===null){try{ideas=(await apiJson(`/api/instagram/ideas?marca=${encodeURIComponent(marca)}`)).ideas}catch{ideas=[]}if(seccion==="pedir"&&!abierto)pintar()}
  }

  async function verPublicados(){
    const propios=publicadosMios();
    montar(`<div style="display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap;margin-bottom:14px"><span class="ig-estado">${datos.cuenta?"Lo último publicado en la cuenta de Instagram.":"Conecta la cuenta para ver aquí lo publicado en Instagram."}</span>${datos.cuenta?'<button type="button" class="secondary-button" data-ig-ref>Actualizar</button>':""}</div><div data-ig-lista>${datos.cuenta&&!publicadas?'<p class="ig-estado">Cargando…</p>':""}</div>`);
    const caja=panel().querySelector("[data-ig-lista]");
    const pintar=()=>{const l=publicadas||[];caja.innerHTML=l.length?`<div class="ig-pub">${l.map(m=>`<a href="${esc(m.enlace)}" target="_blank" rel="noopener"><span style="${m.imagen?`background-image:url('${esc(m.imagen)}')`:""}"></span><small>${esc(fecha(m.fecha))} · ♥ ${m.megusta??0} · 💬 ${m.comentarios??0}</small></a>`).join("")}</div>`:propios.length?`<div class="ig-grid">${propios.map(tarjeta).join("")}</div>`:`<div class="ig-vacio"><strong>Todavía no hay publicaciones</strong></div>`;caja.querySelectorAll("[data-ig-tema]").forEach(b=>b.addEventListener("click",()=>{abierto=b.dataset.igTema;render()}))};
    panel().querySelector("[data-ig-ref]")?.addEventListener("click",async()=>{caja.innerHTML='<p class="ig-estado">Cargando…</p>';try{publicadas=(await apiJson("/api/instagram/publicadas?refrescar=1")).publicadas}catch(e){caja.innerHTML=`<p class="ig-estado mal">${esc(e.message)}</p>`;return}pintar()});
    if(datos.cuenta&&!publicadas){try{publicadas=(await apiJson("/api/instagram/publicadas")).publicadas}catch(e){caja.innerHTML=`<p class="ig-estado mal">${esc(e.message)}</p>`;return}}
    pintar();
  }

  function editor(v){
    const bloqueado=v.estado==="publicado"||v.estado==="publicando",[et,ec]=ESTADOS[v.estado]||[v.estado,"gen"];
    const local=d=>new Date(d.getTime()-d.getTimezoneOffset()*60e3).toISOString().slice(0,16);
    const root=montar(`<div style="display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap;align-items:center;margin-bottom:14px"><button type="button" class="secondary-button" data-ig-volver>‹ Volver</button><span><span class="ig-est ${ec}">${esc(et)}</span>${v.estado==="programado"?` <span class="ig-estado">Sale el ${esc(fecha(v.programadoPara))}</span>`:""}${v.enlace?` <a href="${esc(v.enlace)}" target="_blank" rel="noopener">Ver en Instagram ↗</a>`:""}</span></div>
      ${v.error?`<p class="ig-estado mal">⚠ ${esc(v.error)}</p>`:""}
      <div class="ig-ed"><div class="ig-video"><video src="${esc(v.video)}" controls playsinline preload="auto"${v.portada?` poster="${esc(v.portada)}"`:""}></video><p class="ig-estado" style="margin-top:8px">${esc(v.tema)} · hecho el ${esc(dia(v.fecha))}</p></div>
        <div class="ig-campos"><h3 style="margin:0;color:#0b2340">${esc(v.titulo)}</h3>
          ${!v.texto&&v.escribiendo?'<p class="ig-estado">La IA está escribiendo el texto a partir del guion del vídeo…</p>':""}${v.errorTexto&&!v.texto?`<p class="ig-estado mal">${esc(v.errorTexto)}</p>`:""}
          <label>Texto de la publicación<textarea data-ig-texto rows="9" maxlength="2000"${bloqueado?" disabled":""}>${esc(v.texto)}</textarea></label>
          <label>Hashtags (separados por espacios)<input data-ig-tags value="${esc((v.hashtags||[]).map(h=>"#"+h).join(" "))}"${bloqueado?" disabled":""}></label>
          ${!bloqueado?`<div class="ig-ia"><strong>Pedir cambios del texto a la IA</strong><textarea data-ig-ia maxlength="1000" placeholder="Ej.: más corto, empieza con una pregunta, sin emojis"></textarea><button type="button" class="secondary-button" data-ig-pedir-ia>${v.texto?"Reescribir con estos cambios":"Escribir el texto"}</button></div>`:""}
          ${!bloqueado?`<div class="ig-botones">
            ${v.estado==="descartado"?'<button type="button" class="secondary-button izq" data-ig-accion="recuperar">Recuperar</button>':'<button type="button" class="ig-peligro izq" data-ig-accion="descartar">Descartar</button>'}
            <span class="ig-estado" data-ig-msg></span>
            <button type="button" class="secondary-button" data-ig-guardar>Guardar texto</button>
            ${v.estado==="programado"?'<button type="button" class="secondary-button" data-ig-accion="cancelar">Quitar programación</button>':`<span class="ig-prog"><input type="datetime-local" data-ig-fecha min="${local(new Date(Date.now()+10*60e3))}" value="${local(new Date(Date.now()+24*3600e3))}"><button type="button" class="secondary-button" data-ig-programar>Programar</button></span>`}
            <button type="button" class="primary blue-button" data-ig-publicar${datos.cuenta?"":" disabled"} title="${datos.cuenta?"":"Conecta la cuenta de Instagram"}">Publicar ahora</button></div>`:""}
        </div></div>`);
    if(!root)return;
    const msg=t=>{const m=root.querySelector("[data-ig-msg]");if(m){m.textContent=t;m.classList.toggle("mal",/no |error|falta|elige/i.test(t))}};
    root.querySelector("[data-ig-volver]").onclick=()=>{if(sucio&&!confirm("Hay cambios sin guardar. ¿Salir sin guardarlos?"))return;abierto=null;sucio=false;render()};
    root.querySelectorAll("[data-ig-texto],[data-ig-tags]").forEach(i=>i.addEventListener("input",()=>{sucio=true}));
    const q=`?marca=${encodeURIComponent(marca)}`;
    const post=(accion,extra={})=>apiJson(`/api/instagram/videos/${accion}${q}`,{method:"POST",body:JSON.stringify({tema:v.tema,...extra})});
    const guardar=()=>post("texto",{texto:root.querySelector("[data-ig-texto]").value,hashtags:root.querySelector("[data-ig-tags]").value});
    const hacer=async(fn,texto)=>{msg(texto||"");root.querySelectorAll(".ig-botones button,.ig-ia button").forEach(b=>b.disabled=true);try{await fn();sucio=false;await cargar(true)}catch(e){root.querySelectorAll(".ig-botones button,.ig-ia button").forEach(b=>b.disabled=false);msg(e.message)}};
    root.querySelector("[data-ig-guardar]")?.addEventListener("click",()=>hacer(guardar,"Guardando…"));
    root.querySelector("[data-ig-pedir-ia]")?.addEventListener("click",()=>hacer(()=>post("ia",{instrucciones:root.querySelector("[data-ig-ia]").value}),"La IA está escribiendo…"));
    root.querySelectorAll("[data-ig-accion]").forEach(b=>b.addEventListener("click",()=>hacer(()=>post(b.dataset.igAccion))));
    root.querySelector("[data-ig-programar]")?.addEventListener("click",()=>{const f=root.querySelector("[data-ig-fecha]").value;if(!f)return msg("Elige día y hora.");hacer(async()=>{if(sucio)await guardar();await post("programar",{fecha:new Date(f).toISOString()})},"Programando…")});
    root.querySelector("[data-ig-publicar]")?.addEventListener("click",()=>{if(!confirm(`¿Publicar ahora este vídeo en Instagram (${nombreMarca(marca)})?`))return;hacer(async()=>{if(sucio)await guardar();await post("publicar")},"Publicando…")});
    vigilar();
  }
})();
