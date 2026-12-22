/* Cadastro, confirmação, recuperação e sessão pela interface, com e-mails reais na caixa local (Mailpit). */
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { chromium } = require("playwright-core");
const { createClient } = require("@supabase/supabase-js");

const base = process.env.BASE_URL || "http://127.0.0.1:5177";
const url = process.env.SUPABASE_URL;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const mailpit = "http://127.0.0.1:54324";
const local = /^http:\/\/(localhost|127\.0\.0\.1):\d+$/;
if (!local.test(url || "") || !local.test(base) || !serviceKey)
  throw new Error("Use somente URL e chaves do Supabase local.");
const service = createClient(url, serviceKey, { auth: { persistSession: false } });
const email = `auth-ui-${randomUUID()}@example.test`;
const password = `Local-${randomUUID()}-Aa1!`;
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function inbox() {
  const { messages } = await (await fetch(`${mailpit}/api/v1/messages?limit=200`)).json();
  return messages.filter((message) => message.To?.some((to) => to.Address === email));
}
// Nunca imprime o link: ele contém um token de uso único.
async function linkFrom(expectedCount, type) {
  for (let attempt = 0; attempt < 30; attempt++) {
    const messages = await inbox();
    if (messages.length >= expectedCount) {
      const { HTML } = await (await fetch(`${mailpit}/api/v1/message/${messages[0].ID}`)).json();
      const link = [...HTML.matchAll(/href=["']([^"']+)["']/g)].map((match) => match[1].replace(/&amp;/g, "&"))
        .find((href) => href.includes("/auth/v1/verify") && href.includes(`type=${type}`));
      assert.ok(link, `mensagem de ${type}`);
      return link;
    }
    await wait(300);
  }
  throw new Error(`A mensagem de ${type} não chegou.`);
}
async function register(page) {
  await page.goto(`${base}/#registro`);
  for (const kind of ["termos", "privacidade"]) {
    await page.locator(`#real-registration [data-legal="${kind}"]`).click();
    await page.locator("#real-dialog .legal h3").first().waitFor();
    assert.equal(await page.locator("#real-dialog").evaluate((dialog) => dialog.scrollTop), 0, "o texto abre no início");
    await page.locator('#real-dialog [data-action="close-dialog"]').click();
    await page.locator("#real-dialog").waitFor({ state: "hidden" });
  }
  const form = page.locator("#real-registration");
  await form.locator('[name="name"]').fill("Pessoa Teste");
  await form.locator('[name="email"]').fill(email);
  await form.locator('[name="password"]').fill(password);
  await form.locator('[name="passwordConfirmation"]').fill(password);
  await form.locator('[name="acceptTerms"]').check();
  await form.locator('[name="acceptPrivacy"]').check();
  await form.locator('button[type="submit"]').click();
}
async function login(page, secret) {
  const form = page.locator("#real-login");
  await form.locator('[name="email"]').fill(email);
  await form.locator('[name="password"]').fill(secret);
  await form.locator('button[type="submit"]').click();
}
const hasSession = (page) => page.evaluate(() => window.BPAuth.ready.then(() => Boolean(window.BPAuth.getSession())));

async function main() {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROME_PATH });
  try {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
    await context.route("https://**", (route) => route.abort());
    const page = await context.newPage();
    page.setDefaultTimeout(10000);

    // Falha de envio: a tela permanece no cadastro, com o erro.
    await context.route("**/auth/v1/signup**", (route) => route.fulfill({ status: 500, contentType: "application/json",
      body: JSON.stringify({ code: 500, error_code: "unexpected_failure", msg: "Error sending confirmation email" }) }));
    await register(page);
    await page.locator("#real-registration .form-error", { hasText: "Não foi possível enviar o e-mail" }).waitFor();
    assert.match(page.url(), /#registro$/);
    await context.unroute("**/auth/v1/signup**");

    // Cadastro: uma mensagem, sem sessão antes da confirmação.
    await register(page);
    await page.waitForURL(/#verificar-email$/);
    const firstLink = await linkFrom(1, "signup");
    assert.equal(await hasSession(page), false);

    // Reenvio depois de recarregar: exige o endereço em vez de confirmar um envio que não houve.
    await page.reload();
    const resend = page.locator("#real-resend");
    await resend.waitFor();
    assert.equal(await resend.locator('[name="email"]').inputValue(), "");
    await wait(1100);
    await resend.locator('[name="email"]').fill(email);
    await resend.getByRole("button", { name: "Reenviar confirmação" }).click();
    await resend.locator(".form-success", { hasText: "Se houver um cadastro pendente" }).waitFor();
    const link = await linkFrom(2, "signup");

    // O primeiro link foi substituído: a interface explica, sem criar sessão.
    await page.goto(firstLink);
    await page.waitForURL(/#login$/);
    await page.getByText("O link de confirmação é inválido ou expirou.").first().waitFor();
    assert.equal(await hasSession(page), false);

    await page.goto(link);
    await page.waitForURL(`${base}/#home`);
    await page.getByText("E-mail confirmado. Sua conta está ativa.").first().waitFor();
    assert.equal(await hasSession(page), true);
    await page.reload();
    assert.equal(await hasSession(page), true, "a sessão persiste");

    // Logout e novo login.
    await page.evaluate(() => window.BPAuth.signOut());
    await page.goto(`${base}/#login`);
    await page.reload();
    assert.equal(await hasSession(page), false, "o logout persiste");
    await login(page, password);
    await page.waitForURL(/#painel-tutor$/);
    await page.evaluate(() => window.BPAuth.signOut());

    // Cadastro repetido: nenhuma mensagem, e a tela não afirma que enviou.
    const before = (await inbox()).length;
    await register(page);
    await page.waitForURL(/#verificar-email$/);
    await page.getByText("Já tem conta com este e-mail?").waitFor();
    assert.equal(await page.getByText("mensagem de confirmação enviada").count(), 0);
    await wait(1500);
    assert.equal((await inbox()).length, before, "o Auth não envia mensagem para conta confirmada");
    await page.getByRole("link", { name: "Recuperar senha" }).click();

    // Recuperação e troca da senha.
    const forgot = page.locator("#real-forgot");
    await forgot.locator('[name="email"]').fill(email);
    await forgot.locator('button[type="submit"]').click();
    await forgot.locator(".form-success", { hasText: "Se houver uma conta" }).waitFor();
    await page.goto(await linkFrom(before + 1, "recovery"));
    const reset = page.locator("#real-reset");
    const renewed = `Nova-${randomUUID()}-Aa1!`;
    await reset.locator('[name="password"]').fill(renewed);
    await reset.locator('[name="passwordConfirmation"]').fill(renewed);
    await reset.locator('button[type="submit"]').click();
    await page.waitForURL(/#login$/);
    await login(page, password);
    await page.locator("#real-login .form-error", { hasText: "E-mail ou senha inválidos." }).waitFor();
    await login(page, renewed);
    await page.waitForURL(/#painel-tutor$/);
    console.log("PASS: falha de envio, cadastro, reenvio, link expirado, confirmação, sessão, cadastro repetido, recuperação e troca de senha.");
  } finally {
    await browser.close();
    const { data } = await service.auth.admin.listUsers({ perPage: 1000 });
    const user = data?.users.find((candidate) => candidate.email === email);
    if (user) assert.ifError((await service.auth.admin.deleteUser(user.id)).error);
  }
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
