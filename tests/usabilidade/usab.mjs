// Suíte de usabilidade do tablethr: nomes, tipos de dados e tamanhos (Financeiro e Matriz).
import { chromium } from "playwright";
import fs from "fs";
import path from "path";
import { fileURLToPath, pathToFileURL } from "url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const OUT = path.resolve(process.env.USABILITY_OUT ?? path.join(ROOT, ".tmp", "usabilidade"));
const HTML = path.resolve(process.env.USABILITY_HTML ?? path.join(ROOT, "tests", "usabilidade", "usab.html"));
fs.mkdirSync(OUT, { recursive: true });
const MES = ["Janeiro","Fevereiro","Março","Abril","Maio","Junho","Julho","Agosto","Setembro","Outubro","Novembro","Dezembro"];
const months = (years = [2025, 2026], until = 11) => years.flatMap(y => MES.filter((_, i) => y < 2026 || i <= until).map(m => [y, m]));
const R = (n, f) => Array.from({ length: n }, (_, i) => f(i));
const std = { rowLevels: ["Grupo", "Conta"], rows: [["Receitas", "Vendas"], ["Receitas", "Serviços"], ["Custos", "Matéria-prima"], ["Despesas", "Pessoal"], ["Despesas", "Aluguel"]], colLevels: ["Ano", "Mês"], cols: months(), measures: [{ name: "Valor", format: "#,0", gen: "(ri<2?1:-1)*(10000+((ri*37+ci*11)%17)*1000)" }] };
const mx = (extra = {}) => ({ layout: { statementType: "matrix" }, financialSpec: { matrixSpec: JSON.stringify({ groupBy: null, ...extra }) } });

const SC = [];
const add = (id, area, title, sc, modes = ["F", "M"], steps) => SC.push({ id, area, title, sc, modes, steps });

// ---------- A. Nomes de colunas e de contas ----------
add("A1", "Nomes", "Nomes longos e com acento", { ...std, rowLevels: ["Grupo de Contas Contábeis Consolidado (Nível Sintético)", "Conta Analítica do Plano de Contas"], rows: std.rows.map(([a, b]) => [a + " — Operações Nacionais e Internacionais", b + " (Lançamentos Recorrentes de Competência Mensal)"]), measures: [{ ...std.measures[0], name: "Valor Realizado em R$ (Regime de Competência)" }] });
add("A2", "Nomes", "Caracteres especiais e tentativa de HTML", { ...std, rowLevels: ["Grupo <i>x</i>", "Conta & Cia"], rows: [["<b>inj</b> & 'aspas'", "\"duplas\" 50% off"], ["<b>inj</b> & 'aspas'", "=SOMA(A1)"], ["R$ 1.000,00", "  espaços  "], ["Ação/Função", "C:\\pasta\\arquivo"], ["Emoji 🚀", "Tab\tdentro"]] });
add("A3", "Nomes", "Nomes numéricos, vazios e repetidos", { ...std, rows: [["2024", "001"], ["2024", "2024"], ["", "Sem grupo"], ["Conta", "Conta"], ["Outros", "Outros"]] });
add("A4", "Nomes", "Mesmo nome em grupos diferentes", { ...std, rows: [["Receitas", "Outros"], ["Custos", "Outros"], ["Despesas", "Outros"], ["Despesas", "Pessoal"]] });
// ---------- B. Tipos de dados ----------
add("B1", "Tipos", "Decimais, bilhões, micro e zero", { ...std, rows: R(6, i => ["Grandezas", ["Decimal 0,12345", "Trilhão", "Trilhão negativo", "Micro 0,000001", "Zero", "Centavos"][i]]), measures: [{ name: "Valor", format: "#,0.00", gen: "[0.12345, 1e12, -1e12, 0.000001, 0, 0.07][ri]" }] });
add("B2", "Tipos", "Medida em percentual", { ...std, measures: [{ name: "Margem %", format: "0.0%", gen: "((ri*7+ci*3)%40-15)/100" }] });
add("B3", "Tipos", "Moeda com negativo entre parênteses", { ...std, measures: [{ name: "Saldo", format: "R$ #,##0.00;(R$ #,##0.00)", gen: "(ri%2?-1:1)*(1234.56+ri*100+ci)" }] });
add("B4", "Tipos", "Nulos, zeros e linha toda vazia", { ...std, measures: [{ name: "Valor", format: "#,0", gen: "ri===2?null:(ci%3===0?null:(ci%4===0?0:1000+ri*ci))" }] });
add("B5", "Tipos", "Duas medidas com formatos diferentes", { ...std, cols: months([2026], 5), measures: [{ name: "Receita", format: "#,0", gen: "50000+ri*1000+ci*500" }, { name: "Margem %", format: "0.0%", gen: "0.12+ri*0.01" }] });
add("B6", "Tipos", "Medida de texto (status)", { ...std, cols: months([2026], 3), measures: [{ name: "Valor", format: "#,0", gen: "1000+ri" }, { name: "Status", gen: "['OK','Atenção','Crítico'][(ri+ci)%3]" }] }, ["M"]);
// ---------- C. Colunas ----------
add("C1", "Colunas", "Mês numérico (1..12)", { ...std, colLevels: ["Ano", "Mês"], cols: [2025, 2026].flatMap(y => R(12, m => [y, m + 1])) });
add("C2", "Colunas", "Rótulos jan/26, fev/26", { ...std, colLevels: ["Mês/Ano"], cols: ["jan/25","fev/25","mar/25","jan/26","fev/26","mar/26"].map(x => [x]) });
add("C3", "Colunas", "Trimestres (T1 2026)", { ...std, colLevels: ["Trimestre"], cols: ["T1 2025","T2 2025","T3 2025","T4 2025","T1 2026","T2 2026"].map(x => [x]) });
add("C4", "Colunas", "Categorias que não são datas (filiais)", { ...std, colLevels: ["Filial"], cols: ["Filial Fortaleza", "Filial São Paulo", "Filial Eusébio", "Matriz"].map(x => [x]) });
add("C5", "Colunas", "Data diária (60 dias)", { ...std, colLevels: ["Data"], cols: R(60, i => [{ date: new Date(2026, 0, 1 + i * 3).toISOString() }]) });
add("C6", "Colunas", "Muitas colunas (5 anos × 12 meses)", { ...std, cols: [2022, 2023, 2024, 2025, 2026].flatMap(y => MES.map(m => [y, m])) });
add("C7", "Colunas", "Sem campo em Colunas (só a medida)", { ...std, colLevels: [], cols: [] });
// ---------- D. Linhas ----------
add("D1", "Linhas", "Uma linha só", { ...std, rows: [["Receitas", "Vendas"]] });
add("D2", "Linhas", "Cinco níveis", { ...std, rowLevels: ["N1", "N2", "N3", "N4", "N5"], rows: R(16, i => ["Empresa", `Unidade ${i % 2}`, `Área ${i % 4}`, `Centro ${i % 8}`, `Conta ${i}`]) });
add("D3", "Linhas", "1.500 contas", { ...std, rows: R(1500, i => [`Grupo ${i % 30}`, `Conta ${i}`]) });
// ---------- E. Tamanhos ----------
add("E1", "Tamanho", "Visual estreito (360×320, celular)", { ...std, width: 360, height: 320 });
add("E2", "Tamanho", "Visual médio (640×400)", { ...std, width: 640, height: 400 });
add("E3", "Tamanho", "Visual grande (1920×900)", { ...std, width: 1920, height: 900 });
add("E4", "Tamanho", "Visual muito baixo (1200×170)", { ...std, width: 1200, height: 170 });
add("E5", "Tamanho", "Financeiro: estreitar coluna das contas com nome longo", { ...SC[0].sc }, ["F"], async p => {
  const before = await p.locator("th.fs-label").evaluate(e => Math.round(e.getBoundingClientRect().width));
  const h = p.locator("th.fs-label .fs-resize"); const b = await h.boundingBox();
  await p.mouse.move(b.x + 4, b.y + 8); await p.mouse.down(); await p.mouse.move(b.x - 150, b.y + 8, { steps: 6 }); await p.mouse.up(); await p.waitForTimeout(250);
  const after = await p.locator("th.fs-label").evaluate(e => Math.round(e.getBoundingClientRect().width));
  const labels = await p.locator("tbody .fs-label-text").evaluateAll(es => es.map(e => ({
    clipped: e.scrollWidth > e.clientWidth + 1,
    ellipsis: getComputedStyle(e).textOverflow === "ellipsis"
  })));
  return `coluna das contas ${before}→${after}px, nome longo cortado com reticências=${labels.some(x => x.clipped && x.ellipsis)}`;
});
add("E6", "Tamanho", "Financeiro: Shift + arrastar (todas as colunas de valor)", { ...std }, ["F"], async p => {
  const h = p.locator("thead tr:last-child th.fs-num .fs-resize").first(); const b = await h.boundingBox();
  await p.keyboard.down("Shift"); await p.mouse.move(b.x + 4, b.y + 8); await p.mouse.down(); await p.mouse.move(b.x - 50, b.y + 8, { steps: 6 }); await p.mouse.up(); await p.keyboard.up("Shift"); await p.waitForTimeout(250);
  const ws = await p.locator("thead tr:last-child th.fs-num").evaluateAll(es => es.slice(0, 14).map(e => (e.textContent||"").trim().slice(0,6) + ":" + Math.round(e.getBoundingClientRect().width)));
  const corte = await p.locator("tbody td.fs-num, tbody td.fs-cell").evaluateAll(es => es.filter(e => e.scrollWidth > e.clientWidth + 1).length).catch(() => -1);
  return `larguras=${ws.join(" ")} | células com número cortado=${corte}`;
});
add("E7", "Tamanho", "Matriz: ajustar larguras ao conteúdo com nomes longos", { ...SC[0].sc, objects: mx({ display: "table" }) }, ["M"], async p => {
  await p.click(".mx-pw-gear .mx-btn"); await p.click("text=↔ Ajustar larguras ao conteúdo"); await p.waitForTimeout(250);
  return (await p.locator("thead tr").first().locator("th").evaluateAll(es => es.slice(1, 6).map(e => Math.round(e.getBoundingClientRect().width)))).join(",");
});
add("E8", "Tamanho", "Matriz: quebrar texto com nomes longos", { ...SC[0].sc, objects: mx({ display: "table", wrapText: true }) }, ["M"], async p => `altura linha=${await p.locator("tbody tr").first().evaluate(e => Math.round(e.getBoundingClientRect().height))}px`);
add("E9", "Tamanho", "Matriz: densidade compacta e espaçosa", { ...std, objects: mx({ density: "s" }) }, ["M"], async p => `compacta: linha=${await p.locator("tbody tr").first().evaluate(e => Math.round(e.getBoundingClientRect().height))}px`);
add("E10", "Tamanho", "Matriz: estreitar 1ª coluna dos grupos até o mínimo", { ...SC[0].sc, objects: mx({}) }, ["M"], async p => {
  const h = p.locator("thead th").nth(1).locator(".mx-resize"); const b = await h.boundingBox();
  await p.mouse.move(b.x + 4, b.y + 8); await p.mouse.down(); await p.mouse.move(b.x - 600, b.y + 8, { steps: 6 }); await p.mouse.up(); await p.waitForTimeout(250);
  return `1ª coluna=${await p.locator("thead th").nth(1).evaluate(e => Math.round(e.getBoundingClientRect().width))}px`;
});
add("E11", "Tamanho", "DFC: medida Saldo e nomes longos sem sobreposição", {
  ...std,
  rowLevels: ["Macro", "Linha", "Conta Sistema"],
  rows: [
    ["Receitas Operacionais", "Receita Bruta", "FATURAMENTO DE RECEITAS OPERACIONAIS DO MERCADO INTERNO"],
    ["Custos e Despesas", "Custos", "(-) Custos de Matéria-Prima e Materiais de Produção"],
    ["Resultado", "Resultado Bruto", "(=) Resultado Bruto após deduções e custos"],
    ["Resultado", "Despesas", "(-) Despesas Operacionais e Administrativas"],
    ["Resultado", "Fluxo Líquido", "(=) Fluxo de Caixa Líquido das Atividades Operacionais"]
  ],
  cols: months([2025, 2026], 2),
  measures: [{ name: "Saldo", format: "R$ #,##0;(R$ #,##0)", gen: "(ri%2?-1:1)*(100000+ri*25000+ci*5000)" }],
  objects: {
    layout: { statementType: "cashflow" },
    analysis: { vertical: true, horizontal: true },
    financialSpec: JSON.stringify({ theme: { labelWidth: 150, columnWidth: 100 } })
  },
  width: 439,
  height: 486
}, ["F"], async p => {
  // Abre todos os níveis pelas setinhas (no visual estreito o botão Expandir fica dentro de "Opções").
  for (let i = 0; i < 40; i++) {
    const seta = p.locator('.fs-tree-toggle[aria-label="Expandir"]').first();
    if (!(await seta.count())) break;
    await seta.click();
  }
  await p.waitForTimeout(100);
  const check = await p.locator("tbody tr.fs-row").evaluateAll(rows => rows.map(row => {
    const label = row.querySelector(".fs-label-text");
    const value = row.querySelector("td.fs-num");
    if (!label || !value) return null;
    const labelRect = label.getBoundingClientRect();
    const valueRect = value.getBoundingClientRect();
    return {
      overlaps: labelRect.right > valueRect.left + 0.5,
      clipped: label.scrollWidth > label.clientWidth,
      ellipsis: getComputedStyle(label).textOverflow === "ellipsis"
    };
  }).filter(Boolean));
  if (!check.some(row => row.clipped)) throw new Error("O caso não produziu um nome longo truncado.");
  if (check.some(row => row.overlaps || !row.ellipsis)) throw new Error("Nome de conta sobrepõe ou não trunca antes da coluna de valores.");
  return `${check.filter(row => row.clipped).length} nomes truncados; nenhum invade a coluna de valores`;
});

const browser = await chromium.launch({
  ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {}),
  args: process.platform === "win32" ? [] : ["--no-sandbox"]
});
const results = [];
for (const s of SC) for (const mode of s.modes) {
  const sc = JSON.parse(JSON.stringify(s.sc));
  if (mode === "M" && !(sc.objects?.layout?.statementType)) sc.objects = { ...(sc.objects ?? {}), ...mx() };
  if (mode === "F" && sc.objects?.layout?.statementType === "matrix") continue;
  const vw = Math.max(1200, (sc.width ?? 1400) + 40), vh = (sc.height ?? 600) + 40;
  const p = await browser.newPage({ viewport: { width: vw, height: vh } });
  const errs = [];
  p.on("pageerror", e => errs.push(e.message));
  p.on("console", m => m.type() === "error" && errs.push(m.text()));
  await p.goto(pathToFileURL(HTML).href);
  const t0 = Date.now();
  try { await p.evaluate(x => window.__run(x), sc); } catch (e) { errs.push("run: " + e.message); }
  await p.waitForTimeout(sc.rows.length > 500 ? 1500 : 500);
  const ms = Date.now() - t0;
  let note = "";
  if (s.steps) { try { note = await s.steps(p); } catch (e) { errs.push("passo: " + e.message.split("\n")[0]); } }
  const chk = await p.evaluate(() => {
    const root = document.getElementById("visual");
    const txt = root.innerText;
    const bad = ["NaN", "undefined", "Infinity", "Invalid Date", "[object Object]"].filter(w => txt.includes(w));
    const injected = [...root.querySelectorAll("b, i")].filter(e => ["inj", "x"].includes((e.textContent || "").trim())).length;
    const rr = root.getBoundingClientRect();
    const bars = [...root.querySelectorAll(".fs-topline button, .fs-topline select, .mx-toolbar button, .mx-head button, .fs-topline input")];
    const fora = bars.filter(e => { const r = e.getBoundingClientRect(); return r.width > 0 && (r.right > rr.right + 2 || r.left < rr.left - 2); }).map(e => (e.textContent || e.getAttribute("title") || "").trim().slice(0, 14));
    const rows = root.querySelectorAll("tbody tr").length;
    const ths = [...root.querySelectorAll("thead th")];
    const labs = [...root.querySelectorAll("thead .fs-head-text, thead .mx-th-label, thead .fs-head-label")];
    const cortados = labs.filter(e => e.scrollWidth > e.clientWidth + 1).length;
    const ths2 = labs.length;
    const empty = !!root.querySelector(".fs-empty, .mx-none");
    const horiz = [...root.querySelectorAll(".fs-grid, .mx-scroll")].some(e => e.scrollWidth > e.clientWidth + 2);
    return { bad, injected, fora, rows, cortados, ths: ths2, empty, horiz };
  });
  const log = await p.evaluate(() => window.__log.filter(l => !["persist", "outlines", "subSelect"].includes(l[0])));
  log.forEach(l => errs.push(l.join(": ")));
  const file = `${s.id}_${mode}.png`;
  await p.locator("#visual").screenshot({ path: path.join(OUT, file) });
  results.push({ id: s.id, modo: mode === "F" ? "Financeiro" : "Matriz", area: s.area, titulo: s.title, ms, erros: errs.slice(0, 3), textoEstranho: chk.bad, htmlInjetado: chk.injected, botoesForaDoVisual: chk.fora, linhasNaTela: chk.rows, cabecalhosCortados: `${chk.cortados}/${chk.ths}`, vazio: chk.empty, rolagemLateral: chk.horiz, obs: note, arquivo: file });
  await p.close();
}
await browser.close();
fs.writeFileSync(path.join(OUT, "resultados.json"), JSON.stringify(results, null, 1));
for (const r of results) console.log([r.id, r.modo, r.ms + "ms", r.erros.length ? "ERRO:" + r.erros[0] : "", r.textoEstranho.length ? "TEXTO:" + r.textoEstranho : "", r.htmlInjetado ? "HTML!" : "", r.botoesForaDoVisual.length ? "FORA:" + r.botoesForaDoVisual.join("|") : "", "linhas=" + r.linhasNaTela, "cab.cortados=" + r.cabecalhosCortados, r.vazio ? "VAZIO" : "", r.obs].filter(Boolean).join("  "));
if (results.some(r => r.erros.length || r.textoEstranho.length || r.htmlInjetado || r.botoesForaDoVisual.length)) process.exitCode = 1;
