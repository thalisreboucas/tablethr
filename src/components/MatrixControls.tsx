/**
 * Controles da Matriz simples: barra (busca, tabela/gráfico) e menu do
 * cabeçalho da coluna (ordenar, filtrar, top N, gráfico na coluna).
 */

import * as React from "react";
import {
    ColumnFilter,
    ColumnModel,
    FilterOp,
    MatrixConfig,
    MicroChartType,
    SortState,
    TotalsPatch
} from "../types/financialTypes";

// ---------------------------------------------------------------------------
// Barra da matriz
// ---------------------------------------------------------------------------

export interface MatrixToolbarProps {
    config: MatrixConfig;
    columns: ColumnModel[];
    levelNames: string[];
    search: string;
    activeFilters: number;
    onSearch: (v: string) => void;
    onClearAll: () => void;
    onConfig: (patch: Partial<MatrixConfig>) => void;
    showRowTotal: boolean;
    showColumnTotal: boolean;
    canEdit: boolean;
    onTotals: (patch: TotalsPatch) => void;
}

export const MatrixToolbar: React.FC<MatrixToolbarProps> = ({
    config,
    columns,
    levelNames,
    search,
    activeFilters,
    onSearch,
    onClearAll,
    onConfig,
    showRowTotal,
    showColumnTotal,
    canEdit,
    onTotals
}) => {
    const dataCols = columns.filter(c => !c.derived);
    return (
        <div className="fs-mbar">
            <input className="fs-mbar-search" placeholder="Buscar conta…" value={search} onChange={e => onSearch(e.target.value)} />
            {activeFilters ? (
                <button type="button" className="fs-chip active" onClick={onClearAll} title="Limpar filtros e ordenação">
                    {activeFilters} filtro(s) ×
                </button>
            ) : null}
            {canEdit ? (
                <div className="fs-mseg" title="Totais (salvos no relatório)">
                    <button type="button" className={showRowTotal ? "active" : ""} onClick={() => onTotals({ row: !showRowTotal })}>
                        Σ Linha Total
                    </button>
                    <button type="button" className={showColumnTotal ? "active" : ""} onClick={() => onTotals({ column: !showColumnTotal })}>
                        Σ Coluna Total
                    </button>
                </div>
            ) : null}
            <div className="fs-mbar-right">
                <div className="fs-mseg">
                    {(["table", "both", "chart"] as const).map(v => (
                        <button key={v} type="button" className={config.view === v ? "active" : ""} onClick={() => onConfig({ view: v })}>
                            {{ table: "Tabela", both: "Tabela + Gráfico", chart: "Gráfico" }[v]}
                        </button>
                    ))}
                </div>
                {config.view !== "table" ? (
                    <>
                        <select value={config.chartType} onChange={e => onConfig({ chartType: e.target.value as MatrixConfig["chartType"] })}>
                            <option value="bar">Barras</option>
                            <option value="column">Colunas</option>
                            <option value="line">Linhas (por período)</option>
                        </select>
                        <select value={config.chartColumnId} onChange={e => onConfig({ chartColumnId: e.target.value })}>
                            <option value="">1ª coluna</option>
                            {dataCols.map(c => (
                                <option key={c.id} value={c.id}>
                                    {c.path.join(" › ")}
                                </option>
                            ))}
                        </select>
                        {levelNames.length > 1 ? (
                            <select value={config.chartLevel} onChange={e => onConfig({ chartLevel: Number(e.target.value) })}>
                                {levelNames.map((n, i) => (
                                    <option key={i} value={i}>
                                        Por {n}
                                    </option>
                                ))}
                            </select>
                        ) : null}
                        <select value={config.chartTop} onChange={e => onConfig({ chartTop: Number(e.target.value) })}>
                            {[5, 10, 15, 20, 30].map(n => (
                                <option key={n} value={n}>
                                    Top {n}
                                </option>
                            ))}
                        </select>
                    </>
                ) : null}
            </div>
        </div>
    );
};

// ---------------------------------------------------------------------------
// Menu do cabeçalho
// ---------------------------------------------------------------------------

export interface ColumnMenuProps {
    column: ColumnModel;
    x: number;
    y: number;
    filter?: ColumnFilter;
    sort: SortState | null;
    chartType: MicroChartType;
    canEditCharts: boolean;
    onSort: (dir: "asc" | "desc" | null) => void;
    onFilter: (f: ColumnFilter | null) => void;
    onChart: (type: MicroChartType) => void;
    onClose: () => void;
}

const OPS: { op: FilterOp; label: string }[] = [
    { op: "gt", label: "Maior que" },
    { op: "lt", label: "Menor que" },
    { op: "between", label: "Entre" },
    { op: "eq", label: "Igual a" },
    { op: "nonzero", label: "Sem vazios / zeros" },
    { op: "top", label: "Top N (maiores)" },
    { op: "bottom", label: "Bottom N (menores)" }
];

function parseNum(s: string): number | undefined {
    const t = s.trim().replace(/\./g, "").replace(",", ".");
    if (!t) return undefined;
    const n = Number(t);
    return isFinite(n) ? n : undefined;
}

export const ColumnMenu: React.FC<ColumnMenuProps> = ({
    column,
    x,
    y,
    filter,
    sort,
    chartType,
    canEditCharts,
    onSort,
    onFilter,
    onChart,
    onClose
}) => {
    const [op, setOp] = React.useState<FilterOp>(filter?.op ?? "gt");
    const [a, setA] = React.useState(filter?.a !== undefined ? String(filter.a) : op === "top" || op === "bottom" ? "10" : "");
    const [b, setB] = React.useState(filter?.b !== undefined ? String(filter.b) : "");
    const sorted = sort && sort.columnId === column.id ? sort.dir : null;
    const needsA = op !== "nonzero";

    const apply = (): void => {
        const fa = parseNum(a);
        if (needsA && fa === undefined) return;
        onFilter({ op, a: fa, b: op === "between" ? parseNum(b) : undefined });
        onClose();
    };

    return (
        <div className="fs-cmenu" style={{ left: x, top: y }} onClick={e => e.stopPropagation()} onMouseDown={e => e.stopPropagation()}>
            <div className="fs-cmenu-title">{column.path.join(" › ")}</div>
            <button type="button" className={sorted === "desc" ? "active" : ""} onClick={() => { onSort(sorted === "desc" ? null : "desc"); onClose(); }}>
                ↓ Maior para menor
            </button>
            <button type="button" className={sorted === "asc" ? "active" : ""} onClick={() => { onSort(sorted === "asc" ? null : "asc"); onClose(); }}>
                ↑ Menor para maior
            </button>
            <div className="fs-cmenu-sep" />
            <div className="fs-cmenu-form">
                <select value={op} onChange={e => {
                    const v = e.target.value as FilterOp;
                    setOp(v);
                    if ((v === "top" || v === "bottom") && !a) setA("10");
                }}>
                    {OPS.map(o => (
                        <option key={o.op} value={o.op}>
                            {o.label}
                        </option>
                    ))}
                </select>
                {needsA ? (
                    <input
                        autoFocus
                        value={a}
                        placeholder={op === "top" || op === "bottom" ? "N" : "valor"}
                        onChange={e => setA(e.target.value)}
                        onKeyDown={e => e.key === "Enter" && apply()}
                    />
                ) : null}
                {op === "between" ? <input value={b} placeholder="e" onChange={e => setB(e.target.value)} onKeyDown={e => e.key === "Enter" && apply()} /> : null}
                <div className="fs-cmenu-actions">
                    {filter ? (
                        <button type="button" className="fs-cmenu-link" onClick={() => { onFilter(null); onClose(); }}>
                            Limpar filtro
                        </button>
                    ) : <span />}
                    <button type="button" className="fs-cmenu-apply" onClick={apply}>
                        Filtrar
                    </button>
                </div>
            </div>
            {canEditCharts ? (
                <>
                    <div className="fs-cmenu-sep" />
                    <div className="fs-cmenu-label">Gráfico na coluna</div>
                    <div className="fs-cmenu-chips">
                        {(["none", "databar", "badge", "sparkline"] as MicroChartType[]).map(t => (
                            <button key={t} type="button" className={chartType === t ? "active" : ""} onClick={() => onChart(t)}>
                                {{ none: "Nenhum", databar: "Barra", badge: "Seta ▲▼", sparkline: "Tendência", bullet: "", }[t as "none" | "databar" | "badge" | "sparkline" | "bullet"]}
                            </button>
                        ))}
                    </div>
                </>
            ) : null}
        </div>
    );
};
