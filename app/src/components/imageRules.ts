export const MAX_IMAGE_BYTES = 2 * 1024 * 1024;
export const IMAGE_TYPES = "image/png,image/jpeg,image/webp";

// La API valida igual; aquí solo se evita subir un fichero que ya se sabe rechazado.
export const validateImage = (file: { size: number }) =>
  file.size > MAX_IMAGE_BYTES ? "La imagen no puede pasar de 2 MB." : "";
