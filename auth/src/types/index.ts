export interface ShellUser {
  name: string;
  email: string;
  role?: string;
  shortRole?: string;
  avatarUrl?: string;
}

export interface ShellOrganization {
  id: string;
  name: string;
  initials?: string;
  role?: string;
  warehouses: string[];
  available?: boolean;
}

export interface BrandConfig {
  name: string;
}

export interface AuthState {
  authenticated: boolean;
  user: ShellUser & { firstName: string; lastName: string };
  activeOrgId: string;
  organizations: ShellOrganization[];
  brand: BrandConfig;
  security: {
    passwordMinLength: number;
    mfaDigits: number;
    linkExpiryMinutes: number;
  };
}
