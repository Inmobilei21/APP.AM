/* Gestión › Instagram (solo administración). Reels con la imagen de ProPymes Asesores:
   pendientes de revisar, programados y publicados; generar un vídeo desde un artículo del blog o un tema nuevo.
   Servidor: instagram.js (/api/instagram/…). */
(function(){
  if(typeof openManagementSection!=="function")return;
  const esc=v=>escapeHtml(String(v??""));
  const fecha=iso=>iso?new Date(iso).toLocaleString("es-ES",{weekday:"short",day:"numeric",month:"short",hour:"2-digit",minute:"2-digit"}):"";
  const ESTADOS={generando:["Generando…","gen"],pendiente:["Pendiente de revisar","pen"],programado:["Programado","pro"],publicando:["Publicando…","gen"],publicado:["Publicado","ok"],error:["Error","mal"]};
  let seccion="pendientes",datos={posts:[],temas:[],cuenta:null,aviso:""},publicadas=null,abierto=null,sondeo=null,sucio=false;

  const css=`.ig-sub{display:flex;gap:8px;flex-wrap:wrap;margin:16px 0 0}.ig-sub button{border:1px solid var(--line);background:#fff;border-radius:999px;padding:8px 16px;font:inherit;font-weight:600;cursor:pointer;color:#0b2340}
.ig-sub button.on{background:#0b2340;color:#fff;border-color:#0b2340}.ig-sub span{display:inline-block;min-width:20px;margin-left:6px;padding:0 6px;border-radius:999px;background:#c9a46e;color:#fff;font-size:12px;line-height:20px;text-align:center}
.ig-panel{margin-top:14px;border:1px solid var(--line);border-radius:var(--radius);background:#fff;padding:20px 22px}
.ig-cuenta{display:flex;align-items:center;gap:10px;padding:8px 14px 8px 8px;border-radius:999px;background:#f6f1e8;color:#0b2340;font-weight:600;text-decoration:none}.ig-cuenta img{width:36px;height:36px;border-radius:50%;object-fit:cover}.ig-cuenta small{display:block;font-weight:500;color:#6b7280;font-size:12px}
.ig-aviso{padding:12px 16px;border-radius:12px;background:#fff7e8;border:1px solid #f0dcb4;color:#7a5a1f;margin-bottom:14px;font-size:14px}
.ig-top{display:flex;gap:10px;align-items:center;justify-content:space-between;flex-wrap:wrap;margin-bottom:16px}
.ig-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(180px,1fr));gap:14px}
.ig-card{display:grid;gap:8px;text-align:left;padding:0;border:1px solid var(--line);border-radius:16px;background:#fbfaf7;cursor:pointer;font:inherit;color:inherit;overflow:hidden}
.ig-card:hover{border-color:#c9a46e}.ig-mini{aspect-ratio:9/16;background:linear-gradient(150deg,#07213d,#123b66) center/cover no-repeat;position:relative}
.ig-mini i{position:absolute;inset:auto 10px 10px auto;padding:3px 9px;border-radius:999px;background:rgba(0,0,0,.55);color:#fff;font-size:12px;font-style:normal}
.ig-card div.t{padding:0 12px 12px}.ig-pie{margin:6px 0;font-size:12.5px;line-height:1.4;color:#4b556b;display:-webkit-box;-webkit-line-clamp:4;-webkit-box-orient:vertical;overflow:hidden;white-space:pre-line}.ig-card strong{display:block;font-size:14px;line-height:1.3;color:#0b2340}.ig-card small{color:var(--muted);font-size:12px}
.ig-est{display:inline-block;margin:0 0 6px;padding:2px 9px;border-radius:999px;font-size:11.5px;font-weight:700}.ig-est.gen{background:#eef2f8;color:#14345c}.ig-est.pen{background:#fff4e0;color:#94713e}.ig-est.pro{background:#e9f3ff;color:#1d4e80}.ig-est.ok{background:#e7f6ee;color:#1f7a4d}.ig-est.mal{background:#fdeceb;color:#b42318}
.ig-vacio{color:var(--muted);text-align:center;padding:34px 10px}.ig-vacio strong{display:block;color:#1c2433;font-size:15px;margin-bottom:6px}
.ig-nuevo{display:grid;gap:14px;max-width:720px}.ig-nuevo label{display:grid;gap:6px;font-weight:600;font-size:13px;color:#0b2340}
.ig-nuevo select,.ig-nuevo input,.ig-nuevo textarea,.ig-ed textarea,.ig-ed input{width:100%;padding:11px 13px;border:1.5px solid var(--line);border-radius:12px;font-size:15px;line-height:1.45;font-family:inherit;background:#fbfaf7}
.ig-modo{display:flex;gap:8px;flex-wrap:wrap}.ig-modo button{flex:1;min-width:200px;text-align:left;padding:14px 16px;border:1.5px solid var(--line);border-radius:14px;background:#fff;font:inherit;cursor:pointer}.ig-modo button.on{border-color:#c9a46e;background:#fbf6ee}.ig-modo b{display:block;color:#0b2340}.ig-modo small{color:var(--muted)}
.ig-ed{display:grid;grid-template-columns:minmax(240px,340px) 1fr;gap:22px;align-items:start}
.ig-video{position:sticky;top:12px}.ig-video video,.ig-video .ig-mini{width:100%;border-radius:16px;background:#07213d;display:block}
.ig-campos{display:grid;gap:12px}.ig-campos>label{display:grid;gap:6px;font-weight:600;font-size:13px;color:#0b2340}
.ig-diapos{border:1px solid var(--line);border-radius:14px;padding:12px 14px;background:#fbfaf7}.ig-diapos summary{cursor:pointer;font-weight:700;color:#0b2340}.ig-diapos .d{display:grid;gap:6px;margin-top:12px}.ig-diapos .d b{font-size:12px;color:#94713e;letter-spacing:.06em}
.ig-ia{padding:14px 16px;border-radius:14px;background:linear-gradient(135deg,#f7f2ea,#fbf8f3);border:1px solid #e7ddcf}.ig-ia strong{display:block;color:#0b2340;margin-bottom:6px}.ig-ia textarea{min-height:70px;margin-bottom:10px;background:#fff}
.ig-botones{display:flex;gap:10px;flex-wrap:wrap;align-items:center;padding-top:14px;border-top:1px solid var(--line)}.ig-botones .izq{margin-right:auto}
.ig-prog{display:flex;gap:8px;align-items:center;flex-wrap:wrap}.ig-prog input{width:auto}
.ig-estado{font-size:13px;color:var(--muted)}.ig-estado.mal{color:#b42318}.ig-trab{display:flex;align-items:center;gap:10px;padding:12px 14px;border-radius:12px;background:#eef2f8;color:#14345c;font-weight:600}
.ig-trab::before{content:"";width:16px;height:16px;border-radius:50%;border:2.5px solid #9fb3cc;border-top-color:#14345c;animation:igg 1s linear infinite}@keyframes igg{to{transform:rotate(360deg)}}
.ig-peligro{border:1px solid #f1c4bf;background:#fff;color:#b42318;border-radius:10px;padding:9px 14px;font:inherit;cursor:pointer}
.ig-pub{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:12px}.ig-pub a{display:grid;gap:6px;text-decoration:none;color:inherit}.ig-pub .ig-mini{aspect-ratio:4/5;border-radius:12px}.ig-pub small{color:var(--muted);font-size:12px}
@media(max-width:600px){.ig-grid{grid-template-columns:1fr 1fr;gap:10px}.ig-card strong{font-size:13px}.ig-pie{-webkit-line-clamp:3}}
@media(max-width:860px){.ig-ed{grid-template-columns:1fr}.ig-video{position:static;max-width:320px}.ig-panel{padding:16px}.ig-nuevo select,.ig-nuevo input,.ig-nuevo textarea,.ig-ed textarea,.ig-ed input{font-size:16px}.ig-botones>*{flex:1}}`;
  const st=document.createElement("style");st.textContent=css;document.head.appendChild(st);

  /* ---------- Pestaña (solo administración) ---------- */
  const esAdmin=()=>typeof signedInUser!=="undefined"&&signedInUser?.role==="admin";
  function ensureTab(){
    const nav=document.querySelector(".management-tabs");if(!nav)return;
    const existe=nav.querySelector('[data-management-tab="instagram"]');
    if(!esAdmin()){existe?.remove();return}
    if(existe)return;
    // La segunda, justo después de «Clientes», para que se vea en el móvil sin deslizar la barra.
    const ref=nav.querySelector('[data-management-tab]')?.nextElementSibling||null,tab=document.createElement("button");
    tab.type="button";tab.setAttribute("role","tab");tab.dataset.managementTab="instagram";tab.setAttribute("aria-selected","false");tab.innerHTML='Instagram<span class="management-tab-alert" data-ig-alert hidden></span>';
    tab.addEventListener("click",()=>openManagementSection("instagram"));nav.insertBefore(tab,ref||null);
    const refPanel=document.querySelector('[data-management-panel="suggestions"]');
    if(refPanel&&!document.querySelector('[data-management-panel="instagram"]')){const panel=document.createElement("div");panel.dataset.managementPanel="instagram";panel.hidden=true;refPanel.before(panel)}
    cargar(false);
  }
  new MutationObserver(ensureTab).observe(document.documentElement,{childList:true,subtree:true});ensureTab();
  const previous=openManagementSection;
  openManagementSection=function(name){const r=previous.apply(this,arguments);if(name==="instagram")render();else parar();return r};

  const panel=()=>document.querySelector('[data-management-panel="instagram"]');
  const pendientes=()=>datos.posts.filter(p=>["generando","pendiente","error","publicando"].includes(p.estado));
  const programados=()=>datos.posts.filter(p=>p.estado==="programado");
  function marcar(){const b=document.querySelector("[data-ig-alert]"),n=datos.posts.filter(p=>p.estado==="pendiente").length;if(b){b.hidden=!n;b.textContent=String(n||"")}}
  let cargando=false;
  async function cargar(pintar=true){if(cargando||!esAdmin())return;cargando=true;try{datos=await apiJson("/api/instagram");marcar();if(pintar)render()}catch(e){datos.aviso=e.message}finally{cargando=false}}
  function parar(){clearInterval(sondeo);sondeo=null}
  function vigilar(){
    parar();const ocupado=datos.posts.some(p=>p.trabajando||["generando","publicando"].includes(p.estado));
    if(ocupado)sondeo=setInterval(async()=>{if(!panel()||panel().hidden)return parar();try{datos=await apiJson("/api/instagram");marcar();if(!(abierto&&sucio))render();if(!datos.posts.some(p=>p.trabajando||["generando","publicando"].includes(p.estado)))parar()}catch{}},4000);
  }

  function cabecera(){
    const c=datos.cuenta,np=pendientes().length,ng=programados().length;
    return `<section class="management-workspace-head"><div><p class="eyebrow">PROPYMES ASESORES · INSTAGRAM</p><h2>Instagram</h2><p>Reels con la imagen de ProPymes: prepáralos, revísalos y publícalos o prográmalos.</p>
      <div class="ig-sub" role="tablist">
        <button type="button" data-ig-sec="pendientes" class="${seccion==="pendientes"?"on":""}">Pendientes${np?`<span>${np}</span>`:""}</button>
        <button type="button" data-ig-sec="programados" class="${seccion==="programados"?"on":""}">Programados${ng?`<span>${ng}</span>`:""}</button>
        <button type="button" data-ig-sec="publicados" class="${seccion==="publicados"?"on":""}">Publicados</button>
        <button type="button" data-ig-sec="nuevo" class="${seccion==="nuevo"?"on":""}">＋ Nuevo vídeo</button></div></div>
      ${c?`<a class="ig-cuenta" href="https://www.instagram.com/${esc(c.username)}/" target="_blank" rel="noopener">${c.foto?`<img src="${esc(c.foto)}" alt="">`:""}<span>@${esc(c.username)}<small>${c.seguidores!=null?`${c.seguidores} seguidores`:"Cuenta conectada"}</small></span></a>`:""}</section>`;
  }
  function montar(cuerpo){
    const p=panel();if(!p)return null;
    p.innerHTML=cabecera()+`<section class="ig-panel">${datos.aviso&&!datos.cuenta?`<div class="ig-aviso">${esc(datos.aviso)} Puedes preparar vídeos igualmente; para publicar hay que conectar la cuenta.</div>`:""}${cuerpo}</section>`;
    p.querySelectorAll("[data-ig-sec]").forEach(b=>b.addEventListener("click",()=>{if(abierto&&sucio&&!confirm("Hay cambios sin guardar. ¿Salir sin guardarlos?"))return;abierto=null;sucio=false;seccion=b.dataset.igSec;render()}));
    return p;
  }
  const tarjeta=p=>{const [t,c]=ESTADOS[p.estado]||[p.estado,"gen"];return `<button type="button" class="ig-card" data-ig-id="${p.id}"><span class="ig-mini" style="${p.portada?`background-image:url('${p.portada}')`:""}">${p.duracion?`<i>${p.duracion} s</i>`:""}</span><div class="t"><span class="ig-est ${c}">${esc(t)}</span><strong>${esc(p.titulo)}</strong>${p.texto?`<p class="ig-pie">${esc(p.texto)}</p>`:""}<small>${p.estado==="programado"?`Sale el ${esc(fecha(p.programadoPara))}`:p.estado==="publicado"?`Publicado el ${esc(fecha(p.publicado))}`:esc(fecha(p.creado))}</small></div></button>`};

  async function render(){
    const p=panel();if(!p)return;
    if(abierto){const post=datos.posts.find(x=>x.id===abierto);if(post)return editor(post);abierto=null}
    if(seccion==="nuevo")return nuevo();
    if(seccion==="publicados")return verPublicados();
    const l=seccion==="programados"?programados():pendientes();
    const vacio=seccion==="programados"?`<div class="ig-vacio"><strong>No hay vídeos programados</strong>Abre un vídeo pendiente y elige «Programar» para que salga solo el día y la hora que quieras.</div>`
      :datos.auto?`<div class="ig-vacio"><strong>Preparando vídeos…</strong>La app deja siempre ${datos.auto} vídeos listos para revisar, con su texto. Los primeros tardan unos minutos; te avisamos al móvil. También puedes pulsar «＋ Nuevo vídeo».</div>`
      :`<div class="ig-vacio"><strong>No hay vídeos pendientes</strong>Pulsa «＋ Nuevo vídeo» para preparar uno desde un artículo del blog o un tema nuevo.</div>`;
    const root=montar(l.length?`<div class="ig-grid">${l.map(tarjeta).join("")}</div>`:vacio);
    root?.querySelectorAll("[data-ig-id]").forEach(b=>b.addEventListener("click",()=>{abierto=b.dataset.igId;sucio=false;render()}));
    vigilar();
  }

  function nuevo(){
    let modo=datos.temas.length?"blog":"tema";
    const pintar=()=>{
      const root=montar(`<div class="ig-nuevo">
        <div class="ig-modo"><button type="button" data-modo="blog" class="${modo==="blog"?"on":""}"><b>Desde un artículo del blog</b><small>Elige uno de los temas que ya tenemos</small></button><button type="button" data-modo="tema" class="${modo==="tema"?"on":""}"><b>Tema nuevo</b><small>Escribe de qué quieres hablar</small></button></div>
        ${modo==="blog"?`<label>Artículo<select data-ig-blog>${datos.temas.map(t=>`<option value="${esc(t.id)}">${esc(t.titulo)}${t.estado==="publicado"?"":" (borrador)"}</option>`).join("")}</select></label>`
          :`<label>Tema<input data-ig-tema maxlength="300" placeholder="Ej.: Qué gastos puede deducirse un autónomo que trabaja desde casa"></label>`}
        <label>Indicaciones (opcional)<textarea data-ig-ind rows="3" maxlength="1000" placeholder="Ej.: enfócalo a hostelería, 4 diapositivas, termina invitando a pedir cita"></textarea></label>
        <div class="ig-botones"><span class="ig-estado izq">La IA escribe el guion y el texto, y se monta el vídeo con la marca de ProPymes (tarda 1–2 minutos). Te avisamos al móvil cuando esté.</span><button type="button" class="primary blue-button" data-ig-generar>Generar vídeo</button></div></div>`);
      root.querySelectorAll("[data-modo]").forEach(b=>b.addEventListener("click",()=>{modo=b.dataset.modo;pintar()}));
      root.querySelector("[data-ig-generar]").addEventListener("click",async ev=>{
        const b=ev.currentTarget,est=root.querySelector(".ig-estado"),cuerpo={indicaciones:root.querySelector("[data-ig-ind]").value};
        if(modo==="blog")cuerpo.blogId=root.querySelector("[data-ig-blog]")?.value;else{cuerpo.tema=root.querySelector("[data-ig-tema]").value.trim();if(!cuerpo.tema){est.textContent="Escribe el tema.";est.classList.add("mal");return}}
        b.disabled=true;b.textContent="Preparando…";
        try{const p=await apiJson("/api/instagram/generar",{method:"POST",body:JSON.stringify(cuerpo)});datos.posts.unshift(p);seccion="pendientes";abierto=p.id;render()}
        catch(e){est.textContent=e.message;est.classList.add("mal");b.disabled=false;b.textContent="Generar vídeo"}
      });
    };
    pintar();
  }

  async function verPublicados(){
    const propios=datos.posts.filter(p=>p.estado==="publicado");
    montar(`<div class="ig-top"><span class="ig-estado">${datos.cuenta?"Lo último publicado en la cuenta de Instagram.":"Conecta la cuenta para ver aquí lo publicado en Instagram."}</span>${datos.cuenta?'<button type="button" class="secondary-button" data-ig-ref>Actualizar</button>':""}</div><div data-ig-lista>${datos.cuenta&&!publicadas?'<p class="ig-estado">Cargando…</p>':""}</div>`);
    const caja=panel().querySelector("[data-ig-lista]");
    const pintar=()=>{
      const l=publicadas||[];
      caja.innerHTML=l.length?`<div class="ig-pub">${l.map(m=>`<a href="${esc(m.enlace)}" target="_blank" rel="noopener"><span class="ig-mini" style="${m.imagen?`background-image:url('${esc(m.imagen)}')`:""}"></span><small>${esc(fecha(m.fecha))} · ♥ ${m.megusta??0} · 💬 ${m.comentarios??0}</small></a>`).join("")}</div>`
        :propios.length?`<div class="ig-grid">${propios.map(tarjeta).join("")}</div>`:`<div class="ig-vacio"><strong>Todavía no hay publicaciones</strong></div>`;
    };
    panel().querySelector("[data-ig-ref]")?.addEventListener("click",async()=>{caja.innerHTML='<p class="ig-estado">Cargando…</p>';try{publicadas=(await apiJson("/api/instagram/publicadas?refrescar=1")).publicadas}catch(e){caja.innerHTML=`<p class="ig-estado mal">${esc(e.message)}</p>`;return}pintar()});
    if(datos.cuenta&&!publicadas){try{publicadas=(await apiJson("/api/instagram/publicadas")).publicadas}catch(e){caja.innerHTML=`<p class="ig-estado mal">${esc(e.message)}</p>`;return}}
    pintar();
  }

  function editor(p){
    const ocupado=p.trabajando||["generando","publicando"].includes(p.estado),g=p.guion||{diapositivas:[]},bloqueado=ocupado||p.estado==="publicado";
    const [et,ec]=ESTADOS[p.estado]||[p.estado,"gen"];
    const campo=(k,v,rows=1,max=200)=>rows>1?`<textarea data-g="${k}" rows="${rows}" maxlength="${max}"${bloqueado?" disabled":""}>${esc(v)}</textarea>`:`<input data-g="${k}" value="${esc(v)}" maxlength="${max}"${bloqueado?" disabled":""}>`;
    const minimo=new Date(Date.now()+10*60e3),local=d=>new Date(d.getTime()-d.getTimezoneOffset()*60e3).toISOString().slice(0,16);
    const root=montar(`<div class="ig-top"><button type="button" class="secondary-button" data-ig-volver>‹ Volver</button><span><span class="ig-est ${ec}">${esc(et)}</span>${p.estado==="programado"?` <span class="ig-estado">Sale el ${esc(fecha(p.programadoPara))}</span>`:""}${p.enlace?` <a href="${esc(p.enlace)}" target="_blank" rel="noopener">Ver en Instagram ↗</a>`:""}</span></div>
      ${ocupado?`<div class="ig-trab">${p.estado==="generando"?"Escribiendo el guion y montando el vídeo… (1–2 minutos)":p.estado==="publicando"?"Publicando en Instagram… (puede tardar unos minutos)":"Actualizando el vídeo…"}</div>`:""}
      ${p.error?`<p class="ig-estado mal">⚠ ${esc(p.error)}</p>`:""}
      ${p.guion?`<div class="ig-ed" style="margin-top:14px">
        <div class="ig-video">${p.video?`<video src="${p.video}" controls playsinline preload="metadata" poster="${p.portada||""}"></video>`:`<span class="ig-mini" style="display:block;aspect-ratio:9/16"></span>`}
          ${p.videoDesactualizado?`<p class="ig-estado mal">Has cambiado los textos: pulsa «Actualizar vídeo».</p>`:""}</div>
        <div class="ig-campos">
          <label>Texto de la publicación<textarea data-ig-texto rows="7" maxlength="2000"${bloqueado?" disabled":""}>${esc(p.texto)}</textarea></label>
          <label>Hashtags (separados por espacios)<input data-ig-tags value="${esc((p.hashtags||[]).map(h=>"#"+h).join(" "))}"${bloqueado?" disabled":""}></label>
          <details class="ig-diapos"${p.videoDesactualizado?" open":""}><summary>Textos del vídeo</summary>
            <div class="d"><b>PORTADA</b>${campo("gancho",g.gancho,1,70)}${campo("subtitulo",g.subtitulo,2,110)}</div>
            ${(g.diapositivas||[]).map((d,i)=>`<div class="d"><b>DIAPOSITIVA ${i+1}</b>${campo(`d${i}t`,d.titulo,1,50)}${campo(`d${i}x`,d.texto,3,200)}</div>`).join("")}
            <div class="d"><b>CIERRE</b>${campo("ct",g.cierre?.titulo,1,50)}${campo("cx",g.cierre?.texto,2,160)}</div></details>
          ${p.estado!=="publicado"?`<div class="ig-ia"><strong>Pedir cambios a la IA</strong><textarea data-ig-ia maxlength="1000" placeholder="Ej.: hazlo más corto, cambia el gancho por una pregunta, añade un ejemplo de hostelería"${ocupado?" disabled":""}></textarea><button type="button" class="secondary-button" data-ig-pedir${ocupado?" disabled":""}>Pedir cambios</button></div>`:""}
          ${p.estado!=="publicado"?`<div class="ig-botones">
            <button type="button" class="ig-peligro izq" data-ig-borrar${p.estado==="publicando"?" disabled":""}>Eliminar</button>
            <span class="ig-estado" data-ig-msg></span>
            <button type="button" class="secondary-button" data-ig-guardar${bloqueado?" disabled":""}>Guardar</button>
            ${p.videoDesactualizado?`<button type="button" class="secondary-button" data-ig-video${ocupado?" disabled":""}>Actualizar vídeo</button>`:""}
            ${p.estado==="programado"?`<button type="button" class="secondary-button" data-ig-cancelar${ocupado?" disabled":""}>Quitar programación</button>`:`<span class="ig-prog"><input type="datetime-local" data-ig-fecha min="${local(minimo)}" value="${local(new Date(Date.now()+24*3600e3))}"${bloqueado?" disabled":""}><button type="button" class="secondary-button" data-ig-programar${bloqueado||p.videoDesactualizado?" disabled":""}>Programar</button></span>`}
            <button type="button" class="primary blue-button" data-ig-publicar${bloqueado||p.videoDesactualizado||!datos.cuenta?" disabled":""} title="${datos.cuenta?"":"Conecta la cuenta de Instagram"}">Publicar ahora</button></div>`:""}
        </div></div>`:p.estado==="error"?`<div class="ig-botones"><button type="button" class="ig-peligro izq" data-ig-borrar>Eliminar</button></div>`:""}`);
    if(!root)return;
    const msg=t=>{const m=root.querySelector("[data-ig-msg]");if(m){m.textContent=t;m.classList.toggle("mal",/no |error|falta|elige/i.test(t))}};
    root.querySelector("[data-ig-volver]").onclick=()=>{if(sucio&&!confirm("Hay cambios sin guardar. ¿Salir sin guardarlos?"))return;abierto=null;sucio=false;render()};
    root.querySelectorAll("textarea,input").forEach(i=>i.addEventListener("input",()=>{if(!i.matches("[data-ig-ia],[data-ig-fecha]"))sucio=true}));
    const leer=()=>{const v=k=>root.querySelector(`[data-g="${k}"]`)?.value??"";
      const ng={gancho:v("gancho"),subtitulo:v("subtitulo"),diapositivas:(g.diapositivas||[]).map((_,i)=>({titulo:v(`d${i}t`),texto:v(`d${i}x`)})),cierre:{titulo:v("ct"),texto:v("cx")}};
      const cambiaGuion=JSON.stringify(ng)!==JSON.stringify({gancho:g.gancho,subtitulo:g.subtitulo,diapositivas:g.diapositivas,cierre:g.cierre});
      return {texto:root.querySelector("[data-ig-texto]")?.value??p.texto,hashtags:(root.querySelector("[data-ig-tags]")?.value||"").split(/[\s,]+/).filter(Boolean),...(cambiaGuion?{guion:ng}:{})}};
    const accion=async(fn,texto)=>{msg(texto||"");try{const r=await fn();if(r?.id){const i=datos.posts.findIndex(x=>x.id===r.id);if(i>=0)datos.posts[i]=r}sucio=false;await cargar(false);render()}catch(e){msg(e.message)}};
    const guardar=()=>apiJson(`/api/instagram/${p.id}`,{method:"PUT",body:JSON.stringify(leer())});
    root.querySelector("[data-ig-guardar]")?.addEventListener("click",()=>accion(guardar,"Guardando…"));
    root.querySelector("[data-ig-video]")?.addEventListener("click",()=>accion(async()=>{if(sucio)await guardar();return apiJson(`/api/instagram/${p.id}/video`,{method:"POST"})},"Montando el vídeo…"));
    root.querySelector("[data-ig-pedir]")?.addEventListener("click",()=>{const t=root.querySelector("[data-ig-ia]").value.trim();if(!t)return msg("Escribe qué quieres cambiar.");accion(()=>apiJson(`/api/instagram/${p.id}/ia`,{method:"POST",body:JSON.stringify({instrucciones:t})}),"Enviado a la IA…")});
    root.querySelector("[data-ig-programar]")?.addEventListener("click",()=>{const f=root.querySelector("[data-ig-fecha]").value;if(!f)return msg("Elige día y hora.");accion(async()=>{if(sucio)await guardar();return apiJson(`/api/instagram/${p.id}/programar`,{method:"POST",body:JSON.stringify({fecha:new Date(f).toISOString()})})},"Programando…")});
    root.querySelector("[data-ig-cancelar]")?.addEventListener("click",()=>accion(()=>apiJson(`/api/instagram/${p.id}/cancelar`,{method:"POST"})));
    root.querySelector("[data-ig-publicar]")?.addEventListener("click",()=>{if(!confirm("¿Publicar ahora este vídeo en la cuenta de Instagram de ProPymes?"))return;accion(async()=>{if(sucio)await guardar();return apiJson(`/api/instagram/${p.id}/publicar`,{method:"POST"})},"Publicando…")});
    root.querySelector("[data-ig-borrar]")?.addEventListener("click",()=>{if(!confirm("¿Eliminar este vídeo? No se puede deshacer."))return;accion(async()=>{await apiJson(`/api/instagram/${p.id}`,{method:"DELETE"});abierto=null})});
    vigilar();
  }
})();
