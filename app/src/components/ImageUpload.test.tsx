import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ImageUpload } from "./ImageUpload";
import { validateImage } from "./imageRules";

describe("ImageUpload", () => {
  it("rechaza más de 2 MB y acepta justo 2 MB", () => {
    expect(validateImage({ size: 2 * 1024 * 1024 + 1 })).toBe("La imagen no puede pasar de 2 MB.");
    expect(validateImage({ size: 2 * 1024 * 1024 })).toBe("");
  });
  it("solo ofrece png, jpeg y webp", () => {
    expect(renderToString(<ImageUpload label="Subir" onUpload={async () => {}} />)).toContain('accept="image/png,image/jpeg,image/webp"');
  });
});
