// Monta um dataView de matriz simulado (Ano › Mês, uma ou mais medidas) e roda o motor.
const path = require("node:path");
const out = process.env.TEST_BUILD;
const mp = require(path.join(out, "engine", "matrixProcessor.js"));
const { normalizeSpec } = require(path.join(out, "engine", "specStore.js"));

const MES = ["janeiro","fevereiro","março","abril","maio","junho","julho","agosto","setembro","outubro","novembro","dezembro"];
const host = { createSelectionIdBuilder: () => ({ withMatrixNode() { return this; }, withMeasure() { return this; }, createSelectionId() { return { getKey: () => "k" + Math.random() }; } }) };

/** years: anos na ordem da consulta; monthsOf(ano) → nomes dos meses; rows: [rótulo, f(ano, mêsIdx, medidaIdx)] */
function build({ years = [2026, 2025], months = 3, monthsOf, measures = [{ n: "Valor" }], rows }) {
    const ms = y => (monthsOf ? monthsOf(y) : MES.slice(0, months));
    const cols = [];
    years.forEach(y => ms(y).forEach(m => measures.forEach((_, k) => cols.push([y, MES.indexOf(m), k]))));
    const multi = measures.length > 1;
    const colRoot = { children: years.map(y => ({ level: 0, value: y, levelValues: [{ value: y }], children: ms(y).map(m => ({ level: 1, value: m, levelValues: [{ value: m }], ...(multi ? { children: measures.map((_, k) => ({ level: 2, levelSourceIndex: k })) } : {}) })) })) };
    const rowNodes = rows.map(([l, f]) => ({ level: 0, value: l, levelValues: [{ value: l }],
        values: Object.fromEntries(cols.map((c, i) => [i, { value: f(c[0], c[1], c[2]), valueSourceIndex: c[2] }]).filter(([, o]) => o.value !== null)) }));
    return {
        valueSources: measures.map(me => ({ displayName: me.n, isMeasure: true, roles: { values: true }, format: me.f })),
        rows: { levels: [{ sources: [{ displayName: "Conta" }] }], root: { children: rowNodes } },
        columns: { levels: [{ sources: [{ displayName: "Ano" }] }, { sources: [{ displayName: "Mês" }] }, ...(multi ? [{ sources: measures.map(m => ({ displayName: m.n, isMeasure: true })) }] : [])], root: colRoot }
    };
}

function run(matrix, opts = {}, spec = {}) {
    return mp.processMatrix({ matrix }, normalizeSpec(spec).spec, host, "pt-BR", { mode: "financial", codeHierarchy: false, columnOrder: "yearsDesc", monthGrouping: "sum", ...opts });
}

/** Tabela simples: { cabeçalhos: [...], linhas: { rótulo: [valores] } } */
function table(model) {
    const heads = model.columns.map(c => c.path.join("/"));
    const rows = {};
    model.rows.forEach(r => (rows[r.label] = r.cells.map(c => (c.display === null || c.display === undefined ? null : Math.round(c.display * 1000) / 1000))));
    return { heads, rows, col: name => heads.indexOf(name) };
}

module.exports = { build, run, table, MES };
