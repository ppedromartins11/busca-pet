/* Navegação compartilhada entre os perfis da interface conectada. */
export function renderHeaderNavigation({ logged, tutor, business, admin, moderator, localPreview, favoritesEnabled = localPreview, route, icon }) {
  const publicLinks = [["home", "Início", "home"], ["mapa", "Mapa da busca", "map"], ["services", "Rede de apoio", "pin"]];
  const personal = [["painel-tutor", "Painel e meus anúncios", "home"], ["meus-animais", "Meus animais", "paw"], ["agenda", "Agenda", "calendar"], ...(favoritesEnabled ? [["favoritos", "Favoritos", "heart"]] : [])];
  const roles = [...(business ? [["minha-empresa", "Minha empresa", "paw"]] : []), ...(admin ? [["admin", "Administração", "user"]] : moderator ? [["admin/ocorrencias", "Moderação", "user"]] : [])];
  const current = path => path.split("/")[0] === route;
  const link = ([path, label, glyph], extra = "") => '<a href="#'+path+'" class="'+extra+(current(path)?" active":"")+'" '+(current(path)?'aria-current="page"':"")+'>'+icon(glyph)+'<span>'+label+'</span></a>';
  const links = items => items.map(item => link(item)).join("");
  const dropdown = (id, label, glyph, items, active) => '<div class="nav-dropdown"><button type="button" class="nav-disclosure'+(active?" active":"")+'" data-nav-toggle aria-expanded="false" aria-controls="'+id+'">'+icon(glyph)+'<span>'+label+'</span><span class="nav-chevron">'+icon("chevron")+'</span></button><div class="nav-popover" id="'+id+'" hidden>'+items+'</div></div>';
  const account = link(["minha-conta", "Perfil e configurações", "user"]) + '<button type="button" data-nav-action="accessibility">Acessibilidade</button><button type="button" data-nav-action="logout">Sair</button>';
  const publish = tutor ? link(["publicar/lost", "Publicar", "plus"], "btn primary nav-publish") : "";
  const guest = link(["login", "Entrar", "user"]) + link(["registro", "Criar conta", "plus"], "btn primary");
  const active = personal.some(([path]) => current(path)) || ["novo-animal","animal","editar-animal","carteirinha","editar"].includes(route);
  document.querySelector("#real-nav").innerHTML = links(publicLinks) + (tutor ? dropdown("real-personal-menu", "Minha área", "paw", links(personal), active) : "") + links(roles);
  document.querySelector("#real-header-actions").innerHTML = logged ? publish + dropdown("real-account-menu", "Minha conta", "user", account, current("minha-conta")) : guest;
  document.querySelector("#real-mobile-nav").innerHTML = links(publicLinks) + (tutor ? '<span class="nav-mobile-section">Minha área</span>'+links(personal) : "") + links(roles) + '<div class="mobile-actions">'+(logged ? publish+account : guest)+'</div>';
}
export function closeDesktopMenus(restoreFocus = false) {
  for (const toggle of document.querySelectorAll(".app-header [data-nav-toggle][aria-expanded='true']")) {
    toggle.setAttribute("aria-expanded","false");
    const panel = document.getElementById(toggle.getAttribute("aria-controls"));
    if (panel) panel.hidden = true;
    if (restoreFocus) toggle.focus();
  }
}
export function handleDesktopMenuClick(event) {
  const toggle = event.target.closest("[data-nav-toggle]");
  if (toggle) {
    const open = toggle.getAttribute("aria-expanded") !== "true";
    closeDesktopMenus();
    if (open) {
      toggle.setAttribute("aria-expanded","true");
      document.getElementById(toggle.getAttribute("aria-controls")).hidden = false;
    }
    return true;
  }
  if (!event.target.closest(".nav-dropdown") || event.target.closest(".nav-popover a, [data-nav-action]")) closeDesktopMenus();
  return false;
}
