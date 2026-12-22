/**
 * Balanço Patrimonial lado a lado: Ativo à esquerda, Passivo + Patrimônio Líquido
 * à direita, indicadores de liquidez embaixo. Mostra um único período (o último
 * mês visível no filtro), porque balanço é saldo numa data.
 */

import * as React from "react";
import { BalanceSide, CellValue, ColumnModel, FinancialSpec, NumberFormatSpec, PeriodInfo, ProcessedModel, ProcessedRow } from "../types/financialTypes";
import { formatNumber } from "../engine/formatter";

const MONTHS = ["Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho", "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"];

export const normalizeLabel = (s: string): string =>
    s
        .normalize("NFD")
        .replace(/[̀-ͯ]/g, "")
        .toLowerCase()
        .replace(/^[\s\d.\-–()=+*:]+/, "")
        .trim();

/** Lado do balanço pelo nome da conta (Ativo..., Passivo..., Patrimônio Líquido...). */
export function autoSide(label: string): BalanceSide | undefined {
    const l = normalizeLabel(label);
    if (/^patrimonio liquido|^pl\b/.test(l) || /patrimonio liquido/.test(l)) return "equity";
    if (/^ativo/.test(l)) return "asset";
    if (/^passivo/.test(l)) return "liability";
    return undefined;
}

export interface BalanceBlock {
    side: BalanceSide;
    /** Linha que vira a barra escura (ou undefined = total calculado). */
    bar?: ProcessedRow;
    barValue: number | null;
    barText: string;
    /** Linhas que viram faixas (Circulante, Não Circulante...). */
    sections: ProcessedRow[];
}

export interface BalanceLayout {
    column?: ColumnModel;
    columnIndex: number;
    periodLabel: string;
    asset: BalanceBlock;
    liability: BalanceBlock;
    equity: BalanceBlock & { computed: boolean };
    kpis: { label: string; value: string; hint: string }[];
    classified: boolean;
}

const sumValues = (vals: (number | null)[]): number | null => {
    const nums = vals.filter((v): v is number => v !== null);
    return nums.length ? nums.reduce((a, b) => a + b, 0) : null;
};

export function buildBalanceLayout(
    model: ProcessedModel,
    spec: FinancialSpec,
    periods: PeriodInfo[],
    locale: string
): BalanceLayout {
    // Coluna: último período visível da primeira medida.
    const dataCols = model.columns.filter(c => c.kind === "data" && !c.derived && !c.isSubtotal);
    const firstMeasure = dataCols[0]?.valueSourceIndex;
    const sameMeasure = dataCols.filter(c => c.valueSourceIndex === firstMeasure);
    // O período mais recente pela data: na tela os anos podem estar do mais novo para o mais antigo.
    const when = new Map(periods.map(p => [p.key, p.year === undefined ? -1 : p.year * 12 + (p.month ?? 11)]));
    const column = sameMeasure.reduce<ColumnModel | undefined>((best, c) => (!best || (when.get(c.periodKey ?? "") ?? -1) >= (when.get(best.periodKey ?? "") ?? -1) ? c : best), undefined);
    const columnIndex = column ? model.columns.indexOf(column) : -1;

    const period = column ? periods.find(p => p.key === column.periodKey) : undefined;
    const periodLabel =
        period && period.month !== undefined && period.year !== undefined
            ? `${MONTHS[period.month]}/${period.year}`
            : column
            ? column.path.join(" › ")
            : "";

    const theme = spec.theme;
    const fmt: NumberFormatSpec = {
        ...spec.defaultFormat,
        negative: theme.negativeStyle ?? spec.defaultFormat.negative,
        ...(theme.valuePrefix ? { prefix: theme.valuePrefix } : {}),
        ...(theme.valueDecimals !== undefined && theme.valueDecimals >= 0 ? { decimals: theme.valueDecimals } : {})
    };
    const fmtValue = (v: number | null): string => (v === null ? "—" : formatNumber(v, fmt, locale));
    const cellOf = (r: ProcessedRow): CellValue | undefined => (columnIndex >= 0 ? r.cells[columnIndex] : undefined);
    const valueOf = (r: ProcessedRow): number | null => cellOf(r)?.display ?? null;

    // Lado de cada linha: escolhido no Studio > nome da conta > herdado do pai.
    const byId = new Map(model.rows.map(r => [r.id, r]));
    const sideOf = new Map<string, BalanceSide | "none" | undefined>();
    for (const r of model.rows) {
        if (r.kind === "separator") continue;
        const explicit = spec.rows[r.id]?.bsSide;
        const inherited = r.parentId ? sideOf.get(r.parentId) : undefined;
        sideOf.set(r.id, explicit ?? autoSide(r.label) ?? inherited);
    }
    const roots = (side: BalanceSide): ProcessedRow[] =>
        model.rows.filter(r => {
            if (sideOf.get(r.id) !== side || r.kind === "separator") return false;
            const p = r.parentId ? byId.get(r.parentId) : undefined;
            return !p || sideOf.get(p.id) !== side;
        });
    const kidsMap = new Map<string, ProcessedRow[]>();
    model.rows.forEach(x => {
        if (x.parentId) kidsMap.set(x.parentId, [...(kidsMap.get(x.parentId) ?? []), x]);
    });
    const childrenOf = (r: ProcessedRow): ProcessedRow[] => kidsMap.get(r.id) ?? [];

    const makeBlock = (side: BalanceSide): BalanceBlock => {
        const rs = roots(side);
        if (rs.length === 1 && childrenOf(rs[0]).some(c => sideOf.get(c.id) === side)) {
            const bar = rs[0];
            let v = valueOf(bar);
            // Passivo que contém o PL dentro: a barra mostra só o passivo.
            if (side === "liability" && v !== null) {
                const nestedEquity = roots("equity").filter(e => {
                    let p = e.parentId;
                    while (p) {
                        if (p === bar.id) return true;
                        p = byId.get(p)?.parentId;
                    }
                    return false;
                });
                const eq = sumValues(nestedEquity.map(valueOf));
                if (eq !== null) v = v - eq;
            }
            return {
                side,
                bar,
                barValue: v,
                barText: v === valueOf(bar) ? cellOf(bar)?.text || fmtValue(v) : fmtValue(v),
                sections: childrenOf(bar).filter(c => sideOf.get(c.id) === side)
            };
        }
        const v = sumValues(rs.map(valueOf));
        return { side, barValue: v, barText: fmtValue(v), sections: rs };
    };

    const asset = makeBlock("asset");
    const liability = makeBlock("liability");
    const eqRoots = roots("equity");
    let equity: BalanceLayout["equity"];
    if (eqRoots.length) {
        const b = makeBlock("equity");
        equity = { ...b, computed: false };
    } else {
        const a = asset.barValue;
        const p = liability.barValue;
        const v = a !== null && p !== null ? a - Math.abs(p) : null;
        equity = { side: "equity", barValue: v, barText: fmtValue(v), sections: [], computed: true };
    }

    // ---- Indicadores ----
    const find = (test: (l: string) => boolean, side?: BalanceSide): ProcessedRow | undefined =>
        model.rows
            .filter(r => test(normalizeLabel(r.label)) && (!side || sideOf.get(r.id) === side))
            .sort((a, b) => a.depth - b.depth)[0];
    const ac = find(l => /^ativo circulante/.test(l));
    const pc = find(l => /^passivo circulante/.test(l));
    const est = find(l => /estoque/.test(l), "asset");
    const disp = find(l => /disponivel|caixa|banco|aplicac/.test(l), "asset");
    const AC = ac ? valueOf(ac) : null;
    const PC = pc ? valueOf(pc) : null;
    const pcAbs = PC !== null ? Math.abs(PC) : null;
    const ratio = (n: number | null): string =>
        n === null || pcAbs === null || pcAbs === 0 ? "—" : (n / pcAbs).toLocaleString(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const kpis: BalanceLayout["kpis"] = [];
    if (AC !== null && PC !== null) {
        kpis.push({ label: "Capital de giro", value: fmtValue(AC - pcAbs!), hint: "Ativo Circulante − Passivo Circulante" });
        kpis.push({ label: "Liquidez corrente", value: ratio(AC), hint: "Ativo Circulante ÷ Passivo Circulante" });
        if (est) kpis.push({ label: "Liquidez seca", value: ratio(AC - (valueOf(est) ?? 0)), hint: `(Ativo Circulante − ${est.label}) ÷ Passivo Circulante` });
        if (disp) kpis.push({ label: "Liquidez imediata", value: ratio(valueOf(disp)), hint: `${disp.label} ÷ Passivo Circulante` });
    }

    return {
        column,
        columnIndex,
        periodLabel,
        asset,
        liability,
        equity,
        kpis,
        classified: roots("asset").length > 0 || roots("liability").length > 0
    };
}

// ---------------------------------------------------------------------------
// Componente
// ---------------------------------------------------------------------------

export interface BalanceSheetViewProps {
    model: ProcessedModel;
    spec: FinancialSpec;
    periods: PeriodInfo[];
    locale: string;
    showKpis: boolean;
    collapsed: Set<string>;
    onToggle: (id: string) => void;
    selectedIds?: Set<string>;
    onRowClick?: (row: ProcessedRow, e: React.MouseEvent, col?: ColumnModel) => void;
    onContextMenu?: (row: ProcessedRow, col: ColumnModel | undefined, e: React.MouseEvent) => void;
    onHover?: (row: ProcessedRow, col: ColumnModel | null, cell: CellValue | null, e: React.MouseEvent) => void;
    onLeave?: () => void;
}

export const BalanceSheetView: React.FC<BalanceSheetViewProps> = props => {
    const { model, spec, periods, locale, collapsed } = props;
    const L = React.useMemo(() => buildBalanceLayout(model, spec, periods, locale), [model, spec, periods, locale]);
    const kidsOf = React.useMemo(() => {
        const m = new Map<string, ProcessedRow[]>();
        model.rows.forEach(x => {
            if (x.parentId && !x.hidden) m.set(x.parentId, [...(m.get(x.parentId) ?? []), x]);
        });
        return m;
    }, [model.rows]);
    const theme = spec.theme;

    const rowEvents = (row: ProcessedRow): React.HTMLAttributes<HTMLDivElement> => {
        const cell = L.columnIndex >= 0 ? row.cells[L.columnIndex] ?? null : null;
        return {
            onClick: e => props.onRowClick?.(row, e, L.column),
            onContextMenu: e => {
                e.preventDefault();
                e.stopPropagation();
                props.onContextMenu?.(row, L.column, e);
            },
            onMouseMove: e => props.onHover?.(row, L.column ?? null, cell, e),
            onMouseLeave: () => props.onLeave?.()
        };
    };

    const valueText = (row: ProcessedRow): string => {
        const c = L.columnIndex >= 0 ? row.cells[L.columnIndex] : undefined;
        return c?.text ?? "";
    };
    const isNeg = (row: ProcessedRow): boolean => {
        const c = L.columnIndex >= 0 ? row.cells[L.columnIndex] : undefined;
        return !!c && c.display !== null && c.display < 0;
    };
    const cellMarks = (row: ProcessedRow): React.ReactNode => {
        const c = L.columnIndex >= 0 ? row.cells[L.columnIndex] : undefined;
        return (
            <>
                {c?.adjusted ? <sup className="fs-adj">*</sup> : null}
                {c?.note ? <span className="fs-note-mark" /> : null}
            </>
        );
    };

    const renderItems = (rows: ProcessedRow[], level: number): React.ReactNode =>
        rows
            .filter(r => !r.hidden && r.kind !== "separator")
            .map(r => {
                const kids = kidsOf.get(r.id) ?? [];
                const open = !collapsed.has(r.id);
                return (
                    <React.Fragment key={r.id}>
                        <div
                            className={`fs-bs-item${props.selectedIds?.has(r.id) ? " selected" : ""}${r.style.bold ? " bold" : ""}`}
                            style={{ paddingLeft: 10 + level * 14 }}
                            {...rowEvents(r)}
                        >
                            {kids.length ? (
                                <button
                                    type="button"
                                    className="fs-bs-toggle"
                                    onClick={e => {
                                        e.stopPropagation();
                                        props.onToggle(r.id);
                                    }}
                                >
                                    {open ? "▾" : "▸"}
                                </button>
                            ) : (
                                <span className="fs-bs-toggle-space" />
                            )}
                            <span className="fs-bs-label">{r.label}</span>
                            <span className={`fs-bs-value${isNeg(r) ? " fs-negative" : ""}`}>
                                {valueText(r)}
                                {cellMarks(r)}
                            </span>
                        </div>
                        {kids.length && open ? renderItems(kids, level + 1) : null}
                    </React.Fragment>
                );
            });

    const renderBar = (label: string, block: BalanceBlock, title?: string): React.ReactNode => (
        <div className="fs-bs-bar" title={title} {...(block.bar ? rowEvents(block.bar) : {})}>
            <span>{label}</span>
            <span>{block.barText}</span>
        </div>
    );

    const renderSections = (block: BalanceBlock): React.ReactNode =>
        block.sections
            .filter(s => !s.hidden)
            .map(s => {
                const kids = kidsOf.get(s.id) ?? [];
                return (
                    <React.Fragment key={s.id}>
                        <div className={`fs-bs-section${props.selectedIds?.has(s.id) ? " selected" : ""}`} {...rowEvents(s)}>
                            <span className="fs-bs-label">{s.label}</span>
                            <span className={`fs-bs-value${isNeg(s) ? " fs-negative" : ""}`}>
                                {valueText(s)}
                                {cellMarks(s)}
                            </span>
                        </div>
                        {renderItems(kids, 0)}
                    </React.Fragment>
                );
            });

    const barLabel = (block: BalanceBlock, fallback: string): string => (block.bar ? (/total/i.test(block.bar.label) ? block.bar.label : `${block.bar.label} Total`) : fallback);

    const style: React.CSSProperties = {
        ["--fs-bs-bar" as string]: theme.accentColor && theme.accentColor !== "#FFFFFF" ? theme.accentColor : "#000000",
        ["--fs-bs-band" as string]: theme.kpiBackground || "#F6F6F6",
        ["--fs-neg" as string]: theme.negativeRed === false ? theme.textColor : theme.negativeColor,
        color: theme.textColor,
        fontFamily: theme.fontFamily ? `"${theme.fontFamily}", "Segoe UI", sans-serif` : undefined,
        fontSize: theme.fontSize
    };

    if (!L.column) return <div className="fs-bs-empty">Sem valores para o período escolhido.</div>;

    return (
        <div className={`fs-bs fs-bs-theme-${theme.style}`} style={style}>
            <div className="fs-bs-head">
                <span className="fs-bs-period">{L.periodLabel}</span>
            </div>
            {!L.classified ? (
                <div className="fs-bs-warn">
                    Não encontrei contas chamadas "Ativo..." e "Passivo...". Abra a tela de edição, clique na conta e escolha o
                    <b> Lado no balanço</b>.
                </div>
            ) : null}
            <div className="fs-bs-cols">
                <div className="fs-bs-col">
                    {renderBar(barLabel(L.asset, "Ativo Total"), L.asset)}
                    {renderSections(L.asset)}
                </div>
                <div className="fs-bs-col">
                    {renderBar(barLabel(L.liability, "Passivo Total"), L.liability)}
                    {renderSections(L.liability)}
                    <div className="fs-bs-gap" />
                    {renderBar(L.equity.bar ? L.equity.bar.label : "Patrimônio Líquido", L.equity, L.equity.computed ? "Calculado: Ativo Total − Passivo Total" : undefined)}
                    {renderSections(L.equity)}
                </div>
            </div>
            {props.showKpis && L.kpis.length ? (
                <div className="fs-bs-kpis">
                    {L.kpis.map(k => (
                        <div key={k.label} className="fs-bs-kpi" title={k.hint}>
                            <div className="fs-bs-kpi-label">{k.label}</div>
                            <div className="fs-bs-kpi-value">{k.value}</div>
                        </div>
                    ))}
                </div>
            ) : null}
        </div>
    );
};
