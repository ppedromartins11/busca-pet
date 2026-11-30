/* Integração oficial VLibras v7: inicialização automática, sem abrir o tradutor.
 * O recurso externo nunca participa da navegação ou do armazenamento do BuscaPet. */
const SCRIPT = "https://vlibras.gov.br/app/vlibras-plugin.js";
let mounted = false, loading = false, ready = false, timer, attempts = 0;
function status(message) {
  const label=document.querySelector("#bp-libras-status");
  if(label)label.textContent=message;
}
function showFallback(message) {
  const fallback=document.querySelector("#bp-libras-fallback");
  if(fallback)fallback.hidden=false;
  status(message);
}
function checkReady() {
  const button=window.VLibrasWidget?.initBtn;
  if(!button || !button.isConnected) return false;
  ready=true;loading=false;clearTimeout(timer);
  document.querySelector("#bp-libras-fallback").hidden=true;
  status("VLibras disponível no lado direito da tela.");
  return true;
}
function load() {
  if(ready || loading || checkReady())return;
  loading=true;attempts++;
  status("Carregando VLibras…");
  const old=document.querySelector("#vlibras-script");
  if(old)old.remove();
  const script=document.createElement("script");
  script.id="vlibras-script";
  script.src=SCRIPT;
  script.async=true;
  const fail=()=>{
    if(ready)return;
    loading=false;clearTimeout(timer);
    showFallback("VLibras indisponível no momento. Tente novamente ou consulte o site oficial.");
  };
  script.addEventListener("error",fail,{once:true});
  script.addEventListener("load",()=>{
    // O script oficial inicializa sozinho. Não chamar o construtor duas vezes.
    clearTimeout(timer);
    let ticks=0;
    const check=()=>{
      if(checkReady())return;
      if(++ticks>=60){fail();return;}
      timer=setTimeout(check,250);
    };
    check();
  },{once:true});
  timer=setTimeout(fail,20000);
  document.head.append(script);
}
export function mountVLibras() {
  if(mounted)return;mounted=true;
  document.body.insertAdjacentHTML("beforeend",
    '<div id="bp-libras-fallback" class="bp-libras-fallback"><a href="https://www.gov.br/governodigital/pt-br/acessibilidade-e-usuario/vlibras" target="_blank" rel="noopener noreferrer" aria-label="VLibras: informações no site oficial" title="VLibras — informações e acesso oficial"><svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M7 13V6a1.5 1.5 0 0 1 3 0v5-7a1.5 1.5 0 0 1 3 0v7-5a1.5 1.5 0 0 1 3 0v7-3a1.5 1.5 0 0 1 3 0v6a6 6 0 0 1-6 6h-1c-2.4 0-4-1.2-5.5-3.5L3 14a1.6 1.6 0 0 1 2.5-2Z"/></svg><span>Libras</span></a></div>');
  load();
}
export function retryVLibras() {
  if(checkReady())return;
  if(loading){status("Carregando VLibras…");return;}
  // Um script carregado pode inicializar tardiamente: não duplicar sua execução.
  if(document.querySelector("#vlibras-script") && window.VLibrasWidget){
    status("VLibras ainda está inicializando. Recarregue a página se necessário.");return;
  }
  load();
}
export function vlibrasStatus() {
  return ready?"VLibras disponível no lado direito da tela.":loading?"Carregando VLibras…":attempts?"VLibras indisponível. Tente novamente ou consulte o site oficial.":"VLibras será carregado automaticamente.";
}
