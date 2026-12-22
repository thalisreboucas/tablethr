/**
 * Agrupamento de colunas: dias → meses, meses → anos e ordem cronológica.
 */

import powerbi from "powerbi-visuals-api";
import { DataColumnInfo, NativeRow } from "./engineTypes";
import { MON_SHORT, MONTH_NAMES, parsePeriod } from "./periods";

import DataViewMatrixNode = powerbi.DataViewMatrixNode;

// ---------------------------------------------------------------------------
// Data nas colunas → Ano › Mês
// ---------------------------------------------------------------------------

/**
 * Se as colunas vierem por dia/trimestre (ou data crua), agrupa em Ano › Mês.
 * Soma os valores (fluxos: DRE/DFC) ou pega o último (saldos: Balanço).
 */
/** Último texto não vazio entre as colunas agrupadas. */
export function lastText(texts: (string | null)[], idx: number[]): string | null {
    for (let k = idx.length - 1; k >= 0; k--) {
        const t = texts[idx[k]];
        if (t) return t;
    }
    return null;
}

export function groupColumnsByMonth(
    dataCols: DataColumnInfo[],
    natives: NativeRow[],
    mode: "sum" | "last",
    measureCount: number,
    valueSourceName: (vsi: number) => string
): { dataCols: DataColumnInfo[]; natives: NativeRow[]; grouped: boolean } {
    const info = dataCols.map(dc => {
        const parts = measureCount > 1 ? dc.path.slice(0, -1) : dc.path;
        return { dc, ym: parsePeriod(parts), parts };
    });
    const usable = info.filter(x => !x.dc.isSubtotal);
    if (!usable.length || usable.some(x => x.ym.year === undefined || x.ym.month === undefined)) {
        return { dataCols, natives, grouped: false };
    }
    const groups = new Map<string, { year: number; month: number; vsi: number; idx: number[]; lins: DataViewMatrixNode[][] }>();
    usable.forEach(x => {
        const key = `${x.dc.valueSourceIndex}|${x.ym.year}|${x.ym.month}`;
        const g = groups.get(key) ?? { year: x.ym.year as number, month: x.ym.month as number, vsi: x.dc.valueSourceIndex, idx: [], lins: [] };
        g.idx.push(dataCols.indexOf(x.dc));
        // Caminho até o nível onde o mês aparece (Ano › Trimestre › Mês), sem o dia.
        const lin = x.dc.lineage;
        if (lin && lin.length) {
            let k = x.parts.length - 1;
            for (let i = 0; i < x.parts.length; i++) {
                const p = parsePeriod(x.parts.slice(0, i + 1));
                if (p.year !== undefined && p.month !== undefined) {
                    k = i;
                    break;
                }
            }
            g.lins.push(lin.slice(0, Math.min(lin.length, k + 1)));
        }
        groups.set(key, g);
    });
    // Coluna de Data (dd/mm/aaaa): sempre vira Ano › Mês, mesmo com uma data só por mês
    // (ex.: lançamentos sempre no dia 1º); senão o cabeçalho mostraria "01/01/2026".
    const dayLevel = usable.some(x => x.parts.some(p => /^\d{1,2}[/.-]\d{1,2}[/.-]\d{4}$/.test(String(p).trim())));
    const alreadyMonthly =
        !dayLevel && Array.from(groups.values()).every(g => g.idx.length === 1) && usable.every(x => x.parts.length <= 2);
    if (alreadyMonthly) return { dataCols, natives, grouped: false };

    const ordered = Array.from(groups.values()).sort((a, b) => a.year - b.year || a.month - b.month || a.vsi - b.vsi);
    const newCols: DataColumnInfo[] = ordered.map(g => {
        // Mesmo nó de mês em todos os dias → seleciona o mês; senão, seleciona todos os dias do mês.
        const lastNodes = Array.from(new Set(g.lins.map(l => l[l.length - 1])));
        const single = g.lins.length > 0 && lastNodes.length === 1;
        return {
            leafIndex: -1,
            valueSourceIndex: g.vsi,
            isSubtotal: false,
            path: measureCount > 1 ? [String(g.year), MONTH_NAMES[g.month], valueSourceName(g.vsi)] : [String(g.year), MONTH_NAMES[g.month]],
            node: single ? lastNodes[0] : undefined,
            lineage: single ? g.lins[0] : undefined,
            lineages: !single && g.lins.length ? g.lins : undefined
        };
    });
    const newNatives = natives.map(n => {
        const values = ordered.map(g => {
            const vals = g.idx.map(i => n.values[i]).filter((v): v is number => v !== null && v !== undefined);
            if (!vals.length) return null;
            return mode === "last" ? vals[vals.length - 1] : vals.reduce((a, b) => a + b, 0);
        });
        // Medidas de texto: o último texto do mês (antes ficavam nas posições antigas das colunas).
        const texts = n.texts ? ordered.map(g => lastText(n.texts!, g.idx)) : undefined;
        return { ...n, values, hasValues: n.hasValues || values.some(v => v !== null), texts };
    });
    return { dataCols: newCols, natives: newNatives, grouped: true };
}

/** Plano para juntar colunas de mês em colunas de ano (mesma medida). */
export interface YearPlan {
    cols: DataColumnInfo[];
    groups: number[][];
    meta: { year: number; vsi: number }[];
    /** Mês (0–11) de cada coluna mensal original. */
    monthOf: (number | undefined)[];
}


/** "jan–nov" quando o ano não tem os 12 meses (ou tem buracos). */
export function monthsNote(months: (number | undefined)[]): string | undefined {
    const ms = Array.from(new Set(months.filter((m): m is number => m !== undefined))).sort((a, b) => a - b);
    if (!ms.length || ms.length === 12) return undefined;
    const contiguous = ms.every((m, i) => i === 0 || m === ms[i - 1] + 1);
    if (ms.length === 1) return MON_SHORT[ms[0]];
    return contiguous ? `${MON_SHORT[ms[0]]}–${MON_SHORT[ms[ms.length - 1]]}` : `${ms.length} meses`;
}

const yearNote = (months: (number | undefined)[], projected: boolean): string | undefined =>
    [monthsNote(months), projected ? "c/ proj." : undefined].filter(Boolean).join(" ") || undefined;

/** keep: quais colunas de mês entram no ano (filtro de meses); sem ele, todas. */
export function planYearGroups(dataCols: DataColumnInfo[], measureCount: number, valueSourceName: (vsi: number) => string, keep?: (i: number) => boolean): YearPlan | null {
    const info = dataCols.map((dc, i) => {
        const parts = measureCount > 1 ? dc.path.slice(0, -1) : dc.path;
        return { dc, i, ym: parsePeriod(parts) };
    });
    const usable = info.filter(x => !x.dc.isSubtotal);
    if (!usable.length || usable.some(x => x.ym.year === undefined)) return null;
    if (!usable.some(x => x.ym.month !== undefined)) return null; // já está em anos
    const map = new Map<string, { year: number; vsi: number; idx: number[] }>();
    usable.forEach(x => {
        if (keep && !keep(x.i)) return;
        const key = `${x.ym.year}|${x.dc.valueSourceIndex}`;
        const g = map.get(key) ?? { year: x.ym.year as number, vsi: x.dc.valueSourceIndex, idx: [] };
        g.idx.push(x.i);
        map.set(key, g);
    });
    const ordered = Array.from(map.values()).sort((a, b) => a.year - b.year || a.vsi - b.vsi);
    const cols = ordered.map(g => {
        // Nó do ano (1º nível da linhagem): seleção, drill-through e dica continuam funcionando.
        const yearNodes = Array.from(new Set(g.idx.map(i => dataCols[i].lineage?.[0]).filter((n): n is DataViewMatrixNode => !!n)));
        const yearNode = yearNodes.length === 1 ? yearNodes[0] : undefined;
        const col: DataColumnInfo = {
            leafIndex: -1,
            valueSourceIndex: g.vsi,
            isSubtotal: false,
            path: measureCount > 1 ? [String(g.year), valueSourceName(g.vsi)] : [String(g.year)],
            node: yearNode,
            lineage: yearNode ? [yearNode] : undefined,
            monthCount: g.idx.length,
            note: yearNote(g.idx.map(i => info[i].ym.month), g.idx.some(i => dataCols[i].projected)),
            ...(g.idx.some(i => dataCols[i].projected) ? { projected: true } : {})
        };
        return col;
    });
    return { cols, groups: ordered.map(g => g.idx), meta: ordered.map(g => ({ year: g.year, vsi: g.vsi })), monthOf: info.map(x => x.ym.month) };
}

/**
 * A consulta vem do ano mais novo para o mais antigo (para o limite de colunas
 * do Power BI cortar os anos velhos). Aqui reorganizamos em ordem cronológica
 * para AH, YoY e PREV compararem com o período anterior correto.
 */
export function sortColumnsChronologically(
    dataCols: DataColumnInfo[],
    natives: NativeRow[],
    measureCount: number
): { dataCols: DataColumnInfo[]; natives: NativeRow[] } {
    const keyed = dataCols.map((dc, i) => {
        const parts = measureCount > 1 ? dc.path.slice(0, -1) : dc.path;
        const ym = parsePeriod(dc.isSubtotal ? parts.slice(0, 1) : parts);
        return { dc, i, year: ym.year, month: dc.isSubtotal ? 99 : ym.month ?? -1 };
    });
    // Precisa reconhecer o ano na maioria das colunas; as não reconhecidas vão para o fim.
    const known = keyed.filter(k => k.year !== undefined).length;
    if (known < Math.max(1, Math.ceil(keyed.length / 2))) return { dataCols, natives };
    const sorted = keyed.slice().sort((a, b) => {
        if (a.year === undefined || b.year === undefined) return a.year === undefined ? (b.year === undefined ? a.i - b.i : 1) : -1;
        return a.year - b.year || a.month - b.month || a.i - b.i;
    });
    if (sorted.every((k, idx) => k.i === idx)) return { dataCols, natives };
    const order = sorted.map(k => k.i);
    return {
        dataCols: order.map(i => dataCols[i]),
        natives: natives.map(n => ({ ...n, values: order.map(i => n.values[i] ?? null), ...(n.texts ? { texts: order.map(i => n.texts?.[i] ?? null) } : {}) }))
    };
}

/**
 * Fecha só alguns anos: cada ano escolhido vira uma coluna; os outros continuam por mês.
 * Devolve as colunas novas e, para cada uma, as colunas originais que ela junta.
 */
export function planPartialYearGroups(
    dataCols: DataColumnInfo[],
    measureCount: number,
    valueSourceName: (vsi: number) => string,
    years: Set<number>,
    keep?: (i: number) => boolean
): { cols: DataColumnInfo[]; groups: number[][] } | null {
    const info = dataCols.map((dc, i) => {
        const parts = measureCount > 1 ? dc.path.slice(0, -1) : dc.path;
        return { dc, i, ym: parsePeriod(parts) };
    });
    if (!info.some(x => !x.dc.isSubtotal && x.ym.year !== undefined && years.has(x.ym.year) && x.ym.month !== undefined)) return null;
    const cols: DataColumnInfo[] = [];
    const groups: number[][] = [];
    const done = new Set<string>();
    info.forEach(x => {
        const y = x.ym.year;
        if (x.dc.isSubtotal || y === undefined || !years.has(y) || x.ym.month === undefined) {
            cols.push(x.dc);
            groups.push([x.i]);
            return;
        }
        const key = `${y}|${x.dc.valueSourceIndex}`;
        if (done.has(key)) return;
        done.add(key);
        const all = info.filter(o => !o.dc.isSubtotal && o.ym.year === y && o.dc.valueSourceIndex === x.dc.valueSourceIndex && o.ym.month !== undefined).map(o => o.i);
        const kept = keep ? all.filter(keep) : all;
        const idx = kept.length ? kept : all;
        const yearNodes = Array.from(new Set(idx.map(i => dataCols[i].lineage?.[0]).filter((n): n is DataViewMatrixNode => !!n)));
        const yearNode = yearNodes.length === 1 ? yearNodes[0] : undefined;
        cols.push({
            leafIndex: -1,
            valueSourceIndex: x.dc.valueSourceIndex,
            isSubtotal: false,
            path: measureCount > 1 ? [String(y), valueSourceName(x.dc.valueSourceIndex)] : [String(y)],
            node: yearNode,
            lineage: yearNode ? [yearNode] : undefined,
            monthCount: idx.length,
            note: yearNote(idx.map(i => info[i].ym.month), idx.some(i => dataCols[i].projected)),
            ...(idx.some(i => dataCols[i].projected) ? { projected: true } : {})
        });
        groups.push(idx);
    });
    return { cols, groups };
}
