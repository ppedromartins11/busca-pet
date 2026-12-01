const { chromium } = require("playwright-core");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const base = process.env.BASE_URL || "http://127.0.0.1:5186";
const chrome = process.env.CHROME_PATH
  || ["/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/chromium-browser",
    "C:/Program Files/Google/Chrome/Application/chrome.exe"].find((candidate) => fs.existsSync(candidate));
const screenshotDir = process.env.PRESENTATION_SCREENSHOT_DIR || "";
const seeded = {
  pet: "10000000-0000-4000-8000-000000000001",
  lost: "20000000-0000-4000-8000-000000000001",
};
const visit = (route) => base + "/#" + route;
async function logIn(page, email) {
  await page.goto(visit("login"));
  await page.locator('#real-login [name="email"]').fill(email);
  await page.locator('#real-login [name="password"]').fill("BuscaPet@2026");
  await page.locator('#real-login button[type="submit"]').click();
  await page.getByRole("heading", { name: email.startsWith("admin@") ? "Administração" : "Minha área" }).waitFor();
}
async function capture(page, name, width) {
  if (!screenshotDir) return;
  fs.mkdirSync(screenshotDir, { recursive: true });
  await page.evaluate(() => document.querySelector("#real-toast")?.replaceChildren());
  await page.screenshot({ path: path.join(screenshotDir, name + "-" + width + ".png"), fullPage: true });
}
async function assertResponsive(page, route, width) {
  await page.goto(visit(route));
  await page.locator("#real-screen h1").waitFor({ state: "visible" });
  await page.waitForFunction(() => !/^(Carregando|Não foi possível carregar)$/.test(
    document.querySelector("#real-screen h1")?.textContent.trim() || ""), undefined, { timeout: 10000 });
  const title = await page.locator("#real-screen h1").innerText();
  assert.ok(title.length >= 3, route + " has no page title");
  const { documentWidth, screenWidth } = await page.evaluate(() => ({
    documentWidth: document.documentElement.scrollWidth, screenWidth: innerWidth,
  }));
  assert.ok(documentWidth <= screenWidth + 1,
    "horizontal overflow at " + width + "px: " + route + " (" + documentWidth + " > " + screenWidth + ")");
  assert.equal(await page.locator(".app-header").count(), 1);
  const visible = await page.locator("#real-screen").innerText();
  assert.doesNotMatch(visible, /ambiente de apresenta[çc][ãa]o|nesta apresenta[çc][ãa]o|demonstra[çc][ãa]o|fict[íi]ci[oa]s?|prot[óo]tipo|contas? de avalia[çc][ãa]o|ambiente de homologa[çc][ãa]o/i,
    "linguagem de teste visível na rota " + route);
  const accessibilityLabels = await page.locator("#real-screen [alt], #real-screen [title], #real-screen [aria-label]").evaluateAll(elements => elements.flatMap(element => ["alt", "title", "aria-label"].map(attribute => element.getAttribute(attribute) || "")).join("\n"));
  assert.doesNotMatch(accessibilityLabels, /fict[íi]ci[oa]s?|ilustrativ[oa]s?|demonstra[çc][ãa]o/i);

}

async function assertNavigation(page, width, admin = false) {
  const header = page.locator(".app-header");
  const nav = page.locator(width < 1200 ? "#real-mobile-nav" : "#real-nav");
  if (width < 1200) {
    await page.locator(".menu-toggle").click();
    await nav.getByRole("link", { name: "Meus animais" }).waitFor();
    await nav.getByRole("link", { name: "Favoritos" }).waitFor();
    assert.equal(await nav.getByRole("link", { name: "Administração" }).count(), admin ? 1 : 0);
    await page.keyboard.press("Escape");
    assert.equal(await page.locator(".menu-toggle").getAttribute("aria-expanded"), "false");
  } else {
    const personal = header.getByRole("button", { name: "Minha área" });
    const account = header.getByRole("button", { name: "Minha conta" });
    await personal.click();
    assert.equal(await personal.getAttribute("aria-expanded"), "true");
    await nav.getByRole("link", { name: "Favoritos" }).waitFor();
    await nav.getByRole("link", { name: "Meus animais" }).waitFor();
    await account.click();
    assert.equal(await personal.getAttribute("aria-expanded"), "false");
    await header.getByRole("button", { name: "Acessibilidade", exact: true }).waitFor();
    await page.keyboard.press("Escape");
    assert.equal(await account.getAttribute("aria-expanded"), "false");
    assert.ok(await account.evaluate(element => element === document.activeElement));
    await personal.click();
    await page.locator("#real-screen h1").click();
    assert.equal(await personal.getAttribute("aria-expanded"), "false");
    assert.equal(await nav.getByRole("link", { name: "Administração" }).count(), admin ? 1 : 0);
    assert.equal(await header.locator(".header-actions .nav-publish").getAttribute("href"), "#publicar/lost");
    const outside = await header.evaluate(element => [...element.querySelectorAll(".main-nav > a, .nav-disclosure, .header-actions > a")].filter(a => a.getClientRects().length).filter(a => a.getBoundingClientRect().right > innerWidth || a.getBoundingClientRect().left < 0).length);
    assert.equal(outside, 0, "nenhum controle da navegação fora da tela");
  }
}

(async () => {
  const browser = await chromium.launch({ headless: true, ...(chrome ? { executablePath: chrome } : {}) });
  const origin = new URL(base).origin;
  try {
    for (const width of [320, 390, 768, 1440]) {
      const context = await browser.newContext({ viewport: { width, height: 900 }, permissions: [] });
      const page = await context.newPage();
      const exceptions = [];
      const remote = [];
      page.on("pageerror", (error) => exceptions.push(error.message));
      await context.route("https://*.supabase.co/**", (route) => {
        remote.push(route.request().url());
        return route.abort();
      });
      await context.route("https://*.tile.openstreetmap.org/**", (route) => route.abort());
      await context.route("https://overpass-api.de/**", (route) => route.abort());
      try {
        for (const route of ["home", "services", "mapa", "cadastro-empresa",
          "registro", "esqueci-senha", "sobre", "termos", "privacidade", "pet/" + seeded.lost, "cartaz/" + seeded.lost,
          "semelhantes/" + seeded.lost]) {
          await assertResponsive(page, route, width);
        }
        await page.goto(visit("home"));
        await page.locator("[data-occurrence-card]").first().waitFor();
        assert.equal(await page.locator("[data-occurrence-card]").count(), 3);
        assert.equal(await page.locator(".demo-context").count(), 0);
        assert.equal(await page.getByText("Ambiente de apresentação", { exact: false }).count(), 0);
        await page.goto(visit("cartaz/" + seeded.lost));
        await page.locator("#bp-poster-canvas").waitFor();
        assert.equal(await page.evaluate(() => document.querySelector("#bp-poster-canvas").width), 1080);
        assert.equal(await page.locator("#poster-show-phone").count(), 0,
          "o cartaz não deve divulgar contato sem autorização");
        await page.goto(visit("login"));
        assert.equal(await page.locator(".presentation-accounts").count(), 0);
        await page.goto(visit("semelhantes/" + seeded.lost));
        await page.locator(".match-result").first().waitFor();
        assert.ok(await page.locator(".match-result").count() >= 1);

        if (width === 390 || width === 1440) {
          await page.goto(visit("registro"));
          const reg = page.locator("#real-registration");
          await reg.locator('[name=name]').fill("Pessoa Cadastro");
          await reg.locator('[name=email]').fill("navegacao@exemplo.test");
          await reg.locator('[name=password]').fill("Navegacao123!");
          await reg.locator('[name=passwordConfirmation]').fill("Navegacao123!");
          for (const legal of ["termos","privacidade"]) {
            await reg.locator('[data-legal="'+legal+'"]').click();
            await page.locator("#real-dialog[open]").waitFor();
            assert.equal(new URL(page.url()).hash,"#registro");
            if (legal === "termos") await page.locator("#real-dialog").getByRole("button",{name:"Voltar",exact:true}).click();
            else await page.goBack();
            await page.locator("#real-dialog[open]").waitFor({state:"hidden"});
            assert.equal(await reg.locator('[name=name]').inputValue(),"Pessoa Cadastro");
            assert.equal(await reg.locator('[name=email]').inputValue(),"navegacao@exemplo.test");
            assert.equal(await reg.locator('[name=password]').inputValue(),"Navegacao123!");
          }
          await page.goto(visit("cadastro-empresa"));
          const business=page.locator("#real-business-registration");
          await business.locator('[name=business_name]').fill("Empresa Navegação");
          await business.locator('[name=password]').fill("Empresa123!");
          await business.locator('[data-legal="privacidade"]').click();
          await page.locator("#real-dialog[open]").waitFor();
          await page.keyboard.press("Escape");
          await page.locator("#real-dialog[open]").waitFor({state:"hidden"});
          assert.equal(await business.locator('[name=business_name]').inputValue(),"Empresa Navegação");
          assert.equal(await business.locator('[name=password]').inputValue(),"Empresa123!");
          console.log("Cadastro pessoal e empresarial: retorno de documentos preserva preenchimento.");
        }
        await logIn(page, "tutor@buscapet.test");
        await assertResponsive(page, "painel-tutor", width);
        await assertNavigation(page, width);
        const metrics = await page.locator(".dashboard-summary-tutor b").allTextContents();
        assert.deepEqual(metrics, ["3", "2", "3", "1", "2"]);
        assert.equal(await page.locator(".dashboard-care-row").count(), 2);
        await page.waitForFunction(() => document.querySelectorAll(".dashboard-summary-tutor").length === 1
          && document.querySelectorAll("#real-screen .alert-cover.is-loaded").length === 3,
          undefined, { timeout: 12000 });
        await capture(page, "painel-tutor", width);
        await assertResponsive(page, "agenda", width);
        await assertResponsive(page, "favoritos", width);
        await assertResponsive(page, "minha-conta", width);
        await assertResponsive(page, "carteirinha/" + seeded.pet, width);
        await assertResponsive(page, "meus-animais", width);
        await assertResponsive(page, "publicar/lost", width);
        await assertResponsive(page, "publicar/found", width);
        if (width === 390) {
          await page.goto(visit("publicar/lost"));
          const alert=page.locator("#real-occurrence-form");
          await alert.locator('[name=city]').fill("Campo Grande");
          await alert.locator('[name=region]').fill("Centro");
          await alert.locator('[name=description]').fill("Descrição preservada durante o cadastro de outro animal.");
          await alert.locator('[name=photo]').setInputFiles(path.join(__dirname,"..","assets","hex.png"));
          await alert.getByRole("button",{name:"Marcar centro do mapa"}).click();
          await alert.locator('[name=location_consent]').check();
          await alert.getByRole("link",{name:"Cadastrar animal"}).click();
          const pet=page.locator("#real-pet-form");
          await pet.locator('[name=name]').fill("Animal Navegação");
          await pet.locator('button[type=submit]').click();
          await page.waitForURL("**/#publicar/lost");
          await alert.locator('[name=pet_id]').waitFor();
          await page.waitForFunction(()=>document.querySelector('#real-occurrence-form [name=pet_id]')?.selectedOptions[0]?.textContent==="Animal Navegação");
          assert.equal(await alert.locator('[name=city]').inputValue(),"Campo Grande");
          assert.equal(await alert.locator('[name=region]').inputValue(),"Centro");
          assert.equal(await alert.locator('[name=description]').inputValue(),"Descrição preservada durante o cadastro de outro animal.");
          assert.equal(await alert.locator('[name=photo]').evaluate(e=>e.files.length),1);
          assert.equal(await alert.locator('[name=location_consent]').isChecked(),true);
          page.once("dialog",dialog=>dialog.accept());
          await alert.locator('[data-action="discard-draft"]').click();
          await page.waitForFunction(()=>document.querySelector('#real-occurrence-form [name=city]')?.value==="");
          console.log("Cadastro de animal durante publicação: retorno, campos, foto e região preservados.");
          await page.goto(visit("home"));
          const query=page.locator("#real-query");
          await query.fill("Hex");
          await page.locator("[data-occurrence-card]:not([hidden]) .card-link").first().click();
          await page.locator(".detail-layout .fact-line").first().waitFor();
          await page.getByRole("link",{name:/Voltar aos alertas/}).click();
          await page.waitForURL("**/#home");
          assert.equal(await query.inputValue(),"Hex");
          console.log("Retorno da ficha do alerta preserva pesquisa.");

        }

        if (width === 390) {
          await page.goto(visit("editar/" + seeded.lost));
          const alertForm = page.locator("#real-occurrence-form");
          await alertForm.locator('[name="contact_whatsapp"]').fill("(67) 99999-1234");
          await alertForm.locator('[name="contact_enabled"]').check();
          await alertForm.locator('[name="rights"]').check();
          await alertForm.locator('button[type="submit"]').click();
          await page.getByRole("heading", { name: "Animal desaparecido", exact: true }).waitFor();
          await page.goto(visit("cartaz/" + seeded.lost));
          const phoneOption = page.locator("#poster-show-phone");
          await phoneOption.waitFor();
          const posterBefore = await page.locator("#bp-poster-canvas").evaluate((canvas) => canvas.toDataURL("image/png"));
          await phoneOption.check();
          const posterAfter = await page.locator("#bp-poster-canvas").evaluate((canvas) => canvas.toDataURL("image/png"));
          assert.notEqual(posterBefore, posterAfter, "o número só pode aparecer após autorização");
          await page.goto(visit("carteirinha/" + seeded.pet));
          await page.locator('[name="microchip"]').fill("QA-019");
          await page.locator('#real-pet-card-form button[type="submit"]').click();
          await page.goto(visit("carteirinha/" + seeded.pet));
          assert.equal(await page.locator('[name="microchip"]').inputValue(), "QA-019");
          await page.goto(visit("agenda"));
          const form = page.locator("#real-care-form");
          await form.locator('[name="title"]').fill("Consulta de acompanhamento");
          await form.locator('[name="date"]').fill("2027-01-12");
          await form.locator('[name="notes"]').fill("Retorno de rotina");
          await form.locator('button[type="submit"]').click();
          await page.goto(visit("agenda"));
          await page.getByRole("heading", { name: "Consulta de acompanhamento" }).waitFor();
          const card = page.locator(".care-event", { hasText: "Consulta de acompanhamento" });
          await card.getByRole("button", { name: "Marcar concluído" }).click();
          await page.getByRole("heading", { name: "Consulta de acompanhamento" }).waitFor();
          assert.match(await page.locator(".care-event", { hasText: "Consulta de acompanhamento" }).innerText(), /Concluído/);
          await page.goto(visit("painel-tutor"));
          assert.equal((await page.locator(".dashboard-summary-tutor b").allTextContents())[4], "2");
        }
        await page.goto(visit("minha-conta"));
        await page.locator('[data-action="logout"]').first().click();
        await page.getByRole("heading", { name: "Entre no BuscaPet" }).waitFor();
        await logIn(page, "admin@buscapet.test");
        await assertResponsive(page, "admin", width);
        await assertNavigation(page, width, true);
        if (width === 1440) {
          for (const desktopWidth of [1200, 1366, 1920]) {
            await page.setViewportSize({ width: desktopWidth, height: 900 });
            await assertNavigation(page, desktopWidth, true);
          }
          await page.setViewportSize({ width, height: 900 });
        }
        await assertResponsive(page, "admin/empresas", width);
        await assertResponsive(page, "novo-animal", width);
        await assertResponsive(page, "publicar/lost", width);
        await assertResponsive(page, "painel-tutor", width);
        await capture(page, "painel-admin-como-tutor", width);
        await page.goto(visit("minha-conta"));
        await page.locator('[data-action="logout"]').first().click();
        await page.getByRole("heading", { name: "Entre no BuscaPet" }).waitFor();
        assert.deepEqual(remote, [], "the presentation must never access Supabase");
        assert.deepEqual(exceptions, [], "uncaught browser errors at " + width + "px");
        console.log("Presentation smoke passed at " + width + "px");
      } finally {
        await context.close();
      }
    }
    // Perfil, foto, favoritos e exclusão com um navegador separado.
    const personalContext=await browser.newContext({viewport:{width:390,height:844}});
    const personalPage=await personalContext.newPage();
    const personalErrors=[];
    personalPage.on("pageerror",error=>personalErrors.push(error.message));
    personalPage.on("dialog",dialog=>dialog.accept());
    try {
      await logIn(personalPage,"tutor@buscapet.test");
      await personalPage.evaluate(id=>window.BPRemoteStore.updateOccurrence(id,{reward_cents:125050}),seeded.lost);
      await personalPage.goto(visit("home"));
      const card=personalPage.locator("[data-occurrence-card]").filter({has:personalPage.locator('[data-action="toggle-favorite"][data-id="'+seeded.lost+'"]')});
      await card.locator(".bp-reward").waitFor();
      assert.match(await card.locator(".bp-reward").innerText(),/1\.250,50/);
      const favorite=card.locator('[data-action="toggle-favorite"]');
      await favorite.click();await personalPage.waitForFunction(id=>document.querySelector('[data-action="toggle-favorite"][data-id="'+id+'"]')?.getAttribute("aria-pressed")==="true",seeded.lost);
      await personalPage.goto(visit("favoritos"));
      await personalPage.getByRole("heading",{name:"Meus favoritos",exact:true}).waitFor();
      assert.equal(await personalPage.locator("[data-occurrence-card]").count(),1);
      await personalPage.reload();
      await personalPage.locator('[data-action="toggle-favorite"][aria-pressed="true"]').waitFor();
      await personalPage.goto(visit("pet/"+seeded.lost));
      await personalPage.locator(".bp-reward").waitFor();
      assert.match(await personalPage.locator(".bp-reward").innerText(),/1\.250,50/);
      await personalPage.locator('[data-action="toggle-favorite"]').click();
      await personalPage.goto(visit("favoritos"));
      await personalPage.getByRole("heading",{name:"Nenhum favorito"}).waitFor();
      await personalPage.goto(visit("minha-conta"));
      await personalPage.locator('[data-action="logout"]').click();
      await personalPage.getByRole("heading",{name:"Entre no BuscaPet"}).waitFor();
      const account=await personalPage.evaluate(async()=>window.BPAuth.signUp({name:"Pessoa de Teste",email:"perfil-qa@exemplo.test",password:"PerfilTeste123",passwordConfirmation:"PerfilTeste123",acceptTerms:true,acceptPrivacy:true}));
      await personalPage.locator('#real-login [name="email"]').fill("perfil-qa@exemplo.test");
      await personalPage.locator('#real-login [name="password"]').fill("PerfilTeste123");
      await personalPage.locator('#real-login button[type="submit"]').click();
      await personalPage.getByRole("heading",{name:"Minha área"}).waitFor();
      await personalPage.goto(visit("minha-conta"));
      const form=personalPage.locator("#real-local-profile-form");
      await form.locator('[name="name"]').fill("Perfil Atualizado QA");
      await form.locator('[name="phone"]').fill("(67) 99999-1234");
      await form.locator('[name="contactPreference"]').selectOption("whatsapp");
      await form.locator('[name="avatar"]').setInputFiles(path.join(__dirname,"..","assets","hex.png"));
      await form.locator('button[type="submit"]').click();
      await personalPage.locator(".bp-avatar img").waitFor();
      assert.match(await personalPage.locator(".bp-profile-heading").innerText(),/Perfil Atualizado QA/);
      await personalPage.reload();await personalPage.locator(".bp-avatar img").waitFor();
      assert.equal(await form.locator('[name="phone"]').inputValue(),"67999991234");
      await personalPage.evaluate(async()=>{const p=await window.BPRemoteStore.createPet({name:"QA Pet",species:"dog"});await window.BPRemoteStore.createOccurrence({pet_id:p.id,type:"lost",visibility:"public",city:"Campo Grande",region:"Centro",last_seen_at:new Date().toISOString(),description:"Alerta local do teste de conta"});});
      const del=personalPage.locator("#real-delete-local-account");
      await del.locator('[name="password"]').fill("errada");
      await del.locator('[name="confirmDelete"]').check();
      await del.locator('button[type="submit"]').click();
      await personalPage.getByText("Senha incorreta.",{exact:true}).waitFor();
      await del.locator('[name="password"]').fill("PerfilTeste123");
      await del.locator('button[type="submit"]').click();
      await personalPage.getByRole("heading",{name:"Entre no BuscaPet"}).waitFor();
      const state=await personalPage.evaluate(()=>JSON.parse(localStorage.getItem("bp.modern-preview.v1")));
      assert.ok(!state.accounts.some(a=>a.id===account.id));
      assert.ok(!state.personalProfiles.some(p=>p.owner_id===account.id));
      assert.ok(!state.pets.some(p=>p.owner_id===account.id));
      assert.ok(!state.occurrences.some(p=>p.owner_id===account.id));
      assert.equal(state.occurrences.length,3);
      assert.deepEqual(personalErrors,[]);
      console.log("Favorites, reward, personal profile, avatar and account deletion passed.");
    } finally { await personalContext.close(); }

    // End-to-end commercial profile: registration, review and public visibility.
    const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("dialog", (dialog) => dialog.accept());
    try {
      await page.goto(visit("cadastro-empresa"));
      const form = page.locator("#real-business-registration");
      const fields = {
        name: "Responsável QA", email: "empresa-qa@exemplo.com",
        password: "SenhaDeApresentacao123", passwordConfirmation: "SenhaDeApresentacao123",
        business_name: "Pet Shop QA", business_city: "Campo Grande", business_region: "Centro",
        business_address: "Rua dos Serviços, 100", business_phone: "(67) 99999-1234",
        business_website: "https://exemplo.com",
        business_description: "Banho, tosa, alimentação e orientações para tutores do bairro.",
      };
      for (const [key, value] of Object.entries(fields)) await form.locator('[name="' + key + '"]').fill(value);
      await form.locator('[name="business_category"]').selectOption("petshop");
      for (const key of ["business_publish_consent", "acceptTerms", "acceptPrivacy"])
        await form.locator('[name="' + key + '"]').check();
      await form.locator('button[type="submit"]').click();
      await page.getByRole("heading", { name: "Entre no BuscaPet" }).waitFor();
      await page.locator('#real-login [name="email"]').fill(fields.email);
      await page.locator('#real-login [name="password"]').fill(fields.password);
      await page.locator('#real-login button[type="submit"]').click();
      await page.getByRole("heading", { name: "Minha empresa" }).waitFor();
      assert.match(await page.locator("#real-screen").innerText(), /Em análise/);
      await page.goto(visit("novo-animal"));
      await page.getByRole("heading", { name: "Cadastrar animal" }).waitFor();
      await page.goto(visit("admin"));
      await page.getByRole("heading", { name: "Acesso negado" }).waitFor();
      await page.goto(visit("minha-conta"));
      await page.locator('[data-action="logout"]').first().click();
      await logIn(page, "admin@buscapet.test");
      await page.goto(visit("admin/empresas"));
      const company = page.locator(".local-admin-item", { hasText: "Pet Shop QA" });
      await company.locator('form[data-decision="approve"] [name="reason"]')
        .fill("Os dados comerciais foram revisados para a apresentação.");
      await company.locator('form[data-decision="approve"] button[type="submit"]').click();
      await page.goto(visit("services"));
      await page.getByRole("heading", { name: "Pet Shop QA", exact: true }).waitFor();
      await page.getByRole("link", { name: "Ver perfil" }).click();
      await page.getByRole("heading", { name: "Pet Shop QA", exact: true }).waitFor();
      assert.match(await page.locator("#real-screen").innerText(), /Banho, tosa/);
      assert.deepEqual(errors, []);
      console.log("Commercial profile approval flow passed.");
    } finally { await context.close(); }
    const evaluationContext=await browser.newContext({viewport:{width:390,height:844}});
    try {
      const page=await evaluationContext.newPage(), errors=[];
      page.on("pageerror",error=>errors.push(error.message));
      const visitEvaluation=route=>base+"/?avaliacao=1#"+route;
      await page.goto(visitEvaluation("home"));
      await page.locator(".academic-credit").waitFor();
      assert.equal(await page.getByText("Base de avaliação acadêmica",{exact:true}).count(),0);
      const catalog = await page.evaluate(async()=>window.BPRemoteStore.listPublicOccurrences());
      assert.equal(catalog.length,11);
      for(const row of catalog) {
        await page.goto(visitEvaluation("pet/"+row.id));
        await page.locator("#real-photo-gallery img").first().waitFor();
        await page.waitForFunction(()=>{const img=document.querySelector("#real-photo-gallery img");return img?.complete&&img.naturalWidth>0;});
        assert.equal(await page.getByText("Base de avaliação acadêmica",{exact:true}).count(),0);
        if(row.status==="active"){
          await page.goto(visitEvaluation("cartaz/"+row.id));
          await page.locator("#bp-poster-canvas").waitFor();
          await page.waitForFunction(()=>{const c=document.querySelector("#bp-poster-canvas");if(!c)return false; const x=c.getContext("2d").getImageData(540,480,1,1).data;return x[0]!==238||x[1]!==231||x[2]!==245;});
          await page.goto(visitEvaluation("semelhantes/"+row.id));
          await page.locator("#real-screen h1").waitFor();
          await page.waitForFunction(()=>!/^Carregando$/.test(document.querySelector("#real-screen h1")?.textContent||""));
        }
      }
      console.log("Todas as 11 ocorrências públicas: fotos decodificadas e cartazes ativos verificados.");
      await page.goto(visitEvaluation("mapa"));
      await page.locator("#real-screen h1").waitFor();
      await page.goto(visitEvaluation("services"));
      await page.getByRole("heading",{name:"Pata Aurora",exact:true}).waitFor();
      assert.equal(await page.locator("[data-registered-business]").count(),4);
      const first=page.locator("[data-registered-business]").filter({hasText:"Pata Aurora"});
      assert.equal(await first.locator('a[href^="tel:"],a[href^="https://wa.me/"]').count(),0);
      await first.getByRole("link",{name:"Ver perfil"}).click();
      await page.getByText("Localização aproximada. Contato não informado.",{exact:true}).waitFor();
      await page.goto(visitEvaluation("login"));
      await page.locator('#real-login [name="email"]').fill("admin@buscapet.test");
      await page.locator('#real-login [name="password"]').fill("BuscaPet@2026");
      await page.locator('#real-login button[type="submit"]').click();
      await page.getByRole("heading",{name:"Administração",exact:true}).waitFor();
      await page.goto(visitEvaluation("admin/ocorrencias/90000000-0000-4000-8000-000000000059"));
      await page.locator("#real-photo-gallery img").first().waitFor();
      await page.waitForFunction(()=>document.querySelector("#real-photo-gallery img")?.naturalWidth>0);
      const snapshot = await page.evaluate(()=>window.BPRemoteStore.localAdminSnapshot());
      for(const row of snapshot.occurrences){
        await page.goto(visitEvaluation("admin/ocorrencias/"+row.id));
        await page.getByRole("heading",{name:"Visualização do anúncio"}).waitFor();
        await page.waitForFunction(()=>document.querySelector("#real-photo-gallery img")?.naturalWidth>0);
      }
      for(const report of snapshot.reports){
        await page.goto(visitEvaluation("admin/denuncias/"+report.id));
        await page.getByRole("heading",{name:"Detalhes da denúncia"}).waitFor();
        await page.getByRole("link",{name:"Visualizar anúncio relacionado"}).click();
        await page.getByRole("heading",{name:"Visualização do anúncio"}).waitFor();
        await page.locator(".admin-content .back-link").click();
        await page.waitForURL(url=>url.searchParams.get("avaliacao")==="1" && url.hash==="#admin/denuncias/"+report.id);
        await page.getByRole("heading",{name:"Detalhes da denúncia"}).waitFor();
      }
      for(const route of ["admin/usuarios","admin/ocorrencias","admin/denuncias","admin/moderacao","admin/empresas"]){
        await page.goto(visitEvaluation(route));
        await page.locator(".admin-content h2").first().waitFor();
        assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
      }
      await page.goto(visitEvaluation("admin/empresas"));
      await page.getByText("Trilha Canina",{exact:true}).waitFor();
      await page.goto(visitEvaluation("admin/usuarios/90000000-0000-4000-8000-000000000001"));
      await page.getByRole("heading",{name:"Camila Nunes",exact:true}).waitFor();
      await page.getByText("Luna",{exact:true}).waitFor();
      assert.equal(await page.getByText("Thor",{exact:true}).count(),0);
      await page.goto(visitEvaluation("admin/denuncias"));
      await page.locator(".local-admin-item").first().waitFor();
      assert.equal(await page.locator(".local-admin-item").count(),5);
      await page.reload();
      assert.equal(await page.locator(".local-admin-item").count(),5);
      await page.goto(visit("home"));
      assert.equal(await page.locator(".academic-credit").count(),0);
      assert.equal(await page.evaluate(()=>window.BPAuth.getCurrentUser()),null);
      assert.deepEqual(errors,[]);
      console.log("Academic evaluation dataset: seeded records, companies, ownership, moderation and isolated session passed.");
    } finally { await evaluationContext.close(); }
  } finally { await browser.close(); }
})().catch((error) => { console.error(error); process.exitCode = 1; });
