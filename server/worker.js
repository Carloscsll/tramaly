/*
 * Servidor de "Rediseñar con IA" (Cloudflare Worker).
 * La clave NO va en este archivo: se guarda como secreto en Cloudflare.
 *
 * Secretos:  GEMINI_API_KEY  (tu clave de Google)
 *            ACCESS_CODE     (código largo que escribirá la clienta en la app)
 * Opcional:  GEMINI_MODEL
 */
const ORIGINS = ["https://tramaly.vercel.app", "https://carloscsll.github.io", "http://localhost:8765"];
const MODEL = "gemini-nano-banana-3";
const MAX_IMAGE = 6_000_000; // caracteres base64

// La instrucción vive aquí para que nadie use tu clave para otra cosa
const PROMPT =
  "Redraw this picture as very simple pixel art for a beadwork pattern. " +
  "At most 30 squares wide and 40 squares tall. Big square cells, all the same size, perfectly aligned, no grid lines. " +
  "Flat colors, no shading or gradients, at most 10 colors. Dark outline around the figure. " +
  "Exaggerate what matters (eyes, face, main shapes) and remove tiny details, stars, rays and textures. " +
  "The subject must be instantly recognizable. Plain single-color background that is not used in the drawing.";

export default {
  async fetch(request, env) {
    const origin = request.headers.get("Origin") || "";
    const cors = {
      "Access-Control-Allow-Origin": ORIGINS.includes(origin) ? origin : ORIGINS[0],
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type",
      Vary: "Origin",
    };
    const reply = (status, body) => new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

    if (request.method === "OPTIONS") return new Response(null, { headers: cors });
    if (request.method !== "POST" || !ORIGINS.includes(origin)) return reply(403, { error: "No permitido." });
    if (!env.GEMINI_API_KEY || !env.ACCESS_CODE) return reply(500, { error: "Faltan los secretos en el servidor." });

    let body;
    try { body = await request.json(); } catch { return reply(400, { error: "Solicitud no válida." }); }
    if (body.code !== env.ACCESS_CODE) return reply(401, { error: "Código de acceso incorrecto." });
    const image = typeof body.image === "string" ? body.image : "";
    if (!image || image.length > MAX_IMAGE || !/^[A-Za-z0-9+/=]+$/.test(image)) return reply(400, { error: "La imagen falta o es demasiado grande." });

    const res = await fetch("https://generativelanguage.googleapis.com/v1beta/interactions", {
      method: "POST",
      headers: { "x-goog-api-key": env.GEMINI_API_KEY, "Content-Type": "application/json", "Api-Revision": "2026-05-20" },
      body: JSON.stringify({
        model: env.GEMINI_MODEL || MODEL,
        input: [{ type: "text", text: PROMPT }, { type: "image", mime_type: "image/png", data: image }],
        response_format: { type: "image" },
      }),
    });
    const data = await res.json().catch(() => null);
    if (!res.ok) return reply(502, { error: "Google respondió con error " + res.status + ": " + ((data && data.error && data.error.message) || "sin detalle") });
    const out = (data && data.steps || []).filter((s) => s.type === "model_output").flatMap((s) => s.content || []).find((c) => c.type === "image" && c.data);
    if (!out) return reply(502, { error: "La IA no devolvió una imagen. Intenta con otra foto." });
    return reply(200, { image: out.data, mime: out.mime_type || "image/png" });
  },
};
