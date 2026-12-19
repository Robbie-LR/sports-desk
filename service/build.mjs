// Bundles the service into one file that runs on plain Node 18+: service/dist/sportsdesk-service.mjs
import { build } from "esbuild";
await build({
  entryPoints: ["service/index.ts"],
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node18",
  outfile: "service/dist/sportsdesk-service.mjs",
  logLevel: "warning",
});
console.log("built service/dist/sportsdesk-service.mjs");
