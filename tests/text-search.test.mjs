import test from "node:test";
import assert from "node:assert/strict";
import { matchesSearch, normalizeSearch } from "../src/text-search.js";

const alert = normalizeSearch("Animal desaparecido Em busca Cuiabá Centro Praça São João Cão caramelo dócil");

test("busca ignora acentos, maiúsculas e espaços extras", () => {
  for (const query of ["Cuiabá", "cuiaba", " CUIABÁ  ", "sao joao", "cao docil", "", "   "])
    assert.equal(matchesSearch(alert, query), true, query);
});

test("busca aceita palavras em qualquer ordem, mas exige todas", () => {
  assert.equal(matchesSearch(alert, "caramelo cuiabá"), true);
  assert.equal(matchesSearch(alert, "caramelo dourados"), false);
});
