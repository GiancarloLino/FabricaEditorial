import "jsr:@supabase/functions-js/edge-runtime.d.ts";

interface MediaItem {
  objectName?: string;
  publicUrl?: string;
}

interface ScheduledRow {
  id: string;
  dia: string;
  peca_id: "A" | "B" | "C";
  versao: string;
  formato: "Feed" | "Carrossel" | "Story" | "Reel";
  titulo: string;
  vinho: string;
  conta: string;
  legenda: string;
  media_urls: Array<MediaItem | string>;
  agendado_para: string;
  estado: "agendada" | "publicando" | "publicado" | "cancelada" | "erro";
  tentativas: number;
}

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8" },
  });
}

function timingSafeEqualStr(a: string, b: string): boolean {
  const enc = new TextEncoder();
  const ab = enc.encode(a);
  const bb = enc.encode(b);
  const maxLen = Math.max(ab.length, bb.length);
  let diff = ab.length ^ bb.length;
  for (let i = 0; i < maxLen; i++) {
    const x = i < ab.length ? ab[i] : 0;
    const y = i < bb.length ? bb[i] : 0;
    diff |= x ^ y;
  }
  return diff === 0 && ab.length > 0;
}

function getConfig() {
  const supabaseUrl = (Deno.env.get("SUPABASE_URL") ?? "").trim().replace(/\/+$/, "");
  const serviceRoleKey = (Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "").trim();
  const cronSecret = (Deno.env.get("FABRICA_CRON_SECRET") ?? "").trim();
  const igUserId = (Deno.env.get("META_IG_USER_ID") ?? "").trim();
  const accessToken = (Deno.env.get("META_ACCESS_TOKEN") ?? "").trim();
  const graphVersion = (Deno.env.get("META_GRAPH_VERSION") ?? "v26.0").trim();
  const storageBucket = (Deno.env.get("VINHEDO_SUPABASE_STORAGE_BUCKET") ?? "instagram-fabrica").trim();
  const alertWebhookUrl = (Deno.env.get("FABRICA_ALERT_WEBHOOK_URL") ?? "").trim();
  return {
    supabaseUrl,
    serviceRoleKey,
    cronSecret,
    igUserId,
    accessToken,
    graphVersion,
    storageBucket,
    alertWebhookUrl,
  };
}

class StageError extends Error {
  stage: string;
  safeToRetry: boolean;
  constructor(message: string, stage = "publicacao", safeToRetry = false) {
    super(message);
    this.stage = stage;
    this.safeToRetry = safeToRetry;
  }
}

function isTransientHttpStatus(status: number): boolean {
  return status === 408 || status === 429 || status >= 500;
}

function describeError(err: unknown, stage: string): string {
  const e = err as { name?: string; message?: string; cause?: { code?: string; message?: string } };
  const code = e?.cause?.code || (e?.name === "TimeoutError" ? "TIMEOUT" : "");
  const causeMsg = !code && e?.cause?.message ? e.cause.message : "";
  const detail = [code, causeMsg].filter(Boolean).join(": ");
  return `${stage}: ${e?.message ?? "erro de rede"}${detail ? ` (${detail})` : ""}`;
}

async function fetchWithTimeoutAndRetry(
  url: string,
  init: RequestInit,
  opts: { stage?: string; safeToRetry?: boolean; retries?: number; timeoutMs?: number; backoffMs?: number[] } = {},
): Promise<Response> {
  const {
    stage = "requisição HTTP",
    safeToRetry = true,
    retries = 2,
    timeoutMs = 15000,
    backoffMs = [1500, 3500],
  } = opts;
  const maxRetries = safeToRetry ? Math.max(0, retries) : 0;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      const res = await fetch(url, {
        ...init,
        signal: init.signal ?? AbortSignal.timeout(timeoutMs),
      });
      if (safeToRetry && isTransientHttpStatus(res.status) && attempt < maxRetries) {
        await res.text().catch(() => "");
        const waitMs = attempt < backoffMs.length ? backoffMs[attempt] : 3500;
        if (waitMs > 0) await new Promise((r) => setTimeout(r, waitMs));
        continue;
      }
      return res;
    } catch (err) {
      if (safeToRetry && attempt < maxRetries) {
        const waitMs = attempt < backoffMs.length ? backoffMs[attempt] : 3500;
        if (waitMs > 0) await new Promise((r) => setTimeout(r, waitMs));
        continue;
      }
      throw new StageError(describeError(err, stage), stage, safeToRetry);
    }
  }
  throw new StageError(`${stage}: falhou após retentativas.`, stage, safeToRetry);
}

async function restRequest<T>(
  cfg: ReturnType<typeof getConfig>,
  pathAndQuery: string,
  init: RequestInit = {},
): Promise<T> {
  const headers = new Headers(init.headers);
  headers.set("apikey", cfg.serviceRoleKey);
  headers.set("Authorization", `Bearer ${cfg.serviceRoleKey}`);
  if (!headers.has("Content-Type") && init.body) {
    headers.set("Content-Type", "application/json");
  }
  const res = await fetch(`${cfg.supabaseUrl}/rest/v1/${pathAndQuery}`, {
    ...init,
    headers,
    signal: init.signal ?? AbortSignal.timeout(15000),
  });
  const text = await res.text();
  let parsed: unknown = null;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    parsed = text;
  }
  if (!res.ok) {
    throw new Error(`PostgREST HTTP ${res.status}: ${typeof parsed === "string" ? parsed : JSON.stringify(parsed)}`);
  }
  return parsed as T;
}

async function graphRequest<T>(
  graphVersion: string,
  endpoint: string,
  accessToken: string,
  method: "GET" | "POST" = "GET",
  payload?: Record<string, unknown>,
  opts: { stage?: string; safeToRetry?: boolean; retries?: number; timeoutMs?: number } = {},
): Promise<T> {
  const stage = opts.stage ?? (method === "GET" ? "graph_get" : "graph_post");
  const safeToRetry = opts.safeToRetry ?? method === "GET";
  const retries = opts.retries ?? 2;
  const timeoutMs = opts.timeoutMs ?? 15000;

  const url = new URL(`https://graph.facebook.com/${graphVersion}/${endpoint.replace(/^\/+/, "")}`);
  const init: RequestInit = { method };

  if (method === "GET") {
    url.searchParams.set("access_token", accessToken);
  } else {
    const form = new URLSearchParams();
    form.set("access_token", accessToken);
    for (const [k, v] of Object.entries(payload ?? {})) {
      if (v !== undefined && v !== null) {
        form.set(k, String(v));
      }
    }
    init.headers = { "Content-Type": "application/x-www-form-urlencoded; charset=utf-8" };
    init.body = form.toString();
  }

  const res = await fetchWithTimeoutAndRetry(url.toString(), init, {
    stage,
    safeToRetry,
    retries,
    timeoutMs,
  });
  const text = await res.text();
  let parsed: Record<string, unknown> = {};
  try {
    parsed = text ? (JSON.parse(text) as Record<string, unknown>) : {};
  } catch {
    throw new StageError(
      `Meta Graph resposta inválida (HTTP ${res.status}): ${text.slice(0, 240)}`,
      stage,
      safeToRetry && isTransientHttpStatus(res.status),
    );
  }
  if (!res.ok || parsed.error) {
    const errObj = (parsed.error ?? {}) as Record<string, unknown>;
    const msg = String(errObj.message ?? `Meta Graph HTTP ${res.status}`);
    const code = errObj.code ? ` (código ${String(errObj.code)})` : "";
    const transient = isTransientHttpStatus(res.status) || Boolean(errObj.is_transient);
    throw new StageError(`${msg}${code}`, stage, safeToRetry && transient);
  }
  return parsed as T;
}

async function waitContainerFinished(
  graphVersion: string,
  containerId: string,
  accessToken: string,
  maxAttempts = 20,
  delayMs = 1500,
): Promise<void> {
  let transientErrors = 0;
  for (let i = 0; i < maxAttempts; i++) {
    let st: { status_code?: string; status?: string };
    try {
      st = await graphRequest<{ status_code?: string; status?: string }>(
        graphVersion,
        `${containerId}?fields=status_code,status`,
        accessToken,
        "GET",
        undefined,
        { stage: "graph_get", safeToRetry: true, retries: 1, timeoutMs: 12000 },
      );
    } catch (err) {
      if (err instanceof StageError && err.safeToRetry && transientErrors < 3) {
        transientErrors += 1;
        await new Promise((r) => setTimeout(r, delayMs));
        continue;
      }
      throw err;
    }
    if (st.status_code === "FINISHED" || st.status_code === "PUBLISHED") return;
    if (st.status_code === "ERROR" || st.status_code === "EXPIRED") {
      throw new StageError(
        `Container Meta ${containerId} falhou: ${st.status ?? st.status_code}`,
        "container_status",
        false,
      );
    }
    await new Promise((r) => setTimeout(r, delayMs));
  }
  throw new StageError(
    `Tempo esgotado aguardando processamento do container Meta ${containerId}.`,
    "container_status",
    true,
  );
}

function normalizeMediaItems(raw: unknown): Array<{ objectName: string; publicUrl: string }> {
  if (!Array.isArray(raw)) return [];
  const items: Array<{ objectName: string; publicUrl: string }> = [];
  for (const entry of raw) {
    if (typeof entry === "string" && entry.trim()) {
      items.push({ objectName: "", publicUrl: entry.trim() });
    } else if (entry && typeof entry === "object") {
      const obj = entry as MediaItem;
      const publicUrl = String(obj.publicUrl ?? "").trim();
      const objectName = String(obj.objectName ?? "").trim();
      if (publicUrl) items.push({ objectName, publicUrl });
    }
  }
  return items;
}

async function publishToInstagram(
  cfg: ReturnType<typeof getConfig>,
  row: ScheduledRow,
): Promise<{ publicacaoId: string; permalink: string | null }> {
  const media = normalizeMediaItems(row.media_urls);
  if (media.length === 0) {
    throw new Error("Nenhuma mídia encontrada para publicação agendada.");
  }

  let creationId = "";

  if (row.formato === "Story") {
    const container = await graphRequest<{ id: string }>(
      cfg.graphVersion,
      `${cfg.igUserId}/media`,
      cfg.accessToken,
      "POST",
      {
        image_url: media[0].publicUrl,
        media_type: "STORIES",
      },
      { stage: "container", safeToRetry: true, retries: 2, timeoutMs: 18000 },
    );
    await waitContainerFinished(cfg.graphVersion, container.id, cfg.accessToken);
    creationId = container.id;
  } else if (row.formato === "Carrossel" && media.length > 1) {
    const childIds: string[] = [];
    for (const slide of media) {
      const child = await graphRequest<{ id: string }>(
        cfg.graphVersion,
        `${cfg.igUserId}/media`,
        cfg.accessToken,
        "POST",
        {
          image_url: slide.publicUrl,
          is_carousel_item: "true",
        },
        { stage: "container", safeToRetry: true, retries: 2, timeoutMs: 18000 },
      );
      await waitContainerFinished(cfg.graphVersion, child.id, cfg.accessToken);
      childIds.push(child.id);
    }
    const parent = await graphRequest<{ id: string }>(
      cfg.graphVersion,
      `${cfg.igUserId}/media`,
      cfg.accessToken,
      "POST",
      {
        media_type: "CAROUSEL",
        children: childIds.join(","),
        caption: row.legenda ?? "",
      },
      { stage: "container", safeToRetry: true, retries: 2, timeoutMs: 18000 },
    );
    await waitContainerFinished(cfg.graphVersion, parent.id, cfg.accessToken);
    creationId = parent.id;
  } else if (row.formato === "Reel") {
    const container = await graphRequest<{ id: string }>(
      cfg.graphVersion,
      `${cfg.igUserId}/media`,
      cfg.accessToken,
      "POST",
      {
        media_type: "REELS",
        video_url: media[0].publicUrl,
        caption: row.legenda ?? "",
        share_to_feed: "true",
      },
      { stage: "container", safeToRetry: true, retries: 2, timeoutMs: 25000 },
    );
    await waitContainerFinished(cfg.graphVersion, container.id, cfg.accessToken, 35, 3000);
    creationId = container.id;
  } else {
    const container = await graphRequest<{ id: string }>(
      cfg.graphVersion,
      `${cfg.igUserId}/media`,
      cfg.accessToken,
      "POST",
      {
        image_url: media[0].publicUrl,
        caption: row.legenda ?? "",
      },
      { stage: "container", safeToRetry: true, retries: 2, timeoutMs: 18000 },
    );
    await waitContainerFinished(cfg.graphVersion, container.id, cfg.accessToken);
    creationId = container.id;
  }

  const published = await graphRequest<{ id: string }>(
    cfg.graphVersion,
    `${cfg.igUserId}/media_publish`,
    cfg.accessToken,
    "POST",
    { creation_id: creationId },
    { stage: "media_publish", safeToRetry: false, retries: 0, timeoutMs: 25000 },
  );

  let permalink: string | null = null;
  try {
    const details = await graphRequest<{ id: string; permalink?: string }>(
      cfg.graphVersion,
      `${published.id}?fields=id,permalink`,
      cfg.accessToken,
      "GET",
      undefined,
      { stage: "graph_get", safeToRetry: true, retries: 1, timeoutMs: 12000 },
    );
    if (details.permalink) permalink = details.permalink;
  } catch {
    // Story ou permissões parciais podem não retornar permalink; publicação já foi confirmada.
  }

  return { publicacaoId: published.id, permalink };
}

async function emitAlert(
  cfg: ReturnType<typeof getConfig>,
  alert: {
    tipo: string;
    severidade: "info" | "aviso" | "critico";
    titulo: string;
    mensagem: string;
    dia?: string;
    peca_id?: string;
  },
): Promise<void> {
  let rowId = "";
  try {
    const inserted = await restRequest<Array<{ id: string }>>(cfg, "fabrica_alertas", {
      method: "POST",
      headers: { Prefer: "return=representation" },
      body: JSON.stringify({
        tipo: alert.tipo,
        severidade: alert.severidade,
        titulo: alert.titulo,
        mensagem: alert.mensagem,
        dia: alert.dia ?? null,
        peca_id: alert.peca_id ?? null,
      }),
    });
    rowId = inserted?.[0]?.id ?? "";
  } catch {
    return;
  }

  if (cfg.alertWebhookUrl && cfg.alertWebhookUrl.startsWith("https://")) {
    try {
      const whRes = await fetch(cfg.alertWebhookUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          origem: "fabrica-instagram",
          ...alert,
          criado_em: new Date().toISOString(),
        }),
        signal: AbortSignal.timeout(8000),
      });
      if (whRes.ok && rowId) {
        await restRequest(cfg, `fabrica_alertas?id=eq.${encodeURIComponent(rowId)}`, {
          method: "PATCH",
          body: JSON.stringify({ webhook_enviado: true }),
        }).catch(() => {});
      }
    } catch {}
  }
}

async function cleanupStorageObjects(
  cfg: ReturnType<typeof getConfig>,
  rawMedia: unknown,
): Promise<void> {
  const objectNames = normalizeMediaItems(rawMedia)
    .map((m) => m.objectName)
    .filter(Boolean);
  if (objectNames.length === 0) return;

  await fetch(`${cfg.supabaseUrl}/storage/v1/object/${cfg.storageBucket}`, {
    method: "DELETE",
    headers: {
      apikey: cfg.serviceRoleKey,
      Authorization: `Bearer ${cfg.serviceRoleKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ prefixes: objectNames }),
    signal: AbortSignal.timeout(15000),
  }).catch(() => {});
}

async function recoverStaleLocks(cfg: ReturnType<typeof getConfig>): Promise<void> {
  const staleIso = new Date(Date.now() - 10 * 60 * 1000).toISOString();
  const encodedStale = encodeURIComponent(staleIso);

  await restRequest(
    cfg,
    `fabrica_publicacoes_agendadas?estado=eq.publicando&tentativas=gte.3&atualizado_em=lt.${encodedStale}`,
    {
      method: "PATCH",
      body: JSON.stringify({
        estado: "erro",
        ultimo_erro: "Execução interrompida após exceder tentativas em estado publicando.",
      }),
    },
  );

  await restRequest(
    cfg,
    `fabrica_publicacoes_agendadas?estado=eq.publicando&tentativas=lt.3&atualizado_em=lt.${encodedStale}`,
    {
      method: "PATCH",
      body: JSON.stringify({
        estado: "agendada",
        ultimo_erro: "Recuperado automaticamente após trava superior a 10 minutos.",
      }),
    },
  );
}

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") {
    return jsonResponse(405, { ok: false, erro: "Método não permitido." });
  }

  const cfg = getConfig();
  const receivedSecret = (req.headers.get("x-fabrica-cron-secret") ?? "").trim();
  if (!cfg.cronSecret || !timingSafeEqualStr(receivedSecret, cfg.cronSecret)) {
    return jsonResponse(401, { ok: false, erro: "Não autorizado." });
  }

  let body: Record<string, unknown> = {};
  try {
    const raw = await req.text();
    if (raw.trim()) body = JSON.parse(raw) as Record<string, unknown>;
  } catch {
    return jsonResponse(400, { ok: false, erro: "JSON inválido no corpo da requisição." });
  }

  const missing = [
    !cfg.supabaseUrl && "SUPABASE_URL",
    !cfg.serviceRoleKey && "SUPABASE_SERVICE_ROLE_KEY",
    !cfg.igUserId && "META_IG_USER_ID",
    !cfg.accessToken && "META_ACCESS_TOKEN",
  ].filter(Boolean);

  if (missing.length > 0) {
    return jsonResponse(500, { ok: false, erro: `Variáveis ausentes: ${missing.join(", ")}` });
  }

  const nowIso = new Date().toISOString();

  if (body.dryRun === true) {
    const dueRows = await restRequest<Array<{ id: string; dia: string; peca_id: string; agendado_para: string }>>(
      cfg,
      `fabrica_publicacoes_agendadas?select=id,dia,peca_id,agendado_para&estado=eq.agendada&agendado_para=lte.${encodeURIComponent(nowIso)}&order=agendado_para.asc&limit=10`,
      { method: "GET" },
    );
    const igAccount = await graphRequest<{ id: string; username?: string }>(
      cfg.graphVersion,
      `${cfg.igUserId}?fields=id,username`,
      cfg.accessToken,
      "GET",
    );
    return jsonResponse(200, {
      ok: true,
      dryRun: true,
      nowIso,
      dueCount: dueRows.length,
      dueRows,
      igAccount,
    });
  }

  await recoverStaleLocks(cfg);

  const candidates = await restRequest<ScheduledRow[]>(
    cfg,
    `fabrica_publicacoes_agendadas?select=*&estado=eq.agendada&agendado_para=lte.${encodeURIComponent(nowIso)}&order=agendado_para.asc&limit=3`,
    { method: "GET" },
  );

  const resultados: Array<Record<string, unknown>> = [];

  for (const row of candidates) {
    const nextAttempt = Number(row.tentativas || 0) + 1;
    const claimed = await restRequest<ScheduledRow[]>(
      cfg,
      `fabrica_publicacoes_agendadas?id=eq.${encodeURIComponent(row.id)}&estado=eq.agendada`,
      {
        method: "PATCH",
        headers: { Prefer: "return=representation" },
        body: JSON.stringify({
          estado: "publicando",
          tentativas: nextAttempt,
        }),
      },
    );

    if (!Array.isArray(claimed) || claimed.length === 0) {
      continue;
    }

    const active = claimed[0];
    try {
      const pub = await publishToInstagram(cfg, active);
      await restRequest(
        cfg,
        `fabrica_publicacoes_agendadas?id=eq.${encodeURIComponent(active.id)}`,
        {
          method: "PATCH",
          body: JSON.stringify({
            estado: "publicado",
            publicacao_id: pub.publicacaoId,
            permalink: pub.permalink,
            ultimo_erro: null,
            publicado_em: new Date().toISOString(),
          }),
        },
      );
      await cleanupStorageObjects(cfg, active.media_urls);
      resultados.push({
        id: active.id,
        dia: active.dia,
        peca_id: active.peca_id,
        estado: "publicado",
        publicacao_id: pub.publicacaoId,
        permalink: pub.permalink,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      const safeRetry = err instanceof StageError ? err.safeToRetry : true;
      const retryable = safeRetry && active.tentativas < 3;
      const prefix = safeRetry ? "" : "Falha durante media_publish (conferir no Instagram antes de reenviar): ";
      await restRequest(
        cfg,
        `fabrica_publicacoes_agendadas?id=eq.${encodeURIComponent(active.id)}`,
        {
          method: "PATCH",
          body: JSON.stringify({
            estado: retryable ? "agendada" : "erro",
            ultimo_erro: `${prefix}${message}`,
          }),
        },
      );
      if (!retryable) {
        const isTokenErr = /código 190|OAuthException|expired|token|permissions/i.test(message);
        await emitAlert(cfg, {
          tipo: isTokenErr ? "token_meta" : "erro_publicacao",
          severidade: "critico",
          titulo: isTokenErr
            ? `Token Meta requer atenção (${active.dia} ${active.peca_id})`
            : `Falha ao publicar ${active.dia} · Peça ${active.peca_id}`,
          mensagem: `${prefix}${message}`,
          dia: active.dia,
          peca_id: active.peca_id,
        });
      }
      resultados.push({
        id: active.id,
        dia: active.dia,
        peca_id: active.peca_id,
        estado: retryable ? "agendada_retry" : "erro",
        erro: message,
      });
    }
  }

  return jsonResponse(200, {
    ok: true,
    nowIso,
    processed: resultados.length,
    resultados,
  });
});
