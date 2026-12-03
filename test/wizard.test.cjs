const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const os=require('node:os');
const path=require('node:path');
const {wizardState,gameFiles,enginesFolder}=require('../electron/wizard.cjs');

test('El progreso conserva estados distintos y reconoce perfiles completados anteriores',()=>{
  assert.deepEqual(wizardState({setup:true}),{status:'pending',step:1});
  assert.deepEqual(wizardState({setup:false}),{status:'pending',step:1});
  assert.deepEqual(wizardState({setup:false,wizardVersion:2,wizard:{status:'skipped',step:5}}),{status:'skipped',step:5});
  assert.deepEqual(wizardState({setup:false,wizard:{status:'pending',step:9}}),{status:'pending',step:1});
});
test('La carpeta del juego comprueba los archivos documentados por el adaptador',async t=>{
  const game=await fs.mkdtemp(path.join(os.tmpdir(),'rat-juego-'));
  t.after(()=>fs.rm(game,{recursive:true,force:true}));
  const config={game,engines:{},selected:'didgori'};
  assert.equal((await gameFiles(config)).ok,false);
  for(const name of ['game_scarlett_master.exe','shaders.rpf']) await fs.writeFile(path.join(game,name),'');
  assert.equal((await gameFiles(config)).ok,true);
  config.engines.didgori={type:'manual',required:['archivo.bin']};
  assert.match((await gameFiles(config)).detail,/archivo\.bin/);
});
test('El directorio de motores comprueba espacio y escritura sin dejar archivos',async t=>{
  const folder=await fs.mkdtemp(path.join(os.tmpdir(),'rat-motores-'));
  t.after(()=>fs.rm(folder,{recursive:true,force:true}));
  const valid=await enginesFolder(folder);
  assert.equal(valid.ok,true);
  assert.ok(valid.free>=0);
  assert.deepEqual(await fs.readdir(folder),[]);
  assert.equal((await enginesFolder(path.join(folder,'ausente'))).ok,false);
});

test('Importa la estructura de Didgori con el script y la variante directa',async t=>{
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'rat-didgori-'));
  t.after(()=>fs.rm(dir,{recursive:true,force:true}));
  const {inspect,command}=require('../electron/engines.cjs');
  await fs.writeFile(path.join(dir,'Play-Lite.cmd'),'@echo off');
  await fs.mkdir(path.join(dir,'target','release'),{recursive:true});
  await fs.writeFile(path.join(dir,'target','release','victory.exe'),'');
  const result=await inspect(dir);
  assert.equal(result.identified,true);
  assert.deepEqual(result.options.map(x=>x.type),['native','lite-script']);
  assert.equal(result.options[1].entry,'Play-Lite.cmd');
  const cmd=command({cwd:'C:\\Motores',executable:'C:\\Motores\\Play-Lite.cmd',env:{},args:[]},'C:\\Windows');
  assert.equal(cmd.executable,'C:\\Windows\\System32\\cmd.exe');
  assert.equal(cmd.env.RATGTAVI_SCRIPT,'C:\\Motores\\Play-Lite.cmd');
  assert.equal(cmd.windowsVerbatimArguments,true);
  assert.throws(()=>command({cwd:'C:\\x & y',executable:'C:\\x & y\\Play-Lite.cmd',env:{},args:[]},'C:\\Windows'),/CMD/);
});

test('El estado impide iniciar con archivos requeridos ausentes o motor movido',async t=>{
  const {health}=require('../electron/health.cjs');
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'rat-health-'));
  t.after(()=>fs.rm(dir,{recursive:true,force:true}));
  const game=path.join(dir,'game'),motors=path.join(dir,'motors'),sdkRoot=path.join(dir,'sdk');
  await Promise.all([fs.mkdir(game),fs.mkdir(motors)]);
  const config={game,enginesRoot:motors,selected:'didgori',engines:{didgori:{type:'native',entry:'victory.exe',folder:motors,graphics:'base'}},sdkRoot,cacheRoot:dir};
  await fs.writeFile(path.join(motors,'victory.exe'),'');
  assert.equal((await health(config)).ready,false);
  for(const name of ['game_scarlett_master.exe','shaders.rpf'])await fs.writeFile(path.join(game,name),'');
  const ready=await health(config);
  assert.equal(ready.ready,true);
  assert.equal(ready.items.find(x=>x.id==='dependencies').blocking,false);
  await fs.rename(path.join(motors,'victory.exe'),path.join(motors,'moved.exe'));
  assert.equal((await health(config)).items.find(x=>x.id==='entry').state,'error');
});
