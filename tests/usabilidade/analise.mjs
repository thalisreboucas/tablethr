// Análise do Financeiro: telas, cartões, projeção, cenários, contas, alertas, provisões e filtro da página.
import assert from "node:assert/strict";
import { cols, launch, open, scenario } from "./lib.mjs";
const browser = await launch();
const W = t => new Promise(r => setTimeout(r, t));
const rows = [["Receita Bruta", "Vendas"], ["Receita Bruta", "Serviços"], ["Deduções", "Impostos"], ["(=) Receita Líquida", "(=) Receita Líquida"], ["Custos", "CMV"], ["Custos", "Frete"], ["Zerada", "Nada"], ["(=) EBITDA", "(=) EBITDA"]];
const V = "((r,c)=>{const g=i=>[800,200,-100,0,-300,-50,0,0][i]*(c<12?1:1.2)+(c%12)*[4,2,-1,0,-2,-1,0,0][i];const s=n=>{let t=0;for(let i=0;i<n;i++)t+=g(i);return t};return r===3||r===7?s(r):g(r)})(ri,ci)";
const base = (e = {}) => ({ rows, cols: cols(2025, 2026).slice(0, 21), measures: [{ name: "Valor", format: "#,0", gen: V }], ...e });
const casos = [];
const caso = (nome, sc, fn) => casos.push([nome, sc, fn]);
const menu = p => p.getByRole("button", { name: /^Análise/ }).click();
const ver = async (p, n) => { await menu(p); await p.locator(".fs-ins-tiles button", { hasText: n }).click(); await p.keyboard.press("Escape"); await W(60); };
const opcao = async (p, rotulo, v) => { await menu(p); await p.locator(".fs-ins-menu").getByLabel(rotulo).selectOption(v); await p.keyboard.press("Escape"); await W(60); };
const celula = (p, conta, i) => p.locator("tbody tr", { hasText: conta }).first().locator("td.fs-num").nth(i).innerText();
const editor = { objects: { editor: { openEditor: true } } };
const m = p => p.locator(".fs-studio-modal");

caso("As seis telas abrem, cada uma com seu conteúdo, e voltam para a tabela", base(), async p => {
    for (const [n, sel] of [["Cascata", ".fs-ins-step.total"], ["Ponte", ".fs-ins-step.up"], ["Comparar", ".fs-ins-table tbody tr"], ["Múltiplos", ".fs-ins-small svg rect"], ["Resumo", ".fs-ins-summary pre"]]) {
        await ver(p, n);
        assert.ok(await p.locator(sel).count(), n);
        assert.equal(await p.locator(".fs-table").count(), 0, `${n}: a tabela saiu`);
    }
    assert.match(await p.locator(".fs-ins-summary pre").innerText(), /Resumo de jan a set\/2026, comparado com jan a set\/2025/);
    await p.getByRole("button", { name: "Voltar à tabela" }).click();
    assert.equal(await p.locator(".fs-table").count(), 1);
});
caso("Tudo em preto, cinza, branco e vermelho", base(), async p => {
    await menu(p); await p.getByLabel(/Cartões no topo/).check();
    for (const n of ["Tabela", "Cascata", "Ponte", "Comparar", "Múltiplos", "Resumo"]) {
        await p.locator(".fs-ins-tiles button", { hasText: n }).click(); await W(80);
        const fora = await p.evaluate(() => {
            const ruim = new Set();
            document.querySelectorAll("#visual *").forEach(e => {
                const s = getComputedStyle(e);
                for (const k of ["color", "backgroundColor", "borderTopColor", "fill", "stroke", "accentColor"]) {
                    const c = /rgba?\((\d+), (\d+), (\d+)(?:, ([\d.]+))?/.exec(s[k]);
                    if (!c || c[4] === "0") continue;
                    const [r, g, b] = [+c[1], +c[2], +c[3]];
                    if (Math.max(r, g, b) - Math.min(r, g, b) > 14 && !(r > g + 40 && r > b + 40)) ruim.add(`${e.className} ${k} ${s[k]}`);
                }
            });
            return [...ruim];
        });
        assert.deepEqual(fora, [], n);
    }
});
caso("Cartões: valor do período, variação e participação; tela lembrada ao voltar", base(), async p => {
    await menu(p); await p.getByLabel(/Cartões no topo/).check(); await p.keyboard.press("Escape");
    assert.deepEqual(await p.locator(".fs-ins-card .fs-ins-card-name").allInnerTexts(), ["Receita Líquida", "EBITDA"]);
    assert.match(await p.locator(".fs-ins-card").nth(1).innerText(), /%[\s\S]*jan a set\/2025[\s\S]*da receita/);
    await ver(p, "Ponte"); await W(800);
    await p.evaluate(() => window.__reopen()); await W(400);
    assert.equal(await p.locator(".fs-ins-card").count(), 2);
    assert.match(await p.locator(".fs-ins-head b").innerText(), /EBITDA: de jan a set\/2025 para jan a set\/2026/);
});
caso("Período livre: digita, compara; texto errado explica o que fazer", base(), async p => {
    await ver(p, "Comparar"); await p.locator(".fs-ins-head").getByLabel("Comparar com").selectOption("free");
    assert.match(await p.locator(".fs-ins-empty").innerText(), /Digite o período/);
    const campo = p.locator(".fs-ins-head").getByLabel("Período de comparação");
    await campo.fill("abacaxi"); await campo.press("Enter"); await W(80);
    assert.match(await p.locator(".fs-ins-empty").innerText(), /Não encontrei/);
    await campo.fill("jan a mar/2025"); await campo.press("Enter"); await W(80);
    assert.match(await p.locator(".fs-ins-head b").innerText(), /jan a mar\/2025/);
    assert.match(await p.locator(".fs-ins-note").innerText(), /tamanhos diferentes/);
    await p.getByLabel(/10 maiores/).check(); await W(60);
    assert.ok(!(await p.locator(".fs-ins-table").innerText()).includes("(=)"), "sem totais nas maiores variações");
});
caso("Real x Orçado aparece quando há medida de orçado", base({ measures: [{ name: "Real", format: "#,0", gen: V }, { name: "Orçado", format: "#,0", gen: `(${V})*0.9` }], objects: { scenarios: { ac: "Real", pl: "Orçado" } } }), async p => {
    await ver(p, "Comparar"); await p.locator(".fs-ins-head").getByLabel("Comparar com").selectOption("plan"); await W(80);
    const l = await p.locator(".fs-ins-table tbody tr", { hasText: "Receita Bruta" }).innerText();
    assert.match(l, /\+11,1%/);
});
caso("Projeção: meses até dezembro, marcados, e o Total acompanha", base(), async p => {
    const antes = await celula(p, "Receita Bruta", -1);
    await opcao(p, "Projeção", "avg3");
    const h = await p.locator("thead").innerText();
    assert.ok(/Dezembro/.test(h) && /proj\./.test(h));
    assert.equal(await p.locator("tbody tr").first().locator("td.fs-projected").count(), 3);
    assert.notEqual(await celula(p, "Receita Bruta", -1), antes);
    await opcao(p, "Projeção", "");
    assert.equal(await celula(p, "Receita Bruta", -1), antes);
});
caso("Célula projetada: clicar e abrir o menu do botão direito não quebra; a projeção chega ao editor", base(), async p => {
    await opcao(p, "Projeção", "lastYear");
    const c = p.locator("tbody tr").first().locator("td.fs-projected").first();
    await c.click(); await c.click({ button: "right" }); await c.hover(); await W(80);
    const b = await celula(p, "Receita Bruta", -1);
    await p.getByRole("button", { name: "Ano", exact: true }).click(); await W(120);
    assert.match(await p.locator("thead").innerText(), /c\/ proj\./);
    await ver(p, "Cascata");
    assert.match(await p.locator(".fs-ins-note").innerText(), /projetados/);
    assert.ok(b);
});
caso("Vários anos na tela: compara o ano mais recente e avisa", base(), async p => {
    await p.locator(".fs-topline").getByRole("button", { name: "Todos", exact: true }).first().click();
    await ver(p, "Comparar");
    assert.match(await p.locator(".fs-ins-head b").innerText(), /jan a set\/2026 x jan a set\/2025/);
    assert.match(await p.locator(".fs-ins-note").innerText(), /mais de um ano/);
});
caso("Contas: busca abre o grupo, zeradas somem e os valores não mudam", base(), async p => {
    const eb = await celula(p, "EBITDA", 0);
    await p.getByRole("button", { name: /⌕/ }).click();
    await p.getByPlaceholder(/energia/).fill("frete"); await W(80);
    const nomes = () => p.locator("tbody .fs-label").allInnerTexts().then(x => x.map(t => t.replace(/[▾▸\s]+/g, " ").trim()).filter(Boolean));
    assert.deepEqual(await nomes(), ["Custos", "Frete"]);
    await p.getByPlaceholder(/energia/).fill(""); await p.getByLabel("Esconder contas zeradas").check(); await W(80);
    const n = await nomes();
    assert.ok(!n.includes("Zerada") && n.includes("(=) EBITDA"));
    assert.equal(await celula(p, "EBITDA", 0), eb);
    await p.getByRole("button", { name: "Mostrar todas as contas" }).click(); await W(80);
    assert.ok((await nomes()).includes("Zerada"));
});
caso("Alerta criado no editor marca a célula e aparece na barra", { ...base(), ...editor }, async p => {
    await m(p).locator("tbody tr", { hasText: "Custos" }).first().locator(".fs-label").click();
    await m(p).locator('[data-sec="row:alerta"] > .fs-sec-head').click();
    await m(p).getByLabel("Limite do alerta").fill("-430"); await m(p).getByRole("button", { name: "Criar alerta" }).click();
    await m(p).getByRole("button", { name: "Salvar", exact: true }).click(); await W(200);
    await m(p).getByRole("button", { name: "Fechar", exact: true }).click(); await W(300);
    const n = await p.locator("td.fs-alert").count();
    assert.ok(n > 0);
    await p.getByRole("button", { name: new RegExp(`${n} alertas?`) }).click();
    await p.locator(".fs-ins-alerts button").first().click(); await W(80);
    assert.equal(await p.locator("tbody tr", { hasText: "EBITDA" }).count(), 0, "mostra só a conta do alerta");
});
caso("Cenário: ajuste no Otimista não muda a Base e dá para trocar na barra", { ...base(), ...editor }, async p => {
    const orig = await m(p).locator("tbody tr", { hasText: "Receita Bruta" }).first().locator("td.fs-num").first().innerText();
    await m(p).locator("tbody tr", { hasText: "Receita Bruta" }).first().locator("td.fs-num").first().click();
    await m(p).locator(".fs-prop", { hasText: "Cenário" }).getByRole("button", { name: "Otimista" }).click();
    await m(p).getByPlaceholder("15.000").fill("500"); await m(p).getByRole("button", { name: "Aplicar", exact: true }).click(); await W(80);
    assert.notEqual(await m(p).locator("tbody tr", { hasText: "Receita Bruta" }).first().locator("td.fs-num").first().innerText(), orig);
    await m(p).getByRole("button", { name: "Salvar", exact: true }).click(); await W(200);
    const s = await p.evaluate(() => JSON.parse(window.__objects().financialSpec.spec));
    assert.deepEqual(s.adjustments.map(a => a.scenario), ["opt"]);
    await m(p).getByRole("button", { name: "Fechar", exact: true }).click(); await W(300);
    await menu(p); await p.locator(".fs-ins-seg").getByRole("button", { name: "Base" }).click(); await W(80);
    const b = await celula(p, "Receita Bruta", 0);
    await p.locator(".fs-ins-seg").getByRole("button", { name: "Otimista" }).click(); await W(80);
    assert.notEqual(await celula(p, "Receita Bruta", 0), b);
});
caso("Lista de provisões copiada em colunas", { ...base(), ...editor }, async p => {
    await p.evaluate(() => { document.execCommand = () => { window.__copia = document.activeElement?.value ?? String(getSelection()); return true; }; Object.defineProperty(navigator, "clipboard", { value: { writeText: t => { window.__copia = t; return Promise.resolve(); } }, configurable: true }); });
    await m(p).locator("tbody tr", { hasText: "Receita Bruta" }).first().locator("td.fs-num").first().click();
    await m(p).getByPlaceholder("15.000").fill("1500"); await m(p).getByPlaceholder(/provisão 13/).fill("bônus"); await m(p).getByRole("button", { name: "Aplicar", exact: true }).click();
    await p.keyboard.press("Escape"); await W(60);
    if (!(await m(p).getByRole("button", { name: "Copiar lista de provisões" }).count())) await m(p).getByRole("button", { name: /limpar|×|Seleção/i }).first().click().catch(() => {});
    await m(p).getByRole("button", { name: "Copiar lista de provisões" }).click(); await W(80);
    const t = await p.evaluate(() => window.__copia);
    assert.match(t, /^Conta\tPeríodo\tTipo\tValor\tCenário\tMotivo\r\nReceita Bruta\t2026 › Janeiro\tValor fixo\t1500\tBase\tbônus$/);
});
const ultimo = p => p.evaluate(() => window.__filters[window.__filters.length - 1]);
caso("Filtro da página: manda Ano e Mês, acompanha a escolha e sai com Todos", base({ colTable: "Calendario", objects: { layout: { pageFilter: true } } }), async p => {
    let f = await ultimo(p);
    assert.equal(f.action, 0); assert.equal(f.f.filterType, 6);
    assert.deepEqual(f.f.target, [{ table: "Calendario", column: "Ano" }, { table: "Calendario", column: "Mês" }]);
    assert.equal(f.f.values.length, 9);
    await p.getByRole("button", { name: "Mar", exact: true }).click(); await W(100);
    f = await ultimo(p);
    assert.deepEqual(f.f.values, [[{ value: 2026 }, { value: "Março" }]]);
    await p.locator(".fs-topline").getByRole("button", { name: "Todos", exact: true }).nth(1).click(); await p.locator(".fs-topline").getByRole("button", { name: "Todos", exact: true }).first().click(); await W(100);
    f = await ultimo(p);
    assert.equal(f.action, 1); assert.equal(f.f, null);
    const n = await p.evaluate(() => window.__filters.length);
    await p.evaluate(() => window.__refresh()); await W(100);
    assert.equal(await p.evaluate(() => window.__filters.length), n, "não repete o mesmo filtro");
});
caso("Filtro da página desligado: nenhum filtro é enviado", base({ colTable: "Calendario" }), async p => {
    await p.getByRole("button", { name: "Mar", exact: true }).click(); await W(100);
    assert.equal(await p.evaluate(() => window.__filters.length), 0);
});
caso("Filtro da página com coluna Data vira intervalo de dias", base({ colTable: "Calendario", dateColumns: true, colLevels: ["Data"], cols: cols(2025, 2026).slice(0, 21).map((_, i) => [{ date: `${2025 + Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, "0")}-01T00:00:00` }]), objects: { layout: { pageFilter: true } } }), async p => {
    const f = await ultimo(p);
    assert.equal(f.f.filterType, 0);
    assert.deepEqual(f.f.conditions.map(c => c.operator), ["GreaterThanOrEqual", "LessThan"]);
    assert.ok(new Date(f.f.conditions[0].value).getFullYear() === 2026 && new Date(f.f.conditions[1].value).getMonth() === 9);
});
caso("Matriz: Total sem as linhas (=) e a opção para somar tudo", base({ cols: cols(2026).slice(0, 1), objects: { layout: { statementType: "matrix" } } }), async p => {
    const total = () => p.locator(".mx-table tfoot tr, .mx-table tr.mx-total").first().innerText();
    const a = await total();
    await p.evaluate(() => window.__setObjects({ layout: { statementType: "matrix" }, totals: { matrixSkipTotals: false } })); await W(200);
    const b = await total();
    assert.match(a, /550/); assert.notEqual(a, b);
});
for (const w of [1000, 480]) caso(`Menu Análise inteiro dentro da tela com ${w}px`, base({ width: w }), async p => {
    if (w < 720) await p.getByRole("button", { name: /Opções/ }).click();
    await menu(p); await W(60);
    const b = await p.locator(".fs-ins-menu").boundingBox(); const v = await p.locator("#visual").boundingBox();
    assert.ok(b.x >= v.x && b.x + b.width <= v.x + v.width + 1, JSON.stringify([b, v]));
});

caso("Cabeçalho das colunas: juntos, só o mês, só o ano e volta; fica gravado", base({ objects: { analysis: { vertical: true, horizontal: true, display: "columns" } } }), async p => {
    const linhas = () => p.locator(".fs-table thead tr").evaluateAll(t => t.map(r => r.innerText.replace(/\s+/g, " ").trim()));
    const abrir = () => p.getByRole("button", { name: /^Cabeçalho/ }).click();
    const n0 = (await linhas()).length;
    assert.equal(await p.locator("td.fs-col-analysis").evaluateAll(t => t.filter(e => e.scrollWidth > e.clientWidth).length), 0, "AV e AH sem corte");
    await abrir(); await p.getByLabel("Nome do mês").selectOption("short"); await p.getByRole("radio", { name: /juntos/ }).click(); await W(150);
    let l = await linhas();
    assert.equal(l.length, n0 - 1); assert.match(l[0], /jan\/26.*fev\/26/);
    const centro = await p.locator("thead th", { hasText: "jan/26" }).evaluate(e => getComputedStyle(e).textAlign); assert.equal(centro, "center");
    await p.getByRole("radio", { name: "Só o mês" }).click(); await W(150);
    l = await linhas(); assert.match(l[0], /jan fev/); assert.ok(!/jan\/26/.test(l[0]));
    await p.evaluate(() => window.__reopen()); await W(400);
    assert.match((await linhas())[0], /jan fev/);
    await abrir(); await p.getByRole("radio", { name: /Só o ano/ }).click(); await W(150);
    assert.match((await linhas())[0], /2026/); assert.ok(!/jan/.test((await linhas()).join().replace("jan–set", "")));
    await p.getByRole("radio", { name: /Ano em cima/ }).click(); await W(150);
    assert.equal((await linhas()).length, n0);
});

let ruim = 0;
for (const [nome, sc, fn] of casos) {
    if (process.env.SO && !nome.includes(process.env.SO)) continue;
    const p = await open(browser, scenario(sc));
    try {
        await fn(p);
        assert.deepEqual(p.errs, []);
        console.log(`ok   ${nome}`);
    } catch (e) {
        ruim++;
        console.log(`FALHA ${nome}\n     ${String(e.message).split("\n").slice(0, 12).join("\n     ")}`);
    }
    await p.close();
}
await browser.close();
console.log(ruim ? `${ruim} falha(s)` : "tudo certo");
process.exit(ruim ? 1 : 0);
