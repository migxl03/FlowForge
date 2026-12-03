// Historia (006): la historia actual (una sola) en chrome.storage.local y sus imágenes/vídeos en su
// PROPIA base IndexedDB ("fa-story"). `area` e `images` se inyectan (fakes en los tests).
export const STORY_KEY = "faStory";

export function makeStoryStore(area, images) {
  async function get() {
    const all = await area.get(STORY_KEY);
    return all?.[STORY_KEY] ?? null;
  }
  async function save(story) {
    await area.set({ [STORY_KEY]: story });
    return story;
  }
  // Fila de promesas: dos update a la vez se aplican uno tras otro (sin pisarse).
  let chain = Promise.resolve();
  function update(fn) {
    const run = chain.then(async () => {
      const next = await fn(await get());
      if (next == null) {
        await area.remove(STORY_KEY);
        return null;
      }
      return save(next);
    });
    chain = run.catch(() => {}); // un fallo no bloquea la fila
    return run;
  }
  return {
    get,
    save,
    update,
    async putImage(key, blob, mime) {
      await images.put(key, { blob, mime });
    },
    async getImage(key) {
      try { return (await images.get(key)) ?? null; } catch { return null; }
    },
    // Borra la historia y TODAS las imágenes/vídeos.
    async clear() {
      await area.remove(STORY_KEY);
      for (const k of await images.keys()) await images.delete(k);
    },
  };
}
