// Solo desarrollo: sesión contra cognito-local con el usuario de VITE_DEV_COGNITO_*.
type Env = { VITE_DEV_COGNITO_USERNAME?: string; VITE_DEV_COGNITO_PASSWORD?: string };
const ENDPOINT = "http://localhost:9102";
const CLIENT_ID = "lushlocalclient00001";
const MARGIN_MS = 60_000;

let token: { id: string; refresh: string; expires: number } | undefined;
let inflight: Promise<string> | undefined;

async function initiateAuth(flow: string, params: Record<string, string>) {
  const res = await fetch(ENDPOINT, {
    method: "POST",
    headers: { "Content-Type": "application/x-amz-json-1.1", "X-Amz-Target": "AWSCognitoIdentityProviderService.InitiateAuth" },
    body: JSON.stringify({ AuthFlow: flow, ClientId: CLIENT_ID, AuthParameters: params }),
  });
  if (!res.ok) throw new Error(`cognito-local respondió ${res.status}`);
  return (await res.json()).AuthenticationResult as { IdToken: string; RefreshToken?: string; ExpiresIn: number };
}

async function renew(): Promise<string> {
  const env = import.meta.env as Env;
  const refresh = token?.refresh;
  const r = refresh
    ? await initiateAuth("REFRESH_TOKEN_AUTH", { REFRESH_TOKEN: refresh })
    : await initiateAuth("USER_PASSWORD_AUTH", {
        USERNAME: env.VITE_DEV_COGNITO_USERNAME ?? "",
        PASSWORD: env.VITE_DEV_COGNITO_PASSWORD ?? "",
      });
  token = { id: r.IdToken, refresh: r.RefreshToken ?? refresh ?? "", expires: Date.now() + r.ExpiresIn * 1000 };
  return token.id;
}

export function devIdToken(): Promise<string> {
  if (token && token.expires - Date.now() > MARGIN_MS) return Promise.resolve(token.id);
  // Una sola petición en vuelo aunque varias llamadas pidan token a la vez.
  inflight ??= renew().finally(() => (inflight = undefined));
  return inflight;
}
