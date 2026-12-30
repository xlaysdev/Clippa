// IndexedDB autosave and the portable .clippa project file.
const open = () => new Promise((resolve, reject) => {
  const r = indexedDB.open('clippa', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('kv');
  r.onsuccess = () => resolve(r.result);
  r.onerror = () => reject(r.error);
});
const run = async (mode, fn) => {
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('kv', mode);
    const req = fn(tx.objectStore('kv'));
    tx.oncomplete = () => { db.close(); resolve(req?.result); };
    tx.onerror = () => { db.close(); reject(tx.error); };
  });
};

const saved = new Set();
export async function autosave(project, media) {
  const used = new Set(project.assets.map((a) => a.id));
  for (const id of used) {
    if (saved.has(id)) continue;
    const a = media.get(id);
    if (a) { await run('readwrite', (s) => s.put(a.blob, 'asset:' + id)); saved.add(id); }
  }
  await run('readwrite', (s) => s.put(JSON.stringify(project), 'project'));
}

export async function restore(media) {
  const json = await run('readonly', (s) => s.get('project'));
  if (!json) return null;
  const project = JSON.parse(json);
  for (const a of project.assets) {
    const blob = await run('readonly', (s) => s.get('asset:' + a.id));
    if (blob) await media.add(blob, a.name, a.id);
  }
  return project;
}

const dataUrl = (blob) => new Promise((resolve, reject) => {
  const r = new FileReader();
  r.onload = () => resolve(r.result);
  r.onerror = () => reject(r.error);
  r.readAsDataURL(blob);
});

export async function toFile(project, media) {
  const files = [];
  for (const a of project.assets) {
    const asset = media.get(a.id);
    if (asset) files.push({ id: a.id, name: a.name, data: await dataUrl(asset.blob) });
  }
  return new Blob([JSON.stringify({ project, files })], { type: 'application/json' });
}

export async function fromFile(file, media) {
  const { project, files } = JSON.parse(await file.text());
  if (project?.version !== 1 || !Array.isArray(project.clips) || !Array.isArray(project.tracks)) throw new Error('Not a Clippa project file');
  for (const f of files) {
    if (!String(f.data).startsWith('data:')) throw new Error('Project file contains a non-embedded asset');
    await media.add(await (await fetch(f.data)).blob(), f.name, f.id);
  }
  return project;
}
