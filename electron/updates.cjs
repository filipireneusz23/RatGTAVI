const fs=require('node:fs/promises');
const path=require('node:path');
const yaml=require('js-yaml');
const {fetch,EnvHttpProxyAgent}=require('undici');

const defaults={automaticCheck:true,automaticDownload:false};
const versionPattern=/^\d+\.\d+\.\d+$/;
const repositoryPart=/^[A-Za-z0-9][A-Za-z0-9_.-]*$/;
const retryable=/ENOTFOUND|EAI_AGAIN|ERR_(?:NAME_NOT_RESOLVED|INTERNET_DISCONNECTED|CONNECTION_RESET|CONNECTION_CLOSED|CONNECTION_ABORTED|TIMED_OUT)|ECONNRESET|ETIMEDOUT|HTTP Error: (?:429|50[0234])/i;

function preferences(saved) {
  return {
    automaticCheck:typeof saved?.automaticCheck==='boolean'?saved.automaticCheck:defaults.automaticCheck,
    automaticDownload:typeof saved?.automaticDownload==='boolean'?saved.automaticDownload:defaults.automaticDownload
  };
}

function feed(config) {
  if(config?.provider!=='github'||config.private||config.host||config.protocol||
    !repositoryPart.test(config.owner||'')||!repositoryPart.test(config.repo||''))return null;
  return {owner:config.owner,repo:config.repo};
}

function isSafePackage(info) {
  if(!versionPattern.test(info?.version||'')||!Array.isArray(info.files)||info.files.length!==1)return false;
  const [file]=info.files;
  return file.url==='RatGTAVI-Setup-'+info.version+'.exe'&&
    typeof file.sha512==='string'&&/^[A-Za-z0-9+/]{86}==$/.test(file.sha512)&&
    Number.isSafeInteger(file.size)&&file.size>0;
}

function notes(value) {
  if(typeof value==='string')return value.slice(0,20000);
  if(Array.isArray(value))return value.map(item=>String(item?.note||'')).join('\n\n').slice(0,20000);
  return '';
}

function releaseInfo(info) {
  return {version:info.version,date:info.releaseDate||null,notes:notes(info.releaseNotes),size:info.files[0].size};
}

function errorMessage(error) {
  const message=String(error?.message||error);
  if(retryable.test(message))return 'No se pudo conectar con GitHub o se interrumpió la conexión. Puedes volver a intentarlo.';
  if(/sha512|checksum|signature|publisher/i.test(message))return 'Se rechazó el paquete porque su integridad o firma no coincide.';
  return 'No se pudo completar la actualización: '+message.slice(0,400);
}

function createUpdates({version,blocked,platform=process.platform,preferencesFor,savePreferences,emit,confirm,flush,updaterFactory}) {
  let manifest, updater, timer, task, installing=false;
  let latest=null, checkedAt=null, error=null, progress=null, phase='idle', dismissed=null;
  let reason='El instalador no tiene un repositorio de actualizaciones configurado.';
  let packagesPreloaded=false;
  const snapshot=()=>({version,phase,latest,checkedAt,error,progress,dismissed,reason,installBlocked:blocked(),
    preferences:preferences(preferencesFor())});
  const notify=()=>emit(snapshot());
  function withTask(fn) {
    if(task)return task;
    task=Promise.resolve().then(fn).finally(()=>{task=undefined;notify();});
    return task;
  }
  async function check() {
    if(!updater||installing||phase==='ready')return snapshot();
    const available=await withTask(async()=>{
      phase='checking';error=null;notify();
      try{
        const result=await updater.checkForUpdates();
        if(result?.isUpdateAvailable){
          if(!isSafePackage(result.updateInfo)){
            latest=null;
            throw Error('Los metadatos de la publicación no describen un instalador RatGTAVI verificable.');
          }
          latest=releaseInfo(result.updateInfo);
          phase='available';
        }else{
          latest=null;phase='current';
        }
      }catch(problem){error=errorMessage(problem);phase='error';}
      finally{checkedAt=new Date().toISOString();}
      return phase==='available';
    });
    if(available&&phase==='available'&&preferences(preferencesFor()).automaticDownload)await download();
    return snapshot();
  }
  async function download() {
    if(!updater||!latest||!['available','error'].includes(phase))return snapshot();
    await withTask(async()=>{
      phase='downloading';error=null;progress=null;notify();
      try{
        try{await updater.downloadUpdate();}
        catch(problem){if(!retryable.test(String(problem?.message||problem)))throw problem;await updater.downloadUpdate();}
        packagesPreloaded=true;
        phase='ready';
      }catch(problem){phase='error';error=errorMessage(problem);}
    });
    return snapshot();
  }
  async function install() {
    if(phase!=='ready'||!packagesPreloaded||installing)return snapshot();
    if(blocked())throw Error('Cierra el emulador y espera a que acaben las operaciones activas antes de actualizar.');
    installing=true;
    try{
      if(await confirm()){
        await flush();
        if(blocked())throw Error('Hay una operación activa. Puedes instalar la actualización cuando termine.');
        updater.quitAndInstall(false,true);
        return snapshot();
      }
    }catch(problem){installing=false;throw problem;}
    installing=false;
    return snapshot();
  }
  async function history() {
    if(!manifest)return [];
    const dispatcher=new EnvHttpProxyAgent();
    try{
      const response=await fetch('https://api.github.com/repos/'+manifest.owner+'/'+manifest.repo+'/releases?per_page=20',{
        dispatcher,redirect:'error',signal:AbortSignal.timeout(10000),headers:{Accept:'application/vnd.github+json'}
      });
      if(!response.ok)throw Error('GitHub respondió con HTTP '+response.status+'.');
      const list=await response.json();
      return list.filter(item=>!item.draft&&!item.prerelease&&/^v\d+\.\d+\.\d+$/.test(item.tag_name))
        .map(item=>({version:item.tag_name.slice(1),date:item.published_at||null,notes:notes(item.body)}));
    }finally{await dispatcher.destroy();}
  }
  async function setPreference(data) {
    if(!Object.hasOwn(defaults,data?.key)||typeof data.value!=='boolean')throw Error('Preferencia de actualización no válida.');
    const next={...preferences(preferencesFor()),[data.key]:data.value};
    await savePreferences(next);
    notify();
    if(data.key==='automaticCheck'&&data.value)void check();
    if(data.key==='automaticDownload'&&data.value&&phase==='available')void download();
    return snapshot();
  }
  function refreshAvailability(){notify();}
  async function start({packaged,portable,resources,interval=4*60*60*1000}) {
    if(!packaged)reason='Las actualizaciones del instalador están deshabilitadas en desarrollo.';
    else if(portable)reason='La edición portable se actualiza sustituyendo el ejecutable manualmente.';
    else if(platform!=='win32')reason='La actualización automática está disponible para el instalador de Windows.';
    else {
      try{manifest=feed(yaml.load(await fs.readFile(path.join(resources,'app-update.yml'),'utf8')));}
      catch{manifest=null;}
      if(manifest){
        updater=updaterFactory?updaterFactory():require('electron-updater').autoUpdater;
        updater.autoDownload=false;
        updater.autoInstallOnAppQuit=false;
        updater.allowPrerelease=false;
        updater.allowDowngrade=false;
        updater.on('download-progress',data=>{
          progress={percent:data.percent,transferred:data.transferred,total:data.total,bytesPerSecond:data.bytesPerSecond};
          notify();
        });
        updater.on('error',problem=>{
          if(installing){
            installing=false;error=errorMessage(problem);notify();
          }
        });
        reason=null;
        if(preferences(preferencesFor()).automaticCheck)void check();
        timer=setInterval(()=>{if(preferences(preferencesFor()).automaticCheck)void check();},interval);
        timer.unref();
      }
    }
    notify();
  }
  return {snapshot,start,stop:()=>clearInterval(timer),check,download,install,history,setPreference,refreshAvailability,
    dismiss:()=>{dismissed=latest?.version||null;notify();return snapshot();}};
}
module.exports={createUpdates,preferences,feed,isSafePackage};
