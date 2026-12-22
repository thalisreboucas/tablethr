/**
 * Projeção até dezembro: completa os meses que faltam do último ano com dados.
 * Os meses criados são colunas normais (entram em totais, fórmulas, AV e provisões), marcadas como projetadas.
 */
import { DataColumnInfo, NativeRow } from "./engineTypes";
import { MONTH_NAMES, MON_SHORT, parsePeriod } from "./periods";
import { ProjectionMode } from "../types/financialTypes";

export interface ProjectionInput {
    dataCols: DataColumnInfo[];
    natives: NativeRow[];
    mode: ProjectionMode;
    measureCount: number;
    /** Medida que mostra até onde há realizado. */
    actualVsi: number;
    /** Medida do orçado (não é projetada; no modo "plan" é a origem). */
    planVsi: number;
    /** Acumulados: valor = mês anterior + origem. Saldo inicial: valor da origem no mês anterior. */
    chains: { id: string; kind: "running" | "lag"; source: string }[];
}

/** Rótulo do mês novo no mesmo jeito dos que já existem ("Janeiro", "jan/26", "01", "2026-01"). */
export function monthLabelLike(sample: string, year: number, month: number): string {
    const s = sample.trim();
    const two = String(month + 1).padStart(2, "0");
    if (/^\d{1,2}$/.test(s)) return s.length === 2 ? two : String(month + 1);
    let m = s.match(/^(\d{4})([-/]?)(\d{2})$/);
    if (m) return `${year}${m[2]}${two}`;
    m = s.match(/^(\d{2})([-/])(\d{4})$/);
    if (m) return `${two}${m[2]}${year}`;
    m = s.match(/^([A-Za-zÀ-ÿ]+)(.*?)(\d{4}|\d{2})?$/);
    const word = m?.[1] ?? "";
    const base = word.length > 3 ? MONTH_NAMES[month] : MON_SHORT[month];
    const name = word && word === word.toUpperCase() ? base.toUpperCase() : /^[A-ZÀ-Þ]/.test(word) ? base[0].toUpperCase() + base.slice(1) : base;
    if (!m?.[3]) return name;
    return `${name}${m[2]}${m[3].length === 2 ? String(year).slice(2) : year}`;
}

export function projectToYearEnd(x: ProjectionInput): { dataCols: DataColumnInfo[]; natives: NativeRow[]; from?: number } {
    const same = { dataCols: x.dataCols, natives: x.natives };
    const pathOf = (dc: DataColumnInfo): string[] => (x.measureCount > 1 ? dc.path.slice(0, -1) : dc.path);
    const when = x.dataCols.map(dc => {
        if (dc.isSubtotal) return null;
        const ym = parsePeriod(pathOf(dc));
        return ym.year === undefined || ym.month === undefined ? null : ym.year * 12 + ym.month;
    });
    const filled = (c: number): boolean => x.natives.some(n => !!n.values[c]);
    let last = -1;
    when.forEach((w, c) => {
        if (w !== null && w > last && x.dataCols[c].valueSourceIndex === x.actualVsi && filled(c)) last = w;
    });
    if (last < 0 || last % 12 === 11) return same;
    const end = Math.floor(last / 12) * 12 + 11;
    const at = new Map<string, number>();
    when.forEach((w, c) => w !== null && at.set(`${w}|${x.dataCols[c].valueSourceIndex}`, c));
    const measures = Array.from(new Set(x.dataCols.filter(dc => !dc.isSubtotal).map(dc => dc.valueSourceIndex))).filter(v => v !== x.planVsi);
    const cols = x.dataCols.slice();
    const values = x.natives.map(n => n.values.slice());
    let any = false;
    const span = x.mode === "avg12" ? 12 : x.mode === "avg6" ? 6 : 3;
    for (let w = last + 1; w <= end; w++) {
        for (const vsi of measures) {
            const model = at.get(`${last}|${vsi}`);
            if (model === undefined) continue;
            let from: number[];
            if (x.mode === "plan") from = [at.get(`${w}|${x.planVsi}`)].filter((c): c is number => c !== undefined);
            else if (x.mode === "lastYear") from = [at.get(`${w - 12}|${vsi}`)].filter((c): c is number => c !== undefined);
            else from = Array.from({ length: span }, (_, k) => at.get(`${last - k}|${vsi}`)).filter((c): c is number => c !== undefined);
            if (!from.length) continue;
            const vals = values.map(v => {
                const xs = from.map(c => v[c]).filter((n): n is number => n !== null && n !== undefined);
                return xs.length ? xs.reduce((a, b) => a + b, 0) / from.length : null;
            });
            if (vals.every(v => v === null)) continue;
            any = true;
            const old = at.get(`${w}|${vsi}`);
            const c = old ?? cols.length;
            if (old === undefined) {
                const ref = cols[model];
                const p = pathOf(ref);
                const path = p.map((part, i) => {
                    const alone = parsePeriod([part]);
                    // "3" sozinho não diz que é mês; no último nível de Ano › Mês é.
                    return i === p.length - 1 || alone.month !== undefined ? monthLabelLike(part, Math.floor(w / 12), w % 12) : /tri|qtr|^q\d/i.test(part) ? part.replace(/\d+/, String(Math.floor((w % 12) / 3) + 1)) : part;
                });
                const yearNode = ref.lineage && ref.lineage.length > 1 ? ref.lineage[0] : undefined;
                cols.push({
                    leafIndex: -1,
                    valueSourceIndex: vsi,
                    isSubtotal: false,
                    path: x.measureCount > 1 ? [...path, ref.path[ref.path.length - 1]] : path,
                    ...(yearNode ? { lineage: [yearNode], node: yearNode } : {}),
                    projected: true,
                    note: "proj."
                });
                at.set(`${w}|${vsi}`, c);
            } else cols[c] = { ...cols[c], projected: true, note: "proj." };
            values.forEach((v, r) => (v[c] = vals[r]));
            // Acumulado e saldo inicial seguem a conta, não a média.
            const prev = at.get(`${w - 1}|${vsi}`);
            const rowAt = new Map(x.natives.map((n, r) => [n.id, r]));
            for (const kind of ["running", "lag"] as const) {
                x.chains.filter(k => k.kind === kind).forEach(k => {
                    const r = rowAt.get(k.id);
                    const src = rowAt.get(k.source);
                    if (r === undefined || src === undefined || prev === undefined) return;
                    values[r][c] = kind === "running" ? (values[r][prev] ?? 0) + (values[src][c] ?? 0) : values[src][prev];
                });
            }
        }
    }
    if (!any) return same;
    return {
        dataCols: cols,
        natives: x.natives.map((n, r) => ({
            ...n,
            values: cols.map((_, c) => values[r][c] ?? null),
            ...(n.texts ? { texts: cols.map((_, c) => n.texts?.[c] ?? null) } : {})
        })),
        from: last + 1
    };
}
