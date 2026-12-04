const fs=require('node:fs/promises');
const path=require('node:path');
const {inside}=require('./adapters.cjs');

const safeScriptPath=value=>!/[\r\n"%!&^()<>|]/.test(value);
const executableName=value=>typeof value==='string' && /^[^\\/:*?"<>|\r\n]+\.(?:exe|cmd|bat)$/i.test(value);
const runtimePaths=['victory.exe','target/diag/victory.exe','target/release/victory.exe'];
async function runtime(folder){
  for(const entry of runtimePaths){
    if(await inside(folder,...entry.split('/')).catch(()=>null))return entry;
  }
}
async function inspect(folder){
  const files=(await fs.readdir(folder,{withFileTypes:true})).filter(file=>file.isFile()).map(file=>file.name);
  const binary=await runtime(folder);
  const batch=files.find(name=>name.toLowerCase()==='play-lite.cmd');
  if(batch&&binary&&await inside(folder,batch).catch(()=>null)){
    return {identified:true,options:[
      {label:'Ejecutable directo · gráficos gestionados por RatGTAVI',entry:binary,type:'native'},
      {label:'Play-Lite.cmd · ajustes propios del emulador',entry:batch,type:'lite-script'}
    ]};
  }
  const candidates=files.filter(name=>executableName(name)&&!(/^(?:game_scarlett_master|ratgtavi|setup|install|uninstall|update|get-|build-|warm)/i.test(name)));
  return {identified:false,options:candidates.map(entry=>({label:entry,entry,type:'manual'}))};
}
function command(config,systemRoot){
  if(!/\.(?:cmd|bat)$/i.test(config.executable))return config;
  if(config.args.length)throw Error('Los scripts .cmd y .bat se ejecutan sin argumentos personalizados.');
  if(![config.executable,config.cwd,config.env.VICTORY_GAME_DIR,config.env.VICTORY_CACHE_DIR,config.env.VICTORY_STREAMLINE_DIR].filter(Boolean).every(safeScriptPath)){
    throw Error('Esta ruta contiene caracteres que CMD podría interpretar. Usa el ejecutable directo o mueve la instalación a una ruta sencilla.');
  }
  if(!systemRoot||!path.win32.isAbsolute(systemRoot))throw Error('No se pudo localizar el intérprete de comandos de Windows.');
  return {...config,executable:path.win32.join(systemRoot,'System32','cmd.exe'),
    args:['/d','/v:off','/s','/c','""%RATGTAVI_SCRIPT%""'],env:{...config.env,RATGTAVI_SCRIPT:config.executable},windowsVerbatimArguments:true};
}

async function inspectTree(root, integrated) {
  const found=[];
  let folders=[root], compressed=false;
  for(let depth=0;depth<=3&&folders.length;depth++){
    const next=[];
    for(const folder of folders){
      const files=await fs.readdir(folder,{withFileTypes:true}).catch(error=>{
        if(folder===root)throw error;
        return null;
      });
      if(!files)continue;
      compressed ||= files.some(file=>file.isFile()&&/\.(?:zip|7z|rar)$/i.test(file.name));
      const detected=await inspect(folder);
      const options=integrated&&detected.identified ? detected.options : detected.options.map(option=>({...option,label:option.entry,type:'manual'}));
      for(const option of options){
        if(await inside(folder,...option.entry.split('/')).catch(()=>null))
          found.push({...option,folder,identified:integrated&&detected.identified,
            ...(option.type==='lite-script'?{runtime:detected.options[0].entry}:{})});
      }
      for(const file of files){
        if(next.length>=32)break;
        if(!file.isDirectory()||['.git','logs','nvidia-sdk','target'].includes(file.name.toLowerCase()))continue;
        const candidate=path.join(folder,file.name);
        if(await fs.realpath(candidate).catch(()=>null)===candidate)next.push(candidate);
      }
    }
    folders=next;
  }
  const native=found.filter(option=>option.type==='native');
  return {options:found, recommended:native.length===1?found.indexOf(native[0]):null,compressed};
}

module.exports={inspect,inspectTree,command,executableName};
