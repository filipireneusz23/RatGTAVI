const fs = require('node:fs/promises');
const {createWriteStream} = require('node:fs');
const {pipeline} = require('node:stream/promises');
const path = require('node:path');
const yauzl = require('yauzl');
const {streamlineFiles} = require('./adapters.cjs');

const streamlineRelease = {
  browser_download_url:'https://github.com/NVIDIA-RTX/Streamline/releases/download/v2.14.16/streamline-sdk-v2.14.16.zip',
  size:276016170,
  digest:'sha256:32041e51db0cab709a271b72a352281b690c2abbd669a827809401a5dd23956b'
};

async function installStreamline(archive,work,sdkRoot) {
  const stage=path.join(work,'nvidia-sdk');
  const bin=path.join(stage,'Streamline','bin','x64');
  await fs.mkdir(bin,{recursive:true});
  const licenses=path.join(stage,'licenses');
  await fs.mkdir(licenses);
  const zip=await yauzl.openPromise(archive,{lazyEntries:true});
  const written=new Set(), legal=new Set();
  try {
    for await(const entry of zip.eachEntry()){
      const parts=entry.fileName.split('/');
      const name=parts.at(-1);
      const isLibrary=parts.slice(-3,-1).join('/')==='bin/x64' && !parts.includes('development') && streamlineFiles.includes(name);
      const isLicense=/(?:licen[sc]e|notice|3rd[-_ ]party)/i.test(name) && /\.(?:txt|md|pdf|mit)$/i.test(name)
        && entry.uncompressedSize<=4*1024**2;
      if (!(isLibrary || isLicense)) continue;
      if(isLibrary&&written.has(name)) throw Error('El ZIP contiene bibliotecas duplicadas.');
      const number=legal.size;
      const destination=isLibrary?path.join(bin,name):path.join(licenses,number+'-'+name);
      await pipeline(await zip.openReadStreamPromise(entry),createWriteStream(destination,{flags:'wx'}));
      if(isLibrary) written.add(name);
      else legal.add(entry.fileName);
    }
    await fs.writeFile(path.join(licenses,'fuente.txt'),streamlineRelease.browser_download_url+'\n');
  } finally {zip.close();}
  if(written.size!==streamlineFiles.length) throw Error('El ZIP oficial no contiene todas las bibliotecas documentadas.');
  await fs.rename(stage,path.join(sdkRoot,'nvidia-sdk'));
}
module.exports={installStreamline,streamlineRelease};
