import React,{useEffect,useState} from 'react';
import {ArrowLeft,ArrowRight,Check,Cpu,FolderOpen,HardDrive,Layers3,MemoryStick,Monitor} from 'lucide-react';
import {Logo} from './identity';
import type {Engine,Hardware,Slot,Status,Health} from './main';

type CheckResult={ok:boolean;detail:string;free?:number};
type Dependencies={kind:'installed'|'optional'|'manual'|'pending';detail:string};
const steps=['Bienvenida','Archivos del juego','Tu ordenador','Motor de ejecución','Dependencias','Gráficos','Resumen'];
const gib=(n:number|undefined)=>n===undefined?'Sin datos':new Intl.NumberFormat('es-ES',{maximumFractionDigits:1}).format(n/1024**3)+' GiB';

export function GraphicsChoice({engine,onChange}:{engine?:Engine;onChange:(value:string)=>void}){
  return engine?.type==='native'?<>
    <div className="settingrow"><div><strong>Rendimiento · Lite</strong><small>Perfil de memoria reducida documentado para Didgori.</small></div><span className="chip">Series S</span></div>
    <div className="settingrow"><div><strong>Salida de vídeo</strong><small>La salida de 720p utiliza NVIDIA Streamline. Si faltan componentes, se utiliza 1080p.</small></div>
    <select aria-label="Salida de vídeo" value={engine.graphics} onChange={event=>onChange(event.target.value)}><option value="lite">720p con DLSS Calidad si está disponible</option><option value="base">1080p sin DLSS</option></select></div>
  </>:<p className="sub">El motor seleccionado no declara opciones gráficas que RatGTAVI pueda aplicar.</p>;
}

type Props={
  installMotor:()=>void; health?:Health; status:Status; hardware?:Hardware; progress:number|null; cancellable:boolean; running:boolean;
  call:<T>(action:string,payload?:unknown)=>Promise<T>;
  step:(action:number|'skip'|'finish',launch?:boolean)=>void;
  choose:(kind:'game'|'enginesRoot')=>void;
  recommended:()=>void;
  importEngine:(slot:Slot)=>void;
  selectEngine:(id:string)=>void;
  docs:(id:string)=>void;
  checkHardware:()=>void;
  install:()=>Promise<unknown>;
  cancel:()=>void;
  graphics:(value:string)=>void;
};
export function Wizard({status,hardware,progress,cancellable,running,call,step,choose,recommended,importEngine,selectEngine,docs,checkHardware,install,cancel,graphics,installMotor,health}:Props){
  const {state,wizard}=status;
  const engine=state.engines[state.selected];
  const [game,setGame]=useState<CheckResult>();
  const [folder,setFolder]=useState<CheckResult>();
  const [dependencies,setDependencies]=useState<Dependencies>();
  const [ready,setReady]=useState<{ok:boolean;notices:string[]}>();
  const [recheck,setRecheck]=useState(0);

  useEffect(()=>{
    let current=true;
    function inspect<T>(action:string,set:(result:T)=>void,failed:(message:string)=>T){
      void call<T>(action).then(result=>{if(current)set(result);})
        .catch(error=>{if(current)set(failed(error.message));});
    }
    const failure=(detail:string)=>({ok:false,detail});
    if([2,7].includes(wizard.step)){
      setGame(undefined);
      inspect('gameCheck',setGame,failure);
    }
    if([4,7].includes(wizard.step)){
      setFolder(undefined);
      inspect('folderCheck',setFolder,failure);
    }
    if([5,7].includes(wizard.step)){
      setDependencies(undefined);
      inspect<Dependencies>('dependencies',setDependencies,detail=>({kind:'pending',detail}));
    }
    if(wizard.step===7){
      setReady(undefined);
      inspect('diagnose',setReady,message=>({ok:false,notices:[message]}));
    }
    return ()=>{current=false;};
  },[wizard.step,state.game,state.enginesRoot,state.selected,engine,recheck]);

  const integrated=status.slots.filter(slot=>slot.id==='didgori'||state.engines[slot.id]);
  const active=status.slots.find(slot=>slot.id===state.selected);
  const dependencyLabels={installed:'Instalado',optional:'No requerido para 1080p',manual:'Verificación manual',pending:'Pendiente'};
  const complete=Boolean(health?.ready&&game?.ok&&folder?.ok&&ready?.ok&&dependencies&&dependencies.kind!=='pending');
  const nextDisabled=(wizard.step===2&&!game?.ok)||(wizard.step===4&&(!folder?.ok||!engine));
  return <div className="wizard">
    <div className="wizard-top"><strong>Paso {wizard.step} de {steps.length}</strong><span>{steps[wizard.step-1]}</span></div>
    <progress aria-label="Progreso del asistente" value={wizard.step} max={steps.length}/>
    <section className="panel wizard-panel" key={wizard.step}>
    {wizard.step===1&&<div className="welcome"><Logo/><h1>Bienvenido a RatGTAVI</h1><p>Configura tu launcher en unos sencillos pasos y prepárate para jugar sin complicaciones.</p>
      <p className="sub">Gestiona motores de ejecución, configura gráficos, instala dependencias y ejecuta el juego desde una única aplicación.</p></div>}
    {wizard.step===2&&<><h1>Archivos del juego</h1><p className="sub">Selecciona la carpeta donde tienes almacenados los archivos de GTA VI. No selecciones la carpeta del launcher ni la del motor de ejecución.</p>
      <div className="settingrow"><div><strong>Carpeta del juego</strong><small>{state.game||'Ejemplo: D:\\Juegos\\GTA VI'}</small></div><button onClick={()=>choose('game')}><FolderOpen size={16}/> Examinar carpeta</button></div>
      <div role="status" className={'message '+(game?.ok?'valid':game?'error':'')}>{game?.ok&&<Check size={18}/>} {game?.detail||'Comprobando la carpeta…'}</div></>}
    {wizard.step===3&&<><div className="heading"><h1>Tu ordenador</h1><button onClick={checkHardware}>Detectar de nuevo</button></div>
      {hardware?<div className="hardware-grid">
      <div><Cpu/><strong>Procesador</strong><span>{hardware.cpu} · {hardware.cores} núcleos</span></div>
      {hardware.gpu.length?hardware.gpu.map((gpu,i)=><div key={i}><Monitor/><strong>{gpu.name}</strong><span>VRAM {gpu.vram?gib(gpu.vram*1024**2):'sin datos'} · Controlador {gpu.driver||'sin datos'}</span></div>):<div><Monitor/><strong>Tarjeta gráfica</strong><span>Sin datos</span></div>}
      <div><MemoryStick/><strong>Memoria RAM</strong><span>{gib(hardware.ram)} instalada · {gib(hardware.available)} disponible</span></div>
      <div><Monitor/><strong>Sistema operativo</strong><span>{hardware.os}</span></div>
      <div><HardDrive/><strong>Almacenamiento</strong>{hardware.disks.map(disk=><span key={disk.name}>{gib(disk.free??undefined)} · {disk.name}</span>)}</div>
      </div>:<p className="sub">Sin resultados de hardware. Puedes volver a iniciar la detección.</p>}
      <p className="sub">Didgori documenta un perfil de memoria reducida probado en un equipo concreto. La detección no garantiza compatibilidad ni rendimiento.</p></>}
    {wizard.step===4&&<><h1>Motor de ejecución</h1><p className="sub">Selecciona un motor integrado o una instalación manual que ya hayas importado.</p>
      <div className="settingrow"><div><strong>Carpeta de motores</strong><small>{state.enginesRoot||'Carpeta sin seleccionar'}</small></div><div className="actions wrap"><button onClick={()=>choose('enginesRoot')}>Seleccionar o crear carpeta</button><button onClick={recommended}>Usar ubicación recomendada</button></div></div>
      <div role="status" className={'message '+(folder?.ok?'valid':folder?'error':'')}>{folder?.detail||'Comprobando permisos…'} {folder?.free!==undefined&&gib(folder.free)+' disponibles.'}</div>
      {integrated.map(slot=>{const installed=state.engines[slot.id];return <div className="settingrow" key={slot.id}><div>
        <strong>{slot.name}{slot.id===state.selected?' · Seleccionado':''}</strong>
        <small>{installed?'Importado · '+(installed.version||'Versión sin indicar'):'Sin importar'}</small>
        <small>{slot.id==='didgori'?'Experimental para Windows. Perfil Lite documentado para memoria reducida. DLSS requiere NVIDIA Streamline. Su repositorio público no ofrecía un ZIP verificable al preparar esta versión.':slot.note}</small>
      </div><div className="actions wrap"><button onClick={()=>importEngine(slot)}>Importar carpeta</button>{slot.id!==state.selected&&<button onClick={()=>selectEngine(slot.id)}>Seleccionar</button>}{slot.id==='didgori'&&<><button onClick={installMotor}>Instalar</button><button onClick={()=>docs(slot.id)}>Requisitos</button></>}</div></div>;})}
      <label className="manual-engine">Importar otro motor existente <select aria-label="Otro motor" value="" onChange={event=>{const slot=status.slots.find(item=>item.id===event.target.value);if(slot)importEngine(slot);}}><option value="">Elegir motor…</option>{status.slots.filter(slot=>slot.id!=='didgori'&&!state.engines[slot.id]).map(slot=><option key={slot.id} value={slot.id}>{slot.name}</option>)}</select></label></>}
    {wizard.step===5&&<><h1>Dependencias</h1><p className="sub">{active?.name||'Motor sin seleccionar'}</p>
      <div className="settingrow"><div><strong>{engine?.type==='native'?'NVIDIA Streamline (DLSS)':'Dependencias del motor'}</strong><small>{dependencies?.detail||'Comprobando componentes…'}</small></div><span className="chip">{dependencies?dependencyLabels[dependencies.kind]:'Comprobando'}</span></div>
      {(engine?.type==='native'||engine?.type==='lite-script')&&dependencies?.kind==='optional'&&<button disabled={progress!==null} onClick={async()=>{await install();setRecheck(n=>n+1);}}>Instalar NVIDIA Streamline</button>}
      {cancellable&&<button onClick={cancel}>Cancelar descarga</button>}</>}
    {wizard.step===6&&<><h1>Configuración gráfica</h1><p className="sub">{active?.name||'Motor sin seleccionar'}</p><GraphicsChoice engine={engine} onChange={graphics}/></>}
    {wizard.step===7&&<><h1>{complete?'¡RatGTAVI está configurado!':'Revisa la configuración'}</h1>
      <ul className="checklist">
        <li className={game?.ok?'valid':''}>Archivos del juego · {game?.detail||'Comprobando…'}</li>
        <li className={folder?.ok?'valid':''}>Carpeta de motores · {folder?.detail||'Comprobando…'}</li>
        <li className={ready?.ok?'valid':''}>Motor · {ready?.ok?'Ejecutable verificado':ready?.notices.join(' ')||'Comprobando…'}</li>
        <li>Dependencias · {dependencies?dependencyLabels[dependencies.kind]:'Comprobando…'}</li>
        <li>Configuración gráfica · {engine?.type==='native'?(engine.graphics==='base'?'1080p sin DLSS':'Lite con salida adaptativa'):'Según el motor'}</li>
      </ul>
      {complete&&ready?.notices.length?<p className="sub">{ready.notices.join(' ')}</p>:null}
      {health?.items.filter(item=>item.blocking).map(item=><p key={item.id} className="message error">{item.message}</p>)}
      {!complete&&<p className="sub">Vuelve al paso pendiente o guarda el progreso para continuar después.</p>}</>}
    <footer className="wizard-actions"><div className="actions wrap">
      {wizard.step>1&&<button onClick={()=>step(wizard.step-1)}><ArrowLeft size={16}/> Atrás</button>}
      {wizard.step<7&&<button onClick={()=>step('skip')}>Omitir por ahora</button>}
    </div><div className="actions wrap">
      {wizard.step<7?<button className="primary" disabled={nextDisabled} onClick={()=>step(wizard.step+1)}>{wizard.step===1?'Comenzar configuración':'Continuar'} <ArrowRight size={16}/></button>:<>
      <button onClick={()=>step(complete?'finish':'skip')}>Ir al launcher</button><button className="primary" disabled={!complete||running} onClick={()=>step('finish',true)}>Iniciar GTA VI</button></>}
    </div></footer>
    </section>
  </div>;
}
