// Keeps the kit and the library on this computer (IndexedDB), so a reload
// doesn't empty the pads.

const DB = 'kbk-studio';
const VERSION = 2;
let dbp = null;

function open() {
  if (!dbp) {
    dbp = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB, VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains('pads')) db.createObjectStore('pads');
        if (!db.objectStoreNames.contains('library')) db.createObjectStore('library', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('settings')) db.createObjectStore('settings');
        // v2: a small list entry per library item, so opening the studio doesn't
        // load every saved song into memory. The audio loads when it's used.
        if (!db.objectStoreNames.contains('libmeta')) {
          const meta = db.createObjectStore('libmeta', { keyPath: 'id' });
          const cur = req.transaction.objectStore('library').openCursor();
          cur.onsuccess = () => {
            const c = cur.result;
            if (!c) return;
            meta.put(metaOf({ ...c.value, clip: unpackClip(c.value.clip) }));
            c.continue();
          };
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  return dbp;
}

async function tx(store, mode, fn) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const t = db.transaction(store, mode);
    const s = t.objectStore(store);
    const r = fn(s);
    t.oncomplete = () => resolve(r && 'result' in r ? r.result : undefined);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  });
}

const packClip = (clip) => clip && ({ name: clip.name, sampleRate: clip.sampleRate, channels: clip.channels.map((c) => c.buffer.slice(c.byteOffset, c.byteOffset + c.byteLength)) });
const unpackClip = (c) => c && ({ name: c.name, sampleRate: c.sampleRate, channels: c.channels.map((b) => new Float32Array(b)) });

export async function savePad(i, pad) {
  const { clip, ...rest } = pad;
  return tx('pads', 'readwrite', (s) => s.put({ ...rest, clip: packClip(clip) }, i));
}

export async function loadPads() {
  const out = [];
  const db = await open();
  await new Promise((resolve, reject) => {
    const t = db.transaction('pads', 'readonly');
    const req = t.objectStore('pads').openCursor();
    req.onsuccess = () => {
      const c = req.result;
      if (!c) return;
      out[c.key] = { ...c.value, clip: unpackClip(c.value.clip) };
      c.continue();
    };
    t.oncomplete = resolve;
    t.onerror = () => reject(t.error);
  });
  return out;
}

// Name, length and a 256-column waveform: enough to list it without the audio.
const META_COLS = 256;
function metaOf(entry) {
  const { clip, ...rest } = entry;
  const ch = clip?.channels || [];
  const n = ch[0]?.length || 0;
  const pk = new Float32Array(META_COLS * 2);
  for (let b = 0; b < META_COLS && n; b++) {
    const a = Math.floor((b * n) / META_COLS), e = Math.max(a + 1, Math.floor(((b + 1) * n) / META_COLS));
    let lo = 0, hi = 0;
    const step = Math.max(1, Math.floor((e - a) / 400)); // sampled: plenty for a thumbnail
    for (const c of ch) for (let i = a; i < e; i += step) { const v = c[i]; if (v < lo) lo = v; if (v > hi) hi = v; }
    pk[b * 2] = lo; pk[b * 2 + 1] = hi;
  }
  return { ...rest, duration: clip ? n / clip.sampleRate : 0, peaks: pk };
}

export async function saveClip(entry) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const t = db.transaction(['library', 'libmeta'], 'readwrite');
    t.objectStore('library').put({ ...entry, clip: packClip(entry.clip) });
    t.objectStore('libmeta').put(metaOf(entry));
    t.oncomplete = () => resolve();
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  });
}

export async function deleteClip(id) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const t = db.transaction(['library', 'libmeta'], 'readwrite');
    t.objectStore('library').delete(id);
    t.objectStore('libmeta').delete(id);
    t.oncomplete = () => resolve();
    t.onerror = () => reject(t.error);
  });
}

// The list only: { id, name, source, added, duration, peaks }. No audio.
export async function loadLibrary() {
  const all = await tx('libmeta', 'readonly', (s) => s.getAll());
  return (all || []).sort((a, b) => b.added - a.added);
}

// One item's audio, when it's played, chopped or opened.
export async function getClip(id) {
  const e = await tx('library', 'readonly', (s) => s.get(id));
  return e ? unpackClip(e.clip) : null;
}

export async function getSetting(key, fallback) {
  try {
    const v = await tx('settings', 'readonly', (s) => s.get(key));
    return v === undefined ? fallback : v;
  } catch { return fallback; }
}

export async function setSetting(key, value) {
  try { await tx('settings', 'readwrite', (s) => s.put(value, key)); } catch { /* private mode */ }
}
