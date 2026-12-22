// Compila o motor (src/engine) para .tmp/test-build e roda os testes com node:test.
import { execFileSync } from "node:child_process";
import { rmSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const out = path.join(root, ".tmp", "test-build");
rmSync(out, { recursive: true, force: true });
const tsc = path.join(root, "node_modules", "typescript", "bin", "tsc");
execFileSync(process.execPath, [tsc, "src/engine/matrixProcessor.ts", "src/engine/specStore.ts", "src/engine/tableModel.ts", "src/export/xlsx.ts", "src/export/pdf.ts", "src/engine/insights.ts", "--outDir", out,
    "--module", "commonjs", "--target", "es2020", "--esModuleInterop", "--skipLibCheck"], { cwd: root, stdio: "inherit" });
execFileSync(process.execPath, ["--test", path.join(root, "tests", "engine.test.cjs")], { cwd: root, stdio: "inherit", env: { ...process.env, TEST_BUILD: out } });
