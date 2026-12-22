// Editor: abas, seções, busca, aparência copiada, estilo levado e botões sempre alcançáveis.
import assert from "node:assert/strict";
import { launch, open, scenario } from "./lib.mjs";
const browser = await launch();
const W = t => new Promise(r => setTimeout(r, t));
const ed = (layout = {}) => ({ objects: { editor: { openEditor: true }, layout } });
const m = p => p.locator(".fs-studio-modal");
const aba = (p, n) => m(p).getByRole("tab", { name: n, exact: true }).click();
const secao = (p, id) => m(p).locator(`[data-sec="${id}"] > .fs-sec-head`).click();
const linha = (p, n) => m(p).locator("tbody tr", { hasText: n }).first();
const salvar = async p => { await m(p).getByRole("button", { name: "Salvar", exact: true }).click(); await W(200); return p.evaluate(() => JSON.parse(window.__objects().financialSpec.spec)); };
const casos = [];
const caso = (nome, sc, fn) => casos.push([nome, sc, fn]);

for (const w of [1300, 820, 620]) caso(`Salvar e Fechar dentro da tela com ${w}px`, { ...ed(), width: w, height: 560 }, async p => {
    for (const n of ["Salvar", "Fechar"]) {
        const b = await m(p).getByRole("button", { name: n, exact: true }).boundingBox();
        assert.ok(b.x >= 0 && b.x + b.width <= w, `${n} vai até ${b.x + b.width}`);
    }
});
caso("Meses alinhados com os números", ed(), async p => {
    const d = await m(p).evaluate(r => {
        const fim = el => { const g = document.createRange(); g.selectNodeContents(el); return g.getBoundingClientRect().right; };
        const th = [...r.querySelectorAll("thead th")].find(t => t.textContent.includes("Janeiro"));
        const tx = [...th.childNodes].find(n => n.textContent.includes("Janeiro"));
        return Math.abs(fim(tx) - fim(r.querySelector("tbody td.fs-num")));
    });
    assert.ok(d < 12, `diferença de ${d}px`);
});
caso("Clicar na tabela volta para Seleção; as abas não perdem a seleção", ed(), async p => {
    await aba(p, "Estilo"); await linha(p, "Custos").locator(".fs-label").click();
    assert.equal(await m(p).locator(".fs-tabs .active").innerText(), "Seleção");
    await aba(p, "Opções"); await aba(p, "Seleção");
    assert.equal(await m(p).getByPlaceholder("Custos").count(), 1);
});
caso("Copiar e colar aparência entre linhas não leva o sinal", ed(), async p => {
    await linha(p, "Custos").locator(".fs-label").click();
    await m(p).locator(".p-total").click();
    await secao(p, "row:calc"); await m(p).locator(".fs-prop", { hasText: "Sinal do valor" }).locator("select").selectOption("display");
    await m(p).getByRole("button", { name: "Copiar aparência" }).click();
    await linha(p, "Deduções").locator(".fs-label").click();
    await m(p).getByRole("button", { name: "Colar", exact: true }).click();
    let s = await salvar(p);
    assert.equal(s.rows["n:Deduções"].style.preset, "total"); assert.equal(s.rows["n:Deduções"].style.signFlip, undefined);
    assert.equal(s.rows["n:Custos"].style.signFlip, "display");
    await linha(p, "Custos").locator(".fs-label").click();
    await m(p).getByRole("button", { name: /Limpar a aparência/ }).click();
    s = await salvar(p);
    assert.equal(s.rows["n:Custos"].style.preset, "normal"); assert.equal(s.rows["n:Custos"].style.signFlip, "display");
});
caso("Estilo: tema, copiar código, voltar ao padrão, colar e desfazer", ed(), async p => {
    await p.evaluate(() => Object.defineProperty(navigator, "clipboard", { value: { writeText: t => { window.__clip = t; return Promise.resolve(); } }, configurable: true }));
    await aba(p, "Estilo"); await m(p).getByRole("button", { name: /Cabeçalho escuro/ }).click();
    await m(p).locator('[data-sec="num"]').getByRole("button", { name: "R$", exact: true }).click();
    await secao(p, "levar"); await m(p).getByRole("button", { name: "Copiar estilo" }).click(); await W(100);
    const codigo = await p.evaluate(() => window.__clip); assert.match(codigo, /^THR-ESTILO:/);
    await m(p).getByRole("button", { name: /Voltar tudo ao estilo padrão/ }).click(); await m(p).getByRole("button", { name: "Voltar ao padrão" }).click();
    assert.equal(await m(p).locator(".fs-theme-pick.active").innerText().then(t => /Minimalista/.test(t)), true);
    await m(p).getByRole("button", { name: "Colar estilo" }).click();
    await m(p).getByPlaceholder("Cole aqui o código copiado").fill("lixo"); await m(p).getByRole("button", { name: "Aplicar estilo" }).click();
    assert.match(await m(p).locator(".fs-msg").innerText(), /não reconhecido/);
    await m(p).getByPlaceholder("Cole aqui o código copiado").fill(codigo); await m(p).getByRole("button", { name: "Aplicar estilo" }).click();
    const s = await salvar(p); assert.equal(s.theme.style, "bw"); assert.equal(s.theme.valuePrefix.trim(), "R$");
    assert.match(await m(p).locator(".fs-pill").innerText(), /Salvo/);
});
caso("Busca acha no Estilo e nas Opções, e avisa quando não há nada", ed(), async p => {
    const b = m(p).getByLabel("Buscar opção");
    await b.fill("negativos em"); assert.ok(await m(p).getByText("Negativos em vermelho").isVisible());
    await b.fill("lembrar a tela"); assert.ok(await m(p).getByText("Lembrar a tela como eu deixei").isVisible());
    assert.equal(await m(p).locator("[data-group]").isVisible(), false);
    await b.fill("xyzw"); assert.ok(await m(p).getByText(/Nenhuma opção com/).isVisible());
});
caso("Opções só mostra o que vale para o tipo de tabela", ed(), async p => {
    await aba(p, "Opções"); const ids = await m(p).locator("[data-sec]").evaluateAll(e => e.map(x => x.dataset.sec));
    assert.ok(ids.includes("opt:layout")); assert.ok(!ids.some(i => /matrix|grid/.test(i)), ids.join());
});
caso("Opções da Matriz: clicar na barra da prévia abre a seção dela", ed({ statementType: "matrix" }), async p => {
    await m(p).locator(".mx-foot").click({ position: { x: 300, y: 5 } }); await W(100);
    assert.equal(await m(p).locator('[data-sec="opt:matrixUi"].open').count(), 1);
});
caso("Opção muda e grava na hora", ed(), async p => {
    await aba(p, "Opções"); await secao(p, "opt:totals");
    await m(p).locator(".fs-cfg-row", { hasText: "Coluna Média" }).getByRole("switch").click(); await W(200);
    assert.equal(await p.evaluate(() => window.__objects().totals.averageColumn), true);
});
caso("Provisão: valor é a primeira coisa do painel da célula e aplica", ed(), async p => {
    await m(p).getByRole("button", { name: /Lançar uma provisão/ }).click();
    const y = async l => (await l.boundingBox()).y;
    assert.ok(await y(m(p).getByText("O que fazer")) < await y(m(p).locator('[data-sec="cel:nota"]')));
    await m(p).getByRole("button", { name: "Provisionar", exact: true }).click(); await m(p).getByPlaceholder("15.000").fill("100"); await m(p).getByRole("button", { name: "Aplicar", exact: true }).click();
    const s = await salvar(p); assert.equal(s.adjustments.length, 1); assert.equal(s.adjustments[0].value, 100);
});
caso("Exibição: ordem dos períodos muda e o menu fecha clicando fora", ed(), async p => {
    await m(p).getByRole("button", { name: /Exibição/ }).click(); await m(p).locator(".fs-view-menu select").first().selectOption("chrono"); await W(200);
    assert.equal(await p.evaluate(() => window.__objects().layout.columnOrder), "chrono");
    await m(p).locator(".fs-sh-name").click(); assert.equal(await m(p).locator(".fs-view-menu").count(), 0);
});
caso("Cálculo: clicar no nome abre a linha", ed(), async p => {
    await aba(p, "Cálculo"); await m(p).locator(".fs-calc-item").first().getByTitle("Abrir a linha").click();
    assert.equal(await m(p).locator(".fs-tabs .active").innerText(), "Seleção");
});

let falhas = 0;
for (const [nome, sc, fn] of casos) {
    const p = await open(browser, scenario(sc));
    p.setDefaultTimeout(4000);
    try { await fn(p); assert.deepEqual(p.errs, []); console.log("ok   ", nome); }
    catch (e) { falhas++; console.log("FALHA", nome, "\n     ", String(e.message).slice(0, 700)); }
    await p.close();
}
await browser.close();
console.log(`${casos.length - falhas} de ${casos.length}`);
process.exitCode = falhas ? 1 : 0;
