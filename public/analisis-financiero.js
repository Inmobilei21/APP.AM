// Análisis financiero trimestral para los clientes (empresas): indicadores de liquidez, solvencia, gestión, rentabilidad
// y crecimiento calculados con la contabilidad (base de AMCOMTA) al cierre de cada trimestre, con comparación con los
// años que haya guardados. Se eligen los indicadores (por sector o uno a uno), los comentarios salen solos y se pueden
// retocar, y el informe se entrega siempre en PDF.
(function(){
const LOGO="/brand/molinero.png";
const MESES=["enero","febrero","marzo","abril","mayo","junio","julio","agosto","septiembre","octubre","noviembre","diciembre"];
const FIN_TRIMESTRE=["31 de marzo","30 de junio","30 de septiembre","31 de diciembre"];
const esc=value=>String(value??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[c]);
const num=(value,decimals=2)=>new Intl.NumberFormat("es-ES",{minimumFractionDigits:decimals,maximumFractionDigits:decimals}).format(Math.abs(value)<Math.pow(10,-decimals)/2?0:value);
const div=(a,b)=>Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(b)>.005?a/b:null;
const pct=(a,b)=>{const v=div(a,b);return v==null?null:v*100};
const growth=(now,before)=>before==null||now==null||Math.abs(before)<.005?null:(now-before)/Math.abs(before)*100;

// ---------------------------------------------------------------- Catálogo de indicadores
const CATEGORIES=[
  {id:"liquidez",label:"Liquidez",intro:"Capacidad de la empresa para atender sus pagos a corto plazo con el activo corriente."},
  {id:"solvencia",label:"Solvencia y endeudamiento",intro:"Estructura de la financiación, peso de la deuda y capacidad para devolverla."},
  {id:"gestion",label:"Gestión del circulante",intro:"Plazos de cobro, pago y almacenamiento, y aprovechamiento del activo."},
  {id:"rentabilidad",label:"Resultados y rentabilidad",intro:"Márgenes del negocio, rentabilidad de la inversión y de los fondos propios, y punto muerto."},
  {id:"crecimiento",label:"Crecimiento",intro:"Evolución respecto al mismo periodo del año anterior."}
];
// ref: [mín, máx] orientativos (null = sin límite). better: «high» cuanto más mejor, «low» cuanto menos mejor.
const INDICATORS=[
  // Liquidez
  {id:"liquidezGeneral",cat:"liquidez",name:"Liquidez general",unit:"x",formula:"Activo corriente / Pasivo corriente",ref:[1.5,2],calc:c=>div(c.d.activoCorriente,c.d.pasivoCorriente),
    low:"el activo corriente no cubre con holgura las deudas a corto plazo y puede haber tensiones de tesorería",high:"hay más activo corriente del necesario: puede haber recursos ociosos (tesorería o existencias)",ok:"el activo corriente cubre adecuadamente las deudas a corto plazo"},
  {id:"testAcido",cat:"liquidez",name:"Prueba ácida",unit:"x",formula:"(Activo corriente − Existencias) / Pasivo corriente",ref:[.8,1.2],calc:c=>div(c.d.activoCorriente-c.d.existencias,c.d.pasivoCorriente),
    low:"sin vender existencias, la empresa tendría dificultades para pagar el corto plazo",high:"exceso de cobros pendientes o de tesorería respecto a las deudas a corto",ok:"se pueden atender las deudas a corto sin depender de la venta de existencias"},
  {id:"disponibilidad",cat:"liquidez",name:"Disponibilidad inmediata",unit:"x",formula:"Efectivo / Pasivo corriente",ref:[.1,.3],calc:c=>div(c.d.efectivo,c.d.pasivoCorriente),
    low:"la tesorería disponible es escasa frente a los pagos a corto plazo",high:"hay tesorería por encima de lo necesario que podría rentabilizarse",ok:"la tesorería disponible es adecuada"},
  {id:"fondoManiobra",cat:"liquidez",name:"Fondo de maniobra",unit:"€",formula:"Activo corriente − Pasivo corriente",ref:[0,null],better:"high",calc:c=>c.d.activoCorriente-c.d.pasivoCorriente,
    low:"es negativo: parte del activo no corriente se financia con deuda a corto plazo",ok:"es positivo: los recursos permanentes financian todo el inmovilizado y parte del circulante"},
  {id:"fmActivo",cat:"liquidez",name:"Fondo de maniobra sobre activo",unit:"%",formula:"Fondo de maniobra / Activo total",ref:[0,null],better:"high",calc:c=>pct(c.d.activoCorriente-c.d.pasivoCorriente,c.d.activo),
    low:"el fondo de maniobra es negativo respecto al tamaño de la empresa",ok:"proporción positiva del activo financiada con recursos permanentes"},
  {id:"nof",cat:"liquidez",name:"Necesidades operativas de fondos (NOF)",unit:"€",formula:"Existencias + Deudores − Acreedores comerciales",calc:c=>c.d.existencias+c.d.deudores-c.d.acreedoresComerciales,info:true,
    ok:"importe que el ciclo de explotación necesita financiar"},
  {id:"excedenteFinanciacion",cat:"liquidez",name:"Fondo de maniobra − NOF",unit:"€",formula:"Fondo de maniobra − NOF",ref:[0,null],better:"high",calc:c=>(c.d.activoCorriente-c.d.pasivoCorriente)-(c.d.existencias+c.d.deudores-c.d.acreedoresComerciales),
    low:"déficit de financiación: las necesidades del ciclo superan el fondo de maniobra y se cubren con deuda a corto (pólizas, descubiertos…)",ok:"superávit de financiación: el fondo de maniobra cubre las necesidades del ciclo de explotación"},
  // Solvencia y endeudamiento
  {id:"solvencia",cat:"solvencia",name:"Solvencia (garantía)",unit:"x",formula:"Activo total / Pasivo exigible",ref:[1.5,null],better:"high",calc:c=>div(c.d.activo,c.d.pasivo),
    low:"el activo apenas cubre las deudas: margen de garantía reducido frente a los acreedores",ok:"el activo cubre con holgura el total de las deudas"},
  {id:"endeudamiento",cat:"solvencia",name:"Endeudamiento",unit:"x",formula:"Pasivo exigible / (Patrimonio neto + Pasivo)",ref:[.4,.6],calc:c=>div(c.d.pasivo,c.d.patrimonioNeto+c.d.pasivo),
    low:"la empresa se financia sobre todo con fondos propios; podría admitir más deuda si lo necesita",high:"la financiación ajena tiene un peso elevado, lo que aumenta el riesgo financiero",ok:"equilibrio razonable entre fondos propios y ajenos"},
  {id:"apalancamientoPN",cat:"solvencia",name:"Deuda sobre patrimonio neto",unit:"x",formula:"Pasivo exigible / Patrimonio neto",ref:[null,1.5],better:"low",calc:c=>c.d.patrimonioNeto>0?div(c.d.pasivo,c.d.patrimonioNeto):null,
    high:"las deudas superan con creces los fondos propios",ok:"las deudas guardan una proporción prudente con los fondos propios"},
  {id:"autonomia",cat:"solvencia",name:"Autonomía financiera",unit:"x",formula:"Patrimonio neto / Pasivo exigible",ref:[.7,null],better:"high",calc:c=>div(c.d.patrimonioNeto,c.d.pasivo),
    low:"dependencia elevada de la financiación ajena",ok:"buen nivel de independencia frente a los acreedores"},
  {id:"calidadDeuda",cat:"solvencia",name:"Calidad de la deuda",unit:"x",formula:"Pasivo corriente / Pasivo exigible",ref:[null,.5],better:"low",calc:c=>div(c.d.pasivoCorriente,c.d.pasivo),
    high:"la mayor parte de la deuda vence a corto plazo, lo que presiona la tesorería",ok:"la deuda está repartida de forma razonable entre corto y largo plazo"},
  {id:"coberturaInmovilizado",cat:"solvencia",name:"Cobertura del inmovilizado",unit:"x",formula:"(Patrimonio neto + Pasivo no corriente) / Activo no corriente",ref:[1,null],better:"high",calc:c=>div(c.d.patrimonioNeto+c.d.pasivoNoCorriente,c.d.activoNoCorriente),
    low:"los recursos permanentes no alcanzan para financiar el inmovilizado",ok:"el inmovilizado está financiado con recursos permanentes"},
  {id:"deudaFinancieraNeta",cat:"solvencia",name:"Deuda financiera neta",unit:"€",formula:"Deuda financiera − Efectivo − Inversiones financieras a corto",calc:c=>c.d.deudaFinancieraLP+c.d.deudaFinancieraCP-c.d.efectivo-c.d.inversionesCP,info:true,
    ok:"deuda con bancos y otras entidades descontando la tesorería (negativa = más tesorería que deuda)"},
  {id:"dfnEbitda",cat:"solvencia",name:"Deuda financiera neta / EBITDA",unit:"años",formula:"Deuda financiera neta / EBITDA anualizado",ref:[null,3],better:"low",calc:c=>{const dfn=c.d.deudaFinancieraLP+c.d.deudaFinancieraCP-c.d.efectivo-c.d.inversionesCP,e=c.d.ebitda*c.factor;return e>0?Math.max(0,dfn/e):null},
    high:"se tardarían muchos años en devolver la deuda con lo que genera el negocio",ok:"la deuda es asumible con lo que genera el negocio"},
  {id:"coberturaIntereses",cat:"solvencia",name:"Cobertura de intereses",unit:"x",formula:"EBITDA / Gastos financieros",ref:[3,null],better:"high",calc:c=>c.d.gastosFinancieros>.005?div(c.d.ebitda,c.d.gastosFinancieros):null,
    low:"lo que genera el negocio cubre con poco margen los intereses de la deuda",ok:"el negocio cubre holgadamente los intereses"},
  {id:"costeDeuda",cat:"solvencia",name:"Coste medio de la deuda",unit:"%",formula:"Gastos financieros anualizados / Deuda financiera",calc:c=>pct(c.d.gastosFinancieros*c.factor,c.d.deudaFinancieraLP+c.d.deudaFinancieraCP),info:true,
    ok:"tipo de interés medio aproximado que paga la empresa por su deuda financiera"},
  {id:"cashFlow",cat:"solvencia",name:"Recursos generados (cash flow)",unit:"€",formula:"Resultado + Amortizaciones",ref:[0,null],better:"high",calc:c=>c.d.resultado+c.d.amortizacion,
    low:"el negocio no genera recursos en el periodo",ok:"el negocio genera recursos para autofinanciarse y atender la deuda"},
  // Gestión del circulante
  {id:"pmc",cat:"gestion",name:"Periodo medio de cobro",unit:"días",formula:"Clientes / Ventas anualizadas × 365",ref:[null,60],better:"low",calc:c=>c.d.ventas>0?div(c.d.clientes,c.d.ventas*c.factor)*365:null,
    high:"los clientes tardan en pagar: el plazo de cobro supera el límite legal general de 60 días",ok:"plazo de cobro razonable"},
  {id:"pmp",cat:"gestion",name:"Periodo medio de pago",unit:"días",formula:"Proveedores / Compras anualizadas × 365",ref:[null,60],better:"low",calc:c=>c.d.aprovisionamientos>0?div(c.d.proveedores,c.d.aprovisionamientos*c.factor)*365:null,
    high:"se paga a los proveedores por encima del plazo legal general de 60 días",ok:"plazo de pago a proveedores dentro de lo habitual"},
  {id:"pma",cat:"gestion",name:"Periodo medio de almacenamiento",unit:"días",formula:"Existencias / Aprovisionamientos anualizados × 365",calc:c=>c.d.aprovisionamientos>0&&c.d.existencias>0?div(c.d.existencias,c.d.aprovisionamientos*c.factor)*365:null,info:true,
    ok:"días que, de media, permanecen las existencias en el almacén"},
  {id:"pmmEconomico",cat:"gestion",name:"Periodo medio de maduración",unit:"días",formula:"Almacenamiento + Cobro",calc:c=>{const cobro=c.d.ventas>0?div(c.d.clientes,c.d.ventas*c.factor)*365:0,alm=c.d.aprovisionamientos>0&&c.d.existencias>0?div(c.d.existencias,c.d.aprovisionamientos*c.factor)*365:0;return cobro||alm?cobro+alm:null},info:true,
    ok:"días que tarda el dinero invertido en el ciclo de explotación en volver a la caja"},
  {id:"pmmFinanciero",cat:"gestion",name:"Periodo de maduración financiero",unit:"días",formula:"Maduración − Pago a proveedores",ref:[null,60],better:"low",calc:c=>{const cobro=c.d.ventas>0?div(c.d.clientes,c.d.ventas*c.factor)*365:0,alm=c.d.aprovisionamientos>0&&c.d.existencias>0?div(c.d.existencias,c.d.aprovisionamientos*c.factor)*365:0,pago=c.d.aprovisionamientos>0?div(c.d.proveedores,c.d.aprovisionamientos*c.factor)*365:0;return cobro||alm?cobro+alm-pago:null},
    high:"el ciclo que hay que financiar con recursos propios o bancarios es largo",ok:"el ciclo de explotación requiere poca financiación"},
  {id:"rotacionActivo",cat:"gestion",name:"Rotación del activo",unit:"x",formula:"Ventas anualizadas / Activo total",calc:c=>div(c.d.ventas*c.factor,c.d.activo),info:true,
    ok:"euros vendidos al año por cada euro invertido en el activo"},
  // Resultados y rentabilidad
  {id:"ventas",cat:"rentabilidad",name:"Cifra de negocios acumulada",unit:"€",formula:"Importe neto de la cifra de negocios",calc:c=>c.d.ventas,info:true,ok:"ventas del ejercicio hasta la fecha"},
  {id:"ebitda",cat:"rentabilidad",name:"EBITDA",unit:"€",formula:"Resultado de explotación + Amortizaciones + Deterioros",ref:[0,null],better:"high",calc:c=>c.d.ebitda,
    low:"el negocio no cubre sus costes de explotación antes de amortizaciones",ok:"el negocio genera beneficio operativo antes de amortizaciones"},
  {id:"margenBruto",cat:"rentabilidad",name:"Margen bruto",unit:"%",formula:"(Ventas − Aprovisionamientos) / Ventas",calc:c=>c.d.ventas>0&&c.d.aprovisionamientos>0?pct(c.d.ventas-c.d.aprovisionamientos,c.d.ventas):null,info:true,
    ok:"lo que queda de cada 100 € vendidos tras el coste de lo vendido"},
  {id:"margenEbitda",cat:"rentabilidad",name:"Margen EBITDA",unit:"%",formula:"EBITDA / Ventas",ref:[5,null],better:"high",calc:c=>c.d.ventas>0?pct(c.d.ebitda,c.d.ventas):null,
    low:"el margen operativo es estrecho",ok:"margen operativo saludable"},
  {id:"margenExplotacion",cat:"rentabilidad",name:"Margen de explotación",unit:"%",formula:"Resultado de explotación / Ventas",ref:[3,null],better:"high",calc:c=>c.d.ventas>0?pct(c.d.resultadoExplotacion,c.d.ventas):null,
    low:"el resultado de la actividad es reducido en relación con las ventas",ok:"la actividad deja un margen adecuado"},
  {id:"margenNeto",cat:"rentabilidad",name:"Margen neto",unit:"%",formula:"Resultado / Ventas",ref:[2,null],better:"high",calc:c=>c.d.ventas>0?pct(c.d.resultado,c.d.ventas):null,
    low:"de cada 100 € vendidos queda poco beneficio final",ok:"el beneficio final es adecuado respecto a las ventas"},
  {id:"pesoPersonal",cat:"rentabilidad",name:"Gastos de personal sobre ventas",unit:"%",formula:"Gastos de personal / Ventas",calc:c=>c.d.ventas>0?pct(c.d.personal,c.d.ventas):null,info:true,
    ok:"parte de las ventas que se destina a pagar al personal"},
  {id:"roa",cat:"rentabilidad",name:"Rentabilidad económica (ROA)",unit:"%",formula:"Resultado de explotación anualizado / Activo total",ref:[5,null],better:"high",calc:c=>pct(c.d.resultadoExplotacion*c.factor,c.d.activo),
    low:"la inversión de la empresa obtiene una rentabilidad baja",ok:"la inversión de la empresa obtiene una buena rentabilidad"},
  {id:"roe",cat:"rentabilidad",name:"Rentabilidad financiera (ROE)",unit:"%",formula:"Resultado anualizado / Patrimonio neto",ref:[8,null],better:"high",calc:c=>c.d.patrimonioNeto>0?pct(c.d.resultado*c.factor,c.d.patrimonioNeto):null,
    low:"los fondos propios obtienen una rentabilidad baja",ok:"buena rentabilidad para los socios"},
  {id:"apalancamientoFinanciero",cat:"rentabilidad",name:"Apalancamiento financiero",unit:"x",formula:"(Activo / Patrimonio neto) × (Resultado antes de impuestos / Resultado de explotación)",ref:[1,null],better:"high",calc:c=>c.d.patrimonioNeto>0&&c.d.resultadoExplotacion>0?div(c.d.activo,c.d.patrimonioNeto)*div(c.d.resultadoAntesImpuestos,c.d.resultadoExplotacion):null,
    low:"la deuda reduce la rentabilidad de los socios: cuesta más de lo que rinde",ok:"la deuda mejora la rentabilidad de los socios"},
  {id:"puntoMuerto",cat:"rentabilidad",name:"Punto muerto (ventas anuales)",unit:"€",formula:"Costes fijos / (1 − Costes variables / Ventas)",calc:c=>{const v=div(c.d.aprovisionamientos,c.d.ventas);if(v==null||v>=1)return null;return (c.d.personal+c.d.otrosGastos+c.d.amortizacion+c.d.gastosFinancieros)*c.factor/(1-v)},info:true,
    ok:"ventas anuales necesarias para no tener pérdidas (aprovisionamientos como coste variable; el resto, fijo)"},
  {id:"margenSeguridad",cat:"rentabilidad",name:"Margen de seguridad",unit:"%",formula:"(Ventas anualizadas − Punto muerto) / Ventas anualizadas",ref:[10,null],better:"high",calc:c=>{const v=div(c.d.aprovisionamientos,c.d.ventas);if(v==null||v>=1||c.d.ventas<=0)return null;const pm=(c.d.personal+c.d.otrosGastos+c.d.amortizacion+c.d.gastosFinancieros)*c.factor/(1-v);return pct(c.d.ventas*c.factor-pm,c.d.ventas*c.factor)},
    low:"las ventas están cerca del punto muerto o por debajo: poco margen ante una caída",ok:"las ventas superan con holgura el punto muerto"},
  // Crecimiento (respecto al mismo periodo del año anterior)
  {id:"crecVentas",cat:"crecimiento",name:"Variación de las ventas",unit:"%",formula:"Ventas / Ventas del mismo periodo del año anterior − 1",ref:[0,null],better:"high",calc:c=>c.py?growth(c.d.ventas,c.py.ventas):null,
    low:"las ventas caen respecto al año anterior",ok:"las ventas crecen respecto al año anterior"},
  {id:"crecEbitda",cat:"crecimiento",name:"Variación del EBITDA",unit:"%",formula:"EBITDA / EBITDA del mismo periodo del año anterior − 1",ref:[0,null],better:"high",calc:c=>c.py?growth(c.d.ebitda,c.py.ebitda):null,
    low:"el resultado operativo empeora respecto al año anterior",ok:"el resultado operativo mejora respecto al año anterior"},
  {id:"crecResultado",cat:"crecimiento",name:"Variación del resultado",unit:"%",formula:"Resultado / Resultado del mismo periodo del año anterior − 1",ref:[0,null],better:"high",calc:c=>c.py?growth(c.d.resultado,c.py.resultado):null,
    low:"el resultado empeora respecto al año anterior",ok:"el resultado mejora respecto al año anterior"},
  {id:"crecPatrimonio",cat:"crecimiento",name:"Variación del patrimonio neto",unit:"%",formula:"Patrimonio neto / Patrimonio neto del mismo periodo del año anterior − 1",ref:[0,null],better:"high",calc:c=>c.py?growth(c.d.patrimonioNeto,c.py.patrimonioNeto):null,
    low:"los fondos propios se reducen",ok:"los fondos propios se refuerzan"}
];
const BY_ID=Object.fromEntries(INDICATORS.map(item=>[item.id,item]));
const ALL=INDICATORS.map(item=>item.id);
const without=list=>ALL.filter(id=>!list.includes(id));
// Sectores: qué indicadores tienen sentido y, en algunos, referencias distintas
const SECTORS={
  general:{label:"General (todos los indicadores)",ids:ALL},
  comercio:{label:"Comercio",ids:ALL},
  industria:{label:"Industria y fabricación",ids:ALL},
  construccion:{label:"Construcción e inmobiliaria",ids:ALL,ref:{liquidezGeneral:[1.2,2],pmc:[null,90]}},
  hosteleria:{label:"Hostelería y restauración",ids:without(["pmc","pma","pmmEconomico","pmmFinanciero"]),ref:{liquidezGeneral:[.8,1.5],testAcido:[.6,1.2]}},
  servicios:{label:"Servicios",ids:without(["testAcido","pma","pmmEconomico","margenBruto"]),ref:{liquidezGeneral:[1.2,2]}},
  profesionales:{label:"Despachos y profesionales",ids:without(["testAcido","pma","pmmEconomico","pmmFinanciero","margenBruto","pmp"]),ref:{liquidezGeneral:[1.2,2]}},
  agricola:{label:"Agrícola y ganadero",ids:ALL,ref:{pmc:[null,90]}},
  transporte:{label:"Transporte",ids:without(["pma","margenBruto"])}
};
function refOf(indicator,sector){return SECTORS[sector]?.ref?.[indicator.id]||indicator.ref||null}
function statusOf(indicator,value,sector){
  if(value==null||!Number.isFinite(value))return"na";
  const ref=refOf(indicator,sector);if(!ref||indicator.info)return"info";
  const[min,max]=ref,span=Math.max(Math.abs(min??max??1),Math.abs(max??min??1))*.25||1;
  if(min!=null&&value<min)return value>=min-span&&min!==0?"warn":"bad";
  if(max!=null&&value>max)return value<=max+span?"warn":"bad";
  return"ok";
}
function refText(indicator,sector){
  const ref=refOf(indicator,sector);if(!ref||indicator.info)return"—";
  const f=v=>formatValue(v,indicator.unit,true);
  const[min,max]=ref;
  if(min!=null&&max!=null)return `${f(min)} – ${f(max)}`;
  if(min!=null)return min===0?(indicator.unit==="€"?"> 0 €":"> 0"):`≥ ${f(min)}`;
  return `≤ ${f(max)}`;
}
function formatValue(value,unit,short=false){
  if(value==null||!Number.isFinite(value))return"—";
  if(unit==="€")return `${num(value)} €`;
  if(unit==="%")return `${num(value,1)} %`;
  if(unit==="días")return `${num(value,0)} días`;
  if(unit==="años")return `${num(value,1)} años`;
  return num(value,short?1:2);
}

// ---------------------------------------------------------------- Periodos
function periodsOf(data){
  const list=[];
  for(const year of Object.keys(data.años||{}).sort()){
    const info=data.años[year];
    for(const q of Object.keys(info.trimestres||{}).map(Number).sort()){
      const months=Math.min(q*3,info.ultimoMes||q*3)||q*3,partial=months<q*3;
      list.push({year:Number(year),q,key:`${year}-${q}`,months,partial,d:info.trimestres[q],actualizado:info.actualizado,
        label:`${q}T ${year}`,long:partial?`${q}.º trimestre ${year} (datos hasta ${MESES[months-1]})`:`${q}.º trimestre ${year}`,fecha:partial?`${MESES[months-1]} de ${year}`:`${FIN_TRIMESTRE[q-1]} de ${year}`});
    }
  }
  return list;
}
function ctxOf(period,periods){
  const py=periods.find(item=>item.year===period.year-1&&item.q===period.q);
  return{d:period.d,months:period.months,factor:12/period.months,py:py?.d||null};
}
// Columnas del informe: los trimestres del año elegido hasta el elegido y el mismo trimestre de los años anteriores
function columnsFor(selected,periods){
  const sameYear=periods.filter(item=>item.year===selected.year&&item.q<=selected.q);
  const before=periods.filter(item=>item.year<selected.year&&item.q===selected.q);
  return[...before,...sameYear];
}
function valueOf(indicator,period,periods){try{const v=indicator.calc(ctxOf(period,periods));return v==null||!Number.isFinite(v)?null:v}catch{return null}}

// ---------------------------------------------------------------- Comentarios automáticos
function trendWord(indicator,now,before){
  if(now==null||before==null)return"";
  const diff=now-before,base=Math.abs(before)||1;
  if(Math.abs(diff)/base<.03)return"se mantiene estable";
  const up=diff>0;
  if(indicator.better==="high")return up?"mejora":"empeora";
  if(indicator.better==="low")return up?"empeora":"mejora";
  return up?"aumenta":"disminuye";
}
function indicatorSentence(indicator,value,previous,previousLabel,sector){
  if(value==null)return"";
  const status=statusOf(indicator,value,sector),ref=refOf(indicator,sector);
  let meaning=indicator.ok;
  if(status==="warn"||status==="bad"){const below=ref&&ref[0]!=null&&value<ref[0];meaning=(below?indicator.low:indicator.high)||indicator.low||indicator.high||indicator.ok}
  const trend=previous!=null?`; ${trendWord(indicator,value,previous)} respecto a ${previousLabel} (${formatValue(previous,indicator.unit)})`:"";
  return `${indicator.name}: ${formatValue(value,indicator.unit)}${trend}. ${meaning.charAt(0).toUpperCase()+meaning.slice(1)}.`;
}
function categoryComment(cat,ids,selected,periods,sector){
  const prev=periods.filter(item=>item.year===selected.year&&item.q<selected.q).at(-1)||periods.find(item=>item.year===selected.year-1&&item.q===selected.q);
  const rows=ids.map(id=>BY_ID[id]).filter(item=>item.cat===cat);
  const sentences=[],alerts=[];
  rows.forEach(indicator=>{
    const value=valueOf(indicator,selected,periods),before=prev?valueOf(indicator,prev,periods):null;
    const text=indicatorSentence(indicator,value,before,prev?.label,sector);if(!text)return;
    const status=statusOf(indicator,value,sector);
    (status==="bad"||status==="warn"?alerts:sentences).push(text);
  });
  if(!alerts.length&&!sentences.length)return"No hay datos suficientes para comentar este apartado en el periodo.";
  return[...alerts,...sentences].slice(0,6).join(" ");
}
function summaryComment(selected,periods,sector){
  const c=ctxOf(selected,periods),d=selected.d,parts=[];
  parts.push(`Hasta el ${selected.fecha}, la empresa acumula una cifra de negocios de ${formatValue(d.ventas,"€")} y un resultado ${d.resultado>=0?"positivo":"negativo"} de ${formatValue(d.resultado,"€")}${d.ventas>0?` (${formatValue(pct(d.resultado,d.ventas),"%")} sobre ventas)`:""}.`);
  if(c.py){const g=growth(d.ventas,c.py.ventas);if(g!=null)parts.push(`Las ventas ${g>=0?"crecen":"caen"} un ${num(Math.abs(g),1)} % respecto al mismo periodo del año anterior.`)}
  const liq=valueOf(BY_ID.liquidezGeneral,selected,periods),st=statusOf(BY_ID.liquidezGeneral,liq,sector);
  if(liq!=null)parts.push(st==="ok"?`La liquidez es adecuada (${num(liq)}).`:liq<1.5?`La liquidez está por debajo de lo recomendable (${num(liq)}): conviene vigilar la tesorería.`:`La liquidez es holgada (${num(liq)}).`);
  const end=valueOf(BY_ID.endeudamiento,selected,periods);
  if(end!=null)parts.push(end>.6?`El endeudamiento es elevado: el ${num(end*100,0)} % del activo se financia con deudas.`:`El ${num(end*100,0)} % del activo se financia con deudas, un nivel ${end<.4?"bajo":"razonable"}.`);
  const fm=d.activoCorriente-d.pasivoCorriente;
  parts.push(fm>=0?`El fondo de maniobra es positivo (${formatValue(fm,"€")}).`:`El fondo de maniobra es negativo (${formatValue(fm,"€")}): parte del inmovilizado se financia con deuda a corto plazo.`);
  return parts.join(" ");
}

// ---------------------------------------------------------------- Gráficos (SVG)
function lineChart(series,labels,{unit="€",height=170,width=700,title=""}={}){
  const values=series.flatMap(s=>s.values).filter(v=>v!=null&&Number.isFinite(v));if(!values.length)return"";
  let min=Math.min(0,...values),max=Math.max(0,...values);if(max===min)max=min+1;
  const pad={l:70,r:40,t:series.length>1?38:22,b:34},w=width-pad.l-pad.r,h=height-pad.t-pad.b,n=labels.length;
  const x=i=>pad.l+(n===1?w/2:i*w/(n-1)),y=v=>pad.t+h-(v-min)/(max-min)*h;
  const ticks=[min,min+(max-min)/2,max];
  const colors=["#18299b","#1f9d62","#d97706","#b42318"];
  const fmt=v=>unit==="€"?`${num(v/1000,0)} k€`:formatValue(v,unit,true);
  return `<svg class="af-chart" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" xmlns="http://www.w3.org/2000/svg">${title?`<text x="${pad.l}" y="13" font-size="11" font-weight="700" fill="#172033">${esc(title)}</text>`:""}
    ${ticks.map(t=>`<line x1="${pad.l}" x2="${width-pad.r}" y1="${y(t)}" y2="${y(t)}" stroke="#e5e8ef"/><text x="${pad.l-6}" y="${y(t)+3}" font-size="9" text-anchor="end" fill="#6f7787">${esc(fmt(t))}</text>`).join("")}
    ${min<0?`<line x1="${pad.l}" x2="${width-pad.r}" y1="${y(0)}" y2="${y(0)}" stroke="#9aa1ae"/>`:""}
    ${labels.map((l,i)=>`<text x="${x(i)}" y="${height-14}" font-size="9" text-anchor="middle" fill="#6f7787">${esc(l)}</text>`).join("")}
    ${series.map((s,si)=>{const pts=s.values.map((v,i)=>v==null?null:[x(i),y(v)]).filter(Boolean);return `<polyline fill="none" stroke="${colors[si%4]}" stroke-width="2.2" points="${pts.map(p=>p.join(",")).join(" ")}"/>${pts.map(p=>`<circle cx="${p[0]}" cy="${p[1]}" r="3" fill="${colors[si%4]}"/>`).join("")}`}).join("")}
    ${series.length>1?series.map((s,si)=>`<rect x="${pad.l+si*190}" y="20" width="8" height="8" fill="${colors[si%4]}"/><text x="${pad.l+12+si*190}" y="27" font-size="9" fill="#172033">${esc(s.name)}</text>`).join(""):""}
  </svg>`;
}
function barChart(groups,labels,{height=190,width=700,title=""}={}){
  const values=groups.flatMap(g=>g.values).filter(v=>v!=null);if(!values.length)return"";
  let min=Math.min(0,...values),max=Math.max(0,...values);if(max===min)max=min+1;
  const pad={l:70,r:20,t:38,b:34},w=width-pad.l-pad.r,h=height-pad.t-pad.b,n=labels.length,slot=w/n,bw=Math.min(26,slot/(groups.length+1));
  const y=v=>pad.t+h-(v-min)/(max-min)*h,colors=["#18299b","#7c8cf0","#1f9d62","#b42318"];
  return `<svg class="af-chart" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" xmlns="http://www.w3.org/2000/svg">${title?`<text x="${pad.l}" y="13" font-size="11" font-weight="700" fill="#172033">${esc(title)}</text>`:""}
    ${[min,(min+max)/2,max].map(t=>`<line x1="${pad.l}" x2="${width-pad.r}" y1="${y(t)}" y2="${y(t)}" stroke="#e5e8ef"/><text x="${pad.l-6}" y="${y(t)+3}" font-size="9" text-anchor="end" fill="#6f7787">${num(t/1000,0)} k€</text>`).join("")}
    <line x1="${pad.l}" x2="${width-pad.r}" y1="${y(0)}" y2="${y(0)}" stroke="#9aa1ae"/>
    ${labels.map((l,i)=>`<text x="${pad.l+slot*i+slot/2}" y="${height-14}" font-size="9" text-anchor="middle" fill="#6f7787">${esc(l)}</text>${groups.map((g,gi)=>{const v=g.values[i];if(v==null)return"";const bx=pad.l+slot*i+slot/2-(groups.length*bw)/2+gi*bw;return `<rect x="${bx}" y="${Math.min(y(v),y(0))}" width="${bw-3}" height="${Math.max(1,Math.abs(y(v)-y(0)))}" rx="2" fill="${v<0&&gi>0?"#d92d20":colors[gi%4]}"/>`}).join("")}`).join("")}
    ${groups.map((g,gi)=>`<rect x="${pad.l+gi*130}" y="20" width="8" height="8" fill="${colors[gi%4]}"/><text x="${pad.l+12+gi*130}" y="27" font-size="9" fill="#172033">${esc(g.name)}</text>`).join("")}
  </svg>`;
}

// ---------------------------------------------------------------- Informe (páginas A4)
const STATUS_LABEL={ok:"Adecuado",warn:"Vigilar",bad:"Desfavorable",info:"Informativo",na:"Sin datos"};
function quarterFlows(period,periods,field){
  const prev=periods.find(item=>item.year===period.year&&item.q===period.q-1);
  return prev?period.d[field]-prev.d[field]:period.d[field];
}
function pageHeader(state,title){
  return `<header class="af-page-head"><img src="${LOGO}" alt=""><div><strong>${esc(state.data.empresa)}</strong><span>${esc(state.data.cif||"")}</span></div><div class="af-page-title"><small>ANÁLISIS ECONÓMICO-FINANCIERO</small><b>${esc(title)}</b></div></header>`;
}
function pageFooter(state,n,total){
  return `<footer class="af-page-foot"><span>Asesoría Molinero · Informe elaborado con la contabilidad de la empresa a ${esc(state.selected.fecha)}</span><span>${n} / ${total}</span></footer>`;
}
function commentBlock(state,section,auto){
  const saved=state.config.comentarios?.[state.selected.key]?.[section];
  return `<div class="af-comment" data-af-comment="${section}" contenteditable="${state.editing?"true":"false"}" spellcheck="true">${esc(saved??auto)}</div>`;
}
function buildPages(state){
  const{selected,periods,sector}=state,ids=state.ids,cols=columnsFor(selected,periods),pages=[];
  const d=selected.d,c=ctxOf(selected,periods);
  // Portada y resumen
  const kpis=[["Cifra de negocios",formatValue(d.ventas,"€"),c.py?growth(d.ventas,c.py.ventas):null],["EBITDA",formatValue(d.ebitda,"€"),c.py?growth(d.ebitda,c.py.ebitda):null],["Resultado",formatValue(d.resultado,"€"),c.py?growth(d.resultado,c.py.resultado):null],["Fondo de maniobra",formatValue(d.activoCorriente-d.pasivoCorriente,"€"),null],["Liquidez general",formatValue(div(d.activoCorriente,d.pasivoCorriente),"x"),null],["Endeudamiento",d.activo?`${num((div(d.pasivo,d.patrimonioNeto+d.pasivo)||0)*100,0)} %`:"—",null]];
  const yearQuarters=periods.filter(item=>item.year===selected.year),prevYear=periods.filter(item=>item.year===selected.year-1);
  const qLabels=[1,2,3,4].map(q=>`${q}T`);
  const flowsOf=(list,field)=>[1,2,3,4].map(q=>{const p=list.find(item=>item.q===q);return p?quarterFlows(p,periods,field):null});
  const ventasChart=barChart([{name:`Ventas ${selected.year}`,values:flowsOf(yearQuarters,"ventas")},...(prevYear.length?[{name:`Ventas ${selected.year-1}`,values:flowsOf(prevYear,"ventas")}]:[]),{name:`Resultado ${selected.year}`,values:flowsOf(yearQuarters,"resultado")}],qLabels,{title:"Ventas y resultado de cada trimestre",height:175});
  pages.push(`${pageHeader(state,selected.long)}
    <section class="af-cover"><h1>Informe de situación económico-financiera</h1><p>${esc(selected.long)} · datos acumulados a ${esc(selected.fecha)}</p></section>
    <div class="af-kpis">${kpis.map(([label,value,g])=>`<div><small>${label}</small><strong>${value}</strong>${g!=null?`<em class="${g>=0?"up":"down"}">${g>=0?"▲":"▼"} ${num(Math.abs(g),1)} % vs ${selected.year-1}</em>`:""}</div>`).join("")}</div>
    <h3 class="af-h3">Resumen</h3>${commentBlock(state,"resumen",summaryComment(selected,periods,sector))}
    ${ventasChart}
    <h3 class="af-h3">Semáforo de indicadores</h3>
    <div class="af-traffic">${CATEGORIES.filter(cat=>ids.some(id=>BY_ID[id].cat===cat.id)).map(cat=>{const rows=ids.filter(id=>BY_ID[id].cat===cat.id).map(id=>statusOf(BY_ID[id],valueOf(BY_ID[id],selected,periods),sector));const count=s=>rows.filter(x=>x===s).length;return `<div><strong>${cat.label}</strong><span class="ok">${count("ok")}</span><span class="warn">${count("warn")}</span><span class="bad">${count("bad")}</span></div>`}).join("")}</div>`);
  // Una página por apartado con sus indicadores
  CATEGORIES.forEach(cat=>{
    const rows=ids.filter(id=>BY_ID[id].cat===cat.id).map(id=>BY_ID[id]);if(!rows.length)return;
    const table=`<table class="af-table"><thead><tr><th>Indicador</th>${cols.map(p=>`<th class="num${p.key===selected.key?" sel":""}">${esc(p.label)}</th>`).join("")}<th class="num">Referencia</th><th>Valoración</th></tr></thead><tbody>${rows.map(indicator=>{const value=valueOf(indicator,selected,periods),status=statusOf(indicator,value,sector);return `<tr><td><strong>${esc(indicator.name)}</strong><small>${esc(indicator.formula)}</small></td>${cols.map(p=>`<td class="num${p.key===selected.key?" sel":""}">${formatValue(valueOf(indicator,p,periods),indicator.unit)}</td>`).join("")}<td class="num ref">${refText(indicator,sector)}</td><td><span class="af-dot ${status}"></span>${STATUS_LABEL[status]}</td></tr>`}).join("")}</tbody></table>`;
    // Gráfico: evolución de los dos primeros indicadores con valor (de la misma unidad)
    const charted=rows.filter(indicator=>cols.some(p=>valueOf(indicator,p,periods)!=null));
    const unit=charted[0]?.unit,same=charted.filter(item=>item.unit===unit).slice(0,unit==="€"?2:3);
    const chart=same.length&&cols.length>1?lineChart(same.map(item=>({name:item.name,values:cols.map(p=>valueOf(item,p,periods))})),cols.map(p=>p.label),{unit,title:`Evolución · ${same.map(item=>item.name).join(", ")}`}):"";
    pages.push(`${pageHeader(state,cat.label)}<p class="af-intro">${esc(cat.intro)}</p>${table}${chart}<h3 class="af-h3">Comentario</h3>${commentBlock(state,cat.id,categoryComment(cat.id,ids,selected,periods,sector))}`);
  });
  // Anexo: balance y cuenta de resultados resumidos
  const masas=[["Activo no corriente","activoNoCorriente"],["Existencias","existencias"],["Deudores comerciales","deudores"],["Inversiones financieras a corto","inversionesCP"],["Efectivo","efectivo"],["TOTAL ACTIVO","activo",true],["Patrimonio neto","patrimonioNeto"],["Pasivo no corriente","pasivoNoCorriente"],["Pasivo corriente","pasivoCorriente"],["TOTAL PATRIMONIO NETO Y PASIVO",d=>d.patrimonioNeto+d.pasivo,true]];
  const resultados=[["Cifra de negocios","ventas"],["Aprovisionamientos",d=>-d.aprovisionamientos],["Otros ingresos de explotación","otrosIngresos"],["Gastos de personal",d=>-d.personal],["Otros gastos de explotación",d=>-d.otrosGastos],["EBITDA","ebitda",true],["Amortizaciones",d=>-d.amortizacion],["Resultado de explotación","resultadoExplotacion",true],["Resultado financiero","resultadoFinanciero"],["Resultado antes de impuestos","resultadoAntesImpuestos",true],["Impuesto sobre beneficios",d=>-d.impuesto],["RESULTADO","resultado",true]];
  const block=(title,list)=>`<table class="af-table af-annex"><thead><tr><th>${title}</th>${cols.map(p=>`<th class="num${p.key===selected.key?" sel":""}">${esc(p.label)}</th>`).join("")}</tr></thead><tbody>${list.map(([label,field,bold])=>`<tr class="${bold?"tot":""}"><td>${label}</td>${cols.map(p=>{const v=typeof field==="function"?field(p.d):p.d[field];return `<td class="num${p.key===selected.key?" sel":""}${v<0?" neg":""}">${formatValue(v,"€")}</td>`}).join("")}</tr>`).join("")}</tbody></table>`;
  pages.push(`${pageHeader(state,"Anexo · Balance y cuenta de resultados")}${block("Balance resumido",masas)}${block("Cuenta de resultados acumulada",resultados)}
    <p class="af-note">Notas: importes acumulados desde el 1 de enero hasta el final de cada trimestre, según la contabilidad de la empresa. Los ratios que usan ventas, compras o resultados se anualizan (se elevan a 12 meses). Los saldos de clientes y proveedores incluyen IVA. Entre trimestres no suelen contabilizarse amortizaciones, periodificaciones ni la variación de existencias, por lo que los márgenes trimestrales son aproximados hasta el cierre del ejercicio. Las referencias son orientativas y deben valorarse según el sector y la situación de cada empresa.</p>`);
  return pages.map((html,index)=>`<div class="af-page">${html}${pageFooter(state,index+1,pages.length)}</div>`).join("");
}

// ---------------------------------------------------------------- Ventana
const state={client:null,data:null,periods:[],selected:null,config:{},sector:"general",ids:ALL.slice(),editing:true};
function saveConfig(){
  const payload={sector:state.sector,indicadores:state.ids,comentarios:state.config.comentarios||{}};
  state.config={...state.config,...payload};
  return apiJson(`/api/analisis/config?client=${encodeURIComponent(state.client)}`,{method:"PUT",body:JSON.stringify(payload)}).catch(()=>{});
}
function closeModal(){document.querySelector(".af-shell")?.remove();document.documentElement.classList.remove("annual-auto-lock")}
window.openFinancialAnalysis=async function(clientId,clientName){
  closeModal();
  const shell=document.createElement("div");shell.className="af-shell";
  shell.innerHTML=`<div class="af-backdrop" data-af-close></div><section class="af-modal" role="dialog" aria-modal="true" aria-label="Análisis financiero">
    <header class="af-head"><div><p class="eyebrow">ANÁLISIS FINANCIERO TRIMESTRAL</p><h2>${esc(clientName||clientId)}</h2></div><div class="af-head-actions"><button type="button" class="primary blue-button" data-af-pdf disabled>Descargar PDF</button><button type="button" class="modal-close" data-af-close aria-label="Cerrar">×</button></div></header>
    <div class="af-body"><aside class="af-side" data-af-side><p class="af-loading">Leyendo la contabilidad…</p></aside><section class="af-preview" data-af-preview></section></div></section>`;
  document.body.append(shell);document.documentElement.classList.add("annual-auto-lock");
  shell.addEventListener("click",event=>{if(event.target.closest("[data-af-close]"))closeModal()});
  shell.addEventListener("keydown",event=>{if(event.key==="Escape"&&!event.target.closest("[contenteditable=true]"))closeModal()});
  Object.assign(state,{client:clientId,data:null,periods:[],selected:null,config:{},sector:"general",ids:ALL.slice()});
  let data,config;
  try{[data,config]=await Promise.all([apiJson(`/api/analisis?client=${encodeURIComponent(clientId)}`),apiJson(`/api/analisis/config?client=${encodeURIComponent(clientId)}`).catch(()=>({}))])}
  catch(error){shell.querySelector("[data-af-side]").innerHTML=`<p class="af-loading">${esc(error.message||"No se pudo leer la contabilidad.")}</p>`;return}
  state.data=data;state.periods=periodsOf(data);state.config=config||{};
  state.sector=SECTORS[config?.sector]?config.sector:"general";
  state.ids=Array.isArray(config?.indicadores)&&config.indicadores.length?config.indicadores.filter(id=>BY_ID[id]):SECTORS[state.sector].ids.slice();
  if(!state.periods.length){
    shell.querySelector("[data-af-side]").innerHTML=`<div class="af-empty"><strong>${data.connected?"No hay datos trimestrales":"Sin contabilidad conectada"}</strong><p>${data.connected?"Vuelve a subir la base de AMCOMTA de la empresa para leer los saldos por trimestre.":"Sube la base de datos de AMCOMTA en la ficha del cliente («Base de datos de contabilidad») para preparar el análisis."}</p></div>`;
    return;
  }
  state.selected=state.periods.at(-1);
  renderSide(shell);renderPreview(shell);
  shell.querySelector("[data-af-pdf]").disabled=false;
  shell.querySelector("[data-af-pdf]").addEventListener("click",event=>downloadPdf(event.currentTarget));
};
function renderSide(shell){
  const side=shell.querySelector("[data-af-side]");
  const years=[...new Set(state.periods.map(p=>p.year))];
  side.innerHTML=`<label class="af-field">Periodo del informe<select data-af-period>${state.periods.slice().reverse().map(p=>`<option value="${p.key}" ${p.key===state.selected.key?"selected":""}>${esc(p.long)}</option>`).join("")}</select></label>
    <p class="af-years">Años con datos: ${years.join(", ")}${years.length<2?" · se compararán con años anteriores cuando estén guardados":""}</p>
    <label class="af-field">Sector<select data-af-sector>${Object.entries(SECTORS).map(([id,s])=>`<option value="${id}" ${id===state.sector?"selected":""}>${esc(s.label)}</option>`).join("")}</select><small>Elige el sector para marcar sus indicadores y ajustar las referencias. Después puedes quitar o añadir indicadores.</small></label>
    <div class="af-cats">${CATEGORIES.map(cat=>{const items=INDICATORS.filter(i=>i.cat===cat.id),on=items.filter(i=>state.ids.includes(i.id)).length;return `<details class="af-cat" ${on?"open":""}><summary><label><input type="checkbox" data-af-cat="${cat.id}" ${on===items.length?"checked":""} ${on&&on<items.length?'data-partial="1"':""}><span>${cat.label}</span></label><em>${on}/${items.length}</em></summary>${items.map(i=>`<label class="af-ind"><input type="checkbox" data-af-ind="${i.id}" ${state.ids.includes(i.id)?"checked":""}><span>${esc(i.name)}</span></label>`).join("")}</details>`}).join("")}</div>
    <div class="af-side-actions"><button type="button" class="secondary-button" data-af-reset>Volver a los comentarios automáticos</button></div>`;
  side.querySelectorAll("[data-partial]").forEach(input=>input.indeterminate=true);
  side.querySelector("[data-af-period]").addEventListener("change",event=>{state.selected=state.periods.find(p=>p.key===event.target.value);renderPreview(shell)});
  side.querySelector("[data-af-sector]").addEventListener("change",event=>{state.sector=event.target.value;state.ids=SECTORS[state.sector].ids.slice();saveConfig();renderSide(shell);renderPreview(shell)});
  side.querySelectorAll("[data-af-cat]").forEach(box=>box.addEventListener("change",()=>{const ids=INDICATORS.filter(i=>i.cat===box.dataset.afCat).map(i=>i.id);state.ids=box.checked?[...new Set([...state.ids,...ids])]:state.ids.filter(id=>!ids.includes(id));state.ids=ALL.filter(id=>state.ids.includes(id));saveConfig();renderSide(shell);renderPreview(shell)}));
  side.querySelectorAll("[data-af-ind]").forEach(box=>box.addEventListener("change",()=>{state.ids=box.checked?ALL.filter(id=>state.ids.includes(id)||id===box.dataset.afInd):state.ids.filter(id=>id!==box.dataset.afInd);saveConfig();renderSide(shell);renderPreview(shell)}));
  side.querySelector("[data-af-reset]").addEventListener("click",async()=>{
    const ok=await appConfirm({eyebrow:"COMENTARIOS",title:"¿Volver a los comentarios automáticos?",message:`Se perderán los cambios hechos a mano en los comentarios del ${state.selected.long}.`,ok:"Volver a los automáticos"});if(!ok)return;
    const all={...(state.config.comentarios||{})};delete all[state.selected.key];state.config.comentarios=all;saveConfig();renderPreview(shell);
  });
}
function renderPreview(shell){
  const preview=shell.querySelector("[data-af-preview]");
  preview.innerHTML=`<p class="af-preview-hint">Vista previa del PDF. Los comentarios se pueden retocar pinchando en ellos; se guardan solos.</p><div class="af-pages" data-af-pages>${buildPages(state)}</div>`;
  preview.querySelectorAll("[data-af-comment]").forEach(box=>box.addEventListener("blur",()=>{
    const all={...(state.config.comentarios||{})},key=state.selected.key;all[key]={...(all[key]||{}),[box.dataset.afComment]:box.innerText.trim()};
    state.config.comentarios=all;saveConfig();
  }));
}
let pdfLoader=null;
function loadPdfLibrary(){
  if(window.html2pdf)return Promise.resolve();
  pdfLoader||=new Promise((resolve,reject)=>{const script=document.createElement("script");script.src="/vendor/html2pdf.bundle.min.js?v=0.10.2";script.onload=resolve;script.onerror=()=>reject(new Error("No se pudo cargar el generador de PDF."));document.head.append(script)});
  return pdfLoader;
}
async function downloadPdf(button){
  const label=button.textContent;button.disabled=true;button.textContent="Generando PDF…";
  const holder=document.createElement("div");holder.className="af-print-holder";
  try{
    await loadPdfLibrary();
    // Se genera con los comentarios tal como están (sin marcas de edición)
    state.editing=false;holder.innerHTML=buildPages(state);state.editing=true;
    document.body.append(holder);
    await Promise.all([...holder.querySelectorAll("img")].map(img=>img.complete?null:new Promise(resolve=>{img.onload=img.onerror=resolve})));
    const pages=[...holder.querySelectorAll(".af-page")];
    const name=`ANALISIS FINANCIERO ${state.selected.q}T ${state.selected.year} ${String(state.data.empresa).toUpperCase().replace(/[\\/:*?"<>|.,]+/g," ").replace(/\s+/g," ").trim()}.pdf`;
    const options={margin:0,filename:name,image:{type:"jpeg",quality:.96},html2canvas:{scale:2,useCORS:true,backgroundColor:"#ffffff"},jsPDF:{unit:"mm",format:"a4",orientation:"portrait"}};
    let worker=window.html2pdf().set(options).from(pages[0]).toPdf();
    for(const page of pages.slice(1))worker=worker.get("pdf").then(pdf=>pdf.addPage()).from(page).toContainer().toCanvas().toPdf();
    await worker.save();
  }catch(error){appConfirm({title:"No se pudo generar el PDF",message:error.message||String(error),alertOnly:true})}
  finally{holder.remove();button.disabled=false;button.textContent=label}
}

// Botón en el apartado Clientes, junto a «Procesar facturas», al entrar en la carpeta de una empresa
let clientsCache=null,clientsCacheAt=0;
async function legalClientFor(folderName){
  if(!clientsCache||Date.now()-clientsCacheAt>60000){try{clientsCache=await getAllClientMetadata();clientsCacheAt=Date.now()}catch{clientsCache=clientsCache||[]}}
  // Se compara sin mayúsculas, tildes, puntos ni espacios: «Inmobilei 21, S.L» = «INMOBILEI 21, S.L.»
  const norm=value=>String(value||"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/[^a-z0-9]/g,"");
  const key=norm(folderName);if(!key)return null;
  const client=clientsCache.find(item=>[item.id,item.name,typeof clientIdentity==="function"?clientIdentity(item):""].some(value=>norm(value)===key));
  return client&&clientIsLegalEntity(client)?client:null;
}
let syncToken=0;
async function syncButton(){
  const anchor=document.querySelector("#openInvoiceProcessor"),title=document.querySelector("#folderName");if(!anchor||!title)return;
  let button=document.querySelector("#openFinancialAnalysis");
  if(!button){
    button=document.createElement("button");button.type="button";button.id="openFinancialAnalysis";button.className="upload-button af-open-button";button.hidden=true;button.textContent="📈 Análisis financiero";
    button.addEventListener("click",()=>{if(button.dataset.client)openFinancialAnalysis(button.dataset.client,button.dataset.name)});
    anchor.after(button);
  }
  const name=title.textContent,token=++syncToken,client=anchor.hidden?null:await legalClientFor(name);
  if(token!==syncToken)return;
  const hide=!client;if(button.hidden!==hide)button.hidden=hide;
  if(client){button.dataset.client=client.id||client.name;button.dataset.name=client.name||name}
}
let syncQueued=false;
new MutationObserver(()=>{if(syncQueued)return;syncQueued=true;requestAnimationFrame(()=>{syncQueued=false;syncButton()})}).observe(document.body,{subtree:true,childList:true,characterData:true});
window.FINANCIAL_INDICATORS=INDICATORS;
})();
