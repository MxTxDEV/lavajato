/**
 * Empacota os scripts operacionais (migrar, worker, criar Super Admin) em arquivos
 * únicos para a imagem Docker de produção, que não leva tsx nem o código-fonte.
 */
import { build } from "esbuild";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
await build({
  entryPoints: {
    migrate: "scripts/migrate.ts",
    worker: "scripts/worker.ts",
    "create-super-admin": "scripts/create-super-admin.ts",
  },
  absWorkingDir: root,
  outdir: "dist-scripts",
  bundle: true,
  platform: "node",
  target: "node22",
  format: "esm",
  outExtension: { ".js": ".mjs" },
  alias: { "@": path.join(root, "src") },
  external: ["pg-native"],
  banner: { js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);" },
  logLevel: "warning",
});
console.log("Scripts empacotados em dist-scripts/");
