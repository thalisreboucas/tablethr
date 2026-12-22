// Tela lembrada (sair e voltar) e regressões de tela da 3.5.
import assert from "node:assert/strict";
import { ROWS, cols, launch, open, scenario } from "./lib.mjs";
const browser = await launch();
const W = t => new Promise(r => setTimeout(r, t));
/** O que se vê: textos, botões ligados, campos preenchidos. */
const tela = p => p.evaluate(() => {
    const r = document.getElementById("visual");
    return JSON.stringify({ texto: r.innerText, ligados: [...r.querySelectorAll("button.active, button.on")].map(b => b.textContent), campos: [...r.querySelectorAll("input:not([type=checkbox]), select")].map(i => i.value) });
});
const botao = (p, nome) => p.getByRole("button", { name: nome, exact: true }).click();
const voltar = async (p, patch) => { await p.evaluate(x => window.__reopen(x), patch); await W(400); };
const gravacoes = p => p.evaluate(() => window.__log.filter(l => l[0] === "persist" && l[1].includes("viewMemory")).length);
const conta = (p, nome) => p.locator("tbody tr", { hasText: nome }).first();
const mx = { objects: { layout: { statementType: "matrix" } } };
const casos = [];
const caso = (nome, sc, fn) => casos.push([nome, sc, fn]);
const igual = async (p, patch) => { const a = await tela(p); await voltar(p, patch); assert.equal(await tela(p), a); };

const mexerFinanceiro = async p => {
    for (const b of ["AV %", "s/ Bruta", "x̄ Média", "Acumulado"]) await botao(p, b);
    await conta(p, "Custos").locator(".fs-tree-toggle").click();
    await p.getByRole("button", { name: /Período/ }).click();
    await p.getByText("Últ. trimestre").click();
    await W(100);
};
caso("Financeiro: análises, contas abertas e período voltam", {}, async p => {
    const padrao = await tela(p);
    await mexerFinanceiro(p); await W(700);
    assert.notEqual(await tela(p), padrao);
    await igual(p);
});
caso("Sair na hora (antes de meio segundo) também grava", {}, async p => { await mexerFinanceiro(p); await igual(p); });
caso("Leitor do relatório publicado, trocando de página", { viewMode: 0 }, async p => { await mexerFinanceiro(p); await W(700); await igual(p); });
caso("Só abrir o relatório não grava nada", {}, async p => { await W(900); assert.equal(await gravacoes(p), 0); });
caso("Um clique = uma gravação (sem laço)", {}, async p => { await botao(p, "AV %"); await W(1500); assert.equal(await gravacoes(p), 1); });
caso("Filtros minimizados voltam minimizados", {}, async p => { await p.getByLabel("Minimizar os filtros e opções").click(); await W(700); await igual(p); });
caso("Chave desligada: abre no padrão", { objects: { layout: { rememberView: false } } }, async p => {
    const padrao = await tela(p); await botao(p, "AV %"); await W(700); assert.equal(await gravacoes(p), 0); await voltar(p); assert.equal(await tela(p), padrao);
});
caso("Voltar ao padrão do relatório", {}, async p => {
    const padrao = await tela(p); await mexerFinanceiro(p); await W(700); await voltar(p);
    await p.getByTitle(/Visões salvas: aplicar/).click(); await p.getByText("Voltar ao padrão do relatório").click(); await W(400);
    assert.equal(await tela(p), padrao); await voltar(p); assert.equal(await tela(p), padrao);
});
caso("Período não escolhido passa sozinho para o ano novo", {}, async p => {
    await botao(p, "AV %"); await W(700); await voltar(p, { cols: cols(2025, 2026, 2027) });
    assert.match(await p.locator("thead").innerText(), /2027/);
});
caso("Ano escolhido continua com ano novo nos dados", {}, async p => {
    await botao(p, "2025"); await W(700); await voltar(p, { cols: cols(2025, 2026, 2027) });
    const t = await p.locator("thead").innerText(); assert.match(t, /2025/); assert.doesNotMatch(t, /2027/);
});
caso("Ano lembrado que sumiu dos dados: cai no padrão", {}, async p => {
    await botao(p, "2025"); await W(700); await voltar(p, { cols: cols(2026, 2027) }); assert.match(await p.locator("thead").innerText(), /2027/);
});
caso("Indicador com outra tela aplica a tela dele", {}, async p => {
    const padrao = await tela(p); await mexerFinanceiro(p); await W(5700);
    await p.evaluate(() => window.__setObjects({})); await W(400); assert.equal(await tela(p), padrao);
});
caso("Power BI que não guarda nada não apaga a tela do leitor", { viewMode: 0, ignorePersist: true }, async p => {
    await mexerFinanceiro(p); await W(5700); const a = await tela(p); await p.evaluate(() => window.__refresh()); await W(400); assert.equal(await tela(p), a);
});
caso("Visão padrão: marcar mostra e abre com ela; mexer depois vale mais", {}, async p => {
    await botao(p, "AH %"); await W(700);
    await p.getByTitle(/Visões salvas: aplicar/).click();
    await p.locator(".fs-views-item", { hasText: "Anual" }).getByTitle("Abrir o relatório com esta visão").click(); await W(700);
    await p.locator("tbody").click({ position: { x: 5, y: 5 } }); await W(700);
    await igual(p); assert.match(await p.locator(".fs-views-btn").innerText(), /Anual/);
    await botao(p, "Mês"); await W(700); await igual(p);
});
caso("Matriz: formato, busca, ordenação e grupos voltam", mx, async p => {
    await p.locator("tr.mx-group", { hasText: "Custos" }).click();
    await p.locator(".mx-th-label").nth(1).click();
    await p.getByPlaceholder("Buscar em tudo…").fill("C"); await W(700); await igual(p);
    await p.getByPlaceholder("Buscar em tudo…").fill(""); await p.locator(".mx-tabs button", { hasText: "Tabela" }).click(); await W(700); await igual(p);
});
caso("Matriz do leitor: escala dos números volta", { ...mx, viewMode: 0 }, async p => {
    await p.getByTitle("Opções da tabela").click(); await p.getByRole("button", { name: "Mil (K)" }).click(); await p.keyboard.press("Escape");
    await p.getByTitle("Opções da tabela").click(); await W(700); await igual(p);
});
caso("Balanço: Mês a mês do leitor volta", { viewMode: 0, rowLevels: ["Conta"], rows: [["Ativo Circulante"], ["Passivo Circulante"], ["Patrimônio Líquido"]], measures: [{ name: "Saldo", format: "#,0", gen: "[60,30,30][ri]+ci" }], objects: { layout: { statementType: "balance" } } }, async p => {
    await botao(p, "Mês a mês"); await W(700); await igual(p);
});
// ---- Regressões ----
caso("Filtro da página não fecha as contas que o usuário abriu", {}, async p => {
    await conta(p, "Custos").locator(".fs-tree-toggle").click();
    await p.evaluate(r => window.__data({ rows: r }), ROWS.filter(r => r[0] !== "Deduções")); await W(300);
    assert.match(await p.locator("tbody").innerText(), /CMV/);
});
caso("Atalho de período continua quando chegam dados novos", {}, async p => {
    await p.getByRole("button", { name: /Período/ }).click(); await p.getByText("Últ. trimestre").click(); await W(100);
    await p.evaluate(c => window.__data({ cols: c }), cols(2024, 2025, 2026)); await W(300);
    assert.doesNotMatch(await p.locator("thead").innerText(), /Janeiro/);
});
caso("Dica de ferramenta usa a mesma base da AV %", {}, async p => {
    for (const [b, base] of [["AV %", "Receita Líquida"], ["s/ Bruta", "Receita Bruta"]]) {
        await botao(p, b); await W(200);
        const l = conta(p, "Custos"); const av = (await l.innerText()).match(/-\d+,\d%/)[0];
        await l.locator("td.fs-num").nth(b === "AV %" ? 0 : 2).hover(); await W(100);
        const dica = await p.evaluate(() => window.__tip.find(x => x.displayName.startsWith("% de")));
        assert.ok(dica.displayName.includes(base), dica.displayName); assert.equal(dica.value, av);
    }
});
caso("Redimensionar sem dados não desfaz o que acabou de ser salvo", {}, async p => {
    assert.ok(await p.evaluate(() => { window.__visual.bridge.setAnalysis({ vertical: true }); window.__resizeNoData(); return window.__visual.formattingSettings.analysis.vertical.value; }));
});
caso("Gráfico da Matriz por período com dois anos diz o ano", { objects: { layout: { statementType: "matrix" }, financialSpec: { matrixSpec: JSON.stringify({ view: "both", charts: [{ id: "g", type: "column", byId: "__period" }] }) } } }, async p => {
    await p.locator(".fs-period button", { hasText: "Todos" }).first().click(); await W(400);
    const t = await p.locator("#visual").evaluate(e => [...e.querySelectorAll("svg text")].map(x => x.textContent).join(" "));
    assert.match(t, /jan\/25/); assert.match(t, /jan\/26/);
});

const DRE = [["Receita Bruta", "Vendas"], ["Receita Bruta", "Serviços"], ["(=) Receita Líquida", "(=) Receita Líquida"], ["Custos", "CMV"], ["(=) EBITDA", "(=) EBITDA"]];
const medida = [{ name: "Valor", format: "#,0", gen: "[700,300,1000,-400,600][ri]*(1+ci/10)" }];
const anoVisivel = async p => {
    const r = await p.evaluate(() => {
        const t = [...document.querySelectorAll("#visual thead .fs-super-stick .fs-head-text, #visual thead .mx-th-stick > span")][0].getBoundingClientRect();
        const g = document.querySelector("#visual .fs-grid, #visual .mx-scroll").getBoundingClientRect();
        const a = document.querySelector("#visual tbody td.fs-label, #visual tbody .mx-group-label").getBoundingClientRect();
        return { ini: t.left - a.right, fim: g.right - t.right };
    });
    assert.ok(r.ini >= -4 && r.fim > 0, JSON.stringify(r));
};
for (const [nome, sc] of [["Financeiro", {}], ["Matriz", mx]]) caso(`Ano do cabeçalho sempre à vista ao rolar (${nome})`, { ...sc, rows: DRE, measures: medida }, async p => {
    await anoVisivel(p);
    await p.locator(".fs-grid, .mx-scroll").first().evaluate(e => { e.scrollLeft = 500; }); await W(150);
    await anoVisivel(p);
});
caso("Visual estreito: cabem dois meses inteiros", { rows: DRE, measures: medida, width: 480 }, async p => {
    const n = await p.evaluate(() => { const g = document.querySelector("#visual .fs-grid").getBoundingClientRect(); return [...document.querySelector("#visual tbody tr").querySelectorAll("td.fs-num")].filter(t => t.getBoundingClientRect().right <= g.right + 1).length; });
    assert.ok(n >= 2, `${n} mês(es)`);
});
caso("Matriz: total de uma linha só não abre para repetir o nome; faixa de grupos inteira", { ...mx, rows: DRE.concat(Array.from({ length: 20 }, (_, i) => ["G" + i, "c" + i])), measures: [{ name: "V", format: "#,0", gen: "100+ri" }], height: 400 }, async p => {
    await p.getByRole("button", { name: /Expandir tudo/ }).click(); await W(150);
    assert.equal(await p.locator("tbody tr", { hasText: "(=) EBITDA" }).count(), 1);
    assert.equal(await p.locator("tr.mx-eq").count(), 2);
    assert.equal(await p.locator(".mx-groupbar").evaluate(e => e.scrollHeight > e.clientHeight + 1), false);
});
for (const [nome, sc] of [["Financeiro", {}], ["Matriz", mx]]) caso(`Ano e meses no filtro: colunas por Ano somam só os meses e a escolha não se perde (${nome})`, { ...sc, measures: [{ name: "V", format: "#,0", gen: "100" }] }, async p => {
    const f = p.locator(".fs-period");
    await f.getByRole("button", { name: "Jan", exact: true }).click(); await f.getByRole("button", { name: "Mar", exact: true }).click({ modifiers: ["Shift"] }); await W(100);
    const antes = await p.locator("tbody tr").first().innerText();
    await botao(p, "Ano"); await W(200);
    assert.match(await p.locator("tbody tr").first().innerText(), /\b600\b/); assert.match(await p.locator("thead").innerText(), /jan–mar/);
    await igual(p);
    await botao(p, "Mês"); await W(200); assert.equal(await p.locator("tbody tr").first().innerText(), antes);
});
caso("Sem período escolhido: Ano mostra todos os anos e Mês volta ao mais recente", {}, async p => {
    await botao(p, "Ano"); await W(200); assert.match(await p.locator("thead").innerText(), /2026[\s\S]*2025/);
    await botao(p, "Mês"); await W(200); assert.doesNotMatch(await p.locator("thead").innerText(), /2025/);
});
caso("Balanço Consolidado com todos os anos mostra o mês mais recente", { rowLevels: ["Conta"], rows: [["Ativo Circulante"], ["Passivo Circulante"]], measures: [{ name: "S", format: "#,0", gen: "[100,50][ri]+ci" }], objects: { layout: { statementType: "balance" } } }, async p => {
    await p.locator(".fs-period button", { hasText: "Todos" }).first().click(); await W(200);
    assert.match(await p.locator("#visual").innerText(), /Dezembro\/2026/);
});
caso("AH negativa não sai cortada", {}, async p => {
    await botao(p, "AH %"); await W(200);
    assert.equal(await p.locator("td.fs-col-analysis").evaluateAll(tds => tds.filter(t => t.scrollWidth > t.clientWidth).length), 0);
});
for (const [nome, sc] of Object.entries({ financeiro: {}, estreito: { width: 480 }, editor: { objects: { editor: { openEditor: true } } }, matriz: mx }))
    caso(`Preto e branco (${nome}): só os negativos têm cor`, sc, async p => {
        if (nome === "estreito") await p.locator(".fs-cal-btn").click();
        await W(100);
        const cor = await p.evaluate(() => {
            const o = new Set();
            document.querySelectorAll("#visual *").forEach(e => {
                const s = getComputedStyle(e);
                for (const k of ["color", "backgroundColor", "borderTopColor"]) {
                    const m = (s[k].match(/[\d.]+/g) || []).map(Number), c = m.slice(0, 3);
                    if ((m[3] ?? 1) > 0 && Math.max(...c) - Math.min(...c) > 24 && c.join() !== "192,57,43") o.add(`${k} ${s[k]} .${e.className}`);
                }
            });
            return [...o];
        });
        assert.deepEqual(cor, []);
    });

let falhas = 0;
for (const [nome, sc, fn] of casos) {
    const p = await open(browser, scenario(sc));
    try { await fn(p); assert.deepEqual(p.errs, []); console.log("ok   ", nome); }
    catch (e) { falhas++; console.log("FALHA", nome, "\n     ", String(e.message).slice(0, 900)); }
    await p.close();
}
await browser.close();
console.log(`${casos.length - falhas} de ${casos.length}`);
process.exitCode = falhas ? 1 : 0;
