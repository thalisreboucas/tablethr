const test = require("node:test");
const assert = require("node:assert/strict");
const { build, run, table, MES } = require("./helpers.cjs");
const path = require("node:path");

const fluxo = () => {
    const rec = [100, 200, 300, 10, 20, 30]; // 2026 jan-mar, 2025 jan-mar (ordem da consulta)
    const des = [-50, -60, -70, -5, -6, -7];
    const res = rec.map((v, i) => v + des[i]);
    const order = [3, 4, 5, 0, 1, 2];
    let run = 0;
    const acc = [];
    order.forEach(i => { run += res[i]; acc[i] = run; });
    const at = arr => (y, mi) => arr[(y === 2026 ? 0 : 3) + mi];
    return build({ rows: [["Receita", at(rec)], ["Despesa", at(des)], ["(=) Resultado", at(res)], ["(=) Acumulado", at(acc)]] });
};

test("Total soma e Média divide pelos meses (colunas por mês)", () => {
    const t = table(run(fluxo(), { totalColumn: "sum", averageColumn: true, totalsPosition: "end" }));
    assert.equal(t.rows["Receita"][t.col("Total")], 660);
    assert.equal(t.rows["Receita"][t.col("Média")], 110);
});

test("Acumulado: Total = último saldo; Média = média dos saldos mensais (mês e ano)", () => {
    for (const groupYears of [false, true]) {
        const t = table(run(fluxo(), { totalColumn: "sum", averageColumn: true, totalsPosition: "end", groupYears }));
        assert.equal(t.rows["(=) Acumulado"][t.col("Total")], 462);
        const media = t.heads.find(h => h.startsWith("Média"));
        assert.equal(t.rows["(=) Acumulado"][t.col(media)], 142);
    }
});

test("Agrupado por ano: Média de cada ano ao lado do ano", () => {
    const t = table(run(fluxo(), { totalColumn: "sum", averageColumn: true, totalsPosition: "both", groupYears: true }));
    assert.deepEqual(t.heads, ["2026", "Média 2026", "2025", "Média 2025", "Total", "Média mensal"]);
    assert.equal(t.rows["Receita"][t.col("Média 2026")], 200);
    assert.equal(t.rows["(=) Acumulado"][t.col("Média 2026")], 262);
});

test("Por mês: Total/Média do ano logo depois do último mês", () => {
    const t = table(run(fluxo(), { totalColumn: "sum", averageColumn: true, totalsPosition: "both" }));
    assert.deepEqual(t.heads.slice(0, 5), ["2026/janeiro", "2026/fevereiro", "2026/março", "2026/Total 2026", "2026/Média 2026"]);
    assert.equal(t.rows["Receita"][t.col("2026/Total 2026")], 600);
});

test("[1] Medida em %: Total não soma percentuais (média ponderada)", () => {
    const m = build({ measures: [{ n: "Margem", f: "0.0%" }], rows: [["Margem", (y, mi) => 0.1 + mi * 0.05]] });
    const t = table(run(m, { totalColumn: "sum", averageColumn: true, totalsPosition: "both" }));
    assert.equal(t.rows["Margem"][t.col("2026/Total 2026")], 0.15);
    assert.equal(t.rows["Margem"][t.col("Total")], 0.15);
});

test("[2] Medida em %: Média com colunas por ano não divide pelos meses", () => {
    const m = build({ measures: [{ n: "Margem", f: "0.0%" }], rows: [["Margem", (y, mi) => 0.1 + mi * 0.05]] });
    const t = table(run(m, { totalColumn: "sum", averageColumn: true, totalsPosition: "both", groupYears: true }));
    assert.equal(t.rows["Margem"][t.col("2026")], 0.15);
    assert.equal(t.rows["Margem"][t.col("Média 2026")], 0.15);
    assert.equal(t.rows["Margem"][t.col("Média mensal")], 0.15);
});

test("[5] Um período só: sem colunas repetidas de Total/Média", () => {
    const t = table(run(fluxo(), { totalColumn: "sum", averageColumn: true, totalsPosition: "both", visiblePeriods: ["2026 › fevereiro"] }));
    assert.deepEqual(t.heads, ["2026/fevereiro"]);
});

test("[5] Um ano só, vários meses: Total/Média do ano sem repetir o geral", () => {
    const t = table(run(fluxo(), { totalColumn: "sum", averageColumn: true, totalsPosition: "both", visiblePeriods: ["2026 › janeiro", "2026 › fevereiro"] }));
    assert.deepEqual(t.heads, ["2026/janeiro", "2026/fevereiro", "2026/Total 2026", "2026/Média 2026"]);
});

test("Balanço agrupado: Saldo = último; média dos saldos", () => {
    const m = build({ rows: [["Caixa", (y, mi) => 1000 + (y - 2025) + mi * 10]] });
    const t = table(run(m, { monthGrouping: "last", totalColumn: "last", averageColumn: true, totalsPosition: "end", groupYears: true }));
    assert.equal(t.rows["Caixa"][t.col("2026")], 1021);
    assert.equal(t.rows["Caixa"][t.col("Saldo")], 1021);
});

test("[3] Colunas por ano: ano incompleto compara os mesmos meses (AH e YoY)", () => {
    const m = build({ years: [2026, 2025], monthsOf: y => (y === 2026 ? MES.slice(0, 11) : MES), rows: [["Receita", () => 100]] });
    const an = { vertical: false, verticalBase: "", horizontal: true, horizontalMode: "previous", yoy: true, display: "columns", decimals: 1 };
    const model = run(m, { groupYears: true, analysis: an });
    const t = table(model);
    assert.equal(t.rows["Receita"][t.col("2026/AH %")], 0);
    assert.equal(t.rows["Receita"][t.col("2026/YoY %")], 0);
    assert.equal(model.columns.find(c => c.path[0] === "2026" && !c.derived).headerNote, "jan–nov");
    // Desligado: compara ano inteiro contra ano incompleto
    const t2 = table(run(m, { groupYears: true, analysis: { ...an, sameMonths: false } }));
    assert.equal(t2.rows["Receita"][t2.col("2026/AH %")], -0.083);
});

test("[4] Colunas por ano: linha com regra Primeiro/Último mês usa o mês", () => {
    const m = build({ rows: [["Receita", (y, mi) => (y === 2026 ? 1000 : 100) + mi * 10]] });
    const spec = { rows: {
        ini: { kind: "calculated", label: "Primeiro", formula: "[Receita]", style: { totalMode: "first" } },
        fim: { kind: "calculated", label: "Ultimo", formula: "[Receita]", style: { totalMode: "last" } } }, order: [] };
    const t = table(run(m, { groupYears: true, totalColumn: "sum" }, spec));
    assert.equal(t.rows["Primeiro"][t.col("2026")], 1000);
    assert.equal(t.rows["Ultimo"][t.col("2026")], 1020);
    assert.equal(t.rows["Ultimo"][t.col("Total")], 1020);
    assert.equal(t.rows["Primeiro"][t.col("Total")], 100);
});

test("[11] Total/Média do ano levam o nó do ano (clique filtra o ano)", () => {
    const model = run(build({ rows: [["Receita", () => 1]] }), { totalColumn: "sum", averageColumn: true, totalsPosition: "both" });
    const tot = model.columns.find(c => c.id === "ty:2026:0");
    assert.ok(tot && tot.matrixNodes && tot.matrixNodes.length === 1);
    assert.equal(tot.matrixNodes[0].value, 2026);
    const geral = model.columns.find(c => c.id === "t:0");
    assert.equal(geral.matrixNodes, undefined);
});

test("Matriz: AV / AH aparecem como colunas de % na tabela", () => {
    const path = require("node:path");
    const { buildTable } = require(path.join(process.env.TEST_BUILD, "engine", "tableModel.js"));
    const an = { vertical: true, verticalBase: "", horizontal: true, horizontalMode: "previous", yoy: false, display: "columns", decimals: 1 };
    const model = run(build({ rows: [["Receita", (y, mi) => 100 + mi], ["Despesa", () => -50]] }), { mode: "matrix", analysis: an, totalColumn: "sum", averageColumn: true });
    const cfg = { columns: {}, microCharts: [], views: [] };
    const t = buildTable(model, cfg, "pt-BR");
    const labels = t.columns.map(c => c.label);
    assert.ok(labels.includes("AV %") && labels.includes("AH %"), labels.join(","));
    const av = t.columns.find(c => c.label === "AV %");
    assert.equal(av.type, "percent");
    const desp = t.rows.find(r => r.row.label === "Despesa");
    assert.ok(desp.values[av.id].num < 0);
});

test("Matriz: Total e Média por ano também no modo Matriz", () => {
    const model = run(build({ rows: [["Receita", () => 10]] }), { mode: "matrix", totalColumn: "sum", averageColumn: true, totalsPosition: "both" });
    const heads = model.columns.map(c => c.path.join("/"));
    assert.ok(heads.includes("2026/Total 2026") && heads.includes("2026/Média 2026") && heads.includes("Total"), heads.join(" | "));
});

test("Exportar: .xlsx válido (zip + XML), cabeçalho mesclado e agrupamento", () => {
    const path = require("node:path");
    const fs = require("node:fs");
    const { execFileSync } = require("node:child_process");
    const { buildXlsx } = require(path.join(process.env.TEST_BUILD, "export", "xlsx.js"));
    const table = {
        title: "Fluxo de Caixa",
        subtitle: "Valores em R$",
        columns: [
            { header: ["Conta"], kind: "text" },
            { header: ["2026", "janeiro"], kind: "number" },
            { header: ["2026", "fevereiro"], kind: "number" },
            { header: ["2026", "AV %"], kind: "percent" }
        ],
        rows: [
            { cells: ["Receitas & Vendas <ç>", 1000, 2000.5, 1], level: 0, kind: "group" },
            { cells: ["Conta 1", -10, 20, -0.123], level: 1 },
            { cells: ["Total", 990, 2020.5, null], kind: "total" }
        ]
    };
    const bytes = buildXlsx(table, "Fluxo");
    const file = path.join(process.env.TEST_BUILD, "teste.xlsx");
    fs.writeFileSync(file, Buffer.from(bytes));
    const py = `
import zipfile, xml.etree.ElementTree as ET, sys
z = zipfile.ZipFile(sys.argv[1]); assert z.testzip() is None
for n in z.namelist(): ET.fromstring(z.read(n))
s = z.read('xl/worksheets/sheet1.xml').decode()
assert 'mergeCell ref="B4:D4"' in s and 'mergeCell ref="A4:A5"' in s, 'merge'
assert 'outlineLevel="1"' in s and 'state="frozen"' in s
assert 'Receitas &amp; Vendas &lt;ç&gt;' in s
print('ok', len(z.namelist()))
`;
    const pyExe = process.env.PYTHON || (process.platform === "win32" ? "py" : "python3");
    const pyArgs = process.platform === "win32" && !process.env.PYTHON ? ["-3", "-c", py, file] : ["-c", py, file];
    const out = execFileSync(pyExe, pyArgs).toString();
    assert.match(out, /^ok 6/);
});

test("Exportar: PDF com páginas e rodapé", () => {
    const path = require("node:path");
    const { buildPdf } = require(path.join(process.env.TEST_BUILD, "export", "pdf.js"));
    const rows = Array.from({ length: 80 }, (_, i) => ({ cells: [`Conta ${i}`, i * 1000, -i], level: i % 2 }));
    const bytes = buildPdf({ title: "Teste", columns: [{ header: ["Conta"], kind: "text" }, { header: ["2026", "jan"], kind: "number" }, { header: ["2026", "fev"], kind: "number" }], rows });
    const s = Buffer.from(bytes).toString("latin1");
    assert.ok(s.startsWith("%PDF-1.4"));
    const n = Number(s.match(/\/Count (\d+)/)[1]);
    assert.ok(n >= 2, "várias páginas");
    assert.ok(s.includes(`P\\341gina ${n} de ${n}`), "rodapé com o total de páginas");
    assert.match(s, /%%EOF$/);
});

test("[8] Mostrar como: % da coluna, % da linha e % do pai", () => {
    const m = build({ years: [2026], months: 2, rows: [["A", (y, mi) => (mi === 0 ? 30 : 60)], ["B", (y, mi) => (mi === 0 ? 70 : 40)]] });
    let t = table(run(m, { mode: "matrix", showAs: "pctCol" }));
    assert.equal(t.rows["A"][t.col("2026/janeiro")], 0.3);
    assert.equal(t.rows["B"][t.col("2026/fevereiro")], 0.4);
    t = table(run(m, { mode: "matrix", showAs: "pctRow" }));
    assert.equal(t.rows["A"][t.col("2026/janeiro")], 0.333);
    const model = run(m, { mode: "matrix", showAs: "pctCol" });
    assert.ok(model.columns.find(c => c.path.join("/") === "2026/janeiro").showAsPercent);
});

test("[16] Acumulado no ano (zera na virada) e média móvel de 3", () => {
    const m = build({ years: [2026, 2025], months: 3, rows: [["R", (y, mi) => (y === 2026 ? 10 : 1) * (mi + 1)]] });
    let t = table(run(m, { columnOrder: "chrono", showAs: "ytd" }));
    assert.deepEqual(t.rows["R"], [1, 3, 6, 10, 30, 60]);
    t = table(run(m, { columnOrder: "chrono", showAs: "mm3" }));
    assert.deepEqual(t.rows["R"], [1, 1.5, 2, 5, 11, 20]);
});

test("[13] Fechar um ano só: 2025 vira uma coluna, 2026 segue por mês", () => {
    const m = build({ years: [2026, 2025], months: 3, rows: [["R", () => 10]] });
    const model = run(m, { columnOrder: "chrono", collapsedYears: [2025], totalColumn: "sum", totalsPosition: "end" });
    const t = table(model);
    assert.deepEqual(t.heads, ["2025", "2026/janeiro", "2026/fevereiro", "2026/março", "Total"]);
    assert.deepEqual(t.rows["R"], [30, 10, 10, 10, 60]);
    assert.deepEqual(model.collapsedYears, [2025]);
});

test("[14] Cenários: ΔPL e ΔPL % ao lado do Realizado; ΔPY contra o ano anterior", () => {
    const m = build({ years: [2026, 2025], months: 1, measures: [{ n: "Real" }, { n: "Orçado" }],
        rows: [["Receita", (y, mi, k) => (k === 0 ? (y === 2026 ? 120 : 100) : 110)]] });
    const model = run(m, { columnOrder: "chrono", scenarios: { ac: "Real", pl: "Orçado", py: true } });
    const t = table(model);
    assert.ok(t.heads.includes("2026/janeiro/ΔPL"), t.heads.join(" | "));
    assert.equal(t.rows["Receita"][t.col("2026/janeiro/ΔPL")], 10);
    assert.equal(t.rows["Receita"][t.col("2026/janeiro/ΔPL %")], 0.091);
    assert.equal(t.rows["Receita"][t.col("2026/janeiro/ΔPY")], 20);
    assert.equal(t.rows["Receita"][t.col("2026/janeiro/ΔPY %")], 0.2);
    assert.equal(model.columns.find(c => c.path.join("/") === "2026/janeiro/Real").scenario, "ac");
    const per = t.heads.filter(h => h.startsWith("2026/janeiro/"));
    assert.deepEqual(per, ["2026/janeiro/Real", "2026/janeiro/Orçado", "2026/janeiro/ΔPL", "2026/janeiro/ΔPL %", "2026/janeiro/ΔPY", "2026/janeiro/ΔPY %"]);
});

test("[11] Faixa neutra: variação pequena fica neutra", () => {
    const m = build({ years: [2026], months: 2, rows: [["R", (y, mi) => (mi === 0 ? 100 : 101)], ["S", (y, mi) => (mi === 0 ? 100 : 150)]] });
    const an = { vertical: false, verticalBase: "", horizontal: true, horizontalMode: "previous", yoy: false, display: "columns", decimals: 1 };
    const model = run(m, { analysis: an, neutralBand: 2 });
    const ci = model.columns.findIndex(c => c.path.join("/") === "2026/fevereiro/AH %");
    assert.equal(model.rows.find(r => r.label === "R").cells[ci].neutral, true);
    assert.ok(!model.rows.find(r => r.label === "S").cells[ci].neutral);
});

test("Subtotais de linha desligados: grupos recebem a soma das contas", () => {
    // Igual à DRE com 'Subtotais de linha' desligado: só as contas (2º nível) têm valor.
    const m = build({ rows: [["x", () => 0]] });
    const nCols = 6; // 2026 jan-mar + 2025 jan-mar
    const leaf = (l, base) => ({ level: 1, value: l, levelValues: [{ value: l }],
        values: Object.fromEntries(Array.from({ length: nCols }, (_, i) => [i, { value: base + i, valueSourceIndex: 0 }])) });
    m.rows = {
        levels: [{ sources: [{ displayName: "Linhas_DRE" }] }, { sources: [{ displayName: "DRE_ContaContabil" }] }],
        root: { children: [
            { level: 0, value: "Receita Líquida", levelValues: [{ value: "Receita Líquida" }], children: [leaf("(+) Cartão", 100), leaf("(+) Dinheiro", 10)] },
            { level: 0, value: "(-) Deduções", levelValues: [{ value: "(-) Deduções" }], children: [leaf("(-) Impostos", -20)] }
        ] }
    };
    const model = run(m, { totalColumn: "none" });
    assert.equal(model.rowSubtotalsMissing, true);
    const t = table(model);
    assert.equal(t.rows["Receita Líquida"][t.col("2026/janeiro")], 110);
    assert.equal(t.rows["(-) Deduções"][t.col("2026/janeiro")], -20);
    assert.equal(t.rows["(+) Cartão"][t.col("2026/janeiro")], 100);
});

test("Subtotais de linha chegando: não soma por cima do valor da medida", () => {
    const m = build({ rows: [["x", () => 0]] });
    const vals = v => Object.fromEntries(Array.from({ length: 6 }, (_, i) => [i, { value: v, valueSourceIndex: 0 }]));
    m.rows = {
        levels: [{ sources: [{ displayName: "Grupo" }] }, { sources: [{ displayName: "Conta" }] }],
        root: { children: [
            { level: 0, value: "EBITDA", levelValues: [{ value: "EBITDA" }], values: vals(999), children: [
                { level: 1, value: "a", levelValues: [{ value: "a" }], values: vals(1) }] },
            { level: 0, value: "Grupo sem valor", levelValues: [{ value: "Grupo sem valor" }], children: [
                { level: 1, value: "b", levelValues: [{ value: "b" }], values: vals(5) }] }
        ] }
    };
    const model = run(m, { totalColumn: "none" });
    assert.ok(!model.rowSubtotalsMissing);
    const t = table(model);
    assert.equal(t.rows["EBITDA"][t.col("2026/janeiro")], 999);
});

test("Data em Colunas com um dia por mês: cabeçalho vira Ano › Mês", () => {
    const m = build({ rows: [["Receita", () => 10]] });
    const dates = ["2026-01-01", "2026-02-01", "2026-03-01"].map(d => new Date(d + "T12:00:00"));
    m.columns = { levels: [{ sources: [{ displayName: "Date" }] }], root: { children: dates.map(d => ({ level: 0, value: d, levelValues: [{ value: d }] })) } };
    m.rows.root.children[0].values = Object.fromEntries(dates.map((_, i) => [i, { value: 10 * (i + 1), valueSourceIndex: 0 }]));
    const t = table(run(m, { totalColumn: "none" }));
    assert.deepEqual(t.heads, ["2026/janeiro", "2026/fevereiro", "2026/março"]);
    assert.equal(t.rows["Receita"][t.col("2026/fevereiro")], 20);
});

test("Nome do mês no cabeçalho: completo, 3 letras, com ano e número", () => {
    const m = build({ years: [2026], rows: [["Receita", () => 10]] });
    const heads = opts => run(m, { totalColumn: "none", monthLabel: opts }).headerRows.map(r => r.map(c => c.label));
    assert.deepEqual(heads(undefined)[1], ["janeiro", "fevereiro", "março"]);
    assert.deepEqual(heads({ style: "short", capitalize: false })[1], ["jan", "fev", "mar"]);
    assert.deepEqual(heads({ style: "short", capitalize: true })[1], ["Jan", "Fev", "Mar"]);
    assert.deepEqual(heads({ style: "shortYear", capitalize: false })[1], ["jan/26", "fev/26", "mar/26"]);
    assert.deepEqual(heads({ style: "number", capitalize: false })[1], ["01", "02", "03"]);
    assert.deepEqual(heads({ style: "full", capitalize: true })[1], ["Janeiro", "Fevereiro", "Março"]);
    assert.deepEqual(heads({ style: "short", capitalize: false })[0], ["2026"]);
});

test("Recuo em px na linha: gravado no spec (0 a 300)", () => {
    const { normalizeSpec } = require(require("node:path").join(process.env.TEST_BUILD, "engine", "specStore.js"));
    const spec = normalizeSpec({ rows: { "n:Receita": { style: { preset: "normal", indentPx: 12.4 } }, "n:Outra": { style: { preset: "normal", indentPx: 999 } } } }).spec;
    const s = JSON.stringify(spec);
    assert.ok(s.includes('"indentPx":12'), s);
    assert.ok(s.includes('"indentPx":300'), s);
});

test("Medida de texto com Data em Colunas: texto fica no mês certo", () => {
    const m = build({ rows: [["Status", () => null]] });
    const dates = ["2026-01-05", "2026-01-20", "2026-02-03"].map(d => new Date(d + "T12:00:00"));
    m.columns = { levels: [{ sources: [{ displayName: "Date" }] }], root: { children: dates.map(d => ({ level: 0, value: d, levelValues: [{ value: d }] })) } };
    m.rows.root.children[0].values = { 0: { value: "Aberto", valueSourceIndex: 0 }, 2: { value: "Pago", valueSourceIndex: 0 } };
    const model = run(m, { totalColumn: "none" });
    const heads = model.columns.map(c => c.path.join("/"));
    const row = model.rows.find(r => r.label === "Status");
    assert.equal(row.cells[heads.indexOf("2026/janeiro")].text, "Aberto");
    assert.equal(row.cells[heads.indexOf("2026/fevereiro")].text, "Pago");
});

test("Medida de texto com colunas agrupadas por ano: texto fica no ano certo", () => {
    const m = build({ years: [2026, 2025], rows: [["Status", () => null]] });
    // colunas: 2026 jan-mar (0..2), 2025 jan-mar (3..5)
    m.rows.root.children[0].values = { 1: { value: "A26", valueSourceIndex: 0 }, 4: { value: "A25", valueSourceIndex: 0 } };
    const model = run(m, { totalColumn: "none", groupYears: true });
    const heads = model.columns.map(c => c.path.join("/"));
    const row = model.rows.find(r => r.label === "Status");
    assert.equal(row.cells[heads.indexOf("2026")].text, "A26");
    assert.equal(row.cells[heads.indexOf("2025")].text, "A25");
});

test("Calendário em outros idiomas: meses em inglês, espanhol, francês, alemão e italiano", () => {
    const { parsePeriod } = require(require("node:path").join(process.env.TEST_BUILD, "engine", "periods.js"));
    const casos = [
        [["2026", "January"], 0], [["2026", "Sept"], 8], [["2026", "December"], 11],
        [["2026", "enero"], 0], [["2026", "septiembre"], 8], [["2026", "février"], 1],
        [["2026", "juillet"], 6], [["2026", "août"], 7], [["2026", "März"], 2],
        [["2026", "Oktober"], 9], [["2026", "maggio"], 4], [["2026", "Qtr 1", "January"], 0],
        [["Okt-26"], 9], [["2026", "setembro"], 8]
    ];
    for (const [parts, mes] of casos) {
        const r = parsePeriod(parts);
        assert.equal(r.month, mes, parts.join(" › "));
        assert.equal(r.year, 2026, parts.join(" › "));
    }
    assert.equal(parsePeriod(["Outros"]).month, undefined);
});

test("Linha informativa (ponto de equilíbrio) não entra no intervalo das contas de baixo", () => {
    const m = build({ years: [2026], months: 1, rows: [["Receita", () => 100], ["Despesa", () => -60]] });
    const spec = (informative) => ({
        rows: {
            pe: { kind: "calculated", label: "Ponto de equilibrio", formula: "[Receita]*2", ...(informative ? { informative: true } : {}) },
            res: { kind: "calculated", label: "Resultado", formula: "SUM([R1]:[R2])" }
        },
        order: ["n:Receita", "pe", "n:Despesa", "res"]
    });
    const com = table(run(m, { totalColumn: "none" }, spec(false)));
    const sem = table(run(m, { totalColumn: "none" }, spec(true)));
    assert.equal(com.rows["Resultado"][0], 240);
    assert.equal(sem.rows["Resultado"][0], 40);
    assert.equal(sem.rows["Ponto de equilibrio"][0], 200);
});

test("AH: janeiro/2026 compara com dezembro/2025 (anos decrescentes e 2025 fora do filtro do visual)", () => {
    const m = build({ years: [2026, 2025], monthsOf: y => (y === 2026 ? MES.slice(0, 2) : MES), rows: [["R", (y, mi) => (y === 2026 ? 120 + mi : 100 + mi * 0)]] });
    const an = { vertical: false, verticalBase: "", horizontal: true, horizontalMode: "previous", yoy: false, display: "columns", decimals: 1 };
    for (const visiblePeriods of [null, ["2026 › janeiro", "2026 › fevereiro"]]) {
        const model = run(m, { analysis: an, totalColumn: "none", visiblePeriods });
        const ci = model.columns.findIndex(c => c.path.join("/") === "2026/janeiro/AH %");
        assert.ok(ci >= 0, model.columns.map(c => c.path.join("/")).join(" | "));
        assert.equal(Math.round(model.rows.find(r => r.label === "R").cells[ci].display * 1000) / 1000, 0.2);
    }
});

test("AH com a medida 'mês anterior': jan/2026 compara com dez/2025 mesmo sem 2025 nos dados", () => {
    const m = build({ years: [2026], months: 2, measures: [{ n: "Realizado" }, { n: "Anterior" }],
        rows: [["R", (y, mi, k) => (k === 0 ? 120 + mi * 30 : mi === 0 ? 100 : 120)]] });
    m.valueSources[1].roles = { prevPeriod: true };
    const an = { vertical: false, verticalBase: "", horizontal: true, horizontalMode: "previous", yoy: false, display: "columns", decimals: 1 };
    const spec = { rows: { dobro: { kind: "calculated", label: "Dobro", formula: "[R]*2" } }, order: [] };
    const model = run(m, { analysis: an, totalColumn: "sum" }, spec);
    const heads = model.columns.map(c => c.path.join("/"));
    assert.ok(!heads.some(h => h.includes("dezembro") || h.includes("Anterior")), heads.join(" | "));
    const ahJan = heads.findIndex(h => h.startsWith("2026/janeiro") && h.endsWith("AH %"));
    assert.ok(ahJan >= 0, heads.join(" | "));
    const val = (label, ci) => Math.round(model.rows.find(r => r.label === label).cells[ci].display * 1000) / 1000;
    assert.equal(val("R", ahJan), 0.2);
    assert.equal(val("Dobro", ahJan), 0.2);
    const tot = heads.findIndex(h => h.includes("Total"));
    assert.equal(model.rows.find(r => r.label === "R").cells[tot].display, 270);
});

test("Aparência da barra e do visual é salva no modelo e limpa valores inválidos", () => {
    const { normalizeSpec } = require(require("node:path").join(process.env.TEST_BUILD, "engine", "specStore.js"));
    const theme = { bar: { color: "navy", shape: "round", background: "#ff0000", backgroundTransparency: 150, borderWidth: 2, radius: 8, buttonText: "red" },
        frame: { background: "#000", backgroundTransparency: 40, borderWidth: 1, borderColor: "#333333", radius: 12 } };
    const t = normalizeSpec({ theme }).spec.theme;
    assert.deepEqual(t.bar, { color: "navy", shape: "round", background: "#ff0000", backgroundTransparency: 100, borderWidth: 2, radius: 8 });
    assert.deepEqual(t.frame, { background: "#000", backgroundTransparency: 40, borderColor: "#333333", borderWidth: 1, radius: 12 });
    assert.equal(normalizeSpec({ theme: { bar: { color: "roxo" } } }).spec.theme.bar, undefined);
});

// DRE com totais "(=)" vindos dos dados: Receita Líquida, Lucro Bruto e EBITDA em cascata.
const dreCascata = (dedPositiva = false) => {
    const rb = [1000, 1100, 1200], ded = [-100, -110, -120], cmv = [-400, -420, -450], desp = [-200, -210, -205];
    const dedDado = dedPositiva ? ded.map(x => -x) : ded;
    const rl = rb.map((x, i) => x + ded[i]);
    const lb = rl.map((x, i) => x + cmv[i]);
    const eb = lb.map((x, i) => x + desp[i]);
    const linhas = [["Receita Bruta", rb], ["Deduções", dedDado], ["Receita Líquida", rl], ["CMV", cmv], ["Lucro Bruto", lb], ["Despesas", desp], ["EBITDA", eb]];
    return build({ years: [2026], months: 3, rows: linhas.map(([l, a]) => [l, (y, mi) => a[mi]]) });
};

test("Valor trocado recalcula todos os totais abaixo (cascata e deduções positivas)", () => {
    for (const pos of [false, true]) {
        const m = dreCascata(pos);
        const base = run(m);
        const col = base.columns.find(c => c.kind === "data");
        const rb = base.rows.find(r => r.label === "Receita Bruta");
        const t = table(run(m, {}, { adjustments: [{ id: "a", rowId: rb.id, columnId: col.id, kind: "add", value: 500 }] })).rows;
        assert.equal(t["Receita Líquida"][0], 1400);
        assert.equal(t["Lucro Bruto"][0], 1000);
        assert.equal(t["EBITDA"][0], 800);
    }
});

test("Linha nova sem fórmula aceita provisão e entra nos totais abaixo", () => {
    const m = dreCascata();
    const base = run(m);
    const order = base.rows.map(r => r.id);
    order.splice(order.indexOf(base.rows.find(r => r.label === "CMV").id) + 1, 0, "calc1");
    const cols = base.columns.filter(c => c.kind === "data");
    const spec = {
        order,
        rows: { calc1: { id: "calc1", kind: "calculated", label: "Provisão 13º", formula: "", code: "F1" } },
        adjustments: cols.map((c, i) => ({ id: "x" + i, rowId: "calc1", columnId: c.id, kind: "add", value: -30 }))
    };
    const out = run(m, {}, spec);
    const t = table(out).rows;
    assert.deepEqual(t["Provisão 13º"], [-30, -30, -30]);
    assert.deepEqual(t["Lucro Bruto"], [470, 540, 600]);
    assert.deepEqual(t["EBITDA"], [270, 330, 395]);
    assert.deepEqual(t["Receita Líquida"], [900, 990, 1080]);
    assert.ok(out.rows.find(r => r.id === "calc1").cells.every(c => c.adjusted));
    // Agrupado em ano, a provisão soma os meses.
    const ano = table(run(m, { groupYears: true }, spec)).rows;
    assert.deepEqual(ano["Provisão 13º"], [-90]);
    assert.deepEqual(ano["EBITDA"], [995]);
    // Só informativa: aparece, mas não mexe nos totais.
    spec.rows.calc1.informative = true;
    assert.deepEqual(table(run(m, {}, spec)).rows["EBITDA"], [300, 360, 425]);
});

test("Modelo salvo ilegível: abre vazio e devolve o erro (o visual guarda cópia antes de salvar)", () => {
    const { parseSpecText } = require(require("node:path").join(process.env.TEST_BUILD, "engine", "specStore.js"));
    const r = parseSpecText('{"rows": {"a": ');
    assert.equal(r.errors.length, 1);
    assert.deepEqual(r.spec.adjustments, []);
    assert.equal(parseSpecText("").errors.length, 0);
});

test("Fórmulas: soma, divisão por zero e referência circular", () => {
    const m = build({ years: [2026], months: 2, rows: [["Receita", () => 100], ["Custo", () => -40]] });
    const base = run(m);
    const order = [...base.rows.map(r => r.id), "f1", "f2", "f3"];
    const rows = {
        f1: { id: "f1", kind: "calculated", label: "Lucro", formula: "[Receita]+[Custo]", code: "F1" },
        f2: { id: "f2", kind: "calculated", label: "Div", formula: "[Receita]/0", code: "F2" },
        f3: { id: "f3", kind: "calculated", label: "Circ", formula: "[F3]+1", code: "F3" }
    };
    const out = run(m, {}, { order, rows });
    const cell = id => out.rows.find(r => r.id === id).cells[0];
    assert.equal(cell("f1").display, 60);
    assert.equal(cell("f2").error, "#DIV/0!");
    assert.equal(cell("f3").error, "#CIRC!");
});

test("Provisão em conta com sinal invertido na exibição: valor salvo no sinal do dado", () => {
    const m = build({ years: [2026], months: 2, rows: [["Receita", () => 100], ["Custo", () => -40], ["Lucro", () => 60]] });
    const base = run(m);
    const custo = base.rows.find(r => r.label === "Custo");
    const col = base.columns.find(c => c.kind === "data");
    const spec = { rows: { [custo.id]: { id: custo.id, kind: "native", style: { signFlip: "display" } } },
        adjustments: [{ id: "a", rowId: custo.id, columnId: col.id, kind: "add", value: -10 }] };
    const t = table(run(m, {}, spec)).rows;
    assert.equal(t["Custo"][0], 50);
    assert.equal(t["Lucro"][0], 50);
});

test("Duas contas com os mesmos números não viram 'total' uma da outra", () => {
    const m = build({ years: [2026], months: 3, rows: [["A", (y, mi) => [10, 20, 30][mi]], ["B", (y, mi) => [10, 20, 30][mi]], ["C", () => 5]] });
    const base = run(m);
    assert.deepEqual(base.totalizers, []);
    const a = base.rows.find(r => r.label === "A");
    const t = table(run(m, {}, { adjustments: [{ id: "a", rowId: a.id, columnId: base.columns[0].id, kind: "add", value: 100 }] })).rows;
    assert.deepEqual(t["B"], [10, 20, 30]);
});

test("Um período só: totais com nome de total recebem a cascata", () => {
    const linhas = [["Receita Bruta", 1000], ["Deduções", -100], ["Receita Líquida", 900], ["CMV", -400], ["Lucro Bruto", 500]];
    const m = build({ years: [2026], months: 1, rows: linhas.map(([l, v]) => [l, () => v]) });
    const base = run(m);
    const rb = base.rows.find(r => r.label === "Receita Bruta");
    const t = table(run(m, {}, { adjustments: [{ id: "a", rowId: rb.id, columnId: base.columns[0].id, kind: "add", value: 50 }] })).rows;
    assert.deepEqual(t["Receita Líquida"], [950]);
    assert.deepEqual(t["Lucro Bruto"], [550]);
});

test("Ordem com id repetido não duplica a linha", () => {
    const m = build({ years: [2026], months: 2, rows: [["A", () => 1], ["B", () => 2]] });
    const ids = run(m).rows.map(r => r.id);
    const out = run(m, {}, { order: [ids[0], ids[0], "c1", "c1", ids[1]], rows: { c1: { id: "c1", kind: "calculated", label: "X", formula: "[A]+[B]" } } });
    assert.deepEqual(out.rows.map(r => r.label), ["A", "X", "B"]);
});

test("Fórmulas no padrão brasileiro: vírgula decimal, ';' e funções em português", () => {
    const m = build({ years: [2026], months: 2, rows: [["Receita", () => 100], ["Custo", () => -40]] });
    const base = run(m);
    const casos = [
        ["[Receita]*1,5", 150], ["MAX(1,5)", 5], ["SE([Receita]>50;1,5;0)", 1.5], ["SOMA([Receita];[Custo])", 60],
        ["MÉDIA([Receita];[Custo])", 30], ["ARRED(2,567;2)", 2.57], ["SEERRO(1/0;9)", 9],
        ["SE(OU([Receita]<0;NÃO([Custo]>0));1;0)", 1], ["DIVIDIR([Receita];0;-1)", -1], ["IF([Receita]>50,1,2)", 1]
    ];
    const order = base.rows.map(r => r.id);
    const rows = {};
    casos.forEach(([f], i) => { order.push("f" + i); rows["f" + i] = { id: "f" + i, kind: "calculated", label: "F" + i, formula: f, code: "F" + (i + 1) }; });
    const out = run(m, {}, { order, rows });
    casos.forEach(([f, esperado], i) => assert.equal(out.rows.find(r => r.id === "f" + i).cells[0].display, esperado, f));
    const { validateFormula } = require(require("node:path").join(process.env.TEST_BUILD, "engine", "formulaParser.js"));
    assert.match(validateFormula('"texto"'), /aspas/);
});

test("Conta criada dentro de outra: aparece como filha e soma na mãe, na macro e no total", () => {
    const L = [["1 - ENTRADAS", [1000, 1000, 1000]], ["4 - SAÍDAS", null], ["4.1 - IMPOSTOS", [-100, -100, -100]], ["4.2 - DESPESAS FINANCEIRAS", null],
        ["4.2.01 - Tarifas", [-10, -20, -30]], ["4.2.02 - IOF", [-1, -2, -3]], ["(=) SALDO DE CAIXA", [889, 878, 867]]];
    const m = build({ years: [2026], months: 3, rows: L.map(([l, a]) => [l, (y, mi) => (a ? a[mi] : null)]) });
    const opts = { codeHierarchy: true };
    const base = run(m, opts);
    const mae = base.rows.find(r => r.label.startsWith("4.2 -"));
    const order = base.rows.map(r => r.id);
    order.splice(order.indexOf(base.rows.find(r => r.label.startsWith("4.2.02")).id) + 1, 0, "c1");
    const rows = { c1: { id: "c1", kind: "calculated", label: "4.2.03 - Juros", formula: "", parentId: mae.id } };
    const vazio = run(m, opts, { order, rows }).rows.find(r => r.id === "c1");
    assert.equal(vazio.parentId, mae.id);
    assert.equal(vazio.depth, mae.depth + 1);
    const adjustments = base.columns.filter(c => c.kind === "data").map((c, i) => ({ id: "a" + i, rowId: "c1", columnId: c.id, kind: "add", value: -50 }));
    const out = run(m, opts, { order, rows, adjustments });
    const t = table(out).rows;
    assert.ok(out.rows.find(r => r.id === mae.id).hasChildren);
    assert.deepEqual(t["4.2 - DESPESAS FINANCEIRAS"], [-61, -72, -83]);
    assert.deepEqual(t["4 - SAÍDAS"], [-161, -172, -183]);
    assert.deepEqual(t["(=) SALDO DE CAIXA"], [839, 828, 817]);
});

test("Filtro de período digitado: anos, meses, trimestre, semestre e intervalo entre anos", () => {
    const { parsePeriodText } = require(require("node:path").join(process.env.TEST_BUILD, "engine", "periods.js"));
    const P = [];
    for (const y of [2024, 2025, 2026]) for (let m = 0; m < 12; m++) if (!(y === 2026 && m > 5)) P.push({ key: `${y} › ${m}`, year: y, month: m });
    const r = t => parsePeriodText(t, P);
    assert.deepEqual(r("2026"), { years: [2026], months: [] });
    assert.deepEqual(r("2024 a 2026"), { years: [2026, 2025, 2024], months: [] });
    assert.deepEqual(r("março de 2026"), { years: [2026], months: [2] });
    assert.deepEqual(r("03/2026"), { years: [2026], months: [2] });
    assert.deepEqual(r("jan-jun 2026"), { years: [2026], months: [0, 1, 2, 3, 4, 5] });
    assert.deepEqual(r("jan, mar 2026"), { years: [2026], months: [0, 2] });
    assert.deepEqual(r("1T2026"), { years: [2026], months: [0, 1, 2] });
    assert.deepEqual(r("2º semestre 2025"), { years: [2025], months: [6, 7, 8, 9, 10, 11] });
    assert.deepEqual(r("nov/2025 a fev/2026").keys, ["2025 › 10", "2025 › 11", "2026 › 0", "2026 › 1"]);
    assert.deepEqual(r("todos"), { years: [], months: [] });
    assert.equal(r("xyz"), null);
    assert.equal(r("mar/2027"), null);
});

const dfc = () => {
    const rec = [1000, 1100, 1200], desp = [-600, -650, -700], imp = [-100, -110, -120], nop = [-50, 30, -40];
    const mes = rec.map((x, i) => x + desp[i] + imp[i] + nop[i]);
    const ini = [500], acu = [];
    mes.forEach((v, i) => { if (i > 0) ini[i] = acu[i - 1]; acu[i] = ini[i] + v; });
    const L = [["SALDO DE CAIXA INICIAL", ini], ["1 - RECEBIMENTOS OPERACIONAIS", rec], ["2 - DESPESAS", desp], ["4 - IMPOSTOS", imp], ["7 - CAIXA NAO OPERACIONAL", nop],
        ["(=) SALDO DE CAIXA DO MÊS", mes], ["(+/-) AJUSTE DE CONCILIAÇÃO", [0, 0, 0]], ["(=) SALDO DE CAIXA ACUMULADO", acu]];
    return build({ years: [2026], months: 3, rows: L.map(([l, a]) => [l, (y, mi) => a[mi]]) });
};

test("DFC: saldo do mês sem o saldo inicial, acumulado e saldo inicial do mês seguinte recebem a provisão", () => {
    const m = dfc();
    const base = run(m);
    const id = l => base.rows.find(r => r.label === l).id;
    assert.ok(base.totalizers.some(t => t.id === id("(=) SALDO DE CAIXA DO MÊS") && !t.sources.includes(id("SALDO DE CAIXA INICIAL"))));
    const cols = base.columns.filter(c => c.kind === "data");
    const t = table(run(m, {}, { adjustments: [{ id: "a", rowId: id("2 - DESPESAS"), columnId: cols[0].id, kind: "add", value: -100 }] })).rows;
    assert.deepEqual(t["(=) SALDO DE CAIXA DO MÊS"], [150, 370, 340]);
    assert.deepEqual(t["(=) SALDO DE CAIXA ACUMULADO"], [650, 1020, 1360]);
    assert.deepEqual(t["SALDO DE CAIXA INICIAL"], [500, 650, 1020]);
});

test("Provisão em linha com fórmula soma por cima do resultado e chega nos totais (trocar valor é ignorado)", () => {
    const m = dfc();
    const base = run(m);
    const id = l => base.rows.find(r => r.label === l).id;
    const cols = base.columns.filter(c => c.kind === "data");
    const order = base.rows.map(r => r.id);
    order.splice(order.indexOf(id("4 - IMPOSTOS")) + 1, 0, "f1");
    const out = run(m, {}, {
        order,
        rows: { f1: { id: "f1", kind: "calculated", label: "Juros estimados", formula: "[4 - IMPOSTOS]*0,1", code: "F1" } },
        adjustments: [{ id: "b", rowId: "f1", columnId: cols[1].id, kind: "add", value: -20 }, { id: "c", rowId: "f1", columnId: cols[1].id, kind: "set", value: 999 }]
    });
    const t = table(out).rows;
    assert.deepEqual(t["Juros estimados"], [-10, -31, -12]);
    const f1 = out.rows.find(r => r.id === "f1");
    assert.equal(f1.cells[1].adjusted, true);
    assert.equal(f1.cells[1].original, -11);
    assert.deepEqual(t["(=) SALDO DE CAIXA DO MÊS"], [250, 350, 340]);
});

test("Composição do total definida à mão vale no lugar da descoberta automática", () => {
    const m = dfc();
    const base = run(m);
    const id = l => base.rows.find(r => r.label === l).id;
    const cols = base.columns.filter(c => c.kind === "data");
    const totals = { [id("(=) SALDO DE CAIXA DO MÊS")]: { sources: [{ id: id("1 - RECEBIMENTOS OPERACIONAIS"), sign: 1 }, { id: id("2 - DESPESAS"), sign: 1 }] } };
    const out = run(m, {}, { totals, adjustments: [{ id: "d", rowId: id("4 - IMPOSTOS"), columnId: cols[0].id, kind: "add", value: -1000 }, { id: "e", rowId: id("2 - DESPESAS"), columnId: cols[0].id, kind: "add", value: -1 }] });
    assert.ok(out.totalizers.find(t => t.manual));
    assert.deepEqual(table(out).rows["(=) SALDO DE CAIXA DO MÊS"], [249, 370, 340]);
});

test("Linha nova entre dois totais iguais (Resultado Operacional → Resultado Líquido) entra no total de baixo", () => {
    const fat = [2421481, 2085705, 2632195], cus = [-1146355, -698578, -905472], desp = [-1078873, -1091511, -1729336];
    const bru = fat.map((x, i) => x + cus[i]);
    const op = bru.map((x, i) => x + desp[i]);
    const L = [["FATURAMENTO E RECEITAS", fat], ["(-) Custos - MP e Mercadorias", cus], ["(=) Resultado Bruto", bru], ["(-) Despesas Operacionais", desp],
        ["(=) Resultado Operacional", op], ["(=) Resultado Liquido", op]];
    const m = build({ years: [2026], months: 3, rows: L.map(([l, a]) => [l, (y, mi) => a[mi]]) });
    const base = run(m);
    const order = base.rows.map(r => r.id);
    order.splice(order.indexOf(base.rows.find(r => r.label === "(=) Resultado Liquido").id), 0, "calc1");
    const cols = base.columns.filter(c => c.kind === "data");
    const spec = {
        order,
        rows: { calc1: { id: "calc1", kind: "calculated", label: "Nova linha", formula: "", code: "F1" } },
        adjustments: [{ id: "x", rowId: "calc1", columnId: cols[0].id, kind: "add", value: 10000 }]
    };
    const t = table(run(m, {}, spec)).rows;
    assert.deepEqual(t["(=) Resultado Operacional"], op);
    assert.deepEqual(t["(=) Resultado Liquido"], [op[0] + 10000, op[1], op[2]]);
});

test("AV sobre a Receita Líquida por padrão, Bruta quando escolhida, linha pelo nome vence", () => {
    const m = dreCascata();
    const av = (analysis) => {
        const out = run(m, { analysis: { vertical: true, verticalBase: "", horizontal: false, horizontalMode: "previous", yoy: false, display: "below", decimals: 1, ...analysis } });
        return { base: out.avBase, sub: out.rows.find(r => r.label === "CMV").cells[0].sub };
    };
    const net = av({});
    assert.equal(net.base.label, "Receita Líquida");
    assert.equal(net.base.basis, "net");
    assert.match(net.sub, /44,4/); // 400 / 900
    const gross = av({ verticalBasis: "gross" });
    assert.equal(gross.base.label, "Receita Bruta");
    assert.match(gross.sub, /40,0/); // 400 / 1000
    assert.equal(av({ verticalBase: "Lucro Bruto" }).base.basis, "custom");
    // Sem Receita Líquida no plano: usa a primeira conta e avisa.
    const semRL = build({ years: [2026], months: 2, rows: [["FATURAMENTO E RECEITAS", () => 1000], ["Custos", () => -400], ["(=) Resultado Bruto", () => 600]] });
    const o = run(semRL, { analysis: { vertical: true, verticalBase: "", horizontal: false, horizontalMode: "previous", yoy: false, display: "below", decimals: 1 } });
    assert.equal(o.avBase.label, "FATURAMENTO E RECEITAS");
    assert.ok(o.avBase.fallback);
});

test("Receita Líquida sem o nome: o total logo depois das deduções", () => {
    const { findRevenueRows } = require(require("node:path").join(process.env.TEST_BUILD, "engine", "matrixProcessor.js"));
    const r = (label, depth = 0) => ({ label, depth, value: true });
    assert.deepEqual(findRevenueRows([r("Faturamento"), r("(-) Impostos sobre vendas"), r("ICMS", 1), r("(=) Receita Operacional Líquida")]), { gross: 0, net: 3 });
    assert.deepEqual(findRevenueRows([r("Vendas"), r("Deduções"), r("(=) Total")]), { gross: 0, net: 2 });
    assert.deepEqual(findRevenueRows([r("Receita Bruta"), r("Custos")]).net, -1);
});

test("Níveis pelo código com o código escondido: nome sem '1.01 - ', árvore igual", () => {
    const L = [["1 - Ativo Total", 100], ["1.01 - Ativo Circulante", 60], ["1.01.01 - Caixa", 60], ["1.02 - Ativo Não Circulante", 40], ["2 - Passivo Total", 30]];
    const m = build({ years: [2026], months: 1, rows: L.map(([l, v]) => [l, () => v]) });
    const out = run(m, { codeHierarchy: true, hideCodes: true });
    assert.deepEqual(out.rows.map(r => r.label), ["Ativo Total", "Ativo Circulante", "Caixa", "Ativo Não Circulante", "Passivo Total"]);
    assert.deepEqual(out.rows.map(r => r.depth), [0, 1, 2, 1, 0]);
    assert.equal(out.rows[2].parentId, out.rows[1].id);
});

test("Linhas de total (=) já saem em destaque; estilo escolhido e a chave desligada valem mais", () => {
    const m = dreCascata();
    const preset = (opts, spec) => Object.fromEntries(run(m, opts, spec).rows.map(r => [r.label, r.style.preset]));
    const auto = preset();
    assert.equal(auto["CMV"], "normal");
    assert.equal(auto["Lucro Bruto"], "subtotal"); // sem "(=)": reconhecido pelos números
    assert.equal(preset({ highlightTotals: false })["Lucro Bruto"], "normal");
    assert.equal(preset({}, { rows: { "n:Lucro Bruto": { kind: "native", style: { preset: "normal" } } } })["Lucro Bruto"], "normal");
    const { isTotalLabel } = require(require("node:path").join(process.env.TEST_BUILD, "engine", "matrixProcessor.js"));
    for (const s of ["(=) EBITDA", "( = ) Lucro", "= Resultado", "3 - (=) Receita Líquida", "3.1 (=) X"]) assert.ok(isTotalLabel(s), s);
    for (const s of ["Custos", "Meta = 10", "1.01 - Caixa"]) assert.ok(!isTotalLabel(s), s);
});

test("Conta que só repete o próprio nome vira uma linha; se foi editada, diferente ou com irmãs, continua", () => {
    const node = (l, v, kids) => ({ level: 0, value: l, levelValues: [{ value: l }], values: { 0: { value: v, valueSourceIndex: 0 } }, ...(kids ? { children: kids.map(k => ({ ...k, level: 1 })) } : {}) });
    const m = build({ years: [2026], months: 1, rows: [["x", () => 1]] });
    m.rows.levels.push({ sources: [{ displayName: "Sub" }] });
    m.rows.root.children = [node("(=) EBITDA", 50, [node("(=) EBITDA", 50)]), node("Custos", 30, [node("CMV", 30)]), node("Caixa", 9, [node("Caixa", 4), node("Banco", 5)]), node("Outros", 7, [node("", 7)])];
    const nomes = spec => run(m, {}, spec).rows.map(r => `${r.depth}${r.label}${r.hasChildren ? "+" : ""}`);
    const base = nomes({});
    assert.equal(base.filter(x => x.includes("EBITDA")).join(), "0(=) EBITDA");
    assert.equal(base.filter(x => /Custos|CMV/.test(x)).join(), "0Custos+,1CMV");
    assert.equal(base.filter(x => /Caixa|Banco/.test(x)).length, 3);
    assert.ok(base.includes("0Outros"));
    const filho = run(m, {}, {}).rows.length;
    const id = "n:(=) EBITDA › (=) EBITDA";
    assert.equal(run(m, {}, { rows: { [id]: { kind: "native", label: "Meu nome" } } }).rows.length, filho + 1);
});

test("Colunas por ano com filtro de meses: soma só os meses escolhidos (Ano, um ano fechado, YoY e saldo)", () => {
    // 2026: jan 100, fev 200, mar 300 · 2025: jan 10, fev 20, mar 30
    const f = (y, m) => (y === 2026 ? 100 : 10) * (m + 1);
    const m = build({ rows: [["Receita", f]] });
    const jf = ["2026 › janeiro", "2026 › fevereiro"];
    const an = { vertical: false, verticalBase: "", horizontal: false, horizontalMode: "previous", yoy: true, display: "columns", decimals: 1, sameMonths: true };
    const um = run(m, { groupYears: true, visiblePeriods: jf, totalColumn: "none", analysis: an });
    const t = table(um);
    assert.equal(t.rows["Receita"][0], 300);
    assert.equal(um.columns[0].headerNote, "jan–fev");
    assert.equal(t.rows["Receita"][t.heads.findIndex(h => /YoY/.test(h))], 9); // 300 / 30 - 1, os mesmos meses de 2025
    assert.equal(um.filterPeriods.length, 6); // o filtro continua oferecendo os meses
    const dois = table(run(m, { groupYears: true, visiblePeriods: [...jf, "2025 › janeiro", "2025 › fevereiro"], totalColumn: "sum", totalsPosition: "end" }));
    assert.deepEqual(dois.rows["Receita"], [300, 30, 330]);
    const fechado = table(run(m, { collapsedYears: [2026], visiblePeriods: [...jf, "2025 › janeiro", "2025 › fevereiro"], totalColumn: "sum", totalsPosition: "end" }));
    assert.deepEqual(fechado.rows["Receita"], [300, 10, 20, 330]);
    assert.deepEqual(table(run(m, { groupYears: true, visiblePeriods: jf, monthGrouping: "last", totalColumn: "none" })).rows["Receita"], [200]);
    // Sem filtro de mês: ano inteiro, como antes.
    assert.deepEqual(table(run(m, { groupYears: true, visiblePeriods: null, totalColumn: "none" })).rows["Receita"], [600, 60]);
    // Linha com regra "primeiro mês" respeita o filtro.
    const pri = run(m, { groupYears: true, visiblePeriods: ["2026 › fevereiro", "2026 › março"], totalColumn: "none" }, { rows: { a: { kind: "calculated", label: "Ini", formula: "[Receita]", style: { preset: "normal", totalMode: "first" } } }, order: ["n:Receita", "a"] });
    assert.deepEqual(table(pri).rows["Ini"], [200]);
});

// ---- 4.0: projeção, cenários, Total da Matriz, alertas e leituras ----
const ins = require(path.join(process.env.TEST_BUILD, "engine", "insights.js"));
const { normalizeSpec } = require(path.join(process.env.TEST_BUILD, "engine", "specStore.js"));
const dre = () => {
    const b = { rec: (y, m) => (y === 2026 ? 1000 : 800) + m * 10, cus: (y, m) => -((y === 2026 ? 400 : 380) + m * 5), des: () => -100 };
    return [["Receita Líquida", b.rec], ["Custos", b.cus], ["(=) Lucro Bruto", (y, m) => b.rec(y, m) + b.cus(y, m)], ["Despesas", b.des], ["(=) EBITDA", (y, m) => b.rec(y, m) + b.cus(y, m) - 100]];
};
const parcial = { years: [2026, 2025], monthsOf: y => (y === 2026 ? MES.slice(0, 9) : MES), rows: dre() };
const snap = (m, keys, spec = {}) => ins.snapshotOf(run(m, { visiblePeriods: keys, totalColumn: "sum", totalsPosition: "end" }, spec));
const k = (y, ...ms) => ms.map(i => `${y} › ${MES[i]}`);

test("Projeção: completa até dezembro por média, ano anterior e orçado; realizado não muda", () => {
    const m = build(parcial);
    const med = run(m, { projection: "avg3", totalColumn: "none" });
    const t = table(med);
    const col = n => med.columns.findIndex(c => c.path.join("/") === `2026/${n}`);
    assert.equal(t.rows["Receita Líquida"][col("dezembro")], 1070); // média de 1060, 1070, 1080
    assert.equal(t.rows["(=) EBITDA"][col("outubro")], 1070 - 435 - 100);
    assert.equal(t.rows["Receita Líquida"][col("setembro")], 1080);
    assert.equal(med.columns[col("outubro")].headerNote, "proj.");
    assert.equal(med.columns.filter(c => c.projected).length, 3);
    const ant = run(m, { projection: "lastYear", totalColumn: "none" });
    assert.equal(table(ant).rows["Receita Líquida"][ant.columns.findIndex(c => c.path.join("/") === "2026/dezembro")], 910);
    // O ano agrupado soma realizado + projetado e avisa no cabeçalho.
    const ano = run(m, { projection: "avg3", groupYears: true, visiblePeriods: null, totalColumn: "none" });
    assert.equal(table(ano).rows["Receita Líquida"][0], 9 * 1000 + 360 + 3 * 1070);
    assert.match(ano.columns[0].headerNote, /proj/);
    // Orçado já tem os meses futuros nas colunas: o realizado vazio recebe o orçado.
    const pl = build({ years: [2026], measures: [{ n: "Real" }, { n: "Orçado" }], months: 12, rows: [["Receita Líquida", (y, mm, me) => (me ? 50 + mm : mm < 2 ? 10 : null)]] });
    const r = run(pl, { projection: "plan", scenarios: { ac: "Real", pl: "Orçado", showAbs: false, showPct: false }, totalColumn: "none" });
    const real = r.columns.map((c, i) => [c, r.rows[0].cells[i].raw]).filter(([c]) => c.valueSourceIndex === 0).map(x => x[1]);
    assert.deepEqual(real, [10, 10, 52, 53, 54, 55, 56, 57, 58, 59, 60, 61]);
    // Ano fechado: nada a projetar.
    assert.equal(run(build({ ...parcial, monthsOf: () => MES }), { projection: "avg3" }).columns.filter(c => c.projected).length, 0);
});

test("Projeção: saldo inicial e acumulado seguem a conta, não a média", () => {
    const mov = m => 100 + m;
    const fim = m => { let s = 500; for (let i = 0; i <= m; i++) s += mov(i); return s; };
    const m = build({ years: [2026], months: 6, rows: [["Saldo Inicial", (y, i) => (i ? fim(i - 1) : 500)], ["Movimento", (y, i) => mov(i)], ["Saldo Final", (y, i) => fim(i)]] });
    const r = run(m, { projection: "avg3", totalColumn: "none" });
    const t = table(r).rows;
    if ((r.totalizers ?? []).some(x => x.kind === "lag")) for (let i = 6; i < 12; i++) assert.equal(t["Saldo Inicial"][i], t["Saldo Final"][i - 1]);
});

test("Cenários: Base vale em todos; o cenário entra por cima e só nele; a gravação guarda a marca", () => {
    const m = build({ years: [2026], months: 2, rows: dre() });
    const col = "d:2026 › janeiro";
    const id = run(m).columns[0].id;
    const spec = { adjustments: [
        { id: "a", rowId: "n:Despesas", columnId: id, kind: "add", value: -50 },
        { id: "b", rowId: "n:Receita Líquida", columnId: id, kind: "add", value: 200, scenario: "opt" },
        { id: "c", rowId: "n:Receita Líquida", columnId: id, kind: "add", value: -300, scenario: "pes" }] };
    const v = (sim, r) => table(run(m, { simulation: sim }, spec)).rows[r][0];
    assert.equal(col.slice(0, 2), id.slice(0, 2));
    assert.deepEqual([v(undefined, "Receita Líquida"), v("opt", "Receita Líquida"), v("pes", "Receita Líquida")], [1000, 1200, 700]);
    assert.deepEqual([v(undefined, "Despesas"), v("opt", "Despesas")], [-150, -150]);
    assert.equal(v("opt", "(=) EBITDA") - v(undefined, "(=) EBITDA"), 200);
    const s = normalizeSpec({ ...spec, alerts: [{ id: "x", rowId: "n:Despesas", op: "gt", value: 5 }, { rowId: "n:X", op: "zzz", value: 1 }] }).spec;
    assert.deepEqual(s.adjustments.map(a => a.scenario), [undefined, "opt", "pes"]);
    assert.equal(s.alerts.length, 1);
});

test("Matriz: a linha Total não soma as linhas (=); com a opção desligada, soma tudo", () => {
    const m = build({ years: [2026], months: 1, rows: dre() });
    const tot = o => { const r = run(m, { mode: "matrix", showGrandTotal: true, ...o }); return r.rows.find(x => x.id === mpTotal).cells[0].raw; };
    const mpTotal = require(path.join(process.env.TEST_BUILD, "engine", "matrixProcessor.js")).TOTAL_ROW_ID;
    assert.equal(tot({}), 1000 - 400 - 100);
    assert.equal(tot({ totalSkipsTotals: false }), 500 + 600 + 500);
    // Só linhas (=): soma elas mesmas.
    const so = build({ years: [2026], months: 1, rows: [["(=) A", () => 5], ["(=) B", () => 7]] });
    assert.equal(run(so, { mode: "matrix", showGrandTotal: true }).rows.find(x => x.id === mpTotal).cells[0].raw, 12);
});

test("Cascata fecha com os totais; diferença sem explicação vira Outros", () => {
    const m = build(parcial);
    const base = run(m, { totalColumn: "none" });
    const s = snap(m, k(2026, 0, 1, 2));
    const st = ins.buildWaterfall(base.rows, s, base.totalizers ?? [], normalizeSpec({}).spec);
    assert.deepEqual(st.map(x => x.kind), ["delta", "delta", "total", "delta", "total"]);
    st.forEach((x, i) => { if (i && x.kind === "delta") assert.equal(x.from, st[i - 1].to); });
    assert.equal(st[4].to, s.get("n:(=) EBITDA"));
    s.set("n:Custos", s.get("n:Custos") + 90);
    const o = ins.buildWaterfall(base.rows, s, base.totalizers ?? [], normalizeSpec({}).spec);
    assert.equal(o.find(x => x.kind === "other").value, -90);
});

test("Linha calculada e Destaque (EBITDA por fórmula) são totais: não viram conta nem Outros", () => {
    const m = build({ years: [2026, 2025], months: 2, rows: [["Receita Bruta", y => (y === 2026 ? 1000 : 900)], ["Deduções", () => -100], ["Custos", () => -300], ["Despesas", () => -200], ["Financeiro", () => -50]] });
    const calc = (id, formula, preset) => ({ id, kind: "calculated", label: id, formula, style: { preset } });
    const spec = normalizeSpec({ order: ["n:Receita Bruta", "n:Deduções", "RL", "n:Custos", "n:Despesas", "EBITDA", "Lado", "n:Financeiro", "LL"], rows: {
        RL: calc("RL", "[Receita Bruta] + [Deduções]", "subtotal"), EBITDA: calc("EBITDA", "[RL] + [Custos] + [Despesas]", "kpi"),
        Lado: calc("Lado", "[Custos] + [Financeiro]", "normal"), LL: calc("LL", "[EBITDA] + [Financeiro]", "total") } }).spec;
    const r = run(m, { totalColumn: "none" }, spec);
    const sp = (y) => ins.snapshotOf(run(m, { visiblePeriods: k(y, 0, 1), totalColumn: "sum", totalsPosition: "end" }, spec));
    const w = ins.buildWaterfall(r.rows, sp(2026), r.totalizers ?? [], spec);
    assert.deepEqual(w.map(x => `${x.label}:${x.kind}`), ["Receita Bruta:delta", "Deduções:delta", "RL:total", "Custos:delta", "Despesas:delta", "EBITDA:total", "Financeiro:delta", "LL:total"]);
    const b = ins.buildBridge(r.rows, sp(2025), sp(2026), "LL", r.totalizers ?? [], spec, ["a", "b"]);
    assert.deepEqual(b.map(x => x.label), ["a", "Receita Bruta", "b"]);
    const list = ins.compareRows(r.rows, sp(2026), sp(2025), r.totalizers ?? []);
    assert.deepEqual(ins.topChanges(list, 10, r.totalizers ?? []).top.map(x => x.row.label), ["Receita Bruta"]);
    assert.ok(ins.pickCards(r.rows, "", r.totalizers ?? [], ins.revenueRow(r)).some(x => x.label === "EBITDA"));
});

test("Ponte: parte de um período, chega no outro e a soma das barras é a diferença", () => {
    const m = build(parcial);
    const base = run(m, { totalColumn: "none" });
    const [a, b] = [snap(m, k(2025, 0, 1)), snap(m, k(2026, 0, 1))];
    const st = ins.buildBridge(base.rows, a, b, "n:(=) EBITDA", base.totalizers ?? [], normalizeSpec({}).spec, ["2025", "2026"]);
    assert.equal(st[0].value + st.slice(1, -1).reduce((x, y) => x + y.value, 0), st[st.length - 1].value);
    assert.equal(st.find(x => x.label === "Receita Líquida").value, 400);
    assert.ok(!st.some(x => x.kind === "other") && !st.some(x => x.label === "(=) Lucro Bruto"));
    const cmp = ins.compareRows(base.rows, b, a, base.totalizers ?? []);
    const cus = cmp.find(x => x.row.label === "Custos");
    assert.equal(cus.diff, -40); assert.equal(cus.good, false);
    const top = ins.topChanges(cmp, 1, base.totalizers ?? []);
    assert.deepEqual([top.top[0].row.label, top.rest, top.restCount], ["Receita Líquida", -40, 1]);
});

test("Período de comparação: ano anterior, período anterior e meses que faltam", () => {
    const ps = run(build(parcial)).periods;
    assert.deepEqual(ins.referenceKeys("py", ps, k(2026, 0, 1)).keys, k(2025, 0, 1));
    assert.deepEqual(ins.referenceKeys("prev", ps, k(2026, 0, 1)).keys, k(2025, 10, 11));
    assert.deepEqual(ins.referenceKeys("py", ps, k(2025, 0)), { keys: [], missing: 1 });
    assert.equal(ins.describeKeys(ps, k(2026, 0, 1, 2)), "jan a mar/2026");
    assert.equal(ins.describeKeys(ps, k(2025, ...MES.keys())), "2025");
});

test("Contas: busca sem acento abre o grupo, zeradas e pequenas saem, totais ficam", () => {
    const m = build({ years: [2026], months: 1, rows: [["Receita Líquida", () => 1000], ["Doações", () => 0], ["Cópias", () => -4], ["(=) Resultado", () => 996], ["(=) Zerado", () => 0]] });
    const r = run(m, { totalColumn: "none" });
    const nomes = f => ins.filterAccounts(r.rows, { search: "", hideZeros: false, min: 0, ...f }, r.totalizers ?? []).map(x => x.label);
    assert.deepEqual(nomes({ search: "copia" }), ["Cópias"]);
    assert.deepEqual(nomes({ hideZeros: true }), ["Receita Líquida", "Cópias", "(=) Resultado", "(=) Zerado"]);
    assert.deepEqual(nomes({ min: 5 }), ["Receita Líquida", "(=) Resultado", "(=) Zerado"]);
    assert.equal(nomes({}).length, 5);
});

test("Alertas: valor, peso na receita e mudança contra o mês anterior", () => {
    const m = build({ years: [2026], months: 3, rows: [["Receita Líquida", (y, i) => [100, 100, 200][i]], ["Pessoal", (y, i) => [-30, -60, -60][i]]] });
    const r = run(m, { totalColumn: "none" });
    const ev = (op, value) => ins.evaluateAlerts(normalizeSpec({ alerts: [{ id: "a", rowId: "n:Pessoal", op, value }] }).spec, r).map(h => h.columnId);
    const c = r.columns.map(x => x.id);
    assert.deepEqual(ev("lt", -50), [c[1], c[2]]);
    assert.deepEqual(ev("avgt", 40), [c[1]]);
    assert.deepEqual(ev("var", 50), [c[1]]);
    assert.deepEqual(ev("gt", 0), []);
});

test("Cartões e resumo: escolhe receita e totais, ou as contas pedidas", () => {
    const m = build(parcial);
    const r = run(m, { totalColumn: "none" });
    const tots = r.totalizers ?? [];
    assert.deepEqual(ins.pickCards(r.rows, "", tots, ins.revenueRow(r)).map(x => x.label), ["Receita Líquida", "(=) Lucro Bruto", "(=) EBITDA"]);
    assert.deepEqual(ins.pickCards(r.rows, "ebitda; custos", tots).map(x => x.label), ["(=) EBITDA", "Custos"]);
    const list = ins.compareRows(r.rows, snap(m, k(2026, 0)), snap(m, k(2025, 0)), tots);
    const txt = ins.summaryText({ cards: ins.pickCards(r.rows, "", tots, ins.revenueRow(r)), list, tots, cur: "jan/2026", ref: "jan/2025", revenue: ins.revenueRow(r), fmt: n => String(n), alerts: [] });
    assert.match(txt, /Receita Líquida: 1000, alta de 200 \(25,0%\)/);
    assert.match(txt, /EBITDA: 500, alta de 180 \(56,3%\)\. Equivale a 50,0% de Receita Líquida \(antes, 40,0%\)/);
    assert.match(txt, /pesou contra:\n- Custos: 20/);
    assert.ok(!/undefined|NaN/.test(txt));
});

test("Cabeçalho: ano e mês em duas linhas, juntos, só o mês, e o ano volta quando há dois anos", () => {
    const { headerLabels } = require(path.join(process.env.TEST_BUILD, "engine", "periods.js"));
    const s = { style: "short", capitalize: false };
    assert.deepEqual(headerLabels(["2026", "janeiro", "Real"], s, "both"), ["2026", "jan", "Real"]);
    assert.deepEqual(headerLabels(["2026", "janeiro", "Real"], s, "joined"), ["jan/26", "Real"]);
    assert.deepEqual(headerLabels(["2026", "janeiro", "Real"], { style: "full", capitalize: true }, "joined"), ["Janeiro 2026", "Real"]);
    assert.deepEqual(headerLabels(["2026", "jan/26", "Real"], undefined, "month"), ["jan", "Real"]);
    assert.deepEqual(headerLabels(["jan/26", "Real"], undefined, "month"), ["jan", "Real"]);
    assert.deepEqual(headerLabels(["2026", "01"], { style: "number", capitalize: false }, "joined"), ["01/2026"]);
    assert.deepEqual(headerLabels(["2026", "T1", "março"], s, "month"), ["T1", "mar"]);
    assert.deepEqual(headerLabels(["2026", "Total 2026", "AV %"], s, "month"), ["Total 2026", "AV %"]);
    assert.deepEqual(headerLabels(["2026", "Real"], s, "month"), ["2026", "Real"]);
    const m = build({ rows: [["Receita", () => 1]] });
    const um = run(m, { visiblePeriods: k(2026, 0, 1), monthLabel: s, headerPeriod: "month", totalColumn: "sum" });
    assert.equal(um.headerRows.length, 1);
    assert.deepEqual(um.headerRows[0].slice(0, 2).map(h => h.label), ["jan", "fev"]);
    const dois = run(m, { visiblePeriods: null, monthLabel: s, headerPeriod: "month", totalColumn: "none" });
    assert.equal(dois.headerPeriod, "joined");
    assert.equal(new Set(dois.headerRows[0].map(h => h.label)).size, 6);
    assert.equal(run(m, { monthLabel: s, totalColumn: "none" }).headerRows.length, 2);
});
