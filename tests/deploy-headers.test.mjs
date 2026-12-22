import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const config = JSON.parse(readFileSync(new URL("../vercel.json", import.meta.url), "utf8"));

test("a publicação envia cabeçalhos de segurança em todas as rotas", () => {
  const rule = config.headers.find((entry) => entry.source === "/(.*)");
  const headers = Object.fromEntries(rule.headers.map(({ key, value }) => [key, value]));
  assert.match(headers["Content-Security-Policy"], /frame-ancestors 'none'/);
  assert.equal(headers["X-Content-Type-Options"], "nosniff");
  // O mapa do OpenStreetMap exige a origem no Referer; "no-referrer" bloquearia as imagens.
  assert.equal(headers["Referrer-Policy"], "strict-origin-when-cross-origin");
  assert.match(headers["Permissions-Policy"], /geolocation=\(self\)/);
  assert.equal(config.buildCommand, "npm run build:connected");
});
