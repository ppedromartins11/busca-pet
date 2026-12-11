const assert = require("node:assert/strict");
const {randomUUID} = require("node:crypto");
const {createClient} = require("@supabase/supabase-js");
const url = process.env.SUPABASE_URL, anon = process.env.SUPABASE_ANON_KEY, serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!/^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(url || "") || !anon || !serviceKey) throw Error("Use somente Supabase local.");
const opts = {auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}};
const service = createClient(url,serviceKey,opts), guest = createClient(url,anon,opts);
const users=[], pets=[], occurrences=[], objects=[];
function checked(r) {if(r.error) throw Error(r.error.message);return r.data;}
async function main(){
  const {createRemoteStore}=await import("../src/remote-store.js");
  async function account(){
    const email="occurrence-"+randomUUID()+"@example.test", password="Local-"+randomUUID()+"-Aa1!";
    const {user}=checked(await service.auth.admin.createUser({email,password,email_confirm:true}));
    users.push(user.id);
    const client=createClient(url,anon,opts);
    checked(await client.auth.signInWithPassword({email,password}));
    return {client,store:createRemoteStore(client)};
  }
  try {
    const owner=await account(), viewer=await account();
    const pet=await owner.store.createPet({name:"Lua",species:"cat",size:"small",distinctive_features:"private-marker"});
    pets.push(pet.id);
    const base={city:"Campo Grande",region:"Centro",last_seen_at:new Date(Date.now()-60000).toISOString(),description:"Animal visto perto da praça."};
    const lost=await owner.store.createOccurrence({...base,type:"lost",pet_id:pet.id});
    occurrences.push(lost.id);
    assert.equal(lost.is_owner,true);
    const details=await createRemoteStore(guest).getOccurrenceAnimalDetails(lost.id);
    assert.equal(details.pet_name,"Lua");
    assert.equal(details.species,"cat");
    assert.equal("distinctive_features" in details,false);
    const publicRow=await viewer.store.getOccurrence(lost.id);
    assert.equal("pet_id" in publicRow,false);
    assert.equal("reporter_id" in publicRow,false);
    await assert.rejects(viewer.store.createOccurrence({...base,type:"lost",pet_id:pet.id}),{code:"DENIED"});
    await assert.rejects(owner.store.createOccurrence({...base,type:"found"}),{code:"VALIDATION"});
    const found=await owner.store.createOccurrence({...base,type:"found",contact_enabled:true,contact_whatsapp:"5567999990000",found_traits:{species:"dog",coat_description:"Marrom"}});
    occurrences.push(found.id);
    assert.equal((await viewer.store.getOccurrenceAnimalDetails(found.id)).species,"dog");
    assert.equal(await viewer.store.getOccurrenceContact(found.id),"5567999990000");
    assert.equal(await viewer.store.getOccurrenceContact(lost.id),null);
    assert.ok((await guest.rpc("get_occurrence_contact_v2",{p_occurrence:found.id})).error);
    assert.equal("contact_whatsapp" in await viewer.store.getOccurrence(found.id),false);
    assert.equal((await owner.store.updateOccurrence(lost.id,{description:"Descrição atualizada do animal."})).description,"Descrição atualizada do animal.");
    await assert.rejects(owner.store.updateOccurrence(lost.id,{pet_id:null}),{code:"VALIDATION"});
    await assert.rejects(viewer.store.updateOccurrence(lost.id,{description:"Tentativa de alterar o alerta."}));
    // Complete journey through the same adapter used by the connected UI.
    const image=Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jP1sAAAAASUVORK5CYII=","base64");
    const photo=await owner.store.uploadPetPhoto(pet.id,new Blob([image],{type:"image/png"}));
    objects.push(photo.storage_path);
    await owner.store.reusePetPhotosForOccurrence(pet.id,lost.id);
    assert.equal((await viewer.store.listPhotos(lost.id))[0].storage_path,photo.storage_path);
    await owner.store.deletePetPhoto(photo.id);
    assert.equal((await viewer.store.listPhotos(lost.id)).length,1);
    const downloaded=checked(await viewer.client.storage.from("pet-media").download(photo.storage_path));
    assert.deepEqual(Buffer.from(await downloaded.arrayBuffer()),image);
    await viewer.store.setFavorite(lost.id,true);
    assert.ok((await viewer.store.listFavoriteIds()).includes(lost.id));
    const input={occurrence_id:lost.id,observed_at:base.last_seen_at,area_description:"Centro",description:"Vi um animal perto da praça."};
    const region={latitude:-20.4612,longitude:-54.6123,description:"Praça central",consent:true};
    await owner.store.saveOccurrencePublicLocation(lost.id,region);
    await assert.rejects(viewer.store.saveOccurrencePublicLocation(lost.id,region));
    await assert.rejects(viewer.store.createSighting(input,{...region,consent:false}));
    await assert.rejects(viewer.store.createSighting({...input,occurrence_id:found.id},region));
    assert.equal((await owner.store.listSightings(lost.id)).length,0);
    const sighting=await viewer.store.createSighting(input,region);
    assert.equal((await owner.store.listSightingPublicLocations([sighting.id]))[0].approved_by_tutor,false);
    await assert.rejects(viewer.store.approveSightingRegion(sighting.id));
    await owner.store.approveSightingRegion(sighting.id);
    assert.equal((await owner.store.listSightingPublicLocations([sighting.id]))[0].approved_by_tutor,true);
    await owner.store.setSightingPublication(sighting.id,false);
    assert.equal((await owner.store.listSightingPublicLocations([sighting.id]))[0].approved_by_tutor,false);
    const withoutRegion=await viewer.store.createSighting(input);
    await assert.rejects(owner.store.approveSightingRegion(withoutRegion.id));
    assert.equal((await owner.store.listSightings(lost.id)).find(row=>row.id===withoutRegion.id).status,"pending");
    await owner.store.reviewSighting(withoutRegion.id,"rejected");
    await viewer.store.setFavorite(lost.id,false);
    assert.ok(!(await viewer.store.listFavoriteIds()).includes(lost.id));
    await owner.store.setOccurrenceStatus(lost.id,"closed");
    await assert.rejects(viewer.store.createSighting(input,region));
    await owner.store.setOccurrenceStatus(found.id,"closed");
    assert.equal(await viewer.store.getOccurrenceContact(found.id),null);
    console.log("PASS: V2 integrated journey: pet, alert, shared photo, favorites, sightings, consent, ownership and closure.");
  } finally {
    for(const id of occurrences) checked(await service.from("occurrences").delete().eq("id",id));
    for(const id of pets) checked(await service.from("pets").delete().eq("id",id));
    for(const path of objects) checked(await service.storage.from("pet-media").remove([path]));
    for(const id of users) checked(await service.auth.admin.deleteUser(id));
  }
}
main().catch(e=>{console.error(e);process.exitCode=1;});
