import React,{useEffect,useState} from 'react';
import {FolderOpen} from 'lucide-react';
import type {Engine,Hardware,Slot} from './main';

export type Configuration={dependency:{kind:'installed'|'optional'|'missing'|'manual'|'pending';detail:string};game:{ok:boolean;detail:string;folder?:string};bindings:boolean;ready:boolean};
export function GraphicsChoice({engine,settings,hardware,value,onChange,disabled}:{
  engine:Engine;settings?:Configuration;hardware?:Hardware;value:string;onChange:(value:string)=>void;disabled:boolean;
}){
  if(engine.type!=='native')return <p className="sub">{engine.type==='lite-script'?'Play-Lite.cmd administra sus propios ajustes.':'Esta distribución importada no declara ajustes gráficos que RatGTAVI pueda aplicar.'}</p>;
  const stream= settings?.dependency.kind==='installed';
  const fallback=value!=='base'&&!stream;
  return <>
    <div className="settingrow"><div><strong>Perfil Lite de memoria reducida</strong><small>La documentación describe una prueba con 16 GB de RAM y una RTX 2060 de 6 GB. El rendimiento depende del equipo y de la compilación.</small>
      {hardware&&<small>Tu equipo: {Math.round(hardware.ram/1024**3)} GB de RAM · {hardware.gpu.map(gpu=>gpu.name+(gpu.vram?' ('+Math.round(gpu.vram/1024)+' GB)':'')).join(', ')||'GPU sin identificar'}</small>}
    </div></div>
    <div className="settingrow"><div><strong>Salida de vídeo</strong><small>{fallback?'Se usará 1080p sin DLSS mientras falte NVIDIA Streamline.':'Calidad prioriza la nitidez y Rendimiento reduce la resolución interna. 1080p funciona sin DLSS.'}</small></div>
      <select aria-label="Salida de vídeo" disabled={disabled} value={fallback?'base':value} onChange={event=>onChange(event.target.value)}>
        <option value="base">1080p sin DLSS</option>
        {stream&&<><option value="lite">720p con DLSS Calidad</option><option value="lite-performance">720p con DLSS Rendimiento</option></>}
      </select>
    </div>
  </>;
}

type Props={
  slot:Slot;engine:Engine;settings?:Configuration;hardware?:Hardware;locked:boolean;
  call:(action:string,data?:unknown)=>Promise<unknown>;
  save:(value:string,launch?:boolean)=>void;advanced:()=>void;operationPanel?:React.ReactNode;
};
export function EmulatorSettings({slot,engine,settings,hardware,locked,call,save,advanced,operationPanel}:Props){
  const [value,setValue]=useState(engine.graphics);
  useEffect(()=>setValue(engine.graphics),[engine.graphics]);
  const native=engine.type==='native';
  return <>
    <h1>Configurar {slot.name}</h1>
    <section className="panel"><h2>Pantalla y gráficos</h2>
      <GraphicsChoice engine={engine} settings={settings} hardware={hardware} value={value} onChange={setValue} disabled={locked}/>
    </section>
    <section className="panel"><h2>Carpetas y dependencias</h2>
      <div className="settingrow"><div><strong>Carpeta del juego</strong><small>{settings?.game.folder||'Sin configurar'}{!engine.game&&' · Ruta general'}</small><small>{settings?.game.detail}</small></div>
        <div className="actions wrap"><button disabled={locked} onClick={()=>void call('pickGame',slot.id)}>Elegir carpeta</button>{engine.game&&<button disabled={locked} onClick={()=>void call('defaultGame',slot.id)}>Usar ruta general</button>}</div>
      </div>
      <div className="settingrow"><div><strong>Carpeta del emulador</strong><small>{engine.folder}</small></div><button onClick={()=>void call('openFolder',slot.id)}><FolderOpen size={16}/> Abrir carpeta</button></div>
      <div className="settingrow"><div><strong>Dependencias</strong><small>{settings?.dependency.detail||'Comprobando…'}</small></div>
        {settings?.dependency.kind==='optional'&&<div className="actions wrap"><button disabled={locked} onClick={()=>void call('installNvidia',slot.id)}>Instalar NVIDIA Streamline</button><button onClick={()=>void call('nvidia')}>Fuente oficial</button></div>}
      </div>
      {settings?.bindings&&<button onClick={()=>void call('openBindings',slot.id)}>Editar controles en bindings.ini</button>}
    </section>
    {native&&<section className="panel"><h2>Rendimiento</h2><p className="sub">La caché de shaders y pipelines se guarda por emulador.</p><div className="actions wrap">
      <button disabled={locked||!settings?.game.ok} onClick={()=>void call('launch',{id:slot.id,mode:'shaders'})}>Traducir shaders</button>
      <button disabled={locked||!settings?.game.ok} onClick={()=>void call('launch',{id:slot.id,mode:'warm'})}>Compilar pipelines</button>
      <button disabled={locked} onClick={()=>void call('cache',slot.id)}>Limpiar caché</button>
    </div>{operationPanel}</section>}
    <div className="actions wrap">
      {native&&<><button disabled={locked||!['base','lite','lite-performance'].includes(value)} onClick={()=>save(value)}>Guardar configuración</button><button disabled={locked} onClick={()=>void call('restore',slot.id)}>Restaurar valores predeterminados</button></>}
      <button className="primary" disabled={locked||!settings?.ready} onClick={()=>save(value,true)}>Iniciar con esta configuración</button>
      <button disabled={locked} onClick={advanced}>Opciones avanzadas</button>
    </div>
  </>;
}
