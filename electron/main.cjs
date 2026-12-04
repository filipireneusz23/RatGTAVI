const {app,BrowserWindow,ipcMain,dialog,shell,clipboard} = require('electron');
const fs = require('node:fs/promises');
const {createWriteStream,existsSync} = require('node:fs');
const {pipeline} = require('node:stream/promises');
const {Readable,Transform} = require('node:stream');
const {createHash,randomUUID} = require('node:crypto');
const path = require('node:path');
const os = require('node:os');
const {spawn} = require('node:child_process');
const readline = require('node:readline');
const si = require('systeminformation');
const {fetch,EnvHttpProxyAgent} = require('undici');
const dispatcher = new EnvHttpProxyAgent();
const {installStreamline,streamlineRelease} = require('./streamline.cjs');
const {prepare,inside,slots,repository,streamline} = require('./adapters.cjs');

const {protect, recordInstallation, ownedFolder, inventory, verifiedPackage, newerVersion} = require('./emulator-library.cjs');
const {inspect,command,unpack,executableName,validateWindowsBinary}=require('./engines.cjs');
const {health}=require('./health.cjs');
const {createUpdates,preferences}=require('./updates.cjs');
const {wizardState,gameFiles,enginesFolder,LAST_STEP} = require('./wizard.cjs');
const renamedProfile = path.join(app.getPath('appData'),'RatGTAVI');
const legacyProfiles = ['VI Launcher','vi-launcher'].map(name=>path.join(app.getPath('appData'),name));
const existingLegacy = legacyProfiles.find(dir=>existsSync(path.join(dir,'settings.json')));
const profile = existsSync(path.join(renamedProfile,'settings.json')) ? renamedProfile : existingLegacy || renamedProfile;
app.setPath('userData',profile);
app.setAppUserModelId('org.vilauncher.desktop');

const initial = () => ({updates:preferences(),wizardVersion:2,setup:false,game:'',enginesRoot:'',selected:'',engines:{},banner:'',history:[]});
let state = initial(), win, child, busy = false, downloading = false;
let writes = Promise.resolve();
let logs = [];
let assets = new Map();
let downloadController;
let initialHardware;
let logWrites=Promise.resolve(), logTimer;
const development=!app.isPackaged&&process.env.RATGTAVI_DEV==='1';
const index = path.join(__dirname,'../dist/index.html');
const sdkRoot = () => path.join(app.getPath('userData'),'components');
const cacheRoot = () => path.join(app.getPath('userData'),'shader-cache');
const runtimeState=()=>({...state,cacheRoot:cacheRoot(),sdkRoot:sdkRoot()});
const prepareEngine = mode=>prepare(runtimeState(),mode);
const checkHealth=()=>health(runtimeState());
const stateFile = () => path.join(app.getPath('userData'),'settings.json');
const emit = message => {
  if (win && !win.isDestroyed()) {
    win.webContents.send('vi:update',message);
    if(Object.hasOwn(message,'running')||Object.hasOwn(message,'progress'))updates.refreshAvailability();
  }
};
function save() {
  const snapshot = JSON.stringify(state,null,2);
  const target = stateFile(), temp = target+'.tmp';
  writes = writes.catch(() => {}).then(async () => {
    await fs.writeFile(temp,snapshot,{mode:0o600});
    await fs.rename(temp,target);
  });
  return writes;
}
const logsFile=()=>path.join(app.getPath('userData'),'logs.json');
function flushLogs(){
  clearTimeout(logTimer);
  const target=logsFile(),temp=target+'.tmp';
  const snapshot=JSON.stringify(logs.map(item=>({...item,message:redact(item.message)})));
  logWrites=logWrites.catch(()=>{}).then(async()=>{
    await fs.writeFile(temp,snapshot,{mode:0o600});
    await fs.rename(temp,target);
  });
  return logWrites;
}
function log(level,message) {
  const item = {time:new Date().toISOString(),level,message:String(message).slice(0,4000)};
  logs.push(item);
  if (logs.length>2000) logs.shift();
  emit({log:item});
  clearTimeout(logTimer);
  logTimer=setTimeout(()=>void flushLogs().catch(()=>{}),500);
  logTimer.unref();
}
function labelError(error) {
  if (error.code === 'ENOENT') return 'Falta un archivo o carpeta: '+(error.path || '');
  return error.message || 'Error desconocido';
}
function valid(value,size=1024) {
  return typeof value==='string' && value.length<=size && !value.includes('\0');
}
function list(value) {
  if (!Array.isArray(value) || value.length>48 || !value.every(item=>valid(item))) throw Error('Lista de valores no válida.');
  return value;
}
function local(arg) {
  if (!valid(arg) || !path.isAbsolute(arg) || /^[\\/]{2}/.test(arg) || (process.platform==='win32' && !/^[a-z]:[\\/]/i.test(arg))) throw Error('Selecciona una ruta local absoluta.');
  return arg;
}
async function folder(which) {
  const result = await dialog.showOpenDialog(win,{properties:['openDirectory','createDirectory']});
  if (result.canceled) return;
  const dir = await fs.realpath(local(result.filePaths[0]));
  if (which) await protect(dir, which==='game' ? [state.enginesRoot, ...Object.values(state.engines).filter(engine=>engine.managed).map(engine=>engine.folder)] : [state.game]);
  if (!(await fs.stat(dir)).isDirectory()) throw Error('La carpeta no existe.');
  if (which) {
    state[which] = dir;
    await save();
  }
  return dir;
}
async function confirm(message,detail,button) {
  const result = await dialog.showMessageBox(win,{type:'question',message,detail,buttons:['Cancelar',button],defaultId:0,cancelId:0,noLink:true});
  return result.response===1;
}
function engineId(id) {
  if (!slots.some(slot=>slot.id===id)) throw Error('Emulador no válido.');
  return id;
}
async function hardware() {
  const [cpu,graphics,mem,system] = await Promise.all([si.cpu(),si.graphics().catch(()=>({controllers:[]})),si.mem(),si.osInfo()]);
  const disks = await Promise.all([...new Set([state.game,state.enginesRoot].filter(Boolean))].map(async name => {
    const stat = await fs.statfs(name).catch(()=>null);
    return {name,free:stat ? stat.bavail*stat.bsize : null};
  }));
  return {cpu:[cpu.manufacturer,cpu.brand].join(' '),cores:cpu.physicalCores,threads:cpu.cores,gpu:graphics.controllers.map(c=>({name:c.model,vram:c.vram>0&&!c.vramDynamic?c.vram:null,driver:c.driverVersion||null})),ram:mem.total,available:mem.available,os:[system.distro,system.release,system.build].filter(Boolean).join(' · '),disks};
}
async function launch(mode) {
  if (!['run','shaders','warm'].includes(mode)) throw Error('Operación no válida.');
  if (busy) throw Error('Ya hay un proceso activo.');
  if (process.platform!=='win32') throw Error('Esta operación requiere Windows.');
  busy=true;
  emit({running:true});
  const engine=state.engines[state.selected];
  const id=state.selected;
  try {
    if (engine?.type==='manual' && mode!=='run') throw Error('El adaptador manual no declara esta operación.');
    if(mode==='run'){
      const readiness=await checkHealth();
      if(!readiness.ready)throw Error(readiness.items.find(item=>item.blocking).message);
    }
    const prepared=await prepareEngine(mode);
    const config=command(prepared,process.env.SystemRoot);
    if ((engine.managed||engine.type==='manual'||(engine.type==='lite-script'&&mode==='run')) && !(await confirm('¿Ejecutar este emulador?',prepared.executable,'Ejecutar'))) {
      busy=false;
      emit({running:false});
      return;
    }
    config.notices.forEach(message=>log('aviso',message));
    log('info',mode==='run'?'Iniciando emulador':mode==='warm'?'Compilando pipelines':'Traduciendo shaders');
    const started=new Date().toISOString();
    child=spawn(config.executable,config.args,{cwd:config.cwd,env:config.env,shell:false,windowsHide:true,windowsVerbatimArguments:config.windowsVerbatimArguments,stdio:['ignore','pipe','pipe']});
    let scriptLog;
    readline.createInterface({input:child.stdout}).on('line',line=>{
      const match=engine.type==='lite-script' && /^Logging to .*?[\\/]logs[\\/](lite-[\d-]+\.log)"?\s*\.\.\.\s*$/i.exec(line);
      if(match)scriptLog=match[1];
      log(/\bWARN\b/.test(line)?'aviso':/\bERROR\b/.test(line)?'error':'info',line);
    });
    readline.createInterface({input:child.stderr}).on('line',line=>log(/\bERROR\b/.test(line)?'error':'aviso',line));
    child.once('error',error=>log('error',labelError(error)));
    child.once('close',async (code,signal)=>{
      child=null;
      if(scriptLog){
        try {
          const logFile=await inside(config.cwd,'logs',scriptLog);
          const handle=await fs.open(logFile);
          try {
            const {size}=await handle.stat();
            const buffer=Buffer.alloc(Math.min(size,65536));
            const {bytesRead}=await handle.read(buffer,0,buffer.length,Math.max(0,size-buffer.length));
            for(const line of buffer.subarray(0,bytesRead).toString('utf8').split(/\r?\n/).slice(-200))if(line)log('info',line);
          } finally {await handle.close();}
        }catch(error){log('aviso','El registro del script no está disponible.');}
      }
      log(code===0?'info':'aviso',code===null?'Proceso finalizado sin código'+(signal?' ('+signal+')':''):'Código de salida: '+code);
      state.history=[{date:started,engine:id,mode,code},...state.history].slice(0,100);
      try { await save(); } catch(error) { log('error',labelError(error)); }
      busy=false;
      emit({running:false,state});
    });
  } catch(error) {
    busy=false;
    emit({running:false});
    log('error',labelError(error));
    throw error;
  }
}
function redact(text) {
  const paths = [state.game,state.enginesRoot,os.homedir(),...Object.values(state.engines).map(e=>e.folder)]
    .filter(Boolean).sort((a,b)=>b.length-a.length);
  for (const dir of paths) {
    const regex = dir.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
    text=text.replace(new RegExp(regex,'gi'),'[ruta]');
  }
  return text.replace(/\b[A-Z]:[\\/]Users[\\/][^\\/\s]+/gi,'[usuario]')
    .replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi,'[correo]')
    .replace(/\b(Bearer\s+|(?:token|password|api[_-]?key)\s*[:=]\s*)[^\s,;]+/gi,'$1[oculto]');
}
function logText() { return redact(logs.map(item=>`[${item.time}] [${item.level}] ${item.message}`).join('\n')); }

async function releases() {
  const res=await fetch('https://api.github.com/repos/'+repository+'/releases?per_page=10',{
    dispatcher,redirect:'error',headers:{Accept:'application/vnd.github+json'},signal:AbortSignal.timeout(15000)
  });
  if (!res.ok) throw Error('GitHub respondió con HTTP '+res.status+'.');
  const data=await res.json();
  const verifiedAssets=new Map();
  const published=data.filter(r=>!r.draft).map(r=>({
    tag:r.tag_name,notes:String(r.body||'').slice(0,12000),preview:r.prerelease,
    assets:r.assets.filter(a=>/^[\w.-]+\.zip$/i.test(a.name) && Number.isSafeInteger(a.size) && a.size>0 && a.size<=2*1024**3 &&
      typeof a.digest==='string' && /^sha256:[a-f0-9]{64}$/i.test(a.digest) &&
      a.browser_download_url.startsWith('https://github.com/'+repository+'/releases/download/'))
      .map(a=>{ verifiedAssets.set(a.id,a); return {id:a.id,name:a.name}; })
  }));
  assets=verifiedAssets;
  return published;
}
async function transfer(asset,temp) {
    const signal=AbortSignal.any([AbortSignal.timeout(20*60*1000),downloadController.signal]);
    let url=new URL(asset.browser_download_url);
    let res;
    for (let hop=0;hop<5;hop++) {
      if (url.protocol!=='https:' || !['github.com','release-assets.githubusercontent.com','objects.githubusercontent.com'].includes(url.host) || url.username || url.password) throw Error('Destino de descarga no permitido.');
      res=await fetch(url,{dispatcher,redirect:'manual',signal});
      if (![301,302,303,307,308].includes(res.status)) break;
      const next=res.headers.get('location');
      await res.body?.cancel();
      if (!next) throw Error('Redirección sin dirección.');
      url=new URL(next,url);
    }
    if (!res?.ok || !res.body) throw Error('La descarga no está disponible.');
    let size=0, percent=-1;
    const hash=createHash('sha256');
    await pipeline(Readable.fromWeb(res.body),new Transform({transform(chunk,_encoding,done){
      size+=chunk.length;
      if (size>asset.size) return done(Error('El tamaño supera el publicado.'));
      hash.update(chunk);
      const next=Math.floor(size/asset.size*100);
      if (next!==percent) emit({progress:percent=next});
      done(null,chunk);
    }}),createWriteStream(temp,{flags:'wx'}),{signal});
    if (size!==asset.size || 'sha256:'+hash.digest('hex')!==asset.digest.toLowerCase()) throw Error('La descarga no coincide con el tamaño o SHA-256 publicado.');
}
async function download(id) {
  if (downloading) throw Error('Ya hay una descarga en curso.');
  const asset=assets.get(id);
  if (!asset) throw Error('El archivo no tiene un SHA-256 publicado disponible.');
  downloading=true;
  let temp;
  try {
    if (!(await confirm('¿Descargar '+asset.name+'?', 'Se comprobará el SHA-256 publicado por GitHub. El ZIP se guardará sin ejecutarse.', 'Descargar'))) return;
    const dest=await dialog.showSaveDialog(win,{defaultPath:path.join(state.enginesRoot||app.getPath('downloads'),asset.name),filters:[{name:'ZIP',extensions:['zip']}]});
    if (dest.canceled) return;
    temp=local(dest.filePath)+'.'+randomUUID()+'.part';
    downloadController=new AbortController();
    emit({progress:0,cancellable:true});
    await transfer(asset,temp);
    emit({cancellable:false});
    await fs.rename(temp,dest.filePath);
    log('info','ZIP verificado y guardado.');
  } catch(error) {
    if (downloadController?.signal.aborted) {log('info','Descarga cancelada.'); return;}
    throw error;
  } finally {
    downloadController=undefined;
    if (temp) await fs.rm(temp,{force:true}).catch(()=>{});
    downloading=false;
    emit({progress:null,cancellable:false});
  }
}
const defaultMotors=()=>path.join(app.getPath('userData'),'Motors');
async function ensureMotors(){
  if(!state.enginesRoot){
    const target=defaultMotors();
    await protect(target,[state.game]);
    await fs.mkdir(target,{recursive:true});
    state.enginesRoot=await fs.realpath(target);
  }
}
async function packageForDidgori(){
  const published=await releases();
  return verifiedPackage(published,assets);
}
async function emulatorCatalog(){
  const candidate=await packageForDidgori();
  return {didgori:candidate?.version ?? null};
}
const protectedPaths=id=>[state.game,...Object.entries(state.engines).filter(([key])=>key!==id).map(([,engine])=>engine.folder)];
async function autoInstall(id){
  if(engineId(id)!=='didgori')throw Error('Instalación automática no disponible.');
  if(busy||downloading)throw Error('Hay otra operación en curso.');
  downloading=true;
  let work;
  try {
    emit({emulatorOperation:{id,phase:'checking'}});
    const candidate=await packageForDidgori();
    if(!candidate)throw Error('Instalación automática no disponible. Didgori no publica un paquete estable de Windows con SHA-256 verificable.');
    const {asset,version}=candidate;
    const old=state.engines[id];
    const previous=old && await ownedFolder(id,old,protectedPaths(id));
    const repair=old && version===old.version && !(await inventory({[id]:old}))[id].accessible;
    if(old&&!repair&&!newerVersion(version,old.version))throw Error('La versión publicada no es posterior a la instalada.');
    if(!await confirm(old?'¿Actualizar Didgori?':'¿Instalar Didgori?',asset.name+' · '+Math.ceil(asset.size/1024**2)+' MiB. Se verificará la descarga antes de extraerla.','Descargar e instalar'))return;
    if(process.platform!=='win32' || process.arch!=='x64')throw Error('Este paquete requiere Windows x64.');
    await ensureMotors();
    const root=await fs.realpath(state.enginesRoot);
    await protect(root,[state.game]);
    const disk=await fs.statfs(root);
    const free=disk.bavail*disk.bsize;
    if(free<asset.size*2)throw Error('No hay espacio suficiente para descargar y extraer el emulador.');
    work=await fs.mkdtemp(path.join(root,'.didgori-'));
    await protect(work,protectedPaths(id));
    const archive=path.join(work,'release.zip');
    downloadController=new AbortController();
    emit({progress:0,cancellable:true,emulatorOperation:{id,phase:'downloading'}});
    await transfer(asset,archive);
    downloadController=undefined;
    const extracted=path.join(work,'payload');
    await fs.mkdir(extracted);
    emit({progress:0,cancellable:false,emulatorOperation:{id,phase:'installing'}});
    const source=await unpack(archive,extracted,progress=>emit({progress}),free-asset.size);
    const {options}=await inspect(source);
    await validateWindowsBinary(await inside(source,...options[0].entry.split('/')));
    if(previous){
      const currentBindings=await inside(previous,'bindings.ini').catch(()=>null);
      const newBindings=await inside(source,'bindings.ini').catch(()=>null);
      if(currentBindings&&newBindings)await fs.copyFile(currentBindings,newBindings);
    }
    await protect(await fs.realpath(root),[state.game]);
    const location=await recordInstallation(root,id,source);
    state.engines[id]={...options[0],...location,version,args:[],required:[],graphics:old?.graphics||'lite'};
    try{await save();}
    catch(error){
      if(old)state.engines[id]=old;else delete state.engines[id];
      await fs.rm(location.folder,{recursive:true,force:true});
      throw error;
    }
    if(previous){
      try{
        await ownedFolder(id,old,protectedPaths(id));
        await shell.trashItem(previous);
      }catch(error){
        log('aviso','Se conservó la versión anterior de Didgori: '+labelError(error));
        return 'Didgori actualizado. Se conservó la carpeta de la versión anterior.';
      }
    }
    return old?'Didgori actualizado.':'Didgori instalado. Selecciónalo para usarlo.';
  }catch(error){
    if(downloadController?.signal.aborted)return 'Descarga cancelada.';
    throw error;
  }finally{
    try{if(work)await fs.rm(work,{recursive:true,force:true});}
    finally{
      downloading=false;downloadController=undefined;
      emit({progress:null,cancellable:false,emulatorOperation:null});
    }
  }
}

async function removeEmulator(id, uninstall){
  engineId(id);
  if(busy||downloading)throw Error('Detén el emulador o espera a que termine la operación en curso.');
  const engine=state.engines[id];
  if(!engine)return;
  if(uninstall)await ownedFolder(id,engine,protectedPaths(id));
  else if(await ownedFolder(id,engine).catch(()=>null))throw Error('Usa Desinstalar para una copia gestionada.');
  if(!await confirm(uninstall?'¿Desinstalar el emulador?':'¿Quitar de RatGTAVI?',
    uninstall?'Se enviará a la papelera la carpeta gestionada de este emulador.':'Se quitará el registro. Los archivos permanecerán en su ubicación.',
    uninstall?'Desinstalar':'Quitar'))return;

  // Persist the removal before disposing of any files, and restore it if disposal fails.
  const selected=state.selected;
  delete state.engines[id];
  if(selected===id)state.selected='';
  try{
    await save();
    if(uninstall)await shell.trashItem(await ownedFolder(id,engine,protectedPaths(id)));
  }catch(error){
    state.engines[id]=engine;
    state.selected=selected;
    await save();
    throw error;
  }
  return uninstall?'Emulador desinstalado.':'Registro eliminado. Los archivos siguen en su ubicación.';
}
const updates=createUpdates({
  version:app.getVersion(),blocked:()=>busy||downloading,
  preferencesFor:()=>state.updates,
  savePreferences:async value=>{state.updates=value;await save();},
  emit:status=>emit({updateStatus:status}),
  confirm:()=>confirm('¿Actualizar y reiniciar RatGTAVI?','Se conservarán tus rutas, emuladores, preferencias y registros.','Actualizar y reiniciar'),
  flush:()=>Promise.all([save(),flushLogs()])
});
const handlers = {
  updateStatus:updates.snapshot,
  updateCheck:updates.check,
  updateDownload:updates.download,
  updateInstall:updates.install,
  updateHistory:updates.history,
  updatePreference:updates.setPreference,
  updateDismiss:updates.dismiss,
  status:async ()=>({state,slots,logs,running:busy,installed:await inventory(state.engines),version:app.getVersion(),wizard:wizardState(state)}),
  emulatorCatalog,
  uninstall:id=>removeEmulator(id,true),
  hardware,
  health:checkHealth,
  autoInstall,
  scanImport:async ()=>{
    const dir=await folder(null);
    if(!dir)return;
    return {folder:dir,...await inspect(dir)};
  },
  importDetected:async data=>{
    const folder=await fs.realpath(local(data?.folder));
    const {identified,options}=await inspect(folder);
    const option=options.find(item=>item.entry===data?.entry);
    if(!option)throw Error('La opción de inicio ya no existe.');
    const id=engineId(data?.id);
    if(state.engines[id]?.managed)throw Error('Desinstala la copia gestionada antes de importar otra.');
    const selectedOption=identified&&id!=='didgori'?{...option,type:'manual'}:option;
    await inside(folder,...option.entry.split('/'));
    if(selectedOption.type==='manual'&&!await confirm('¿Registrar este archivo de inicio?',option.entry+' · El emulador requiere una revisión manual de sus dependencias.','Registrar'))return;
    state.engines[id]={...selectedOption,folder,args:[],required:[],version:'',graphics:selectedOption.type==='native'?(state.engines[id]?.graphics||'lite'):'lite',
      ...(selectedOption.type==='lite-script'?{runtime:options[0].entry}:{})};
    await save();
  },
  reset:async kind=>{
    if(!['initial','factory'].includes(kind))throw Error('Restablecimiento no válido.');
    if(busy||downloading)throw Error('Espera a que termine el proceso actual.');
    const factory=kind==='factory';
    if(!await confirm(factory?'¿Restablecer RatGTAVI de fábrica?':'¿Restablecer la configuración inicial?',
      factory?'Se borrarán las rutas, preferencias, historial y registros de emuladores de RatGTAVI. Los archivos del juego y las carpetas instaladas se conservarán.':
      'Se quitará la ruta del juego, se volverá a usar la carpeta recomendada y se reiniciará el tutorial. Los emuladores registrados se conservarán.','Restablecer'))return;
    state=factory?initial():{...state,setup:false,game:'',enginesRoot:'',wizardVersion:2};
    state.wizard={status:'pending',step:1};
    if(factory){logs=[];await flushLogs();}
    await ensureMotors();
    await save();
  },
  repair:async ()=>{
    if(busy||downloading)throw Error('Espera a que termine el proceso actual.');
    const prior=await checkHealth();
    const folderStatus=prior.items.find(item=>item.id==='folder');
    if(folderStatus?.blocking){
      if(!await confirm('¿Usar la carpeta recomendada de emuladores?','Los emuladores registrados y sus archivos se conservarán.','Reparar'))return prior;
      const previous=state.enginesRoot;
      state.enginesRoot='';
      try{await ensureMotors();}catch(error){state.enginesRoot=previous;throw error;}
    }
    if(!state.engines[state.selected]){
      for(const [id,engine] of Object.entries(state.engines)){
        if(await inside(engine.folder,...engine.entry.split('/')).catch(()=>null)){state.selected=id;break;}
      }
    }
    const engine=state.engines[state.selected];
    if(engine?.type==='native'&&!['lite','base'].includes(engine.graphics))engine.graphics='base';
    await save();
    return checkHealth();
  },
  exportHealth:async ()=>{
    const dest=await dialog.showSaveDialog(win,{defaultPath:'RatGTAVI-estado.txt',filters:[{name:'Texto',extensions:['txt']}]});
    if(dest.canceled)return;
    const report=await checkHealth();
    await fs.writeFile(local(dest.filePath),redact(report.items.map(item=>item.state.toUpperCase()+' · '+item.message).join('\n')+'\n\n'+logText()),'utf8');
  },
  startupEngines:async ()=> {
    if(!state.engines[state.selected]) return;
    try { await prepareEngine(); } catch(error) { log('aviso',labelError(error)); }
  },
  pick:async (which)=>{
    if (!['game','enginesRoot','import'].includes(which)) throw Error('Selector no válido.');
    return folder(which==='import'?null:which);
  },
  startup:()=>initialHardware ||= hardware(),
  gameCheck:()=>gameFiles(state),
  folderCheck:()=>enginesFolder(state.enginesRoot),
  recommendedFolder:async ()=>{
    const target=path.join(app.getPath('userData'),'Motors');
    await protect(target,[state.game]);
    await fs.mkdir(target,{recursive:true});
    const result=await enginesFolder(target);
    if(!result.ok) throw Error(result.detail);
    state.enginesRoot=target;
    await save();
  },
  dependencies:async ()=>{
    const engine=state.engines[state.selected];
    if(!engine) return {kind:'pending',detail:'Importa un emulador para comprobar sus dependencias.'};
    if(engine.type==='manual') return {kind:'manual',detail:'El adaptador manual no declara dependencias verificables.'};
    const present=await streamline(engine.folder)||await streamline(sdkRoot());
    return {kind:present?'installed':'optional',detail:present?'Bibliotecas de NVIDIA Streamline encontradas.':'NVIDIA Streamline solo es necesario para la salida con DLSS. El emulador puede usar 1080p sin DLSS.'};
  },
  wizard:async event=>{
    const current=wizardState(state);
    if(event==='restart') state.wizard={status:'pending',step:1};
    else if(event==='resume') state.wizard={...current,status:'pending'};
    else if(event && typeof event==='object' && [2,4,5,6].includes(event.open))state.wizard={status:'pending',step:event.open};
    else if(event==='skip') state.wizard={...current,status:'skipped'};
    else if(Number.isInteger(event)&&event>=1&&event<=LAST_STEP) {
      if(event>current.step+1) throw Error('Avanza un paso cada vez.');
      if(event>current.step&&current.step===2) {
        const result=await gameFiles(state);
        if(!result.ok) throw Error(result.detail);
      }
      if(event>current.step&&current.step===4){
        const checks=await checkHealth();
        const issue=checks.items.find(item=>item.step===4&&item.blocking);
        if(issue)throw Error(issue.message);
      }
      state.wizard={status:'pending',step:event};
    } else if(event==='finish') {
      if(current.step!==LAST_STEP) throw Error('Completa los pasos del asistente.');
      const readiness=await checkHealth();
      if(!readiness.ready)throw Error(readiness.items.find(item=>item.blocking).message);
      state.setup=true;
      state.wizard={status:'complete',step:LAST_STEP};
    } else throw Error('Operación del asistente no válida.');
    state.wizardVersion=2;
    await save();
  },
  select:async id=>{
    engineId(id);
    if(!(await inventory(state.engines))[id]?.accessible)throw Error('El archivo de inicio no está disponible.');
    state.selected=id;
    await save();
  },
  import:async data=>{
    const id=engineId(data?.id);
    if(state.engines[id]?.managed)throw Error('Desinstala la copia gestionada antes de importar otra.');
    const dir=await fs.realpath(local(data.folder));
    const type=id==='didgori' && data.type==='native'?'native':'manual';
    const entry=type==='native'?'victory.exe':data.entry;
    if (!valid(entry,240) || !executableName(entry)) throw Error('Indica un archivo .exe, .cmd o .bat dentro de la carpeta.');
    await inside(dir,entry);
    const required=type==='native'?[]:list(data.required);
    if (required.some(name=>!name || /[\\/:*?"<>|]/.test(name) || ['.','..'].includes(name))) throw Error('Indica nombres de archivos del juego sin rutas.');
    const args=type==='native'?[]:list(data.args);
    if(/\.(cmd|bat)$/i.test(entry)&&args.length)throw Error('Los scripts se ejecutan sin argumentos personalizados.');
    state.engines[id]={type,folder:dir,entry,required,args,version:valid(data.version,80)?data.version:'',graphics:state.engines[id]?.type===type ? state.engines[id].graphics : 'lite'};
    await save();
  },
  forget:id=>removeEmulator(id,false),
  graphics:async value=>{
    const engine=state.engines[state.selected];
    if (engine?.type!=='native'||!['lite','base'].includes(value)) throw Error('Perfil no admitido.');
    if (value==='lite' && !(await streamline(engine.folder)) && !(await streamline(sdkRoot()))) throw Error('Instala los componentes NVIDIA Streamline documentados para activar DLSS.');
    engine.graphics=value;
    await save();
  },
  diagnose:async ()=>{
    try {const ready=await prepareEngine(); return {ok:true,notices:ready.notices};}
    catch(error) {return {ok:false,notices:[labelError(error)]};}
  },
  launch,
  stop:()=>{ if (child && !child.kill()) throw Error('No se pudo detener el proceso.'); },
  copyLogs:()=>clipboard.writeText(logText()),
  export:async ()=>{
    const result=await dialog.showSaveDialog(win,{defaultPath:'RatGTAVI-registros.txt',filters:[{name:'Texto',extensions:['txt']}]});
    if (!result.canceled) await fs.writeFile(local(result.filePath),logText(),'utf8');
  },
  cache:async ()=>{
    if (busy) throw Error('Detén el proceso antes de limpiar la caché.');
    const id=engineId(state.selected);
    if (state.engines[id]?.type!=='native') throw Error('El emulador no tiene una caché gestionada.');
    const parent=cacheRoot(), target=path.join(parent,id);
    const validate=async()=>{
      const [root,item]=await Promise.all([fs.lstat(parent),fs.lstat(target)]);
      if (!root.isDirectory()||root.isSymbolicLink()||!item.isDirectory()||item.isSymbolicLink()) throw Error('La caché no tiene la estructura esperada.');
    };
    try {await validate();} catch(error) {if(error.code==='ENOENT') return false; throw error;}
    if (!(await confirm('¿Enviar la caché de shaders y pipelines a la papelera?',target,'Enviar a la papelera'))) return false;
    if (busy) throw Error('Detén el proceso antes de limpiar la caché.');
    await validate();
    await shell.trashItem(target);
    log('info','Caché enviada a la papelera.');
    return true;
  },
  report:async ()=>clipboard.writeText(redact(JSON.stringify(await hardware(),null,2))),
  restore:async ()=>{
    if (await confirm('¿Restaurar los ajustes gráficos?','Se restablecerá el perfil documentado de Didgori.','Restaurar')){
      for (const engine of Object.values(state.engines)) if(engine.type==='native')engine.graphics='lite';
      await save();
    }
  },
  banner:async ()=>{
    const result=await dialog.showOpenDialog(win,{properties:['openFile'],filters:[{name:'Imágenes',extensions:['jpg','jpeg','png','webp']}]});
    if (result.canceled) return;
    const name=local(result.filePaths[0]);
    const ext=path.extname(name).toLowerCase().slice(1);
    if (!['png','jpg','jpeg','webp'].includes(ext) || (await fs.stat(name)).size>8*1024**2) throw Error('Usa una imagen JPG, PNG o WebP de hasta 8 MB.');
    state.banner='data:image/'+(ext==='jpg'?'jpeg':ext)+';base64,'+(await fs.readFile(name)).toString('base64');
    await save();
  },
  defaultBanner:async ()=>{state.banner='';await save();},
  docs:id=>{
    const links={victory:'https://github.com/Marvisak/VIctory',didgori:'https://github.com/'+repository,lite:'https://github.com/'+repository,nvidia:'https://github.com/trustno1-coder/VIctory-NVIDIA'};
    if (!Object.hasOwn(links,id)) throw Error('Documentación sin verificar.');
    return shell.openExternal(links[id]);
  },
  nvidia:async ()=>{
    if(await confirm('¿Abrir el repositorio de NVIDIA Streamline?','Consulta la versión y los pasos indicados en el README de tu emulador.','Abrir')) await shell.openExternal('https://github.com/NVIDIA-RTX/Streamline');
  },
  setSplash:async enabled=>{
    if(typeof enabled!=='boolean') throw Error('Preferencia no válida.');
    state.splash=enabled; await save();
  },
  cancelDownload:()=>downloadController?.abort(),
  installNvidia:async ()=>{
    if(downloading || busy) throw Error('Hay otra operación en curso.');
    if(!['native','lite-script'].includes(state.engines[state.selected]?.type)) throw Error('Este emulador no usa el adaptador Didgori.');
    downloading=true;
    let work;
    emit({progress:0});
    try {
      if(await streamline(sdkRoot())) return 'NVIDIA Streamline ya está instalado.';
      if(!(await confirm('¿Instalar NVIDIA Streamline v2.14.16?','Se descargarán unos 263 MiB desde NVIDIA en GitHub. Se verificarán el SHA-256 y los archivos antes de guardarlos en los datos locales del launcher.','Descargar e instalar'))) return;
      await fs.mkdir(sdkRoot(),{recursive:true});
      work=await fs.mkdtemp(path.join(sdkRoot(),'streamline-'));
      const archive=path.join(work,'sdk.zip');
      downloadController=new AbortController();
      emit({progress:0,cancellable:true});
      await transfer(streamlineRelease,archive);
      emit({cancellable:false});
      downloadController=undefined;
      await installStreamline(archive,work,sdkRoot());
      log('info','Componentes NVIDIA Streamline instalados.');
      return 'NVIDIA Streamline instalado.';
    } catch(error) {
      if(downloadController?.signal.aborted) return 'Descarga cancelada.';
      throw error;
    } finally {
      downloadController=undefined;
      if(work) await fs.rm(work,{recursive:true,force:true}).catch(()=>{});
      downloading=false;
      emit({progress:null,cancellable:false});
    }
  },
  releases,download,
  minimize:()=>win.minimize(),
  maximize:()=>win.isMaximized()?win.unmaximize():win.maximize(),
  close:()=>win.close()
};
app.whenReady().then(async ()=>{
  if (!app.requestSingleInstanceLock()) { app.quit(); return; }
  app.on('second-instance',()=>{ if(win?.isMinimized()) win.restore(); win?.focus(); });
  await fs.mkdir(app.getPath('userData'),{recursive:true});
  try {
    const savedLogs=JSON.parse(await fs.readFile(logsFile(),'utf8'));
    if(Array.isArray(savedLogs))logs=savedLogs.filter(item=>item&&typeof item.message==='string'&&typeof item.time==='string'&&typeof item.level==='string').slice(-2000);
  }catch(error){if(error.code!=='ENOENT')log('aviso','No se pudieron leer los registros guardados.');}
  try {
    const saved=JSON.parse(await fs.readFile(stateFile(),'utf8'));
    state={...state,...saved,wizardVersion:saved.wizardVersion};
    if(!state.engines[state.selected])state.selected='';
  } catch(error) {if(error.code!=='ENOENT') log('error','No se pudo leer la configuración.');}
  try{await ensureMotors();}catch(error){log('aviso',labelError(error));}
  state.updates=preferences(state.updates);
  const prior=wizardState(state);
  if(state.wizardVersion!==2){
    if(prior.status==='complete'||(!state.wizard&&state.setup)){
      state.wizard=(await checkHealth()).ready?{status:'complete',step:LAST_STEP}:{status:'pending',step:1};
    }else state.wizard=prior;
    state.wizardVersion=2;
    await save();
  }
  win=new BrowserWindow({width:1280,height:840,minWidth:780,minHeight:620,frame:false,show:false,center:true,backgroundColor:'#0B0812',icon:path.join(__dirname,'../build/icon.ico'),
    webPreferences:{preload:path.join(__dirname,'preload.cjs'),sandbox:true,contextIsolation:true,nodeIntegration:false}});
  win.webContents.setWindowOpenHandler(()=>({action:'deny'}));
  win.webContents.on('will-navigate',event=>event.preventDefault());
  win.webContents.session.setPermissionRequestHandler((_contents,_permission,callback)=>callback(false));
  win.webContents.session.setPermissionCheckHandler(()=>false);
  let mutation;
  const exclusive=new Set(['autoInstall','uninstall','forget','launch','select','import','importDetected','pick','recommendedFolder','graphics','reset','repair','download','installNvidia','restore','cache','wizard']);
  ipcMain.handle('vi:request',async (event,action,data)=>{
    if(event.sender!==win.webContents || event.senderFrame!==win.webContents.mainFrame || typeof action!=='string' || !Object.hasOwn(handlers,action)) return {error:'Solicitud no permitida.'};
    const locks=exclusive.has(action);
    if(locks&&mutation)return {error:'Espera a que termine la operación en curso.'};
    if(locks)mutation=action;
    try {return {value:await handlers[action](data)};}
    catch(error){return {error:labelError(error)};}
    finally{if(locks)mutation=undefined;}
  });
  win.on('close',event=>{
    if (!busy && !downloading && !mutation) return;
    event.preventDefault();
    log('aviso','Detén el proceso activo o espera a que termine la descarga antes de cerrar.');
  });
  win.once('ready-to-show',()=>win.show());
  const presentation=state.splash===false?'off':'on';
  if(development)await win.loadURL('http://127.0.0.1:5173/?presentation='+presentation);
  else await win.loadFile(index,{query:{presentation}});
  void updates.start({packaged:app.isPackaged,portable:Boolean(process.env.PORTABLE_EXECUTABLE_FILE),resources:process.resourcesPath})
    .catch(error=>log('aviso','Actualizaciones: '+labelError(error)));
});
app.on('window-all-closed',()=>{updates.stop();void flushLogs().catch(()=>{}).finally(()=>app.quit());});
