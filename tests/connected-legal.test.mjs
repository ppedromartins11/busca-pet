import test from "node:test";
import assert from "node:assert/strict";
import { operator, connectedLegal, legalMarkup } from "../src/connected-legal.js";

const esc = (value) => String(value).replace(/&/g, "&amp;").replace(/</g, "&lt;");
const sample = { name: "Responsável <Teste>", contact: "contato@example.test" };
const text = (route) => legalMarkup(connectedLegal(route, sample), esc);

test("a versão conectada identifica o responsável e o canal de contato", () => {
  assert.ok(operator.name.trim(), "preencha operator.name em src/connected-legal.js antes de publicar");
  assert.ok(operator.contact.trim(), "preencha operator.contact em src/connected-legal.js antes de publicar");
});
test("a privacidade informa dados, fornecedores, retenção e direitos", () => {
  const html = text("privacidade");
  for (const term of ["Supabase", "Vercel", "Brevo", "OpenStreetMap", "VLibras", "e-mail", "WhatsApp",
    "excluir a conta", "LGPD", "contato@example.test", "Responsável &lt;Teste>"]) assert.ok(html.includes(term), term);
});
test("os termos cobrem conduta, moderação, recompensas e emergência", () => {
  const html = text("termos");
  for (const term of ["Moderação", "recompensa", "emergência", "contato@example.test"]) assert.ok(html.includes(term), term);
});
test("os textos conectados não descrevem o armazenamento local da demonstração", () => {
  assert.doesNotMatch(text("termos") + text("privacidade"), /ficam salv[ao]s neste navegador|demonstração|fictíci/i);
});
test("outras rotas não recebem texto jurídico", () => assert.equal(connectedLegal("sobre", sample), null));
