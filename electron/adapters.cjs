const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const lite = require('./lite.json');

const streamlineFiles = ['sl.interposer.dll','sl.common.dll','sl.dlss.dll','sl.dlss_g.dll','sl.reflex.dll','sl.pcl.dll','nvngx_dlss.dll','nvngx_dlssg.dll'];
async function streamline(folder) {
  const segments = ['nvidia-sdk','Streamline','bin','x64'];
  const files = await Promise.all(streamlineFiles.map(name=>inside(folder,...segments,name))).catch(()=>null);
  return files ? path.dirname(files[0]) : null;
}
const repository = 'inshalazeem/didgori';
const slots = [
  {id:'victory',name:'VIctory',note:'Proyecto original de compatibilidad.',requirements:'GitHub ha bloqueado el acceso público. Los requisitos y las descargas actuales no se pudieron comprobar.',source:'https://github.com/Marvisak/VIctory'},
  {id:'nvidia',name:'VIctory NVIDIA',note:'Variante de VIctory para NVIDIA.',requirements:'GitHub ha bloqueado el acceso público. Los requisitos y las descargas actuales no se pudieron comprobar.',source:'https://github.com/trustno1-coder/VIctory-NVIDIA'},
  {id:'lite',name:'VIctory Lite',note:'Nombre que usa el fork público de Didgori.',requirements:'Windows 11 y un equipo con 16 GB de RAM y RTX 2060 de 6 GB en la prueba documentada. Streamline es opcional para DLSS.',source:'https://github.com/'+repository},
  {id:'didgori',name:'Didgori',note:'Fork con perfil de memoria reducida.',requirements:'Windows 11 y un equipo con 16 GB de RAM y RTX 2060 de 6 GB en la prueba documentada. Streamline es opcional para DLSS.',source:'https://github.com/'+repository},
  {id:'didgori-lite',name:'Didgori Lite',note:'Entrada independiente para instalaciones existentes.',requirements:'Sin repositorio público independiente ni requisitos verificados.'}
];
const graphicsModes=['base','lite','lite-performance'];
const gamePath=config=>config.engines[config.selected]?.game||config.game;

async function inside(root, ...parts) {
  const base = await fs.realpath(root);
  const target = await fs.realpath(path.join(base,...parts));
  const relative = path.relative(base,target);
  if (!relative || relative === '..' || relative.startsWith('..'+path.sep) || path.isAbsolute(relative) || !(await fs.stat(target)).isFile()) {
    throw Error('Se esperaba un archivo dentro de la carpeta seleccionada.');
  }
  return target;
}

async function prepare(state, mode = 'run') {
  const engine = state.engines[state.selected];
  if (!engine) throw Error('Importa una instalación del emulador seleccionado.');
  const cwd = await fs.realpath(engine.folder);
  const game = await fs.realpath(gamePath(state));
  if (!(await fs.stat(game)).isDirectory()) throw Error('Selecciona la carpeta del juego.');
  if (engine.type === 'manual') {
    for (const filename of engine.required) await inside(game, filename);
    const executable = await inside(cwd, ...engine.entry.split('/'));
    return {cwd, executable, args:engine.args.map(arg => arg.replaceAll('{juego}', () => game)), env:process.env, notices:[]};
  }
  const gameExe = await inside(game, 'game_scarlett_master.exe');
  const shaders = await inside(game, 'shaders.rpf');
  const runtimeEntry=engine.type==='lite-script'?engine.runtime:engine.entry;
  const executable = await inside(cwd,...(runtimeEntry||'victory.exe').split('/'));
  const env = Object.fromEntries(Object.entries(process.env).filter(([key])=>!key.toUpperCase().startsWith('VICTORY_')));
  Object.assign(env,{VICTORY_GAME_DIR:game, VICTORY_CACHE_DIR:path.join(state.cacheRoot,state.selected)});
  const notices = [];
  if (mode === 'run') {
    Object.assign(env,lite,{VICTORY_LOG:'info'});
    const bindings = await inside(cwd,'bindings.ini').catch(() => null);
    Object.assign(env,{VICTORY_MOUSE_SENS:'3.0', VICTORY_MOUSE_LOOK:bindings?'0':'1', VICTORY_MOUSE_WARP:bindings?'0':'1'});
    if (bindings) env.VICTORY_MNK_BINDINGS = bindings;
    const dlss = await streamline(cwd) || (state.sdkRoot && await streamline(state.sdkRoot));
    if (dlss && engine.graphics !== 'base') {
      Object.assign(env,{VICTORY_STREAMLINE_DIR:dlss, VICTORY_DLSS:'1', VICTORY_DLSS_MODE:engine.graphics==='lite-performance'?'performance':'quality', VICTORY_OUTPUT:'1280x720'});
    } else {
      delete env.VICTORY_DLSS;
      delete env.VICTORY_OUTPUT;
      if (!dlss) notices.push('Streamline ausente. Se aplicará la ruta documentada de 1080p sin DLSS.');
    }
  }
  if(mode==='run'&&engine.type==='lite-script')return {cwd,executable:await inside(cwd,engine.entry),args:[],env,notices};
  const jobs = String(Math.max(2,Math.floor(os.availableParallelism()/2)));
  const args = mode === 'shaders' ? ['shaders',shaders,'--jobs',jobs] :
    mode === 'warm' ? ['warm','--jobs',jobs] : ['run',gameExe,'--console','series-s','--execute'];
  return {cwd,executable,args,env,notices};
}
module.exports = {prepare,inside,slots,gamePath,graphicsModes,streamline,streamlineFiles};
