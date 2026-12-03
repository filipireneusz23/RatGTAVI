const fs=require('node:fs/promises');
const {createWriteStream}=require('node:fs');
const {pipeline}=require('node:stream/promises');
const path=require('node:path');
const yauzl=require('yauzl');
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
  if(batch&&binary){
    return {identified:true,options:[
      {label:'Ejecutable directo · gráficos gestionados por RatGTAVI',entry:binary,type:'native'},
      {label:'Play-Lite.cmd · ajustes propios del motor',entry:batch,type:'lite-script'}
    ]};
  }
  const candidates=files.filter(name=>executableName(name)&&!(/^(?:game_scarlett_master|setup|install|uninstall|update|get-|build-|warm)/i.test(name)));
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

async function unpack(archive,root,onProgress){
  const zip=await yauzl.openPromise(archive,{lazyEntries:true,strictFileNames:true});
  let entries=0,bytes=0;
  try {
    for await(const entry of zip.eachEntry()){
      const name=entry.fileName;
      const parts=name.replace(/\/$/,'').split('/');
      if(parts.some(part=>!part||part==='.'||part==='..'||/[:*?"<>|\\\x00-\x1f]|[ .]$/.test(part)||
        /^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/i.test(part)) ||
        ((entry.externalFileAttributes>>>16)&0xf000)===0xa000)throw Error('El paquete contiene una ruta no permitida.');
      bytes+=entry.uncompressedSize;
      if(++entries>5000||bytes>4*1024**3)throw Error('El paquete excede el límite de extracción.');
      const target=path.join(root,...parts);
      if(name.endsWith('/'))await fs.mkdir(target,{recursive:true});
      else {
        await fs.mkdir(path.dirname(target),{recursive:true});
        await pipeline(await zip.openReadStreamPromise(entry),createWriteStream(target,{flags:'wx'}));
      }
      onProgress(Math.floor(entries/zip.entryCount*100));
    }
  } finally { zip.close(); }
  for(const candidate of [root,...(await fs.readdir(root,{withFileTypes:true})).filter(item=>item.isDirectory()).map(item=>path.join(root,item.name))]){
    if((await inspect(candidate)).identified)return candidate;
  }
  throw Error('El ZIP no contiene la estructura documentada de Didgori Lite.');
}
module.exports={inspect,command,unpack,executableName};
