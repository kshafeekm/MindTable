import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Override default ignores of eslint-config-next.
  globalIgnores([
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // Legacy public-opinion simulation UI (not part of the supported product)
    "src/app/process/**",
    "src/app/simulation/**",
    "src/app/report/**",
    "src/app/interaction/**",
    "src/components/step1-graph-build.tsx",
    "src/components/step2-env-setup.tsx",
    "src/components/step3-simulation.tsx",
    "src/components/step4-report.tsx",
    "src/components/step5-interaction.tsx",
    "src/components/graph-panel.tsx",
    "src/components/history-database.tsx",
  ]),
]);

export default eslintConfig;
