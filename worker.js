
/**
 * VENIX SAFE ROUTE - API
 * Cloudflare Workers + D1
 */

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization",
  "Content-Type": "application/json; charset=utf-8"
};

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: CORS_HEADERS
  });
}

function authorized(request, env) {
  const expected = env.ADMIN_TOKEN;
  const supplied = request.headers.get("Authorization") || "";
  return Boolean(expected && supplied === `Bearer ${expected}`);
}

async function readJson(request) {
  try {
    return await request.json();
  } catch {
    return null;
  }
}

export default {
  async fetch(request, env) {
    if (request.method === "OPTIONS") {
      return new Response(null, {
        status: 204,
        headers: CORS_HEADERS
      });
    }

    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, "") || "/";

    if (request.method === "GET" && path === "/api/health") {
      return json({
        ok: true,
        service: "VENIX SAFE ROUTE API",
        version: "1.0.0",
        database: Boolean(env.DB),
        timestamp: new Date().toISOString()
      });
    }

    if (!["GET", "POST"].includes(request.method)) {
      return json({ ok: false, error: "Método não permitido." }, 405);
    }

    if (!env.DB) {
      return json({
        ok: false,
        error: "Banco D1 não configurado."
      }, 503);
    }

    if (request.method === "GET" && path === "/api/areas") {
      const { results = [] } = await env.DB.prepare(
        "SELECT * FROM risk_areas ORDER BY updated_at DESC LIMIT 500"
      ).all();

      return json({
        ok: true,
        count: results.length,
        areas: results
      });
    }

    if (request.method === "GET" && path === "/api/alerts") {
      const { results = [] } = await env.DB.prepare(
        "SELECT * FROM alerts ORDER BY created_at DESC LIMIT 100"
      ).all();

      return json({
        ok: true,
        count: results.length,
        alerts: results
      });
    }

    if (
      request.method === "POST" &&
      (path === "/api/areas" || path === "/api/alerts")
    ) {
      if (!authorized(request, env)) {
        return json({
          ok: false,
          error: "Acesso não autorizado."
        }, 401);
      }

      const body = await readJson(request);

      if (!body || typeof body !== "object") {
        return json({
          ok: false,
          error: "Envie um JSON válido."
        }, 400);
      }

      if (path === "/api/areas") {
        const name = String(body.name || "").trim();
        const description = String(body.description || "").trim();
        const riskLevel = String(body.risk_level || "").toLowerCase();
        const latitude = Number(body.latitude);
        const longitude = Number(body.longitude);
        const source = String(body.source || "").trim();

        if (
          !name ||
          !["low", "moderate", "high"].includes(riskLevel) ||
          !Number.isFinite(latitude) ||
          !Number.isFinite(longitude) ||
          latitude < -90 || latitude > 90 ||
          longitude < -180 || longitude > 180 ||
          !source
        ) {
          return json({
            ok: false,
            error: "Dados da área inválidos."
          }, 400);
        }

        const now = new Date().toISOString();

        const result = await env.DB.prepare(
          `INSERT INTO risk_areas
          (name, description, risk_level, latitude, longitude,
          source, verified_at, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
        ).bind(
          name,
          description,
          riskLevel,
          latitude,
          longitude,
          source,
          now,
          now
        ).run();

        return json({
          ok: true,
          id: result.meta.last_row_id,
          message: "Área cadastrada."
        }, 201);
      }

      const title = String(body.title || "").trim();
      const message = String(body.message || "").trim();
      const alertType = String(body.alert_type || "information");
      const latitude = body.latitude == null ? null : Number(body.latitude);
      const longitude = body.longitude == null ? null : Number(body.longitude);
      const source = String(body.source || "").trim();

      if (!title || !message || !source) {
        return json({
          ok: false,
          error: "Título, mensagem e fonte são obrigatórios."
        }, 400);
      }

      const result = await env.DB.prepare(
        `INSERT INTO alerts
        (title, message, alert_type, latitude, longitude, source, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)`
      ).bind(
        title,
        message,
        alertType,
        latitude,
        longitude,
        source,
        new Date().toISOString()
      ).run();

      return json({
        ok: true,
        id: result.meta.last_row_id,
        message: "Alerta cadastrado."
      }, 201);
    }

    return json({
      ok: false,
      error: "Rota não encontrada.",
      available: [
        "/api/health",
        "/api/areas",
        "/api/alerts"
      ]
    }, 404);
  }
};
