const {gameFiles}=require('./wizard.cjs');
const {inside,prepare,streamline,gamePath,graphicsModes}=require('./adapters.cjs');
const {command}=require('./engines.cjs');

async function health(config){
  const items=[];
  const add=(id,state,message,step,blocking=false)=>items.push({id,state,message,step,blocking});
  const engine=config.engines[config.selected];
  const game=await gameFiles(config);
  add('game',game.ok?'ok':gamePath(config)?'error':'pending',game.detail,4,!game.ok);
  add('engine',engine?'ok':Object.keys(config.engines).length?'error':'pending',
    engine?'Emulador seleccionado: '+config.selected+'.':Object.keys(config.engines).length?'Selecciona un emulador importado.':'Importa un emulador.',1,!engine);
  if(engine){
    const runtime=engine.type!=='lite-script'||Boolean(engine.runtime&&await inside(engine.folder,...engine.runtime.split('/')).catch(()=>null));
    try{
      await inside(engine.folder,...engine.entry.split('/'));
      if(game.ok && runtime){
        const run=await prepare(config);
        if(process.platform==='win32')command(run,process.env.SystemRoot);
      }
      add('entry','ok','Archivo de inicio accesible.',3);
    }catch(error){add('entry','error',error.code==='ENOENT'?'Falta el ejecutable, el script o la carpeta del emulador.':error.message,3,true);}
    if(engine.type==='manual'){
      add('dependencies','pending','El emulador manual requiere revisar sus dependencias en la documentación.',5);
      add('graphics','ok','El emulador gestiona sus propios gráficos.',6);
    }else{
      const installed=await streamline(engine.folder)||await streamline(config.sdkRoot);
      add('dependencies',!runtime?'error':installed?'ok':'pending',
        !runtime?'Falta el ejecutable de Windows que utiliza Play-Lite.cmd.':installed?'NVIDIA Streamline está disponible.':'Streamline es opcional. Sin él se usa 1080p sin DLSS.',5,!runtime);
      const valid=engine.type==='lite-script'||graphicsModes.includes(engine.graphics);
      add('graphics',valid?'ok':'error',valid?'Configuración gráfica compatible.':'El perfil gráfico guardado dejó de ser compatible.',6,!valid);
    }
  }
  return {ready:!items.some(item=>item.blocking),items};
}
module.exports={health};
