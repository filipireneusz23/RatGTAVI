import {useEffect,useState} from 'react';
import {Activity,AlertTriangle,CheckCircle2,CircleX,Terminal,Trash2,X} from 'lucide-react';

export type Operation={
  id:string;engine:string;kind:'shaders'|'warm'|'cache';status:'running'|'success'|'warning'|'error'|'cancelled';
  startedAt:number;endedAt?:number;phase?:'processing'|'scanning'|'moving';cancellable?:boolean;
  warnings:number;errors:number;failed?:number;refused?:number;activity?:string;message?:string;
  done?:number;processed?:number;total?:number;sampleSeconds?:number;
  scanned?:number;scannedBytes?:number;removedBytes?:number;
};
const titles={shaders:'Traducción de shaders',warm:'Compilación de pipelines',cache:'Limpieza de caché'};
const endings={success:'Operación completada',warning:'Completada con advertencias',error:'Error durante la operación',cancelled:'Operación cancelada'};
const number=new Intl.NumberFormat('es-ES');
const rate=new Intl.NumberFormat('es-ES',{maximumFractionDigits:1});
function duration(seconds:number){
  const value=Math.max(0,Math.floor(seconds));
  return [value>=3600&&Math.floor(value/3600)+' h',value>=60&&Math.floor(value/60)%60+' min',value%60+' s'].filter(Boolean).join(' ');
}
function size(bytes:number){
  const unit=Math.min(3,Math.max(0,Math.floor(Math.log(Math.max(bytes,1))/Math.log(1024))));
  return rate.format(bytes/1024**unit)+' '+['B','KiB','MiB','GiB'][unit];
}
export function PerformancePanel({operation,engine,cancel,openLogs,dismiss}:{
  operation:Operation;engine:string;cancel:()=>void;openLogs:()=>void;dismiss:()=>void;
}){
  const [now,setNow]=useState(Date.now);
  const active=operation.status==='running';
  useEffect(()=>{
    if(!active)return;
    setNow(Date.now());
    const clock=setInterval(()=>setNow(Date.now()),1000);
    return ()=>clearInterval(clock);
  },[active,operation.id]);
  const {kind,total,phase}=operation;
  const processed=kind==='warm'?operation.processed:operation.done;
  const known=total!==undefined&&processed!==undefined;
  const percent=known?(total===0?100:Math.min(100,Math.floor(processed/total*100))):undefined;
  const elapsed=((operation.endedAt??now)-operation.startedAt)/1000;
  const sample=operation.sampleSeconds;
  const speed=sample&&processed?processed/sample:undefined;
  const remaining=known?Math.max(0,total-processed):undefined;
  const estimate=speed&&remaining!==undefined?remaining/speed:undefined;
  const Icon=operation.status==='success'?CheckCircle2:operation.status==='warning'?AlertTriangle:operation.status==='error'?CircleX:kind==='cache'?Trash2:Activity;
  const stage=phase==='scanning'?'Contando los archivos':phase==='moving'?'Enviando la caché a la papelera':phase==='processing'?'En ejecución':'Preparando la operación';
  const unit=kind==='warm'?'Pipelines':kind==='shaders'?'Shaders':'Archivos';
  return <section className={'panel performance-panel operation-'+operation.status} aria-label={titles[kind]}>
    <div className="heading">
      <div className="performance-title"><Icon size={20}/><div><h3>{titles[kind]}</h3><small>{engine}</small></div></div>
      {!active&&<button aria-label="Cerrar resultado" onClick={dismiss}><X size={15}/></button>}
    </div>
    <div className="performance-state"><strong role="status">{operation.status==='running'?stage:endings[operation.status]}</strong>{percent!==undefined&&<span>{percent} %</span>}</div>
    {(active||known)&&<progress aria-label={'Progreso de '+titles[kind].toLowerCase()} max={100} value={percent}/>}
    <dl className="performance-detail">
      {operation.scanned!==undefined&&phase==='scanning'&&<div><dt>Archivos encontrados</dt><dd>{number.format(operation.scanned)} · {size(operation.scannedBytes??0)}</dd></div>}
      {kind==='warm'&&processed!==undefined&&<div><dt>Pipelines procesados</dt><dd>{number.format(processed)}{total!==undefined?' / '+number.format(total):''}</dd></div>}
      {operation.done!==undefined&&<div><dt>{kind==='warm'?'Pipelines compilados':kind==='shaders'?'Shaders en caché':'Archivos retirados'}</dt><dd>{number.format(operation.done)}{kind==='cache'&&total!==undefined?' / '+number.format(total):''}</dd></div>}
      {remaining!==undefined&&<div><dt>{unit} pendientes</dt><dd>{number.format(remaining)}</dd></div>}
      {speed!==undefined&&kind==='shaders'&&<div><dt>Velocidad media</dt><dd>{rate.format(speed)} shaders/s</dd></div>}
      <div><dt>Tiempo transcurrido</dt><dd>{duration(elapsed)}</dd></div>
      {active&&<div><dt>Tiempo restante estimado</dt><dd>{estimate!==undefined?duration(estimate):known&&processed===0?'Calculando…':'Desconocido'}</dd></div>}
      {operation.removedBytes!==undefined&&<div><dt>Retirado de la caché</dt><dd>{size(operation.removedBytes)}</dd></div>}
      {operation.failed!==undefined&&<div><dt>{kind==='warm'?'Procesos de compilación fallidos':'Shaders que no se pudieron traducir'}</dt><dd>{number.format(operation.failed)}</dd></div>}
      {!!operation.refused&&<div><dt>Pipelines sin variante compatible</dt><dd>{number.format(operation.refused)}</dd></div>}
      {!!operation.errors&&<div><dt>Mensajes de error</dt><dd>{number.format(operation.errors)}</dd></div>}
      {!!operation.warnings&&<div><dt>Avisos de salida</dt><dd>{number.format(operation.warnings)}</dd></div>}
    </dl>
    {operation.message&&<p className="sub">{operation.message}</p>}
    {operation.activity&&<p className="performance-activity">{operation.activity}</p>}
    <div className="actions wrap">
      {active&&operation.cancellable&&<button onClick={cancel}>Cancelar limpieza</button>}
      <button onClick={openLogs}><Terminal size={15}/> Ver registros</button>
    </div>
  </section>;
}
