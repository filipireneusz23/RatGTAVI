const fs=require('node:fs/promises');
const path=require('node:path');
const {gameFiles,enginesFolder}=require('./wizard.cjs');
const {prepare,streamline}=require('./adapters.cjs');
const {command}=require('./engines.cjs');

async function health(config){
  const items=[];
  const add=(id,state,message,step,blocking=false)=>items.push({id,state,message,step,blocking});
  const engine=config.engines[config.selected];
  const [game,folder]=await Promise.all([gameFiles(config),enginesFolder(config.enginesRoot)]);
  add('game',game.ok?'ok':config.game?'error':'pending',game.detail,2,!game.ok);
  const paths=await Promise.all([config.game,config.enginesRoot].filter(Boolean).map(dir=>fs.realpath(dir).catch(()=>null)));
  const overlap=paths.length===2&&paths.every(Boolean)&&path.relative(paths[0],paths[1])==='';
  const full=folder.free===0;
  add('folder',folder.ok&&!overlap&&!full?'ok':config.enginesRoot?'error':'pending',
    overlap?'La carpeta de motores coincide con la del juego.':full?'La unidad de motores no tiene espacio libre.':folder.detail,4,!folder.ok||overlap||full);
  add('engine',engine?'ok':Object.keys(config.engines).length?'error':'pending',
    engine?'Motor seleccionado: '+config.selected+'.':Object.keys(config.engines).length?'Selecciona un motor instalado.':'Importa o instala un motor.',4,!engine);
  if(engine){
    try{
      if(!game.ok){
        const {inside}=require('./adapters.cjs');
        await inside(engine.folder,...engine.entry.split('/'));
      } else {
        const run=await prepare(config);
        if(process.platform==='win32')command(run,process.env.SystemRoot);
      }
      add('entry','ok','Archivo de inicio accesible.',4);
    }catch(error){add('entry','error',error.code==='ENOENT'?'Falta el ejecutable, el script o la carpeta del motor.':error.message,4,true);}
    if(engine.type==='manual'){
      add('dependencies','pending','El motor manual requiere revisar sus dependencias en la documentación.',5);
      add('graphics','ok','El motor gestiona sus propios gráficos.',6);
    }else{
      const installed=await streamline(engine.folder)||await streamline(config.sdkRoot);
      add('dependencies',installed?'ok':'pending',installed?'NVIDIA Streamline está disponible.':'Streamline es opcional. Sin él se usa 1080p sin DLSS.',5);
      const valid=engine.type==='lite-script'||['lite','base'].includes(engine.graphics);
      add('graphics',valid?'ok':'error',valid?'Configuración gráfica compatible.':'El perfil gráfico guardado dejó de ser compatible.',6,!valid);
    }
  }
  return {ready:!items.some(item=>item.blocking),items};
}
module.exports={health};
