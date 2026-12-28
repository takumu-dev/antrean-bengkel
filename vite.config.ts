import { defineConfig } from "vite";

export default defineConfig({
  root: "src/pages",
  build: {
    outDir: "../../dist",
    emptyOutDir: true,
    rolldownOptions: {
      input: ["src/pages/index.html", "src/pages/contoh/index.html"],
    },
    // The oldest browsers of the shop: see section 9 of the specification.
    target: ["chrome109", "safari16"],
  },
});
