import React,{useEffect,useState} from 'react';
import {ArrowDownToLine,RefreshCw} from 'lucide-react';

type Release={version:string;date:string|null;notes:string};
type Preference='automaticCheck'|'automaticDownload';
export type UpdateStatus={
  version:string;phase:'idle'|'checking'|'available'|'current'|'downloading'|'ready'|'error';
  latest:(Release&{size:number})|null;checkedAt:string|null;error:string|null;
  progress:{percent:number;total:number;transferred:number;bytesPerSecond:number}|null;
  dismissed:string|null;reason:string|null;installBlocked:boolean;preferences:Record<Preference,boolean>;
};
type Props={status:UpdateStatus;running:boolean;command:(name:string,data?:unknown)=>void;readHistory:()=>Promise<Release[]>};
const date=(value:string|null)=>value&&Number.isFinite(Date.parse(value))?new Date(value).toLocaleString('es-ES'):'Sin fecha';
const size=(bytes:number)=>new Intl.NumberFormat('es-ES',{maximumFractionDigits:1}).format(bytes/1024**2)+' MiB';

function UpdateControls({status,running,command}:{status:UpdateStatus;running:boolean;command:Props['command']}){
  const blocked=running||status.installBlocked;
  return <>
    {status.error&&<p className="message error" role="alert">{status.error}</p>}
    {status.phase==='downloading'&&<div role="status" className="update-progress">
      <progress aria-label="Progreso de actualización" max={100} value={status.progress?.percent}/>
      <small>{status.progress?`${Math.floor(status.progress.percent)} % · ${size(status.progress.transferred)} de ${size(status.progress.total)} · ${size(status.progress.bytesPerSecond)}/s`:'Preparando descarga…'}</small>
    </div>}
    {(status.phase==='available'||status.phase==='error')&&status.latest&&<button className="primary" onClick={()=>command('updateDownload')}><ArrowDownToLine size={16}/> {status.phase==='error'?'Reintentar descarga':'Descargar actualización'}</button>}
    {status.phase==='ready'&&<div className="actions wrap"><button className="primary" disabled={blocked} onClick={()=>command('updateInstall')}><RefreshCw size={16}/> Actualizar y reiniciar</button>
      {blocked&&<small>Disponible al cerrar el emulador y terminar las operaciones activas.</small>}</div>}
  </>;
}

export function UpdateBanner({status,running,command}:{status?:UpdateStatus;running:boolean;command:Props['command']}){
  if(!status?.latest||status.phase==='current'||(status.dismissed===status.latest.version&&status.phase!=='ready'))return null;
  return <section className="panel update-panel" aria-label="Actualización de RatGTAVI">
    <div className="heading"><div><h2>RatGTAVI {status.latest.version}</h2><small>Versión instalada {status.version} · {date(status.latest.date)} · {size(status.latest.size)}</small></div>
    {status.phase!=='ready'&&<button onClick={()=>command('updateDismiss')}>Más tarde</button>}</div>
    <p className="notes">{status.latest.notes||'La publicación no incluye notas.'}</p>
    <UpdateControls status={status} running={running} command={command}/>
  </section>;
}

export function UpdateSettings({status,running,command,readHistory}:Props){
  const [history,setHistory]=useState<Release[]>();
  const [historyError,setHistoryError]=useState('');
  async function loadHistory(){
    setHistoryError('');
    try{setHistory(await readHistory());}
    catch(error){setHistoryError(error instanceof Error?error.message:String(error));}
  }
  useEffect(()=>{if(!status.reason)void loadHistory();},[status.reason,status.checkedAt]);
  const options:[Preference,string][]=[['automaticCheck','Buscar actualizaciones automáticamente'],['automaticDownload','Descargar actualizaciones automáticamente']];
  return <section className="panel update-panel">
    <div className="heading"><h2>Actualizaciones</h2><button disabled={Boolean(status.reason)||['checking','downloading','ready'].includes(status.phase)} onClick={()=>command('updateCheck')}>Buscar actualizaciones</button></div>
    <dl><dt>Versión instalada</dt><dd>{status.version}</dd><dt>Última versión</dt><dd>{status.latest?.version||(status.phase==='current'?status.version:'Sin datos')}</dd>
      <dt>Última comprobación</dt><dd>{status.checkedAt?date(status.checkedAt):'Aún no comprobada'}</dd></dl>
    {status.phase==='checking'&&<p className="sub" role="status">Buscando actualizaciones…</p>}
    {status.phase==='current'&&<p className="sub" role="status">Tienes la versión más reciente.</p>}
    {status.reason&&<p className="sub">{status.reason}</p>}
    {options.map(([key,label])=><label className="check update-preference" key={key}><input type="checkbox" checked={status.preferences[key]} disabled={Boolean(status.reason)} onChange={event=>command('updatePreference',{key,value:event.target.checked})}/>{label}</label>)}
    <UpdateControls status={status} running={running} command={command}/>
    <h3>Historial de versiones</h3>
    {historyError&&<div className="message error">{historyError}<button onClick={loadHistory}>Reintentar historial</button></div>}
    {!history?.length&&!historyError&&<p className="sub">{status.reason?'Disponible al instalar una versión vinculada a GitHub Releases.':history?'No hay publicaciones estables.':'Cargando historial…'}</p>}
    {history?.map(release=><details key={release.version}><summary>{release.version} · {date(release.date)}</summary><p className="notes">{release.notes||'Sin notas publicadas.'}</p></details>)}
  </section>;
}
