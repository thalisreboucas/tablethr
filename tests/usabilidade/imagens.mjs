// Refaz as imagens do README (docs/images) com os dados de examples/. Uso: node tests/usabilidade/imagens.mjs [nome,nome]
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { MES, launch, open } from "./lib.mjs";
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const OUT = path.join(ROOT, "docs", "images");
const ler = f => fs.readFileSync(path.join(ROOT, "examples", f), "utf8").replace(/^\uFEFF/, "");
const csv = ler("dados-dre-exemplo.csv").trim().split(/\r?\n/).slice(1).map(l => l.split(";"));
const rows = [...new Map(csv.map(l => [`${l[2]}|${l[4]}`, [l[2], l[4]]])).values()];
const datas = [...new Set(csv.map(l => l[0]))].sort();
const cols = datas.map(d => [Number(d.slice(0, 4)), MES[Number(d.slice(5, 7)) - 1]]);
const tab = rows.map(r => datas.map(d => Number(csv.find(l => l[0] === d && l[2] === r[0] && l[4] === r[1])?.[5] ?? 0)));
const spec = JSON.parse(ler("spec-dre-exemplo.json"));
const base = { rowLevels: ["Grupo", "Conta"], rows, colLevels: ["Ano", "Mês"], cols, measures: [{ name: "Valor", format: "#,0", gen: `${JSON.stringify(tab)}[ri][ci]` }] };
const dre = (layout = {}, extra = {}, s = spec) => ({ financialSpec: { spec: JSON.stringify(s) }, layout, editor: { dataInfo: false }, ...extra });
const mx = { layout: { statementType: "matrix" }, editor: { dataInfo: false } };
const ed = { editor: { openEditor: true, dataInfo: false } };
const browser = await launch();
const nitido = { newPage: o => browser.newPage({ ...o, deviceScaleFactor: 1.5 }) };
const W = t => new Promise(r => setTimeout(r, t));
const so = process.argv[2]?.split(",");
const foto = async (nome, sc, fn) => {
    if (so && !so.includes(nome)) return;
    const p = await open(nitido, { ...base, width: 1400, height: 560, ...sc });
    await p.evaluate(() => { const v = window.__visual; v.formattingSettings.editor.dataInfo.value = false; v.render(); });
    await fn?.(p);
    await p.mouse.move(2, 2);
    await W(300);
    await p.locator("#visual").screenshot({ path: path.join(OUT, `${nome}.png`) });
    if (p.errs.length) throw new Error(`${nome}: ${p.errs.join("; ")}`);
    await p.close();
    console.log("ok", nome);
};
const botao = (p, n) => p.getByRole("button", { name: n, exact: true }).first().click();
const menu = p => p.getByRole("button", { name: /^Análise/ }).click();
const tela = async (p, n) => { await menu(p); await p.locator(".fs-ins-tiles button", { hasText: n }).click(); await p.keyboard.press("Escape"); };
const m = p => p.locator(".fs-studio-modal");

// Financeiro
await foto("dre-expandida", { objects: dre(), height: 780 }, p => p.getByTitle("Abrir todas as contas").click());
await foto("dre-resumo", { objects: dre(), height: 450 });
await foto("analise-vertical", { objects: dre({ monthLabel: "short" }), height: 470 }, async p => { await botao(p, "AV %"); await botao(p, "AH %"); });
await foto("cabecalho", { objects: dre({ monthLabel: "short", headerPeriod: "joined" }), height: 420 }, p => p.getByRole("button", { name: /^Cabeçalho/ }).click());
await foto("cartoes", { objects: dre(), height: 545 }, async p => { await menu(p); await p.getByLabel(/Cartões no topo/).check(); await p.keyboard.press("Escape"); });
await foto("cascata", { objects: dre(), height: 330 }, p => tela(p, "Cascata"));
await foto("ponte", { objects: dre(), height: 290 }, p => tela(p, "Ponte"));
await foto("comparar", { objects: dre(), height: 380 }, p => tela(p, "Comparar"));
await foto("multiplos", { objects: dre(), height: 470 }, p => tela(p, "Múltiplos"));
await foto("resumo", { objects: dre(), height: 480 }, p => tela(p, "Resumo"));
await foto("projecao", { objects: dre({ monthLabel: "short" }), cols: cols.slice(0, 21), height: 455 }, async p => { await menu(p); await p.getByLabel("Projeção").selectOption("avg3"); await p.keyboard.press("Escape"); await W(150); await p.locator(".fs-grid").evaluate(e => { e.scrollLeft = 1e5; }); });
await foto("alertas", { objects: dre({ monthLabel: "short" }, {}, { ...spec, alerts: [{ id: "a", rowId: "n:Custos", op: "lt", value: -300000 }] }), height: 440 }, p => p.getByRole("button", { name: /alertas?/ }).click());
// Editor
await foto("studio-editor", { objects: dre({}, ed), height: 760 }, async p => { await m(p).locator("tbody tr", { hasText: "EBITDA" }).first().locator(".fs-label").click(); });
await foto("cenarios", { objects: dre({}, ed), height: 760 }, async p => {
    await m(p).locator("tbody tr", { hasText: "Receita Bruta" }).first().locator("td.fs-num").first().click();
    await m(p).locator(".fs-prop", { hasText: "Cenário" }).getByRole("button", { name: "Otimista" }).click();
    await m(p).getByRole("button", { name: "Provisionar" }).click(); await m(p).getByPlaceholder("15.000").fill("80000");
});
await foto("editor-coluna", { objects: { ...mx, ...ed }, height: 700 }, async p => {
    await m(p).locator("thead th", { hasText: "Fevereiro" }).last().locator(".mx-th-menu").click({ force: true });
    await p.getByText("Personalizar coluna…").click();
});
// Matriz
await foto("modo-matriz", { objects: mx, height: 480 });
await foto("matriz-degraus", { objects: mx, height: 620 }, async p => { await p.locator(".mx-tabs button", { hasText: "Degraus" }).click(); await p.getByRole("button", { name: /Expandir tudo/ }).click(); });
await foto("matriz-campos", { objects: mx }, p => p.getByRole("button", { name: /Campos/ }).first().click());
await foto("matriz-menu-coluna", { objects: mx }, p => p.locator("thead th", { hasText: "Março" }).last().locator(".mx-th-menu").click({ force: true }));
await foto("matriz-graficos", { objects: mx, height: 860 }, async p => {
    await p.getByTitle(/gr[áa]fico/i).first().click(); await W(200);
    await p.getByRole("button", { name: /Evolução/ }).first().click().catch(() => {});
});
await browser.close();
