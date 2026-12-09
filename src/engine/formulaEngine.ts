/**
 * Motor de cálculo estilo Excel sobre a grade financeira.
 *
 * - Linhas calculadas: a fórmula é avaliada para CADA coluna de dados.
 * - Colunas calculadas: a fórmula é avaliada para CADA linha.
 * - Avaliação preguiçosa com memo: a ordem de dependência é resolvida
 *   automaticamente e ciclos retornam #CIRC!.
 *
 * Regras de referência:
 *   Em fórmula de LINHA (contexto = coluna atual):
 *     [Conta] / [R3] / [F1]  → valor da linha na coluna atual
 *     [Actual] / [C2]        → valor da linha atual na coluna indicada
 *     $[Conta]$              → linha fixa (âncora), coluna atual
 *   Em fórmula de COLUNA (contexto = linha atual, coluna base):
 *     [Actual] / [C2] / [K1] → valor da linha atual na coluna indicada
 *     [CurrentRow]           → valor da linha atual na coluna base
 *     [Conta] / $[Conta]$    → valor da linha indicada na coluna base
 *   Intervalos: [R1]:[R5] (linhas na ordem exibida) ou [C1]:[C3] (colunas).
 */

import { ColumnModel, FormulaErrorCode, SignFlipMode } from "../types/financialTypes";
import { EvalContext, ScalarValue, err, evaluateFormula, isError } from "./formulaParser";

export interface EngineRow {
    id: string;
    code: string;
    labels: string[];
    kind: "native" | "calculated" | "separator" | "header";
    formula?: string;
    signFlip: SignFlipMode;
    /** Valores base (linhas nativas e linhas manuais sem fórmula), por coluna de dados. */
    base: (number | null)[];
    /** Provisão somada por cima do resultado da fórmula (linhas calculadas), por coluna. */
    extra?: (number | null)[];
    /** Linha informativa: fica fora dos intervalos (SUM(R1:R20)); referência direta funciona. */
    informative?: boolean;
}

export interface EngineResult {
    value: number | null;
    error?: FormulaErrorCode;
}

const CURRENT_ROW_ALIASES = new Set(["CURRENTROW", "LINHAATUAL", "THISROW"]);

export class GridEvaluator {
    private readonly rowByKey = new Map<string, number>();
    private readonly colByKey = new Map<string, number>();
    private readonly colIndexById = new Map<string, number>();
    private readonly memo = new Map<number, EngineResult>();
    private readonly visiting = new Set<number>();
    private readonly nCols: number;

    constructor(private readonly rows: EngineRow[], private readonly columns: ColumnModel[]) {
        this.nCols = columns.length;
        rows.forEach((r, i) => {
            if (r.kind === "separator") return;
            this.registerRow(r.code, i, true);
            r.labels.forEach(l => this.registerRow(l, i, false));
        });
        columns.forEach((c, i) => {
            this.colIndexById.set(c.id, i);
            this.registerCol(c.code, i, true);
            this.registerCol(c.label, i, false);
            if (c.style.alias) this.registerCol(c.style.alias, i, false);
        });
    }

    private norm(s: string): string {
        return s.trim().toLowerCase();
    }

    private registerRow(key: string, idx: number, force: boolean): void {
        if (!key) return;
        const k = this.norm(key);
        if (force || !this.rowByKey.has(k)) this.rowByKey.set(k, idx);
    }

    private registerCol(key: string, idx: number, force: boolean): void {
        if (!key) return;
        const k = this.norm(key);
        if (force || !this.colByKey.has(k)) this.colByKey.set(k, idx);
    }

    public findRow(name: string): number | undefined {
        return this.rowByKey.get(this.norm(name));
    }

    public findColumn(name: string): number | undefined {
        return this.colByKey.get(this.norm(name));
    }

    public get(rowIdx: number, colIdx: number): EngineResult {
        const key = rowIdx * (this.nCols + 1) + colIdx;
        const cached = this.memo.get(key);
        if (cached) return cached;
        if (this.visiting.has(key)) return { value: null, error: "#CIRC!" };
        this.visiting.add(key);
        let result: EngineResult;
        try {
            result = this.compute(rowIdx, colIdx);
        } finally {
            this.visiting.delete(key);
        }
        this.memo.set(key, result);
        return result;
    }

    private compute(rowIdx: number, colIdx: number): EngineResult {
        const row = this.rows[rowIdx];
        const col = this.columns[colIdx];
        if (!row || !col) return { value: null, error: "#REF!" };
        if (row.kind === "separator" || row.kind === "header") return { value: null };

        let res: EngineResult;
        if (col.kind === "calculated") {
            if (!col.formula || !col.formula.trim()) return { value: null };
            res = this.toResult(evaluateFormula(col.formula, this.columnContext(rowIdx, colIdx)));
        } else if (row.kind === "calculated") {
            // Linha sem fórmula: usa os valores digitados (provisões), se houver.
            if (!row.formula || !row.formula.trim()) {
                const v = col.valueSourceIndex >= 0 ? row.base[colIdx] : null;
                return { value: v === undefined ? null : v };
            }
            res = this.toResult(evaluateFormula(row.formula, this.rowContext(rowIdx, colIdx)));
            const x = row.extra && col.valueSourceIndex >= 0 ? row.extra[colIdx] : null;
            if (!res.error && x !== null && x !== undefined) res = { value: (res.value ?? 0) + x };
        } else {
            const dataIdx = col.valueSourceIndex >= 0 ? colIdx : -1;
            const v = dataIdx >= 0 ? row.base[colIdx] : null;
            res = { value: v === undefined ? null : v };
        }

        if (!res.error && res.value !== null && row.signFlip === "calculation" && col.kind === "data") {
            res = { value: -res.value };
        }
        return res;
    }

    private toResult(v: number | null | { error: FormulaErrorCode }): EngineResult {
        if (isError(v)) return { value: null, error: v.error };
        return { value: v };
    }

    private asScalar(r: EngineResult): ScalarValue {
        return r.error ? err(r.error) : r.value;
    }

    private baseColumnIndex(colIdx: number): number {
        const col = this.columns[colIdx];
        if (col.baseColumnId) {
            const b = this.colIndexById.get(col.baseColumnId);
            if (b !== undefined && b !== colIdx) return b;
        }
        const firstData = this.columns.findIndex(c => c.kind === "data");
        return firstData >= 0 ? firstData : 0;
    }

    private rowRange(from: number, to: number): number[] {
        const [a, b] = from <= to ? [from, to] : [to, from];
        const out: number[] = [];
        for (let i = a; i <= b; i++) {
            const r = this.rows[i];
            if (r.informative) continue;
            if (r.kind === "native" || r.kind === "calculated") out.push(i);
        }
        return out;
    }

    /** Coluna de dados anterior/seguinte com a mesma medida (ex.: Fev Actual → Jan Actual). */
    private shiftedColumn(colIdx: number, offset: number): number | null {
        const col = this.columns[colIdx];
        if (!col || col.kind !== "data" || col.derived) return null;
        const step = offset < 0 ? -1 : 1;
        let remaining = Math.abs(offset);
        for (let i = colIdx + step; i >= 0 && i < this.columns.length; i += step) {
            const c = this.columns[i];
            if (c.kind === "data" && !c.derived && !c.isSubtotal && c.valueSourceIndex === col.valueSourceIndex) {
                remaining--;
                if (remaining === 0) return i;
            }
        }
        return null;
    }

    private rowContext(rowIdx: number, colIdx: number): EvalContext {
        return {
            shift: (offset: number): EvalContext | null => {
                const target = this.shiftedColumn(colIdx, offset);
                return target === null ? null : this.rowContext(rowIdx, target);
            },
            resolveRef: (name: string): ScalarValue => {
                const n = this.norm(name).replace(/\s+/g, "");
                if (CURRENT_ROW_ALIASES.has(n.toUpperCase())) return err("#CIRC!");
                const r = this.findRow(name);
                if (r !== undefined) return this.asScalar(this.get(r, colIdx));
                const c = this.findColumn(name);
                if (c !== undefined) return this.asScalar(this.get(rowIdx, c));
                return err("#REF!");
            },
            resolveRange: (from: string, to: string): ScalarValue[] => {
                const ra = this.findRow(from);
                const rb = this.findRow(to);
                if (ra !== undefined && rb !== undefined) {
                    return this.rowRange(ra, rb).map(i => this.asScalar(this.get(i, colIdx)));
                }
                const ca = this.findColumn(from);
                const cb = this.findColumn(to);
                if (ca !== undefined && cb !== undefined) {
                    const [a, b] = ca <= cb ? [ca, cb] : [cb, ca];
                    const out: ScalarValue[] = [];
                    for (let i = a; i <= b; i++) out.push(this.asScalar(this.get(rowIdx, i)));
                    return out;
                }
                return [err("#REF!")];
            }
        };
    }

    private columnContext(rowIdx: number, colIdx: number): EvalContext {
        const base = this.baseColumnIndex(colIdx);
        return {
            shift: (offset: number): EvalContext | null => {
                const target = this.shiftedColumn(base, offset);
                if (target === null) return null;
                const self = this;
                // Mesma fórmula de coluna, mas com a coluna base deslocada.
                return {
                    resolveRef: (name: string, absolute: boolean): ScalarValue => {
                        const n = self.norm(name).replace(/\s+/g, "");
                        if (CURRENT_ROW_ALIASES.has(n.toUpperCase())) return self.asScalar(self.get(rowIdx, target));
                        const r = self.findRow(name);
                        if (r !== undefined && (absolute || self.findColumn(name) === undefined)) {
                            return self.asScalar(self.get(r, target));
                        }
                        const c = self.findColumn(name);
                        if (c !== undefined) return self.asScalar(self.get(rowIdx, c));
                        return err("#REF!");
                    },
                    resolveRange: (from: string, to: string): ScalarValue[] => {
                        const ra = self.findRow(from);
                        const rb = self.findRow(to);
                        if (ra === undefined || rb === undefined) return [err("#REF!")];
                        return self.rowRange(ra, rb).map(i => self.asScalar(self.get(i, target)));
                    }
                };
            },
            resolveRef: (name: string, absolute: boolean): ScalarValue => {
                const n = this.norm(name).replace(/\s+/g, "");
                if (CURRENT_ROW_ALIASES.has(n.toUpperCase())) return this.asScalar(this.get(rowIdx, base));
                if (absolute) {
                    const r = this.findRow(name);
                    if (r !== undefined) return this.asScalar(this.get(r, base));
                }
                const c = this.findColumn(name);
                if (c !== undefined) return this.asScalar(this.get(rowIdx, c));
                const r = this.findRow(name);
                if (r !== undefined) return this.asScalar(this.get(r, base));
                return err("#REF!");
            },
            resolveRange: (from: string, to: string): ScalarValue[] => {
                const ca = this.findColumn(from);
                const cb = this.findColumn(to);
                if (ca !== undefined && cb !== undefined) {
                    const [a, b] = ca <= cb ? [ca, cb] : [cb, ca];
                    const out: ScalarValue[] = [];
                    for (let i = a; i <= b; i++) out.push(this.asScalar(this.get(rowIdx, i)));
                    return out;
                }
                const ra = this.findRow(from);
                const rb = this.findRow(to);
                if (ra !== undefined && rb !== undefined) {
                    return this.rowRange(ra, rb).map(i => this.asScalar(this.get(i, base)));
                }
                return [err("#REF!")];
            }
        };
    }
}
