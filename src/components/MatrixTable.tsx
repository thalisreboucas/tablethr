/**
 * Matriz simples em formato de tabela (estilo SaaS): cartão com título,
 * busca, visões salvas, filtro avançado, densidade, colunas tipadas,
 * linha expansível, seleção por caixas, paginação e exportação.
 */

import * as React from "react";
import {
    CellValue,
    ColumnModel,
    FilterGroup,
    MatrixChartDef,
    MatrixChartLayout,
    MatrixColumnConfig,
    MatrixConfig,
    MatrixDensity,
    NumberFormatSpec,
    ProcessedModel,
    ProcessedRow,
    SavedView,
    SpecTheme,
    TotalsPatch,
    TotalsPosition,
    AverageBase
} from "../types/financialTypes";
import { formatNumber } from "../engine/formatter";
import { TOTAL_ROW_ID } from "../engine/matrixProcessor";
import { newId } from "../engine/specStore";
import {
    RowPredicate,
    TCol,
    TRow,
    TValue,
    buildTable,
    compileFormula,
    countConditions,
    initials,
    relativeTime,
    testGroup,
    testRule,
    toneOf
} from "../engine/tableModel";
import { Sparkline } from "./InCellCharts";
import { MatrixFilterBuilder } from "./MatrixFilterBuilder";
import { MatrixColumnSettings } from "./MatrixColumnSettings";
import { InsightKind } from "./MatrixInsightChart";
import { MatrixCharts, PERIOD_BY } from "./MatrixCharts";
import type { MatrixEditorApi } from "./StudioEditor";
import { ColumnGroupControl, DrillControl, DrillInfo, DrillRole, DrillType, hasDrill } from "./DrillControl";
import { QuickBar, QuickBarProps } from "./QuickBar";
import type { MatrixViewApi, MatrixViewState } from "../types/savedViews";
import { useChange } from "./useChange";
import { isTotalLabel } from "../engine/matrixProcessor";
import { DEFAULT_MATRIX_UI, MatrixUi } from "../types/barButtons";
import { HeaderIcon, IconPicker } from "./HeaderIcon";
import { EXPORT_BLOCKED_MSG, ExportButton, copyText } from "./ExportButton";
import { ExportRow, ExportTable, safeFileName, toBase64, toTsv } from "../export/exportTable";
import { buildXlsx } from "../export/xlsx";
import { buildPdf } from "../export/pdf";

export interface MatrixTableBridge {
    select: (row: ProcessedRow, multi: boolean) => void;
    selectCell: (row: ProcessedRow, col: ColumnModel, multi: boolean) => void;
    selectRows: (rows: ProcessedRow[]) => void;
    contextMenu: (row: ProcessedRow | null, x: number, y: number, col?: ColumnModel | null) => void;
    showTooltip: (row: ProcessedRow, col: ColumnModel | null, cell: CellValue | null, x: number, y: number) => void;
    hideTooltip: () => void;
    canExport: () => Promise<boolean>;
    exportFile: (content: string, fileName: string, kind?: "csv" | "xlsx" | "pdf") => void;
}

export interface MatrixTableProps {
    /** Mesmos dados sem o filtro de período (cartões com comparação temporal). */
    fullModel?: ProcessedModel | null;
    /** O que aparece na barra e no cabeçalho (painel). */
    ui?: MatrixUi;
    /** Menu ☰ Visões (o mesmo do Financeiro), mostrado na barra da Matriz. */
    viewsSlot?: React.ReactNode;
    /** Ler e aplicar o estado da Matriz numa visão salva. */
    stateRef?: React.MutableRefObject<MatrixViewApi | null>;
    /** Tela lembrada: como a tabela estava da última vez (lida só na montagem). */
    initialState?: MatrixViewState;
    /** Avisa o que está diferente do padrão, para lembrar. */
    onState?: (s: MatrixViewState) => void;
    model: ProcessedModel;
    config: MatrixConfig;
    theme: SpecTheme;
    locale: string;
    canEdit: boolean;
    selectedIds: Set<string>;
    onConfig: (patch: Partial<MatrixConfig>) => void;
    bridge: MatrixTableBridge;
    /** Gráfico (quando a visão Gráfico/Ambos estiver ligada). */
    chart?: React.ReactNode;
    /** Painel de formatação: gráficos permitidos no visual todo. */
    chartsAllowed?: boolean;
    /** A linha Total e os gráficos por período não somam as linhas "(=)". */
    skipTotals?: boolean;
    /** Coluna Total (soma dos períodos) — opção do painel de formatação. */
    showColumnTotal?: boolean;
    /** Coluna Média (média dos períodos) — opção do painel de formatação. */
    showAverageColumn?: boolean;
    /** Onde ficam Total e Média; Média divide por meses ou colunas. */
    totalsPosition?: TotalsPosition;
    averageBase?: AverageBase;
    onTotals?: (patch: TotalsPatch) => void;
    /** Dentro da tela de edição: clicar em linha/célula abre as propriedades; no cabeçalho, a coluna. */
    editor?: MatrixEditorApi;
    /** Drill do Power BI nas linhas e nas colunas. */
    drill?: DrillInfo | null;
    onDrill?: (role: DrillRole, type: DrillType) => void;
    onDrillInto?: (col: ColumnModel) => void;
    /** Agrupar colunas por ano dentro do visual. */
    yearGroup?: "available" | "grouped";
    onGroupYears?: (grouped: boolean) => void;
    /** Botão Exportar liberado no painel "Botões da barra". */
    showExportBtn?: boolean;
    /** Clique no ano do cabeçalho: abre/fecha os meses daquele ano. */
    onYearToggle?: (year: number) => void;
    /** Σ Total, Média, posição e AV / AH / YoY (mesmos botões do Financeiro). */
    quick?: QuickBarProps;
    /** Cores e formato da barra (fs-bar fs-color-* fs-shape-*). */
    barClass?: string;
}

const PAGE_SIZES = [10, 25, 50, 100, 0];
const DEFAULT_WIDTH: Record<string, number> = {
    text: 200,
    id: 110,
    badge: 130,
    avatar: 160,
    date: 120,
    number: 120,
    currency: 130,
    percent: 100,
    delta: 140,
    progress: 160,
    databar: 170,
    sparkline: 120,
    bullet: 170
};

const TYPE_ICON: Record<string, string> = { text: "Aa", number: "#", date: "▦" };

/** Ícones da barra em SVG (iguais em qualquer fonte e sistema). */
const svg = (d: React.ReactNode): React.ReactNode => (
    <svg className="mx-svg" width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        {d}
    </svg>
);
const ICON = {
    find: svg(
        <>
            <circle cx="7" cy="7" r="4.5" />
            <path d="M10.5 10.5L14 14" />
        </>
    ),
    filter: svg(<path d="M2 3h12l-4.5 5.5V13l-3 1.5V8.5z" />),
    chart: svg(<path d="M2.5 13.5V8M6.5 13.5V4M10.5 13.5V6.5M14 13.5H1.5" />),
    fields: svg(
        <>
            <rect x="2" y="2.5" width="12" height="11" rx="1.5" />
            <path d="M6 2.5v11M2 6h12" />
        </>
    )
};

export const MatrixTable: React.FC<MatrixTableProps> = props => {
    const { model, config, theme, locale, canEdit } = props;
    // Só depende das colunas personalizadas (mudar título, página etc. não remonta a tabela).
    const data = React.useMemo(() => buildTable(model, config, locale), [model, config.columns, locale]);  
    const colsById = React.useMemo(() => new Map(data.columns.map(c => [c.id, c])), [data.columns]);
    const modelColIndex = React.useMemo(() => new Map(model.columns.map((c, i) => [c.id, i])), [model.columns]);
    const editor = props.editor;
    const uiRaw = props.ui ?? DEFAULT_MATRIX_UI;
    /** Relatório publicado com "Leitores podem personalizar" desligado: só a tabela e Buscar. */
    const locked = !canEdit && !editor && uiRaw.viewerCustomize === false;
    const ui: MatrixUi = locked
        ? { ...uiRaw, tabs: false, find: false, filter: false, totals: false, columns: false, chart: false, gear: false, groupBar: false, colSearch: false }
        : uiRaw;

    // ---- Estado da visualização ----
    const [init] = React.useState<MatrixViewState>(props.initialState ?? {});
    const [search, setSearch] = React.useState(init.search ?? "");
    const [colSearch, setColSearch] = React.useState<Record<string, string>>(init.colSearch ?? {});
    /** null = automático (níveis do campo Linhas); lista = escolhido pelo usuário (pode ser vazia). */
    const [groupBy, setGroupBy] = React.useState<string[] | null>(init.groupBy !== undefined ? init.groupBy : config.groupBy ?? null);
    const [collapsedGroups, setCollapsedGroups] = React.useState<Set<string>>(new Set(init.collapsedGroups ?? []));
    const [groupsAllOpen, setGroupsAllOpen] = React.useState(!!init.groupsAllOpen);
    /** Filtro vindo do clique numa barra do gráfico. */
    const [pick, setPick] = React.useState<{ colId: string; value: string } | null>(null);
    const [insightLocal, setInsightLocal] = React.useState<NonNullable<MatrixConfig["insight"]>>(config.insight ?? {});
    const insightKey = JSON.stringify(config.insight ?? {});
    React.useEffect(() => setInsightLocal(config.insight ?? {}), [insightKey]);  
    const [display, setDisplay] = React.useState<"matrix" | "table" | "stepped">(init.display ?? config.display ?? "matrix");
    useChange(() => setDisplay(config.display ?? "matrix"), [config.display]);
    const chartsOn = props.chartsAllowed !== false && config.showCharts !== false && ui.chart && !ui.tableOnly;
    const [sort, setSort] = React.useState<{ id: string; dir: "asc" | "desc" } | null>(init.sort ?? null);
    const [filter, setFilter] = React.useState<FilterGroup | undefined>(init.filter as FilterGroup | undefined);
    const [formula, setFormula] = React.useState(init.formula ?? "");
    const [viewId, setViewId] = React.useState<string>("");
    const [page, setPage] = React.useState(0);
    const [pageSizeSel, setPageSize] = React.useState(init.pageSize ?? config.pageSize);
    // Sem rodapé (ou "Só a tabela") não há paginação: todas as linhas, com rolagem.
    const showFoot = !ui.tableOnly && ui.footer !== false && config.paging !== false;
    const pageSize = showFoot ? pageSizeSel : 0;
    const [density, setDensity] = React.useState<MatrixDensity>(init.density ?? config.density);
    const [expanded, setExpanded] = React.useState<Set<string>>(new Set());
    const [localHidden, setLocalHidden] = React.useState<Record<string, boolean>>(init.hidden ?? {});
    const [colMenu, setColMenu] = React.useState<{ id: string; x: number; y: number } | null>(null);
    /** Linha de busca embaixo dos cabeçalhos: aparece sob demanda (menu da coluna) ou quando há busca. */
    const [colSearchOn, setColSearchOn] = React.useState(Object.values(init.colSearch ?? {}).some(Boolean));
    /** Painel "Campos" (Linhas › Colunas › Valores), como a lista de campos da Tabela Dinâmica. */
    const [fieldsOpen, setFieldsOpen] = React.useState(false);
    const dragField = React.useRef<{ id: string; zone: "groups" | "dims" | "values" } | null>(null);
    const [renameText, setRenameText] = React.useState<string | null>(null);
    const [iconPickOpen, setIconPickOpen] = React.useState(false);
    const [filterOpen, setFilterOpen] = React.useState<{ columnId?: string } | null>(null);
    const [, setColumnsOpen] = React.useState(false);
    const [totalsOpen, setTotalsOpen] = React.useState(false);
    const [gearOpen, setGearOpen] = React.useState(false);
    const [settingsCol, setSettingsCol] = React.useState<string | null>(null);
    const [naming, setNaming] = React.useState<string | null>(null);
    const [exportOk, setExportOk] = React.useState(false);
    // Interação: larguras arrastadas, ordem das colunas, escala, Top N, 2ª ordenação, notas, seleção de células.
    const [localWidths, setLocalWidths] = React.useState<Record<string, number>>(init.widths ?? {});
    const [colOrder, setColOrder] = React.useState<string[] | null>(init.order !== undefined ? init.order : config.columnOrder ?? null);
    const orderKey = (config.columnOrder ?? []).join("|");
    useChange(() => setColOrder(config.columnOrder ?? null), [orderKey]);  
    const [scale, setScale] = React.useState<"none" | "thousands" | "millions">(init.scale ?? config.numberScale ?? "none");
    useChange(() => setScale(config.numberScale ?? "none"), [config.numberScale]);
    const [topN, setTopN] = React.useState<number>(init.topN ?? config.topN ?? 0);
    useChange(() => setTopN(config.topN ?? 0), [config.topN]);
    const [sort2, setSort2] = React.useState<{ id: string; dir: "asc" | "desc" } | null>(init.sort2 ?? null);
    const [localCfg, setLocalCfg] = React.useState<Record<string, Partial<MatrixColumnConfig>>>(init.cfg ?? {});
    const [notesOpen, setNotesOpen] = React.useState(false);
    const [sel, setSel] = React.useState<{ r: number; c: number; r2: number; c2: number } | null>(null);
    const [toast, setToast] = React.useState("");
    const [findOpen, setFindOpen] = React.useState(false);
    const [findText, setFindText] = React.useState("");
    const [findIdx, setFindIdx] = React.useState(0);
    const [scrollTop, setScrollTop] = React.useState(0);
    const [viewH, setViewH] = React.useState(600);
    const dragCol = React.useRef<string | null>(null);
    const rootRef = React.useRef<HTMLDivElement>(null);
    const scrollRef = React.useRef<HTMLDivElement>(null);
    const headRowRef = React.useRef<HTMLTableRowElement>(null);
    const headRow2Ref = React.useRef<HTMLTableRowElement>(null);
    const [headH, setHeadH] = React.useState(34);
    const [head2H, setHead2H] = React.useState(0);
    React.useLayoutEffect(() => {
        const h = headRowRef.current?.getBoundingClientRect().height;
        const h2 = headRow2Ref.current?.getBoundingClientRect().height ?? 0;
        if (h && Math.abs(h - headH) > 0.5) setHeadH(h);
        if (Math.abs(h2 - head2H) > 0.5) setHead2H(h2);
    });
    const [viewW, setViewW] = React.useState(800);
    React.useLayoutEffect(() => {
        const el = scrollRef.current;
        if (!el) return undefined;
        const upd = (): void => {
            setViewW(el.clientWidth);
            setViewH(el.clientHeight || 600);
        };
        upd();
        const ro = new ResizeObserver(upd);
        ro.observe(el);
        return () => ro.disconnect();
    }, []);

    useChange(() => setPageSize(config.pageSize), [config.pageSize]);
    const groupKey = config.groupBy ? config.groupBy.join("|") || "∅" : "auto";
    useChange(() => setGroupBy(config.groupBy ?? null), [groupKey]);  
    useChange(() => setDensity(config.density), [config.density]);
    React.useEffect(() => {
        let alive = true;
        props.bridge
            .canExport()
            .then(ok => alive && setExportOk(ok))
            .catch(() => undefined);
        return () => {
            alive = false;
        };
         
    }, []);

    // Lembrar a tela: só o que está diferente do padrão do relatório.
    const memory: MatrixViewState = {};
    const differs = (a: unknown, b: unknown): boolean => JSON.stringify(a) !== JSON.stringify(b);
    if (search.trim()) memory.search = search;
    if (Object.values(colSearch).some(t => t.trim())) memory.colSearch = colSearch;
    if (filter) memory.filter = filter;
    if (formula.trim()) memory.formula = formula;
    if (differs(groupBy, config.groupBy ?? null)) memory.groupBy = groupBy;
    if (groupsAllOpen) memory.groupsAllOpen = true;
    if (collapsedGroups.size) memory.collapsedGroups = Array.from(collapsedGroups);
    if (display !== (config.display ?? "matrix")) memory.display = display;
    if (sort) memory.sort = sort;
    if (sort2) memory.sort2 = sort2;
    if (Object.keys(localHidden).length) memory.hidden = localHidden;
    if (differs(colOrder, config.columnOrder ?? null)) memory.order = colOrder;
    // Quem edita já grava larguras e ajustes de coluna no relatório.
    if (!canEdit && Object.keys(localWidths).length) memory.widths = localWidths;
    if (!canEdit && Object.keys(localCfg).length) memory.cfg = localCfg;
    if (scale !== (config.numberScale ?? "none")) memory.scale = scale;
    if (topN !== (config.topN ?? 0)) memory.topN = topN;
    if (density !== config.density) memory.density = density;
    if (pageSizeSel !== config.pageSize) memory.pageSize = pageSizeSel;
    const memoryKey = JSON.stringify(memory);
    React.useEffect(() => props.onState?.(memory), [memoryKey]);

    const hiddenOf = (c: TCol): boolean => localHidden[c.id] ?? !!c.cfg.hidden;
    if (props.stateRef) {
        props.stateRef.current = {
            get: () => ({
                filter,
                formula,
                groupBy,
                groupsAllOpen,
                collapsedGroups: Array.from(collapsedGroups),
                display,
                sort,
                search,
                hidden: localHidden
            }),
            set: st => {
                setFilter(st.filter as FilterGroup | undefined);
                setFormula(st.formula ?? "");
                if (st.groupBy !== undefined) setGroupBy(st.groupBy);
                setGroupsAllOpen(!!st.groupsAllOpen);
                setCollapsedGroups(new Set(st.collapsedGroups ?? []));
                if (st.display) setDisplay(st.display);
                if (st.sort !== undefined) setSort(st.sort);
                setSearch(st.search ?? "");
                if (st.hidden) setLocalHidden(st.hidden);
                setViewId("");
                setPage(0);
            }
        };
    }
    // Matriz: agrupa pelos níveis de linha (todos menos o último) ou pelo que o usuário escolheu.
    // Tabela: linhas soltas, sem grupos.
    const activeGroups = React.useMemo(() => {
        if (display === "table") return [];
        if (display === "stepped") {
            // Degraus: todas as colunas de texto visíveis viram níveis, menos a última (fica nas linhas, recuada).
            const dims = data.columns.filter(c => c.kind !== "number" && !hiddenOf(c)).map(c => c.id);
            const pos = new Map((colOrder ?? []).map((id, i) => [id, i]));
            dims.sort((a, b) => (pos.get(a) ?? 1e6) - (pos.get(b) ?? 1e6));
            return dims.length > 1 ? dims.slice(0, -1) : [];
        }
        const levelIds = data.columns.filter(c => c.source === "level").map(c => c.id);
        if (groupBy) return groupBy.filter(id => colsById.has(id));
        return levelIds.length > 1 ? levelIds.slice(0, -1) : [];
         
    }, [display, groupBy, data.columns, colsById, localHidden, colOrder]);
    const visibleCols = React.useMemo(() => {
        // Na Matriz, as colunas usadas nos grupos viram os cabeçalhos dos grupos.
        const allZero = (c: TCol): boolean => c.kind === "number" && c.source === "data" && data.rows.every(r => !r.values[c.id]?.num);
        let vis = data.columns.filter(c => !hiddenOf(c) && (config.repeatLabels || !activeGroups.includes(c.id)) && !(config.hideZeros && allZero(c)));
        if (colOrder && colOrder.length) {
            const pos = new Map(colOrder.map((id, i) => [id, i]));
            vis = vis
                .map((c, i) => ({ c, i }))
                .sort((a, b) => (pos.get(a.c.id) ?? 1e6 + a.i) - (pos.get(b.c.id) ?? 1e6 + b.i))
                .map(x => x.c);
        }
        return [...vis.filter(c => c.cfg.pinned), ...vis.filter(c => !c.cfg.pinned)];
         
    }, [data.columns, data.rows, localHidden, activeGroups, colOrder, config.hideZeros, config.repeatLabels]);
    // Rótulo do grupo ocupa as colunas de texto do começo; os números mostram o subtotal.
    // (Calculado aqui, antes da soma da seleção que também usa groupSpan.)
    const firstNum = visibleCols.findIndex(c => c.kind === "number");
    const groupSpan = Math.max(1, firstNum < 0 ? visibleCols.length : firstNum);

    // ---- Filtros ----
    const formulaFn = React.useMemo<{ fn?: RowPredicate; error?: string }>(() => {
        if (!formula.trim()) return {};
        try {
            return { fn: compileFormula(formula, data.columns) };
        } catch (e) {
            return { error: e instanceof Error ? e.message : String(e) };
        }
    }, [formula, data.columns]);

    const viewPredicate = React.useCallback(
        (v: SavedView | undefined): RowPredicate => {
            if (!v) return () => true;
            let f: RowPredicate | undefined;
            if (v.formula) {
                try {
                    f = compileFormula(v.formula, data.columns);
                } catch {
                    f = () => true;
                }
            }
            return r => (!v.filter || testGroup(r, v.filter, colsById)) && (!f || f(r));
        },
        [data.columns, colsById]
    );

    const activeView = config.views.find(v => v.id === viewId);
    const filteredAll = React.useMemo(() => {
        const q = search.trim().toLowerCase();
        const vp = viewPredicate(activeView);
        const colTests = Object.entries(colSearch)
            .filter(([id, t]) => t.trim() && colsById.has(id))
            .map(([id, t]) => columnSearchTest(colsById.get(id)!, t.trim()));
        const numCols = config.hideZeros ? data.columns.filter(c => c.kind === "number" && c.source === "data") : [];
        return data.rows.filter(
            r =>
                (!config.hideZeros || numCols.some(c => !!r.values[c.id]?.num)) &&
                (!q || r.search.includes(q)) &&
                vp(r) &&
                (!filter || testGroup(r, filter, colsById)) &&
                (!formulaFn.fn || formulaFn.fn(r)) &&
                colTests.every(t => t(r))
        );
    }, [data.rows, search, activeView, viewPredicate, filter, colsById, formulaFn, colSearch, config.hideZeros, data.columns]);
    /** Linhas que o gráfico usa (sem o clique do próprio gráfico, para as outras barras continuarem visíveis). */
    const baseFiltered = filteredAll;
    const filtered = React.useMemo(
        () => (pick ? filteredAll.filter(r => (r.values[pick.colId]?.display || "(vazio)") === pick.value) : filteredAll),
        [filteredAll, pick]
    );

    const sortedRaw = React.useMemo(() => {
        const keys = [sort, sort2].filter((x): x is { id: string; dir: "asc" | "desc" } => !!x && colsById.has(x.id));
        if (!keys.length) return filtered;
        const cmp = (a: TRow, b: TRow, key: { id: string; dir: "asc" | "desc" }): number => {
            const col = colsById.get(key.id)!;
            const k = key.dir === "asc" ? 1 : -1;
            const va = a.values[col.id];
            const vb = b.values[col.id];
            if (col.kind === "number") return k * ((va?.num ?? -Infinity) - (vb?.num ?? -Infinity));
            if (col.kind === "date") return k * ((va?.date?.getTime() ?? 0) - (vb?.date?.getTime() ?? 0));
            return k * (va?.display ?? "").localeCompare(vb?.display ?? "", locale, { numeric: true });
        };
        return [...filtered].sort((a, b) => {
            for (const key of keys) {
                const d = cmp(a, b, key);
                if (d) return d;
            }
            return 0;
        });
    }, [filtered, sort, sort2, colsById, locale]);
    /** Cálculos por coluna da Matriz (menu da coluna): % da coluna, % do grupo, acumulado, ranking. */
    const calcOf = (c: TCol): MatrixColumnConfig["calc"] => (c.kind === "number" ? ({ ...c.cfg, ...(localCfg[c.id] ?? {}) }).calc : undefined);
    const sorted = React.useMemo(() => {
        const calcCols = data.columns.filter(c => calcOf(c));
        if (!calcCols.length) return sortedRaw;
        const groupCol = activeGroups[0];
        const out = sortedRaw.map(r => ({ ...r, values: { ...r.values } }));
        const pctFmt = (n: number): string => `${(n * 100).toLocaleString(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`;
        for (const c of calcCols) {
            const kind = calcOf(c)!;
            const num = (r: TRow): number => r.values[c.id]?.num ?? 0;
            const set = (r: TRow, n: number | null, display: string): void => {
                r.values[c.id] = { ...(r.values[c.id] ?? { text: "", date: null }), text: display, num: n, display, negative: n !== null && n < 0 } as TValue;
            };
            if (kind === "pctCol") {
                const tot = out.reduce((a, r) => a + num(r), 0);
                out.forEach(r => set(r, tot ? num(r) / tot : null, tot ? pctFmt(num(r) / tot) : ""));
            } else if (kind === "pctGroup") {
                const key = (r: TRow): string => (groupCol ? r.values[groupCol]?.display ?? "" : "");
                const tots = new Map<string, number>();
                out.forEach(r => tots.set(key(r), (tots.get(key(r)) ?? 0) + num(r)));
                out.forEach(r => {
                    const t = tots.get(key(r)) ?? 0;
                    set(r, t ? num(r) / t : null, t ? pctFmt(num(r) / t) : "");
                });
            } else if (kind === "running") {
                const acc = new Map<string, number>();
                const key = (r: TRow): string => (groupCol ? r.values[groupCol]?.display ?? "" : "");
                out.forEach(r => {
                    const v = (acc.get(key(r)) ?? 0) + num(r);
                    acc.set(key(r), v);
                    set(r, v, formatNumber(v, { ...(c.model?.measureFormat ?? { type: "auto", decimals: 0 }), negative: theme.negativeStyle ?? "minus" } as NumberFormatSpec, locale));
                });
            } else if (kind === "rank") {
                const order = [...out].sort((a, b) => num(b) - num(a));
                const pos = new Map(order.map((r, i) => [r.id, i + 1]));
                out.forEach(r => set(r, pos.get(r.id) ?? null, `${pos.get(r.id)}º`));
            }
        }
        return out;
         
    }, [sortedRaw, data.columns, localCfg, activeGroups, locale, theme.negativeStyle]);

    /** Soma de uma coluna num grupo de linhas (para ordenar grupos e o Top N). */
    const groupSum = (colId: string, rows: TRow[]): number => rows.reduce((a, r) => a + (r.values[colId]?.num ?? 0), 0);
    /** Coluna usada no Top N: a ordenada (se for número) ou a primeira de números. */
    const rankColId = React.useMemo(() => {
        const s0 = sort ? colsById.get(sort.id) : undefined;
        if (s0 && s0.kind === "number") return s0.id;
        return data.columns.find(c => c.source === "data" && c.kind === "number" && !c.model?.derived)?.id ?? null;
    }, [sort, colsById, data.columns]);
    /** Grupos: ordem pelo total quando a ordenação é por número; Top N junta o resto em "Outros". */
    const arrangeBuckets = React.useCallback(
        (buckets: Map<string, TRow[]>, level: number): [string, TRow[]][] => {
            let list = Array.from(buckets.entries());
            const sc = sort ? colsById.get(sort.id) : undefined;
            if (sc && sc.kind === "number") {
                const k = sort!.dir === "asc" ? 1 : -1;
                list.sort((a, b) => k * (groupSum(sc.id, a[1]) - groupSum(sc.id, b[1])));
            }
            if (level === 0 && topN > 0 && rankColId && list.length > topN) {
                const ranked = [...list].sort((a, b) => Math.abs(groupSum(rankColId, b[1])) - Math.abs(groupSum(rankColId, a[1])));
                const keep = new Set(ranked.slice(0, topN).map(x => x[0]));
                const others = list.filter(x => !keep.has(x[0]));
                list = list.filter(x => keep.has(x[0]));
                list.push([`Outros (${others.length})`, others.flatMap(x => x[1])]);
            }
            return list;
        },
         
        [sort, colsById, topN, rankColId]
    );

    // ---- Agrupamento ----
    const isGroupOpenFn = (key: string): boolean => (groupsAllOpen ? !collapsedGroups.has(key) : collapsedGroups.has(key));
    type Item =
        | { kind: "group"; key: string; depth: number; col: TCol; value: TValue | undefined; rows: TRow[] }
        | { kind: "gsub"; key: string; depth: number; col: TCol; value: TValue | undefined; rows: TRow[] }
        | { kind: "row"; row: TRow; depth: number; solo?: boolean };
    const isSolo = (rs: TRow[], level: number, name: string): boolean => {
        const leafCol = visibleCols[0];
        return rs.length === 1 && level + 1 === activeGroups.length && !!leafCol && leafCol.kind === "text" && (rs[0].values[leafCol.id]?.display ?? "").trim().toLowerCase() === name.trim().toLowerCase();
    };
    const items = React.useMemo<Item[]>(() => {
        if (!activeGroups.length) {
            if (topN > 0 && rankColId && sorted.length > topN) {
                // Sem grupos: as N maiores linhas e o resto num grupo "Outros".
                const ranked = [...sorted].sort((a, b) => Math.abs(b.values[rankColId]?.num ?? 0) - Math.abs(a.values[rankColId]?.num ?? 0));
                const keep = new Set(ranked.slice(0, topN).map(r => r.id));
                const others = sorted.filter(r => !keep.has(r.id));
                const out: Item[] = sorted.filter(r => keep.has(r.id)).map(row => ({ kind: "row" as const, row, depth: 0 }));
                const first = visibleCols[0];
                const key = "__outros";
                out.push({ kind: "group", key, depth: 0, col: first, value: { text: "Outros", num: null, date: null, display: `Outros (${others.length})` }, rows: others });
                if (isGroupOpenFn(key)) others.forEach(row => out.push({ kind: "row", row, depth: 1 }));
                return out;
            }
            return sorted.map(row => ({ kind: "row" as const, row, depth: 0 }));
        }
        const out: Item[] = [];
        const walk = (rows: TRow[], level: number, prefix: string): void => {
            const col = colsById.get(activeGroups[level])!;
            const buckets = new Map<string, TRow[]>();
            rows.forEach(r => {
                const k = r.values[col.id]?.display || "(vazio)";
                buckets.set(k, [...(buckets.get(k) ?? []), r]);
            });
            arrangeBuckets(buckets, level).forEach(([k, rs]) => {
                const key = `${prefix}${k}`;
                const value = k.startsWith("Outros (") && level === 0 && topN > 0 ? { text: k, num: null, date: null, display: k } : rs[0].values[col.id];
                // Grupo de uma linha só com o mesmo nome: mostra a linha direto, com cara de grupo.
                if (isSolo(rs, level, k)) {
                    out.push({ kind: "row", row: rs[0], depth: level, solo: true });
                    return;
                }
                out.push({ kind: "group", key, depth: level, col, value, rows: rs });
                const open = groupsAllOpen ? !collapsedGroups.has(key) : collapsedGroups.has(key);
                if (!open) return;
                if (level + 1 < activeGroups.length) walk(rs, level + 1, `${key}›`);
                else rs.forEach(row => out.push({ kind: "row", row, depth: level + 1 }));
                // Subtotal embaixo do grupo ("Total Itaú").
                if (config.subtotalPos === "bottom" && config.groupSubtotals !== false) out.push({ kind: "gsub", key, depth: level, col, value, rows: rs });
            });
        };
        walk(sorted, 0, "");
        return out;
         
    }, [sorted, activeGroups, collapsedGroups, groupsAllOpen, colsById, arrangeBuckets, topN, rankColId, visibleCols, config.subtotalPos, config.groupSubtotals]);
    /** Grupos do 1º nível (para as contagens do topo e do rodapé). */
    const topGroups = activeGroups.length ? items.filter(i => i.kind === "group" && i.depth === 0).length : 0;
    /** Grupos: por padrão fechados; "Expandir todos" inverte (o Set guarda as exceções). */
    const isGroupOpen = (key: string): boolean => (groupsAllOpen ? !collapsedGroups.has(key) : collapsedGroups.has(key));
    const toggleGroup = (key: string): void =>
        setCollapsedGroups(prev => {
            const n = new Set(prev);
            if (n.has(key)) n.delete(key);
            else n.add(key);
            return n;
        });
    const setAllGroups = (open: boolean): void => {
        setGroupsAllOpen(open);
        setCollapsedGroups(new Set());
    };
    const applyGroupBy = (ids: string[] | null): void => {
        // Em Degraus os níveis são automáticos: escolher níveis volta para a Matriz.
        if (display !== "matrix") {
            setDisplay("matrix");
            props.onConfig({ display: "matrix" });
        }
        setGroupBy(ids);
        setCollapsedGroups(new Set());
        if (canEdit) props.onConfig({ groupBy: ids });
    };

    const pages = pageSize > 0 ? Math.max(1, Math.ceil(items.length / pageSize)) : 1;
    const safePage = Math.min(page, pages - 1);
    React.useEffect(() => setPage(0), [search, filter, formula, viewId, sort, pageSize, colSearch, activeGroups, pick]);
    const pageItems = pageSize > 0 ? items.slice(safePage * pageSize, safePage * pageSize + pageSize) : items;

    // ---- Formatação ----
    const firstNumeric = data.columns.find(c => c.source === "data" && c.kind === "number");
    const fmtFor = (c: TCol): NumberFormatSpec | null => {
        const cfg = c.cfg;
        const scaled = scale !== "none" && c.kind === "number" && c.type !== "percent" && c.model?.measureFormat?.type !== "percent" && !c.model?.showAsPercent;
        const forced = scaled || c.type === "currency" || c.type === "percent" || cfg.decimals !== undefined || cfg.prefix !== undefined || cfg.suffix !== undefined;
        if (!forced) return null;
        const base: NumberFormatSpec = c.model?.measureFormat ?? { type: "auto", decimals: 2, negative: theme.negativeStyle ?? "minus" };
        let f: NumberFormatSpec = { ...base, negative: theme.negativeStyle ?? base.negative };
        if (c.type === "currency") f = { ...f, type: "number", prefix: theme.valuePrefix || "R$ ", decimals: 2 };
        if (c.type === "percent" && f.type !== "percent") f = { ...f, type: "percent", decimals: 1 };
        if (scaled) f = { ...f, type: scale, decimals: scale === "millions" ? 1 : 0, prefix: undefined };
        if (cfg.decimals !== undefined) f = { ...f, decimals: cfg.decimals };
        if (cfg.prefix !== undefined) f = { ...f, prefix: cfg.prefix };
        if (cfg.suffix !== undefined) f = { ...f, suffix: cfg.suffix };
        return f;
    };
    const numText = (c: TCol, v: TValue | undefined): string => {
        if (!v) return "";
        if (v.num === null) return v.display;
        if (calcOf(c)) return v.display;
        const f = fmtFor(c);
        if (f) return formatNumber(v.num, f, locale);
        // Mesmo estilo de negativo do Financeiro: (1.234) quando o painel pede parênteses.
        if (v.num < 0 && c.kind === "number" && theme.negativeStyle && c.model?.measureFormat?.type !== "percent" && !c.model?.showAsPercent) {
            return formatNumber(v.num, { ...(c.model?.measureFormat ?? { type: "auto" as const, decimals: 0 }), negative: theme.negativeStyle } as NumberFormatSpec, locale);
        }
        return v.display;
    };
    const formatTotal = (c: TCol, n: number): string => {
        if (calcOf(c) === "pctCol" || calcOf(c) === "pctGroup") return `${(n * 100).toLocaleString(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`;
        const f = fmtFor(c) ?? {
            ...(c.model?.measureFormat ?? { type: "auto" as const, decimals: 2, negative: "minus" as const }),
            ...(theme.valuePrefix && c.model?.measureFormat?.type !== "percent" ? { prefix: theme.valuePrefix } : {})
        };
        const pctCol = c.model?.measureFormat?.type === "percent" || !!c.model?.showAsPercent;
        return formatNumber(n, { ...f, negative: !pctCol && theme.negativeStyle ? theme.negativeStyle : f.negative }, locale);
    };
    const pct = (n: number): string => `${n > 0 ? "+" : ""}${(n * 100).toLocaleString(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`;

    // Escala do bullet: maior entre valor e meta na coluna.
    const bulletMax = React.useMemo(() => {
        const m: Record<string, number> = {};
        data.columns.forEach(c => {
            if (c.type !== "bullet") return;
            m[c.id] = data.rows.reduce((mx, r) => {
                const t = c.cfg.targetColumnId ? r.values[c.cfg.targetColumnId]?.num ?? 0 : c.cfg.targetValue ?? 0;
                return Math.max(mx, Math.abs(r.values[c.id]?.num ?? 0), Math.abs(t));
            }, 0);
        });
        return m;
    }, [data]);
    const colMax = React.useMemo(() => {
        const m: Record<string, number> = {};
        data.columns.forEach(c => {
            if (c.kind !== "number") return;
            m[c.id] = data.rows.reduce((mx, r) => Math.max(mx, Math.abs(r.values[c.id]?.num ?? 0)), 0);
        });
        return m;
    }, [data]);

    /** Destaca o termo buscado no texto. */
    const highlight = (text: string): React.ReactNode => {
        const q = search.trim();
        if (!q || !text) return text;
        const i = text.toLowerCase().indexOf(q.toLowerCase());
        if (i < 0) return text;
        return (
            <>
                {text.slice(0, i)}
                <mark className="mx-hit">{text.slice(i, i + q.length)}</mark>
                {text.slice(i + q.length)}
            </>
        );
    };
    const renderValue = (c: TCol, r: TRow): React.ReactNode => {
        const v = r.values[c.id];
        if (!v) return null;
        const text = c.kind === "number" ? numText(c, v) : v.display;
        if (!text && c.type !== "sparkline") return <span className="mx-empty">—</span>;
        switch (c.type) {
            case "id":
                return <span className="mx-id">{text}</span>;
            case "badge": {
                const tone = toneOf(v.display, c.cfg);
                return (
                    <span className="mx-badge" style={{ background: tone.bg, color: tone.fg }}>
                        <i style={{ background: tone.dot }} />
                        {text}
                    </span>
                );
            }
            case "avatar":
                return (
                    <span className="mx-avatar-wrap" title={text}>
                        <span className="mx-avatar">{initials(text)}</span>
                        <span className="mx-avatar-name">{text}</span>
                    </span>
                );
            case "date": {
                if (!v.date) return text;
                const mode = c.cfg.dateMode ?? "date";
                const overdue = mode === "overdue" && v.date.getTime() < new Date().setHours(0, 0, 0, 0);
                const label = mode === "relative" ? relativeTime(v.date) : v.date.toLocaleDateString(locale);
                return <span className={overdue ? "mx-overdue" : mode === "relative" ? "mx-relative" : ""}>{mode === "relative" ? <>◷ {label}</> : label}</span>;
            }
            case "delta": {
                const prev = c.prevId ? r.values[c.prevId]?.num ?? null : null;
                const d = v.num !== null && prev !== null && prev !== 0 ? (v.num - prev) / Math.abs(prev) : null;
                return (
                    <span className="mx-delta">
                        <span>{text}</span>
                        {d !== null ? <span className={d >= 0 ? "mx-up" : "mx-down"}>{pct(d)}</span> : null}
                    </span>
                );
            }
            case "progress": {
                const isFrac = c.model?.measureFormat?.type === "percent";
                const max = c.cfg.progressMax || (isFrac ? 1 : colMax[c.id] || 1);
                const share = v.num === null ? 0 : Math.max(0, Math.min(1, v.num / max));
                return (
                    <span className="mx-progress">
                        <span className="mx-progress-track">
                            <span className="mx-progress-fill" style={{ width: `${share * 100}%` }} />
                        </span>
                        <span className="mx-progress-text">{Math.round(share * 100)}%</span>
                    </span>
                );
            }
            case "databar": {
                const max = colMax[c.id] || 1;
                const share = v.num === null ? 0 : Math.abs(v.num) / max;
                return (
                    <span className="mx-databar">
                        <span className="mx-databar-top">
                            <span>{text}</span>
                            <small>{(share * 100).toLocaleString(locale, { maximumFractionDigits: 1 })}%</small>
                        </span>
                        <span className="mx-databar-track">
                            <span className={`mx-databar-fill${v.negative ? " neg" : ""}`} style={{ width: `${share * 100}%` }} />
                        </span>
                    </span>
                );
            }
            case "bullet": {
                if (!chartsOn) return text;
                const target = c.cfg.targetColumnId ? r.values[c.cfg.targetColumnId]?.num ?? null : c.cfg.targetValue ?? null;
                const scaleMax = bulletMax[c.id] || 1;
                const vShare = v.num === null ? 0 : Math.max(0, Math.min(1, Math.abs(v.num) / scaleMax));
                const tShare = target === null ? null : Math.max(0, Math.min(1, Math.abs(target) / scaleMax));
                const good = target === null || v.num === null ? true : Math.abs(v.num) >= Math.abs(target);
                return (
                    <span className="mx-bullet" title={target !== null ? `Meta: ${formatTotal(c, target)}` : undefined}>
                        <span className="mx-bullet-track">
                            <span className={`mx-bullet-bar${good ? "" : " below"}`} style={{ width: `${vShare * 100}%` }} />
                            {tShare !== null ? <i className="mx-bullet-target" style={{ left: `calc(${tShare * 100}% - 1px)` }} /> : null}
                        </span>
                        <span className="mx-bullet-text">{text}</span>
                    </span>
                );
            }
            case "sparkline": {
                if (!chartsOn) return text;
                const series = (c.series ?? []).map(id => r.values[id]?.num ?? null);
                return (
                    <span className="mx-spark">
                        <Sparkline values={series} type="line" height={26} color={theme.accentColor} />
                    </span>
                );
            }
            default: {
                const icon =
                    cfgOf(c).icons && c.kind === "number" && v.num !== null ? (
                        <span className={`mx-ico ${v.num > 0 ? "up" : v.num < 0 ? "down" : "flat"}`}>{v.num > 0 ? "▲" : v.num < 0 ? "▼" : "●"}</span>
                    ) : null;
                return (
                    <>
                        {icon}
                        {c.kind === "number" ? text : highlight(text)}
                        {v.adjusted ? <sup className="fs-adj">*</sup> : null}
                    </>
                );
            }
        }
    };

    /** Estilo da linha definido no editor (negrito, itálico, cores, letra). */
    const rowStyleOf = (r: TRow): React.CSSProperties | undefined => {
        const st = r.row.style;
        if (!st) return undefined;
        const s: React.CSSProperties = {};
        if (st.textColor) s.color = st.textColor;
        if (st.backgroundColor) {
            s.background = st.backgroundColor;
            (s as Record<string, string>)["--mx-row-bg"] = st.backgroundColor;
        }
        if (st.italic) s.fontStyle = "italic";
        if (st.fontSize) s.fontSize = st.fontSize;
        if (st.fontFamily) s.fontFamily = `"${st.fontFamily}", "Segoe UI", sans-serif`;
        if (st.bold) s.fontWeight = 700;
        return Object.keys(s).length ? s : undefined;
    };
    /** Configuração da coluna com as escolhas locais (mapa de calor, ícones) por cima da salva. */
    const cfgOf = (c: TCol): MatrixColumnConfig => ({ ...c.cfg, ...(localCfg[c.id] ?? {}) });
    /** Mínimo e máximo de cada coluna com mapa de calor (linhas filtradas). */
    const heatStats = React.useMemo(() => {
        const m = new Map<string, { min: number; max: number }>();
        data.columns.forEach(c => {
            if (!cfgOf(c).heatmap || c.kind !== "number") return;
            let min = 0;
            let max = 0;
            sorted.forEach(r => {
                const n = r.values[c.id]?.num;
                if (n === null || n === undefined) return;
                if (n < min) min = n;
                if (n > max) max = n;
            });
            m.set(c.id, { min, max });
        });
        return m;
         
    }, [data.columns, sorted, localCfg]);
    const heatColor = (c: TCol, n: number | null | undefined): string | undefined => {
        const st = heatStats.get(c.id);
        if (!st || n === null || n === undefined || n === 0) return undefined;
        if (n > 0) return st.max > 0 ? `rgba(0, 0, 0, ${(0.06 + 0.38 * (n / st.max)).toFixed(3)})` : undefined;
        return st.min < 0 ? `rgba(192, 57, 43, ${(0.06 + 0.34 * (n / st.min)).toFixed(3)})` : undefined;
    };
    /** Fora do padrão: mais de 2 desvios-padrão da média da coluna (linhas na tela). */
    const outlierStats = React.useMemo(() => {
        const m = new Map<string, { mean: number; sd: number }>();
        data.columns.forEach(c => {
            if (c.kind !== "number" || !({ ...c.cfg, ...(localCfg[c.id] ?? {}) }).outliers) return;
            const xs = sorted.map(r => r.values[c.id]?.num).filter((n): n is number => typeof n === "number");
            if (xs.length < 5) return;
            const mean = xs.reduce((a, b) => a + b, 0) / xs.length;
            const sd = Math.sqrt(xs.reduce((a, b) => a + (b - mean) ** 2, 0) / xs.length);
            if (sd > 0) m.set(c.id, { mean, sd });
        });
        return m;
    }, [data.columns, sorted, localCfg]);
    const isOutlier = (c: TCol, r: TRow): boolean => {
        const st = outlierStats.get(c.id);
        const n = r.values[c.id]?.num;
        return !!st && typeof n === "number" && Math.abs(n - st.mean) > 2 * st.sd;
    };
    const cellStyle = (c: TCol, r: TRow): React.CSSProperties | undefined => {
        const v = r.values[c.id];
        const rule = (c.cfg.rules ?? []).find(x => testRule(v, c.kind, x));
        const s: React.CSSProperties = {};
        // Cor pintada na célula pelo editor.
        const mi = c.model ? modelColIndex.get(c.model.id) : undefined;
        const pc = mi !== undefined ? r.row.cells[mi] : undefined;
        const heat = heatColor(c, v?.num);
        if (heat) s.background = heat;
        if (pc?.background) s.background = pc.background;
        if (pc?.bold) s.fontWeight = 700;
        if (pc?.color && !v?.negative) s.color = pc.color;
        if (rule) {
            if (rule.color) s.color = rule.color;
            if (rule.background) s.background = rule.background;
            if (rule.bold) s.fontWeight = 700;
        } else if (v?.negative && c.kind === "number" && theme.negativeRed !== false && !["badge", "progress", "databar", "sparkline"].includes(c.type)) {
            s.color = theme.negativeColor;
        }
        return Object.keys(s).length ? s : undefined;
    };

    // ---- Larguras e colunas fixas ----
    const numW = config.rowNumbers ? 40 : 0;
    const lead = (config.expandable ? 28 : 0) + numW;
    const baseWidth = (c: TCol): number => localWidths[c.id] || c.cfg.width || DEFAULT_WIDTH[c.type] || 140;
    // Na Matriz a primeira coluna também mostra os grupos: fica mais larga.
    // 1ª coluna com grupos: larga por padrão, mas o usuário pode estreitar arrastando.
    const widthOf = (c: TCol): number =>
        activeGroups.length && c.id === visibleCols[0]?.id && !localWidths[c.id] && !c.cfg.width
            ? // Visual estreito: no máximo 45% da largura, para os números aparecerem.
              Math.max(140, Math.min(Math.max(baseWidth(c), 240 + activeGroups.length * 18), Math.round(viewW * 0.45) - lead))
            : baseWidth(c);
    /** Linha Total: sem as linhas "(=)", que já são somas de outras (senão conta em dobro). Só com elas na tela, soma elas. */
    const isSumRow = (r: TRow): boolean => data.columns.some(c => c.source === "level" && isTotalLabel(r.values[c.id]?.display ?? ""));
    const withoutSums = (rows: TRow[]): TRow[] => {
        if (props.skipTotals === false) return rows;
        const plain = rows.filter(r => !isSumRow(r));
        return plain.length ? plain : rows;
    };
    const forTotal = React.useMemo(() => withoutSums(sorted), [sorted, data.columns, props.skipTotals]);
    const isTotalName = (t?: string): boolean => model.highlightTotals !== false && !!t && isTotalLabel(t);
    /** Tabela: nome igual ao da linha de cima fica apagado, para o olho achar onde o grupo muda. */
    const repeatsAbove = (ri: number, c: TCol): boolean => {
        if (activeGroups.length || c.source !== "level" || ri <= 0) return false;
        const cur = items[ri];
        const up = items[ri - 1];
        const lvl = visibleCols.filter(x => x.source === "level");
        if (cur?.kind !== "row" || up?.kind !== "row" || lvl.length < 2 || lvl[lvl.length - 1].id === c.id) return false;
        return lvl.slice(0, lvl.findIndex(x => x.id === c.id) + 1).every(x => cur.row.values[x.id]?.display === up.row.values[x.id]?.display);
    };
    /** Largura que cabe o conteúdo (cabeçalho + valores na tela), como o duplo clique do Excel. */
    const fitWidth = (c: TCol): number => {
        const sample = sorted.slice(0, 400);
        let chars = c.label.length + 2;
        sample.forEach(r => {
            const v = r.values[c.id];
            const t = (c.kind === "number" ? numText(c, v) : v?.display) ?? "";
            if (t.length > chars) chars = t.length;
        });
        const px = Math.round(chars * (density === "s" ? 6.6 : 7.2) + 34 + (activeGroups.length && c.id === visibleCols[0]?.id ? 30 + activeGroups.length * 18 : 0));
        return Math.max(56, Math.min(520, px));
    };
    const fitAll = (): void => {
        const next: Record<string, number> = {};
        visibleCols.forEach(c => (next[c.id] = fitWidth(c)));
        setLocalWidths(prev => ({ ...prev, ...next }));
        if (canEdit) {
            const cols: Record<string, MatrixColumnConfig> = { ...config.columns };
            Object.entries(next).forEach(([id, w]) => (cols[id] = { ...(cols[id] ?? {}), width: w }));
            props.onConfig({ columns: cols });
        }
    };
    const hasLead = lead > 0;
    const rowNo = new Map(sorted.map((r, i) => [r.id, i + 1]));
    const stickyLeft: Record<string, number> = {};
    {
        let x = lead;
        // A primeira coluna (nomes) fica sempre fixa ao rolar para o lado, além das fixadas.
        for (let i = 0; i < visibleCols.length; i++) {
            const c = visibleCols[i];
            if (!c.cfg.pinned && i > 0) break;
            stickyLeft[c.id] = x;
            x += widthOf(c);
        }
    }
    const tableWidth = lead + visibleCols.reduce((s, c) => s + widthOf(c), 0);
    const alignOf = (c: TCol): "left" | "center" | "right" =>
        c.cfg.align ?? (c.kind === "number" && !["badge", "progress", "databar", "sparkline"].includes(c.type) ? "right" : "left");

    // ---- Configuração ----
    const patchColumn = (id: string, patch: Partial<MatrixColumnConfig> | null): void => {
        const cur = config.columns[id] ?? {};
        const next: Record<string, MatrixColumnConfig> = { ...config.columns };
        if (patch === null) delete next[id];
        else {
            const merged: MatrixColumnConfig = { ...cur, ...patch };
            (Object.keys(merged) as (keyof MatrixColumnConfig)[]).forEach(k => merged[k] === undefined && delete merged[k]);
            next[id] = merged;
        }
        props.onConfig({ columns: next });
    };
    const setHidden = (id: string, hidden: boolean): void => {
        if (canEdit) {
            patchColumn(id, { hidden: hidden || undefined });
            setLocalHidden(h => {
                const n = { ...h };
                delete n[id];
                return n;
            });
        } else setLocalHidden(h => ({ ...h, [id]: hidden }));
    };

    // ---- Visões salvas ----
    const hasAdhoc = countConditions(filter) > 0 || !!formula.trim();
    const saveView = (name: string): void => {
        const v: SavedView = { id: newId("view"), name: name.trim() || "Minha visão", ...(filter ? { filter } : {}), ...(formula.trim() ? { formula } : {}) };
        props.onConfig({ views: [...config.views, v] });
        setFilter(undefined);
        setFormula("");
        setViewId(v.id);
        setNaming(null);
    };
    const viewCounts = React.useMemo(() => {
        const m: Record<string, number> = {};
        config.views.forEach(v => (m[v.id] = data.rows.filter(viewPredicate(v)).length));
        return m;
    }, [config.views, data.rows, viewPredicate]);
    const viewCount = (v: SavedView): number => viewCounts[v.id] ?? 0;

    // ---- Exportar ----
    /** Excel (padrão) ou PDF com a mesma árvore da tela: grupos com subtotal, linhas e Total. */
    const exportAs = (kind: "xlsx" | "pdf"): void => {
        const cols = visibleCols;
        const kindOf = (c: TCol): "text" | "number" | "percent" =>
            c.kind !== "number" ? "text" : c.type === "percent" || c.model?.measureFormat?.type === "percent" ? "percent" : "number";
        const decimalsOf = (c: TCol): number => Math.max(0, Math.min(2, fmtFor(c)?.decimals ?? c.model?.measureFormat?.decimals ?? 0));
        const rows: ExportRow[] = [];
        const leaf = (r: TRow, level: number): void => {
            rows.push({
                level,
                cells: cols.map(c => {
                    const v = r.values[c.id];
                    if (!v) return null;
                    if (c.kind === "number") return v.num;
                    return v.display || null;
                })
            });
        };
        const groupCells = (label: string, rs: TRow[], depth: number | null): (string | number | null)[] =>
            cols.map((c, i) => {
                if (i === 0) return label;
                if (c.kind !== "number") return null;
                const t = c.model?.derived?.type;
                if (t === "av" || t === "ah" || t === "yoy") return analysisNumOf(c, rs, depth);
                return config.groupSubtotals === false ? null : sumOf(c, rs);
            });
        const walk = (rs: TRow[], level: number): void => {
            if (level >= activeGroups.length) {
                rs.forEach(r => leaf(r, level));
                return;
            }
            const col = colsById.get(activeGroups[level]);
            if (!col) return;
            const buckets = new Map<string, TRow[]>();
            rs.forEach(r => {
                const k = r.values[col.id]?.display || "(vazio)";
                buckets.set(k, [...(buckets.get(k) ?? []), r]);
            });
            arrangeBuckets(buckets, level).forEach(([k, b]) => {
                rows.push({ level, kind: "group", bold: true, cells: groupCells(k, b, level) });
                if (isSolo(b, level, k)) return;
                walk(b, level + 1);
            });
        };
        walk(sorted, 0);
        if (config.showTotalRow && sorted.length) rows.push({ kind: "total", bold: true, cells: groupCells("Total", forTotal, null) });
        const title = config.title || model.rowLevelNames[0] || "Tabela";
        const table: ExportTable = {
            title,
            subtitle: `${sorted.length.toLocaleString(locale)} linhas · exportado em ${new Date().toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })}`,
            columns: cols.map((c, i) => ({
                header: i === 0 && activeGroups.length ? [[...activeGroups.map(id => colsById.get(id)?.label ?? ""), c.label].join(" / ")] : c.group ? [...c.group.split(" · "), c.label] : [c.label],
                kind: kindOf(c),
                decimals: decimalsOf(c)
            })),
            rows
        };
        if (!exportOk) {
            copyText(toTsv(table)).then(ok => {
                setToast(ok ? EXPORT_BLOCKED_MSG : "Download bloqueado pelo Power BI e a cópia também não foi permitida aqui.");
                window.setTimeout(() => setToast(""), 7000);
            });
            return;
        }
        const bytes = kind === "xlsx" ? buildXlsx(table, title) : buildPdf(table);
        props.bridge.exportFile(toBase64(bytes), safeFileName(title, kind), kind);
    };

    // ---- Subtítulo ----
    const subtitle = React.useMemo(() => {
        const parts = [`${filtered.length.toLocaleString(locale)} ${filtered.length === 1 ? "linha" : "linhas"}`];
        if (topGroups > 0) parts.push(`${topGroups.toLocaleString(locale)} ${topGroups === 1 ? "grupo" : "grupos"}`);
        if (scale !== "none") parts.push(scale === "thousands" ? "valores em mil (K)" : "valores em milhões (M)");
        if (topN > 0) parts.push(`Top ${topN} + Outros`);
        // Soma da 1ª medida: coluna Total dela, ou a própria coluna quando só há uma.
        const nums = data.columns.filter(c => c.kind === "number" && c.model && c.model.valueSourceIndex === firstNumeric?.model?.valueSourceIndex);
        const totalCol = nums.find(c => c.model?.derived?.type === "total") ?? (nums.length === 1 ? nums[0] : undefined);
        if (totalCol && totalCol.type !== "percent" && totalCol.model?.measureFormat?.type !== "percent") {
            const sum = (props.skipTotals === false ? filtered : withoutSums(filtered)).reduce((s, r) => s + (r.values[totalCol.id]?.num ?? 0), 0);
            const name = (totalCol.model && model.measureNames?.[totalCol.model.valueSourceIndex]) || "total";
            parts.push(`${formatTotal(totalCol, sum)} em ${name}`);
        }
        return parts.join(" · ");
         
    }, [filtered, firstNumeric, locale, data.columns, scale, topN, topGroups]);

    // ---- Gráfico de análise ----
    const numericCols = data.columns.filter(c => c.kind === "number" && c.type !== "sparkline");
    const dimCols = data.columns.filter(c => c.kind !== "number");
    const levelChoices = dimCols;
    // Dados completos (sem o filtro de período) para os cartões compararem com o ano anterior.
    const fullData = React.useMemo(() => (props.fullModel ? buildTable(props.fullModel, config, locale) : data), [props.fullModel, data, config.columns, locale]);  
    const fullSeries = React.useMemo(() => {
        if (fullData === data) return null;
        const byId = new Map(fullData.columns.map(c => [c.id, c]));
        const seen = new Set<string>();
        const out: { name: string; cols: TCol[] }[] = [];
        fullData.columns.forEach(c => {
            if (c.kind !== "number" || !c.series || c.series.length < 2 || !c.model) return;
            const key = c.series.join("|");
            if (seen.has(key)) return;
            seen.add(key);
            out.push({ name: props.fullModel?.measureNames?.[c.model.valueSourceIndex] || c.label, cols: c.series.map(id => byId.get(id)!).filter(Boolean) });
        });
        return out;
         
    }, [fullData, data]);
    const trendSeries = React.useMemo(() => {
        const seen = new Set<string>();
        const out: { name: string; cols: TCol[] }[] = [];
        data.columns.forEach(c => {
            if (c.kind !== "number" || !c.series || c.series.length < 2 || !c.model) return;
            const key = c.series.join("|");
            if (seen.has(key)) return;
            seen.add(key);
            out.push({ name: model.measureNames?.[c.model.valueSourceIndex] || c.label, cols: c.series.map(id => colsById.get(id)!).filter(Boolean) });
        });
        return out;
    }, [data.columns, colsById, model.measureNames]);
    const insightKind: InsightKind = insightLocal.kind === "trend" && trendSeries.length ? "trend" : insightLocal.kind === "rank" || !trendSeries.length ? "rank" : "trend";
    const isPct = (c?: TCol): boolean => !!c && (c.type === "percent" || c.model?.measureFormat?.type === "percent");
    const summables = numericCols.filter(c => !isPct(c));
    const defaultValue = summables.find(c => c.model?.derived?.type === "total") ?? summables[0] ?? numericCols[0];
    const rankValue = colsById.get(insightLocal.valueId ?? "") ?? defaultValue;
    const rankBy = colsById.get(insightLocal.byId ?? "") ?? colsById.get(activeGroups[0] ?? "") ?? dimCols[0];
    // ---- Painel de gráficos (ícones + layouts) ----
    const chartsVisible = chartsOn && config.view !== "table";

    const defaultChartTpl = (config.chartTemplates ?? []).find(t => t.isDefault);
    // Minimizar / concluir: vale na hora para quem vê; fica gravado para quem edita.
    const [chartsMinLocal, setChartsMinLocal] = React.useState<boolean | null>(null);
    const [chartsEditLocal, setChartsEditLocal] = React.useState<boolean | null>(null);
    const chartsMin = chartsMinLocal ?? !!config.chartsMinimized;
    // Sem gráficos ao abrir: começa editando; com gráficos prontos: começa só mostrando.
    const [chartsEditStart] = React.useState(() => !config.charts?.length);
    const chartsEditing = chartsEditLocal ?? config.chartsEditing ?? chartsEditStart;
    const chartLayout: MatrixChartLayout = config.chartLayout ?? (config.charts ? undefined : defaultChartTpl?.layout) ?? "top";
    const chartDefs: MatrixChartDef[] =
        config.charts ??
        defaultChartTpl?.charts ??
        [
            insightKind === "trend"
                ? { id: "padrao", type: "line", title: "Evolução", byId: PERIOD_BY, valueId: rankValue?.id }
                : { id: "padrao", type: "bar", title: "Ranking", byId: rankBy?.id, valueId: rankValue?.id, top: config.chartTop || 10 }
        ];
    /** Linhas completas (todos os períodos) das mesmas contas que estão na tela. */
    const fullRowsFor = (rows: TRow[]): TRow[] => {
        const ids = new Set(rows.map(r => r.id));
        return fullData.rows.filter(r => ids.has(r.id));
    };
    const menuPos = (e: React.MouseEvent, w = 220): { x: number; y: number } => {
        const rect = rootRef.current?.getBoundingClientRect();
        const W = rect?.width ?? 800;
        return { x: Math.max(4, Math.min(e.clientX - (rect?.left ?? 0) - 8, W - w - 4)), y: e.clientY - (rect?.top ?? 0) + 10 };
    };

    const closeMenus = (): void => {
        setTotalsOpen(false);
        setColMenu(null);
        setColumnsOpen(false);
        setGearOpen(false);
        setNotesOpen(false);
    };

    // ---- Painel de detalhe (linha expandida) ----
    /** Modo Tabela: só a linha com todos os valores (inclusive colunas ocultas ou fora da tela). */
    const renderValuesLine = (r: TRow): React.ReactNode => (
        <div className="mx-detail mx-detail-values">
            {data.columns.map(c => (
                <div key={c.id} className="mx-fact">
                    <span>{c.group ? `${c.group} · ${c.label}` : c.label}</span>
                    <b className={r.values[c.id]?.negative ? "mx-neg" : ""}>{renderValue(c, r)}</b>
                </div>
            ))}
        </div>
    );

    const renderDetail = (r: TRow): React.ReactNode => {
        if (config.view === "table" || !chartsOn) return renderValuesLine(r);
        const seriesCols = new Map<string, TCol>();
        data.columns.forEach(c => {
            if (c.source === "data" && c.kind === "number" && c.series?.length && !seriesCols.has(c.series.join("|"))) seriesCols.set(c.series.join("|"), c);
        });
        const cards = Array.from(seriesCols.values()).map(c => {
            const ids = c.series ?? [c.id];
            const nums = ids.map(id => r.values[id]?.num ?? null);
            const lastIdx = (() => {
                for (let i = nums.length - 1; i >= 0; i--) if (nums[i] !== null) return i;
                return -1;
            })();
            const lastCol = lastIdx >= 0 ? colsById.get(ids[lastIdx]) : undefined;
            const last = lastIdx >= 0 ? nums[lastIdx] : null;
            const prev = lastIdx > 0 ? nums[lastIdx - 1] : null;
            const d = last !== null && prev !== null && prev !== 0 ? (last - prev) / Math.abs(prev) : null;
            const valid = nums.filter((x): x is number => x !== null);
            const name = (c.model && model.measureNames?.[c.model.valueSourceIndex]) || "Valor";
            // Período do último valor (ex.: 2026 · março).
            const periodOf = (col?: TCol): string => (!col ? "" : col.group ? col.group : col.label);
            return (
                <div key={c.id} className="mx-kpi">
                    <div className="mx-kpi-label">{name}</div>
                    <div className="mx-kpi-row">
                        <div>
                            <span className="mx-kpi-value">{lastCol ? numText(lastCol, r.values[lastCol.id]) : "—"}</span>
                            {d !== null ? <span className={`mx-kpi-delta ${d >= 0 ? "mx-up" : "mx-down"}`}>{pct(d)}</span> : null}
                            {lastCol ? <div className="mx-kpi-sub">{periodOf(lastCol)}{prev !== null && d !== null ? " · vs. anterior" : ""}</div> : null}
                        </div>
                        {valid.length > 1 ? (
                            <div className="mx-kpi-chart">
                                <Sparkline values={nums} type="area" height={44} color={d !== null && d < 0 ? "#9A9DA3" : "#111111"} />
                                <div className="mx-kpi-range">
                                    <span>{formatTotal(c, Math.max(...valid))}</span>
                                    <span>{formatTotal(c, Math.min(...valid))}</span>
                                </div>
                            </div>
                        ) : null}
                    </div>
                </div>
            );
        });
        const facts = data.columns.filter(c => c.source === "level" || c.kind !== "number");
        return (
            <div className="mx-detail">
                {cards.length ? <div className="mx-kpis">{cards}</div> : null}
                {facts.length ? (
                    <div className="mx-facts">
                        {facts.map(c => (
                            <div key={c.id} className="mx-fact">
                                <span>{c.label}</span>
                                <b>{renderValue(c, r)}</b>
                            </div>
                        ))}
                    </div>
                ) : null}
            </div>
        );
    };

    // ---- Cabeçalho (dois andares quando há períodos/medidas) ----
    const hasHeadGroups = visibleCols.some(c => !!c.group);
    const renderHeadCell = (c: TCol, rowSpan: number): React.ReactNode => {
        const sorting = sort?.id === c.id ? sort.dir : null;
        const sorting2 = sort2?.id === c.id ? sort2.dir : null;
        const pinned = stickyLeft[c.id] !== undefined;
        const first = c.kind === "number" ? "desc" : "asc";
        const isTree = activeGroups.length > 0 && c.id === visibleCols[0]?.id;
        return (
            <th
                key={c.id}
                rowSpan={rowSpan}
                className={`${pinned ? "mx-sticky" : ""} mx-align-${alignOf(c)}${rowSpan === 1 && hasHeadGroups && c.group ? " mx-th-sub" : ""}${c.model?.scenario ? ` mx-sc-${c.model.scenario}` : ""}${c.model?.derived && ["dpl", "dplp", "dpy", "dpyp"].includes(c.model.derived.type) ? " mx-sc-delta" : ""}`}
                style={pinned ? { left: stickyLeft[c.id] } : undefined}
                draggable={!editor && !locked}
                onDragStart={e => {
                    dragCol.current = c.id;
                    e.dataTransfer.effectAllowed = "move";
                }}
                onDragOver={e => {
                    if (dragCol.current && dragCol.current !== c.id) e.preventDefault();
                }}
                onDrop={e => {
                    e.preventDefault();
                    const from = dragCol.current;
                    dragCol.current = null;
                    if (!from || from === c.id) return;
                    const ids = visibleCols.map(x => x.id).filter(id => id !== from);
                    ids.splice(ids.indexOf(c.id), 0, from);
                    setColOrder(ids);
                    if (canEdit) props.onConfig({ columnOrder: ids });
                }}
            >
                <div className="mx-th">
                    <button
                        type="button"
                        className="mx-th-label"
                        title={editor ? "Clique para personalizar a coluna (ordenar: ⋮)" : "Clique para ordenar · Shift+clique: 2ª ordenação · arraste para mudar de lugar"}
                        onClick={e => {
                            if (editor) {
                                setSettingsCol(c.id);
                                return;
                            }
                            if (e.shiftKey && sort && sort.id !== c.id) {
                                setSort2(sorting2 === null ? { id: c.id, dir: first } : sorting2 === first ? { id: c.id, dir: first === "asc" ? "desc" : "asc" } : null);
                                return;
                            }
                            setSort2(null);
                            setSort(sorting === null ? { id: c.id, dir: first } : sorting === first ? { id: c.id, dir: first === "asc" ? "desc" : "asc" } : null);
                        }}
                    >
                        <span>
                            {props.onYearToggle && !editor && props.model.yearGroup && /^\d{4}$/.test(c.label) && !c.group ? (
                                <span
                                    className="mx-year-toggle"
                                    role="button"
                                    tabIndex={0}
                                    title="Abrir os meses deste ano"
                                    onClick={e => {
                                        e.stopPropagation();
                                        props.onYearToggle!(Number(c.label));
                                    }}
                                >
                                    ▸{" "}
                                </span>
                            ) : null}
                            <HeaderIcon icon={c.cfg.icon} />
                            {isTree
                                ? ui.firstHeader === "none"
                                    ? ""
                                    : ui.firstHeader === "custom"
                                      ? ui.headerText || c.label
                                      : ui.firstHeader === "last"
                                        ? c.label
                                        : [...activeGroups.map(id => colsById.get(id)?.label ?? ""), c.label].join(" › ")
                                : c.label}
                            {c.model?.headerNote ? <small className="fs-head-note">{c.model.headerNote}</small> : null}
                            {sorting ? <em>{sorting === "asc" ? " ↑" : " ↓"}{sort2 ? "¹" : ""}</em> : null}
                            {sorting2 ? <em>{sorting2 === "asc" ? " ↑" : " ↓"}²</em> : null}
                        </span>
                    </button>
                    {!locked ? (
                        <button
                            type="button"
                            className="mx-th-menu"
                            title="Opções da coluna: ordenar, filtrar, buscar, agrupar, renomear, esconder"
                            onClick={e => {
                                e.stopPropagation();
                                setRenameText(null);
                                setIconPickOpen(false);
                                setColMenu({ id: c.id, ...menuPos(e) });
                            }}
                        >
                            ▾
                        </button>
                    ) : null}
                </div>
                {!editor && !locked ? (
                    <span
                        className="mx-resize"
                        title="Arraste para mudar a largura · Shift: todas as colunas de número · duplo clique: ajusta ao conteúdo"
                        draggable={false}
                        onClick={e => e.stopPropagation()}
                        onDoubleClick={e => {
                            e.stopPropagation();
                            const w = fitWidth(c);
                            setLocalWidths(prev => ({ ...prev, [c.id]: w }));
                            if (canEdit) patchColumn(c.id, { width: w });
                        }}
                        onMouseDown={e => {
                            e.preventDefault();
                            e.stopPropagation();
                            const startX = e.clientX;
                            const startW = widthOf(c);
                            const all = e.shiftKey && c.kind === "number";
                            const targets = all ? visibleCols.filter(x => x.kind === "number").map(x => x.id) : [c.id];
                            let w = startW;
                            document.body.classList.add("mx-resizing");
                            const move = (ev: MouseEvent): void => {
                                // 1ª coluna (contas/grupos) não fica menor que 90 px; as demais, 40 px.
                                w = Math.max(c.id === visibleCols[0]?.id ? 90 : 40, Math.round(startW + ev.clientX - startX));
                                setLocalWidths(prev => {
                                    const n = { ...prev };
                                    targets.forEach(id => (n[id] = w));
                                    return n;
                                });
                            };
                            const up = (): void => {
                                document.removeEventListener("mousemove", move);
                                document.removeEventListener("mouseup", up);
                                document.body.classList.remove("mx-resizing");
                                if (!canEdit || w === startW) return;
                                if (targets.length === 1) patchColumn(c.id, { width: w });
                                else {
                                    const next: Record<string, MatrixColumnConfig> = { ...config.columns };
                                    targets.forEach(id => (next[id] = { ...(next[id] ?? {}), width: w }));
                                    props.onConfig({ columns: next });
                                }
                            };
                            document.addEventListener("mousemove", move);
                            document.addEventListener("mouseup", up);
                        }}
                    />
                ) : null}
            </th>
        );
    };

    const colSpan = visibleCols.length + (hasLead ? 1 : 0);

    // ---- Muitas linhas sem paginação: desenha só o que aparece na tela ----
    const rowH = density === "s" ? 29 : density === "l" ? 47 : 37;
    const virtual = pageSize === 0 && pageItems.length > 300 && expanded.size === 0 && !config.wrapText;
    const vStart = virtual ? Math.max(0, Math.floor(scrollTop / rowH) - 20) : 0;
    const vEnd = virtual ? Math.min(pageItems.length, vStart + Math.ceil(viewH / rowH) + 40) : pageItems.length;
    const renderItems = virtual ? pageItems.slice(vStart, vEnd) : pageItems;

    // ---- Localizar (destaca e navega sem filtrar) ----
    const findMatches = React.useMemo(() => {
        const q = findText.trim().toLowerCase();
        if (!q) return [] as { ii: number; ci: number }[];
        const out: { ii: number; ci: number }[] = [];
        items.forEach((it, ii) => {
            if (it.kind === "row") {
                visibleCols.forEach((c, ci) => {
                    const v = it.row.values[c.id];
                    const t = (c.kind === "number" ? numText(c, v) : v?.display) ?? "";
                    if (t.toLowerCase().includes(q)) out.push({ ii, ci });
                });
            } else if ((it.value?.display ?? "").toLowerCase().includes(q)) out.push({ ii, ci: 0 });
        });
        return out;
         
    }, [findText, items, visibleCols]);
    const findSet = React.useMemo(() => new Set(findMatches.map(m => `${m.ii}:${m.ci}`)), [findMatches]);
    const findCur = findMatches.length ? findMatches[Math.min(findIdx, findMatches.length - 1)] : null;
    const pageBase = pageSize > 0 ? safePage * pageSize : 0;
    const findCls = (ri: number, ci: number): string => {
        const g = pageBase + ri;
        if (findCur && findCur.ii === g && findCur.ci === ci) return " mx-find-cur";
        return findSet.has(`${g}:${ci}`) ? " mx-find" : "";
    };
    const goFind = (dir: 1 | -1): void => {
        if (!findMatches.length) return;
        const next = (Math.min(findIdx, findMatches.length - 1) + dir + findMatches.length) % findMatches.length;
        setFindIdx(next);
        const m = findMatches[next];
        if (pageSize > 0) setPage(Math.floor(m.ii / pageSize));
        const local = pageSize > 0 ? m.ii % pageSize : m.ii;
        window.requestAnimationFrame(() => {
            if (scrollRef.current) scrollRef.current.scrollTop = Math.max(0, local * rowH - 80);
        });
    };

    const fmtStat = (n: number): string => n.toLocaleString(locale, { maximumFractionDigits: Math.abs(n) < 100 ? 2 : 0 });

    // ---- Seleção de células (teclado, Shift, Ctrl+C) ----
    const inSel = (ri: number, ci: number): boolean => {
        if (!sel) return false;
        const [r0, r1] = sel.r <= sel.r2 ? [sel.r, sel.r2] : [sel.r2, sel.r];
        const [c0, c1] = sel.c <= sel.c2 ? [sel.c, sel.c2] : [sel.c2, sel.c];
        return ri >= r0 && ri <= r1 && ci >= c0 && ci <= c1;
    };
    const pickCell = (ri: number, ci: number, extend: boolean): void =>
        setSel(prev => (extend && prev ? { ...prev, r2: ri, c2: ci } : { r: ri, c: ci, r2: ri, c2: ci }));
    /** Texto da célula como aparece na tela (para copiar). */
    const cellText = (ri: number, ci: number): string => {
        const item = pageItems[ri];
        const c = visibleCols[ci];
        if (!item || !c) return "";
        if (item.kind !== "row") {
            if (ci < groupSpan) return ci === 0 ? (item.kind === "gsub" ? `Total ${item.value?.display ?? ""}` : item.value?.display ?? "") : "";
            if (item.kind === "group" && config.subtotalPos === "bottom" && isGroupOpen(item.key)) return "";
            const sum = config.groupSubtotals === false ? null : sumOf(c, item.rows);
            const pct = config.groupSubtotals === false ? null : analysisOf(c, item.rows, item.depth);
            return pct ?? (sum !== null ? formatTotal(c, sum) : "");
        }
        const v = item.row.values[c.id];
        if (!v) return "";
        return c.kind === "number" ? numText(c, v) : v.display;
    };
    const copySelection = (): void => {
        if (!sel) return;
        const [r0, r1] = sel.r <= sel.r2 ? [sel.r, sel.r2] : [sel.r2, sel.r];
        const [c0, c1] = sel.c <= sel.c2 ? [sel.c, sel.c2] : [sel.c2, sel.c];
        const lines: string[] = [];
        for (let ri = r0; ri <= r1; ri++) {
            const cells: string[] = [];
            for (let ci = c0; ci <= c1; ci++) cells.push(cellText(ri, ci).replace(/[▲▼]\s?/g, ""));
            lines.push(cells.join("\t"));
        }
        const txt = lines.join("\r\n");
        const done = (): void => {
            setToast(`Copiado: ${r1 - r0 + 1} × ${c1 - c0 + 1} células — cole no Excel`);
            window.setTimeout(() => setToast(""), 2200);
        };
        const fallback = (): void => {
            const ta = document.createElement("textarea");
            ta.value = txt;
            ta.style.position = "fixed";
            ta.style.opacity = "0";
            document.body.appendChild(ta);
            ta.select();
            try {
                document.execCommand("copy");
                done();
            } catch {
                setToast("Não foi possível copiar aqui");
            }
            document.body.removeChild(ta);
        };
        try {
            if (navigator.clipboard?.writeText) navigator.clipboard.writeText(txt).then(done, fallback);
            else fallback();
        } catch {
            fallback();
        }
    };
    const onGridKey = (e: React.KeyboardEvent): void => {
        const maxR = pageItems.length - 1;
        const maxC = visibleCols.length - 1;
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "c") {
            e.preventDefault();
            copySelection();
            return;
        }
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "f") {
            e.preventDefault();
            setFindOpen(true);
            return;
        }
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "a") {
            e.preventDefault();
            setSel({ r: 0, c: 0, r2: maxR, c2: maxC });
            return;
        }
        if (e.key === "Escape") {
            setSel(null);
            return;
        }
        const d: Record<string, [number, number]> = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] };
        const mv = d[e.key];
        if (!mv) return;
        e.preventDefault();
        setSel(prev => {
            const cur = prev ?? { r: 0, c: 0, r2: 0, c2: 0 };
            const r2 = Math.max(0, Math.min(maxR, (e.shiftKey ? cur.r2 : cur.r) + mv[0]));
            const c2 = Math.max(0, Math.min(maxC, (e.shiftKey ? cur.c2 : cur.c) + mv[1]));
            return e.shiftKey ? { ...cur, r2, c2 } : { r: r2, c: c2, r2, c2 };
        });
    };

    // ---- Notas das células (visíveis para quem lê o relatório) ----
    const notes = React.useMemo(
        () =>
            sorted.flatMap(r =>
                visibleCols
                    .filter(c => r.values[c.id]?.note)
                    .map(c => ({ key: `${r.id}|${c.id}`, row: r.row.label, col: c.group ? `${c.group} · ${c.label}` : c.label, text: r.values[c.id]!.note! }))
            ),
        [sorted, visibleCols]
    );

    /** Menu alinhado à direita que sairia pela esquerda do visual: abre para a direita. */
    const flipRef = (el: HTMLDivElement | null): void => {
        if (!el) return;
        const r = el.getBoundingClientRect();
        const root = rootRef.current?.getBoundingClientRect();
        if (root && r.left < root.left + 4) el.classList.add("mx-pop-flip");
    };

    /** Volta tudo que foi mexido na tela ao padrão do relatório. */
    const resetView = (): void => {
        setLocalWidths({});
        setColOrder(config.columnOrder ?? null);
        setLocalHidden({});
        setLocalCfg({});
        setFilter(undefined);
        setFormula("");
        setColSearch({});
        setPick(null);
        setSearch("");
        setSort(null);
        setSort2(null);
        setGroupBy(config.groupBy ?? null);
        setCollapsedGroups(new Set());
        setDensity(config.density);
        setScale(config.numberScale ?? "none");
        setTopN(config.topN ?? 0);
        setSel(null);
    };
    // ---- Modelos da Matriz (salvar, aplicar, copiar/colar entre relatórios) ----
    const [tplName, setTplName] = React.useState("");
    const [pasteOpen, setPasteOpen] = React.useState(false);
    const [pasteText, setPasteText] = React.useState("");
    const TPL_KEYS: (keyof MatrixConfig)[] = [
        "display", "groupBy", "density", "pageSize", "paging", "borders", "numberScale", "topN", "columnOrder", "columns", "showTotalRow", "groupSubtotals",
        "subtotalAgg", "subtotalPos", "totalPos", "repeatLabels", "hideZeros", "wrapText", "rowNumbers", "columnSearch", "showSubtitle", "charts",
        "chartLayout", "view", "showExport", "expandable", "microCharts", "insight"
    ];
    const layoutSnapshot = (): Partial<MatrixConfig> => {
        const cfg: Partial<MatrixConfig> = {};
        const cur: MatrixConfig = { ...config, groupBy, display, density, numberScale: scale === "none" ? undefined : scale, topN, columnOrder: colOrder ?? undefined };
        // Larguras, ocultas e ajustes de coluna feitos na tela entram no modelo.
        const cols: Record<string, MatrixColumnConfig> = { ...config.columns };
        Object.entries(localCfg).forEach(([id, c]) => (cols[id] = { ...(cols[id] ?? {}), ...c }));
        Object.entries(localWidths).forEach(([id, w]) => (cols[id] = { ...(cols[id] ?? {}), width: w }));
        Object.entries(localHidden).forEach(([id, h]) => (cols[id] = { ...(cols[id] ?? {}), hidden: h || undefined }));
        cur.columns = cols;
        TPL_KEYS.forEach(k => {
            if (cur[k] !== undefined) (cfg as Record<string, unknown>)[k] = JSON.parse(JSON.stringify(cur[k]));
        });
        return cfg;
    };
    const applyLayoutTemplate = (cfg: Partial<MatrixConfig>): void => {
        const clean: Partial<MatrixConfig> = {};
        TPL_KEYS.forEach(k => {
            if (cfg[k] !== undefined) (clean as Record<string, unknown>)[k] = cfg[k];
        });
        setLocalWidths({});
        setLocalHidden({});
        setLocalCfg({});
        if (clean.display) setDisplay(clean.display);
        if (clean.groupBy !== undefined) setGroupBy(clean.groupBy);
        if (clean.density) setDensity(clean.density);
        setScale(clean.numberScale ?? "none");
        setTopN(clean.topN ?? 0);
        setColOrder(clean.columnOrder ?? null);
        setCollapsedGroups(new Set());
        props.onConfig(clean);
        setToast("Modelo aplicado");
        window.setTimeout(() => setToast(""), 1800);
    };
    const saveLayoutTemplate = (): void => {
        const name = tplName.trim() || `Modelo ${(config.layoutTemplates ?? []).length + 1}`;
        props.onConfig({ layoutTemplates: [...(config.layoutTemplates ?? []), { id: newId("tpl"), name, cfg: layoutSnapshot() }] });
        setTplName("");
        setToast(`Modelo "${name}" salvo`);
        window.setTimeout(() => setToast(""), 1800);
    };
    const copyLayoutCode = (): void => {
        const code = "THR-MATRIZ:" + JSON.stringify(layoutSnapshot());
        copyText(code).then(ok => {
            setToast(ok ? "Código copiado: cole em \"Colar código\" de outra Matriz" : "Não foi possível copiar aqui");
            window.setTimeout(() => setToast(""), 2400);
        });
    };
    const pasteLayoutCode = (): void => {
        try {
            const raw = pasteText.trim().replace(/^THR-MATRIZ:/, "");
            const cfg = JSON.parse(raw) as Partial<MatrixConfig>;
            if (!cfg || typeof cfg !== "object") throw new Error("vazio");
            applyLayoutTemplate(cfg);
            setPasteOpen(false);
            setPasteText("");
        } catch {
            setToast("Código inválido: copie de novo pela outra Matriz");
            window.setTimeout(() => setToast(""), 2400);
        }
    };
    const setCalc = (id: string, calc: MatrixColumnConfig["calc"]): void => {
        setLocalCfg(prev => ({ ...prev, [id]: { ...(prev[id] ?? {}), calc } }));
        if (canEdit) patchColumn(id, { calc } as Partial<MatrixColumnConfig>);
    };
    const toggleCfg = (id: string, key: "heatmap" | "icons" | "outliers"): void => {
        const cur = !!cfgOf(colsById.get(id)!)[key];
        setLocalCfg(prev => ({ ...prev, [id]: { ...(prev[id] ?? {}), [key]: !cur } }));
        if (canEdit) patchColumn(id, { [key]: !cur || undefined } as Partial<MatrixColumnConfig>);
    };
    const filterCount = countConditions(filter) + (formula.trim() ? 1 : 0) + Object.values(colSearch).filter(t => t.trim()).length;
    const showTable = true;
    const sumOf = (c: TCol, rows: TRow[]): number | null => {
        // % do total / da coluna somam (as partes somam o todo); os outros % não.
        const pctAdd = (model.showAs === "pctCol" || model.showAs === "pctTotal") && !!c.model?.showAsPercent;
        const summable = pctAdd || (c.kind === "number" && c.type !== "percent" && c.model?.measureFormat?.type !== "percent" && c.type !== "sparkline");
        if (!summable) return null;
        const calc = calcOf(c);
        if (calc === "running" || calc === "rank") return null;
        const agg = pctAdd || calc ? "sum" : config.subtotalAgg ?? "sum";
        if (agg === "sum") return rows.reduce((s, r) => s + (r.values[c.id]?.num ?? 0), 0);
        const nums = rows.map(r => r.values[c.id]?.num).filter((n): n is number => typeof n === "number");
        if (agg === "count") return nums.length;
        if (!nums.length) return null;
        if (agg === "avg") return nums.reduce((a, b) => a + b, 0) / nums.length;
        if (agg === "min") return Math.min(...nums);
        if (agg === "max") return Math.max(...nums);
        return agg === "first" ? nums[0] : nums[nums.length - 1];
    };
    // ---- Soma da seleção (barra de status, como no Excel) ----
    const selStats = React.useMemo(() => {
        if (!sel) return null;
        const [r0, r1] = sel.r <= sel.r2 ? [sel.r, sel.r2] : [sel.r2, sel.r];
        const [c0, c1] = sel.c <= sel.c2 ? [sel.c, sel.c2] : [sel.c2, sel.c];
        const xs: number[] = [];
        let cells = 0;
        for (let ri = r0; ri <= r1; ri++) {
            const it = pageItems[ri];
            if (!it) continue;
            for (let ci = c0; ci <= c1; ci++) {
                const c = visibleCols[ci];
                if (!c) continue;
                cells++;
                if (c.kind !== "number") continue;
                let n: number | null | undefined;
                if (it.kind === "row") n = it.row.values[c.id]?.num;
                else if (ci >= groupSpan && !(it.kind === "group" && config.subtotalPos === "bottom" && isGroupOpen(it.key))) n = sumOf(c, it.rows);
                if (typeof n === "number") xs.push(n);
            }
        }
        if (cells < 2 || !xs.length) return null;
        const sum = xs.reduce((a, b) => a + b, 0);
        return { cells, count: xs.length, sum, avg: sum / xs.length, min: Math.min(...xs), max: Math.max(...xs) };
         
    }, [sel, pageItems, visibleCols]);
    /**
     * AV / AH / YoY de um grupo ou do total: não dá para somar %, então usa o valor
     * já calculado pelo motor para a conta-pai (mesmo caminho de níveis) ou para a linha Total.
     */
    const analysisOf = (c: TCol, rows: TRow[], depth: number | null): string | null => {
        const t = c.model?.derived?.type;
        const nonAdditive = !!model.showAs && model.showAs !== "value" && !!c.model?.showAsPercent;
        if (t !== "av" && t !== "ah" && t !== "yoy" && t !== "dplp" && t !== "dpyp" && !nonAdditive) return null;
        const ci = model.columns.indexOf(c.model!);
        if (ci < 0) return null;
        if (depth === null) {
            const tot = model.rows.find(r => r.id === TOTAL_ROW_ID);
            return tot?.cells[ci]?.text || null;
        }
        // Só quando os grupos seguem os níveis do campo Linhas, na ordem.
        const expected = Array.from({ length: depth + 1 }, (_, i) => `lvl:${i}`);
        if (expected.some((id, i) => activeGroups[i] !== id)) return null;
        const path = rows[0]?.row.pathLabels;
        if (!path) return null;
        const parent = model.rows.find(
            r => r.hasChildren && r.pathLabels && r.pathLabels.length === depth + 1 && r.pathLabels.every((x, i) => x === path[i])
        );
        return parent?.cells[ci]?.text || null;
    };

    /** Mesmo que analysisOf, mas o número (para exportar). */
    const analysisNumOf = (c: TCol, rows: TRow[], depth: number | null): number | null => {
        const ci = c.model ? model.columns.indexOf(c.model) : -1;
        if (ci < 0) return null;
        if (depth === null) return model.rows.find(r => r.id === TOTAL_ROW_ID)?.cells[ci]?.display ?? null;
        const path = rows[0]?.row.pathLabels;
        const expected = Array.from({ length: depth + 1 }, (_, i) => `lvl:${i}`);
        if (!path || expected.some((id, i) => activeGroups[i] !== id)) return null;
        const parent = model.rows.find(
            r => r.hasChildren && r.pathLabels && r.pathLabels.length === depth + 1 && r.pathLabels.every((x, i) => x === path[i])
        );
        return parent?.cells[ci]?.display ?? null;
    };

    const renderGroupValue = (item: { col: TCol; value: TValue | undefined; rows: TRow[] }): React.ReactNode => {
        const c = item.col;
        if (!item.value?.display) return <span className="mx-empty">(vazio)</span>;
        if (c.type === "badge" || c.type === "avatar" || c.type === "id") return renderValue(c, item.rows[0]);
        return <b>{highlight(item.value.display)}</b>;
    };

    return (
        <div
            ref={rootRef}
            className={`mx-root mx-density-${density} mx-theme-${theme.style}${toast ? " mx-has-toast" : ""}${config.wrapText ? " mx-wrap" : ""}${(["tabs", "search", "find", "filter", "totals", "columns", "chart", "gear"] as const).filter(k => !ui[k]).map(k => ` mx-ui-no-${k}`).join("")}${ui.tableOnly ? " mx-table-only" : ""} mx-borders-${config.borders ?? "rows"}${showFoot ? "" : " mx-no-foot"}`}
            style={
                {
                    "--mx-accent": theme.style === "statement" ? "#05244F" : "#111111",
                    "--mx-text": theme.textColor || "#111111",
                    "--mx-line": theme.gridLineColor || "#EDEDED",
                    "--mx-head-bg": theme.style === "bw" ? "#111111" : theme.style === "statement" ? "#F3F5F9" : "#FAFAFA",
                    "--mx-head-fg": theme.style === "bw" ? "#FFFFFF" : theme.style === "statement" ? "#5B6B8C" : "#6B6B6B",
                    "--mx-neg": theme.negativeColor || "#C0392B",
                    fontFamily: theme.fontFamily ? `"${theme.fontFamily}", "Segoe UI", sans-serif` : undefined,
                    fontSize: theme.fontSize || 12
                } as React.CSSProperties
            }
            onClick={closeMenus}
        >
            {toast ? <div className="mx-toast">{toast}</div> : null}
            {config.title ? (
                <div className="mx-head">
                    <div className="mx-head-left">
                        <div className="mx-title">{config.title}</div>
                        {config.showSubtitle && ui.subtitle ? <div className="mx-subtitle">{subtitle}</div> : null}
                    </div>
                </div>
            ) : null}

            <div className={`mx-toolbar ${props.barClass ?? ""}`} data-cfg="matrixUi">
                <label className="mx-search">
                    <span className="mx-search-icon">⌕</span>
                    <input value={search} placeholder="Buscar em tudo…" onChange={e => setSearch(e.target.value)} />
                    {search ? (
                        <button type="button" onClick={() => setSearch("")}>
                            ×
                        </button>
                    ) : null}
                </label>
                {!config.title && config.showSubtitle && ui.subtitle ? <span className="mx-subtitle mx-subtitle-inline">{subtitle}</span> : null}
                <div className="mx-toolbar-right">
                    {props.onDrill && !editor && hasDrill(props.drill?.rows) ? (
                        <DrillControl role="rows" drill={props.drill!.rows!} onDrill={props.onDrill} className="mx-drill" />
                    ) : null}
                    {props.yearGroup && props.onGroupYears && !editor ? (
                        <ColumnGroupControl grouped={props.yearGroup === "grouped"} onChange={props.onGroupYears} className="mx-drill" />
                    ) : null}
                    {props.viewsSlot && !editor ? props.viewsSlot : null}
                    {props.quick && !editor ? <QuickBar {...props.quick} /> : null}
                    {props.onDrill && !editor && !props.yearGroup && hasDrill(props.drill?.columns) ? (
                        <DrillControl role="columns" drill={props.drill!.columns!} onDrill={props.onDrill} className="mx-drill" />
                    ) : null}
                    <div className="mx-tabs mx-seg-mini" role="tablist" aria-label="Formato">
                        {(["matrix", "stepped", "table"] as const).map(v => (
                            <button
                                key={v}
                                type="button"
                                role="tab"
                                aria-selected={display === v}
                                className={display === v ? "active" : ""}
                                title={
                                    v === "matrix"
                                        ? "Matriz: linhas agrupadas pelos níveis, com subtotais"
                                        : v === "stepped"
                                          ? "Degraus: todos os níveis numa coluna só, recuados (economiza largura)"
                                          : "Tabela: todas as linhas soltas, sem grupos"
                                }
                                onClick={() => {
                                    setDisplay(v);
                                    setCollapsedGroups(new Set());
                                    props.onConfig({ display: v });
                                }}
                            >
                                {v === "matrix" ? "▤" : v === "stepped" ? "⊢" : "☰"}
                                <span className="mx-tab-txt">{v === "matrix" ? " Matriz" : v === "stepped" ? " Degraus" : " Tabela"}</span>
                            </button>
                        ))}
                    </div>
                    <button
                        type="button"
                        className={`mx-btn mx-icon${findOpen ? " on" : ""}`}
                        title="Localizar na tabela sem filtrar (Ctrl+F)"
                        data-ui="find"
                        onClick={e => {
                            e.stopPropagation();
                            setFindOpen(o => !o);
                        }}
                    >
                        {ICON.find}
                    </button>
                    <button
                        type="button"
                        className={`mx-btn mx-icon mx-b-filter${filterCount ? " on" : ""}`}
                        title="Filtro avançado (condições E / OU)"
                        onClick={e => {
                            e.stopPropagation();
                            setFilterOpen({});
                        }}
                    >
                        {ICON.filter}
                        {filterCount ? <span className="mx-count">{filterCount}</span> : null}
                    </button>
                    {filterCount || pick ? (
                        <button
                            type="button"
                            className="mx-link"
                            onClick={() => {
                                setFilter(undefined);
                                setFormula("");
                                setColSearch({});
                                setPick(null);
                            }}
                        >
                            limpar filtros
                        </button>
                    ) : null}
                    <span className="mx-popwrap mx-pw-totals" onClick={e => e.stopPropagation()}>
                        <button type="button" className={`mx-btn mx-icon${totalsOpen ? " on" : ""}`} onClick={() => setTotalsOpen(o => !o)} title="Totais: linha de total, coluna Total e subtotais">
                            Σ
                        </button>
                        {totalsOpen ? (
                            <div className="mx-pop mx-pop-right">
                                <div className="mx-pop-title">Totais</div>
                                <label className="mx-check">
                                    <input type="checkbox" checked={config.showTotalRow} onChange={e => props.onConfig({ showTotalRow: e.target.checked })} />
                                    Linha de total (no rodapé)
                                </label>
                                {props.onTotals ? (
                                    <label className="mx-check">
                                        <input
                                            type="checkbox"
                                            checked={props.quick ? props.quick.total : !!props.showColumnTotal}
                                            onChange={e => (props.quick ? props.quick.onTotals({ column: e.target.checked }) : props.onTotals?.({ column: e.target.checked }))}
                                        />
                                        Coluna Total (soma dos períodos)
                                    </label>
                                ) : null}
                                {props.onTotals ? (
                                    <label className="mx-check">
                                        <input
                                            type="checkbox"
                                            checked={props.quick ? props.quick.average : !!props.showAverageColumn}
                                            onChange={e => (props.quick ? props.quick.onTotals({ average: e.target.checked }) : props.onTotals?.({ average: e.target.checked }))}
                                        />
                                        Coluna Média (média dos períodos)
                                    </label>
                                ) : null}
                                {props.onTotals ? (
                                    <>
                                        <label className="mx-field">
                                            <span>Total e Média: onde ficam</span>
                                            <select
                                                value={props.quick ? props.quick.position : props.totalsPosition ?? "both"}
                                                onChange={e =>
                                                    props.quick
                                                        ? props.quick.onTotals({ position: e.target.value as TotalsPosition })
                                                        : props.onTotals?.({ position: e.target.value as TotalsPosition })
                                                }
                                            >
                                                <option value="end">Só no final (geral)</option>
                                                <option value="year">No fim de cada ano</option>
                                                <option value="both">Cada ano + geral no final</option>
                                            </select>
                                        </label>
                                        <label className="mx-field">
                                            <span>Média: dividir por</span>
                                            <select
                                                value={props.averageBase ?? "months"}
                                                onChange={e => props.onTotals?.({ averageBase: e.target.value as AverageBase })}
                                            >
                                                <option value="months">Meses com dados</option>
                                                <option value="columns">Colunas exibidas</option>
                                            </select>
                                        </label>
                                    </>
                                ) : null}
                                <label className="mx-check">
                                    <input type="checkbox" checked={config.groupSubtotals !== false} onChange={e => props.onConfig({ groupSubtotals: e.target.checked })} />
                                    Subtotais nos grupos (Matriz)
                                </label>
                                <label className="mx-field">
                                    <span>Subtotais e Total: como agregar</span>
                                    <select value={config.subtotalAgg ?? "sum"} onChange={e => props.onConfig({ subtotalAgg: e.target.value as MatrixConfig["subtotalAgg"] })}>
                                        <option value="sum">Soma</option>
                                        <option value="avg">Média</option>
                                        <option value="min">Mínimo</option>
                                        <option value="max">Máximo</option>
                                        <option value="first">Primeiro</option>
                                        <option value="last">Último</option>
                                        <option value="count">Contagem</option>
                                    </select>
                                </label>
                                <label className="mx-check">
                                    <input type="checkbox" checked={!!config.repeatLabels} onChange={e => props.onConfig({ repeatLabels: e.target.checked })} />
                                    Repetir rótulos dos grupos em cada linha
                                </label>
                                <label className="mx-field">
                                    <span>Subtotal do grupo</span>
                                    <select value={config.subtotalPos ?? "top"} onChange={e => props.onConfig({ subtotalPos: e.target.value as "top" | "bottom" })}>
                                        <option value="top">Na linha do grupo</option>
                                        <option value="bottom">Embaixo ("Total Itaú")</option>
                                    </select>
                                </label>
                                <label className="mx-field">
                                    <span>Linha Total</span>
                                    <select value={config.totalPos ?? "bottom"} onChange={e => props.onConfig({ totalPos: e.target.value as "top" | "bottom" })}>
                                        <option value="bottom">No rodapé</option>
                                        <option value="top">Fixa no topo</option>
                                    </select>
                                </label>
                                {!canEdit ? <div className="mx-hint">No relatório publicado essas opções valem só para você.</div> : null}
                            </div>
                        ) : null}
                    </span>
                    <span className="mx-popwrap mx-pw-columns" onClick={e => e.stopPropagation()}>
                        <button
                            type="button"
                            className={`mx-btn mx-b-fields${fieldsOpen ? " on" : ""}`}
                            title="Campos: agrupar linhas, mostrar, esconder e reordenar colunas"
                            onClick={() => setFieldsOpen(o => !o)}
                        >
                            {ICON.fields}
                            <span className="mx-btn-txt">Campos</span>
                            {data.columns.filter(c => hiddenOf(c)).length ? <span className="mx-count" title="Colunas ocultas">{data.columns.filter(c => hiddenOf(c)).length}</span> : null}
                        </button>
                    </span>
                    {chartsOn ? (
                        <button
                            type="button"
                            className={`mx-btn mx-icon mx-b-chart${config.view !== "table" ? " on" : ""}`}
                            title="Mostrar ou esconder os gráficos"
                            onClick={() => props.onConfig({ view: config.view === "table" ? "both" : "table" })}
                        >
                            {ICON.chart}
                        </button>
                    ) : null}
                    <span className="mx-popwrap mx-pw-gear" onClick={e => e.stopPropagation()}>
                        <button type="button" className="mx-btn mx-icon" title="Opções da tabela" onClick={() => setGearOpen(o => !o)}>
                            ⚙
                        </button>
                        {gearOpen ? (
                            <div className="mx-pop mx-pop-right mx-gear" ref={flipRef}>
                                <div className="mx-pop-title">Números</div>
                                <div className="mx-seg mx-seg-block">
                                    {([
                                        ["none", "Inteiro"],
                                        ["thousands", "Mil (K)"],
                                        ["millions", "Milhões (M)"]
                                    ] as ["none" | "thousands" | "millions", string][]).map(([k, l]) => (
                                        <button
                                            key={k}
                                            type="button"
                                            className={scale === k ? "active" : ""}
                                            onClick={() => {
                                                setScale(k);
                                                if (canEdit) props.onConfig({ numberScale: k === "none" ? undefined : k });
                                            }}
                                        >
                                            {l}
                                        </button>
                                    ))}
                                </div>
                                <label className="mx-field">
                                    <span>Top N + Outros</span>
                                    <select
                                        value={topN}
                                        onChange={e => {
                                            const n = Number(e.target.value);
                                            setTopN(n);
                                            if (canEdit) props.onConfig({ topN: n || undefined });
                                        }}
                                    >
                                        <option value={0}>Desligado</option>
                                        {[5, 10, 15, 20, 30].map(n => (
                                            <option key={n} value={n}>
                                                {n} maiores{rankColId ? ` (${colsById.get(rankColId)?.label ?? ""})` : ""}
                                            </option>
                                        ))}
                                    </select>
                                </label>
                                <div className="mx-pop-title">Modelos da Matriz</div>
                                <div className="mx-tpls">
                                    {(config.layoutTemplates ?? []).map(t => (
                                        <span key={t.id} className="mx-tpl">
                                            <button type="button" title={`Aplicar "${t.name}"`} onClick={() => applyLayoutTemplate(t.cfg)}>
                                                {t.name}
                                            </button>
                                            {canEdit ? (
                                                <button
                                                    type="button"
                                                    className="mx-tpl-x"
                                                    title="Excluir modelo"
                                                    onClick={() => props.onConfig({ layoutTemplates: (config.layoutTemplates ?? []).filter(x => x.id !== t.id) })}
                                                >
                                                    ×
                                                </button>
                                            ) : null}
                                        </span>
                                    ))}
                                    {!(config.layoutTemplates ?? []).length ? <span className="mx-tpl-hint">Nenhum modelo salvo.</span> : null}
                                </div>
                                {canEdit ? (
                                    <div className="mx-tpl-row">
                                        <input className="mx-input" value={tplName} maxLength={30} placeholder="Nome do modelo" onChange={e => setTplName(e.target.value)} />
                                        <button type="button" className="mx-btn" onClick={saveLayoutTemplate}>
                                            ＋ Salvar
                                        </button>
                                    </div>
                                ) : null}
                                <div className="mx-tpl-row">
                                    <button type="button" className="mx-link" title="Copia a configuração desta Matriz para colar em outro relatório" onClick={copyLayoutCode}>
                                        ⧉ Copiar código
                                    </button>
                                    {canEdit ? (
                                        <button type="button" className="mx-link" onClick={() => setPasteOpen(o => !o)}>
                                            ⇩ Colar código
                                        </button>
                                    ) : null}
                                </div>
                                {pasteOpen ? (
                                    <div className="mx-tpl-paste">
                                        <textarea value={pasteText} placeholder="Cole aqui o código copiado de outra Matriz" onChange={e => setPasteText(e.target.value)} />
                                        <button type="button" className="mx-btn" onClick={pasteLayoutCode}>
                                            Aplicar
                                        </button>
                                    </div>
                                ) : null}
                                <div className="mx-sep" />
                                <label className="mx-check">
                                    <input type="checkbox" checked={!!config.hideZeros} onChange={e => props.onConfig({ hideZeros: e.target.checked })} />
                                    Ocultar linhas e colunas zeradas
                                </label>
                                <label className="mx-check">
                                    <input type="checkbox" checked={!!config.rowNumbers} onChange={e => props.onConfig({ rowNumbers: e.target.checked })} />
                                    Número da linha (#)
                                </label>
                                <button type="button" className="mx-link" title="Cada coluna fica com a largura do seu conteúdo" onClick={fitAll}>
                                    ↔ Ajustar larguras ao conteúdo
                                </button>
                                <label className="mx-check">
                                    <input type="checkbox" checked={!!config.wrapText} onChange={e => props.onConfig({ wrapText: e.target.checked })} />
                                    Quebrar texto nas células (linha com altura automática)
                                </label>
                                <button type="button" className="mx-link mx-reset" onClick={resetView} title="Larguras, ordem, filtros, ordenação, escala e Top N voltam ao padrão">
                                    ↺ Restaurar padrão
                                </button>
                                <div className="mx-sep" />
                                <div className="mx-pop-title">Altura das linhas</div>
                                <div className="mx-seg mx-seg-block">
                                    {(["s", "m", "l"] as MatrixDensity[]).map(d => (
                                        <button
                                            key={d}
                                            type="button"
                                            className={density === d ? "active" : ""}
                                            onClick={() => {
                                                setDensity(d);
                                                if (canEdit) props.onConfig({ density: d });
                                            }}
                                        >
                                            <span className={`mx-lines mx-lines-${d}`} />
                                            {d === "s" ? "Compacta" : d === "m" ? "Normal" : "Ampla"}
                                        </button>
                                    ))}
                                </div>
                                <div className="mx-pop-title">Bordas</div>
                                <div className="mx-seg mx-seg-block">
                                    {([
                                        ["minimal", "Mínimas"],
                                        ["rows", "Linhas"],
                                        ["grid", "Grade"]
                                    ] as ["minimal" | "rows" | "grid", string][]).map(([k, l]) => (
                                        <button key={k} type="button" className={(config.borders ?? "rows") === k ? "active" : ""} onClick={() => props.onConfig({ borders: k })}>
                                            {l}
                                        </button>
                                    ))}
                                </div>
                                <label className="mx-check">
                                    <input type="checkbox" checked={config.paging !== false} onChange={e => props.onConfig({ paging: e.target.checked })} />
                                    Paginação (desligada: todas as linhas com rolagem)
                                </label>
                                {canEdit ? (
                                    <>
                                        <div className="mx-sep" />
                                        <div className="mx-pop-title">Opções da tabela (salvas no relatório)</div>
                                        <label className="mx-field">
                                            <span>Título</span>
                                            <input
                                                key={config.title ?? ""}
                                                defaultValue={config.title}
                                                placeholder="ex.: Faturas"
                                                // Grava ao sair do campo (gravar a cada tecla recarrega o visual e trava a digitação).
                                                onBlur={e => e.target.value !== (config.title ?? "") && props.onConfig({ title: e.target.value })}
                                                onKeyDown={e => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
                                            />
                                        </label>
                                        <label className="mx-field">
                                            <span>Linhas por página</span>
                                            <select value={config.pageSize} onChange={e => props.onConfig({ pageSize: Number(e.target.value) })}>
                                                {PAGE_SIZES.map(n => (
                                                    <option key={n} value={n}>
                                                        {n === 0 ? "Todas (rolagem)" : n}
                                                    </option>
                                                ))}
                                            </select>
                                        </label>
                                        {(
                                            [
                                                ["showSubtitle", "Subtítulo com total"],
                                                ["columnSearch", "Busca em cada coluna"],
                                                ["showCharts", "Gráficos"],
                                                ["expandable", "Linha expansível (▸ detalhe)"],
                                                ["showExport", "Botão exportar"]
                                            ] as [keyof MatrixConfig, string][]
                                        ).map(([k, l]) => (
                                            <label key={k} className="mx-check">
                                                <input
                                                    type="checkbox"
                                                    checked={k === "showCharts" || k === "columnSearch" ? config[k] !== false : !!config[k]}
                                                    onChange={e => props.onConfig({ [k]: e.target.checked } as Partial<MatrixConfig>)}
                                                />
                                                {l}
                                            </label>
                                        ))}
                                        {config.showExport && !exportOk ? (
                                            <div className="mx-hint">Download bloqueado neste ambiente: o administrador libera em "Permitir downloads de visuais personalizados".</div>
                                        ) : null}
                                    </>
                                ) : null}
                            </div>
                        ) : null}
                    </span>
                    {notes.length ? (
                        <span className="mx-popwrap" onClick={e => e.stopPropagation()}>
                            <button type="button" className={`mx-btn${notesOpen ? " on" : ""}`} title="Notas escritas nas células" onClick={() => setNotesOpen(o => !o)}>
                                ✎ {notes.length}
                            </button>
                            {notesOpen ? (
                                <div className="mx-pop mx-pop-right mx-notes" ref={flipRef}>
                                    <div className="mx-pop-title">Notas ({notes.length})</div>
                                    {notes.map(n => (
                                        <div key={n.key} className="mx-note-item">
                                            <b>{n.row}</b> <small>{n.col}</small>
                                            <p>{n.text}</p>
                                        </div>
                                    ))}
                                </div>
                            ) : null}
                        </span>
                    ) : null}
                    {config.showExport && props.showExportBtn !== false ? <ExportButton variant="mx" onExcel={() => exportAs("xlsx")} onPdf={() => exportAs("pdf")} /> : null}
                </div>
            </div>

            {ui.groupBar && !ui.tableOnly && display !== "table" && activeGroups.length ? (
                <div className="mx-groupbar" data-cfg="matrixUi">
                    <span className="mx-groupbar-label">Agrupado por</span>
                    {activeGroups.map((id, i) => (
                        <React.Fragment key={id}>
                            {i ? <span className="mx-groupbar-sep">›</span> : null}
                            <span className="mx-gchip">
                                {colsById.get(id)?.label}
                                <button type="button" title="Tirar este nível" onClick={() => applyGroupBy(activeGroups.filter(x => x !== id))}>
                                    ×
                                </button>
                            </span>
                        </React.Fragment>
                    ))}
                    {activeGroups.length < 5 ? (
                        <select className="mx-gadd" value="" onChange={e => e.target.value && applyGroupBy([...activeGroups, e.target.value])}>
                            <option value="">+ nível</option>
                            {levelChoices
                                .filter(c => !activeGroups.includes(c.id))
                                .map(c => (
                                    <option key={c.id} value={c.id}>
                                        {c.label}
                                    </option>
                                ))}
                        </select>
                    ) : null}
                    {groupBy ? (
                        <button type="button" className="mx-link" title="Voltar aos níveis do campo Linhas" onClick={() => applyGroupBy(null)}>
                            padrão
                        </button>
                    ) : null}
                    {activeGroups.length ? (
                        <button type="button" className="mx-link" title="Mostrar todas as linhas soltas, sem grupos" onClick={() => applyGroupBy([])}>
                            sem agrupar
                        </button>
                    ) : null}
                    {activeGroups.length ? (
                        <span className="mx-groupbar-right">
                            <button type="button" className="mx-link" onClick={() => setAllGroups(true)}>
                                ▾ Expandir tudo
                            </button>
                            <button type="button" className="mx-link" onClick={() => setAllGroups(false)}>
                                ▸ Recolher tudo
                            </button>
                        </span>
                    ) : null}
                </div>
            ) : null}

            {!props.viewsSlot && (config.views.length || (hasAdhoc && canEdit)) ? (
                <div className="mx-views">
                    <button type="button" className={`mx-pill${!viewId ? " active" : ""}`} onClick={() => setViewId("")}>
                        Todos <span>{data.rows.length}</span>
                    </button>
                    {config.views.map(v => (
                        <span key={v.id} className={`mx-pill${viewId === v.id ? " active" : ""}`} onClick={() => setViewId(viewId === v.id ? "" : v.id)}>
                            {v.name} <span>{viewCount(v)}</span>
                            {canEdit ? (
                                <button
                                    type="button"
                                    className="mx-pill-x"
                                    title="Excluir visão"
                                    onClick={e => {
                                        e.stopPropagation();
                                        if (viewId === v.id) setViewId("");
                                        props.onConfig({ views: config.views.filter(x => x.id !== v.id) });
                                    }}
                                >
                                    ×
                                </button>
                            ) : null}
                        </span>
                    ))}
                    {hasAdhoc && canEdit ? (
                        naming !== null ? (
                            <span className="mx-pill mx-naming" onClick={e => e.stopPropagation()}>
                                <input
                                    autoFocus
                                    value={naming}
                                    placeholder="Nome da visão"
                                    onChange={e => setNaming(e.target.value)}
                                    onKeyDown={e => {
                                        if (e.key === "Enter") saveView(naming);
                                        if (e.key === "Escape") setNaming(null);
                                    }}
                                />
                                <button type="button" onClick={() => saveView(naming)}>
                                    Salvar
                                </button>
                            </span>
                        ) : (
                            <button type="button" className="mx-pill mx-pill-add" onClick={() => setNaming("")}>
                                + Salvar filtro como visão
                            </button>
                        )
                    ) : null}
                </div>
            ) : null}

            {findOpen ? (
                <div className="mx-findbar" onClick={e => e.stopPropagation()}>
                    <span className="mx-search-icon">⌕</span>
                    <input
                        autoFocus
                        value={findText}
                        placeholder="Localizar (não esconde linhas)…"
                        onChange={e => {
                            setFindText(e.target.value);
                            setFindIdx(0);
                        }}
                        onKeyDown={e => {
                            if (e.key === "Enter") goFind(e.shiftKey ? -1 : 1);
                            if (e.key === "Escape") setFindOpen(false);
                        }}
                    />
                    <span className="mx-find-count">{findText.trim() ? (findMatches.length ? `${Math.min(findIdx, findMatches.length - 1) + 1} de ${findMatches.length}` : "nada encontrado") : ""}</span>
                    <button type="button" className="mx-btn" title="Anterior (Shift+Enter)" onClick={() => goFind(-1)} disabled={!findMatches.length}>
                        ↑
                    </button>
                    <button type="button" className="mx-btn" title="Próximo (Enter)" onClick={() => goFind(1)} disabled={!findMatches.length}>
                        ↓
                    </button>
                    <button
                        type="button"
                        className="mx-btn"
                        title="Fechar"
                        onClick={() => {
                            setFindOpen(false);
                            setFindText("");
                        }}
                    >
                        ×
                    </button>
                </div>
            ) : null}

            {formulaFn.error ? <div className="mx-error">Fórmula do filtro: {formulaFn.error}</div> : null}

            <div className={`mx-layout mx-layout-${chartsVisible ? chartLayout : "none"}${chartsVisible && chartsMin ? " mx-charts-min" : ""}`}>
                {chartsVisible ? (
                    <div className="mx-layout-charts">
                        <MatrixCharts
                            charts={chartDefs}
                            layout={chartLayout}
                            canEdit={canEdit}
                            rows={baseFiltered}
                            numericCols={numericCols}
                            dimCols={dimCols}
                            defaultValue={rankValue}
                            defaultBy={rankBy}
                            trendSeries={trendSeries}
                            format={formatTotal}
                            isPct={isPct}
                            withoutSums={withoutSums}
                            locale={locale}
                            pick={pick}
                            onPick={(colId, value) => setPick(pick && pick.colId === colId && pick.value === value ? null : { colId, value })}
                            onChange={charts => props.onConfig({ charts })}
                            onLayout={l => props.onConfig({ chartLayout: l })}
                            onApply={(charts, l) => props.onConfig({ charts, chartLayout: l })}
                            templates={config.chartTemplates ?? []}
                            onTemplates={list => props.onConfig({ chartTemplates: list })}
                            fullRows={fullSeries ? fullRowsFor(baseFiltered) : undefined}
                            fullSeries={fullSeries ?? undefined}
                            minimized={chartsMin}
                            editing={chartsEditing}
                            onState={st => {
                                if (st.chartsMinimized !== undefined) setChartsMinLocal(st.chartsMinimized);
                                if (st.chartsEditing !== undefined) setChartsEditLocal(st.chartsEditing);
                                props.onConfig(st);
                            }}
                        />
                        {pick ? (
                            <span className="mx-gchip mx-pickchip">
                                {colsById.get(pick.colId)?.label}: {pick.value}
                                <button type="button" title="Tirar filtro" onClick={() => setPick(null)}>
                                    ×
                                </button>
                            </span>
                        ) : null}
                    </div>
                ) : null}
                {showTable && !(chartsVisible && chartLayout === "charts" && !chartsMin) ? (
                    <div className="mx-layout-table">
                <div className="mx-card">
                    <div
                        className="mx-scroll"
                        ref={scrollRef}
                        onScroll={virtual ? e => setScrollTop((e.target as HTMLDivElement).scrollTop) : undefined}
                    >
                        <table
                            className="mx-table"
                            style={{ width: tableWidth, minWidth: "100%" }}
                            tabIndex={0}
                            onKeyDown={onGridKey}
                            aria-label="Tabela: use as setas para navegar e Ctrl+C para copiar"
                        >
                            <colgroup>
                                {hasLead ? <col style={{ width: lead }} /> : null}
                                {visibleCols.map(c => (
                                    <col key={c.id} style={{ width: widthOf(c) }} />
                                ))}
                            </colgroup>
                            <thead style={{ ["--mx-h1" as string]: `${headH}px`, ["--mx-h12" as string]: `${headH + (hasHeadGroups ? head2H : 0)}px` } as React.CSSProperties}>
                                <tr ref={headRowRef}>
                                    {hasLead ? <th className="mx-sticky mx-rownum-h" rowSpan={hasHeadGroups ? 2 : 1} style={{ left: 0 }}>{config.rowNumbers ? "#" : null}</th> : null}
                                    {visibleCols.map((c, i) => {
                                        if (hasHeadGroups && c.group) {
                                            if (i > 0 && visibleCols[i - 1].group === c.group) return null;
                                            let span = 1;
                                            while (i + span < visibleCols.length && visibleCols[i + span].group === c.group) span++;
                                            return (
                                                <th key={`g:${c.id}`} colSpan={span} className={`mx-th-group${span > 2 ? " mx-th-stick" : ""}`} style={{ ["--mx-first-w" as string]: `${lead + (visibleCols[0] && visibleCols[0].id !== c.id ? widthOf(visibleCols[0]) : 0)}px` } as React.CSSProperties}>
                                                    {props.onYearToggle && !editor && props.model.yearGroup && /^\d{4}$/.test(c.group) ? (
                                                        <span
                                                            className="mx-year-toggle"
                                                            role="button"
                                                            tabIndex={0}
                                                            title={props.model.collapsedYears?.includes(Number(c.group)) ? "Abrir os meses deste ano" : "Fechar os meses deste ano numa coluna"}
                                                            onClick={() => props.onYearToggle!(Number(c.group))}
                                                            onKeyDown={e => {
                                                                if (e.key === "Enter" || e.key === " ") props.onYearToggle!(Number(c.group));
                                                            }}
                                                        >
                                                            {props.model.collapsedYears?.includes(Number(c.group)) || props.model.yearGroup === "grouped" ? "▸ " : "▾ "}
                                                            {c.group}
                                                        </span>
                                                    ) : (
                                                        <span>{c.group}</span>
                                                    )}
                                                </th>
                                            );
                                        }
                                        return renderHeadCell(c, hasHeadGroups ? 2 : 1);
                                    })}
                                </tr>
                                {hasHeadGroups ? (
                                    <tr ref={headRow2Ref} className="mx-head-row2">
                                        {visibleCols.filter(c => c.group).map(c => renderHeadCell(c, 1))}
                                    </tr>
                                ) : null}
                                {config.columnSearch !== false && ui.colSearch && !ui.tableOnly && (colSearchOn || Object.values(colSearch).some(Boolean)) ? (
                                    <tr className="mx-search-row">
                                        {hasLead ? <th className="mx-sticky" style={{ left: 0 }} /> : null}
                                        {visibleCols.map(c => {
                                            const pinned = stickyLeft[c.id] !== undefined;
                                            return (
                                                <th key={c.id} className={pinned ? "mx-sticky" : ""} style={pinned ? { left: stickyLeft[c.id] } : undefined}>
                                                    <input
                                                        className={`mx-colsearch${colSearch[c.id] ? " on" : ""}`}
                                                        data-colsearch={c.id}
                                                        value={colSearch[c.id] ?? ""}
                                                        placeholder={c.kind === "number" ? ">1000" : "Buscar"}
                                                        title={c.kind === "number" ? "Número: parte do valor ou >, <, >=, <=, = (ex.: >1000, <0)" : "Mostra as linhas que contêm este texto"}
                                                        onChange={e => setColSearch(prev => ({ ...prev, [c.id]: e.target.value }))}
                                                    />
                                                </th>
                                            );
                                        })}
                                    </tr>
                                ) : null}
                                {config.showTotalRow && config.totalPos === "top" && sorted.length ? (
                                    <tr className="mx-total-top" title={editor ? "Clique para as opções de total" : undefined} onClick={editor ? e => { e.stopPropagation(); setTotalsOpen(true); } : undefined}>
                                        {hasLead ? <td className="mx-sticky" style={{ left: 0 }} /> : null}
                                        {visibleCols.map((c, i) => {
                                            const pinned = stickyLeft[c.id] !== undefined;
                                            const sum = sumOf(c, forTotal);
                                            const pctText = analysisOf(c, sorted, null);
                                            return (
                                                <td
                                                    key={c.id}
                                                    className={`mx-align-${alignOf(c)}${pinned ? " mx-sticky" : ""}${i > 0 && !pctText && sum !== null && sum < 0 && theme.negativeRed !== false ? " mx-neg" : ""}`}
                                                    style={pinned ? { left: stickyLeft[c.id] } : undefined}
                                                >
                                                    {i === 0 ? <span title={forTotal.length < sorted.length ? "Sem as linhas (=), que já são somas de outras" : undefined}>Total</span> : pctText ?? (sum !== null ? formatTotal(c, sum) : "")}
                                                </td>
                                            );
                                        })}
                                    </tr>
                                ) : null}
                            </thead>
                            <tbody>
                                {virtual && vStart > 0 ? (
                                    <tr className="mx-spacer" style={{ height: vStart * rowH }}>
                                        <td colSpan={colSpan} />
                                    </tr>
                                ) : null}
                                {renderItems.map((item, k) => {
                                    const ri = vStart + k;
                                    if (item.kind === "group" || item.kind === "gsub") {
                                        const isSub = item.kind === "gsub";
                                        const open = isSub ? true : isGroupOpen(item.key);
                                        const noNums = !isSub && open && config.subtotalPos === "bottom";
                                        return (
                                            <tr key={`${isSub ? "s" : "g"}:${item.key}`} className={`mx-group mx-group-d${item.depth}${isSub ? " mx-gsub" : ""}${isTotalName(item.value?.display) ? " mx-eq" : ""}`} onClick={() => !isSub && toggleGroup(item.key)}>
                                                {hasLead ? <td className="mx-sticky" style={{ left: 0 }} /> : null}
                                                <td
                                                    colSpan={groupSpan}
                                                    className={`mx-sticky mx-group-label${inSel(ri, 0) ? " mx-sel" : ""}${findCls(ri, 0)}`}
                                                    style={{ left: lead, paddingLeft: 10 + item.depth * 18 }}
                                                    title={item.value?.display || undefined}
                                                    onMouseDown={e => pickCell(ri, 0, e.shiftKey)}
                                                >
                                                    {isSub ? (
                                                        <span className="mx-gsub-label">Total {item.value?.display ?? ""}</span>
                                                    ) : (
                                                        <>
                                                            <span className="mx-group-caret">{open ? "▾" : "▸"}</span>
                                                            {renderGroupValue(item)}
                                                            <span className="mx-group-count">{item.rows.length}</span>
                                                        </>
                                                    )}
                                                </td>
                                                {visibleCols.slice(groupSpan).map((c, gk) => {
                                                    const sum = config.groupSubtotals === false || noNums ? null : sumOf(c, item.rows);
                                                    const pctText = config.groupSubtotals === false || noNums ? null : analysisOf(c, item.rows, item.depth);
                                                    const gci = groupSpan + gk;
                                                    return (
                                                        <td
                                                            key={c.id}
                                                            className={`mx-align-${alignOf(c)}${inSel(ri, gci) ? " mx-sel" : ""}${!pctText && sum !== null && sum < 0 && theme.negativeRed !== false ? " mx-neg" : ""}`}
                                                            style={cfgOf(c).heatmap && sum !== null ? { background: heatColor(c, sum / Math.max(1, item.rows.length)) } : undefined}
                                                            onMouseDown={e => pickCell(ri, gci, e.shiftKey)}
                                                        >
                                                            {pctText ?? (sum !== null ? formatTotal(c, sum) : "")}
                                                        </td>
                                                    );
                                                })}
                                            </tr>
                                        );
                                    }
                                    const r = item.row;
                                    const open = expanded.has(r.id);
                                    return (
                                        <React.Fragment key={r.id}>
                                            <tr
                                                className={`${item.solo ? `mx-group mx-solo mx-group-d${item.depth} ` : ""}${isTotalName(r.values[visibleCols[0]?.id]?.display) ? "mx-eq " : ""}${props.selectedIds.has(r.id) ? "mx-checked" : ""}${open ? " mx-open" : ""}${editor?.activeRowId === r.id ? " mx-active-row" : ""}${editor ? " mx-editable" : ""}`}
                                                style={rowStyleOf(r)}
                                                onClick={e => {
                                                    if (editor) editor.pickRow(r.id);
                                                    else if (r.row.selectionId) props.bridge.select(r.row, e.ctrlKey || e.metaKey);
                                                }}
                                                onContextMenu={e => {
                                                    e.preventDefault();
                                                    e.stopPropagation();
                                                    props.bridge.contextMenu(r.row, e.clientX, e.clientY, null);
                                                }}
                                            >
                                                {hasLead ? (
                                                    <td className="mx-sticky mx-exp" style={{ left: 0 }}>
                                                        {config.rowNumbers ? <span className="mx-rownum">{rowNo.get(r.id)}</span> : null}
                                                        {config.expandable ? (
                                                        <button
                                                            type="button"
                                                            onClick={e => {
                                                                e.stopPropagation();
                                                                setExpanded(prev => {
                                                                    const n = new Set(prev);
                                                                    if (n.has(r.id)) n.delete(r.id);
                                                                    else n.add(r.id);
                                                                    return n;
                                                                });
                                                            }}
                                                        >
                                                            {open ? "▾" : "▸"}
                                                        </button>
                                                        ) : null}
                                                    </td>
                                                ) : null}
                                                {visibleCols.map((c, ci) => {
                                                    const pinned = stickyLeft[c.id] !== undefined;
                                                    const v = r.values[c.id];
                                                    const style = cellStyle(c, r);
                                                    const indent = ci === 0 && (item.depth || item.solo) ? { paddingLeft: 10 + item.depth * 18 + (item.solo ? 14 : 0) } : undefined;
                                                    return (
                                                        <td
                                                            key={c.id}
                                                            className={`mx-align-${alignOf(c)}${pinned ? " mx-sticky" : ""}${c.source === "level" && c.level === 0 && !activeGroups.length ? " mx-primary" : ""}${repeatsAbove(ri, c) ? " mx-repeat" : ""}${v?.note ? " mx-has-note" : ""}${editor?.activeCell && c.model && editor.activeCell.rowId === r.id && editor.activeCell.colId === c.model.id ? " mx-active-cell" : ""}${inSel(ri, ci) ? " mx-sel" : ""}${findCls(ri, ci)}${isOutlier(c, r) ? " mx-outlier" : ""}`}
                                                            style={{ ...(pinned ? { left: stickyLeft[c.id] } : {}), ...indent, ...style }}
                                                            title={v?.note ? `Nota: ${v.note}` : c.kind === "text" && v?.display ? v.display : undefined}
                                                            onMouseDown={e => pickCell(ri, ci, e.shiftKey)}
                                                            onClick={
                                                                c.model && c.model.valueSourceIndex >= 0
                                                                    ? e => {
                                                                          e.stopPropagation();
                                                                          // Editor: abre observação / cor / trocar valor da célula.
                                                                          if (editor) editor.pickCell(r.id, c.model!.id);
                                                                          // Relatório: conta + período + medida (alvo do drill-through).
                                                                          else props.bridge.selectCell(r.row, c.model!, e.ctrlKey || e.metaKey);
                                                                      }
                                                                    : undefined
                                                            }
                                                            onContextMenu={
                                                                c.model
                                                                    ? e => {
                                                                          e.preventDefault();
                                                                          e.stopPropagation();
                                                                          props.bridge.contextMenu(r.row, e.clientX, e.clientY, c.model);
                                                                      }
                                                                    : undefined
                                                            }
                                                            onMouseMove={
                                                                c.model
                                                                    ? e => {
                                                                          const mi = model.columns.indexOf(c.model!);
                                                                          props.bridge.showTooltip(r.row, c.model!, r.row.cells[mi] ?? null, e.clientX, e.clientY);
                                                                      }
                                                                    : undefined
                                                            }
                                                            onMouseLeave={c.model ? () => props.bridge.hideTooltip() : undefined}
                                                        >
                                                            {v?.note ? <span className="fs-note-mark" /> : null}
                                                            {renderValue(c, r)}
                                                        </td>
                                                    );
                                                })}
                                            </tr>
                                            {open ? (
                                                <tr className="mx-detail-row">
                                                    <td colSpan={colSpan}>
                                                        <div className="mx-detail-pin" style={{ width: Math.max(240, viewW - 28) }}>
                                                            {renderDetail(r)}
                                                        </div>
                                                    </td>
                                                </tr>
                                            ) : null}
                                        </React.Fragment>
                                    );
                                })}
                                {virtual && vEnd < pageItems.length ? (
                                    <tr className="mx-spacer" style={{ height: (pageItems.length - vEnd) * rowH }}>
                                        <td colSpan={colSpan} />
                                    </tr>
                                ) : null}
                                {!pageItems.length ? (
                                    <tr>
                                        <td colSpan={colSpan} className="mx-none">
                                            {data.rows.length ? (
                                                "Nenhuma linha com esses filtros."
                                            ) : (
                                                <>
                                                    <b>O Power BI não enviou nenhuma linha.</b>
                                                    <br />
                                                    Confira se a medida tem valor no primeiro nível de Linhas (teste numa matriz nativa só com esse campo). Para uma lista de
                                                    lançamentos, coloque Documento, Histórico, Data etc. em <b>Colunas de detalhe</b>.
                                                </>
                                            )}
                                        </td>
                                    </tr>
                                ) : null}
                            </tbody>
                            {config.showTotalRow && config.totalPos !== "top" && sorted.length ? (
                                <tfoot>
                                    <tr className="mx-total-bottom" title={editor ? "Clique para as opções de total" : undefined} onClick={editor ? e => { e.stopPropagation(); setTotalsOpen(true); } : undefined}>
                                        {hasLead ? <td className="mx-sticky" style={{ left: 0 }} /> : null}
                                        {visibleCols.map((c, i) => {
                                            const pinned = stickyLeft[c.id] !== undefined;
                                            const sum = sumOf(c, forTotal);
                                            const pctText = analysisOf(c, sorted, null);
                                            return (
                                                <td
                                                    key={c.id}
                                                    className={`mx-align-${alignOf(c)}${pinned ? " mx-sticky" : ""}${i > 0 && !pctText && sum !== null && sum < 0 && theme.negativeRed !== false ? " mx-neg" : ""}`}
                                                    style={pinned ? { left: stickyLeft[c.id] } : undefined}
                                                >
                                                    {i === 0 ? <span title={forTotal.length < sorted.length ? "Sem as linhas (=), que já são somas de outras" : undefined}>Total</span> : pctText ?? (sum !== null ? formatTotal(c, sum) : "")}
                                                </td>
                                            );
                                        })}
                                    </tr>
                                </tfoot>
                            ) : null}
                        </table>
                    </div>
                    <div className="mx-foot" data-cfg="matrixUi">
                        {selStats ? (
                            <span className="mx-selstats" title="Células numéricas selecionadas">
                                Soma <b>{fmtStat(selStats.sum)}</b> · Média <b>{fmtStat(selStats.avg)}</b> · Contagem <b>{selStats.count}</b> · Mín <b>{fmtStat(selStats.min)}</b> · Máx{" "}
                                <b>{fmtStat(selStats.max)}</b>
                            </span>
                        ) : null}
                        <span>
                            {sorted.length
                                ? pageSize > 0
                                    ? activeGroups.length
                                        ? `Itens ${safePage * pageSize + 1}–${Math.min(items.length, (safePage + 1) * pageSize)} de ${items.length.toLocaleString(locale)} na tela · ${topGroups.toLocaleString(locale)} ${topGroups === 1 ? "grupo" : "grupos"} · ${sorted.length.toLocaleString(locale)} linhas`
                                        : `Mostrando ${safePage * pageSize + 1}–${Math.min(items.length, (safePage + 1) * pageSize)} de ${sorted.length.toLocaleString(locale)} linhas`
                                    : activeGroups.length
                                      ? `${topGroups.toLocaleString(locale)} ${topGroups === 1 ? "grupo" : "grupos"} · ${sorted.length.toLocaleString(locale)} linhas`
                                      : `${sorted.length.toLocaleString(locale)} linhas`
                                : "0 linhas"}
                        </span>
                        <span className="mx-foot-right">
                            <label className="mx-pagesize">
                                Linhas
                                <select
                                    value={pageSize}
                                    onChange={e => {
                                        const n = Number(e.target.value);
                                        setPageSize(n);
                                        if (canEdit) props.onConfig({ pageSize: n });
                                    }}
                                >
                                    {(PAGE_SIZES.includes(pageSize) ? PAGE_SIZES : [pageSize, ...PAGE_SIZES]).map(n => (
                                        <option key={n} value={n}>
                                            {n === 0 ? "Todas" : n}
                                        </option>
                                    ))}
                                </select>
                            </label>
                            {pages > 1 ? (
                                <span className="mx-pages">
                                    <button type="button" disabled={safePage === 0} onClick={() => setPage(safePage - 1)}>
                                        ‹
                                    </button>
                                    {pageList(safePage, pages).map((p, i) =>
                                        p < 0 ? (
                                            <span key={`e${i}`} className="mx-ellipsis">
                                                …
                                            </span>
                                        ) : (
                                            <button key={p} type="button" className={p === safePage ? "active" : ""} onClick={() => setPage(p)}>
                                                {p + 1}
                                            </button>
                                        )
                                    )}
                                    <button type="button" disabled={safePage >= pages - 1} onClick={() => setPage(safePage + 1)}>
                                        ›
                                    </button>
                                </span>
                            ) : null}
                        </span>
                    </div>
                </div>
                    </div>
                ) : null}
            </div>

            {fieldsOpen
                ? (() => {
                      const pos = new Map((colOrder ?? []).map((id, i) => [id, i]));
                      const ordered = data.columns
                          .map((c, i) => ({ c, i }))
                          .sort((a, b) => (pos.get(a.c.id) ?? 1e6 + a.i) - (pos.get(b.c.id) ?? 1e6 + b.i))
                          .map(x => x.c);
                      const persistOrder = (ids: string[]): void => {
                          setColOrder(ids);
                          if (canEdit) props.onConfig({ columnOrder: ids });
                      };
                      const moveTo = (from: string, to: string, after: boolean): void => {
                          const ids = ordered.map(c => c.id).filter(id => id !== from);
                          const at = ids.indexOf(to);
                          ids.splice(at < 0 ? ids.length : at + (after ? 1 : 0), 0, from);
                          persistOrder(ids);
                      };
                      const step = (id: string, dir: -1 | 1, list: string[]): void => {
                          const i = list.indexOf(id);
                          const j = i + dir;
                          if (i < 0 || j < 0 || j >= list.length) return;
                          moveTo(id, list[j], dir > 0);
                      };
                      const groups = activeGroups;
                      const dims = ordered.filter(c => c.kind !== "number" && !groups.includes(c.id));
                      const vals = ordered.filter(c => c.kind === "number");
                      const onDropZone = (zone: "groups" | "dims" | "values", targetId?: string, after?: boolean) => (e: React.DragEvent): void => {
                          e.preventDefault();
                          e.stopPropagation();
                          const d = dragField.current;
                          dragField.current = null;
                          if (!d) return;
                          if (zone === "groups") {
                              if (!colsById.get(d.id) || colsById.get(d.id)!.kind === "number") return;
                              const rest = groups.filter(x => x !== d.id);
                              const at = targetId ? rest.indexOf(targetId) + (after ? 1 : 0) : rest.length;
                              rest.splice(Math.max(0, at), 0, d.id);
                              applyGroupBy(rest);
                              return;
                          }
                          if (d.zone === "groups") applyGroupBy(groups.filter(x => x !== d.id));
                          if (targetId && targetId !== d.id) moveTo(d.id, targetId, !!after);
                      };
                      const item = (c: TCol, zone: "groups" | "dims" | "values", list: string[]): React.ReactNode => (
                          <div
                              key={c.id}
                              className={`mx-field-item${hiddenOf(c) && zone !== "groups" ? " off" : ""}`}
                              draggable
                              onDragStart={e => {
                                  dragField.current = { id: c.id, zone };
                                  e.dataTransfer.effectAllowed = "move";
                              }}
                              onDragOver={e => e.preventDefault()}
                              onDrop={e => {
                                  const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
                                  onDropZone(zone, c.id, e.clientY > r.top + r.height / 2)(e);
                              }}
                          >
                              <span className="mx-field-grip" aria-hidden="true">⋮⋮</span>
                              {zone === "groups" ? (
                                  <span className="mx-field-lvl">{list.indexOf(c.id) + 1}</span>
                              ) : (
                                  <input type="checkbox" checked={!hiddenOf(c)} title={hiddenOf(c) ? "Mostrar" : "Esconder"} onChange={e => setHidden(c.id, !e.target.checked)} />
                              )}
                              <span className="mx-field-name" title={c.label}>
                                  {c.group ? <small>{c.group} · </small> : null}
                                  {c.label}
                              </span>
                              <span className="mx-type-icon">{TYPE_ICON[c.kind] ?? ""}</span>
                              <button type="button" className="mx-field-mv" title="Subir" disabled={list.indexOf(c.id) <= 0} onClick={() => (zone === "groups" ? applyGroupBy(moveIn(list, c.id, -1)) : step(c.id, -1, list))}>
                                  ↑
                              </button>
                              <button
                                  type="button"
                                  className="mx-field-mv"
                                  title="Descer"
                                  disabled={list.indexOf(c.id) >= list.length - 1}
                                  onClick={() => (zone === "groups" ? applyGroupBy(moveIn(list, c.id, 1)) : step(c.id, 1, list))}
                              >
                                  ↓
                              </button>
                              {zone === "groups" ? (
                                  <button type="button" className="mx-field-mv" title="Tirar do agrupamento" onClick={() => applyGroupBy(groups.filter(x => x !== c.id))}>
                                      ×
                                  </button>
                              ) : null}
                          </div>
                      );
                      return (
                          <div className="mx-fields" onClick={e => e.stopPropagation()} role="dialog" aria-label="Campos">
                              <div className="mx-fields-head">
                                  <b>Campos</b>
                                  <button type="button" className="mx-fields-x" title="Fechar" onClick={() => setFieldsOpen(false)}>
                                      ×
                                  </button>
                              </div>
                              <div className="mx-fields-hint">Arraste para mudar a ordem ou leve uma coluna de texto para Linhas para agrupar.</div>
                              <div className="mx-fields-body">
                                  <div className="mx-fields-zone mx-zone-groups" onDragOver={e => e.preventDefault()} onDrop={onDropZone("groups")}>
                                      <div className="mx-fields-title">
                                          ☷ Linhas <span>(agrupar por)</span>
                                      </div>
                                      {display === "table" ? (
                                          <div className="mx-fields-empty">
                                              Na Tabela as linhas ficam soltas.{" "}
                                              <button type="button" className="mx-link" onClick={() => applyGroupBy(groups.length ? groups : null)}>
                                                  Usar Matriz
                                              </button>
                                          </div>
                                      ) : (
                                          <>
                                              {display === "stepped" ? <div className="mx-fields-empty">Em Degraus todas as colunas de texto viram níveis.</div> : null}
                                              {groups.map(id => (colsById.get(id) ? item(colsById.get(id)!, "groups", groups) : null))}
                                              {!groups.length ? <div className="mx-fields-empty">Solte aqui uma coluna para agrupar.</div> : null}
                                              {dims.length && display === "matrix" ? (
                                                  <select className="mx-gadd" value="" onChange={e => e.target.value && applyGroupBy([...groups, e.target.value])}>
                                                      <option value="">+ nível</option>
                                                      {dims.map(c => (
                                                          <option key={c.id} value={c.id}>
                                                              {c.label}
                                                          </option>
                                                      ))}
                                                  </select>
                                              ) : null}
                                              {groupBy && display === "matrix" ? (
                                                  <button type="button" className="mx-link" title="Voltar aos níveis do campo Linhas" onClick={() => applyGroupBy(null)}>
                                                      padrão
                                                  </button>
                                              ) : null}
                                          </>
                                      )}
                                  </div>
                                  <div className="mx-fields-zone" onDragOver={e => e.preventDefault()} onDrop={onDropZone("dims")}>
                                      <div className="mx-fields-title">
                                          ▥ Colunas <span>({dims.filter(c => !hiddenOf(c)).length} de {dims.length})</span>
                                      </div>
                                      {dims.map(c => item(c, "dims", dims.map(x => x.id)))}
                                  </div>
                                  <div className="mx-fields-zone" onDragOver={e => e.preventDefault()} onDrop={onDropZone("values")}>
                                      <div className="mx-fields-title">
                                          Σ Valores <span>({vals.filter(c => !hiddenOf(c)).length} de {vals.length})</span>
                                      </div>
                                      {vals.map(c => item(c, "values", vals.map(x => x.id)))}
                                  </div>
                              </div>
                              <div className="mx-fields-foot">
                                  <button type="button" className="mx-link" onClick={() => data.columns.forEach(c => hiddenOf(c) && setHidden(c.id, false))}>
                                      Mostrar todas
                                  </button>
                                  <button type="button" className="mx-link mx-reset" onClick={resetView} title="Larguras, ordem, filtros, ordenação, escala e Top N voltam ao padrão">
                                      ↺ Restaurar padrão
                                  </button>
                              </div>
                          </div>
                      );
                  })()
                : null}

            {colMenu ? (
                <div className="mx-pop mx-colmenu" style={{ left: colMenu.x, top: colMenu.y }} onClick={e => e.stopPropagation()}>
                    {(() => {
                        const c = colsById.get(colMenu.id);
                        if (!c) return null;
                        const item = (label: string, fn: () => void): React.ReactNode => (
                            <button
                                key={label}
                                type="button"
                                onClick={() => {
                                    setColMenu(null);
                                    fn();
                                }}
                            >
                                {label}
                            </button>
                        );
                        return (
                            <>
                                <div className="mx-pop-title">
                                    <span className="mx-type-icon">{TYPE_ICON[c.kind]}</span> {c.label}
                                </div>
                                {canEdit ? (
                                    renameText !== null ? (
                                        <div className="mx-rename">
                                            <input
                                                autoFocus
                                                className="mx-input"
                                                value={renameText}
                                                placeholder={c.model?.label ?? c.label}
                                                onChange={e => setRenameText(e.target.value)}
                                                onKeyDown={e => {
                                                    if (e.key === "Enter") {
                                                        patchColumn(c.id, { label: renameText.trim() || undefined });
                                                        setRenameText(null);
                                                        setColMenu(null);
                                                    } else if (e.key === "Escape") setRenameText(null);
                                                }}
                                            />
                                            <button
                                                type="button"
                                                className="mx-btn"
                                                onClick={() => {
                                                    patchColumn(c.id, { label: renameText.trim() || undefined });
                                                    setRenameText(null);
                                                    setColMenu(null);
                                                }}
                                            >
                                                OK
                                            </button>
                                        </div>
                                    ) : (
                                        <button type="button" onClick={() => setRenameText(c.cfg.label ?? c.label)}>
                                            ✎ Renomear
                                        </button>
                                    )
                                ) : null}
                                {canEdit ? (
                                    iconPickOpen ? (
                                        <IconPicker
                                            value={c.cfg.icon}
                                            onChange={icon => {
                                                patchColumn(c.id, { icon });
                                                setIconPickOpen(false);
                                                setColMenu(null);
                                            }}
                                        />
                                    ) : (
                                        <button type="button" onClick={() => setIconPickOpen(true)}>
                                            ◇ Ícone no cabeçalho{c.cfg.icon ? " (trocar)" : ""}
                                        </button>
                                    )
                                ) : null}
                                {item("↑ Ordenar crescente", () => setSort({ id: c.id, dir: "asc" }))}
                                {item("↓ Ordenar decrescente", () => setSort({ id: c.id, dir: "desc" }))}
                                {sort?.id === c.id ? item("✕ Tirar ordenação", () => { setSort(null); setSort2(null); }) : null}
                                <div className="mx-sep" />
                                {item("⚲ Filtrar esta coluna…", () => setFilterOpen({ columnId: c.id }))}
                                {config.columnSearch !== false && ui.colSearch
                                    ? item("⌕ Buscar nesta coluna", () => {
                                          setColSearchOn(true);
                                          window.setTimeout(() => {
                                              const el = rootRef.current?.querySelector<HTMLInputElement>(`[data-colsearch="${CSS.escape(c.id)}"]`);
                                              el?.focus();
                                          }, 30);
                                      })
                                    : null}
                                {colSearchOn && !Object.values(colSearch).some(Boolean) ? item("⌕ Esconder a busca por coluna", () => setColSearchOn(false)) : null}
                                {c.kind !== "number" && !activeGroups.includes(c.id)
                                    ? item("☷ Agrupar por esta coluna", () => applyGroupBy([...activeGroups, c.id]))
                                    : null}
                                {activeGroups.includes(c.id) ? item("☷ Tirar do agrupamento", () => applyGroupBy(activeGroups.filter(x => x !== c.id))) : null}
                                {c.kind === "number" ? item(cfgOf(c).heatmap ? "▦ Tirar mapa de calor" : "▦ Mapa de calor", () => toggleCfg(c.id, "heatmap")) : null}
                                {c.kind === "number" ? item(cfgOf(c).icons ? "▲ Tirar ícones" : "▲ Ícones ▲ ▼", () => toggleCfg(c.id, "icons")) : null}
                                {c.kind === "number" ? item(cfgOf(c).outliers ? "◆ Tirar destaque fora do padrão" : "◆ Destacar fora do padrão", () => toggleCfg(c.id, "outliers")) : null}
                                {c.kind === "number" && c.source === "data" ? (
                                    <>
                                        <div className="mx-sep" />
                                        <div className="mx-pop-title">Mostrar esta coluna como</div>
                                        {([
                                            [undefined, "Valor"],
                                            ["pctCol", "% da coluna"],
                                            ["pctGroup", "% do grupo"],
                                            ["running", "Acumulado (na ordem da tela)"],
                                            ["rank", "Ranking (1º = maior)"]
                                        ] as [MatrixColumnConfig["calc"], string][]).map(([k, l]) =>
                                            item(`${cfgOf(c).calc === k ? "● " : "○ "}${l}`, () => setCalc(c.id, k))
                                        )}
                                    </>
                                ) : null}
                                {props.drill?.columns?.canDown && props.onDrillInto && c.model && c.source === "data" && !c.model.derived && (c.model.matrixNodes?.length || c.model.matrixNode)
                                    ? (
                                          <>
                                              <div className="mx-sep" />
                                              {item(`↓ Detalhar ${c.group || c.label} (drill down)`, () => props.onDrillInto?.(c.model as ColumnModel))}
                                          </>
                                      )
                                    : null}
                                <div className="mx-sep" />
                                {canEdit ? item(c.cfg.pinned ? "Desafixar" : "Fixar à esquerda", () => patchColumn(c.id, { pinned: c.cfg.pinned ? undefined : true })) : null}
                                {item("↔ Ajustar largura ao conteúdo", () => {
                                    const w = fitWidth(c);
                                    setLocalWidths(prev => ({ ...prev, [c.id]: w }));
                                    if (canEdit) patchColumn(c.id, { width: w });
                                })}
                                {item("Ocultar coluna", () => setHidden(c.id, true))}
                                {canEdit ? (
                                    <>
                                        <div className="mx-sep" />
                                        {item("✎ Personalizar coluna…", () => setSettingsCol(c.id))}
                                    </>
                                ) : null}
                            </>
                        );
                    })()}
                </div>
            ) : null}

            {filterOpen ? (
                <MatrixFilterBuilder
                    columns={data.columns}
                    rows={data.rows}
                    value={filter}
                    formula={formula}
                    focusColumnId={filterOpen.columnId}
                    locale={locale}
                    onCancel={() => setFilterOpen(null)}
                    onApply={(g, f) => {
                        setFilter(countConditions(g) ? g : undefined);
                        setFormula(f);
                        setFilterOpen(null);
                    }}
                />
            ) : null}

            {settingsCol && colsById.get(settingsCol) ? (
                <MatrixColumnSettings
                    column={colsById.get(settingsCol)!}
                    rows={data.rows}
                    columns={data.columns}
                    onPatch={patch => patchColumn(settingsCol, patch)}
                    onClose={() => setSettingsCol(null)}
                />
            ) : null}
        </div>
    );
};

/** Move um id uma posição para cima (-1) ou para baixo (1) na lista. */
function moveIn(list: string[], id: string, dir: -1 | 1): string[] {
    const i = list.indexOf(id);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= list.length) return list;
    const out = list.slice();
    [out[i], out[j]] = [out[j], out[i]];
    return out;
}

function pageList(cur: number, total: number): number[] {
    if (total <= 7) return Array.from({ length: total }, (_, i) => i);
    const out: number[] = [0];
    const from = Math.max(1, cur - 1);
    const to = Math.min(total - 2, cur + 1);
    if (from > 1) out.push(-1);
    for (let i = from; i <= to; i++) out.push(i);
    if (to < total - 2) out.push(-2);
    out.push(total - 1);
    return out;
}

/** Busca de uma coluna: texto "contém"; em números aceita >, <, >=, <=, =. */
function columnSearchTest(col: TCol, q: string): (r: TRow) => boolean {
    const m = /^(>=|<=|>|<|=)\s*(-?[\d.,]+)$/.exec(q);
    if (col.kind === "number" && m) {
        const raw = m[2];
        const n = /,/.test(raw) ? Number(raw.replace(/\./g, "").replace(",", ".")) : Number(raw);
        return r => {
            const v = r.values[col.id]?.num;
            if (v === null || v === undefined || isNaN(n)) return false;
            switch (m[1]) {
                case ">":
                    return v > n;
                case "<":
                    return v < n;
                case ">=":
                    return v >= n;
                case "<=":
                    return v <= n;
                default:
                    return Math.abs(v - n) < 1e-9;
            }
        };
    }
    const t = q.toLowerCase();
    return r => (r.values[col.id]?.display ?? "").toLowerCase().includes(t);
}
