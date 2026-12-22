/**
 * Grade financeira estilo AG Grid (Quartz) com colunas fixadas,
 * super-cabeçalhos, árvore [+]/[-], estilos contábeis, micro-gráficos,
 * Master/Detail e virtualização de linhas.
 */

import { withTransparency } from "../engine/appearance";
import * as React from "react";
import { CellValue, ColumnModel, FinancialSpec, GridDensity, ProcessedModel, ProcessedRow } from "../types/financialTypes";
import { BulletChart, DataBar, DetailPanel, SemanticBadge, Sparkline } from "./InCellCharts";

export interface FinancialGridProps {
    /** Modo de edição: o aviso de "Nenhuma linha" mostra o que o Power BI entregou. */
    diagnostics?: boolean;
    /** Clique no ano do cabeçalho: abre/fecha os meses daquele ano. */
    onYearToggle?: (year: number) => void;
    model: ProcessedModel;
    /** Células que bateram numa regra de alerta ("linha|coluna" → regra). */
    alertCells?: Map<string, string>;
    spec: FinancialSpec;
    collapsed: Set<string>;
    onToggle: (rowId: string) => void;
    onExpandAll?: () => void;
    onCollapseAll?: () => void;
    expandedDetails: Set<string>;
    onToggleDetail: (rowId: string) => void;
    selectedIds?: Set<string>;
    activeRowId?: string;
    referencedIds?: Set<string>;
    referencedColumnIds?: Set<string>;
    pickMode?: boolean;
    studio?: boolean;
    onRowClick?: (row: ProcessedRow, e: React.MouseEvent) => void;
    onHeaderClick?: (col: ColumnModel, e: React.MouseEvent) => void;
    onHeaderContextMenu?: (col: ColumnModel, e: React.MouseEvent) => void;
    onHeaderDoubleClick?: (col: ColumnModel, e: React.MouseEvent) => void;
    onRowDoubleClick?: (row: ProcessedRow, e: React.MouseEvent) => void;
    /** Edição: + (inserir abaixo), × (excluir/ocultar) e arrastar linhas. */
    onRowAdd?: (row: ProcessedRow) => void;
    onRowRemove?: (row: ProcessedRow) => void;
    onRowMove?: (sourceId: string, targetId: string) => void;
    onColumnAdd?: (col: ColumnModel, e: React.MouseEvent) => void;
    onColumnRemove?: (col: ColumnModel) => void;
    /** Marcas no cabeçalho (filtro/ordenação) e cabeçalho clicável (Matriz simples). */
    headerMarks?: Record<string, string>;
    headerMenus?: boolean;
    /** Cabeçalhos de período clicáveis para drill down. */
    drillableHeaders?: boolean;
    /** Linha em negrito: AV / AH / YoY também ficam em negrito. */
    boldAnalysis?: boolean;
    onRowContextMenu?: (row: ProcessedRow, e: React.MouseEvent) => void;
    /** Clique numa célula (tela de edição: provisionar / modificar valor). */
    onCellClick?: (row: ProcessedRow, col: ColumnModel, e: React.MouseEvent) => void;
    activeCell?: { rowId: string; colId: string };
    /** Células marcadas na seleção múltipla ("linha|coluna"). */
    selectedCellKeys?: Set<string>;
    /** Duplo clique numa célula de valor (Studio: editar direto). */
    onCellDoubleClick?: (row: ProcessedRow, col: ColumnModel, e: React.MouseEvent) => void;
    /** Se devolver algo, substitui o conteúdo da célula (editor em linha). */
    renderCellEditor?: (row: ProcessedRow, col: ColumnModel) => React.ReactNode | null;
    /** Botão direito numa célula: menu do Power BI com conta + coluna (drill-through). */
    onCellContextMenu?: (row: ProcessedRow, col: ColumnModel, e: React.MouseEvent) => void;
    onCellHover?: (row: ProcessedRow, col: ColumnModel | null, cell: CellValue | null, e: React.MouseEvent) => void;
    onCellLeave?: () => void;
    onBackgroundClick?: () => void;
    /** Larguras escolhidas arrastando o cabeçalho ("__label" = coluna das contas, "__all" = todas as de valor). */
    widths?: Record<string, number>;
    onWidth?: (key: string, width: number | null, all?: boolean) => void;
}

const ROW_HEIGHT: Record<GridDensity, number> = { compact: 24, normal: 30, comfortable: 38 };
const SEPARATOR_HEIGHT = 10;
const DETAIL_HEIGHT = 176;
const OVERSCAN = 8;
const LABEL_WIDTH = 280;
const DEFAULT_COL_WIDTH = 112;

type GridItem = { type: "row"; row: ProcessedRow } | { type: "detail"; row: ProcessedRow };

function upperBound(offsets: number[], value: number): number {
    let lo = 0;
    let hi = offsets.length - 1;
    while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (offsets[mid] <= value) lo = mid + 1;
        else hi = mid;
    }
    return lo;
}

export const FinancialGrid: React.FC<FinancialGridProps> = props => {
    const {
        model,
        spec,
        collapsed,
        onToggle,
        expandedDetails,
        onToggleDetail,
        selectedIds,
        activeRowId,
        referencedIds,
        referencedColumnIds,
        pickMode,
        studio
    } = props;
    const theme = spec.theme;
    const baseRowHeight = ROW_HEIGHT[theme.density] ?? ROW_HEIGHT.normal;
    // AV/AH abaixo do valor: linha mais alta para caber a segunda linha.
    const rowHeight = model.stacked ? baseRowHeight + Math.round(theme.fontSize * 1.1) : baseRowHeight;
    const headerRowHeight = baseRowHeight;
    const scrollRef = React.useRef<HTMLDivElement>(null);
    const [scrollTop, setScrollTop] = React.useState(0);
    const [dragId, setDragId] = React.useState<string | null>(null);
    const [dropId, setDropId] = React.useState<string | null>(null);
    const [viewport, setViewport] = React.useState(600);
    const [viewW, setViewW] = React.useState(0);
    const headerHeight = model.headerRows.length * (headerRowHeight + 2);

    React.useLayoutEffect(() => {
        const el = scrollRef.current;
        if (!el) return undefined;
        const update = (): void => {
            setViewport(el.clientHeight || 600);
            setViewW(el.clientWidth);
        };
        update();
        const ro = new ResizeObserver(update);
        ro.observe(el);
        return () => ro.disconnect();
    }, []);

    // ---- Linhas visíveis (oculta filhos de nós recolhidos) ----
    const items = React.useMemo<GridItem[]>(() => {
        const byId = new Map(model.rows.map(r => [r.id, r]));
        const isCollapsedBranch = (r: ProcessedRow): boolean => {
            let p = r.parentId;
            while (p) {
                if (collapsed.has(p)) return true;
                p = byId.get(p)?.parentId;
            }
            return false;
        };
        const md = spec.masterDetail;
        const out: GridItem[] = [];
        for (const r of model.rows) {
            if (r.hidden && !studio) continue;
            if (isCollapsedBranch(r)) continue;
            out.push({ type: "row", row: r });
            const detailAllowed = md.enabled && (md.rowIds.length === 0 || md.rowIds.includes(r.id));
            if (detailAllowed && expandedDetails.has(r.id) && r.hasValues) out.push({ type: "detail", row: r });
        }
        return out;
    }, [model.rows, collapsed, expandedDetails, spec.masterDetail, studio]);

    const offsets = React.useMemo(() => {
        const o = [0];
        for (const it of items) {
            const h =
                it.type === "detail" ? DETAIL_HEIGHT : it.row.kind === "separator" ? SEPARATOR_HEIGHT : rowHeight;
            o.push(o[o.length - 1] + h);
        }
        return o;
    }, [items, rowHeight]);

    const totalHeight = offsets[offsets.length - 1];
    const bodyTop = Math.max(0, scrollTop - headerHeight);
    const start = Math.max(0, upperBound(offsets, bodyTop) - 1 - OVERSCAN);
    const end = Math.min(items.length, upperBound(offsets, bodyTop + viewport) + OVERSCAN);
    const padTop = offsets[start];
    const padBottom = totalHeight - offsets[end];

    // ---- Escalas para Data Bars ----
    const colIndex = React.useMemo(() => new Map(model.columns.map((c, i) => [c.id, i])), [model.columns]);
    const dataBarScale = React.useMemo(() => {
        const scale = new Map<string, { min: number; max: number }>();
        model.columns.forEach((c, ci) => {
            if (c.microChart?.type !== "databar") return;
            let min = 0;
            let max = 0;
            for (const r of model.rows) {
                if (r.style.preset !== "normal" || r.hidden) continue;
                const v = r.cells[ci]?.display;
                if (v === null || v === undefined) continue;
                min = Math.min(min, v);
                max = Math.max(max, v);
            }
            scale.set(c.id, { min, max });
        });
        return scale;
    }, [model]);

    const dataColumnIds = React.useMemo(
        () => model.columns.filter(c => c.kind === "data").map(c => c.id),
        [model.columns]
    );

    const cellOf = (row: ProcessedRow, colId: string | undefined): CellValue | null => {
        if (!colId) return null;
        const i = colIndex.get(colId);
        return i === undefined ? null : row.cells[i] ?? null;
    };

    const renderChart = (row: ProcessedRow, col: ColumnModel, cell: CellValue): React.ReactNode => {
        const mc = col.microChart;
        if (!mc || !row.hasValues) return null;
        const h = rowHeight;
        switch (mc.type) {
            case "bullet": {
                const a = cellOf(row, mc.actualColumnId)?.display ?? null;
                const t = cellOf(row, mc.targetColumnId)?.display ?? null;
                const max = Math.max(Math.abs(a ?? 0), Math.abs(t ?? 0)) * 1.2;
                return (
                    <BulletChart
                        actual={a}
                        target={t}
                        scaleMax={max}
                        height={h}
                        color={mc.positiveColor}
                        title={`Realizado ${cellOf(row, mc.actualColumnId)?.text ?? ""} | Meta ${cellOf(row, mc.targetColumnId)?.text ?? ""}`}
                    />
                );
            }
            case "sparkline": {
                const ids = mc.seriesColumnIds && mc.seriesColumnIds.length ? mc.seriesColumnIds : dataColumnIds;
                const values = ids.map(id => cellOf(row, id)?.display ?? null);
                return (
                    <Sparkline
                        values={values}
                        type={mc.sparklineType ?? "line"}
                        height={h}
                        color={mc.positiveColor}
                        negativeColor={mc.negativeColor}
                    />
                );
            }
            case "databar": {
                const s = dataBarScale.get(col.id) ?? { min: 0, max: 1 };
                return (
                    <DataBar
                        value={cell.display}
                        minValue={s.min}
                        maxValue={s.max}
                        height={h}
                        color={mc.positiveColor}
                        negativeColor={mc.negativeColor}
                    />
                );
            }
            case "badge":
                return (
                    <SemanticBadge
                        value={cell.display}
                        text={cell.text}
                        invert={mc.invertSemantic}
                        positiveColor={mc.positiveColor}
                        negativeColor={mc.negativeColor}
                    />
                );
            default:
                return null;
        }
    };

    const renderCell = (row: ProcessedRow, col: ColumnModel, ci: number): React.ReactNode => {
        const cell = row.cells[ci] ?? { raw: null, display: null, text: "" };
        const mc = col.microChart;
        const classes = ["fs-cell", "fs-num"];
        if (cell.error) classes.push("fs-error");
        if (cell.display !== null && cell.display < 0) classes.push("fs-negative");
        if (cell.neutral) classes.push("fs-neutral");
        if (col.derived?.type === "total") classes.push("fs-col-total");
        if (cell.adjusted) classes.push("fs-adjusted");
        if (cell.note) classes.push("fs-has-note");
        const alert = props.alertCells?.get(`${row.id}|${col.id}`);
        if (alert) classes.push("fs-alert");
        if (col.projected) classes.push("fs-projected");
        if (props.activeCell && props.activeCell.rowId === row.id && props.activeCell.colId === col.id) classes.push("fs-cell-active");
        if (props.selectedCellKeys?.has(`${row.id}|${col.id}`)) classes.push("fs-cell-multi");
        if (col.derived?.type === "av" || col.derived?.type === "ah" || col.derived?.type === "yoy") classes.push("fs-col-analysis");
        if (referencedColumnIds?.has(col.id)) classes.push("fs-col-ref");
        const star = cell.adjusted ? <sup className="fs-adj">*</sup> : null;
        let content: React.ReactNode = cell.sub ? (
            <span className="fs-stack">
                <span className="fs-stack-main">
                    {cell.text}
                    {star}
                </span>
                <span className="fs-stack-sub">{cell.sub}</span>
            </span>
        ) : (
            <>
                {cell.text}
                {star}
            </>
        );
        if (mc && !cell.error && row.kind !== "separator" && row.kind !== "header") {
            const chart = renderChart(row, col, cell);
            if (chart) {
                classes.push(`fs-cell-chart fs-cell-${mc.type}`);
                content =
                    mc.type === "badge" ? (
                        chart
                    ) : (
                        <span className="fs-chart-wrap">
                            <span className="fs-chart-box">{chart}</span>
                            {mc.showValue !== false ? <span className="fs-chart-value">{cell.text}</span> : null}
                        </span>
                    );
            }
        }
        const editor = props.renderCellEditor?.(row, col);
        if (editor) {
            classes.push("fs-cell-editing");
            content = editor;
        }
        const tdStyle: React.CSSProperties = {};
        if (cell.color) tdStyle.color = cell.color;
        if (cell.background) tdStyle.background = cell.background;
        if (cell.bold) tdStyle.fontWeight = 700;
        return (
            <td
                key={col.id}
                className={classes.join(" ")}
                style={cell.color || cell.background || cell.bold ? tdStyle : undefined}
                onMouseMove={e => props.onCellHover?.(row, col, cell, e)}
                onMouseLeave={() => props.onCellLeave?.()}
                title={
                    [
                        alert ? `Alerta: ${alert}` : "",
                        cell.note ? `Obs.: ${cell.note}` : "",
                        cell.adjusted
                            ? `Valor ajustado (provisão/modificação). Original: ${cell.original === null || cell.original === undefined ? "—" : cell.original.toLocaleString("pt-BR")}`
                            : ""
                    ]
                        .filter(Boolean)
                        .join("\n") || undefined
                }
                onClick={props.onCellClick ? e => {
                    e.stopPropagation();
                    props.onCellClick?.(row, col, e);
                } : undefined}
                onDoubleClick={props.onCellDoubleClick ? e => {
                    e.stopPropagation();
                    props.onCellDoubleClick?.(row, col, e);
                } : undefined}
                onContextMenu={
                    props.onCellContextMenu
                        ? e => {
                              e.preventDefault();
                              e.stopPropagation();
                              props.onCellContextMenu?.(row, col, e);
                          }
                        : undefined
                }
            >
                {cell.note ? <span className="fs-note-mark" aria-label="Tem observação" /> : null}
                {content}
            </td>
        );
    };

    const editable = !!props.onRowAdd;
    const dragProps = (row: ProcessedRow): React.HTMLAttributes<HTMLTableRowElement> & { draggable?: boolean } =>
        editable
            ? {
                  draggable: true,
                  onDragStart: e => {
                      setDragId(row.id);
                      e.dataTransfer.effectAllowed = "move";
                      try {
                          e.dataTransfer.setData("text/plain", row.id);
                      } catch {
                          // alguns hosts bloqueiam setData
                      }
                  },
                  onDragOver: e => {
                      if (!dragId) return;
                      e.preventDefault();
                      if (dropId !== row.id) setDropId(row.id);
                  },
                  onDrop: e => {
                      e.preventDefault();
                      if (dragId && dragId !== row.id) props.onRowMove?.(dragId, row.id);
                      setDragId(null);
                      setDropId(null);
                  },
                  onDragEnd: () => {
                      setDragId(null);
                      setDropId(null);
                  }
              }
            : {};

    const rowTools = (row: ProcessedRow): React.ReactNode =>
        editable ? (
            <span className="fs-row-tools" onClick={e => e.stopPropagation()} onDoubleClick={e => e.stopPropagation()}>
                <span className="fs-row-drag" title="Arraste para mover">⋮⋮</span>
                <button type="button" className="fs-row-add" title="Inserir linha abaixo" onClick={() => props.onRowAdd?.(row)}>
                    +
                </button>
                <button
                    type="button"
                    className="fs-row-del"
                    title={row.kind === "native" ? (row.hidden ? "Mostrar linha" : "Ocultar linha") : "Excluir linha"}
                    onClick={() => props.onRowRemove?.(row)}
                >
                    {row.kind === "native" && row.hidden ? "◌" : "×"}
                </button>
            </span>
        ) : null;

    const renderRow = (row: ProcessedRow): React.ReactNode => {
        const st = row.style;
        const classes = ["fs-row", `fs-preset-${st.preset}`, `fs-kind-${row.kind}`];
        if (row.hasChildren && st.preset === "normal") classes.push("fs-has-children");
        if (row.hasChildren && !collapsed.has(row.id)) classes.push("fs-open-branch");
        if (st.bold) classes.push("fs-row-bold");
        if (st.borderTop) classes.push(`fs-bt-${st.borderTop}`);
        if (st.borderBottom) classes.push(`fs-bb-${st.borderBottom}`);
        if (row.hidden) classes.push("fs-row-hidden");
        if (selectedIds?.has(row.id)) classes.push("fs-selected");
        if (activeRowId === row.id) classes.push("fs-active");
        if (referencedIds?.has(row.id)) classes.push("fs-referenced");
        if (pickMode) classes.push("fs-pickable");
        if (dropId === row.id && dragId && dragId !== row.id) classes.push("fs-drop-target");
        if (dragId === row.id) classes.push("fs-dragging");

        const rowStyle: React.CSSProperties = { height: rowHeight };
        if (st.backgroundColor) rowStyle.background = st.backgroundColor;
        else if (st.preset === "kpi") rowStyle.background = theme.kpiBackground;
        if (st.textColor) rowStyle.color = st.textColor;
        if (st.bold) rowStyle.fontWeight = 600;
        if (st.italic) rowStyle.fontStyle = "italic";
        if (st.fontSize) rowStyle.fontSize = `${st.fontSize}px`;
        if (st.fontFamily) rowStyle.fontFamily = `"${st.fontFamily}", "Segoe UI", sans-serif`;

        const md = spec.masterDetail;
        const detailAllowed =
            md.enabled && row.hasValues && (md.rowIds.length === 0 || md.rowIds.includes(row.id));

        if (row.kind === "separator") {
            return (
                <tr key={row.id} className={classes.join(" ")} style={{ height: editable ? 18 : SEPARATOR_HEIGHT }}
                    onClick={e => props.onRowClick?.(row, e)}
                    onContextMenu={e => props.onRowContextMenu?.(row, e)}
                    {...dragProps(row)}>
                    <td className="fs-cell fs-pin fs-label" colSpan={model.columns.length + 1}>
                        {rowTools(row)}
                        {studio ? <span className="fs-sep-hint">separador</span> : null}
                    </td>
                </tr>
            );
        }

        return (
            <tr
                key={row.id}
                className={classes.join(" ")}
                style={rowStyle}
                onClick={e => props.onRowClick?.(row, e)}
                onDoubleClick={e => props.onRowDoubleClick?.(row, e)}
                onContextMenu={e => props.onRowContextMenu?.(row, e)}
                {...dragProps(row)}
            >
                <td
                    className="fs-cell fs-pin fs-label"
                    style={{ paddingLeft: 8 + (st.indent ?? 0) * 16 + (st.indentPx ?? 0) }}
                    onMouseMove={e => {
                        // Sobre as setinhas e ferramentas não mostra dica: no Power BI Desktop a dica
                        // é desenhada por cima do visual, na posição do mouse, e engole o clique.
                        const t = e.target as HTMLElement;
                        if (t.closest?.(".fs-tree-toggle, .fs-detail-toggle, .fs-row-tools")) {
                            props.onCellLeave?.();
                            return;
                        }
                        props.onCellHover?.(row, null, null, e);
                    }}
                    onMouseLeave={() => props.onCellLeave?.()}
                >
                    <span className="fs-label-content">
                        {rowTools(row)}
                        {row.hasChildren ? (
                            <button
                                type="button"
                                className="fs-tree-toggle"
                                aria-label={collapsed.has(row.id) ? "Expandir" : "Recolher"}
                                onClick={e => {
                                    e.stopPropagation();
                                    onToggle(row.id);
                                }}
                            >
                                {collapsed.has(row.id) ? "▸" : "▾"}
                            </button>
                        ) : (
                            <span className="fs-tree-spacer" />
                        )}
                        {theme.showRowCodes || studio ? <span className="fs-code">{row.code}</span> : null}
                        {row.kind === "calculated" ? <span className="fs-fx" title={row.formula}>fx</span> : null}
                        <span className="fs-label-text" title={row.label}>{row.label}</span>
                        {detailAllowed ? (
                            <button
                                type="button"
                                className={`fs-detail-toggle${expandedDetails.has(row.id) ? " open" : ""}`}
                                aria-label="Detalhes"
                                onClick={e => {
                                    e.stopPropagation();
                                    onToggleDetail(row.id);
                                }}
                            >
                                {expandedDetails.has(row.id) ? "▴" : "▾"}
                            </button>
                        ) : null}
                    </span>
                </td>
                {row.kind === "header"
                    ? model.columns.map(c => <td key={c.id} className="fs-cell" />)
                    : model.columns.map((c, ci) => renderCell(row, c, ci))}
            </tr>
        );
    };

    const renderDetail = (row: ProcessedRow): React.ReactNode => {
        const dataItems = model.columns
            .map((c, ci) => ({ c, cell: row.cells[ci] }))
            .filter(x => x.c.kind === "data" && x.cell)
            .map(x => ({ label: x.c.path.join(" · "), value: x.cell.display, text: x.cell.text }));
        return (
            <tr key={`${row.id}::detail`} className="fs-detail-row">
                <td colSpan={model.columns.length + 1} className="fs-detail-cell">
                    <div className="fs-detail-sticky">
                        <DetailPanel title={row.label} items={dataItems} height={DETAIL_HEIGHT - 12} accent={theme.accentColor} />
                    </div>
                </td>
            </tr>
        );
    };

    const cssVars = {
        "--fs-text": theme.textColor,
        "--fs-bg": theme.frame?.tableTransparency ? withTransparency(theme.backgroundColor, theme.frame.tableTransparency) : theme.backgroundColor,
        "--fs-head-bg": theme.headerBackground,
        "--fs-head-text": theme.headerTextColor,
        "--fs-line": theme.gridLineColor,
        "--fs-accent": theme.accentColor,
        "--fs-kpi": theme.kpiBackground,
        "--fs-font": `${theme.fontSize}px`,
        fontFamily: theme.fontFamily ? `"${theme.fontFamily}", "Segoe UI", sans-serif` : undefined,
        "--fs-row-h": `${rowHeight}px`,
        "--fs-head-h": `${headerRowHeight}px`,
        "--fs-neg": theme.negativeRed === false ? theme.textColor : theme.negativeColor
    } as React.CSSProperties;

    // ---- Largura das colunas arrastando a borda do cabeçalho ----
    const [liveW, setLiveW] = React.useState<Record<string, number>>({});
    const resizer = (key: string, fallback: number): React.ReactNode =>
        props.onWidth ? (
            <span
                className="fs-resize"
                title="Arraste para mudar a largura · Shift: todas as colunas de valor · duplo clique: volta ao padrão"
                onClick={e => e.stopPropagation()}
                onDoubleClick={e => {
                    e.stopPropagation();
                    props.onWidth?.(key, null);
                }}
                onMouseDown={e => {
                    e.preventDefault();
                    e.stopPropagation();
                    const th = (e.currentTarget.parentElement as HTMLElement | null) ?? null;
                    const startW = th ? th.getBoundingClientRect().width : fallback;
                    const all = e.shiftKey && key !== "__label";
                    const k = all ? "__all" : key;
                    const startX = e.clientX;
                    let w = Math.round(startW);
                    document.body.classList.add("mx-resizing");
                    const move = (ev: MouseEvent): void => {
                        w = Math.max(key === "__label" ? 90 : 40, Math.round(startW + ev.clientX - startX));
                        setLiveW(prev => (all ? { __all: w } : { ...prev, [k]: w }));
                    };
                    const up = (): void => {
                        document.removeEventListener("mousemove", move);
                        document.removeEventListener("mouseup", up);
                        document.body.classList.remove("mx-resizing");
                        setLiveW({});
                        if (Math.abs(w - startW) >= 1) props.onWidth?.(key, w, all);
                    };
                    document.addEventListener("mousemove", move);
                    document.addEventListener("mouseup", up);
                }}
            />
        ) : null;

    // Larguras das colunas (também somadas para a largura da tabela: com "max-content" o
    // conteúdo do cabeçalho alargava a coluna e não deixava estreitar).
    /** AV / AH / YoY: largura que cabe o maior percentual da coluna ("▼ -104,8%" não pode sair cortado). */
    const analysisNeed = React.useMemo(() => {
        const need = new Map<string, number>();
        model.columns.forEach((c, i) => {
            if (c.derived?.type !== "av" && c.derived?.type !== "ah" && c.derived?.type !== "yoy") return;
            const chars = model.rows.reduce((a, r) => Math.max(a, r.cells[i]?.text.length ?? 0), 0);
            // 24 = respiro da célula + a seta ▲▼, mais larga que um número.
            need.set(c.id, Math.min(140, Math.ceil(chars * (theme.fontSize ?? 12) * 0.55 + 24)));
        });
        return need;
    }, [model, theme.fontSize]);
    /**
     * Coluna de contas sem largura escolhida: do tamanho do maior nome (contando as contas fechadas,
     * para não pular ao abrir) e nunca mais de 45% do visual, para sobrar espaço para os números.
     */
    const autoLabelW = React.useMemo(() => {
        const px = (theme.fontSize ?? 12) * 0.56;
        const need = model.rows.reduce((a, r) => Math.max(a, r.label.length * px * (r.style.bold ? 1.07 : 1) + 44 + (r.style.indent ?? 0) * 16 + (r.style.indentPx ?? 0)), 0);
        const head = (model.rowLevelNames.join(" / ").length || 5) * px + 44;
        const max = viewW > 0 ? Math.max(130, viewW * 0.45) : 420;
        return Math.round(Math.min(Math.max(170, need, Math.min(head, 280)), 420, max));
    }, [model.rows, model.rowLevelNames, theme.fontSize, viewW]);
    const labelFree = !studio && (theme.labelWidth ?? LABEL_WIDTH) === LABEL_WIDTH;
    const labelColW = (liveW.__label ?? props.widths?.__label ?? (labelFree ? autoLabelW : theme.labelWidth ?? LABEL_WIDTH)) as number;
    const colBase = (theme.columnWidth ?? DEFAULT_COL_WIDTH) as number;
    const colW = (c: ColumnModel): number =>
        (liveW[c.id] ??
            liveW.__all ??
            props.widths?.[c.id] ??
            props.widths?.__all ??
            (c.derived?.type === "av" || c.derived?.type === "ah" || c.derived?.type === "yoy"
                ? Math.max(c.style.width ?? 64, analysisNeed.get(c.id) ?? 0)
                : c.style.width !== undefined
                  ? c.style.width
                  : c.kind === "data" && (model.stackedCount ?? 0) > 1
                  ? Math.max(colBase, 70 + (model.stackedCount ?? 0) * 62)
                  : colBase)) as number;
    const tableW = labelColW + model.columns.reduce((a, c) => a + colW(c), 0);

    if (model.isEmpty) {
        return (
            <div className="fs-grid fs-empty" style={cssVars}>
                <div className="fs-empty-box">
                    <strong>Financial Studio &amp; Matrix Grid</strong>
                    <p>Adicione campos em <b>Linhas</b> (plano de contas) e <b>Valores</b> (medidas). Use <b>Colunas</b> para períodos como Mês, This Period ou YTD.</p>
                </div>
            </div>
        );
    }

    if (!model.rows.length) {
        return (
            <div className="fs-grid fs-empty" style={cssVars}>
                <div className="fs-empty-box">
                    <strong>Nenhuma linha para mostrar</strong>
                    <p>Os filtros do relatório ou o período escolhido não trazem dados. Ajuste o período na barra ou os filtros da página.</p>
                    {props.diagnostics ? (
                        <p className="fs-empty-diag">
                            O Power BI devolveu a consulta vazia.
                            <br />
                            Linhas: {model.rowLevelNames.map(n => n.trim() || "(campo sem nome)").join(" › ") || "nenhum campo"}
                            <br />
                            Colunas: {(model.columnLevelNames ?? []).map(n => n.trim() || "(campo sem nome)").join(" › ") || "nenhum campo"}
                            <br />
                            Valores: {(model.measureNames ?? []).join(", ") || "nenhuma medida"}
                            <br />
                            Confira se esses campos se relacionam com a tabela da medida e se a medida tem valor nos filtros atuais
                            {(model.columnLevelNames ?? []).length && !model.periods.some(p => p.year !== undefined)
                                ? ". Em Colunas não há data: o esperado é a Data com Ano › Mês."
                                : "."}
                        </p>
                    ) : null}
                </div>
            </div>
        );
    }

    return (
        <div
            className={[
                "fs-grid",
                `fs-density-${theme.density}`,
                theme.style === "card" ? "fs-theme-minimal fs-theme-card" : `fs-theme-${theme.style}`,
                `fs-hlines-${theme.horizontalLines ?? "thin"}`,
                theme.verticalLines ? "fs-vlines" : "",
                theme.headerUppercase ? "fs-head-upper" : "",
                model.stacked ? "fs-stacked" : "",
                pickMode ? "fs-pick-mode" : ""
            ]
                .filter(Boolean)
                .join(" ")}
            style={{ ...cssVars, ["--fs-label-w" as string]: `${labelColW}px` }}
            ref={scrollRef}
            onScroll={e => setScrollTop((e.target as HTMLDivElement).scrollTop)}
            onClick={e => {
                if (e.target === e.currentTarget) props.onBackgroundClick?.();
            }}
        >
            <table className={`fs-table${props.boldAnalysis !== false ? " fs-bold-analysis" : ""}`} role="grid" style={{ width: tableW }}>
                <colgroup>
                    <col style={{ width: labelColW }} />
                    {model.columns.map(c => (
                        <col key={c.id} style={{ width: colW(c) }} />
                    ))}
                </colgroup>
                <thead>
                    {model.headerRows.map((hr, li) => (
                        <tr key={li} className="fs-head-row">
                            {li === 0 ? (
                                <th className="fs-head fs-pin fs-label" rowSpan={model.headerRows.length}>
                                    {props.onExpandAll && model.rows.some(r => r.hasChildren) ? (
                                        <button
                                            type="button"
                                            className="fs-expand-all"
                                            title={collapsed.size ? "Expandir tudo" : "Recolher tudo"}
                                            onClick={collapsed.size ? props.onExpandAll : props.onCollapseAll}
                                        >
                                            {collapsed.size ? "▸" : "▾"}
                                        </button>
                                    ) : null}
                                    <span className="fs-head-label">{model.rowLevelNames.join(" / ") || "Conta"}</span>
                                    {resizer("__label", (theme.labelWidth ?? LABEL_WIDTH) as number)}
                                </th>
                            ) : null}
                            {hr.map((h, hi) => {
                                const col = h.columnId ? model.columns.find(c => c.id === h.columnId) : undefined;
                                const cls = ["fs-head"];
                                if (h.colSpan > 1) cls.push("fs-super");
                                // Ano: o nome acompanha a rolagem, para saber sempre de que ano são os meses.
                                if (li === 0 && h.colSpan > 2 && /^\d{4}$/.test(h.label)) cls.push("fs-super-stick");
                                if (col) cls.push("fs-num");
                                if (col?.kind === "calculated") cls.push("fs-head-calc");
                                const drillable = !!props.drillableHeaders && col?.kind === "data" && !col.derived && !!(col.matrixNodes?.length || col.matrixNode);
                                if (drillable) cls.push("fs-head-drill");
                                if (col && referencedColumnIds?.has(col.id)) cls.push("fs-col-ref");
                                if (col?.projected) cls.push("fs-projected");
                                if (col?.scenario) cls.push(`fs-sc-${col.scenario}`);
                                if (col?.derived && ["dpl", "dplp", "dpy", "dpyp"].includes(col.derived.type)) cls.push("fs-sc-delta");
                                const yearNum = li === 0 && props.onYearToggle && /^\d{4}$/.test(h.label) && model.yearGroup ? Number(h.label) : null;
                                const yearClosed = yearNum !== null && !!model.collapsedYears?.includes(yearNum);
                                if (yearNum !== null) cls.push("fs-year-toggle");
                                return (
                                    <th
                                        key={`${li}-${hi}`}
                                        className={cls.join(" ")}
                                        colSpan={h.colSpan}
                                        rowSpan={h.rowSpan}
                                        title={col ? `${col.code} · ${col.label}${col.formula ? `\n= ${col.formula}` : ""}${drillable ? "\nClique para detalhar (drill down)" : ""}` : h.label}
                                        onClick={e => {
                                            if (yearNum !== null && (!col || yearClosed || h.colSpan > 1)) {
                                                props.onYearToggle?.(yearNum);
                                                return;
                                            }
                                            if (col) props.onHeaderClick?.(col, e);
                                        }}
                                        onDoubleClick={e => col && props.onHeaderDoubleClick?.(col, e)}
                                        onContextMenu={e => {
                                            if (col && props.onHeaderContextMenu) {
                                                e.preventDefault();
                                                props.onHeaderContextMenu(col, e);
                                            }
                                        }}
                                    >
                                        <span className="fs-head-text">
                                            {yearNum !== null ? <span className="fs-year-caret" title={yearClosed ? "Abrir os meses deste ano" : "Fechar os meses deste ano"}>{yearClosed ? "▸ " : "▾ "}</span> : null}
                                            {h.label}
                                        </span>
                                        {col?.headerNote ? <small className="fs-head-note" title={col.projected ? "Valor projetado, não é realizado" : "Ano incompleto: meses que chegaram"}>{col.headerNote}</small> : null}
                                        {drillable ? <span className="fs-head-drill-mark" aria-hidden="true">↓</span> : null}
                                        {props.headerMenus && col ? (
                                            <span className={`fs-head-menu${props.headerMarks?.[col.id] ? " on" : ""}`}>
                                                {props.headerMarks?.[col.id] ?? "▾"}
                                            </span>
                                        ) : null}
                                        {col && h.colSpan === 1 ? resizer(col.id, (theme.columnWidth ?? DEFAULT_COL_WIDTH) as number) : null}
                                        {editable && col && !col.derived ? (
                                            <span className="fs-col-tools" onClick={e => e.stopPropagation()}>
                                                <button type="button" title="Inserir coluna à direita" onClick={e => props.onColumnAdd?.(col, e)}>
                                                    +
                                                </button>
                                                <button
                                                    type="button"
                                                    title={col.kind === "calculated" ? "Excluir coluna" : "Ocultar coluna"}
                                                    onClick={() => props.onColumnRemove?.(col)}
                                                >
                                                    ×
                                                </button>
                                            </span>
                                        ) : null}
                                    </th>
                                );
                            })}
                        </tr>
                    ))}
                </thead>
                <tbody>
                    {padTop > 0 ? (
                        <tr className="fs-spacer" style={{ height: padTop }}>
                            <td colSpan={model.columns.length + 1} />
                        </tr>
                    ) : null}
                    {items.slice(start, end).map(it => (it.type === "row" ? renderRow(it.row) : renderDetail(it.row)))}
                    {padBottom > 0 ? (
                        <tr className="fs-spacer" style={{ height: padBottom }}>
                            <td colSpan={model.columns.length + 1} />
                        </tr>
                    ) : null}
                </tbody>
            </table>
        </div>
    );
};
