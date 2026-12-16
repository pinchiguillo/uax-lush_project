export interface BrandConfig {
  name: string;
}

export interface AuthState {
  authenticated: boolean;
  brand: BrandConfig;
  security: {
    passwordMinLength: number;
    mfaDigits: number;
    linkExpiryMinutes: number;
  };
}
