const test = require("node:test");
const assert = require("node:assert/strict");
const { build, run, table, MES } = require("./helpers.cjs");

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
