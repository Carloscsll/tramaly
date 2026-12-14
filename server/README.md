# Redibujo automático con IA (gratis)

Usa Workers AI de Cloudflare (modelo FLUX.2 klein). En el plan **Workers Free** hay un cupo diario
(alrededor de 90 imágenes o más); al agotarse da error hasta el día siguiente, no cobra.
Cada imagen que se sube se envía a Cloudflare.

1. En Cloudflare: **Workers & Pages → Create → Start with Hello World**, nombre `tramaly-ia`.
2. **Edit code**: pega todo `worker.js` y pulsa **Deploy**.
3. **Bindings → Add binding → Workers AI**, con el nombre `AI`.
4. **Settings → Variables and secrets**: agrega como **Secret** `ACCESS_CODE`, un código largo que le darás a tu clienta.
5. Pon la dirección del Worker en `js/config.js`, en `aiUrl`, y agrega la dirección de tu app a `ORIGINS`.

Si ya tenías `GEMINI_API_KEY`, puedes borrarla: ya no se usa.
