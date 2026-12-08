const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { createClient } = require("@supabase/supabase-js");
const url = process.env.SUPABASE_URL;
const anon = process.env.SUPABASE_ANON_KEY;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!/^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(url || "") || !anon || !serviceKey)
  throw new Error("Use somente URL e chaves do Supabase local.");
const opts = { auth: { persistSession:false, autoRefreshToken:false, detectSessionInUrl:false } };
const service = createClient(url,serviceKey,opts);
const client = createClient(url,anon,opts);
const guest = createClient(url,anon,opts);
const email = "v2-auth-" + randomUUID() + "@example.test";
const password = "Local-" + randomUUID() + "-Aa1!";
let id;
function success(result,label) {
  if (result.error) throw new Error(label + ": " + result.error.message);
  return result.data;
}
async function main() {
  try {
    const weak = await client.auth.signUp({email,password:"Ab1!xyz"});
    assert.ok(weak.error,"server must reject a seven-character password");
    const signup = success(await client.auth.signUp({email,password,options:{data:{full_name:"Pessoa Teste",role:"administrador",active_role:"administrador"}}}),"signup");
    id = signup.user.id;
    // This disposable local configuration intentionally disables email
    // confirmation. The actual confirmation/recovery flow is a separate gate.
    assert.ok(signup.session,"local signup should establish session");
    const profile = success(await client.from("profiles").select("id,full_name,active_role").eq("id",id).single(),"own profile");
    assert.equal(profile.full_name,"Pessoa Teste");
    assert.equal(profile.active_role,"tutor");
    const roles = success(await client.from("user_roles").select("role").eq("user_id",id),"own roles");
    assert.deepEqual(roles.map(r=>r.role),["tutor"],"signup metadata cannot grant administrator");
    const denied = await client.rpc("switch_active_role",{p_role:"administrador"});
    assert.ok(denied.error,"ungranted role must be refused");
    success(await client.auth.signOut(),"sign out");
    const wrong = await client.auth.signInWithPassword({email,password:"Wrong-"+randomUUID()});
    assert.ok(wrong.error,"invalid credentials must fail");
    const login = success(await client.auth.signInWithPassword({email,password}),"sign in");
    assert.equal(login.user.id,id);
    const identity = success(await client.auth.getUser(),"verified identity");
    assert.equal(identity.user.id,id);
    const anonymous = await guest.from("profiles").select("id").eq("id",id);
    assert.ok(anonymous.error || anonymous.data.length===0,"anonymous must not read private profile");
    success(await client.auth.signOut(),"final sign out");
    assert.equal(success(await client.auth.getSession(),"session after sign out").session,null);
    console.log("PASS: server password minimum, signup, role isolation, invalid/valid login, verified identity, anonymous isolation and logout.");
  } finally {
    if(id) success(await service.auth.admin.deleteUser(id),"cleanup account");
  }
}
main().catch(error=>{console.error(error);process.exitCode=1;});
