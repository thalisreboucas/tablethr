/**
 * Componente raiz: grade no modo leitura, filtro de período pela Data e
 * Studio em modal (abre ao clicar em Editar, some ao fechar).
 */

import * as React from "react";
import {
    AnalysisOptions,
    CellValue,
    ColumnFilter,
    ColumnOrder,
    OpenState,
    MatrixConfig,
    MicroChartType,
    SortState,
    ColumnModel,
    FinancialSpec,
    PeriodInfo,
    ProcessedModel,
    ProcessedRow,
    SpecTheme,
    StatementType,
    TotalsPatch,
    TotalsPosition,
    AverageBase
} from "../types/financialTypes";
import { cloneSpec, serializeSpec } from "../engine/specStore";
import { FinancialGrid } from "./FinancialGrid";
import { StudioEditor } from "./StudioEditor";
import { DEFAULT_PERIOD_UI, PeriodFilter, PeriodSelection, PeriodUi, defaultSelection, hasDatePeriods, visibleKeys } from "./PeriodPicker";
import { ColumnMenu, MatrixToolbar } from "./MatrixControls";
import { MatrixChart } from "./MatrixChart";
import { BalanceSheetView } from "./BalanceSheetView";
import { MatrixTable } from "./MatrixTable";
import { applyViewOps } from "../engine/viewOps";
import { ColumnGroupControl, DrillControl, DrillInfo, DrillRole, DrillType, RowExpandControl, hasDrill } from "./DrillControl";

export type { DrillInfo };

/** Liga/desliga AV, AH e YoY só na visualização (não salva no relatório). */
export type AnalysisOverride = Partial<Pick<AnalysisOptions, "vertical" | "horizontal" | "yoy">>;

export interface HostBridge {
    process: (
        spec: FinancialSpec,
        visiblePeriods: string[] | null,
        analysisOverride?: AnalysisOverride | null,
        flags?: { adjustments: boolean; totalColumn?: boolean; averageColumn?: boolean; groupYears?: boolean; totalsPosition?: TotalsPosition }
    ) => ProcessedModel;
    save: (spec: FinancialSpec) => void;
    setStatementType: (type: StatementType) => void;
    setColumnOrder: (order: ColumnOrder) => void;
    setOpenState: (state: OpenState) => void;
    setOpenEditor: (on: boolean) => void;
    setAnalysis: (patch: Partial<AnalysisOptions>) => void;
    saveMatrix: (config: MatrixConfig) => void;
    setTotals: (patch: TotalsPatch) => void;
    select: (row: ProcessedRow, multi: boolean) => void;
    /** Seleciona várias linhas de uma vez (caixas de seleção da Matriz). Lista vazia limpa. */
    selectRows: (rows: ProcessedRow[]) => void;
    /** Exportar CSV: disponível só se o administrador permitir downloads. */
    canExport: () => Promise<boolean>;
    exportFile: (content: string, fileName: string) => void;
    /** Seleciona a célula (conta + mês): filtra o relatório e serve de alvo do drill-through. */
    selectCell: (row: ProcessedRow, col: ColumnModel, multi: boolean) => void;
    clearSelection: () => void;
    contextMenu: (row: ProcessedRow | null, x: number, y: number, col?: ColumnModel | null) => void;
    showTooltip: (row: ProcessedRow, col: ColumnModel | null, cell: CellValue | null, x: number, y: number) => void;
    hideTooltip: () => void;
    setFocusMode: (on: boolean) => void;
    /** Drill do Power BI em Linhas ou Colunas: subir, descer um nível ou ir ao próximo. */
    drill: (role: DrillRole, type: DrillType) => void;
    /** Drill down num período (clique no cabeçalho do ano). */
    drillInto: (col: ColumnModel) => void;
}


export interface FinancialStudioAppProps {
    spec: FinancialSpec;
    theme: SpecTheme;
    statementType: StatementType;
    analysis: AnalysisOptions;
    columnOrder: ColumnOrder;
    openState: OpenState;
    matrixConfig: MatrixConfig;
    locale: string;
    showRowTotal: boolean;
    showColumnTotal: boolean;
    /** Coluna Média (média dos períodos) ligada no painel de formatação. */
    showAverageColumn?: boolean;
    /** Abrir com as colunas agrupadas por ano (painel de formatação). */
    groupYearsDefault?: boolean;
    /** Onde ficam Total e Média (painel de formatação). */
    totalsPosition?: TotalsPosition;
    /** Média: dividir por meses ou colunas (painel de formatação). */
    averageBase?: AverageBase;
    /** Linha em negrito: AV / AH / YoY também. */
    boldAnalysis?: boolean;
    canEdit: boolean;
    advancedEdit: boolean;
    selectedIds: Set<string>;
    selectedCell?: { rowId: string; colId: string };
    bridge: HostBridge;
    /** Muda a cada update do Power BI para reprocessar dados. */
    dataVersion: number;
    /** Níveis abertos ao carregar (0 = todos). */
    expandLevel: number;
    periodPicker: boolean;
    /** Aparência do filtro de período (botões/lista, estilo, atalhos). */
    periodUi?: PeriodUi;
    /** Balanço: lado a lado (padrão) ou tabela por mês. */
    balanceView?: "sides" | "table";
    balanceKpis?: boolean;
    /** Painel de formatação: desliga todos os gráficos do visual. */
    showCharts?: boolean;
    /** Mostra os botões AV / AH / YoY na tabela. */
    analysisToggles?: boolean;
    /** Botão flutuante "fx Editar" (o Editar do menu do visual continua funcionando). */
    showEditButton?: boolean;
    /** Selo "Dados recebidos" no modo de edição. */
    showDataInfo?: boolean;
    /** Chave "Abrir tela de edição" do painel de formatação. */
    openEditorRequested?: boolean;
    /** O Power BI ainda está enviando dados (fetchMoreData). */
    loadingMore?: boolean;
    /** Muda quando opções do painel de formatação mudam. */
    settingsKey: string;
    /** Drill do Power BI nas linhas e nas colunas. */
    drill?: DrillInfo | null;
}

/** Diagnóstico (só em edição): qual intervalo de dados o Power BI entregou ao visual. */
const DataInfo: React.FC<{ periods: PeriodInfo[]; model: ProcessedModel; drill?: DrillInfo | null }> = ({ periods, model, drill }) => {
    const months = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
    const label = (p: PeriodInfo | undefined): string =>
        !p ? "—" : p.month !== undefined && p.year !== undefined ? `${months[p.month]}/${p.year}` : p.label;
    const dataCols = model.allColumns.filter(c => c.kind === "data" && !c.derived && !c.style.hidden).length;
    const rows = model.rows.filter(r => r.kind === "native").length;
    return (
        <div className="fs-datainfo" title="Aparece só no modo de edição">
            Dados recebidos: {periods.length ? `${label(periods[0])} → ${label(periods[periods.length - 1])} · ` : ""}
            {dataCols} colunas · {rows} linhas
            {" · drill: "}
            {!drill
                ? "indisponível"
                : (["rows", "columns"] as const)
                      .map(k => {
                          const d = drill[k];
                          const n = k === "rows" ? "linhas" : "colunas";
                          return !d ? `${n} –` : `${n} ${d.inferred ? "✓*" : "✓"}`;
                      })
                      .join(", ")}
        </div>
    );
};

export const FinancialStudioApp: React.FC<FinancialStudioAppProps> = ({
    spec,
    theme,
    statementType,
    analysis,
    columnOrder,
    openState,
    matrixConfig,
    locale,
    showRowTotal,
    showColumnTotal,
    showAverageColumn = false,
    groupYearsDefault = false,
    totalsPosition = "both",
    averageBase = "months",
    boldAnalysis = true,
    canEdit,
    advancedEdit,
    selectedIds,
    selectedCell,
    bridge,
    dataVersion,
    expandLevel,
    periodPicker,
    periodUi,
    balanceView = "sides",
    balanceKpis = true,
    showCharts = true,
    analysisToggles,
    showEditButton = false,
    showDataInfo = true,
    openEditorRequested = false,
    loadingMore,
    settingsKey,
    drill = null
}) => {
    const savedText = React.useMemo(() => serializeSpec({ ...spec, theme }), [spec, theme]);
    const [studioOpen, setStudioOpen] = React.useState(false);
    const [draft, setDraftState] = React.useState<FinancialSpec | null>(null);

    // ---- Histórico (Desfazer / Refazer) ----
    const [past, setPast] = React.useState<FinancialSpec[]>([]);
    const [future, setFuture] = React.useState<FinancialSpec[]>([]);
    const lastEdit = React.useRef(0);
    const setDraft = React.useCallback((next: FinancialSpec | null): void => {
        setDraftState(next);
        setPast([]);
        setFuture([]);
    }, []);
    const editDraft = (next: FinancialSpec): void => {
        if (!draft) return;
        const now = Date.now();
        // Digitação contínua (ex.: fórmula) vira um único passo de desfazer.
        if (now - lastEdit.current > 700) setPast(p => [...p.slice(-49), draft]);
        lastEdit.current = now;
        setFuture([]);
        setDraftState(next);
    };
    const undo = (): void => {
        if (!draft || !past.length) return;
        setFuture(f => [draft, ...f].slice(0, 50));
        setDraftState(past[past.length - 1]);
        setPast(p => p.slice(0, -1));
        lastEdit.current = 0;
    };
    const redo = (): void => {
        if (!draft || !future.length) return;
        setPast(p => [...p.slice(-49), draft]);
        setDraftState(future[0]);
        setFuture(f => f.slice(1));
        lastEdit.current = 0;
    };
    const [collapsed, setCollapsed] = React.useState<Set<string>>(new Set());
    const [expandedDetails, setExpandedDetails] = React.useState<Set<string>>(new Set());
    const studioCapable = canEdit;

    // "Editar" no menu do visual (Advanced Edit Mode): abre ao entrar, some ao sair.
    const prevAdvanced = React.useRef(advancedEdit);
    React.useEffect(() => {
        if (advancedEdit && !prevAdvanced.current && studioCapable) setStudioOpen(true);
        if (!advancedEdit && prevAdvanced.current) {
            setStudioOpen(false);
            setDraft(null);
            if (openEditorRequested) bridge.setOpenEditor(false);
        }
        prevAdvanced.current = advancedEdit;
    }, [advancedEdit, studioCapable]);

    // Saiu do modo edição do relatório: fecha o Studio.
    React.useEffect(() => {
        if (!studioCapable && studioOpen) {
            setStudioOpen(false);
            setDraft(null);
        }
    }, [studioCapable, studioOpen]);

    React.useEffect(() => {
        if (studioOpen && !draft) setDraft(cloneSpec({ ...spec, theme }));
    }, [studioOpen, draft, spec, theme]);

    const effectiveSpec = React.useMemo<FinancialSpec>(() => {
        const base = studioOpen && draft ? draft : { ...spec, theme };
        // Gráficos desligados no painel: sem minigráficos dentro das células.
        return showCharts || studioOpen ? base : { ...base, microCharts: [] };
    }, [studioOpen, draft, spec, theme, showCharts]);

    // ---- Filtro de período (Data → Ano + Mês) ----
    const [periods, setPeriods] = React.useState<PeriodInfo[]>([]);
    const [selection, setSelection] = React.useState<PeriodSelection | null>(null);
    const visiblePeriods = React.useMemo(
        () => (periodPicker ? visibleKeys(periods, selection) : null),
        [periodPicker, periods, selection]
    );

    // ---- AV / AH / YoY ligados pelo usuário na tabela ----
    const [analysisOverride, setAnalysisOverride] = React.useState<AnalysisOverride | null>(null);
    React.useEffect(() => setAnalysisOverride(null), [settingsKey]);
    const effAnalysis = { ...analysis, ...(analysisOverride ?? {}) };

    // ---- Coluna Total / Média ligadas pelo usuário na tabela (como AV / AH) ----
    const [totalsOverride, setTotalsOverride] = React.useState<{ column?: boolean; average?: boolean; position?: TotalsPosition } | null>(null);
    React.useEffect(() => setTotalsOverride(null), [settingsKey]);
    const effTotal = totalsOverride?.column ?? showColumnTotal;
    const effAverage = totalsOverride?.average ?? showAverageColumn;
    const effPosition = totalsOverride?.position ?? totalsPosition;

    // ---- Agrupar colunas por ano (dentro do visual) ----
    const [groupYears, setGroupYears] = React.useState(groupYearsDefault);
    React.useEffect(() => setGroupYears(groupYearsDefault), [groupYearsDefault]);

    // Ver com ou sem provisões / valores modificados (só na visualização).
    const [showAdjustments, setShowAdjustments] = React.useState(true);
    const model = React.useMemo(
        () =>
            bridge.process(effectiveSpec, visiblePeriods, studioOpen ? null : analysisOverride, {
                adjustments: studioOpen || showAdjustments,
                groupYears: !studioOpen && groupYears,
                ...(studioOpen || !totalsOverride ? {} : { totalColumn: effTotal, averageColumn: effAverage, totalsPosition: effPosition })
            }),
        // eslint-disable-next-line
        [effectiveSpec, bridge, dataVersion, visiblePeriods, settingsKey, analysisOverride, studioOpen, showAdjustments, totalsOverride, groupYears]
    );
    const yoyMissing = effAnalysis.yoy && model.warnings.some(w => w.startsWith("YoY"));

    const periodsKey = model.periods.map(p => p.key).join("|");
    const hadMonths = React.useRef<boolean | null>(null);
    /** O usuário escolheu o período (não é a seleção automática). */
    const userPicked = React.useRef(false);
    const pickSelection = React.useCallback((sel: PeriodSelection): void => {
        userPicked.current = true;
        setSelection(sel);
    }, []);
    React.useEffect(() => {
        setPeriods(model.periods);
        // Novas datas: volta para o último ano encontrado.
        // Drill (Ano ↔ Ano › Mês): troca de nível volta para a seleção padrão do novo nível.
        const monthsNow = model.periods.some(p => p.month !== undefined);
        const levelChanged = monthsNow !== hadMonths.current;
        hadMonths.current = monthsNow;
        setSelection(prev => {
            const years = new Set(model.periods.map(p => p.year));
            if (levelChanged) {
                // Mês ⇄ Ano: mantém os anos que o usuário escolheu (meses não existem no outro nível).
                if (userPicked.current && prev && !prev.keys && prev.years.length && prev.years.every(y => years.has(y))) {
                    return { years: prev.years, months: [] };
                }
                if (userPicked.current && prev && !prev.keys && !prev.years.length && !prev.months.length) return prev;
                return defaultSelection(model.periods);
            }
            if (prev && !prev.keys && prev.years.every(y => years.has(y))) return prev;
            return defaultSelection(model.periods);
        });
        // eslint-disable-next-line
    }, [periodsKey]);

    const dirty = !!draft && serializeSpec(draft) !== savedText;

    // ---- Matriz simples: filtros, ordenação, gráfico ----
    const isMatrix = statementType === "matrix";
    const bsSides = statementType === "balance" && balanceView !== "table";
    const [filters, setFilters] = React.useState<Record<string, ColumnFilter>>({});
    const [search, setSearch] = React.useState("");
    const [sort, setSort] = React.useState<SortState | null>(null);
    const [colMenu, setColMenu] = React.useState<{ col: ColumnModel; x: number; y: number } | null>(null);
    const [mConfig, setMConfig] = React.useState<MatrixConfig>(matrixConfig);
    const emptySet = React.useMemo(() => new Set<string>(), []);
    // Prévia do balanço no editor: começa com as contas abertas.
    const [studioBsCollapsed, setStudioBsCollapsed] = React.useState<Set<string>>(new Set());
    /** Matriz no formato tabela (estilo SaaS). O formato árvore usa a grade antiga. */
    // A Matriz sempre usa a tabela nova (o formato antigo em grade foi aposentado).
    const mxTable = statementType === "matrix";
    const matrixKey = JSON.stringify(matrixConfig);
    React.useEffect(() => setMConfig(matrixConfig), [matrixKey]); // eslint-disable-line
    const rootRef = React.useRef<HTMLDivElement>(null);

    // ---- Exportar (CSV para Excel) no modo Financeiro ----
    const [exportOk, setExportOk] = React.useState(false);
    React.useEffect(() => {
        let alive = true;
        bridge.canExport().then(ok => alive && setExportOk(ok)).catch(() => undefined);
        return () => {
            alive = false;
        };
        // eslint-disable-next-line
    }, []);

    // ---- Modo compacto (visual estreito): filtro vira Calendário e o resto vai para "Opções" ----
    const [narrow, setNarrow] = React.useState(false);
    const [toolsOpen, setToolsOpen] = React.useState(false);
    const toolsRef = React.useRef<HTMLDivElement>(null);
    React.useLayoutEffect(() => {
        const el = rootRef.current;
        if (!el) return undefined;
        const upd = (): void => setNarrow(el.clientWidth > 0 && el.clientWidth < 720);
        upd();
        const ro = new ResizeObserver(upd);
        ro.observe(el);
        return () => ro.disconnect();
    }, []);
    React.useEffect(() => {
        if (!toolsOpen) return undefined;
        const close = (e: MouseEvent): void => {
            if (toolsRef.current && !toolsRef.current.contains(e.target as Node)) setToolsOpen(false);
        };
        document.addEventListener("mousedown", close);
        return () => document.removeEventListener("mousedown", close);
    }, [toolsOpen]);
    React.useEffect(() => {
        if (!narrow) setToolsOpen(false);
    }, [narrow]);
    const chartBoxRef = React.useRef<HTMLDivElement>(null);
    const [chartBoxH, setChartBoxH] = React.useState(240);
    React.useLayoutEffect(() => {
        const el = chartBoxRef.current;
        if (!el) return undefined;
        const upd = (): void => setChartBoxH(Math.max(120, el.clientHeight));
        upd();
        const ro = new ResizeObserver(upd);
        ro.observe(el);
        return () => ro.disconnect();
        // Recria só quando a caixa do gráfico aparece ou some.
        // eslint-disable-next-line
    }, [statementType, matrixConfig.layout, mConfig.view]);

    const updateMatrix = (patch: Partial<MatrixConfig>): void => {
        const next = { ...mConfig, ...patch };
        setMConfig(next);
        if (canEdit) bridge.saveMatrix(next);
    };
    const setColumnChart = (colId: string, type: MicroChartType): void => {
        const others = mConfig.microCharts.filter(m => m.columnId !== colId);
        updateMatrix({ microCharts: type === "none" ? others : [...others, { columnId: colId, type, showValue: true }] });
    };

    const viewRows = React.useMemo(
        () => (isMatrix ? applyViewOps(model, { filters, labelFilter: search, sort }) : model.rows),
        [isMatrix, model, filters, search, sort]
    );
    const viewModel = React.useMemo(() => (viewRows === model.rows ? model : { ...model, rows: viewRows }), [model, viewRows]);
    const headerMarks = React.useMemo(() => {
        const m: Record<string, string> = {};
        Object.keys(filters).forEach(id => (m[id] = "●"));
        if (sort) m[sort.columnId] = `${m[sort.columnId] ?? ""}${sort.dir === "asc" ? "↑" : "↓"}`;
        return m;
    }, [filters, sort]);
    const activeFilters = Object.keys(filters).length + (search.trim() ? 1 : 0) + (sort ? 1 : 0);
    const levelNames = React.useMemo(() => {
        const names = model.rowLevelNames;
        return Array.from({ length: Math.max(1, model.levelCount) }, (_, i) => names[i] || `Nível ${i + 1}`);
    }, [model.rowLevelNames, model.levelCount]);

    // ---- Expansão ----
    const structureKey = React.useMemo(
        () => model.rows.filter(r => r.hasChildren).map(r => `${r.id}@${r.depth}`).join("|"),
        [model.rows]
    );
    // A opção "Ao abrir o relatório" (padrão: tudo fechado) decide o estado inicial.
    React.useEffect(() => {
        if (expandLevel <= 0) {
            setCollapsed(new Set());
            return;
        }
        setCollapsed(new Set(model.rows.filter(r => r.hasChildren && r.depth >= expandLevel - 1).map(r => r.id)));
        // eslint-disable-next-line
    }, [structureKey, expandLevel]);

    const hasTree = model.rows.some(r => r.hasChildren);
    const allCollapsed = hasTree && model.rows.filter(r => r.hasChildren && r.depth === 0).every(r => collapsed.has(r.id));
    const expandAll = (): void => setCollapsed(new Set());
    const collapseAll = (): void => setCollapsed(new Set(model.rows.filter(r => r.hasChildren).map(r => r.id)));

    const toggleSet = (setter: React.Dispatch<React.SetStateAction<Set<string>>>) => (id: string): void =>
        setter(prev => {
            const n = new Set(prev);
            if (n.has(id)) n.delete(id);
            else n.add(id);
            return n;
        });

    const openStudio = (): void => {
        setStudioOpen(true);
        bridge.setFocusMode(true);
    };

    const closeStudio = (): void => {
        setStudioOpen(false);
        setDraft(null);
        bridge.setFocusMode(false);
        // Desliga a chave "Abrir tela de edição" do painel de formatação.
        if (openEditorRequested) bridge.setOpenEditor(false);
    };

    // Chave do painel de formatação: ligou → abre a tela de edição.
    React.useEffect(() => {
        if (openEditorRequested && studioCapable && !studioOpen) {
            setStudioOpen(true);
            bridge.setFocusMode(true);
        }
        // eslint-disable-next-line
    }, [openEditorRequested, studioCapable]);

    const showFilter = periodPicker && hasDatePeriods(periods) && selection !== null;

    /** CSV no padrão do Excel em português: ";" entre colunas e vírgula decimal. */
    const exportCsv = (): void => {
        const esc = (t: string): string => (/[;"\r\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t);
        const cols = viewModel.columns;
        const lines = [["Conta", ...cols.map(c => c.path.join(" / "))].map(esc).join(";")];
        viewModel.rows
            .filter(r => r.kind !== "separator")
            .forEach(r => {
                const cells = r.cells.map((c, i) => {
                    const col = cols[i];
                    if (c.display === null || c.display === undefined) return "";
                    if (col?.derived && col.derived.type !== "total") return (c.text || "").replace(/[▲▼]\s?/g, "");
                    return String(Math.round(c.display * 100) / 100).replace(".", ",");
                });
                lines.push([esc(`${"  ".repeat(r.depth || 0)}${r.label}`), ...cells.map(esc)].join(";"));
            });
        const name = (model.rowLevelNames[0] || "tabela").replace(/[^\p{L}\p{N} _-]+/gu, "").trim() || "tabela";
        bridge.exportFile("\ufeff" + lines.join("\r\n"), `${name}.csv`);
    };
    const rowDrill = !studioOpen && hasDrill(drill?.rows) ? drill!.rows : null;
    const colDrill = !studioOpen && hasDrill(drill?.columns) ? drill!.columns : null;
    // Agrupar colunas dentro do visual (funciona mesmo sem drill do Power BI).
    const showYearGroup = !studioOpen && !!model.yearGroup;
    // Sem meses para agrupar (ex.: drill do Power BI subiu para Ano): desliga o agrupamento,
    // para as colunas não voltarem agrupadas sem o usuário pedir quando descer de novo.
    React.useEffect(() => {
        if (!model.yearGroup && groupYears && !studioOpen) setGroupYears(false);
        // eslint-disable-next-line
    }, [model.yearGroup]);
    // Na Matriz os controles ficam na barra da própria tabela.
    const topDrill = !mxTable && !bsSides && !!(rowDrill || colDrill || showYearGroup || hasTree);

    return (
        <div
            ref={rootRef}
            className={`fs-root${theme.style === "statement" ? " fs-theme-statement-root" : theme.style === "card" ? " fs-theme-card-root" : ""}`}
            onClick={() => colMenu && setColMenu(null)}
            onContextMenu={e => {
                if (e.defaultPrevented || studioOpen) return;
                e.preventDefault();
                bridge.contextMenu(null, e.clientX, e.clientY);
            }}
        >
            {loadingMore ? <div className="fs-loading">Carregando todos os dados…</div> : null}
            {showFilter || topDrill || (analysisToggles && !isMatrix && !bsSides) || (hasTree && !mxTable) || model.hasAdjustments ? (
                <div className={`fs-topline fs-color-${periodUi?.color ?? "bw"} fs-shape-${periodUi?.shape ?? "square"}${narrow ? " fs-topline-narrow" : ""}`}>
                    {showFilter ? (
                        <PeriodFilter
                            periods={periods}
                            selection={selection!}
                            onChange={pickSelection}
                            ui={narrow ? { ...(periodUi ?? DEFAULT_PERIOD_UI), control: "calendar" } : periodUi}
                        />
                    ) : (
                        <div className="fs-period" />
                    )}
                    <div className="fs-compact-wrap" ref={toolsRef}>
                    {narrow ? (
                        <div className="fs-months fs-compact-btn">
                            <button
                                type="button"
                                className={`fs-month${toolsOpen ? " active" : ""}`}
                                aria-expanded={toolsOpen}
                                title="Linhas, colunas, totais e análises"
                                onClick={() => setToolsOpen(o => !o)}
                            >
                                ⋯ Opções
                            </button>
                        </div>
                    ) : null}
                    <div className={`fs-topline-tools${narrow ? ` fs-compact-tools${toolsOpen ? " open" : ""}` : ""}`}>
                    {topDrill ? (
                        <div className="fs-atoggles fs-drills">
                            {rowDrill ? (
                                <DrillControl role="rows" drill={rowDrill} onDrill={bridge.drill}>
                                    {hasTree ? (
                                        <button
                                            type="button"
                                            className="fs-month fs-drill-tree"
                                            title={allCollapsed ? "Abrir todas as contas (dentro do visual)" : "Fechar todas as contas (dentro do visual)"}
                                            onClick={allCollapsed ? expandAll : collapseAll}
                                        >
                                            {allCollapsed ? "▾ Expandir" : "▸ Recolher"}
                                        </button>
                                    ) : null}
                                </DrillControl>
                            ) : hasTree ? (
                                <RowExpandControl allCollapsed={allCollapsed} onExpand={expandAll} onCollapse={collapseAll} />
                            ) : null}
                            {showYearGroup ? (
                                <ColumnGroupControl grouped={model.yearGroup === "grouped"} onChange={setGroupYears} />
                            ) : colDrill ? (
                                <DrillControl role="columns" drill={colDrill} onDrill={bridge.drill} />
                            ) : null}
                        </div>
                    ) : null}
                    {canEdit && !studioOpen && (totalsOverride || analysisOverride || groupYears !== groupYearsDefault) ? (
                        <div className="fs-atoggles">
                            <button
                                type="button"
                                className="fs-chip fs-chip-save"
                                title="Guardar Total, Média, AV/AH/YoY e Mês/Ano como estão agora como padrão do relatório"
                                onClick={() => {
                                    bridge.setTotals({
                                        column: effTotal,
                                        average: effAverage,
                                        position: effPosition,
                                        groupYears
                                    });
                                    if (analysisOverride) bridge.setAnalysis(analysisOverride);
                                    setTotalsOverride(null);
                                    setAnalysisOverride(null);
                                }}
                            >
                                ✓ Salvar como padrão
                            </button>
                        </div>
                    ) : null}
                    {model.hasAdjustments ? (
                        <div className="fs-atoggles">
                            <button
                                type="button"
                                className={`fs-chip fs-chip-adj${showAdjustments ? " active" : ""}`}
                                title={showAdjustments ? "Mostrando com provisões e valores modificados (*). Clique para ver os valores originais." : "Mostrando os valores originais. Clique para incluir as provisões e modificações."}
                                onClick={() => setShowAdjustments(v => !v)}
                            >
                                ✱ {showAdjustments ? "Com ajustes" : "Sem ajustes"}
                            </button>
                        </div>
                    ) : null}
                    {hasTree && !mxTable && bsSides ? (
                        <div className="fs-atoggles">
                            <button
                                type="button"
                                className="fs-chip"
                                title={allCollapsed ? "Abrir todas as contas" : "Fechar todas as contas"}
                                onClick={allCollapsed ? expandAll : collapseAll}
                            >
                                {allCollapsed ? "▾ Expandir" : "▸ Recolher"}
                            </button>
                        </div>
                    ) : null}
                    {analysisToggles && !isMatrix && !bsSides ? (
                        <div className="fs-atoggles" role="group" aria-label="Colunas de total">
                            <button
                                type="button"
                                className={`fs-chip${effTotal ? " active" : ""}`}
                                title={statementType === "balance" ? "Coluna Saldo: último período" : "Coluna Total: soma dos períodos visíveis"}
                                onClick={() => setTotalsOverride(prev => ({ ...(prev ?? {}), column: !effTotal }))}
                            >
                                Σ Total
                            </button>
                            <button
                                type="button"
                                className={`fs-chip${effAverage ? " active" : ""}`}
                                title="Coluna Média: soma dos períodos visíveis ÷ número de períodos"
                                onClick={() => setTotalsOverride(prev => ({ ...(prev ?? {}), average: !effAverage }))}
                            >
                                x̄ Média
                            </button>
                            {(model.yearGroup === "grouped" ? effAverage : effTotal || effAverage) && model.periods.length > 1 ? (
                                <div className="fs-months fs-tpos" role="group" aria-label="Onde ficam Total e Média">
                                    {([
                                        ["end", "Geral", "Total / Média só no final"],
                                        ["year", "Por ano", "Total / Média no fim de cada ano"],
                                        ["both", "Ambos", "No fim de cada ano e geral no final"]
                                    ] as [TotalsPosition, string, string][]).map(([k, label, title]) => (
                                        <button
                                            key={k}
                                            type="button"
                                            className={`fs-month${effPosition === k ? " active" : ""}`}
                                            title={title}
                                            onClick={() => setTotalsOverride(prev => ({ ...(prev ?? {}), position: k }))}
                                        >
                                            {label}
                                        </button>
                                    ))}
                                </div>
                            ) : null}
                        </div>
                    ) : null}
                    {analysisToggles && !isMatrix && !bsSides ? (
                        <div className="fs-atoggles" role="group" aria-label="Análises">
                            {([
                                ["vertical", "AV %", "Análise vertical: % sobre a linha base"],
                                ["horizontal", "AH %", "Variação contra o período anterior"],
                                ["yoy", "YoY %", "Variação contra o mesmo mês do ano anterior"]
                            ] as ["vertical" | "horizontal" | "yoy", string, string][]).map(([k, label, title]) => (
                                <button
                                    key={k}
                                    type="button"
                                    className={`fs-chip${effAnalysis[k] ? " active" : ""}`}
                                    title={k === "yoy" && yoyMissing ? "O ano anterior não chegou ao visual: inclua-o no filtro do Power BI" : title}
                                    onClick={() => setAnalysisOverride(prev => ({ ...(prev ?? {}), [k]: !effAnalysis[k] }))}
                                >
                                    {label}
                                    {k === "yoy" && yoyMissing ? " !" : ""}
                                </button>
                            ))}
                        </div>
                    ) : null}
                    {exportOk && !isMatrix && !studioOpen ? (
                        <div className="fs-atoggles fs-export">
                            <button type="button" className="fs-chip" title="Baixar a tabela como está na tela (CSV para Excel)" onClick={exportCsv}>
                                ⤓ Exportar
                            </button>
                        </div>
                    ) : null}
                    </div>
                    </div>
                </div>
            ) : null}
            {studioCapable && !studioOpen && showEditButton ? (
                <button type="button" className="fs-edit-fab" onClick={openStudio} title="Editar estrutura (Studio)">
                    <span className="fs-fx">fx</span> Editar
                </button>
            ) : null}
            {mxTable ? (
                <MatrixTable
                    model={model}
                    config={mConfig}
                    theme={theme}
                    locale={locale}
                    canEdit={canEdit}
                    selectedIds={selectedIds}
                    onConfig={updateMatrix}
                    bridge={bridge}
                    chartsAllowed={showCharts}
                    showColumnTotal={showColumnTotal}
                    showAverageColumn={showAverageColumn}
                    onTotals={bridge.setTotals}
                    drill={studioOpen ? null : { rows: rowDrill, columns: colDrill }}
                    yearGroup={showYearGroup ? model.yearGroup : undefined}
                    totalsPosition={totalsPosition}
                    averageBase={averageBase}
                    onGroupYears={setGroupYears}
                    onDrill={bridge.drill}
                    onDrillInto={bridge.drillInto}
                />
            ) : null}
            {isMatrix && !mxTable ? (
                <MatrixToolbar
                    config={mConfig}
                    columns={model.columns}
                    levelNames={levelNames}
                    search={search}
                    activeFilters={activeFilters}
                    onSearch={setSearch}
                    onClearAll={() => {
                        setFilters({});
                        setSearch("");
                        setSort(null);
                    }}
                    onConfig={updateMatrix}
                    showRowTotal={showRowTotal}
                    showColumnTotal={showColumnTotal}
                    canEdit={canEdit}
                    onTotals={bridge.setTotals}
                />
            ) : null}
            {isMatrix && !mxTable && showCharts && mConfig.view !== "table" ? (
                <div className={`fs-mchart-box${mConfig.view === "chart" ? " full" : ""}`} ref={chartBoxRef}>
                    <MatrixChart
                        rows={viewRows}
                        columns={model.columns}
                        type={mConfig.chartType}
                        columnId={mConfig.chartColumnId}
                        level={mConfig.chartLevel}
                        top={mConfig.chartTop}
                        accent={theme.accentColor}
                        textColor={theme.textColor}
                        locale={locale}
                        height={mConfig.view === "chart" ? chartBoxH : 230}
                        onSelectRow={(row, e) => row.selectionId && bridge.select(row, e.ctrlKey || e.metaKey)}
                    />
                </div>
            ) : null}
            {bsSides ? (
                <BalanceSheetView
                    model={viewModel}
                    spec={effectiveSpec}
                    periods={periods}
                    locale={locale}
                    showKpis={balanceKpis}
                    collapsed={collapsed}
                    onToggle={toggleSet(setCollapsed)}
                    selectedIds={selectedIds}
                    onRowClick={(row, e, col) => {
                        const multi = e.ctrlKey || e.metaKey;
                        if (col && (row.matrixNodes?.length || row.matrixNode)) bridge.selectCell(row, col, multi);
                        else if (row.selectionId) bridge.select(row, multi);
                    }}
                    onContextMenu={(row, col, e) => bridge.contextMenu(row, e.clientX, e.clientY, col ?? null)}
                    onHover={(row, col, cell, e) => bridge.showTooltip(row, col, cell, e.clientX, e.clientY)}
                    onLeave={() => bridge.hideTooltip()}
                />
            ) : null}
            {!bsSides && !mxTable && (!isMatrix || mConfig.view !== "chart") ? (
            <FinancialGrid
                model={viewModel}
                headerMarks={isMatrix ? headerMarks : undefined}
                headerMenus={isMatrix}
                drillableHeaders={!isMatrix && !!colDrill?.canDown}
                boldAnalysis={boldAnalysis}
                onHeaderClick={
                    !isMatrix && colDrill?.canDown
                        ? (col, e) => {
                              // Cabeçalho do ano: drill down só nesse ano.
                              if (col.kind !== "data" || col.derived || !(col.matrixNodes?.length || col.matrixNode)) return;
                              e.stopPropagation();
                              bridge.drillInto(col);
                          }
                        : isMatrix
                        ? (col, e) => {
                              e.stopPropagation();
                              if (col.derived) return;
                              const rect = rootRef.current?.getBoundingClientRect();
                              const w = rect?.width ?? 800;
                              setColMenu({
                                  col,
                                  x: Math.max(4, Math.min(e.clientX - (rect?.left ?? 0) - 20, w - 250)),
                                  y: e.clientY - (rect?.top ?? 0) + 12
                              });
                          }
                        : undefined
                }
                spec={effectiveSpec}
                collapsed={collapsed}
                onToggle={toggleSet(setCollapsed)}
                onExpandAll={expandAll}
                onCollapseAll={collapseAll}
                expandedDetails={expandedDetails}
                onToggleDetail={toggleSet(setExpandedDetails)}
                selectedIds={selectedIds}
                onRowClick={(row, e) => {
                    if (row.selectionId) bridge.select(row, e.ctrlKey || e.metaKey);
                }}
                onCellClick={(row, col, e) => {
                    const multi = e.ctrlKey || e.metaKey;
                    if (col.kind === "data" && (!col.derived || col.derived.type === "total") && col.valueSourceIndex >= 0 && (row.matrixNodes?.length || row.matrixNode)) {
                        bridge.selectCell(row, col, multi);
                    } else if (row.selectionId) bridge.select(row, multi);
                }}
                activeCell={selectedCell}
                onBackgroundClick={() => bridge.clearSelection()}
                onRowContextMenu={(row, e) => {
                    e.preventDefault();
                    bridge.contextMenu(row, e.clientX, e.clientY);
                }}
                onCellContextMenu={(row, col, e) => bridge.contextMenu(row, e.clientX, e.clientY, col)}
                onCellHover={(row, col, cell, e) => bridge.showTooltip(row, col, cell, e.clientX, e.clientY)}
                onCellLeave={() => bridge.hideTooltip()}
            />
            ) : null}
            {colMenu ? (
                <ColumnMenu
                    column={colMenu.col}
                    x={colMenu.x}
                    y={colMenu.y}
                    filter={filters[colMenu.col.id]}
                    sort={sort}
                    chartType={mConfig.microCharts.find(m => m.columnId === colMenu.col.id)?.type ?? "none"}
                    canEditCharts={canEdit}
                    onSort={dir => setSort(dir ? { columnId: colMenu.col.id, dir } : null)}
                    onFilter={f =>
                        setFilters(prev => {
                            const n = { ...prev };
                            if (f) n[colMenu.col.id] = f;
                            else delete n[colMenu.col.id];
                            return n;
                        })
                    }
                    onChart={t => setColumnChart(colMenu.col.id, t)}
                    onClose={() => setColMenu(null)}
                />
            ) : null}
            {studioOpen && draft ? (
                <div className="fs-studio-modal" role="dialog" aria-modal="true" aria-label="Financial Studio">
                    <div className="fs-studio-modal-box">
                        <StudioEditor
                            draft={draft}
                            model={model}
                            dirty={dirty}
                            statementType={statementType}
                            onStatementTypeChange={bridge.setStatementType}
                            columnOrder={columnOrder}
                            onColumnOrderChange={bridge.setColumnOrder}
                            openState={openState}
                            onOpenStateChange={bridge.setOpenState}
                            analysis={analysis}
                            onAnalysisChange={bridge.setAnalysis}
                            showRowTotal={showRowTotal}
                            showColumnTotal={showColumnTotal}
                    showAverageColumn={showAverageColumn}
                            onTotals={bridge.setTotals}
                            onChange={editDraft}
                            canUndo={past.length > 0}
                            canRedo={future.length > 0}
                            onUndo={undo}
                            onRedo={redo}
                            onSave={() => bridge.save(draft)}
                            onDiscard={() => setDraft(cloneSpec({ ...spec, theme }))}
                            onClose={closeStudio}
                            matrixEditor={
                                statementType === "matrix"
                                    ? api => (
                                          <MatrixTable
                                              model={model}
                                              config={mConfig}
                                              theme={draft.theme}
                                              locale={locale}
                                              canEdit={true}
                                              selectedIds={emptySet}
                                              onConfig={updateMatrix}
                                              bridge={bridge}
                                              chartsAllowed={showCharts}
                                              showColumnTotal={showColumnTotal}
                    showAverageColumn={showAverageColumn}
                                              onTotals={bridge.setTotals}
                                              editor={api}
                                          />
                                      )
                                    : undefined
                            }
                            balancePreview={
                                statementType === "balance"
                                    ? pick => (
                                          <BalanceSheetView
                                              model={model}
                                              spec={draft}
                                              periods={periods}
                                              locale={locale}
                                              showKpis={balanceKpis}
                                              collapsed={studioBsCollapsed}
                                              onToggle={toggleSet(setStudioBsCollapsed)}
                                              onRowClick={row => pick(row.id)}
                                          />
                                      )
                                    : undefined
                            }
                        />
                    </div>
                </div>
            ) : null}
            {canEdit && !studioOpen && showDataInfo ? <DataInfo periods={periods} model={model} drill={drill} /> : null}
        </div>
    );
};
