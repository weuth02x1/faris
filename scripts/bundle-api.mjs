import { build } from "esbuild";

const entries = [
  ["server/entries/me.ts", "api/me.js"],
  ["server/entries/login.ts", "api/login.js"],
  ["server/entries/logout.ts", "api/logout.js"],
  ["server/entries/path.ts", "api/[...path].js"],
];

for (const [entry, outfile] of entries) {
  await build({
    entryPoints: [entry],
    outfile,
    bundle: true,
    platform: "node",
    format: "cjs",
    target: "node20",
    external: ["pg", "@electric-sql/pglite"],
    legalComments: "none",
    logLevel: "warning",
  });
}
