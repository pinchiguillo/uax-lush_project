# auth

Aplicación Vite (React + TypeScript) de autenticación del monorepo Lush WMS.

## Estructura

- `src/pages/`: Vistas modulares de autenticación:
  - `Login.tsx` (`/login`): Inicio de sesión con validación de credenciales.
  - `Register.tsx` (`/register`): Registro de nuevas cuentas.
  - `Mfa.tsx` (`/mfa`): Verificación en dos pasos mediante código numérico.
  - `ForgotPassword.tsx` (`/forgot-password`) y `ForgotPasswordSent.tsx` (`/forgot-password/sent`): Solicitud y confirmación de restablecimiento de contraseña.
  - `ResetPassword.tsx` (`/reset-password`): Formulario para fijar nueva contraseña.
  - `VerifyEmail.tsx` (`/verify-email`): Verificación de correo electrónico.
  - `ExpiredLink.tsx` (`/expired-link`): Aviso de enlace temporal expirado.
- `src/consumers/auth.ts`: Consumidor reactivo del estado de sesión y almacenamiento en cliente.
- `src/components/`: Componentes atómicos (Logo, Badge, WarehouseBadge, Button, Icon).
- `src/styles/`: Tokens de diseño visual Estiba, fuentes Atkinson Hyperlegible y hojas de estilos.

## Comandos

- `npm run dev`: Inicia el servidor de desarrollo. `make up` lo arranca en `AUTH_PORT` (5192 por defecto).
- `npm run build`: Compila los tipos de TypeScript y genera el bundle estático en `dist/`.
- `npm run lint`: Ejecuta el linter `oxlint`.
- `npm test`: Ejecuta la suite de pruebas unitarias con Vitest.
