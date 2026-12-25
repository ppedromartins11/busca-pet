const {chromium}=require("playwright-core");
const assert=require("node:assert/strict");
const path=require("node:path");
const base=process.env.BASE_URL;
(async()=>{
 const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH});
 const ctx=await browser.newContext({viewport:{width:1440,height:900},permissions:["geolocation"],geolocation:{latitude:-20.47,longitude:-54.61,accuracy:25}});
 const page=await ctx.newPage(),errors=[],results=[];
 page.on("dialog",dialog=>dialog.accept());
 page.on("pageerror",e=>{errors.push(e.message);console.log("BROWSER_EXCEPTION",e.stack||e.message);});
 await ctx.route("https://*.tile.openstreetmap.org/**",r=>r.abort());
 await ctx.route("https://*.supabase.co/**",r=>r.abort());
 await ctx.route("https://overpass-api.de/**",r=>r.abort());
 page.setDefaultTimeout(10000);
 async function run(name,fn){try{await fn();results.push({name,passed:true});console.log("PASS",name);}catch(e){results.push({name,passed:false});console.log("FAIL",name,e.message,(await page.locator("#real-screen").innerText().catch(()=>"")).slice(0,500));}}
 async function route(route){await page.goto(base+"/#"+route);await page.waitForFunction(()=>{const h=document.querySelector("#real-screen h1");return h&&!/^(Carregando|Não foi possível carregar)$/.test(h.textContent.trim());});}
 async function login(email,heading){
   await route("login");const f=page.locator("#real-login");
   await f.locator('[name=email]').fill(email);await f.locator('[name=password]').fill("BuscaPet@2026");
   await f.locator('button[type=submit]').click();await page.getByRole("heading",{name:heading,exact:true}).waitFor();
 }
 async function logout(){await route("minha-conta");await page.locator('#real-screen [data-action=logout]').click();await page.getByRole("heading",{name:"Entre no BuscaPet"}).waitFor();}
 async function state(){return page.evaluate(()=>JSON.parse(localStorage.getItem("bp.modern-preview.v1")));}
 async function decision(kind,id,action){const f=page.locator('form[data-kind="'+kind+'"][data-id="'+id+'"][data-decision="'+action+'"]');const details=f.locator('xpath=ancestor::details');if(await details.count() && await details.getAttribute('open')===null)await details.locator('summary').click();await f.locator('[name=reason]').fill("Ação exclusivamente de auditoria automatizada.");await f.locator('button[type=submit]').click();await page.locator("#real-toast").getByText("Decisão registrada.",{exact:true}).waitFor();await f.waitFor({state:"detached"});}
 let petId,lostId,foundId,reportId;
 try{
  await login("tutor@buscapet.test","Minha área");
  await run("cadastro de animal sem foto e edição",async()=>{
   await route("novo-animal");const f=page.locator("#real-pet-form");
   await f.locator('[name=name]').fill("Animal Auditoria");await f.locator('[name=species]').selectOption("cat");
   await f.locator('button[type=submit]').click();await page.getByRole("heading",{name:"Animal Auditoria",exact:true}).waitFor();
   petId=(await state()).pets.find(x=>x.name==="Animal Auditoria").id;
   await route("editar-animal/"+petId);await f.locator('[name=coat_description]').fill("Pelagem branca e cinza");
   await f.locator('button[type=submit]').click();await page.getByText("Pelagem branca e cinza",{exact:true}).waitFor();
  });
  for(const kind of ["lost","found"]) await run("publicar e recarregar "+kind,async()=>{
   await route("publicar/"+kind);const f=page.locator("#real-occurrence-form");
   assert.equal(await f.locator("[name=visibility]").count(),0);
   const beforePets=(await state()).pets.length;
   if(kind==="lost" && petId)await f.locator('[name=pet_id]').selectOption(petId);
   await f.locator('[name=city]').fill("Campo Grande");await f.locator('[name=region]').fill("Centro");
   await f.locator('[name=description]').fill("Registro exclusivo de auditoria "+kind+" sem fotografia.");
   await f.locator('[name=rights]').check();
   if(kind==="found"){
     assert.equal(await f.locator('[name=pet_id], [name=reuse_pet_photos], [name=reward]').count(),0);
     assert.equal(await f.getByRole("link",{name:"Cadastrar animal"}).count(),0);
     await f.locator('[name=found_species]').selectOption("cat");
     await f.locator('[name=found_size]').selectOption("small");
     await f.locator('[name=found_coat]').fill("Branca com manchas cinza");
     await f.locator('[name=contact_whatsapp]').fill("67999990000");
     await f.locator('[name=contact_enabled]').check();
   }
   if(kind==="lost"){
     await ctx.setGeolocation({latitude:-20.4731,longitude:-54.6231,accuracy:25});
     await f.getByRole("button",{name:"Usar minha localização atual"}).click();
     await f.locator("#point-location-status").getByText(/Mapa centralizado na sua posição/).waitFor();
     assert.match(await f.locator("#point-selection-status").innerText(),/Nenhuma região marcada/);
     await f.getByRole("button",{name:"Marcar centro do mapa"}).click();await f.locator('[name=location_consent]').check();
     await f.locator('[name=location_description]').fill("Praça central");
   }
   await f.locator('button[type=submit]').click();
   await page.waitForURL("**/#pet/*");
   const id=(await state()).occurrences.find(x=>x.description==="Registro exclusivo de auditoria "+kind+" sem fotografia.").id;
   if(kind==="lost")lostId=id;else {foundId=id; const saved=await state();const found=saved.occurrences.find(o=>o.id===id);assert.equal(found.pet_id,null);assert.equal(found.found_traits.species,"cat");assert.equal(saved.pets.length,beforePets); }
   await page.reload();await page.getByText("Registro exclusivo de auditoria "+kind+" sem fotografia.",{exact:true}).waitFor();
   if(kind==="found")await page.getByText(/Branca com manchas cinza/).waitFor();
  });
  await run("localização do anúncio: coordenadas, recarga, mapa e edição",async()=>{
   assert.ok(lostId);
   const selected=()=>state().then(data=>data.occurrencePoints.find(p=>p.occurrence_id===lostId));
   const point=await selected();
   assert.ok(point);
   assert.equal(point.latitude,-20.475);
   assert.equal(point.longitude,-54.625);
   assert.equal(point.radius_m,900);
   const distance=Math.hypot((point.latitude+20.4731)*111320,(point.longitude+54.6231)*111320*Math.cos(20.4731*Math.PI/180));
   assert.ok(distance<400);
   console.log("LOCATION_RESULT",JSON.stringify({selected:[-20.4731,-54.6231],published:[point.latitude,point.longitude],distance_m:Math.round(distance),radius_m:point.radius_m}));
   await route("mapa/"+lostId);
   await page.locator("#map-results-status").getByText("1 ponto no mapa",{exact:true}).waitFor();
   await page.locator(".bp-map-icon.last-known").waitFor();
   assert.match(await page.locator("#map-text-points").innerText(),/Praça central/);
   await page.locator('[data-map-filter="last-known"]').uncheck();
   await page.locator("#map-results-status").getByText("0 pontos no mapa",{exact:true}).waitFor();
   assert.equal(await page.locator(".bp-map-icon.last-known").count(),0);
   assert.doesNotMatch(await page.locator("#map-text-points").innerText(),/Praça central/);
   await page.locator('[data-map-filter="last-known"]').check();
   await page.locator("#map-results-status").getByText("1 ponto no mapa",{exact:true}).waitFor();

   await page.locator("#map-city").fill("Campo Grande");
   await page.locator("#map-region").fill("Centro");
   await page.getByRole("button",{name:"Aplicar filtros"}).click();
   await page.locator("#map-results-status").getByText("1 ponto no mapa",{exact:true}).waitFor();
   await page.locator("#map-region").fill("Bairro inexistente de auditoria");
   await page.getByRole("button",{name:"Aplicar filtros"}).click();
   await page.locator("#map-results-status").getByText("0 pontos no mapa",{exact:true}).waitFor();
   await route("editar/"+lostId);
   const f=page.locator("#real-occurrence-form");
   await f.locator("#point-selection-status").getByText(/Região publicada anteriormente/).waitFor();
   await f.locator('[name=rights]').check();
   await f.locator('button[type=submit]').click();await page.waitForURL("**/#pet/*");
   await page.reload();await page.getByText("Registro exclusivo de auditoria lost sem fotografia.",{exact:true}).waitFor();
   assert.deepEqual(await selected(),point);
  });
  await run("mapa: filtros e desmontagem rápida entre páginas",async()=>{
   for(let i=0;i<4;i++){
    await route("mapa/"+lostId);
    await page.locator("#map-results-status").getByText("1 ponto no mapa",{exact:true}).waitFor();
    await page.locator("#map-region").fill("Bairro inexistente de auditoria");
    await page.getByRole("button",{name:"Aplicar filtros"}).click();
    await page.locator("#map-results-status").getByText("0 pontos no mapa",{exact:true}).waitFor();
    await route("editar/"+lostId);
    await page.locator("#point-selection-status").getByText(/Região publicada anteriormente/).waitFor();
    await route("pet/"+lostId);
   }
   assert.deepEqual(errors,[],"nenhuma exceção após desmontar o mapa repetidamente");
  });
  await run("avistamento, revisão e mapa",async()=>{
   assert.ok(lostId);await route("avistamento/"+lostId);const f=page.locator("#real-sighting-form");
   await f.locator('[name=area_description]').fill("Centro da cidade");await f.locator('[name=description]').fill("Animal semelhante avistado próximo à praça central.");
   await f.getByRole("button",{name:"Marcar centro do mapa"}).click();
   await f.locator('[name=location_consent]').check();await f.locator('[name=location_description]').fill("Centro da cidade");
   await f.locator('button[type=submit]').click();await page.getByText("Animal semelhante avistado próximo à praça central.",{exact:true}).waitFor();
   await page.getByRole("button",{name:"Marcar como revisado"}).click();
   await page.getByRole("button",{name:"Autorizar região no mapa"}).click();
   await page.getByRole("button",{name:"Retirar do mapa"}).waitFor();
  });
  await run("avistamento de outra conta: acompanhamento, ficha e publicação",async()=>{
   const reporter=await page.evaluate(()=>window.BPAuth.signUp({name:"Colaborador Auditoria",email:"colaborador-auditoria@exemplo.test",password:"Auditoria123!",passwordConfirmation:"Auditoria123!",acceptTerms:true,acceptPrivacy:true}));
   await logout();
   await route("login");const loginForm=page.locator("#real-login");
   await loginForm.locator('[name=email]').fill("colaborador-auditoria@exemplo.test");
   await loginForm.locator('[name=password]').fill("Auditoria123!");
   await loginForm.locator('button[type=submit]').click();
   await page.getByRole("heading",{name:"Minha área",exact:true}).waitFor();
   await route("avistamento/"+lostId);
   const f=page.locator("#real-sighting-form");
   await f.locator('[name=area_description]').fill("Região do Parque");
   await f.locator('[name=description]').fill("Relato privado do colaborador para revisão.");
   await f.getByRole("button",{name:"Marcar centro do mapa"}).click();
   await f.locator('[name=location_consent]').check();
   await f.locator('[name=location_description]').fill("Região pública do Parque");
   await f.locator('button[type=submit]').click();
   const report=page.locator("#real-sightings article").filter({hasText:"Relato privado do colaborador para revisão."});
   await report.getByText("Aguardando revisão",{exact:false}).waitFor();
   assert.equal(await report.getByRole("button",{name:"Aprovar e publicar no mapa"}).count(),0);
   const data=await state(), sighting=data.sightings.find(x=>x.reporter_id===reporter.id);
   assert.ok(sighting);
   assert.equal(data.sightingPoints.find(p=>p.sighting_id===sighting.id).approved_by_tutor,false);
   await logout();
   await route("pet/"+lostId);
   await page.locator("#real-sightings h2").waitFor();
   assert.equal(await page.getByText("Relato privado do colaborador para revisão.",{exact:true}).count(),0);
   await login("tutor@buscapet.test","Minha área");
   await route("animal/"+petId);
   await page.getByRole("heading",{name:"Alertas e avistamentos"}).waitFor();
   await page.getByText(/1 aguardando revisão/).waitFor();
   await route("pet/"+lostId);
   await report.getByRole("button",{name:"Aprovar e publicar no mapa"}).click();
   await report.getByRole("button",{name:"Retirar do mapa"}).waitFor();
   await route("mapa/"+lostId);
   await page.locator("#map-text-points").getByText(/Região pública do Parque/).waitFor();
   assert.equal((await state()).sightingPoints.find(p=>p.sighting_id===sighting.id).approved_by_tutor,true);
   await logout();
   await route("pet/"+lostId);
   await page.locator("#real-sightings").getByText(/Região pública do Parque/).first().waitFor();
   assert.equal(await page.getByText("Relato privado do colaborador para revisão.",{exact:true}).count(),0);
   await login("tutor@buscapet.test","Minha área");
  });
  await run("denunciar e impedir duplicidade",async()=>{
   assert.ok(lostId);await route("denunciar/"+lostId);const f=page.locator("#real-occurrence-report-form");
   await f.locator('[name=category]').selectOption("other");await f.locator('[name=description]').fill("Denúncia exclusivamente de auditoria do navegador.");
   await f.locator('button[type=submit]').click();await page.waitForURL("**/#pet/*");
   reportId=(await state()).reports.find(x=>x.occurrence_id===lostId).id;
   await route("denunciar/"+lostId);await page.getByText("Você já enviou uma denúncia ativa",{exact:true}).waitFor();
  });
  await logout();await login("admin@buscapet.test","Administração");
  await run("iniciar análise, aprovar denúncia e restaurar publicação",async()=>{
   assert.ok(reportId);await route("admin/denuncias/"+reportId);
   await page.getByRole("link",{name:"Visualizar anúncio relacionado"}).click();
   await page.getByRole("heading",{name:"Visualização do anúncio"}).waitFor();
   await page.getByRole("link",{name:"Abrir anúncio público"}).waitFor();
   await page.locator(".admin-content .back-link").click();
   await page.waitForURL("**/#admin/denuncias/"+reportId);
   await decision("report",reportId,"in_review");await decision("report",reportId,"resolved");
   assert.equal((await state()).occurrences.find(x=>x.id===lostId).visibility,"under_review");
   await route("admin/ocorrencias/"+lostId);await decision("occurrence",lostId,"restore");
   assert.equal((await state()).occurrences.find(x=>x.id===lostId).visibility,"public");
  });
  await logout();await login("tutor@buscapet.test","Minha área");
  await run("segunda denúncia após decisão anterior",async()=>{
   await route("denunciar/"+lostId);const f=page.locator("#real-occurrence-report-form");
   await f.locator('[name=category]').selectOption("duplicate_occurrence");await f.locator('[name=description]').fill("Segunda denúncia de auditoria após decisão anterior.");
   await f.locator('button[type=submit]').click();await page.waitForURL("**/#pet/*");
   reportId=(await state()).reports.find(x=>x.description==="Segunda denúncia de auditoria após decisão anterior.").id;
  });
  await logout();await login("admin@buscapet.test","Administração");
  await run("rejeitar denúncia, ocultar e restaurar manualmente",async()=>{
   await route("admin/denuncias/"+reportId);await decision("report",reportId,"dismissed");await route("admin/ocorrencias/"+lostId);await decision("occurrence",lostId,"hide");await decision("occurrence",lostId,"restore");
   assert.equal((await state()).occurrences.find(x=>x.id===lostId).visibility,"public");
  });
  await run("suspensão e reativação do tutor",async()=>{
   const id="00000000-0000-4000-8000-000000000001";await route("admin/usuarios/"+id);await decision("user",id,"suspended");
   assert.equal((await state()).tutorStatus,"suspended");await decision("user",id,"active");assert.equal((await state()).tutorStatus,"active");
  });
  await logout();await login("tutor@buscapet.test","Minha área");
  await run("animal encontrado: sem avistamento, contato de identificação e cartaz",async()=>{
   await route("pet/"+foundId);
   assert.equal(await page.getByRole("link",{name:"Registrar avistamento",exact:true}).count(),0);
   assert.equal(await page.locator("#real-sightings").count(),0);
   await route("avistamento/"+foundId);
   await page.getByRole("heading",{name:"Este alerta não recebe avistamentos"}).waitFor();
   await logout(); await route("pet/"+foundId);
   await page.getByRole("link",{name:"É meu animal · Entrar em contato"}).click();
   const f=page.locator("#real-contact-form");
   await f.locator("[name=claim_name]").fill("Tutor Auditoria");
   await f.locator("[name=description]").fill("Reconheci a coleira e as características particulares do animal.");
   await f.locator("[name=real_information]").check();
   await f.locator("button[type=submit]").click();
   const link=page.getByRole("link",{name:"Abrir WhatsApp e falar com o responsável"});
   await link.waitFor();
   assert.match(decodeURIComponent(await link.getAttribute("href")),/acredito que seja meu animal/);
   await login("tutor@buscapet.test","Minha área");
   await route("cartaz/"+foundId);
   await page.locator("#poster-show-phone").check();
   await page.locator("#bp-poster-canvas").waitFor();
  });
  await run("alterar situação do anúncio, bloquear avistamentos e reabrir",async()=>{
   assert.ok(lostId);await route("pet/"+lostId);
   for(const status of ["located","reunited","closed"]){
     await page.locator('[data-action=status][data-status='+status+']').click();
     await page.locator('[data-action=status][data-status=active]').waitFor();
     assert.equal(await page.getByRole("link",{name:"Registrar avistamento",exact:true}).count(),0);
     await page.getByText(/Este alerta não recebe novos avistamentos ou contatos/).waitFor();
     await route("avistamento/"+lostId);
     await page.getByRole("heading",{name:"Este alerta não recebe avistamentos"}).waitFor();
     assert.equal(await page.locator("#real-sighting-form").count(),0);
     await page.getByRole("link",{name:"Voltar ao alerta"}).click();
     await page.locator('[data-action=status][data-status=active]').click();
     await page.getByRole("link",{name:"Registrar avistamento",exact:true}).waitFor();
   }
  });
  await run("upload de fotografia de animal",async()=>{
   assert.ok(petId);await route("editar-animal/"+petId);const f=page.locator("#real-pet-form");
   await f.locator('[name=pet_photos]').setInputFiles(path.join(__dirname,"..","assets","hex.png"));
   await f.locator('button[type=submit]').click();await page.waitForURL("**/#animal/*");await page.locator("#pet-photo-gallery img").waitFor();
   await page.reload();await page.locator("#pet-photo-gallery img").waitFor();
   await page.waitForFunction(()=>{const img=document.querySelector("#pet-photo-gallery img");return img?.complete&&img.naturalWidth>0;});
   await route("editar-animal/"+petId);
   await f.locator('[name=pet_photos]').setInputFiles(path.join(__dirname,"..","assets","hex.png"));
   await f.locator('button[type=submit]').click();await page.waitForURL("**/#animal/*");
   await page.waitForFunction(()=>document.querySelectorAll("#pet-photo-gallery img").length===2);
   await page.locator('#pet-photo-gallery [data-action=set-pet-cover]:not([disabled])').click();
   await page.locator("#pet-photo-gallery figure").filter({hasText:"Foto de capa"}).waitFor();
   await route("editar/"+lostId);const alert=page.locator("#real-occurrence-form");await alert.locator('[name=reuse_pet_photos]').check();await alert.locator('[name=rights]').check();await alert.locator('button[type=submit]').click();await page.waitForURL("**/#pet/*");await page.locator("#real-photo-gallery img").first().waitFor();
   await page.reload();await page.locator("#real-photo-gallery img").first().waitFor();
   await route("animal/"+petId);await page.locator('#pet-photo-gallery [data-action=delete-pet-photo]').first().click();await page.locator('#real-dialog').getByRole("button",{name:"Confirmar"}).click();await page.waitForFunction(()=>document.querySelectorAll("#pet-photo-gallery img").length===1);
   await route("pet/"+lostId);await page.locator("#real-photo-gallery img").first().waitFor();
   await page.locator('#real-photo-gallery [data-action=delete-photo]').first().click();await page.locator('#real-dialog').getByRole("button",{name:"Confirmar"}).click();await page.waitForFunction(()=>document.querySelectorAll("#real-photo-gallery img").length===1);
  });
  await run("editar foto principal: substituição persistente no feed, detalhe e cartaz",async()=>{
   for(const id of [lostId,foundId]){
    await route("editar/"+id);
    const f=page.locator("#real-occurrence-form");
    assert.equal(await f.locator("[name=visibility]").count(),0);
    await f.locator("[name=photo]").setInputFiles(path.join(__dirname,"..","assets","hex.png"));
    await f.locator("[name=rights]").check();
    await f.locator("button[type=submit]").click();
    await page.waitForURL("**/#pet/"+id);
    await page.locator("#real-photo-gallery img").first().waitFor();
    const before=(await state()).occurrencePhotos.filter(row=>row.occurrence_id===id);
    const old=before.find(row=>row.is_cover);
    assert.ok(old);
    await route("editar/"+id);
    await f.locator("[name=photo]").setInputFiles(path.join(__dirname,"..","assets","bold.png"));
    await f.locator("[name=rights]").check();
    await f.locator("button[type=submit]").click();
    await page.waitForURL("**/#pet/"+id);
    await page.reload();
    await page.locator("#real-photo-gallery img").first().waitFor();
    const after=(await state()).occurrencePhotos.filter(row=>row.occurrence_id===id);
    const cover=after.find(row=>row.is_cover);
    assert.equal(after.length,before.length);
    assert.equal(after.filter(row=>row.is_cover).length,1);
    assert.ok(cover && cover.storage_path!==old.storage_path);
    assert.ok(!after.some(row=>row.id===old.id));
    const actual=await page.evaluate(async(id)=>{
     const D=window.BPRemoteStore;
     const poster=await D.getPublicPosterData(id), covers=await D.listPublicCoverPhotos([id]);
     const img=document.querySelector("#real-photo-gallery img");
     const bytes=await (await fetch(img.src)).arrayBuffer();
     const file=await (await D.downloadPhoto(poster.photo_path)).arrayBuffer();
     return {poster:poster.photo_path,feed:covers[0].storage_path,displayMatches:Array.from(new Uint8Array(bytes)).every((b,i)=>b===new Uint8Array(file)[i])&&bytes.byteLength===file.byteLength};
    },id);
    assert.deepEqual(actual,{poster:cover.storage_path,feed:cover.storage_path,displayMatches:true});
    await route("cartaz/"+id);
    await page.locator("#bp-poster-canvas").waitFor();
   }
  });
  await run("galeria responsiva de três fotografias",async()=>{
   await route("publicar/lost");const f=page.locator("#real-occurrence-form");
   await f.locator('[name=city]').fill("Campo Grande");await f.locator('[name=region]').fill("Centro");
   await f.locator('[name=description]').fill("Registro de auditoria com três fotografias.");
   await f.locator('[name=photo]').setInputFiles(["hex.png","bold.png","gargamel.png"].map(name=>path.join(__dirname,"..","assets",name)));
   await f.locator('[name=rights]').check();await f.locator('button[type=submit]').click();
   await page.waitForURL("**/#pet/*");
   for(const width of [1440,390,320]){
    await page.setViewportSize({width,height:900});await page.reload();
    await page.locator(".bp-photo-count").getByText("1 / 3",{exact:true}).waitFor();
    const geometry=await page.locator(".bp-photo-track").evaluate(track=>({w:track.clientWidth,scroll:track.scrollWidth,slides:[...track.children].map(slide=>({x:slide.getBoundingClientRect().left,w:slide.getBoundingClientRect().width}))}));
    assert.ok(geometry.w>0 && geometry.scroll>=geometry.w*2.95);
    assert.ok(geometry.slides.every((slide,index)=>index===0||slide.x>=geometry.slides[index-1].x+geometry.slides[index-1].w-1));
    await page.getByRole("button",{name:"Próxima foto"}).click();
    await page.locator(".bp-photo-count").getByText("2 / 3",{exact:true}).waitFor();
    await page.getByRole("button",{name:"Próxima foto"}).click();
    await page.locator(".bp-photo-count").getByText("3 / 3",{exact:true}).waitFor();
    await page.getByRole("button",{name:"Foto anterior"}).click();
    await page.locator(".bp-photo-count").getByText("2 / 3",{exact:true}).waitFor();
   }
   await page.setViewportSize({width:1440,height:900});
  });
  console.log("AUDIT_RESULTS",JSON.stringify(results));console.log("BROWSER_ERRORS",JSON.stringify(errors));
  if(results.some(x=>!x.passed)||errors.length)process.exitCode=1;
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
