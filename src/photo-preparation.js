/* Reduz fotos no navegador antes do envio e descarta metadados, como a localização. */
export const PHOTO_TYPES = Object.freeze(["image/jpeg", "image/png", "image/webp"]);
export const ORIGINAL_LIMIT_LABEL = "25 MB";
const MAX_ORIGINAL_BYTES = 25 * 1024 * 1024;
const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
const MAX_ORIGINAL_PIXELS = 64_000_000;
const MAX_SIDE = 1600;

/** Confere só o arquivo original; o limite de envio vale para a foto já reduzida. */
export const isAcceptedPhoto = (file) =>
  PHOTO_TYPES.includes(file?.type) && file.size > 0 && file.size <= MAX_ORIGINAL_BYTES;

export async function preparePhoto(file) {
  if (!isAcceptedPhoto(file))
    throw Error(`Escolha uma imagem JPEG, PNG ou WebP de até ${ORIGINAL_LIMIT_LABEL}.`);
  const source = URL.createObjectURL(file);
  try {
    const picture = new Image();
    await new Promise((resolve, reject) => {
      picture.onload = resolve;
      picture.onerror = () => reject(Error("Não foi possível ler a imagem."));
      picture.src = source;
    });
    if (!picture.naturalWidth || !picture.naturalHeight || picture.naturalWidth * picture.naturalHeight > MAX_ORIGINAL_PIXELS)
      throw Error("A imagem tem dimensões inválidas ou grandes demais.");
    const scale = Math.min(1, MAX_SIDE / Math.max(picture.naturalWidth, picture.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(picture.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(picture.naturalHeight * scale));
    const context = canvas.getContext("2d");
    if (!context) throw Error("Não foi possível preparar a imagem.");
    context.drawImage(picture, 0, 0, canvas.width, canvas.height);
    const encode = (type) => new Promise((resolve) => canvas.toBlob(resolve, type, 0.85));
    const usable = (blob, type) => blob?.type === type && blob.size > 0 && blob.size <= MAX_UPLOAD_BYTES;
    let type = file.type;
    let blob = await encode(type);
    if (!usable(blob, type)) {
      // Há navegadores que não geram WebP, e um PNG de fotografia pode continuar pesado.
      type = "image/jpeg";
      context.globalCompositeOperation = "destination-over";
      context.fillStyle = "#fff";
      context.fillRect(0, 0, canvas.width, canvas.height);
      blob = await encode(type);
    }
    if (!usable(blob, type)) throw Error("Não foi possível preparar a imagem. Escolha outra foto.");
    return new File([blob], "foto-sem-metadados", { type });
  } finally { URL.revokeObjectURL(source); }
}
