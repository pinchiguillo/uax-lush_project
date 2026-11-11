# auth

Aplicación Vite (React + TypeScript) de autenticación y selección de organización del monorepo Lush WMS.

## Estructura

- `src/pages/`: Vistas modulares de autenticación y selector de organización:
  - `Login.tsx` (`/login`): Inicio de sesión con validación de credenciales.
  - `Register.tsx` (`/register`): Registro de nuevas cuentas.
  - `Mfa.tsx` (`/mfa`): Verificación en dos pasos mediante código numérico.
  - `ForgotPassword.tsx` (`/forgot-password`) y `ForgotPasswordSent.tsx` (`/forgot-password/sent`): Solicitud y confirmación de restablecimiento de contraseña.
  - `ResetPassword.tsx` (`/reset-password`): Formulario para fijar nueva contraseña.
  - `VerifyEmail.tsx` (`/verify-email`): Verificación de correo electrónico.
  - `ExpiredLink.tsx` (`/expired-link`): Aviso de enlace temporal expirado.
  - `OrganizationChooser.tsx` (`/organizations`): Selector de organización y almacén de trabajo.
- `src/consumers/auth.ts`: Consumidor reactivo del estado de sesión y almacenamiento en cliente.
- `src/components/`: Componentes atómicos (Logo, Badge, WarehouseBadge, Button, Icon).
- `src/styles/`: Tokens de diseño visual Estiba, fuentes Atkinson Hyperlegible y hojas de estilos.

## Comandos

- `npm run dev`: Inicia el servidor de desarrollo en el puerto configurado (`AUTH_PORT=5192`).
- `npm run build`: Compila los tipos de TypeScript y genera el bundle estático en `dist/`.
- `npm run lint`: Ejecuta el linter `oxlint`.
- `npm test`: Ejecuta la suite de pruebas unitarias con Vitest.
