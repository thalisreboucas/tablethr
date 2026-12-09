/**
 * "Colunas de detalhe": o Power BI manda uma lista no nível do lançamento (consulta de
 * tabela, sem subtotais). Aqui ela vira uma matriz em memória (níveis = campos de Linhas
 * + Colunas de detalhe; colunas = campos de Colunas × medidas), para o resto do visual
 * funcionar igual. Lançamentos idênticos em todos os campos são somados, como na
 * Tabela nativa.
 */

import powerbi from "powerbi-visuals-api";
import DataView = powerbi.DataView;
import DataViewMetadataColumn = powerbi.DataViewMetadataColumn;
import DataViewMatrixNode = powerbi.DataViewMatrixNode;
import PrimitiveValue = powerbi.PrimitiveValue;

const hasRole = (c: DataViewMetadataColumn, r: string): boolean => !!c.roles && !!c.roles[r];

function keyOf(v: PrimitiveValue): string {
    if (v === null || v === undefined) return "∅";
    if (v instanceof Date) return "d" + v.getTime();
    return typeof v + ":" + String(v);
}

function compareValues(a: PrimitiveValue, b: PrimitiveValue): number {
    if (a === b) return 0;
    if (a === null || a === undefined) return 1;
    if (b === null || b === undefined) return -1;
    const na = a instanceof Date ? a.getTime() : typeof a === "number" ? a : NaN;
    const nb = b instanceof Date ? b.getTime() : typeof b === "number" ? b : NaN;
    if (!isNaN(na) && !isNaN(nb)) return na - nb;
    return 0; // texto: mantém a ordem em que apareceu
}

interface TreeNode {
    value: PrimitiveValue | null;
    children: Map<string, TreeNode>;
    sums: Map<number, number>;
    texts: Map<number, PrimitiveValue>;
    identity?: unknown;
    order: number;
}

export function isTableDataView(dv: DataView | undefined): boolean {
    return !!dv?.table && !dv.matrix;
}

export function tableToMatrix(dv: DataView): DataView {
    const t = dv.table!;
    const tRows: PrimitiveValue[][] = t.rows ?? [];
    const cols = t.columns;
    const rowCols = [...cols.filter(c => hasRole(c, "rows")), ...cols.filter(c => hasRole(c, "details") && !hasRole(c, "rows"))];
    const colCols = cols.filter(c => hasRole(c, "columns"));
    const measures = [...cols.filter(c => hasRole(c, "values")), ...cols.filter(c => hasRole(c, "prevPeriod") && !hasRole(c, "values"))];
    const styleCol = cols.find(c => hasRole(c, "rowStyleField"));
    const sources = styleCol ? [...measures, styleCol] : measures;
    const nm = sources.length;
    const ix = (c: DataViewMetadataColumn): number => cols.indexOf(c);

    // Colunas: caminhos distintos dos campos de Colunas.
    const colPaths: PrimitiveValue[][] = [];
    const colIndex = new Map<string, number>();
    for (const r of tRows) {
        const path = colCols.map(c => r[ix(c)]);
        const k = path.map(keyOf).join("|");
        if (!colIndex.has(k)) {
            colIndex.set(k, colPaths.length);
            colPaths.push(path);
        }
    }
    const colOrder = colPaths.map((_, i) => i).sort((a, b) => {
        for (let l = 0; l < colCols.length; l++) {
            const d = compareValues(colPaths[a][l], colPaths[b][l]);
            if (d) return d;
        }
        return a - b;
    });
    const colPos = new Map<number, number>(colOrder.map((orig, pos) => [orig, pos]));
    const nColLeaves = Math.max(1, colPaths.length);

    // Linhas: árvore pelos campos de Linhas + Colunas de detalhe.
    let order = 0;
    const root: TreeNode = { value: null, children: new Map(), sums: new Map(), texts: new Map(), order: 0 };
    tRows.forEach((r, ri) => {
        const ck = colCols.map(c => keyOf(r[ix(c)])).join("|");
        const leafCol = colCols.length ? colPos.get(colIndex.get(ck) as number) ?? 0 : 0;
        let node = root;
        const chain: TreeNode[] = [];
        for (const c of rowCols) {
            const v = r[ix(c)];
            const k = keyOf(v);
            let next = node.children.get(k);
            if (!next) {
                next = { value: v, children: new Map(), sums: new Map(), texts: new Map(), order: order++ };
                node.children.set(k, next);
            }
            chain.push(next);
            node = next;
        }
        if (t.identity && t.identity[ri] && node !== root) node.identity = t.identity[ri];
        measures.forEach((m, k) => {
            const v = r[ix(m)];
            const slot = leafCol * nm + k;
            if (typeof v === "number" && isFinite(v)) {
                for (const n of chain) n.sums.set(slot, (n.sums.get(slot) ?? 0) + v);
            } else if (v !== null && v !== undefined) {
                for (const n of chain) if (!n.texts.has(slot)) n.texts.set(slot, v);
            }
        });
        if (styleCol) {
            const v = r[ix(styleCol)];
            const slot = leafCol * nm + measures.length;
            if (v !== null && v !== undefined) for (const n of chain) if (!n.texts.has(slot)) n.texts.set(slot, v);
        }
    });

    const toNode = (n: TreeNode, level: number): DataViewMatrixNode => {
        const values: { [k: number]: powerbi.DataViewMatrixNodeValue } = {};
        n.sums.forEach((v, slot) => (values[slot] = { value: v, valueSourceIndex: slot % nm }));
        n.texts.forEach((v, slot) => {
            if (!(slot in values)) values[slot] = { value: v, valueSourceIndex: slot % nm };
        });
        const out: DataViewMatrixNode = { level, value: n.value as PrimitiveValue, levelValues: [{ value: n.value as PrimitiveValue, levelSourceIndex: 0 }], values };
        if (n.identity) (out as { identity?: unknown }).identity = n.identity;
        if (n.children.size) out.children = Array.from(n.children.values()).map(c => toNode(c, level + 1));
        return out;
    };

    // Colunas: árvore Colunas › medidas (como o Power BI manda na matriz).
    const measureKids = (level: number): DataViewMatrixNode[] => sources.map((_, k) => ({ level, levelSourceIndex: k }));
    const buildCols = (paths: PrimitiveValue[][], level: number): DataViewMatrixNode[] => {
        if (level >= colCols.length) return measureKids(level);
        const groups = new Map<string, PrimitiveValue[][]>();
        const firstVal = new Map<string, PrimitiveValue>();
        for (const p of paths) {
            const k = keyOf(p[level]);
            if (!groups.has(k)) {
                groups.set(k, []);
                firstVal.set(k, p[level]);
            }
            groups.get(k)!.push(p);
        }
        return Array.from(groups.entries()).map(([k, ps]) => ({
            level,
            value: firstVal.get(k),
            levelValues: [{ value: firstVal.get(k) as PrimitiveValue, levelSourceIndex: 0 }],
            children: buildCols(ps, level + 1)
        }));
    };
    const orderedPaths = colOrder.map(i => colPaths[i]);

    const matrix: powerbi.DataViewMatrix = {
        rows: { levels: rowCols.map(c => ({ sources: [c] })), root: { children: Array.from(root.children.values()).map(c => toNode(c, 0)) } as DataViewMatrixNode },
        columns: {
            levels: [...colCols.map(c => ({ sources: [c] })), { sources }],
            root: { children: colCols.length ? buildCols(orderedPaths, 0) : measureKids(0) } as DataViewMatrixNode
        },
        valueSources: sources
    };
    void nColLeaves;
    const out: DataView = { ...dv, matrix };
    delete (out as { table?: unknown }).table;
    (out as { fromTable?: boolean }).fromTable = true;
    return out;
}
