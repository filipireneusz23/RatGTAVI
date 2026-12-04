const {test}=require('node:test');
const assert=require('node:assert/strict');
const {EventEmitter}=require('node:events');
const fs=require('node:fs/promises');
const os=require('node:os');
const path=require('node:path');
const {createUpdates,preferences,feed,isSafePackage}=require('../electron/updates.cjs');

const info={version:'0.4.1',releaseDate:'2026-12-03T00:00:00Z',releaseNotes:'Correcciones',
  files:[{url:'RatGTAVI-Setup-0.4.1.exe',size:15000000,sha512:Buffer.alloc(64).toString('base64')}]};

async function fixture(t,initial){
  const resources=await fs.mkdtemp(path.join(os.tmpdir(),'rat-update-'));
  t.after(()=>fs.rm(resources,{recursive:true,force:true}));
  // A local fixture for provider parsing. The fake adapter never contacts GitHub.
  await fs.writeFile(path.join(resources,'app-update.yml'),'provider: github\nowner: electron\nrepo: electron\n');
  const updater=new EventEmitter();
  let prefs=initial||{automaticCheck:false};
  let blocked=false,confirm=true,flushed=0,installed=0,checked=0,downloaded=0;
  let checkImpl=async()=>({isUpdateAvailable:true,updateInfo:info}),downloadImpl=async()=>{};
  updater.checkForUpdates=()=>{checked++;return checkImpl();};
  updater.downloadUpdate=()=>{downloaded++;return downloadImpl();};
  updater.quitAndInstall=(silent,restart)=>{assert.equal(silent,false);assert.equal(restart,true);installed++;};
  const updates=createUpdates({
    version:'0.4.0',platform:'win32',blocked:()=>blocked,preferencesFor:()=>prefs,savePreferences:async value=>{prefs=value;},
    emit:()=>{},confirm:async()=>confirm,flush:async()=>{flushed++;},updaterFactory:()=>updater
  });
  t.after(()=>updates.stop());
  return {resources,updater,updates,setBlocked:value=>{blocked=value;},setConfirmation:value=>{confirm=value;},
    setCheck:impl=>{checkImpl=impl;},setDownload:impl=>{downloadImpl=impl;},
    counts:()=>({flushed,installed,checked,downloaded})};
}

test('Verifica el proveedor, la ruta relativa del instalador y el SHA-512',()=>{
  assert.equal(isSafePackage(info),true);
  assert.equal(isSafePackage({...info,files:[{...info.files[0],url:'https://example.com/RatGTAVI-Setup-0.4.1.exe'}]}),false);
  assert.equal(isSafePackage({...info,files:[{...info.files[0],sha512:'invalido'}]}),false);
  assert.equal(feed({provider:'github',host:'example.com',owner:'electron',repo:'electron'}),null);
  assert.deepEqual(preferences(undefined),{automaticCheck:true,automaticDownload:false});
});

test('Detecta una versión nueva, muestra progreso y exige confirmación antes de reiniciar',async t=>{
  const {resources,updates,updater,setDownload,setConfirmation,setBlocked,counts}=await fixture(t);
  await updates.start({packaged:true,resources});
  assert.equal(updater.autoInstallOnAppQuit,false);
  assert.equal(updater.allowDowngrade,false);
  assert.equal((await updates.check()).latest.version,'0.4.1');
  setDownload(async()=>{
    updater.emit('download-progress',{percent:45,bytesPerSecond:1536,transferred:450,total:1000});
    assert.equal(updates.snapshot().progress.percent,45);
  });
  assert.equal((await updates.download()).phase,'ready');
  setBlocked(true);
  await assert.rejects(updates.install(),/Cierra el emulador/);
  setBlocked(false);
  setConfirmation(false);
  await updates.install();
  assert.equal(counts().installed,0);
  setConfirmation(true);
  await updates.install();
  assert.deepEqual(counts(),{checked:1,downloaded:1,flushed:1,installed:1});
});

test('Informa de falta de conexión, reintenta una descarga interrumpida y detecta versión vigente',async t=>{
  const {resources,updates,setCheck,setDownload,counts}=await fixture(t);
  await updates.start({packaged:true,resources});
  setCheck(async()=>{throw Error('ERR_INTERNET_DISCONNECTED');});
  assert.match((await updates.check()).error,/conexión/);
  setCheck(async()=>({isUpdateAvailable:false,updateInfo:info}));
  assert.equal((await updates.check()).phase,'current');
  setCheck(async()=>({isUpdateAvailable:true,updateInfo:info}));
  await updates.check();
  setDownload(async()=>{if(counts().downloaded===1)throw Error('ECONNRESET');});
  assert.equal((await updates.download()).phase,'ready');
  assert.equal(counts().downloaded,2);
});

test('Activa las comprobaciones periódicas y la descarga de forma independiente',async t=>{
  const {resources,updates,counts}=await fixture(t,{automaticCheck:true,automaticDownload:false});
  await updates.start({packaged:true,resources,interval:10});
  for(let i=0;i<20&&counts().checked<2;i++)await new Promise(resolve=>setTimeout(resolve,10));
  assert.ok(counts().checked>=2);
  assert.equal(counts().downloaded,0);
  await updates.setPreference({key:'automaticDownload',value:true});
  for(let i=0;i<20&&updates.snapshot().phase!=='ready';i++)await new Promise(resolve=>setTimeout(resolve,10));
  assert.equal(updates.snapshot().phase,'ready');
});

test('El portable y el modo de desarrollo no comprueban ni descargan',async t=>{
  const {resources,updates,counts}=await fixture(t);
  await updates.start({packaged:true,portable:true,resources});
  assert.match((await updates.check()).reason,/portable/);
  await updates.start({packaged:false,resources});
  assert.match((await updates.download()).reason,/desarrollo/);
  assert.equal(counts().checked,0);
});
