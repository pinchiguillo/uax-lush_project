import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// Contra cognito-local con claude@lush.test / claude@1. Sin SMOKE_URL se omite.
// Endpoint y client id salen de auth/.env (o de example.env si no existe).
function env(name: string): string {
  for (const file of [".env", "example.env"]) {
    try {
      const line = readFileSync(file, "utf8").split("\n").find((l) => l.startsWith(`${name}=`));
      if (line) return line.slice(name.length + 1).trim();
    } catch {
      /* Siguiente fichero. */
    }
  }
  throw new Error(`Falta ${name}`);
}

const endpoint = env("VITE_COGNITO_ENDPOINT");
const clientId = env("VITE_COGNITO_CLIENT_ID");
const api = process.env.SMOKE_API_URL ?? "http://localhost:8100";

async function call(op: string, body: object) {
  const res = await fetch(endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-amz-json-1.1",
      "X-Amz-Target": `AWSCognitoIdentityProviderService.${op}`,
    },
    body: JSON.stringify({ ClientId: clientId, ...body }),
  });
  return { status: res.status, data: await res.json() };
}

const payload = (jwt: string) => JSON.parse(Buffer.from(jwt.split(".")[1], "base64url").toString());

describe.skipIf(!process.env.SMOKE_URL)("cognito-local", () => {
  it("ciclo completo: login, refresh, API con Bearer y revocación", async () => {
    const login = await call("InitiateAuth", {
      AuthFlow: "USER_PASSWORD_AUTH",
      AuthParameters: { USERNAME: "claude@lush.test", PASSWORD: "claude@1" },
    });
    const { IdToken, RefreshToken } = login.data.AuthenticationResult;
    expect(payload(IdToken)).toMatchObject({
      iss: "http://localhost:9102/local_lush",
      aud: clientId,
      email: "claude@lush.test",
      email_verified: true,
    });

    const refreshed = await call("InitiateAuth", {
      AuthFlow: "REFRESH_TOKEN_AUTH",
      AuthParameters: { REFRESH_TOKEN: RefreshToken },
    });
    expect(refreshed.data.AuthenticationResult.IdToken).toBeTruthy();

    const me = await fetch(`${api}/api/me`, { headers: { Authorization: `Bearer ${IdToken}` } });
    expect(me.status).toBe(200);
    expect(JSON.stringify(await me.json())).toContain("claude@lush.test");

    expect((await call("RevokeToken", { Token: RefreshToken })).status).toBe(200);
    const after = await call("InitiateAuth", {
      AuthFlow: "REFRESH_TOKEN_AUTH",
      AuthParameters: { REFRESH_TOKEN: RefreshToken },
    });
    expect(after.data.__type).toContain("NotAuthorizedException");
  });
});
