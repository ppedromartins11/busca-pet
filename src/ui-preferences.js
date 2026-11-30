import { mountVLibras, retryVLibras, vlibrasStatus } from "./vlibras-widget.js";
/* Preferências visuais locais: não participam de autenticação ou autorização. */
(() => {
  "use strict";
  const KEY = "bp.ui.preferences";
  const defaults = { theme: "system", textScale: 1, contrast: false, links: false, focus: false, reduceMotion: false };
  let preferences = read();
  let opener = null;
  const query = window.matchMedia("(prefers-color-scheme: dark)");

  function read() {
    try {
      const stored=JSON.parse(localStorage.getItem(KEY) || "{}");
      const result={...defaults};
      for(const key of ["contrast","links","focus","reduceMotion"])result[key]=stored[key]===true;
      if(["light","dark","system"].includes(stored.theme))result.theme=stored.theme;
      if(Number.isFinite(stored.textScale))result.textScale=Math.min(1.35,Math.max(.9,stored.textScale));
      return result;
    }
    catch { return { ...defaults }; }
  }
  function write() {
    try { localStorage.setItem(KEY, JSON.stringify(preferences)); } catch { /* As opções continuam válidas nesta visita. */ }
    apply();
    syncControls();
  }
  function apply() {
    const theme = preferences.theme === "system" ? (query.matches ? "dark" : "light") : preferences.theme;
    const root = document.documentElement;
    root.dataset.theme = theme;
    root.dataset.themePreference = preferences.theme;
    root.toggleAttribute("data-contrast", preferences.contrast);
    root.toggleAttribute("data-links", preferences.links);
    root.toggleAttribute("data-focus", preferences.focus);
    root.toggleAttribute("data-motion", preferences.reduceMotion);
    root.style.setProperty("--user-text-scale", String(preferences.textScale));

  }
  function option(label, description, key, checked) {
    return `<label class="accessibility-option"><span><b>${label}</b><small>${description}</small></span><input type="checkbox" data-preference="${key}" ${checked ? "checked" : ""}></label>`;
  }
  function render() {
    const dialog = document.querySelector("#accessibility-dialog");
    if (!dialog) return;
    dialog.innerHTML = `<form method="dialog" class="accessibility-panel"><div class="dialog-heading"><div><h2 id="accessibility-title">Acessibilidade</h2><p>Personalize a leitura e a navegação neste dispositivo.</p></div><button class="plain icon-button" value="cancel" aria-label="Fechar painel de acessibilidade">×</button></div><fieldset><legend>Tema</legend><label>Escolha de cor<select class="control" data-preference="theme"><option value="system" ${preferences.theme === "system" ? "selected" : ""}>Automático (sistema)</option><option value="light" ${preferences.theme === "light" ? "selected" : ""}>Claro</option><option value="dark" ${preferences.theme === "dark" ? "selected" : ""}>Escuro</option></select></label></fieldset><fieldset><legend>Tamanho do texto</legend><div class="accessibility-actions"><button type="button" class="btn secondary small" data-text-scale="-0.1">Diminuir</button><output aria-live="polite">${Math.round(preferences.textScale * 100)}%</output><button type="button" class="btn secondary small" data-text-scale="0.1">Aumentar</button><button type="button" class="plain" data-text-scale="reset">Padrão</button></div></fieldset><fieldset><legend>Leitura e foco</legend>${option("Alto contraste", "Aumenta a distinção entre texto, controles e superfícies.", "contrast", preferences.contrast)}${option("Destacar links", "Sublinha links para facilitar sua identificação.", "links", preferences.links)}${option("Foco reforçado", "Amplia o indicador para navegação por teclado.", "focus", preferences.focus)}${option("Reduzir animações", "Diminui movimentos e transições da interface.", "reduceMotion", preferences.reduceMotion)}</fieldset><fieldset><legend>VLibras</legend><p>O tradutor oficial está disponível no lado direito, fechado até você abrir. O serviço externo pode processar o texto selecionado para tradução.</p><p id="bp-libras-status" class="hint" role="status">${vlibrasStatus()}</p><button type="button" class="btn secondary small" data-libras-retry>Tentar carregar VLibras</button><p><a href="https://www.gov.br/governodigital/pt-br/acessibilidade-e-usuario/vlibras" target="_blank" rel="noopener noreferrer">Informações oficiais</a></p></fieldset><div class="actions"><button type="button" class="btn secondary" data-preference-reset>Restaurar preferências</button><button class="btn primary" value="cancel">Concluir</button></div></form>`;
  }
  function syncControls() {
    const dialog=document.querySelector("#accessibility-dialog");
    if(!dialog)return;
    for(const control of dialog.querySelectorAll("[data-preference]")){
      const value=preferences[control.dataset.preference];
      if(control.type==="checkbox")control.checked=value;else control.value=value;
    }
    dialog.querySelector("output").textContent=Math.round(preferences.textScale*100)+"%";
    dialog.querySelector("#bp-libras-status").textContent=vlibrasStatus();
  }
  function mount() {
    if(document.querySelector("#accessibility-dialog"))return;
    document.body.insertAdjacentHTML("beforeend", `<button class="accessibility-trigger" type="button" aria-haspopup="dialog" aria-controls="accessibility-dialog" aria-label="Abrir opções de acessibilidade">A<span aria-hidden="true">↗</span></button><dialog id="accessibility-dialog" aria-labelledby="accessibility-title"></dialog>`);
    render();
    const dialog = document.querySelector("#accessibility-dialog");
    const trigger = document.querySelector(".accessibility-trigger");
    const realHeader = document.querySelector(".app-shell.real-app .app-header");
    if (realHeader) realHeader.insertBefore(trigger, realHeader.querySelector(".mobile-nav"));
    trigger.addEventListener("click", () => { opener = trigger; syncControls(); dialog.showModal(); dialog.querySelector("select")?.focus(); });
    dialog.addEventListener("close", () => opener?.focus());
    dialog.addEventListener("change", (event) => {
      const key = event.target.dataset.preference;
      if (!key) return;
      preferences[key] = event.target.type === "checkbox" ? event.target.checked : event.target.value;
      write();
    });
    dialog.addEventListener("click", (event) => {
      const delta = event.target.dataset.textScale;
      if (delta) {
        preferences.textScale = delta === "reset" ? 1 : Math.min(1.35, Math.max(0.9, Math.round((preferences.textScale + Number(delta)) * 100) / 100));
        write();
      }
      if (event.target.matches("[data-libras-retry]")) retryVLibras();
      if (event.target.matches("[data-preference-reset]")) { preferences = { ...defaults }; write(); }
    });
    query.addEventListener("change", () => { if (preferences.theme === "system") apply(); });
    mountVLibras();
  }
  apply();
  window.BPUIPreferences = Object.freeze({ mount, get: () => ({ ...preferences }) });
})();
