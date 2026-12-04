import {BookOpen, Box, Cpu, Feather, FolderOpen, Gamepad2, Layers3} from 'lucide-react';
import type {Status, Slot} from './main';

export type Catalog = Record<string, string | null>;
export type EmulatorOperation = {id:string; phase:'checking'|'downloading'|'installing'};
type Props = {
  status:Status;
  catalog?:Catalog;
  catalogMessage:string;
  operation:EmulatorOperation|null;
  progress:number|null;
  locked:boolean;
  install:(id:string)=>void;
  select:(id:string)=>void;
  remove:(id:string, managed:boolean)=>void;
  importEngine:(slot:Slot)=>void;
  advanced:(slot:Slot)=>void;
  docs:(id:string)=>void;
};

const icons = [Gamepad2,Cpu,Feather,Layers3,Box];
const operationLabels = {checking:'Consultando…',downloading:'Descargando...',installing:'Instalando...'};

function hasUpdate(candidate:string, current:string) {
  const parse = (value:string)=>/^v?(\d+)\.(\d+)\.(\d+)$/i.exec(value)?.slice(1).map(Number);
  const old = parse(current);
  const next = parse(candidate);
  if (!old || !next) return false;
  const index = next.findIndex((part,i)=>part!==old[i]);
  return index!==-1 && next[index]>old[index];
}

export function EmulatorCards({status,catalog,catalogMessage,operation,progress,locked,install,select,remove,importEngine,advanced,docs}:Props){
  return <div className="emulator-grid">{status.slots.map((slot,index)=>{
    const Icon = icons[index] ?? Box;
    const engine = status.state.engines[slot.id];
    const installed = status.installed[slot.id];
    const active = Boolean(installed?.accessible && status.state.selected===slot.id);
    const phase = operation?.id===slot.id ? operation.phase : null;
    const candidate = catalog?.[slot.id];
    const upgradable = Boolean(candidate && engine && installed?.managed && hasUpdate(candidate,engine.version));
    const repairable=Boolean(candidate&&installed?.managed&&!installed.accessible&&candidate===engine?.version);
    const availability = slot.id==='didgori'
      ? catalogMessage || (!catalog ? 'Consultando publicaciones…' : 'Didgori no publica un paquete estable de Windows con SHA-256 verificable.')
      : slot.note;
    return <article key={slot.id} className={'panel emulator-card'+(active?' emulator-active':'')}>
      <div className="heading"><span className="engineicon"><Icon size={23}/></span>{active&&<span className="chip">Emulador activo</span>}</div>
      <div><h2>{slot.name}</h2><p className="sub">{slot.note}</p></div>
      <dl>
        <div><dt>Instalación</dt><dd>{!engine?'Sin instalar':!installed?.accessible?'Archivos de inicio ausentes':installed.managed?'Gestionada por RatGTAVI':'Externa'}</dd></div>
        {engine&&<div><dt>Versión</dt><dd>{engine.version||'Desconocida'}</dd></div>}
        <div><dt>Compatibilidad</dt><dd>{engine?.type==='manual'?'Requiere revisión manual':slot.id==='didgori'?'Experimental en Windows':'Sin verificar'}</dd></div>
      </dl>
      {phase&&<div className="emulator-progress" role="status"><span>{operationLabels[phase]} {progress!==null&&phase!=='checking'&&progress+' %'}</span>
        {phase!=='checking'&&<progress aria-label={operationLabels[phase]} value={progress??undefined} max={100}/>}</div>}
      {!engine&&!candidate&&!phase&&<p className="emulator-unavailable">{slot.id==='didgori'&&!catalog&&!catalogMessage?'Consultando publicaciones…':'Instalación automática no disponible'}</p>}
      <div className="actions wrap emulator-actions">
        {((!engine&&candidate)||upgradable||repairable)&&<button className="primary" disabled={locked} onClick={()=>install(slot.id)}>{phase?operationLabels[phase]:upgradable?'Actualizar':repairable?'Reparar instalación':'Instalar'}</button>}
        {installed?.accessible&&!active&&<button className="primary" disabled={locked} onClick={()=>select(slot.id)}>Seleccionar</button>}
        {engine&&<button disabled={locked} onClick={()=>remove(slot.id,Boolean(installed?.managed))}>{installed?.managed?'Desinstalar':'Quitar de RatGTAVI'}</button>}
        {!installed?.managed&&<button disabled={locked} onClick={()=>importEngine(slot)}><FolderOpen size={16}/> Importar emulador existente</button>}
      </div>
      <details className="emulator-details"><summary>Más información</summary>
        {slot.id==='didgori'&&<p className="sub">{candidate?'Versión publicada '+candidate:availability}</p>}
        {installed?.managed&&<p className="sub">RatGTAVI administra los archivos de esta instalación.</p>}
        {engine&&!installed?.managed&&<p className="sub">Quitar el registro conserva los archivos. Las actualizaciones de una instalación externa se gestionan manualmente.</p>}
        <div className="actions wrap">
          {slot.id!=='didgori-lite'&&<button onClick={()=>docs(slot.id)}><BookOpen size={16}/> Documentación</button>}
          {!installed?.managed&&<button disabled={locked} onClick={()=>advanced(slot)}>Opciones avanzadas</button>}
        </div>
      </details>
    </article>;
  })}</div>;
}
