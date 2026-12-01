const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { webcrypto } = require("node:crypto");
const read = name => fs.readFileSync(path.join(__dirname,"..","src",name),"utf8");
const source=read("local-preview.js").replaceAll("import.meta.env.MODE",'"presentation"')
  .replaceAll("import.meta.env.VITE_BUSCAPET_LOCAL_PREVIEW",'"true"')
  .replaceAll("import.meta.url",'"https://buscapet.test/src/local-preview.js"');
function storage(){const m=new Map();return {getItem:k=>m.get(k)??null,setItem:(k,v)=>m.set(k,String(v)),removeItem:k=>m.delete(k)};}
async function boot(localStorage=storage(),assessment=false){
  const {possibleMatches}=await import("../src/pet-matching.js");
  const window={BPSupabase:{configured:false},BPMatch:{possibleMatches},location:{href:"https://buscapet.test/"+(assessment?"?avaliacao=1":"")}};
  const context=vm.createContext({window,localStorage,sessionStorage:storage(),crypto:webcrypto,TextEncoder,URL,Blob,structuredClone});
  vm.runInContext(read("local-account-domain.js"),context);
  vm.runInContext(source,context);
  return {A:window.BPAuth,D:window.BPRemoteStore,domain:window.BPAccountDomain,localStorage,read:()=>JSON.parse(localStorage.getItem(assessment?"bp.modern-preview.evaluation.v1":"bp.modern-preview.v1"))};
}
const password="ContaLocalQA123";
const signup=async(A,email,name="Pessoa Teste")=>A.signUp({name,email,password,passwordConfirmation:password,acceptTerms:true,acceptPrivacy:true});
const login=(A,email)=>A.signIn(email,password);
const seed="20000000-0000-4000-8000-000000000001";

test("favoritos isolados por conta, idempotentes e filtrados por visibilidade",async()=>{
  const {A,D,localStorage}=await boot();
  await assert.rejects(D.listFavorites(),/Entre/);
  await A.signIn("tutor@buscapet.test","BuscaPet@2026");
  await D.setFavorite(seed,true); await D.setFavorite(seed,true);
  assert.deepEqual(Array.from(await D.listFavoriteIds()),[seed]);
  assert.equal((await D.listFavorites()).length,1);
  await assert.rejects(D.setFavorite("inexistente",true),/Alerta público/);
  await A.signOut();await A.signIn("admin@buscapet.test","BuscaPet@2026");
  assert.equal((await D.listFavoriteIds()).length,0);
  await D.localAdminAction("occurrence",seed,"hide","Revisão de teste da publicação.");
  await A.signOut();await A.signIn("tutor@buscapet.test","BuscaPet@2026");
  assert.equal((await D.listFavorites()).length,0);
  await D.setFavorite(seed,false);
  const next=await boot(localStorage);await next.A.signIn("tutor@buscapet.test","BuscaPet@2026");
  assert.equal((await next.D.listFavoriteIds()).length,0);
});
test("perfil privado, validação, foto e migração de dados existentes",async()=>{
  const {A,D,localStorage}=await boot();
  await A.signIn("tutor@buscapet.test","BuscaPet@2026");
  assert.equal((await D.listOwnPets()).length,3);
  const avatar="data:image/jpeg;base64,AAAA";
  await D.saveOwnPersonalProfile({name:"Tutor Atualizado",phone:"(67) 99999-1234",contactPreference:"whatsapp",avatar});
  assert.equal(A.getCurrentUser().name,"Tutor Atualizado");
  assert.equal((await D.getOwnPersonalProfile()).phone,"67999991234");
  await assert.rejects(D.saveOwnPersonalProfile({name:"Teste",phone:"123",contactPreference:"whatsapp"}),/telefone/);
  await assert.rejects(D.saveOwnPersonalProfile({name:"Teste",contactPreference:"none",avatar:"javascript:alert(1)"}),/Foto/);
  await assert.rejects(D.saveOwnPersonalProfile({name:"Teste",contactPreference:"whatsapp"}),/telefone/);
  const next=await boot(localStorage);await next.A.signIn("tutor@buscapet.test","BuscaPet@2026");
  assert.equal((await next.D.getOwnPersonalProfile()).avatar,avatar);
  await next.D.saveOwnPersonalProfile({name:"Tutor Atualizado",phone:"",contactPreference:"none",avatar:""});
  assert.equal((await next.D.getOwnPersonalProfile()).avatar,"");
  await next.A.signOut();await next.A.signIn("admin@buscapet.test","BuscaPet@2026");
  assert.equal((await next.D.getOwnPersonalProfile()).phone,"");
  assert.equal((await next.D.getOwnPersonalProfile()).canDelete,false);
  await assert.rejects(next.D.deleteOwnAccount("BuscaPet@2026",true),/não permite exclusão individual/);
});
test("exclusão confirmada remove dados dependentes e mantém outra conta",async()=>{
  const {A,D,read}=await boot();
  const a=await signup(A,"a@exemplo.test");
  const b=await signup(A,"b@exemplo.test");
  await login(A,"a@exemplo.test");
  await D.saveOwnPersonalProfile({name:"Pessoa A",phone:"",contactPreference:"none"});
  const pet=await D.createPet({name:"Rex",species:"dog"});
  await D.savePetCard(pet.id,{microchip:"QA"});
  await D.createCareEvent({pet_id:pet.id,title:"Consulta",date:"2027-01-01",category:"vet"});
  const occ=await D.createOccurrence({pet_id:pet.id,type:"lost",visibility:"public",city:"Campo Grande",region:"Centro",last_seen_at:new Date().toISOString(),description:"Alerta de teste"});
  await D.saveOccurrencePublicLocation(occ.id,{latitude:-20.4,longitude:-54.6});
  await D.setFavorite(seed,true);
  await A.signOut();await login(A,"b@exemplo.test");
  const otherPet=await D.createPet({name:"Luna",species:"cat"});
  const sighting=await D.createSighting({occurrence_id:occ.id,observed_at:new Date().toISOString(),area_description:"Centro",description:"Vi um animal semelhante"});
  await D.saveSightingPublicLocation(sighting.id,{latitude:-20.4,longitude:-54.6});
  await D.reportOccurrence(occ.id,"other","Verificar informação do alerta.");
  await D.setFavorite(occ.id,true);
  await A.signOut();await login(A,"a@exemplo.test");
  await assert.rejects(D.deleteOwnAccount(password,false),/Confirme/);
  await assert.rejects(D.deleteOwnAccount("errada",true),/Senha incorreta/);
  assert.equal((await D.listOwnPets()).length,1);
  const result=await D.deleteOwnAccount(password,true);
  assert.equal(result.deleted,true);assert.equal(A.getSession(),null);
  const data=read();
  assert.ok(!data.accounts.some(r=>r.id===a.id));
  assert.ok(data.accounts.some(r=>r.id===b.id));
  assert.ok(!data.personalProfiles.some(r=>r.owner_id===a.id));
  assert.ok(!data.pets.some(r=>r.id===pet.id));
  assert.ok(!data.occurrences.some(r=>r.id===occ.id));
  assert.ok(!data.occurrencePoints.some(r=>r.occurrence_id===occ.id));
  assert.ok(!data.sightings.some(r=>r.id===sighting.id));
  assert.ok(!data.sightingPoints.some(r=>r.sighting_id===sighting.id));
  assert.ok(!data.reports.some(r=>r.occurrence_id===occ.id));
  assert.ok(!data.petCards.some(r=>r.pet_id===pet.id));
  assert.ok(!data.careEvents.some(r=>r.pet_id===pet.id));
  assert.ok(!data.favorites.some(r=>r.owner_id===a.id||r.occurrence_id===occ.id));
  await assert.rejects(login(A,"a@exemplo.test"),/inválidos/);
  await login(A,"b@exemplo.test");assert.equal((await D.listOwnPets())[0].id,otherPet.id);
  assert.equal((await D.listFavorites()).length,0);
  assert.equal((await D.listPublicOccurrences()).length,3);
});
test("recompensas em centavos e valores inválidos",async()=>{
  const {rewardLabel}=await import("../src/account-views.js");
  assert.match(rewardLabel(125050),/1\.250,50/);
  for(const value of [0,-1,NaN,Infinity,1.5,"100",100000001])assert.equal(rewardLabel(value),"");
});


test("regras de busca: estados, avistamentos, privacidade e vínculos",async()=>{
  const {A,D,read,localStorage}=await boot();
  await A.signIn("tutor@buscapet.test","BuscaPet@2026");
  const pet=await D.createPet({name:"Animal Regras",species:"dog"});
  const input={pet_id:pet.id,type:"lost",visibility:"public",city:"Campo Grande",region:"Centro",last_seen_at:new Date().toISOString(),description:"Animal desaparecido em busca ativa"};
  const alert=await D.createOccurrence(input);
  const sight=await D.createSighting({occurrence_id:alert.id,observed_at:new Date().toISOString(),area_description:"Centro",description:"Relato de avistamento válido"});
  await D.saveSightingPublicLocation(sight.id,{latitude:-20.4,longitude:-54.6});
  for(const status of ["located","reunited","closed"]){
    await D.setOccurrenceStatus(alert.id,status);
    await assert.rejects(D.createSighting({occurrence_id:alert.id,description:"Novo relato indevido"}),/busca ativa/);
    await assert.rejects(D.approveSightingRegion(sight.id),/busca ativa/);
    await assert.rejects(D.reviewSighting(sight.id,"reviewed"),/busca ativa/);
    await assert.rejects(D.saveSightingPublicLocation(sight.id,{latitude:-20.4,longitude:-54.6}),/busca ativa/);
    assert.equal((await D.listSightings(alert.id)).length,1);
    await D.setOccurrenceStatus(alert.id,"active");
  }
  await assert.rejects(D.updateOccurrence(alert.id,{status:"closed"}),/operação específica/);
  await assert.rejects(D.createOccurrence({...input,type:"invalid"}),/Tipo ou visibilidade/);
  await assert.rejects(D.createOccurrence({...input,visibility:"private"}),/Novos alertas são públicos/);
  const privateAlert=await D.createOccurrence(input);
  const legacy=read();legacy.occurrences.find(row=>row.id===privateAlert.id).visibility="private";
  localStorage.setItem("bp.modern-preview.v1",JSON.stringify(legacy));
  await assert.rejects(D.createSighting({occurrence_id:privateAlert.id,description:"Relato privado"}),/busca ativa/);
  await D.updateOccurrence(privateAlert.id,{description:"Registro anterior ainda não publicado."});
  assert.equal((await D.getOccurrence(privateAlert.id)).visibility,"private");
  await D.updateOccurrence(privateAlert.id,{}, {publish:true});
  assert.equal((await D.getOccurrence(privateAlert.id)).visibility,"public");
  await D.approveSightingRegion(sight.id);
  await assert.rejects(D.saveSightingPublicLocation(sight.id,{latitude:-20.3,longitude:-54.5}),/já foi analisado/);
  await D.setOccurrenceStatus(alert.id,"located");
  await assert.rejects(D.setOccurrenceStatus(alert.id,"closed"),/Reabra/);
  await D.setSightingPublication(sight.id,false);
  await assert.rejects(D.setSightingPublication(sight.id,true),/busca ativa/);
  await D.setOccurrenceStatus(alert.id,"active");
  await D.setSightingPublication(sight.id,true);
  await assert.rejects(D.createSighting({occurrence_id:alert.id,observed_at:"2099-01-01",description:"Data futura"}),/data/);
  await assert.rejects(D.saveOccurrencePublicLocation(alert.id,{latitude:100,longitude:0}),/Região inválida/);
  await A.signOut();
  await signup(A,"regras-outra@exemplo.test");
  await login(A,"regras-outra@exemplo.test");
  await assert.rejects(D.createOccurrence(input),/animais da sua conta/);
  await assert.rejects(D.updateOccurrence(alert.id,{description:"Alteração indevida"}),/não encontrado/);
  await assert.rejects(D.setOccurrenceStatus(alert.id,"closed"),/não encontrado/);
  await assert.rejects(D.approveSightingRegion(sight.id),/não encontrado/);
  await A.signOut();
  await A.signIn("admin@buscapet.test","BuscaPet@2026");
  await D.localAdminAction("occurrence",alert.id,"hide","Ocultar publicação para análise.");
  await A.signOut();await A.signIn("tutor@buscapet.test","BuscaPet@2026");
  await assert.rejects(D.setOccurrenceStatus(alert.id,"closed"),/moderação/);
  await assert.rejects(D.createSighting({occurrence_id:alert.id,description:"Relato em publicação oculta"}),/busca ativa/);
});

test("animal encontrado exige contato autorizado e não aceita avistamento ou recompensa",async()=>{
 const {A,D}=await boot();await A.signIn("tutor@buscapet.test","BuscaPet@2026");
 const input={type:"found",visibility:"public",city:"Campo Grande",region:"Centro",last_seen_at:new Date().toISOString(),description:"Animal encontrado aguardando tutor"};
 await assert.rejects(D.createOccurrence(input),/WhatsApp/);
 const row=await D.createOccurrence({...input,contact_enabled:true,contact_whatsapp:"5567999990000",reward_cents:1000});
 assert.equal(row.reward_cents,0);
 await assert.rejects(D.createSighting({occurrence_id:row.id,description:"Avistamento indevido"}),/desaparecidos/);
 await assert.rejects(D.updateOccurrence(row.id,{contact_enabled:false}),/WhatsApp/);
 await D.saveOccurrencePublicLocation(row.id,{latitude:-20.4,longitude:-54.6});
 assert.equal((await D.listPublicMapPoints({occurrenceId:row.id}))[0].title,"Região onde foi encontrado");
});

test("validação de dados, campos obrigatórios, região atômica e filtro geográfico",async()=>{
 const {A,D,read}=await boot();await A.signIn("tutor@buscapet.test","BuscaPet@2026");
 const input={type:"lost",visibility:"public",city:"Campo Grande",region:"Centro",last_seen_at:new Date().toISOString(),description:"Animal desaparecido próximo ao parque."};
 const baseline=read().occurrences.length;
 for(const patch of [{city:"  "},{region:""},{description:"curta"},{last_seen_at:""},{last_seen_at:"2099-01-01"},{reward_cents:-1},{contact_enabled:true,contact_whatsapp:"123"}]){
   await assert.rejects(D.createOccurrence({...input,...patch}));
 }
 assert.equal(read().occurrences.length,baseline);
 const alert=await D.createOccurrence(input);
 await assert.rejects(D.updateOccurrence(alert.id,{city:""}),/cidade/);
 assert.equal((await D.getOccurrence(alert.id)).city,"Campo Grande");
 const sight={occurrence_id:alert.id,observed_at:new Date().toISOString(),area_description:"Centro",description:"Animal semelhante perto da praça."};
 const before=read().sightings.length;
 for(const patch of [{observed_at:""},{area_description:""},{description:"x"}]) await assert.rejects(D.createSighting({...sight,...patch}));
 await assert.rejects(D.createSighting(sight,{latitude:100,longitude:0,consent:true}),/Região inválida/);
 await assert.rejects(D.createSighting(sight,{latitude:-20.47,longitude:-54.62,consent:false}),/Autorize/);
 assert.equal(read().sightings.length,before);
 const report=await D.createSighting(sight,{latitude:-20.47,longitude:-54.62,description:"Centro",consent:true});
 assert.equal(read().sightingPoints.find(p=>p.sighting_id===report.id).approved_by_tutor,false);
 assert.equal((await D.listPublicMapPoints({occurrenceId:alert.id})).length,0);
 await D.approveSightingRegion(report.id);
 assert.equal((await D.listPublicMapPoints({occurrenceId:alert.id,center:{latitude:-20.47,longitude:-54.62,radius_m:1000}})).length,1);
 assert.equal((await D.listPublicMapPoints({occurrenceId:alert.id,center:{latitude:0,longitude:0,radius_m:1000}})).length,0);
 await D.saveOccurrencePublicLocation(alert.id,{latitude:-20.47,longitude:-54.62});
 assert.equal((await D.listPublicMapPoints({occurrenceId:alert.id,limit:1})).length,1);
});


test("cadastro de animais recusa campos inválidos e alteração de propriedade",async()=>{
 const {A,D,read}=await boot();
 await A.signIn("tutor@buscapet.test","BuscaPet@2026");
 const count=read().pets.length;
 await assert.rejects(D.createPet({name:"   ",species:"dog"}),/nome/i);
 await assert.rejects(D.createPet({name:"Animal",species:"inválida"}),/espécie/);
 await assert.rejects(D.createPet({name:"Animal",species:"dog",size:"inválido"}),/porte/);
 assert.equal(read().pets.length,count);
 const pet=await D.createPet({name:" Animal validado ",species:"dog"});
 assert.equal(pet.name,"Animal validado");
 await assert.rejects(D.updatePet(pet.id,{owner_id:"outra-conta"}),/proprietário/);
 await assert.rejects(D.updatePet(pet.id,{name:""}),/nome/i);
 assert.equal((await D.getPet(pet.id)).owner_id,pet.owner_id);
 assert.equal((await D.getPet(pet.id)).name,"Animal validado");
});


test("encontro independente: características persistidas sem cadastrar um animal",async()=>{
 const {A,D,read}=await boot();await A.signIn("tutor@buscapet.test","BuscaPet@2026");
 const petsBefore=read().pets.length;
 const base={type:"found",visibility:"public",city:"Campo Grande",region:"Centro",last_seen_at:new Date().toISOString(),description:"Animal encontrado em segurança.",contact_enabled:true,contact_whatsapp:"5567999990000"};
 const row=await D.createOccurrence({...base,found_traits:{species:"cat",size:"small",sex:"unknown",coat_description:"Cinza"}});
 assert.equal(row.pet_id,null);
 assert.equal(row.found_traits.species,"cat");
 assert.equal(read().pets.length,petsBefore);
 await assert.rejects(D.updateOccurrence(row.id,{found_traits:{species:"invalid"}}),/Características/);
 const edited=await D.updateOccurrence(row.id,{found_traits:{...row.found_traits,coat_description:"Cinza e branco"}});
 assert.equal(edited.found_traits.coat_description,"Cinza e branco");
 assert.equal((await D.getPublicPosterData(row.id)).species,"cat");
 assert.equal(read().pets.length,petsBefore);
 const {compareAlerts}=await import("../src/pet-matching.js");
 const lost={...base,id:"lost",type:"lost",status:"active",pet_id:"cat-pet"};
 assert.ok(compareAlerts(lost,{...row,id:"found"},new Map([["cat-pet",{species:"cat",size:"small"}]])));
 assert.equal(compareAlerts(lost,{...row,id:"found",found_traits:{species:"dog"}},new Map([["cat-pet",{species:"cat"}]])),null);
});


test("falha de armazenamento: operação recusada preserva registros existentes",async()=>{
 const local=storage();
 const {A,D,read}=await boot(local);
 await A.signIn("tutor@buscapet.test","BuscaPet@2026");
 const before=JSON.stringify(read());
 const original=local.setItem;
 local.setItem=()=>{throw Error("QuotaExceededError");};
 await assert.rejects(D.createPet({name:"Animal sem espaço",species:"dog"}),/armazenamento.*cheio ou indisponível/);
 assert.equal(JSON.stringify(read()),before);
 local.setItem=original;
 const pet=await D.createPet({name:"Animal após recuperação",species:"dog"});
 assert.equal((await D.getPet(pet.id)).name,"Animal após recuperação");
});

test("duas sessões sobre o mesmo armazenamento preservam cadastros e alterações sequenciais",async()=>{
 const shared=storage(),first=await boot(shared),second=await boot(shared);
 await first.A.signIn("tutor@buscapet.test","BuscaPet@2026");
 await second.A.signIn("tutor@buscapet.test","BuscaPet@2026");
 const one=await first.D.createPet({name:"Animal primeira aba",species:"dog"});
 const two=await second.D.createPet({name:"Animal segunda aba",species:"cat"});
 await first.D.updatePet(one.id,{coat_description:"Caramelo"});
 await second.D.updatePet(two.id,{coat_description:"Cinza"});
 assert.equal((await second.D.getPet(one.id)).coat_description,"Caramelo");
 assert.equal((await first.D.getPet(two.id)).coat_description,"Cinza");
});


test("novos anúncios são sempre públicos, sem escolha de visibilidade",async()=>{
 const {A,D}=await boot();await A.signIn("tutor@buscapet.test","BuscaPet@2026");
 const input={type:"lost",city:"Campo Grande",region:"Centro",last_seen_at:new Date().toISOString(),description:"Animal desaparecido próximo ao parque."};
 assert.equal((await D.createOccurrence(input)).visibility,"public");
 await assert.rejects(D.createOccurrence({...input,visibility:"private"}),/Novos alertas são públicos/);
 await assert.rejects(D.createOccurrence({...input,visibility:"under_review"}),/Novos alertas são públicos/);
 await assert.rejects(D.createOccurrence({...input,type:"found"}),/WhatsApp/);
 const found=await D.createOccurrence({...input,type:"found",contact_enabled:true,contact_whatsapp:"5567999990000"});
 assert.equal(found.visibility,"public");
});


test("base acadêmica: dados iniciais coerentes e armazenamento isolado",async()=>{
 const shared=storage(), normal=await boot(shared);
 await normal.A.signIn("tutor@buscapet.test","BuscaPet@2026");
 const real=await normal.D.createPet({name:"Registro existente",species:"dog"});
 const original=shared.getItem("bp.modern-preview.v1");
 const evaluation=await boot(shared,true);
 await evaluation.A.signIn("admin@buscapet.test","BuscaPet@2026");
 const snapshot=await evaluation.D.localAdminSnapshot(), data=evaluation.read();
 assert.equal(snapshot.users.length,12);
 assert.equal(snapshot.businesses.length,6);
 assert.equal(snapshot.occurrences.length,12);
 assert.equal(snapshot.pets.length,8);
 assert.equal(snapshot.reports.length,5);
 assert.equal(snapshot.sightings.length,6);
 assert.equal(data.licensedPhotosVersion,1);
 assert.equal(data.occurrencePhotos.length,12);
 assert.equal(data.petPhotos.length,8);
 for(const row of data.occurrences) {
   const photos=data.occurrencePhotos.filter(p=>p.occurrence_id===row.id);
   assert.equal(photos.filter(p=>p.is_cover).length,1);
   assert.ok(photos.every(p=>p.storage_path.startsWith("acervo/")&&p.license==="Pexels"));
 }
 for(const row of data.pets) assert.ok(data.petPhotos.some(p=>p.pet_id===row.id&&p.license==="Pexels"));

 assert.equal((await evaluation.D.listApprovedBusinesses()).length,4);
 assert.deepEqual([...new Set(data.occurrences.map(row=>row.status))].sort(),["active","closed","located","reunited"]);
 assert.equal(data.businesses.filter(row=>row.status==="pending").length,1);
 assert.equal(data.businesses.filter(row=>row.status==="rejected").length,1);
 const accounts=new Set(snapshot.users.map(row=>row.id));
 for(const o of data.occurrences){assert.ok(accounts.has(o.owner_id));if(o.pet_id)assert.ok(data.pets.some(p=>p.id===o.pet_id&&p.owner_id===o.owner_id));}
 for(const report of data.reports){assert.ok(accounts.has(report.reporter_id));assert.ok(data.occurrences.some(o=>o.id===report.occurrence_id&&o.owner_id!==report.reporter_id));}
 for(const p of data.sightingPoints)assert.ok(data.sightings.some(s=>s.id===p.sighting_id&&(!p.approved_by_tutor||s.status==="reviewed")));
 assert.ok(data.businesses.every(row=>row.phone===""&&row.website===""));
 assert.equal(shared.getItem("bp.modern-preview.v1"),original);
 await evaluation.A.signOut();
 await evaluation.A.signIn("camila@buscapet.test","BuscaPet@2026");
 assert.equal((await evaluation.D.listOwnPets())[0].name,"Luna");
 assert.equal((await evaluation.D.listOwnOccurrences()).length,2);
 await evaluation.A.signOut();
 await evaluation.A.signIn("tutor@buscapet.test","BuscaPet@2026");
 assert.equal((await evaluation.D.listFavorites()).length,2);
 assert.ok((await evaluation.D.listCareEvents()).some(row=>row.title==="Consulta de acompanhamento"));
 assert.equal((await normal.D.getPet(real.id)).name,"Registro existente");
 const reload=await boot(shared,true);
 assert.equal((await reload.D.listPublicOccurrences()).length,11);
 assert.equal(shared.getItem("bp.modern-preview.v1"),original);
});
