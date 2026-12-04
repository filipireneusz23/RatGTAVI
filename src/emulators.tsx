import {Box,Cpu,Feather,FolderOpen,Gamepad2,Layers3} from 'lucide-react';
import type {Status,Slot} from './main';

const icons=[Gamepad2,Cpu,Feather,Layers3,Box];
type Props={
  status:Status;
  locked:boolean;
  choose?:(id:string)=>void;
  select?:(id:string)=>void;
  remove?:(id:string)=>void;
  importEngine?:(slot:Slot)=>void;
  configure?:(id:string)=>void;
  openFolder?:(id:string)=>void;
  docs?:(id:string)=>void;
};
export function EmulatorCards({status,locked,choose,select,remove,importEngine,configure,openFolder,docs}:Props){
  return <div className="emulator-grid">{status.slots.map((slot,index)=>{
    const Icon=icons[index]??Box;
    const engine=status.state.engines[slot.id];
    const accessible=status.installed[slot.id]?.accessible;
    const active=Boolean(accessible&&status.state.selected===slot.id);
    return <article key={slot.id} className={'panel emulator-card'+(active?' emulator-active':'')}>
      <div className="heading"><span className="engineicon"><Icon size={23}/></span>{active&&<span className="chip">Emulador activo</span>}</div>
      <div><h2>{slot.name}</h2><p className="sub">{slot.note}</p></div>
      {choose?<><p className="sub">{slot.requirements}</p><button className="primary" onClick={()=>choose(slot.id)}>Elegir {slot.name}</button></>:<>
        <dl><div><dt>Estado</dt><dd>{!engine?'No importado':accessible?'Importado':'Importado · archivos no disponibles'}</dd></div>
        {engine?.version&&<div><dt>Versión</dt><dd>{engine.version}</dd></div>}</dl>
        <div className="actions wrap emulator-actions">
          <button disabled={!slot.source} onClick={()=>docs?.(slot.id)}>GitHub</button>
          {(!accessible||!engine)&&<button className="primary" disabled={locked} onClick={()=>importEngine?.(slot)}><FolderOpen size={16}/> Importar</button>}
          {engine&&<button disabled={locked} onClick={()=>configure?.(slot.id)}>Configurar</button>}
          {accessible&&!active&&<button className="primary" disabled={locked} onClick={()=>select?.(slot.id)}>Seleccionar</button>}
        </div>
        <details className="emulator-details"><summary>{engine?'Más información y acciones':'Requisitos y compatibilidad'}</summary>
          <p className="sub">{slot.requirements}</p>
          {engine&&<div className="actions wrap">
            <button disabled={!accessible} onClick={()=>openFolder?.(slot.id)}>Abrir carpeta</button>
            <button disabled={locked} onClick={()=>remove?.(slot.id)}>Quitar del launcher</button>
          </div>}
        </details>
        {!slot.source&&<small>Sin repositorio público verificable.</small>}
      </>}
    </article>;
  })}</div>;
}

export function ImportInstructions({compressed=false}:{compressed?:boolean}){
  return <div className="import-instructions">
    <p>{compressed?'Encontramos archivos comprimidos. ':'Si descargaste un ZIP, '}haz clic derecho sobre el archivo y elige <strong>Extraer todo</strong>. Después selecciona la carpeta extraída que contiene el ejecutable o script de inicio.</p>
    <pre aria-label="Ejemplo de estructura tras extraer el ZIP">{'Descargas\n└── Emulador  ← selecciona esta carpeta\n    └── Emulador\n        └── archivo de inicio (.exe, .cmd o .bat)'}</pre>
  </div>;
}
