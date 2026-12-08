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
const mailpit = "http://127.0.0.1:54324";
const redirectBase = "http://127.0.0.1:3000/";
const seen = new Set();
async function followEmail(type, client, expectedRedirect) {
  // Read only the local test mailbox, never emit token URLs or credentials.
  let href;
  for (let attempt=0;attempt<30 && !href;attempt++) {
    const response = await fetch(mailpit+"/api/v1/messages");
    assert.ok(response.ok,"Mailpit list endpoint");
    const {messages} = await response.json();
    for (const summary of messages || []) {
      if (seen.has(summary.ID) || !summary.To?.some(to=>to.Address===email)) continue;
      const detail = await fetch(mailpit+"/api/v1/message/"+encodeURIComponent(summary.ID));
      assert.ok(detail.ok,"Mailpit message endpoint");
      const message = await detail.json();
      const links = [...(message.HTML || "").matchAll(/href=["']([^"']+)["']/gi)].map(m=>m[1].replace(/&amp;/g,"&"));
      for (const link of links) {
        let candidate;
        try { candidate = new URL(link); } catch { continue; }
        if (!["localhost","127.0.0.1"].includes(candidate.hostname) || candidate.port!==new URL(url).port || candidate.pathname!=="/auth/v1/verify" || candidate.searchParams.get("type")!==type) continue;
        href = candidate; seen.add(summary.ID); break;
      }
      if (href) break;
    }
    if (!href) await new Promise(resolve=>setTimeout(resolve,500));
  }
  assert.ok(href,"expected local "+type+" email");
  const verified = await fetch(href,{redirect:"manual"});
  assert.ok([302,303,307].includes(verified.status),"verification must redirect");
  const callback = new URL(verified.headers.get("location"));
  assert.equal(callback.origin,new URL(expectedRedirect).origin,"callback origin");
  assert.equal(callback.pathname,new URL(expectedRedirect).pathname,"callback path");
  assert.equal(callback.search,new URL(expectedRedirect).search,"callback query");
  const tokens = new URLSearchParams(callback.hash.slice(1));
  const callbackError = tokens.get("error_code") || callback.searchParams.get("error_code") || tokens.get("error") || callback.searchParams.get("error");
  // Never print the callback URL, token values, or error descriptions.
  const safeCode = /^[a-zA-Z0-9_-]{1,80}$/.test(callbackError || "") ? callbackError : "none";
  assert.ok(!callbackError, "verification returned Auth error: " + safeCode);
  assert.ok(tokens.get("access_token") && tokens.get("refresh_token"),
    "verification must issue a session (" + type + "; access token present=" + Boolean(tokens.get("access_token")) +
    "; refresh token present=" + Boolean(tokens.get("refresh_token")) + "; authorization code present=" +
    Boolean(callback.searchParams.get("code")) + ")");
  const session = success(await client.auth.setSession({access_token:tokens.get("access_token"),refresh_token:tokens.get("refresh_token")}),"accept verified session");
  assert.equal(session.user.id,id,"verified identity");
}
async function main() {
  try {
    const weak = await client.auth.signUp({email,password:"Ab1!xyz"});
    assert.ok(weak.error,"server must reject a seven-character password");
    const signup = success(await client.auth.signUp({email,password,options:{emailRedirectTo:redirectBase+"?auth=confirm",data:{full_name:"Pessoa Teste",role:"administrador",active_role:"administrador"}}}),"signup");
    id = signup.user.id;
    assert.equal(signup.session,null,"unconfirmed signup must not establish a session");
    const unconfirmed = await client.auth.signInWithPassword({email,password});
    assert.equal(unconfirmed.error?.code,"email_not_confirmed","unconfirmed login denied");
    await followEmail("signup",client,redirectBase+"?auth=confirm");
    const verifiedUser = success(await client.auth.getUser(),"confirmed identity");
    assert.ok(verifiedUser.user.email_confirmed_at,"email must be confirmed");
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
    // Recovery uses a different link and password, then proves old access fails.
    await new Promise(resolve=>setTimeout(resolve,1200));
    const resetUrl = redirectBase+"?auth=reset";
    success(await guest.auth.resetPasswordForEmail(email,{redirectTo:resetUrl}),"request password reset");
    await followEmail("recovery",guest,resetUrl);
    const newPassword = "New-"+randomUUID()+"-Aa1!";
    success(await guest.auth.updateUser({password:newPassword}),"reset password");
    success(await guest.auth.signOut(),"logout recovery session");
    const obsolete = await client.auth.signInWithPassword({email,password});
    assert.ok(obsolete.error,"old password must fail");
    const renewed = success(await client.auth.signInWithPassword({email,password:newPassword}),"new password login");
    assert.equal(renewed.user.id,id);
    const refreshed = success(await client.auth.refreshSession(),"refresh session");
    assert.equal(refreshed.user.id,id);
    success(await client.auth.signOut(),"logout renewed session");
    console.log("PASS: signup confirmation email, unverified denial, role isolation, login, recovery email, password change, refresh and logout.");
  } finally {
    if(id) success(await service.auth.admin.deleteUser(id),"cleanup account");
  }
}
main().catch(error=>{console.error(error);process.exitCode=1;});
