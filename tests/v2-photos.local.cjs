/* Fotos compartilhadas e contato consentido: duas identidades reais contra Auth, Data API e Storage locais. */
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
const pixel = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jP1sAAAAASUVORK5CYII=", "base64");
const png = () => new File([pixel, randomUUID()], "foto.png", { type: "image/png" });
const users = [];
function ok(result, label) {
  if (result.error) throw new Error(`${label}: ${result.error.message}`);
  return result.data;
}

(async () => {
  const { createRemoteStore } = await import("../src/remote-store.js");
  async function account() {
    const email = `photos-${randomUUID()}@example.test`, password = `Local-${randomUUID()}-Aa1!`;
    const { user } = ok(await service.auth.admin.createUser({ email, password, email_confirm: true }), "conta");
    users.push(user.id);
    const client = createClient(url, anonKey, options);
    ok(await client.auth.signInWithPassword({ email, password }), "login");
    return { id: user.id, client, store: createRemoteStore(client) };
  }
  const alert = (petId, contact = {}) => ({
    type: "lost", pet_id: petId, city: "Campo Grande", region: "Centro", last_seen_at: new Date().toISOString(),
    description: "Alerta sintético para validar fotos compartilhadas.", ...contact,
  });
  const objects = async (id) => ok(await service.storage.from("pet-media").list(id, { limit: 100 }), "objetos").length;
  try {
    const owner = await account(), stranger = await account();
    const guest = createRemoteStore(createClient(url, anonKey, options));
    const pet = await owner.store.createPet({ name: "Lua", species: "cat" });
    await owner.store.uploadPetPhoto(pet.id, png());
    const cover = await owner.store.uploadPetPhoto(pet.id, png());
    await owner.store.setPetCover(cover.id);

    const first = await owner.store.createOccurrence(alert(pet.id));
    assert.equal((await owner.store.reusePetPhotosForOccurrence(pet.id, first.id)).length, 2);
    assert.equal((await owner.store.listPhotos(first.id))[0].storage_path, cover.storage_path, "a capa do animal é a capa do alerta");
    assert.deepEqual(await owner.store.reusePetPhotosForOccurrence(pet.id, first.id), [], "repetir não duplica vínculos");

    await owner.store.setOccurrenceStatus(first.id, "reunited");
    const second = await owner.store.createOccurrence(alert(pet.id));
    assert.equal((await owner.store.reusePetPhotosForOccurrence(pet.id, second.id)).length, 2, "uma nova busca reutiliza as mesmas fotos");
    assert.equal(await objects(owner.id), 2, "reutilizar não copia arquivos");
    assert.equal((await guest.downloadPhoto(cover.storage_path)).size, cover.byte_size);

    // Referência compartilhada: ocultar um alerta não derruba o outro; ocultar ambos retira o acesso público.
    const hide = (id) => service.from("occurrences").update({ visibility: "under_review" }).eq("id", id);
    ok(await hide(first.id), "ocultar primeiro");
    await guest.downloadPhoto(cover.storage_path);
    ok(await hide(second.id), "ocultar segundo");
    await assert.rejects(guest.downloadPhoto(cover.storage_path));
    await assert.rejects(stranger.store.downloadPhoto(cover.storage_path));
    ok(await service.from("occurrences").update({ visibility: "public" }).eq("id", second.id), "restaurar segundo");

    // Outra conta não anexa, não troca nem desvincula foto alheia.
    const foreign = await stranger.client.from("occurrence_photos").insert({
      occurrence_id: second.id, uploaded_by: stranger.id, storage_path: cover.storage_path,
      mime_type: cover.mime_type, byte_size: cover.byte_size,
    });
    assert.equal(foreign.error?.code, "42501");
    await assert.rejects(stranger.store.replaceOccurrencePhoto(second.id, png()), { code: "DENIED" });
    const coverLink = (await owner.store.listPhotos(second.id))[0];
    await assert.rejects(stranger.store.deletePhoto(coverLink.id));

    // Troca da foto principal: preserva as demais e o arquivo ainda usado por outros registros.
    const kept = (await owner.store.listPhotos(second.id))[1].storage_path;
    await owner.store.replaceOccurrencePhoto(second.id, png());
    const replaced = await owner.store.listPhotos(second.id);
    assert.equal(replaced.length, 2);
    assert.notEqual(replaced[0].storage_path, cover.storage_path);
    assert.equal(replaced[0].is_cover, true);
    assert.equal(replaced[1].storage_path, kept);
    assert.equal((await guest.listPublicCoverPhotos([second.id]))[0].storage_path, replaced[0].storage_path, "o feed mostra a nova capa");
    await owner.store.downloadPhoto(cover.storage_path);

    // Limite: completa até cinco e recusa a sexta antes de enviar o arquivo.
    await owner.store.uploadOccurrencePhoto(second.id, png());
    await owner.store.uploadOccurrencePhoto(second.id, png());
    assert.equal((await owner.store.reusePetPhotosForOccurrence(pet.id, second.id)).length, 1, "preenche somente as vagas restantes");
    const before = await objects(owner.id);
    await assert.rejects(owner.store.uploadOccurrencePhoto(second.id, png()), { code: "VALIDATION" });
    assert.equal(await objects(owner.id), before, "foto recusada não deixa arquivo órfão");
    for (let i = 0; i < 3; i += 1) await owner.store.uploadPetPhoto(pet.id, png());
    const petObjects = await objects(owner.id);
    await assert.rejects(owner.store.uploadPetPhoto(pet.id, png()), { code: "VALIDATION" });
    assert.equal(await objects(owner.id), petObjects);

    // Excluir o animal remove só os vínculos privados; o alerta e seus arquivos permanecem.
    await owner.store.deletePet(pet.id);
    assert.equal((await owner.store.listPhotos(second.id)).length, 5);
    await guest.downloadPhoto(replaced[0].storage_path);

    // Contato consentido: disponibilidade sem expor o número, edição e revogação pelo responsável.
    assert.equal(await stranger.store.hasOccurrenceContact(second.id), false);
    await assert.rejects(stranger.store.setOccurrenceContact(second.id, "5567999990000", true), { code: "DENIED" });
    await owner.store.setOccurrenceContact(second.id, "5567999990000", true);
    assert.equal(await stranger.store.hasOccurrenceContact(second.id), true);
    assert.equal(await stranger.store.getOccurrenceContact(second.id), "5567999990000");
    await assert.rejects(guest.hasOccurrenceContact(second.id), { code: "AUTH_REQUIRED" });
    await owner.store.setOccurrenceContact(second.id, null, false);
    assert.equal(await stranger.store.hasOccurrenceContact(second.id), false);
    assert.equal(await stranger.store.getOccurrenceContact(second.id), null);

    const found = await owner.store.createOccurrence({ ...alert(null), type: "found", pet_id: null, contact_enabled: true, contact_whatsapp: "5567988880000" });
    await assert.rejects(owner.store.setOccurrenceContact(found.id, null, false), { code: "VALIDATION" }, "encontrado ativo mantém contato");
    await owner.store.setOccurrenceStatus(found.id, "closed");
    assert.equal(await stranger.store.hasOccurrenceContact(found.id), false, "encerrar bloqueia o contato");
    await owner.store.setOccurrenceContact(found.id, null, false);
    console.log("PASS: reutilização, capa, substituição, limite, referências compartilhadas, isolamento e consentimento de contato.");
  } finally {
    for (const id of users) {
      const files = (await service.storage.from("pet-media").list(id, { limit: 100 })).data || [];
      if (files.length) await service.storage.from("pet-media").remove(files.map((file) => `${id}/${file.name}`));
      await service.auth.admin.deleteUser(id);
    }
  }
})().catch((error) => { console.error(error); process.exitCode = 1; });
