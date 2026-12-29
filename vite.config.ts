import vue from "@vitejs/plugin-vue";
import { defineConfig } from "vite";

export default defineConfig({
  root: "src/liff",
  plugins: [vue()],
  build: { outDir: "../../dist/liff", emptyOutDir: true },
  // ระหว่างพัฒนาให้รัน `npm run dev` คู่กับ `npm run dev:web`
  server: { proxy: { "/api": "http://localhost:8787" } },
});
