import React,{useEffect,useRef,useState} from 'react';
import {createRoot} from 'react-dom/client';
import {Activity,ArrowDownToLine,ArrowRight,Check,CircleHelp,Cpu,FolderOpen,Gamepad2,House,Layers3,Maximize2,MemoryStick,Minus,Monitor,Play,Settings,SlidersHorizontal,Square,Terminal,X} from 'lucide-react';
import './style.css';
import {UpdateBanner,UpdateSettings,type UpdateStatus} from './updates';
import {developmentMessage,Logo,Splash,StageBadge} from './identity';
import {PerformancePanel,type Operation} from './performance';
import {Wizard,type WizardAction} from './wizard';
import {EmulatorSettings,type Configuration} from './emulator-settings';
import {EmulatorCards,ImportInstructions} from './emulators';

export type Engine={folder:string;game?:string;type:'native'|'manual'|'lite-script';entry:string;required:string[];args:string[];version:string;graphics:string};
type Config={setup:boolean;splash?:boolean;game:string;enginesRoot:string;selected:string;engines:Record<string,Engine>;banner:string;history:{date:string;engine:string;mode:string;code:number|null}[]};
export type Slot={id:string;name:string;note:string;requirements:string;source?:string};
type Log={time:string;level:string;message:string};
export type Hardware={cpu:string;cores:number;threads:number;gpu:{name:string;vram:number|null;driver:string|null}[];ram:number;available:number;os:string;disks:{name:string;free:number|null}[]};
export type Status={state:Config;slots:Slot[];installed:Record<string,{accessible:boolean}>;logs:Log[];running:boolean;operation?:Operation;version:string;wizard:{status:'pending'|'skipped'|'complete';step:number;choice?:string}};
type CheckItem={id:string;state:'ok'|'pending'|'error';message:string;step:number;blocking:boolean};
export type Health={ready:boolean;items:CheckItem[]};
type Scan={registered:false;folder:string;compressed:boolean;options:{folder:string;label:string;entry:string}[]};
type Imported={registered:true;folder:string;identified:boolean;entry:string;settings:string;dependencies:string};
type Update={operation?:Operation;updateStatus?:UpdateStatus;state?:Config;log?:Log;running?:boolean;progress?:number|null;cancellable?:boolean};
declare global {interface Window {vi:{call:(action:string,data?:unknown)=>Promise<{value?:unknown;error?:string}>;subscribe:(listener:(update:Update)=>void)=>()=>void}}}
const pages=[
  {id:'home',name:'Inicio',icon:House},{id:'engines',name:'Emuladores',icon:Layers3},
  {id:'graphics',name:'Gráficos',icon:SlidersHorizontal},{id:'diagnostics',name:'Estado del sistema',icon:Activity},
  {id:'logs',name:'Consola',icon:Terminal},{id:'settings',name:'Ajustes',icon:Settings},{id:'about',name:'Acerca de',icon:CircleHelp}
];
const date=(value:string)=>new Date(value).toLocaleString('es-ES');
const gb=(bytes:number|null|undefined)=>bytes==null?'Sin datos':new Intl.NumberFormat('es-ES',{maximumFractionDigits:1}).format(bytes/1024**3)+' GiB';
const lines=(text:string)=>text.split(/\r?\n/).filter(Boolean);
const banner=Object.values(import.meta.glob('./banner.jpg',{eager:true,query:'?url',import:'default'}))[0] as string|undefined;

function App(){
  const [status,setStatus]=useState<Status>();
  const [page,setPage]=useState('home');
  const [hw,setHw]=useState<Hardware>();
  const [problem,setProblem]=useState('');
  const [notice,setNotice]=useState('');
  const [running,setRunning]=useState(false);
  const [operation,setOperation]=useState<Operation>();
  const [dismissedOperation,setDismissedOperation]=useState('');
  const [logs,setLogs]=useState<Log[]>([]);
  const [diagnosis,setDiagnosis]=useState<{ok:boolean;notices:string[]}>();
  const [configuredId,setConfiguredId]=useState('');
  const [settings,setSettings]=useState<{id:string;value:Configuration}>();
  const [imported,setImported]=useState<{id:string;value:Imported}>();
  const [libraryBusy,setLibraryBusy]=useState(false);
  const [progress,setProgress]=useState<number|null>(null);
  const [cancellable,setCancellable]=useState(false);
  const [splash,setSplash]=useState(()=>new URLSearchParams(location.search).get('presentation')!=='off');
  const [splashStage,setSplashStage]=useState(0);
  const [leaving,setLeaving]=useState(false);
  const [health,setHealth]=useState<Health>();
  const [scan,setScan]=useState<{result:Scan;slot:Slot}>();
  const [updateStatus,setUpdateStatus]=useState<UpdateStatus>();
  const [query,setQuery]=useState('');
  const [filter,setFilter]=useState('');
  const [follow,setFollow]=useState(true);
  const [editor,setEditor]=useState<Slot>();
  const [draft,setDraft]=useState({folder:'',entry:'',type:'manual',required:'',args:'',version:''});
  const end=useRef<HTMLDivElement>(null);

  async function call<T>(action:string,data?:unknown):Promise<T>{
    if(!window.vi)throw Error('Abre la aplicación de escritorio para continuar.');
    const result=await window.vi.call(action,data);
    if(result.error)throw Error(result.error);
    return result.value as T;
  }
  async function refresh(){
    const next=await call<Status>('status');
    setStatus(next);
    setHealth(await call<Health>('health'));
    setRunning(next.running);
    setLogs(next.logs);
  }
  async function act(task:()=>Promise<unknown>,success=''){
    setProblem('');setNotice('');
    try{await task(); if(success)setNotice(success);}
    catch(error){setProblem(error instanceof Error?error.message:String(error));}
  }
  const mutate=(action:string,data?:unknown)=>act(async()=>{await call(action,data);await refresh();});
  const readHardware=()=>act(async()=>setHw(await call<Hardware>('hardware')));

  useEffect(()=>{
    if(!window.vi){setSplash(false);setProblem('Abre la aplicación de escritorio para continuar.');return;}
    const unsubscribe=window.vi.subscribe(event=>{
      if(event.operation)setOperation(event.operation);
      if(event.state)setStatus(old=>old&&({...old,state:event.state!}));
      if(event.log)setLogs(old=>[...old.slice(-1999),event.log!]);
      if(event.running!==undefined)setRunning(event.running);
      if(event.progress!==undefined)setProgress(event.progress);
      if(event.cancellable!==undefined)setCancellable(event.cancellable);
      if(event.updateStatus)setUpdateStatus(event.updateStatus);
    });
    let active=true;
    const start=performance.now();
    async function initialize(){
      const initial=await call<Status>('status');
      if(!active)return;
      setStatus(initial);setLogs(initial.logs);setRunning(initial.running);
      setOperation(current=>current??initial.operation);
      setUpdateStatus(await call<UpdateStatus>('updateStatus'));
      if(initial.state.splash===false)setSplash(false);
      setSplashStage(1);
      try {
        const hardware=await call<Hardware>('startup');
        if(active)setHw(hardware);
      } catch(error) {
        if(active)setProblem(error instanceof Error?error.message:String(error));
      }
      if(!active)return;
      setSplashStage(2);
      setHealth(await call<Health>('health'));
      if(!active)return;
      setSplashStage(3);
      if(initial.state.splash!==false){
        await new Promise(resolve=>setTimeout(resolve,Math.max(0,2450-(performance.now()-start))));
        if(active)setLeaving(true);
        await new Promise(resolve=>setTimeout(resolve,330));
        if(active)setSplash(false);
      }
    }
    void initialize().catch(error=>{if(active){setSplash(false);setProblem(String(error.message||error));}});
    return ()=>{active=false;unsubscribe();};
  },[]);
  useEffect(()=>{if(follow&&page==='logs')end.current?.scrollIntoView({block:'end'});},[logs,follow,page]);

  const selected=status?.slots.find(slot=>slot.id===status.state.selected);
  const engine=selected&&status?.state.engines[selected.id];
  const last=status?.state.history.find(item=>item.mode==='run');
  const gpu=hw?.gpu.find(item=>item.vram)||hw?.gpu[0];
  const pathConfig=status?.state;
  const outstanding=health?.items.filter(item=>item.state!=='ok')||[];
  const isWizard=status?.wizard.status==='pending';
  useEffect(()=>{
    if(!window.vi||!status)return;
    const onFocus=()=>void refresh().catch(error=>setProblem(String(error.message||error)));
    window.addEventListener('focus',onFocus);
    return ()=>window.removeEventListener('focus',onFocus);
  },[Boolean(status)]);
  const settingsId=isWizard?(status?.wizard.choice||selected?.id):page==='emulator-settings'?configuredId:page==='graphics'?selected?.id:undefined;
  const settingsEngine=settingsId?status?.state.engines[settingsId]:undefined;
  const configuration=settings?.id===settingsId?settings?.value:undefined;
  useEffect(()=>{
    if(!settingsId||!settingsEngine)return;
    let valid=true;
    void call<Configuration>('emulatorSettings',settingsId).then(value=>{if(valid)setSettings({id:settingsId,value});})
      .catch(error=>{if(valid)setProblem(String(error.message||error));});
    return ()=>{valid=false;};
  },[settingsId,settingsEngine,status?.state.game,progress]);
  const locked=running||libraryBusy||progress!==null;
  const operate=(action:string,data?:unknown)=>act(async()=>{
    setLibraryBusy(true);
    try{
      const result=await call<unknown>(action,data);
      if(action==='forget'||action==='installNvidia')setNotice(typeof result==='string'?result:'');
    }finally{setLibraryBusy(false);await refresh();}
  });
  const choose=(which:'game'|'enginesRoot')=>act(async()=>{await call('pick',which);await refresh();setHw(await call<Hardware>('hardware'));});
  const openEditor=(slot:Slot)=>{
    const current=status?.state.engines[slot.id];
    setDraft({folder:current?.folder||'',entry:current?.entry||'',type:current?.type==='lite-script'?'manual':current?.type||(slot.id==='didgori'?'native':'manual'),required:current?.required.join('\n')||'',args:current?.args.join('\n')||'',version:current?.version||''});
    setEditor(slot);
  };
  async function completeImport(slot:Slot,result:Imported){
    setImported({id:slot.id,value:result});
    setScan(undefined);
    await refresh();
    setNotice(slot.name+' importado. '+result.dependencies);
  }
  const autoImport=(slot:Slot)=>act(async()=>{
    setLibraryBusy(true);
    try{
      const result=await call<Scan|Imported|undefined>('scanImport',slot.id);
      if(result?.registered)await completeImport(slot,result);
      else if(result)setScan({result,slot});
    }finally{setLibraryBusy(false);}
  });

  const resolveCheck=(item:CheckItem)=>{
    if(item.id==='engine'&&Object.values(status?.installed||{}).some(entry=>entry.accessible))nav('engines');
    else if(item.id==='entry'&&selected){setConfiguredId(selected.id);nav('engines');}
    else wizardAction({open:item.step});
  };
  const nav=(id:string)=>{setPage(id);setProblem('');setNotice('');};
  const run=(mode:string)=>act(async()=>{try{await call('launch',mode);}finally{setHealth(await call<Health>('health'));}});
  const wizardAction=(action:WizardAction,launch=false)=>act(async()=>{
    await call('wizard',action);
    await refresh();
    if(action==='finish'||action==='skip')setPage('home');
    if(launch)await call('launch','run');
  });

  const checks=(onlyPending:boolean)=> <div className="check-list">{(onlyPending?outstanding:health?.items||[]).map(item=><div key={item.id} className={'settingrow check-'+item.state}>
    <div><strong>{item.state==='ok'?'Correcto':item.state==='error'?'Error':'Pendiente'}</strong><small>{item.message}</small></div>
    {item.state!=='ok'&&<button onClick={()=>resolveCheck(item)}>{item.id==='game'?'Configurar archivos':item.id==='dependencies'?'Ver dependencias':item.step===4?'Configurar emuladores':'Reparar configuración'}</button>}</div>)}</div>;
  const updateCommand=(name:string,data?:unknown)=>act(async()=>setUpdateStatus(await call<UpdateStatus>(name,data)));
  const pathOptions=<>
    <div className="settingrow"><div><strong>Archivos del juego</strong><small>{pathConfig?.game||'Carpeta sin seleccionar'}</small></div><button onClick={()=>choose('game')}><FolderOpen size={16}/> Elegir carpeta</button></div>
    <div className="settingrow"><div><strong>Carpeta inicial para importar emuladores</strong><small>{pathConfig?.enginesRoot||'Carpeta sin seleccionar'}</small></div><button onClick={()=>choose('enginesRoot')}><FolderOpen size={16}/> Elegir carpeta</button></div>
  </>;

  const library=status&&<>
    <h1>Emuladores</h1><p className="sub">Importa un emulador descargado y selecciónalo para jugar.</p>
    <EmulatorCards status={status} locked={locked} select={id=>operate('select',id)}
      remove={id=>operate('forget',id)} importEngine={autoImport}
      configure={id=>{setConfiguredId(id);nav('emulator-settings');}} openFolder={id=>operate('openFolder',id)}
      docs={id=>act(()=>call('docs',id))}/>
  </>;
  const settingsSlot=status?.slots.find(slot=>slot.id===settingsId);
  const performanceActive=operation?.status==='running';
  const operationInline=Boolean(operation&&settingsEngine?.type==='native'&&settingsId===operation.engine&&!isWizard);
  const operationPanel=operation&&operation.id!==dismissedOperation&&<PerformancePanel operation={operation}
    engine={status?.slots.find(slot=>slot.id===operation.engine)?.name||operation.engine}
    cancel={()=>act(()=>call('cancelPerformance'))} openLogs={()=>nav('logs')} dismiss={()=>setDismissedOperation(operation.id)}/>;
  const individualSettings=settingsSlot&&settingsEngine&&<EmulatorSettings key={settingsSlot.id}
    slot={settingsSlot} engine={settingsEngine} settings={configuration} hardware={hw} locked={locked}
    call={operate} operationPanel={operationInline?operationPanel:undefined} advanced={()=>openEditor(settingsSlot)}
    save={(value,launch)=>act(async()=>{
      setLibraryBusy(true);
      try{
        if(settingsEngine.type==='native'&&value!==settingsEngine.graphics){
          await call('graphics',{id:settingsSlot.id,value});
          setNotice('Configuración guardada.');
        }
        if(launch)await call('launch',{id:settingsSlot.id,mode:'run'});
      }finally{setLibraryBusy(false);await refresh();}
    })}/>;
  const noValid=Boolean(status&&!Object.values(status.installed).some(entry=>entry.accessible));
  const missingEntry=Boolean(engine&&health?.items.some(item=>item.id==='entry'&&item.state==='error'));
  const missingDependencies=health?.items.find(item=>item.id==='dependencies'&&item.blocking);
  return <><div className="shell" inert={splash}>
    <header className="titlebar"><div className="brand"><span>RatGTAVI</span><StageBadge/></div><div className="windowcontrols">
      <button aria-label="Minimizar" onClick={()=>act(()=>call('minimize'))}><Minus size={16}/></button>
      <button aria-label="Maximizar o restaurar" onClick={()=>act(()=>call('maximize'))}><Maximize2 size={14}/></button>
      <button aria-label="Cerrar" onClick={()=>act(()=>call('close'))}><X size={17}/></button>
    </div></header>
    <aside><div><Logo className="sidebar-logo" showStage/><nav>{pages.map(({id,name,icon:Icon})=><button disabled={isWizard} key={id} onClick={()=>nav(id)} aria-current={page===id?'page':undefined}><Icon size={19}/><span>{name}</span></button>)}</nav></div>
      {outstanding.length>0&&<button disabled={isWizard} onClick={()=>nav('diagnostics')}>{outstanding.length} avisos pendientes</button>}
      {updateStatus?.latest&&<button disabled={isWizard} onClick={()=>nav('settings')}>Actualización {updateStatus.latest.version}</button>}
      <div className="sidebarfoot"><span className={'dot '+(running?'green':'')}/>{performanceActive?'Rendimiento en curso':running?'Proceso activo':'RatGTAVI'}<small>{status?.version}</small></div>
    </aside>
    <main>
      {!isWizard&&page!=='settings'&&<UpdateBanner status={updateStatus} running={running} command={updateCommand}/>}
      {problem&&<div role="alert" className="message error"><CircleHelp size={18}/>{problem}<button aria-label="Cerrar aviso" onClick={()=>setProblem('')}><X size={15}/></button></div>}
      {!operationInline&&operationPanel}
      {notice&&<div role="status" className="message"><Check size={18}/>{notice}</div>}
      {progress!==null&&<div role="status" className="message"><progress aria-label="Progreso de descarga de dependencias" max="100" value={progress}/><small>{progress} %</small>{cancellable&&<button onClick={()=>act(()=>call('cancelDownload'))}>Cancelar descarga</button>}</div>}
      {isWizard&&status?<Wizard status={status} hardware={hw} health={health} settings={configuration} locked={locked}
        step={wizardAction} operate={operate} importEngine={autoImport} importDetails={imported?.id===settingsId?imported?.value:undefined}/>:
      !status?<p className="sub">Cargando RatGTAVI…</p>:
      <>
      {page==='home'&&<>
        {status.wizard.status==='skipped'&&!noValid&&<div className="message resume">Configuración pendiente · paso {status.wizard.step}<button onClick={()=>wizardAction('resume')}>Continuar configuración</button></div>}
        <div className="heading"><div><h1>Inicio</h1><p className="sub">Tu biblioteca de emuladores de compatibilidad</p></div><span className="chip"><i className={'dot '+(running?'green':'')}/>{running?'En ejecución':engine?'Emulador seleccionado':'Configuración pendiente'}</span></div>
        <section className="hero">
          {(pathConfig?.banner||banner)&&<img src={pathConfig?.banner||banner} alt=""/>}
          <div className="heroShade"/>
          <div className="heroContent"><Logo className="hero-logo"/><h2>Grand Theft<br/>Auto VI</h2>
          <div className="actions">{running?<button className="primary play" disabled={performanceActive} onClick={()=>act(()=>call('stop'))}><Square size={19}/> DETENER PROCESO</button>:<button className="primary play" disabled={!health?.ready||progress!==null} onClick={()=>run('run')}><Play size={19} fill="currentColor"/> INICIAR JUEGO</button>}
          </div></div>
        </section>
        {noValid?<div className="message">Todavía no tienes ningún emulador configurado.<button onClick={()=>wizardAction('resume')}>Configurar mi primer emulador</button></div>:!engine&&<div className="message">No hay ningún emulador activo.<button onClick={()=>nav('engines')}>Seleccionar emulador</button></div>}
        {missingEntry&&<div className="message error">No se encuentra el emulador seleccionado.<button onClick={()=>nav('engines')}>Reparar instalación</button></div>}
        {missingDependencies&&<div className="message error">Faltan componentes necesarios para este emulador.<button onClick={()=>resolveCheck(missingDependencies)}>Resolver problemas</button></div>}
        {outstanding.length>0&&<section className="panel"><h2>Avisos de configuración</h2>{checks(true)}</section>}
        <div className="quick">
          <div><Layers3 size={20}/><span>Emulador<strong>{selected?.name||'Sin seleccionar'}</strong></span></div>
          <div><Activity size={20}/><span>Perfil<strong>{engine?.type==='native'?'Lite · memoria reducida':'Sin perfil documentado'}</strong></span></div>
          <div><Monitor size={20}/><span>Resolución<strong>{engine?.type==='native'?(engine.graphics==='base'?'1080p':'720p con DLSS / 1080p'):'Según el emulador'}</strong></span></div>
        </div>
        <div className="heading sectionheading"><h2>Tu equipo</h2><button onClick={()=>nav('diagnostics')}>Ver diagnóstico <ArrowRight size={15}/></button></div>
        <div className="quick">
          <div><Cpu size={20}/><span>Procesador<strong>{hw?.cpu||'Sin datos'}</strong></span></div>
          <div><Monitor size={20}/><span>Gráficos<strong>{gpu?.name||'Sin datos'}</strong></span></div>
          <div><MemoryStick size={20}/><span>Memoria<strong>{gb(hw?.ram)}</strong></span></div>
        </div>
        <p className="sub history">Última ejecución · {last?date(last.date)+' · '+(status.slots.find(s=>s.id===last.engine)?.name||last.engine):'Sin ejecuciones registradas'}</p>
      </>}
      {page==='engines'&&library}
      {page==='emulator-settings'&&<><button onClick={()=>nav('engines')}>Volver a Emuladores</button>{individualSettings}</>}
      {page==='graphics'&&(individualSettings||<><h1>Gráficos</h1><div className="message">Selecciona un emulador para ver sus ajustes.<button onClick={()=>nav('engines')}>Ir a Emuladores</button></div></>)}
      {page==='diagnostics'&&<>
        <div className="heading"><h1>Estado del sistema</h1><button onClick={readHardware}>Actualizar hardware</button></div>
        <section className="panel"><h2>Comprobaciones</h2>
        <div className="actions wrap"><button onClick={()=>act(async()=>setHealth(await call<Health>('health')))}>Volver a comprobar</button><button onClick={()=>act(async()=>{await call('repair');await refresh();})}>Resolver problemas automáticamente</button><button onClick={()=>autoImport(status.slots.find(slot=>slot.id===status.state.selected)||status.slots[0])}>Detectar emulador existente</button><button onClick={()=>act(()=>call('exportHealth'))}>Exportar informe</button></div>{checks(false)}</section>
        <section className="panel"><h2>Diagnóstico del emulador</h2><div className="actions wrap"><button onClick={()=>act(async()=>setDiagnosis(await call('diagnose')))}>Validar instalación</button><button onClick={()=>act(()=>call('report'), 'Informe del sistema copiado.')}>Copiar informe</button>{engine?.type==='native'&&<button onClick={()=>mutate('restore')}>Restaurar gráficos</button>}</div>
        {diagnosis&&<div className={'message '+(diagnosis.ok?'':'error')}>{diagnosis.ok?'Rutas y ejecutable accesibles.':'Error confirmado.'} {diagnosis.notices.join(' ')}</div>}
        {engine?.type==='native'&&<><h3>Preparación de Didgori</h3><p className="sub">Traduce los shaders, inicia hasta la primera escena y cierra el emulador antes de compilar los pipelines.</p><div className="actions wrap"><button disabled={running} onClick={()=>run('shaders')}>Traducir shaders</button><button disabled={running} onClick={()=>run('warm')}>Compilar pipelines</button><button disabled={running||progress!==null} onClick={()=>act(async()=>setNotice((await call<string>('installNvidia'))||''))}>Instalar NVIDIA Streamline</button><button onClick={()=>act(()=>call('nvidia'))}>Fuente de NVIDIA</button><button disabled={running} onClick={()=>operate('cache')}>Limpiar caché</button></div></>}
        <p className="sub">Las comprobaciones de DirectX, Vulkan y Visual C++ todavía no están disponibles.</p></section>
        <section className="panel"><h2>Hardware</h2>{hw&&<dl>
          <dt>Windows / sistema</dt><dd>{hw.os}</dd><dt>Procesador</dt><dd>{hw.cpu} · {hw.cores} núcleos · {hw.threads} hilos</dd><dt>RAM</dt><dd>{gb(hw.ram)} instalada · {gb(hw.available)} disponible</dd>
          {hw.gpu.map((item,i)=><React.Fragment key={i}><dt>Tarjeta gráfica</dt><dd>{item.name} · VRAM declarada: {item.vram?gb(item.vram*1024**2):'sin datos'} · Controlador: {item.driver||'sin datos'}</dd></React.Fragment>)}
          {hw.disks.map(disk=><React.Fragment key={disk.name}><dt>Disco disponible</dt><dd>{gb(disk.free)} · {disk.name}</dd></React.Fragment>)}
        </dl>}
        {hw&&hw.ram<=17*1024**3&&<p className="sub">Posible presión de memoria con 16 GB de RAM o menos. Didgori documenta su perfil Lite para equipos con poca memoria. El rendimiento real depende del equipo y de la escena.</p>}
        {gpu?.vram&&gpu.vram<=8192?<p className="sub">VRAM de 8 GiB o menos. Los ajustes documentados de baja memoria pueden ayudar si aparecen fallos de asignación de memoria gráfica.</p>:null}</section>
        <section className="panel"><h2>Historial de procesos</h2>{pathConfig?.history.length?<ul>{pathConfig.history.slice(0,12).map((item,i)=><li key={i}>{date(item.date)} · {status.slots.find(s=>s.id===item.engine)?.name} · {({run:'Juego',shaders:'Shaders',warm:'Pipelines'})[item.mode]} · {item.code===null?'Sin código':'Código '+item.code}</li>)}</ul>:<p className="sub">Aún no hay procesos registrados.</p>}</section>
      </>}
      {page==='logs'&&<>
        <div className="heading"><h1>Consola</h1><div className="actions"><button onClick={()=>act(()=>call('copyLogs'),'Registros copiados.')}>Copiar</button><button onClick={()=>act(()=>call('export'))}><ArrowDownToLine size={16}/> Exportar</button></div></div>
        <section className="panel logpanel"><div className="actions wrap"><input aria-label="Buscar en registros" placeholder="Buscar en registros…" value={query} onChange={e=>setQuery(e.target.value)}/>
          <select aria-label="Nivel de registro" value={filter} onChange={e=>setFilter(e.target.value)}><option value="">Todos los niveles</option><option value="info">Información</option><option value="aviso">Advertencias</option><option value="error">Errores</option></select>
          <label className="check"><input type="checkbox" checked={follow} onChange={e=>setFollow(e.target.checked)}/> Seguir salida</label>
          {running&&!performanceActive&&<button onClick={()=>act(()=>call('stop'))}><Square size={14}/> Detener</button>}</div>
          <div className="terminal" role="log">{logs.length===0&&<span className="sub">Esperando la salida de un emulador.</span>}
          {logs.filter(l=>(!filter||l.level===filter)&&l.message.toLowerCase().includes(query.toLowerCase())).map((l,i)=><div className={l.level} key={i}><time>{date(l.time)}</time><span>{l.level.toUpperCase()}</span><span>{l.message}</span></div>)}<div ref={end}/></div></section>
      </>}
      {page==='settings'&&<>
        <h1>Ajustes</h1><p className="sub">Rutas locales y personalización del launcher.</p>
        {updateStatus&&<UpdateSettings status={updateStatus} running={running} command={updateCommand} readHistory={()=>call('updateHistory')}/>}<section className="panel">{pathOptions}</section>
        <section className="panel"><div className="settingrow"><div><strong>Banner de inicio</strong><small>JPG, PNG o WebP · hasta 8 MB</small></div><div className="actions"><button onClick={()=>mutate('banner')}>Elegir imagen</button><button onClick={()=>mutate('defaultBanner')}>Restablecer</button></div></div></section>
        <section className="panel">
          <div className="settingrow"><div><strong>Animación de inicio</strong><small>Mostrar la presentación al abrir RatGTAVI.</small></div><label className="check"><input aria-label="Animación de inicio" type="checkbox" checked={pathConfig?.splash!==false} onChange={event=>mutate('setSplash',event.target.checked)}/> Activada</label></div>
          <div className="settingrow"><div><strong>Asistente de configuración</strong><small>Conserva las rutas y emuladores guardados.</small></div><button onClick={()=>wizardAction(status.wizard.status==='skipped'?'resume':'restart')}>{status.wizard.status==='skipped'?'Continuar configuración':'Volver a ejecutar el asistente de configuración'}</button></div>
          <div className="settingrow"><div><strong>Restablecimiento</strong><small>Los archivos del juego y los emuladores se conservan.</small></div><div className="actions wrap"><button onClick={()=>mutate('reset','initial')}>Restablecer configuración inicial</button><button onClick={()=>mutate('reset','factory')}>Restablecer RatGTAVI de fábrica</button></div></div>
        </section>
      </>}
      {page==='about'&&<section className="panel about"><Logo/><h1>Acerca de RatGTAVI</h1><p>Versión {status.version}</p><p>Estado de desarrollo <StageBadge/></p>
        <p className="sub">{developmentMessage}</p>
        <p className="sub">Launcher comunitario de emuladores de compatibilidad. Proyecto independiente, sin afiliación con Rockstar Games.</p>
        <div className="actions wrap about-actions"><button onClick={()=>act(()=>call('projectLink','repository'))}>Repositorio oficial de GitHub</button><button onClick={()=>act(()=>call('projectLink','issues'))}>Reportar un error</button></div></section>}
      </>}
    </main>
    {scan&&<div className="overlay"><section role="dialog" aria-modal="true" aria-labelledby="scan-title" className="panel dialog"><div className="heading"><h2 id="scan-title">{scan.result.options.length?'Elige el archivo de inicio':'Selecciona la carpeta extraída'}</h2><button aria-label="Cerrar" onClick={()=>setScan(undefined)}><X size={19}/></button></div>
      {scan.result.options.length>0&&<p className="sub">RatGTAVI encontró estos candidatos. Confirma cuál corresponde a tu distribución antes de importarla.</p>}
      {scan.result.options.map((option,index)=><div className="settingrow" key={option.folder+'/'+option.entry}><div><strong>{option.label}</strong><small>{option.folder}</small></div><button onClick={()=>act(async()=>{const result=await call<Imported|undefined>('importDetected',index);if(result)await completeImport(scan.slot,result);})}>Importar</button></div>)}
      {!scan.result.options.length&&<><p className="sub">No se encontraron archivos de inicio en la carpeta elegida.</p><ImportInstructions compressed={scan.result.compressed}/><button onClick={()=>{setScan(undefined);autoImport(scan.slot);}}>Elegir otra carpeta</button></>}
      {problem&&<p role="alert" className="message error">{problem}</p>}
      <button onClick={()=>{openEditor(scan.slot);setDraft(old=>({...old,folder:scan.result.folder}));setScan(undefined);}}>Opciones avanzadas</button>
    </section></div>}
    {editor&&<div className="overlay"><section role="dialog" aria-modal="true" aria-labelledby="dialog-title" className="panel dialog"><div className="heading"><h2 id="dialog-title">Opciones avanzadas · {editor.name}</h2><button aria-label="Cerrar" onClick={()=>setEditor(undefined)}><X size={19}/></button></div>
      {['didgori','lite'].includes(editor.id)&&<label>Adaptador<select value={draft.type} onChange={e=>setDraft({...draft,type:e.target.value})}><option value="native">Didgori · flujo Lite documentado</option><option value="manual">Adaptador manual</option></select></label>}
      <label>Carpeta de instalación<div className="actions"><input className="grow" readOnly value={draft.folder} placeholder="Carpeta sin seleccionar"/><button onClick={()=>act(async()=>{const folder=await call<string|undefined>('pick','import');if(folder)setDraft(old=>({...old,folder}));})}><FolderOpen size={17}/> Elegir</button></div></label>
      {draft.type==='native'?<p className="sub">Selecciona una carpeta que contenga victory.exe en su raíz.</p>:<>
        <label>Ejecutable<input value={draft.entry} placeholder="Nombre del archivo .exe, .cmd o .bat" onChange={e=>setDraft({...draft,entry:e.target.value})}/></label>
        <label>Argumentos documentados · uno por línea<textarea value={draft.args} onChange={e=>setDraft({...draft,args:e.target.value})} placeholder="Usa {juego} para insertar la ruta guardada"/></label>
        <label>Archivos requeridos en la carpeta del juego · uno por línea<textarea value={draft.required} onChange={e=>setDraft({...draft,required:e.target.value})}/></label>
      </>}
      <label>Versión instalada · opcional<input value={draft.version} onChange={e=>setDraft({...draft,version:e.target.value})}/></label>
      {problem&&<p role="alert" className="message error">{problem}</p>}
      <footer><button className="primary" disabled={!draft.folder||(!draft.entry&&draft.type==='manual')} onClick={()=>act(async()=>{await call('import',{...draft,id:editor.id,args:lines(draft.args),required:lines(draft.required)});await refresh();setEditor(undefined);})}>Guardar instalación</button></footer>
    </section></div>}
  </div>{splash&&<Splash stage={splashStage} leaving={leaving}/>}</>;
}
createRoot(document.getElementById('root')!).render(<App/>);
