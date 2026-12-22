/**
 * Leituras do Financeiro: cascata da DRE, ponte entre períodos, comparação, cartões, alertas,
 * filtro de contas e resumo em texto. Só cálculo; as telas ficam em components/FinancialInsights.
 */
import { AlertRule, ColumnModel, FinancialSpec, PeriodInfo, ProcessedModel, ProcessedRow } from "../types/financialTypes";
import { findRevenueRows, isTotalLabel } from "./matrixProcessor";

/** Valor de cada linha num período (já somado pelo motor, com a regra de cada linha). */
export type Snapshot = Map<string, number | null>;
export type Totalizers = NonNullable<ProcessedModel["totalizers"]>;

export const isPercentRow = (r: ProcessedRow): boolean => r.style.format?.type === "percent" || ((): boolean => {
    const texts = r.cells.map(c => c.text).filter(Boolean);
    return texts.length > 0 && texts.every(t => /%\s*$/.test(t));
})();
/** Valor no sinal que aparece na tabela ("inverter só na exibição"). */
export const shown = (r: ProcessedRow, v: number | null): number | null => (v !== null && r.style.signFlip === "display" ? -v : v);
const isValue = (r: ProcessedRow): boolean => (r.kind === "native" || r.kind === "calculated") && !r.hidden;

/** Total com certeza: pelo nome, pelo estilo Subtotal / Total ou pelos números. */
const isSureTotal = (r: ProcessedRow, tots: Totalizers): boolean =>
    isTotalLabel(r.nativeLabel || r.label) || isTotalLabel(r.label) || r.style.preset === "subtotal" || r.style.preset === "total" || tots.some(t => t.id === r.id && t.kind === "sum");
/** Linha com fórmula que usa outras linhas, ou em Destaque (EBITDA): já contém as contas de cima. */
const isDerived = (r: ProcessedRow): boolean => r.style.preset === "kpi" || (r.kind === "calculated" && /[[A-Za-z]/.test(r.formula ?? ""));

/** Não é uma conta: é o resultado de outras linhas (somar de novo contaria em dobro). */
export function isTotalRow(r: ProcessedRow, tots: Totalizers = []): boolean {
    return isSureTotal(r, tots) || isDerived(r);
}

/** Lê a coluna do período no modelo calculado com Total no final (um mês só não tem coluna Total). */
export function snapshotOf(model: ProcessedModel, vsi?: number): Snapshot {
    const data = model.columns.filter(c => c.kind === "data" && !c.derived && !c.isSubtotal);
    const v = vsi ?? data[0]?.valueSourceIndex ?? 0;
    const tot = model.columns.find(c => c.derived?.type === "total" && c.derived.year === undefined && c.derived.mode !== "average" && c.valueSourceIndex === v);
    const own = data.filter(c => c.valueSourceIndex === v);
    const col = tot ?? (own.length === 1 ? own[0] : undefined);
    const i = col ? model.columns.indexOf(col) : -1;
    return new Map(model.rows.map(r => [r.id, i < 0 ? null : r.cells[i]?.raw ?? null]));
}

// ---------------------------------------------------------------------------
// Cascata
// ---------------------------------------------------------------------------

export interface Step {
    id: string;
    label: string;
    kind: "delta" | "total" | "other";
    from: number;
    to: number;
    value: number;
}

const close = (a: number, b: number): boolean => Math.abs(a - b) <= Math.max(1, Math.abs(b) * 0.002);

/** Sinal com que a conta entra no total (-1 quando a dedução vem positiva nos dados). */
function signIn(id: string, tots: Totalizers): number {
    for (const t of tots) {
        const i = t.kind === "sum" ? t.sources.indexOf(id) : -1;
        if (i >= 0) return t.signs?.[i] ?? 1;
    }
    return 1;
}

export function buildWaterfall(rows: ProcessedRow[], snap: Snapshot, tots: Totalizers, spec: FinancialSpec): Step[] {
    const skip = new Set(tots.filter(t => t.kind !== "sum").map(t => t.id));
    const out: Step[] = [];
    let running = 0;
    let lastTotal: string | undefined;
    let pending: ProcessedRow[] = [];
    const flush = (base: number): number => {
        let at = base;
        pending.forEach(r => {
            const v = (snap.get(r.id) ?? 0) * signIn(r.id, tots);
            if (v) out.push({ id: r.id, label: r.label, kind: "delta", from: at, to: at + v, value: v });
            at += v;
        });
        pending = [];
        return at;
    };
    for (const r of rows) {
        if (r.depth !== 0 || !isValue(r) || skip.has(r.id) || isPercentRow(r) || spec.rows[r.id]?.informative || (snap.get(r.id) ?? null) === null) continue;
        if (!isTotalRow(r, tots)) {
            pending.push(r);
            continue;
        }
        const target = snap.get(r.id) as number;
        // Linha calculada que não fecha com as de cima (um indicador, uma soma à parte): fica fora da cascata.
        const soFar = pending.reduce((x, y) => x + (snap.get(y.id) ?? 0) * signIn(y.id, tots), running);
        if (!isSureTotal(r, tots) && !close(soFar, target)) continue;
        const known = tots.find(t => t.id === r.id && t.kind === "sum");
        // Total que não parte do anterior (blocos da DFC): recomeça do zero.
        const chained = !known || !lastTotal || known.sources.includes(lastTotal);
        const hadPending = pending.length > 0;
        const at = flush(chained ? running : 0);
        if (hadPending && !close(at, target)) out.push({ id: `~${r.id}`, label: "Outros", kind: "other", from: at, to: target, value: target - at });
        out.push({ id: r.id, label: r.label, kind: "total", from: 0, to: target, value: target });
        running = target;
        lastTotal = r.id;
    }
    flush(running);
    return out;
}

/** Totais que podem ser explicados pela ponte (na ordem da tabela). */
export const bridgeTargets = (rows: ProcessedRow[], tots: Totalizers): ProcessedRow[] => {
    const skip = new Set(tots.filter(t => t.kind !== "sum").map(t => t.id));
    return rows.filter(r => r.depth === 0 && isValue(r) && !skip.has(r.id) && !isPercentRow(r) && isTotalRow(r, tots));
};

/** De A até B: quanto cada conta empurrou o total. O que não se explica vira "Outros". */
export function buildBridge(rows: ProcessedRow[], a: Snapshot, b: Snapshot, targetId: string, tots: Totalizers, spec: FinancialSpec, names: [string, string], top = 8): Step[] {
    const end = rows.findIndex(r => r.id === targetId);
    const va = a.get(targetId) ?? 0;
    const vb = b.get(targetId) ?? 0;
    const known = tots.find(t => t.id === targetId && t.kind === "sum");
    // Total de bloco (DFC): só as contas dele. Cascata: tudo o que está acima.
    const chain = !known || known.sources.some(s => tots.some(t => t.id === s && t.kind === "sum"));
    const skip = new Set(tots.filter(t => t.kind !== "sum").map(t => t.id));
    let items = rows
        .slice(0, Math.max(0, end))
        .filter(r => r.depth === 0 && isValue(r) && !skip.has(r.id) && !isPercentRow(r) && !spec.rows[r.id]?.informative && !isTotalRow(r, tots))
        .filter(r => chain || !!known?.sources.includes(r.id))
        .map(r => ({ id: r.id, label: r.label, v: ((b.get(r.id) ?? 0) - (a.get(r.id) ?? 0)) * signIn(r.id, tots) }))
        .filter(x => x.v !== 0);
    items.sort((x, y) => Math.abs(y.v) - Math.abs(x.v));
    if (top > 0) items = items.slice(0, top);
    const out: Step[] = [{ id: "~a", label: names[0], kind: "total", from: 0, to: va, value: va }];
    let at = va;
    items.forEach(x => {
        out.push({ id: x.id, label: x.label, kind: "delta", from: at, to: at + x.v, value: x.v });
        at += x.v;
    });
    if (!close(at, vb)) out.push({ id: "~o", label: "Outros", kind: "other", from: at, to: vb, value: vb - at });
    out.push({ id: "~b", label: names[1], kind: "total", from: 0, to: vb, value: vb });
    return out;
}

// ---------------------------------------------------------------------------
// Comparação
// ---------------------------------------------------------------------------

export interface CompareRow {
    row: ProcessedRow;
    cur: number | null;
    ref: number | null;
    /** Em linhas de %, a diferença é em pontos percentuais. */
    diff: number | null;
    pct: number | null;
    percent: boolean;
    /** Quanto empurrou o resultado (já no sinal da conta). */
    impact: number;
    /** Bom para o resultado (custo negativo que diminui também é bom). null = não mudou. */
    good: boolean | null;
}

export function compareRows(rows: ProcessedRow[], cur: Snapshot, ref: Snapshot, tots: Totalizers): CompareRow[] {
    return rows.filter(isValue).map(row => {
        const c0 = cur.get(row.id) ?? null;
        const r0 = ref.get(row.id) ?? null;
        const c = shown(row, c0);
        const r = shown(row, r0);
        const percent = isPercentRow(row);
        const diff = c === null && r === null ? null : (c ?? 0) - (r ?? 0);
        const impact = ((c0 ?? 0) - (r0 ?? 0)) * signIn(row.id, tots);
        return { row, cur: c, ref: r, diff, pct: percent || diff === null || !r ? null : diff / Math.abs(r), percent, impact, good: !diff ? null : impact > 0 };
    });
}

/** Contas que mais mudaram (as do último nível, sem totais) e a soma do resto. */
export function topChanges(list: CompareRow[], n: number, tots: Totalizers): { top: CompareRow[]; rest: number; restCount: number } {
    const leaf = list.filter(x => !x.row.hasChildren && !x.percent && x.diff && !isTotalRow(x.row, tots) && !tots.some(t => t.id === x.row.id));
    leaf.sort((a, b) => Math.abs(b.diff as number) - Math.abs(a.diff as number));
    const others = leaf.slice(n);
    return { top: leaf.slice(0, n), rest: others.reduce((a, x) => a + x.impact, 0), restCount: others.length };
}

/** Meses de referência para comparar com os meses atuais. */
export function referenceKeys(mode: "prev" | "py", periods: PeriodInfo[], current: string[]): { keys: string[]; missing: number } {
    const at = new Map<number, string>();
    const idx = new Map<string, number>();
    const yearly = !periods.some(p => p.month !== undefined);
    periods.forEach(p => {
        if (p.year === undefined || (!yearly && p.month === undefined)) return;
        const i = yearly ? p.year * 12 : p.year * 12 + (p.month as number);
        at.set(i, p.key);
        idx.set(p.key, i);
    });
    const now = current.map(k => idx.get(k)).filter((i): i is number => i !== undefined).sort((a, b) => a - b);
    if (!now.length) return { keys: [], missing: 0 };
    const back = mode === "py" || yearly ? 12 : now[now.length - 1] - now[0] + 1;
    const want = now.map(i => i - back);
    const keys = want.map(i => at.get(i)).filter((k): k is string => !!k);
    return { keys, missing: want.length - keys.length };
}

/** "jan a mar/2026", "2026", "mar/2026". */
export function describeKeys(periods: PeriodInfo[], keys: string[]): string {
    const M = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
    const ps = periods.filter(p => keys.includes(p.key) && p.year !== undefined).sort((a, b) => (a.year as number) * 12 + (a.month ?? 0) - (b.year as number) * 12 - (b.month ?? 0));
    if (!ps.length) return "";
    const a = ps[0];
    const b = ps[ps.length - 1];
    const one = (p: PeriodInfo): string => (p.month === undefined ? String(p.year) : `${M[p.month]}/${p.year}`);
    if (ps.length === 1) return one(a);
    if (a.year === b.year && a.month === 0 && b.month === 11 && ps.length === 12) return String(a.year);
    return a.year === b.year && a.month !== undefined ? `${M[a.month]} a ${one(b)}` : `${one(a)} a ${one(b)}`;
}

// ---------------------------------------------------------------------------
// Cartões
// ---------------------------------------------------------------------------

/** Linha base da receita: a da AV, ou a receita achada pelo nome. */
export function revenueRow(model: ProcessedModel): ProcessedRow | undefined {
    const vals = model.rows.filter(isValue);
    const av = model.avBase ? vals.find(r => r.id === model.avBase?.id) : undefined;
    if (av) return av;
    const rev = findRevenueRows(vals.map(r => ({ label: r.label, depth: r.depth, value: r.hasValues || r.kind === "calculated" })));
    return vals[rev.net >= 0 ? rev.net : rev.gross];
}

/** Linhas dos cartões: as escolhidas pelo nome (separadas por ;) ou receita e principais totais. */
export function pickCards(rows: ProcessedRow[], names: string, tots: Totalizers, revenue?: ProcessedRow): ProcessedRow[] {
    const vals = rows.filter(isValue);
    const norm = (t: string): string => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/^\s*\(?\s*=\s*\)?\s*/, "").trim().toLowerCase();
    const asked = names.split(";").map(norm).filter(Boolean);
    if (asked.length) return asked.map(n => vals.find(r => norm(r.label) === n) ?? vals.find(r => norm(r.label).includes(n))).filter((r): r is ProcessedRow => !!r).slice(0, 8);
    const totals = bridgeTargets(rows, tots);
    const list = [revenue, ...totals.filter(r => /lucro bruto|margem bruta/i.test(r.label)), ...totals.filter(r => /ebitda/i.test(r.label)), totals[totals.length - 1], ...totals];
    return Array.from(new Set(list.filter((r): r is ProcessedRow => !!r))).slice(0, 4);
}

// ---------------------------------------------------------------------------
// Filtro de contas
// ---------------------------------------------------------------------------

export interface AccountFilter {
    search: string;
    hideZeros: boolean;
    /** Esconde contas em que todo valor fica abaixo disto (0 = desligado). Totais ficam. */
    min: number;
}

export const accountFilterOn = (f: AccountFilter): boolean => !!f.search.trim() || f.hideZeros || f.min > 0;

/** Mantém os grupos das contas que ficaram e, na busca, também as contas de dentro do grupo achado. */
export function filterAccounts(rows: ProcessedRow[], f: AccountFilter, tots: Totalizers): ProcessedRow[] {
    if (!accountFilterOn(f)) return rows;
    const norm = (t: string): string => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
    const words = norm(f.search).split(/\s+/).filter(Boolean);
    const byId = new Map(rows.map(r => [r.id, r]));
    const hit = (r: ProcessedRow): boolean => words.every(w => norm(`${r.label} ${r.nativeLabel ?? ""}`).includes(w));
    const keep = new Set<string>();
    rows.forEach(r => {
        const value = r.kind === "native" || r.kind === "calculated";
        if (words.length) {
            let p: ProcessedRow | undefined = r;
            let ok = false;
            while (p && !ok) {
                ok = hit(p);
                p = p.parentId ? byId.get(p.parentId) : undefined;
            }
            if (!ok) return;
        }
        if (value && (f.hideZeros || f.min > 0) && !(isTotalRow(r, tots) && !words.length)) {
            const max = r.cells.reduce((a, c) => (/%\s*$/.test(c.text) ? a : Math.max(a, Math.abs(c.display ?? 0))), 0);
            if (!isPercentRow(r) && ((f.hideZeros && max === 0) || (f.min > 0 && max < f.min))) return;
        }
        let p: ProcessedRow | undefined = r;
        while (p && !keep.has(p.id)) {
            keep.add(p.id);
            p = p.parentId ? byId.get(p.parentId) : undefined;
        }
    });
    const parents = new Set(rows.filter(r => keep.has(r.id) && r.parentId).map(r => r.parentId as string));
    return rows.filter(r => keep.has(r.id)).map(r => (r.hasChildren && !parents.has(r.id) ? { ...r, hasChildren: false } : r));
}

// ---------------------------------------------------------------------------
// Alertas
// ---------------------------------------------------------------------------

export interface AlertHit {
    rowId: string;
    columnId: string;
    row: string;
    column: string;
    text: string;
    rule: string;
    periodKey?: string;
}

export function describeAlert(a: AlertRule): string {
    const n = a.value.toLocaleString("pt-BR");
    return { lt: `abaixo de ${n}`, gt: `acima de ${n}`, avlt: `menos de ${n}% da receita`, avgt: `mais de ${n}% da receita`, var: `mudou mais de ${n}% no mês` }[a.op];
}

export function evaluateAlerts(spec: FinancialSpec, model: ProcessedModel): AlertHit[] {
    const rules = spec.alerts ?? [];
    if (!rules.length) return [];
    const cols = model.columns.map((c, i) => ({ c, i })).filter(({ c }) => c.kind === "data" && !c.derived && !c.isSubtotal);
    const base = revenueRow(model);
    const at = new Map(model.periods.map(p => [p.key, p.year === undefined ? null : p.year * 12 + (p.month ?? 0)]));
    const when = (c: ColumnModel): number | null => at.get(c.periodKey ?? "") ?? null;
    const out: AlertHit[] = [];
    for (const a of rules) {
        const row = model.rows.find(r => r.id === a.rowId);
        if (!row) continue;
        const pct = isPercentRow(row);
        for (const { c, i } of cols) {
            const v = row.cells[i]?.display;
            if (typeof v !== "number") continue;
            let hit = false;
            if (a.op === "lt") hit = (pct ? v * 100 : v) < a.value;
            else if (a.op === "gt") hit = (pct ? v * 100 : v) > a.value;
            else if (a.op === "var") {
                const w = when(c);
                const p = w === null ? undefined : cols.find(o => o.c.valueSourceIndex === c.valueSourceIndex && when(o.c) === w - 1);
                const pv = p ? row.cells[p.i]?.display : undefined;
                hit = typeof pv === "number" && pv !== 0 && Math.abs((v - pv) / pv) * 100 > a.value;
            } else {
                const b = base?.cells[i]?.display;
                if (typeof b === "number" && b !== 0) {
                    const share = (Math.abs(v) / Math.abs(b)) * 100 * (a.op === "avlt" && v < 0 ? -1 : 1);
                    hit = a.op === "avlt" ? share < a.value : share > a.value;
                }
            }
            if (hit) out.push({ rowId: row.id, columnId: c.id, row: row.label, column: c.path.slice().reverse().join(" "), text: row.cells[i].text, rule: describeAlert(a), periodKey: c.periodKey });
        }
    }
    return out;
}

// ---------------------------------------------------------------------------
// Resumo em texto
// ---------------------------------------------------------------------------

export function summaryText(x: {
    cards: ProcessedRow[];
    list: CompareRow[];
    tots: Totalizers;
    cur: string;
    ref: string;
    revenue?: ProcessedRow;
    fmt: (n: number) => string;
    alerts: AlertHit[];
    projected?: boolean;
}): string {
    const clean = (t: string): string => t.replace(/^\s*\(?\s*=\s*\)?\s*/, "").trim();
    const pct = (n: number): string => `${(Math.abs(n) * 100).toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`;
    const by = new Map(x.list.map(l => [l.row.id, l]));
    const rev = x.revenue ? by.get(x.revenue.id) : undefined;
    const lines = [`Resumo de ${x.cur}, comparado com ${x.ref}${x.projected ? " (inclui meses projetados)" : ""}`, ""];
    x.cards.forEach(r => {
        const l = by.get(r.id);
        if (!l || l.cur === null) return;
        if (l.percent) {
            lines.push(`- ${clean(r.label)}: ${pct(l.cur)}${l.ref !== null ? `, contra ${pct(l.ref)}` : ""}.`);
            return;
        }
        const share = rev && rev.row.id !== r.id && rev.cur ? ` Equivale a ${pct(l.cur / rev.cur)} de ${clean(rev.row.label)}${rev.ref && l.ref !== null ? ` (antes, ${pct(l.ref / rev.ref)})` : ""}.` : "";
        const move = l.ref === null || !l.diff ? (l.diff === 0 ? ", sem mudança" : "") : `, ${l.diff > 0 ? "alta" : "queda"} de ${x.fmt(Math.abs(l.diff))}${l.pct !== null ? ` (${pct(l.pct)})` : ""}`;
        lines.push(`- ${clean(r.label)}: ${x.fmt(l.cur)}${move}.${share}`);
    });
    const { top } = topChanges(x.list, 200, x.tots);
    const part = (good: boolean): CompareRow[] => top.filter(t => t.good === good).slice(0, 3);
    const say = (t: CompareRow): string => `- ${clean(t.row.label)}: ${x.fmt(Math.abs(t.diff as number))}${t.pct !== null ? ` (${pct(t.pct)})` : ""}, de ${x.fmt(t.ref ?? 0)} para ${x.fmt(t.cur ?? 0)}.`;
    const up = part(true);
    const down = part(false);
    if (up.length) lines.push("", "O que mais ajudou o resultado:", ...up.map(say));
    if (down.length) lines.push("", "O que mais pesou contra:", ...down.map(say));
    if (x.alerts.length) lines.push("", `Alertas (${x.alerts.length}):`, ...x.alerts.slice(0, 5).map(a => `- ${clean(a.row)} em ${a.column}: ${a.text}, ${a.rule}.`));
    return lines.join("\n");
}
