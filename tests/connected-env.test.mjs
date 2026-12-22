import test from "node:test";
import assert from "node:assert/strict";
import { validateConnectedEnv } from "../scripts/check-connected-env.mjs";

const valid = {
  VITE_SUPABASE_URL: "https://example.supabase.co",
  VITE_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_example_test_only_1234",
};
const token = role => "e30." + Buffer.from(JSON.stringify({role})).toString("base64url") + ".test";
test("connected accepts a structural public configuration", () => {
  assert.deepEqual(validateConnectedEnv(valid), []);
});
test("connected requires both credentials and rejects placeholders", () => {
  assert.equal(validateConnectedEnv({}).length, 2);
  assert.equal(validateConnectedEnv({...valid,VITE_SUPABASE_PUBLISHABLE_KEY:""}).length, 1);
  assert.equal(validateConnectedEnv({VITE_SUPABASE_URL:"https://SEU-PROJETO-ISOLADO.supabase.co",VITE_SUPABASE_PUBLISHABLE_KEY:"sb_publishable_SUBSTITUA_PELA_CHAVE_DO_PROJETO_ISOLADO"}).length,2);
});
test("connected only accepts HTTP on loopback and disallows URL credentials", () => {
  assert.deepEqual(validateConnectedEnv({...valid,VITE_SUPABASE_URL:"http://127.0.0.1:54321"}), []);
  for (const url of ["http://example.com","https://user:pass@example.com","https://example.com/path","https://example.com/?secret=x"])
    assert.ok(validateConnectedEnv({...valid,VITE_SUPABASE_URL:url}).length);
});
test("connected accepts legacy anon structurally but rejects service_role", () => {
  assert.deepEqual(validateConnectedEnv({...valid,VITE_SUPABASE_PUBLISHABLE_KEY:token("anon")}), []);
  assert.ok(validateConnectedEnv({...valid,VITE_SUPABASE_PUBLISHABLE_KEY:token("service_role")}).length);
});
test("connected rejects exposed secrets and local fallback without echoing values", () => {
  const secret = "sb_secret_example_not_real";
  const errors = validateConnectedEnv({...valid,VITE_SOMETHING:secret,VITE_SUPABASE_SERVICE_ROLE_KEY:"example",VITE_BUSCAPET_LOCAL_PREVIEW:"true"});
  assert.equal(errors.length,3);
  assert.ok(errors.every(error => !error.includes(secret)));
});
