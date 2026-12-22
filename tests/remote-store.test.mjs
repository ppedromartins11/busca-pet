import test from "node:test";
import assert from "node:assert/strict";
import { createRemoteStore } from "../src/remote-store.js";

const USER_ID = "11111111-1111-4111-8111-111111111111";
const PET_ID = "22222222-2222-4222-8222-222222222222";
const OCCURRENCE_ID = "33333333-3333-4333-8333-333333333333";

function clientMock(reply = () => ({ data: { id: PET_ID }, error: null })) {
  const calls = [];
  const storage = {
    upload: async (path, file, options) => { calls.push({ kind: "upload", path, file, options }); return { data: { path }, error: null }; },
    remove: async (paths) => { calls.push({ kind: "remove", paths }); return { data: paths, error: null }; },
    download: async (path) => { calls.push({ kind: "download", path }); return { data: new Blob(["image"]), error: null }; },
  };
  const client = {
    auth: { getUser: async () => ({ data: { user: { id: USER_ID } }, error: null }) },
    storage: { from(bucket) { assert.equal(bucket, "pet-media"); return storage; } },
    from(table) {
      const call = { kind: "query", table, action: "select", filters: [] };
      calls.push(call);
      const q = {
        insert(payload) { call.action = "insert"; call.payload = payload; return q; },
        update(payload) { call.action = "update"; call.payload = payload; return q; },
        delete() { call.action = "delete"; return q; },
        select(columns) { call.columns = columns ?? "*"; return q; },
        eq(key, value) { call.filters.push([key, value]); return q; },
        in(key, values) { call.filters.push([key, values]); return q; },
        order() { return q; },
        range() { return q; },
        maybeSingle() { return Promise.resolve(reply(call)); },
        then(resolve, reject) { return Promise.resolve(reply(call)).then(resolve, reject); },
      };
      return q;
    },
    rpc(name, params) {
      const call = { kind: "rpc", name, params };
      calls.push(call);
      return Promise.resolve(reply(call));
    },
  };
  return { client, calls };
}

test("animal and occurrence derive owner identity from Auth, ignoring forged fields", async () => {
  const { client, calls } = clientMock(call => ({ data: call.name === "create_occurrence_v2" ? OCCURRENCE_ID : { id: PET_ID }, error: null }));
  const store = createRemoteStore(client);
  await store.createPet({ name: "Lua", species: "cat", owner_id: PET_ID, status: "admin" });
  const pet = calls.find((call) => call.table === "pets");
  assert.equal(pet.payload.owner_id, USER_ID);
  assert.deepEqual(Object.keys(pet.payload).sort(), ["breed", "coat_description", "distinctive_features", "name", "owner_id", "sex", "size", "species"]);

  await store.createOccurrence({
    pet_id: PET_ID, type: "lost", city: "Cuiabá", region: "Centro",
    last_seen_at: "2026-10-20T20:00:00.000Z", description: "Animal visto na região central.",
    reporter_id: PET_ID, status: "closed", active_role: "administrador",
  });
  const occurrence = calls.find((call) => call.name === "create_occurrence_v2");
  assert.equal(occurrence.params.p_pet_id, PET_ID);
  assert.deepEqual(Object.keys(occurrence.params).sort(), ["p_city","p_consent","p_description","p_last_seen_at","p_pet_id","p_public_reference","p_region","p_reward_cents","p_traits","p_type","p_whatsapp"]);
  assert.equal(calls.some(call => call.table === "occurrences"), false);
});

test("public occurrence reads use the explicit safe view projection", async () => {
  const { client, calls } = clientMock((call) => call.kind === "query"
    ? { data: [], error: null } : { data: false, error: null });
  const store = createRemoteStore(client);
  await store.listPublicOccurrences({ type: "lost", status: "active", city: "Cuiabá", limit: 12, page: 1 });
  const query = calls.find((call) => call.kind === "query");
  assert.equal(query.table, "public_occurrences");
  assert.equal(query.columns,
    "id,type,status,visibility,city,region,public_reference,last_seen_at,description,reward_cents,created_at");
  assert.deepEqual(query.filters, [["type", "lost"], ["status", "active"], ["city", "Cuiabá"]]);
  assert.deepEqual(calls.filter((call) => call.kind === "query" && call.table === "occurrences"), []);
});

test("owner occurrence list uses the authenticated owner RPC", async () => {
  const ownRow = { id: OCCURRENCE_ID, pet_id: PET_ID, type: "lost", status: "active" };
  const { client, calls } = clientMock((call) => call.name === "my_occurrences"
    ? { data: [ownRow], error: null } : { data: null, error: null });
  const rows = await createRemoteStore(client).listOwnOccurrences();
  assert.deepEqual(rows, [ownRow]);
  assert.deepEqual(calls.filter((call) => call.kind === "rpc").map((call) => call.name), ["my_occurrences"]);
  assert.deepEqual(calls.filter((call) => call.kind === "query" && call.table === "occurrences"), []);
});

test("contratos públicos ou pessoais ausentes não são apresentados como administração", async () => {
  const missingView = clientMock((call) => call.table === "public_occurrences"
    ? { data: null, error: { code: "PGRST205", status: 404 } }
    : { data: null, error: null });
  await assert.rejects(
    createRemoteStore(missingView.client).listPublicOccurrences(),
    (error) => error.code === "NOT_PUBLISHED"
      && error.remoteCode === "PGRST205"
      && error.status === 404
      && !/administrativa/i.test(error.message),
  );

  const missingOwnerRpc = clientMock((call) => call.name === "my_occurrences"
    ? { data: null, error: { code: "PGRST202", status: 404 } }
    : { data: null, error: null });
  await assert.rejects(
    createRemoteStore(missingOwnerRpc.client).listOwnOccurrences(),
    (error) => error.code === "NOT_PUBLISHED"
      && error.remoteCode === "PGRST202"
      && error.status === 404
      && !/administrativa/i.test(error.message),
  );
});

test("bloqueio R4.4 apresenta manutenção sem expor detalhes do banco", async () => {
  const blocked = clientMock((call) => call.table === "pets"
    ? { data: null, error: { code: "PT503", status: 503,
      message: "BUSCAPET_MAINTENANCE_ACTIVE", details: "private gate" } }
    : { data: null, error: null });
  await assert.rejects(
    createRemoteStore(blocked.client).createPet({ name: "Lua", species: "cat" }),
    (error) => error.code === "MAINTENANCE"
      && error.remoteCode === "PT503"
      && error.status === 503
      && /manutenção/i.test(error.message)
      && !/private gate|BUSCAPET_MAINTENANCE_ACTIVE/i.test(error.message),
  );
});

test("occurrence details return public fields for others and owner fields only after server ownership", async () => {
  const publicRow = { id: OCCURRENCE_ID, type: "lost", status: "active", visibility: "public", city: "Cuiabá" };
  const ownerRow = { ...publicRow, pet_id: PET_ID, updated_at: "2026-10-23T12:00:00.000Z" };
  const thirdParty = clientMock((call) => {
    if (call.kind === "query") return { data: publicRow, error: null };
    if (call.name === "occurrence_is_owner") return { data: false, error: null };
    return { data: [], error: null };
  });
  const thirdPartyResult = await createRemoteStore(thirdParty.client).getOccurrence(OCCURRENCE_ID);
  assert.deepEqual(thirdPartyResult, { ...publicRow, is_owner: false });
  assert.equal("reporter_id" in thirdPartyResult, false);
  assert.equal("pet_id" in thirdPartyResult, false);
  assert.deepEqual(thirdParty.calls.filter((call) => call.kind === "rpc").map((call) => call.name), ["occurrence_is_owner"]);

  const owner = clientMock((call) => {
    if (call.kind === "query") return { data: publicRow, error: null };
    if (call.name === "occurrence_is_owner") return { data: true, error: null };
    if (call.name === "my_occurrence") return { data: [ownerRow], error: null };
    return { data: null, error: null };
  });
  const ownerResult = await createRemoteStore(owner.client).getOccurrence(OCCURRENCE_ID);
  assert.deepEqual(ownerResult, { ...ownerRow, is_owner: true });
  assert.equal("reporter_id" in ownerResult, false);
  assert.deepEqual(owner.calls.filter((call) => call.kind === "rpc").map((call) => call.name), [
    "occurrence_is_owner", "my_occurrence",
  ]);

  const privateOwner = clientMock((call) => {
    if (call.kind === "query") return { data: null, error: null };
    if (call.name === "occurrence_is_owner") return { data: true, error: null };
    if (call.name === "my_occurrence") return { data: [ownerRow], error: null };
    return { data: null, error: null };
  });
  assert.deepEqual(await createRemoteStore(privateOwner.client).getOccurrence(OCCURRENCE_ID), {
    ...ownerRow, is_owner: true,
  });

  const nonOwnerPrivate = clientMock((call) => call.kind === "query"
    ? { data: null, error: null }
    : call.name === "occurrence_is_owner" ? { data: false, error: null } : { data: [], error: null });
  assert.equal(await createRemoteStore(nonOwnerPrivate.client).getOccurrence(OCCURRENCE_ID), null);
  assert.equal(nonOwnerPrivate.calls.some((call) => call.name === "my_occurrence"), false);
});

test("occurrence creation uses V2 RPC and UPDATE requests only id, then owner RPC", async () => {
  const ownerRow = {
    id: OCCURRENCE_ID, pet_id: PET_ID, type: "lost", status: "active", visibility: "public",
    city: "Cuiabá", region: "Centro", description: "Descrição pública do alerta.",
  };
  const { client, calls } = clientMock((call) => call.kind === "query"
    ? { data: { id: OCCURRENCE_ID }, error: null }
    : call.name === "create_occurrence_v2" ? { data: OCCURRENCE_ID, error: null }
    : call.name === "my_occurrence" ? { data: [ownerRow], error: null } : { data: null, error: null });
  const store = createRemoteStore(client);
  const created = await store.createOccurrence({
    pet_id: PET_ID, type: "lost", city: "Cuiabá", region: "Centro",
    last_seen_at: "2026-10-23T12:00:00.000Z", description: "Descrição pública do alerta.",
  });
  assert.equal(created.is_owner, true);
  assert.equal(calls.some(call => call.table === "occurrences" && call.action === "insert"), false);
  assert.equal(calls.find(call => call.name === "create_occurrence_v2").params.p_consent, false);
  await assert.rejects(store.updateOccurrence(OCCURRENCE_ID, {pet_id: PET_ID}), {code:"VALIDATION"});
  assert.deepEqual(calls.find((call) => call.name === "my_occurrence")?.params, { p_occurrence: OCCURRENCE_ID });

  calls.length = 0;
  const updated = await store.updateOccurrence(OCCURRENCE_ID, { description: "Descrição atualizada." });
  assert.equal(updated.is_owner, true);
  const update = calls.find((call) => call.kind === "query" && call.table === "occurrences" && call.action === "update");
  assert.equal(update.columns, "id");
  assert.deepEqual(update.filters, [["id", OCCURRENCE_ID]]);
  assert.equal(calls.some((call) => call.kind === "query" && call.table === "occurrences" && call.columns === "*"), false);
});

test("sighting uses atomic RPC and transmits approximate region", async () => {
  const { client, calls } = clientMock(call => ({data:call.name === "create_sighting_v2" ? PET_ID : null,error:null}));
  const store = createRemoteStore(client);
  await store.setOccurrenceStatus(OCCURRENCE_ID, "reunited");
  const row = await store.createSighting({
    occurrence_id: OCCURRENCE_ID, observed_at: "2026-10-20T20:00:00.000Z",
    area_description: "Centro", description: "Vi um animal parecido.",
  }, {latitude:-15.6032,longitude:-56.1017,description:"Centro",consent:true});
  assert.equal(row.id,PET_ID);
  const rpc = calls.find(call=>call.name==="create_sighting_v2");
  assert.equal(rpc.params.p_lat,-15.605);
  assert.equal(rpc.params.p_lon,-56.1);
  assert.equal(rpc.params.p_consent,true);
  await store.approveSightingRegion(PET_ID);
  assert.deepEqual(calls.find(call=>call.name==="review_sighting_v2").params,
    {p_sighting:PET_ID,p_decision:"reviewed",p_publish:true});
  assert.equal(calls.some(call=>call.table==="sightings" || call.name==="add_sighting_coordinates"),false);
});

test("dashboard administrativo usa somente o RPC agregado protegido", async () => {
  const { client, calls } = clientMock((call) => call.name === "admin_dashboard_metrics"
    ? { data: [{ total_accounts: 3, total_pets: 2 }], error: null }
    : { data: null, error: null });
  const metrics = await createRemoteStore(client).getAdminDashboardMetrics();
  assert.deepEqual(metrics, { total_accounts: 3, total_pets: 2 });
  assert.deepEqual(calls.filter((call) => call.kind === "query"), []);
  assert.equal(calls.find((call) => call.kind === "rpc")?.name, "admin_dashboard_metrics");
});

test("diretório administrativo usa RPCs restritos, com filtros e detalhes validados", async () => {
  const { client, calls } = clientMock((call) => call.name === "admin_list_users"
    ? { data: [{ account_id: USER_ID, display_name: "Ana", total_count: 2 }], error: null }
    : { data: [{ account_id: USER_ID, display_name: "Ana", roles: ["tutor"] }], error: null });
  const store = createRemoteStore(client);
  const page = await store.listAdminUsers({
    query: "Ana", status: "active", role: "tutor", order: "name", page: 2, pageSize: 20,
  });
  const account = await store.getAdminUser(USER_ID);
  assert.equal(page.total, 2);
  assert.equal(account.account_id, USER_ID);
  assert.deepEqual(calls.find((call) => call.name === "admin_list_users")?.params, {
    p_query: "Ana", p_status: "active", p_role: "tutor", p_order: "name", p_page: 2, p_page_size: 20,
  });
  assert.deepEqual(calls.find((call) => call.name === "admin_get_user")?.params, { p_user: USER_ID });
  assert.deepEqual(calls.filter((call) => call.kind === "query"), []);
});

test("suspensão administrativa usa RPCs protegidos, valida o motivo e lê histórico limitado", async () => {
  const { client, calls } = clientMock((call) => {
    if (call.name === "admin_change_account_status") return {
      data: [{ target_id: USER_ID, account_status: "suspended", action: "account_suspended" }], error: null,
    };
    if (call.name === "admin_list_account_status_audit") return {
      data: [{ actor_name: "Ana", action: "account_suspended", reason: "Uso indevido confirmado.", total_count: 1 }], error: null,
    };
    return { data: null, error: null };
  });
  const store = createRemoteStore(client);
  const changed = await store.changeAdminUserStatus(USER_ID, "suspended", "Uso indevido confirmado.");
  const history = await store.listAdminAccountStatusAudit(USER_ID, { page: 2, pageSize: 20 });
  assert.equal(changed.action, "account_suspended");
  assert.equal(history.total, 1);
  assert.deepEqual(calls.find((call) => call.name === "admin_change_account_status")?.params, {
    p_user: USER_ID, p_status: "suspended", p_reason: "Uso indevido confirmado.",
  });
  assert.deepEqual(calls.find((call) => call.name === "admin_list_account_status_audit")?.params, {
    p_user: USER_ID, p_page: 2, p_page_size: 20,
  });
  assert.deepEqual(calls.filter((call) => call.kind === "query"), []);
  await assert.rejects(store.changeAdminUserStatus(USER_ID, "suspended", "curto"), { code: "VALIDATION" });
});

test("moderação administrativa usa RPCs dedicados, valida filtros e exige justificativa", async () => {
  const { client, calls } = clientMock((call) => {
    if (call.name === "admin_list_occurrences") return {
      data: [{ occurrence_id: OCCURRENCE_ID, total_count: 25 }], error: null,
    };
    if (call.name === "admin_get_occurrence") return {
      data: [{ occurrence_id: OCCURRENCE_ID, photos: [] }], error: null,
    };
    if (call.name === "admin_moderate_occurrence") return {
      data: [{ occurrence_id: OCCURRENCE_ID, visibility: "under_review", action: "occurrence_hidden" }], error: null,
    };
    if (call.name === "admin_list_occurrence_audit") return {
      data: [{ actor_name: "Moderadora", action: "occurrence_hidden", reason: "Duplicidade confirmada no relato.", total_count: 1 }], error: null,
    };
    return { data: null, error: null };
  });
  const store = createRemoteStore(client);
  const page = await store.listAdminOccurrences({
    query: OCCURRENCE_ID, type: "lost", status: "active", visibility: "public",
    createdFrom: "2026-10-01", createdTo: "2026-10-23", page: 2, pageSize: 20,
  });
  const detail = await store.getAdminOccurrence(OCCURRENCE_ID);
  const changed = await store.moderateAdminOccurrence(OCCURRENCE_ID, "hide", "Duplicidade confirmada no relato.");
  const audit = await store.listAdminOccurrenceAudit(OCCURRENCE_ID, { page: 1, pageSize: 20 });
  assert.equal(page.total, 25);
  assert.equal(detail.occurrence_id, OCCURRENCE_ID);
  assert.equal(changed.action, "occurrence_hidden");
  assert.equal(audit.entries[0].actor_name, "Moderadora");
  assert.deepEqual(calls.find((call) => call.name === "admin_list_occurrences")?.params, {
    p_query: OCCURRENCE_ID, p_type: "lost", p_status: "active", p_visibility: "public",
    p_created_from: "2026-10-01", p_created_to: "2026-10-23", p_page: 2, p_page_size: 20,
  });
  assert.deepEqual(calls.filter((call) => call.kind === "query"), []);
  await assert.rejects(store.listAdminOccurrences({ createdFrom: "2026-02-31" }), { code: "VALIDATION" });
  await assert.rejects(store.moderateAdminOccurrence(OCCURRENCE_ID, "hide", "curta"), { code: "VALIDATION" });
});

test("denúncias conectadas usam somente RPCs e validam os campos antes do envio", async () => {
  const reportId = "88888888-8888-4888-8888-888888888888";
  const { client, calls } = clientMock((call) => {
    const data = {
      report_occurrence: [{ report_id: reportId, report_status: "open", already_active: false }],
      get_my_active_occurrence_report: [{ report_id: reportId, report_status: "open" }],
      admin_occurrence_report_counts: [{ open_count: 2, in_review_count: 1, resolved_count: 3, dismissed_count: 1 }],
      admin_list_occurrence_reports: [{ report_id: reportId, occurrence_id: OCCURRENCE_ID, total_count: 9 }],
      admin_get_occurrence_report: [{ report_id: reportId, occurrence_id: OCCURRENCE_ID }],
      admin_transition_occurrence_report: [{ report_id: reportId, report_status: "resolved", action: "resolved" }],
      admin_list_occurrence_report_history: [{ action: "resolved", reason: "Análise concluída com evidências.", total_count: 2 }],
    };
    return { data: data[call.name] ?? null, error: null };
  });
  const store = createRemoteStore(client);
  const submitted = await store.reportOccurrence(OCCURRENCE_ID, "other", "Descrição complementar suficientemente clara.");
  const mine = await store.getMyActiveOccurrenceReport(OCCURRENCE_ID);
  const counts = await store.getAdminOccurrenceReportCounts();
  const page = await store.listAdminOccurrenceReports({
    query: reportId, status: "open", category: "other", createdFrom: "2026-10-01",
    createdTo: "2026-10-23", order: "oldest", page: 2, pageSize: 10,
  });
  const detail = await store.getAdminOccurrenceReport(reportId);
  const transition = await store.transitionAdminOccurrenceReport(reportId, "resolved", "Análise concluída com evidências.");
  const history = await store.listAdminOccurrenceReportHistory(reportId, { page: 1, pageSize: 10 });
  assert.equal(submitted.report_id, reportId);
  assert.equal(mine.report_status, "open");
  assert.equal(counts.open_count, 2);
  assert.equal(page.total, 9);
  assert.equal(detail.occurrence_id, OCCURRENCE_ID);
  assert.equal(transition.action, "resolved");
  assert.equal(history.entries[0].action, "resolved");
  assert.deepEqual(calls.find((call) => call.name === "report_occurrence")?.params, {
    p_occurrence: OCCURRENCE_ID, p_category: "other",
    p_description: "Descrição complementar suficientemente clara.",
  });
  assert.deepEqual(calls.find((call) => call.name === "admin_list_occurrence_reports")?.params, {
    p_query: reportId, p_status: "open", p_category: "other",
    p_created_from: "2026-10-01", p_created_to: "2026-10-23",
    p_order: "oldest", p_page: 2, p_page_size: 10,
  });
  assert.deepEqual(calls.filter((call) => call.kind === "query"), []);
  await assert.rejects(store.reportOccurrence(OCCURRENCE_ID, "invented", "Descrição complementar suficientemente clara."), { code: "VALIDATION" });
  await assert.rejects(store.reportOccurrence(OCCURRENCE_ID, "other", "curto"), { code: "VALIDATION" });
  await assert.rejects(store.transitionAdminOccurrenceReport(reportId, "dismissed", "curto"), { code: "VALIDATION" });
  await assert.rejects(store.listAdminOccurrenceReports({ order: "random" }), { code: "VALIDATION" });
});

test("central de moderação consulta RPCs agregadas sem acesso direto às tabelas", async () => {
  const { client, calls } = clientMock((call) => {
    if (call.name === "admin_moderation_metrics") return { data: [{
      open_reports: 4, in_review_reports: 2, hidden_occurrences: 1,
      resolved_reports: 5, dismissed_reports: 3, decisions_last_30_days: 6,
    }], error: null };
    if (call.name === "admin_moderation_queue") return { data: [{
      item_type: "report", item_id: OCCURRENCE_ID, occurrence_id: OCCURRENCE_ID,
      item_status: "open", total_count: 7,
    }], error: null };
    return { data: null, error: null };
  });
  const store = createRemoteStore(client);
  const metrics = await store.getAdminModerationMetrics();
  const queue = await store.listAdminModerationQueue({
    kind: "report", status: "open", query: "Luna", order: "oldest",
    createdFrom: "2026-10-01", createdTo: "2026-10-23", page: 2, pageSize: 10,
  });
  assert.equal(metrics.hidden_occurrences, 1);
  assert.equal(queue.total, 7);
  assert.equal(queue.items[0].item_type, "report");
  assert.deepEqual(calls.map((call) => call.name), ["admin_moderation_metrics", "admin_moderation_queue"]);
  assert.deepEqual(calls[1].params, {
    p_kind: "report", p_status: "open", p_query: "Luna", p_order: "oldest",
    p_created_from: "2026-10-01", p_created_to: "2026-10-23", p_page: 2, p_page_size: 10,
  });
  assert.deepEqual(calls.filter((call) => call.kind === "query"), []);
  await assert.rejects(store.listAdminModerationQueue({ kind: "private" }), { code: "VALIDATION" });
  await assert.rejects(store.listAdminModerationQueue({ status: "invented" }), { code: "VALIDATION" });
  await assert.rejects(store.listAdminModerationQueue({ pageSize: 100 }), { code: "VALIDATION" });
});

test("limite temporário e conflito concorrente de denúncia têm mensagens seguras", async () => {
  for (const [code, expected] of [["P0001", "RATE_LIMIT"], ["PT409", "CONFLICT"]]) {
    const { client } = clientMock(() => ({ data: null, error: { code } }));
    await assert.rejects(createRemoteStore(client).reportOccurrence(
      OCCURRENCE_ID, "other", "Descrição complementar suficientemente clara.",
    ), { code: expected });
  }
});

test("recusas do banco com o mesmo código têm orientações próprias", async () => {
  for (const [remoteCode, text, code, expected] of [
    ["P0001", "occurrence rate limit exceeded", "RATE_LIMIT", /limite temporário de alertas/],
    ["P0001", "sighting rate limit exceeded", "RATE_LIMIT", /limite temporário de avistamentos/],
    ["P0001", "report rate limit exceeded", "RATE_LIMIT", /limite temporário de denúncias/],
    ["P0001", "invalid occurrence transition", "CONFLICT", /situação deste alerta/],
    ["23514", "active found occurrence requires contact", "VALIDATION", /precisa de um WhatsApp/],
  ]) {
    const { client } = clientMock(() => ({ data: null, error: { code: remoteCode, message: text } }));
    await assert.rejects(createRemoteStore(client).setOccurrenceStatus(OCCURRENCE_ID, "active"), { code, message: expected });
  }
});

test("central recovers when the last page item is removed concurrently", async () => {
  const responses = [[], Array.from({ length: 20 }, (_, index) => ({ item_id: `first-${index}`, total_count: 20 }))];
  const { client, calls } = clientMock((call) => call.name === "admin_moderation_queue"
    ? { data: responses.shift(), error: null } : { data: null, error: null });
  const result = await createRemoteStore(client).listAdminModerationQueue({ page: 2, pageSize: 20, query: "same-filter" });
  assert.equal(result.total, 20);
  assert.equal(result.page, 1);
  assert.equal(result.items.length, 20);
  assert.deepEqual(calls.filter((call) => call.kind === "rpc").map((call) => call.params.p_page), [2, 1]);
});

test("central clamps removed pages to the last currently valid page", async () => {
  const responses = [[], Array.from({ length: 20 }, (_, index) => ({ item_id: `first-${index}`, total_count: 45 })),
    Array.from({ length: 5 }, (_, index) => ({ item_id: `last-${index}`, total_count: 45 }))];
  const { client, calls } = clientMock((call) => call.name === "admin_moderation_queue"
    ? { data: responses.shift(), error: null } : { data: null, error: null });
  const result = await createRemoteStore(client).listAdminModerationQueue({ kind: "report", status: "all", order: "oldest", page: 8, pageSize: 20 });
  assert.equal(result.total, 45);
  assert.equal(result.page, 3);
  assert.equal(result.items.length, 5);
  assert.deepEqual(calls.filter((call) => call.kind === "rpc").map((call) => call.params.p_page), [8, 1, 3]);
});

test("central distinguishes a genuinely empty queue and surfaces recovery network failures", async () => {
  let emptyCalls = 0;
  const empty = clientMock((call) => call.name === "admin_moderation_queue"
    ? (emptyCalls++, { data: [], error: null }) : { data: null, error: null });
  const emptyResult = await createRemoteStore(empty.client).listAdminModerationQueue({ page: 4, pageSize: 20 });
  assert.deepEqual(emptyResult, { items: [], total: 0, page: 1 });
  assert.equal(emptyCalls, 2);

  let failedRecoveryCalls = 0;
  const failed = clientMock((call) => call.name === "admin_moderation_queue"
    ? (++failedRecoveryCalls === 1 ? { data: [], error: null }
      : { data: null, error: { name: "FetchError", message: "network unavailable" } })
    : { data: null, error: null });
  await assert.rejects(createRemoteStore(failed.client).listAdminModerationQueue({ page: 4, pageSize: 20 }), { code: "UNAVAILABLE" });
  assert.equal(failedRecoveryCalls, 2);
});

test("RPC administrativa ausente informa que a funcionalidade ainda não foi publicada", async () => {
  const { client } = clientMock((call) => call.name === "admin_list_users"
    ? { data: null, error: { code: "PGRST202" } }
    : { data: null, error: null });
  await assert.rejects(createRemoteStore(client).listAdminUsers(), { code: "NOT_PUBLISHED" });
});

test("private Storage upload never deletes objects when photo metadata is rejected", async () => {
  const { client, calls } = clientMock((call) => call.table === "occurrence_photos"
    ? call.action === "insert" ? { data: null, error: { code: "42501" } } : { data: [], error: null }
    : { data: null, error: null });
  const store = createRemoteStore(client);
  const file = new Blob(["image"]);
  Object.defineProperty(file, "type", { value: "image/png" });
  await assert.rejects(store.uploadOccurrencePhoto(OCCURRENCE_ID, file), { code: "DENIED" });
  const upload = calls.find((call) => call.kind === "upload");
  const metadata = calls.find((call) => call.table === "occurrence_photos" && call.action === "insert");
  const cleanup = calls.find((call) => call.kind === "remove");
  assert.match(upload.path, new RegExp(`^${USER_ID}/[0-9a-f-]{36}\\.png$`));
  assert.equal(upload.options.upsert, false);
  assert.equal(metadata.payload.storage_path, upload.path);
  assert.equal(metadata.payload.uploaded_by, USER_ID);
  assert.equal(cleanup, undefined);
});

test("invalid photos fail before any remote upload", async () => {
  const { client, calls } = clientMock();
  await assert.rejects(createRemoteStore(client).uploadOccurrencePhoto(
    OCCURRENCE_ID, { size: 5 * 1024 * 1024 + 1, type: "image/png" },
  ), { code: "VALIDATION" });
  assert.equal(calls.some((call) => call.kind === "upload"), false);
});

test("private operations require an Auth user", async () => {
  const { client, calls } = clientMock();
  client.auth.getUser = async () => ({ data: { user: null }, error: null });
  await assert.rejects(createRemoteStore(client).listOwnPets(), { code: "AUTH_REQUIRED" });
  client.auth.getUser = async () => ({ data: { user: null }, error: Object.assign(new Error("Auth session missing!"), { name: "AuthSessionMissingError" }) });
  await assert.rejects(createRemoteStore(client).listOwnPets(), { code: "AUTH_REQUIRED" });
  assert.equal(calls.length, 0);
});

test("invalid coordinate and absent consent are rejected before RPC", async () => {
  const { client, calls } = clientMock();
  const store = createRemoteStore(client);
  const input = {occurrence_id:OCCURRENCE_ID,observed_at:"2026-10-20T20:00:00.000Z",area_description:"Centro",description:"Vi um animal parecido."};
  await assert.rejects(store.createSighting({...input,latitude:1,longitude:2}),{code:"VALIDATION"});
  await assert.rejects(store.createSighting(input,{latitude:"",longitude:2,consent:true,description:"Centro"}),{code:"VALIDATION"});
  await assert.rejects(store.createSighting(input,{latitude:1,longitude:2,consent:false,description:"Centro"}),{code:"VALIDATION"});
  assert.equal(calls.some(call=>call.kind==="rpc"),false);
});

test("sighting rejects a future observation before it reaches Supabase", async () => {
  const { client, calls } = clientMock();
  await assert.rejects(createRemoteStore(client).createSighting({
    occurrence_id: OCCURRENCE_ID,
    observed_at: new Date(Date.now() + 10 * 60_000).toISOString(),
    area_description: "Centro", description: "Vi um animal parecido.",
  }), { code: "VALIDATION" });
  assert.equal(calls.some((call) => call.table === "sightings" && call.action === "insert"), false);
});

test("pet photographs use the authenticated private folder and metadata", async () => {
  const { client, calls } = clientMock((call) => call.action === "select"
    ? { data: [], error: null } : { data: { id: PET_ID }, error: null });
  const file = new Blob(["image"]);
  Object.defineProperty(file, "type", { value: "image/webp" });
  await createRemoteStore(client).uploadPetPhoto(PET_ID, file);
  const upload = calls.find((call) => call.kind === "upload");
  const metadata = calls.find((call) => call.table === "pet_photos" && call.action === "insert");
  assert.match(upload.path, new RegExp(`^${USER_ID}/[0-9a-f-]{36}\\.webp$`));
  assert.equal(metadata.payload.pet_id, PET_ID);
  assert.equal(metadata.payload.uploaded_by, USER_ID);
  assert.equal(metadata.payload.storage_path, upload.path);
});

test("public alert covers request all visible metadata in one RLS-protected query", async () => {
  const anotherOccurrence = "44444444-4444-4444-8444-444444444444";
  const { client, calls } = clientMock((call) => call.table === "occurrence_photos"
    ? { data: [], error: null } : { data: null, error: null });
  const rows = await createRemoteStore(client).listPublicCoverPhotos([OCCURRENCE_ID, anotherOccurrence, OCCURRENCE_ID]);
  assert.deepEqual(rows, []);
  const metadataQueries = calls.filter((call) => call.table === "occurrence_photos");
  assert.equal(metadataQueries.length, 1);
  assert.deepEqual(metadataQueries[0].filters, [["occurrence_id", [OCCURRENCE_ID, anotherOccurrence]]]);
});

test("reusing animal photos avoids paths already attached to the occurrence", async () => {
  const existingPath = `${USER_ID}/55555555-5555-4555-8555-555555555555.jpg`;
  const newPath = `${USER_ID}/66666666-6666-4666-8666-666666666666.jpg`;
  const { client, calls } = clientMock((call) => {
    if (call.table === "pet_photos") return { data: [
      { storage_path: existingPath, mime_type: "image/jpeg", byte_size: 1 },
      { storage_path: newPath, mime_type: "image/jpeg", byte_size: 1 },
    ], error: null };
    if (call.table === "occurrence_photos" && call.action === "select") return { data: [{ storage_path: existingPath }], error: null };
    return { data: [{ id: PET_ID }], error: null };
  });
  await createRemoteStore(client).reusePetPhotosForOccurrence(PET_ID, OCCURRENCE_ID);
  const insert = calls.find((call) => call.table === "occurrence_photos" && call.action === "insert");
  assert.equal(insert.payload.length, 1);
  assert.equal(insert.payload[0].storage_path, newPath);
});

for (const [method, table] of [["deletePetPhoto","pet_photos"],["deletePhoto","occurrence_photos"]]) {
  test(method + " detaches metadata without deleting shared bytes", async () => {
    const {client,calls}=clientMock(call=>({data:call.action==="delete"?[{id:PET_ID}]:{id:PET_ID,uploaded_by:USER_ID,storage_path:USER_ID+"/shared.png"},error:null}));
    assert.equal(await createRemoteStore(client)[method](PET_ID),true);
    assert.ok(calls.some(call=>call.table===table && call.action==="delete"));
    assert.equal(calls.some(call=>call.kind==="remove"),false);
  });
}
