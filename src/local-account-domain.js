/* Regras puras de perfil, favoritos e remoção de contas locais.
 * Não acessa DOM, armazenamento ou serviços externos. */
(() => {
  "use strict";
  const avatarValid = value => typeof value === "string" && value.length <= 160000
    && /^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(value);
  function normalizeProfile(input, previous = {}) {
    const name = String(input.name ?? "").trim();
    const raw = String(input.phone ?? "").trim();
    let phone = raw.replace(/\D/g, "");
    if (phone.startsWith("55") && [12,13].includes(phone.length)) phone = phone.slice(2);
    if (name.length < 2 || name.length > 80) throw Error("Informe um nome de 2 a 80 caracteres.");
    if (raw && (!/^[\d\s()+-]+$/.test(raw) || !/^[1-9]\d{9,10}$/.test(phone))) throw Error("Informe um telefone com DDD válido ou deixe em branco.");
    const contactPreference = String(input.contactPreference ?? "none");
    if (!["none","email","whatsapp"].includes(contactPreference)) throw Error("Preferência de contato inválida.");
    if (contactPreference === "whatsapp" && !phone) throw Error("Informe um telefone para escolher WhatsApp.");
    const avatar = Object.hasOwn(input,"avatar") ? input.avatar : (previous.avatar || "");
    if (avatar !== "" && !avatarValid(avatar)) throw Error("Foto de perfil inválida ou muito grande.");
    return {name,phone,contactPreference,avatar};
  }
  function favoriteIds(data,id) {
    const publicIds=new Set(data.occurrences.filter(row=>row.visibility==="public").map(row=>row.id));
    return [...new Set(data.favorites.filter(row=>row.owner_id===id && publicIds.has(row.occurrence_id)).map(row=>row.occurrence_id))];
  }
  function setFavorite(data,id,occurrenceId,saved) {
    if (typeof saved!=="boolean") throw Error("Ação inválida.");
    if (saved && !data.occurrences.some(row=>row.id===occurrenceId && row.visibility==="public")) throw Error("Alerta público não encontrado.");
    data.favorites=data.favorites.filter(row=>!(row.owner_id===id && row.occurrence_id===occurrenceId));
    if (saved) data.favorites.push({owner_id:id,occurrence_id:occurrenceId});
    return saved;
  }
  function removeAccount(data,id) {
    const ids=(rows,predicate)=>new Set(rows.filter(predicate).map(row=>row.id));
    const pets=ids(data.pets,r=>r.owner_id===id);
    const occurrences=ids(data.occurrences,r=>r.owner_id===id);
    const sightings=ids(data.sightings,r=>r.reporter_id===id || occurrences.has(r.occurrence_id));
    const reports=ids(data.reports,r=>r.reporter_id===id || occurrences.has(r.occurrence_id));
    const businesses=ids(data.businesses,r=>r.owner_id===id);
    const removedPhotos=[...data.petPhotos.filter(r=>pets.has(r.pet_id)||r.uploaded_by===id),
      ...data.occurrencePhotos.filter(r=>occurrences.has(r.occurrence_id)||r.uploaded_by===id)];
    data.accounts=data.accounts.filter(r=>r.id!==id);
    data.personalProfiles=data.personalProfiles.filter(r=>r.owner_id!==id);
    data.pets=data.pets.filter(r=>!pets.has(r.id));
    data.occurrences=data.occurrences.filter(r=>!occurrences.has(r.id));
    data.occurrences.forEach(r=>{if(pets.has(r.pet_id))r.pet_id=null;});
    data.sightings=data.sightings.filter(r=>!sightings.has(r.id));
    data.reports=data.reports.filter(r=>!reports.has(r.id));
    data.businesses=data.businesses.filter(r=>!businesses.has(r.id));
    data.petPhotos=data.petPhotos.filter(r=>!pets.has(r.pet_id)&&r.uploaded_by!==id);
    data.occurrencePhotos=data.occurrencePhotos.filter(r=>!occurrences.has(r.occurrence_id)&&r.uploaded_by!==id);
    data.occurrencePoints=data.occurrencePoints.filter(r=>!occurrences.has(r.occurrence_id));
    data.sightingPoints=data.sightingPoints.filter(r=>!sightings.has(r.sighting_id));
    data.petCards=data.petCards.filter(r=>r.owner_id!==id&&!pets.has(r.pet_id));
    data.careEvents=data.careEvents.filter(r=>r.owner_id!==id&&!pets.has(r.pet_id));
    data.favorites=data.favorites.filter(r=>r.owner_id!==id&&!occurrences.has(r.occurrence_id));
    const removed=new Set([id,...pets,...occurrences,...sightings,...reports,...businesses]);
    data.adminHistory=data.adminHistory.filter(r=>!removed.has(r.target_id));
    const retained=new Set([...data.petPhotos,...data.occurrencePhotos].map(r=>r.storage_path));
    return [...new Set(removedPhotos.map(r=>r.storage_path).filter(p=>typeof p==="string"&&p.startsWith("local/")&&!retained.has(p)))];
  }
  window.BPAccountDomain=Object.freeze({normalizeProfile,avatarValid,favoriteIds,setFavorite,removeAccount});
})();
