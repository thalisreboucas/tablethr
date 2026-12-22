// "Macaco": cliques aleatórios (com semente) em todos os botões, campos e células, nos modos do visual.
// Falha se aparecer erro de script, tela de erro ou NaN/undefined no texto.
import { launch, open, scenario } from "./lib.mjs";
const N = Number(process.env.CLIQUES ?? 150);
const browser = await launch();
const plano = {
    rowLevels: ["Conta"],
    rows: [["1 - Ativo Total"], ["1.01 - Ativo Circulante"], ["1.01.01 - Caixa"], ["1.02 - Não Circulante"], ["2 - Passivo Total"], ["2.01 - Passivo Circulante"], ["2.03 - Patrimônio Líquido"]],
    measures: [{ name: "Saldo", format: "#,0", gen: "[100,60,20,40,100,30,70][ri]*(10+ci)" }]
};
const modos = {
    financeiro: {},
    editor: { objects: { editor: { openEditor: true } } },
    balanco: { ...plano, objects: { layout: { statementType: "balance", codeHierarchy: true } } },
    balancoEditor: { ...plano, objects: { layout: { statementType: "balance", codeHierarchy: true }, editor: { openEditor: true } } },
    matriz: { objects: { layout: { statementType: "matrix" } } },
    matrizEditor: { objects: { layout: { statementType: "matrix" }, editor: { openEditor: true } } },
    leitor: { viewMode: 0 },
    estreito: { width: 480, height: 400 }
};
let falhas = 0;
for (const [nome, extra] of Object.entries(modos)) for (const semente of [1, 2]) {
    const p = await open(browser, scenario(extra));
    const r = await p.evaluate(async ({ N, semente }) => {
        let s = semente * 7919;
        const rnd = n => ((s = (s * 1103515245 + 12345) & 0x7fffffff) >> 8) % n;
        const trilha = [];
        for (let i = 0; i < N; i++) {
            const els = [...document.querySelectorAll("#visual button, #visual select, #visual input, #visual textarea, #visual tbody td, #visual thead th")].filter(e => e.getBoundingClientRect().width > 0 && !e.disabled);
            if (!els.length) return { trilha, ruim: "nada para clicar: " + document.getElementById("visual").innerText.slice(0, 200) };
            const e = els[rnd(els.length)];
            trilha.push((e.title || e.textContent || e.placeholder || e.tagName).trim().slice(0, 40));
            const proto = e.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
            if (e.tagName === "SELECT") { e.selectedIndex = rnd(e.options.length); e.dispatchEvent(new Event("change", { bubbles: true })); }
            else if (e.tagName === "TEXTAREA" || (e.tagName === "INPUT" && !["checkbox", "radio", "color", "range"].includes(e.type))) {
                const v = e.type === "date" ? "2026-03-01" : e.type === "number" ? "3" : ["10", "abc", "", "=[R1]*2", "1,5"][rnd(5)];
                Object.getOwnPropertyDescriptor(proto, "value").set.call(e, v);
                e.dispatchEvent(new Event("input", { bubbles: true }));
                e.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
            } else {
                e.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
                if (rnd(8) === 0) e.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 300, clientY: 200 }));
                else e.click();
            }
            await new Promise(r => setTimeout(r, 12));
            const t = document.getElementById("visual").innerText;
            const ruim = document.querySelector(".fs-crash") ? "tela de erro: " + document.querySelector(".fs-crash").innerText : (t.match(/.{0,40}\b(NaN|undefined|Infinity|\[object Object\])\b.{0,20}/) || [])[0];
            if (ruim) return { trilha: trilha.slice(-6), ruim };
        }
        return { trilha: trilha.slice(-3) };
    }, { N, semente });
    const ok = !r.ruim && !p.errs.length;
    if (!ok) falhas++;
    console.log(ok ? "ok   " : "FALHA", nome, semente, ok ? "" : JSON.stringify({ ruim: r.ruim, erros: [...new Set(p.errs)].slice(0, 3), trilha: r.trilha }).slice(0, 900));
    await p.close();
}
await browser.close();
process.exitCode = falhas ? 1 : 0;
