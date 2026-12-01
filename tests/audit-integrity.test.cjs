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
async function boot(localStorage=storage(),indexedDB=undefined){
  const {possibleMatches}=await import("../src/pet-matching.js");
  const window={BPSupabase:{configured:false},BPMatch:{possibleMatches}};
  const context=vm.createContext({window,localStorage,sessionStorage:storage(),crypto:webcrypto,TextEncoder,URL,Blob,structuredClone,indexedDB});
  vm.runInContext(read("local-account-domain.js"),context);
  vm.runInContext(source,context);
  return {A:window.BPAuth,D:window.BPRemoteStore,domain:window.BPAccountDomain,localStorage,read:()=>JSON.parse(localStorage.getItem("bp.modern-preview.v1"))};
}
const password="ContaLocalQA123";
const signup=async(A,email,name="Pessoa Teste")=>A.signUp({name,email,password,passwordConfirmation:password,acceptTerms:true,acceptPrivacy:true});
const login=(A,email)=>A.signIn(email,password);
const seed="20000000-0000-4000-8000-000000000001";


const valid = {type:"lost",visibility:"public",city:"Campo Grande",region:"Centro",description:"Animal desaparecido, pelagem clara.",last_seen_at:"2026-11-29T12:00:00Z",reward_cents:0};
async function tutor(indexedDB) {
  const app=await boot(storage(),indexedDB);
  await app.A.signIn("tutor@buscapet.test","BuscaPet@2026");
  return app;
}
test("AUDIT-01: armazenamento deve recusar alerta sem cidade, região e descrição",async()=>{
  const {D}=await tutor();
  await assert.rejects(D.createOccurrence({type:"lost",visibility:"public",city:"",region:"",description:""}));
});
test("AUDIT-02: armazenamento deve recusar data inválida e recompensa negativa",async()=>{
  const {D}=await tutor();
  await assert.rejects(D.createOccurrence({...valid,last_seen_at:"data-inválida",reward_cents:-100}));
});
test("AUDIT-03: armazenamento deve recusar avistamento incompleto",async()=>{
  const {D}=await tutor();
  const alert=await D.createOccurrence(valid);
  await assert.rejects(D.createSighting({occurrence_id:alert.id,area_description:"",description:""}));
});
test("AUDIT-04: armazenamento deve recusar animal sem nome e espécie inválida",async()=>{
  const {D}=await tutor();
  await assert.rejects(D.createPet({name:"",species:"invalid"}));
});
test("AUDIT-05: atualização de animal não deve aceitar mudança arbitrária de proprietário",async()=>{
  const {D}=await tutor();
  const pet=await D.createPet({name:"Rex",species:"dog"});
  await assert.rejects(D.updatePet(pet.id,{owner_id:"00000000-0000-4000-8000-000000000002"}));
});
test("AUDIT-06: upload não deve sobrescrever mudanças realizadas durante gravação",async()=>{
  let resolveStarted,release;
  const started=new Promise(r=>resolveStarted=r);
  const paused=new Promise(r=>release=r);
  const fakeDB={open(){
    const req={};
    queueMicrotask(()=>{
      req.result={close(){},transaction(){
        const tx={objectStore(){return {put(){
          const write={};
          resolveStarted();
          paused.then(()=>{write.onsuccess?.();tx.oncomplete?.();});
          return write;
        }};}};
        return tx;
      }};
      req.onsuccess?.();
    });
    return req;
  }};
  const {D}=await tutor(fakeDB);
  const pet=await D.createPet({name:"Rex",species:"dog"});
  const pending=D.uploadPetPhoto(pet.id,new Blob(["foto"],{type:"image/png"}));
  await started;
  const created=await D.createPet({name:"Animal durante upload",species:"cat"});
  release();await pending;
  assert.ok((await D.listOwnPets()).some(row=>row.id===created.id),"cadastro realizado durante upload desapareceu");
});
test("AUDIT-07: anúncio encontrado previamente publicado sem contato não satisfaz nova regra",async()=>{
  const {D}=await tutor();
  const rows=await D.listPublicOccurrences();
  const noContact=rows.filter(row=>row.type==="found"&&row.status==="active"&&(!row.contact_enabled||!/^55\d{10,11}$/.test(row.contact_whatsapp||"")));
  assert.equal(noContact.length,0,"anúncio encontrado público sem contato autorizado");
});
test("AUDIT-08: alteração de alerta deve recusar cidade vazia e data inválida",async()=>{
  const {D}=await tutor();
  const alert=await D.createOccurrence(valid);
  await assert.rejects(D.updateOccurrence(alert.id,{city:"",last_seen_at:"invalid"}));
});
