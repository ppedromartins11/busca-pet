const assert = require("node:assert/strict");
const {randomUUID} = require("node:crypto");
const {createClient} = require("@supabase/supabase-js");
const url = process.env.SUPABASE_URL;
const anon = process.env.SUPABASE_ANON_KEY;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!/^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(url || "") || !anon || !serviceKey)
  throw new Error("Use somente URL e chaves do Supabase local.");
const opts = {auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}};
const service = createClient(url,serviceKey,opts);
const users = [], occurrences = [];
let petId;
function checked(result,label) {
  if(result.error) throw new Error(label+": "+result.error.message);
  return result.data;
}
async function main() {
  const {createRemoteStore} = await import("../src/remote-store.js");
  async function account() {
    const email = "favorite-"+randomUUID()+"@example.test";
    const password = "Local-"+randomUUID()+"-Aa1!";
    const {user} = checked(await service.auth.admin.createUser({email,password,email_confirm:true}),"fixture account");
    users.push(user.id);
    const client = createClient(url,anon,opts);
    checked(await client.auth.signInWithPassword({email,password}),"sign in");
    return {id:user.id,client,email,password,store:createRemoteStore(client)};
  }
  try {
    const owner = await account(), viewer = await account();
    petId = (await owner.store.createPet({name:"Lua",species:"cat"})).id;
    async function fixture(visibility) {
      const id = randomUUID();
      occurrences.push(id);
      checked(await service.from("occurrences").insert({id,pet_id:petId,reporter_id:owner.id,type:"lost",status:"active",visibility,city:"Campo Grande",region:"Centro",last_seen_at:new Date().toISOString(),description:"Ocorrência sintética para teste de favoritos."}),"fixture occurrence");
      return id;
    }
    const publicId = await fixture("public");
    const privateId = await fixture("private");
    assert.deepEqual(await viewer.store.listFavoriteIds(),[]);
    assert.equal(await viewer.store.setFavorite(publicId,true),true);
    assert.equal(await viewer.store.setFavorite(publicId,true),true);
    assert.deepEqual(await viewer.store.listFavoriteIds(),[publicId]);
    assert.deepEqual((await viewer.store.listFavorites()).map(row=>row.id),[publicId]);
    assert.deepEqual(await owner.store.listFavoriteIds(),[]);
    await assert.rejects(viewer.store.setFavorite(privateId,true),{code:"DENIED"});
    const forged=await viewer.client.from("favorites").insert({owner_id:owner.id,occurrence_id:publicId});
    assert.ok(forged.error,"forged owner must be rejected");
    const guest=createClient(url,anon,opts);
    const anonymous=await guest.from("favorites").select("occurrence_id");
    assert.ok(anonymous.error || anonymous.data.length===0);
    const secondDevice=createClient(url,anon,opts);
    checked(await secondDevice.auth.signInWithPassword({email:viewer.email,password:viewer.password}),"second device");
    const second=createRemoteStore(secondDevice);
    assert.deepEqual(await second.listFavoriteIds(),[publicId]);
    assert.equal(await second.setFavorite(publicId,false),false);
    assert.deepEqual(await viewer.store.listFavoriteIds(),[]);
    assert.equal(await viewer.store.setFavorite(publicId,true),true);
    checked(await service.from("occurrences").update({visibility:"private"}).eq("id",publicId),"hide fixture");
    assert.deepEqual(await viewer.store.listFavoriteIds(),[]);
    assert.deepEqual(await viewer.store.listFavorites(),[]);
    await assert.rejects(viewer.store.setFavorite(publicId,true),{code:"DENIED"});
    console.log("PASS: real favorites, idempotent save, second session persistence, owner isolation, anonymous denial and hidden occurrence protection.");
  } finally {
    for(const id of occurrences) checked(await service.from("occurrences").delete().eq("id",id),"cleanup occurrence");
    if(petId) checked(await service.from("pets").delete().eq("id",petId),"cleanup pet");
    for(const id of users) checked(await service.auth.admin.deleteUser(id),"cleanup account");
  }
}
main().catch(e=>{console.error(e);process.exitCode=1;});
