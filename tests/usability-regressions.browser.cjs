/* Regressões de uso na demonstração local: atalho de teclado, fotos de celular, busca e exclusão de foto. */
const { chromium } = require("playwright-core");
const assert = require("node:assert/strict");

const base = process.env.BASE_URL;
(async () => {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROME_PATH });
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  await context.route((url) => url.origin !== new URL(base).origin && url.protocol.startsWith("http"), (route) => route.abort());
  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const open = async (route) => {
    await page.goto(`${base}/#${route}`);
    await page.waitForFunction(() => {
      const heading = document.querySelector("#real-screen h1");
      return heading && !/^(Carregando|Não foi possível carregar)$/.test(heading.textContent.trim());
    });
  };
  // Ruído comprime mal: garante um arquivo pesado, como o de uma câmera real.
  const noise = (width, height, type, quality) => page.evaluate(async (options) => {
    const tile = document.createElement("canvas");
    tile.width = tile.height = 512;
    const pixels = tile.getContext("2d").createImageData(512, 512);
    for (let i = 0; i < pixels.data.length; i += 1) pixels.data[i] = i % 4 === 3 ? 255 : Math.random() * 255;
    tile.getContext("2d").putImageData(pixels, 0, 0);
    const canvas = document.createElement("canvas");
    canvas.width = options.width; canvas.height = options.height;
    const drawing = canvas.getContext("2d");
    for (let x = 0; x < options.width; x += 512) for (let y = 0; y < options.height; y += 512) drawing.drawImage(tile, x, y);
    return canvas.toDataURL(options.type, options.quality).split(",")[1];
  }, { width, height, type, quality }).then((data) => Buffer.from(data, "base64"));
  const petPhotos = () => page.evaluate(() => JSON.parse(localStorage.getItem("bp.modern-preview.v1")).petPhotos);
  const createPet = async (name, file) => {
    await open("novo-animal");
    const form = page.locator("#real-pet-form");
    await form.locator("[name=name]").fill(name);
    await form.locator("[name=pet_photos]").setInputFiles(file);
    await page.locator("#pet-photo-preview img").waitFor();
    await form.locator("button[type=submit]").click();
    await page.getByRole("heading", { name, exact: true }).waitFor();
    await page.locator("#pet-photo-gallery img").waitFor();
    return (await petPhotos()).at(-1);
  };

  try {
    await open("home");
    await page.locator(".skip-link").focus();
    await page.keyboard.press("Enter");
    await page.waitForTimeout(300);
    assert.equal(await page.evaluate(() => location.hash), "#home", "o atalho não navega");
    assert.equal(await page.evaluate(() => document.activeElement.id), "home-hero-title");
    await page.keyboard.press("Tab");
    assert.equal(await page.evaluate(() => Boolean(document.activeElement.closest("#real-screen"))), true);

    await open("login");
    await page.locator("#real-login [name=email]").fill("tutor@buscapet.test");
    await page.locator("#real-login [name=password]").fill("BuscaPet@2026");
    await page.locator("#real-login button[type=submit]").click();
    await page.getByRole("heading", { name: "Minha área", exact: true }).waitFor();

    const phone = await noise(4000, 3000, "image/jpeg", 0.75);
    assert.ok(phone.length > 5 * 1024 * 1024, "a foto de teste precisa passar de 5 MiB");
    const reduced = await createPet("Foto de celular", { name: "celular.jpg", mimeType: "image/jpeg", buffer: phone });
    assert.equal(reduced.mime_type, "image/jpeg");
    assert.ok(reduced.byte_size < 5 * 1024 * 1024);

    await page.locator("#pet-photo-gallery [data-action=delete-pet-photo]").click();
    const dialog = page.locator("#real-dialog");
    await dialog.getByRole("button", { name: "Cancelar" }).click();
    assert.equal(await page.locator("#pet-photo-gallery img").count(), 1, "cancelar preserva a foto");
    await page.locator("#pet-photo-gallery [data-action=delete-pet-photo]").click();
    await dialog.getByRole("button", { name: "Confirmar" }).click();
    await page.waitForFunction(() => !document.querySelector("#pet-photo-gallery img"));

    const oversized = Buffer.concat([phone, Buffer.alloc(26 * 1024 * 1024)]);
    await open("novo-animal");
    await page.locator("#pet-photo-input").setInputFiles({ name: "enorme.jpg", mimeType: "image/jpeg", buffer: oversized });
    await page.locator("#real-toast").getByText(/até 25 MB por foto/).waitFor();
    assert.equal(await page.locator("#pet-photo-input").evaluate((input) => input.files.length), 0);

    // Navegador sem codificador WebP: toBlob devolve PNG, como determina o padrão.
    const webp = await noise(600, 400, "image/webp", 0.8);
    await page.evaluate(() => {
      const original = HTMLCanvasElement.prototype.toBlob;
      HTMLCanvasElement.prototype.toBlob = function toBlob(callback, type, quality) {
        return original.call(this, callback, type === "image/webp" ? "image/png" : type, quality);
      };
    });
    const converted = await createPet("Foto WebP", { name: "foto.webp", mimeType: "image/webp", buffer: webp });
    assert.equal(converted.mime_type, "image/jpeg");

    await open("publicar/lost");
    const form = page.locator("#real-occurrence-form");
    await form.locator("[name=city]").fill("Cuiabá");
    await form.locator("[name=region]").fill("Centro");
    await form.locator("[name=description]").fill("Cão caramelo dócil para teste da busca.");
    await form.locator("[name=rights]").check();
    await form.locator("button[type=submit]").click();
    await page.waitForURL("**/#pet/*");
    await open("home");
    const card = page.locator("#real-results .pet", { hasText: "teste da busca" });
    for (const [query, visible] of [["cuiaba", true], ["caramelo cuiabá", true], ["CUIABÁ ", true], ["caramelo dourados", false]]) {
      await page.locator("#real-query").fill(query);
      assert.equal(await card.isVisible(), visible, `ao digitar: ${query}`);
      await page.evaluate(() => window.BPRealApp.render());
      await page.locator("#real-result-count").getByText(/alerta/).waitFor();
      assert.equal(await card.count() === 1 && await card.isVisible(), visible, `ao recarregar a lista: ${query}`);
    }
    assert.deepEqual(errors, []);
    console.log("PASS atalho de teclado, fotos de celular, WebP, exclusão confirmada e busca");
  } finally { await browser.close(); }
})().catch((error) => { console.error(error); process.exitCode = 1; });
