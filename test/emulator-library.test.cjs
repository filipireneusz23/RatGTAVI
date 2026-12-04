const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const {createRequire} = require('node:module');
const {test} = require('node:test');
const {streamlineFiles} = require('../electron/adapters.cjs');

async function temp(t){
  const dir=await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(),'ratgtavi-test-')));
  t.after(()=>fs.rm(dir,{recursive:true,force:true}));
  return dir;
}

async function startLauncher(dir, network){
  const filename=path.resolve(__dirname,'../electron/main.cjs');
  const realRequire=createRequire(filename);
  let profile, invoke;
  const opened=[],events=[];
  const frame={};
  const webContents={
    mainFrame:frame,send:(_channel,event)=>events.push(event),on(){},setWindowOpenHandler(){},
    session:{setPermissionRequestHandler(){},setPermissionCheckHandler(){}}
  };
  const electron={
    app:{getPath:key=>key==='userData'?profile:dir,setPath:(_key,value)=>{profile=value;},on(){},setAppUserModelId(){},
      requestSingleInstanceLock:()=>true,getVersion:()=> '0.4.6',whenReady:()=>Promise.resolve()},
    BrowserWindow:class {webContents=webContents; once(){} on(){} isDestroyed(){return false;} async loadFile(){}},
    ipcMain:{handle:(_channel,handler)=>{invoke=handler;}},
    dialog:{showOpenDialog:async()=>({filePaths:[network.importFolder]}),showMessageBox:async()=>({response:network.confirm?.()??1})},
    shell:{trashItem:async target=>network.trash?.(target),openExternal:async url=>{opened.push(url);},openPath:async target=>{opened.push(target);return '';}}
  };
  const substitutes={
    electron,
    undici:{EnvHttpProxyAgent:class {},fetch:async()=>assert.fail('La importación no descarga archivos.')},
    './updates.cjs':{preferences:()=>({}),createUpdates:()=>({async start(){},refreshAvailability(){}})}
  };
  const run=vm.runInThisContext('(function(require,__dirname,process){'+await fs.readFile(filename,'utf8')+'\n})',{filename});
  run(id=>Object.hasOwn(substitutes,id)?substitutes[id]:realRequire(id),path.dirname(filename),process);
  for(let tries=0;!invoke && tries<100;tries++)await new Promise(resolve=>setTimeout(resolve,5));
  assert.ok(invoke,'Se registró el IPC del launcher');
  return {
    opened,events,
    request:(action,data)=>invoke({sender:webContents,senderFrame:frame},action,data),
    async read(action,data){
      const result=await this.request(action,data);
      assert.equal(result.error,undefined);
      return result.value;
    },
  };
}

test('El asistente reaparece sin emuladores válidos, abre las fuentes conocidas e importa CMD y BAT con confirmación',async t=>{
  const dir=await temp(t);
  const external=await fs.mkdtemp(path.join(dir,'external-'));
  const config={importFolder:external};
  const app=await startLauncher(dir,config);
  assert.deepEqual((await app.read('status')).wizard,{status:'pending',step:1});
  await app.read('wizard','skip');
  assert.equal((await app.read('status')).wizard.status,'skipped');
  const restarted=await startLauncher(dir,config);
  assert.deepEqual((await restarted.read('status')).wizard,{status:'pending',step:1});
  for(const slot of (await app.read('status')).slots){
    await app.read('wizard',{choose:slot.id});
    assert.equal((await app.read('status')).wizard.choice,slot.id);
    if(slot.source)await app.read('docs',slot.id);
    else assert.match((await app.request('docs',slot.id)).error,/repositorio público/);
  }
  assert.deepEqual(app.opened,[
    'https://github.com/Marvisak/VIctory','https://github.com/trustno1-coder/VIctory-NVIDIA',
    'https://github.com/inshalazeem/didgori','https://github.com/inshalazeem/didgori',
  ]);
  await app.read('wizard',3);
  assert.equal((await app.read('scanImport','didgori-lite')).options.length,0);
  await fs.writeFile(path.join(external,'emulador.zip'),'');
  assert.equal((await app.read('scanImport','didgori-lite')).compressed,true);
  await fs.writeFile(path.join(external,'start.cmd'),'@rem prueba');
  await fs.writeFile(path.join(external,'alternate.bat'),'@rem prueba');
  const scan=await app.read('scanImport','didgori-lite');
  assert.equal(scan.registered,false);
  assert.equal((await app.read('status')).state.engines['didgori-lite'],undefined);
  assert.deepEqual(scan.options.map(item=>item.entry).sort(),['alternate.bat','start.cmd']);
  await app.read('importDetected',scan.options.findIndex(item=>item.entry==='start.cmd'));
  assert.equal((await app.read('status')).state.selected,'didgori-lite');
  await app.read('wizard',4);
  await app.read('openFolder','didgori-lite');
  assert.equal(app.opened.at(-1),await fs.realpath(external));
  await app.read('forget','didgori-lite');
  assert.equal(await fs.readFile(path.join(external,'start.cmd'),'utf8'),'@rem prueba');
  assert.deepEqual((await app.read('status')).wizard,{status:'pending',step:1});
});

test('Migrar de 0.4.4 conserva la selección, los registros y las configuraciones independientes',async t=>{
  const dir=await temp(t);
  const archiveRoot=path.join(dir,'Extraido'), emulator=path.join(archiveRoot,'Didgori','Didgori');
  const game=path.join(dir,'Juego'), profile=path.join(dir,'RatGTAVI');
  await Promise.all([fs.mkdir(emulator,{recursive:true}),fs.mkdir(game),fs.mkdir(profile)]);
  await Promise.all([
    fs.writeFile(path.join(emulator,'victory.exe'),'test'),
    fs.writeFile(path.join(emulator,'Play-Lite.cmd'),'@rem test'),
    fs.writeFile(path.join(game,'game_scarlett_master.exe'),'test'),
    fs.writeFile(path.join(game,'shaders.rpf'),'test'),
  ]);
  const sdk=path.join(emulator,'nvidia-sdk','Streamline','bin','x64');
  await fs.mkdir(sdk,{recursive:true});
  await Promise.all(streamlineFiles.map(name=>fs.writeFile(path.join(sdk,name),'test')));
  const legacy={folder:emulator,entry:'victory.exe',type:'native',required:[],args:[],version:'1.0.0',graphics:'base',managed:{root:dir,token:'legacy'}};
  const history=[{engine:'didgori',date:'2026-12-01',mode:'run',code:0}];
  await fs.writeFile(path.join(profile,'settings.json'),JSON.stringify({
    selected:'didgori',engines:{didgori:legacy},game,wizardVersion:2,wizard:{status:'complete',step:7},history
  }));
  const options={importFolder:archiveRoot};
  const app=await startLauncher(dir,options);
  const initial=await app.read('status');
  assert.equal(initial.state.selected,'didgori');
  assert.equal(initial.wizard.status,'complete');
  assert.deepEqual(initial.state.history,history);
  assert.deepEqual(initial.state.engines.didgori,legacy);
  const imported=await app.read('scanImport','lite');
  assert.equal(imported.registered,true);
  assert.equal(imported.folder,await fs.realpath(emulator));
  assert.equal(imported.entry,'victory.exe');
  await app.read('graphics',{id:'lite',value:'lite-performance'});
  options.importFolder=game;
  await app.read('pickGame','lite');
  assert.equal((await app.read('emulatorSettings','lite')).game.folder,await fs.realpath(game));
  assert.equal((await app.read('status')).state.engines.didgori.graphics,'base');
  await app.read('select','lite');
  const restarted=await startLauncher(dir,options);
  assert.equal((await restarted.read('status')).state.selected,'lite');
  assert.equal((await restarted.read('status')).state.engines.lite.graphics,'lite-performance');
  await restarted.read('forget','didgori');
  assert.equal(await fs.readFile(path.join(emulator,'victory.exe'),'utf8'),'test');
  await fs.rename(path.join(emulator,'victory.exe'),path.join(emulator,'moved.exe'));
  assert.equal((await restarted.read('health')).ready,false);
  assert.equal((await restarted.read('status')).wizard.status,'pending');
});

test('El IPC bloquea operaciones incompatibles y mueve solo la caché seleccionada',async t=>{
  const dir=await temp(t);
  const profile=path.join(dir,'RatGTAVI');
  const cache=path.join(profile,'shader-cache','didgori');
  const other=path.join(profile,'shader-cache','lite');
  const engine=path.join(dir,'engine'),game=path.join(dir,'game');
  await Promise.all([cache,other,engine,game].map(folder=>fs.mkdir(folder,{recursive:true})));
  await Promise.all([cache,other,engine,game].map(folder=>fs.writeFile(path.join(folder,'keep.bin'),'hello')));
  await fs.writeFile(path.join(engine,'victory.exe'),'');
  await fs.writeFile(path.join(profile,'settings.json'),JSON.stringify({
    game,selected:'didgori',engines:{didgori:{type:'native',folder:engine,entry:'victory.exe',graphics:'base'}},
  }));
  let releaseMove, releaseStarted;
  const started=new Promise(resolve=>{releaseStarted=resolve;});
  const move=new Promise(resolve=>{releaseMove=resolve;});
  const canonical=await fs.realpath(cache);
  const app=await startLauncher(dir,{trash:async target=>{
    assert.equal(target,canonical);
    releaseStarted();
    await move;
    await fs.rename(target,path.join(dir,'trash'));
  }});
  const cleaning=app.read('cache','didgori');
  await started;
  try{
    assert.match((await app.request('cache','didgori')).error,/operación en curso/);
    assert.match((await app.request('launch','run')).error,/operación en curso/);
    assert.equal((await app.read('status')).operation.phase,'moving');
    assert.equal((await app.read('status')).operation.cancellable,false);
  }finally{releaseMove();}
  assert.equal(await cleaning,true);
  const {operation}=await app.read('status');
  assert.equal(operation.status,'success');
  assert.equal(operation.done,1);
  assert.equal(operation.removedBytes,5);
  assert.ok(app.events.some(event=>event.operation?.phase==='scanning'));
  for(const folder of [other,engine,game])assert.equal(await fs.readFile(path.join(folder,'keep.bin'),'utf8'),'hello');
  assert.equal(await fs.readFile(path.join(dir,'trash','keep.bin'),'utf8'),'hello');
  assert.equal((await app.request('projectLink','other')).error,'Enlace no válido.');
  await app.read('projectLink','issues');
  assert.equal(app.opened.at(-1),'https://github.com/filipireneusz23/RatGTAVI/issues');
});
