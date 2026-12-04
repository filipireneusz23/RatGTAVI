const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const {createHash} = require('node:crypto');
const {createRequire} = require('node:module');
const {test} = require('node:test');
const {recordInstallation,ownedFolder,verifiedPackage} = require('../electron/emulator-library.cjs');

// Synthetic ZIP with an inert PE header and a text script. Nothing is executed.
const zip = Buffer.from('UEsDBBQAAAAIAKhWhF0+cM3zFQAAAFoAAAALAAAAdmljdG9yeS5leGXzjWIgGzgAcYArA0NKG7oMEwM3EwBQSwMEFAAAAAgAqFaEXRFupUEYAAAAFgAAAA0AAABQbGF5LUxpdGUuY21kcyhKzVUorswryUgtyUxWSMusKCktSgUAUEsBAhQDFAAAAAgAqFaEXT5wzfMVAAAAWgAAAAsAAAAAAAAAAAAAAIABAAAAAHZpY3RvcnkuZXhlUEsBAhQDFAAAAAgAqFaEXRFupUEYAAAAFgAAAA0AAAAAAAAAAAAAAIABPgAAAFBsYXktTGl0ZS5jbWRQSwUGAAAAAAIAAgB0AAAAgQAAAAAA','base64');
const digest = 'sha256:'+createHash('sha256').update(zip).digest('hex');
const name = 'Didgori-Lite-Windows-x64.zip';
const url = 'https://github.com/inshalazeem/didgori/releases/download/test/'+name;
const release = tag => [{tag_name:tag,assets:[{name,id:1,size:zip.length,digest,browser_download_url:url}]}];

async function temp(t){
  const dir=await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(),'ratgtavi-test-')));
  t.after(()=>fs.rm(dir,{recursive:true,force:true}));
  return dir;
}

async function startLauncher(dir, network){
  const filename=path.resolve(__dirname,'../electron/main.cjs');
  const realRequire=createRequire(filename);
  let profile, invoke;
  const events=[];
  const frame={};
  const webContents={
    mainFrame:frame,send:(_channel,event)=>events.push(event),on(){},setWindowOpenHandler(){},
    session:{setPermissionRequestHandler(){},setPermissionCheckHandler(){}}
  };
  const electron={
    app:{getPath:key=>key==='userData'?profile:dir,setPath:(_key,value)=>{profile=value;},on(){},setAppUserModelId(){},
      requestSingleInstanceLock:()=>true,getVersion:()=> '0.4.4',whenReady:()=>Promise.resolve()},
    BrowserWindow:class {webContents=webContents; once(){} on(){} isDestroyed(){return false;} async loadFile(){}},
    ipcMain:{handle:(_channel,handler)=>{invoke=handler;}},
    dialog:{showOpenDialog:async()=>({filePaths:[network.importFolder]}),showMessageBox:async()=>({response:1})},
    shell:{trashItem:async target=>{
      if(network.trashError)throw Error('Papelera no disponible');
      await fs.rename(target,path.join(dir,'trash',path.basename(target)));
    }}
  };
  const substitutes={
    electron,
    undici:{EnvHttpProxyAgent:class {},fetch:async address=>{
      if(String(address).startsWith('https://api.github.com/'))return Response.json(network.releases);
      assert.equal(String(address),url);
      return new Response(network.payload);
    }},
    './updates.cjs':{preferences:()=>({}),createUpdates:()=>({async start(){},refreshAvailability(){}})}
  };
  const windows=Object.create(process,{platform:{value:network.windows?'win32':process.platform},arch:{value:'x64'}});
  const run=vm.runInThisContext('(function(require,__dirname,process){'+await fs.readFile(filename,'utf8')+'\n})',{filename});
  await fs.mkdir(path.join(dir,'trash'),{recursive:true});
  run(id=>Object.hasOwn(substitutes,id)?substitutes[id]:realRequire(id),path.dirname(filename),windows);
  for(let tries=0;!invoke && tries<100;tries++)await new Promise(resolve=>setTimeout(resolve,5));
  assert.ok(invoke,'Se registró el IPC del launcher');
  return {
    events,
    request:(action,data)=>invoke({sender:webContents,senderFrame:frame},action,data),
    async read(action,data){
      const result=await this.request(action,data);
      assert.equal(result.error,undefined);
      return result.value;
    },
  };
}

test('El IPC conserva la selección antigua, permite importar y avanzar y protege las instalaciones externas',async t=>{
  const dir=await temp(t);
  const external=await fs.mkdtemp(path.join(dir,'external-'));
  const game=await fs.mkdtemp(path.join(dir,'game-'));
  await fs.writeFile(path.join(external,'start.bat'),'@rem prueba');
  const profile=path.join(dir,'RatGTAVI');
  await fs.mkdir(profile);
  const old={folder:external,entry:'start.bat',type:'manual',required:[],args:[],version:'1.0.0'};
  await fs.writeFile(path.join(profile,'settings.json'),JSON.stringify({
    selected:'victory',engines:{victory:old},game,wizardVersion:2,wizard:{status:'pending',step:4}
  }));
  const app=await startLauncher(dir,{releases:[],importFolder:external});
  const initial=await app.read('status');
  assert.equal(initial.state.selected,'victory');
  assert.deepEqual(initial.state.engines.victory,old);
  assert.deepEqual(initial.installed.victory,{accessible:true,managed:false});
  assert.deepEqual(await app.read('emulatorCatalog'),{didgori:null});
  assert.match((await app.request('autoInstall','didgori')).error,/no disponible/);
  assert.match((await app.request('uninstall','victory')).error,/gestionada/);
  assert.equal((await app.read('scanImport')).options[0].entry,'start.bat');
  await app.read('importDetected',{folder:external,entry:'start.bat',id:'nvidia'});
  assert.equal((await app.read('status')).state.selected,'victory');
  await app.read('select','nvidia');
  await app.read('wizard',5);
  assert.equal((await app.read('status')).wizard.step,5);
  await fs.rename(path.join(external,'start.bat'),path.join(external,'moved.bat'));
  assert.equal((await app.read('health')).ready,false);
  assert.equal((await app.read('status')).installed.nvidia.accessible,false);
  assert.match(await app.read('forget','nvidia'),/archivos siguen/);
  assert.equal(await fs.readFile(path.join(external,'moved.bat'),'utf8'),'@rem prueba');
});

test('El IPC instala, actualiza y desinstala solo después de comprobar el ZIP y el registro',async t=>{
  const dir=await temp(t);
  const network={windows:true,releases:release('v1.0.0'),payload:zip.subarray(0,20)};
  const app=await startLauncher(dir,network);
  const root=(await app.read('status')).state.enginesRoot;
  assert.match((await app.request('autoInstall','didgori')).error,/SHA-256/);
  assert.deepEqual(await fs.readdir(root),[]);
  app.events.length=0;
  network.payload=new ReadableStream({start(controller){controller.enqueue(zip.subarray(0,20));}});
  const cancelled=app.read('autoInstall','didgori');
  for(let tries=0;!app.events.some(event=>event.cancellable) && tries<100;tries++)await new Promise(resolve=>setTimeout(resolve,5));
  assert.ok(app.events.some(event=>event.cancellable));
  assert.match((await app.request('uninstall','didgori')).error,/operación en curso/);
  await app.read('cancelDownload');
  assert.match(await cancelled,/cancelada/);
  assert.deepEqual(await fs.readdir(root),[]);
  network.payload=zip;
  assert.match(await app.read('autoInstall','didgori'),/instalado/);
  let status=await app.read('status');
  assert.equal(status.state.selected,'');
  assert.deepEqual(status.installed.didgori,{accessible:true,managed:true});
  assert.ok(app.events.some(event=>event.emulatorOperation?.phase==='downloading'&&event.progress===0));
  assert.ok(app.events.some(event=>event.emulatorOperation?.phase==='installing'));
  assert.ok(app.events.some(event=>event.progress===100));
  await app.read('select','didgori');
  const first=status.state.engines.didgori.folder;
  network.releases=release('v1.1.0');
  network.payload=zip.subarray(0,20);
  assert.match((await app.request('autoInstall','didgori')).error,/SHA-256/);
  status=await app.read('status');
  assert.equal(status.state.engines.didgori.folder,first);
  network.payload=zip;
  await app.read('autoInstall','didgori');
  status=await app.read('status');
  assert.equal(status.state.selected,'didgori');
  assert.equal(status.state.engines.didgori.version,'v1.1.0');
  await assert.rejects(fs.stat(first),{code:'ENOENT'});
  assert.match((await app.request('forget','didgori')).error,/Usa Desinstalar/);
  network.trashError=true;
  assert.match((await app.request('uninstall','didgori')).error,/Papelera/);
  assert.equal((await app.read('status')).state.selected,'didgori');
  network.trashError=false;
  await app.read('uninstall','didgori');
  assert.equal((await app.read('status')).state.selected,'');
  assert.deepEqual(await fs.readdir(root),[]);
});

test('La propiedad registrada no autoriza eliminar rutas del juego u otra instalación',async t=>{
  const dir=await temp(t);
  const source=await fs.mkdtemp(path.join(dir,'staging-'));
  const engine=await recordInstallation(dir,'didgori',source);
  const game=path.join(engine.folder,'game');
  await fs.mkdir(game);
  await fs.writeFile(path.join(game,'personal.txt'),'conservar');
  await assert.rejects(ownedFolder('didgori',engine,[game]),/del juego/);
  await assert.rejects(ownedFolder('didgori',engine,[dir]),/otra instalación/);
  assert.equal(await fs.readFile(path.join(game,'personal.txt'),'utf8'),'conservar');
});

test('El catálogo descarta prelanzamientos, activos sin verificar y ZIP sin destino de Windows',()=>{
  const assets=new Map([[1,{name}],[3,{name:'Didgori-Lite-linux.zip'}]]);
  const releases=[
    {tag:'v2.0.0',preview:true,assets:[{id:1,name}]},
    {tag:'v1.9.0',assets:[{id:3,name:'Didgori-Lite-linux.zip'}]},
    {tag:'v1.8.0',assets:[{id:2,name}]},
    {tag:'v1.0.0',assets:[{id:1,name}]},
    {tag:'v1.1.0',assets:[{id:1,name}]},
  ];
  assert.equal(verifiedPackage(releases,assets).version,'v1.1.0');
});
