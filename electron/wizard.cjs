const fs = require('node:fs/promises');
const path = require('node:path');
const { inside } = require('./adapters.cjs');

const LAST_STEP = 7;
function wizardState(config) {
  const prior = config.wizard;
  if(prior?.status==='complete')return {status:'complete',step:LAST_STEP};
  if(prior && config.wizardVersion!==2 && Number.isInteger(prior.step) && prior.step>=3 && prior.step<=8){
    return {...prior,step:Math.max(3,prior.step-1)};
  }
  if (prior && ['pending','skipped','complete'].includes(prior.status) &&
    Number.isInteger(prior.step) && prior.step >= 1 && prior.step <= LAST_STEP) {
    return prior;
  }
  return {status:'pending',step:1};
}

async function gameFiles(config) {
  if (!config.game) return {ok:false,detail:'Selecciona la carpeta de los archivos del juego.'};
  const engine=config.engines[config.selected];
  const required=engine?.type==='manual' ? engine.required : ['game_scarlett_master.exe','shaders.rpf'];
  try {
    if (!(await fs.stat(config.game)).isDirectory()) throw Error();
  } catch {
    return {ok:false,detail:'La carpeta del juego no existe o no se puede abrir.'};
  }
  const missing=[];
  for(const filename of required) {
    try { await inside(config.game,filename); }
    catch { missing.push(filename); }
  }
  return {ok:missing.length===0,detail:missing.length?'Faltan archivos requeridos: '+missing.join(', '):
    required.length?'Archivos requeridos encontrados.':'Carpeta accesible. El adaptador manual no declara archivos requeridos.'};
}

async function enginesFolder(folder) {
  if (!folder) return {ok:false,detail:'Selecciona o crea la carpeta de emuladores.'};
  try {
    const disk=await fs.statfs(folder);
    const probe=await fs.mkdtemp(path.join(folder,'.ratgtavi-'));
    await fs.rmdir(probe);
    return {ok:true,detail:'Carpeta accesible y con permiso de escritura.',free:disk.bavail*disk.bsize};
  } catch {
    return {ok:false,detail:'La carpeta no existe o RatGTAVI no tiene permiso de escritura.'};
  }
}

module.exports={wizardState,gameFiles,enginesFolder,LAST_STEP};
