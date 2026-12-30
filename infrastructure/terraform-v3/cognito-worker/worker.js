// Worker de Cloudflare en lush-cognito.routes.dcs.codes: hace del Cognito de Floci un endpoint
// público como el de AWS (cognito-idp.<región>.amazonaws.com), que Floci no emula.
// - Floci no responde a la petición previa del navegador (OPTIONS da 405): la contesta el Worker.
// - Floci emula toda la API de AWS sin autenticación real: solo pasan las operaciones que usa el
//   frontend auth/ (auth/src/consumers/cognito.ts) y las claves públicas. Nada de Admin* ni de otros
//   servicios.
// Detrás, la ruta del túnel lush lleva este hostname a http://floci:4566 con Host localhost:4566.

const OPERACIONES = new Set([
  "InitiateAuth", "RespondToAuthChallenge", "SignUp", "ConfirmSignUp",
  "ResendConfirmationCode", "ForgotPassword", "ConfirmForgotPassword", "RevokeToken",
]);
const PREFIJO = "AWSCognitoIdentityProviderService.";
// Frontends publicados en routes.dcs.codes y los de verificación en local.
const ORIGENES = /^(https:\/\/[a-z0-9-]+\.routes\.dcs\.codes|http:\/\/localhost:529[0-2])$/;
const CLAVES = /^\/us-east-1_[A-Za-z0-9]+\/\.well-known\/(jwks\.json|openid-configuration)$/;
const MAX_CUERPO = 16 * 1024;

function cabecerasCors(request) {
  const origen = request.headers.get("Origin") || "";
  if (!ORIGENES.test(origen)) return { Vary: "Origin" };
  return {
    "Access-Control-Allow-Origin": origen,
    "Access-Control-Allow-Methods": "POST, GET, OPTIONS",
    "Access-Control-Allow-Headers": "content-type, x-amz-target, x-amz-user-agent",
    "Access-Control-Max-Age": "600",
    Vary: "Origin",
  };
}

function permitida(request, url) {
  if (request.method === "GET") return CLAVES.test(url.pathname);
  if (request.method !== "POST" || url.pathname !== "/") return false;
  if (Number(request.headers.get("Content-Length") || 0) > MAX_CUERPO) return false;
  const target = request.headers.get("X-Amz-Target") || "";
  return target.startsWith(PREFIJO) && OPERACIONES.has(target.slice(PREFIJO.length));
}

export default {
  async fetch(request) {
    const cors = cabecerasCors(request);
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
    if (!permitida(request, new URL(request.url))) {
      return new Response("Forbidden", { status: 403, headers: cors });
    }
    // Misma zona: la subpetición va al origen (el túnel), no vuelve a pasar por el Worker.
    const respuesta = await fetch(request);
    const salida = new Response(respuesta.body, respuesta);
    for (const [clave, valor] of Object.entries(cors)) salida.headers.set(clave, valor);
    return salida;
  },
};
