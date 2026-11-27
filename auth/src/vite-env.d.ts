/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_COGNITO_ENDPOINT: string;
  readonly VITE_COGNITO_CLIENT_ID: string;
  readonly VITE_APP_URL?: string;
  readonly VITE_BACKOFFICE_URL?: string;
}
