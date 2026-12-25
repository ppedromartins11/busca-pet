const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const root = path.resolve(__dirname, "..");
function storage() { const values = new Map(); return { getItem: (key) => values.get(key) || null, setItem: (key, value) => values.set(key, String(value)), removeItem: (key) => values.delete(key) }; }
function boot(prepare = () => {}) {
  let callback;
  const user = { id: "11111111-1111-1111-1111-111111111111", email: "tutor@example.test", created_at: "2026-01-01T00:00:00.000Z", email_confirmed_at: "2026-01-01T00:00:00.000Z" };
  let roles = [{ role: "tutor" }];
  const profile = { id: user.id, full_name: "Pessoa", active_role: "tutor", status: "active", created_at: user.created_at };
  const resultFor = (table) => ({
    select() { return this; },
    eq() { return this; },
    single: async () => profileResult,
    maybeSingle: async () => ({ data: table === "partner_profiles" ? null : null, error: null }),
    then(resolve, reject) { return Promise.resolve({ data: table === "user_roles" ? roles : [], error: null }).then(resolve, reject); },
  });
  let session = { user, expires_at: Math.floor(Date.now() / 1000) + 3600 };
  let userResult = { data: { user }, error: null };
  let profileResult = { data: profile, error: null };
  let sessionResult = null;
  let sessionReads = 0;
  const supabase = { auth: { getSession: async () => { sessionReads += 1; return sessionResult || { data: { session }, error: null }; }, getUser: async () => userResult, onAuthStateChange: (next) => { callback = next; return { data: { subscription: { unsubscribe() {} } } }; }, signOut: async () => { callback("SIGNED_OUT", null); return { error: null }; } }, from: resultFor };
  prepare({ setUser: (value) => { userResult = value; } });
  const context = vm.createContext({ window: { BPSupabase: { client: supabase } }, localStorage: storage(), sessionStorage: storage(), setTimeout: (task, delay) => setTimeout(task, Math.min(delay, 20)), clearTimeout, console, location: { origin: "http://localhost", pathname: "/" } });
  for (const file of ["src/constants.js", "src/storage.js", "src/validation.js", "src/auth.js"]) vm.runInContext(fs.readFileSync(path.join(root, file), "utf8"), context);
  return { A: context.window.BPAuth, emit: (event, value = session) => callback(event, value), setRoles: (value) => { roles = value; },
    setUser: (value) => { userResult = value; }, setProfile: (value) => { profileResult = value; },
    setSessionResult: (value) => { sessionResult = value; }, expire: () => { session.expires_at = Math.floor(Date.now() / 1000) - 60; },
    renew: () => { session = { user, expires_at: Math.floor(Date.now() / 1000) + 3600 }; }, reads: () => sessionReads };
}
const tick = () => new Promise((resolve) => setTimeout(resolve, 5));

test("TOKEN_REFRESHED não notifica a interface quando identidade e permissões não mudam", async () => {
  const { A, emit, setRoles } = boot();
  await A.ready;
  const changes = [];
  A.onChange((_, change) => changes.push(change));
  emit("TOKEN_REFRESHED");
  await tick();
  assert.equal(changes.length, 0);
  setRoles([{ role: "tutor" }, { role: "colaborador" }]);
  emit("USER_UPDATED");
  await tick();
  assert.equal(changes.length, 1);
  assert.equal(changes[0].kind, "identity-or-permissions-changed");
  emit("SIGNED_OUT");
  assert.equal(changes.at(-1).signedOutUserId, "11111111-1111-1111-1111-111111111111");
});

const offlineAuth = { data: { user: null }, error: { name: "AuthRetryableFetchError", status: 0, message: "Failed to fetch" } };
const offlineData = { data: null, error: { code: "", message: "TypeError: Failed to fetch" }, status: 0 };

test("falha de rede ao voltar para a aba preserva a sessão e não encerra a interface", async () => {
  for (const [method, failure] of [["setUser", offlineAuth],
    ["setUser", { data: { user: null }, error: { name: "AuthRetryableFetchError", status: 503 } }],
    ["setUser", { data: { user: null }, error: { name: "AuthApiError", status: 429, code: "over_request_rate_limit" } }],
    ["setProfile", offlineData],
    ["setProfile", { data: null, error: { code: "57014", message: "timeout" }, status: 500 }]]) {
    const app = boot();
    await app.A.ready;
    const changes = [];
    app.A.onChange((_, change) => changes.push(change));
    app[method](failure);
    app.emit("SIGNED_IN");
    await tick();
    assert.ok(app.A.getUser(), "a identidade permanece");
    assert.ok(app.A.getSession());
    assert.deepEqual(changes, []);
  }
});

test("recusa real do servidor continua encerrando a sessão", async () => {
  for (const [method, failure] of [
    ["setUser", { data: { user: null }, error: { name: "AuthApiError", status: 403, code: "session_not_found" } }],
    ["setProfile", { data: null, error: { code: "PGRST116", message: "0 rows" }, status: 406 }]]) {
    const app = boot();
    await app.A.ready;
    const changes = [];
    app.A.onChange((_, change) => changes.push(change));
    app[method](failure);
    app.emit("SIGNED_IN");
    await tick();
    assert.equal(app.A.getUser(), null);
    assert.equal(changes.at(-1).kind, "session-invalid");
    assert.equal(changes.at(-1).signedOutUserId, null, "o rascunho espera a mesma conta entrar de novo");
  }
});

test("falha de rede não mantém a identidade anterior quando a sessão é de outra conta", async () => {
  const app = boot();
  await app.A.ready;
  app.setUser(offlineAuth);
  app.emit("SIGNED_IN", { user: { id: "22222222-2222-2222-2222-222222222222" }, expires_at: Math.floor(Date.now() / 1000) + 3600 });
  await tick();
  assert.equal(app.A.getUser(), null);
});

test("token vencido após suspensão é renovado sem encerrar a sessão", async () => {
  const app = boot();
  app.expire();
  await app.A.ready;
  const changes = [];
  app.A.onChange((_, change) => changes.push(change));
  const before = app.reads();
  app.setSessionResult({ data: { session: null }, error: { name: "AuthRetryableFetchError", status: 0 } });
  assert.ok(app.A.getSession());
  assert.ok(app.A.getSession());
  assert.equal(app.reads(), before + 1, "consultas simultâneas compartilham a renovação");
  await tick();
  assert.ok(app.A.getSession(), "sem rede, a sessão aguarda nova tentativa");
  await tick();
  app.setSessionResult(null);
  app.renew();
  app.A.getSession();
  await tick();
  assert.ok(Date.parse(app.A.getSession().expiresAt) > Date.now());
  assert.ok(app.A.getUser());
  assert.deepEqual(changes, []);
});

test("token vencido sem sessão guardada encerra a interface", async () => {
  const app = boot();
  app.expire();
  await app.A.ready;
  app.setSessionResult({ data: { session: null }, error: null });
  app.A.getSession();
  await tick();
  assert.equal(app.A.getSession(), null);
  assert.equal(app.A.consumeSessionExpired(), true);
});

test("renovação recusada encerra a sessão sem apagar rascunhos; sair os apaga", async () => {
  for (const [expired, kind, owner] of [[true, "session-expired", null],
    [false, "signed-out", "11111111-1111-1111-1111-111111111111"]]) {
    const app = boot();
    if (expired) app.expire();
    await app.A.ready;
    const changes = [];
    app.A.onChange((_, change) => changes.push(change));
    app.emit("SIGNED_OUT");
    assert.equal(app.A.getUser(), null);
    assert.equal(changes.at(-1).kind, kind);
    assert.equal(changes.at(-1).signedOutUserId, owner);
  }
});

test("site aberto durante falha de rede recupera a sessão guardada", async () => {
  const app = boot(({ setUser }) => setUser(offlineAuth));
  await app.A.ready;
  assert.equal(app.A.getUser(), null);
  const changes = [];
  app.A.onChange((_, change) => changes.push(change));
  app.setUser({ data: { user: { id: "11111111-1111-1111-1111-111111111111", email: "tutor@example.test" } }, error: null });
  await new Promise((resolve) => setTimeout(resolve, 60));
  assert.ok(app.A.getUser());
  assert.equal(changes.at(-1).restored, true);
});

test("sair com o token já vencido também apaga os rascunhos", async () => {
  const app = boot();
  app.expire();
  await app.A.ready;
  const changes = [];
  app.A.onChange((_, change) => changes.push(change));
  await app.A.signOut();
  assert.equal(changes.at(-1).kind, "signed-out");
  assert.equal(changes.at(-1).signedOutUserId, "11111111-1111-1111-1111-111111111111");
});
