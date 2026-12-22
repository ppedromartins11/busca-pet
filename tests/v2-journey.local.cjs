/* Jornada integrada no navegador: duas contas criadas pela interface contra o Supabase descartável. */
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const path = require("node:path");
const { chromium } = require("playwright-core");
const { createClient } = require("@supabase/supabase-js");

const base = process.env.BASE_URL || "http://127.0.0.1:5177";
const url = process.env.SUPABASE_URL;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const local = /^http:\/\/(localhost|127\.0\.0\.1):\d+$/;
if (!local.test(url || "") || !local.test(base) || !serviceKey)
  throw new Error("Use somente URL e chaves do Supabase local.");
const executablePath = process.env.CHROME_PATH;
const service = createClient(url, serviceKey, { auth: { persistSession: false } });
const asset = (name) => path.join(__dirname, "..", "assets", name);
const emails = [];
const owners = new Set();

async function openAccount(browser, name, viewport) {
  const context = await browser.newContext({ viewport });
  await context.route("https://**", (route) => route.abort());
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("dialog", (dialog) => dialog.accept());
  const account = { name, email: `journey-${randomUUID()}@example.test`, password: `Local-${randomUUID()}-Aa1!`, page, context, errors };
  emails.push(account.email);
  await page.goto(`${base}/#registro`);
  const form = page.locator("#real-registration");
  await form.locator('[name="name"]').fill(name);
  await form.locator('[name="email"]').fill(account.email);
  await form.locator('[name="password"]').fill(account.password);
  await form.locator('[name="passwordConfirmation"]').fill(account.password);
  await form.locator('[name="acceptTerms"]').check();
  await form.locator('[name="acceptPrivacy"]').check();
  await form.locator('button[type="submit"]').click();
  await page.waitForURL(/#verificar-email$/);
  await confirmEmail(account.email);
  await page.getByRole("link", { name: "Voltar ao login" }).click();
  const login = page.locator("#real-login");
  await login.locator('[name="email"]').fill(account.email);
  await login.locator('[name="password"]').fill(account.password);
  await login.locator('button[type="submit"]').click();
  await page.waitForURL(/#painel-tutor$/);
  await page.getByRole("heading", { name: "Minha área" }).waitFor();
  return account;
}
async function confirmEmail(email) {
  const { data, error } = await service.auth.admin.listUsers({ perPage: 1000 });
  assert.ifError(error);
  const user = data.users.find((candidate) => candidate.email === email);
  assert.ok(user && !user.email_confirmed_at, "a conta nasce sem e-mail confirmado");
  owners.add(user.id);
  assert.ifError((await service.auth.admin.updateUserById(user.id, { email_confirm: true })).error);
}
const go = (page, hash) => page.goto(`${base}/#${hash}`);
const noOverflow = async (page, label) => assert.equal(
  await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true, `sem rolagem horizontal: ${label}`);

async function publishLost(page, petId, { region, contact = "" }) {
  await go(page, "publicar/lost");
  const form = page.locator("#real-occurrence-form");
  await form.locator('[name="pet_id"]').selectOption(petId);
  await form.locator('[name="city"]').fill("Campo Grande");
  await form.locator('[name="region"]').fill(region);
  await form.locator('[name="description"]').fill("Cão claro e dócil visto pela última vez perto da praça.");
  await form.locator('[name="reward"]').fill("150.50");
  if (contact) {
    await form.locator('[name="contact_whatsapp"]').fill(contact);
    await form.locator('[name="contact_enabled"]').check();
  }
  await form.locator('[name="reuse_pet_photos"]').check();
  await form.getByRole("button", { name: "Marcar centro do mapa" }).click();
  await form.locator('[name="location_consent"]').check();
  await form.locator('[name="rights"]').check();
  await form.getByRole("button", { name: "Publicar alerta" }).click();
  await page.waitForURL(/#pet\/[0-9a-f-]{36}$/);
  return page.url().split("/").pop();
}

(async () => {
  const browser = await chromium.launch({ headless: true, ...(executablePath ? { executablePath } : {}) });
  try {
    const [tutor, helper] = await Promise.all([
      openAccount(browser, "Tutora Integrada", { width: 1280, height: 900 }),
      openAccount(browser, "Vizinho Integrado", { width: 390, height: 844 }),
    ]);

    // Animal com foto privada.
    await go(tutor.page, "novo-animal");
    const pet = tutor.page.locator("#real-pet-form");
    await pet.locator('[name="name"]').fill("Hex");
    await pet.locator('[name="species"]').selectOption("dog");
    await pet.locator('[name="pet_photos"]').setInputFiles(asset("hex.png"));
    await pet.getByRole("button", { name: "Salvar animal" }).click();
    await tutor.page.waitForURL(/#animal\/[0-9a-f-]{36}$/);
    await tutor.page.locator("#pet-photo-gallery img").waitFor();
    const petId = tutor.page.url().split("/").pop();
    await go(helper.page, `animal/${petId}`);
    await helper.page.getByRole("heading", { name: "Animal indisponível" }).waitFor();

    // Primeira busca encerrada; a segunda reutiliza a mesma fotografia.
    const firstId = await publishLost(tutor.page, petId, { region: "Centro" });
    await tutor.page.locator("#real-photo-gallery img").waitFor();
    await tutor.page.getByRole("button", { name: "Marcar: Reunido" }).click();
    await tutor.page.getByText("Busca encerrada: Reunido").waitFor();
    const lostId = await publishLost(tutor.page, petId, { region: "Amambai", contact: "(67) 99999-0000" });
    await tutor.page.locator("#real-photo-gallery img").waitFor();

    // Visitante e outra conta veem o alerta, a foto e a recompensa, sem o telefone.
    const visitor = await (await browser.newContext({ viewport: { width: 768, height: 900 } })).newPage();
    await visitor.route("https://**", (route) => route.abort());
    await go(visitor, `pet/${lostId}`);
    await visitor.locator("#real-photo-gallery img").waitFor();
    assert.match(await visitor.locator(".bp-reward").innerText(), /150,50/);
    assert.doesNotMatch(await visitor.locator("#real-screen").innerText(), /99999-?0000/);
    assert.equal(await visitor.getByRole("link", { name: /Contatar tutor/ }).count(), 0);
    await noOverflow(visitor, "alerta público");

    // Busca, favorito persistente e avistamento com região consentida.
    await go(helper.page, "home");
    await helper.page.locator("#real-query").fill("amambai");
    const card = helper.page.locator(`[data-occurrence-card]:has(a[href="#pet/${lostId}"])`);
    await card.locator('[data-action="toggle-favorite"]').click();
    await helper.page.locator(`[data-action="toggle-favorite"][data-id="${lostId}"][aria-pressed="true"]`).waitFor();
    await go(helper.page, "favoritos");
    await helper.page.reload();
    await helper.page.locator(`[data-occurrence-card] a[href="#pet/${lostId}"]`).waitFor();
    assert.equal(await helper.page.locator("[data-occurrence-card]").count(), 1);
    await noOverflow(helper.page, "favoritos");
    await go(tutor.page, "favoritos");
    await tutor.page.getByRole("heading", { name: "Nenhum favorito" }).waitFor();

    // Rede lenta: o formulário não pode aceitar a marcação antes de o mapa existir.
    await helper.page.route("**/rpc/get_occurrence_public_location", async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 1500));
      await route.continue();
    });
    await go(helper.page, `avistamento/${lostId}`);
    const sighting = helper.page.locator("#real-sighting-form");
    await sighting.locator('[name="area_description"]').fill("Perto da Orla Morena");
    await sighting.locator('[name="description"]').fill("Vi um cão claro caminhando pela calçada.");
    // Autorizar a região sem marcá-la não pode virar um envio silencioso sem região.
    await sighting.locator('[name="location_consent"]').check();
    await sighting.getByRole("button", { name: "Enviar avistamento" }).click();
    await sighting.getByText("Marque a região no mapa ou desmarque a autorização.").waitFor();
    await sighting.getByRole("button", { name: "Marcar centro do mapa" }).click();
    await sighting.getByRole("button", { name: "Enviar avistamento" }).click();
    await helper.page.waitForURL(new RegExp(`#pet/${lostId}$`));
    const mapPoints = async () => {
      await go(visitor, `mapa/${lostId}`);
      await visitor.reload();
      await visitor.locator(".bp-map-icon").first().waitFor();
      return visitor.locator(".bp-map-icon.sighting").count();
    };
    assert.equal(await mapPoints(), 0, "avistamento pendente não aparece no mapa");
    await go(tutor.page, `pet/${lostId}`);
    await tutor.page.reload();
    await tutor.page.getByRole("button", { name: "Aprovar e publicar no mapa" }).click();
    await tutor.page.getByRole("button", { name: "Retirar do mapa" }).waitFor();
    assert.equal(await mapPoints(), 1, "avistamento aprovado aparece no mapa");

    // Contato só com consentimento vigente.
    await helper.page.reload();
    await helper.page.getByRole("link", { name: /Contatar tutor/ }).click();
    const contact = helper.page.locator("#real-contact-form");
    await contact.locator('[name="area"]').fill("Praça central");
    await contact.locator('[name="description"]').fill("O cão estava calmo e com coleira azul.");
    await contact.locator('[name="real_information"]').check();
    await contact.locator('button[type="submit"]').click();
    assert.match(await helper.page.getByRole("link", { name: /Abrir WhatsApp/ }).getAttribute("href"), /^https:\/\/wa\.me\/5567999990000\?text=/);

    // Edição: troca a foto principal e revoga o contato.
    await go(tutor.page, `editar/${lostId}`);
    const edit = tutor.page.locator("#real-occurrence-form");
    assert.equal(await edit.locator('[name="contact_enabled"]').isChecked(), true);
    await edit.locator('[name="contact_enabled"]').uncheck();
    await edit.locator('[name="photo"]').setInputFiles(asset("bold.png"));
    await edit.locator('[name="rights"]').check();
    await edit.getByRole("button", { name: "Salvar alterações" }).click();
    await tutor.page.waitForURL(new RegExp(`#pet/${lostId}$`));
    await tutor.page.locator("#real-photo-gallery img").waitFor();
    assert.equal(await tutor.page.locator("#real-photo-gallery img").count(), 1, "a principal foi substituída, não acumulada");
    await go(helper.page, `pet/${lostId}`);
    await helper.page.reload();
    await helper.page.locator("#real-photo-gallery img").waitFor();
    assert.equal(await helper.page.getByRole("link", { name: /Contatar tutor/ }).count(), 0, "contato revogado");
    await go(tutor.page, `pet/${firstId}`);
    await tutor.page.locator("#real-photo-gallery img").waitFor();

    // Excluir a foto do alerta desvincula; o cadastro do animal continua ilustrado.
    await tutor.page.getByRole("button", { name: "Excluir foto" }).click();
    await tutor.page.locator("#real-dialog").getByRole("button", { name: "Confirmar" }).click();
    await tutor.page.locator("#real-photo-gallery .photo-placeholder").waitFor();
    await go(tutor.page, `animal/${petId}`);
    await tutor.page.locator("#pet-photo-gallery img").waitFor();

    // Perfil privado com recorte 256 × 256 persistido no servidor.
    await go(helper.page, "minha-conta");
    const profile = helper.page.locator("#real-local-profile-form");
    await profile.locator('[name="name"]').fill("Vizinho Atualizado");
    await profile.locator('[name="phone"]').fill("(67) 98888-1234");
    await profile.locator('[name="contactPreference"]').selectOption("whatsapp");
    await profile.locator('[name="avatar"]').setInputFiles(asset("hex.png"));
    await profile.getByRole("button", { name: "Salvar perfil" }).click();
    await helper.page.locator(".bp-avatar img").waitFor();
    await helper.page.reload();
    const avatar = helper.page.locator(".bp-avatar img");
    await avatar.waitFor();
    assert.deepEqual(await avatar.evaluate(async (image) => { await image.decode(); return [image.naturalWidth, image.naturalHeight]; }), [256, 256]);
    assert.equal(await helper.page.locator(".bp-profile-heading h2").innerText(), "Vizinho Atualizado");
    assert.equal(await profile.locator('[name="phone"]').inputValue(), "67988881234");
    for (const width of [320, 390, 768, 1440]) {
      await helper.page.setViewportSize({ width, height: 900 });
      await noOverflow(helper.page, `minha conta em ${width}px`);
    }
    await profile.locator('[name="removeAvatar"]').check();
    await profile.getByRole("button", { name: "Salvar perfil" }).click();
    await helper.page.locator(".bp-avatar svg").waitFor();
    await go(tutor.page, "minha-conta");
    assert.doesNotMatch(await tutor.page.locator("#real-screen").innerText(), /Vizinho|98888/);

    // Exclusão individual: senha errada preserva tudo; a correta remove só a própria conta.
    const remove = tutor.page.locator("#real-delete-local-account");
    await remove.locator('[name="password"]').fill("senha-errada");
    await remove.locator('[name="confirmDelete"]').check();
    await remove.getByRole("button", { name: "Excluir minha conta" }).click();
    await tutor.page.getByText("Senha incorreta.", { exact: true }).waitFor();
    const before = await service.from("profiles").select("id,full_name").in("full_name", ["Tutora Integrada", "Vizinho Atualizado"]);
    assert.ifError(before.error);
    assert.equal(before.data.length, 2);
    const tutorId = before.data.find((row) => row.full_name === "Tutora Integrada").id;
    const accessToken = await tutor.page.evaluate(() => Object.keys(localStorage)
      .filter((key) => /^sb-.*-auth-token$/.test(key)).map((key) => JSON.parse(localStorage.getItem(key)).access_token)[0]);
    assert.ok(accessToken);
    await remove.locator('[name="password"]').fill(tutor.password);
    await remove.getByRole("button", { name: "Excluir minha conta" }).click();
    await tutor.page.getByRole("heading", { name: "Entre no BuscaPet" }).waitFor();
    await tutor.page.getByText("Conta excluída.", { exact: true }).waitFor();
    assert.equal(await tutor.page.evaluate(() => Object.keys(localStorage).some((key) => /^sb-.*-auth-token$/.test(key))), false);
    for (const [table, column] of [["profiles", "id"], ["pets", "owner_id"], ["occurrences", "reporter_id"], ["occurrence_photos", "uploaded_by"], ["pet_photos", "uploaded_by"]]) {
      const rows = await service.from(table).select("*", { count: "exact", head: true }).eq(column, tutorId);
      assert.ifError(rows.error);
      assert.equal(rows.count, 0, `${table} não mantém dados da conta excluída`);
    }
    const residual = createClient(url, process.env.SUPABASE_ANON_KEY, {
      auth: { persistSession: false }, global: { headers: { Authorization: `Bearer ${accessToken}` } },
    });
    assert.ok((await residual.from("pets").insert({ name: "Residual", species: "dog" })).error, "token residual não grava dados");
    assert.ok((await residual.storage.from("pet-media").upload(`${tutorId}/${randomUUID()}.png`, Buffer.from("x"), { contentType: "image/png" })).error,
      "token residual não envia fotos");
    await tutor.page.locator('#real-login [name="email"]').fill(tutor.email);
    await tutor.page.locator('#real-login [name="password"]').fill(tutor.password);
    await tutor.page.locator('#real-login button[type="submit"]').click();
    await tutor.page.getByText("E-mail ou senha inválidos.", { exact: true }).waitFor();
    await go(helper.page, "favoritos");
    await helper.page.getByRole("heading", { name: "Nenhum favorito" }).waitFor();
    await go(helper.page, "minha-conta");
    await helper.page.getByRole("heading", { name: "Vizinho Atualizado" }).waitFor();

    for (const account of [tutor, helper]) assert.deepEqual(account.errors, [], account.name);
    console.log("PASS: cadastro, animal, foto compartilhada, alertas, busca, favorito, avistamento, mapa, contato consentido, edição, revogação, perfil 256 × 256 e exclusão individual.");
  } catch (error) {
    for (const context of browser.contexts()) for (const page of context.pages())
      console.error(`[${page.url()}]`, (await page.locator("body").innerText().catch(() => "")).slice(0, 1200));
    throw error;
  } finally {
    await browser.close();
    const { data } = await service.auth.admin.listUsers({ perPage: 1000 });
    for (const user of data?.users || []) if (emails.includes(user.email)) await service.auth.admin.deleteUser(user.id);
    // Os arquivos ficam órfãos por projeto; só a chave de serviço os remove.
    for (const owner of owners) {
      const files = (await service.storage.from("pet-media").list(owner)).data || [];
      if (files.length) await service.storage.from("pet-media").remove(files.map((file) => `${owner}/${file.name}`));
    }
  }
})().catch((error) => { console.error(error); process.exitCode = 1; });
