const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const os=require('node:os');
const path=require('node:path');
const {test}=require('node:test');
const {readProgress,trackPerformance,cacheInventory}=require('../electron/performance.cjs');

test('Traducción informa un recuento real y fallos sin inventar el total',()=>{
  assert.deepEqual(readProgress('shaders','1000 shaders in the cache, 18 s'),{done:1000,failed:undefined,sampleSeconds:18});
  assert.deepEqual(readProgress('shaders','1725 shaders in the cache, 264 do not translate, 24 s'),{done:1725,failed:264,sampleSeconds:24});
  assert.deepEqual(readProgress('shaders','66% completed'),{});
});

test('El progreso de pipelines distingue intentos de compilaciones correctas',()=>{
  const header='2800 pipelines known, 1100 made before (abc, on GPU), 200 bad; 1500 to make, 8 processes';
  assert.deepEqual(readProgress('warm',header),{total:1500,processed:0});
  assert.deepEqual(readProgress('warm','1000 of 1500, 60 s'),{processed:1000,total:1500,sampleSeconds:60});
  assert.deepEqual(readProgress('warm','800 of 1500, 50 s',{processed:1000}),{});
  assert.deepEqual(readProgress('warm','1501 of 1500, 80 s'),{});
  assert.deepEqual(readProgress('warm','1498 made in 80 s (10 have no host pipeline, 2 ended their process); ms each: median 3',{total:1500}),
    {done:1488,refused:10,failed:2,processed:1500,sampleSeconds:80});
});

test('Las operaciones conservan resultados y muestran una salida parcial como advertencia',()=>{
  const events=[];
  const tracker=trackPerformance(event=>events.push(event));
  tracker.start('shaders','didgori');
  tracker.output('12 shaders in the cache, 3 do not translate, 2 s','info');
  tracker.finish('success','Terminado.');
  assert.equal(events.at(-1).status,'warning');
  assert.equal(tracker.snapshot().failed,3);
  assert.equal(tracker.snapshot().done,12);
  assert.equal(tracker.snapshot().total,undefined);
  tracker.start('cache','lite');
  tracker.finish('cancelled','La caché se ha conservado.');
  assert.equal(tracker.snapshot().status,'cancelled');
  assert.equal(tracker.snapshot().done,undefined);
});

async function fixture(t){
  const temp=await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(),'ratgtavi-cache-')));
  t.after(()=>fs.rm(temp,{recursive:true,force:true}));
  const root=path.join(temp,'shaders');
  await fs.mkdir(root);
  await fs.writeFile(path.join(root,'first.bin'),'abc');
  await fs.mkdir(path.join(root,'nested'));
  await fs.writeFile(path.join(root,'nested','second.bin'),'abcd');
  return {temp,root};
}

test('El inventario de caché cuenta archivos reales y se puede cancelar sin tocarlos',async t=>{
  const {root}=await fixture(t);
  const seen=[];
  assert.deepEqual(await cacheInventory(root,new AbortController().signal,update=>seen.push(update)),{files:2,bytes:7});
  assert.equal(seen.length,2);
  const controller=new AbortController();
  await assert.rejects(cacheInventory(root,controller.signal,()=>controller.abort()),{name:'AbortError'});
  assert.equal(await fs.readFile(path.join(root,'first.bin'),'utf8'),'abc');
});

test('El inventario rechaza enlaces y conserva sus destinos',async t=>{
  const {temp,root}=await fixture(t);
  const personal=path.join(temp,'personal');
  await fs.mkdir(personal);
  await fs.writeFile(path.join(personal,'data.txt'),'conservar');
  await fs.symlink(personal,path.join(root,'link'),'junction');
  await assert.rejects(cacheInventory(root,new AbortController().signal,()=>{}),/enlace/);
  assert.equal(await fs.readFile(path.join(personal,'data.txt'),'utf8'),'conservar');
});
