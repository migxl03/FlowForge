// Bibliotecas de imágenes de referencia. Datos ligeros en chrome.storage.local ("faLibraries")
// e imágenes (Blob) en IndexedDB. `area` y `images` se inyectan (fakes en los tests).
import { validateTag, normalizeTag, MAX_REFS_PER_LIBRARY, MAX_LIBRARIES } from "./references.js";

export const LIBRARIES_KEY = "faLibraries";
const EMPTY = () => ({ version: 1, activeLibraryId: null, libraries: [] });
const isStr = (v) => typeof v === "string" && v.length > 0;

export function sanitizeLibraries(raw) {
  if (!raw || typeof raw !== "object") return EMPTY();
  const libraries = (Array.isArray(raw.libraries) ? raw.libraries : [])
    .filter((l) => l && isStr(l.id) && isStr(l.name))
    .map((l) => ({
      id: l.id,
      name: l.name,
      createdAt: Number(l.createdAt) || 0,
      refs: (Array.isArray(l.refs) ? l.refs : [])
        .filter((r) => r && isStr(r.id) && isStr(r.tag) && isStr(r.imageKey) && isStr(r.hash))
        .map((r) => ({
          id: r.id, tag: normalizeTag(r.tag), fileName: String(r.fileName || ""), imageKey: r.imageKey,
          hash: r.hash, width: Number(r.width) || 0, height: Number(r.height) || 0, createdAt: Number(r.createdAt) || 0,
        })),
    }));
  const active = libraries.some((l) => l.id === raw.activeLibraryId) ? raw.activeLibraryId : libraries[0]?.id ?? null;
  return { version: 1, activeLibraryId: active, libraries };
}

function checkName(name, libraries, exceptId) {
  const n = String(name ?? "").trim();
  if (n.length < 1 || n.length > 40) throw new Error("El nombre debe tener entre 1 y 40 caracteres");
  if (libraries.some((l) => l.id !== exceptId && l.name.toLowerCase() === n.toLowerCase())) {
    throw new Error("Ya existe una biblioteca con ese nombre");
  }
  return n;
}

export function makeLibraryStore(area, images, { newId = () => crypto.randomUUID(), now = () => Date.now() } = {}) {
  async function getData() {
    const all = await area.get(LIBRARIES_KEY);
    return sanitizeLibraries(all?.[LIBRARIES_KEY]);
  }
  async function save(data) {
    await area.set({ [LIBRARIES_KEY]: data });
    return data;
  }
  function findLib(data, id) {
    const lib = data.libraries.find((l) => l.id === id);
    if (!lib) throw new Error("La biblioteca no existe");
    return lib;
  }
  function findRef(lib, refId) {
    const ref = lib.refs.find((r) => r.id === refId);
    if (!ref) throw new Error("La referencia no existe");
    return ref;
  }

  return {
    getData,
    async getActive() {
      const d = await getData();
      return d.libraries.find((l) => l.id === d.activeLibraryId) || null;
    },
    async createLibrary(name) {
      const d = await getData();
      const max = MAX_LIBRARIES;
      if (d.libraries.length >= max) {
        throw new Error(`La versión personal permite tener ${max} biblioteca${max === 1 ? "" : "s"}`);
      }
      const lib = { id: `lib_${newId()}`, name: checkName(name, d.libraries), createdAt: now(), refs: [] };
      d.libraries.push(lib);
      d.activeLibraryId = lib.id;
      await save(d);
      return lib;
    },
    async renameLibrary(id, name) {
      const d = await getData();
      const lib = findLib(d, id);
      lib.name = checkName(name, d.libraries, id);
      await save(d);
    },
    async setActive(id) {
      const d = await getData();
      findLib(d, id);
      d.activeLibraryId = id;
      await save(d);
    },
    async deleteLibrary(id) {
      const d = await getData();
      const lib = findLib(d, id);
      d.libraries = d.libraries.filter((l) => l.id !== id);
      if (d.activeLibraryId === id) d.activeLibraryId = d.libraries[0]?.id ?? null;
      await save(d);
      for (const r of lib.refs) await images.delete(r.imageKey).catch(() => {});
    },
    async addRef(libId, { tag, fileName, blob, thumb, hash, width, height }) {
      const d = await getData();
      const lib = findLib(d, libId);
      if (lib.refs.length >= MAX_REFS_PER_LIBRARY) {
        throw new Error(`Biblioteca llena (${MAX_REFS_PER_LIBRARY} / ${MAX_REFS_PER_LIBRARY})`);
      }
      const v = validateTag(tag, lib.refs.map((r) => r.tag));
      if (!v.ok) throw new Error(v.error);
      const imageKey = `img_${newId()}`;
      await images.put(imageKey, { blob, thumb, mime: "image/webp" });
      const ref = { id: `ref_${newId()}`, tag: v.tag, fileName: String(fileName || ""), imageKey, hash, width, height, createdAt: now() };
      lib.refs.push(ref);
      try {
        await save(d);
      } catch (e) {
        await images.delete(imageKey).catch(() => {}); // nada a medias
        throw e;
      }
      return ref;
    },
    async updateTag(libId, refId, tag) {
      const d = await getData();
      const lib = findLib(d, libId);
      const ref = findRef(lib, refId);
      const v = validateTag(tag, lib.refs.filter((r) => r.id !== refId).map((r) => r.tag));
      if (!v.ok) throw new Error(v.error);
      ref.tag = v.tag;
      await save(d);
    },
    async replaceImage(libId, refId, { fileName, blob, thumb, hash, width, height }) {
      const d = await getData();
      const ref = findRef(findLib(d, libId), refId);
      const oldKey = ref.imageKey;
      const imageKey = `img_${newId()}`;
      await images.put(imageKey, { blob, thumb, mime: "image/webp" });
      Object.assign(ref, { imageKey, hash, width, height, fileName: String(fileName || ref.fileName) });
      try {
        await save(d);
      } catch (e) {
        await images.delete(imageKey).catch(() => {});
        throw e;
      }
      await images.delete(oldKey).catch(() => {});
    },
    async deleteRef(libId, refId) {
      const d = await getData();
      const lib = findLib(d, libId);
      const ref = findRef(lib, refId);
      lib.refs = lib.refs.filter((r) => r.id !== refId);
      await save(d);
      await images.delete(ref.imageKey).catch(() => {});
    },
    async getImage(imageKey) {
      try {
        return await images.get(imageKey);
      } catch {
        return null;
      }
    },
    async cleanupOrphans() {
      const d = await getData();
      const used = new Set(d.libraries.flatMap((l) => l.refs.map((r) => r.imageKey)));
      let removed = 0;
      for (const k of await images.keys()) {
        if (!used.has(k)) {
          await images.delete(k).catch(() => {});
          removed++;
        }
      }
      return removed;
    },
  };
}

// Adaptador real de IndexedDB (panel y service worker comparten el origen de la extensión).
export function makeIdbImageStore(dbName = "fa-references") {
  let dbp = null;
  const open = () =>
    (dbp ??= new Promise((resolve, reject) => {
      const req = indexedDB.open(dbName, 1);
      req.onupgradeneeded = () => req.result.createObjectStore("images");
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    }));
  const tx = async (mode, fn) => {
    const db = await open();
    return new Promise((resolve, reject) => {
      const t = db.transaction("images", mode);
      const r = fn(t.objectStore("images"));
      t.oncomplete = () => resolve(r?.result);
      t.onerror = () => reject(t.error);
      t.onabort = () => reject(t.error);
    });
  };
  return {
    put: (k, v) => tx("readwrite", (s) => s.put(v, k)),
    get: async (k) => (await tx("readonly", (s) => s.get(k))) ?? null,
    delete: (k) => tx("readwrite", (s) => s.delete(k)),
    keys: async () => (await tx("readonly", (s) => s.getAllKeys())) ?? [],
  };
}
