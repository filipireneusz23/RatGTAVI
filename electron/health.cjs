const fs=require('node:fs/promises');
const {gameFiles,enginesFolder}=require('./wizard.cjs');
const {inside,prepare,streamline}=require('./adapters.cjs');
const {command}=require('./engines.cjs');
const {overlaps}=require('./emulator-library.cjs');

async function health(config){
  const items=[];
  const add=(id,state,message,step,blocking=false)=>items.push({id,state,message,step,blocking});
  const engine=config.engines[config.selected];
  const [game,folder]=await Promise.all([gameFiles(config),enginesFolder(config.enginesRoot)]);
  add('game',game.ok?'ok':config.game?'error':'pending',game.detail,2,!game.ok);
  const paths=await Promise.all([config.game,config.enginesRoot].filter(Boolean).map(dir=>fs.realpath(dir).catch(()=>null)));
  const overlap=paths.length===2&&overlaps(...paths);
  const full=folder.free===0;
  add('folder',folder.ok&&!overlap&&!full?'ok':config.enginesRoot?'error':'pending',
    overlap?'La carpeta de emuladores coincide con la del juego.':full?'La unidad de emuladores no tiene espacio libre.':folder.detail,4,!folder.ok||overlap||full);
  add('engine',engine?'ok':Object.keys(config.engines).length?'error':'pending',
    engine?'Emulador seleccionado: '+config.selected+'.':Object.keys(config.engines).length?'Selecciona un emulador instalado.':'Importa o instala un emulador.',4,!engine);
  if(engine){
    const runtime=engine.type!=='lite-script'||Boolean(engine.runtime&&await inside(engine.folder,...engine.runtime.split('/')).catch(()=>null));
    try{
      await inside(engine.folder,...engine.entry.split('/'));
      if(game.ok && runtime){
        const run=await prepare(config);
        if(process.platform==='win32')command(run,process.env.SystemRoot);
      }
      add('entry','ok','Archivo de inicio accesible.',4);
    }catch(error){add('entry','error',error.code==='ENOENT'?'Falta el ejecutable, el script o la carpeta del emulador.':error.message,4,true);}
    if(engine.type==='manual'){
      add('dependencies','pending','El emulador manual requiere revisar sus dependencias en la documentación.',5);
      add('graphics','ok','El emulador gestiona sus propios gráficos.',6);
    }else{
      const installed=await streamline(engine.folder)||await streamline(config.sdkRoot);
      add('dependencies',!runtime?'error':installed?'ok':'pending',
        !runtime?'Falta el ejecutable de Windows que utiliza Play-Lite.cmd.':installed?'NVIDIA Streamline está disponible.':'Streamline es opcional. Sin él se usa 1080p sin DLSS.',5,!runtime);
      const valid=engine.type==='lite-script'||['lite','base'].includes(engine.graphics);
      add('graphics',valid?'ok':'error',valid?'Configuración gráfica compatible.':'El perfil gráfico guardado dejó de ser compatible.',6,!valid);
    }
  }
  return {ready:!items.some(item=>item.blocking),items};
}
module.exports={health};
