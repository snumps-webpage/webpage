import { sveltekit } from "@sveltejs/kit/vite";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [sveltekit()],
  ssr: {
    // The security-patched sanitizer is CommonJS importing an ESM parser.
    // Bundle that boundary for Node 22 runtimes without require(esm).
    noExternal: ["sanitize-html"],
    // Dev only: the dev SSR runner evaluates a noExternal dependency as ESM
    // source and does not convert CommonJS, so sanitize-html's `require`
    // threw ("require is not defined", /admin/mail/broadcast 500 in dev).
    // Pre-bundling converts it; the production build is unaffected (Rollup's
    // CommonJS plugin already bundles it).
    optimizeDeps: { include: ["sanitize-html"] },
  },
  build: {
    sourcemap: false,
  },
});
