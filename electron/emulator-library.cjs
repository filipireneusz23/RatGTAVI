const fs = require('node:fs/promises');
const path = require('node:path');
const {randomUUID} = require('node:crypto');
const {inside} = require('./adapters.cjs');

const marker = '.ratgtavi-installation.json';
const uuid = '[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}';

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

async function recordInstallation(root, id, source) {
  const token = randomUUID();
  await fs.writeFile(path.join(source, marker), JSON.stringify({id, token}), {flag:'wx'});
  const folder = path.join(root, id+'-'+token);
  await fs.rename(source, folder);
  return {folder, managed:{root, token}};
}

async function ownedFolder(id, engine, protectedPaths = []) {
  const {root, token} = engine.managed ?? {};
  if (!root || !path.isAbsolute(root) || !new RegExp('^'+uuid+'$').test(token ?? '') ||
    engine.folder !== path.join(root, id+'-'+token)) throw Error('La carpeta no tiene un registro de instalación gestionada.');
  if (await fs.realpath(root) !== root || await fs.realpath(engine.folder) !== engine.folder ||
    !(await fs.lstat(engine.folder)).isDirectory()) throw Error('La ruta de la instalación ha cambiado.');
  const file = path.join(engine.folder, marker);
  if (!(await fs.lstat(file)).isFile()) throw Error('El identificador de instalación no es válido.');
  const saved = JSON.parse(await fs.readFile(file, 'utf8'));
  if (saved.id !== id || saved.token !== token) throw Error('El identificador de instalación no coincide.');
  await protect(engine.folder, protectedPaths);
  return engine.folder;
}

async function inventory(engines) {
  return Object.fromEntries(await Promise.all(Object.entries(engines).map(async ([id, engine]) => {
    const entries = [engine.entry, ...(engine.type === 'lite-script' ? [engine.runtime] : [])];
    const accessible = (await Promise.all(entries.map(entry =>
      entry && inside(engine.folder, ...entry.split('/')).catch(() => null)))).every(Boolean);
    const managed = Boolean(await ownedFolder(id, engine).catch(() => null));
    return [id, {accessible, managed}];
  })));
}

function verifiedPackage(releases, assets) {
  // This is the documented Didgori Lite layout, listed under the Didgori adapter.
  let candidate;
  for (const release of releases) {
    const asset = release.assets.find(item =>
      /^(?:didgori[-_.]lite|victory[-_.]lite)(?:[-_.]v?\d+(?:\.\d+){1,2})?[-_.](?:windows|win)(?:[-_.](?:x64|amd64))?\.zip$/i.test(item.name));
    const verified = asset && assets.get(asset.id);
    if (!release.preview && verified && /^v?\d+\.\d+\.\d+$/i.test(release.tag) &&
      (!candidate || newerVersion(release.tag,candidate.version))) {
      candidate = {version:release.tag, asset:verified};
    }
  }
  return candidate;
}

function newerVersion(candidate, current) {
  const parse = value => /^v?(\d+)\.(\d+)\.(\d+)$/i.exec(value ?? '')?.slice(1).map(Number);
  const next = parse(candidate), old = parse(current);
  if (!next || !old) return false;
  const difference = next.findIndex((part, index) => part !== old[index]);
  return difference !== -1 && next[difference] > old[difference];
}

module.exports = {overlaps, protect, recordInstallation, ownedFolder, inventory, verifiedPackage, newerVersion};
