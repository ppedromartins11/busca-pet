/* Componentes de conta e apresentação de alertas: funções sem estado de navegação. */
import { normalizeSearch } from "./text-search.js";
import { ORIGINAL_LIMIT_LABEL, isAcceptedPhoto } from "./photo-preparation.js";

export function rewardLabel(cents) {
  return Number.isSafeInteger(cents) && cents > 0 && cents <= 100000000
    ? (cents/100).toLocaleString("pt-BR",{style:"currency",currency:"BRL"}) : "";
}
export function rewardMarkup(item, {esc,icon}) {
  const label=item.type === "found" || (item.status && item.status !== "active") ? "" : rewardLabel(item.reward_cents);
  return label ? '<p class="bp-reward">'+icon("reward")+'<span>Recompensa informada <strong>'+esc(label)+'</strong></span></p>' : "";
}
export function favoriteButton(id, saved, {esc,icon}, card=false) {
  const label=saved?"Remover dos favoritos":"Salvar nos favoritos";
  return '<button type="button" class="'+(card?"fav bp-favorite":"btn secondary bp-favorite-detail")+'" data-action="toggle-favorite" data-id="'+esc(id)+'" aria-label="'+label+'" aria-pressed="'+String(saved)+'" title="'+label+'">'+icon("heart")+(card?"":'<span>'+label+'</span>')+'</button>';
}
const AVATAR = /^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/;
const ACCOUNT_LABELS = {administrador:"Administrador",moderador:"Moderador",parceiro:"Empresa",colaborador:"Colaborador"};
const PREFERENCES = [["none","Não informada"],["email","E-mail"],["whatsapp","WhatsApp"]];

/* Mesmo perfil nos dois modos; "local" só muda os textos sobre onde os dados ficam. */
export function accountMarkup(current,profile,{esc,icon,local}) {
  const photo=typeof profile.avatar==="string" && profile.avatar.length<=160000 && AVATAR.test(profile.avatar);
  const role=ACCOUNT_LABELS[current.activeRole] || "Tutor";
  const options=PREFERENCES.map(([value,label])=>`<option value="${value}" ${profile.contactPreference===value?"selected":""}>${label}</option>`).join("");
  const removal=local
    ? "Excluir sua conta remove seus animais, alertas, fotos e registros vinculados neste navegador. Não afeta outras contas, exceto registros ligados aos alertas removidos."
    : "Excluir sua conta remove seu acesso, perfil, animais, alertas, avistamentos e favoritos. As fotos deixam de ser exibidas. Denúncias que você enviou sobre alertas de outras pessoas permanecem sem sua identificação.";
  const deletion=profile.canDelete
    ? `<form class="form" id="real-delete-local-account"><p>${removal}</p><label>Confirme sua senha<input class="control" type="password" name="password" autocomplete="current-password" required></label><label class="check-label"><input type="checkbox" name="confirmDelete" required> Entendo que a exclusão é definitiva.</label><p class="form-error" role="alert"></p><button class="btn danger" type="submit">Excluir minha conta</button></form>`
    : `<p class="hint">${local ? "Esta conta é preconfigurada e não permite exclusão individual." : "Contas de moderação não podem ser excluídas por aqui, para preservar a auditoria."}</p>`;
  return `<section class="bp-profile-heading"><div class="bp-avatar">${photo?`<img src="${esc(profile.avatar)}" alt="Foto do perfil">`:icon("user")}</div><div><h2>${esc(profile.name)}</h2><p>${esc(current.email)}</p><span class="tag">${role}</span></div></section>
    <form class="form" id="real-local-profile-form"><label>Nome completo<input class="control" name="name" minlength="2" maxlength="80" autocomplete="name" required value="${esc(profile.name)}"></label>
    <label>Telefone com DDD (opcional)<input class="control" type="tel" name="phone" maxlength="30" autocomplete="tel" value="${esc(profile.phone||"")}"></label>
    <label>Preferência de contato<select class="control" name="contactPreference">${options}</select></label>
    <label>Foto de perfil (opcional)<input type="file" name="avatar" accept="image/jpeg,image/png,image/webp"></label>
    ${photo?'<label class="check-label"><input type="checkbox" name="removeAvatar"> Remover foto atual</label>':""}
    <p class="hint">${local?"Dados privados deste navegador.":"Somente você vê estes dados."} O telefone não é publicado automaticamente nos alertas.</p><p class="form-error" role="alert"></p><button class="btn primary" type="submit">Salvar perfil</button></form>
    <div class="actions"><a class="btn secondary" href="#favoritos">${icon("heart")} Meus favoritos</a>${local && current.activeRole==="parceiro"?'<a class="btn secondary" href="#minha-empresa">Gerenciar minha empresa</a>':""}${local?"":'<a class="btn secondary" href="#esqueci-senha">Trocar senha por e-mail</a>'}<button class="btn secondary" data-action="logout">Sair</button></div>
    <section class="bp-account-danger"><h2>${local?"Gerenciar dados locais":"Excluir conta"}</h2>${deletion}${local?'<button class="btn danger" data-action="clear-local-preview">Apagar dados deste dispositivo</button>':""}</section>`;
}
export async function prepareAvatar(file) {
  if (!isAcceptedPhoto(file)) throw Error(`Use JPEG, PNG ou WebP de até ${ORIGINAL_LIMIT_LABEL}.`);
  const source=URL.createObjectURL(file);
  try {
    const image=new Image();
    image.src=source;
    await image.decode();
    const size=Math.min(image.naturalWidth,image.naturalHeight);
    if(!size)throw Error("Foto inválida.");
    const canvas=document.createElement("canvas");canvas.width=256;canvas.height=256;
    const ctx=canvas.getContext("2d");ctx.fillStyle="#fff";ctx.fillRect(0,0,256,256);
    ctx.drawImage(image,(image.naturalWidth-size)/2,(image.naturalHeight-size)/2,size,size,0,0,256,256);
    let result=canvas.toDataURL("image/jpeg",.82);
    if(result.length>160000)result=canvas.toDataURL("image/jpeg",.55);
    if(result.length>160000)throw Error("Foto muito grande. Escolha outra.");
    return result;
  } catch(error){throw Error("Não foi possível preparar a foto. Escolha uma imagem válida.");}
  finally {URL.revokeObjectURL(source);}
}

const statusLabel = (item, states) => item.type === "found" && item.status === "active"
  ? "Aguardando responsável" : states[item.status] || "Situação indisponível";

/** Texto único da busca, tanto ao montar a lista quanto ao filtrar enquanto se digita. */
export function alertSearchText(item, { types, states }) {
  return normalizeSearch([types[item.type] || "Alerta da comunidade", statusLabel(item, states),
    item.city, item.region, item.public_reference, item.description].filter(Boolean).join(" "));
}

export function renderAlertCard(item,{types,states,esc,icon,fmtDate,url,localPreview,favoriteIds,favoritesEnabled = localPreview}) {
    const type = types[item.type] || "Alerta da comunidade";
    const status = statusLabel(item, states);
    const location = [item.region, item.city].filter(Boolean).join(", ") || "Região não informada";
    return `<article class="pet occurrence-card" data-occurrence-card data-search="${esc(alertSearchText(item, { types, states }))}"><div class="photo" data-alert-photo="${esc(item.id)}" aria-busy="true"><span class="photo-placeholder">${icon("paw")}<small>Carregando foto autorizada</small></span></div><div class="pet-body"><div class="card-tags"><span class="tag ${item.type === "found" ? "found" : ""}">${esc(type)}</span><span class="tag occurrence-status">${esc(status)}</span></div><p class="card-kicker">Alerta da comunidade</p><h3>${esc(type)} <span>em ${esc(item.city || "região informada")}</span></h3><p class="pet-description">${esc(item.description || "Sem descrição pública adicional.")}</p><p class="pet-location">${icon("pin")} ${esc(location)}<span>Localização aproximada</span></p>${item.public_reference ? `<p class="card-reference">${esc(item.public_reference)}</p>` : ""}${rewardMarkup(item,{esc,icon})}<div class="card-bottom"><span>${item.type === "found" ? "Encontrado em" : "Visto em"}</span><time datetime="${esc(item.last_seen_at || "")}">${fmtDate(item.last_seen_at)}</time></div><div class="card-footer"><span>Detalhes e avistamentos</span><b aria-hidden="true">Ver alerta →</b></div></div><a class="card-link" href="${url("pet", item.id)}" aria-label="Ver ${esc(type).toLocaleLowerCase("pt-BR")} em ${esc(location)}"></a>${favoritesEnabled && item.visibility === "public" ? favoriteButton(item.id,favoriteIds.has(item.id),{esc,icon},true) : ""}</article>`;
  }
