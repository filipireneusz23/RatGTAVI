const fs=require('node:fs/promises');
const {createReadStream}=require('node:fs');
const {createHash}=require('node:crypto');
const yaml=require('js-yaml');
const {isSafePackage}=require('../electron/updates.cjs');
const {build,Platform,Arch}=require('electron-builder');
const {version}=require('../package.json');

async function main(){
  const repo=(process.env.GITHUB_REPOSITORY||'').match(/^([A-Za-z0-9][A-Za-z0-9_.-]*)\/([A-Za-z0-9][A-Za-z0-9_.-]*)$/);
  if(!repo)throw Error('Indica el repositorio real en GITHUB_REPOSITORY (propietario/repositorio).');
  if(!/^\d+\.\d+\.\d+$/.test(version)||process.env.GITHUB_REF_TYPE==='tag'&&process.env.GITHUB_REF_NAME!=='v'+version){
    throw Error('La etiqueta debe coincidir con la versión estable de package.json.');
  }
  const matches=(await fs.readFile('CHANGELOG.md','utf8')).split(/^## /m).slice(1);
  const section=matches.find(text=>text.split(/\r?\n/,1)[0].trim()===version);
  const notes=section?.slice(section.indexOf('\n')+1).trim();
  if(!notes)throw Error('Añade las notas de '+version+' bajo un encabezado ## '+version+' en CHANGELOG.md.');
  await build({
    targets:Platform.WINDOWS.createTarget(['nsis','portable'],Arch.x64),
    config:{publish:[{provider:'github',owner:repo[1],repo:repo[2],releaseType:'release'}]},
    publish:'never'
  });
  const metadata=yaml.load(await fs.readFile('release/latest.yml','utf8'));
  const config=yaml.load(await fs.readFile('release/win-unpacked/resources/app-update.yml','utf8'));
  if(!isSafePackage(metadata)||metadata.version!==version||config.provider!=='github'||config.owner!==repo[1]||config.repo!==repo[2]){
    throw Error('Los metadatos de actualización no coinciden con el instalador y el repositorio de esta compilación.');
  }
  const installer='release/'+metadata.files[0].url;
  const hash=createHash('sha512');
  for await(const chunk of createReadStream(installer))hash.update(chunk);
  if(hash.digest('base64')!==metadata.files[0].sha512||(await fs.stat(installer)).size!==metadata.files[0].size){
    throw Error('El SHA-512 o el tamaño de latest.yml no coincide con el instalador.');
  }
  for(const name of [installer+'.blockmap','release/RatGTAVI-Portable-'+version+'.exe']){
    if(!(await fs.stat(name)).size)throw Error('Falta el artefacto '+name);
  }
  await fs.writeFile('release/NOTAS.md',notes+'\n');
}
main().catch(error=>{console.error(error);process.exitCode=1;});
