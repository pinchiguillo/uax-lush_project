import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "vite";
import { fileURLToPath, URL } from "node:url";
export default defineConfig({
  server: {
    fs: {
      allow: [
        fileURLToPath(new URL("./", import.meta.url)),
        fileURLToPath(new URL("../packages/ui", import.meta.url)),
      ],
    },
  },
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      "@estiba/ui": fileURLToPath(
        new URL("../packages/ui/src/index.ts", import.meta.url),
      ),
      "lucide-react": fileURLToPath(
        new URL(
          "./node_modules/lucide-react/dist/esm/lucide-react.mjs",
          import.meta.url,
        ),
      ),
      "react-router-dom": fileURLToPath(
        new URL(
          "./node_modules/react-router-dom/dist/index.mjs",
          import.meta.url,
        ),
      ),
    },
    dedupe: ["react", "react-dom", "react-router", "react-router-dom"],
  },
});
