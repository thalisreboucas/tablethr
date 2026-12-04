// Depois do "pbiviz package": deixa no dist só as 2 últimas versões, cria a cópia
// dist/tablethr-latest.pbiviz (link fixo do README) e atualiza a versão escrita no README.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const dist = path.join(root, "dist");
const LATEST = "tablethr-latest.pbiviz";
const KEEP = 2;

const ver = f => (f.match(/\.(\d+)\.(\d+)\.(\d+)\.(\d+)\.pbiviz$/) || []).slice(1).map(Number);
const cmp = (a, b) => {
    for (let i = 0; i < 4; i++) if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) - (b[i] ?? 0);
    return 0;
};

const files = fs.readdirSync(dist).filter(f => f.endsWith(".pbiviz") && f !== LATEST && ver(f).length === 4);
if (!files.length) {
    console.error("Nenhum .pbiviz versionado em dist/.");
    process.exit(1);
}
files.sort((a, b) => cmp(ver(b), ver(a)));
const newest = files[0];
fs.copyFileSync(path.join(dist, newest), path.join(dist, LATEST));
for (const old of files.slice(KEEP)) fs.unlinkSync(path.join(dist, old));

const v = ver(newest);
const label = `${v[0]}.${v[1]}`;
const readme = path.join(root, "README.md");
const text = fs.readFileSync(readme, "utf8");
const next = text.replace(/<!-- versao -->[^<]*<!-- \/versao -->/g, `<!-- versao -->${label}<!-- /versao -->`);
if (next !== text) fs.writeFileSync(readme, next);

console.log(`dist: ${LATEST} = ${newest} (mantidas ${Math.min(KEEP, files.length)} versões); README na ${label}.`);
