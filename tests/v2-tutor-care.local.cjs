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
const users = [];
let petId;
function checked(result,label) {
  if(result.error) throw new Error(label+": "+result.error.message);
  return result.data;
}
async function main() {
  const {createRemoteStore} = await import("../src/remote-store.js");
  async function account() {
    const email = "care-"+randomUUID()+"@example.test";
    const password = "Local-"+randomUUID()+"-Aa1!";
    const {user} = checked(await service.auth.admin.createUser({email,password,email_confirm:true}),"fixture account");
    users.push(user.id);
    const client = createClient(url,anon,opts);
    checked(await client.auth.signInWithPassword({email,password}),"sign in");
    return createRemoteStore(client);
  }
  try {
    const owner = await account();
    const other = await account();
    const pet = await owner.createPet({name:"Lua",species:"cat"});
    petId = pet.id;
    assert.equal(await owner.getPetCard(petId),null);
    const initial = await owner.savePetCard(petId,{birth_date:"2022-01-02",weight_kg:"6,25",vaccines:"Registro privado"});
    assert.equal(Number(initial.weight_kg),6.25);
    assert.equal(initial.vaccines,"Registro privado");
    await owner.savePetCard(petId,{weight_kg:"7",notes:"Atualizado"});
    const card = await owner.getPetCard(petId);
    assert.equal(Number(card.weight_kg),7);
    assert.equal(card.notes,"Atualizado");
    assert.equal(card.birth_date,null);
    assert.equal(await other.getPetCard(petId),null);
    await assert.rejects(other.savePetCard(petId,{notes:"Não autorizado"}),e=>["DENIED","NOT_FOUND"].includes(e.code));
    await assert.rejects(owner.savePetCard(petId,{weight_kg:"1000"}),{code:"VALIDATION"});
    await assert.rejects(owner.createCareEvent({pet_id:petId,title:"Consulta",category:"vet",date:"2026-02-30"}),{code:"VALIDATION"});
    const fields = {pet_id:petId,title:"Consulta veterinária",category:"vet",date:"2027-01-03",notes:"Levar carteira"};
    const event = await owner.createCareEvent(fields);
    assert.equal((await owner.listCareEvents(petId)).length,1);
    assert.equal((await other.listCareEvents()).length,0);
    await assert.rejects(other.createCareEvent(fields),{code:"DENIED"});
    await assert.rejects(other.setCareEventComplete(event.id,true),{code:"NOT_FOUND"});
    await assert.rejects(other.deleteCareEvent(event.id),{code:"NOT_FOUND"});
    assert.ok((await owner.setCareEventComplete(event.id,true)).completed_at);
    assert.equal((await owner.setCareEventComplete(event.id,false)).completed_at,null);
    assert.equal(await owner.deleteCareEvent(event.id),true);
    assert.equal((await owner.listCareEvents(petId)).length,0);
    assert.equal((await owner.getPetCard(petId)).notes,"Atualizado");
    console.log("PASS: real tutor repository, pet card create/update, decimal/date validation, agenda lifecycle and cross-account isolation.");
  } finally {
    if(petId) checked(await service.from("pets").delete().eq("id",petId),"cleanup pet");
    for(const id of users) checked(await service.auth.admin.deleteUser(id),"cleanup account");
  }
}
main().catch(e=>{console.error(e);process.exitCode=1;});
