// Cierre anual: etapa «Cierre contable» (la revisión automática) y etapa «Cierre anual» a pantalla ancha, con los
// documentos a la izquierda y la vista previa a la derecha. Usa las funciones y datos de app.js (annualClosingState,
// saveAnnualClosingState, apiJson, escapeHtml…).
(function(){
const ICON_LOCK=`<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>`;
const ICON_CHECK=`<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>`;
const ICON_UPLOAD=`<svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 16V4"/><path d="m7 9 5-5 5 5"/><path d="M4 16v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3"/></svg>`;
const ICON_DOC=`<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/></svg>`;
const MESES=["Enero","Febrero","Marzo","Abril","Mayo","Junio","Julio","Agosto","Septiembre","Octubre","Noviembre","Diciembre"];
const money=value=>new Intl.NumberFormat("es-ES",{minimumFractionDigits:2,maximumFractionDigits:2}).format(Math.abs(value)<.005?0:value);
const r2=n=>Math.round((Number(n)||0)*100)/100;
const year=()=>new Date().getFullYear();
const longDate=iso=>{const[y,m,d]=String(iso||"").split("-").map(Number);return d?`${d} de ${MESES[m-1]} de ${y}`:""};
const parseAmount=raw=>{const s=String(raw??"").trim();if(!s)return null;const n=Number(s.replace(/\s|€/g,"").replace(/\.(?=\d{3}(\D|$))/g,"").replace(",","."));return Number.isFinite(n)?n:null};

// ---------------------------------------------------------------- Cierre contable (revisión automática)
window.renderAnnualAccountingStage=function(clientId,state,stage,progress){
  const content=document.querySelector("#annualStageContent"),run=(state.autoReviews||[]).at(-1);
  const rows=stage.tasks.map((task,index)=>{
    const result=run?.results?.[index],pending=result?annualOpenIncidents(result):0,warnings=result?annualWarnings(result):0;
    const status=!result?'<span class="annual-acc-pending">Sin revisar</span>':pending?`<span class="annual-acc-issues">${pending} incidencia${pending===1?"":"s"}</span>`:warnings?`<span class="annual-acc-warn">${warnings} aviso${warnings===1?"":"s"}</span>`:`<span class="annual-acc-ok">${ICON_CHECK}</span>`;
    return `<li class="${result&&!pending?"done":""}"><span class="annual-acc-icon">${result&&!pending?ICON_CHECK:""}</span><strong>${escapeHtml(task)}</strong>${status}</li>`;
  }).join("");
  content.innerHTML=`<div class="annual-stage-summary"><div><small>PROGRESO DE LA ETAPA</small><h3>${stage.label}</h3></div>${annualProgressMarkup(progress)}</div>
    <div class="annual-acc-head"><div><strong>${run?`Última revisión: ${annualDateTime(run.date)}`:"Todavía no se ha hecho el cierre contable"}</strong><small>Cada paso se da por terminado cuando la revisión automática no tiene incidencias pendientes en él.</small></div><button type="button" class="primary blue-button" data-open-accounting>${run?"Abrir cierre contable":"Iniciar cierre contable"}</button></div>
    <ol class="annual-acc-list">${rows}</ol>`;
  content.querySelector("[data-open-accounting]").addEventListener("click",()=>{
    const modal=document.querySelector("#annualClosingModal");
    openAnnualAutoReview({id:clientId,name:modal.dataset.clientName||clientId},{run:!run});
  });
};

// ---------------------------------------------------------------- Cierre anual: documentos + vista previa
const workspace={clientId:null,selected:"annualAccounts",tab:"memoria",actaView:"generada",folderDocs:new Map(),pending:null,cuentas:null,tipo:null,client:null};
const DOC_NAMES={annualAccounts:"CUENTAS ANUALES",formulationMinutes:"ACTA FORMULACION",submissionReceipt:"ACUSE PRESENTACION",submissionEntry:"ASIENTO PRESENTACION",certifications:"CERTIFICACION",invoices:"FACTURA",proofs:"JUSTIFICANTE",pyg:"CUENTA PYG",balance:"BALANCE",efe:"EFE",ecpn:"ECPN"};
function clientName(){return document.querySelector("#annualClosingModal")?.dataset.clientName||workspace.clientId}
function attachmentUrl(doc,download=false){return `/api/cierres/adjunto?year=${year()}&client=${encodeURIComponent(workspace.clientId)}&doc=${doc}${download?"&download=1":""}`}
// Documento de cada apartado: el adjuntado desde la app (en el servidor) o el encontrado en la carpeta conectada
function documentFor(doc,state){
  const attached=state.adjuntos?.[doc];
  if(attached)return{kind:"server",name:attached.name,url:attachmentUrl(doc),download:attachmentUrl(doc,true),info:attached};
  const local=workspace.folderDocs.get(doc);
  if(local)return{kind:"local",name:local.name,url:local.url,download:local.url,path:local.path};
  return null;
}
function docComplete(definition,state){
  const doc=documentFor(definition.id,state);
  if(definition.id==="annualAccounts")return state.ccaaReviewed;
  if(definition.id==="formulationMinutes")return Boolean(doc&&state.formulationDate&&state.actaSigned);
  if(definition.id==="certifications")return Boolean(doc&&state.certificationSigned);
  return Boolean(doc);
}
function docStatus(definition,state){
  const doc=documentFor(definition.id,state);
  if(definition.id==="annualAccounts")return state.ccaaReviewed?"Revisadas":"Pendientes de revisar";
  if(definition.id==="formulationMinutes"){
    if(docComplete(definition,state))return"Firmada";
    if(!state.formulationDate)return"Falta la fecha de formulación";
    return doc?"Pendiente de marcar como firmada":"Falta adjuntar el acta firmada";
  }
  if(!doc)return"Sin documento";
  if(definition.id==="certifications"&&!state.certificationSigned)return"Pendiente de firma";
  return doc.kind==="server"?"Adjuntado":"En la carpeta";
}
// Recalcula el progreso de la etapa y lo guarda solo si ha cambiado (guardar sin cambios hacía que la pantalla se
// recargara sola)
function syncProgress(clientId){
  const state=annualClosingState(clientId),values=annualClosingFiles.map(definition=>docComplete(definition,state));
  if(state.annualFilesVersion!==2||values.some((value,index)=>value!==state.annual[index])){
    state.annual=values;state.annualFilesVersion=2;saveAnnualClosingState(clientId,state);
  }
  updateAnnualClosingTableRow(clientId,state);
  return state;
}
function updateStageHeader(state){
  const tabs=document.querySelector("#annualStageTabs");if(!tabs)return;
  const stage=annualClosingStages.find(item=>item.id==="annual"),progress=annualStageProgress(state,stage);
  const tab=tabs.querySelector('[data-annual-stage="annual"] .annual-progress');if(tab)tab.outerHTML=annualProgressMarkup(progress);
  const summary=document.querySelector("#annualWorkspaceProgress");if(summary)summary.innerHTML=annualProgressMarkup(progress);
}
window.renderAnnualClosingWorkspace=async function(clientId,{force=false}={}){
  const content=document.querySelector("#annualStageContent");if(!content)return;
  if(workspace.clientId!==clientId){Object.assign(workspace,{clientId,selected:"annualAccounts",tab:"memoria",actaView:"generada",folderDocs:new Map(),pending:null,cuentas:null,tipo:null,client:null})}
  content.innerHTML=`<div class="annual-ws">
    <aside class="annual-ws-side">
      <div class="annual-ws-side-head"><div><small>PROGRESO DE LA ETAPA</small><h3>Cierre anual</h3></div><div id="annualWorkspaceProgress"></div></div>
      <div class="annual-ws-docs" id="annualWsDocs" role="list"></div>
      <div class="declaration-folder-source annual-folder-source" id="annualClosingFolderSource"></div>
    </aside>
    <section class="annual-ws-main" id="annualWsMain"><div class="annual-ws-loading">Cargando…</div></section>
  </div>`;
  renderDocList(annualClosingState(clientId));
  updateStageHeader(annualClosingState(clientId));
  // Documentos de la carpeta conectada en este ordenador (si la hay) y datos del cliente
  setupAnnualClosingFolderSource(clientId).catch(()=>{});
  const folder=document.querySelector("#annualClosingFolderSource button");
  if(folder&&!folder.dataset.wsBound){folder.dataset.wsBound="1";folder.addEventListener("click",()=>setTimeout(()=>renderAnnualClosingWorkspace(clientId,{force:true}),1500))}
  try{
    const found=await annualClosingDocumentsForClient(clientName(),year(),force);
    workspace.folderDocs=new Map([...found].map(([id,doc])=>[id,{name:doc.name,url:doc.url,path:doc.path}]));
  }catch{}
  try{workspace.client=(await getAllClientMetadata()).find(client=>(client.id||client.name)===clientId)||{name:clientName()}}catch{workspace.client={name:clientName()}}
  if(!isCurrent(clientId))return;
  const state=syncProgress(clientId);
  renderDocList(state);updateStageHeader(state);renderMain();
  applyAnnualRecordLock(clientId);
};
function isCurrent(clientId){
  const modal=document.querySelector("#annualClosingModal.open");
  return modal&&modal.dataset.clientId===clientId&&document.querySelector("[data-annual-stage].active")?.dataset.annualStage==="annual";
}
function renderDocList(state){
  const nav=document.querySelector("#annualWsDocs");if(!nav)return;
  nav.innerHTML=annualClosingFiles.map(definition=>{
    const complete=docComplete(definition,state);
    return `<button type="button" class="annual-ws-doc${definition.id===workspace.selected?" active":""}${complete?" complete":""}" data-ws-doc="${definition.id}"><span class="annual-ws-doc-check">${complete?ICON_CHECK:""}</span><span><strong>${escapeHtml(definition.label)}</strong><small>${escapeHtml(docStatus(definition,state))}</small></span></button>`;
  }).join("");
  nav.querySelectorAll("[data-ws-doc]").forEach(button=>button.addEventListener("click",()=>{workspace.selected=button.dataset.wsDoc;workspace.pending=null;renderDocList(annualClosingState(workspace.clientId));renderMain()}));
}
function refreshAfterChange(){
  const state=syncProgress(workspace.clientId);
  renderDocList(state);updateStageHeader(state);
}

// ---- Vista previa de un PDF (adjuntado o de la carpeta) o zona para arrastrar y adjuntar
function viewerMarkup(doc,docId,{title}={}){
  if(doc)return `<div class="annual-ws-file"><div class="annual-ws-file-bar"><span>${ICON_DOC}<strong title="${escapeHtml(doc.path||doc.name)}">${escapeHtml(doc.name)}</strong><small>${doc.kind==="server"?`Adjuntado${doc.info?.by?` por ${escapeHtml(doc.info.by)}`:""}${doc.info?.at?` · ${annualShortDate(doc.info.at)}`:""}`:"Carpeta de cierres de este ordenador"}</small></span><span class="annual-ws-file-actions">${doc.kind==="server"?`<button type="button" data-ws-rename="${docId}">Cambiar nombre</button><button type="button" data-ws-remove="${docId}" class="danger">Quitar</button>`:""}<a href="${escapeHtml(doc.download)}" ${doc.kind==="local"?`download="${escapeHtml(doc.name)}"`:""} target="_blank" rel="noopener">Abrir</a></span></div><iframe class="annual-ws-frame" src="${escapeHtml(doc.url)}" title="${escapeHtml(doc.name)}"></iframe></div>`;
  return dropzoneMarkup(docId,title);
}
function suggestedName(docId,file){
  const ext=(file?.name.match(/\.[a-z0-9]{2,5}$/i)?.[0]||".pdf").toLowerCase();
  return `${year()} ${DOC_NAMES[docId]||"DOCUMENTO"} ${String(clientName()).toUpperCase().replace(/[\\/:*?"<>|.,]+/g," ").replace(/\s+/g," ").trim()}${ext}`;
}
function dropzoneMarkup(docId,title){
  const pending=workspace.pending?.doc===docId?workspace.pending:null;
  if(pending)return `<div class="annual-ws-drop ready"><span class="annual-ws-drop-icon">${ICON_DOC}</span><strong>${escapeHtml(pending.file.name)}</strong><small>${pending.file.size<1048576?`${Math.max(1,Math.round(pending.file.size/1024))} KB`:`${new Intl.NumberFormat("es-ES",{maximumFractionDigits:1}).format(pending.file.size/1048576)} MB`}</small><label class="annual-ws-name">Nombre con el que se guarda<input type="text" data-ws-name maxlength="160" value="${escapeHtml(pending.name)}"></label><div class="annual-ws-drop-actions"><button type="button" class="secondary-button" data-ws-cancel>Cancelar</button><button type="button" class="primary blue-button" data-ws-upload="${docId}">Adjuntar</button></div></div>`;
  return `<label class="annual-ws-drop" data-ws-drop="${docId}"><input type="file" accept=".pdf,application/pdf,image/*,.doc,.docx" data-ws-file="${docId}" hidden><span class="annual-ws-drop-icon">${ICON_UPLOAD}</span><strong>${escapeHtml(title||"No hay documento")}</strong><small>Arrastra aquí el documento o pulsa para buscarlo. Podrás cambiarle el nombre antes de adjuntarlo.</small></label>`;
}
function bindViewer(container,rerender){
  container.querySelectorAll("[data-ws-drop]").forEach(zone=>{
    const pick=file=>{if(!file)return;workspace.pending={doc:zone.dataset.wsDrop,file,name:suggestedName(zone.dataset.wsDrop,file)};rerender()};
    zone.addEventListener("dragover",event=>{event.preventDefault();zone.classList.add("over")});
    zone.addEventListener("dragleave",()=>zone.classList.remove("over"));
    zone.addEventListener("drop",event=>{event.preventDefault();zone.classList.remove("over");pick(event.dataTransfer.files?.[0])});
    zone.querySelector("[data-ws-file]").addEventListener("change",event=>pick(event.target.files?.[0]));
  });
  container.querySelector("[data-ws-name]")?.addEventListener("input",event=>{if(workspace.pending)workspace.pending.name=event.target.value});
  container.querySelector("[data-ws-cancel]")?.addEventListener("click",()=>{workspace.pending=null;rerender()});
  container.querySelector("[data-ws-upload]")?.addEventListener("click",async event=>{
    const button=event.currentTarget,pending=workspace.pending;if(!pending)return;
    let name=pending.name.trim();if(!name)return container.querySelector("[data-ws-name]")?.focus();
    const ext=pending.file.name.match(/\.[a-z0-9]{2,5}$/i)?.[0]||"";if(ext&&!name.toLowerCase().endsWith(ext.toLowerCase()))name+=ext.toLowerCase();
    button.disabled=true;button.textContent="Adjuntando…";
    try{
      const response=await fetch(`/api/cierres/adjunto?year=${year()}&client=${encodeURIComponent(workspace.clientId)}&doc=${pending.doc}&name=${encodeURIComponent(name)}`,{method:"POST",credentials:"same-origin",headers:{"Content-Type":pending.file.type||"application/pdf"},body:pending.file});
      if(!response.ok)throw new Error((await response.json().catch(()=>({}))).error||"No se pudo adjuntar el documento.");
      workspace.pending=null;await loadAnnualClosings(year(),true);refreshAfterChange();rerender();
    }catch(error){button.disabled=false;button.textContent="Adjuntar";appConfirm({title:"No se pudo adjuntar",message:error.message,alertOnly:true})}
  });
  container.querySelector("[data-ws-rename]")?.addEventListener("click",async event=>{
    const doc=event.currentTarget.dataset.wsRename,current=annualClosingState(workspace.clientId).adjuntos?.[doc];if(!current)return;
    const name=await appPrompt({title:"Cambiar nombre",message:"Nombre del documento:",value:current.name});
    if(!name||name.trim()===current.name)return;
    try{await apiJson(attachmentUrl(doc),{method:"PUT",body:JSON.stringify({name:name.trim()})});await loadAnnualClosings(year(),true);rerender()}catch(error){appConfirm({title:"No se pudo cambiar el nombre",message:error.message,alertOnly:true})}
  });
  container.querySelector("[data-ws-remove]")?.addEventListener("click",async event=>{
    const doc=event.currentTarget.dataset.wsRemove;
    const ok=await appConfirm({eyebrow:"DOCUMENTO ADJUNTO",title:"¿Quitar el documento?",message:"Se borrará del servidor el documento adjuntado.",ok:"Quitar",danger:true});if(!ok)return;
    try{await apiJson(attachmentUrl(doc),{method:"DELETE"});await loadAnnualClosings(year(),true);refreshAfterChange();rerender()}catch(error){appConfirm({title:"No se pudo quitar",message:error.message,alertOnly:true})}
  });
}
// Pide un texto con el diálogo de la app (o el del navegador si no hay)
async function appPrompt({title,message,value}){
  return window.prompt(`${title}\n\n${message}`,value||"");
}

function renderMain(){
  const main=document.querySelector("#annualWsMain");if(!main)return;
  main.classList.toggle("acta-mode",workspace.selected==="formulationMinutes");
  const state=annualClosingState(workspace.clientId),definition=annualClosingFiles.find(item=>item.id===workspace.selected)||annualClosingFiles[0];
  if(definition.id==="annualAccounts")return renderAccounts(main,state);
  if(definition.id==="formulationMinutes")return renderActa(main,state);
  const doc=documentFor(definition.id,state);
  const extra=definition.id==="certifications"?`<label class="annual-ws-check${doc?"":" disabled"}"><input type="checkbox" data-ws-cert ${state.certificationSigned?"checked":""} ${doc?"":"disabled"}><span>Firmado</span></label>`:"";
  main.innerHTML=`<header class="annual-ws-head"><div><small>CIERRE ANUAL · ${year()}</small><h3>${escapeHtml(definition.label)}</h3></div><div class="annual-ws-head-actions">${extra}</div></header><div class="annual-ws-body">${viewerMarkup(doc,definition.id,{title:`No hay ${definition.label.toLowerCase()}`})}</div>`;
  bindViewer(main,renderMain);
  main.querySelector("[data-ws-cert]")?.addEventListener("change",event=>{const updated=annualClosingState(workspace.clientId);updated.certificationSigned=event.target.checked;saveAnnualClosingState(workspace.clientId,updated);refreshAfterChange();renderMain()});
  applyAnnualRecordLock(workspace.clientId);
}

// ---------------------------------------------------------------- Cuentas anuales: Memoria, PyG, Balance, EFE, ECPN
const ACCOUNT_TABS=[["memoria","Memoria"],["pyg","Cuenta de PyG"],["balance","Balance"],["efe","EFE"],["ecpn","ECPN"]];
async function loadAccountsData(){
  if(!workspace.cuentas)workspace.cuentas=apiJson(`/api/cierres/cuentas?client=${encodeURIComponent(workspace.clientId)}`).catch(error=>({error:error.message}));
  if(!workspace.tipo)workspace.tipo=fetchCcaaType(workspace.clientId).catch(()=>null);
  return Promise.all([workspace.cuentas,workspace.tipo]);
}
function ccaaChosen(tipo){return tipo?.connected&&tipo?.tipo?tipo.tipo:(tipo?.tipoManual||workspace.client?.annualAccountsType||"")}
async function renderAccounts(main,state){
  main.innerHTML=`<header class="annual-ws-head"><div><small>CIERRE ANUAL · ${year()}</small><h3>Cuentas Anuales</h3><span class="annual-ws-type" data-ws-type>Calculando el tipo…</span></div><div class="annual-ws-head-actions"><button type="button" class="secondary-button" data-ws-memoria-download>Descargar memoria (Word)</button><label class="annual-ws-check"><input type="checkbox" data-ws-reviewed ${state.ccaaReviewed?"checked":""}><span>Cuentas anuales revisadas</span></label></div></header>
    <div class="annual-ws-tabs" role="tablist">${ACCOUNT_TABS.map(([id,label])=>`<button type="button" role="tab" data-ws-tab="${id}" aria-selected="${id===workspace.tab}" class="${id===workspace.tab?"active":""}">${label}<i data-ws-lock="${id}" hidden>${ICON_LOCK}</i></button>`).join("")}</div>
    <div class="annual-ws-body" id="annualWsTab"><div class="annual-ws-loading">Cargando…</div></div>`;
  main.querySelector("[data-ws-reviewed]").addEventListener("change",event=>{const updated=annualClosingState(workspace.clientId);updated.ccaaReviewed=event.target.checked;saveAnnualClosingState(workspace.clientId,updated);refreshAfterChange()});
  main.querySelector("[data-ws-memoria-download]").addEventListener("click",event=>downloadAnnualMemoria(workspace.clientId,year(),event.currentTarget));
  main.querySelectorAll("[data-ws-tab]").forEach(button=>button.addEventListener("click",()=>{workspace.tab=button.dataset.wsTab;main.querySelectorAll("[data-ws-tab]").forEach(item=>{item.classList.toggle("active",item===button);item.setAttribute("aria-selected",String(item===button))});renderAccountsTab()}));
  const[,tipo]=await loadAccountsData();
  if(!main.isConnected)return;
  const chosen=ccaaChosen(tipo),normal=["normal","normal-pyg"].includes(chosen);
  main.querySelector("[data-ws-type]").textContent=chosen?CCAA_TYPE_LABELS[chosen]||chosen:"Tipo de cuentas sin indicar";
  ["efe","ecpn"].forEach(id=>{main.querySelector(`[data-ws-lock="${id}"]`).hidden=normal;main.querySelector(`[data-ws-tab="${id}"]`).classList.toggle("locked",!normal)});
  renderAccountsTab();
  applyAnnualRecordLock(workspace.clientId);
}
async function renderAccountsTab(){
  const box=document.querySelector("#annualWsTab");if(!box)return;
  const tab=workspace.tab,[cuentas,tipo]=await loadAccountsData();
  if(!box.isConnected||workspace.tab!==tab)return;
  const chosen=ccaaChosen(tipo),normal=["normal","normal-pyg"].includes(chosen);
  if(tab==="efe"||tab==="ecpn"){
    const name=tab==="efe"?"el Estado de Flujos de Efectivo":"el Estado de Cambios en el Patrimonio Neto";
    if(!normal){box.innerHTML=`<div class="annual-ws-locked"><span>${ICON_LOCK}</span><strong>No está obligado</strong><p>Con cuentas ${chosen?`«${escapeHtml(CCAA_TYPE_LABELS[chosen]||chosen)}»`:"que no son del modelo normal"} la empresa no tiene que presentar ${name}. Solo se exige en las cuentas anuales normales.</p></div>`;return}
    const doc=documentFor(tab,annualClosingState(workspace.clientId));
    box.innerHTML=viewerMarkup(doc,tab,{title:`Adjunta ${name}`});bindViewer(box,renderAccountsTab);return;
  }
  if(tab==="memoria")return renderMemoria(box);
  // PyG y Balance: con la contabilidad conectada se montan solos; si no, se adjunta el documento
  if(!cuentas||cuentas.error||!cuentas.connected||cuentas.needsUpload){
    const doc=documentFor(tab,annualClosingState(workspace.clientId));
    const reason=cuentas?.error?escapeHtml(cuentas.error):cuentas?.needsUpload?"Hay que volver a subir la base de AMCOMTA para leer los saldos.":"La empresa no tiene la contabilidad conectada.";
    box.innerHTML=`${doc?"":`<p class="annual-ws-note">${reason} Puedes adjuntar el documento.</p>`}${viewerMarkup(doc,tab,{title:tab==="pyg"?"Adjunta la Cuenta de Pérdidas y Ganancias":"Adjunta el Balance"})}`;
    bindViewer(box,renderAccountsTab);return;
  }
  box.innerHTML=tab==="pyg"?pygMarkup(cuentas):balanceMarkup(cuentas);
}
function statementHead(title,cuentas,columns){
  const client=workspace.client||{};
  return `<div class="annual-statement-head"><strong>${escapeHtml(String(client.name||clientName()).toUpperCase())}</strong><span>${escapeHtml(client.cif||"")}</span><h4>${title}</h4><small>Modelo PYMES · importes en euros · datos de la base de AMCOMTA${cuentas.actualizado?` actualizada el ${annualShortDate(cuentas.actualizado)}`:""}</small></div><table class="annual-statement"><thead><tr><th></th>${columns.map(column=>`<th class="num">${column}</th>`).join("")}</tr></thead>`;
}
function amountCell(value,missing){return `<td class="num${value<0?" neg":""}">${missing?"—":money(value)}</td>`}
function balanceMarkup(cuentas){
  const now=cuentas.balance,prev=cuentas.balanceAnterior,ej=cuentas.ejercicio||year();
  const side=(lines,prevLines)=>lines.filter((line,index)=>line.level<2||line.value||prevLines?.[index]?.value).map((line,index)=>{const before=prevLines?.find(item=>item.code===line.code);return `<tr class="lvl${line.level}"><td>${escapeHtml(line.label)}</td>${amountCell(line.value)}${amountCell(before?.value||0,!prev)}</tr>`}).join("");
  const diff=r2(now.totalActivo-now.totalPasivo);
  return `${statementHead(`BALANCE AL 31 DE DICIEMBRE DE ${ej}`,cuentas,[ej,ej-1])}<tbody><tr class="section"><td colspan="3">ACTIVO</td></tr>${side(now.activo,prev?.activo)}<tr class="total"><td>TOTAL ACTIVO (A + B)</td>${amountCell(now.totalActivo)}${amountCell(prev?.totalActivo||0,!prev)}</tr>
    <tr class="section"><td colspan="3">PATRIMONIO NETO Y PASIVO</td></tr>${side(now.pasivo,prev?.pasivo)}<tr class="total"><td>TOTAL PATRIMONIO NETO Y PASIVO (A + B + C)</td>${amountCell(now.totalPasivo)}${amountCell(prev?.totalPasivo||0,!prev)}</tr></tbody></table>
    ${Math.abs(diff)>.01?`<p class="annual-ws-warn">El activo y el pasivo no cuadran: hay ${money(diff)} € de diferencia. Revisa la contabilidad o vuelve a subir la base.</p>`:""}${unclassified(now.sinClasificar)}${prev?"":`<p class="annual-ws-note">No hay asiento de apertura en la base: el ejercicio ${ej-1} sale sin datos.</p>`}`;
}
function pygMarkup(cuentas){
  const ej=cuentas.ejercicio||year();
  return `${statementHead(`CUENTA DE PÉRDIDAS Y GANANCIAS DEL EJERCICIO ${ej}`,cuentas,[ej,ej-1])}<tbody>${cuentas.pyg.lineas.filter(line=>line.total||line.value).map(line=>`<tr class="${line.total?"total":"lvl1"}"><td>${escapeHtml(line.label)}</td>${amountCell(line.value)}${amountCell(0,true)}</tr>`).join("")}</tbody></table>${unclassified(cuentas.pyg.sinClasificar,true)}<p class="annual-ws-note">La base de AMCOMTA solo tiene el ejercicio ${ej}: la columna de ${ej-1} sale sin datos.</p>`;
}
function unclassified(map,pyg){
  const entries=Object.entries(map||{});if(!entries.length)return"";
  return `<p class="annual-ws-note">${pyg?"Cuentas llevadas a «Otros gastos / ingresos de explotación» porque no encajan en otra partida":"Cuentas sin partida en el balance"}: ${entries.map(([cuenta,saldo])=>`${cuenta} (${money(saldo)} €)`).join(", ")}.</p>`;
}
// Memoria: se genera con los datos actuales del cliente y se ve aquí mismo, sin descargarla
let docxLoader=null;
function loadScript(src){return new Promise((resolve,reject)=>{const script=document.createElement("script");script.src=src;script.onload=resolve;script.onerror=()=>reject(new Error(`No se pudo cargar ${src}`));document.head.append(script)})}
function loadDocxPreview(){
  if(window.docx?.renderAsync)return Promise.resolve();
  docxLoader||=(window.JSZip?Promise.resolve():loadScript("/vendor/jszip.min.js?v=3.10.1")).then(()=>loadScript("/vendor/docx-preview.min.js?v=0.3.5"));
  return docxLoader;
}
async function renderMemoria(box){
  box.innerHTML='<div class="annual-ws-loading">Generando la memoria con los datos del cliente…</div>';
  try{
    const [response]=await Promise.all([fetch(`/api/cierres/memoria?client=${encodeURIComponent(workspace.clientId)}&year=${year()}`,{credentials:"same-origin",cache:"no-store"}),loadDocxPreview()]);
    if(!response.ok)throw new Error((await response.json().catch(()=>({}))).error||"No se pudo generar la memoria.");
    const blob=await response.blob();
    if(!box.isConnected||workspace.tab!=="memoria")return;
    box.innerHTML='<div class="annual-ws-docx" id="annualWsDocx"></div>';
    await window.docx.renderAsync(blob,box.querySelector("#annualWsDocx"),null,{className:"docx",inWrapper:true,ignoreLastRenderedPageBreak:true,breakPages:true,useBase64URL:true});
  }catch(error){box.innerHTML=`<p class="annual-ws-warn">${escapeHtml(error.message||"No se pudo mostrar la memoria.")}</p>`}
}

// ---------------------------------------------------------------- Acta (formato del despacho)
const CARGOS={"Administrador único":["Administrador Único","Administradores Únicos"],"Administradores solidarios":["Administrador Solidario","Administradores Solidarios"],"Administradores mancomunados":["Administrador Mancomunado","Administradores Mancomunados"],"Consejo de administración":["Consejero","Miembros del Consejo de Administración"]};
function provinceText(code){return window.SPAIN_LOCATIONS?.[code]?.name||code||""}
function defaultAdmins(client){
  const partners=client?.partners||[],admin=partners.find(partner=>partner.id===client?.administratorPartnerId);
  if(admin)return[{trato:"Don",name:admin.name||"",nif:admin.dni||""}];
  if(client?.representative)return[{trato:"Don",name:client.representative,nif:client.representativeNif||""}];
  return String(client?.administrators||"").split(/\n+/).map(line=>line.trim()).filter(Boolean).map(name=>({trato:"Don",name,nif:""}));
}
// Propuesta de aplicación del resultado: primero se compensan las pérdidas de ejercicios anteriores, luego el 10 % a
// reserva legal (hasta el 20 % del capital) y el resto a reservas voluntarias. Con pérdidas, a resultados negativos.
function proposeDistribution(resultado,patrimonio){
  if(!(resultado>0))return[];
  const lines=[];let rest=resultado;
  const negativos=Math.max(0,r2(patrimonio?.negativos||0));
  if(negativos>0){const comp=Math.min(rest,negativos);lines.push({concepto:"A compensación de resultados negativos de ejercicios anteriores",importe:r2(comp)});rest=r2(rest-comp)}
  const capital=Math.max(0,patrimonio?.capital||0),falta=Math.max(0,r2(capital*.2-(patrimonio?.reservaLegal||0)));
  const legal=Math.min(r2(rest*.1),falta);if(legal>0){lines.push({concepto:"A reserva legal",importe:legal});rest=r2(rest-legal)}
  if(rest>0)lines.push({concepto:"A reservas voluntarias",importe:rest});
  return lines;
}
function actaData(state,cuentas,tipo){
  const client=workspace.client||{},saved=state.acta||{},address=client.commercialRegistry?.registeredAddress||{};
  const resultadoAuto=cuentas?.connected&&cuentas.pyg?cuentas.pyg.resultado:null;
  const resultado=saved.resultado!=null&&saved.resultado!==""?Number(saved.resultado):resultadoAuto;
  const chosen=ccaaChosen(tipo);
  return{
    ejercicio:Number(saved.ejercicio)||year(),
    admins:Array.isArray(saved.admins)&&saved.admins.length?saved.admins:defaultAdmins(client),
    cargo:saved.cargo||client.administrationType||"Administrador único",
    denominacion:String(saved.denominacion||client.name||clientName()).toUpperCase(),
    cif:saved.cif||client.cif||"",
    domicilio:saved.domicilio||[address.address,address.postalCode,address.municipality,provinceText(address.province)].filter(Boolean).join(", ").toUpperCase(),
    juntaFecha:saved.juntaFecha||"",
    lugarExpedicion:saved.lugarExpedicion||String(address.municipality||"").toUpperCase(),
    fechaExpedicion:saved.fechaExpedicion||"",
    huella:saved.huella||"",
    resultado,resultadoAuto,
    distribucion:Array.isArray(saved.distribucion)?saved.distribucion:proposeDistribution(resultado,cuentas?.patrimonio),
    distribucionAuto:!Array.isArray(saved.distribucion),
    segundo:saved.segundo||"",
    modelo:saved.modelo||(["abreviadas"].includes(chosen)?"abreviado":["normal","normal-pyg"].includes(chosen)?"normal":"pymes")
  };
}
function segundoText(data){
  if(data.segundo)return data.segundo;
  if(data.resultado==null)return"Se aprueba por unanimidad la aplicación del resultado del ejercicio en los términos indicados.";
  if(data.resultado<0)return"Se aprueba por unanimidad traspasar las pérdidas del ejercicio a Resultados Negativos de Ejercicios Anteriores, a la espera de ser compensadas con beneficios futuros.";
  if(data.resultado===0)return"Se aprueba por unanimidad que, al no haberse obtenido resultado en el ejercicio, no procede su aplicación.";
  return"Se aprueba por unanimidad la aplicación del resultado del ejercicio conforme a la distribución anterior.";
}
function modeloText(data){
  const ej=data.ejercicio;
  if(data.modelo==="abreviado")return `4º) Que las Cuentas Anuales que se adjuntan a la presente certificación, se han formulado siguiendo el modelo abreviado, ya que a la fecha del cierre del ejercicio económico de ${ej} se cumplen los requisitos establecidos en la legislación vigente.`;
  if(data.modelo==="normal")return `4º) Que las Cuentas Anuales que se adjuntan a la presente certificación, se han formulado siguiendo el modelo normal establecido en la legislación vigente para el ejercicio económico de ${ej}.`;
  return `4º) Que las Cuentas Anuales que se adjuntan a la presente certificación, se han formulado siguiendo el modelo adaptado para las Pequeñas y Medianas Empresas, ya que a la fecha del cierre del ejercicio económico de ${ej} se cumplen los requisitos establecidos en la legislación vigente.`;
}
const blank=(value,size=18)=>value?escapeHtml(value):`<span class="acta-blank">${"&nbsp;".repeat(size)}</span>`;
function actaHtml(data){
  const admins=data.admins.filter(admin=>admin.name),plural=admins.length>1,[singular,pluralCargo]=CARGOS[data.cargo]||["Administrador","Administradores"];
  const who=admins.length?admins.map((admin,index)=>`${index&&index===admins.length-1?" y ":index?", ":""}${escapeHtml(admin.trato||"Don")} ${escapeHtml(String(admin.name).toUpperCase())}, con N.I.F. ${blank(admin.nif,10)}`).join(""):`Don ${blank("",30)}, con N.I.F. ${blank("",10)}`;
  const ej=data.ejercicio,resultado=data.resultado,base=resultado>0?resultado:0,distribuido=r2(data.distribucion.reduce((sum,line)=>sum+(Number(line.importe)||0),0));
  const row=(label,value,cls="")=>`<tr class="${cls}"><td>${label}</td><td class="num">${value}</td></tr>`;
  const firmas=admins.length?admins:[{name:"",nif:""}];
  return `<div class="acta-page">
    <p class="acta-p">${who}, en calidad de ${plural?pluralCargo:singular} de la Entidad ${escapeHtml(data.denominacion)}, con domicilio social en ${blank(data.domicilio,40)}, y con C.I.F. núm.&nbsp;&nbsp;&nbsp;&nbsp;${blank(data.cif,10)},</p>
    <p class="acta-center"><b>${plural?"CERTIFICAN":"CERTIFICA"}:</b></p>
    <p class="acta-p">1º) Que en el libro de Actas de la Sociedad, figura la correspondiente a la Junta General Ordinaria que, con la asistencia de todos los socios, y con carácter de Universal se celebró el día ${blank(longDate(data.juntaFecha),20)}, en el domicilio social de la Entidad, sito en ${blank(data.domicilio,40)}, con el siguiente orden del Día:</p>
    <p class="acta-list">1.- Lectura y aprobación, en su caso, de las Cuentas Anuales del ejercicio ${ej}.<br>2.- Aplicación del Resultado del ejercicio ${ej}.<br>3.- Ruegos y Preguntas.</p>
    <p class="acta-p">2º) Que en el Acta figura el nombre y la firma de todos los asistentes.</p>
    <p class="acta-p">3º) Que en dicha Junta, se tomaron los siguientes acuerdos, cuyo contenido transcribo literalmente:</p>
    <p class="acta-p"><b>PRIMERO.-</b> Se aprueban por unanimidad las Cuentas Anuales del ejercicio ${ej} compuestas por el Balance, la Cuenta de Pérdidas y Ganancias, y la Memoria, las cuales arrojan el siguiente resultado:</p>
    <table class="acta-table">${row("<b>BASE DE REPARTO</b>",`<b>${ej}</b>`,"head")}<tr class="gap"><td></td><td></td></tr>${row("Pérdidas y ganancias",resultado==null?blank("",12):money(resultado))}<tr class="gap"><td></td><td></td></tr>${row("<b>Total</b>",`<b>${money(base)}</b>`,"head")}<tr class="gap"><td></td><td></td></tr>${row("<b>DISTRIBUCIÓN</b>",`<b>${ej}</b>`,"head")}${data.distribucion.length?data.distribucion.map(line=>`<tr class="gap"><td></td><td></td></tr>${row(escapeHtml(line.concepto),money(Number(line.importe)||0))}`).join(""):'<tr class="gap"><td></td><td></td></tr><tr class="gap"><td></td><td></td></tr>'}<tr class="gap"><td></td><td></td></tr>${row("<b>Total distribuido</b>",`<b>${money(distribuido)}</b>`,"head")}</table>
    <p class="acta-p"><b>SEGUNDO.-</b> ${escapeHtml(segundoText(data))}</p>
    <p class="acta-p">${escapeHtml(modeloText(data))}</p>
    <p class="acta-p">5º) Que las Cuentas Anuales han sido firmadas por todos los miembros del órgano de Administración.</p>
    <p class="acta-p">6º) Que la Huella Digital generada para el Depósito de las Cuentas Anuales en el Registro Mercantil es la siguiente: ${blank(data.huella,44)}</p>
    <p class="acta-p">7º) Que el Acta de la Junta fue aprobada por unanimidad en la misma sesión.</p>
    <p class="acta-p">Y para que conste, se expide la presente en&nbsp; ${blank(data.lugarExpedicion,14)}, a ${blank(longDate(data.fechaExpedicion),20)}</p>
    <div class="acta-firmas">${firmas.map(admin=>`<span>${admin.name?`${escapeHtml(String(admin.name).toUpperCase())}. ${escapeHtml(admin.nif||"")}`:blank("",30)}</span>`).join("")}</div>
  </div>`;
}
const ACTA_CSS=`.acta-page{font-family:Arial,Helvetica,sans-serif;font-size:10pt;line-height:1.22;color:#000;background:#fff;width:210mm;min-height:297mm;box-sizing:border-box;padding:22mm 20mm 20mm 23mm;margin:0 auto}.acta-p{text-align:justify;margin:0 0 11pt}.acta-center{text-align:center;margin:12pt 0}.acta-list{margin:0 0 11pt}.acta-blank{display:inline-block;min-width:3em;border-bottom:1px dotted #8a94b0;background:#fff7d6}.acta-table{width:100%;border-collapse:separate;border-spacing:0;margin:14pt 0 16pt;font-size:8pt}.acta-table td{border:1px solid #000;padding:1pt 3pt;height:9pt}.acta-table td:first-child{width:74%}.acta-table td:last-child{width:26%;border-left:3px solid #fff;box-shadow:inset 1px 0 0 #000}.acta-table td.num{text-align:right}.acta-table tr.gap td{border:0;height:6pt;padding:0;box-shadow:none}.acta-firmas{display:grid;grid-template-columns:1fr 1fr;gap:58pt 24pt;margin-top:64pt}@media print{@page{size:A4;margin:0}.acta-blank{background:none;border:0}}`;
function printActa(data){
  const frame=document.createElement("iframe");frame.style.cssText="position:fixed;right:0;bottom:0;width:0;height:0;border:0";document.body.append(frame);
  frame.contentDocument.open();frame.contentDocument.write(`<!doctype html><html lang="es"><head><meta charset="utf-8"><title>CERTIFICACION ${data.ejercicio} ${escapeHtml(data.denominacion)}</title><style>${ACTA_CSS}body{margin:0}.acta-page{min-height:auto}</style></head><body>${actaHtml(data)}</body></html>`);frame.contentDocument.close();
  setTimeout(()=>{frame.contentWindow.focus();frame.contentWindow.print();setTimeout(()=>frame.remove(),2000)},250);
}
async function renderActa(main,state){
  main.innerHTML='<div class="annual-ws-loading">Preparando el acta con los datos del cliente…</div>';
  const[cuentas,tipo]=await loadAccountsData();
  if(!main.isConnected||workspace.selected!=="formulationMinutes")return;
  state=annualClosingState(workspace.clientId);
  const data=actaData(state,cuentas,tipo),doc=documentFor("formulationMinutes",state);
  const adminRows=data.admins.map((admin,index)=>`<div class="acta-admin" data-acta-admin="${index}"><select data-acta-admin-field="trato"><option ${admin.trato!=="Doña"?"selected":""}>Don</option><option ${admin.trato==="Doña"?"selected":""}>Doña</option></select><input type="text" data-acta-admin-field="name" value="${escapeHtml(admin.name||"")}" placeholder="Nombre y apellidos"><input type="text" data-acta-admin-field="nif" value="${escapeHtml(admin.nif||"")}" placeholder="NIF" maxlength="12"><button type="button" data-acta-admin-remove="${index}" aria-label="Quitar administrador" title="Quitar">×</button></div>`).join("");
  const distRows=data.distribucion.map((line,index)=>`<div class="acta-dist" data-acta-dist="${index}"><input type="text" data-acta-dist-field="concepto" value="${escapeHtml(line.concepto)}"><input type="text" inputmode="decimal" data-acta-dist-field="importe" value="${escapeHtml(money(Number(line.importe)||0))}"><button type="button" data-acta-dist-remove="${index}" aria-label="Quitar línea" title="Quitar">×</button></div>`).join("");
  main.innerHTML=`<header class="annual-ws-head"><div><small>CIERRE ANUAL · ${year()}</small><h3>Acta de formulación</h3></div><div class="annual-ws-head-actions"><div class="annual-ws-switch" role="tablist"><button type="button" data-acta-view="generada" class="${workspace.actaView==="generada"?"active":""}">Acta generada</button><button type="button" data-acta-view="firmada" class="${workspace.actaView==="firmada"?"active":""}">Acta firmada${doc?` ${ICON_CHECK}`:""}</button></div></div></header>
    <form class="acta-form" id="actaForm" autocomplete="off">
      <div class="acta-form-grid">
        <label>Fecha de formulación<input type="date" data-acta-state="formulationDate" value="${escapeHtml(state.formulationDate||"")}"></label>
        <label>Fecha de la Junta<input type="date" data-acta="juntaFecha" value="${escapeHtml(data.juntaFecha)}"></label>
        <label>Lugar de expedición<input type="text" data-acta="lugarExpedicion" value="${escapeHtml(data.lugarExpedicion)}"></label>
        <label>Fecha de expedición<input type="date" data-acta="fechaExpedicion" value="${escapeHtml(data.fechaExpedicion)}"></label>
        <label>Ejercicio<input type="number" min="2000" max="2100" data-acta="ejercicio" value="${data.ejercicio}"></label>
        <label>Cargo<select data-acta="cargo">${Object.keys(CARGOS).map(cargo=>`<option ${cargo===data.cargo?"selected":""}>${cargo}</option>`).join("")}</select></label>
        <label>Modelo de cuentas<select data-acta="modelo"><option value="pymes" ${data.modelo==="pymes"?"selected":""}>PYMES</option><option value="abreviado" ${data.modelo==="abreviado"?"selected":""}>Abreviado</option><option value="normal" ${data.modelo==="normal"?"selected":""}>Normal</option></select></label>
        <label>Resultado del ejercicio (€)<input type="text" inputmode="decimal" data-acta="resultado" value="${data.resultado==null?"":escapeHtml(money(data.resultado))}" placeholder="${data.resultadoAuto==null?"Sin contabilidad":"De la contabilidad"}"><small>${data.resultadoAuto==null?"Sin contabilidad conectada: escríbelo.":`Contabilidad: ${money(data.resultadoAuto)} €`}</small></label>
        <label class="wide">Domicilio social<input type="text" data-acta="domicilio" value="${escapeHtml(data.domicilio)}"></label>
        <label class="wide">Huella digital del depósito<input type="text" data-acta="huella" value="${escapeHtml(data.huella)}" placeholder="Se obtiene al preparar el depósito en el Registro Mercantil"></label>
      </div>
      <div class="acta-form-block"><div class="acta-form-block-head"><strong>Administradores</strong><button type="button" data-acta-admin-add>＋ Añadir</button></div>${adminRows||'<p class="annual-ws-note">Sin administradores en la ficha del cliente: añádelos.</p>'}</div>
      <div class="acta-form-block"><div class="acta-form-block-head"><strong>Distribución del resultado</strong><span>${data.distribucionAuto?'<em>Propuesta automática</em>':'<button type="button" data-acta-dist-reset>Volver a la propuesta</button>'}<button type="button" data-acta-dist-add>＋ Añadir línea</button></span></div>${distRows||'<p class="annual-ws-note">Sin distribución (con pérdidas no se reparte nada).</p>'}</div>
      <label class="acta-form-wide">Acuerdo SEGUNDO<textarea rows="2" data-acta="segundo" placeholder="${escapeHtml(segundoText({...data,segundo:""}))}">${escapeHtml(data.segundo)}</textarea></label>
    </form>
    <div class="annual-ws-body" id="actaBody"></div>`;
  renderActaBody(data,doc,state);
  bindActaForm(main);
  main.querySelectorAll("[data-acta-view]").forEach(button=>button.addEventListener("click",()=>{workspace.actaView=button.dataset.actaView;main.querySelectorAll("[data-acta-view]").forEach(item=>item.classList.toggle("active",item===button));const current=annualClosingState(workspace.clientId);renderActaBody(actaData(current,cuentas,tipo),documentFor("formulationMinutes",current),current)}));
  applyAnnualRecordLock(workspace.clientId);
}
function renderActaBody(data,doc,state){
  const body=document.querySelector("#actaBody");if(!body)return;
  if(workspace.actaView==="firmada"){
    body.innerHTML=`<div class="acta-signed-bar"><label class="annual-ws-check${doc?"":" disabled"}"><input type="checkbox" data-acta-signed ${state.actaSigned?"checked":""} ${doc?"":"disabled"}><span>Marcar como firmada</span></label><small>${doc?(state.formulationDate?"":"Indica también la fecha de formulación."):"Adjunta primero el acta firmada."}</small></div>${viewerMarkup(doc,"formulationMinutes",{title:"Arrastra aquí el acta firmada"})}`;
    bindViewer(body,()=>{const current=annualClosingState(workspace.clientId);renderActaBody(actaData(current,null,null),documentFor("formulationMinutes",current),current);renderMainHeaderOnly()});
    body.querySelector("[data-acta-signed]")?.addEventListener("change",event=>{const updated=annualClosingState(workspace.clientId);updated.actaSigned=event.target.checked;saveAnnualClosingState(workspace.clientId,updated);refreshAfterChange()});
  }else{
    body.innerHTML=`<div class="acta-preview-bar"><small>Vista previa con los datos del cliente. Lo resaltado en amarillo falta por rellenar.</small><button type="button" class="secondary-button" data-acta-print>Imprimir / guardar PDF</button></div><div class="acta-preview"><style>${ACTA_CSS}</style>${actaHtml(data)}</div>`;
    body.querySelector("[data-acta-print]").addEventListener("click",()=>printActa(data));
  }
  applyAnnualRecordLock(workspace.clientId);
}
function renderMainHeaderOnly(){
  const state=annualClosingState(workspace.clientId),doc=documentFor("formulationMinutes",state);
  const button=document.querySelector('[data-acta-view="firmada"]');if(button)button.innerHTML=`Acta firmada${doc?` ${ICON_CHECK}`:""}`;
}
function bindActaForm(main){
  const form=main.querySelector("#actaForm");
  const update=(mutate,{rerenderForm=false}={})=>{
    const state=annualClosingState(workspace.clientId);state.acta={...(state.acta||{})};mutate(state);
    saveAnnualClosingState(workspace.clientId,state);refreshAfterChange();
    if(rerenderForm)return renderActa(main,state);
    loadAccountsData().then(([cuentas,tipo])=>{const current=annualClosingState(workspace.clientId);if(workspace.actaView==="generada")renderActaBody(actaData(current,cuentas,tipo),documentFor("formulationMinutes",current),current)});
  };
  // Lista actual (administradores o distribución) leída del formulario
  const readAdmins=()=>[...form.querySelectorAll("[data-acta-admin]")].map(row=>({trato:row.querySelector('[data-acta-admin-field="trato"]').value,name:row.querySelector('[data-acta-admin-field="name"]').value.trim(),nif:row.querySelector('[data-acta-admin-field="nif"]').value.trim().toUpperCase()}));
  const readDist=()=>[...form.querySelectorAll("[data-acta-dist]")].map(row=>({concepto:row.querySelector('[data-acta-dist-field="concepto"]').value.trim(),importe:parseAmount(row.querySelector('[data-acta-dist-field="importe"]').value)||0}));
  form.addEventListener("change",event=>{
    const field=event.target;
    if(field.dataset.actaState==="formulationDate")return update(state=>{state.formulationDate=field.value});
    if(field.dataset.acta){
      const key=field.dataset.acta;let value=field.value;
      if(key==="resultado"){value=field.value.trim()===""?null:parseAmount(field.value);if(field.value.trim()&&value==null){field.classList.add("invalid");return}field.classList.remove("invalid")}
      if(key==="ejercicio")value=Number(value)||year();
      // Al cambiar el resultado, la distribución automática se recalcula con él
      return update(state=>{state.acta[key]=value;if(key==="resultado"&&!Array.isArray(state.acta.distribucion))delete state.acta.distribucion},{rerenderForm:key==="resultado"});
    }
    if(field.dataset.actaAdminField)return update(state=>{state.acta.admins=readAdmins()});
    if(field.dataset.actaDistField)return update(state=>{state.acta.distribucion=readDist()},{rerenderForm:field.dataset.actaDistField==="importe"});
  });
  form.addEventListener("submit",event=>event.preventDefault());
  form.addEventListener("click",event=>{
    const target=event.target.closest("button");if(!target)return;
    if(target.matches("[data-acta-admin-add]"))return update(state=>{state.acta.admins=[...readAdmins(),{trato:"Don",name:"",nif:""}]},{rerenderForm:true});
    if(target.matches("[data-acta-admin-remove]"))return update(state=>{const list=readAdmins();list.splice(Number(target.dataset.actaAdminRemove),1);state.acta.admins=list},{rerenderForm:true});
    if(target.matches("[data-acta-dist-add]"))return update(state=>{state.acta.distribucion=[...readDist(),{concepto:"A reservas voluntarias",importe:0}]},{rerenderForm:true});
    if(target.matches("[data-acta-dist-remove]"))return update(state=>{const list=readDist();list.splice(Number(target.dataset.actaDistRemove),1);state.acta.distribucion=list},{rerenderForm:true});
    if(target.matches("[data-acta-dist-reset]"))return update(state=>{delete state.acta.distribucion},{rerenderForm:true});
  });
}
})();
