/* Interface conectada: dados reais via publishable key, Auth e RLS. */
import { createSearchMap, createPointPicker, MAP_CATEGORY_META } from "./search-map.js";
import hexPhotoUrl from "../assets/hero.webp";
import { localServices, mapUrl, nearbyMapUrl, findNearbyServices } from "./nearby-services.js";
import { drawPoster } from "./pet-poster.js";
import { createAlertPhotoLoader } from "./alert-photo-loader.js";
import { renderHeaderNavigation, closeDesktopMenus, handleDesktopMenuClick } from "./header-navigation.js";
import { rewardMarkup, favoriteButton, accountMarkup, prepareAvatar, renderAlertCard } from "./account-views.js";
import { connectedLegal, legalMarkup } from "./connected-legal.js";

(() => {
  "use strict";
  const A = window.BPAuth;
  const D = window.BPRemoteStore;
  const localPreview = Boolean(window.BPLocalPreview?.active);
  const tutorCare = typeof D.getPetCard === "function" && typeof D.listCareEvents === "function";
  const favoritesEnabled = typeof D.listFavoriteIds === "function" && typeof D.setFavorite === "function";
  const assessmentMode = Boolean(window.BPLocalPreview?.assessmentMode);
  const returnKey = assessmentMode ? "bp.real.evaluation.returnTo" : "bp.real.returnTo";
  const Drafts = window.BPDrafts;
  const { escape: esc, icon, fmtDate, empty } = window.BPViews;
  const root = document.querySelector("#main-content");
  const species = { dog: "Cão", cat: "Gato", other: "Outro" };
  const states = { active: "Em busca", located: "Localizado", reunited: "Reunido", closed: "Encerrado" };
  const types = { lost: "Animal desaparecido", found: "Animal encontrado" };
  const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const protectedRoutes = new Set(["favoritos", "minha-conta", "minha-empresa", "agenda", "carteirinha", "meus-animais", "novo-animal", "animal", "editar-animal", "publicar", "editar", "painel-tutor", "avistamento", "denunciar", "admin"]);
  let generation = 0;
  let renderedHash = "", renderedOwner = "", returningPet = null;
  const routeDrafts = new Map();
  const completedForms = new WeakSet();
  const dirtyForms = new WeakSet();
  const currentHash = () => location.hash || "#home";
  const authRoute = hash => /^#(?:login|registro|cadastro-empresa|esqueci-senha|redefinir-senha|verificar-email)(?:[/?]|$)/.test(hash);
  const safeHash = hash => typeof hash === "string" && /^#[a-z-]+(?:\/[a-z0-9-]+){0,2}(?:\?from=[a-z-]+)?$/i.test(hash);
  function rememberScreen() {
    if (!renderedHash || renderedOwner !== (user()?.id || "guest")) return;
    const forms = [...document.querySelectorAll("#real-screen form[id]")].filter(form => !completedForms.has(form) && !form.hasAttribute("aria-busy") && dirtyForms.has(form));
    const records = forms.map(form => ({
      id: form.id,
      fields: [...form.elements].filter(field => field.name && !field.disabled && !["submit","button","hidden","reset"].includes(field.type)
        && !/password|senha|recovery_code/i.test(field.name)).map(field => ({
          name: field.name, type: field.type,
          value: field.type === "file" ? [...(field.files || [])] : field.type === "checkbox" || field.type === "radio" ? field.checked : field.value,
        })),
    }));
    if (!records.length) return;
    routeDrafts.delete(renderedHash);
    routeDrafts.set(renderedHash, { owner: renderedOwner, records, scroll: window.scrollY,
      hasMap: Boolean(pointPicker), point: selectedPoint ? {...selectedPoint} : null, removePoint: removeExistingPoint });
    while (routeDrafts.size > 8) routeDrafts.delete(routeDrafts.keys().next().value);
  }
  function restoreScreen(hash) {
    const saved = routeDrafts.get(hash);
    if (!saved || saved.owner !== (user()?.id || "guest")) return;
    routeDrafts.delete(hash);
    let restored = false;
    for (const record of saved.records) {
      const form = document.getElementById(record.id);
      if (!form || !form.matches("#real-screen form")) continue;
      if (saved.hasMap && form.querySelector(".geo-picker")) {
        const kind = record.id === "real-sighting-form" ? "sighting" : "occurrence";
        pointPicker?.destroy();
        mountPointPicker(kind, null, saved.point);
        removeExistingPoint = saved.removePoint;
      }
      for (const entry of record.fields) {
        const field = form.elements.namedItem(entry.name);
        if (!field || field.disabled || field.type !== entry.type) continue;
        if (entry.type === "file") {
          if (!entry.value.length) continue;
          try {
            const transfer = new DataTransfer();
            for (const file of entry.value) transfer.items.add(file);
            field.files = transfer.files;
            field.dispatchEvent(new Event("change", {bubbles:true}));
          } catch { message("Seu preenchimento foi recuperado. Selecione novamente as fotografias."); }
        } else if (entry.type === "checkbox" || entry.type === "radio") field.checked = entry.value;
        else field.value = entry.value;
      }
      dirtyForms.add(form);
      restored = true;
    }
    if (restored) requestAnimationFrame(() => { if (currentHash() === hash) window.scrollTo(0, saved.scroll); });
  }
  function followLink(hash) {
    if (!safeHash(hash) || currentHash() === hash) return;
    history.pushState({bpBack:currentHash()}, "", hash);
    void render();
  }
  function backFromLink(fallback) {
    const previous = history.state?.bpBack;
    if (safeHash(previous) && previous !== currentHash()
        && (!authRoute(previous) || authRoute(currentHash()))
        && (previous === fallback || ["#home", "#meus-animais"].includes(fallback) || (fallback==="#admin/ocorrencias" && /^#admin\/(?:denuncias|moderacao)(?:\/|$)/.test(previous)))) {
      history.back();
    } else followLink(fallback);
  }
  function showLegal(route, link, push = true) {
    const dialog = document.querySelector("#real-dialog");
    const doc = localPreview ? null : connectedLegal(route);
    const info = doc ? [doc.title, doc.intro] : legalContent(route);
    if (!info || dialog.open) return;
    if (push) history.pushState({...history.state,bpLegal:route}, "", currentHash());
    lastDialogFocus = link || document.activeElement;
    dialog.setAttribute("aria-labelledby", "legal-dialog-title");
    dialog.innerHTML = `<h2 id="legal-dialog-title">${esc(info[0])}</h2><p>${esc(info[1])}</p>${doc ? legalMarkup(doc, esc, 3) : ""}<div class="actions"><button class="btn primary" type="button" data-action="close-dialog">Voltar</button></div>`;
    dialog.showModal();
    dialog.querySelector("button")?.focus({ preventScroll: true });
    dialog.scrollTop = 0;
  }
  let favoriteIds = new Set();
  let filters = { query: "", type: "", status: "" };
  let homeFocusTarget = "";
  let photos = [];
  let lastDialogFocus = null;
  let notice = "";
  let verificationEmail = "";
  // O SDK pode limpar o fragmento durante a inicialização; só o indicador de erro é usado.
  const callbackFailed = /[#&]error(?:_code)?=/.test(location.hash);
  let messageTimer;
  let mapController = null;
  let pointPicker = null;
  let selectedPoint = null;
  let removeExistingPoint = false;
  let mapFilters = { "last-known": true, sighting: true, support: true, partner: true };
  let mapPoints = [];
  let mapOccurrenceId = "";
  let mapQueryGeneration = 0;
  const adminDirectory = { query: "", status: "", role: "", order: "newest", page: 1, pageSize: 20, request: 0, searchTimer: null };
  const adminOccurrences = { query: "", type: "", status: "", visibility: "", createdFrom: "", createdTo: "", page: 1, pageSize: 20, request: 0, searchTimer: null };
  const reportCategories = Object.freeze({
    false_misleading: "Informação falsa ou enganosa",
    suspected_fraud: "Suspeita de golpe ou fraude",
    inappropriate_content: "Fotografia ou conteúdo inadequado",
    duplicate_occurrence: "Ocorrência duplicada",
    misuse_of_information: "Uso indevido de informações",
    other: "Outro motivo",
  });
  const reportStatuses = Object.freeze({ open: "Aberta", in_review: "Em análise", resolved: "Resolvida", dismissed: "Descartada" });
  const adminReports = { query: "", status: "", category: "", createdFrom: "", createdTo: "", order: "newest", page: 1, pageSize: 20, request: 0, searchTimer: null };
  const adminModeration = { query: "", kind: "all", status: "pending", order: "priority", createdFrom: "", createdTo: "", page: 1, pageSize: 20, request: 0, searchTimer: null };

  const url = (route, id) => `#${route}${id ? `/${encodeURIComponent(id)}` : ""}`;
  const user = () => A.getCurrentUser();
  const nowLocal = () => {
    const d = new Date();
    d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
    return d.toISOString().slice(0, 16);
  };
  const draftMarkup = () => '<p class="hint draft-status" role="status" aria-live="polite"></p><button class="btn plain small" type="button" data-action="discard-draft">Descartar rascunho</button>';
  function enableDraft(form, formType, recordId, fields, serverUpdatedAt = null) {
    if (!form || !user()?.id || !Drafts) return { restored: false };
    form.dataset.draftType = formType;
    form.dataset.draftId = recordId || "new";
    let status = form.querySelector(".draft-status");
    if (!status) {
      form.querySelector(".form-error")?.insertAdjacentHTML("afterend", draftMarkup());
      status = form.querySelector(".draft-status");
    }
    return Drafts.attach(form, {
      userId: user().id, formType, recordId: recordId || "new", fields, serverUpdatedAt,
      onStatus: (text) => {
        if (!status) return;
        status.textContent = text.startsWith("Os dados") && status.textContent
          ? `${status.textContent} ${text}` : text;
      },
    });
  }
  function clearFormDraft(form) {
    if (form?.dataset.draftType && user()?.id)
      Drafts?.clear(user().id, form.dataset.draftType, form.dataset.draftId || "new");
  }
  async function preparePhoto(file) {
    const allowed = ["image/jpeg", "image/png", "image/webp"];
    if (!allowed.includes(file.type) || !file.size || file.size > 5 * 1024 * 1024)
      throw Error("Escolha uma imagem JPEG, PNG ou WebP de até 5 MiB.");
    const source = URL.createObjectURL(file);
    try {
      const picture = new Image();
      await new Promise((resolve, reject) => {
        picture.onload = resolve;
        picture.onerror = () => reject(Error("Não foi possível ler a imagem."));
        picture.src = source;
      });
      if (!picture.naturalWidth || !picture.naturalHeight || picture.naturalWidth * picture.naturalHeight > 40_000_000)
        throw Error("A imagem tem dimensões inválidas ou grandes demais.");
      const scale = Math.min(1, 1600 / Math.max(picture.naturalWidth, picture.naturalHeight));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(picture.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(picture.naturalHeight * scale));
      const context = canvas.getContext("2d");
      if (!context) throw Error("Não foi possível preparar a imagem.");
      context.drawImage(picture, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise((resolve) => canvas.toBlob(resolve, file.type, 0.85));
      if (!blob || blob.type !== file.type || !blob.size || blob.size > 5 * 1024 * 1024)
        throw Error("A imagem preparada excede 5 MiB. Escolha uma foto menor.");
      return new File([blob], "foto-sem-metadados", { type: file.type });
    } finally { URL.revokeObjectURL(source); }
  }
  function routeInfo() {
    const [hashPath = "", rawQuery = ""] = location.hash.replace(/^#/, "").split("?");
    const [route = "home", raw = "", rawDetail = ""] = hashPath.split("/");
    let id = "", detailId = "";
    try { id = decodeURIComponent(raw); } catch { /* invalid route is handled below */ }
    try { detailId = decodeURIComponent(rawDetail); } catch { /* invalid route is handled below */ }
    return { route: route || "home", id, detailId, source: new URLSearchParams(rawQuery).get("from") || "" };
  }
  function message(text) {
    const target = document.querySelector("#real-toast");
    clearTimeout(messageTimer);
    if (target) target.textContent = text;
    if (text) messageTimer = setTimeout(() => { if (target) target.textContent = ""; }, 6000);
  }
  function fail(error) {
    return error?.message || "Não foi possível concluir. Tente novamente.";
  }
  const photoLoader = createAlertPhotoLoader({D,esc,icon,trackPhoto:source=>photos.push(source),discardPhoto,isCurrent:ticket=>ticket===generation});
  const showAlertPhotos = photoLoader.showAlertPhotos;
  function releasePhotos() {
    photoLoader.clear();
    for (const source of photos) URL.revokeObjectURL(source);
    photos = [];
  }
  function discardPhoto(source) {
    URL.revokeObjectURL(source);
    photos = photos.filter((current) => current !== source);
  }
  function destroyMap() {
    if (mapController) mapController.destroy();
    mapController = null;
    if (pointPicker) pointPicker.destroy();
    pointPicker = null;
    selectedPoint = null;
    removeExistingPoint = false;
  }
  function closeActiveDialog() {
    const dialog = document.querySelector("#real-dialog");
    if (dialog?.open && dialog.getAttribute("aria-labelledby") === "legal-dialog-title" && history.state?.bpLegal) history.back();
    else dialog?.close();
  }
  // Uma troca de hash já agendada não pode renderizar a mesma tela duas vezes:
  // a segunda passagem apagaria o aviso exibido e o que o usuário digitou.
  let pendingHash = "";
  function navigate(hash) {
    if (location.hash !== hash) { pendingHash = hash; location.hash = hash; }
    else if (pendingHash !== hash) void render();
  }
  function mount() {
    document.body.classList.add("bp-real-app");
    root.classList.add("real-app");
    root.classList.toggle("local-preview", localPreview);
    if(localPreview) void window.BPLocalPreview.retryPhotoCleanup().catch(()=>{});
    root.innerHTML = `<header class="app-header"><a class="logo" href="#home" aria-label="BuscaPet, início">${icon("paw")}<span class="wordmark">Busca<strong>Pet</strong></span></a><nav class="main-nav" aria-label="Navegação principal" id="real-nav"></nav><div class="header-actions" id="real-header-actions"></div><button class="menu-toggle" type="button" aria-controls="real-mobile-nav" aria-expanded="false" aria-label="Abrir menu"><span aria-hidden="true">☰</span><span>Menu</span></button><nav class="mobile-nav" id="real-mobile-nav" aria-label="Menu móvel" hidden></nav></header><div id="real-toast" class="toast" role="status" aria-live="polite"></div><section id="real-screen" class="screen current" aria-live="off"></section><dialog id="real-dialog" class="dialog"></dialog>`;
    const dialog = document.querySelector("#real-dialog");
    dialog.addEventListener("close", () => { dialog.removeAttribute("aria-labelledby"); lastDialogFocus?.focus(); });
    dialog.addEventListener("cancel", event => {
      if (dialog.getAttribute("aria-labelledby") === "legal-dialog-title" && history.state?.bpLegal) { event.preventDefault(); closeActiveDialog(); }
    });
    window.addEventListener("popstate", () => {
      if (currentHash() !== renderedHash) return;
      const legal = history.state?.bpLegal;
      if (["termos","privacidade"].includes(legal) && !dialog.open) showLegal(legal, document.querySelector(`[data-legal="${legal}"]`), false);
      else if (!legal && dialog.open && dialog.getAttribute("aria-labelledby") === "legal-dialog-title") dialog.close();
    });
    window.matchMedia("(min-width: 1200px)").addEventListener("change", (event) => {
      closeDesktopMenus();
      if (event.matches) closeMobileMenu();
    });
  }
  function chrome(route) {
    const logged = Boolean(user());
    const tutor = logged && (!localPreview || ["tutor", "administrador", "parceiro"].includes(user()?.activeRole));
    const business = localPreview && logged && user()?.activeRole === "parceiro";
    const admin = window.BPPermissions?.can("viewAdminDashboard");
    const moderator = window.BPPermissions?.can("moderate");
    renderHeaderNavigation({ logged, tutor, business, admin, moderator, localPreview, favoritesEnabled, route, icon });
    closeMobileMenu();
  }
  function closeMobileMenu(focus = false) {
    const toggle = document.querySelector(".menu-toggle");
    const menu = document.querySelector("#real-mobile-nav");
    if (!toggle || !menu) return;
    menu.hidden = true;
    toggle.setAttribute("aria-expanded", "false");
    toggle.setAttribute("aria-label", "Abrir menu");
    if (focus) toggle.focus();
  }
  function setPage(html, heading = "BuscaPet") {
    const screen = document.querySelector("#real-screen");
    screen.innerHTML = html;
    if(assessmentMode) screen.insertAdjacentHTML("afterbegin", `<aside class="notice" role="note"><strong>Base de avaliação acadêmica</strong><p>Registros sintéticos, armazenados somente neste navegador. Os exemplos de empresas e alertas não representam solicitações reais de atendimento.</p></aside>`);
    for (const input of screen.querySelectorAll('input[type="file"]')) {
      const label = input.closest("label");
      if (!label) continue;
      label.classList.add("file-picker-label");
      input.classList.add("file-picker-input");
      input.insertAdjacentHTML("afterend", `<span class="file-picker-control"><b aria-hidden="true">${input.multiple ? "Escolher fotos" : "Escolher foto"}</b><span class="file-picker-name" role="status" aria-live="polite">Nenhuma foto selecionada</span></span>`);
    }
    if (localPreview) {
      const labels = [
        [".catalog-heading .eyebrow", "Alertas da comunidade"],
        [".card-kicker", "Alerta da comunidade"],
        [".auth-context h2", "Uma conta para acompanhar suas buscas."],
        [".auth-context p:last-child", "Organize alertas e receba pistas da comunidade."],
      ];
      for (const [selector, label] of labels) screen.querySelectorAll(selector).forEach((element) => { element.textContent = label; });
      const sightingNotice = screen.querySelector("#real-sighting-form")?.previousElementSibling;
      if (sightingNotice?.classList.contains("notice")) sightingNotice.textContent = "Os avistamentos ficam disponíveis para análise do tutor.";
      const petIntro = screen.querySelector("#real-pet-form")?.closest(".page")?.querySelector(".page-title .intro");
      if (petIntro) petIntro.textContent = "Cadastre seu animal e mantenha as informações atualizadas.";
      const homeEmpty = screen.querySelector(".home-empty");
      if (homeEmpty && !screen.querySelector('[data-action="clear-home-filters"]:not([hidden])')) {
        homeEmpty.querySelector("h3").textContent = "Ainda não há alertas publicados";
        homeEmpty.querySelector("p").textContent = "Se um animal desapareceu, crie um alerta para mobilizar a comunidade.";
      }
      const searchHelp = screen.querySelector("#home-search-help");
      if (searchHelp) searchHelp.textContent = "Pesquise por cidade, região, ponto de referência ou descrição.";
      const visibilityTag = screen.querySelector(".detail-layout .fact-line .tag:nth-child(2)");
      if (visibilityTag?.textContent === "Público") visibilityTag.textContent = "Em exibição";
      const reportIntro = screen.querySelector(".report-form-page")?.closest(".page")?.querySelector(".page-title .intro");
      if (reportIntro) reportIntro.textContent = "Descreva o problema para que a equipe de moderação possa avaliar.";
      const reportHint = screen.querySelector("#real-occurrence-report-form .hint:last-of-type");
      if (reportHint) reportHint.textContent = "A publicação pode ser analisada pela equipe de moderação.";
      const reportConfidentiality = screen.querySelector(".report-confidentiality");
      if (reportConfidentiality) reportConfidentiality.textContent = "Compartilhe somente informações necessárias para a análise da denúncia.";
    }
    document.title = `BuscaPet | ${heading}`;
    const h1 = screen.querySelector("h1");
    if (h1) { h1.tabIndex = -1; h1.focus({ preventScroll: true }); }
    window.scrollTo(0, 0);
  }
  function shell(heading, intro, content, narrow = false) {
    return `<div class="page ${narrow ? "narrow" : ""}"><div class="page-title"><div><h1>${esc(heading)}</h1>${intro ? `<p class="intro">${esc(intro)}</p>` : ""}</div></div>${content}</div>`;
  }
  function mapFilterControl(category) {
    const meta = MAP_CATEGORY_META[category];
    return `<label class="map-filter"><input type="checkbox" data-map-filter="${category}" ${mapFilters[category] ? "checked" : ""}><span class="map-filter-symbol ${meta.className}" aria-hidden="true">${meta.symbol}</span><span>${meta.label}</span></label>`;
  }
  function asMapPoint(row) {
    return {
      id: row.id, category: row.category, occurrenceId: row.occurrence_id,
      latitude: row.latitude, longitude: row.longitude, radius_m: row.radius_m,
      title: row.title, city: row.city, region: `${row.region}, ${row.city}`,
      time: fmtDate(row.event_at, true), eventAt: row.event_at,
      description: row.description || "Área aproximada indicada no alerta.",
      state: states[row.occurrence_status] || "Alerta público",
    };
  }
  function mapListHtml(points) {
    const timeline = points.filter((point) => point.category === "last-known" || point.category === "sighting")
      .sort((a, b) => (a.category === "last-known" ? -1 : 1) - (b.category === "last-known" ? -1 : 1)
        || Date.parse(b.eventAt || 0) - Date.parse(a.eventAt || 0));
    const latestSighting = timeline.find((point) => point.category === "sighting")?.id;
    return {
      timeline: timeline.length ? `<ol>${timeline.map((point) => `<li><button type="button" class="map-point-item" data-action="focus-map-point" data-id="${esc(point.id)}"><span class="map-filter-symbol ${esc(point.category)}" aria-hidden="true">${MAP_CATEGORY_META[point.category].symbol}</span><span><b>${esc(point.title)}${point.id === latestSighting ? " · mais recente" : ""}</b><small>${esc(point.region)} · ${esc(point.time || "")}</small></span></button></li>`).join("")}</ol>` : '<p>Ainda não há eventos publicados para esta busca.</p>',
      list: points.length ? `<ul>${points.map((point) => `<li><b>${esc(point.title)}:</b> ${esc(point.region)}${point.time ? ` · ${esc(point.time)}` : ""}. ${esc(point.description)} ${point.occurrenceId ? `<a href="${url("pet", point.occurrenceId)}">Ver alerta</a>` : ""}</li>`).join("")}</ul>` : `<p>${mapOccurrenceId ? "Esta ocorrência ainda não possui uma região marcada no mapa." : "Ainda não há pontos registrados para esta busca."}</p>`,
    };
  }
  async function loadRealMapPoints({ useViewport = false } = {}) {
    const request = ++mapQueryGeneration;
    const controller = mapController;
    const status = document.querySelector("#map-results-status");
    if (!controller || !status) return;
    status.textContent = "Atualizando pontos…";
    const city = document.querySelector("#map-city")?.value.trim() || "";
    const region = document.querySelector("#map-region")?.value.trim() || "";
    const occurrenceStatus = document.querySelector("#map-status-filter")?.value || "";
    const days = Number(document.querySelector("#map-period")?.value || 0);
    try {
      const area = useViewport ? controller.getSearchArea() : null;
      if (useViewport && !area) { status.textContent = "Aproxime o mapa para buscar nesta região."; return; }
      const rows = await D.listPublicMapPoints({
        occurrenceId: mapOccurrenceId || null,
        center: area,
        city, region, status: occurrenceStatus,
        since: days ? new Date(Date.now() - days * 86400000).toISOString() : null,
        limit: 200,
      });
      if (request !== mapQueryGeneration || mapController !== controller) return;
      mapPoints = rows.map(asMapPoint);
      controller.setPoints(mapPoints, mapFilters, { fit: !useViewport });
      updateMapLists();
    } catch (error) {
      if (request !== mapQueryGeneration || mapController !== controller) return;
      status.textContent = error?.code === "NOT_PUBLISHED" || error?.code === "UNAVAILABLE"
        ? "Os pontos do mapa ainda não estão disponíveis. Tente novamente após a atualização do serviço."
        : fail(error);
      console.error("[BuscaPet][mapa]", { code: error?.code, status: error?.status, cause: error?.message });
    }
  }
  function updateMapLists() {
    const visible = mapPoints.filter(point=>mapFilters[point.category] !== false);
    const lists=mapListHtml(visible);
    const timeline=document.querySelector("#map-timeline-events"), list=document.querySelector("#map-text-points"), status=document.querySelector("#map-results-status");
    if(timeline) timeline.innerHTML=lists.timeline;
    if(list) list.innerHTML=lists.list;
    if(status) status.textContent=`${visible.length} ${localPreview ? (visible.length === 1 ? "ponto no mapa" : "pontos no mapa") : (visible.length === 1 ? "ponto publicado" : "pontos publicados")}`;
  }
  function realMapPage(occurrenceId = "") {
    destroyMap();
    mapOccurrenceId = UUID.test(occurrenceId) ? occurrenceId : "";
    mapPoints = [];
    const lists = mapListHtml(mapPoints);
    const filterFields = `<div class="map-search-fields"><label>Cidade<input class="control" id="map-city" maxlength="80" placeholder="Todas as cidades"></label><label>Região<input class="control" id="map-region" maxlength="100" placeholder="Todas as regiões"></label><label>Situação<select class="control" id="map-status-filter"><option value="">Todas</option>${Object.entries(states).map(([value, label]) => `<option value="${value}">${label}</option>`).join("")}</select></label><label>Período<select class="control" id="map-period"><option value="">Qualquer data</option><option value="7">Últimos 7 dias</option><option value="30">Últimos 30 dias</option><option value="90">Últimos 90 dias</option></select></label></div><div class="actions"><button class="btn secondary" type="button" data-action="apply-map-filters">Aplicar filtros</button><button class="btn secondary" type="button" data-action="refresh-map">Atualizar pontos</button></div>`;
    setPage(shell("Mapa da busca", "Acompanhe avistamentos e descubra onde concentrar as buscas.", `${mapOccurrenceId ? `<p><a class="back-link" href="${url("pet", mapOccurrenceId)}">‹ Voltar ao alerta</a></p>` : ""}${filterFields}<div class="map-controls"><fieldset><legend>Mostrar no mapa</legend><div>${["last-known", "sighting"].map(mapFilterControl).join("")}</div></fieldset><button class="btn secondary" type="button" data-action="use-location">${icon("pin")}Usar minha localização</button></div><p id="map-results-status" class="hint" role="status" aria-live="polite"></p><p id="map-tiles-status" class="hint" role="status" aria-live="polite"></p><div class="map-layout"><div><div id="search-map" class="search-map" role="application" aria-label="Mapa interativo de regiões aproximadas"></div><p class="map-attribution-note">Mapa © OpenStreetMap contributors. A localização do seu dispositivo não é salva nem publicada.</p></div><aside class="map-timeline"><h2>Linha do tempo</h2><div id="map-timeline-events">${lists.timeline}</div></aside></div><section class="map-text-list"><h2>Pontos da busca</h2><div id="map-text-points">${lists.list}</div></section>`, false), "Mapa da busca");
    const target = document.querySelector("#search-map");
    mapController = createSearchMap(target, { onTilesError: () => {
      const status = document.querySelector("#map-tiles-status");
      if (status) status.textContent = "Não foi possível carregar o fundo do mapa. A lista textual continua disponível.";
    } });
    mapController.setPoints(mapPoints, mapFilters);
    requestAnimationFrame(() => mapController?.invalidateSize());
    void loadRealMapPoints();
  }
  const onlyDialable = (value) => /^[+0-9 ()-]{8,30}$/.test(String(value || ""));
  function serviceCards(rows) {
    return rows.length
      ? '<div class="support-categories">' + rows.map((service) => {
          const tel = onlyDialable(service.phone) ? String(service.phone).replace(/[^+\d]/g, "") : "";
          const target = service.mapLink || mapUrl(service.address);
          return `<article class="service-card"><span class="tag">${esc(service.type)}</span><h3>${esc(service.name)}</h3><p>${esc(service.address)}</p>${Number.isFinite(service.distance) ? `<p><strong>${service.distance.toFixed(1).replace(".", ",")} km</strong> em linha reta</p>` : ""}<div class="actions">${tel ? `<a class="btn secondary small" href="tel:${esc(tel)}">Ligar: ${esc(service.phone)}</a>` : ""}<a class="btn secondary small" href="${esc(target)}" target="_blank" rel="noopener noreferrer">Ver no mapa</a>${service.website ? `<a class="btn plain small" href="${esc(service.website)}" target="_blank" rel="noopener noreferrer">Site</a>` : ""}</div></article>`;
        }).join("") + "</div>"
      : '<p>Nenhum serviço com cadastro público foi encontrado neste raio. Você ainda pode consultar outros locais no mapa.</p>';
  }

  function registeredBusinessCard(item) {
    const phone = String(item.phone || "").replace(/\D/g, "");
    const address = [item.address, item.region, item.city].filter(Boolean).join(", ");
    const search = [item.name, item.category, item.description, item.region, item.city].join(" ").toLocaleLowerCase("pt-BR");
    return `<article class="service-card" data-registered-business data-search="${esc(search)}"><span class="tag">${esc(businessKinds[item.category] || "Serviços pet")}</span><h3>${esc(item.name)}</h3><p>${esc(item.description)}</p><p>${esc(address)}</p><div class="actions"><a class="btn primary small" href="#empresa/${esc(item.id)}">Ver perfil</a>${item.assessment_record ? "" : `<a class="btn secondary small" href="${esc(mapUrl(address))}" target="_blank" rel="noopener noreferrer">Ver endereço</a>`}${phone && !item.assessment_record ? `<a class="btn secondary small" href="tel:+${esc(phone)}">Ligar</a><a class="btn secondary small" href="https://wa.me/${esc(phone)}" target="_blank" rel="noopener noreferrer">WhatsApp</a>` : ""}${item.website ? `<a class="btn plain small" href="${esc(item.website)}" target="_blank" rel="noopener noreferrer">Site</a>` : ""}</div></article>`;
  }
  async function loadRegisteredBusinesses(ticket = generation) {
    const results = document.querySelector("#registered-business-results");
    if (!localPreview || !results) return;
    try {
      const rows = await D.listApprovedBusinesses();
      if (ticket !== generation || !results.isConnected) return;
      results.innerHTML = rows.length ? `<div class="support-categories">${rows.map(registeredBusinessCard).join("")}</div>`
        : '<p>Nenhuma empresa cadastrada foi aprovada neste dispositivo. Os estabelecimentos listados acima são independentes do BuscaPet.</p>';
      const filter = document.querySelector("#registered-business-filter");
      if (filter) filter.hidden = rows.length === 0;
      if (filter?.closest("label")) filter.closest("label").hidden = rows.length === 0;
      document.querySelector("#registered-business-count").textContent =
        `${rows.length} ${rows.length === 1 ? "empresa cadastrada" : "empresas cadastradas"}`;
    } catch {
      if (ticket === generation && results.isConnected) results.textContent = "Não foi possível carregar os cadastros comerciais.";
    }
  }
  async function businessProfile(id, ticket) {
    if (!localPreview || !UUID.test(id)) return unavailable("Empresa indisponível");
    const item = await D.getApprovedBusiness(id);
    if (ticket !== generation) return;
    if (!item) return unavailable("Empresa indisponível");
    const address = [item.address, item.region, item.city].filter(Boolean).join(", ");
    const phone = String(item.phone || "").replace(/\D/g, "");
    setPage(shell(item.name, businessKinds[item.category] || "Serviços para pets",
      `<a class="back-link" href="#services">‹ Voltar à Rede de Apoio</a><section class="support-directory"><span class="tag">Cadastro comercial aprovado</span><h2>Sobre a empresa</h2><p>${esc(item.description)}</p><h2>Onde encontrar</h2><p>${esc(address)}</p><div class="actions">${item.assessment_record ? `<p class="hint">Endereço aproximado para avaliação; contato externo indisponível.</p>` : `<a class="btn primary" href="${esc(mapUrl(address))}" target="_blank" rel="noopener noreferrer">Ver no mapa</a>`}${phone && !item.assessment_record ? `<a class="btn secondary" href="tel:+${esc(phone)}">Ligar</a><a class="btn secondary" href="https://wa.me/${esc(phone)}" target="_blank" rel="noopener noreferrer">WhatsApp</a>` : ""}${item.website ? `<a class="btn secondary" href="${esc(item.website)}" target="_blank" rel="noopener noreferrer">Site da empresa</a>` : ""}</div><p class="hint">O BuscaPet divulga os dados comerciais fornecidos pelo responsável e aprovados para exibição. Confirme serviços, disponibilidade e endereço diretamente com o estabelecimento.</p></section>`, true), item.name);
  }
  function servicesPage() {
    destroyMap();
    setPage(shell("Rede de apoio", "Localize clínicas veterinárias e pet shops e encontre formas de ajudar.", `<section class="support-intro"><div><h2>Como você pode ajudar</h2><p>Compartilhe alertas na região, consulte estabelecimentos e envie informações úteis ao tutor.</p></div><a class="btn primary" href="#mapa">${icon("map")}Mapa da busca</a></section><section class="support-directory" aria-labelledby="partners-heading"><h2 id="partners-heading">Clínicas e pet shops</h2><p>Encontre serviços próximos com sua autorização de localização ou consulte estabelecimentos de Campo Grande (MS) com contatos publicados. Os estabelecimentos listados são independentes do BuscaPet; confirme informações e disponibilidade antes de visitar.</p><div class="actions"><button class="btn primary" type="button" data-action="find-nearby-services">Encontrar perto de mim</button><a class="btn secondary" href="${mapUrl("clínica veterinária pet shop Campo Grande MS")}" target="_blank" rel="noopener noreferrer">Buscar no mapa</a></div><p class="hint" id="service-search-status" role="status" aria-live="polite">Mostrando serviços com informações públicas de Campo Grande (MS). A localização só será solicitada ao tocar no botão; será consultada no OpenStreetMap e não será salva no BuscaPet.</p><div id="service-results">${serviceCards(localServices)}</div><p class="hint" id="service-map-fallback"></p>${localPreview ? `<section class="support-directory" aria-labelledby="registered-business-heading"><h2 id="registered-business-heading">Empresas cadastradas no BuscaPet</h2><p>Conheça os serviços de empresas cadastradas e aprovadas pela equipe do BuscaPet.</p><div class="actions"><a class="btn primary" href="#cadastro-empresa">Cadastrar minha empresa</a></div><p id="registered-business-count" class="hint" role="status">Consultando empresas cadastradas...</p><label id="registered-business-filter-label" hidden>Buscar empresa ou cidade<input class="control" id="registered-business-filter" type="search" maxlength="100" placeholder="Nome, serviço, cidade ou bairro" hidden></label><div id="registered-business-results" aria-live="polite"><p>Carregando empresas...</p></div></section>` : ""}<h2>Orientações para apoiar um tutor</h2><p>Não publique endereço residencial nem localização exata do animal. Informe data, bairro e características do avistamento e evite abordagens que possam assustá-lo.</p></section>`, false), "Rede de apoio");
    if (localPreview) void loadRegisteredBusinesses(generation);
  }
  function findNearbyOnRequest(button) {
    const status = document.querySelector("#service-search-status");
    const result = document.querySelector("#service-results");
    const fallback = document.querySelector("#service-map-fallback");
    if (!status || !result) return;
    if (!navigator.geolocation) {
      status.textContent = "Seu navegador não permite obter a localização. Use a busca no mapa.";
      return;
    }
    const ticket = generation;
    button.disabled = true;
    status.textContent = "Localizando serviços. Autorize sua localização no navegador, se solicitado.";
    navigator.geolocation.getCurrentPosition(async (position) => {
      try {
        const { latitude, longitude } = position.coords;
        const href = nearbyMapUrl(latitude, longitude);
        const services = await findNearbyServices(latitude, longitude);
        if (ticket !== generation || !result.isConnected) return;
        result.innerHTML = serviceCards(services);
        status.textContent = services.length
          ? `Serviços próximos encontrados: ${services.length}. Ordenados por distância aproximada.`
          : "Nenhum serviço localizado no raio consultado. Confira outros estabelecimentos pelo mapa.";
        if (fallback) fallback.innerHTML = `<a href="${esc(href)}" target="_blank" rel="noopener noreferrer">Ver mais opções no Google Maps</a>. Confira contatos e horários com cada estabelecimento.`;
      } catch {
        if (ticket !== generation || !result.isConnected) return;
        result.innerHTML = '<p>Não foi possível consultar a lista próxima agora. Use a pesquisa no mapa para consultar estabelecimentos da sua região.</p>';
        status.textContent = "Consulta de proximidade temporariamente indisponível.";
        if (fallback) fallback.innerHTML = `<a href="${esc(nearbyMapUrl(position.coords.latitude, position.coords.longitude))}" target="_blank" rel="noopener noreferrer">Pesquisar serviços na região pelo Google Maps</a>`;
      } finally {
        if (button.isConnected) button.disabled = false;
      }
    }, () => {
      if (ticket !== generation) return;
      status.textContent = "Localização não autorizada ou indisponível. Você pode continuar com a lista de Campo Grande ou buscar sua cidade no mapa.";
      if (button.isConnected) button.disabled = false;
    }, { enableHighAccuracy: false, maximumAge: 300000, timeout: 12000 });
  }
  function pointPickerMarkup(kind, found = false) {
    const occurrence = kind === "occurrence";
    return `<fieldset class="geo-picker full"><legend>${occurrence ? (found ? "Região onde foi encontrado" : "Última região conhecida") : "Região do avistamento"} (opcional)</legend><p>Use sua localização atual para ir direto à sua região, ou navegue no mapa. Depois, toque no local ${found ? "onde encontrou o animal" : "onde o animal foi visto pela última vez"} ou arraste o marcador. Pelo teclado, mova o mapa com as setas e use "Marcar centro do mapa". Amplie o mapa para marcar o local com mais precisão. O marcador indica sua escolha nesta tela; a área roxa mostra o centro aproximado que será publicado, com raio de 900 metros.</p><div class="geo-picker-location-actions"><button class="btn secondary" type="button" data-action="locate-point">${icon("pin")} Usar minha localização atual</button><span class="hint">Centraliza o mapa; não marca nem publica sua posição automaticamente.</span></div><p id="point-location-status" class="geo-picker-location-status" role="status" aria-live="polite"></p><div class="geo-picker-map" id="${kind}-point-map" role="application" aria-label="Escolha uma região aproximada no mapa"></div><div class="actions"><button class="btn secondary small" type="button" data-action="choose-center">Marcar centro do mapa</button><button class="btn secondary small" type="button" data-action="clear-point">Remover região marcada</button></div><p id="point-selection-status" role="status">Nenhuma região marcada.</p><label>Referência pública da região<input class="control" name="location_description" maxlength="200" placeholder="Ex.: perto da praça central"></label><label class="check-label"><input type="checkbox" name="location_consent"><span>Autorizo divulgar esta região aproximada no mapa público${occurrence ? "." : " somente após revisão e aprovação do tutor."}</span></label></fieldset>`;
  }
  function mountPointPicker(kind, initial = null, restoredPoint = null) {
    const target = document.querySelector(`#${kind}-point-map`);
    if (!target) return;
    selectedPoint = null;
    removeExistingPoint = false;
    pointPicker = createPointPicker(target, {
      initial: restoredPoint || (kind === "occurrence" ? initial : null),
      center: kind === "sighting" ? initial : null,
      localPresentation: localPreview,
      onChange: (point, { existing } = {}) => {
      selectedPoint = point;
      const form = target.closest("form");
      if (form && !existing) dirtyForms.add(form);
      const status = document.querySelector("#point-selection-status");
      if (status) status.textContent = existing
        ? "Região publicada anteriormente. Arraste o marcador ou toque no mapa para alterá-la."
        : "Ponto escolhido no mapa. A área roxa mostra a região pública aproximada (raio de 900 m).";
      if (kind === "occurrence" && initial
        && (point.latitude !== initial.latitude || point.longitude !== initial.longitude)) {
        const consent = document.querySelector('[name="location_consent"]');
        if (consent) consent.checked = false;
      }
      },
    });
    requestAnimationFrame(() => pointPicker?.invalidateSize());
  }
  const alertCard = item => renderAlertCard(item,{types,states,esc,icon,fmtDate,url,localPreview,favoriteIds,favoritesEnabled});
  function resultCountText(count) {
    return `${count} ${count === 1 ? "alerta encontrado" : "alertas encontrados"}`;
  }
  function homeTypeChip(value, label, disabled) {
    const selected = filters.type === value;
    return `<button class="filter-chip ${selected ? "is-active" : ""}" type="button" data-action="home-type-filter" data-type="${value}" aria-pressed="${selected}" ${disabled ? "disabled" : ""}>${label}</button>`;
  }
  function homeContent({ phase = "ready", rows = [], error = null } = {}) {
    const ready = phase === "ready";
    const term = filters.query.trim().toLocaleLowerCase("pt-BR");
    const shown = ready ? rows.filter((row) => (!filters.type || row.type === filters.type)
      && (!filters.status || row.status === filters.status)
      && (!term || [row.city, row.region, row.public_reference, row.description]
        .some((value) => String(value || "").toLocaleLowerCase("pt-BR").includes(term)))) : [];
    const hasFilters = Boolean(filters.query || filters.type || filters.status);
    const controlsDisabled = !ready;
    const contractUnavailable = error?.code === "NOT_PUBLISHED";
    const resultMarkup = phase === "loading"
      ? `<section class="home-results-state" aria-busy="true" role="status"><span class="loading-dot" aria-hidden="true"></span><div><h3>Carregando alertas autorizados</h3><p>Estamos preparando os dados públicos da comunidade.</p></div></section>`
      : phase === "error"
        ? `<section class="home-results-state is-error" role="alert"><div><h3>${contractUnavailable ? "Alertas temporariamente indisponíveis" : "Não foi possível carregar os alertas"}</h3><p>${contractUnavailable ? "Não foi possível consultar os alertas públicos. Tente novamente mais tarde." : esc(fail(error))}</p></div><button class="btn primary" type="button" data-action="retry">Tentar novamente</button></section>`
        : shown.length
          ? `<div class="list alert-grid" id="real-results">${shown.map(alertCard).join("")}</div><section class="empty home-client-empty" id="home-client-empty" role="status" hidden><h3>Nenhum alerta corresponde a esta busca.</h3><p>Confira os termos pesquisados ou limpe os filtros para ver todos os alertas autorizados.</p></section>`
          : `<section class="empty home-empty" role="status"><h3>${hasFilters ? "Nenhum alerta corresponde aos filtros" : "Ainda não há alertas públicos"}</h3><p>${hasFilters ? "Ajuste a busca, o tipo ou a situação para tentar novamente." : "Quando houver uma ocorrência autorizada para publicação, ela aparecerá aqui."}</p>${hasFilters ? '<button class="btn secondary" type="button" data-action="clear-home-filters">Limpar filtros</button>' : ""}</section>`;
    const resultContext = `${filters.type ? types[filters.type] : "Todos os tipos"}${filters.status ? ` · ${states[filters.status]}` : ""}`;
    return {
      shown,
      markup: `<div class="page catalog-page home-page"><section class="search-hero home-hero" aria-labelledby="home-hero-title"><div class="hero-copy"><p class="eyebrow">Busca colaborativa e segura</p><h1 id="home-hero-title">Vamos trazer seu pet de volta.</h1><p>Encontre alertas públicos, compartilhe pistas responsáveis e ajude a reunir famílias.</p><label class="hero-search-field" for="real-query">${icon("search")}<span class="sr-only">Buscar alertas por cidade, região, referência ou descrição</span><input id="real-query" value="${esc(filters.query)}" placeholder="Cidade, região, referência ou descrição" aria-describedby="home-search-help" ${controlsDisabled ? "disabled" : ""}></label><p class="hero-search-help" id="home-search-help">A busca consulta apenas informações públicas autorizadas.</p><div class="hero-actions"><a class="btn primary" href="#publicar/lost">${icon("paw")} Meu pet sumiu</a><a class="btn secondary" href="#publicar/found">Encontrei um pet</a></div></div><figure class="hero-pet"><img src="${hexPhotoUrl}" alt="Cão Hex na capa do BuscaPet"><figcaption>${icon("pin")}<span><b>Cada pista tem um lugar.</b><small>A localização exibida é sempre aproximada.</small></span></figcaption></figure></section><section class="catalog-section" aria-labelledby="community-alerts-title"><header class="catalog-heading"><div><p class="eyebrow">Alertas da comunidade</p><h2 id="community-alerts-title">Encontre uma forma de ajudar hoje</h2><p>Filtre ocorrências por informações públicas e registre avistamentos pelo alerta.</p></div><button class="btn plain small clear-filters" type="button" data-action="clear-home-filters" ${hasFilters ? "" : "hidden"}>Limpar filtros</button></header><div class="browse-layout"><aside class="browse-sidebar" aria-label="Refinar alertas"><div class="filter-heading"><h3>Refine a busca</h3><p>Use somente os filtros disponíveis para os alertas públicos.</p></div><div class="filter-group" role="group" aria-label="Filtrar por tipo de alerta"><span class="filter-label">Tipo de alerta</span><div class="filter-chips">${homeTypeChip("", "Todos", controlsDisabled)}${homeTypeChip("lost", "Desaparecidos", controlsDisabled)}${homeTypeChip("found", "Encontrados", controlsDisabled)}</div></div><div class="filter-controls"><label for="real-status">Situação<select id="real-status" ${controlsDisabled ? "disabled" : ""}><option value="">Todas</option>${Object.entries(states).map(([value, label]) => `<option value="${value}" ${filters.status === value ? "selected" : ""}>${label}</option>`).join("")}</select></label></div><div class="support-note"><b>Quer ajudar na busca?</b><p>Abra um alerta para ver a região aproximada e registrar uma pista com segurança.</p><a href="#services">Conhecer a rede de apoio</a></div></aside><div class="browse-results" aria-busy="${phase === "loading"}"><div class="catalog-toolbar"><div><p class="results-kicker">Resultados</p><p id="real-result-count" role="status" aria-live="polite">${ready ? resultCountText(shown.length) : phase === "error" ? "Alertas indisponíveis" : "Consultando alertas autorizados"}</p></div>${ready ? `<p class="results-context">${resultContext}</p>` : ""}</div>${resultMarkup}</div></div></section></div>`,
    };
  }
  async function home(ticket) {
    setPage(homeContent({ phase: "loading" }).markup, "Alertas");
    try {
      const rows = await D.listPublicOccurrences();
      if (ticket !== generation) return;
      const content = homeContent({ rows });
      setPage(content.markup, "Alertas");
      const search = document.querySelector("#real-query");
      if (homeFocusTarget) {
        document.querySelector(homeFocusTarget)?.focus();
        homeFocusTarget = "";
      } else search?.setSelectionRange?.(filters.query.length, filters.query.length);
      void showAlertPhotos(content.shown, ticket);
    } catch (error) {
      if (ticket !== generation) return;
      setPage(homeContent({ phase: "error", error }).markup, "Alertas");
    }
  }
  async function detail(id, ticket) {
    if (!UUID.test(id)) return unavailable("Alerta indisponível", "Este alerta não existe, foi removido ou não está público.");
    const row = await D.getOccurrence(id);
    if (ticket !== generation) return;
    if (!row) return unavailable("Alerta indisponível", "Este alerta não existe, foi removido ou não está público.");
    if (!localPreview) {
      const details = await D.getOccurrenceAnimalDetails(id);
      if (ticket !== generation) return;
      if (details) row.found_traits = details;
    }
    const mine = row.is_owner === true;
    const searchActive = row.status === "active" && row.visibility === "public";
    const canReport = searchActive && (!mine || localPreview);
    const canSight = canReport && row.type === "lost";
    let contactAvailable = searchActive && !mine && (localPreview
      ? row.contact_enabled && /^55\d{10,11}$/.test(row.contact_whatsapp || "")
      : Boolean(user()));
    if (contactAvailable && !localPreview) {
      contactAvailable = await D.hasOccurrenceContact(id).catch(() => false);
      if (ticket !== generation) return;
    }
    const contactAction = contactAvailable
      ? `<a class="btn primary" href="${url("contato", id)}">${row.type === "lost" ? "Tenho informações · Contatar tutor" : "É meu animal · Entrar em contato"}</a>` : "";
    const nextStates = row.status === "active" ? ["located", "reunited", "closed"] : ["active"];
    const reportLink = canReport
      ? `<a class="btn secondary" href="${url("denunciar", id)}">${user() ? "Denunciar alerta" : "Entrar para denunciar"}</a>`
      : "";
    setPage(shell(types[row.type], `${row.city} · ${row.region}`, `<a class="back-link" href="#home">‹ Voltar aos alertas</a><div class="detail-layout"><div><div id="real-photo-gallery" class="detail-photo"><span class="photo-placeholder">${icon("paw")}<small>Sem foto</small></span></div></div><div><div class="fact-line"><span class="tag">${row.type === "found" && row.status === "active" ? "Aguardando responsável" : states[row.status]}</span><span class="tag">${row.visibility === "public" ? "Público" : row.visibility === "private" ? "Não publicado" : "Em análise"}</span></div><div class="detail"><div><span class="ico">${icon("pin")}</span><p><small>Local aproximado</small><b>${esc(row.region)} · ${esc(row.city)}</b><small>${esc(row.public_reference || "Sem referência adicional")}</small></p></div><div><span class="ico">${icon("calendar")}</span><p><small>${row.type === "found" ? "Encontrado em" : "Visto em"}</small><b>${fmtDate(row.last_seen_at, true)}</b></p></div></div>${searchActive && row.type === "lost" ? rewardMarkup(row,{esc,icon}) : ""}${searchActive && row.type === "found" ? `<div class="notice"><strong>Animal encontrado · aguardando identificação</strong><p>${mine ? "Mantenha o contato atualizado e confirme a identidade do tutor antes da entrega." : "Se este animal for seu, entre em contato com quem o encontrou e confirme a identidade com informações ou fotos anteriores."}</p>${!contactAvailable && !mine ? `<p>${user() ? "Não há contato autorizado disponível no momento." : "Entre na sua conta para verificar se há contato autorizado."}</p>` : ""}</div>` : ""}${row.status !== "active" ? `<div class="notice" role="status"><strong>Busca encerrada: ${esc(states[row.status])}</strong><p>Este alerta não recebe novos avistamentos ou contatos. O histórico permanece disponível.</p></div>` : ""}${row.found_traits ? `<h2 class="section-heading">Características</h2><p class="desc">${esc([row.found_traits.pet_name,species[row.found_traits.species],{small:"Porte pequeno",medium:"Porte médio",large:"Porte grande"}[row.found_traits.size],{female:"Fêmea",male:"Macho"}[row.found_traits.sex],row.found_traits.breed,row.found_traits.coat_description].filter(Boolean).join(" · ") || "Não identificadas")}</p>` : ""}<h2 class="section-heading">Descrição</h2><p class="desc">${esc(row.description)}</p><div class="actions">${favoritesEnabled && row.visibility === "public" ? favoriteButton(id,favoriteIds.has(id),{esc,icon}) : ""}<a class="btn secondary" href="${url("mapa", id)}">${icon("map")}Ver no mapa</a>${localPreview && searchActive ? `<a class="btn secondary" href="${url("cartaz", id)}">Criar cartaz</a>` : ""}${localPreview && row.visibility === "public" && row.status === "active" ? `<a class="btn secondary" href="${url("semelhantes", id)}">Possíveis correspondências</a>` : ""}${canSight ? `<a class="btn primary" href="${url("avistamento", id)}">${user() ? "Registrar avistamento" : "Entrar para registrar avistamento"}</a>` : ""}${reportLink}${contactAction}${mine ? `<a class="btn secondary" href="${url("editar", id)}">Editar alerta</a><a class="btn secondary" href="${url("painel-tutor")}">Minha área</a>` : ""}</div>${mine && row.visibility !== "under_review" ? `<div class="actions" aria-label="Alterar situação do alerta">${nextStates.map((state) => `<button class="btn secondary small" data-action="status" data-id="${esc(id)}" data-status="${state}">Marcar: ${states[state]}</button>`).join("")}</div>` : ""}</div></div><section id="real-sightings" aria-label="Avistamentos autorizados"></section>`, false), "Detalhes do alerta");
    if (localPreview && row.visibility === "under_review") {
      const visibility = document.querySelector(".detail-layout .fact-line .tag:nth-child(2)");
      if (visibility) visibility.textContent = "Oculta para moderação";
    }
    const mapState = document.createElement("section");
    mapState.className = "occurrence-map-state";
    mapState.innerHTML = '<h2 class="section-heading">Região no mapa</h2><p>Verificando região publicada…</p>';
    document.querySelector("#real-sightings")?.before(mapState);
    void D.getOccurrencePublicLocation(id).then((point) => {
      if (ticket !== generation || !mapState.isConnected) return;
      mapState.innerHTML = point
        ? `<h2 class="section-heading">Região no mapa</h2><p>Uma área aproximada de ${point.radius_m} m está marcada para este alerta.</p>`
        : `<h2 class="section-heading">Região no mapa</h2><p>Esta ocorrência ainda não possui uma região marcada no mapa.</p>${mine ? `<a class="btn secondary" href="${url("editar", id)}">Adicionar localização</a>` : ""}`;
    }).catch((error) => {
      if (ticket === generation && mapState.isConnected) mapState.innerHTML = `<h2 class="section-heading">Região no mapa</h2><p>Não foi possível consultar a região agora.</p>`;
      console.error("[BuscaPet][localização]", { code: error?.code, status: error?.status, cause: error?.message });
    });
    void showPhotos(id, ticket);
    if (row.type === "lost" && (mine || localPreview)) void showSightings(id, ticket, mine, searchActive);
    else document.querySelector("#real-sightings")?.remove();
  }

  let posterContext = null;
  async function posterPage(id, ticket) {
    if (!localPreview || !UUID.test(id)) return unavailable("Cartaz indisponível");
    const row = await D.getPublicPosterData(id);
    if (ticket !== generation) return;
    if (!row || row.status !== "active") return unavailable("Este alerta não está disponível para criar cartaz");
    const ownsPhone = /^55\d{10,11}$/.test(row.contact_whatsapp || "");
    setPage(shell("Cartaz para divulgação", "Cartaz pronto para compartilhar ou imprimir, criado com os dados públicos do alerta.",
      `<a class="back-link" href="${url("pet", id)}">‹ Voltar ao alerta</a><div class="poster-tools">
        <div class="poster-canvas-frame"><canvas id="bp-poster-canvas" width="1080" height="1350" role="img" aria-label="Cartaz com foto e dados públicos do alerta"></canvas></div>
        ${ownsPhone ? '<label class="check-label"><input type="checkbox" id="poster-show-phone"><span>Incluir meu WhatsApp na imagem (o número ficará público quando você compartilhar).</span></label>' : ""}
        <div class="actions"><button class="btn primary" data-action="poster-download" type="button">Salvar cartaz em imagem</button><button class="btn secondary" data-action="poster-print" type="button">Imprimir / salvar PDF</button></div>
        <p class="hint">O cartaz usa apenas a região pública e as informações do anúncio. Contatos só aparecem na imagem com sua autorização explícita. A imagem pode ser compartilhada pelas opções do seu celular.</p>
        <p id="poster-status" class="hint" role="status"></p>
      </div>`, true), "Cartaz para divulgação");
    const canvas = document.querySelector("#bp-poster-canvas");
    posterContext = { canvas, row, image: null };
    drawPoster(canvas, row);
    if (row.photo_path) {
      try {
        const blob = await D.downloadPhoto(row.photo_path);
        if (ticket !== generation || !canvas.isConnected) return;
        const source = URL.createObjectURL(blob);
        photos.push(source);
        const image = new Image();
        await new Promise((resolve, reject) => {
          image.onload = resolve; image.onerror = reject; image.src = source;
        });
        if (ticket !== generation || !canvas.isConnected) return;
        posterContext.image = image;
        drawPoster(canvas, row, image);
      } catch {
        if (ticket === generation && canvas.isConnected) {
          const status = document.querySelector("#poster-status");
          if (status) status.textContent = "A foto não pôde ser carregada. O cartaz continua disponível sem ela.";
        }
      }
    }
  }
  async function matchesPage(id, ticket) {
    if (!localPreview || !UUID.test(id)) return unavailable("Correspondências indisponíveis");
    const row = await D.getPublicPosterData(id);
    if (!row || row.status !== "active") return unavailable("Alerta indisponível", "Este alerta não existe, foi removido ou não está público.");
    const ranked = await D.listPossibleMatches(id);
    if (ticket !== generation) return;
    const cards = ranked.map(({ occurrence, reasons }) =>
      `<div class="match-result"><p><strong>Critérios coincidentes:</strong> ${esc(reasons.join(" · "))}</p>${alertCard(occurrence)}</div>`).join("");
    setPage(shell("Possíveis correspondências", "Compare anúncios de animais desaparecidos e encontrados.",
      `<a class="back-link" href="${url("pet", id)}">‹ Voltar ao alerta</a><div class="notice"><strong>Comparação por informações públicas</strong><p>O BuscaPet compara cidade, espécie, porte, descrição e datas. Uma correspondência não confirma que se trata do mesmo animal. Confira as fotos e as características.</p></div>
      <h2 class="section-heading">${ranked.length} ${ranked.length === 1 ? "anúncio relacionado" : "anúncios relacionados"}</h2>
      ${ranked.length ? `<div class="match-results">${cards}</div>` : '<p class="hint">Ainda não existem anúncios públicos ativos com características compatíveis nesta cidade.</p>'}
      <a class="btn secondary" href="#home">Ver todos os alertas</a>`, true), "Possíveis correspondências");
    if (ranked.length) void showAlertPhotos(ranked.map(({ occurrence }) => occurrence), ticket);
  }
  async function contactPage(id, ticket) {
    if (!UUID.test(id) || (!localPreview && !user())) return unavailable("Contato indisponível");
    const occurrence = await D.getOccurrence(id);
    if (ticket !== generation) return;
    if (!occurrence || occurrence.visibility !== "public" || occurrence.status !== "active")
      return unavailable("Contato indisponível");
    const mine = occurrence.is_owner === true || occurrence.owner_id === user()?.id;
    const authorized = localPreview
      ? occurrence.contact_enabled && /^55\d{10,11}$/.test(occurrence.contact_whatsapp || "")
      : mine || await D.hasOccurrenceContact(id);
    if (ticket !== generation) return;
    if (!authorized)
      return setPage(shell("Contato indisponível", "O responsável não habilitou contato direto para este alerta.",
        `<a class="btn secondary" href="${url("pet", id)}">Voltar ao alerta</a>`, true));
    if (mine)
      return setPage(shell("Este alerta é seu", "Gerencie a autorização de contato na edição do alerta.",
        `<a class="btn secondary" href="${url("pet", id)}">Voltar ao alerta</a>`, true));
    if (occurrence.type === "found") {
      return setPage(shell("É meu animal", "Confirme a identidade do animal com quem o encontrou.", `<a class="back-link" href="${url("pet", id)}">‹ Voltar ao alerta</a><form class="form form-page" id="real-contact-form" data-id="${esc(id)}"><label>Seu nome *<input class="control" name="claim_name" minlength="2" maxlength="80" required></label><label>Como você reconheceu o animal? *<textarea class="control" name="description" minlength="20" maxlength="600" required placeholder="Informe características que só o responsável conhece."></textarea></label><label class="check-label"><input type="checkbox" name="real_information" required><span>Confirmo que sou o tutor ou estou autorizado a contatar o responsável pelo animal.</span></label><input type="text" name="website" tabindex="-1" autocomplete="off" hidden><p class="hint">Não informe documentos, endereço residencial ou dados bancários. Combine a entrega em local seguro e apresente fotos anteriores, se necessário.</p><p class="form-error" role="alert"></p><button type="submit" class="btn primary">Preparar mensagem ao responsável</button></form><div id="contact-result" role="status" aria-live="polite"></div>`, true), "Contato do tutor");
    }
    setPage(shell("Tenho informações sobre este animal", "Descreva primeiro o que você viu. Assim o tutor recebe uma mensagem com dados úteis.",
      `<a class="back-link" href="${url("pet", id)}">‹ Voltar ao alerta</a><form class="form form-page" id="real-contact-form" data-id="${esc(id)}"><label>Quando você viu o animal? *<input class="control" type="datetime-local" name="observed_at" value="${nowLocal()}" max="${nowLocal()}" required></label><label>Em qual bairro ou ponto de referência? *<input class="control" name="area" minlength="5" maxlength="120" required placeholder="Ex.: perto da praça, bairro Centro"></label><label>O que você observou? *<textarea class="control" name="description" minlength="20" maxlength="600" required placeholder="Descreva aparência, direção e outras informações úteis."></textarea></label><label class="check-label"><input type="checkbox" name="real_information" required><span>Confirmo que tenho uma informação concreta sobre este animal, não apenas uma dúvida.</span></label><input type="text" name="website" tabindex="-1" autocomplete="off" hidden><p class="form-error" role="alert"></p><button type="submit" class="btn primary">Preparar mensagem ao tutor</button><p class="hint">O WhatsApp só será aberto após conferir o relato. A mensagem não é enviada automaticamente. Não divulgue informações pessoais desnecessárias.</p></form><div id="contact-result" role="status" aria-live="polite"></div>`, true), "Informar avistamento");
  }
  async function reportOccurrencePage(id, ticket) {
    if (!UUID.test(id)) return unavailable("Alerta indisponível para denúncia");
    if (!window.BPPermissions?.can("createReport")) return adminDenied();
    const [occurrence, existing] = await Promise.all([
      D.getOccurrence(id), D.getMyActiveOccurrenceReport(id),
    ]);
    if (ticket !== generation) return;
    if (!occurrence || occurrence.visibility !== "public"
      || occurrence.status !== "active" || (occurrence.is_owner === true && !localPreview)) {
      return unavailable("Este alerta não está disponível para denúncia");
    }
    const occurrenceType = types[occurrence.type] || "Tipo do alerta indisponível";
    const publicLocation = [occurrence.city, occurrence.region]
      .filter((value) => typeof value === "string" && value.trim())
      .map((value) => esc(value.trim())).join(" · ") || "Cidade e região aproximada indisponíveis.";
    const publicReference = typeof occurrence.public_reference === "string"
      && occurrence.public_reference.trim()
      ? esc(occurrence.public_reference.trim()) : "Sem referência pública adicional.";
    const publicDescription = typeof occurrence.description === "string"
      && occurrence.description.trim()
      ? esc(occurrence.description.trim()) : "Descrição pública indisponível.";
    const activeReport = existing && reportStatuses[existing.report_status]
      ? `<div class="notice" role="status"><strong>Você já enviou uma denúncia ativa</strong><p>Situação: ${esc(reportStatuses[existing.report_status])}. O envio repetido não cria outro protocolo.</p></div><a class="btn secondary" href="${url("pet", id)}">Voltar ao alerta</a>`
      : `<form class="form" id="real-occurrence-report-form" data-id="${esc(id)}">
          <label for="real-report-category">Motivo da denúncia *<select class="control" id="real-report-category" name="category" required><option value="">Selecione um motivo</option>${Object.entries(reportCategories).map(([value, label]) => `<option value="${value}">${label}</option>`).join("")}</select></label>
          <label for="real-report-description">Descrição complementar *<textarea class="control" id="real-report-description" name="description" minlength="10" maxlength="1000" required aria-describedby="real-report-description-help" placeholder="Explique o que deve ser analisado."></textarea></label>
          <span class="hint" id="real-report-description-help">De 10 a 1.000 caracteres. Não inclua senhas, documentos, contatos ou outros dados pessoais desnecessários.</span>
          <p class="form-error" role="alert"></p>
          <p class="hint">A denúncia será analisada pela equipe. Ela não oculta o alerta automaticamente.</p>
          <button class="btn primary" type="submit">Enviar denúncia</button>
        </form>`;
    setPage(shell("Denunciar alerta", "Informe o que merece atenção. A denúncia será encaminhada à equipe de moderação.", `<a class="back-link" href="${url("pet", id)}">‹ Voltar ao alerta</a><section class="narrow report-form-page"><article class="report-occurrence-summary" aria-labelledby="report-occurrence-summary-title"><h2 id="report-occurrence-summary-title">${esc(occurrenceType)}</h2><dl><div><dt>Cidade / região pública aproximada</dt><dd>${publicLocation}</dd></div><div><dt>Referência pública</dt><dd>${publicReference}</dd></div></dl><section class="report-occurrence-description" aria-label="Descrição pública do alerta"><h3>Descrição do alerta</h3><p>${publicDescription}</p></section><p class="report-occurrence-id"><span>Identificador técnico do alerta</span><code>${esc(id)}</code></p><p class="report-confidentiality"><strong>Confidencialidade:</strong> a pessoa que publicou este alerta não verá sua identidade.</p></article>${activeReport}</section>`, true), "Denunciar alerta");
  }
  async function showPhotos(id, ticket, admin = false) {
    const gallery = document.querySelector("#real-photo-gallery");
    if (!gallery) return;
    try {
      const rows = admin ? await D.listAdminOccurrencePhotos(id) : await D.listPhotos(id);
      if (ticket !== generation || !gallery.isConnected || !rows.length) return;
      gallery.classList.add("bp-photo-gallery");
      gallery.innerHTML = `<div class="bp-photo-track" tabindex="0" role="region" aria-label="Fotografias do anúncio"></div><div class="bp-photo-controls" hidden><button class="btn secondary small" type="button" data-action="gallery-prev" aria-label="Foto anterior">‹ Anterior</button><span aria-live="polite" class="bp-photo-count"></span><button class="btn secondary small" type="button" data-action="gallery-next" aria-label="Próxima foto">Próxima ›</button></div>`;
      const track=gallery.querySelector(".bp-photo-track"), controls=gallery.querySelector(".bp-photo-controls");
      const update=()=>{
        const index=Math.min(track.children.length-1, Math.max(0,Math.round(track.scrollLeft / Math.max(1,track.clientWidth))));
        controls.querySelector(".bp-photo-count").textContent=`${index+1} / ${track.children.length}`;
        controls.querySelector('[data-action="gallery-prev"]').disabled=index<=0;
        controls.querySelector('[data-action="gallery-next"]').disabled=index>=track.children.length-1;
      };
      for (const row of rows) {
        let source="";
        try {
          const blob=admin ? await D.downloadAdminOccurrencePhoto(id,row.storage_path) : await D.downloadPhoto(row.storage_path);
          if(ticket!==generation || !gallery.isConnected) return;
          source=URL.createObjectURL(blob); photos.push(source);
        } catch { if(ticket!==generation || !gallery.isConnected) return; }
        track.insertAdjacentHTML("beforeend",`<figure class="bp-photo-slide">${source ? `<img src="${source}" alt="Foto ${track.children.length+1} do animal" loading="lazy">` : '<span class="photo-placeholder">Foto indisponível</span>'}${!admin && row.uploaded_by===user()?.id ? `<button class="btn secondary small" data-action="delete-photo" data-id="${esc(row.id)}">Excluir foto</button>` : ""}</figure>`);
      }
      controls.hidden=rows.length<2;
      track.addEventListener("scroll",update,{passive:true});update();
    } catch { /* O anúncio permanece legível mesmo sem fotografias. */ }
  }
  async function showSightings(id, ticket, mine = true, searchActive = true) {
    try {
      const rows = localPreview ? await D.listVisibleSightings(id) : await D.listSightings(id);
      if (ticket !== generation) return;
      const target = document.querySelector("#real-sightings");
      if (!target) return;
      let proposed = [];
      try { proposed = await D.listSightingPublicLocations(rows.map((row) => row.id)); }
      catch (error) { console.error("[BuscaPet][avistamentos]", { code: error?.code, cause: error?.message }); }
      if (ticket !== generation) return;
      const locations = new Map(proposed.map((point) => [point.sighting_id, point]));
      target.innerHTML = `<h2 class="section-heading">${mine ? "Avistamentos recebidos" : "Avistamentos"} (${rows.length})</h2>${mine ? `<p class="hint">${searchActive ? "Relatos pendentes precisam de revisão. Se houver uma região marcada, você pode aprovar e publicar no mapa em uma única etapa." : "Histórico de avistamentos. A revisão e novas publicações ficam bloqueadas enquanto a busca estiver inativa."}</p>` : `<p class="hint">Acompanhe seus relatos e as regiões já autorizadas pelo tutor.</p>`}${rows.length ? `<div class="timeline">${rows.map((row) => {
        const point = locations.get(row.id);
        return `<article><b>${esc(row.area_description)}</b><p>${esc(row.description)}</p>${row.direction ? `<p>Direção informada: ${esc(row.direction)}</p>` : ""}<small>${fmtDate(row.observed_at, true)} · ${row.status === "pending" ? "Aguardando revisão" : row.status === "reviewed" ? "Revisado" : "Rejeitado"}</small>${point ? `<p class="hint">Região proposta para publicação: ${esc(point.public_description)}. ${point.approved_by_tutor ? "Divulgação autorizada." : "Ainda não divulgada."}</p>` : `<p class="hint">Sem região marcada no mapa.</p>`}<div class="actions">${mine && searchActive && point && row.status === "pending" ? `<button type="button" class="btn primary small" data-action="approve-sighting-region" data-id="${esc(row.id)}">Aprovar e publicar no mapa</button>` : ""}${mine && searchActive && row.status === "pending" ? `<button type="button" class="btn secondary small" data-action="review-sighting" data-id="${esc(row.id)}" data-status="reviewed">Marcar como revisado</button><button type="button" class="btn secondary small" data-action="review-sighting" data-id="${esc(row.id)}" data-status="rejected">Rejeitar relato</button>` : ""}${mine && row.status === "reviewed" && point && (searchActive || (localPreview && point.approved_by_tutor)) ? `<button type="button" class="btn secondary small" data-action="publish-sighting" data-id="${esc(row.id)}" data-approved="${!point.approved_by_tutor}">${point.approved_by_tutor ? "Retirar do mapa" : "Autorizar região no mapa"}</button>` : ""}</div></article>`;
      }).join("")}</div>` : '<p class="hint">Nenhum avistamento disponível.</p>'}`;
    } catch (error) { if(ticket === generation) { const target=document.querySelector("#real-sightings"); if(target) target.innerHTML = `<h2 class="section-heading">Avistamentos</h2><p>Não foi possível consultar os relatos. Tente novamente.</p><button type="button" class="btn secondary" data-action="retry">Atualizar</button>`; } console.error("[BuscaPet][avistamentos]", { code: error?.code, cause: error?.message }); }
  }
  function authPage(heading, intro, form) {
    setPage(`<div class="auth-page"><section class="auth-form-panel"><a class="logo auth-logo" href="#home">${icon("paw")}<span class="wordmark">Busca<strong>Pet</strong></span></a><div class="auth-heading"><h1>${esc(heading)}</h1><p>${esc(intro)}</p></div>${notice ? `<p class="notice" role="status">${esc(notice)}</p>` : ""}${form}</section><aside class="auth-context"><img src="${hexPhotoUrl}" alt="Cão de pelagem clara"><div><p class="eyebrow">BuscaPet</p><h2>Uma conta para acompanhar suas buscas.</h2><p>Organize alertas e receba pistas da comunidade.</p></div></aside></div>`, heading);
    notice = "";
  }
  const password = (name, label, autocomplete) => `<label>${label}<span class="password-control"><input class="control" type="password" name="${name}" autocomplete="${autocomplete}" required><button class="password-toggle" type="button" data-action="toggle-password" aria-label="Mostrar ${label.toLowerCase()}">Mostrar</button></span></label>`;
  function login() {
    authPage("Entre no BuscaPet", "Acesse sua conta para acompanhar animais, alertas e avistamentos.", `<form class="form auth-form" id="real-login"><label>E-mail<input class="control" type="email" name="email" autocomplete="email" required></label>${password("password", "Senha", "current-password")}<p class="form-error" role="alert"></p><button class="btn primary" type="submit">Entrar</button><div class="auth-links"><a href="#esqueci-senha">Esqueci minha senha</a><a href="#registro">Criar conta</a>${localPreview ? '<a href="#cadastro-empresa">Cadastrar empresa</a>' : '<a href="#verificar-email">Reenviar confirmação</a>'}</div></form>`);
  }
  function registration() {
    authPage("Crie sua conta", "Cadastre-se para organizar suas buscas e acompanhar seus animais.", `<form class="form auth-form" id="real-registration"><label>Nome completo<input class="control" name="name" autocomplete="name" minlength="2" maxlength="80" required></label><label>E-mail<input class="control" type="email" name="email" autocomplete="email" required></label>${password("password", "Senha", "new-password")}<p class="hint">Use pelo menos 8 caracteres.</p>${password("passwordConfirmation", "Confirmação da senha", "new-password")}<label class="check-label"><input type="checkbox" name="acceptTerms" required><span>Li e aceito os <a href="#termos" data-legal="termos">Termos de Uso</a>.</span></label><label class="check-label"><input type="checkbox" name="acceptPrivacy" required><span>Li a <a href="#privacidade" data-legal="privacidade">Política de Privacidade</a>.</span></label><p class="form-error" role="alert"></p><button class="btn primary" type="submit">Criar conta</button><p class="auth-footer">Já tem conta? <a href="#login">Entrar</a></p>${localPreview ? '<p class="auth-footer">Representa um negócio pet? <a href="#cadastro-empresa">Cadastre sua empresa</a></p>' : ""}${localPreview ? '<p class="hint">Sua conta e seus dados ficam armazenados neste navegador, sem sincronização entre dispositivos. Use uma senha exclusiva para o BuscaPet.</p>' : ""}</form>`);
  }

  const businessKinds = Object.freeze({
    petshop: "Pet shop", veterinary: "Clínica veterinária", grooming: "Banho e tosa",
    boarding: "Hospedagem e creche", training: "Adestramento", other: "Outros serviços pet",
  });
  function businessFields(row = {}) {
    return `<div class="form-grid"><label class="full">Nome comercial *<input class="control" name="business_name" minlength="3" maxlength="100" value="${esc(row.name || "")}" required placeholder="Nome do estabelecimento"></label>
      <label>Tipo de serviço *<select class="control" name="business_category" required>${Object.entries(businessKinds).map(([key, label]) => `<option value="${key}" ${row.category === key ? "selected" : ""}>${esc(label)}</option>`).join("")}</select></label>
      <label>Cidade *<input class="control" name="business_city" minlength="2" maxlength="80" value="${esc(row.city || "")}" required></label>
      <label>Bairro *<input class="control" name="business_region" minlength="2" maxlength="100" value="${esc(row.region || "")}" required></label>
      <label class="full">Endereço comercial *<input class="control" name="business_address" minlength="8" maxlength="200" value="${esc(row.address || "")}" required></label>
      <label>Telefone comercial com DDD *<input class="control" name="business_phone" inputmode="tel" type="tel" maxlength="30" value="${esc((row.phone || "").replace(/^55/, ""))}" required placeholder="(67) 99999-9999"></label>
      <label>Site (opcional)<input class="control" name="business_website" type="url" maxlength="200" value="${esc(row.website || "")}" placeholder="https://www.empresa.com.br"></label>
      <label class="full">Serviços oferecidos *<textarea class="control" name="business_description" minlength="20" maxlength="500" required placeholder="Descreva os serviços que sua empresa oferece aos tutores.">${esc(row.description || "")}</textarea></label>
      <label class="check-label full"><input type="checkbox" name="business_publish_consent" required><span>Autorizo a publicação do nome, endereço comercial, telefone, site e descrição do estabelecimento após aprovação.</span></label></div>`;
  }
  function businessFormData(form) {
    return {
      name: formValue(form, "business_name"), category: formValue(form, "business_category"),
      city: formValue(form, "business_city"), region: formValue(form, "business_region"),
      address: formValue(form, "business_address"), phone: formValue(form, "business_phone"),
      website: formValue(form, "business_website"), description: formValue(form, "business_description"),
      publishConsent: form.elements.business_publish_consent?.checked === true,
    };
  }
  function businessSignup() {
    if (!localPreview) return unavailable("Cadastro empresarial indisponível");
    authPage("Cadastre sua empresa", "Crie uma conta comercial e divulgue seus serviços na Rede de Apoio após aprovação.",
      `<form class="form auth-form" id="real-business-registration"><label>Nome do responsável *<input class="control" name="name" minlength="2" maxlength="80" required></label><label>E-mail de acesso *<input class="control" name="email" type="email" autocomplete="email" required></label>${password("password", "Senha", "new-password")}${password("passwordConfirmation", "Confirmar senha", "new-password")}${businessFields()}<label class="check-label"><input type="checkbox" name="acceptTerms" required><span>Aceito os <a href="#termos" data-legal="termos">Termos de Uso</a>.</span></label><label class="check-label"><input type="checkbox" name="acceptPrivacy" required><span>Li a <a href="#privacidade" data-legal="privacidade">Política de Privacidade</a>.</span></label><p class="form-error" role="alert"></p><button type="submit" class="btn primary">Solicitar cadastro empresarial</button><p class="hint">O cadastro é analisado pelo administrador e fica visível apenas após aprovação. As informações ficam neste navegador e não são sincronizadas entre dispositivos. Use uma senha exclusiva para o BuscaPet.</p><a href="#login">Já tenho conta</a></form>`);
  }
  async function myBusinessPage(ticket) {
    if (!localPreview || user()?.activeRole !== "parceiro") return adminDenied();
    const row = await D.getOwnBusiness();
    if (ticket !== generation) return;
    if (!row) return unavailable("Empresa não encontrada");
    const statuses = { pending: "Em análise", approved: "Publicado", rejected: "Revisão necessária" };
    const status = statuses[row.status] || "Em análise";
    setPage(shell("Minha empresa", "Gerencie o perfil comercial da sua empresa na Rede de Apoio.",
      `<section class="notice" role="status"><strong>Situação do cadastro: ${esc(status)}</strong><p>${row.status === "approved"
      ? "Seu perfil aparece na Rede de Apoio deste navegador."
      : row.status === "pending" ? "Aguardando análise do administrador. Seu perfil ainda não aparece para visitantes."
      : "Seu perfil precisa de ajustes para ser novamente aprovado."}</p>${row.review_reason ? `<p>Retorno da análise: ${esc(row.review_reason)}</p>` : ""}</section>
      <form class="form form-page" id="real-business-profile">${businessFields(row)}<p class="form-error" role="alert"></p><button type="submit" class="btn primary">Salvar dados comerciais</button><p class="hint">Alterações enviam o perfil novamente para análise. Não use este cadastro para armazenar endereço residencial ou informações pessoais.</p></form><div class="actions"><a class="btn secondary" href="#services">Ver Rede de Apoio</a></div>`, true), "Minha empresa");
  }
  function forgot() {
    if (localPreview) return authPage("Recuperar acesso", "Informe o e-mail e o código de recuperação fornecido no cadastro.", '<form class="form auth-form" id="real-forgot"><label>E-mail<input class="control" type="email" name="email" autocomplete="email" required></label><label>Código de recuperação<input class="control" name="recovery_code" minlength="12" maxlength="12" autocomplete="off" required></label><p class="form-error" role="alert"></p><button class="btn primary" type="submit">Continuar</button><a href="#login">Voltar ao login</a><p class="hint">Use o código de recuperação recebido no cadastro. As instruções não são enviadas por e-mail.</p></form>');
    authPage("Recuperar senha", "Se houver uma conta para este e-mail, enviaremos instruções.", `<form class="form auth-form" id="real-forgot"><label>E-mail<input class="control" type="email" name="email" autocomplete="email" required></label><p class="form-error" role="alert"></p><p class="form-success" role="status"></p><button class="btn primary" type="submit">Enviar instruções</button><a href="#login">Voltar ao login</a></form>`);
  }
  function reset() {
    if (!A.canResetPassword?.()) return authPage("Link indisponível", "Solicite uma nova recuperação de acesso.", '<a class="btn primary" href="#esqueci-senha">Recuperar acesso</a>');
    authPage("Definir nova senha", "Escolha uma nova senha para sua conta.", `<form class="form auth-form" id="real-reset">${password("password", "Nova senha", "new-password")}${password("passwordConfirmation", "Confirmação", "new-password")}<p class="form-error" role="alert"></p><button class="btn primary" type="submit">Salvar nova senha</button></form>`);
  }
  function verifyEmail() {
    if (localPreview) return authPage("Conta criada", "Seu cadastro foi concluído. Entre com seu e-mail e senha.", '<a class="btn primary" href="#login">Ir para o login</a>');
    // Igual para conta nova ou existente: a tela não revela cadastros nem afirma um envio que pode não ter ocorrido.
    authPage("Confirme seu e-mail", "Se este for um cadastro novo, você receberá um link para ativar a conta.", `<p class="notice"><strong>Já tem conta com este e-mail?</strong> Nesse caso, nenhuma mensagem é enviada: entre ou recupere a senha.</p><form class="form auth-form" id="real-resend"><p class="hint">Não recebeu? Confira a caixa de spam ou peça outro envio.</p><label>E-mail<input class="control" type="email" name="email" autocomplete="email" value="${esc(user()?.email || verificationEmail)}" required></label><p class="form-error" role="alert"></p><p class="form-success" role="status"></p><button class="btn secondary" type="submit">Reenviar confirmação</button></form><div class="actions"><a class="btn primary" href="#login">Voltar ao login</a><a class="btn secondary" href="#esqueci-senha">Recuperar senha</a></div>`);
  }
  async function pets(ticket) {
    const rows = await D.listOwnPets();
    if (ticket !== generation) return;
    setPage(shell("Meus animais", "Cadastre e atualize os animais sob sua responsabilidade.", `<div class="actions"><a class="btn primary" href="#novo-animal">Cadastrar animal</a><a class="btn secondary" href="#agenda">Agenda de cuidados</a></div>${rows.length ? `<div class="alert-grid">${rows.map((row) => `<article class="pet"><div class="pet-body"><span class="tag">${species[row.species]}</span><h3>${esc(row.name)}</h3><p>${esc(row.breed || "Raça não informada")}</p><div class="actions"><a class="btn secondary small" href="${url("animal", row.id)}">Ver detalhes</a><a class="btn secondary small" href="${url("editar-animal", row.id)}">Editar</a>${tutorCare ? `<a class="btn secondary small" href="${url("carteirinha", row.id)}">Carteirinha</a>` : ""}</div></div></article>`).join("")}</div>` : empty("Nenhum animal cadastrado", "Comece pelo cadastro de um animal.")}`), "Meus animais");
  }
  async function showPetPhotos(petId, ticket, targetId) {
    const target = document.querySelector(`#${targetId}`);
    if (!target) return;
    try {
      const rows = await D.listPetPhotos(petId);
      if (ticket !== generation || !document.querySelector(`#${targetId}`)) return;
      target.dataset.count = String(rows.length);
      if (!rows.length) { target.innerHTML = '<p class="hint">Nenhuma fotografia cadastrada.</p>'; return; }
      target.innerHTML = "";
      for (const row of rows) {
        const blob = await D.downloadPhoto(row.storage_path);
        if (ticket !== generation) return;
        const source = URL.createObjectURL(blob);
        photos.push(source);
        target.insertAdjacentHTML("beforeend", `<figure><img src="${source}" alt="Foto privada de animal" loading="lazy">${row.is_cover ? '<figcaption>Foto de capa</figcaption>' : ""}<div class="actions"><button type="button" class="btn secondary small" data-action="set-pet-cover" data-id="${esc(row.id)}" ${row.is_cover ? "disabled" : ""}>Usar como capa</button><button type="button" class="btn danger small" data-action="delete-pet-photo" data-id="${esc(row.id)}">Excluir</button></div></figure>`);
      }
    } catch { target.innerHTML = '<p class="hint">Não foi possível carregar as fotos privadas.</p>'; }
  }
  async function petForm(id, ticket) {
    const row = id ? await D.getPet(id) : null;
    if (ticket !== generation) return;
    if (id && !row) return unavailable("Animal indisponível", "Este animal não existe, foi excluído ou pertence a outra conta.");
    setPage(shell(id ? "Editar animal" : "Cadastrar animal", "Dados visíveis somente para você nesta área.", `<form class="form form-page" id="real-pet-form" data-id="${esc(id || "")}"><div class="form-grid"><label>Nome ou identificação *<input class="control" name="name" value="${esc(row?.name || "")}" maxlength="80" required></label><label>Espécie *<select class="control" name="species" required>${Object.entries(species).map(([key, label]) => `<option value="${key}" ${row?.species === key ? "selected" : ""}>${label}</option>`).join("")}</select></label><label>Raça<input class="control" name="breed" value="${esc(row?.breed || "")}" maxlength="120"></label><label>Sexo<select class="control" name="sex"><option value="">Não informado</option><option value="female" ${row?.sex === "female" ? "selected" : ""}>Fêmea</option><option value="male" ${row?.sex === "male" ? "selected" : ""}>Macho</option><option value="unknown" ${row?.sex === "unknown" ? "selected" : ""}>Desconhecido</option></select></label><label>Porte<select class="control" name="size"><option value="">Não informado</option><option value="small" ${row?.size === "small" ? "selected" : ""}>Pequeno</option><option value="medium" ${row?.size === "medium" ? "selected" : ""}>Médio</option><option value="large" ${row?.size === "large" ? "selected" : ""}>Grande</option><option value="unknown" ${row?.size === "unknown" ? "selected" : ""}>Desconhecido</option></select></label><label>Pelagem<input class="control" name="coat_description" value="${esc(row?.coat_description || "")}" maxlength="500"></label><label class="full">Características marcantes<textarea class="control" name="distinctive_features" maxlength="500">${esc(row?.distinctive_features || "")}</textarea></label><label class="full">Fotografias<input class="control" id="pet-photo-input" type="file" name="pet_photos" accept="image/jpeg,image/png,image/webp" multiple><span class="hint">Foto de capa e até quatro fotos adicionais. JPEG, PNG ou WebP, até 5 MiB por arquivo.</span></label><div class="photo-preview-list full" id="pet-photo-preview" aria-live="polite"></div></div>${id ? '<section><h2 class="section-heading">Fotos cadastradas</h2><div class="photo-gallery" id="pet-photo-gallery" data-count="0" aria-live="polite"></div></section>' : ""}<p class="form-error" role="alert"></p><div class="actions"><button class="btn primary" type="submit">Salvar animal</button><a class="btn secondary" href="#meus-animais">Cancelar</a></div></form>`, true), id ? "Editar animal" : "Cadastrar animal");
    enableDraft(document.querySelector("#real-pet-form"), "pet", id || "new", ["name", "species", "breed", "sex", "size", "coat_description", "distinctive_features"], row?.updated_at);
    if (id) void showPetPhotos(id, ticket, "pet-photo-gallery");
  }
  async function petDetail(id, ticket) {
    const row = await D.getPet(id);
    if (ticket !== generation) return;
    if (!row) return unavailable("Animal indisponível", "Este animal não existe, foi excluído ou pertence a outra conta.");
    setPage(shell(row.name, "Cadastro privado do animal.", `<div class="photo-gallery" id="pet-photo-gallery" data-count="0" aria-live="polite"></div><dl class="account-details"><div><dt>Espécie</dt><dd>${species[row.species]}</dd></div><div><dt>Raça</dt><dd>${esc(row.breed || "Não informada")}</dd></div><div><dt>Pelagem</dt><dd>${esc(row.coat_description || "Não informada")}</dd></div><div><dt>Características</dt><dd>${esc(row.distinctive_features || "Não informadas")}</dd></div></dl><div class="actions"><a class="btn primary" href="${url("editar-animal", id)}">Editar</a><button class="btn danger" data-action="delete-pet" data-id="${esc(id)}">Excluir animal</button>${tutorCare ? `<a class="btn primary" href="${url("carteirinha", id)}">Carteirinha digital</a><a class="btn secondary" href="${url("agenda", id)}">Agenda deste animal</a>` : ""}<a class="btn secondary" href="#meus-animais">Voltar</a></div>`, true), row.name);
    void showPetPhotos(id, ticket, "pet-photo-gallery");
    if (localPreview) {
      const occurrences = (await D.listOwnOccurrences()).filter(item => item.pet_id === id);
      const results = await Promise.all(occurrences.map(async item => ({item, sightings:await D.listSightings(item.id)})));
      if(ticket !== generation) return;
      document.querySelector("#real-screen .page")?.insertAdjacentHTML("beforeend", `<section><h2 class="section-heading">Alertas e avistamentos</h2>${results.length ? results.map(({item,sightings}) => `<article class="notice"><b>${esc(types[item.type])} · ${esc(states[item.status])}</b><p>${esc(item.region)} · ${esc(item.city)}</p><p>${sightings.length} avistamento(s) · ${sightings.filter(row=>row.status==="pending").length} aguardando revisão</p><a class="btn secondary small" href="${url("pet",item.id)}">Ver alerta e avistamentos</a></article>`).join("") : "<p>Nenhum alerta vinculado a este animal.</p>"}</section>`);
    }
  }

  const careKinds = Object.freeze({
    vaccination: "Vacinação", vet: "Consulta veterinária", grooming: "Banho e tosa",
    medication: "Medicamentos", other: "Outro cuidado",
  });
  async function petCardPage(id, ticket) {
    if (!tutorCare || !UUID.test(id)) return unavailable("Carteirinha indisponível");
    const [pet, card] = await Promise.all([D.getPet(id), D.getPetCard(id)]);
    if (ticket !== generation) return;
    if (!pet) return unavailable("Animal indisponível", "Este animal não existe, foi excluído ou pertence a outra conta.");
    const current = card || {};
    const field = (label, key, limit) =>
      `<label>${label}<textarea class="control" name="${key}" maxlength="${limit}" rows="2">${esc(current[key] || "")}</textarea></label>`;
    setPage(shell("Carteirinha de " + pet.name, "Guarde informações importantes do seu pet para consultas futuras.",
      `<a class="back-link" href="${url("animal", id)}">‹ Voltar ao animal</a>
      <section class="pet-health-summary"><span class="tag">${esc(species[pet.species] || "Pet")}</span><h2>${esc(pet.name)}</h2><p>${esc(pet.breed || "Raça não informada")}</p><p class="hint">Dados privados: somente esta conta pode visualizar e editar esta carteirinha.</p></section>
      <form class="form form-page" id="real-pet-card-form" data-pet="${esc(id)}">
        <div class="form-grid">
          <label>Data de nascimento<input class="control" type="date" name="birth_date" value="${esc(current.birth_date || "")}"></label>
          <label>Peso (kg)<input class="control" type="text" inputmode="decimal" name="weight_kg" maxlength="8" placeholder="Ex.: 12,5" value="${esc(current.weight_kg || "")}"></label>
          <label class="full">Microchip / identificação<input class="control" name="microchip" maxlength="40" value="${esc(current.microchip || "")}" autocomplete="off"></label>
          ${field("Histórico de vacinas (preenchimento manual)", "vaccines", 500)}
          ${field("Alergias conhecidas", "allergies", 500)}
          ${field("Medicamentos informados pelo tutor", "medications", 500)}
          ${field("Observações", "notes", 600)}
        </div><p class="form-error" role="alert"></p>
        <div class="actions"><button class="btn primary" type="submit">Salvar carteirinha</button><a class="btn secondary" href="${url("agenda", id)}">Ver agenda</a></div>
        <p class="hint">Este registro é informativo e não substitui carteira de vacinação, prontuário ou orientação veterinária.</p>
      </form>`, true), "Carteirinha do pet");
  }
  async function careAgenda(petId, ticket) {
    if (!tutorCare) return unavailable("Agenda indisponível");
    const [pets, entries] = await Promise.all([D.listOwnPets(), D.listCareEvents()]);
    if (ticket !== generation) return;
    if (petId && !pets.some((pet) => pet.id === petId)) return unavailable("Animal indisponível", "Este animal não existe, foi excluído ou pertence a outra conta.");
    const today = nowLocal().slice(0, 10);
    const petsMap = new Map(pets.map((p) => [p.id, p.name]));
    const filtered = entries.filter((entry) => !petId || entry.pet_id === petId)
      .sort((a, b) => Boolean(a.completed_at) - Boolean(b.completed_at) || a.date.localeCompare(b.date));
    const cards = filtered.map((entry) => {
      const late = !entry.completed_at && entry.date < today;
      const status = entry.completed_at ? "Concluído" : late ? "Atrasado" : "Agendado";
      const stamp = new Date(entry.date + "T12:00:00").toLocaleDateString("pt-BR");
      return `<article class="care-event"><div><span class="tag">${esc(careKinds[entry.category] || "Cuidados")}</span><span class="tag">${status}</span></div><h3>${esc(entry.title)}</h3><p><strong>${esc(petsMap.get(entry.pet_id) || "Meu pet")}</strong> · ${esc(stamp)}</p>${entry.notes ? `<p>${esc(entry.notes)}</p>` : ""}<div class="actions"><button type="button" class="btn secondary small" data-action="care-toggle" data-id="${esc(entry.id)}" data-done="${entry.completed_at ? "false" : "true"}">${entry.completed_at ? "Reabrir" : "Marcar concluído"}</button><button type="button" class="btn danger small" data-action="care-delete" data-id="${esc(entry.id)}">Excluir</button></div></article>`;
    }).join("");
    setPage(shell("Agenda de cuidados", "Organize os próximos cuidados com os seus animais.",
      `<div class="actions"><a class="btn secondary" href="#meus-animais">Meus animais</a>${petId ? '<a class="btn secondary" href="#agenda">Ver todos</a>' : ""}</div>
      ${pets.length ? `<form class="form form-page" id="real-care-form" data-return="${esc(petId || "")}">
        <h2 class="section-heading">Adicionar compromisso</h2>
        <div class="form-grid">
        <label>Animal *<select class="control" name="pet_id" required>${pets.map((pet) => `<option value="${esc(pet.id)}" ${pet.id === petId ? "selected" : ""}>${esc(pet.name)}</option>`).join("")}</select></label>
        <label>Tipo *<select class="control" name="category" required>${Object.entries(careKinds).map(([key, label]) => `<option value="${key}">${label}</option>`).join("")}</select></label>
        <label>Data *<input type="date" class="control" name="date" value="${today}" required></label>
        <label class="full">Título *<input class="control" name="title" minlength="3" maxlength="100" placeholder="Ex.: Consulta de rotina" required></label>
        <label class="full">Observações<textarea class="control" name="notes" maxlength="300" rows="2" placeholder="Horário combinado ou informações úteis"></textarea></label>
        </div><p class="form-error" role="alert"></p><button class="btn primary" type="submit">Salvar compromisso</button></form>` : '<p>Cadastre um animal para começar a utilizar a agenda.</p><a class="btn primary" href="#novo-animal">Cadastrar animal</a>'}
      <section aria-labelledby="care-list-title"><h2 id="care-list-title" class="section-heading">Compromissos</h2>
        ${filtered.length ? `<div class="care-list">${cards}</div>` : '<p class="hint">Nenhum cuidado registrado para este filtro.</p>'}
      </section><p class="hint">${localPreview ? "Os compromissos ficam neste navegador." : "Os compromissos ficam na sua conta privada."} O BuscaPet não envia lembretes automáticos nesta versão.</p>`, true), "Agenda de cuidados");
  }
  async function occurrenceForm(id, type, ticket) {
    const row = id ? await D.getOccurrence(id) : null;
    if (ticket !== generation) return;
    if (id && (!row || row.is_owner !== true)) return unavailable("Alerta indisponível", "Este alerta não existe, foi removido ou não está público.");
    if (id && !localPreview) {
      row.contact_whatsapp = await D.getOccurrenceContact(id);
      row.contact_enabled = Boolean(row.contact_whatsapp);
      if (ticket !== generation) return;
    }
    const kind = row?.type || (type === "found" ? "found" : "lost");
    const pets = kind === "lost" ? await D.listOwnPets() : [];
    const legacyPet = kind === "found" && row?.pet_id && !row.found_traits ? await D.getPet(row.pet_id) : null;
    const traits = row?.found_traits || legacyPet || {};
    if (ticket !== generation) return;
    const showPicker = localPreview || (kind === "lost" && (!row || (row.status === "active" && row.visibility === "public")));
    let initial = null;
    if (id && showPicker) {
      try { initial = await D.getOccurrencePublicLocation(id); }
      catch (error) { console.error("[BuscaPet][localização]", { code: error?.code, cause: error?.message }); }
      if (ticket !== generation) return;
    }
    const traitSelect = (name,label,options,value) => `<label>${label}<select class="control" name="${name}">${Object.entries(options).map(([key,title])=>`<option value="${key}" ${key === (value || "unknown") ? "selected" : ""}>${title}</option>`).join("")}</select></label>`;
    const foundFields = `<h2 class="section-heading full">Características do animal encontrado</h2>${traitSelect("found_species","Espécie",{unknown:"Não identificada",dog:"Cão",cat:"Gato",other:"Outro"},traits.species)}${traitSelect("found_size","Porte",{unknown:"Não identificado",small:"Pequeno",medium:"Médio",large:"Grande"},traits.size)}${traitSelect("found_sex","Sexo",{unknown:"Não identificado",female:"Fêmea",male:"Macho"},traits.sex)}<label>Raça (se souber)<input class="control" name="found_breed" maxlength="120" value="${esc(traits.breed || "")}"></label><label class="full">Cor e pelagem<input class="control" name="found_coat" maxlength="500" value="${esc(traits.coat_description || "")}"></label><p class="hint full">Não é necessário cadastrar este animal na sua conta. Informe apenas o que conseguiu observar.</p>`;
    setPage(shell(id ? "Editar alerta" : types[kind], kind === "found" ? "Informe onde encontrou o animal e como o tutor poderá entrar em contato." : "Escolha um animal para reaproveitar os dados e as fotos autorizadas.", `<form class="form form-page" id="real-occurrence-form" data-id="${esc(id || "")}" data-unpublished="${row?.visibility === "private" && localPreview ? "true" : "false"}"><input type="hidden" name="type" value="${kind}"><div class="form-grid">${kind === "lost" ? `<label>Animal vinculado<select class="control" name="pet_id" id="occurrence-pet" ${!localPreview ? (id ? "disabled" : "required") : ""}><option value="">${localPreview ? "Sem vínculo" : "Selecione um animal"}</option>${pets.map((pet) => `<option value="${esc(pet.id)}" ${pet.id === row?.pet_id ? "selected" : ""}>${esc(pet.name)}</option>`).join("")}</select></label><p class="hint" id="occurrence-pet-hint">O animal precisa pertencer à sua conta. <a href="#novo-animal">Cadastrar animal</a></p>` : (localPreview || !id) ? foundFields : '<p class="hint full">Características registradas na publicação; não são alteradas neste formulário.</p>'}<label>Cidade *<input class="control" name="city" value="${esc(row?.city || "")}" maxlength="80" required></label><label>Bairro ou região *<input class="control" name="region" value="${esc(row?.region || "")}" maxlength="100" required></label><label>Referência pública aproximada<input class="control" name="public_reference" value="${esc(row?.public_reference || "")}" maxlength="200"></label><label>${kind === "found" ? "Data e hora do encontro" : "Última vez que foi visto"} *<input class="control" type="datetime-local" name="last_seen_at" value="${row?.last_seen_at ? esc(new Date(new Date(row.last_seen_at).getTime() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16)) : nowLocal()}" max="${nowLocal()}" required></label>${kind === "lost" ? `<label>Recompensa opcional (R$)<input class="control" type="number" min="0" max="1000000" step="0.01" name="reward" value="${row ? (row.reward_cents / 100).toFixed(2) : ""}"></label>` : ""}<label class="full">Descrição *<textarea class="control" name="description" minlength="10" maxlength="2000" required>${esc(row?.description || "")}</textarea></label><label class="full">${kind === "found" ? "WhatsApp para contato do tutor (obrigatório em alerta público)" : "WhatsApp para receber pistas (opcional)"}<input class="control" name="contact_whatsapp" type="tel" autocomplete="tel" inputmode="tel" maxlength="22" placeholder="(67) 99999-9999" value="${esc(row?.contact_whatsapp ? row.contact_whatsapp.replace(/^55/, "") : "")}"><span class="hint">Informe um número brasileiro com DDD. Disponível apenas a contas autenticadas e autorizadas.</span></label><label class="check-label full"><input type="checkbox" name="contact_enabled" ${row?.contact_enabled ? "checked" : ""}><span>${kind === "found" ? "Autorizo que o tutor entre em contato comigo pelo WhatsApp após preencher o formulário." : "Autorizo que pessoas com pistas reais abram uma conversa comigo pelo WhatsApp após preencher o formulário."}</span></label>${row?.visibility === "private" && localPreview ? `<p class="hint full">Este registro ainda não foi publicado. Ao salvar, ele ficará disponível publicamente. Confira as informações antes de continuar.</p>` : ""}${kind === "lost" ? `<label class="check-label full"><input type="checkbox" name="reuse_pet_photos"><span>Adicionar fotos cadastradas do meu animal a este alerta.</span></label><p class="hint full">A confirmação associa até cinco fotos do animal a este alerta. Elas só aparecem no feed se o alerta for público.</p>` : ""}<label class="full">${id ? "Substituir foto principal (opcional)" : kind === "found" ? "Fotos do animal encontrado (opcional)" : "Fotos do anúncio (opcional)"}<input class="control" type="file" name="photo" ${!id ? "multiple" : ""} accept="image/jpeg,image/png,image/webp"><span class="hint">JPEG, PNG ou WebP, até 5 MiB. ${id ? "Selecione outra foto para substituir a principal. As demais fotos serão preservadas." : "Você pode selecionar até cinco fotos. As imagens são reprocessadas para remover metadados antes do envio."}</span></label></div><label class="check-label"><input type="checkbox" name="rights" required><span>Confirmo que posso usar as informações e a foto.</span></label><p class="form-error" role="alert"></p><div class="actions"><button class="btn primary" type="submit">${row?.visibility === "private" && localPreview ? "Salvar e publicar" : id ? "Salvar alterações" : "Publicar alerta"}</button><a class="btn secondary" href="${id ? url("pet", id) : "#home"}">Cancelar</a></div></form>`, true), id ? "Editar alerta" : types[kind]);
    const grid = document.querySelector("#real-occurrence-form .form-grid");
    if (grid && showPicker) {
      grid.insertAdjacentHTML("beforeend", pointPickerMarkup("occurrence", kind === "found"));
      mountPointPicker("occurrence", initial);
      if (initial) {
        grid.querySelector('[name="location_description"]').value = initial.public_description || "";
        grid.querySelector('[name="location_consent"]').checked = true;
      }
    }
    const occurrenceDraft = enableDraft(document.querySelector("#real-occurrence-form"), `occurrence-${kind}`, id || "new", ["pet_id", "city", "region", "public_reference", "last_seen_at", "reward", "description", "type", "reuse_pet_photos", "location_description", ...(localPreview ? ["contact_whatsapp", "contact_enabled"] : []), "found_species", "found_size", "found_sex", "found_breed", "found_coat"], row?.updated_at);
    if (occurrenceDraft.restored) {
      const status = document.querySelector("#real-occurrence-form .draft-status");
      if (status) status.textContent += " Selecione novamente a região no mapa para continuar.";
    }
  }

  async function dashboard(ticket) {
    const [petsResult, occurrencesResult, careResult] = await Promise.allSettled([
      D.listOwnPets(), D.listOwnOccurrences(),
      tutorCare ? D.listCareEvents() : Promise.resolve([]),
    ]);
    if (ticket !== generation) return;
    if (petsResult.status === "rejected") throw petsResult.reason;
    if (occurrencesResult.status === "rejected" && occurrencesResult.reason?.code !== "NOT_PUBLISHED")
      throw occurrencesResult.reason;
    const pets = petsResult.value;
    const occurrencesAvailable = occurrencesResult.status === "fulfilled";
    const occurrences = occurrencesAvailable ? occurrencesResult.value : [];
    const active = occurrences.filter((row) => row.status === "active").length;
    const openCare = tutorCare && careResult.status === "fulfilled"
      ? careResult.value.filter((entry) => !entry.completed_at).sort((a, b) => a.date.localeCompare(b.date))
      : [];
    const today = nowLocal().slice(0, 10);
    const petNames = new Map(pets.map((pet) => [pet.id, pet.name]));
    const careItems = openCare.slice(0, 3).map((entry) => {
      const stamp = new Date(entry.date + "T12:00:00").toLocaleDateString("pt-BR");
      const late = entry.date < today;
      return `<li class="dashboard-care-row"><div><strong>${esc(entry.title)}</strong><span>${esc(petNames.get(entry.pet_id) || "Meu pet")} · ${esc(careKinds[entry.category] || "Cuidado")}</span></div><div><time datetime="${esc(entry.date)}">${esc(stamp)}</time>${late ? '<small class="dashboard-care-late">Atrasado</small>' : ""}</div></li>`;
    }).join("");
    const careMarkup = tutorCare
      ? `<section class="dashboard-care-panel" aria-labelledby="dashboard-care-title">
          <div class="dashboard-section-heading"><div><h2 id="dashboard-care-title">Próximos cuidados</h2><p>Veja os compromissos dos seus animais.</p></div>
          <a class="btn secondary small" href="#agenda">Abrir agenda</a></div>
          ${careResult.status === "rejected" ? '<p class="hint">Não foi possível consultar os cuidados agora. Abra a agenda para tentar novamente.</p>'
            : openCare.length ? `<ul class="dashboard-care-list">${careItems}</ul>`
            : '<p class="hint">Não há cuidados pendentes. Cadastre um compromisso na sua agenda.</p>'}
        </section>` : "";
    let pendingSightings = null;
    if (localPreview && occurrencesAvailable) {
      const results = await Promise.allSettled(occurrences.map((row) => D.listSightings(row.id)));
      if (ticket !== generation) return;
      if (results.every((result) => result.status === "fulfilled"))
        pendingSightings = results.flatMap((result) => result.value).filter((row) => row.status === "pending").length;
    }
    const occurrencesMarkup = occurrencesAvailable
      ? (occurrences.length ? `<div class="alert-grid">${occurrences.map(alertCard).join("")}</div>`
        : empty("Nenhum alerta", "Publique um alerta para começar."))
      : '<section class="notice warn" role="status"><strong>Meus alertas ainda não estão disponíveis neste ambiente.</strong><p>O contrato seguro de leitura da sua conta ainda não foi publicado. Seus dados não foram substituídos e nenhuma informação de outra conta foi consultada.</p><button class="btn secondary" type="button" data-action="retry">Tentar novamente</button></section>';
    const metrics = [
      [pets.length, "Meus animais"],
      [occurrencesAvailable ? active : "—", "Buscas ativas"],
      [occurrencesAvailable ? occurrences.length : "—", "Meus alertas"],
      ...(localPreview ? [[pendingSightings ?? "—", "Pistas pendentes"],
        [careResult.status === "fulfilled" ? openCare.length : "—", "Cuidados pendentes"]] : []),
    ];
    setPage(shell("Minha área", "Acompanhe seus animais, buscas e próximos cuidados.",
      `<div class="actions dashboard-quick-actions"><a class="btn primary" href="#novo-animal">Cadastrar animal</a>
        <a class="btn secondary" href="#publicar/lost">Meu pet sumiu</a>
        <a class="btn secondary" href="#publicar/found">Encontrei um pet</a>
        <a class="btn secondary" href="#meus-animais">Meus animais</a>
        ${tutorCare ? '<a class="btn secondary" href="#agenda">Agenda de cuidados</a>' : ""}${favoritesEnabled ? '<a class="btn secondary" href="#favoritos">Meus favoritos</a>' : ""}
      </div>
      <div class="dashboard-summary dashboard-summary-tutor" aria-label="Resumo da minha conta">
        ${metrics.map(([number, label]) => `<div><b>${number}</b><span>${label}</span></div>`).join("")}
      </div>
      ${careMarkup}
      <section aria-labelledby="dashboard-alerts-heading">
        <div class="dashboard-section-heading"><div><h2 id="dashboard-alerts-heading">Meus alertas</h2><p>Acompanhe suas publicações e os relatos recebidos.</p></div>
          <a class="btn secondary small" href="#publicar/lost">Criar alerta</a></div>
        ${occurrencesMarkup}
      </section>`), "Minha área");
    if (occurrencesAvailable && occurrences.length)
      void showAlertPhotos(occurrences.filter((row) => row.visibility === "public"), ticket, true);
  }
  function metric(value) {
    const number = Number(value);
    return Number.isFinite(number) ? number.toLocaleString("pt-BR") : "—";
  }
  function adminMetric(iconName, value, label, detail = "") {
    return `<article class="admin-metric"><span class="admin-metric-icon">${icon(iconName)}</span><div><b>${metric(value)}</b><h3>${esc(label)}</h3>${detail ? `<p>${esc(detail)}</p>` : ""}</div></article>`;
  }
  async function localAdminPage(section = "", detailId = "", ticket = generation) {
    if (!localPreview || !window.BPPermissions?.can("viewAdminDashboard")) return adminDenied();
    const data = await D.localAdminSnapshot();
    if (ticket !== generation) return;
    const links = [["", "Visão geral"], ["usuarios", "Usuários"], ["empresas", "Empresas"], ["ocorrencias", "Ocorrências"], ["denuncias", "Denúncias"], ["moderacao", "Central de moderação"]];
    const nav = `<nav class="admin-nav" aria-label="Navegação administrativa">${links.map(([key, label]) => `<a href="#admin${key ? `/${key}` : ""}" ${section === key ? 'class="active" aria-current="page"' : ""}>${label}</a>`).join("")}</nav>`;
    const header = `<header class="admin-header"><div><span class="admin-eyebrow">Gestão da comunidade</span><h1>Administração</h1><p>Gerencie usuários, alertas, denúncias e ações de moderação.</p></div><div class="admin-header-actions"><button class="btn plain" type="button" data-action="logout">Sair</button></div></header>`;
    const label = (row) => `${types[row.type] || "Alerta"} · ${row.city || "Cidade não informada"} · ${row.region || "Região não informada"}`;
    const status = (row) => row.visibility === "under_review" ? "Oculta" : row.visibility === "public" ? "Visível" : "Não publicada";
    const history = `<section class="admin-group"><h2>Histórico administrativo</h2>${data.history.length ? `<ol class="admin-audit-list">${data.history.map((entry) => `<li><strong>${esc(({ hide: "Publicação ocultada", restore: "Publicação restaurada", resolved: "Denúncia aprovada", dismissed: "Denúncia rejeitada", in_review: "Análise iniciada", active: "Tutor ativado", suspended: "Tutor desativado" })[entry.decision] || entry.decision)}</strong><span>${esc(fmtDate(entry.created_at, true))} · ${esc(entry.actor_name)} · ação registrada</span><p>${esc(entry.reason)}</p></li>`).join("")}</ol>` : '<p class="hint">Nenhuma ação administrativa registrada.</p>'}</section>`;
    const activities = [
      ...data.pets.map((row) => ({ at: row.created_at, text: `Animal cadastrado: ${row.name}` })),
      ...data.occurrences.map((row) => ({ at: row.created_at, text: `Ocorrência publicada: ${label(row)}` })),
      ...data.reports.map((row) => ({ at: row.created_at, text: "Denúncia registrada" })),
      ...data.history.map((row) => ({ at: row.created_at, text: `Decisão administrativa: ${row.decision}` })),
    ].sort((a, b) => String(b.at).localeCompare(String(a.at))).slice(0, 5);
    const actionForm = (kind, id, decision, title) => `<form class="form local-admin-action" data-kind="${kind}" data-id="${esc(id)}" data-decision="${decision}"><label>${esc(title)}: motivo da decisão *<textarea class="control" name="reason" minlength="10" maxlength="500" required></textarea></label><p class="form-error" role="alert"></p><button class="btn ${decision === "hide" || decision === "suspended" ? "danger" : "secondary"}" type="submit">${esc(title)}</button></form>`;
    const occurrenceItem = (row) => {
      const pet=data.pets.find(p=>p.id===row.pet_id), owner=data.users.find(u=>u.id===row.owner_id);
      const pending=data.reports.filter(report=>report.occurrence_id===row.id && ["open","in_review"].includes(report.report_status)).length;
      return `<article class="local-admin-item"><h3>${esc(pet?.name && row.type==="lost" ? pet.name+" · "+label(row) : label(row))}</h3><p>${esc(row.type==="found" && row.status==="active" ? "Aguardando responsável" : states[row.status] || row.status)} · ${status(row)} · ${esc(fmtDate(row.created_at,true))}</p><p>Publicado por: ${esc(owner?.name || "Responsável indisponível")}${pending ? ` · ${pending} denúncia(s) pendente(s)` : ""}</p><p class="admin-occurrence-description">${esc((row.description||"").slice(0,180))}</p><a class="btn secondary small" href="#admin/ocorrencias/${esc(row.id)}">Visualizar anúncio</a></article>`;
    };
    const reportItem = (row) => { const occurrence = data.occurrences.find((item) => item.id === row.occurrence_id); return `<article class="local-admin-item"><h3>${esc(reportCategories[row.category] || row.category)}</h3><p>${esc(label(occurrence || {}))} · ${esc(reportStatuses[row.report_status] || row.report_status)} · ação registrada</p><a class="btn secondary small" href="#admin/denuncias/${esc(row.id)}">Ver detalhes</a></article>`; };
    let content = "";
    if (!section) {
      const pending = data.reports.filter((row) => ["open", "in_review"].includes(row.report_status)).length;
      const pendingBusinesses = (data.businesses || []).filter((item) => item.status === "pending").length;
      content = `<div class="admin-content-heading"><h2>Indicadores gerais</h2><p>Acompanhe os indicadores e as atividades mais recentes.</p></div><div class="admin-metrics">${adminMetric("user", data.users.length, "Usuários")}${adminMetric("paw", data.pets.length, "Animais")}${adminMetric("search", data.occurrences.length, "Ocorrências")}${adminMetric("search", data.occurrences.filter((row) => row.status === "active").length, "Ativas")}${adminMetric("heart", data.occurrences.filter((row) => row.status !== "active").length, "Encerradas ou localizadas")}${adminMetric("shield", pending, "Denúncias pendentes")}${adminMetric("shield", pendingBusinesses, "Empresas aguardando aprovação")}${adminMetric("shield", pending + data.occurrences.filter((row) => row.visibility === "under_review").length, "Registros aguardando moderação")}</div><div class="actions">${links.slice(1).map(([key, name]) => `<a class="btn secondary" href="#admin/${key}">${name}</a>`).join("")}</div><section class="admin-group"><h2>Atividades recentes</h2>${activities.length ? `<ol class="admin-audit-list">${activities.map((item) => `<li><strong>${esc(item.text)}</strong><span>${esc(fmtDate(item.at, true))} · ocorrência cadastrada</span></li>`).join("")}</ol>` : '<p class="hint">Nenhuma atividade registrada.</p>'}</section>${history}`;
    } else if (section === "empresas") {
      const statusNames = { pending: "Aguardando análise", approved: "Publicado", rejected: "Recusado" };
      const businessCard = (company) => {
        const contact = [company.address, company.region, company.city].filter(Boolean).join(", ");
        const account = data.users.find((a) => a.id === company.owner_id);
        return `<article class="local-admin-item" data-admin-row data-search="${esc([company.name, company.category, company.city].join(" ").toLowerCase())}" data-status="${esc(company.status)}"><h3>${esc(company.name)}</h3><p>${esc(businessKinds[company.category] || "Serviços pet")} · ${esc(contact)}</p><p>${esc(company.description)}</p><p>Telefone: ${esc(company.phone)}${account ? ` · Responsável: ${esc(account.name)}` : ""}</p><p><strong>${esc(statusNames[company.status] || company.status)}</strong></p>${company.review_reason ? `<p>Última decisão: ${esc(company.review_reason)}</p>` : ""}<div class="actions">${company.status !== "approved" ? actionForm("business", company.id, "approve", "Aprovar cadastro comercial") : actionForm("business", company.id, "hide", "Retirar empresa da rede")}${company.status === "pending" ? actionForm("business", company.id, "reject", "Recusar cadastro") : ""}</div></article>`;
      };
      const registered = [...(data.businesses || [])].sort((a, b) =>
        (a.status === "pending" ? 0 : 1) - (b.status === "pending" ? 0 : 1) || String(b.updated_at).localeCompare(String(a.updated_at)));
      content = `<div class="admin-content-heading"><h2>Cadastros de empresas</h2><p>Revise os serviços e dados comerciais antes de publicar. A aprovação não representa certificação da empresa.</p></div><div class="local-admin-filters"><label>Buscar empresa<input class="control" data-admin-filter="query" placeholder="Nome, categoria ou cidade"></label><label>Situação<select class="control" data-admin-filter="status"><option value="">Todas</option><option value="pending">Em análise</option><option value="approved">Publicadas</option><option value="rejected">Recusadas</option></select></label></div>${registered.map(businessCard).join("") || '<p class="hint">Ainda não há solicitações de cadastro comercial.</p>'}<p class="hint" data-admin-empty hidden>Nenhuma empresa corresponde aos filtros.</p>`;
    } else if (section === "usuarios") {
      const account = data.users.find((row) => row.id === detailId);
      const ownedPets=account ? data.pets.filter(row=>row.owner_id===account.id) : [];
      const ownedOccurrences=account ? data.occurrences.filter(row=>row.owner_id===account.id) : [];
      content = detailId && account ? `<a class="back-link" href="#admin/usuarios">‹ Voltar</a><h2>${esc(account.name)}</h2><p>${account.status === "active" ? "Ativo" : "Desativado"} · conta cadastrada</p><h3>Animais relacionados</h3>${ownedPets.length ? `<ul>${ownedPets.map((row) => `<li>${esc(row.name)}</li>`).join("")}</ul>` : '<p class="hint">Nenhum animal.</p>'}<h3>Ocorrências relacionadas</h3>${ownedOccurrences.map(occurrenceItem).join("") || '<p class="hint">Nenhuma ocorrência.</p>'}${actionForm("user", account.id, account.status === "active" ? "suspended" : "active", account.status === "active" ? "Desativar Tutor Local" : "Ativar Tutor Local")}${history}`
        : `<div class="admin-content-heading"><h2>Usuários</h2><p>Consulte os usuários cadastrados no sistema.</p></div><div class="local-admin-filters"><label>Buscar por nome<input class="control" data-admin-filter="query" placeholder="Nome"></label><label>Situação<select class="control" data-admin-filter="status"><option value="">Todas</option><option value="active">Ativo</option><option value="suspended">Desativado</option></select></label></div>${data.users.map((row) => `<article class="local-admin-item" data-admin-row data-search="${esc(row.name.toLowerCase())}" data-status="${esc(row.status)}"><h3>${esc(row.name)}</h3><p>${row.status === "active" ? "Ativo" : "Desativado"} · conta cadastrada</p><a class="btn secondary small" href="#admin/usuarios/${esc(row.id)}">Ver detalhes</a></article>`).join("")}<p class="hint" data-admin-empty hidden>Nenhum usuário corresponde aos filtros.</p>`;
    } else if (section === "ocorrencias") {
      const row = data.occurrences.find((item) => item.id === detailId && item.visibility!=="private");
      if(detailId && !row) return unavailable("Anúncio não publicado ou indisponível");
      const related = row ? data.reports.filter(report=>report.occurrence_id===row.id) : [];
      const pet = row && data.pets.find(item=>item.id===row.pet_id), owner = row && data.users.find(item=>item.id===row.owner_id);
      content = detailId && row ? `<a class="back-link" href="#admin/ocorrencias">‹ Voltar</a><div class="admin-content-heading"><h2>Visualização do anúncio</h2><p>Consulte o conteúdo publicado, o responsável e a situação da ocorrência.</p></div><div class="detail-layout admin-alert-detail"><div><div id="real-photo-gallery" class="detail-photo"><span class="photo-placeholder">${icon("paw")}<small>Sem foto</small></span></div></div><div><h3>${esc(pet?.name && row.type==="lost" ? pet.name+" · "+label(row) : label(row))}</h3><div class="fact-line"><span class="tag">${esc(row.type==="found" && row.status==="active" ? "Aguardando responsável" : states[row.status] || row.status)}</span><span class="tag">${status(row)}</span></div><p><strong>Publicado por:</strong> ${esc(owner?.name || "Responsável indisponível")}</p><p><strong>Data:</strong> ${esc(fmtDate(row.last_seen_at,true))}</p><p><strong>Local:</strong> ${esc(row.region)} · ${esc(row.city)}</p><p>${esc(row.public_reference || "Sem referência pública")}</p><h3>Descrição</h3><p class="admin-occurrence-description">${esc(row.description || "Sem descrição")}</p>${row.visibility==="public" ? `<a class="btn secondary" href="#pet/${esc(row.id)}">Abrir anúncio público</a>` : '<p class="hint">Esta publicação não está disponível ao público.</p>'}</div></div><section class="admin-group"><h3>Denúncias vinculadas (${related.length})</h3><p>Para avaliar uma denúncia, acesse o protocolo correspondente.</p>${related.map(reportItem).join("") || '<p class="hint">Nenhuma denúncia vinculada.</p>'}</section><details class="local-admin-item"><summary>Controle de visibilidade da publicação</summary><p>Use esta ação somente quando for necessário intervir diretamente no anúncio, mesmo sem denúncia.</p>${row.visibility === "public" ? actionForm("occurrence", row.id, "hide", "Ocultar publicação") : row.visibility === "under_review" ? actionForm("occurrence", row.id, "restore", "Restaurar publicação") : '<p class="hint">Registro não publicado; nenhuma ação de moderação disponível.</p>'}</details>`
        : `<div class="admin-content-heading"><h2>Ocorrências</h2><p>Catálogo de anúncios publicados, situação das buscas e controle de visibilidade. As denúncias são avaliadas na área de Denúncias.</p></div><div class="local-admin-filters"><label>Buscar<input class="control" data-admin-filter="query" placeholder="Animal, cidade, região ou descrição"></label><label>Situação<select class="control" data-admin-filter="status"><option value="">Todas</option>${Object.entries(states).map(([key, value]) => `<option value="${key}">${value}</option>`).join("")}</select></label><label>Tipo<select class="control" data-admin-filter="type"><option value="">Todos</option>${Object.entries(types).map(([key, value]) => `<option value="${key}">${value}</option>`).join("")}</select></label></div>${data.occurrences.filter(item=>item.visibility!=="private").map((item) => `<div data-admin-row data-search="${esc(`${label(item)} ${data.pets.find(p=>p.id===item.pet_id)?.name||""} ${item.description || ""}`.toLowerCase())}" data-status="${esc(item.status)}" data-type="${esc(item.type)}">${occurrenceItem(item)}</div>`).join("") || '<p class="hint">Nenhuma ocorrência publicada.</p>'}<p class="hint" data-admin-empty hidden>Nenhuma ocorrência corresponde aos filtros.</p>`;
    } else if (section === "denuncias") {
      const report = data.reports.find((row) => row.id === detailId);
      content = detailId && report ? `<a class="back-link" href="#admin/denuncias">‹ Voltar</a><h2>Detalhes da denúncia</h2><p><strong>Motivo:</strong> ${esc(reportCategories[report.category] || report.category)}</p><p><strong>Situação:</strong> ${esc(reportStatuses[report.report_status] || report.report_status)}</p><p><strong>Publicação:</strong> <a href="#admin/ocorrencias/${esc(report.occurrence_id)}">Visualizar anúncio relacionado</a></p><p>${esc(report.description)}</p>${["open", "in_review"].includes(report.report_status) ? `${report.report_status === "open" ? actionForm("report", report.id, "in_review", "Iniciar análise") : ""}${actionForm("report", report.id, "resolved", "Aprovar denúncia e ocultar ocorrência")}${actionForm("report", report.id, "dismissed", "Rejeitar denúncia")}` : '<p class="notice">Decisão registrada no histórico.</p>'}${history}`
        : `<div class="admin-content-heading"><h2>Denúncias</h2><p>Fila de relatos enviados por usuários. Analise a denúncia, registre a justificativa e tome uma decisão; o conteúdo do anúncio está em Ocorrências.</p></div>${data.reports.map(reportItem).join("") || '<p class="hint">Nenhuma denúncia cadastrada.</p>'}`;
    } else if (section === "moderacao") {
      const pendingReports = data.reports.filter((row) => ["open", "in_review"].includes(row.report_status));
      const hidden = data.occurrences.filter((row) => row.visibility === "under_review");
      content = `<div class="admin-content-heading"><h2>Central de moderação</h2><p>${pendingReports.length} ${pendingReports.length === 1 ? "denúncia pendente" : "denúncias pendentes"} · ${hidden.length} ${hidden.length === 1 ? "publicação oculta" : "publicações ocultas"}.</p></div><div class="local-admin-filters"><label>Buscar<input class="control" data-admin-filter="query" placeholder="Buscar item"></label><label>Tipo<select class="control" data-admin-filter="type"><option value="">Todos</option><option value="report">Denúncia</option><option value="occurrence">Ocorrência</option></select></label></div>${pendingReports.map((row) => `<div data-admin-row data-type="report" data-search="${esc(`${row.category} ${row.description}`.toLowerCase())}">${reportItem(row)}</div>`).join("")}${hidden.map((row) => `<div data-admin-row data-type="occurrence" data-search="${esc(label(row).toLowerCase())}">${occurrenceItem(row)}</div>`).join("")}${!pendingReports.length && !hidden.length ? '<p class="hint">Nenhum item aguardando moderação.</p>' : ""}<p class="hint" data-admin-empty hidden>Nenhum item corresponde aos filtros.</p>${history}`;
    } else return unavailable("Página administrativa indisponível");
    setPage(`<main class="admin-area local-admin-area" aria-label="Administração">${header}<div class="admin-layout">${nav}<section class="admin-content">${content}</section></div></main>`, "Administração");
    if(section==="ocorrencias" && detailId) void showPhotos(detailId,ticket,true);
  }
  const adminRoleLabels = Object.freeze({ tutor: "Tutor", colaborador: "Colaborador", parceiro: "Parceiro", moderador: "Moderador", administrador: "Administrador" });
  function adminNavigation(active) {
    const links = [
      ...(window.BPPermissions?.can("viewAdminDashboard") ? [
        ["overview", "#admin", "Visão geral", "home"],
        ["users", "#admin/usuarios", "Usuários", "user"],
      ] : []),
      ...(window.BPPermissions?.can("moderate") ? [
        ["moderation", "#admin/moderacao", "Central de moderação", "shield"],
        ["occurrences", "#admin/ocorrencias", "Ocorrências", "search"],
        ["reports", "#admin/denuncias", "Denúncias", "shield"],
      ] : []),
    ];
    return `<nav class="admin-nav" aria-label="Navegação administrativa">${links.map(([key, href, label, glyph]) => `<a class="${active === key ? "active" : ""}" href="${href}" ${active === key ? 'aria-current="page"' : ""}>${icon(glyph)}${label}</a>`).join("")}</nav>`;
  }
  function adminFrame(active, content) {
    return `<main class="admin-area" aria-label="Painel administrativo"><header class="admin-header"><div><span class="admin-eyebrow">Área administrativa</span><h1>Painel administrativo</h1><p>Consultas administrativas com acesso verificado no banco.</p></div><div class="admin-header-actions"><a class="btn secondary" href="#painel-tutor">${icon("home")}Área comum</a><button class="btn plain" type="button" data-action="logout">Sair</button></div></header><div class="admin-layout">${adminNavigation(active)}${content}</div></main>`;
  }
  function adminRoles(roles) {
    const list = Array.isArray(roles) ? roles : [];
    return list.length ? `<ul class="admin-roles" aria-label="Papéis">${list.map((role) => `<li>${esc(adminRoleLabels[role] || role)}</li>`).join("")}</ul>` : '<span class="hint">Não informado</span>';
  }
  function adminStatus(status) {
    const active = status === "active";
    return `<span class="admin-status ${active ? "active" : "suspended"}"><span aria-hidden="true"></span>${active ? "Ativa" : "Suspensa"}</span>`;
  }
  function adminAuditAction(action) {
    return action === "account_suspended" ? "Conta suspensa" : "Conta reativada";
  }
  function adminAccountStatusAction(account) {
    if (account.account_id === user()?.id)
      return '<section class="admin-account-action" aria-labelledby="admin-account-action-title"><h3 id="admin-account-action-title">Situação da conta</h3><p>Você não pode alterar a situação da sua própria conta.</p></section>';
    const suspended = account.status === "suspended";
    const action = suspended ? "active" : "suspended";
    return `<section class="admin-account-action" aria-labelledby="admin-account-action-title"><h3 id="admin-account-action-title">${suspended ? "Reativar conta" : "Suspender conta"}</h3><p>${suspended ? "Restaura o acesso da conta às operações protegidas." : "Interrompe o acesso da conta às operações protegidas, sem remover seus dados."}</p><button class="btn ${suspended ? "primary" : "danger"}" type="button" data-action="admin-account-status" data-id="${esc(account.account_id)}" data-name="${esc(account.display_name || "Conta")}" data-status="${action}">${suspended ? "Reativar conta" : "Suspender conta"}</button></section>`;
  }
  function adminAccountAudit(history) {
    const entries = history?.entries || [];
    if (!entries.length)
      return '<section class="admin-account-audit" aria-labelledby="admin-account-audit-title"><h3 id="admin-account-audit-title">Histórico administrativo</h3><p class="hint">Nenhuma suspensão ou reativação registrada para esta conta.</p></section>';
    return `<section class="admin-account-audit" aria-labelledby="admin-account-audit-title"><h3 id="admin-account-audit-title">Histórico administrativo</h3><ol class="admin-audit-list">${entries.map((entry) => `<li><strong>${esc(adminAuditAction(entry.action))}</strong><span>${esc(fmtDate(entry.created_at, true))} · ${esc(entry.actor_name || "Administrador indisponível")}</span>${entry.reason ? `<p><span class="sr-only">Motivo: </span>${esc(entry.reason)}</p>` : ""}</li>`).join("")}</ol></section>`;
  }
  function adminDirectoryFailure(error, section = "list") {
    const description = section === "detail" ? "os detalhes desta conta" : "a consulta de contas";
    let title = "Não foi possível carregar";
    let body = `Não foi possível carregar ${description}. Tente novamente.`;
    if (error?.code === "NOT_PUBLISHED") {
      title = "Funcionalidade ainda não publicada";
      body = "A consulta de usuários está temporariamente indisponível. Tente novamente mais tarde.";
    } else if (error?.code === "DENIED" || error?.code === "AUTH_REQUIRED") {
      title = "Acesso negado";
      body = "Sua conta não está autorizada a consultar usuários administrativos.";
    } else if (error?.code === "NOT_FOUND" && section === "detail") {
      title = "Conta não encontrada";
      body = "A conta solicitada não existe ou não está disponível para consulta.";
    }
    return `<div class="notice"><strong>${esc(title)}</strong><p>${esc(body)}</p></div>${section === "detail" ? '<p><a class="btn secondary" href="#admin/usuarios">Voltar para usuários</a></p>' : '<p><button class="btn secondary" type="button" data-action="admin-retry">Tentar novamente</button></p>'}`;
  }
  function adminUsersMarkup() {
    const controls = `<form class="admin-user-controls" id="admin-user-controls" aria-label="Filtros de usuários"><label class="admin-user-search" for="admin-user-query">Buscar por nome, e-mail ou identificador<input class="control" id="admin-user-query" type="search" maxlength="120" autocomplete="off" value="${esc(adminDirectory.query)}" placeholder="Ex.: ana@exemplo.com"></label><label for="admin-user-status">Situação<select class="control" id="admin-user-status"><option value="" ${adminDirectory.status ? "" : "selected"}>Todas</option><option value="active" ${adminDirectory.status === "active" ? "selected" : ""}>Ativas</option><option value="suspended" ${adminDirectory.status === "suspended" ? "selected" : ""}>Suspensas</option></select></label><label for="admin-user-role">Papel<select class="control" id="admin-user-role"><option value="" ${adminDirectory.role ? "" : "selected"}>Todos os papéis</option>${Object.entries(adminRoleLabels).map(([role, label]) => `<option value="${role}" ${adminDirectory.role === role ? "selected" : ""}>${label}</option>`).join("")}</select></label><label for="admin-user-order">Ordenação<select class="control" id="admin-user-order"><option value="newest" ${adminDirectory.order === "newest" ? "selected" : ""}>Mais recentes</option><option value="oldest" ${adminDirectory.order === "oldest" ? "selected" : ""}>Mais antigos</option><option value="name" ${adminDirectory.order === "name" ? "selected" : ""}>Nome</option></select></label></form>`;
    return adminFrame("users", `<section class="admin-content" aria-labelledby="admin-users-title"><div class="admin-content-heading"><h2 id="admin-users-title">Gestão de usuários</h2><p>Consulte as contas cadastradas, seus perfis e a situação de acesso ao BuscaPet.</p></div>${controls}<p id="admin-user-results-status" class="hint" role="status" aria-live="polite">Carregando usuários…</p><div id="admin-user-results" aria-live="polite" aria-busy="true"></div></section>`);
  }
  function adminUsersTable(result) {
    const rows = result.users || [];
    const filtered = Boolean(adminDirectory.query || adminDirectory.status || adminDirectory.role);
    if (!rows.length) return `<div class="notice"><strong>${filtered ? "Nenhum resultado encontrado" : "Nenhuma conta cadastrada"}</strong><p>${filtered ? "Ajuste a busca ou os filtros para consultar outras contas." : "As contas autorizadas aparecerão aqui quando existirem."}</p></div>`;
    const start = (adminDirectory.page - 1) * adminDirectory.pageSize + 1;
    const end = start + rows.length - 1;
    const pages = Math.max(1, Math.ceil(result.total / adminDirectory.pageSize));
    return `<div class="admin-user-table-wrap" tabindex="0"><table class="admin-user-table"><caption class="sr-only">Contas cadastradas</caption><thead><tr><th scope="col">Conta</th><th scope="col">Papéis</th><th scope="col">Situação</th><th scope="col">Cadastro</th><th scope="col"><span class="sr-only">Ações</span></th></tr></thead><tbody>${rows.map((account) => `<tr><td data-label="Conta"><strong>${esc(account.display_name || "Não informado")}</strong><span>${esc(account.email || "Não informado")}</span></td><td data-label="Papéis">${adminRoles(account.roles)}</td><td data-label="Situação">${adminStatus(account.status)}</td><td data-label="Cadastro">${esc(fmtDate(account.created_at, true))}</td><td data-label="Ações"><a class="btn secondary small" href="#admin/usuarios/${encodeURIComponent(account.account_id)}">Ver detalhes</a></td></tr>`).join("")}</tbody></table></div><nav class="admin-pagination" aria-label="Paginação de usuários"><span>${start}–${end} de ${metric(result.total)}</span><div><button class="btn secondary small" type="button" data-action="admin-page" data-page="${adminDirectory.page - 1}" ${adminDirectory.page <= 1 ? "disabled" : ""}>Anterior</button><span>Página ${adminDirectory.page} de ${pages}</span><button class="btn secondary small" type="button" data-action="admin-page" data-page="${adminDirectory.page + 1}" ${adminDirectory.page >= pages ? "disabled" : ""}>Próxima</button></div></nav>`;
  }
  async function loadAdminUsers(ticket = generation) {
    const request = ++adminDirectory.request;
    const resultTarget = document.querySelector("#admin-user-results");
    const statusTarget = document.querySelector("#admin-user-results-status");
    if (resultTarget) resultTarget.setAttribute("aria-busy", "true");
    if (statusTarget) statusTarget.textContent = "Carregando usuários…";
    try {
      const result = await D.listAdminUsers(adminDirectory);
      if (ticket !== generation || request !== adminDirectory.request || routeInfo().id !== "usuarios") return;
      if (resultTarget) { resultTarget.innerHTML = adminUsersTable(result); resultTarget.removeAttribute("aria-busy"); }
      if (statusTarget) statusTarget.textContent = `${metric(result.total)} ${result.total === 1 ? "conta encontrada" : "contas encontradas"}.`;
    } catch (error) {
      if (ticket !== generation || request !== adminDirectory.request || routeInfo().id !== "usuarios") return;
      if (resultTarget) { resultTarget.innerHTML = adminDirectoryFailure(error); resultTarget.removeAttribute("aria-busy"); }
      if (statusTarget) statusTarget.textContent = "Consulta indisponível.";
    }
  }
  async function adminUsers(ticket) {
    if (!window.BPPermissions?.can("viewAdminDashboard")) return adminDenied();
    setPage(adminUsersMarkup(), "Gestão de usuários");
    await loadAdminUsers(ticket);
  }
  async function adminUserDetails(id, ticket) {
    if (!window.BPPermissions?.can("viewAdminDashboard")) return adminDenied();
    if (!UUID.test(id)) {
      setPage(adminFrame("users", `<section class="admin-content" aria-labelledby="admin-user-detail-title"><div class="admin-content-heading"><h2 id="admin-user-detail-title">Gestão de usuários</h2></div>${adminDirectoryFailure({ code: "NOT_FOUND" }, "detail")}</section>`), "Conta não encontrada");
      return;
    }
    try {
      const [account, history] = await Promise.all([
        D.getAdminUser(id),
        D.listAdminAccountStatusAudit(id, { page: 1, pageSize: 20 }),
      ]);
      if (ticket !== generation) return;
      setPage(adminFrame("users", `<section class="admin-content" aria-labelledby="admin-user-detail-title"><p><a class="back-link" href="#admin/usuarios">‹ Voltar para usuários</a></p><div class="admin-content-heading"><h2 id="admin-user-detail-title">${esc(account.display_name || "Conta")}</h2><p>Consulte dados administrativos essenciais e gerencie somente a situação de acesso da conta.</p></div><dl class="admin-user-details"><div><dt>Nome de exibição</dt><dd>${esc(account.display_name || "Não informado")}</dd></div><div><dt>E-mail</dt><dd>${esc(account.email || "Não informado")}</dd></div><div><dt>Identificador da conta</dt><dd><code>${esc(account.account_id)}</code></dd></div><div><dt>Data de criação</dt><dd>${esc(fmtDate(account.created_at, true))}</dd></div><div><dt>Situação</dt><dd>${adminStatus(account.status)}</dd></div><div><dt>Papel ativo</dt><dd>${esc(adminRoleLabels[account.active_role] || account.active_role || "Não informado")}</dd></div><div class="full"><dt>Todos os papéis</dt><dd>${adminRoles(account.roles)}</dd></div></dl>${adminAccountStatusAction(account)}${adminAccountAudit(history)}</section>`), "Detalhes da conta");
    } catch (error) {
      if (ticket === generation) setPage(adminFrame("users", `<section class="admin-content" aria-labelledby="admin-user-detail-title"><div class="admin-content-heading"><h2 id="admin-user-detail-title">Gestão de usuários</h2></div>${adminDirectoryFailure(error, "detail")}</section>`), "Gestão de usuários");
    }
  }
  const moderationStatus = Object.freeze({ active: "Em busca", located: "Localizado", reunited: "Reunido", closed: "Encerrado" });
  const moderationVisibility = Object.freeze({ public: "Visível", under_review: "Oculto para análise" });
  function adminOccurrenceFailure(error, section = "list") {
    const title = error?.code === "NOT_PUBLISHED" ? "Funcionalidade ainda não publicada"
      : error?.code === "DENIED" || error?.code === "AUTH_REQUIRED" ? "Acesso negado"
        : error?.code === "NOT_FOUND" && section === "detail" ? "Ocorrência não encontrada"
          : "Não foi possível carregar";
    const body = error?.code === "NOT_PUBLISHED"
      ? "A fila de moderação está temporariamente indisponível. Tente novamente mais tarde."
      : error?.code === "DENIED" || error?.code === "AUTH_REQUIRED"
        ? "Sua conta não está autorizada a consultar ocorrências de moderação."
        : error?.code === "NOT_FOUND" && section === "detail"
          ? "A ocorrência não existe ou não está disponível para esta análise."
          : "Não foi possível concluir a consulta. Tente novamente.";
    const retry = section === "detail" ? "admin-occurrence-retry-detail" : "admin-occurrence-retry";
    return `<div class="notice"><strong>${title}</strong><p>${body}</p><button class="btn secondary small" type="button" data-action="${retry}">Tentar novamente</button></div>`;
  }
  function adminOccurrencesMarkup() {
    const controls = `<form class="admin-occurrence-controls" id="admin-occurrence-controls" aria-label="Filtros de ocorrências">
      <label class="admin-occurrence-search" for="admin-occurrence-query">Buscar por protocolo, animal ou informação pública<input class="control" id="admin-occurrence-query" type="search" maxlength="120" autocomplete="off" value="${esc(adminOccurrences.query)}" placeholder="Nome do animal ou identificador"></label>
      <label for="admin-occurrence-type">Tipo<select class="control" id="admin-occurrence-type"><option value="">Todos</option><option value="lost" ${adminOccurrences.type === "lost" ? "selected" : ""}>Desaparecido</option><option value="found" ${adminOccurrences.type === "found" ? "selected" : ""}>Encontrado</option></select></label>
      <label for="admin-occurrence-status">Situação<select class="control" id="admin-occurrence-status"><option value="">Todas</option>${Object.entries(moderationStatus).map(([key, label]) => `<option value="${key}" ${adminOccurrences.status === key ? "selected" : ""}>${label}</option>`).join("")}</select></label>
      <label for="admin-occurrence-visibility">Visibilidade<select class="control" id="admin-occurrence-visibility"><option value="">Todas</option>${Object.entries(moderationVisibility).map(([key, label]) => `<option value="${key}" ${adminOccurrences.visibility === key ? "selected" : ""}>${label}</option>`).join("")}</select></label>
      <label for="admin-occurrence-from">Criada a partir de<input class="control" id="admin-occurrence-from" type="date" value="${esc(adminOccurrences.createdFrom)}"></label>
      <label for="admin-occurrence-to">Criada até<input class="control" id="admin-occurrence-to" type="date" value="${esc(adminOccurrences.createdTo)}"></label>
    </form>`;
    return adminFrame("occurrences", `<section class="admin-content" aria-labelledby="admin-occurrences-title"><div class="admin-content-heading"><h2 id="admin-occurrences-title">Moderação de ocorrências</h2><p>Consulte publicações visíveis e ocultas para análise. A fila não inclui registros privados nem localizações exatas.</p></div>${controls}<p id="admin-occurrence-results-status" class="hint" role="status" aria-live="polite">Carregando ocorrências…</p><div id="admin-occurrence-results" aria-live="polite" aria-busy="true"></div></section>`);
  }
  function adminAnimalSummary(row) {
    const name = typeof row?.pet_name === "string" ? row.pet_name.trim() : "";
    return name || "Informações do animal indisponíveis";
  }
  function adminAnimalDetails(row) {
    const name = typeof row?.pet_name === "string" ? row.pet_name.trim() : "";
    const animalSpecies = row.pet_species
      ? (species[row.pet_species] || row.pet_species) : "";
    if (!name) return animalSpecies
      ? `${adminAnimalSummary(row)} · espécie: ${animalSpecies}` : adminAnimalSummary(row);
    const detailSpecies = animalSpecies || "Espécie não informada";
    return `${name} · ${detailSpecies}`;
  }
  function adminOccurrenceListMarkup(result) {
    const rows = result.occurrences || [];
    if (!rows.length) return `<div class="notice"><strong>${adminOccurrences.query || adminOccurrences.type || adminOccurrences.status || adminOccurrences.visibility || adminOccurrences.createdFrom || adminOccurrences.createdTo ? "Nenhuma ocorrência encontrada" : "Fila vazia"}</strong><p>Não há publicações disponíveis para os filtros selecionados.</p></div>`;
    const start = (adminOccurrences.page - 1) * adminOccurrences.pageSize + 1;
    const end = start + rows.length - 1;
    const pages = Math.max(1, Math.ceil(result.total / adminOccurrences.pageSize));
    return `<div class="admin-occurrence-list">${rows.map((row) => `<article class="admin-occurrence-card"><div class="admin-occurrence-cover" data-admin-occurrence-photo="${esc(row.occurrence_id)}"><span class="photo-placeholder">${icon("paw")}<small>Sem foto de capa</small></span></div><div class="admin-occurrence-copy"><div class="admin-occurrence-meta"><span class="admin-tag ${row.occurrence_type === "lost" ? "lost" : "found"}">${row.occurrence_type === "lost" ? "Desaparecido" : "Encontrado"}</span><span class="admin-status ${row.occurrence_visibility === "public" ? "active" : "suspended"}">${moderationVisibility[row.occurrence_visibility] || esc(row.occurrence_visibility)}</span></div><h3>${esc(adminAnimalSummary(row))} <span>· ${esc(moderationStatus[row.occurrence_status] || row.occurrence_status)}</span></h3><p>${esc(row.city)} · ${esc(row.region)}${row.public_reference ? ` · ${esc(row.public_reference)}` : ""}</p><p class="admin-occurrence-description">${esc(row.description)}</p><small>Criada ${esc(fmtDate(row.created_at, true))} · Protocolo <code>${esc(row.occurrence_id)}</code></small><a class="btn secondary small" href="#admin/ocorrencias/${encodeURIComponent(row.occurrence_id)}">Analisar ocorrência</a></div></article>`).join("")}</div><nav class="admin-pagination" aria-label="Paginação de ocorrências"><span>${start}–${end} de ${metric(result.total)}</span><div><button class="btn secondary small" type="button" data-action="admin-occurrence-page" data-page="${adminOccurrences.page - 1}" ${adminOccurrences.page <= 1 ? "disabled" : ""}>Anterior</button><span>Página ${adminOccurrences.page} de ${pages}</span><button class="btn secondary small" type="button" data-action="admin-occurrence-page" data-page="${adminOccurrences.page + 1}" ${adminOccurrences.page >= pages ? "disabled" : ""}>Próxima</button></div></nav>`;
  }
  async function showAdminOccurrenceCovers(rows, ticket) {
    const entries = rows.filter((row) => row.cover_photo_path);
    await Promise.all(entries.map(async (row) => {
      const target = document.querySelector(`[data-admin-occurrence-photo="${CSS.escape(row.occurrence_id)}"]`);
      if (!target) return;
      try {
        const blob = await D.downloadPhoto(row.cover_photo_path);
        if (ticket !== generation || !target.isConnected) return;
        const source = URL.createObjectURL(blob);
        photos.push(source);
        const image = document.createElement("img");
        image.src = source;
        image.alt = `Foto de capa de ${row.pet_name || "animal da ocorrência"}`;
        image.loading = "lazy";
        target.replaceChildren(image);
      } catch { if (ticket === generation && target.isConnected) target.innerHTML = '<span class="photo-placeholder">Foto indisponível</span>'; }
    }));
  }
  async function loadAdminOccurrences(ticket = generation) {
    const request = ++adminOccurrences.request;
    const results = document.querySelector("#admin-occurrence-results");
    const status = document.querySelector("#admin-occurrence-results-status");
    if (results) results.setAttribute("aria-busy", "true");
    if (status) status.textContent = "Carregando ocorrências…";
    try {
      const result = await D.listAdminOccurrences(adminOccurrences);
      if (ticket !== generation || request !== adminOccurrences.request || routeInfo().id !== "ocorrencias") return;
      if (results) { results.innerHTML = adminOccurrenceListMarkup(result); results.removeAttribute("aria-busy"); }
      if (status) status.textContent = `${metric(result.total)} ${result.total === 1 ? "ocorrência disponível" : "ocorrências disponíveis"}.`;
      await showAdminOccurrenceCovers(result.occurrences || [], ticket);
    } catch (error) {
      if (ticket !== generation || request !== adminOccurrences.request || routeInfo().id !== "ocorrencias") return;
      if (results) { results.innerHTML = adminOccurrenceFailure(error); results.removeAttribute("aria-busy"); }
      if (status) status.textContent = "Consulta indisponível.";
    }
  }
  async function adminOccurrencesPage(ticket) {
    if (!window.BPPermissions?.can("moderate")) return adminDenied();
    setPage(adminOccurrencesMarkup(), "Moderação de ocorrências");
    await loadAdminOccurrences(ticket);
  }
  function adminOccurrenceAuditMarkup(history) {
    const entries = history?.entries || [];
    return `<section class="admin-account-audit" aria-labelledby="admin-occurrence-audit-title"><h3 id="admin-occurrence-audit-title">Histórico de moderação</h3>${entries.length ? `<ol class="admin-audit-list">${entries.map((entry) => `<li><strong>${entry.action === "occurrence_hidden" ? "Ocorrência ocultada" : "Publicação restaurada"}</strong><span>${esc(fmtDate(entry.created_at, true))} · ${esc(entry.actor_name || "Moderador indisponível")}</span>${entry.reason ? `<p><span class="sr-only">Justificativa: </span>${esc(entry.reason)}</p>` : '<p class="hint">Decisão registrada antes da exigência de justificativa.</p>'}</li>`).join("")}</ol>` : '<p class="hint">Nenhuma decisão de moderação registrada.</p>'}</section>`;
  }
  async function adminOccurrenceDetails(id, ticket) {
    if (!window.BPPermissions?.can("moderate")) return adminDenied();
    const backHref = routeInfo().source === "moderacao" ? "#admin/moderacao" : "#admin/ocorrencias";
    if (!UUID.test(id)) {
      setPage(adminFrame("occurrences", `<section class="admin-content">${adminOccurrenceFailure({ code: "NOT_FOUND" }, "detail")}<p><a class="btn secondary" href="${backHref}">Voltar à fila</a></p></section>`), "Ocorrência não encontrada");
      return;
    }
    try {
      const [row, history] = await Promise.all([
        D.getAdminOccurrence(id), D.listAdminOccurrenceAudit(id, { page: 1, pageSize: 20 }),
      ]);
      if (ticket !== generation) return;
      const photosMarkup = (row.photos || []).map((photo) => `<figure data-admin-review-photo="${esc(photo.id)}"><span class="photo-placeholder">Carregando fotografia…</span><figcaption>${esc(photo.mime_type)} · ${metric(Math.ceil(photo.byte_size / 1024))} KiB</figcaption></figure>`).join("");
      const nextAction = row.visibility === "public" ? "hide" : "restore";
      const actionLabel = nextAction === "hide" ? "Ocultar publicação" : "Restaurar visibilidade pública";
      const actionNote = nextAction === "hide"
        ? "A publicação e suas fotos deixarão de aparecer no feed. O status de busca ou reencontro não será alterado."
        : "A publicação voltará a aparecer no feed. O status de busca ou reencontro não será alterado.";
      setPage(adminFrame("occurrences", `<section class="admin-content admin-occurrence-detail"><p><a class="back-link" href="${backHref}">‹ Voltar à fila</a></p><div class="admin-content-heading"><div class="admin-occurrence-meta"><span class="admin-tag ${row.occurrence_type === "lost" ? "lost" : "found"}">${row.occurrence_type === "lost" ? "Desaparecido" : "Encontrado"}</span><span class="admin-status ${row.visibility === "public" ? "active" : "suspended"}">${moderationVisibility[row.visibility] || esc(row.visibility)}</span></div><h2 id="admin-occurrence-title">${esc(adminAnimalSummary(row))} · ${esc(moderationStatus[row.occurrence_status] || row.occurrence_status)}</h2><p>Protocolo <code>${esc(row.occurrence_id)}</code> · Criada ${esc(fmtDate(row.created_at, true))}</p></div><dl class="admin-user-details"><div><dt>Animal</dt><dd>${esc(adminAnimalDetails(row))}</dd></div><div><dt>Data do último registro</dt><dd>${esc(fmtDate(row.last_seen_at, true))}</dd></div><div><dt>Região pública aproximada</dt><dd>${esc(row.city)} · ${esc(row.region)}${row.public_reference ? ` · ${esc(row.public_reference)}` : ""}</dd></div><div><dt>Visibilidade / situação</dt><dd>${moderationVisibility[row.visibility] || esc(row.visibility)} · ${moderationStatus[row.occurrence_status] || esc(row.occurrence_status)}</dd></div><div class="full"><dt>Descrição</dt><dd>${esc(row.description)}</dd></div>${row.pet_breed || row.pet_coat_description || row.pet_distinctive_features ? `<div class="full"><dt>Características informadas do animal</dt><dd>${[row.pet_breed, row.pet_coat_description, row.pet_distinctive_features].filter(Boolean).map(esc).join(" · ")}</dd></div>` : ""}</dl><section class="admin-account-audit" aria-labelledby="admin-occurrence-photos-title"><h3 id="admin-occurrence-photos-title">Fotografias vinculadas</h3><div class="admin-occurrence-photos">${photosMarkup || '<p class="hint">Nenhuma foto vinculada a esta ocorrência.</p>'}</div></section><section class="admin-account-action" aria-labelledby="admin-occurrence-decision-title"><h3 id="admin-occurrence-decision-title">Registrar decisão</h3><p>${actionNote}</p><form id="admin-occurrence-moderation-form" data-id="${esc(row.occurrence_id)}" data-action-name="${nextAction}"><label for="admin-occurrence-reason">Justificativa obrigatória<textarea class="control" id="admin-occurrence-reason" name="reason" minlength="10" maxlength="500" required aria-describedby="admin-occurrence-reason-help"></textarea></label><span class="hint" id="admin-occurrence-reason-help">Informe de 10 a 500 caracteres. A decisão será registrada no histórico.</span><p class="form-error" role="alert"></p><button class="btn ${nextAction === "hide" ? "danger" : "primary"}" type="submit">${actionLabel}</button></form></section>${adminOccurrenceAuditMarkup(history)}<p><a class="btn secondary" href="${backHref}">Voltar à fila</a></p></section>`), "Análise de ocorrência");
      await Promise.all((row.photos || []).map(async (photo) => {
        const target = document.querySelector(`[data-admin-review-photo="${CSS.escape(photo.id)}"]`);
        if (!target) return;
        try {
          const blob = await D.downloadPhoto(photo.storage_path);
          if (ticket !== generation || !target.isConnected) return;
          const source = URL.createObjectURL(blob);
          photos.push(source);
          const image = document.createElement("img");
          image.src = source;
          image.alt = `Fotografia vinculada à ocorrência ${row.occurrence_id}`;
          image.loading = "lazy";
          target.querySelector(".photo-placeholder")?.remove();
          target.prepend(image);
        } catch { const placeholder = target.querySelector(".photo-placeholder"); if (placeholder) placeholder.textContent = "Foto indisponível"; }
      }));
    } catch (error) {
      if (ticket === generation) setPage(adminFrame("occurrences", `<section class="admin-content">${adminOccurrenceFailure(error, "detail")}<p><a class="btn secondary" href="${backHref}">Voltar à fila</a></p></section>`), "Análise de ocorrência");
    }
  }
  function adminReportFailure(error, detail = false) {
    const title = error?.code === "NOT_PUBLISHED" ? "Denúncias ainda não publicadas"
      : error?.code === "DENIED" || error?.code === "AUTH_REQUIRED" ? "Acesso negado"
        : error?.code === "NOT_FOUND" && detail ? "Denúncia indisponível" : "Consulta indisponível";
    const body = error?.code === "NOT_PUBLISHED"
      ? "A consulta de denúncias está temporariamente indisponível. Tente novamente mais tarde."
      : error?.code === "DENIED" || error?.code === "AUTH_REQUIRED"
        ? "Sua conta não está autorizada a consultar denúncias administrativas."
        : error?.code === "NOT_FOUND" && detail
          ? "A denúncia não existe ou não está disponível para esta análise."
          : "Não foi possível consultar as denúncias agora. Tente novamente.";
    const action = detail ? "admin-report-retry-detail" : "admin-report-retry";
    return `<div class="notice"><strong>${esc(title)}</strong><p>${esc(body)}</p><button class="btn secondary small" type="button" data-action="${action}">Tentar novamente</button></div>`;
  }
  function adminReportCountsMarkup(counts) {
    return `<div class="admin-metrics admin-report-metrics">${adminMetric("search", counts.open_count, "Denúncias abertas")}${adminMetric("calendar", counts.in_review_count, "Em análise")}${adminMetric("heart", counts.resolved_count, "Resolvidas")}${adminMetric("user", counts.dismissed_count, "Descartadas")}</div>`;
  }
  function adminReportsMarkup() {
    const controls = `<form class="admin-report-controls" id="admin-report-controls" aria-label="Filtros de denúncias">
      <label class="admin-report-search" for="admin-report-query">Buscar por protocolo, alerta ou descrição<input class="control" id="admin-report-query" type="search" maxlength="120" autocomplete="off" value="${esc(adminReports.query)}" placeholder="Identificador ou informação permitida"></label>
      <label for="admin-report-status">Situação<select class="control" id="admin-report-status"><option value="">Todas</option>${Object.entries(reportStatuses).map(([value, label]) => `<option value="${value}" ${adminReports.status === value ? "selected" : ""}>${label}</option>`).join("")}</select></label>
      <label for="admin-report-category">Motivo<select class="control" id="admin-report-category"><option value="">Todos</option>${Object.entries(reportCategories).map(([value, label]) => `<option value="${value}" ${adminReports.category === value ? "selected" : ""}>${label}</option>`).join("")}</select></label>
      <label for="admin-report-from">Enviada a partir de<input class="control" id="admin-report-from" type="date" value="${esc(adminReports.createdFrom)}"></label>
      <label for="admin-report-to">Enviada até<input class="control" id="admin-report-to" type="date" value="${esc(adminReports.createdTo)}"></label>
      <label for="admin-report-order">Ordenação<select class="control" id="admin-report-order"><option value="newest" ${adminReports.order === "newest" ? "selected" : ""}>Mais recentes</option><option value="oldest" ${adminReports.order === "oldest" ? "selected" : ""}>Mais antigas</option></select></label>
    </form>`;
    return adminFrame("reports", `<section class="admin-content" aria-labelledby="admin-reports-title"><div class="admin-content-heading"><h2 id="admin-reports-title">Denúncias</h2><p>Analise relatos enviados pela comunidade. A identidade do denunciante não aparece nesta fila.</p></div><div id="admin-report-counts" aria-live="polite"><p class="hint">Carregando indicadores…</p></div>${controls}<p id="admin-report-results-status" class="hint" role="status" aria-live="polite">Carregando denúncias…</p><div id="admin-report-results" aria-live="polite" aria-busy="true"></div></section>`);
  }
  function adminReportListMarkup(result) {
    const rows = result.reports || [];
    if (!rows.length) {
      const filtered = Boolean(adminReports.query || adminReports.status || adminReports.category || adminReports.createdFrom || adminReports.createdTo);
      return `<div class="notice"><strong>${filtered ? "Nenhuma denúncia encontrada" : "Fila vazia"}</strong><p>${filtered ? "Ajuste os filtros para consultar outras denúncias." : "As denúncias válidas aparecerão aqui quando forem enviadas."}</p></div>`;
    }
    const start = (adminReports.page - 1) * adminReports.pageSize + 1;
    const end = start + rows.length - 1;
    const pages = Math.max(1, Math.ceil(result.total / adminReports.pageSize));
    return `<div class="admin-report-list">${rows.map((row) => {
      const statusLabel = reportStatuses[row.report_status] || row.report_status;
      const occurrenceLabel = types[row.occurrence_type]
        ? `Alerta: ${types[row.occurrence_type].toLocaleLowerCase("pt-BR")}`
        : "Alerta sem contexto público disponível";
      const subjectLabel = row.pet_name
        ? row.pet_name
        : row.occurrence_type ? occurrenceLabel : "Alerta sem contexto público disponível";
      const animal = `<p class="admin-report-animal">Animal: ${esc(adminAnimalDetails(row))}</p>`;
      const region = [row.city, row.region, row.public_reference].filter(Boolean).map(esc).join(" · ") || "Indisponível";
      return `<article class="admin-report-card"><header><div><span class="admin-report-category">Motivo: ${esc(reportCategories[row.category] || row.category)}</span><h3>${esc(subjectLabel)}</h3>${animal}<p class="admin-report-identifiers"><span>Protocolo da denúncia</span> <code>${esc(row.report_id)}</code></p></div><span class="admin-status ${row.report_status === "open" ? "suspended" : row.report_status === "resolved" ? "active" : ""}">${esc(statusLabel)}</span></header><p class="admin-report-description"><strong>Descrição:</strong> ${esc(row.description)}</p><dl><div><dt>Situação da denúncia</dt><dd>${esc(statusLabel)}</dd></div><div><dt>Tipo do alerta</dt><dd>${esc(types[row.occurrence_type] || "Indisponível")}</dd></div><div><dt>Identificador do alerta</dt><dd class="admin-report-secondary-id"><code>${esc(row.occurrence_id)}</code></dd></div><div><dt>Região pública aproximada</dt><dd>${region}</dd></div><div><dt>Enviada</dt><dd>${esc(fmtDate(row.created_at, true))}</dd></div></dl><a class="btn secondary small" href="#admin/denuncias/${encodeURIComponent(row.report_id)}">Analisar denúncia</a></article>`;
    }).join("")}</div><nav class="admin-pagination" aria-label="Paginação de denúncias"><span>${start}–${end} de ${metric(result.total)}</span><div><button class="btn secondary small" type="button" data-action="admin-report-page" data-page="${adminReports.page - 1}" ${adminReports.page <= 1 ? "disabled" : ""}>Anterior</button><span>Página ${adminReports.page} de ${pages}</span><button class="btn secondary small" type="button" data-action="admin-report-page" data-page="${adminReports.page + 1}" ${adminReports.page >= pages ? "disabled" : ""}>Próxima</button></div></nav>`;
  }
  async function loadAdminReports(ticket = generation) {
    const request = ++adminReports.request;
    const results = document.querySelector("#admin-report-results");
    const status = document.querySelector("#admin-report-results-status");
    if (results) results.setAttribute("aria-busy", "true");
    if (status) status.textContent = "Carregando denúncias…";
    try {
      const [counts, result] = await Promise.all([
        D.getAdminOccurrenceReportCounts(), D.listAdminOccurrenceReports(adminReports),
      ]);
      if (ticket !== generation || request !== adminReports.request || routeInfo().id !== "denuncias") return;
      const countsTarget = document.querySelector("#admin-report-counts");
      if (countsTarget) countsTarget.innerHTML = adminReportCountsMarkup(counts);
      if (results) { results.innerHTML = adminReportListMarkup(result); results.removeAttribute("aria-busy"); }
      if (status) status.textContent = `${metric(result.total)} ${result.total === 1 ? "denúncia encontrada" : "denúncias encontradas"}.`;
    } catch (error) {
      if (ticket !== generation || request !== adminReports.request || routeInfo().id !== "denuncias") return;
      const countsTarget = document.querySelector("#admin-report-counts");
      if (countsTarget) countsTarget.innerHTML = "";
      if (results) { results.innerHTML = adminReportFailure(error); results.removeAttribute("aria-busy"); }
      if (status) status.textContent = "Consulta indisponível.";
    }
  }
  async function adminReportsPage(ticket) {
    if (!window.BPPermissions?.can("moderate")) return adminDenied();
    setPage(adminReportsMarkup(), "Denúncias");
    await loadAdminReports(ticket);
  }
  function adminReportHistoryMarkup(history) {
    const actions = { submitted: "Denúncia recebida", review_started: "Análise iniciada", resolved: "Denúncia resolvida", dismissed: "Denúncia descartada" };
    const entries = history?.entries || [];
    return `<section class="admin-account-audit" aria-labelledby="admin-report-history-title"><h3 id="admin-report-history-title">Histórico da denúncia</h3>${entries.length ? `<ol class="admin-audit-list">${entries.map((entry) => `<li><strong>${esc(actions[entry.action] || entry.action)}</strong><span>${esc(fmtDate(entry.created_at, true))} · ${esc(entry.actor_name || "Responsável indisponível")}</span>${entry.reason ? `<p><span class="sr-only">Justificativa: </span>${esc(entry.reason)}</p>` : ""}</li>`).join("")}</ol>` : '<p class="hint">Nenhuma transição registrada.</p>'}</section>`;
  }
  async function adminOccurrenceReportDetails(id, ticket) {
    if (!window.BPPermissions?.can("moderate")) return adminDenied();
    const backHref = routeInfo().source === "moderacao" ? "#admin/moderacao" : "#admin/denuncias";
    if (!UUID.test(id)) {
      setPage(adminFrame("reports", `<section class="admin-content">${adminReportFailure({ code: "NOT_FOUND" }, true)}<p><a class="btn secondary" href="${backHref}">Voltar para denúncias</a></p></section>`), "Denúncia indisponível");
      return;
    }
    try {
      const [report, history] = await Promise.all([
        D.getAdminOccurrenceReport(id), D.listAdminOccurrenceReportHistory(id, { page: 1, pageSize: 20 }),
      ]);
      if (ticket !== generation) return;
      const occurrenceAvailable = ["public", "under_review"].includes(report.occurrence_visibility);
      let actionForm = '<p class="hint">Esta denúncia já foi encerrada. O registro e seu histórico permanecem disponíveis para consulta.</p>';
      if (report.report_status === "open") {
        actionForm = `<form class="form admin-report-transition-form" id="admin-report-transition-form" data-id="${esc(report.report_id)}"><input type="hidden" name="status" value="in_review"><p>A denúncia ainda está aberta. Inicie a análise para registrar a responsabilidade e liberar uma decisão.</p><p class="form-error" role="alert"></p><button class="btn primary" type="submit">Iniciar análise</button></form>`;
      } else if (report.report_status === "in_review") {
        actionForm = `<form class="form admin-report-transition-form" id="admin-report-transition-form" data-id="${esc(report.report_id)}"><label for="admin-report-status-choice">Decisão<select class="control" id="admin-report-status-choice" name="status" required><option value="">Selecione</option><option value="resolved">Resolver denúncia</option><option value="dismissed">Descartar denúncia</option></select></label><label for="admin-report-reason">Justificativa obrigatória<textarea class="control" id="admin-report-reason" name="reason" minlength="10" maxlength="500" required aria-describedby="admin-report-reason-help"></textarea></label><span class="hint" id="admin-report-reason-help">De 10 a 500 caracteres. A justificativa será mantida no histórico administrativo.</span><p class="form-error" role="alert"></p><button class="btn primary" type="submit">Registrar decisão</button></form>`;
      }
      const occurrenceHref = `#admin/ocorrencias/${encodeURIComponent(report.occurrence_id)}${routeInfo().source === "moderacao" ? "?from=moderacao" : ""}`;
      const occurrenceMarkup = occurrenceAvailable
        ? `<dl class="admin-user-details"><div><dt>Identificador do alerta</dt><dd><code>${esc(report.occurrence_id)}</code></dd></div><div><dt>Animal</dt><dd>${esc(adminAnimalDetails(report))}</dd></div><div><dt>Tipo / situação</dt><dd>${esc(types[report.occurrence_type] || "Indisponível")} · ${esc(states[report.occurrence_status] || "Indisponível")}</dd></div><div><dt>Visibilidade</dt><dd>${esc(report.occurrence_visibility === "under_review" ? "Em análise de moderação" : "Pública")}</dd></div><div><dt>Região pública aproximada</dt><dd>${esc(report.city)} · ${esc(report.region)}${report.public_reference ? ` · ${esc(report.public_reference)}` : ""}</dd></div><div><dt>Último registro</dt><dd>${esc(fmtDate(report.last_seen_at, true))}</dd></div><div class="full"><dt>Descrição pública do alerta</dt><dd>${esc(report.occurrence_description)}</dd></div>${report.pet_breed || report.pet_coat_description || report.pet_distinctive_features ? `<div class="full"><dt>Características públicas do animal</dt><dd>${[report.pet_breed, report.pet_coat_description, report.pet_distinctive_features].filter(Boolean).map(esc).join(" · ")}</dd></div>` : ""}</dl><p><a class="btn secondary" href="${occurrenceHref}">Abrir moderação do alerta e fotografias autorizadas</a></p>`
        : `<div class="notice"><strong>Conteúdo do alerta indisponível</strong><p>A visibilidade atual não permite consultar o conteúdo ou as fotografias por esta análise.</p><code>${esc(report.occurrence_id)}</code></div>`;
      setPage(adminFrame("reports", `<section class="admin-content admin-report-detail"><p><a class="back-link" href="${backHref}">‹ Voltar à fila de denúncias</a></p><div class="admin-content-heading"><div class="admin-occurrence-meta"><span class="admin-report-category">${esc(reportCategories[report.category] || report.category)}</span><span class="admin-status ${report.report_status === "open" ? "suspended" : report.report_status === "resolved" ? "active" : ""}">${esc(reportStatuses[report.report_status] || report.report_status)}</span></div><h2 id="admin-report-title">Análise da denúncia</h2><p>Protocolo <code>${esc(report.report_id)}</code> · Enviada ${esc(fmtDate(report.created_at, true))}</p></div><section class="admin-report-body"><h3>Descrição complementar</h3><p>${esc(report.description)}</p></section><section class="admin-report-related"><h3>Ocorrência relacionada</h3>${occurrenceMarkup}</section><section class="admin-account-action" aria-labelledby="admin-report-decision-title"><h3 id="admin-report-decision-title">Triagem e decisão</h3>${actionForm}</section>${adminReportHistoryMarkup(history)}<p><a class="btn secondary" href="${backHref}">Voltar à fila</a></p></section>`), "Análise da denúncia");
    } catch (error) {
      if (ticket === generation) setPage(adminFrame("reports", `<section class="admin-content">${adminReportFailure(error, true)}<p><a class="btn secondary" href="${backHref}">Voltar para denúncias</a></p></section>`), "Análise da denúncia");
    }
  }
  const moderationStatuses = Object.freeze({
    pending: "Pendentes", open: "Abertas", in_review: "Em análise",
    under_review: "Ocultas", resolved: "Resolvidas", dismissed: "Descartadas", all: "Todas",
  });
  function adminModerationMarkup() {
    const controls = `<form class="admin-moderation-controls" id="admin-moderation-controls" aria-label="Filtros da central de moderação">
      <label for="admin-moderation-query">Buscar protocolo, animal ou informação pública<input class="control" id="admin-moderation-query" type="search" maxlength="120" autocomplete="off" value="${esc(adminModeration.query)}" placeholder="Identificador ou nome do animal"></label>
      <label for="admin-moderation-kind">Tipo de item<select class="control" id="admin-moderation-kind"><option value="all">Denúncias e ocorrências</option><option value="report" ${adminModeration.kind === "report" ? "selected" : ""}>Denúncias</option><option value="occurrence" ${adminModeration.kind === "occurrence" ? "selected" : ""}>Ocorrências ocultas</option></select></label>
      <label for="admin-moderation-status">Situação<select class="control" id="admin-moderation-status">${Object.entries(moderationStatuses).map(([key, label]) => `<option value="${key}" ${adminModeration.status === key ? "selected" : ""}>${label}</option>`).join("")}</select></label>
      <label for="admin-moderation-from">Criado a partir de<input class="control" id="admin-moderation-from" type="date" value="${esc(adminModeration.createdFrom)}"></label>
      <label for="admin-moderation-to">Criado até<input class="control" id="admin-moderation-to" type="date" value="${esc(adminModeration.createdTo)}"></label>
      <label for="admin-moderation-order">Ordenação<select class="control" id="admin-moderation-order"><option value="priority" ${adminModeration.order === "priority" ? "selected" : ""}>Prioridade</option><option value="newest" ${adminModeration.order === "newest" ? "selected" : ""}>Mais recentes</option><option value="oldest" ${adminModeration.order === "oldest" ? "selected" : ""}>Mais antigas</option></select></label>
    </form>`;
    return adminFrame("moderation", `<section class="admin-content admin-moderation" aria-labelledby="admin-moderation-title">
      <div class="admin-content-heading"><h2 id="admin-moderation-title">Central de moderação</h2><p>Fila unificada de denúncias e ocorrências ocultas. As decisões e seus históricos permanecem nos fluxos auditados existentes.</p></div>
      <section id="admin-moderation-metrics" class="admin-moderation-metrics" aria-label="Indicadores de moderação" aria-live="polite"><p class="hint">Carregando indicadores…</p></section>
      ${controls}<p id="admin-moderation-results-status" class="hint" role="status" aria-live="polite">Carregando itens…</p><div id="admin-moderation-results" aria-live="polite" aria-busy="true"></div>
      <p class="hint">Os detalhes completos, fotografias autorizadas e ações ficam nas telas próprias de análise. A central não exibe identidade de denunciantes, contatos privados ou coordenadas exatas.</p>
    </section>`);
  }
  function adminModerationQueueMarkup(result) {
    const rows = result.items || [];
    if (!rows.length) return `<div class="notice"><strong>${adminModeration.query || adminModeration.kind !== "all" || adminModeration.status !== "pending" || adminModeration.createdFrom || adminModeration.createdTo ? "Nenhum item encontrado" : "Fila de moderação vazia"}</strong><p>Não há itens reais que correspondam aos filtros selecionados.</p></div>`;
    const start = (adminModeration.page - 1) * adminModeration.pageSize + 1;
    const end = Math.min(start + rows.length - 1, result.total);
    const pages = Math.max(1, Math.ceil(result.total / adminModeration.pageSize));
    return `<div class="admin-moderation-list">${rows.map((row) => {
      const isReport = row.item_type === "report";
      const itemTitle = isReport ? (reportCategories[row.category] || row.category) : "Ocorrência oculta";
      const href = isReport
        ? `#admin/denuncias/${encodeURIComponent(row.item_id)}?from=moderacao`
        : `#admin/ocorrencias/${encodeURIComponent(row.occurrence_id)}?from=moderacao`;
      const statusLabel = reportStatuses[row.item_status] || moderationVisibility[row.occurrence_visibility] || row.item_status;
      const occurrenceLabel = types[row.occurrence_type]
        ? `Alerta: ${types[row.occurrence_type].toLocaleLowerCase("pt-BR")}`
        : "Alerta sem contexto público disponível";
      const entityTitle = row.pet_name || occurrenceLabel;
      const animalLabel = adminAnimalDetails(row);
      const region = [row.city, row.region, row.public_reference].filter(Boolean).map(esc).join(" · ") || "Indisponível";
      const reportIdentifier = isReport
        ? `<div><dt>Protocolo da denúncia</dt><dd class="admin-secondary-id"><code>${esc(row.item_id)}</code></dd></div><div><dt>Identificador do alerta</dt><dd class="admin-secondary-id"><code>${esc(row.occurrence_id)}</code></dd></div>`
        : `<div><dt>Identificador do alerta</dt><dd class="admin-secondary-id"><code>${esc(row.occurrence_id || row.item_id)}</code></dd></div>`;
      return `<article class="admin-moderation-card"><header><div class="admin-occurrence-meta"><span class="admin-tag ${isReport ? "" : "lost"}">${isReport ? "Denúncia" : "Ocorrência"}</span><span class="admin-status ${row.item_status === "open" || row.item_status === "under_review" ? "suspended" : row.item_status === "resolved" ? "active" : ""}">${esc(statusLabel)}</span></div><h3>${esc(entityTitle)}</h3><p class="admin-moderation-animal">Animal: ${esc(animalLabel)}</p><p class="admin-moderation-reason">${isReport ? `Motivo: ${esc(reportCategories[row.category] || row.category)}` : esc(itemTitle)}</p></header><dl><div><dt>Situação</dt><dd>${esc(statusLabel)} · ${esc(states[row.occurrence_status] || "Situação indisponível")}</dd></div><div><dt>Região pública aproximada</dt><dd>${region}</dd></div><div><dt>Criado</dt><dd>${esc(fmtDate(row.created_at, true))}</dd></div>${reportIdentifier}${isReport ? `<div><dt>Denúncias ativas neste alerta</dt><dd>${metric(row.active_report_count)}</dd></div>` : ""}</dl>${row.description ? `<p class="admin-moderation-description"><strong>${isReport ? "Descrição da denúncia" : "Descrição do alerta"}:</strong> ${esc(row.description)}</p>` : ""}<a class="btn secondary small" href="${href}">Analisar ${isReport ? "denúncia" : "ocorrência"}</a></article>`;
    }).join("")}</div><nav class="admin-pagination" aria-label="Paginação da central de moderação"><span>${start}–${end} de ${metric(result.total)}</span><div><button class="btn secondary small" type="button" data-action="admin-moderation-page" data-page="${adminModeration.page - 1}" ${adminModeration.page <= 1 ? "disabled" : ""}>Anterior</button><span>Página ${adminModeration.page} de ${pages}</span><button class="btn secondary small" type="button" data-action="admin-moderation-page" data-page="${adminModeration.page + 1}" ${adminModeration.page >= pages ? "disabled" : ""}>Próxima</button></div></nav>`;
  }
  function adminModerationFailure(error) {
    const denied = error?.code === "DENIED" || error?.code === "AUTH_REQUIRED";
    return `<div class="notice"><strong>${denied ? "Acesso negado" : "Central indisponível"}</strong><p>${denied ? "Sua conta não está autorizada a consultar esta fila." : error?.code === "NOT_PUBLISHED" ? "A central de moderação está temporariamente indisponível." : "Não foi possível consultar a fila. Tente novamente."}</p></div><p><button class="btn secondary" type="button" data-action="admin-moderation-retry">Tentar novamente</button></p>`;
  }
  async function loadAdminModeration(ticket) {
    const request = ++adminModeration.request;
    const filters = { ...adminModeration };
    const status = document.querySelector("#admin-moderation-results-status");
    const results = document.querySelector("#admin-moderation-results");
    const metrics = document.querySelector("#admin-moderation-metrics");
    if (!results) return;
    results.setAttribute("aria-busy", "true");
    if (status) status.textContent = "Consultando a fila de moderação…";
    try {
      const [summary, queue] = await Promise.all([
        D.getAdminModerationMetrics(), D.listAdminModerationQueue(filters),
      ]);
      if (ticket !== generation || request !== adminModeration.request || routeInfo().id !== "moderacao") return;
      adminModeration.page = queue.page ?? filters.page;
      if (metrics) metrics.innerHTML = `<div class="admin-metrics">${adminMetric("shield", summary.open_reports, "Denúncias abertas")}${adminMetric("search", summary.in_review_reports, "Denúncias em análise")}${adminMetric("search", summary.hidden_occurrences, "Ocorrências ocultas")}${adminMetric("heart", summary.resolved_reports, "Denúncias resolvidas")}${adminMetric("shield", summary.dismissed_reports, "Denúncias descartadas")}${adminMetric("calendar", summary.decisions_last_30_days, "Decisões nos últimos 30 dias")}</div>`;
      results.innerHTML = adminModerationQueueMarkup(queue);
      if (status) status.textContent = `${metric(queue.total)} ${queue.total === 1 ? "item encontrado" : "itens encontrados"}.`;
      results.removeAttribute("aria-busy");
    } catch (error) {
      if (ticket !== generation || request !== adminModeration.request) return;
      if (metrics) metrics.innerHTML = "";
      results.innerHTML = adminModerationFailure(error);
      if (status) status.textContent = "Consulta indisponível.";
      results.removeAttribute("aria-busy");
    }
  }
  async function adminModerationPage(ticket) {
    if (!window.BPPermissions?.can("moderate")) return adminDenied();
    setPage(adminModerationMarkup(), "Central de moderação");
    await loadAdminModeration(ticket);
  }
  function adminDenied() {
    setPage(shell("Acesso negado", "Esta área exige uma conta administrativa ou de moderação ativa.", `<div class="notice"><strong>Acesso protegido</strong><p>Não foi possível autorizar o acesso a esta área.</p></div><div class="actions"><a class="btn primary" href="#painel-tutor">Voltar à minha área</a></div>`, true), "Acesso negado");
  }
  async function adminDashboard(ticket) {
    if (!window.BPPermissions?.can("viewAdminDashboard")) return adminDenied();
    const stats = await D.getAdminDashboardMetrics();
    if (ticket !== generation) return;
    setPage(adminFrame("overview", `<section class="admin-content" aria-labelledby="admin-overview-title"><div class="admin-content-heading"><h2 id="admin-overview-title">Indicadores</h2><p>As contagens são atualizadas a cada acesso ao painel.</p></div><section class="admin-group" aria-labelledby="admin-users-title"><h2 id="admin-users-title">Usuários</h2><div class="admin-metrics">${adminMetric("user", stats.total_accounts, "Contas cadastradas")}${adminMetric("user", stats.active_accounts, "Contas ativas")}${adminMetric("user", stats.suspended_accounts, "Contas suspensas")}</div></section><section class="admin-group" aria-labelledby="admin-pets-title"><h2 id="admin-pets-title">Animais</h2><div class="admin-metrics">${adminMetric("paw", stats.total_pets, "Animais cadastrados")}</div></section><section class="admin-group" aria-labelledby="admin-occurrences-title"><h2 id="admin-occurrences-title">Ocorrências</h2><div class="admin-metrics">${adminMetric("search", stats.total_occurrences, "Total de ocorrências")}${adminMetric("search", stats.active_occurrences, "Buscas ativas")}${adminMetric("pin", stats.lost_occurrences, "Animais desaparecidos")}${adminMetric("paw", stats.found_occurrences, "Animais encontrados")}${adminMetric("heart", stats.resolved_occurrences, "Ocorrências resolvidas", "Inclui localizadas, reunidas e encerradas")}${adminMetric("heart", stats.reunited_occurrences, "Animais reunificados")}</div></section><section class="admin-group" aria-labelledby="admin-sightings-title"><h2 id="admin-sightings-title">Avistamentos</h2><div class="admin-metrics">${adminMetric("pin", stats.total_sightings, "Avistamentos")}${adminMetric("search", stats.pending_sightings, "Pendentes de análise")}</div></section></section>`), "Painel administrativo");
  }
  async function sightingForm(id, ticket) {
    const row = await D.getOccurrence(id);
    if (ticket !== generation) return;
    if (!row || row.type !== "lost" || row.status !== "active" || row.visibility !== "public") return setPage(shell("Este alerta não recebe avistamentos", "Somente alertas públicos de animais desaparecidos em busca ativa aceitam novas pistas.", `<a class="btn secondary" href="${url("pet", id)}">Voltar ao alerta</a>`, true), "Avistamento indisponível");
    // Carregada antes da tela: marcar a região só funciona com o mapa montado.
    let initial = null;
    try { initial = await D.getOccurrencePublicLocation(id); }
    catch (error) { console.error("[BuscaPet][localização]", { code: error?.code, cause: error?.message }); }
    if (ticket !== generation) return;
    setPage(shell("Registrar avistamento", "Descreva o local aproximado e o momento da observação.", `<p class="notice">O envio sem conta ainda está indisponível. Você está entrando com sua conta para registrar esta pista.</p><form class="form" id="real-sighting-form" data-id="${esc(id)}"><label>Área aproximada *<input class="control" name="area_description" maxlength="200" required></label><label>Quando você viu o animal? *<input class="control" type="datetime-local" name="observed_at" value="${nowLocal()}" max="${nowLocal()}" required><span class="hint">Você pode informar qualquer data e horário anterior ao momento atual.</span></label><button type="button" class="btn secondary small" data-action="sighting-now">Vi o animal agora</button><label>Descrição *<textarea class="control" name="description" minlength="5" maxlength="2000" required></textarea></label><p class="hint">Não inclua endereço residencial ou dados de terceiros. Coordenadas exatas não serão coletadas neste formulário.</p><p class="form-error" role="alert"></p><button class="btn primary" type="submit">Enviar avistamento</button></form>`, true), "Registrar avistamento");
    const form = document.querySelector("#real-sighting-form");
    const description = form?.elements.description?.closest("label");
    description?.insertAdjacentHTML("beforebegin", '<label>Direção observada (opcional)<input class="control" name="direction" maxlength="200" placeholder="Ex.: seguiu em direção à praça"></label>');
    form?.querySelector(".form-error")?.insertAdjacentHTML("beforebegin", pointPickerMarkup("sighting"));
    mountPointPicker("sighting", initial);
    // The occurrence point only centers the picker; it is not an observed sighting.
    selectedPoint = null;
    const status = document.querySelector("#point-selection-status");
    if (status) status.textContent = "Nenhuma região do avistamento marcada.";
    if (initial) document.querySelector('[name="location_consent"]').checked = false;
    const sightingDraft = enableDraft(form, "sighting", id, ["area_description", "observed_at", "direction", "description", "location_description"]);
    if (sightingDraft.restored) {
      const status = form?.querySelector(".draft-status");
      if (status) status.textContent += " Selecione novamente a região no mapa para continuar.";
    }
  }
  async function account(ticket) {
    const profile = await D.getOwnPersonalProfile();
    if (ticket !== generation) return;
    setPage(shell("Minha conta", localPreview ? "Gerencie seu perfil e seus dados neste navegador." : "Gerencie seu perfil e seus dados.",
      accountMarkup(user(), profile, { esc, icon, local: localPreview }), true), "Minha conta");
  }
  async function favorites(ticket) {
    if(!favoritesEnabled)return unavailable("Favoritos indisponíveis");
    const rows=await D.listFavorites();
    if(ticket!==generation)return;
    setPage(shell("Meus favoritos","Acompanhe os alertas públicos que você salvou.",rows.length
      ? '<div class="alert-grid">'+rows.map(alertCard).join("")+'</div>'
      : empty("Nenhum favorito","Salve alertas usando o coração nos cartões.")+'<div class="actions"><a class="btn primary" href="#home">Explorar alertas</a></div>'),"Meus favoritos");
    void showAlertPhotos(rows,ticket,true);
  }
  function unavailable(heading = "Página indisponível", text = "Este recurso ainda não está disponível nesta versão.") {
    setPage(shell(heading, text, '<a class="btn primary" href="#home">Voltar aos alertas</a>', true), heading);
  }
  function legalContent(route) {
    return {
      services: ["Rede de apoio", "Ainda não há parceiros ou serviços cadastrados para divulgação. Compartilhe apenas informações públicas dos alertas e registre pistas pelo BuscaPet."],
      sobre: ["Sobre o BuscaPet", "O BuscaPet ajuda tutores a organizar alertas e avistamentos com localização aproximada. " + (localPreview ? "Os registros desta instalação ficam no navegador, sem sincronização entre dispositivos." : "Os registros ficam vinculados à sua conta e podem ser acessados em outros dispositivos.")],
      termos: ["Termos de Uso", "Utilize apenas dados e imagens que você tem autorização para divulgar. Não publique informações pessoais de terceiros e não use o BuscaPet para situações de emergência."],
      privacidade: ["Privacidade", "O BuscaPet utiliza os dados cadastrados dos animais, alertas e avistamentos para organizar as buscas. O mapa exibe apenas regiões aproximadas autorizadas. As informações cadastradas ficam salvas neste navegador e não são sincronizadas com outros dispositivos."],
    }[route];
  }
  function staticPage(route) {
    const doc = localPreview ? null : connectedLegal(route);
    if (doc) {
      setPage(shell(doc.title, doc.intro, `${legalMarkup(doc, esc)}<a class="btn secondary" href="#home">Voltar</a>`, true), doc.title);
      return;
    }
    const content = legalContent(route);
    if (!content) return unavailable();
    setPage(shell(content[0], content[1], '<a class="btn secondary" href="#home">Voltar</a>', true), content[0]);
  }
  async function render() {
    pendingHash = "";
    const hash = currentHash(), owner = user()?.id || "guest";
    if (renderedOwner && renderedOwner !== owner) { routeDrafts.clear(); returningPet = null; }
    else rememberScreen();
    renderedHash = hash; renderedOwner = owner;
    const dialog = document.querySelector("#real-dialog");
    if (dialog?.open) dialog.close();
    const ticket = ++generation;
    releasePhotos();
    posterContext = null;
    destroyMap();
    let { route, id, detailId } = routeInfo();
    setPage(shell("Carregando", "Consultando dados autorizados…", "", true), "Carregando");
    try {
      await A.ready;
      if (ticket !== generation) return;
      if (!localPreview && new URLSearchParams(location.search).get("auth") === "confirm") {
        // Auth owns the fragment during callback processing. Route only after
        // its initialization and remove the one-time callback marker.
        const cleanUrl = new URL(location.href);
        cleanUrl.searchParams.delete("auth");
        const confirmed = !callbackFailed && Boolean(A.getSession());
        if (callbackFailed) notice = "O link de confirmação é inválido ou expirou. Entre na conta ou peça um novo link.";
        if (confirmed) message("E-mail confirmado. Sua conta está ativa.");
        cleanUrl.hash = confirmed ? "home" : "login";
        history.replaceState({}, "", cleanUrl.pathname + cleanUrl.search + cleanUrl.hash);
        void render();
        return;
      }
      if (new URLSearchParams(location.search).get("auth") === "reset" && route !== "redefinir-senha") {
        navigate("#redefinir-senha");
        return;
      }
      if (protectedRoutes.has(route) && !A.getSession()) {
        sessionStorage.setItem(returnKey, location.hash);
        navigate("#login");
        return;
      }
      favoriteIds = new Set();
      if (favoritesEnabled && user()?.status === "active") {
        const owner = user().id;
        try {
          const ids = await D.listFavoriteIds();
          if (ticket !== generation || user()?.id !== owner) return;
          favoriteIds = new Set(ids);
        } catch (error) {
          if (ticket !== generation || user()?.id !== owner) return;
          if (route === "favoritos") throw error;
          console.warn("[BuscaPet][favoritos]", {code:error?.code});
        }
      }
      if(ticket!==generation)return;
      chrome(route === "map" ? "mapa" : route);
      if (localPreview && route === "admin") return await localAdminPage(id, detailId, ticket);
      if (route === "admin" && (["ocorrencias", "denuncias", "moderacao"].includes(id)
        ? !window.BPPermissions?.can("moderate")
        : !window.BPPermissions?.can("viewAdminDashboard"))) {
        adminDenied();
        return;
      }
      if (route === "home") await home(ticket);
      else if (route === "mapa" || route === "map") {
        realMapPage(id);
      }
      else if (route === "services") servicesPage();
      else if (route === "empresa") await businessProfile(id, ticket);
      else if (route === "pet") await detail(id, ticket);
      else if (route === "cartaz") await posterPage(id, ticket);
      else if (route === "semelhantes") await matchesPage(id, ticket);
      else if (route === "denunciar") await reportOccurrencePage(id, ticket);
      else if (route === "contato") await contactPage(id, ticket);
      else if (route === "login") login();
      else if (route === "registro") registration();
      else if (route === "cadastro-empresa") businessSignup();
      else if (route === "minha-empresa") await myBusinessPage(ticket);
      else if (route === "esqueci-senha") forgot();
      else if (route === "redefinir-senha") reset();
      else if (route === "verificar-email") verifyEmail();
      else if (route === "meus-animais") await pets(ticket);
      else if (route === "agenda") await careAgenda(id, ticket);
      else if (route === "carteirinha") await petCardPage(id, ticket);
      else if (route === "novo-animal") await petForm("", ticket);
      else if (route === "editar-animal") await petForm(id, ticket);
      else if (route === "animal") await petDetail(id, ticket);
      else if (route === "publicar") await occurrenceForm("", id, ticket);
      else if (route === "editar") await occurrenceForm(id, "", ticket);
      else if (route === "painel-tutor") await dashboard(ticket);
      else if (route === "admin" && id === "usuarios") {
        if (detailId) await adminUserDetails(detailId, ticket);
        else await adminUsers(ticket);
      }
      else if (route === "admin" && id === "ocorrencias") {
        if (detailId) await adminOccurrenceDetails(detailId, ticket);
        else await adminOccurrencesPage(ticket);
      }
      else if (route === "admin" && id === "moderacao") await adminModerationPage(ticket);
      else if (route === "admin" && id === "denuncias") {
        if (detailId) await adminOccurrenceReportDetails(detailId, ticket);
        else await adminReportsPage(ticket);
      }
      else if (route === "admin" && !id) await adminDashboard(ticket);
      else if (route === "admin") unavailable("Página administrativa indisponível");
      else if (route === "avistamento") await sightingForm(id, ticket);
      else if (route === "minha-conta") await account(ticket);
      else if (route === "favoritos") await favorites(ticket);
      else staticPage(route);
    } catch (error) {
      if (ticket === generation) setPage(shell("Não foi possível carregar", fail(error), '<button class="btn primary" data-action="retry">Tentar novamente</button>', true), "Erro");
    } finally {
      if (ticket === generation && currentHash() === hash) {
        restoreScreen(hash);
        const legal = history.state?.bpLegal;
        if (["termos","privacidade"].includes(legal) && document.querySelector(`[data-legal="${legal}"]`)) showLegal(legal, document.querySelector(`[data-legal="${legal}"]`), false);
        if (returningPet?.hash === hash) {
          const select = document.querySelector("#real-occurrence-form [name=pet_id], #real-care-form [name=pet_id]");
          if (select && [...select.options].some(option => option.value === returningPet.id)) {
            select.value = returningPet.id;
            select.dispatchEvent(new Event("change", {bubbles:true}));
          }
          returningPet = null;
        }
      }
    }
  }
  async function busy(form, task) {
    if (form.hasAttribute("aria-busy")) return;
    const submittedHash = currentHash();
    const button = form.querySelector('button[type="submit"]');
    const label = button?.textContent;
    if (button) { button.disabled = true; button.textContent = "Aguarde…"; }
    form.setAttribute("aria-busy", "true");
    form.querySelector(".form-error").textContent = "";
    try { await task(); completedForms.add(form); routeDrafts.delete(submittedHash); }
    catch (error) { form.querySelector(".form-error").textContent = fail(error); }
    finally { if (button) { button.disabled = false; button.textContent = label; } form.removeAttribute("aria-busy"); }
  }
  function formValue(form, name) { return String(new FormData(form).get(name) || "").trim(); }
  function returnAfterLogin() {
    const next = sessionStorage.getItem(returnKey);
    sessionStorage.removeItem(returnKey);
    return next && /^#[a-z-]+(?:\/[a-z0-9-]+){0,2}$/i.test(next) ? next : "#painel-tutor";
  }
  /** Sessão recuperada sem novo login: quem foi levado à tela de entrada volta para onde estava. */
  function onSessionRestored() {
    if (routeInfo().route === "login") navigate(returnAfterLogin());
    else void render();
  }
  async function onSubmit(event) {
    const form = event.target;
    if (localPreview && form.classList?.contains("local-admin-action")) {
      event.preventDefault();
      if (!form.reportValidity()) return;
      const decision = form.dataset.decision;
      if (!window.confirm(`Confirmar: ${form.querySelector('button[type="submit"]')?.textContent}? A ação e o motivo ficarão no histórico local.`)) return;
      await busy(form, async () => {
        await D.localAdminAction(form.dataset.kind, form.dataset.id, decision, formValue(form, "reason"));
        message("Decisão registrada.");
        await localAdminPage(routeInfo().id, routeInfo().detailId, generation);
      });
      return;
    }
    if (form.id === "admin-report-transition-form") {
      event.preventDefault();
      if (!form.reportValidity()) return;
      const status = formValue(form, "status");
      if (!window.confirm(status === "in_review"
        ? "Iniciar a análise desta denúncia? A transição ficará no histórico."
        : `Confirma ${status === "resolved" ? "resolver" : "descartar"} esta denúncia? A decisão ficará registrada no histórico.`)) return;
      await busy(form, async () => {
        const result = await D.transitionAdminOccurrenceReport(
          form.dataset.id, status, formValue(form, "reason") || null,
        );
        message(result.report_status === "in_review" ? "Análise iniciada e registrada." : "Decisão da denúncia registrada.");
        await adminOccurrenceReportDetails(form.dataset.id, generation);
      });
      return;
    }
    if (form.id === "admin-report-controls") {
      event.preventDefault();
      clearTimeout(adminReports.searchTimer);
      adminReports.page = 1;
      await loadAdminReports(generation);
      return;
    }
    if (form.id === "admin-occurrence-moderation-form") {
      event.preventDefault();
      if (!form.reportValidity()) return;
      await busy(form, async () => {
        const result = await D.moderateAdminOccurrence(
          form.dataset.id, form.dataset.actionName, formValue(form, "reason"),
        );
        message(result.action === "occurrence_hidden" ? "Ocorrência ocultada e decisão registrada." : "Visibilidade restaurada e decisão registrada.");
        await adminOccurrenceDetails(form.dataset.id, generation);
      });
      return;
    }
    if (form.id === "admin-account-status-form") {
      event.preventDefault();
      if (!form.reportValidity()) return;
      await busy(form, async () => {
        const result = await D.changeAdminUserStatus(
          form.dataset.id,
          form.dataset.status,
          formValue(form, "reason") || null,
        );
        adminDirectory.request += 1;
        document.querySelector("#real-dialog")?.close();
        message(result.account_status === "suspended"
          ? "Conta suspensa. O acesso às operações protegidas foi bloqueado."
          : "Conta reativada. O acesso às operações protegidas foi restaurado.");
        await adminUserDetails(form.dataset.id, generation);
      });
      return;
    }
    if (form.id === "admin-user-controls") {
      event.preventDefault();
      clearTimeout(adminDirectory.searchTimer);
      adminDirectory.page = 1;
      await loadAdminUsers(generation);
      return;
    }
    if (form.id === "admin-occurrence-controls") {
      event.preventDefault();
      clearTimeout(adminOccurrences.searchTimer);
      adminOccurrences.page = 1;
      await loadAdminOccurrences(generation);
      return;
    }
    if (form.id === "real-contact-form" && (localPreview || user())) {
      event.preventDefault();
      if (!form.reportValidity()) return;
      await busy(form, async () => {
        if (formValue(form, "website")) throw Error("Não foi possível validar a solicitação.");
        const id = form.dataset.id;
        const row = await D.getOccurrence(id);
        if (!row || row.visibility !== "public" || row.status !== "active" || row.is_owner === true
          || (localPreview && (!row.contact_enabled || !/^55\d{10,11}$/.test(row.contact_whatsapp || ""))))
          throw Error("Este contato não está mais disponível.");
        const claim = row.type === "found";
        const seenAt = new Date(formValue(form, "observed_at"));
        const area = formValue(form, "area");
        const description = formValue(form, "description");
        const claimName = formValue(form, "claim_name");
        if (claim) { if (claimName.length < 2 || description.length < 20) throw Error("Informe seu nome e como reconheceu o animal."); }
        else {
          if (!Number.isFinite(seenAt.getTime()) || seenAt.getTime() > Date.now() + 60000) throw Error("Informe uma data e hora válidas.");
          if (area.length < 5 || description.length < 20) throw Error("Preencha os detalhes da pista antes de continuar.");
        }
        const key = "bp.contact-attempts.v1";
        const data = JSON.parse(localStorage.getItem(key) || "{}");
        const current = Date.now();
        const attempts = (Array.isArray(data[id]) ? data[id] : []).filter((time) =>
          Number.isFinite(time) && current - time < 86400000 && current >= time);
        if (attempts.length >= 3 || attempts.some((time) => current - time < 600000))
          throw Error("Limite de contatos neste navegador atingido. Aguarde antes de preparar outra mensagem.");
        const messageText = claim ? ["Olá! Vi o anúncio de um animal encontrado no BuscaPet e acredito que seja meu animal.", `Meu nome: ${claimName}.`, `Alerta em ${row.region}, ${row.city}.`, `Características: ${description}`, "Podemos confirmar a identidade antes de combinar a entrega?"].join("\n") : [
          "Olá! Encontrei seu alerta no BuscaPet e tenho uma pista.",
          `Alerta: ${row.type === "lost" ? "Animal desaparecido" : "Animal encontrado"} em ${row.region}, ${row.city}.`,
          `Quando vi: ${seenAt.toLocaleString("pt-BR")}.`,
          `Onde: ${area}.`, `Observação: ${description}`,
          "Podemos conferir se é o mesmo animal?",
        ].join("\n");
        const phone = localPreview ? row.contact_whatsapp : await D.getOccurrenceContact(id);
        if (!/^55\d{10,11}$/.test(phone || "")) throw Error("Este contato não está disponível.");
        const whatsapp = "https://wa.me/" + phone
          + "?text=" + encodeURIComponent(messageText);
        attempts.push(current);
        data[id] = attempts;
        localStorage.setItem(key, JSON.stringify(data));
        const result = document.querySelector("#contact-result");
        if (result) result.innerHTML = `<p class="notice">${claim ? "Mensagem pronta. Confirme o envio no WhatsApp para entrar em contato com quem encontrou o animal." : "Mensagem pronta. Confirme o envio no WhatsApp para que o tutor receba a pista."}</p><a class="btn primary" target="_blank" rel="noopener noreferrer" href="${esc(whatsapp)}">${claim ? "Abrir WhatsApp e falar com o responsável" : "Abrir WhatsApp e enviar pista"}</a>`;
      });
      return;
    }
    if (form.id === "real-occurrence-report-form") {
      event.preventDefault();
      if (!form.reportValidity()) return;
      await busy(form, async () => {
        const result = await D.reportOccurrence(
          form.dataset.id, formValue(form, "category"), formValue(form, "description"),
        );
        message(result.already_active
          ? "Você já possui uma denúncia ativa para este alerta."
          : "Denúncia registrada. Obrigado por ajudar na análise da comunidade.");
        navigate(url("pet", form.dataset.id));
      });
      return;
    }
    if (!form.id?.startsWith("real-")) return;
    event.preventDefault();
    if (!form.reportValidity()) return;
    await busy(form, async () => {
      if (form.id === "real-local-profile-form") {
        const patch={name:formValue(form,"name"),phone:formValue(form,"phone"),contactPreference:formValue(form,"contactPreference")};
        const owner=user()?.id;
        const file=form.elements.avatar?.files?.[0];
        if(file)patch.avatar=await prepareAvatar(file);
        else if(form.elements.removeAvatar?.checked)patch.avatar="";
        if(user()?.id!==owner || !form.isConnected)throw Error("A sessão ou página foi alterada. Tente novamente.");
        await D.saveOwnPersonalProfile(patch);
        if(!localPreview)await A.refresh();
        message("Perfil atualizado.");
        void render();
      } else if (form.id === "real-delete-local-account") {
        if(!window.confirm(localPreview ? "Excluir definitivamente sua conta e seus registros deste dispositivo?" : "Excluir definitivamente sua conta e seus registros?"))return;
        const removeAccount=localPreview ? D.deleteOwnAccount : A.deleteAccount;
        const result=await removeAccount(String(new FormData(form).get("password")||""),form.elements.confirmDelete?.checked===true);
        sessionStorage.removeItem(returnKey);
        notice=!localPreview ? "Conta excluída." : result.pending ? "Conta excluída. Algumas fotos locais serão limpas na próxima visita." : "Conta excluída deste dispositivo.";
        navigate("#login");
      } else if (form.id === "real-login") {
        await A.signIn(formValue(form, "email"), formValue(form, "password"));
        message("Entrada realizada.");
        navigate(localPreview && user()?.activeRole === "administrador" ? "#admin" : localPreview && user()?.activeRole === "parceiro" ? "#minha-empresa" : returnAfterLogin());
      } else if (form.id === "real-business-registration" && localPreview) {
        const passwordValue = formValue(form, "password");
        if (passwordValue.length < 8 || passwordValue !== formValue(form, "passwordConfirmation"))
          throw Error("Confira a senha e a confirmação (mínimo de 8 caracteres).");
        const result = await A.signUp({
          name: formValue(form, "name"), email: formValue(form, "email"),
          password: passwordValue, passwordConfirmation: formValue(form, "passwordConfirmation"),
          acceptTerms: form.elements.acceptTerms?.checked === true,
          acceptPrivacy: form.elements.acceptPrivacy?.checked === true,
          role: "parceiro", business: businessFormData(form),
        });
        notice = "Cadastro comercial recebido. Anote o código de recuperação: "
          + result.recoveryCode + ". Entre com sua conta para acompanhar a análise.";
        navigate("#login");
      } else if (form.id === "real-business-profile" && localPreview) {
        await D.updateOwnBusiness(businessFormData(form));
        message("Dados salvos. O cadastro voltou para análise.");
        navigate("#minha-empresa");
      } else if (form.id === "real-registration") {
        const passwordValue = formValue(form, "password");
        if (passwordValue.length < 8 || passwordValue !== formValue(form, "passwordConfirmation")) throw Error("Confira a senha e a confirmação (mínimo de 8 caracteres).");
        verificationEmail = formValue(form, "email");
        const result = await A.signUp({ name: formValue(form, "name"), email: verificationEmail, password: passwordValue, passwordConfirmation: formValue(form, "passwordConfirmation"), roles: ["tutor"], activeRole: "tutor", acceptTerms: true, acceptPrivacy: true });
        if (localPreview) {
          notice = `Conta criada! Anote seu código de recuperação (exibido apenas agora): ${result.recoveryCode}. Faça login para continuar.`;
          navigate("#login");
        } else {
          notice = result.needsEmailConfirmation ? "Cadastro recebido. Siga as instruções para ativar a conta." : "Conta criada.";
          navigate(result.needsEmailConfirmation ? "#verificar-email" : "#painel-tutor");
        }
      } else if (form.id === "real-forgot") {
        if (localPreview) {
          await A.requestPasswordReset(formValue(form, "email"), formValue(form, "recovery_code"));
          notice = "Código confirmado. Defina sua nova senha.";
          navigate("#redefinir-senha");
        } else {
          await A.requestPasswordReset(formValue(form, "email"));
          form.querySelector(".form-success").textContent = "Se houver uma conta para este e-mail, as instruções foram enviadas.";
        }
      } else if (form.id === "real-resend") {
        const status = form.querySelector(".form-success");
        status.textContent = "";
        await A.resendVerification(formValue(form, "email"));
        status.textContent = "Se houver um cadastro pendente para este e-mail, enviamos um novo link.";
      } else if (form.id === "real-reset") {
        await A.updatePassword(formValue(form, "password"), formValue(form, "passwordConfirmation"));
        const cleanUrl = new URL(location.href);
        cleanUrl.searchParams.delete("auth");
        cleanUrl.hash = "login";
        history.replaceState({}, "", cleanUrl.pathname + cleanUrl.search + cleanUrl.hash);
        notice = "Senha atualizada. Entre novamente.";
        void render();
      } else if (form.id === "real-pet-card-form" && tutorCare) {
        const id = form.dataset.pet;
        const fields = Object.fromEntries(["birth_date", "weight_kg", "microchip", "vaccines",
          "allergies", "medications", "notes"].map((key) => [key, formValue(form, key)]));
        await D.savePetCard(id, fields);
        message("Carteirinha atualizada.");
        navigate(url("carteirinha", id));
      } else if (form.id === "real-care-form" && tutorCare) {
        await D.createCareEvent({
          pet_id: formValue(form, "pet_id"), category: formValue(form, "category"),
          date: formValue(form, "date"), title: formValue(form, "title"),
          notes: formValue(form, "notes"),
        });
        message("Compromisso salvo.");
        navigate(url("agenda", form.dataset.return));
      } else if (form.id === "real-pet-form") {
        const data = Object.fromEntries(["name", "species", "breed", "sex", "size", "coat_description", "distinctive_features"].map((key) => [key, formValue(form, key)]));
        const selected = [...(form.elements.pet_photos.files || [])];
        const existing = Number(document.querySelector("#pet-photo-gallery")?.dataset.count || 0);
        if (existing + selected.length > 5) throw Error("Cada animal pode ter até cinco fotografias.");
        const prepared = [];
        for (const file of selected) prepared.push(await preparePhoto(file));
        if (!form.isConnected) throw Error("O formulário foi fechado antes de salvar.");
        const row = form.dataset.id ? await D.updatePet(form.dataset.id, data) : await D.createPet(data);
        let uploadFailure = "";
        for (const file of prepared) {
          try { await D.uploadPetPhoto(row.id, file); }
          catch (error) { uploadFailure = fail(error); break; }
        }
        clearFormDraft(form);
        message(uploadFailure ? `Animal salvo, mas uma foto não foi enviada: ${uploadFailure}` : "Animal salvo.");
        if (!form.isConnected) return;
        const origin = history.state?.bpBack;
        if (!form.dataset.id && /^#(?:publicar\/(?:lost|found)|agenda(?:\/[a-z0-9-]+)?)$/.test(origin || "")) {
          returningPet = {hash:origin, id:row.id};
          history.back();
        } else navigate(url("animal", row.id));
      } else if (form.id === "real-occurrence-form") {
        const amount = Number(formValue(form, "reward") || 0);
        if (!Number.isFinite(amount) || amount < 0 || amount > 1000000) throw Error("Recompensa inválida.");
        const data = { pet_id: formValue(form, "pet_id") || null, city: formValue(form, "city"), region: formValue(form, "region"), public_reference: formValue(form, "public_reference"), last_seen_at: new Date(formValue(form, "last_seen_at")).toISOString(), description: formValue(form, "description"), reward_cents: Math.round(amount * 100) };
        const rawPhone = formValue(form, "contact_whatsapp").replace(/\D/g, "");
        const enabled = form.elements.contact_enabled?.checked === true;
        const national = rawPhone.startsWith("55") && [12, 13].includes(rawPhone.length)
          ? rawPhone.slice(2) : rawPhone;
        if (enabled && !/^\d{10,11}$/.test(national))
          throw Error("Informe um WhatsApp válido com DDD ou desmarque a autorização de contato.");
        data.contact_whatsapp = enabled ? "55" + national : null;
        data.contact_enabled = enabled;
        if (formValue(form,"type") === "found") data.found_traits = {species:formValue(form,"found_species"),size:formValue(form,"found_size"),sex:formValue(form,"found_sex"),breed:formValue(form,"found_breed"),coat_description:formValue(form,"found_coat")};
        if (!form.dataset.id) { data.type = formValue(form, "type"); data.visibility = "public"; }
        if (!form.dataset.id && formValue(form,"type") === "found" && !data.contact_enabled) throw Error("Autorize o contato por WhatsApp para publicar um animal encontrado.");
        const selected = [...(form.elements.photo.files || [])];
        if(selected.length > 5) throw Error("Selecione até cinco fotografias.");
        const point = selectedPoint ? {...selectedPoint} : null;
        const removePoint = removeExistingPoint;
        const locationDescription = formValue(form, "location_description");
        const consent = form.elements.location_consent?.checked;
        const reusePhotos = form.elements.reuse_pet_photos?.checked;
        const files = await Promise.all(selected.map(preparePhoto));
        if (!form.isConnected) throw Error("O formulário foi fechado antes de salvar.");
        if (point && !consent)
          throw Error("Confirme a divulgação da região aproximada ou remova o marcador.");
        if (!point && consent) throw Error("Marque a região no mapa ou desmarque a autorização.");
        const contact = { whatsapp: data.contact_whatsapp, enabled: data.contact_enabled };
        // No modo conectado, o contato tem contrato próprio; vínculo e características não mudam na edição.
        if (!localPreview && form.dataset.id)
          for (const key of ["pet_id", "contact_whatsapp", "contact_enabled", "found_traits"]) delete data[key];
        const row = form.dataset.id ? (localPreview ? await D.updateOccurrence(form.dataset.id, data, {publish:form.dataset.unpublished === "true"}) : await D.updateOccurrence(form.dataset.id, data)) : await D.createOccurrence(data);
        if (form.dataset.unpublished === "true") form.dataset.unpublished = "false";
        if (!localPreview && form.dataset.id) {
          try { await D.setOccurrenceContact(row.id, contact.whatsapp, contact.enabled); }
          catch (error) { throw Error(row.type === "found" && !contact.enabled
            ? "As informações foram salvas, mas um animal encontrado em busca ativa precisa manter o contato. Encerre o alerta para retirar a autorização."
            : `As informações foram salvas, mas o contato não foi atualizado. ${fail(error)}`); }
        }
        if (point) {
          try { await D.saveOccurrencePublicLocation(row.id, {
            ...point, description: locationDescription, consent: true,
          }); }
          catch (error) { notice = `Alerta salvo, mas a região não foi publicada: ${fail(error)}`; }
        } else if (form.dataset.id && removePoint) {
          try { await D.deleteOccurrencePublicLocation(row.id); }
          catch (error) { notice = `Alerta salvo, mas a região não foi removida: ${fail(error)}`; }
        }
        if (files.length) {
          try {
            if (form.dataset.id) await D.replaceOccurrencePhoto(row.id, files[0]);
            else for(const file of files) await D.uploadOccurrencePhoto(row.id,file);
          } catch (error) {
            if(form.dataset.id) throw Error(`As informações foram salvas, mas a foto anterior foi preservada. ${fail(error)} Tente novamente.`);
            notice = `Alerta salvo, mas nem todas as fotos foram enviadas: ${fail(error)}`;
          }
        }
        if (reusePhotos && (data.pet_id || row.pet_id)) {
          try { await D.reusePetPhotosForOccurrence(data.pet_id || row.pet_id, row.id); }
          catch (error) { notice = `Alerta salvo, mas as fotos do animal não foram reutilizadas: ${fail(error)}`; }
        }
        clearFormDraft(form);
        message(notice || "Alerta salvo.");
        notice = "";
        if (form.isConnected) navigate(url("pet", row.id));
      } else if (form.id === "real-sighting-form") {
        const observed = new Date(formValue(form, "observed_at"));
        if (!Number.isFinite(observed.getTime()) || observed.getTime() > Date.now() + 60_000)
          throw Error("A data e a hora do avistamento não podem estar no futuro.");
        const point = selectedPoint;
        if (point && !form.elements.location_consent?.checked)
          throw Error("Confirme a divulgação futura da região aproximada ou remova o marcador.");
        if (!point && form.elements.location_consent?.checked)
          throw Error("Marque a região no mapa ou desmarque a autorização.");
        const input = { occurrence_id: form.dataset.id,
          observed_at: observed.toISOString(), area_description: formValue(form, "area_description"),
          direction: formValue(form, "direction"), description: formValue(form, "description") };
        const region = point ? {...point, description:formValue(form,"location_description") || input.area_description,consent:true} : null;
        await D.createSighting(input, region);
        clearFormDraft(form);
        message(notice || (localPreview
          ? "Avistamento registrado. A região só aparecerá após revisão e autorização."
          : "Avistamento registrado para o responsável. A região só aparecerá após revisão e autorização."));
        notice = "";
        if (!form.isConnected) return;
        navigate(url("pet", form.dataset.id));
        requestAnimationFrame(() => { const destination = url("pet", form.dataset.id); if (currentHash() === destination) document.querySelector("#real-sightings")?.scrollIntoView({block:"start"}); });
      }
    });
  }
  function confirmDialog(heading, body, action, id) {
    const dialog = document.querySelector("#real-dialog");
    lastDialogFocus = document.activeElement;
    dialog.innerHTML = `<h2>${esc(heading)}</h2><p>${esc(body)}</p><div class="actions"><button class="btn secondary" data-action="close-dialog">Cancelar</button><button class="btn danger" data-action="${esc(action)}" data-id="${esc(id)}">Confirmar</button></div>`;
    dialog.showModal();
    dialog.querySelector("button")?.focus();
  }
  function adminAccountStatusDialog(id, name, status) {
    const suspending = status === "suspended";
    const dialog = document.querySelector("#real-dialog");
    lastDialogFocus = document.activeElement;
    dialog.innerHTML = `<form class="form admin-status-dialog" id="admin-account-status-form" data-id="${esc(id)}" data-status="${esc(status)}" aria-labelledby="admin-status-dialog-title"><h2 id="admin-status-dialog-title">${suspending ? "Suspender conta" : "Reativar conta"}</h2><p>${suspending ? `Confirme a suspensão de ${esc(name)}. Os dados serão preservados, mas as operações protegidas serão bloqueadas.` : `Confirme a reativação de ${esc(name)}. A conta voltará a acessar as operações protegidas.`}</p>${suspending ? '<label for="admin-status-reason">Motivo da suspensão *<textarea class="control" id="admin-status-reason" name="reason" minlength="10" maxlength="500" required aria-describedby="admin-status-reason-help"></textarea><span class="hint" id="admin-status-reason-help">Entre 10 e 500 caracteres. Este motivo ficará registrado no histórico administrativo.</span></label>' : ""}<p class="form-error" role="alert"></p><div class="actions"><button class="btn secondary" type="button" data-action="close-dialog">Cancelar</button><button class="btn ${suspending ? "danger" : "primary"}" type="submit">${suspending ? "Confirmar suspensão" : "Confirmar reativação"}</button></div></form>`;
    dialog.showModal();
    dialog.querySelector(suspending ? "textarea" : "button[type=submit]")?.focus();
  }
  async function onClick(event) {
    if (event.target.closest("a[href^=\"#\"]") && document.querySelector("#real-screen form[aria-busy=true]")) { event.preventDefault(); message("Aguarde a conclusão do salvamento antes de sair."); return; }
    if (handleDesktopMenuClick(event)) return;
    const link = event.target.closest("a[href^=\"#\"]");
    if (link && !event.defaultPrevented && event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey && !link.target) {
      const hash = link.getAttribute("href");
      if (safeHash(hash)) {
        event.preventDefault();
        if (link.dataset.legal) { showLegal(link.dataset.legal, link); return; }
        const currentForm = link.closest("form") || document.querySelector("#real-screen form");
        const hasSecret = currentForm && [...currentForm.elements].some(field => /password|senha|recovery_code/i.test(field.name || "") && field.value);
        if (hasSecret && hash !== currentHash() && !window.confirm("Ao sair, será necessário digitar a senha ou o código novamente. Deseja continuar?")) return;
        const label = link.textContent.trim();
        if (link.classList.contains("back-link") || /^(?:‹\s*)?(?:Voltar\b|Cancelar$)/i.test(label)) backFromLink(hash);
        else followLink(hash);
        return;
      }
    }
    const navAction = event.target.closest("[data-nav-action]");
    if (event.target.closest("#real-mobile-nav a, #real-mobile-nav [data-nav-action]")) closeMobileMenu();
    if (navAction?.dataset.navAction === "accessibility") {
      document.querySelector(".accessibility-trigger")?.click();
      return;
    }
    if (event.target.closest(".menu-toggle")) {
      const toggle = document.querySelector(".menu-toggle");
      const menu = document.querySelector("#real-mobile-nav");
      menu.hidden = !menu.hidden;
      toggle.setAttribute("aria-expanded", String(!menu.hidden));
      toggle.setAttribute("aria-label", menu.hidden ? "Abrir menu" : "Fechar menu");
      if (!menu.hidden) menu.querySelector("a")?.focus();
      return;
    }
    const target = event.target.closest("[data-action]") || navAction;
    if (!target) return;
    const action = target.dataset.action || target.dataset.navAction;
    try {
      if (action === "gallery-prev" || action === "gallery-next") {
        const track=target.closest(".bp-photo-gallery")?.querySelector(".bp-photo-track");
        if(track) track.scrollBy({left:(action==="gallery-next"?1:-1)*track.clientWidth,behavior:"smooth"});
      } else if (action === "toggle-favorite" && favoritesEnabled) {
        if(!user()){sessionStorage.setItem(returnKey,location.hash||"#home");navigate("#login");return;}
        if(target.disabled)return;
        target.disabled=true;
        try{
          const owner = user().id;
          const saved=await D.setFavorite(target.dataset.id,!favoriteIds.has(target.dataset.id));
          if (user()?.id !== owner) return;
          if(saved)favoriteIds.add(target.dataset.id);else favoriteIds.delete(target.dataset.id);
          message(saved?"Alerta salvo nos favoritos.":"Alerta removido dos favoritos.");
          if(routeInfo().route==="favoritos")void render();
          else for(const button of document.querySelectorAll('[data-action="toggle-favorite"]')){
            if(button.dataset.id!==target.dataset.id)continue;
            button.setAttribute("aria-pressed",String(saved));
            const label=saved?"Remover dos favoritos":"Salvar nos favoritos";
            button.setAttribute("aria-label",label);button.title=label;
            if(button.querySelector("span"))button.querySelector("span").textContent=label;
          }
        }finally{target.disabled=false;}
      } else if (action === "enter-local-preview") {
        const role = target.dataset.role || "tutor";
        window.BPLocalPreview.enter(role);
        navigate(role === "admin" ? "#admin" : returnAfterLogin());
      } else if (action === "care-toggle" && tutorCare) {
        await D.setCareEventComplete(target.dataset.id, target.dataset.done === "true");
        message("Agenda atualizada.");
        void render();
      } else if (action === "care-delete" && tutorCare) {
        confirmDialog("Excluir compromisso?", "Este compromisso será excluído da sua agenda.", "confirm-care-delete", target.dataset.id);
      } else if (action === "confirm-care-delete" && tutorCare) {
        await D.deleteCareEvent(target.dataset.id);
        document.querySelector("#real-dialog")?.close();
        message("Compromisso removido.");
        void render();
      } else if (action === "poster-download") {
        const ctx = posterContext;
        if (!ctx?.canvas?.isConnected) return;
        const blob = await new Promise((resolve) => ctx.canvas.toBlob(resolve, "image/png"));
        if (!blob) throw Error("Não foi possível salvar a imagem do cartaz.");
        const href = URL.createObjectURL(blob);
        const download = document.createElement("a");
        download.href = href;
        download.download = "BuscaPet-cartaz-" + ctx.row.id.slice(0, 8) + ".png";
        document.body.appendChild(download);
        download.click();
        download.remove();
        setTimeout(() => URL.revokeObjectURL(href), 1000);
        message("Cartaz pronto para salvar ou compartilhar.");
      } else if (action === "poster-print") {
        if (posterContext?.canvas?.isConnected) window.print();
      } else if (action === "home-type-filter") {
        const type = target.dataset.type;
        if (["", "lost", "found"].includes(type)) {
          filters.type = type;
          homeFocusTarget = `[data-action="home-type-filter"][data-type="${type}"]`;
          void render();
        }
      } else if (action === "clear-home-filters") {
        filters = { query: "", type: "", status: "" };
        homeFocusTarget = "#real-query";
        void render();
      } else if (action === "admin-page") {
        const page = Number(target.dataset.page);
        if (Number.isInteger(page) && page >= 1) {
          adminDirectory.page = page;
          await loadAdminUsers(generation);
        }
      } else if (action === "admin-report-page") {
        const page = Number(target.dataset.page);
        if (Number.isInteger(page) && page >= 1) {
          adminReports.page = page;
          await loadAdminReports(generation);
        }
      } else if (action === "admin-report-retry") {
        await loadAdminReports(generation);
      } else if (action === "admin-moderation-page") {
        const page = Number(target.dataset.page);
        if (Number.isInteger(page) && page >= 1) {
          adminModeration.page = page;
          await loadAdminModeration(generation);
        }
      } else if (action === "admin-moderation-retry") {
        await loadAdminModeration(generation);
      } else if (action === "admin-report-retry-detail") {
        await adminOccurrenceReportDetails(routeInfo().detailId, generation);
      } else if (action === "admin-occurrence-page") {
        const page = Number(target.dataset.page);
        if (Number.isInteger(page) && page >= 1) {
          adminOccurrences.page = page;
          await loadAdminOccurrences(generation);
        }
      } else if (action === "admin-retry") {
        await loadAdminUsers(generation);
      } else if (action === "admin-occurrence-retry") {
        await loadAdminOccurrences(generation);
      } else if (action === "admin-occurrence-retry-detail") {
        await adminOccurrenceDetails(routeInfo().detailId, generation);
      } else if (action === "admin-account-status") {
        adminAccountStatusDialog(target.dataset.id, target.dataset.name || "Conta", target.dataset.status);
      } else if (action === "find-nearby-services") {
        findNearbyOnRequest(target);
      } else if (action === "apply-map-filters" || action === "refresh-map") {
        await loadRealMapPoints({ useViewport: action === "refresh-map" });
      } else if (action === "locate-point") {
        const locationStatus = document.querySelector("#point-location-status");
        if (pointPicker?.locateCurrent) {
          target.disabled = true;
          if (locationStatus) locationStatus.textContent = "Buscando sua localização. Autorize o acesso no navegador, se solicitado…";
          pointPicker.locateCurrent({
            onSuccess: ({ accuracy }) => {
              if (!target.isConnected) return;
              target.disabled = false;
              const precision = accuracy !== null ? ` Precisão estimada: ${accuracy} m.` : "";
              if (locationStatus) locationStatus.textContent = `Mapa centralizado na sua posição.${precision} Escolha no mapa o lugar onde o animal foi visto. Nada foi marcado ou publicado automaticamente.`;
            },
            onError: (description) => {
              if (!target.isConnected) return;
              target.disabled = false;
              if (locationStatus) locationStatus.textContent = description;
            },
          });
        }
      } else if (action === "choose-center") {
        pointPicker?.chooseCenter();
      } else if (action === "clear-point") {
        const kind = document.querySelector("#occurrence-point-map") ? "occurrence" : "sighting";
        pointPicker?.destroy();
        pointPicker = null;
        mountPointPicker(kind);
        removeExistingPoint = kind === "occurrence";
        const consent = document.querySelector('[name="location_consent"]');
        if (consent) consent.checked = false;
      } else if (action === "approve-sighting-region") {
        await D.approveSightingRegion(target.dataset.id);
        await showSightings(routeInfo().id, generation);
        message("Avistamento aprovado e região publicada no mapa.");
      } else if (action === "review-sighting") {
        await D.reviewSighting(target.dataset.id, target.dataset.status);
        const occurrenceId = routeInfo().id;
        await showSightings(occurrenceId, generation);
        message(target.dataset.status === "reviewed" ? "Relato revisado. Autorize a região separadamente para aparecer no mapa." : "Relato rejeitado.");
      } else if (action === "publish-sighting") {
        await D.setSightingPublication(target.dataset.id, target.dataset.approved === "true");
        const occurrence = await D.getOccurrence(routeInfo().id);
        await showSightings(routeInfo().id, generation, true, occurrence?.status === "active" && occurrence.visibility === "public");
        message(target.dataset.approved === "true" ? "Região autorizada no mapa." : "Região retirada do mapa.");
      } else if (action === "focus-map-point") {
        if (!mapController?.focus(target.dataset.id)) message("Este ponto não está visível com os filtros atuais.");
      } else if (action === "use-location") {
        mapController?.locate({ onSuccess: () => message("Localização usada somente neste mapa; ela não foi salva."), onError: message });
      } else if (action === "toggle-password") {
        const input = target.parentElement.querySelector("input");
        const show = input.type === "password";
        input.type = show ? "text" : "password";
        target.textContent = show ? "Ocultar" : "Mostrar";
        target.setAttribute("aria-label", `${show ? "Ocultar" : "Mostrar"} senha`);
        target.setAttribute("aria-pressed", String(show));
      } else if (action === "logout") {
        if (target.disabled) return;
        target.disabled = true;
        try {
          await A.signOut();
          routeDrafts.clear(); returningPet = null;
          sessionStorage.removeItem(returnKey);
          message("");
          notice = "Sessão encerrada.";
          navigate("#login");
        } finally { target.disabled = false; }
      } else if (action === "clear-local-preview" && localPreview) {
        confirmDialog("Apagar dados locais?", "Animais, alertas, avistamentos, denúncias, decisões administrativas, fotos e rascunhos locais serão excluídos deste navegador. Esta ação não pode ser desfeita.", "confirm-clear-local-preview", "local");
      } else if (action === "confirm-clear-local-preview" && localPreview) {
        routeDrafts.clear(); returningPet = null;
        await window.BPLocalPreview.clear();
        filters = { query: "", type: "", status: "" };
        homeFocusTarget = "";
        document.querySelector("#real-dialog")?.close();
        navigate("#home");
        message("Dados deste dispositivo removidos.");
      } else if (action === "discard-draft") {
        const form = target.closest("form");
        if (!form || !window.confirm("Descartar o rascunho deste formulário? Esta ação não pode ser desfeita.")) return;
        clearFormDraft(form);
        routeDrafts.delete(currentHash());
        dirtyForms.delete(form);
        message("Rascunho descartado.");
        void render();
      } else if (action === "retry") void render();
      else if (action === "sighting-now") {
        const input = target.closest("form")?.elements.observed_at;
        if (input) { input.value = nowLocal(); input.max = nowLocal(); input.dispatchEvent(new Event("input",{bubbles:true})); input.focus(); }
      } else if (action === "set-pet-cover") {
        await D.setPetCover(target.dataset.id);
        void render();
      } else if (action === "delete-pet-photo") {
        await D.deletePetPhoto(target.dataset.id);
        message("Foto removida.");
        void render();
      }
      else if (action === "delete-pet") confirmDialog("Excluir animal?", "O vínculo com alertas existentes poderá ser removido. Esta ação não pode ser desfeita.", "confirm-delete-pet", target.dataset.id);
      else if (action === "confirm-delete-pet") {
        await D.deletePet(target.dataset.id);
        document.querySelector("#real-dialog").close();
        navigate("#meus-animais");
        message("Animal excluído.");
      } else if (action === "close-dialog") closeActiveDialog();
      else if (action === "delete-photo") confirmDialog("Excluir foto?", "A fotografia será removida somente deste alerta. Outros registros que usam a mesma foto não mudam.", "confirm-delete-photo", target.dataset.id);
      else if (action === "confirm-delete-photo") {
        await D.deletePhoto(target.dataset.id);
        document.querySelector("#real-dialog").close();
        message("Foto excluída.");
        void render();
      }
      else if (action === "status") {
        if (target.disabled) return;
        target.disabled = true;
        try { await D.setOccurrenceStatus(target.dataset.id, target.dataset.status); }
        finally { if (target.isConnected) target.disabled = false; }
        message("Situação atualizada.");
        void render();
      }
    } catch (error) { message(fail(error)); }
  }
  function onInput(event) {
    const form = event.target.closest?.("#real-screen form");
    if (form) { dirtyForms.add(form); completedForms.delete(form); }
    if (event.target.id === "registered-business-filter" && localPreview) {
      const search = event.target.value.toLocaleLowerCase("pt-BR").trim();
      let visible = 0;
      for (const card of document.querySelectorAll("[data-registered-business]")) {
        card.hidden = search !== "" && !card.dataset.search.includes(search);
        if (!card.hidden) visible++;
      }
      const count = document.querySelector("#registered-business-count");
      if (count) count.textContent = visible + (visible === 1 ? " empresa encontrada" : " empresas encontradas");
      return;
    }
    if (localPreview && event.target.matches("[data-admin-filter]")) {
      const area = event.target.closest(".local-admin-area");
      const values = Object.fromEntries([...area.querySelectorAll("[data-admin-filter]")].map((input) => [input.dataset.adminFilter, input.value.toLocaleLowerCase("pt-BR").trim()]));
      let visible = 0;
      for (const row of area.querySelectorAll("[data-admin-row]")) {
        row.hidden = Boolean((values.query && !row.dataset.search?.includes(values.query)) || (values.status && row.dataset.status !== values.status) || (values.type && row.dataset.type !== values.type));
        if (!row.hidden) visible++;
      }
      const empty = area.querySelector("[data-admin-empty]");
      if (empty) empty.hidden = visible > 0;
      return;
    }
    if (event.target.id === "admin-moderation-query") {
      adminModeration.query = event.target.value;
      adminModeration.page = 1;
      adminModeration.request++;
      clearTimeout(adminModeration.searchTimer);
      adminModeration.searchTimer = setTimeout(() => { void loadAdminModeration(generation); }, 300);
      return;
    }
    if (event.target.id === "admin-report-query") {
      adminReports.query = event.target.value;
      adminReports.page = 1;
      clearTimeout(adminReports.searchTimer);
      adminReports.searchTimer = setTimeout(() => { void loadAdminReports(generation); }, 300);
      return;
    }
    if (event.target.id === "admin-occurrence-query") {
      adminOccurrences.query = event.target.value;
      adminOccurrences.page = 1;
      clearTimeout(adminOccurrences.searchTimer);
      adminOccurrences.searchTimer = setTimeout(() => { void loadAdminOccurrences(generation); }, 300);
      return;
    }
    if (event.target.id === "admin-user-query") {
      adminDirectory.query = event.target.value;
      adminDirectory.page = 1;
      clearTimeout(adminDirectory.searchTimer);
      adminDirectory.searchTimer = setTimeout(() => { void loadAdminUsers(generation); }, 300);
      return;
    }
    if (event.target.id === "real-query") {
      filters.query = event.target.value;
      const cards = [...document.querySelectorAll("#real-results .pet")];
      const term = filters.query.toLocaleLowerCase("pt-BR");
      let count = 0;
      for (const card of cards) {
        card.hidden = !String(card.dataset.search || "").includes(term);
        if (!card.hidden) count++;
      }
      const resultCount = document.querySelector("#real-result-count");
      if (resultCount) resultCount.textContent = resultCountText(count);
      const emptyState = document.querySelector("#home-client-empty");
      if (emptyState) emptyState.hidden = count !== 0;
      document.querySelectorAll('[data-action="clear-home-filters"]').forEach((button) => {
        button.hidden = !(filters.query || filters.type || filters.status);
      });
    }
  }
  function onChange(event) {
    const form = event.target.closest?.("#real-screen form");
    if (form) { dirtyForms.add(form); completedForms.delete(form); }
    if (event.target.id === "poster-show-phone" && posterContext?.canvas?.isConnected) {
      drawPoster(posterContext.canvas, posterContext.row, posterContext.image,
        event.target.checked === true);
      return;
    }

    if (localPreview && event.target.matches("[data-admin-filter]")) return onInput(event);
    if (event.target.matches?.(".file-picker-input")) queueMicrotask(() => {
      const count = event.target.files?.length || 0;
      const name = event.target.closest("label")?.querySelector(".file-picker-name");
      if (name) name.textContent = count > 1 ? `${count} fotos selecionadas`
        : count === 1 ? event.target.files[0].name : "Nenhuma foto selecionada";
    });
    if (["admin-moderation-kind", "admin-moderation-status", "admin-moderation-order", "admin-moderation-from", "admin-moderation-to"].includes(event.target.id)) {
      const key = {
        "admin-moderation-kind": "kind", "admin-moderation-status": "status",
        "admin-moderation-order": "order", "admin-moderation-from": "createdFrom",
        "admin-moderation-to": "createdTo",
      }[event.target.id];
      adminModeration[key] = event.target.value;
      adminModeration.page = 1;
      adminModeration.request++;
      clearTimeout(adminModeration.searchTimer);
      void loadAdminModeration(generation);
      return;
    }
    if (["admin-report-status", "admin-report-category", "admin-report-from", "admin-report-to", "admin-report-order"].includes(event.target.id)) {
      const key = {
        "admin-report-status": "status", "admin-report-category": "category",
        "admin-report-from": "createdFrom", "admin-report-to": "createdTo",
        "admin-report-order": "order",
      }[event.target.id];
      adminReports[key] = event.target.value;
      adminReports.page = 1;
      void loadAdminReports(generation);
      return;
    }
    if (["admin-occurrence-type", "admin-occurrence-status", "admin-occurrence-visibility", "admin-occurrence-from", "admin-occurrence-to"].includes(event.target.id)) {
      const keys = {
        "admin-occurrence-type": "type", "admin-occurrence-status": "status",
        "admin-occurrence-visibility": "visibility", "admin-occurrence-from": "createdFrom",
        "admin-occurrence-to": "createdTo",
      };
      adminOccurrences[keys[event.target.id]] = event.target.value;
      adminOccurrences.page = 1;
      clearTimeout(adminOccurrences.searchTimer);
      void loadAdminOccurrences(generation);
      return;
    }
    if (["admin-user-status", "admin-user-role", "admin-user-order"].includes(event.target.id)) {
      const key = event.target.id === "admin-user-status" ? "status"
        : event.target.id === "admin-user-role" ? "role" : "order";
      adminDirectory[key] = event.target.value;
      adminDirectory.page = 1;
      clearTimeout(adminDirectory.searchTimer);
      void loadAdminUsers(generation);
      return;
    }
    if (event.target.dataset.mapFilter) {
      mapFilters[event.target.dataset.mapFilter] = event.target.checked;
      if (mapController) { mapController.setPoints(mapPoints, mapFilters, { fit: false }); updateMapLists(); }
      return;
    }
    if (event.target.id === "real-status") {
      filters.status = event.target.value;
      homeFocusTarget = "#real-status";
      void render();
    }
    if (event.target.id === "pet-photo-input") {
      const preview = document.querySelector("#pet-photo-preview");
      if (!preview) return;
      preview.innerHTML = "";
      const selected = [...event.target.files];
      if (selected.length > 5) { message("Escolha no máximo cinco fotos."); event.target.value = ""; return; }
      for (const file of selected) {
        if (!["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size > 5 * 1024 * 1024) { message("Use JPEG, PNG ou WebP com até 5 MiB por foto."); event.target.value = ""; preview.innerHTML = ""; return; }
        const source = URL.createObjectURL(file);
        photos.push(source);
        preview.insertAdjacentHTML("beforeend", `<figure><img src="${source}" alt="Prévia de ${esc(file.name)}"><figcaption>${esc(file.name)}</figcaption></figure>`);
      }
    }
    if (event.target.id === "occurrence-pet") {
      const hint = document.querySelector("#occurrence-pet-hint");
      const form = event.target.closest("form");
      const description = form?.elements.description;
      if (!event.target.value) { if (hint) hint.textContent = "O animal precisa pertencer à sua conta."; return; }
      D.getPet(event.target.value).then((pet) => {
        if (!pet || event.target.value !== pet.id) return;
        if (description && !description.value.trim()) description.value = [pet.name, pet.breed, pet.coat_description, ...(localPreview ? [pet.distinctive_features] : [])].filter(Boolean).join(" · ");
        if (hint) hint.textContent = `Dados de ${pet.name} carregados. Marque a opção abaixo para reutilizar as fotos.`;
      }).catch((error) => { if (hint) hint.textContent = fail(error); });
    }
  }
  function onKeydown(event) {
    if (event.key !== "Escape") return;
    if (document.querySelector(".app-header [data-nav-toggle][aria-expanded='true']")) {
      event.preventDefault();
      closeDesktopMenus(true);
    } else if (!document.querySelector("#real-mobile-nav")?.hidden) {
      closeMobileMenu(true);
    }
  }
  window.BPRealApp = Object.freeze({ mount, render, onClick, onSubmit, onInput, onChange, onKeydown, onSessionRestored });
})();
