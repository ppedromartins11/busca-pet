import { pathToFileURL } from "node:url";

// Validação estrutural; não prova conectividade nem validade criptográfica.
export function validateConnectedEnv(env) {
  const errors = [];
  const rawUrl = String(env.VITE_SUPABASE_URL ?? "").trim();
  const key = String(env.VITE_SUPABASE_PUBLISHABLE_KEY ?? "").trim();
  try {
    const url = new URL(rawUrl);
    const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
    if (!(url.protocol === "https:" || (loopback && url.protocol === "http:")) ||
        url.username || url.password || url.search || url.hash ||
        url.pathname !== "/" || /SEU-PROJETO/i.test(rawUrl))
      throw new Error("invalid URL");
  } catch {
    errors.push("VITE_SUPABASE_URL: informe a URL HTTPS do projeto ou HTTP local.");
  }

  // Chave anon legada pode ser usada pelo Supabase local. O payload é lido
  // apenas para distinguir tipos de chave, nunca para autorizar um usuário.
  function jwtRole(value) {
    try {
      const parts = value.split(".");
      if (parts.length !== 3) return null;
      return JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8")).role;
    } catch { return null; }
  }
  if (!(/^sb_publishable_[A-Za-z0-9_-]{16,}$/.test(key) &&
        !/SUBSTITUA|PLACEHOLDER/i.test(key)) && jwtRole(key) !== "anon")
    errors.push("VITE_SUPABASE_PUBLISHABLE_KEY: informe somente chave publicável ou anon legada.");

  for (const [name, raw] of Object.entries(env)) {
    if (!name.startsWith("VITE_")) continue;
    const value = String(raw ?? "").trim();
    if (value && (/SERVICE.?ROLE|SECRET|PASSWORD|PRIVATE.?KEY|DATABASE.?URL|DB.?URL/i.test(name) ||
        value.startsWith("sb_secret_") || jwtRole(value) === "service_role"))
      errors.push(name + ": configuração privilegiada não pode ser exposta ao frontend.");
  }
  if (env.VITE_BUSCAPET_LOCAL_PREVIEW === "true")
    errors.push("VITE_BUSCAPET_LOCAL_PREVIEW: desative no build conectado.");
  return errors;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { loadEnv } = await import("vite");
  const errors = validateConnectedEnv(loadEnv("connected", process.cwd(), "VITE_"));
  if (errors.length) {
    for (const error of errors) console.error(error);
    process.exitCode = 1;
  } else {
    console.log("Configuração conectada estruturalmente válida. Conectividade e RLS ainda exigem testes.");
  }
}
