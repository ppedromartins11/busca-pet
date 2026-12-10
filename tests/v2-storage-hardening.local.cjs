const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { createClient } = require("@supabase/supabase-js");

const url = process.env.SUPABASE_URL;
const anonKey = process.env.SUPABASE_ANON_KEY;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!/^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(url || "") || !anonKey || !serviceKey)
  throw new Error("Use somente URL e chaves do Supabase local.");

const options = { auth: { persistSession: false, autoRefreshToken: false } };
const service = createClient(url, serviceKey, options);
const anonymous = createClient(url, anonKey, options);
const bucket = "pet-media";
const image = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jP1sAAAAASUVORK5CYII=", "base64");
const accounts = [];
let objectPath, petId, occurrenceId;
function success(result, label) {
  if (result.error) throw new Error(label + ": " + result.error.message);
  return result.data;
}
async function account() {
  const email = "storage-test-" + randomUUID() + "@example.test";
  const password = "Local-" + randomUUID() + "-Aa1!";
  const { user } = success(await service.auth.admin.createUser({email, password, email_confirm:true}), "create local account");
  accounts.push(user.id);
  const client = createClient(url, anonKey, options);
  success(await client.auth.signInWithPassword({email,password}), "sign in");
  return {id:user.id, client};
}
async function intact(client, label) {
  const file = success(await client.storage.from(bucket).download(objectPath), label);
  assert.deepEqual(Buffer.from(await file.arrayBuffer()), image, label);
}
async function denied(client, label) {
  const result = await client.storage.from(bucket).remove([objectPath]);
  if (!result.error) assert.equal(result.data.length, 0, label);
  await intact(service, label + " must preserve bytes");
}
async function main() {
  try {
    const owner = await account();
    const stranger = await account();
    petId = randomUUID();
    occurrenceId = randomUUID();
    success(await service.from("pets").insert({id:petId,owner_id:owner.id,name:"Lua",species:"cat"}), "pet fixture");
    success(await service.from("occurrences").insert({id:occurrenceId,pet_id:petId,reporter_id:owner.id,type:"lost",status:"active",visibility:"public",city:"Campo Grande",region:"Centro",last_seen_at:new Date().toISOString(),description:"Ocorrência sintética de teste do Storage."}), "occurrence fixture");
    objectPath = owner.id + "/" + randomUUID() + ".png";
    success(await owner.client.storage.from(bucket).upload(objectPath,image,{contentType:"image/png",upsert:false}), "owner upload");
    const metadata = {uploaded_by:owner.id,storage_path:objectPath,mime_type:"image/png",byte_size:image.length};
    success(await owner.client.from("pet_photos").insert({pet_id:petId,...metadata}), "attach to pet");
    success(await owner.client.from("occurrence_photos").insert({occurrence_id:occurrenceId,...metadata}), "attach to occurrence");
    await intact(owner.client,"owner download");
    await intact(service,"server download");
    await denied(owner.client,"owner cannot physically delete shared file");
    await denied(stranger.client,"other account cannot delete shared file");
    await denied(anonymous,"anonymous cannot delete shared file");
    const {createRemoteStore}=await import("../src/remote-store.js");
    const store=createRemoteStore(owner.client);
    const petPhoto=success(await owner.client.from("pet_photos").select("id").eq("pet_id",petId).single(),"pet photo id");
    const [detached] = await Promise.all([
      store.deletePetPhoto(petPhoto.id),
      denied(owner.client,"concurrent physical deletion denied"),
    ]);
    assert.equal(detached,true);
    const refs = success(await service.from("occurrence_photos").select("id").eq("occurrence_id",occurrenceId).eq("storage_path",objectPath),"remaining shared reference");
    assert.equal(refs.length,1);
    await intact(owner.client,"file survives detach");
    // Positive control: after both references are removed, the local test
    // service can remove its own fixture through Storage, not SQL.
    const removed = await store.deletePhoto(refs[0].id);
    assert.equal(removed,true);
    await denied(owner.client,"owner cannot delete unreferenced file");
    const deleted = success(await service.storage.from(bucket).remove([objectPath]),"service cleanup");
    assert.equal(deleted.length,1);
    const missing = await service.storage.from(bucket).download(objectPath);
    assert.ok(missing.error,"positive control: object must no longer exist");
    objectPath = undefined;
    console.log("PASS: Storage HTTP, owner/stranger/anonymous denial, concurrent detach, shared bytes and service cleanup.");
  } finally {
    // The workflow uses an isolated disposable local stack.
    if (occurrenceId) success(await service.from("occurrences").delete().eq("id",occurrenceId),"cleanup occurrence");
    if (petId) success(await service.from("pets").delete().eq("id",petId),"cleanup pet");
    if (objectPath) success(await service.storage.from(bucket).remove([objectPath]),"cleanup object");
    for (const id of accounts) success(await service.auth.admin.deleteUser(id),"cleanup test account");
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
