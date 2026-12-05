/* Gestión › Web: lo que llega de www.propymesasesores.es, sin Wix.
   · Consultas: formularios de contacto y de «Trabaja con nosotros», con sus documentos.
   · Blog: leer, corregir a mano o pidiendo cambios a la IA, y publicar los artículos.
   Servidor: web-despacho.js (/api/gestion-web/…). Solo administración. */
(function(){
  if(typeof openManagementSection!=="function")return;
  const WEB="https://www.propymesasesores.es";
  const esc=v=>escapeHtml(String(v??""));
  const fecha=iso=>iso?new Date(iso).toLocaleString("es-ES",{day:"numeric",month:"short",year:"numeric",hour:"2-digit",minute:"2-digit"}):"";
  const dia=iso=>iso?new Date(iso).toLocaleDateString("es-ES",{day:"numeric",month:"short",year:"numeric"}):"";
  let seccion="consultas",filtro="nuevas",consultas=[],nuevas=0,blog={borradores:[],publicados:[]},abierto=null,sucio=false,contando=false;

  const css=`.wd-sub{display:flex;gap:8px;flex-wrap:wrap;margin:16px 0 0}.wd-sub button{border:1px solid var(--line);background:#fff;border-radius:999px;padding:8px 16px;font:inherit;font-weight:600;cursor:pointer;color:#0b2340}
.wd-sub button.on{background:#0b2340;color:#fff;border-color:#0b2340}.wd-sub span{display:inline-block;min-width:20px;margin-left:6px;padding:0 6px;border-radius:999px;background:#c9a46e;color:#fff;font-size:12px;line-height:20px;text-align:center}
.wd-panel{margin-top:14px;border:1px solid var(--line);border-radius:var(--radius);background:#fff;padding:20px 22px}
.wd-vacio{color:var(--muted);text-align:center;padding:34px 10px}.wd-vacio strong{display:block;color:#1c2433;font-size:15px;margin-bottom:6px}
.wd-filtros{display:flex;gap:6px;margin-bottom:14px}.wd-filtros button{border:0;background:#f3efe8;border-radius:10px;padding:7px 12px;font:inherit;font-size:13px;cursor:pointer}.wd-filtros button.on{background:#e2d3b9;font-weight:600}
.wd-lista{display:grid;gap:12px}
.wd-c{border:1px solid var(--line);border-radius:14px;padding:16px 18px;background:#fbfaf7}.wd-c.nueva{border-left:4px solid #c9a46e;background:#fff}
.wd-c-top{display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap;align-items:baseline}.wd-c-top strong{font-size:16px;color:#0b2340}.wd-c-top small{color:var(--muted)}
.wd-tag{display:inline-block;margin-left:8px;padding:2px 9px;border-radius:999px;font-size:11.5px;font-weight:600;background:#eef2f8;color:#14345c;vertical-align:middle}.wd-tag.cand{background:#f1ecfb;color:#5b3b9a}.wd-tag.nueva{background:#fff4e0;color:#94713e}
.wd-meta{margin:6px 0 0;color:#4b556b;font-size:13.5px}.wd-msg{margin:10px 0 0;white-space:pre-wrap;font-size:14.5px;line-height:1.55;color:#1c2433}
.wd-acc{display:flex;gap:8px;flex-wrap:wrap;margin-top:12px}.wd-acc a,.wd-acc button{display:inline-flex;align-items:center;gap:6px;padding:7px 12px;border:1px solid var(--line);border-radius:10px;background:#fff;font:inherit;font-size:13px;color:#0b2340;text-decoration:none;cursor:pointer}
.wd-acc a:hover,.wd-acc button:hover{border-color:#c9a46e}.wd-acc .wd-docs{background:#f7f2ea}.wd-acc .wd-ok{margin-left:auto}
.wd-bloque h3{margin:6px 0 10px;font-size:15px;color:#0b2340}.wd-bloque+.wd-bloque{margin-top:22px}
.wd-item{display:grid;grid-template-columns:1fr auto;gap:6px 16px;align-items:center;text-align:left;width:100%;padding:16px 18px;border:1px solid var(--line);border-radius:14px;background:#fbfaf7;cursor:pointer;font:inherit;color:inherit}
.wd-item:hover{border-color:#c9a46e;background:#fff}.wd-item strong{font-size:15.5px}.wd-item small{color:var(--muted)}.wd-item p{grid-column:1/-1;margin:0;color:#4b556b;font-size:13.5px}.wd-item b{font-weight:600;color:#0b2340;white-space:nowrap}
.wd-top{display:flex;gap:10px;align-items:center;justify-content:space-between;flex-wrap:wrap;margin-bottom:14px}
.wd-campos{display:grid;gap:12px}.wd-campos label{display:grid;gap:6px;font-weight:600;font-size:13px;color:#0b2340}
.wd-campos input,.wd-campos textarea{width:100%;padding:11px 13px;border:1.5px solid var(--line);border-radius:12px;font-size:15px;line-height:1.45;font-family:inherit;background:#fbfaf7}
.wd-campos input[data-wd-titulo]{font-size:17px;font-weight:600}.wd-cuenta{font-weight:500;color:var(--muted);font-size:12px}.wd-cuenta.mal{color:#b42318}
.wd-art{min-height:340px;max-height:62vh;overflow:auto;padding:18px 22px;border:1.5px solid var(--line);border-radius:12px;background:#fff;font:15.5px/1.7 Georgia,"Times New Roman",serif;color:#1c2433;outline:none}
.wd-art:focus{border-color:#c9a46e;box-shadow:0 0 0 4px rgba(201,164,110,.15)}.wd-art h2{font-size:21px;margin:22px 0 8px;color:#0b2340}.wd-art h3{font-size:18px;margin:18px 0 6px;color:#0b2340}
.wd-art p{margin:0 0 12px}.wd-art ul,.wd-art ol{margin:0 0 12px;padding-left:22px}.wd-art li{margin:4px 0}.wd-art a{color:#14345c}
.wd-ayuda{margin:4px 0 0;color:var(--muted);font-size:12.5px;font-weight:400}
.wd-ia{margin-top:16px;padding:16px 18px;border-radius:14px;background:linear-gradient(135deg,#f7f2ea,#fbf8f3);border:1px solid #e7ddcf}
.wd-ia strong{display:block;color:#0b2340;margin-bottom:4px}.wd-ia textarea{width:100%;min-height:84px;margin:8px 0 10px;padding:11px 13px;border:1.5px solid #e7ddcf;border-radius:12px;font-size:14.5px;line-height:1.45;font-family:inherit;background:#fff}
.wd-fila{display:flex;gap:10px;align-items:center;flex-wrap:wrap}.wd-estado{font-size:13px;color:var(--muted)}.wd-estado.ok{color:#1f7a4d}.wd-estado.mal{color:#b42318}
.wd-hist ul{list-style:none;margin:8px 0 0;padding:0;display:grid;gap:8px}.wd-hist-tit{margin:14px 0 0;font-weight:700;font-size:13px;color:#0b2340}
.wd-hist li{display:grid;gap:2px;padding:10px 12px;border-radius:10px;background:#fff;border:1px solid #e7ddcf;font-size:13.5px}.wd-hist small{color:var(--muted);font-size:12px}
.wd-hist-est{font-weight:700;font-size:12.5px}.wd-hist li.hecho .wd-hist-est{color:#1f7a4d}.wd-hist li.error .wd-hist-est{color:#b42318}.wd-hist li.en_curso .wd-hist-est{color:#94713e}
.wd-botones{display:flex;gap:10px;justify-content:flex-end;align-items:center;flex-wrap:wrap;margin-top:16px;padding-top:14px;border-top:1px solid var(--line)}.wd-botones .wd-izq{margin-right:auto}
.wd-peligro{border:1px solid #f1c4bf;background:#fff;color:#b42318;border-radius:10px;padding:9px 14px;font:inherit;cursor:pointer}
@media(max-width:760px){.wd-campos input,.wd-campos textarea,.wd-ia textarea,.wd-art,.wd-campos input[data-wd-titulo]{font-size:16px}.wd-panel{padding:16px}.wd-item{grid-template-columns:1fr}.wd-botones>*{flex:1}.wd-art{padding:14px;max-height:none}.wd-acc .wd-ok{margin-left:0}}`;
  const st=document.createElement("style");st.textContent=css;document.head.appendChild(st);

  /* ---------- Pestaña y panel en Gestión ---------- */
  function ensureTab(){
    const nav=document.querySelector(".management-tabs");if(!nav||nav.querySelector('[data-management-tab="web"]'))return;
    const sug=nav.querySelector('[data-management-tab="suggestions"]'),tab=document.createElement("button");
    tab.type="button";tab.setAttribute("role","tab");tab.dataset.managementTab="web";tab.setAttribute("aria-selected","false");tab.innerHTML='Web<span class="management-tab-alert" data-web-alert hidden></span>';
    tab.addEventListener("click",()=>openManagementSection("web"));nav.insertBefore(tab,sug||null);
    const sugPanel=document.querySelector('[data-management-panel="suggestions"]');
    if(sugPanel&&!document.querySelector('[data-management-panel="web"]')){const panel=document.createElement("div");panel.dataset.managementPanel="web";panel.hidden=true;sugPanel.before(panel)}
    contar();
  }
  new MutationObserver(ensureTab).observe(document.documentElement,{childList:true,subtree:true});ensureTab();
  const previous=openManagementSection;
  openManagementSection=function(name){const r=previous.apply(this,arguments);if(name==="web")render();return r};

  function marcarAvisos(){const b=document.querySelector("[data-web-alert]"),n=nuevas+(blog.borradores||[]).length;if(b){b.hidden=!n;b.textContent=n>99?"99+":String(n||"")}}
  async function contar(){
    if(contando||typeof signedInUser==="undefined"||signedInUser?.role!=="admin")return;contando=true;
    try{const [c,b]=await Promise.all([apiJson("/api/gestion-web/consultas"),apiJson("/api/gestion-web/blog")]);consultas=c.consultas||[];nuevas=c.nuevas||0;blog=b;marcarAvisos()}catch{}finally{setTimeout(()=>{contando=false},60000)}
  }

  const panel=()=>document.querySelector('[data-management-panel="web"]');
  function cabecera(){
    const nb=(blog.borradores||[]).length;
    return `<section class="management-workspace-head"><div><p class="eyebrow">WWW.PROPYMESASESORES.ES</p><h2>Web</h2><p>Las consultas y candidaturas que llegan desde la web, y los artículos del blog.</p>
      <div class="wd-sub" role="tablist"><button type="button" data-wd-sec="consultas" class="${seccion==="consultas"?"on":""}">Consultas${nuevas?`<span>${nuevas}</span>`:""}</button><button type="button" data-wd-sec="blog" class="${seccion==="blog"?"on":""}">Blog${nb?`<span>${nb}</span>`:""}</button></div></div>
      <a class="secondary-button" href="${WEB}" target="_blank" rel="noopener">Ver la web ↗</a></section>`;
  }
  function montar(cuerpo){
    const p=panel();if(!p)return null;p.innerHTML=cabecera()+`<section class="wd-panel">${cuerpo}</section>`;
    p.querySelectorAll("[data-wd-sec]").forEach(b=>b.addEventListener("click",()=>{if(abierto&&sucio&&!confirm("Hay cambios sin guardar en el artículo. ¿Salir sin guardarlos?"))return;abierto=null;seccion=b.dataset.wdSec;render()}));
    return p;
  }
  async function render(){
    if(abierto)return;
    montar('<p class="wd-vacio">Cargando…</p>');
    try{const [c,b]=await Promise.all([apiJson("/api/gestion-web/consultas"),apiJson("/api/gestion-web/blog")]);consultas=c.consultas||[];nuevas=c.nuevas||0;blog=b}
    catch(e){montar(`<div class="wd-vacio"><strong>No se pudo cargar</strong>${esc(e.message)}</div>`);return}
    marcarAvisos();
    if(seccion==="consultas")dibujarConsultas();else dibujarBlog();
  }

  /* ---------- Consultas ---------- */
  function dibujarConsultas(){
    const lista=filtro==="nuevas"?consultas.filter(c=>c.estado==="nueva"):consultas;
    const tel=t=>String(t||"").replace(/[^\d+]/g,""),wa=t=>{const d=String(t||"").replace(/\D/g,"");return d.length===9?"34"+d:d};
    const tarjeta=c=>`<article class="wd-c ${c.estado==="nueva"?"nueva":""}">
      <div class="wd-c-top"><strong>${esc(c.nombre)}<span class="wd-tag ${c.tipo==="candidatura"?"cand":""}">${c.tipo==="candidatura"?"Candidatura":"Consulta"}</span>${c.estado==="nueva"?'<span class="wd-tag nueva">Nueva</span>':""}</strong><small>${esc(fecha(c.fecha))}</small></div>
      <p class="wd-meta">${[c.servicio&&`<b>${esc(c.servicio)}</b>`,c.empresa&&esc(c.empresa),esc(c.email),c.telefono&&esc(c.telefono)].filter(Boolean).join(" · ")}</p>
      ${c.mensaje?`<p class="wd-msg">${esc(c.mensaje)}</p>`:""}
      <div class="wd-acc">
        <a href="mailto:${esc(c.email)}?subject=${encodeURIComponent("Su consulta en ProPymes Asesores")}">✉ Responder por correo</a>
        ${c.telefono?`<a href="tel:${esc(tel(c.telefono))}">☎ Llamar</a><a href="https://wa.me/${esc(wa(c.telefono))}" target="_blank" rel="noopener">WhatsApp</a>`:""}
        ${(c.archivos||[]).map(n=>`<a class="wd-docs" href="/api/webdav/file?path=${encodeURIComponent(c.carpeta+"/"+n)}" target="_blank" rel="noopener">📎 ${esc(n)}</a>`).join("")}
        <button type="button" class="wd-ok" data-wd-estado="${esc(c.id)}" data-v="${c.estado==="nueva"?"atendida":"nueva"}">${c.estado==="nueva"?"✓ Marcar como atendida":"Marcar como nueva"}</button>
      </div>${c.estado==="atendida"&&c.atendidaPor?`<p class="wd-meta" style="font-size:12px">Atendida por ${esc(c.atendidaPor)} · ${esc(dia(c.atendidaEn))}</p>`:""}</article>`;
    const p=montar(`<div class="wd-filtros"><button type="button" data-wd-f="nuevas" class="${filtro==="nuevas"?"on":""}">Nuevas (${nuevas})</button><button type="button" data-wd-f="todas" class="${filtro==="todas"?"on":""}">Todas (${consultas.length})</button></div>
      ${lista.length?`<div class="wd-lista">${lista.map(tarjeta).join("")}</div>`:`<div class="wd-vacio"><strong>${filtro==="nuevas"?"No hay consultas nuevas":"Aún no ha llegado ninguna consulta"}</strong>Cuando alguien escriba desde la web le llegará un aviso al móvil.</div>`}`);
    if(!p)return;
    p.querySelectorAll("[data-wd-f]").forEach(b=>b.addEventListener("click",()=>{filtro=b.dataset.wdF;dibujarConsultas()}));
    p.querySelectorAll("[data-wd-estado]").forEach(b=>b.addEventListener("click",async()=>{b.disabled=true;try{const c=await apiJson(`/api/gestion-web/consultas/${encodeURIComponent(b.dataset.wdEstado)}`,{method:"PUT",body:JSON.stringify({estado:b.dataset.v})});const i=consultas.findIndex(x=>x.id===c.id);if(i>=0)consultas[i]=c;nuevas=consultas.filter(x=>x.estado==="nueva").length;marcarAvisos();dibujarConsultas()}catch(e){alert(e.message);b.disabled=false}}));
  }

  /* ---------- Blog ---------- */
  function dibujarBlog(){
    const item=a=>`<button type="button" class="wd-item" data-wd-art="${esc(a.id)}"><strong>${esc(a.titulo)}${a.ocupado?'<span class="wd-tag nueva">⏳ La IA está haciendo cambios</span>':""}</strong><b>${a.estado==="publicado"?"Editar ›":"Revisar ›"}</b>${a.extracto?`<p>${esc(a.extracto)}</p>`:""}<small>${a.estado==="publicado"?`Publicado el ${esc(dia(a.publicado))}`:`Editado ${esc(fecha(a.editado))}`} · ${a.minutos} min de lectura</small></button>`;
    const b=blog.borradores||[],pub=blog.publicados||[];
    const p=montar(`<div class="wd-bloque"><h3>Borradores para revisar</h3>${b.length?`<div class="wd-lista">${b.map(item).join("")}</div>`:'<p class="wd-vacio">No hay borradores. Cada lunes llega uno nuevo y le avisamos en la app.</p>'}</div>
      <div class="wd-bloque"><h3>Publicados en la web</h3>${pub.length?`<div class="wd-lista">${pub.map(item).join("")}</div>`:'<p class="wd-vacio">Aún no hay artículos publicados.</p>'}</div>`);
    p?.querySelectorAll("[data-wd-art]").forEach(x=>x.addEventListener("click",()=>abrir(x.dataset.wdArt)));
  }
  async function abrir(id){
    abierto=id;sucio=false;montar('<p class="wd-vacio">Abriendo el artículo…</p>');
    let d;try{d=await apiJson(`/api/gestion-web/blog/${encodeURIComponent(id)}`)}catch(e){abierto=null;montar(`<div class="wd-vacio"><strong>No se pudo abrir</strong>${esc(e.message)}</div>`);return}
    const publicado=d.estado==="publicado";
    const p=montar(`<div class="wd-top"><button type="button" class="secondary-button" data-wd-volver>‹ Volver al blog</button><span class="wd-fila">${publicado?`<a class="secondary-button" href="${WEB}/post/${encodeURIComponent(d.slug)}" target="_blank" rel="noopener">Ver en la web ↗</a>`:""}<small class="wd-estado" data-wd-guardado></small></span></div>
      <div class="wd-campos">
        <label>Título <span class="wd-cuenta" data-wd-cuenta></span><input data-wd-titulo maxlength="200" value="${esc(d.titulo)}"></label>
        <label>Extracto (sale en el listado del blog y en Google)<textarea data-wd-extracto rows="2" maxlength="500">${esc(d.extracto)}</textarea></label>
        <label>Imagen de portada (opcional, dirección https de la imagen)<input data-wd-portada value="${esc(d.portada)}" placeholder="https://…"></label>
        <label>Artículo<div class="wd-art" contenteditable="true" spellcheck="true" data-wd-cuerpo>${d.html}</div><p class="wd-ayuda">Puede escribir directamente sobre el texto. Negrita: Ctrl+B (⌘B en Mac).</p></label>
      </div>
      <div class="wd-ia"><strong>✨ ¿Quiere que cambie algo?</strong><span class="wd-ayuda">Escríbalo con sus palabras, por ejemplo: «quita el apartado de Verifactu», «añade que la oficina cierra en agosto» o «hazlo más corto».</span>
        <textarea data-wd-instr placeholder="Escriba aquí los cambios…"></textarea>
        <div class="wd-fila"><button type="button" class="secondary-button" data-wd-ia>Pedir cambios a la IA</button><span class="wd-estado" data-wd-ia-estado></span></div>
        <div class="wd-hist" data-wd-hist></div></div>
      <div class="wd-botones">${publicado?'<button type="button" class="wd-peligro wd-izq" data-wd-retirar>Retirar de la web</button>':'<button type="button" class="wd-peligro wd-izq" data-wd-borrar>Descartar borrador</button>'}<button type="button" class="secondary-button" data-wd-guardar>Guardar${publicado?" (sin publicar)":" cambios"}</button><button type="button" class="primary blue-button" data-wd-publicar>${publicado?"Guardar y actualizar en la web":"Publicar en la web"}</button></div>`);
    if(!p)return;
    const q=s=>p.querySelector(s),titulo=q("[data-wd-titulo]"),extracto=q("[data-wd-extracto]"),portada=q("[data-wd-portada]"),cuerpo=q("[data-wd-cuerpo]"),guardado=q("[data-wd-guardado]");
    const cuenta=()=>{const n=titulo.value.trim().length,c=q("[data-wd-cuenta]");c.textContent=`${n}/60`;c.classList.toggle("mal",n>60)};cuenta();
    const marcar=()=>{sucio=true;guardado.className="wd-estado";guardado.textContent="Cambios sin guardar"};
    [titulo,extracto,portada,cuerpo].forEach(el=>el.addEventListener("input",()=>{if(el===titulo)cuenta();marcar()}));
    const datos=()=>({titulo:titulo.value,extracto:extracto.value,portada:portada.value,html:cuerpo.innerHTML});
    const pintar=n=>{titulo.value=n.titulo;extracto.value=n.extracto;portada.value=n.portada||"";cuerpo.innerHTML=n.html;cuenta();sucio=false};
    const ruta=`/api/gestion-web/blog/${encodeURIComponent(id)}`;
    async function guardar(){const n=await apiJson(ruta,{method:"PUT",body:JSON.stringify(datos())});pintar(n);guardado.className="wd-estado ok";guardado.textContent="Guardado";return n}
    const salir=()=>{abierto=null;render()};
    q("[data-wd-volver]").addEventListener("click",()=>{if(sucio&&!confirm("Hay cambios sin guardar. ¿Salir sin guardarlos?"))return;salir()});
    q("[data-wd-guardar]").addEventListener("click",async e=>{const b=e.currentTarget;b.disabled=true;try{await guardar()}catch(err){guardado.className="wd-estado mal";guardado.textContent=err.message}finally{b.disabled=false}});
    // Cambios pedidos a la IA: se hacen en el servidor aunque se cierre la app; aquí se ve su estado y su historial.
    const est=q("[data-wd-ia-estado]"),botonIa=q("[data-wd-ia]");
    const historial=n=>{const h=q("[data-wd-hist]"),l=n.peticiones||[];h.innerHTML=l.length?`<p class="wd-hist-tit">Cambios pedidos</p><ul>${l.map(x=>`<li class="${x.estado}"><span class="wd-hist-est">${x.estado==="hecho"?"✓ Hecho":x.estado==="error"?"✗ No se pudo":"⏳ Haciéndolo…"}</span><span class="wd-hist-txt">«${esc(x.instrucciones)}»</span>${x.resumen?`<small>${esc(x.resumen)}</small>`:""}<small>${esc(fecha(x.fecha))}${x.por?` · ${esc(x.por)}`:""}</small></li>`).join("")}</ul>`:""};
    const bloquear=on=>{[titulo,extracto,portada].forEach(el=>el.disabled=on);cuerpo.contentEditable=on?"false":"true";cuerpo.style.opacity=on?".55":"";["[data-wd-guardar]","[data-wd-publicar]"].forEach(s=>q(s).disabled=on);botonIa.disabled=on};
    let esperando=false;
    async function esperar(){
      if(esperando)return;esperando=true;bloquear(true);est.className="wd-estado";est.textContent="⏳ La IA está haciendo los cambios… Puede salir de esta pantalla: le avisaremos al terminar.";
      while(abierto===id){
        await new Promise(r=>setTimeout(r,4000));if(abierto!==id)break;
        let n;try{n=await apiJson(ruta)}catch{continue}
        historial(n);if(n.ocupado)continue;
        pintar(n);bloquear(false);const u=(n.peticiones||[])[0];
        if(u&&u.estado==="hecho"){est.className="wd-estado ok";est.textContent=`✓ Cambios hechos. ${u.resumen||""} Revíselos antes de ${publicado?"actualizar":"publicar"}.`;guardado.className="wd-estado ok";guardado.textContent="Guardado";cuerpo.scrollTop=0}
        else{est.className="wd-estado mal";est.textContent=`✗ ${u?.resumen||"No se pudieron hacer los cambios."}`}
        break;
      }
      esperando=false;
    }
    historial(d);if(d.ocupado)esperar();
    botonIa.addEventListener("click",async()=>{
      const instr=q("[data-wd-instr]").value.trim();
      if(!instr){est.className="wd-estado mal";est.textContent="Escriba primero qué quiere cambiar.";return}
      botonIa.disabled=true;
      try{if(sucio)await guardar();const n=await apiJson(`${ruta}/ia`,{method:"POST",body:JSON.stringify({instrucciones:instr})});
        q("[data-wd-instr]").value="";historial(n);esperar()}
      catch(err){est.className="wd-estado mal";est.textContent=err.message;botonIa.disabled=false}});
    q("[data-wd-publicar]").addEventListener("click",async e=>{
      if(!confirm(publicado?`¿Guardar los cambios y actualizar «${titulo.value.trim()}» en la web?`:`¿Publicar «${titulo.value.trim()}» en www.propymesasesores.es?`))return;
      const b=e.currentTarget;b.disabled=true;guardado.className="wd-estado";guardado.textContent=publicado?"Actualizando…":"Publicando…";
      try{await guardar();await apiJson(`${ruta}/publicar`,{method:"POST",body:"{}"});salir();setTimeout(()=>{const pn=panel()?.querySelector(".wd-panel");if(pn){const ok=document.createElement("p");ok.className="wd-estado ok";ok.style.margin="0 0 12px";ok.textContent=`✓ ${publicado?"Actualizado":"Publicado"}. Estará en la web en unos minutos.`;pn.prepend(ok)}},600)}
      catch(err){guardado.className="wd-estado mal";guardado.textContent=err.message;b.disabled=false}});
    q("[data-wd-retirar]")?.addEventListener("click",async()=>{if(!confirm("¿Retirar este artículo de la web? Volverá a borradores."))return;try{await apiJson(`${ruta}/retirar`,{method:"POST",body:"{}"});salir()}catch(err){alert(err.message)}});
    q("[data-wd-borrar]")?.addEventListener("click",async()=>{if(!confirm("¿Descartar este borrador? Se borrará."))return;try{await apiJson(ruta,{method:"DELETE"});salir()}catch(err){alert(err.message)}});
  }
})();
