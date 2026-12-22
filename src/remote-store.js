const BUCKET = "pet-media";
const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
const MAX_PHOTOS = 5;
const MIME_EXTENSIONS = Object.freeze({
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
});
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PHOTO_PATH = /^[0-9a-f-]{36}\/[0-9a-f-]{36}\.(?:jpg|png|webp)$/i;
const PUBLIC_OCCURRENCE_COLUMNS = "id,type,status,visibility,city,region,public_reference,last_seen_at,description,reward_cents,created_at";

export class RemoteStoreError extends Error {
  constructor(code, message, details = {}) {
    super(message);
    this.name = "RemoteStoreError";
    this.code = code;
    Object.assign(this, details);
  }
}

function problem(code, message) {
  throw new RemoteStoreError(code, message);
}

function requiredUuid(value, label = "Registro") {
  if (typeof value !== "string" || !UUID.test(value))
    problem("VALIDATION", `${label} inválido.`);
  return value.toLowerCase();
}

function requiredText(value, label, min, max) {
  const text = typeof value === "string" ? value.trim() : "";
  if (text.length < min || text.length > max)
    problem("VALIDATION", `${label} deve ter entre ${min} e ${max} caracteres.`);
  return text;
}

function optionalText(value, label, max) {
  if (value == null || value === "") return null;
  return requiredText(value, label, 1, max);
}

function choice(value, values, label) {
  if (!values.includes(value)) problem("VALIDATION", `${label} inválido.`);
  return value;
}

function boundedInteger(value, label, min, max) {
  const number = Number(value);
  if (!Number.isInteger(number) || number < min || number > max)
    problem("VALIDATION", `${label} inválido.`);
  return number;
}

function adminDirectoryFilter(value, values, label) {
  if (value == null || value === "" || value === "all") return null;
  return choice(value, values, label);
}

function dateTime(value, label) {
  const timestamp = Date.parse(value);
  if (!Number.isFinite(timestamp)) problem("VALIDATION", `${label} inválida.`);
  return new Date(timestamp).toISOString();
}

function dateOnly(value, label) {
  if (value == null || value === "") return null;
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value))
    problem("VALIDATION", `${label} inválida.`);
  const parsed = new Date(`${value}T00:00:00Z`);
  if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value)
    problem("VALIDATION", `${label} inválida.`);
  return value;
}

function pastDateTime(value, label) {
  const normalized = dateTime(value, label);
  if (Date.parse(normalized) > Date.now() + 60_000)
    problem("VALIDATION", `${label} não pode estar no futuro.`);
  return normalized;
}

// Recusas do banco que compartilham o mesmo código, mas pedem orientações diferentes.
const KNOWN_REFUSALS = Object.freeze({
  "occurrence rate limit exceeded": ["RATE_LIMIT", "Você atingiu o limite temporário de alertas publicados. Tente novamente mais tarde."],
  "sighting rate limit exceeded": ["RATE_LIMIT", "Você atingiu o limite temporário de avistamentos enviados. Tente novamente mais tarde."],
  "active found occurrence requires contact": ["VALIDATION", "Um animal encontrado precisa de um WhatsApp para contato. Edite o alerta e informe o número antes de continuar."],
  "invalid occurrence transition": ["CONFLICT", "A situação deste alerta não pode ser alterada agora. Atualize a página e tente novamente."],
});

function safeError(error) {
  if (error instanceof RemoteStoreError) return error;
  const code = String(error?.code || "");
  const details = {
    status: error?.status ?? error?.statusCode ?? null,
    source: error?.name || "supabase",
    remoteCode: code || null,
  };
  if (code === "PT503")
    return new RemoteStoreError("MAINTENANCE", "O BuscaPet está em manutenção. Aguarde a liberação para salvar alterações.", details);
  if (code === "42501" || code === "PGRST301" || code === "403")
    return new RemoteStoreError("DENIED", "Você não tem permissão para esta operação.", details);
  if (code === "23503")
    return new RemoteStoreError("DEPENDENCY", "Este registro possui vínculos que impedem a operação.", details);
  if (code === "23505")
    return new RemoteStoreError("CONFLICT", "Este registro já existe.", details);
  if (code === "40001")
    return new RemoteStoreError("CONFLICT", "Esta denúncia mudou durante a análise. Atualize a página e tente novamente.", details);
  if (code === "PT409")
    return new RemoteStoreError("CONFLICT", "Esta denúncia mudou durante a análise. Atualize a página e tente novamente.", details);
  const known = KNOWN_REFUSALS[error?.message];
  if (known) return new RemoteStoreError(known[0], known[1], details);
  if (code === "P0001")
    return new RemoteStoreError("RATE_LIMIT", "Você atingiu o limite temporário de denúncias. Tente novamente mais tarde.", details);
  if (code === "23514" || code === "22023" || code === "22P02" || code === "PGRST204")
    return new RemoteStoreError("VALIDATION", "Revise os dados informados.", details);
  if (code === "P0002")
    return new RemoteStoreError("NOT_FOUND", "O registro solicitado não foi encontrado.", details);
  // A schema-cache miss can affect public, personal, or administrative APIs.
  // Keep the normalized error neutral; each screen supplies its own context.
  if (code === "PGRST202" || code === "PGRST205")
    return new RemoteStoreError("NOT_PUBLISHED", "O contrato de dados necessário ainda não foi publicado neste ambiente.", details);
  return new RemoteStoreError("UNAVAILABLE", "Não foi possível concluir a operação. Tente novamente.", details);
}

async function checked(request) {
  try {
    const { data, error } = await request;
    if (error) throw error;
    return data;
  } catch (error) {
    throw safeError(error);
  }
}

function cleanPet(input, partial = false) {
  if (!input || typeof input !== "object") problem("VALIDATION", "Dados do animal inválidos.");
  const result = {};
  const add = (key, parse) => {
    if (!partial || Object.hasOwn(input, key)) result[key] = parse(input[key]);
  };
  add("name", (value) => requiredText(value, "Nome", 1, 80));
  add("species", (value) => choice(value, ["dog", "cat", "other"], "Espécie"));
  for (const [key, label, max] of [
    ["breed", "Raça", 120],
    ["coat_description", "Pelagem", 500],
    ["distinctive_features", "Características", 500],
  ]) add(key, (value) => optionalText(value, label, max));
  if (!partial || Object.hasOwn(input, "sex"))
    result.sex = input.sex == null || input.sex === ""
      ? null : choice(input.sex, ["female", "male", "unknown"], "Sexo");
  if (!partial || Object.hasOwn(input, "size"))
    result.size = input.size == null || input.size === ""
      ? null : choice(input.size, ["small", "medium", "large", "unknown"], "Porte");
  if (partial && !Object.keys(result).length) problem("VALIDATION", "Nenhuma alteração informada.");
  return result;
}

function cleanOccurrence(input, partial = false) {
  if (!input || typeof input !== "object") problem("VALIDATION", "Dados da ocorrência inválidos.");
  const result = {};
  const add = (key, parse) => {
    if (!partial || Object.hasOwn(input, key)) result[key] = parse(input[key]);
  };
  if (!partial) add("pet_id", (value) => value ? requiredUuid(value, "Animal") : null);
  if (!partial) {
    result.type = choice(input.type, ["lost", "found"], "Tipo");
    result.visibility = choice(input.visibility || "public", ["public"], "Visibilidade");
  }
  add("city", (value) => requiredText(value, "Cidade", 2, 80));
  add("region", (value) => requiredText(value, "Região", 2, 100));
  add("public_reference", (value) => optionalText(value, "Referência pública", 200));
  add("last_seen_at", (value) => pastDateTime(value, "Data"));
  add("description", (value) => requiredText(value, "Descrição", 10, 2000));
  add("reward_cents", (value) => {
    const amount = value == null || value === "" ? 0 : Number(value);
    if (!Number.isSafeInteger(amount) || amount < 0 || amount > 100000000)
      problem("VALIDATION", "Recompensa inválida.");
    return amount;
  });
  if (partial && !Object.keys(result).length) problem("VALIDATION", "Nenhuma alteração informada.");
  return result;
}

function cleanSighting(input) {
  if (!input || typeof input !== "object") problem("VALIDATION", "Dados do avistamento inválidos.");
  return {
    occurrence_id: requiredUuid(input.occurrence_id, "Ocorrência"),
    observed_at: pastDateTime(input.observed_at, "Data e hora do avistamento"),
    area_description: requiredText(input.area_description, "Área", 2, 200),
    direction: optionalText(input.direction, "Direção", 200),
    behavior: optionalText(input.behavior, "Comportamento", 300),
    description: requiredText(input.description, "Descrição", 5, 2000),
  };
}

function validPhoto(file) {
  if (!file || !Number.isSafeInteger(file.size) || file.size < 1 || file.size > MAX_PHOTO_BYTES)
    problem("VALIDATION", "Escolha uma imagem de até 5 MiB.");
  const extension = MIME_EXTENSIONS[file.type];
  if (!extension) problem("VALIDATION", "Use uma imagem JPEG, PNG ou WebP.");
  return extension;
}

function approximatePoint(input) {
  if (input?.latitude == null || input?.longitude == null
    || input.latitude === "" || input.longitude === "")
    problem("VALIDATION", "Escolha uma região aproximada válida no mapa.");
  const latitude = Number(input?.latitude);
  const longitude = Number(input?.longitude);
  const radius = Number(input?.radius_m ?? 900);
  if (!Number.isFinite(latitude) || latitude < -90 || latitude > 90
    || !Number.isFinite(longitude) || longitude < -180 || longitude > 180
    || !Number.isInteger(radius) || radius < 800 || radius > 10000)
    problem("VALIDATION", "Escolha uma região aproximada válida no mapa.");
  if (input?.consent !== true)
    problem("VALIDATION", "Confirme que deseja divulgar esta região aproximada.");
  return { latitude: Math.round(latitude * 200) / 200, longitude: Math.round(longitude * 200) / 200 };
}

/** Browser-side operations use the publishable key and the current Auth session.
 * Authorization remains in database RLS and the narrow public RPC wrappers.
 */
export function createRemoteStore(client) {
  function configured() {
    if (!client) problem("CONFIGURATION", "Configure a conexão com o Supabase.");
    return client;
  }

  async function currentUser() {
    let result;
    try { result = await configured().auth.getUser(); }
    catch (error) { throw safeError(error); }
    const missing = result.error?.name === "AuthSessionMissingError";
    if (result.error && !missing) throw safeError(result.error);
    if (missing || !result.data?.user) problem("AUTH_REQUIRED", "Entre na sua conta para continuar.");
    return result.data.user;
  }

  async function one(request, label = "Registro") {
    const row = await checked(request.maybeSingle());
    if (!row) problem("NOT_FOUND", `${label} não encontrado ou sem permissão.`);
    return row;
  }

  async function getOwnedOccurrence(id) {
    const rows = await checked(configured().rpc("my_occurrence", { p_occurrence: requiredUuid(id, "Ocorrência") }));
    const row = Array.isArray(rows) ? rows[0] : rows;
    if (!row) problem("NOT_FOUND", "Ocorrência não encontrada ou sem permissão.");
    return { ...row, is_owner: true };
  }

  // O objeto fica privado e sem vínculo se a gravação seguinte falhar; o
  // navegador nunca o exclui. Por isso toda regra é conferida antes do envio.
  async function uploadObject(ownerId, file) {
    const path = `${ownerId}/${crypto.randomUUID()}.${validPhoto(file)}`;
    await checked(configured().storage.from(BUCKET).upload(path, file, { contentType: file.type, upsert: false }));
    return { storage_path: path, mime_type: file.type, byte_size: file.size };
  }

  function requireVacancy(rows) {
    if (rows.length >= MAX_PHOTOS) problem("VALIDATION", "Cada registro pode ter até cinco fotografias.");
  }

  const api = {
    async getProfile() {
      const { id } = await currentUser();
      return one(configured().from("profiles").select("id,full_name,active_role,status,accepted_terms_at,accepted_privacy_at,created_at,updated_at").eq("id", id), "Perfil");
    },
    async updateProfile(patch) {
      const { id } = await currentUser();
      const changes = {};
      if (Object.hasOwn(patch || {}, "full_name")) changes.full_name = requiredText(patch.full_name, "Nome", 2, 80);
      for (const key of ["accepted_terms_at", "accepted_privacy_at"])
        if (Object.hasOwn(patch || {}, key)) changes[key] = patch[key] == null ? null : dateTime(patch[key], "Aceitação");
      if (!Object.keys(changes).length) problem("VALIDATION", "Nenhuma alteração informada.");
      return one(configured().from("profiles").update(changes).eq("id", id).select(), "Perfil");
    },
    async getOwnPersonalProfile() {
      const { id } = await currentUser();
      const [profile, personal, roles] = await Promise.all([
        api.getProfile(),
        checked(configured().from("personal_profiles").select("phone,contact_preference,avatar").eq("owner_id", id).maybeSingle()),
        api.listMyRoles(),
      ]);
      return {
        name: profile.full_name, phone: personal?.phone || "",
        contactPreference: personal?.contact_preference || "none", avatar: personal?.avatar || "",
        canDelete: !roles.some(({ role }) => ["moderador", "administrador"].includes(role)),
      };
    },
    async saveOwnPersonalProfile(input) {
      const { id } = await currentUser();
      const previous = await api.getOwnPersonalProfile();
      let patch;
      try { patch = window.BPAccountDomain.normalizeProfile(input, previous); }
      catch (error) { problem("VALIDATION", error.message); }
      await one(configured().from("personal_profiles").upsert({
        phone: patch.phone || null, contact_preference: patch.contactPreference, avatar: patch.avatar || null,
      }, { onConflict: "owner_id" }).select("owner_id"), "Perfil");
      if (patch.name !== previous.name) await api.updateProfile({ full_name: patch.name });
      return patch;
    },
    async listMyRoles() {
      const { id } = await currentUser();
      return checked(configured().from("user_roles").select("role,granted_at").eq("user_id", id));
    },
    async getAdminDashboardMetrics() {
      await currentUser();
      const rows = await checked(configured().rpc("admin_dashboard_metrics"));
      const metrics = Array.isArray(rows) ? rows[0] : rows;
      if (!metrics) problem("NOT_FOUND", "Indicadores administrativos indisponíveis.");
      return metrics;
    },
    async listAdminUsers(options = {}) {
      await currentUser();
      const query = optionalText(options.query, "Busca", 120) || "";
      const rows = await checked(configured().rpc("admin_list_users", {
        p_query: query || null,
        p_status: adminDirectoryFilter(options.status, ["active", "suspended"], "Situação"),
        p_role: adminDirectoryFilter(options.role, ["tutor", "colaborador", "parceiro", "moderador", "administrador"], "Papel"),
        p_order: choice(options.order || "newest", ["newest", "oldest", "name"], "Ordenação"),
        p_page: boundedInteger(options.page ?? 1, "Página", 1, 100000),
        p_page_size: boundedInteger(options.pageSize ?? 20, "Tamanho da página", 1, 50),
      }));
      const users = Array.isArray(rows) ? rows : [];
      return { users, total: Number(users[0]?.total_count || 0) };
    },
    async getAdminUser(id) {
      await currentUser();
      const rows = await checked(configured().rpc("admin_get_user", {
        p_user: requiredUuid(id, "Conta"),
      }));
      const account = Array.isArray(rows) ? rows[0] : rows;
      if (!account) problem("NOT_FOUND", "Conta não encontrada ou sem permissão.");
      return account;
    },
    async changeAdminUserStatus(id, status, reason = null) {
      await currentUser();
      const nextStatus = choice(status, ["active", "suspended"], "Situação");
      const nextReason = nextStatus === "suspended"
        ? requiredText(reason, "Motivo da suspensão", 10, 500)
        : optionalText(reason, "Motivo", 500);
      const rows = await checked(configured().rpc("admin_change_account_status", {
        p_user: requiredUuid(id, "Conta"),
        p_status: nextStatus,
        p_reason: nextReason,
      }));
      const result = Array.isArray(rows) ? rows[0] : rows;
      if (!result) problem("NOT_FOUND", "A conta não foi atualizada.");
      return result;
    },
    async listAdminAccountStatusAudit(id, options = {}) {
      await currentUser();
      const rows = await checked(configured().rpc("admin_list_account_status_audit", {
        p_user: requiredUuid(id, "Conta"),
        p_page: boundedInteger(options.page ?? 1, "Página", 1, 100000),
        p_page_size: boundedInteger(options.pageSize ?? 20, "Tamanho da página", 1, 50),
      }));
      const entries = Array.isArray(rows) ? rows : [];
      return { entries, total: Number(entries[0]?.total_count || 0) };
    },
    async listAdminOccurrences(options = {}) {
      await currentUser();
      const query = optionalText(options.query, "Busca", 120) || null;
      const rows = await checked(configured().rpc("admin_list_occurrences", {
        p_query: query,
        p_type: adminDirectoryFilter(options.type, ["lost", "found"], "Tipo"),
        p_status: adminDirectoryFilter(options.status, ["active", "located", "reunited", "closed"], "Situação"),
        p_visibility: adminDirectoryFilter(options.visibility, ["public", "under_review"], "Visibilidade"),
        p_created_from: dateOnly(options.createdFrom, "Data inicial"),
        p_created_to: dateOnly(options.createdTo, "Data final"),
        p_page: boundedInteger(options.page ?? 1, "Página", 1, 100000),
        p_page_size: boundedInteger(options.pageSize ?? 20, "Tamanho da página", 1, 50),
      }));
      const occurrences = Array.isArray(rows) ? rows : [];
      return { occurrences, total: Number(occurrences[0]?.total_count || 0) };
    },
    async getAdminOccurrence(id) {
      await currentUser();
      const rows = await checked(configured().rpc("admin_get_occurrence", {
        p_occurrence: requiredUuid(id, "Ocorrência"),
      }));
      const occurrence = Array.isArray(rows) ? rows[0] : rows;
      if (!occurrence) problem("NOT_FOUND", "Ocorrência não encontrada ou sem permissão.");
      return occurrence;
    },
    async moderateAdminOccurrence(id, action, reason) {
      await currentUser();
      const rows = await checked(configured().rpc("admin_moderate_occurrence", {
        p_occurrence: requiredUuid(id, "Ocorrência"),
        p_action: choice(action, ["hide", "restore"], "Ação de moderação"),
        p_reason: requiredText(reason, "Justificativa", 10, 500),
      }));
      const result = Array.isArray(rows) ? rows[0] : rows;
      if (!result) problem("NOT_FOUND", "A ocorrência não foi atualizada.");
      return result;
    },
    async listAdminOccurrenceAudit(id, options = {}) {
      await currentUser();
      const rows = await checked(configured().rpc("admin_list_occurrence_audit", {
        p_occurrence: requiredUuid(id, "Ocorrência"),
        p_page: boundedInteger(options.page ?? 1, "Página", 1, 100000),
        p_page_size: boundedInteger(options.pageSize ?? 20, "Tamanho da página", 1, 50),
      }));
      const entries = Array.isArray(rows) ? rows : [];
      return { entries, total: Number(entries[0]?.total_count || 0) };
    },
    async reportOccurrence(occurrenceId, category, description) {
      await currentUser();
      const rows = await checked(configured().rpc("report_occurrence", {
        p_occurrence: requiredUuid(occurrenceId, "Ocorrência"),
        p_category: choice(category, [
          "false_misleading", "suspected_fraud", "inappropriate_content",
          "duplicate_occurrence", "misuse_of_information", "other",
        ], "Motivo da denúncia"),
        p_description: requiredText(description, "Descrição", 10, 1000),
      }));
      const result = Array.isArray(rows) ? rows[0] : rows;
      if (!result) problem("UNAVAILABLE", "Não foi possível registrar a denúncia.");
      return result;
    },
    async getMyActiveOccurrenceReport(occurrenceId) {
      await currentUser();
      const rows = await checked(configured().rpc("get_my_active_occurrence_report", {
        p_occurrence: requiredUuid(occurrenceId, "Ocorrência"),
      }));
      return Array.isArray(rows) ? rows[0] || null : rows || null;
    },
    async getAdminOccurrenceReportCounts() {
      await currentUser();
      const rows = await checked(configured().rpc("admin_occurrence_report_counts"));
      const result = Array.isArray(rows) ? rows[0] : rows;
      if (!result) problem("UNAVAILABLE", "Não foi possível consultar os indicadores de denúncias.");
      return result;
    },
    async listAdminOccurrenceReports(options = {}) {
      await currentUser();
      const query = optionalText(options.query, "Busca", 120) || null;
      const rows = await checked(configured().rpc("admin_list_occurrence_reports", {
        p_query: query,
        p_status: adminDirectoryFilter(options.status, ["open", "in_review", "resolved", "dismissed"], "Situação"),
        p_category: adminDirectoryFilter(options.category, [
          "false_misleading", "suspected_fraud", "inappropriate_content",
          "duplicate_occurrence", "misuse_of_information", "other",
        ], "Motivo"),
        p_created_from: dateOnly(options.createdFrom, "Data inicial"),
        p_created_to: dateOnly(options.createdTo, "Data final"),
        p_order: choice(options.order ?? "newest", ["newest", "oldest"], "Ordenação"),
        p_page: boundedInteger(options.page ?? 1, "Página", 1, 100000),
        p_page_size: boundedInteger(options.pageSize ?? 20, "Tamanho da página", 1, 50),
      }));
      const reports = Array.isArray(rows) ? rows : [];
      return { reports, total: Number(reports[0]?.total_count || 0) };
    },
    async getAdminOccurrenceReport(id) {
      await currentUser();
      const rows = await checked(configured().rpc("admin_get_occurrence_report", {
        p_report: requiredUuid(id, "Denúncia"),
      }));
      const report = Array.isArray(rows) ? rows[0] : rows;
      if (!report) problem("NOT_FOUND", "Denúncia não encontrada ou sem permissão.");
      return report;
    },
    async transitionAdminOccurrenceReport(id, status, reason = null) {
      await currentUser();
      const nextStatus = choice(status, ["in_review", "resolved", "dismissed"], "Situação");
      const trimmedReason = typeof reason === "string" ? reason.trim() : "";
      const nextReason = nextStatus === "in_review" && !trimmedReason
        ? null : requiredText(trimmedReason, "Justificativa", 10, 500);
      const rows = await checked(configured().rpc("admin_transition_occurrence_report", {
        p_report: requiredUuid(id, "Denúncia"), p_status: nextStatus, p_reason: nextReason,
      }));
      const result = Array.isArray(rows) ? rows[0] : rows;
      if (!result) problem("NOT_FOUND", "Denúncia não encontrada ou sem permissão.");
      return result;
    },
    async listAdminOccurrenceReportHistory(id, options = {}) {
      await currentUser();
      const rows = await checked(configured().rpc("admin_list_occurrence_report_history", {
        p_report: requiredUuid(id, "Denúncia"),
        p_page: boundedInteger(options.page ?? 1, "Página", 1, 100000),
        p_page_size: boundedInteger(options.pageSize ?? 20, "Tamanho da página", 1, 50),
      }));
      const entries = Array.isArray(rows) ? rows : [];
      return { entries, total: Number(entries[0]?.total_count || 0) };
    },
    async getAdminModerationMetrics() {
      await currentUser();
      const rows = await checked(configured().rpc("admin_moderation_metrics"));
      const result = Array.isArray(rows) ? rows[0] : rows;
      if (!result) problem("UNAVAILABLE", "Não foi possível consultar os indicadores de moderação.");
      return result;
    },
    async listAdminModerationQueue(options = {}) {
      const filters = {
        p_kind: choice(options.kind ?? "all", ["all", "report", "occurrence"], "Tipo"),
        p_status: choice(options.status ?? "pending", ["pending", "all", "open", "in_review", "under_review", "resolved", "dismissed"], "Situação"),
        p_query: optionalText(options.query, "Busca", 120) || null,
        p_order: choice(options.order ?? "priority", ["priority", "newest", "oldest"], "Ordenação"),
        p_created_from: dateOnly(options.createdFrom, "Data inicial"),
        p_created_to: dateOnly(options.createdTo, "Data final"),
        p_page_size: boundedInteger(options.pageSize ?? 20, "Tamanho da página", 1, 50),
      };
      const requestedPage = boundedInteger(options.page ?? 1, "Página", 1, 100000);
      await currentUser();
      const readPage = async (page) => {
        const rows = await checked(configured().rpc("admin_moderation_queue", {
          ...filters, p_page: page,
        }));
        const items = Array.isArray(rows) ? rows : [];
        return { items, total: Number(items[0]?.total_count || 0), page };
      };

      const current = await readPage(requestedPage);
      if (current.items.length || requestedPage === 1) return current;

      // count(*) over() has no row to carry the count when OFFSET is beyond
      // the last row. Re-read page 1 with the same immutable filters, then
      // clamp once to the latest last page. This recovery is bounded to two
      // extra RPC calls; a concurrently emptied target falls back to the
      // already-confirmed first page rather than reporting a false empty queue.
      const first = await readPage(1);
      if (!first.items.length) return first;
      const lastPage = Math.max(1, Math.ceil(first.total / filters.p_page_size));
      const recoveredPage = Math.min(requestedPage, lastPage);
      if (recoveredPage === 1) return first;

      const recovered = await readPage(recoveredPage);
      return recovered.items.length ? recovered : first;
    },
    async requestCollaboratorRole() {
      const { id } = await currentUser();
      await checked(configured().from("user_roles").insert({ user_id: id, role: "colaborador" }));
      return true;
    },
    async listOwnPets() {
      const { id } = await currentUser();
      return checked(configured().from("pets").select().eq("owner_id", id).order("created_at", { ascending: false }));
    },
    async getPet(id) {
      await currentUser();
      return checked(configured().from("pets").select().eq("id", requiredUuid(id, "Animal")).maybeSingle());
    },
    async createPet(input) {
      const { id } = await currentUser();
      return one(configured().from("pets").insert({ ...cleanPet(input), owner_id: id }).select(), "Animal");
    },
    async updatePet(id, patch) {
      await currentUser();
      return one(configured().from("pets").update(cleanPet(patch, true)).eq("id", requiredUuid(id, "Animal")).select(), "Animal");
    },
    async deletePet(id) {
      await currentUser();
      const rows = await checked(configured().from("pets").delete().eq("id", requiredUuid(id, "Animal")).select("id"));
      if (!rows?.length) problem("NOT_FOUND", "Animal não encontrado ou sem permissão.");
      return true;
    },
    // Tutor V2: only the existing RLS-protected tables; no privileged client.
    async getPetCard(petId) {
      await currentUser();
      return checked(configured().from("pet_cards").select().eq("pet_id", requiredUuid(petId, "Animal")).maybeSingle());
    },
    async savePetCard(petId, fields = {}) {
      await currentUser();
      const id = requiredUuid(petId, "Animal");
      const rawWeight = String(fields.weight_kg ?? "").trim();
      if (rawWeight && (!/^\d{1,3}(?:[.,]\d{1,2})?$/.test(rawWeight) || Number(rawWeight.replace(",", ".")) <= 0))
        problem("VALIDATION", "Informe um peso válido em kg.");
      const patch = {
        birth_date: dateOnly(fields.birth_date, "Data de nascimento"),
        weight_kg: rawWeight ? Number(rawWeight.replace(",", ".")) : null,
      };
      for (const [key, label, max] of [
        ["microchip", "Microchip", 40], ["vaccines", "Vacinas", 500],
        ["allergies", "Alergias", 500], ["medications", "Medicamentos", 500],
        ["notes", "Observações", 600],
      ]) patch[key] = optionalText(String(fields[key] ?? "").trim(), label, max) || "";
      // Avoid upsert: the conflict key pet_id intentionally has no UPDATE grant.
      const update = () => one(configured().from("pet_cards").update(patch).eq("pet_id", id).select(), "Carteirinha");
      if (await api.getPetCard(id)) return update();
      try {
        return await one(configured().from("pet_cards").insert({pet_id:id,...patch}).select(), "Carteirinha");
      } catch (error) {
        if (error.code !== "CONFLICT") throw error;
        return update(); // Concurrent initial insert; RLS still applies.
      }
    },
    async listCareEvents(petId = null) {
      await currentUser();
      let query = configured().from("care_events").select();
      if (petId) query = query.eq("pet_id", requiredUuid(petId, "Animal"));
      return checked(query.order("date", {ascending:true}).order("title", {ascending:true}));
    },
    async createCareEvent(fields = {}) {
      await currentUser();
      const date = dateOnly(fields.date, "Data");
      if (!date) problem("VALIDATION", "Informe uma data válida.");
      return one(configured().from("care_events").insert({
        pet_id: requiredUuid(fields.pet_id, "Animal"),
        title: requiredText(fields.title, "Título", 3, 100),
        category: choice(fields.category, ["vaccination","vet","grooming","medication","other"], "Tipo"),
        date,
        notes: optionalText(String(fields.notes ?? "").trim(), "Observações", 300) || "",
      }).select(), "Compromisso");
    },
    async setCareEventComplete(id, completed) {
      await currentUser();
      if (typeof completed !== "boolean") problem("VALIDATION", "Situação inválida.");
      return one(configured().from("care_events").update({completed_at: completed ? new Date().toISOString() : null})
        .eq("id", requiredUuid(id, "Compromisso")).select(), "Compromisso");
    },
    async deleteCareEvent(id) {
      await currentUser();
      const rows = await checked(configured().from("care_events").delete().eq("id", requiredUuid(id, "Compromisso")).select("id"));
      if (!rows?.length) problem("NOT_FOUND", "Compromisso não encontrado ou sem permissão.");
      return true;
    },
    async listFavoriteIds() {
      const {id} = await currentUser();
      const ids = [];
      const pageSize = 100;
      for (let offset = 0; ; offset += pageSize) {
        const rows = await checked(configured().from("favorites").select("occurrence_id")
          .eq("owner_id", id).order("occurrence_id", {ascending:true}).range(offset, offset + pageSize - 1));
        ids.push(...rows.map(row => row.occurrence_id));
        if (rows.length < pageSize) break;
      }
      return [...new Set(ids)];
    },
    async listFavorites() {
      const ids = await api.listFavoriteIds();
      const rows = [];
      for (let offset = 0; offset < ids.length; offset += 100) {
        rows.push(...await checked(configured().from("public_occurrences")
          .select(PUBLIC_OCCURRENCE_COLUMNS).in("id", ids.slice(offset, offset + 100))));
      }
      return rows.sort((a,b) => b.created_at.localeCompare(a.created_at) || a.id.localeCompare(b.id));
    },
    async setFavorite(occurrenceId, saved) {
      const {id} = await currentUser();
      const occurrence = requiredUuid(occurrenceId, "Ocorrência");
      if (typeof saved !== "boolean") problem("VALIDATION", "Situação inválida.");
      if (!saved) {
        await checked(configured().from("favorites").delete().eq("owner_id", id).eq("occurrence_id", occurrence));
        return false;
      }
      // No UPDATE grant: repeat inserts are safe only on the unique-key conflict.
      try {
        await checked(configured().from("favorites").insert({occurrence_id: occurrence}));
      } catch (error) {
        if (error.code !== "CONFLICT") throw error;
      }
      return true;
    },
    async listPublicOccurrences(filters = {}) {
      let query = configured().from("public_occurrences").select(PUBLIC_OCCURRENCE_COLUMNS);
      if (filters.type) query = query.eq("type", choice(filters.type, ["lost", "found"], "Tipo"));
      if (filters.status) query = query.eq("status", choice(filters.status, ["active", "located", "reunited", "closed"], "Situação"));
      if (filters.city) query = query.eq("city", requiredText(filters.city, "Cidade", 2, 80));
      const limit = Math.min(200, Math.max(1, Number.parseInt(filters.limit, 10) || 100));
      const page = Math.max(0, Number.parseInt(filters.page, 10) || 0);
      return checked(query.order("created_at", { ascending: false }).range(page * limit, page * limit + limit - 1));
    },
    async listOwnOccurrences() {
      await currentUser();
      return checked(configured().rpc("my_occurrences"));
    },
    async getOccurrence(id) {
      const occurrenceId = requiredUuid(id, "Ocorrência");
      const publicRead = checked(configured().from("public_occurrences")
        .select(PUBLIC_OCCURRENCE_COLUMNS).eq("id", occurrenceId).maybeSingle());
      const ownerRead = checked(configured().rpc("occurrence_is_owner", {
        p_occurrence: occurrenceId,
      })).then((isOwner) => ({ isOwner: isOwner === true }), (error) => ({ error }));
      const [publicRow, ownership] = await Promise.all([publicRead, ownerRead]);

      // Public details stay available if the optional ownership check is down;
      // private occurrences still fail closed.
      if (ownership.error) {
        if (publicRow) return { ...publicRow, is_owner: false };
        throw ownership.error;
      }
      if (ownership.isOwner) {
        try {
          return await getOwnedOccurrence(occurrenceId);
        } catch (error) {
          if (!publicRow) throw error;
        }
      }
      return publicRow ? { ...publicRow, is_owner: false } : null;
    },
    async getOccurrencePublicLocation(id) {
      const rows = await checked(configured().rpc("get_occurrence_public_location", {
        p_occurrence: requiredUuid(id, "Ocorrência"),
      }));
      return rows?.[0] || null;
    },
    async saveOccurrencePublicLocation(id, input) {
      await currentUser();
      const point = approximatePoint(input);
      await checked(configured().rpc("save_occurrence_region_v2", {
        p_occurrence: requiredUuid(id, "Ocorrência"),
        p_lat: point.latitude, p_lon: point.longitude,
        p_description: optionalText(input.description, "Referência da região", 200), p_consent: true,
      }));
      return true;
    },
    async deleteOccurrencePublicLocation(id) {
      await currentUser();
      await checked(configured().from("occurrence_public_locations").delete()
        .eq("occurrence_id", requiredUuid(id, "Ocorrência")));
      return true;
    },
    async listPublicMapPoints(filters = {}) {
      const occurrence = filters.occurrenceId
        ? requiredUuid(filters.occurrenceId, "Ocorrência") : null;
      const center = filters.center || null;
      if (center && (!Number.isFinite(center.latitude) || !Number.isFinite(center.longitude)
        || !Number.isInteger(center.radius_m)))
        problem("VALIDATION", "Área de busca inválida.");
      const since = filters.since ? dateTime(filters.since, "Período") : null;
      return checked(configured().rpc("search_public_map_points", {
        p_occurrence: occurrence,
        p_center_lat: center?.latitude ?? null,
        p_center_lon: center?.longitude ?? null,
        p_radius_m: center?.radius_m ?? null,
        p_city: filters.city?.trim() || null,
        p_region: filters.region?.trim() || null,
        p_status: filters.status || null,
        p_since: since,
        p_limit: Math.min(200, Math.max(1, Number(filters.limit) || 100)),
      }));
    },
    async createOccurrence(input) {
      await currentUser();
      const data = cleanOccurrence(input);
      const consent = input.contact_enabled ?? false;
      const phone = input.contact_whatsapp || null;
      if (typeof consent !== "boolean" || (consent ? !/^55\d{10,11}$/.test(phone || "") : phone !== null))
        problem("VALIDATION", "Informe um WhatsApp válido e autorize o contato.");
      if (data.type === "lost" && !data.pet_id)
        problem("VALIDATION", "Escolha um animal da sua conta.");
      if (data.type === "found" && (data.pet_id || data.reward_cents !== 0 || !consent))
        problem("VALIDATION", "Animal encontrado exige contato autorizado, sem vínculo ou recompensa.");
      const traits = input.found_traits || {};
      const publicTraits = data.type === "found" ? {
        species: choice(traits.species || "unknown", ["dog","cat","other","unknown"], "Espécie"),
        size: choice(traits.size || "unknown", ["small","medium","large","unknown"], "Porte"),
        sex: choice(traits.sex || "unknown", ["female","male","unknown"], "Sexo"),
        breed: optionalText(traits.breed, "Raça", 120) || "",
        coat_description: optionalText(traits.coat_description, "Pelagem", 500) || "",
      } : {};
      const id = await checked(configured().rpc("create_occurrence_v2", {
        p_type: data.type, p_pet_id: data.pet_id, p_city: data.city, p_region: data.region,
        p_public_reference: data.public_reference, p_last_seen_at: data.last_seen_at,
        p_description: data.description, p_reward_cents: data.reward_cents,
        p_traits: publicTraits, p_whatsapp: phone, p_consent: consent,
      }));
      return getOwnedOccurrence(requiredUuid(id, "Ocorrência"));
    },
    async getOccurrenceAnimalDetails(id) {
      return checked(configured().from("occurrence_animal_details")
        .select("pet_name,species,size,sex,breed,coat_description")
        .eq("occurrence_id", requiredUuid(id, "Ocorrência")).maybeSingle());
    },
    async getOccurrenceContact(id) {
      await currentUser();
      return checked(configured().rpc("get_occurrence_contact_v2", {
        p_occurrence: requiredUuid(id, "Ocorrência"),
      }));
    },
    async hasOccurrenceContact(id) {
      await currentUser();
      return await checked(configured().rpc("occurrence_has_contact_v2", {
        p_occurrence: requiredUuid(id, "Ocorrência"),
      })) === true;
    },
    async setOccurrenceContact(id, whatsapp, consent) {
      await currentUser();
      if (typeof consent !== "boolean" || (consent ? !/^55\d{10,11}$/.test(whatsapp || "") : Boolean(whatsapp)))
        problem("VALIDATION", "Informe um WhatsApp válido e autorize o contato.");
      await checked(configured().rpc("set_occurrence_contact_v2", {
        p_occurrence: requiredUuid(id, "Ocorrência"), p_whatsapp: consent ? whatsapp : null, p_consent: consent,
      }));
      return consent;
    },
    async updateOccurrence(id, patch) {
      await currentUser();
      const occurrenceId = requiredUuid(id, "Ocorrência");
      if (["pet_id", "type", "visibility", "found_traits", "contact_enabled", "contact_whatsapp"].some(key => Object.hasOwn(patch || {}, key)))
        problem("VALIDATION", "Vínculo, características e contato não podem ser alterados neste formulário.");
      await one(configured().from("occurrences").update(cleanOccurrence(patch, true))
        .eq("id", occurrenceId).select("id"), "Ocorrência");
      return getOwnedOccurrence(occurrenceId);
    },
    async setOccurrenceStatus(id, status) {
      await currentUser();
      await checked(configured().rpc("set_occurrence_status", {
        p_occurrence: requiredUuid(id, "Ocorrência"),
        p_status: choice(status, ["active", "located", "reunited", "closed"], "Situação"),
      }));
      return true;
    },
    async listSightings(occurrenceId) {
      await currentUser();
      return checked(configured().from("sightings").select().eq("occurrence_id", requiredUuid(occurrenceId, "Ocorrência")).order("observed_at", { ascending: false }));
    },
    async createSighting(input, region = null) {
      await currentUser();
      const data = cleanSighting(input);
      if (input.latitude != null || input.longitude != null || input.behavior)
        problem("VALIDATION", "Informe somente a região aproximada e a descrição.");
      const point = region ? approximatePoint(region) : null;
      const id = await checked(configured().rpc("create_sighting_v2", {
        p_occurrence: data.occurrence_id, p_observed_at: data.observed_at,
        p_area: data.area_description, p_description: data.description, p_direction: data.direction,
        p_lat: point?.latitude ?? null, p_lon: point?.longitude ?? null,
        p_region_description: region ? requiredText(region.description, "Descrição pública da área", 2, 200) : null,
        p_consent: Boolean(region),
      }));
      return { id: requiredUuid(id, "Avistamento") };
    },
    async listSightingPublicLocations(sightingIds) {
      await currentUser();
      if (!Array.isArray(sightingIds)) problem("VALIDATION", "Lista de avistamentos inválida.");
      const ids = [...new Set(sightingIds.map((id) => requiredUuid(id, "Avistamento")))];
      if (!ids.length) return [];
      return checked(configured().from("sighting_public_locations")
        .select("sighting_id,public_description,approved_by_tutor,consented_at")
        .in("sighting_id", ids));
    },
    async setSightingPublication(id, approved) {
      return api.reviewSighting(id, "reviewed", approved);
    },
    async approveSightingRegion(id) {
      return api.reviewSighting(id, "reviewed", true);
    },
    async reviewSighting(id, status, publish = false) {
      await currentUser();
      if (typeof publish !== "boolean" || (publish && status !== "reviewed"))
        problem("VALIDATION", "Decisão inválida.");
      await checked(configured().rpc("review_sighting_v2", {
        p_sighting: requiredUuid(id, "Avistamento"),
        p_decision: choice(status, ["reviewed", "rejected"], "Revisão"), p_publish: publish,
      }));
      return true;
    },
    async listPhotos(occurrenceId) {
      return checked(configured().from("occurrence_photos").select().eq("occurrence_id", requiredUuid(occurrenceId, "Ocorrência"))
        .order("is_cover", { ascending: false }).order("created_at", { ascending: true }).order("id", { ascending: true }));
    },
    async listPublicCoverPhotos(occurrenceIds) {
      if (!Array.isArray(occurrenceIds)) problem("VALIDATION", "Lista de ocorrências inválida.");
      const ids = [...new Set(occurrenceIds.map((id) => requiredUuid(id, "Ocorrência")))];
      if (!ids.length) return [];
      return checked(configured().from("occurrence_photos")
        .select("id,occurrence_id,storage_path,mime_type,byte_size,created_at,is_cover")
        .in("occurrence_id", ids).order("is_cover", { ascending: false }).order("created_at", { ascending: true }));
    },
    async listPetPhotos(petId) {
      await currentUser();
      return checked(configured().from("pet_photos").select().eq("pet_id", requiredUuid(petId, "Animal")).order("is_cover", { ascending: false }).order("created_at", { ascending: true }));
    },
    async uploadPetPhoto(petId, file) {
      const { id } = await currentUser();
      const pet = requiredUuid(petId, "Animal");
      validPhoto(file);
      requireVacancy(await api.listPetPhotos(pet));
      const metadata = await uploadObject(id, file);
      return one(configured().from("pet_photos").insert({ pet_id: pet, uploaded_by: id, ...metadata }).select(), "Fotografia");
    },
    async setPetCover(photoId) {
      const { id } = await currentUser();
      const photo = await one(configured().from("pet_photos").select("id,pet_id,uploaded_by").eq("id", requiredUuid(photoId, "Fotografia")), "Fotografia");
      if (photo.uploaded_by !== id) problem("DENIED", "Somente o tutor pode alterar a foto de capa.");
      await checked(configured().from("pet_photos").update({ is_cover: false }).eq("pet_id", photo.pet_id).eq("uploaded_by", id));
      return one(configured().from("pet_photos").update({ is_cover: true }).eq("id", photo.id).select(), "Fotografia");
    },
    async deletePetPhoto(photoId) {
      const { id } = await currentUser();
      const photo = await one(configured().from("pet_photos").select("id,uploaded_by,storage_path").eq("id", requiredUuid(photoId, "Fotografia")), "Fotografia");
      if (photo.uploaded_by !== id) problem("DENIED", "Somente quem enviou a foto pode excluí-la.");
      const removed = await checked(configured().from("pet_photos").delete().eq("id", photo.id).select("id"));
      if (!removed?.length) problem("NOT_FOUND", "Fotografia não encontrada ou sem permissão.");
      // Detach metadata only: other records may reference the same object.
      return true;
    },
    async uploadOccurrencePhoto(occurrenceId, file) {
      return api.uploadPhoto({ occurrenceId, file });
    },
    async reusePetPhotosForOccurrence(petId, occurrenceId) {
      const { id } = await currentUser();
      const normalizedPetId = requiredUuid(petId, "Animal");
      const normalizedOccurrenceId = requiredUuid(occurrenceId, "Ocorrência");
      const [photos, existing] = await Promise.all([
        api.listPetPhotos(normalizedPetId),
        api.listPhotos(normalizedOccurrenceId),
      ]);
      if (!photos.length) return [];
      const usedPaths = new Set(existing.map((photo) => photo.storage_path));
      const rows = photos.filter((photo) => !usedPaths.has(photo.storage_path)).slice(0, Math.max(0, MAX_PHOTOS - existing.length)).map((photo) => ({
        occurrence_id: normalizedOccurrenceId,
        sighting_id: null,
        uploaded_by: id,
        storage_path: photo.storage_path,
        mime_type: photo.mime_type,
        byte_size: photo.byte_size,
      }));
      return rows.length ? checked(configured().from("occurrence_photos").insert(rows).select()) : [];
    },
    async uploadPhoto({ occurrenceId = null, sightingId = null, file } = {}) {
      const { id } = await currentUser();
      if (Boolean(occurrenceId) === Boolean(sightingId)) problem("VALIDATION", "Associe a foto a uma ocorrência ou avistamento.");
      const target = {
        occurrence_id: occurrenceId ? requiredUuid(occurrenceId, "Ocorrência") : null,
        sighting_id: sightingId ? requiredUuid(sightingId, "Avistamento") : null,
      };
      validPhoto(file);
      if (target.occurrence_id) requireVacancy(await api.listPhotos(target.occurrence_id));
      const metadata = await uploadObject(id, file);
      return one(configured().from("occurrence_photos").insert({ uploaded_by: id, ...target, ...metadata }).select(), "Fotografia");
    },
    // Troca atômica da capa no banco; as demais fotos e o arquivo anterior permanecem.
    async replaceOccurrencePhoto(occurrenceId, file) {
      const { id } = await currentUser();
      const occurrence = requiredUuid(occurrenceId, "Ocorrência");
      validPhoto(file);
      if (await checked(configured().rpc("occurrence_is_owner", { p_occurrence: occurrence })) !== true)
        problem("DENIED", "Somente o responsável pode trocar a foto principal.");
      const metadata = await uploadObject(id, file);
      return checked(configured().rpc("replace_occurrence_cover_v2", {
        p_occurrence: occurrence, p_path: metadata.storage_path,
        p_mime: metadata.mime_type, p_bytes: metadata.byte_size,
      }));
    },
    async downloadPhoto(path) {
      if (typeof path !== "string" || !PHOTO_PATH.test(path)) problem("VALIDATION", "Caminho da fotografia inválido.");
      const blob = await checked(configured().storage.from(BUCKET).download(path));
      if (!(blob instanceof Blob) || !blob.size || !/^image\/(jpeg|png|webp)$/i.test(blob.type))
        throw new RemoteStoreError("INVALID_MEDIA", "O arquivo recebido não é uma imagem válida.", {
          source: "storage.download", status: null, blobType: blob?.type || null, blobSize: blob?.size || 0,
        });
      return blob;
    },
    async deletePhoto(photoId) {
      const { id } = await currentUser();
      const photo = await one(configured().from("occurrence_photos").select("id,uploaded_by,storage_path").eq("id", requiredUuid(photoId, "Fotografia")), "Fotografia");
      if (photo.uploaded_by !== id) problem("DENIED", "Somente quem enviou a foto pode excluí-la.");
      const removed = await checked(configured().from("occurrence_photos").delete().eq("id", photo.id).select("id"));
      if (!removed?.length) problem("NOT_FOUND", "Fotografia não encontrada ou sem permissão.");
      // Detach metadata only: other records may reference the same object.
      return true;
    },
  };

  return Object.freeze(api);
}

// main.js imports supabase-client.js first; tests can inject a client directly.
export const remoteStore = createRemoteStore(
  typeof window !== "undefined" ? window.BPSupabase?.client : null,
);
if (typeof window !== "undefined") window.BPRemoteStore = remoteStore;
