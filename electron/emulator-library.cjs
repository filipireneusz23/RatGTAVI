const fs = require('node:fs/promises');
const path = require('node:path');
const {inside} = require('./adapters.cjs');

function overlaps(first, second) {
  function contains(base, target) {
    const relative = path.relative(base, target);
    return relative === '' || (!path.isAbsolute(relative) && relative !== '..' && !relative.startsWith('..'+path.sep));
  }
  return Boolean(first && second && (contains(first, second) || contains(second, first)));
}

async function protect(target, paths) {
  for (const other of paths.filter(Boolean)) {
    const canonical = await fs.realpath(other).catch(error => {
      if (error.code !== 'ENOENT') throw error;
      return path.resolve(other);
    });
    if (overlaps(target, canonical)) throw Error('La carpeta coincide con la del juego u otra instalación.');
  }
}

async function inventory(engines) {
  return Object.fromEntries(await Promise.all(Object.entries(engines).map(async ([id, engine]) => {
    const entries = [engine.entry, ...(engine.type === 'lite-script' ? [engine.runtime] : [])];
    const accessible = (await Promise.all(entries.map(entry =>
      entry && inside(engine.folder, ...entry.split('/')).catch(() => null)))).every(Boolean);
    return [id, {accessible}];
  })));
}

module.exports = {overlaps, protect, inventory};
