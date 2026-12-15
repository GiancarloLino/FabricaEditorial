import "jsr:@supabase/functions-js/edge-runtime.d.ts";

interface IgMediaItem {
  id: string;
  caption?: string;
  media_type?: string;
  timestamp?: string;
  permalink?: string;
  like_count?: number;
  comments_count?: number;
}

interface PublishedScheduleRow {
  dia: string | null;
  peca_id: string | null;
  formato: string | null;
  vinho: string | null;
  titulo: string | null;
  publicacao_id: string | null;
  permalink: string | null;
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
  return {
    supabaseUrl: (Deno.env.get("SUPABASE_URL") ?? "").trim().replace(/\/+$/, ""),
    serviceRoleKey: (Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "").trim(),
    cronSecret: (Deno.env.get("FABRICA_CRON_SECRET") ?? "").trim(),
    igUserId: (Deno.env.get("META_IG_USER_ID") ?? "").trim(),
    accessToken: (Deno.env.get("META_ACCESS_TOKEN") ?? "").trim(),
    graphVersion: (Deno.env.get("META_GRAPH_VERSION") ?? "v26.0").trim(),
  };
}

function normalizePermalink(url: string | null | undefined): string {
  return String(url ?? "").trim().replace(/\/+$/, "").split("?")[0];
}

function inferFormat(mediaType: string | undefined): string {
  const upper = String(mediaType ?? "").toUpperCase();
  if (upper === "CAROUSEL_ALBUM") return "Carrossel";
  if (upper === "VIDEO" || upper === "REELS") return "Reel";
  return "Feed";
}

function extractShortTitle(caption: string | undefined, fallback: string): string {
  const firstLine = String(caption ?? "")
    .split(/\r?\n/)
    .map((l) => l.trim())
    .find(Boolean);
  if (!firstLine) return fallback;
  return firstLine.length > 90 ? `${firstLine.slice(0, 87)}...` : firstLine;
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

async function graphGet<T>(
  graphVersion: string,
  endpoint: string,
  accessToken: string,
): Promise<{ ok: true; data: T } | { ok: false; code?: number; message: string }> {
  const url = new URL(`https://graph.facebook.com/${graphVersion}/${endpoint.replace(/^\/+/, "")}`);
  url.searchParams.set("access_token", accessToken);
  const res = await fetch(url.toString(), {
    method: "GET",
    signal: AbortSignal.timeout(15000),
  });
  const parsed = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok || parsed.error) {
    const errObj = (parsed.error ?? {}) as Record<string, unknown>;
    return {
      ok: false,
      code: typeof errObj.code === "number" ? errObj.code : undefined,
      message: String(errObj.message ?? `Meta Graph HTTP ${res.status}`),
    };
  }
  return { ok: true, data: parsed as T };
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

  const missing = [
    !cfg.supabaseUrl && "SUPABASE_URL",
    !cfg.serviceRoleKey && "SUPABASE_SERVICE_ROLE_KEY",
    !cfg.igUserId && "META_IG_USER_ID",
    !cfg.accessToken && "META_ACCESS_TOKEN",
  ].filter(Boolean);
  if (missing.length > 0) {
    return jsonResponse(500, { ok: false, erro: `Variáveis ausentes: ${missing.join(", ")}` });
  }

  const acctRes = await graphGet<{ id: string; username?: string; followers_count?: number; media_count?: number }>(
    cfg.graphVersion,
    `${cfg.igUserId}?fields=id,username,followers_count,media_count`,
    cfg.accessToken,
  );
  if (!acctRes.ok) {
    return jsonResponse(502, { ok: false, erro: `Falha ao consultar perfil Meta: ${acctRes.message}` });
  }

  const mediaRes = await graphGet<{ data?: IgMediaItem[] }>(
    cfg.graphVersion,
    `${cfg.igUserId}/media?fields=id,caption,media_type,timestamp,permalink,like_count,comments_count&limit=25`,
    cfg.accessToken,
  );
  if (!mediaRes.ok) {
    return jsonResponse(502, { ok: false, erro: `Falha ao consultar mídias Meta: ${mediaRes.message}` });
  }

  const mediaList = Array.isArray(mediaRes.data?.data) ? mediaRes.data.data : [];

  const publishedRows = await restRequest<PublishedScheduleRow[]>(
    cfg,
    "fabrica_publicacoes_agendadas?select=dia,peca_id,formato,vinho,titulo,publicacao_id,permalink&estado=eq.publicado&order=publicado_em.desc&limit=100",
    { method: "GET" },
  );

  const byPubId = new Map<string, PublishedScheduleRow>();
  const byPermalink = new Map<string, PublishedScheduleRow>();
  for (const row of publishedRows ?? []) {
    if (row.publicacao_id) byPubId.set(String(row.publicacao_id), row);
    const norm = normalizePermalink(row.permalink);
    if (norm) byPermalink.set(norm, row);
  }

  let insightsSupported = true;
  const nowIso = new Date().toISOString();
  const upsertRows: Array<Record<string, unknown>> = [];

  for (const m of mediaList) {
    const matched = byPubId.get(m.id) ?? byPermalink.get(normalizePermalink(m.permalink)) ?? null;
    const formato = matched?.formato || inferFormat(m.media_type);
    let reach: number | null = null;
    let saved: number | null = null;
    let shares: number | null = null;
    let insightsDisponivel = false;

    if (insightsSupported) {
      const ins = await graphGet<{ data?: Array<{ name?: string; values?: Array<{ value?: number }> }> }>(
        cfg.graphVersion,
        `${m.id}/insights?metric=reach,saved,shares`,
        cfg.accessToken,
      );
      if (ins.ok && Array.isArray(ins.data?.data)) {
        insightsDisponivel = true;
        for (const metric of ins.data.data) {
          const val = Number(metric?.values?.[0]?.value);
          if (!Number.isFinite(val)) continue;
          if (metric.name === "reach") reach = val;
          if (metric.name === "saved") saved = val;
          if (metric.name === "shares") shares = val;
        }
      } else if (!ins.ok && ins.code === 10) {
        insightsSupported = false;
      }
    }

    upsertRows.push({
      publicacao_id: m.id,
      dia: matched?.dia ?? null,
      peca_id: matched?.peca_id ?? null,
      formato,
      vinho: matched?.vinho ?? "",
      titulo: matched?.titulo ?? extractShortTitle(m.caption, formato),
      permalink: m.permalink ?? matched?.permalink ?? null,
      publicado_em: m.timestamp ?? null,
      media_type: m.media_type ?? null,
      like_count: Number(m.like_count ?? 0),
      comments_count: Number(m.comments_count ?? 0),
      reach,
      saved,
      shares,
      insights_disponivel: insightsDisponivel,
      coletado_em: nowIso,
    });
  }

  if (upsertRows.length > 0) {
    await restRequest(cfg, "fabrica_metricas_publicacoes?on_conflict=publicacao_id", {
      method: "POST",
      headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
      body: JSON.stringify(upsertRows),
    });
  }

  return jsonResponse(200, {
    ok: true,
    coletadoEm: nowIso,
    conta: acctRes.data,
    coletados: upsertRows.length,
    insightsSupported,
  });
});
