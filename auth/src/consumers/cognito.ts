// Cliente mínimo de la API JSON de Cognito (sin Amplify): la misma llamada sirve
// para cognito-local y para cognito-idp.<región>.amazonaws.com. Sin SecretHash:
// el cliente del pool es público.

export class CognitoError extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

// NotAuthorized y UserNotFound comparten mensaje para no revelar qué cuentas existen.
const MESSAGES: Record<string, string> = {
  NotAuthorizedException: "Correo o contraseña incorrectos.",
  UserNotFoundException: "Correo o contraseña incorrectos.",
  UserNotConfirmedException: "Tu correo aún no está confirmado.",
  PasswordResetRequiredException: "Debes restablecer tu contraseña.",
  CodeMismatchException: "El código no es correcto.",
  ExpiredCodeException: "El código ha caducado.",
  InvalidPasswordException: "La contraseña no cumple los requisitos de seguridad.",
  UsernameExistsException: "Ya existe una cuenta con ese correo.",
  LimitExceededException: "Demasiados intentos. Espera unos minutos.",
  TooManyRequestsException: "Demasiados intentos. Espera unos minutos.",
  NetworkError: "No se ha podido conectar con el servidor de acceso.",
};

export interface AuthResult {
  AuthenticationResult?: { IdToken: string; RefreshToken?: string };
  ChallengeName?: string;
  Session?: string;
}

async function call<T = Record<string, never>>(op: string, body: object): Promise<T> {
  let res: Response;
  try {
    res = await fetch(import.meta.env.VITE_COGNITO_ENDPOINT || "http://localhost:9102/", {
      method: "POST",
      headers: {
        "Content-Type": "application/x-amz-json-1.1",
        "X-Amz-Target": `AWSCognitoIdentityProviderService.${op}`,
      },
      body: JSON.stringify({ ClientId: import.meta.env.VITE_COGNITO_CLIENT_ID, ...body }),
    });
  } catch {
    throw new CognitoError("NetworkError", MESSAGES.NetworkError);
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    // Cognito real puede devolver el tipo con prefijo («...#NotAuthorizedException»).
    const code = String(data.__type ?? "UnknownError").split("#").pop() as string;
    throw new CognitoError(code, MESSAGES[code] ?? "No se ha podido completar la operación.");
  }
  return data as T;
}

export const signIn = (email: string, password: string) =>
  call<AuthResult>("InitiateAuth", {
    AuthFlow: "USER_PASSWORD_AUTH",
    AuthParameters: { USERNAME: email, PASSWORD: password },
  });

export const respondChallenge = (
  challenge: string,
  session: string,
  responses: Record<string, string>,
) =>
  call<AuthResult>("RespondToAuthChallenge", {
    ChallengeName: challenge,
    Session: session,
    ChallengeResponses: responses,
  });

export const refresh = (refreshToken: string) =>
  call<AuthResult>("InitiateAuth", {
    AuthFlow: "REFRESH_TOKEN_AUTH",
    AuthParameters: { REFRESH_TOKEN: refreshToken },
  });

export const revoke = (refreshToken: string) => call("RevokeToken", { Token: refreshToken });

export const forgotPassword = (email: string) => call("ForgotPassword", { Username: email });

export const confirmForgotPassword = (email: string, code: string, password: string) =>
  call("ConfirmForgotPassword", { Username: email, ConfirmationCode: code, Password: password });

export const signUp = (email: string, password: string) =>
  call("SignUp", {
    Username: email,
    Password: password,
    UserAttributes: [{ Name: "email", Value: email }],
  });

export const confirmSignUp = (email: string, code: string) =>
  call("ConfirmSignUp", { Username: email, ConfirmationCode: code });

export const resendConfirmationCode = (email: string) => call("ResendConfirmationCode", { Username: email });
