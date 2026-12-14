# Activar el redibujo automático con IA

Al activarlo, cada imagen que se sube se envía a Google Gemini y **cada una se cobra**.

La clave de Gemini se guarda solo en Cloudflare. **No la pegues en el código, en GitHub ni en un chat.**

1. En Google AI Studio crea la clave, activa la facturación y pon un límite de gasto o alerta.
2. Crea una cuenta en Cloudflare y entra a **Workers & Pages → Create → Worker**. Ponle un nombre (por ejemplo `tramaly-ia`) y publícalo.
3. **Edit code**: borra lo que trae, pega todo el contenido de `worker.js` y pulsa **Deploy**.
4. En **Settings → Variables and Secrets** agrega, como tipo **Secret**:
   - `GEMINI_API_KEY`: tu clave.
   - `ACCESS_CODE`: un código largo (12 caracteres o más) que le darás a tu clienta.
5. Copia la dirección del Worker (`https://…workers.dev`) y ponla en `js/config.js`, en `aiUrl`. Esa dirección no es secreta.

Si Google responde que el modelo no existe, agrega la variable `GEMINI_MODEL` con uno vigente
(por ejemplo `gemini-3.1-flash-lite-image`).

Los modelos de imagen de Gemini no tienen nivel gratuito en la API: cada intento se cobra.
