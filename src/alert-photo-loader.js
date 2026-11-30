/* Carregamento de capas: fila limitada, descarte de observadores e isolamento de navegação. */
export function createAlertPhotoLoader({D,esc,icon,trackPhoto,discardPhoto,isCurrent}) {
  const observers = new Set();
  function photoDiagnostic(phase, photo, error = null) {
    console.error("[BuscaPet][foto]", {
      phase, occurrenceId: photo?.occurrence_id || null, storagePath: photo?.storage_path || null,
      httpStatus: error?.status ?? null, code: error?.code ?? null,
      source: error?.source ?? "browser-image", blobType: error?.blobType ?? null,
      blobSize: error?.blobSize ?? null,
      cause: error?.message || String(error || "Imagem não pôde ser decodificada."),
    });
  }
  function alertPhotoPlaceholder(target, text) {
    target.removeAttribute("aria-busy");
    target.innerHTML = `<span class="photo-placeholder">${icon("paw")}<small>${esc(text)}</small></span>`;
  }
  async function showAlertPhotos(rows, ticket, eager = false) {
    if (!rows.length) return;
    let metadata;
    try { metadata = await D.listPublicCoverPhotos(rows.map((row) => row.id)); }
    catch (error) {
      if (!isCurrent(ticket)) return;
      photoDiagnostic("metadata", null, error);
      document.querySelectorAll("[data-alert-photo]").forEach((target) => alertPhotoPlaceholder(target, "Foto indisponível"));
      return;
    }
    if (!isCurrent(ticket)) return;
    const covers = new Map();
    for (const photo of metadata) if (!covers.has(photo.occurrence_id)) covers.set(photo.occurrence_id, photo);
    const targets = [...document.querySelectorAll("[data-alert-photo]")]
      .map((target) => ({ target, photo: covers.get(target.dataset.alertPhoto) }));
    for (const { target, photo } of targets) if (!photo) alertPhotoPlaceholder(target, "Foto não informada");
    const queuedTargets = targets.filter(({ photo }) => photo);
    const queue = [];
    let active = 0;
    const next = () => {
      while (active < 4 && queue.length) {
        const { target, photo } = queue.shift();
        active += 1;
        void (async () => {
          try {
            const blob = await D.downloadPhoto(photo.storage_path);
            if (!target.isConnected || !isCurrent(ticket)) return;
            const source = URL.createObjectURL(blob);
            const image = document.createElement("img");
            image.className = "alert-cover";
            image.alt = "Foto do alerta de animal";
            image.loading = eager ? "eager" : "lazy";
            image.decoding = "async";
            image.addEventListener("load", () => {
              image.classList.add("is-loaded");
              target.removeAttribute("aria-busy");
            }, { once: true });
            image.addEventListener("error", () => {
              discardPhoto(source);
              photoDiagnostic("decode", photo, Error("O navegador não conseguiu decodificar a imagem."));
              if (target.isConnected) alertPhotoPlaceholder(target, "Foto indisponível");
            }, { once: true });
            if (!target.isConnected) { URL.revokeObjectURL(source); return; }
            trackPhoto(source);
            image.src = source;
            target.replaceChildren(image);
          } catch (error) {
            photoDiagnostic("download-or-decode", photo, error);
            if (target.isConnected) alertPhotoPlaceholder(target, "Foto indisponível");
          } finally {
            active -= 1;
            next();
          }
        })();
      }
    };
    const enqueue = (entry) => {
      if (!isCurrent(ticket) || !entry.target.isConnected) return;
      if (entry.target.dataset.photoQueued) return;
      entry.target.dataset.photoQueued = "true";
      queue.push(entry);
      next();
    };
    if (eager || !("IntersectionObserver" in window)) { queuedTargets.forEach(enqueue); return; }
    const targetRecords = new Map(queuedTargets.map((entry) => [entry.target, entry]));
    const observer = new IntersectionObserver((entries) => {
      for (const entry of entries) if (entry.isIntersecting) {
        observer.unobserve(entry.target);
        const record = targetRecords.get(entry.target);
        if (record) enqueue(record);
      }
    }, { rootMargin: "600px 0px" });
    observers.add(observer);
    queuedTargets.forEach((entry) => observer.observe(entry.target));
  }

  return {showAlertPhotos,clear(){for(const observer of observers)observer.disconnect();observers.clear();}};
}
