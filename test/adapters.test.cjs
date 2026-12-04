const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const os=require('node:os');
const path=require('node:path');
const {prepare,inside}=require('../electron/adapters.cjs');

async function fixture(t,type){
  const root=await fs.mkdtemp(path.join(await fs.realpath(os.tmpdir()),'vi prueba & ñ '));
  t.after(()=>fs.rm(root,{recursive:true,force:true}));
  const folder=path.join(root,'motor %LOCALAPPDATA%');
  const game=path.join(root,'Juego $& (acción)');
  await Promise.all([fs.mkdir(folder),fs.mkdir(game)]);
  const engine={folder,type,entry:'victory.exe',required:[],args:[],graphics:'lite'};
  const state={game,engines:{didgori:engine},selected:'didgori',cacheRoot:path.join(root,'cache')};
  await fs.writeFile(path.join(folder,engine.entry),'');
  return {root,folder,game,engine,state};
}
test('El adaptador manual conserva cada argumento y reemplaza la ruta literalmente',async t=>{
  const {state,engine,game}=await fixture(t,'manual');
  engine.args=['--input','{juego}','--title=a & b','%PATH%'];
  engine.required=['datos.bin'];
  await assert.rejects(prepare(state),{code:'ENOENT'});
  await fs.writeFile(path.join(game,'datos.bin'),'');
  assert.deepEqual((await prepare(state)).args,['--input',game,'--title=a & b','%PATH%']);
});
test('La validación rechaza enlaces que escapan de la carpeta',async t=>{
  const {root,game,folder}=await fixture(t,'manual');
  const external=path.join(root,'fuera.txt');
  await fs.writeFile(external,'');
  try{await fs.symlink(external,path.join(game,'link'));}catch(error){
    if(process.platform==='win32'&&error.code==='EPERM')return t.skip('Windows requiere permiso para crear un enlace simbólico.');
    throw error;
  }
  await assert.rejects(inside(game,'link'),/dentro de la carpeta/);
  await assert.rejects(inside(folder,'..','fuera.txt'),/dentro de la carpeta/);
});
test('Didgori aplica el preset Lite y comprueba los componentes antes de activar DLSS',async t=>{
  const {state,game,folder,engine}=await fixture(t,'native');
  await fs.writeFile(path.join(game,'game_scarlett_master.exe'),'');
  await assert.rejects(prepare(state),{code:'ENOENT'});
  await fs.writeFile(path.join(game,'shaders.rpf'),'');
  const run=await prepare(state);
  assert.deepEqual(run.args,['run',path.join(game,'game_scarlett_master.exe'),'--console','series-s','--execute']);
  assert.equal(run.env.VICTORY_WINDOW_KB,'64');
  assert.equal(run.env.VICTORY_DLSS,undefined);
  assert.equal(run.notices.length,1);
  assert.deepEqual((await prepare(state,'shaders')).args.slice(0,3),['shaders',path.join(game,'shaders.rpf'),'--jobs']);
  assert.deepEqual((await prepare(state,'warm')).args.slice(0,2),['warm','--jobs']);
  const sdk=path.join(folder,'nvidia-sdk','Streamline','bin','x64');
  await fs.mkdir(sdk,{recursive:true});
  for(const name of ['sl.interposer.dll','sl.common.dll','sl.dlss.dll','sl.dlss_g.dll','sl.reflex.dll','sl.pcl.dll','nvngx_dlss.dll','nvngx_dlssg.dll'])
    await fs.writeFile(path.join(sdk,name),'');
  const enhanced=await prepare(state);
  assert.equal(enhanced.env.VICTORY_OUTPUT,'1280x720');
  assert.equal(enhanced.env.VICTORY_DLSS_MODE,'quality');
  assert.equal(enhanced.notices.length,0);
  state.engines.lite={...engine,graphics:'lite-performance',game};
  const performance=await prepare({...state,selected:'lite',game:'una ruta general distinta'});
  assert.equal(performance.env.VICTORY_DLSS_MODE,'performance');
  assert.equal(performance.env.VICTORY_GAME_DIR,await fs.realpath(game));
  assert.equal(performance.env.VICTORY_CACHE_DIR,path.join(state.cacheRoot,'lite'));
  assert.equal((await prepare(state)).env.VICTORY_DLSS_MODE,'quality');
});
