// Foto→Vídeo (004): borrador de la pantalla (lista de imágenes + prompts) en chrome.storage.local y
// las imágenes (Blob WebP + miniatura) en su PROPIA base IndexedDB ("fa-frames": no se mezcla con
// las bibliotecas). `area` e `images` se inyectan (fakes en los tests).
import { MAX_FRAME_IMAGES, FRAME_DRAFT_KEY, moveInList } from "./frames.js";

const EMPTY = () => ({ version: 1, images: [], prompts: "" });
const isStr = (v) => typeof v === "string" && v.length > 0;

export function sanitizeDraft(raw) {
  if (!raw || typeof raw !== "object") return EMPTY();
  const images = (Array.isArray(raw.images) ? raw.images : [])
    .filter((i) => i && isStr(i.id) && isStr(i.imageKey) && isStr(i.hash))
    .slice(0, MAX_FRAME_IMAGES)
    .map((i) => ({
      id: i.id, imageKey: i.imageKey, hash: i.hash, fileName: String(i.fileName || ""),
      width: Number(i.width) || 0, height: Number(i.height) || 0,
    }));
  return { version: 1, images, prompts: typeof raw.prompts === "string" ? raw.prompts : "" };
}

// Una imagen recién guardada puede no estar aún ni en el borrador ni en la cola (diálogo Editar abierto,
// carga de varias en curso): la limpieza no la toca hasta pasado este margen.
export const FRAME_IMAGE_GRACE_MS = 15 * 60 * 1000;

export function makeFrameStore(area, images, { newId = () => crypto.randomUUID(), now = () => Date.now() } = {}) {
  async function getDraft() {
    const all = await area.get(FRAME_DRAFT_KEY);
    return sanitizeDraft(all?.[FRAME_DRAFT_KEY]);
  }
  async function save(d) {
    await area.set({ [FRAME_DRAFT_KEY]: d });
    return d;
  }
  async function putImage(p) {
    const imageKey = `fimg_${newId()}`;
    await images.put(imageKey, { blob: p.blob, thumb: p.thumb, mime: "image/webp", createdAt: now() });
    return { id: `fr_${newId()}`, imageKey, hash: p.hash, fileName: String(p.fileName || ""), width: p.width, height: p.height };
  }
  return {
    getDraft,
    putImage,
    async setPrompts(text) {
      const d = await getDraft();
      d.prompts = String(text ?? "");
      await save(d);
    },
    // Primero se guardan las imágenes (lento) y después se relee el borrador justo antes de escribirlo:
    // así no se pisan los prompts que el usuario escriba mientras tanto.
    async addImages(prepared) {
      const room = Math.max(MAX_FRAME_IMAGES - (await getDraft()).images.length, 0);
      const fresh = [];
      for (const p of prepared.slice(0, room)) fresh.push(await putImage(p));
      const d = await getDraft();
      const fit = fresh.slice(0, Math.max(MAX_FRAME_IMAGES - d.images.length, 0));
      d.images.push(...fit);
      await save(d);
      return { added: fit.length, skipped: prepared.length - fit.length };
    },
    async removeImage(id) {
      const d = await getDraft();
      d.images = d.images.filter((i) => i.id !== id);
      await save(d);
    },
    async moveImage(id, delta) {
      const d = await getDraft();
      d.images = moveInList(d.images, d.images.findIndex((i) => i.id === id), delta);
      await save(d);
    },
    async replaceImage(id, prepared) {
      const fresh = await putImage(prepared); // antes de leer el borrador (no pisar lo escrito mientras)
      const d = await getDraft();
      const at = d.images.findIndex((i) => i.id === id);
      if (at < 0) return;
      d.images[at] = { ...fresh, id }; // misma fila (mismo número), imagen nueva
      await save(d);
    },
    // Al pulsar «Generar»: devuelve el borrador y lo vacía; las imágenes siguen (las usa la cola).
    async takeDraft() {
      const d = await getDraft();
      await save(EMPTY());
      return d;
    },
    async clearDraft() {
      await save(EMPTY());
    },
    async getImage(imageKey) {
      try { return await images.get(imageKey); } catch { return null; }
    },
    // Borra las imágenes que no usan ni la cola ni el borrador, salvo las recientes. `used` = Set de
    // claves o función async que las da: se llama DESPUÉS de leer el borrador (al añadir a la cola las
    // imágenes pasan del borrador a la cola; leyendo en este orden siempre se ven en uno de los dos).
    async cleanupOrphans(used = new Set()) {
      const d = await getDraft();
      const usedKeys = typeof used === "function" ? await used() : used;
      const keep = new Set([...usedKeys, ...d.images.map((i) => i.imageKey)]);
      let removed = 0;
      for (const k of await images.keys()) {
        if (keep.has(k)) continue;
        const rec = await images.get(k).catch(() => null);
        if (rec?.createdAt && now() - rec.createdAt < FRAME_IMAGE_GRACE_MS) continue;
        await images.delete(k).catch(() => {});
        removed++;
      }
      return removed;
    },
  };
}
