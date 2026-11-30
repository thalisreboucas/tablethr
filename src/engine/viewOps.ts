/**
 * Filtros e ordenação da Matriz simples (aplicados sobre o modelo já
 * processado, sem alterar a consulta do Power BI).
 */

import { ColumnFilter, ProcessedModel, ProcessedRow, SortState } from "../types/financialTypes";

function passes(v: number | null, f: ColumnFilter): boolean {
    if (f.op === "nonzero") return v !== null && v !== 0;
    if (v === null) return false;
    const a = f.a ?? 0;
    switch (f.op) {
        case "gt":
            return v > a;
        case "lt":
            return v < a;
        case "eq":
            return v === a;
        case "between": {
            const b = f.b ?? a;
            return v >= Math.min(a, b) && v <= Math.max(a, b);
        }
        default:
            return true;
    }
}

export interface ViewOps {
    filters: Record<string, ColumnFilter>;
    labelFilter: string;
    sort: SortState | null;
}

export function hasViewOps(ops: ViewOps): boolean {
    return Object.keys(ops.filters).length > 0 || !!ops.labelFilter.trim() || !!ops.sort;
}

/** Aplica filtros (mantendo os pais das linhas que passam) e ordenação por irmãos. */
export function applyViewOps(model: ProcessedModel, ops: ViewOps): ProcessedRow[] {
    if (!hasViewOps(ops)) return model.rows;
    const colIndex = new Map(model.columns.map((c, i) => [c.id, i]));
    const rows = model.rows;
    const children = new Map<string | undefined, ProcessedRow[]>();
    rows.forEach(r => {
        const list = children.get(r.parentId) ?? [];
        list.push(r);
        children.set(r.parentId, list);
    });
    const isLeaf = (r: ProcessedRow): boolean => !(children.get(r.id) ?? []).length;
    const valueOf = (r: ProcessedRow, colId: string): number | null => {
        const i = colIndex.get(colId);
        return i === undefined ? null : r.cells[i]?.display ?? null;
    };

    // ---- Filtros (avaliados nas linhas finais) ----
    const keep = new Set<string>();
    const filterEntries = Object.entries(ops.filters);
    const text = ops.labelFilter.trim().toLowerCase();
    const leaves = rows.filter(r => isLeaf(r) && r.kind !== "separator");

    let candidates = leaves.filter(r => {
        if (text && !r.label.toLowerCase().includes(text)) {
            // Passa se algum ancestral contém o texto.
            let p = r.parentId;
            let ok = false;
            while (p) {
                const parent = rows.find(x => x.id === p);
                if (parent && parent.label.toLowerCase().includes(text)) {
                    ok = true;
                    break;
                }
                p = parent?.parentId;
            }
            if (!ok) return false;
        }
        for (const [colId, f] of filterEntries) {
            if (f.op === "top" || f.op === "bottom") continue;
            if (!passes(valueOf(r, colId), f)) return false;
        }
        return true;
    });
    for (const [colId, f] of filterEntries) {
        if (f.op !== "top" && f.op !== "bottom") continue;
        const n = Math.max(1, Math.trunc(f.a ?? 10));
        const sorted = candidates
            .filter(r => valueOf(r, colId) !== null)
            .sort((x, y) => (valueOf(y, colId) as number) - (valueOf(x, colId) as number));
        const chosen = new Set((f.op === "top" ? sorted.slice(0, n) : sorted.slice(-n)).map(r => r.id));
        candidates = candidates.filter(r => chosen.has(r.id));
    }
    const byId = new Map(rows.map(r => [r.id, r]));
    candidates.forEach(r => {
        keep.add(r.id);
        let p = r.parentId;
        while (p) {
            keep.add(p);
            p = byId.get(p)?.parentId;
        }
    });
    const filtering = filterEntries.length > 0 || !!text;

    // ---- Ordenação por irmãos (mantém a árvore) ----
    const out: ProcessedRow[] = [];
    const sortList = (list: ProcessedRow[]): ProcessedRow[] => {
        if (!ops.sort) return list;
        const { columnId, dir } = ops.sort;
        const fixed = (r: ProcessedRow): boolean => r.kind !== "native" || r.id.startsWith("n:__");
        const movable = list.filter(r => !fixed(r));
        const sorted = movable.slice().sort((x, y) => {
            const a = valueOf(x, columnId);
            const b = valueOf(y, columnId);
            if (a === null && b === null) return 0;
            if (a === null) return 1;
            if (b === null) return -1;
            return dir === "asc" ? a - b : b - a;
        });
        let k = 0;
        return list.map(r => (fixed(r) ? r : sorted[k++]));
    };
    const visit = (parentId: string | undefined): void => {
        for (const r of sortList(children.get(parentId) ?? [])) {
            if (filtering && r.kind === "native" && !keep.has(r.id) && !r.id.startsWith("n:__")) continue;
            out.push(r);
            visit(r.id);
        }
    };
    visit(undefined);
    return out;
}
