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
const {prepare,inside,slots,gamePath,graphicsModes,streamline} = require('./adapters.cjs');

const {trackPerformance,cacheInventory}=require('./performance.cjs');
const {protect, inventory} = require('./emulator-library.cjs');
const {inspectTree,command,executableName}=require('./engines.cjs');
const {health}=require('./health.cjs');
const {createUpdates,preferences}=require('./updates.cjs');
const {initialWizard,wizardState,gameFiles,enginesFolder,LAST_STEP} = require('./wizard.cjs');
const renamedProfile = path.join(app.getPath('appData'),'RatGTAVI');
const legacyProfiles = ['VI Launcher','vi-launcher'].map(name=>path.join(app.getPath('appData'),name));
const existingLegacy = legacyProfiles.find(dir=>existsSync(path.join(dir,'settings.json')));
const profile = existsSync(path.join(renamedProfile,'settings.json')) ? renamedProfile : existingLegacy || renamedProfile;
app.setPath('userData',profile);
app.setAppUserModelId('org.vilauncher.desktop');

const initial = () => ({updates:preferences(),wizardVersion:3,setup:false,game:'',enginesRoot:'',selected:'',engines:{},banner:'',history:[]});
let state = initial(), win, child, busy = false, downloading = false;
let writes = Promise.resolve();
let logs = [];
let importScan;
let hadValidEmulator=false;
let downloadController,cacheController;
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
const performance=trackPerformance(operation=>emit({operation}));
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
async function folder(which,defaultPath=state.enginesRoot) {
  const result = await dialog.showOpenDialog(win,{defaultPath,properties:['openDirectory','createDirectory']});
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
async function launch(request) {
  const mode=typeof request==='string'?request:request?.mode;
  const id=typeof request==='string'?state.selected:engineId(request?.id);
  const configState={...runtimeState(),selected:id};
  if (!['run','shaders','warm'].includes(mode)) throw Error('Operación no válida.');
  if (busy||downloading) throw Error('Ya hay otra operación activa.');
  if (process.platform!=='win32') throw Error('Esta operación requiere Windows.');
  busy=true;
  const monitored=mode!=='run';
  if(monitored)performance.start(mode,id);
  emit({running:true});
  const engine=state.engines[id];
  try {
    if (engine?.type==='manual' && mode!=='run') throw Error('El adaptador manual no declara esta operación.');
    if(mode==='run'){
      const readiness=await health(configState);
      if(!readiness.ready)throw Error(readiness.items.find(item=>item.blocking).message);
    }
    const prepared=await prepare(configState,mode);
    const config=command(prepared,process.env.SystemRoot);
    if (!(await confirm('¿Ejecutar este emulador?',prepared.executable,'Ejecutar'))) {
      if(monitored)performance.finish('cancelled','Se canceló antes de iniciar el proceso.');
      busy=false;
      emit({running:false});
      return;
    }
    config.notices.forEach(message=>log('aviso',message));
    log('info',mode==='run'?'Iniciando emulador':mode==='warm'?'Compilando pipelines':'Traduciendo shaders');
    const started=new Date().toISOString();
    child=spawn(config.executable,config.args,{cwd:config.cwd,env:config.env,shell:false,windowsHide:true,windowsVerbatimArguments:config.windowsVerbatimArguments,stdio:['ignore','pipe','pipe']});
    if(monitored)performance.update({phase:'processing'},true);
    let scriptLog,spawnError;
    function processLine(line,stderr=false){
      const level=/\bERROR\b/i.test(line)?'error':stderr||/\bWARN\b/i.test(line)?'aviso':'info';
      log(level,line);
      if(monitored)performance.output(redact(line),level);
    }
    readline.createInterface({input:child.stdout}).on('line',line=>{
      const match=engine.type==='lite-script' && /^Logging to .*?[\\/]logs[\\/](lite-[\d-]+\.log)"?\s*\.\.\.\s*$/i.exec(line);
      if(match)scriptLog=match[1];
      processLine(line);
    });
    readline.createInterface({input:child.stderr}).on('line',line=>processLine(line,true));
    child.once('error',error=>{spawnError=labelError(error);log('error',spawnError);});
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
      if(monitored)performance.finish(code===0?'success':'error',spawnError||
        (code===0?'El emulador ha terminado.':signal?'El proceso terminó por '+signal+'.':'Código de salida: '+code+'.'));
      busy=false;
      emit({running:false,state});
    });
  } catch(error) {
    if(monitored)performance.finish('error',labelError(error));
    busy=false;
    emit({running:false});
    log('error',labelError(error));
    throw error;
  }
}
function redact(text) {
  const paths = [state.game,state.enginesRoot,os.homedir(),...Object.values(state.engines).flatMap(e=>[e.folder,e.game])]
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
const defaultMotors=()=>path.join(app.getPath('userData'),'Motors');
async function ensureMotors(){
  if(!state.enginesRoot){
    const target=defaultMotors();
    await protect(target,[state.game]);
    await fs.mkdir(target,{recursive:true});
    state.enginesRoot=await fs.realpath(target);
  }
}
async function readStatus(){
  const installed=await inventory(state.engines);
  const hasValid=Object.values(installed).some(engine=>engine.accessible);
  if(hadValidEmulator&&!hasValid){
    state.wizard={status:'pending',step:1};
    await save();
  }
  hadValidEmulator=hasValid;
  return {state,slots,logs,running:busy,operation:performance.snapshot(),installed,version:app.getVersion(),wizard:wizardState(state)};
}

async function registerDetected(id, option){
  await inside(option.folder,...option.entry.split('/'));
  const prior=state.engines[id];
  const sameEntry=prior?.folder===option.folder&&prior.entry===option.entry&&prior.type===option.type;
  state.engines[id]={
    folder:option.folder,entry:option.entry,type:option.type,
    graphics:prior?.graphics||'lite',version:sameEntry?prior.version:'',
    args:sameEntry?prior.args:[],required:sameEntry?prior.required:[],
    ...(prior?.game?{game:prior.game}:{}),
    ...(option.runtime?{runtime:option.runtime}:{}),
  };
  if(state.wizard?.status==='pending'&&state.wizard.step===3)state.selected=id;
  await save();
  const dependency=await dependencies(id);
  const bindings=await inside(option.folder,'bindings.ini').catch(()=>null);
  return {registered:true,identified:option.identified,folder:option.folder,entry:option.entry,
    settings:bindings?'bindings.ini encontrado.':option.type==='native'?'Perfil Lite documentado aplicado.':'Configuración interna sin verificar.',
    dependencies:dependency.detail};
}

async function dependencies(id=state.selected){
  const engine=state.engines[id];
  if(!engine)return {kind:'pending',detail:'Importa un emulador para comprobar sus dependencias.'};
  if(engine.type==='manual')return {kind:'manual',detail:'Consulta las dependencias en la documentación de tu distribución.'};
  if(engine.type==='lite-script'&&!(engine.runtime&&await inside(engine.folder,...engine.runtime.split('/')).catch(()=>null)))
    return {kind:'missing',detail:'Falta el ejecutable que utiliza Play-Lite.cmd. Vuelve a importar la carpeta completa.'};
  const present=await streamline(engine.folder)||await streamline(sdkRoot());
  return {kind:present?'installed':'optional',detail:present?'Bibliotecas de NVIDIA Streamline encontradas.':'NVIDIA Streamline es opcional para 720p con DLSS. Puedes usar 1080p sin DLSS.'};
}

async function removeEmulator(id){
  engineId(id);
  if(busy||downloading)throw Error('Detén el emulador o espera a que termine la operación en curso.');
  if(!state.engines[id])return;
  if(!await confirm('¿Quitar del launcher?','Se quitará el registro. Los archivos permanecerán en su ubicación.','Quitar'))return;
  const previous=state.engines[id], selected=state.selected;
  delete state.engines[id];
  if(state.selected===id)state.selected='';
  try{await save();}
  catch(error){state.engines[id]=previous;state.selected=selected;throw error;}
  return 'Emulador quitado del launcher. Sus archivos siguen en su ubicación.';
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
  status:readStatus,
  hardware,
  health:checkHealth,
  scanImport:async id=>{
    engineId(id);
    importScan=undefined;
    const root=await folder(null,state.engines[id]?.folder||state.enginesRoot);
    if(!root)return;
    const result=await inspectTree(root,['didgori','lite'].includes(id));
    if(result.recommended!==null)return registerDetected(id,result.options[result.recommended]);
    importScan={id,options:result.options};
    return {...result,folder:root,registered:false};
  },
  importDetected:async index=>{
    const scan=importScan;
    const option=scan?.options[index];
    if(!Number.isInteger(index)||!option)throw Error('Vuelve a seleccionar la carpeta del emulador.');
    if(!await confirm('¿Usar este archivo de inicio?',option.entry+' · Elige solo archivos de una distribución de confianza.','Importar'))return;
    importScan=undefined;
    return registerDetected(scan.id,option);
  },
  openFolder:async id=>{
    const engine=state.engines[engineId(id)];
    if(!engine)throw Error('Importa el emulador primero.');
    const directory=await fs.realpath(engine.folder);
    const error=await shell.openPath(directory);
    if(error)throw Error(error);
  },
  openBindings:async id=>{
    const engine=state.engines[engineId(id)];
    if(engine?.type!=='native')throw Error('Controles sin documentar.');
    const error=await shell.openPath(await inside(engine.folder,'bindings.ini'));
    if(error)throw Error(error);
  },
  emulatorSettings:async id=>{
    const engine=state.engines[engineId(id)];
    if(!engine)throw Error('Importa el emulador primero.');
    const config={...runtimeState(),selected:id};
    const [dependency,game,bindings,readiness]=await Promise.all([dependencies(id),gameFiles(config),
      engine.type==='native'&&inside(engine.folder,'bindings.ini').catch(()=>null),health(config)]);
    return {dependency,game:{...game,folder:gamePath(config)},bindings:Boolean(bindings),ready:readiness.ready};
  },
  pickGame:async id=>{
    engineId(id);
    if(!state.engines[id])throw Error('Importa el emulador primero.');
    const dir=await folder(null,gamePath({...state,selected:id})||undefined);
    if(!dir)return;
    if(busy)throw Error('Detén el proceso antes de cambiar la carpeta.');
    state.engines[id].game=dir;
    await save();
  },
  defaultGame:async id=>{
    if(busy)throw Error('Detén el proceso antes de cambiar la carpeta.');
    const engine=state.engines[engineId(id)];
    if(!engine)return;
    delete engine.game;
    await save();
  },
  reset:async kind=>{
    if(!['initial','factory'].includes(kind))throw Error('Restablecimiento no válido.');
    if(busy||downloading)throw Error('Espera a que termine el proceso actual.');
    const factory=kind==='factory';
    if(!await confirm(factory?'¿Restablecer RatGTAVI de fábrica?':'¿Restablecer la configuración inicial?',
      factory?'Se borrarán las rutas, preferencias, historial y registros de emuladores de RatGTAVI. Los archivos del juego y las carpetas instaladas se conservarán.':
      'Se quitará la ruta del juego, se volverá a usar la carpeta recomendada y se reiniciará el tutorial. Los emuladores registrados se conservarán.','Restablecer'))return;
    state=factory?initial():{...state,setup:false,game:'',enginesRoot:'',wizardVersion:3};
    state.wizard={status:'pending',step:1};
    if(factory){logs=[];await flushLogs();}
    await ensureMotors();
    await save();
  },
  repair:async ()=>{
    if(busy||downloading)throw Error('Espera a que termine el proceso actual.');
    if(!state.engines[state.selected]){
      for(const [id,engine] of Object.entries(state.engines)){
        if(await inside(engine.folder,...engine.entry.split('/')).catch(()=>null)){state.selected=id;break;}
      }
    }
    const engine=state.engines[state.selected];
    if(engine?.type==='native'&&!graphicsModes.includes(engine.graphics))engine.graphics='base';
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
  dependencies,
  wizard:async event=>{
    const current=wizardState(state);
    const choice=current.choice||state.selected;
    const installed=await inventory(state.engines);
    if(event==='restart')state.wizard={status:'pending',step:1};
    else if(event==='resume')state.wizard={...current,status:'pending'};
    else if(event&&typeof event==='object'&&event.choose)state.wizard={status:'pending',step:2,choice:engineId(event.choose)};
    else if(event&&typeof event==='object'&&[1,3,4,5,6].includes(event.open))
      state.wizard={status:'pending',step:event.open,choice:state.selected||choice};
    else if(event==='skip')state.wizard={...current,status:'skipped'};
    else if(Number.isInteger(event)&&event>=1&&event<=LAST_STEP){
      if(event>current.step+1)throw Error('Avanza un paso cada vez.');
      if(event>current.step){
        if(!choice)throw Error('Elige un emulador.');
        if(current.step>=3&&(!installed[choice]?.accessible||state.selected!==choice))throw Error('Importa y selecciona el emulador.');
        if(current.step===4){
          const game=await gameFiles(state);
          if(!game.ok)throw Error(game.detail);
        }
        if(current.step===5&&(await dependencies()).kind==='missing')throw Error('Resuelve primero las dependencias obligatorias.');
      }
      state.wizard={status:'pending',step:event,choice};
    }else if(event==='finish'){
      if(current.step!==LAST_STEP)throw Error('Completa los pasos del asistente.');
      const readiness=await checkHealth();
      if(!readiness.ready)throw Error(readiness.items.find(item=>item.blocking).message);
      state.setup=true;
      state.wizard={status:'complete',step:LAST_STEP};
    }else throw Error('Operación del asistente no válida.');
    state.wizardVersion=3;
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
    const dir=await fs.realpath(local(data.folder));
    const type=['didgori','lite'].includes(id) && data.type==='native'?'native':'manual';
    const entry=type==='native'?'victory.exe':data.entry;
    if (!valid(entry,240) || !executableName(entry)) throw Error('Indica un archivo .exe, .cmd o .bat dentro de la carpeta.');
    await inside(dir,entry);
    const required=type==='native'?[]:list(data.required);
    if (required.some(name=>!name || /[\\/:*?"<>|]/.test(name) || ['.','..'].includes(name))) throw Error('Indica nombres de archivos del juego sin rutas.');
    const args=type==='native'?[]:list(data.args);
    if(/\.(cmd|bat)$/i.test(entry)&&args.length)throw Error('Los scripts se ejecutan sin argumentos personalizados.');
    state.engines[id]={type,folder:dir,entry,required,args,version:valid(data.version,80)?data.version:'',graphics:state.engines[id]?.type===type ? state.engines[id].graphics : 'lite',game:state.engines[id]?.game};
    if(state.wizard?.status==='pending'&&state.wizard.step===3)state.selected=id;
    await save();
  },
  forget:removeEmulator,
  graphics:async ({id,value})=>{
    if(busy)throw Error('Detén el proceso antes de cambiar la configuración.');
    const engine=state.engines[engineId(id)];
    if(engine?.type!=='native'||!graphicsModes.includes(value))throw Error('Perfil no admitido.');
    if(value!=='base'&&!(await streamline(engine.folder))&&!(await streamline(sdkRoot())))
      throw Error('Instala NVIDIA Streamline para utilizar DLSS.');
    engine.graphics=value;
    await save();
  },
  diagnose:async ()=>{
    try {const ready=await prepareEngine(); return {ok:true,notices:ready.notices};}
    catch(error) {return {ok:false,notices:[labelError(error)]};}
  },
  launch,
  cancelPerformance:()=>cacheController?.abort(),
  stop:()=>{
    if(performance.snapshot()?.status==='running')throw Error('Esta operación debe terminar para conservar la integridad de la caché.');
    if (child && !child.kill()) throw Error('No se pudo detener el proceso.'); },
  copyLogs:()=>clipboard.writeText(logText()),
  export:async ()=>{
    const result=await dialog.showSaveDialog(win,{defaultPath:'RatGTAVI-registros.txt',filters:[{name:'Texto',extensions:['txt']}]});
    if (!result.canceled) await fs.writeFile(local(result.filePath),logText(),'utf8');
  },
  cache:async (targetId=state.selected)=>{
    if(busy||downloading)throw Error('Espera a que termine la operación en curso.');
    const id=engineId(targetId);
    if(state.engines[id]?.type!=='native')throw Error('El emulador no tiene una caché gestionada.');
    const parent=cacheRoot(),target=path.join(parent,id);
    async function validate(){
      const [root,item,profileDir]=await Promise.all([fs.lstat(parent),fs.lstat(target),fs.realpath(app.getPath('userData'))]);
      const canonical=path.join(profileDir,'shader-cache',id);
      if(!root.isDirectory()||root.isSymbolicLink()||!item.isDirectory()||item.isSymbolicLink()||await fs.realpath(target)!==canonical)
        throw Error('La caché no tiene la estructura esperada.');
      await protect(canonical,[state.game,...Object.values(state.engines).flatMap(engine=>[engine.folder,engine.game])]);
      return canonical;
    }
    busy=true;
    performance.start('cache',id);
    emit({running:true});
    try{
      let directory;
      try{directory=await validate();}
      catch(error){
        if(error.code!=='ENOENT')throw error;
        performance.update({total:0,done:0,removedBytes:0},true);
        performance.finish('success','No hay archivos de caché para limpiar.');
        return false;
      }
      if(!await confirm('¿Enviar la caché de shaders y pipelines a la papelera?',directory,'Enviar a la papelera')){
        performance.finish('cancelled','La caché se ha conservado.');
        return false;
      }
      cacheController=new AbortController();
      performance.update({phase:'scanning',cancellable:true},true);
      const {files,bytes}=await cacheInventory(directory,cacheController.signal,
        ({files,bytes})=>performance.update({scanned:files,scannedBytes:bytes}));
      await validate();
      cacheController.signal.throwIfAborted();
      cacheController=undefined;
      performance.update({phase:'moving',total:files,done:0,cancellable:false},true);
      await shell.trashItem(directory);
      performance.update({done:files,removedBytes:bytes},true);
      performance.finish('success','Caché enviada a la papelera. Para recuperar espacio en disco, vacía la papelera cuando ya no la necesites.');
      log('info','Caché enviada a la papelera: '+files+' archivos, '+bytes+' bytes.');
      return true;
    }catch(error){
      if(cacheController?.signal.aborted){
        performance.finish('cancelled','La caché se ha conservado.');
        return false;
      }
      performance.finish('error',labelError(error));
      log('error',labelError(error));
      throw error;
    }finally{
      cacheController=undefined;
      busy=false;
      emit({running:false});
    }
  },
  report:async ()=>clipboard.writeText(redact(JSON.stringify(await hardware(),null,2))),
  restore:async (id=state.selected)=>{
    if(busy)throw Error('Detén el proceso antes de cambiar la configuración.');
    const engine=state.engines[engineId(id)];
    if(engine?.type!=='native')return;
    if(await confirm('¿Restaurar los ajustes gráficos?','Se recuperará el perfil Lite documentado para este emulador.','Restaurar')){
      engine.graphics='lite';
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
  projectLink:kind=>{
    if(!['repository','issues'].includes(kind))throw Error('Enlace no válido.');
    return shell.openExternal('https://github.com/filipireneusz23/RatGTAVI'+(kind==='issues'?'/issues':''));
  },
  defaultBanner:async ()=>{state.banner='';await save();},
  docs:id=>{
    const source=slots.find(slot=>slot.id===id)?.source;
    if(!source)throw Error('Este emulador no tiene un repositorio público verificable.');
    return shell.openExternal(source);
  },
  nvidia:async ()=>{
    if(await confirm('¿Abrir el repositorio de NVIDIA Streamline?','Consulta la versión y los pasos indicados en el README de tu emulador.','Abrir')) await shell.openExternal('https://github.com/NVIDIA-RTX/Streamline');
  },
  setSplash:async enabled=>{
    if(typeof enabled!=='boolean') throw Error('Preferencia no válida.');
    state.splash=enabled; await save();
  },
  cancelDownload:()=>downloadController?.abort(),
  installNvidia:async (id=state.selected)=>{
    if(downloading || busy) throw Error('Hay otra operación en curso.');
    if(!['native','lite-script'].includes(state.engines[id]?.type)) throw Error('Este emulador no usa el adaptador Didgori.');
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
  const installed=await inventory(state.engines);
  hadValidEmulator=Object.values(installed).some(engine=>engine.accessible);
  state.wizard=initialWizard(state,hadValidEmulator,(await checkHealth()).ready);
  state.wizardVersion=3;
  await save();
  win=new BrowserWindow({width:1280,height:840,minWidth:780,minHeight:620,frame:false,show:false,center:true,backgroundColor:'#0B0812',icon:path.join(__dirname,'../build/icon.ico'),
    webPreferences:{preload:path.join(__dirname,'preload.cjs'),sandbox:true,contextIsolation:true,nodeIntegration:false}});
  win.webContents.setWindowOpenHandler(()=>({action:'deny'}));
  win.webContents.on('will-navigate',event=>event.preventDefault());
  win.webContents.session.setPermissionRequestHandler((_contents,_permission,callback)=>callback(false));
  win.webContents.session.setPermissionCheckHandler(()=>false);
  let mutation;
  const exclusive=new Set(['forget','launch','select','import','importDetected','pick','recommendedFolder','graphics','reset','repair','scanImport','pickGame','defaultGame','installNvidia','restore','cache','wizard']);
  ipcMain.handle('vi:request',async (event,action,data)=>{
    if(event.sender!==win.webContents || event.senderFrame!==win.webContents.mainFrame || typeof action!=='string' || !Object.hasOwn(handlers,action)) return {error:'Solicitud no permitida.'};
    const locks=exclusive.has(action);
    if(locks&&(mutation||(busy&&performance.snapshot()?.status==='running')))return {error:'Espera a que termine la operación en curso.'};
    if(locks)mutation=action;
    try {return {value:await handlers[action](data)};}
    catch(error){return {error:labelError(error)};}
    finally{if(locks)mutation=undefined;}
  });
  let closeWarning=false;
  win.on('close',event=>{
    if (!busy && !downloading && !mutation) return;
    event.preventDefault();
    if(closeWarning)return;
    closeWarning=true;
    void dialog.showMessageBox(win,{type:'warning',message:'Hay una operación en curso',
      detail:'Espera a que termine o usa el botón de cancelación cuando esté disponible.'})
      .catch(error=>log('aviso',labelError(error)))
      .finally(()=>{closeWarning=false;});
  });
  win.once('ready-to-show',()=>win.show());
  const presentation=state.splash===false?'off':'on';
  if(development)await win.loadURL('http://127.0.0.1:5173/?presentation='+presentation);
  else await win.loadFile(index,{query:{presentation}});
  void updates.start({packaged:app.isPackaged,portable:Boolean(process.env.PORTABLE_EXECUTABLE_FILE),resources:process.resourcesPath})
    .catch(error=>log('aviso','Actualizaciones: '+labelError(error)));
});
app.on('window-all-closed',()=>{updates.stop();void flushLogs().catch(()=>{}).finally(()=>app.quit());});
