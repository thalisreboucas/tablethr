// Apoio dos testes de tela: abre o visual num Chrome sem janela com um Power BI simulado.
import { chromium } from "playwright";
import path from "path";
import { fileURLToPath, pathToFileURL } from "url";
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const HTML = path.resolve(process.env.USABILITY_HTML ?? path.join(ROOT, "tests", "usabilidade", "usab.html"));
export const MES = ["Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho", "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"];
export const cols = (...years) => years.flatMap(y => MES.map(m => [y, m]));
export const ROWS = [["Receita Bruta", "Vendas"], ["Receita Bruta", "Serviços"], ["Deduções", "ICMS"], ["(=) Receita Líquida", "RL"], ["Custos", "CMV"], ["Custos", "Frete"]];
export const scenario = (extra = {}) => ({
    rowLevels: ["Grupo", "Conta"], rows: ROWS, colLevels: ["Ano", "Mês"], cols: cols(2025, 2026),
    measures: [{ name: "Valor", format: "#,0", gen: "[1000,500,-300,1200,-400,-50][ri]*(1+ci/10)" }], objects: {}, width: 1400, height: 600, ...extra
});
export const launch = () => chromium.launch({ ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {}), args: process.platform === "win32" ? [] : ["--no-sandbox"] });
export async function open(browser, sc) {
    const p = await browser.newPage({ viewport: { width: (sc.width ?? 1400) + 40, height: (sc.height ?? 600) + 40 } });
    p.errs = [];
    p.on("pageerror", e => p.errs.push(e.message));
    p.on("console", m => m.type() === "error" && p.errs.push(m.text()));
    await p.goto(pathToFileURL(HTML).href);
    await p.evaluate(x => window.__run(x), sc);
    await p.waitForTimeout(350);
    return p;
}
