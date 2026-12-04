const fs=require('node:fs/promises');
const path=require('node:path');
const {randomUUID}=require('node:crypto');

function trackPerformance(publish){
  let current,lastSent=0,pending;
  function send(force=false){
    const delay=150-(Date.now()-lastSent);
    if(!force&&delay>0){
      pending??=setTimeout(()=>send(true),delay);
      return;
    }
    clearTimeout(pending);
    pending=undefined;
    lastSent=Date.now();
    publish({...current});
  }
  return {
    snapshot:()=>current&&{...current},
    start(kind,engine){
      current={id:randomUUID(),kind,engine,status:'running',startedAt:Date.now(),warnings:0,errors:0};
      send(true);
    },
    update(fields,force=false){Object.assign(current,fields);send(force);},
    output(line,level){
      const metrics=readProgress(current.kind,line,current);
      current.activity=line.slice(0,320);
      if(level==='error')current.errors++;
      if(level==='aviso')current.warnings++;
      Object.assign(current,metrics);
      send();
    },
    finish(status,message){
      if(status==='success'&&(current.warnings||current.errors||current.failed||current.refused))status='warning';
      Object.assign(current,{status,message,endedAt:Date.now(),cancellable:false});
      send(true);
    }
  };
}

function readProgress(kind,line,previous={}){
  // Formats printed by Didgori's translate::precompile and warm::run.
  const text=line.trim();
  if(kind==='shaders'){
    const match=/^(\d{1,12}) shaders in the cache, (?:(\d{1,12}) do not translate, )?(\d{1,12}) s$/.exec(text);
    if(match){
      const [,done,failed,seconds]=match;
      return {done:Number(done),failed:failed===undefined?previous.failed:Number(failed),sampleSeconds:Number(seconds)};
    }
  }
  if(kind==='warm'){
    const planned=/^\d+ pipelines known, \d+ made before \(.*\), \d+ bad; (\d{1,12}) to make, \d+ processes$/.exec(text);
    if(planned)return {total:Number(planned[1]),processed:0};
    const progress=/^(\d{1,12}) of (\d{1,12}), (\d{1,12}) s$/.exec(text);
    if(progress){
      const [,processed,total,seconds]=progress.map(Number);
      if(processed<=total&&processed>=(previous.processed??0))return {processed,total,sampleSeconds:seconds};
    }
    const summary=/^(\d{1,12}) made in (\d{1,12}) s \((\d{1,12}) have no host pipeline, (\d{1,12}) ended their process\); ms each:/.exec(text);
    if(summary){
      const [,reported,seconds,refused,failed]=summary.map(Number);
      return {done:Math.max(0,reported-refused),refused,failed,
        processed:Math.min(previous.total??Infinity,reported+failed),sampleSeconds:seconds};
    }
  }
  return {};
}

async function cacheInventory(root, signal, progress){
  let files=0,bytes=0;
  const directories=[root];
  while(directories.length){
    signal.throwIfAborted();
    const directory=directories.pop();
    const entries=await fs.opendir(directory);
    for await(const entry of entries){
      signal.throwIfAborted();
      const filename=path.join(directory,entry.name);
      const item=await fs.lstat(filename);
      if(item.isSymbolicLink()||!(item.isDirectory()||item.isFile())||await fs.realpath(filename)!==filename)
        throw Error('La caché contiene un enlace o un archivo especial. No se ha movido ningún archivo.');
      if(item.isDirectory())directories.push(filename);
      else {
        files++;
        bytes+=item.size;
        progress({files,bytes});
      }
    }
  }
  return {files,bytes};
}

module.exports={trackPerformance,readProgress,cacheInventory};
