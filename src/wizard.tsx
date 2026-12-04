import React from 'react';
import {ArrowLeft,ArrowRight,Check,FolderOpen} from 'lucide-react';
import {Logo} from './identity';
import {EmulatorCards,ImportInstructions} from './emulators';
import {GraphicsChoice,type Configuration} from './emulator-settings';
import type {Hardware,Status,Health,Slot} from './main';

const steps=['Elige tu emulador','Descargar el emulador','Importar el emulador','Archivos del juego','Dependencias','Configuración gráfica','Todo preparado'];
export type WizardAction=number|'skip'|'finish'|'restart'|'resume'|{open:number}|{choose:string};
type Props={
  status:Status; health?:Health; hardware?:Hardware; settings?:Configuration; locked:boolean;
  step:(action:WizardAction,launch?:boolean)=>void;
  operate:(action:string,data?:unknown)=>void;
  importEngine:(slot:Slot)=>void;
  importDetails?:{identified:boolean;folder:string;entry:string;settings:string;dependencies:string};
};
export function Wizard({status,health,hardware,settings,locked,step,operate,importEngine,importDetails}:Props){
  const {wizard,state}=status;
  const slot=status.slots.find(item=>item.id===(wizard.choice||state.selected));
  const engine=slot&&state.engines[slot.id];
  const installed=Boolean(slot&&status.installed[slot.id]?.accessible);
  const selected=Boolean(installed&&slot?.id===state.selected);
  const complete=Boolean(health?.ready&&selected);
  const blocked=wizard.step===3&&!selected||wizard.step===4&&!settings?.game.ok||wizard.step===5&&(!settings||settings.dependency.kind==='missing');
  const pending=health?.items.filter(item=>item.blocking)||[];
  return <div className="wizard">
    <div className="wizard-top"><strong>Paso {wizard.step} de {steps.length}</strong><span>{steps[wizard.step-1]}</span></div>
    <progress aria-label="Progreso del asistente" value={wizard.step} max={steps.length}/>
    <section className="panel wizard-panel" key={wizard.step}>
      {wizard.step===1&&<>
        <div className="welcome"><Logo/><h1>Vamos a configurar tu primer emulador</h1></div>
        {hardware&&<p className="sub">Tu equipo: {Math.round(hardware.ram/1024**3)} GB de RAM · {hardware.gpu.map(gpu=>gpu.name).join(', ')||'GPU sin identificar'}</p>}
        <EmulatorCards status={status} locked={locked} choose={id=>step({choose:id})}/>
      </>}
      {wizard.step===2&&slot&&<>
        <h1>Descargar {slot.name}</h1><p className="sub">{slot.requirements}</p>
        <p>{slot.source?'Abre el repositorio y revisa Releases y las instrucciones del proyecto. Si hay una distribución oficial de Windows, descárgala desde allí.':'Puedes elegir otro emulador o continuar si ya tienes una copia de confianza.'}</p>
        {slot.source&&<button onClick={()=>operate('docs',slot.id)}>Abrir GitHub</button>}
        <ImportInstructions/>
        {['didgori','lite'].includes(slot.id)&&<p className="sub">El repositorio público no ofrece una publicación binaria verificada. Si ya tienes una compilación de confianza, puedes importar sus archivos extraídos.</p>}
      </>}
      {wizard.step===3&&slot&&<>
        <h1>Importar {slot.name}</h1>
        <button className="primary" disabled={locked} onClick={()=>importEngine(slot)}><FolderOpen size={19}/> Seleccionar carpeta del emulador</button>
        {!installed&&<ImportInstructions/>}
        {installed&&<ul className="checklist">
          <li>Carpeta encontrada · {importDetails?.folder||engine?.folder}</li>
          <li>Identificación · {importDetails?.identified||engine?.type==='native'?'Estructura documentada de Didgori':'Distribución confirmada por el usuario'}</li>
          <li>Archivo de inicio encontrado · {importDetails?.entry||engine?.entry}</li>
          <li>Estructura de inicio accesible</li>
          <li>{importDetails?.settings||'Configuración registrada en RatGTAVI'}</li>
          {importDetails&&<li>{importDetails.dependencies}</li>}
        </ul>}
        {installed&&!selected&&<button onClick={()=>operate('select',slot.id)}>Seleccionar {slot.name}</button>}
      </>}
      {wizard.step===4&&slot&&<>
        <h1>Archivos del juego</h1><p className="sub">Elige la carpeta de tu copia del juego. La carpeta del emulador contiene su ejecutable o script de inicio.</p>
        <div className="settingrow"><div><strong>Carpeta del juego</strong><small>{settings?.game.folder||'Ejemplo: D:\Juegos\GTA VI'}</small></div><button disabled={locked} onClick={()=>operate('pickGame',slot.id)}><FolderOpen size={16}/> Examinar carpeta</button></div>
        <div className={'message '+(settings?.game.ok?'valid':'')} role="status">{settings?.game.ok&&<Check size={18}/>} {settings?.game.detail||'Comprobando archivos…'}</div>
      </>}
      {wizard.step===5&&slot&&<>
        <h1>Dependencias</h1><p>{settings?.dependency.detail||'Comprobando componentes…'}</p>
        {settings?.dependency.kind==='optional'&&<div className="actions wrap"><button disabled={locked} onClick={()=>operate('installNvidia',slot.id)}>Instalar NVIDIA Streamline</button><button onClick={()=>operate('nvidia')}>Fuente oficial</button></div>}
        {settings?.dependency.kind==='missing'&&<button onClick={()=>step({open:3})}>Volver a importar</button>}
      </>}
      {wizard.step===6&&slot&&engine&&<>
        <h1>Configuración gráfica</h1>
        <GraphicsChoice engine={engine} settings={settings} hardware={hardware} value={engine.graphics} onChange={value=>operate('graphics',{id:slot.id,value})} disabled={locked}/>
      </>}
      {wizard.step===7&&<>
        <h1>{complete?'¡RatGTAVI está preparado!':'Revisa la configuración'}</h1>
        <ul className="checklist">
          <li>Emulador importado · {installed?slot?.name:'Pendiente'}</li>
          <li>Emulador seleccionado · {selected?slot?.name:'Pendiente'}</li>
          <li>Archivos del juego · {settings?.game.detail||'Pendiente'}</li>
          <li>Dependencias · {settings?.dependency.detail||'Pendiente'}</li>
          <li>Gráficos · {engine?.type==='native'?'Perfil guardado':'Según la configuración del emulador'}</li>
        </ul>
        <p className="sub">La configuración validada no garantiza que el juego funcione correctamente.</p>
        {pending.map(item=><div className="message error" key={item.id}>{item.message}<button onClick={()=>step({open:item.step})}>Corregir</button></div>)}
      </>}
      <footer className="wizard-actions">
        <div className="actions wrap">{wizard.step>1&&<button onClick={()=>step(wizard.step-1)}><ArrowLeft size={16}/> Atrás</button>}{wizard.step<7&&<button onClick={()=>step('skip')}>Omitir por ahora</button>}</div>
        <div className="actions wrap">
          {wizard.step>1&&wizard.step<7&&<button className="primary" disabled={blocked||locked} onClick={()=>step(wizard.step+1)}>{wizard.step===2?(installed?'Ya tengo el emulador importado':'Ya tengo el emulador descargado'):'Continuar'} <ArrowRight size={16}/></button>}
          {wizard.step===7&&<><button onClick={()=>step(complete?'finish':'skip')}>Ir al launcher</button><button className="primary" disabled={!complete||locked} onClick={()=>step('finish',true)}>Iniciar juego</button></>}
        </div>
      </footer>
    </section>
  </div>;
}
