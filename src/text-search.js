/* Busca textual em listas já carregadas: ignora acentos, maiúsculas e a ordem das palavras. */
export const normalizeSearch = (value) => String(value ?? "").normalize("NFD")
  .replace(/\p{Diacritic}/gu, "").toLocaleLowerCase("pt-BR").replace(/\s+/g, " ").trim();

/** `text` precisa ter passado por normalizeSearch. */
export function matchesSearch(text, query) {
  return normalizeSearch(query).split(" ").every((word) => text.includes(word));
}
