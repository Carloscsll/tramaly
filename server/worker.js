/*
 * Servidor de la IA (Cloudflare Worker con Workers AI).
 * Gratis en el plan Workers Free: hay un cupo diario y al agotarse solo da error, no cobra.
 *
 * Binding:  AI           (Workers AI)
 * Secreto:  ACCESS_CODE  (código largo que escribirá la clienta en la app)
 */
const ORIGINS = ["https://tramaly.vercel.app", "https://carloscsll.github.io", "http://localhost:8765"];
const MODEL = "@cf/black-forest-labs/flux-2-klein-4b";
const MAX_IMAGE = 2_000_000; // caracteres base64

// La instrucción vive aquí para que nadie use tu cupo para otra cosa
const PROMPT =
  "Redraw the subject of image 0 as a small flat beadwork charm design, like a handmade Miyuki bead pendant. " +
  "Keep the same subject, pose and main colors. Only a few large areas of flat solid color (3 to 6 colors), " +
  "NO black outlines, NO shading, NO gradients, NO texture, no tiny details, no stars or rays. " +
  "Simple compact silhouette with every part joined to the body, slightly chunky thin parts such as beaks and legs. " +
  "If there is a face or animal, draw each eye as one solid dark dot. " +
  "Centered, whole figure visible, plain pure white background.";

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
    if (!env.AI || !env.ACCESS_CODE) return reply(500, { error: "Falta el binding AI o el código en el servidor." });

    let body;
    try { body = await request.json(); } catch { return reply(400, { error: "Solicitud no válida." }); }
    if (body.code !== env.ACCESS_CODE) return reply(401, { error: "Código de acceso incorrecto." });
    const image = typeof body.image === "string" ? body.image : "";
    if (!image || image.length > MAX_IMAGE || !/^[A-Za-z0-9+/=]+$/.test(image)) return reply(400, { error: "La imagen falta o es demasiado grande." });

    // salida con la misma proporción, lado mayor de 768 y múltiplos de 16
    const w = Number(body.width) || 1, h = Number(body.height) || 1;
    const side = (v) => String(Math.min(768, Math.max(256, Math.round((v * 768) / Math.max(w, h) / 16) * 16)));

    try {
      const form = new FormData();
      form.append("input_image_0", new Blob([Uint8Array.from(atob(image), (c) => c.charCodeAt(0))], { type: "image/png" }), "imagen.png");
      form.append("prompt", PROMPT);
      form.append("width", side(w));
      form.append("height", side(h));
      const packed = new Response(form);
      const out = await env.AI.run(MODEL, { multipart: { body: packed.body, contentType: packed.headers.get("content-type") } });
      if (!out || !out.image) return reply(502, { error: "La IA no devolvió una imagen. Intenta con otra foto." });
      return reply(200, { image: out.image, mime: out.image.startsWith("/9j/") ? "image/jpeg" : "image/png" });
    } catch (err) {
      const msg = String((err && err.message) || err);
      if (/neuron|allocation|quota|4006/i.test(msg)) return reply(429, { error: "Se acabó el cupo gratis de hoy. Vuelve a intentar mañana." });
      return reply(502, { error: "La IA falló: " + msg.slice(0, 200) });
    }
  },
};
