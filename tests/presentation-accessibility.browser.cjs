const { chromium }=require("playwright-core");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const base=process.env.BASE_URL||"http://127.0.0.1:5186";
const dir=process.env.PRESENTATION_SCREENSHOT_DIR||"artifacts/telas";
const seed="20000000-0000-4000-8000-000000000001";
const audit=[];
const serious=[];
const mock=String.raw`(() => {
 const host=document.createElement("div");
 host.id="vlibras-test-host";host.style.cssText="position:fixed;right:4px;top:50%;z-index:36;transform:translateY(-50%)";
 const shadow=host.attachShadow({mode:"open"});
 const button=document.createElement("button");
 button.textContent="Libras";button.setAttribute("aria-label","Abrir VLibras");button.style.cssText="width:44px;height:44px;background:#1351b4;color:white;border:0;border-radius:8px";
 const panel=document.createElement("div");panel.hidden=true;panel.textContent="Tradutor simulado para teste";panel.setAttribute("role","region");panel.setAttribute("aria-label","Tradutor VLibras");
 button.addEventListener("click",()=>{panel.hidden=!panel.hidden;});
 shadow.append(button,panel);document.body.append(host);window.VLibrasWidget={initBtn:button};
})();`;
async function visit(page,route){
 await page.goto(base+"/#"+route);
 await page.waitForFunction(()=>{const h=document.querySelector("#real-screen h1");return h&&!/^(Carregando|Não foi possível carregar)$/.test(h.textContent.trim());});
}
async function layout(page,label){
 const result=await page.evaluate(()=>{
   const w=innerWidth;
   const header=document.querySelector(".app-header").getBoundingClientRect();
   const nav=[...document.querySelectorAll(".app-header a,.app-header button")].filter(e=>e.getClientRects().length).map(e=>({name:e.textContent.trim()||e.getAttribute("aria-label"),r:e.getBoundingClientRect()}));
   const out=nav.filter(e=>e.r.left<-1||e.r.right>w+1).map(e=>e.name);
   const page=document.querySelector("#real-screen .page");
   const pw=page?.getBoundingClientRect().width||0;
   const ids=[...document.querySelectorAll("#main-content [id]")].map(e=>e.id);
   return {width:w,scroll:document.documentElement.scrollWidth,headerRight:header.right,navOutside:out,pageWidth:pw,duplicateIds:ids.filter((id,i)=>ids.indexOf(id)!==i),main:document.querySelectorAll('[role="main"]').length};
 });
 assert.ok(result.scroll<=result.width+1,label+" overflow "+JSON.stringify(result));
 assert.deepEqual(result.navOutside,[],label+" nav fora");
 assert.deepEqual(result.duplicateIds,[],label+" IDs duplicados");
 assert.equal(result.main,1,label+" landmark principal");
 assert.ok(result.pageWidth<=Math.min(result.width,1600)+1,label+" largura excessiva");
}
async function runAxe(page,label){
 if(!process.env.AXE_SOURCE)return;
 await page.addScriptTag({path:process.env.AXE_SOURCE});
 const result=await page.evaluate(async()=>window.axe.run("#main-content",{runOnly:{type:"rule",values:["button-name","link-name","label","aria-valid-attr-value","aria-required-attr","duplicate-id-aria","color-contrast","image-alt","heading-order","select-name"]}}));
 const rows=result.violations.map(v=>({id:v.id,impact:v.impact,nodes:v.nodes.map(n=>({target:n.target,summary:n.failureSummary})).slice(0,12)}));
 audit.push({label,violations:rows});
 for(const v of rows) if(v.id!=="color-contrast"&&v.id!=="heading-order")serious.push({label,...v});
}
async function login(page,email){
 await visit(page,"login");
 await page.locator('#real-login [name="email"]').fill(email);
 await page.locator('#real-login [name="password"]').fill("BuscaPet@2026");
 await page.locator('#real-login button[type="submit"]').click();
 await page.getByRole("heading",{name:email.startsWith("admin")?"Administração":"Minha área",exact:true}).waitFor();
}
(async()=>{
 const chrome=process.env.CHROME_PATH||["/usr/bin/google-chrome","/usr/bin/chromium","/usr/bin/chromium-browser"].find(candidate=>fs.existsSync(candidate));
 const browser=await chromium.launch({headless:true,...(chrome?{executablePath:chrome}:{})});
 try{
 for(const [width,height] of [[320,568],[390,844],[768,1024],[1024,768],[1200,800],[1366,768],[1920,1080],[3440,1440]]){
   const ctx=await browser.newContext({viewport:{width,height}});
   await ctx.addInitScript(()=>{if(!localStorage.getItem("bp.ui.preferences"))localStorage.setItem("bp.ui.preferences",JSON.stringify({theme:"light",vlibras:false}));});
   await ctx.route("https://vlibras.gov.br/app/vlibras-plugin.js",r=>r.fulfill({contentType:"application/javascript",body:mock}));
   await ctx.route("https://*.supabase.co/**",r=>{throw Error("Consulta remota inesperada");});
   await ctx.route("https://*.tile.openstreetmap.org/**",r=>r.abort());
   await ctx.route("https://overpass-api.de/**",r=>r.abort());
   const page=await ctx.newPage(), errors=[];
   page.on("pageerror",e=>errors.push(e.message));
   try{
     await visit(page,"home");
     await page.locator("#vlibras-test-host button").waitFor();
     await page.locator("#bp-libras-fallback").waitFor({state:"hidden"});
     assert.equal(await page.locator("#vlibras-test-host [role=region]").isVisible(),false,"tradutor deve iniciar fechado");
     const rect=await page.locator("#vlibras-test-host button").boundingBox();
     assert.ok(rect.x+rect.width<=width&&rect.x>=width-60);
     await page.locator("#vlibras-test-host button").click();
     assert.equal(await page.locator("#vlibras-test-host [role=region]").isVisible(),true);
     await page.locator("#vlibras-test-host button").click();
     const href=await page.evaluate(()=>location.hash);
     await page.locator(".skip-link").focus();await page.keyboard.press("Enter");
     assert.equal(await page.evaluate(()=>location.hash),href,"skip link não deve trocar a rota");
     assert.equal(await page.evaluate(()=>document.activeElement.tagName),"H1");
     await layout(page,"home "+width);
     if([390,1366].includes(width))await runAxe(page,"home "+width);
     const trigger=page.locator(".accessibility-trigger");
     await trigger.click();
     const dialog=page.locator("#accessibility-dialog");
     await dialog.getByRole("button",{name:"Aumentar"}).click();
     assert.equal(await dialog.locator("output").innerText(),"110%");
     assert.equal(await page.evaluate(()=>document.activeElement.dataset.textScale),"0.1");
     for(let i=0;i<3;i++)await dialog.getByRole("button",{name:"Aumentar"}).click();
     assert.equal(await dialog.locator("output").innerText(),"135%");
     await dialog.locator('[data-preference="theme"]').selectOption("dark");
     await dialog.locator('[data-preference="contrast"]').check();
     await dialog.locator('[data-preference="focus"]').check();
     await dialog.locator('[data-preference="reduceMotion"]').check();
     await page.keyboard.press("Escape");
     assert.equal(await trigger.evaluate(e=>e===document.activeElement),true);
     assert.equal(await page.evaluate(()=>document.documentElement.dataset.theme),"dark");
     await layout(page,"home ampliada "+width);
     await page.reload();
     await page.waitForFunction(()=>document.querySelector("#real-screen h1")&&document.documentElement.dataset.theme==="dark");
     assert.equal(await page.evaluate(()=>document.documentElement.style.getPropertyValue("--user-text-scale")),"1.35");
     if([390,1366].includes(width))await runAxe(page,"home contraste "+width);
     await page.screenshot({path:path.join(dir,"home-contraste-"+width+".png"),fullPage:true});
     await trigger.click();await dialog.getByRole("button",{name:"Restaurar preferências"}).click();
     await page.keyboard.press("Escape");
     await visit(page,"login");
     if([390,1366].includes(width))await runAxe(page,"login "+width);
     await login(page,"tutor@buscapet.test");
     for(const route of ["painel-tutor","minha-conta","favoritos","meus-animais","novo-animal","publicar/lost","publicar/found","agenda","pet/"+seed]){
       await visit(page,route);await layout(page,route+" "+width);
       if(route==="minha-conta"&&[390,1366].includes(width))await runAxe(page,route+" "+width);
     }
     assert.equal(await page.locator("#vlibras-test-host").count(),1,"widget único após navegação");
     await visit(page,"minha-conta");await page.locator('[data-action="logout"]').first().click();
     await login(page,"admin@buscapet.test");
     for(const route of ["admin","admin/usuarios","admin/ocorrencias","admin/denuncias","admin/empresas"]){await visit(page,route);await layout(page,route+" "+width);}
     if([390,1366].includes(width))await runAxe(page,"admin "+width);
     assert.deepEqual(errors,[]);
     console.log("Accessibility/layout passed "+width+"x"+height);
   }finally{await ctx.close();}
 }
 // Serviço externo indisponível: aplicativo e fallback continuam utilizáveis.
 const ctx=await browser.newContext({viewport:{width:390,height:844}});
 await ctx.route("https://vlibras.gov.br/**",r=>r.abort());
 const p=await ctx.newPage();await visit(p,"home");await p.locator("#bp-libras-fallback a").waitFor();
 await p.locator(".accessibility-trigger").click();
 await p.locator("#bp-libras-status").filter({hasText:"indisponível"}).waitFor();
 await p.getByRole("button",{name:"Tentar carregar VLibras"}).click();
 await p.keyboard.press("Escape");
 await visit(p,"login");await p.locator("#real-login").waitFor();
 await ctx.close();
 // Validação real do fornecedor: não impede a aplicação se a rede de CI bloquear o serviço.
 const vendor=await browser.newContext({viewport:{width:390,height:844}});
 const v=await vendor.newPage();await visit(v,"home");
 try{
   await v.waitForFunction(()=>!!window.VLibrasWidget?.initBtn?.isConnected,undefined,{timeout:18000});
   const state=await v.evaluate(()=>({connected:window.VLibrasWidget.initBtn.isConnected,rect:window.VLibrasWidget.initBtn.getBoundingClientRect().toJSON()}));
   assert.ok(state.connected&&state.rect.width>0&&state.rect.right<=391);
   await v.locator("#bp-libras-fallback").waitFor({state:"hidden"});
   console.log("VLibras official button loaded:",JSON.stringify(state));
 }catch(e){console.log("VLibras external service not confirmed in CI:",e.message.split("\n")[0]);}
 await vendor.close();
 }finally{
   fs.mkdirSync(dir,{recursive:true});
   fs.writeFileSync(path.join(dir,"accessibility-audit.json"),JSON.stringify(audit,null,2));
   console.log("Accessibility audit:",JSON.stringify(audit));
   await browser.close();
 }
 assert.deepEqual(serious,[],"Axe: problemas de nome, rótulo, atributos ou estrutura");
})().catch(e=>{console.error(e);process.exitCode=1;});
