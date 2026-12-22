/**
 * Tela de edição (Studio), no estilo Excel:
 * - barra fx em cima da tabela; clique numa linha para referenciá-la;
 * - botão direito na linha / cabeçalho para inserir, ocultar e excluir;
 * - seletor de níveis (ex.: só contas Macro);
 * - painel da direita só com as propriedades do item selecionado.
 */

import { describeAlert } from "../engine/insights";
import { copyText as copyToClipboard } from "./ExportButton";
import * as React from "react";
import { HexField } from "./HexField";
import { isTotalLabel } from "../engine/matrixProcessor";
import {
    CalculatedColumnDefinition,
    DEFAULT_THEME,
    ColumnModel,
    BorderStyle,
    BarAppearance,
    FrameAppearance,
    SettingCard,
    SettingKind,
    SettingSlice,
    FONT_FAMILIES,
    FinancialSpec,
    HorizontalLines,
    ThemeStyle,
    MicroChartConfig,
    MicroChartType,
    ProcessedModel,
    ProcessedRow,
    RowDefinition,
    RowStyle,
    RowStylePreset,
    Adjustment,
    AdjustmentKind,
    CellPaint,
    AnalysisOptions,
    ColumnOrder,
    OpenState,
    SignFlipMode,
    StatementType,
    TotalsPatch,
    AlertRule,
    SIMULATIONS,
    SimulationId
} from "../types/financialTypes";
import { FORMAT_OPTIONS, formatKey } from "../engine/formatter";
import { PT_FUNCTION_NAMES, SUPPORTED_FUNCTIONS, collectReferences, validateFormula } from "../engine/formulaParser";
import { cloneSpec, newId, nextCode, normalizeBar, normalizeFrame, normalizeSpec, serializeSpec } from "../engine/specStore";
import { FinancialGrid } from "./FinancialGrid";
import { barClassName, withTransparency } from "../engine/appearance";

type PanelTab = "sel" | "style" | "opts" | "calc";
/** Nomes dos cartões do painel de formatação, como aparecem na aba Opções. */
const CARD_NAMES: Record<string, string> = {
    editor: "Botão Editar e diagnóstico",
    layout: "Tabela e período",
    buttons: "Botões que aparecem na barra",
    totals: "Total e Média",
    analysis: "Análises AV / AH / YoY",
    scenarios: "Real × Orçado × Ano anterior",
    matrixLook: "Números da Matriz",
    matrixUi: "Barra e cabeçalho da Matriz",
    subTotals: "Subtotais vindos do Power BI"
};
const CARD_HINTS: Record<string, string> = {
    layout: "tipo, abertura, filtro",
    buttons: "mostrar ou esconder",
    totals: "onde ficam",
    analysis: "base, casas, acumulado",
    scenarios: "medidas",
    subTotals: "consulta"
};
const LOOK_CODE = "THR-ESTILO:";

type Selection = { type: "row"; id: string } | { type: "column"; id: string } | { type: "cell"; rowId: string; colId: string } | null;

/** Ligação entre a tabela nova da Matriz e o painel de propriedades do editor. */
export interface MatrixEditorApi {
    pickRow: (rowId: string) => void;
    pickCell: (rowId: string, colId: string) => void;
    activeRowId?: string;
    activeCell?: { rowId: string; colId: string };
}

export interface StudioEditorProps {
    /** Cor e formato da barra no painel de formatação (o "Do painel" da Aparência). */
    panelBar?: { color: string; shape: string };
    /** Painel de formatação em abas (estilo Deneb) e como gravar uma opção. */
    settings?: SettingCard[];
    onSetting?: (objectName: string, name: string, kind: SettingKind, value: string | number | boolean) => void;
    draft: FinancialSpec;
    /** Cenário em edição (vazio = Base) e na prévia. */
    simulation?: SimulationId;
    onSimulation?: (s?: SimulationId) => void;
    model: ProcessedModel;
    dirty: boolean;
    /** O modelo salvo não pôde ser lido. */
    specError?: string;
    statementType: StatementType;
    onStatementTypeChange: (type: StatementType) => void;
    columnOrder: ColumnOrder;
    onColumnOrderChange: (order: ColumnOrder) => void;
    openState: OpenState;
    onOpenStateChange: (state: OpenState) => void;
    analysis: AnalysisOptions;
    onAnalysisChange: (patch: Partial<AnalysisOptions>) => void;
    showRowTotal: boolean;
    showColumnTotal: boolean;
    showAverageColumn?: boolean;
    onTotals: (patch: TotalsPatch) => void;
    onChange: (next: FinancialSpec) => void;
    canUndo: boolean;
    canRedo: boolean;
    onUndo: () => void;
    onRedo: () => void;
    onSave: () => void;
    onDiscard: () => void;
    onClose: () => void;
    /** Matriz simples (formato tabela): a edição acontece na própria tabela. */
    matrixEditor?: (api: MatrixEditorApi) => React.ReactNode;
    /** Balanço: prévia lado a lado; clicar numa conta abre as propriedades dela. */
    balancePreview?: (onPick: (rowId: string) => void) => React.ReactNode;
}

interface Suggestion {
    label: string;
    insert: string;
    hint: string;
    replaceFrom: number;
}

interface MenuItem {
    label: string;
    action?: () => void;
    danger?: boolean;
    separator?: boolean;
    disabled?: boolean;
}

const PRESETS: { key: RowStylePreset; label: string }[] = [
    { key: "normal", label: "Normal" },
    { key: "subtotal", label: "Subtotal" },
    { key: "kpi", label: "Destaque" },
    { key: "total", label: "Total" },
    { key: "section", label: "Seção" }
];

const FUNCTION_HINTS: Record<string, string> = {
    SUM: "SUM([R1]:[R5])",
    AVERAGE: "AVERAGE([R1]:[R5])",
    MIN: "MIN(a, b, ...)",
    MAX: "MAX(a, b, ...)",
    ABS: "ABS(valor)",
    ROUND: "ROUND(valor, casas)",
    IF: "IF(condição, verdadeiro, falso)",
    DIVIDE: "DIVIDE(num, den, alternativo)",
    IFERROR: "IFERROR(valor, alternativo)",
    AND: "AND(cond1, cond2)",
    OR: "OR(cond1, cond2)",
    NOT: "NOT(cond)",
    PREV: "PREV([Saldo Final], [Saldo Inicial])"
};

/** Texto para busca: minúsculo e sem acento. */
function normText(t: string): string {
    return t
        .toLowerCase()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .trim();
}

function moveItem<T>(arr: T[], from: number, to: number): T[] {
    const copy = arr.slice();
    const [item] = copy.splice(from, 1);
    copy.splice(Math.max(0, Math.min(copy.length, to)), 0, item);
    return copy;
}

function copyText(text: string, fallbackEl: HTMLTextAreaElement | null): Promise<boolean> {
    const legacy = (): boolean => {
        if (!fallbackEl) return false;
        fallbackEl.focus();
        fallbackEl.select();
        try {
            return document.execCommand("copy");
        } catch {
            return false;
        }
    };
    if (navigator.clipboard && navigator.clipboard.writeText) {
        return navigator.clipboard.writeText(text).then(
            () => true,
            () => legacy()
        );
    }
    return Promise.resolve(legacy());
}

// ---------------------------------------------------------------------------
// Pequenos componentes
// ---------------------------------------------------------------------------

const Prop: React.FC<{ label: string; children: React.ReactNode }> = ({ label, children }) => (
    <div className="fs-prop">
        <div className="fs-prop-label">{label}</div>
        <div className="fs-prop-value">{children}</div>
    </div>
);

const ColorInput: React.FC<{ value?: string; fallback: string; onChange: (v: string | undefined) => void; title: string }> = ({
    value,
    fallback,
    onChange,
    title
}) => (
    <span className="fs-color">
        <input type="color" title={title} value={value || fallback} onChange={e => onChange(e.target.value)} />
        <HexField value={value || fallback} onChange={onChange} />
        {value ? (
            <button type="button" className="fs-link" onClick={() => onChange(undefined)}>
                limpar
            </button>
        ) : null}
    </span>
);

const ConfirmModal: React.FC<{
    title: string;
    body: string;
    confirmLabel: string;
    onConfirm: () => void;
    onCancel: () => void;
}> = ({ title, body, confirmLabel, onConfirm, onCancel }) => (
    <div className="fs-modal-backdrop" role="dialog" aria-modal="true">
        <div className="fs-modal">
            <div className="fs-modal-header">
                <h5>{title}</h5>
                <button type="button" className="btn-close" aria-label="Fechar" onClick={onCancel}>
                    ×
                </button>
            </div>
            <div className="fs-modal-body">{body}</div>
            <div className="fs-modal-footer">
                <button type="button" className="btn btn-outline-secondary btn-sm" onClick={onCancel}>
                    Cancelar
                </button>
                <button type="button" className="btn btn-primary btn-sm" onClick={onConfirm}>
                    {confirmLabel}
                </button>
            </div>
        </div>
    </div>
);

// ---------------------------------------------------------------------------
// Studio
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// Aparência: amostras visuais da barra e do fundo
// ---------------------------------------------------------------------------

/** Miniatura da barra de botões (mesmas classes da barra de verdade). */
const BarSample: React.FC<{ cls: string; full?: boolean }> = ({ cls, full }) => (
    <div className={`fs-ap-sample ${cls}`} aria-hidden="true">
        <div className="fs-period">
            {full ? <span className="fs-period-label">ANO</span> : null}
            <div className="fs-months">
                <span className="fs-month active">2026</span>
                <span className="fs-month">Todos</span>
            </div>
        </div>
        {full ? (
            <div className="fs-period">
                <div className="fs-months">
                    <span className="fs-month">Jan</span>
                    <span className="fs-month active">Fev</span>
                    <span className="fs-month">Mar</span>
                    <span className="fs-month">Abr</span>
                </div>
            </div>
        ) : null}
        <span className="fs-chip active">Σ Total</span>
        <span className="fs-chip">AV %</span>
        {full ? <span className="fs-chip">AH %</span> : null}
    </div>
);

/** Cores rápidas: preto e branco primeiro (padrão do visual), depois a paleta PWR. */
const QUICK_COLORS = ["#111111", "#444444", "#9A9DA3", "#D0D0D0", "#F2F2F2", "#FFFFFF", "#05244F", "#273A76", "#3C58B4", "#FF5B00"];

const SwatchPicker: React.FC<{ value?: string; fallback: string; onChange: (v: string | undefined) => void; title: string }> = ({ value, fallback, onChange, title }) => (
    <div className="fs-ap-swatches">
        {QUICK_COLORS.map(c => (
            <button
                key={c}
                type="button"
                className={`fs-ap-swatch${(value ?? "").toLowerCase() === c.toLowerCase() ? " active" : ""}`}
                style={{ background: c }}
                title={c}
                onClick={() => onChange(c)}
            />
        ))}
        <ColorInput title={title} value={value} fallback={fallback} onChange={onChange} />
    </div>
);

/** Nome à esquerda, controle à direita: cabe mais opção por tela e alinha tudo. */
const Line: React.FC<{ label: string; title?: string; children: React.ReactNode }> = ({ label, title, children }) => (
    <div className="fs-prop fs-line" title={title}>
        <div className="fs-prop-label">{label}</div>
        <div className="fs-prop-value">{children}</div>
    </div>
);

/** Miniatura do tema: mostra o resultado em vez de só o nome. */
const ThemeSample: React.FC<{ t: Partial<FinancialSpec["theme"]> }> = ({ t }) => (
    <span className={`fs-theme-sample${t.style === "card" ? " card" : ""}`} aria-hidden="true">
        <span style={{ background: t.headerBackground, color: t.headerTextColor, borderColor: t.style === "bw" ? t.headerBackground : t.accentColor }}><i>Conta</i><i>Jan</i></span>
        <span style={{ color: t.textColor, borderColor: t.gridLineColor }}><i>Receita</i><i>980</i></span>
        <span style={{ color: t.textColor, borderColor: t.gridLineColor }}><i>Custos</i><i style={{ color: t.negativeColor }}>(410)</i></span>
        <span className="tot" style={{ background: t.kpiBackground, color: t.textColor, borderColor: t.gridLineColor }}><i>Lucro</i><i>570</i></span>
    </span>
);

/** Régua de 0–100% (ou px) com o valor ao lado. */
const Slider: React.FC<{ value: number; min: number; max: number; step?: number; unit: string; onChange: (v: number) => void; muted?: boolean }> = ({ value, min, max, step = 1, unit, onChange, muted }) => (
    <div className="fs-ap-slider">
        <input type="range" min={min} max={max} step={step} value={value} onChange={e => onChange(Number(e.target.value))} />
        <span className={muted ? "muted" : ""}>{muted ? "padrão" : `${value}${unit}`}</span>
    </div>
);

const BAR_COLOR_CHOICES: [BarAppearance["color"], string][] = [
    [undefined, "Do painel"],
    ["bw", "Preto e branco"],
    ["navy", "Azul"],
    ["orange", "Laranja"],
    ["dark", "Escura"]
];
const BAR_SHAPE_CHOICES: [BarAppearance["shape"], string][] = [
    [undefined, "Do painel"],
    ["square", "Agrupados"],
    ["squares", "Soltos"],
    ["round", "Pílulas"],
    ["roundgroup", "Pílula agrupada"],
    ["outline", "Contorno"],
    ["tray", "Bandeja"],
    ["tabs", "Abas"],
    ["underline", "Sublinhado"],
    ["text", "Só texto"]
];

/** Linha criada sem fórmula: aceita valores digitados e provisões, como uma conta. */
const isManualRow = (row?: ProcessedRow): boolean => !!row && row.kind === "calculated" && !(row.formula ?? "").trim();

export const StudioEditor: React.FC<StudioEditorProps> = ({
    draft,
    model,
    dirty,
    specError,
    statementType,
    onStatementTypeChange,
    columnOrder,
    onColumnOrderChange,
    openState,
    onOpenStateChange,
    analysis,
    onAnalysisChange,
    showRowTotal,
    showColumnTotal,
    showAverageColumn = false,
    onTotals,
    onChange,
    canUndo,
    canRedo,
    onUndo,
    onRedo,
    onSave,
    onDiscard,
    onClose,
    matrixEditor,
    simulation,
    onSimulation,
    balancePreview,
    panelBar = { color: "bw", shape: "square" },
    settings = [],
    onSetting
}) => {
    const [selection, setSelection] = React.useState<Selection>(null);
    /** Aba do painel da direita. */
    const [tab, setTab] = React.useState<PanelTab>("sel");
    /** Seções abertas ou fechadas à mão (as outras seguem o padrão de cada uma). */
    const [secs, setSecs] = React.useState<Record<string, boolean>>({});
    /** Aparência copiada de uma linha, para colar em outras. */
    const [styleClip, setStyleClip] = React.useState<{ from: string; style: RowStyle } | null>(null);
    const [lookPaste, setLookPaste] = React.useState<string | null>(null);
    const [lookMsg, setLookMsg] = React.useState<{ kind: "ok" | "err"; text: string } | null>(null);
    /** Busca no painel da direita (como a busca do painel Formatar do Power BI). */
    const [cfgQuery, setCfgQuery] = React.useState("");
    /** Tela de cálculo: como cada linha é composta (e composição de total definida à mão). */
    const [calcEdit, setCalcEdit] = React.useState<string | null>(null);
    const [calcPick, setCalcPick] = React.useState<Record<string, 0 | 1 | -1>>({});
    // Selecionou algo na tabela: o painel volta a mostrar a seleção.
    React.useEffect(() => {
        if (selection) setTab("sel");
    }, [selection]);
    const generalRef = React.useRef<HTMLDivElement>(null);
    const propsRef = React.useRef<HTMLDivElement>(null);
    /** Opções do painel de formatação que valem para este tipo de tabela. O que a aba Estilo já tem fica só lá. */
    const cards = React.useMemo(() => {
        const skip = statementType === "matrix" ? ["grid", "analysis"] : ["grid", "matrixLook", "matrixUi"];
        return settings
            .filter(c => !skip.includes(c.name))
            .map(c => ({ ...c, displayName: CARD_NAMES[c.name] ?? c.displayName, slices: c.slices.filter(sl => sl.name !== "openEditor") }))
            .filter(c => c.slices.length)
            // O menos usado (botão Editar, diagnóstico) fica por último.
            .sort((a, b) => Number(a.name === "editor") - Number(b.name === "editor"));
    }, [settings, statementType]);
    /** Abre a seção ligada à área clicada na prévia (data-cfg), rola até ela e pisca. */
    const openCfgCard = (name: string): void => {
        const isCard = cards.some(c => c.name === name);
        const id = isCard ? `opt:${name}` : "bar";
        setSelection(null);
        setMulti(null);
        setCfgQuery("");
        setTab(isCard ? "opts" : "style");
        setSecs(o => ({ ...o, [id]: true }));
        window.setTimeout(() => {
            const el = propsRef.current?.querySelector<HTMLElement>(`[data-sec="${id}"]`);
            if (!el) return;
            el.scrollIntoView({ block: "nearest" });
            el.classList.remove("fs-cfg-flash");
            void el.offsetWidth;
            el.classList.add("fs-cfg-flash");
        }, 30);
    };
    /** Seção que abre e fecha. Na busca fica sempre aberta; o ponto avisa que algo foi mudado ali. */
    const sec = (id: string, title: string, body: () => React.ReactNode, o: { open?: boolean; changed?: boolean; hint?: string } = {}): React.ReactNode => {
        const open = !!cfgQuery.trim() || (secs[id] ?? !!o.open);
        return (
            <section key={id} className={`fs-sec${open ? " open" : ""}`} data-sec={id}>
                <button type="button" className="fs-sec-head" aria-expanded={open} onClick={() => setSecs(x => ({ ...x, [id]: !open }))}>
                    <span>
                        {title}
                        {o.changed ? <i className="fs-sec-dot" title="Tem algo personalizado aqui" /> : null}
                    </span>
                    {!open && o.hint ? <small>{o.hint}</small> : null}
                    <b aria-hidden="true">▸</b>
                </button>
                {open ? <div className="fs-sec-body">{body()}</div> : null}
            </section>
        );
    };

    /** Balanço: editar vendo o formato lado a lado (padrão) ou a tabela por mês. */
    const [bsPreview, setBsPreview] = React.useState<"sides" | "table">("sides");
    const showBsPreview = statementType === "balance" && !!balancePreview && bsPreview === "sides";
    /** Seleção múltipla (Ctrl/Shift + clique): a aparência muda em todos de uma vez. */
    const [multi, setMulti] = React.useState<{ type: "row" | "column" | "cell"; ids: string[] } | null>(null);
    const [collapsed, setCollapsed] = React.useState<Set<string>>(() =>
        openState === "expanded" ? new Set() : new Set(model.rows.filter(r => r.hasChildren).map(r => r.id))
    );
    const [formulaFocused, setFormulaFocused] = React.useState(false);
    const [suggestions, setSuggestions] = React.useState<Suggestion[]>([]);
    const [suggestIndex, setSuggestIndex] = React.useState(0);
    const [menu, setMenu] = React.useState<{ x: number; y: number; items: MenuItem[] } | null>(null);
    const [openMenu, setOpenMenu] = React.useState<"row" | "col" | "view" | null>(null);
    const [confirm, setConfirm] = React.useState<null | { title: string; body: string; label: string; action: () => void }>(null);
    const [showAdvanced, setShowAdvanced] = React.useState(false);
    const [jsonText, setJsonText] = React.useState("");
    const [jsonMsg, setJsonMsg] = React.useState<{ kind: "ok" | "err"; text: string } | null>(null);

    const formulaRef = React.useRef<HTMLInputElement>(null);
    const nameRef = React.useRef<HTMLInputElement>(null);
    const jsonRef = React.useRef<HTMLTextAreaElement>(null);
    const rootRef = React.useRef<HTMLDivElement>(null);
    const formulaFocusedRef = React.useRef(false);

    const update = React.useCallback(
        (mutator: (s: FinancialSpec) => void): void => {
            const next = cloneSpec(draft);
            mutator(next);
            onChange(next);
        },
        [draft, onChange]
    );

    // Preview com a aparência real (tema, bordas, larguras) para personalizar vendo.
    const previewSpec = draft;

    const rowsById = React.useMemo(() => new Map(model.rows.map(r => [r.id, r])), [model.rows]);
    const selectedRow = selection?.type === "row" ? rowsById.get(selection.id) : undefined;
    const selectedCell =
        selection?.type === "cell"
            ? { row: rowsById.get(selection.rowId), col: model.columns.find(c => c.id === selection.colId) }
            : undefined;
    const selectedCalcColumn = selection?.type === "column" ? draft.calculatedColumns.find(c => c.id === selection.id) : undefined;
    const selectedColumn = selection?.type === "column" ? model.allColumns.find(c => c.id === selection.id) : undefined;

    // ---- Helpers de Spec ----
    const withOrder = (s: FinancialSpec): string[] => {
        const ids = model.rows.map(r => r.id);
        const known = new Set(s.order);
        const missing = ids.some(id => !known.has(id));
        if (missing || !s.order.length) {
            // Mantém linhas ocultas por nível na ordem já salva.
            const merged = s.order.filter(id => known.has(id));
            ids.forEach((id, i) => {
                if (merged.includes(id)) return;
                const prev = ids[i - 1];
                const at = prev ? merged.indexOf(prev) + 1 : 0;
                merged.splice(at, 0, id);
            });
            s.order = merged.length ? merged : ids;
        }
        return s.order;
    };

    const rowDef = (s: FinancialSpec, row: ProcessedRow): RowDefinition => {
        if (!s.rows[row.id]) s.rows[row.id] = { id: row.id, kind: row.kind };
        return s.rows[row.id];
    };

    const rowTargets = (row: ProcessedRow): ProcessedRow[] =>
        multi?.type === "row" && multi.ids.includes(row.id)
            ? multi.ids.map(id => rowsById.get(id)).filter((r): r is ProcessedRow => !!r)
            : [row];

    const patchRowStyle = (row: ProcessedRow, patch: Partial<RowStyle>): void =>
        update(s => {
            for (const r of rowTargets(row)) {
                const def = rowDef(s, r);
                const merged: RowStyle = { ...(def.style ?? { preset: r.style.preset }), ...patch };
                (Object.keys(merged) as (keyof RowStyle)[]).forEach(k => merged[k] === undefined && delete merged[k]);
                def.style = merged;
            }
        });

    /** Só aparência: sinal e regra da coluna Total mexem no número e não entram em copiar, colar e limpar. */
    const lookOnly = (st: RowStyle | undefined): RowStyle => {
        const out = { ...(st ?? { preset: "normal" as RowStylePreset }) };
        delete out.signFlip;
        delete out.totalMode;
        return out;
    };
    /** null = limpar: a linha volta ao automático (total em destaque, estilo da medida). */
    const setRowLook = (row: ProcessedRow, look: RowStyle | null): void =>
        update(s => {
            for (const r of rowTargets(row)) {
                const def = rowDef(s, r);
                const { signFlip, totalMode } = def.style ?? {};
                if (!look && !signFlip && !totalMode) {
                    delete def.style;
                    continue;
                }
                def.style = { ...(look ?? { preset: isTotalLabel(r.label) ? "subtotal" : "normal" }), ...(signFlip ? { signFlip } : {}), ...(totalMode ? { totalMode } : {}) };
            }
        });
    const copyRowLook = (row: ProcessedRow): void =>
        setStyleClip({ from: row.label, style: { ...lookOnly(draft.rows[row.id]?.style ?? { preset: row.style.preset }) } });

    /** Liga/desliga AV, AH e YoY de forma independente (grava as três juntas). */
    const toggleAnalysis = (key: "vertical" | "horizontal" | "yoy"): void => {
        const next = { vertical: analysis.vertical, horizontal: analysis.horizontal, yoy: analysis.yoy, [key]: !analysis[key] };
        const wasAny = analysis.vertical || analysis.horizontal || analysis.yoy;
        onAnalysisChange({ ...next, horizontalMode: "previous", display: wasAny ? analysis.display : "columns" });
    };

    const setTheme = (patch: Partial<FinancialSpec["theme"]>): void =>
        update(s => {
            s.theme = { ...s.theme, ...patch };
        });

    /** Junta a mudança e tira o que voltou ao padrão (undefined). */
    const merged = <T extends object>(base: T | undefined, patch: Partial<T>): T | undefined => {
        const out = { ...(base ?? {}), ...patch } as Record<string, unknown>;
        Object.keys(out).forEach(k => out[k] === undefined && delete out[k]);
        return Object.keys(out).length ? (out as T) : undefined;
    };
    /** Barra e fundo ficam no fim do tema, na mesma ordem do arquivo salvo (senão "não salvo" não some). */
    const withLook = (theme: FinancialSpec["theme"], bar: BarAppearance | undefined, frame: FrameAppearance | undefined): FinancialSpec["theme"] => {
        const rest = { ...theme };
        delete rest.bar;
        delete rest.frame;
        return { ...rest, ...(bar ? { bar } : {}), ...(frame ? { frame } : {}) };
    };
    const setBar = (patch: Partial<BarAppearance> | null): void =>
        update(s => {
            const bar = patch === null ? undefined : normalizeBar(merged<BarAppearance>(s.theme.bar, patch));
            s.theme = withLook(s.theme, bar, s.theme.frame);
        });
    const setFrame = (patch: Partial<FrameAppearance> | null): void =>
        update(s => {
            const frame = patch === null ? undefined : normalizeFrame(merged<FrameAppearance>(s.theme.frame, patch));
            s.theme = withLook(s.theme, s.theme.bar, frame);
        });

    /** Troca o tema já com a paleta certa (cabeçalho, linhas, destaque). */
    const applyThemeStyle = (style: ThemeStyle): Partial<FinancialSpec["theme"]> => {
        if (style === "minimal") return { style, headerBackground: "#FFFFFF", headerTextColor: "#6B6B6B", gridLineColor: "#EDEDED", kpiBackground: "#F6F6F6", textColor: "#000000", accentColor: "#000000", negativeColor: "#C0392B" };
        if (style === "card") return { style, headerBackground: "#FAFAFA", headerTextColor: "#6B6D74", gridLineColor: "#F0F0F2", kpiBackground: "#F7F7F8", textColor: "#1F2024", accentColor: "#111111", negativeColor: "#C0392B" };
        if (style === "bw") return { style, headerBackground: "#000000", headerTextColor: "#FFFFFF", gridLineColor: "#D9D9D9", kpiBackground: "#EDEDED", textColor: "#000000", accentColor: "#000000", negativeColor: "#C0392B" };
        return { style, headerBackground: "#FFFFFF", headerTextColor: "#5B6B8C", gridLineColor: "#E6EAF0", kpiBackground: "#EAF0F7", textColor: "#273A76", accentColor: "#05244F", negativeColor: "#C0392B" };
    };

    const patchColumnStyle = (colId: string, patch: Record<string, unknown>): void =>
        update(s => {
            const ids = multi?.type === "column" && multi.ids.includes(colId) ? multi.ids : [colId];
            for (const id of ids) {
                const merged = { ...((s.columnStyles[id] ?? {}) as Record<string, unknown>), ...patch };
                Object.keys(merged).forEach(k => merged[k] === undefined && delete merged[k]);
                s.columnStyles[id] = merged;
            }
        });

    // ---- Fórmula ----
    const editingFormula = React.useMemo(() => {
        if (selectedRow?.kind === "calculated") return { value: draft.rows[selectedRow.id]?.formula ?? "", editable: true, owner: selectedRow.code };
        if (selectedCalcColumn) return { value: selectedCalcColumn.formula, editable: true, owner: selectedCalcColumn.code };
        if (selectedRow) return { value: "", editable: false, owner: selectedRow.code };
        if (selectedColumn) return { value: "", editable: false, owner: selectedColumn.code };
        return { value: "", editable: false, owner: "" };
    }, [selectedRow, selectedCalcColumn, selectedColumn, draft.rows]);

    const formulaError = editingFormula.editable ? validateFormula(editingFormula.value) : null;

    const referenced = React.useMemo(() => {
        const rowIds = new Set<string>();
        const colIds = new Set<string>();
        if (!editingFormula.value) return { rowIds, colIds };
        const refSet = new Set(collectReferences(editingFormula.value).map(r => r.trim().toLowerCase()));
        for (const r of model.rows) {
            if (refSet.has(r.code.toLowerCase()) || refSet.has(r.label.toLowerCase()) || (r.nativeLabel && refSet.has(r.nativeLabel.toLowerCase()))) rowIds.add(r.id);
        }
        for (const c of model.allColumns) if (refSet.has(c.code.toLowerCase()) || refSet.has(c.label.toLowerCase())) colIds.add(c.id);
        return { rowIds, colIds };
    }, [editingFormula.value, model.rows, model.allColumns]);

    const setFormula = (value: string): void => {
        if (selectedRow?.kind === "calculated") update(s => (rowDef(s, selectedRow).formula = value));
        else if (selectedCalcColumn)
            update(s => {
                const c = s.calculatedColumns.find(x => x.id === selectedCalcColumn.id);
                if (c) c.formula = value;
            });
    };

    const labelCounts = React.useMemo(() => {
        const m = new Map<string, number>();
        const add = (l: string): void => {
            m.set(l.toLowerCase(), (m.get(l.toLowerCase()) ?? 0) + 1);
        };
        model.rows.forEach(r => add(r.label));
        model.allColumns.forEach(c => add(c.label));
        return m;
    }, [model.rows, model.allColumns]);
    const refNameForRow = (r: ProcessedRow): string =>
        !r.label || r.label.includes("]") || (labelCounts.get(r.label.toLowerCase()) ?? 0) > 1 ? r.code : r.label;
    const refNameForColumn = (c: ColumnModel): string =>
        !c.label || c.label.includes("]") || (labelCounts.get(c.label.toLowerCase()) ?? 0) > 1 ? c.code : c.label;

    const insertIntoFormula = (text: string, replaceFrom?: number): void => {
        const el = formulaRef.current;
        const value = editingFormula.value;
        const startSel = el?.selectionStart ?? value.length;
        const endSel = el?.selectionEnd ?? value.length;
        const from = replaceFrom ?? startSel;
        setFormula(value.slice(0, from) + text + value.slice(endSel));
        const caret = from + text.length;
        requestAnimationFrame(() => {
            formulaRef.current?.focus();
            formulaRef.current?.setSelectionRange(caret, caret);
        });
        setSuggestions([]);
    };

    const computeSuggestions = (value: string, caret: number): void => {
        const before = value.slice(0, caret);
        const open = before.lastIndexOf("[");
        const close = before.lastIndexOf("]");
        const list: Suggestion[] = [];
        if (open > close) {
            const q = before.slice(open + 1).toLowerCase();
            const from = before[open - 1] === "$" ? open - 1 : open;
            const wrap = (name: string): string => (from !== open ? `$[${name}]$` : `[${name}]`);
            for (const r of model.rows) {
                if (r.kind === "separator" || r.kind === "header") continue;
                if (r.label.toLowerCase().includes(q) || r.code.toLowerCase().startsWith(q)) list.push({ label: r.label, insert: wrap(refNameForRow(r)), hint: r.code, replaceFrom: from });
            }
            for (const c of model.allColumns) {
                if (c.derived) continue;
                if (c.label.toLowerCase().includes(q) || c.code.toLowerCase().startsWith(q)) list.push({ label: c.label, insert: wrap(refNameForColumn(c)), hint: `coluna ${c.code}`, replaceFrom: from });
            }
        } else {
            const m = /([A-Za-z\u00C0-\u017F]+)$/.exec(before);
            if (m) {
                const q = m[1].toUpperCase();
                for (const f of SUPPORTED_FUNCTIONS) if (f.startsWith(q)) list.push({ label: f, insert: `${f}(`, hint: FUNCTION_HINTS[f], replaceFrom: caret - m[1].length });
                // Nomes em português (SOMA, SE, MÉDIA...): a fórmula aceita os dois.
                const qn = q.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
                for (const [pt, en] of PT_FUNCTION_NAMES) {
                    if (pt.normalize("NFD").replace(/[\u0300-\u036f]/g, "").startsWith(qn) && !list.some(x => x.label === pt)) {
                        list.push({ label: pt, insert: `${pt}(`, hint: FUNCTION_HINTS[en], replaceFrom: caret - m[1].length });
                    }
                }
            }
        }
        setSuggestions(list.slice(0, 10));
        setSuggestIndex(0);
    };

    const onFormulaKeyDown = (e: React.KeyboardEvent<HTMLInputElement>): void => {
        if (suggestions.length) {
            if (e.key === "ArrowDown") {
                e.preventDefault();
                setSuggestIndex(i => (i + 1) % suggestions.length);
                return;
            }
            if (e.key === "ArrowUp") {
                e.preventDefault();
                setSuggestIndex(i => (i - 1 + suggestions.length) % suggestions.length);
                return;
            }
            if (e.key === "Enter" || e.key === "Tab") {
                e.preventDefault();
                insertIntoFormula(suggestions[suggestIndex].insert, suggestions[suggestIndex].replaceFrom);
                return;
            }
        }
        if (e.key === "Escape" || e.key === "Enter") {
            setSuggestions([]);
            formulaRef.current?.blur();
        }
    };

    // ---- Ações ----
    const insertRowAt = (kind: "calculated" | "separator" | "header", anchorId: string | undefined, where: "above" | "below"): void => {
        const id = newId(kind === "calculated" ? "calc" : kind === "separator" ? "sep" : "hdr");
        // Inserida ao lado de uma conta que está dentro de outra (plano de contas): a linha nova entra
        // na mesma conta mãe e soma nela, como as vizinhas. Abaixo de uma conta com filhas, vem depois delas.
        const anchorIdx = anchorId ? model.rows.findIndex(r => r.id === anchorId) : -1;
        const anchorRow = anchorIdx >= 0 ? model.rows[anchorIdx] : undefined;
        const parentId = kind === "calculated" ? anchorRow?.parentId : undefined;
        let placeAfter = anchorId;
        if (anchorRow && where === "below" && anchorRow.hasChildren) {
            for (let i = anchorIdx + 1; i < model.rows.length && model.rows[i].depth > anchorRow.depth; i++) placeAfter = model.rows[i].id;
        }
        update(s => {
            const order = withOrder(s);
            const def: RowDefinition = { id, kind };
            if (kind === "calculated") {
                def.label = parentId ? "Nova conta" : "Nova linha";
                def.formula = "";
                def.code = nextCode("F", Object.values(s.rows).map(r => r.code ?? ""));
                if (parentId) def.parentId = parentId;
                else def.style = { preset: "subtotal" };
            } else if (kind === "header") {
                def.label = "Nova seção";
                def.style = { preset: "section" };
            }
            s.rows[id] = def;
            let at = order.length;
            if (anchorId) {
                const i = order.indexOf(where === "above" ? anchorId : placeAfter ?? anchorId);
                if (i >= 0) at = where === "above" ? i : i + 1;
            }
            order.splice(at, 0, id);
        });
        setSelection({ type: "row", id });
        // Não liga o modo fórmula sozinho: nele cada clique na tabela vira referência e a linha
        // "não seleciona". Fica no nome; quem quer fórmula clica na barra fx.
        if (kind === "calculated" || kind === "header") requestAnimationFrame(() => nameRef.current?.select());
    };

    /**
     * Nova conta dentro de uma conta (macro ou linha): entra depois das filhas dela e, sem fórmula,
     * o valor digitado soma na conta mãe, nos níveis acima e nos totais "(=)".
     */
    const insertChildRow = (parent: ProcessedRow): void => {
        const id = newId("calc");
        const at = model.rows.findIndex(r => r.id === parent.id);
        let last = parent.id;
        for (let i = at + 1; i < model.rows.length && model.rows[i].depth > parent.depth; i++) last = model.rows[i].id;
        update(s => {
            const order = withOrder(s);
            s.rows[id] = {
                id,
                kind: "calculated",
                label: "Nova conta",
                formula: "",
                code: nextCode("F", Object.values(s.rows).map(r => r.code ?? "")),
                parentId: parent.id
            };
            const pos = order.indexOf(last);
            order.splice(pos >= 0 ? pos + 1 : order.length, 0, id);
        });
        // Mostra a conta mãe aberta para a linha nova aparecer.
        setCollapsed(prev => {
            if (!prev.has(parent.id)) return prev;
            const next = new Set(prev);
            next.delete(parent.id);
            return next;
        });
        setSelection({ type: "row", id });
        requestAnimationFrame(() => nameRef.current?.select());
    };

    const insertColumn = (template: "blank" | "variance" | "variancePct" | "vertical", afterId?: string): void => {
        const id = newId("col");
        const dataCols = model.allColumns.filter(c => c.kind === "data" && !c.derived);
        const a = dataCols[0];
        const b = dataCols[1] ?? dataCols[0];
        const name = (c: ColumnModel | undefined): string => (c ? `[${refNameForColumn(c)}]` : "[C1]");
        const base = model.rows.find(r => r.kind === "native" && r.hasValues);
        let label = "Nova coluna";
        let formula = "";
        if (template === "variance") {
            label = "Var.";
            formula = `${name(a)} - ${name(b)}`;
        } else if (template === "variancePct") {
            label = "Var. %";
            formula = `DIVIDE(${name(a)} - ${name(b)}, ABS(${name(b)}), 0)`;
        } else if (template === "vertical") {
            label = "AV %";
            formula = `DIVIDE([CurrentRow], $[${base ? refNameForRow(base) : "R1"}]$, 0)`;
        }
        update(s => {
            const col: CalculatedColumnDefinition = {
                id,
                code: nextCode("K", s.calculatedColumns.map(c => c.code)),
                label,
                formula,
                baseColumnId: afterId && dataCols.some(c => c.id === afterId) ? afterId : a?.id
            };
            const at = afterId ? s.calculatedColumns.findIndex(c => c.id === afterId) : -1;
            if (at >= 0) s.calculatedColumns.splice(at + 1, 0, col);
            else s.calculatedColumns.push(col);
            if (template === "variancePct" || template === "vertical") s.columnStyles[id] = { format: { type: "percent", decimals: 1, negative: "minus" } };
        });
        setSelection({ type: "column", id });
        if (template === "blank") requestAnimationFrame(() => formulaRef.current?.focus());
    };

    const moveRow = (row: ProcessedRow, delta: number): void =>
        update(s => {
            const order = withOrder(s);
            const i = order.indexOf(row.id);
            if (i >= 0) s.order = moveItem(order, i, i + delta);
        });

    const dropRow = (sourceId: string, targetId: string): void =>
        update(s => {
            const order = withOrder(s);
            const from = order.indexOf(sourceId);
            const to = order.indexOf(targetId);
            if (from >= 0 && to >= 0) s.order = moveItem(order, from, to);
        });

    const openColumnAddMenu = (col: ColumnModel, e: React.MouseEvent): void => {
        const after = col.kind === "calculated" ? col.id : undefined;
        const items: MenuItem[] = [
            { label: "Coluna em branco (com fórmula)", action: () => insertColumn("blank", after) },
            { label: "Variação (A − B)", action: () => insertColumn("variance", after) },
            { label: "Variação %", action: () => insertColumn("variancePct", after) },
            { label: "Análise vertical %", action: () => insertColumn("vertical", after) }
        ];
        setMenu({ ...menuPos(e, items.length), items });
    };

    /** Com várias linhas marcadas, vale para todas (mesmo estado da linha clicada). */
    const toggleHidden = (row: ProcessedRow): void =>
        update(s => {
            const hide = !rowDef(s, row).hidden;
            for (const r of rowTargets(row)) {
                const def = rowDef(s, r);
                if (hide) def.hidden = true;
                else delete def.hidden;
            }
        });

    const canToggleChildren = (r: ProcessedRow): boolean => r.hasChildren || !!draft.rows[r.id]?.hideChildren;

    const toggleChildren = (row: ProcessedRow): void =>
        update(s => {
            const targets = rowTargets(row).filter(canToggleChildren);
            if (!targets.length) return;
            const ref = targets.includes(row) ? row : targets[0];
            const hide = !rowDef(s, ref).hideChildren;
            for (const r of targets) {
                const def = rowDef(s, r);
                if (hide) def.hideChildren = true;
                else delete def.hideChildren;
            }
        });

    /** Estado do botão de sub-contas olhando todas as linhas marcadas. */
    const childrenToggle = (row: ProcessedRow): { show: boolean; hidden: boolean; count: number } => {
        const targets = rowTargets(row).filter(canToggleChildren);
        const ref = targets.includes(row) ? row : targets[0];
        return { show: targets.length > 0, hidden: !!(ref && draft.rows[ref.id]?.hideChildren), count: targets.length };
    };

    const deleteRow = (row: ProcessedRow): void =>
        setConfirm({
            title: "Excluir linha",
            body: `Excluir "${row.label || "separador"}"? Dá para desfazer com Ctrl+Z.`,
            label: "Excluir",
            action: () => {
                update(s => {
                    delete s.rows[row.id];
                    s.order = s.order.filter(id => id !== row.id);
                    s.masterDetail.rowIds = s.masterDetail.rowIds.filter(id => id !== row.id);
                    // Provisões, observações e cores da linha saem junto (não ficam órfãs no modelo).
                    s.adjustments = s.adjustments.filter(a => a.rowId !== row.id);
                    s.notes = s.notes.filter(n => n.rowId !== row.id);
                    if (s.cellStyles) s.cellStyles = s.cellStyles.filter(c => c.rowId !== row.id);
                });
                setSelection(null);
            }
        });

    const deleteColumn = (colId: string): void => {
        const col = draft.calculatedColumns.find(c => c.id === colId);
        if (!col) return;
        setConfirm({
            title: "Excluir coluna",
            body: `Excluir a coluna "${col.label}"? Dá para desfazer com Ctrl+Z.`,
            label: "Excluir",
            action: () => {
                update(s => {
                    s.calculatedColumns = s.calculatedColumns.filter(c => c.id !== colId);
                    delete s.columnStyles[colId];
                    s.microCharts = s.microCharts.filter(m => m.columnId !== colId);
                    s.notes = s.notes.filter(n => n.columnId !== colId);
                    if (s.cellStyles) s.cellStyles = s.cellStyles.filter(c => c.columnId !== colId);
                });
                setSelection(null);
            }
        });
    };

    const renameRow = (row: ProcessedRow, value: string): void =>
        update(s => {
            const def = rowDef(s, row);
            if (row.kind === "native" && (!value || value === row.nativeLabel)) delete def.label;
            else def.label = value;
        });

    const renameColumn = (col: ColumnModel, value: string): void => {
        if (col.kind === "calculated" && !col.derived) {
            update(s => {
                const c = s.calculatedColumns.find(x => x.id === col.id);
                if (c) c.label = value;
            });
        } else patchColumnStyle(col.id, { alias: value || undefined });
    };

    const setChart = (colId: string, patch: Partial<MicroChartConfig>): void =>
        update(s => {
            let mc = s.microCharts.find(m => m.columnId === colId);
            if (!mc) {
                mc = { columnId: colId, type: "none" };
                s.microCharts.push(mc);
            }
            Object.assign(mc, patch);
            if (mc.type === "none") s.microCharts = s.microCharts.filter(m => m.columnId !== colId);
        });

    // ---- Interação com a grade ----
    const onGridMouseDownCapture = (e: React.MouseEvent): void => {
        if (formulaFocusedRef.current && editingFormula.editable && e.button === 0) {
            const t = e.target as HTMLElement;
            if (!t.closest(".fs-tree-toggle") && !t.closest(".fs-expand-all")) e.preventDefault();
        }
    };

    const onRowClick = (row: ProcessedRow): void => {
        setMenu(null);
        if (formulaFocusedRef.current && editingFormula.editable) {
            if (row.kind === "separator" || row.kind === "header" || row.id === selectedRow?.id) return;
            insertIntoFormula(`[${refNameForRow(row)}]`);
            return;
        }
        setSelection({ type: "row", id: row.id });
    };

    const onHeaderClick = (col: ColumnModel): void => {
        setMenu(null);
        if (formulaFocusedRef.current && editingFormula.editable) {
            if (col.id === selectedCalcColumn?.id || col.derived) return;
            insertIntoFormula(`[${refNameForColumn(col)}]`);
            return;
        }
        if (!col.derived) setSelection({ type: "column", id: col.id });
    };

    const menuPos = (e: React.MouseEvent, itemCount = 14): { x: number; y: number } => {
        const rect = rootRef.current?.getBoundingClientRect();
        const w = rect?.width ?? 1000;
        const h = rect?.height ?? 600;
        const menuH = itemCount * 28 + 12;
        const x = Math.min(e.clientX - (rect?.left ?? 0), w - 240);
        const y = Math.min(e.clientY - (rect?.top ?? 0), Math.max(4, h - menuH - 4));
        return { x: Math.max(4, x), y: Math.max(4, y) };
    };

    const openRowMenu = (row: ProcessedRow, e: React.MouseEvent): void => {
        e.preventDefault();
        if (!(multi?.type === "row" && multi.ids.includes(row.id))) setMulti(null);
        setSelection({ type: "row", id: row.id });
        const items: MenuItem[] = [
            { label: "Inserir linha calculada acima", action: () => insertRowAt("calculated", row.id, "above") },
            { label: "Inserir linha calculada abaixo", action: () => insertRowAt("calculated", row.id, "below") },
            ...(row.kind === "native" ? [{ label: "Inserir conta dentro desta (soma nela)", action: () => insertChildRow(row) }] : []),
            { label: "Inserir título de seção acima", action: () => insertRowAt("header", row.id, "above") },
            { label: "Inserir separador abaixo", action: () => insertRowAt("separator", row.id, "below") },
            { label: "", separator: true },
            { label: "Mover para cima", action: () => moveRow(row, -1) },
            { label: "Mover para baixo", action: () => moveRow(row, 1) },
            { label: "", separator: true }
        ];
        if (row.kind !== "separator") {
            items.push({ label: "Estilo: Subtotal", action: () => patchRowStyle(row, { preset: "subtotal", bold: undefined }) });
            items.push({ label: "Estilo: Destaque", action: () => patchRowStyle(row, { preset: "kpi", bold: undefined }) });
            items.push({ label: "Estilo: Total", action: () => patchRowStyle(row, { preset: "total", bold: undefined }) });
            items.push({ label: "Estilo: Normal", action: () => patchRowStyle(row, { preset: "normal", bold: undefined }) });
            items.push({ label: row.style.bold ? "Tirar negrito" : "Negrito", action: () => patchRowStyle(row, { bold: !row.style.bold }) });
            items.push({ label: "", separator: true });
        }
        if (row.kind !== "separator") {
            items.push({ label: "Copiar aparência", action: () => copyRowLook(row) });
            if (styleClip) items.push({ label: `Colar aparência de "${styleClip.from}"`, action: () => setRowLook(row, styleClip.style) });
            items.push({ label: "", separator: true });
        }
        const ct = childrenToggle(row);
        if (ct.show) {
            items.push({
                label: ct.hidden ? "Mostrar sub-contas" : ct.count > 1 ? `Tirar sub-contas (${ct.count} linhas)` : "Tirar sub-contas (deixar só esta linha)",
                action: () => toggleChildren(row)
            });
        }
        items.push({ label: row.hidden ? "Mostrar linha" : "Ocultar linha", action: () => toggleHidden(row) });
        if (row.kind !== "native") items.push({ label: "Excluir linha", danger: true, action: () => deleteRow(row) });
        setMenu({ ...menuPos(e, items.length), items });
    };

    const openColumnMenu = (col: ColumnModel, e: React.MouseEvent): void => {
        if (col.derived) return;
        setSelection({ type: "column", id: col.id });
        const items: MenuItem[] = [
            { label: "Inserir coluna em branco à direita", action: () => insertColumn("blank", col.kind === "calculated" ? col.id : undefined) },
            { label: "Inserir variação (A − B)", action: () => insertColumn("variance", col.kind === "calculated" ? col.id : undefined) },
            { label: "Inserir variação %", action: () => insertColumn("variancePct", col.kind === "calculated" ? col.id : undefined) },
            { label: "Inserir análise vertical %", action: () => insertColumn("vertical", col.kind === "calculated" ? col.id : undefined) },
            { label: "", separator: true },
            { label: col.style.hidden ? "Mostrar coluna" : "Ocultar coluna", action: () => patchColumnStyle(col.id, { hidden: col.style.hidden ? undefined : true }) }
        ];
        if (col.kind === "calculated") items.push({ label: "Excluir coluna", danger: true, action: () => deleteColumn(col.id) });
        setMenu({ ...menuPos(e, items.length), items });
    };

    // Atalhos: Ctrl+Z / Ctrl+Y fora de campos; Delete exclui item criado.
    React.useEffect(() => {
        const onKey = (e: KeyboardEvent): void => {
            const tag = (e.target as HTMLElement | null)?.tagName;
            const inField = tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
            if (e.key === "Escape") setMenu(null);
            if (inField) return;
            const k = e.key.toLowerCase();
            if ((e.ctrlKey || e.metaKey) && k === "z" && !e.shiftKey) {
                e.preventDefault();
                onUndo();
            } else if ((e.ctrlKey || e.metaKey) && (k === "y" || (k === "z" && e.shiftKey))) {
                e.preventDefault();
                onRedo();
            }
        };
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
    }, [onUndo, onRedo]);

    // ---- Níveis ----
    const levelNames = React.useMemo(() => {
        const names = model.rowLevelNames.length > 1 ? model.rowLevelNames : [];
        return Array.from({ length: Math.max(model.levelCount, names.length) }, (_, i) => names[i] || `Nível ${i + 1}`);
    }, [model.rowLevelNames, model.levelCount]);
    const maxLevel = draft.maxLevel || 0;

    // -----------------------------------------------------------------------
    // Painel de propriedades
    // -----------------------------------------------------------------------

    const formatSelect = (value: string, onSet: (key: string) => void): React.ReactNode => (
        <select className="fs-input" value={value} onChange={e => onSet(e.target.value)}>
            <option value="">Padrão</option>
            {FORMAT_OPTIONS.map(o => (
                <option key={o.value} value={o.value}>
                    {o.label}
                </option>
            ))}
            {value === "custom" ? <option value="custom">Personalizado</option> : null}
        </select>
    );

    // ---- Alertas por regra ----
    const [alertOp, setAlertOp] = React.useState<AlertRule["op"]>("lt");
    const [alertValue, setAlertValue] = React.useState("");
    const renderAlerts = (row: ProcessedRow): React.ReactNode => {
        const own = (draft.alerts ?? []).filter(a => a.rowId === row.id);
        const n = parseNumber(alertValue);
        const add = (): void => {
            if (n === undefined) return;
            update(s => {
                s.alerts = [...(s.alerts ?? []), { id: newId("al"), rowId: row.id, op: alertOp, value: n }];
            });
            setAlertValue("");
        };
        return (
            <>
                <Prop label="Avisar quando o mês ficar">
                    <select className="fs-input" value={alertOp} onChange={e => setAlertOp(e.target.value as AlertRule["op"])}>
                        <option value="lt">Abaixo de (valor)</option>
                        <option value="gt">Acima de (valor)</option>
                        <option value="avlt">Com menos de X% da receita</option>
                        <option value="avgt">Com mais de X% da receita</option>
                        <option value="var">Mais de X% diferente do mês anterior</option>
                    </select>
                </Prop>
                <Prop label={alertOp === "lt" || alertOp === "gt" ? "Valor (em linha de %, digite o percentual)" : "Percentual"}>
                    <input className="fs-input" aria-label="Limite do alerta" value={alertValue} placeholder={alertOp === "lt" || alertOp === "gt" ? "50.000" : "15"} onChange={e => setAlertValue(e.target.value)} onKeyDown={e => e.key === "Enter" && add()} />
                </Prop>
                <button type="button" className="fs-btn" disabled={n === undefined} onClick={add}>
                    Criar alerta
                </button>
                {own.map(a => (
                    <div key={a.id} className="fs-list-item">
                        <span className="fs-list-label">{describeAlert(a)}</span>
                        <button
                            type="button"
                            className="fs-remove"
                            title="Remover"
                            onClick={() =>
                                update(s => {
                                    s.alerts = (s.alerts ?? []).filter(x => x.id !== a.id);
                                    if (!s.alerts.length) delete s.alerts;
                                })
                            }
                        >
                            ×
                        </button>
                    </div>
                ))}
                <div className="fs-hint">Na tabela, a célula ganha uma marca e a barra mostra quantos alertas há no período.</div>
            </>
        );
    };

    const renderRowProps = (row: ProcessedRow): React.ReactNode => {
        const def = draft.rows[row.id];
        const st = row.style;
        /** O que foi mudado à mão nesta linha (o resto vem do tema). */
        const own: Partial<RowStyle> = def?.style ?? {};
        return (
            <>
                <div className="fs-props-title">
                    <span className="fs-code">{row.code || "—"}</span>
                    {row.kind === "calculated" ? "Linha calculada" : row.kind === "native" ? "Conta" : row.kind === "header" ? "Título de seção" : "Separador"}
                </div>
                {row.kind !== "separator" ? (
                    <Prop label="Nome">
                        <input
                            ref={nameRef}
                            className="fs-input"
                            value={def?.label ?? (row.kind === "native" ? "" : row.label)}
                            placeholder={row.nativeLabel ?? ""}
                            onChange={e => renameRow(row, e.target.value)}
                        />
                    </Prop>
                ) : null}
                {row.kind === "calculated" ? (
                    <div className="fs-hint">
                        A fórmula fica na barra <b>fx</b> acima da tabela. Clique nas linhas para montá-la.
                        {isManualRow(row) ? (
                            def?.parentId ? (
                                <> Sem fórmula, a linha aceita valores: clique numa célula e digite, provisione ou divida. O valor soma em <b>{rowsById.get(def.parentId)?.label ?? "conta mãe"}</b>, nos níveis acima e nos totais.</>
                            ) : (
                                <> Sem fórmula, a linha aceita valores: clique numa célula e digite, provisione ou divida um valor entre os meses. Ela entra no próximo total abaixo.</>
                            )
                        ) : def?.parentId ? (
                            <> Com fórmula, ela aparece dentro de <b>{rowsById.get(def.parentId)?.label ?? "conta mãe"}</b>, mas não soma nela.</>
                        ) : null}
                    </div>
                ) : null}
                {row.kind === "calculated" && def?.parentId ? (
                    <button
                        type="button"
                        className="fs-btn"
                        onClick={() =>
                            update(s => {
                                if (s.rows[row.id]) delete s.rows[row.id].parentId;
                            })
                        }
                    >
                        Tirar de dentro da conta
                    </button>
                ) : null}
                {row.kind === "native" ? (
                    <button type="button" className="fs-btn" title="A linha nova soma nesta conta, nos níveis acima e nos totais" onClick={() => insertChildRow(row)}>
                        ＋ Nova conta dentro desta
                    </button>
                ) : null}
                {statementType === "balance" && row.kind !== "separator" ? (
                    <Prop label="Lado no balanço">
                        <select
                            className="fs-input"
                            value={def?.bsSide ?? ""}
                            onChange={e =>
                                update(s => {
                                    for (const r of rowTargets(row)) {
                                        const d = rowDef(s, r);
                                        if (e.target.value) d.bsSide = e.target.value as RowDefinition["bsSide"];
                                        else delete d.bsSide;
                                    }
                                })
                            }
                        >
                            <option value="">Automático (pelo nome)</option>
                            <option value="asset">Ativo (esquerda)</option>
                            <option value="liability">Passivo (direita)</option>
                            <option value="equity">Patrimônio Líquido (direita, embaixo)</option>
                            <option value="none">Não mostrar no balanço</option>
                        </select>
                    </Prop>
                ) : null}
                {row.kind !== "separator" ? (
                    <>
                        <Prop label="Tipo da linha">
                            <div className="fs-presets">
                                {PRESETS.map(p => (
                                    <button key={p.key} type="button" className={`fs-preset-pick p-${p.key}${st.preset === p.key ? " active" : ""}`} onClick={() => patchRowStyle(row, { preset: p.key, bold: undefined })}>
                                        {p.label}
                                    </button>
                                ))}
                            </div>
                        </Prop>
                        <div className="fs-prop fs-quick">
                            <button type="button" className={`fs-toggle${st.bold ? " active" : ""}`} title="Negrito" aria-pressed={!!st.bold} onClick={() => patchRowStyle(row, { bold: !st.bold })}>
                                <b>N</b>
                            </button>
                            <button type="button" className={`fs-toggle${st.italic ? " active" : ""}`} title="Itálico" aria-pressed={!!st.italic} onClick={() => patchRowStyle(row, { italic: !st.italic })}>
                                <i>I</i>
                            </button>
                            <span className="fs-quick-sep" />
                            <button type="button" className="fs-toggle" title="Diminuir recuo" disabled={!(st.indent ?? 0)} onClick={() => patchRowStyle(row, { indent: Math.max(0, (st.indent ?? 0) - 1) })}>
                                ⇤
                            </button>
                            <button type="button" className="fs-toggle" title="Aumentar recuo" disabled={(st.indent ?? 0) >= 5} onClick={() => patchRowStyle(row, { indent: Math.min(5, (st.indent ?? 0) + 1) })}>
                                ⇥
                            </button>
                            <span className="fs-quick-sep" />
                            <button type="button" className="fs-link" title="Copia tipo, cores, letra, bordas e formato desta linha" onClick={() => copyRowLook(row)}>
                                Copiar aparência
                            </button>
                            {styleClip ? (
                                <button type="button" className="fs-link" title={`Aparência de "${styleClip.from}"`} onClick={() => setRowLook(row, styleClip.style)}>
                                    Colar
                                </button>
                            ) : null}
                        </div>
                        {sec("row:cores", "Cores", () => (
                            <>
                                <Line label="Texto">
                                    <ColorInput title="Cor do texto" value={st.textColor} fallback="#000000" onChange={v => patchRowStyle(row, { textColor: v })} />
                                </Line>
                                <Line label="Fundo">
                                    <ColorInput title="Cor de fundo" value={st.backgroundColor} fallback="#FFFFFF" onChange={v => patchRowStyle(row, { backgroundColor: v })} />
                                </Line>
                            </>
                        ), { open: true, changed: !!(own.textColor || own.backgroundColor) })}
                        {sec("row:num", "Números", () => (
                            <>
                        <Prop label="Mostrar como">
                            {formatSelect(formatKey(def?.style?.format), key => patchRowStyle(row, { format: FORMAT_OPTIONS.find(o => o.value === key)?.spec }))}
                        </Prop>
                        <Prop label="Prefixo e casas decimais">
                            <div className="fs-inline">
                                <select
                                    className="fs-input fs-input-sm"
                                    value={st.prefix === undefined ? "__" : st.prefix.trim()}
                                    onChange={e => patchRowStyle(row, { prefix: e.target.value === "__" ? undefined : e.target.value ? `${e.target.value} ` : "" })}
                                >
                                    <option value="__">Prefixo padrão</option>
                                    <option value="">Sem prefixo</option>
                                    <option value="R$">R$</option>
                                    <option value="US$">US$</option>
                                    <option value="€">€</option>
                                </select>
                                <select
                                    className="fs-input fs-input-sm"
                                    value={st.decimals ?? ""}
                                    onChange={e => patchRowStyle(row, { decimals: e.target.value === "" ? undefined : Number(e.target.value) })}
                                >
                                    <option value="">Casas padrão</option>
                                    {[0, 1, 2, 3, 4].map(n => (
                                        <option key={n} value={n}>
                                            {n} casa{n === 1 ? "" : "s"}
                                        </option>
                                    ))}
                                </select>
                            </div>
                        </Prop>
                        <Prop label="Negativos">
                            <div className="fs-inline">
                                <select
                                    className="fs-input fs-input-sm"
                                    value={st.negativeStyle ?? ""}
                                    onChange={e => patchRowStyle(row, { negativeStyle: (e.target.value || undefined) as RowStyle["negativeStyle"] })}
                                >
                                    <option value="">Padrão da tabela</option>
                                    <option value="parens">(1.234)</option>
                                    <option value="minus">-1.234</option>
                                </select>
                                <select
                                    className="fs-input fs-input-sm"
                                    value={st.negativeRed === undefined ? "" : st.negativeRed ? "red" : "plain"}
                                    onChange={e =>
                                        patchRowStyle(row, {
                                            negativeRed: e.target.value === "" ? undefined : e.target.value === "red",
                                            negativeColor: e.target.value === "red" ? st.negativeColor : undefined
                                        })
                                    }
                                >
                                    <option value="">Cor padrão</option>
                                    <option value="red">Colorido</option>
                                    <option value="plain">Sem cor</option>
                                </select>
                                {st.negativeRed ? (
                                    <ColorInput title="Cor dos negativos desta linha" value={st.negativeColor} fallback={draft.theme.negativeColor || "#C0392B"} onChange={v => patchRowStyle(row, { negativeColor: v })} />
                                ) : null}
                            </div>
                        </Prop>
                        <Prop label="Valores vazios">
                            <select
                                className="fs-input fs-input-sm"
                                value={st.blankStyle ?? ""}
                                onChange={e => patchRowStyle(row, { blankStyle: (e.target.value || undefined) as RowStyle["blankStyle"] })}
                            >
                                <option value="">Padrão da tabela</option>
                                <option value="blank">Em branco</option>
                                <option value="dash">-</option>
                                <option value="zero">0</option>
                            </select>
                        </Prop>
                            </>
                        ), { hint: "formato, R$, casas, negativos", changed: !!own.format || own.prefix !== undefined || own.decimals !== undefined || !!own.negativeStyle || own.negativeRed !== undefined || !!own.blankStyle })}
                        {sec("row:letra", "Letra, espaço e bordas", () => (
                            <>
                        <Prop label="Letra">
                            <div className="fs-inline">
                                <select
                                    className="fs-input fs-input-sm fs-font-select"
                                    value={st.fontFamily ?? ""}
                                    style={st.fontFamily ? { fontFamily: st.fontFamily } : undefined}
                                    onChange={e => patchRowStyle(row, { fontFamily: e.target.value || undefined })}
                                >
                                    <option value="">Fonte padrão</option>
                                    {FONT_FAMILIES.map(f => (
                                        <option key={f} value={f} style={{ fontFamily: f }}>
                                            {f}
                                        </option>
                                    ))}
                                </select>
                                <select
                                    className="fs-input fs-input-sm"
                                    value={st.fontSize ?? ""}
                                    onChange={e => patchRowStyle(row, { fontSize: e.target.value ? Number(e.target.value) : undefined })}
                                >
                                    <option value="">Tamanho padrão</option>
                                    {[9, 10, 11, 12, 13, 14, 15, 16, 18, 20, 24].map(n => (
                                        <option key={n} value={n}>
                                            {n} px
                                        </option>
                                    ))}
                                </select>
                            </div>
                        </Prop>
                                <Line label="Espaço à esquerda" title="Espaço extra à esquerda do nome, em pixels">
                                    <input
                                        type="number"
                                        className="fs-input fs-input-sm fs-input-px"
                                        min={0}
                                        max={300}
                                        value={st.indentPx ?? 0}
                                        onChange={e => {
                                            const v = Math.max(0, Math.min(300, Math.round(Number(e.target.value) || 0)));
                                            patchRowStyle(row, { indentPx: v || undefined });
                                        }}
                                    />
                                    <span className="fs-inline-label">px</span>
                                </Line>
                                <Line label="Borda de cima">
                                    <select className="fs-input fs-input-sm" value={st.borderTop ?? ""} onChange={e => patchRowStyle(row, { borderTop: (e.target.value || undefined) as BorderStyle | undefined })}>
                                        <option value="">Padrão</option>
                                        <option value="none">Nenhuma</option>
                                        <option value="thin">Fina</option>
                                        <option value="thick">Grossa</option>
                                        <option value="double">Dupla</option>
                                    </select>
                                </Line>
                                <Line label="Borda de baixo">
                                    <select className="fs-input fs-input-sm" value={st.borderBottom ?? ""} onChange={e => patchRowStyle(row, { borderBottom: (e.target.value || undefined) as BorderStyle | undefined })}>
                                        <option value="">Padrão</option>
                                        <option value="none">Nenhuma</option>
                                        <option value="thin">Fina</option>
                                        <option value="thick">Grossa</option>
                                        <option value="double">Dupla</option>
                                    </select>
                                </Line>
                            </>
                        ), { hint: "fonte, tamanho, recuo", changed: !!(own.fontFamily || own.fontSize || own.indentPx || own.borderTop || own.borderBottom) })}
                        {row.kind === "native" || row.kind === "calculated" ? sec("row:alerta", "Alertas", () => renderAlerts(row), { hint: "avisar quando passar do limite", changed: !!draft.alerts?.some(a => a.rowId === row.id) }) : null}
                        {sec("row:calc", "Como entra nas contas", () => (
                            <>
                {row.kind === "calculated" || row.kind === "native" ? (
                    <Prop label="Nas fórmulas abaixo">
                        <select
                            className="fs-input"
                            value={def?.informative ? "info" : ""}
                            title="Informativa: a linha aparece, mas não entra nos intervalos das fórmulas abaixo (ex.: SUM(R1:R20)). Quem precisar dela pode citar direto pelo código."
                            onChange={e =>
                                update(s => {
                                    for (const r of rowTargets(row)) {
                                        const d = rowDef(s, r);
                                        if (e.target.value === "info") d.informative = true;
                                        else delete d.informative;
                                    }
                                })
                            }
                        >
                            <option value="">Entra nas somas (padrão)</option>
                            <option value="info">Só informativa (não impacta as de baixo)</option>
                        </select>
                    </Prop>
                ) : null}
                        <Prop label="Sinal do valor">
                            <select
                                className="fs-input"
                                value={st.signFlip}
                                onChange={e => patchRowStyle(row, { signFlip: e.target.value === "none" ? undefined : (e.target.value as SignFlipMode) })}
                            >
                                <option value="none">Normal</option>
                                <option value="display">Inverter só na exibição</option>
                                <option value="calculation">Inverter na exibição e no cálculo</option>
                            </select>
                        </Prop>
                        <Prop label="Na coluna Total">
                            <select
                                className="fs-input"
                                value={st.totalMode ?? ""}
                                onChange={e => patchRowStyle(row, { totalMode: (e.target.value || undefined) as RowStyle["totalMode"] })}
                            >
                                <option value="">Padrão</option>
                                <option value="sum">Somar</option>
                                <option value="first">Primeiro mês (saldo inicial)</option>
                                <option value="last">Último mês (saldo final)</option>
                                <option value="average">Média</option>
                            </select>
                        </Prop>
                            </>
                        ), { hint: "sinal, coluna Total", changed: !!def?.informative || (!!own.signFlip && own.signFlip !== "none") || !!own.totalMode })}
                        {Object.keys(lookOnly(own as RowStyle)).some(k => k !== "preset") || (own.preset && own.preset !== "normal") ? (
                            <button type="button" className="fs-link fs-clear" title="Tira tipo, cores, letra, bordas e formato. Sinal e regra da coluna Total ficam." onClick={() => setRowLook(row, null)}>
                                ↺ Limpar a aparência desta linha
                            </button>
                        ) : null}
                    </>
                ) : null}
                <div className="fs-props-actions">
                    <button type="button" className="fs-btn" onClick={() => moveRow(row, -1)} title="Mover para cima">
                        ↑
                    </button>
                    <button type="button" className="fs-btn" onClick={() => moveRow(row, 1)} title="Mover para baixo">
                        ↓
                    </button>
                    {childrenToggle(row).show ? (
                        <button type="button" className="fs-btn" onClick={() => toggleChildren(row)}>
                            {childrenToggle(row).hidden ? "Mostrar sub-contas" : "Tirar sub-contas"}
                            {childrenToggle(row).count > 1 ? ` (${childrenToggle(row).count})` : ""}
                        </button>
                    ) : null}
                    <button type="button" className="fs-btn" onClick={() => toggleHidden(row)}>
                        {row.hidden ? "Mostrar" : "Ocultar"}
                        {rowTargets(row).length > 1 ? ` (${rowTargets(row).length})` : ""}
                    </button>
                    {row.kind !== "native" ? (
                        <button type="button" className="fs-btn fs-btn-danger" onClick={() => deleteRow(row)}>
                            Excluir
                        </button>
                    ) : null}
                </div>
            </>
        );
    };

    const renderColumnProps = (col: ColumnModel): React.ReactNode => {
        const calc = draft.calculatedColumns.find(c => c.id === col.id);
        const chart = draft.microCharts.find(m => m.columnId === col.id);
        const chartType: MicroChartType = chart?.type ?? "none";
        const others = model.columns.filter(c => c.id !== col.id && !c.derived);
        return (
            <>
                <div className="fs-props-title">
                    <span className="fs-code">{col.code}</span>
                    {calc ? "Coluna calculada" : "Coluna de dados"}
                </div>
                <Prop label="Nome">
                    <input
                        className="fs-input"
                        value={calc ? calc.label : draft.columnStyles[col.id]?.alias ?? ""}
                        placeholder={col.label}
                        onChange={e => renameColumn(col, e.target.value)}
                    />
                </Prop>
                {calc ? (
                    <>
                        <div className="fs-hint">A fórmula fica na barra <b>fx</b>. Clique num cabeçalho para referenciar uma coluna.</div>
                        <Prop label="Coluna base">
                            <select
                                className="fs-input"
                                value={calc.baseColumnId ?? ""}
                                onChange={e =>
                                    update(s => {
                                        const c = s.calculatedColumns.find(x => x.id === calc.id);
                                        if (c) c.baseColumnId = e.target.value || undefined;
                                    })
                                }
                            >
                                <option value="">1ª coluna</option>
                                {model.allColumns
                                    .filter(c => c.id !== calc.id && !c.derived)
                                    .map(c => (
                                        <option key={c.id} value={c.id}>
                                            {c.path.join(" › ")}
                                        </option>
                                    ))}
                            </select>
                        </Prop>
                    </>
                ) : null}
                <Prop label="Formato">
                    {formatSelect(formatKey(draft.columnStyles[col.id]?.format), key => patchColumnStyle(col.id, { format: FORMAT_OPTIONS.find(o => o.value === key)?.spec }))}
                </Prop>
                <Prop label={`Largura: ${col.style.width ?? "padrão"}${col.style.width ? "px" : ""}`}>
                    <div className="fs-inline">
                        <input
                            type="range"
                            min={50}
                            max={320}
                            step={4}
                            value={col.style.width ?? draft.theme.columnWidth}
                            onChange={e => patchColumnStyle(col.id, { width: Number(e.target.value) })}
                        />
                        {col.style.width ? (
                            <button type="button" className="fs-link" onClick={() => patchColumnStyle(col.id, { width: undefined })}>
                                padrão
                            </button>
                        ) : null}
                    </div>
                </Prop>
                <Prop label="Gráfico na célula">
                    <select className="fs-input" value={chartType} onChange={e => setChart(col.id, { type: e.target.value as MicroChartType })}>
                        <option value="none">Nenhum</option>
                        <option value="databar">Barra de dados</option>
                        <option value="badge">Seta ▲▼ com valor</option>
                        <option value="sparkline">Minigráfico de tendência</option>
                        <option value="bullet">Realizado x Meta</option>
                    </select>
                </Prop>
                {chartType === "bullet" ? (
                    <>
                        <Prop label="Realizado">
                            <select className="fs-input" value={chart?.actualColumnId ?? ""} onChange={e => setChart(col.id, { actualColumnId: e.target.value || undefined })}>
                                <option value="">Selecione</option>
                                {others.map(c => (
                                    <option key={c.id} value={c.id}>
                                        {c.path.join(" › ")}
                                    </option>
                                ))}
                            </select>
                        </Prop>
                        <Prop label="Meta">
                            <select className="fs-input" value={chart?.targetColumnId ?? ""} onChange={e => setChart(col.id, { targetColumnId: e.target.value || undefined })}>
                                <option value="">Selecione</option>
                                {others.map(c => (
                                    <option key={c.id} value={c.id}>
                                        {c.path.join(" › ")}
                                    </option>
                                ))}
                            </select>
                        </Prop>
                    </>
                ) : null}
                {chartType === "badge" ? (
                    <label className="fs-check">
                        <input type="checkbox" checked={!!chart?.invertSemantic} onChange={e => setChart(col.id, { invertSemantic: e.target.checked || undefined })} />
                        Queda é boa (ex.: custos)
                    </label>
                ) : null}
                <div className="fs-props-actions">
                    <button type="button" className="fs-btn" onClick={() => patchColumnStyle(col.id, { hidden: col.style.hidden ? undefined : true })}>
                        {col.style.hidden ? "Mostrar" : "Ocultar"}
                    </button>
                    {calc ? (
                        <button type="button" className="fs-btn fs-btn-danger" onClick={() => deleteColumn(col.id)}>
                            Excluir
                        </button>
                    ) : null}
                </div>
            </>
        );
    };

    // ---- Provisão / modificação de valor ----
    /** split = dividir um valor total igualmente entre os meses escolhidos (vira provisão em cada mês). */
    const [adjKind, setAdjKind] = React.useState<AdjustmentKind | "split">("set");
    const [adjValue, setAdjValue] = React.useState("");
    const [adjScope, setAdjScope] = React.useState<"one" | "forward" | "visible" | "next">("one");
    const [adjMonths, setAdjMonths] = React.useState("12");
    const [adjNote, setAdjNote] = React.useState("");

    const parseNumber = (t: string): number | undefined => {
        let v = t.trim().replace(/^R\$\s*/i, "").replace(/%$/, "").replace(/\s/g, "");
        let neg = false;
        if (/^\(.*\)$/.test(v)) {
            neg = true;
            v = v.slice(1, -1);
        }
        v = v.replace(/\./g, "").replace(",", ".");
        if (!v) return undefined;
        const n = neg ? -Number(v) : Number(v);
        return isFinite(n) ? n : undefined;
    };

    /** Meses que recebem o ajuste, a partir da célula clicada. */
    const adjTargets = (col: ColumnModel): string[] => {
        const sameMeasure = (c: ColumnModel): boolean => c.kind === "data" && !c.derived && !c.isSubtotal && c.valueSourceIndex === col.valueSourceIndex;
        if (adjScope === "visible") return model.columns.filter(sameMeasure).map(c => c.id);
        if (adjScope === "forward" || adjScope === "next") {
            const chrono = model.allColumns.filter(sameMeasure);
            const at = Math.max(0, chrono.findIndex(c => c.id === col.id));
            const n = adjScope === "next" ? Math.max(1, Math.floor(parseNumber(adjMonths) ?? 1)) : chrono.length;
            return chrono.slice(at, at + n).map(c => c.id);
        }
        return [col.id];
    };

    /** O que for escrito agora vai para o cenário escolhido (Base não marca nada). */
    const inScenario = simulation ? { scenario: simulation } : {};
    const scenarioName = (id?: SimulationId): string => SIMULATIONS.find(x => x.id === id)?.label ?? "Base";

    const applyAdjustment = (row: ProcessedRow, col: ColumnModel): void => {
        let v = parseNumber(adjValue);
        if (v === undefined) return;
        // O usuário digita no sinal que vê; com "inverter só na exibição" voltamos ao sinal do dado.
        if ((adjKind !== "pct" || (row.kind === "calculated" && !isManualRow(row))) && row.style.signFlip === "display") v = -v;
        const targets = adjTargets(col);
        if (!targets.length) return;
        // Dividir: valor total em partes iguais (centavos que sobram vão para o último mês).
        const values: number[] = targets.map(() => v as number);
        if (adjKind === "split") {
            const part = Math.round(((v as number) / targets.length) * 100) / 100;
            values.fill(part);
            values[values.length - 1] = Math.round(((v as number) - part * (targets.length - 1)) * 100) / 100;
        }
        update(s => {
            const others = s.adjustments.filter(a => !(a.rowId === row.id && targets.includes(a.columnId) && a.scenario === simulation));
            const added: Adjustment[] = targets.map((t, i) => ({
                id: newId("adj"),
                rowId: row.id,
                columnId: t,
                kind: adjKind === "split" || (row.kind === "calculated" && !isManualRow(row)) ? "add" : adjKind,
                value: values[i],
                ...inScenario,
                ...(adjNote.trim() ? { note: adjNote.trim() } : adjKind === "split" ? { note: `dividido em ${targets.length}` } : {})
            }));
            s.adjustments = [...others, ...added];
        });
        setAdjValue("");
    };

    const setNote = (rowId: string, columnId: string, text: string): void =>
        update(s => {
            const rest = s.notes.filter(n => !(n.rowId === rowId && n.columnId === columnId));
            s.notes = text.trim() ? [...rest, { rowId, columnId, text }] : rest;
        });

    const removeAdjustments = (filter: (a: Adjustment) => boolean): void =>
        update(s => {
            s.adjustments = s.adjustments.filter(a => !filter(a));
        });

    // ---- Edição direta na célula (igual ao Excel) ----
    const [editCell, setEditCell] = React.useState<{ rowId: string; colId: string; text: string } | null>(null);
    const editRef = React.useRef<{ rowId: string; colId: string; text: string } | null>(null);
    editRef.current = editCell;

    const isEditableCell = (row?: ProcessedRow, col?: ColumnModel): boolean =>
        !!row && !!col && (row.kind === "native" || isManualRow(row)) && col.kind === "data" && !col.derived && !col.isSubtotal;

    /** Troca o valor de uma célula (o usuário digita no sinal que vê). */
    const setCellValue = (row: ProcessedRow, col: ColumnModel, value: number): void => {
        const v = row.style.signFlip === "display" ? -value : value;
        update(s => {
            const others = s.adjustments.filter(a => !(a.rowId === row.id && a.columnId === col.id && a.scenario === simulation));
            s.adjustments = [...others, { id: newId("adj"), rowId: row.id, columnId: col.id, kind: "set", value: v, ...inScenario }];
        });
    };

    const paintOf = (rowId: string, colId: string): CellPaint | undefined =>
        (draft.cellStyles ?? []).find(c => c.rowId === rowId && c.columnId === colId);

    const cellTargets = (rowId: string, colId: string): [string, string][] => {
        const key = `${rowId}|${colId}`;
        if (multi?.type === "cell" && multi.ids.includes(key)) return multi.ids.map(k => k.split("|") as [string, string]);
        return [[rowId, colId]];
    };

    const patchCellPaint = (rowId: string, colId: string, patch: Partial<CellPaint>): void =>
        update(s => {
            let list = s.cellStyles ?? [];
            for (const [r, c] of cellTargets(rowId, colId)) {
                const cur = list.find(x => x.rowId === r && x.columnId === c) ?? { rowId: r, columnId: c };
                const next: CellPaint = { ...cur, ...patch };
                (Object.keys(next) as (keyof CellPaint)[]).forEach(k => next[k] === undefined && delete next[k]);
                const rest = list.filter(x => !(x.rowId === r && x.columnId === c));
                list = next.background || next.color || next.bold ? [...rest, next] : rest;
            }
            s.cellStyles = list;
        });

    /** Troca várias células de uma vez (um único passo no desfazer). */
    const setCellsValue = (cells: [string, string][], value: number): void =>
        update(s => {
            for (const [rId, cId] of cells) {
                const row = rowsById.get(rId);
                const col = model.columns.find(c => c.id === cId);
                if (!isEditableCell(row, col) || !row) continue;
                const v = row.style.signFlip === "display" ? -value : value;
                s.adjustments = [...s.adjustments.filter(a => !(a.rowId === rId && a.columnId === cId && a.scenario === simulation)), { id: newId("adj"), rowId: rId, columnId: cId, kind: "set", value: v, ...inScenario }];
            }
        });

    const visibleRowIds = (): string[] =>
        model.rows
            .filter(r => {
                let p = r.parentId;
                while (p) {
                    if (collapsed.has(p)) return false;
                    p = rowsById.get(p)?.parentId;
                }
                return true;
            })
            .map(r => r.id);

    const rangeIds = (list: string[], a: string, b: string): string[] => {
        const i = list.indexOf(a);
        const j = list.indexOf(b);
        if (i < 0 || j < 0) return [b];
        return list.slice(Math.min(i, j), Math.max(i, j) + 1);
    };

    const toggleIn = (ids: string[], id: string): string[] => (ids.includes(id) ? ids.filter(x => x !== id) : [...ids, id]);

    /** Clique com Ctrl/Shift. Devolve true se tratou como seleção múltipla. */
    const multiClick = (type: "row" | "column" | "cell", id: string, e: React.MouseEvent): boolean => {
        const ctrl = e.ctrlKey || e.metaKey;
        if (!ctrl && !e.shiftKey) {
            setMulti(null);
            return false;
        }
        setMenu(null);
        const primary =
            selection?.type === type
                ? selection.type === "cell"
                    ? `${selection.rowId}|${selection.colId}`
                    : (selection as { id: string }).id
                : undefined;
        const base = multi?.type === type ? multi.ids : primary ? [primary] : [];
        let ids: string[];
        if (e.shiftKey && primary) {
            if (type === "row") ids = rangeIds(visibleRowIds(), primary, id);
            else if (type === "column") ids = rangeIds(model.columns.filter(c => !c.derived).map(c => c.id), primary, id);
            else {
                const [r1, c1] = primary.split("|");
                const [r2, c2] = id.split("|");
                const rows = rangeIds(navRows().map(r => r.id), r1, r2);
                const cols = rangeIds(navCols().map(c => c.id), c1, c2);
                ids = rows.flatMap(r => cols.map(c => `${r}|${c}`));
            }
            if (ctrl) ids = Array.from(new Set([...base, ...ids]));
        } else ids = toggleIn(base, id);
        if (!ids.length) {
            setMulti(null);
            setSelection(null);
            return true;
        }
        setMulti({ type, ids });
        if (!primary || !e.shiftKey) {
            const last = ids.includes(id) ? id : ids[ids.length - 1];
            if (type === "cell") {
                const [r, c] = last.split("|");
                setSelection({ type: "cell", rowId: r, colId: c });
            } else setSelection({ type, id: last } as Selection);
        }
        return true;
    };

    const multiCount = multi && multi.ids.length > 1 ? multi.ids.length : 0;

    const navRows = (): ProcessedRow[] =>
        model.rows.filter(r => {
            if (r.kind !== "native" && r.kind !== "calculated") return false;
            let p = r.parentId;
            while (p) {
                if (collapsed.has(p)) return false;
                p = rowsById.get(p)?.parentId;
            }
            return true;
        });
    const navCols = (): ColumnModel[] => model.columns.filter(c => c.kind === "data" && !c.derived);

    const moveCell = (rowId: string, colId: string, dr: number, dc: number): void => {
        const rows = navRows();
        const cols = navCols();
        const ri = rows.findIndex(r => r.id === rowId);
        const ci = cols.findIndex(c => c.id === colId);
        if (ri < 0 || ci < 0) return;
        const r = rows[Math.max(0, Math.min(rows.length - 1, ri + dr))];
        const c = cols[Math.max(0, Math.min(cols.length - 1, ci + dc))];
        setSelection({ type: "cell", rowId: r.id, colId: c.id });
    };

    const startEdit = (row: ProcessedRow, col: ColumnModel, initial?: string): void => {
        if (!isEditableCell(row, col)) return;
        let text = initial;
        if (text === undefined) {
            const cell = row.cells[model.columns.indexOf(col)];
            text = cell?.display === null || cell?.display === undefined ? "" : String(cell.display).replace(".", ",");
        }
        setSelection({ type: "cell", rowId: row.id, colId: col.id });
        setEditCell({ rowId: row.id, colId: col.id, text });
    };

    const commitEdit = (move: "down" | "up" | "right" | "left" | "none"): void => {
        const cur = editRef.current;
        if (!cur) return;
        editRef.current = null;
        setEditCell(null);
        const row = rowsById.get(cur.rowId);
        const col = model.columns.find(c => c.id === cur.colId);
        const v = parseNumber(cur.text);
        if (row && col && v !== undefined) setCellValue(row, col, v);
        if (move === "down") moveCell(cur.rowId, cur.colId, 1, 0);
        else if (move === "up") moveCell(cur.rowId, cur.colId, -1, 0);
        else if (move === "right") moveCell(cur.rowId, cur.colId, 0, 1);
        else if (move === "left") moveCell(cur.rowId, cur.colId, 0, -1);
    };

    const cancelEdit = (): void => {
        editRef.current = null;
        setEditCell(null);
    };

    // Teclado na célula selecionada: digitar edita, Enter/F2 edita, Del zera, setas andam.
    React.useEffect(() => {
        if (selection?.type !== "cell" || editCell) return;
        const onKey = (e: KeyboardEvent): void => {
            const tag = (e.target as HTMLElement | null)?.tagName;
            if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
            if (e.ctrlKey || e.metaKey || e.altKey) return;
            const row = rowsById.get(selection.rowId);
            const col = model.columns.find(c => c.id === selection.colId);
            if (!row || !col) return;
            const k = e.key;
            const go = (dr: number, dc: number): void => {
                e.preventDefault();
                moveCell(row.id, col.id, dr, dc);
            };
            if (k === "ArrowDown") go(1, 0);
            else if (k === "ArrowUp") go(-1, 0);
            else if (k === "ArrowRight") go(0, 1);
            else if (k === "ArrowLeft") go(0, -1);
            else if (k === "Tab") go(0, e.shiftKey ? -1 : 1);
            else if (k === "Enter" || k === "F2") {
                e.preventDefault();
                startEdit(row, col);
            } else if (k === "Delete") {
                e.preventDefault();
                setCellsValue(cellTargets(row.id, col.id), 0);
            } else if (k === "Backspace") {
                if (!isEditableCell(row, col)) return;
                e.preventDefault();
                startEdit(row, col, "");
            } else if (k === "Escape") setSelection(null);
            else if (/^[0-9,.\-(]$/.test(k) && isEditableCell(row, col)) {
                e.preventDefault();
                startEdit(row, col, k);
            }
        };
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
    });

    const openCellMenu = (row: ProcessedRow, col: ColumnModel, e: React.MouseEvent): void => {
        e.preventDefault();
        if (col.kind !== "data" || col.derived || (row.kind !== "native" && row.kind !== "calculated")) {
            openRowMenu(row, e);
            return;
        }
        if (!(multi?.type === "cell" && multi.ids.includes(`${row.id}|${col.id}`))) setMulti(null);
        setSelection({ type: "cell", rowId: row.id, colId: col.id });
        const cell = row.cells[model.columns.indexOf(col)];
        const paint = paintOf(row.id, col.id);
        const items: MenuItem[] = [];
        if (isEditableCell(row, col)) {
            items.push({ label: "Digitar valor (Enter)", action: () => startEdit(row, col) });
            items.push({ label: "Zerar (Del)", action: () => setCellsValue(cellTargets(row.id, col.id), 0) });
            if (cell?.adjusted && draft.adjustments.some(a => a.rowId === row.id && a.columnId === col.id)) {
                items.push({ label: "Voltar ao valor original", action: () => removeAdjustments(a => a.rowId === row.id && a.columnId === col.id) });
            }
            items.push({ label: "", separator: true });
        }
        items.push({ label: "Pintar: amarelo claro", action: () => patchCellPaint(row.id, col.id, { background: "#FFF4CC" }) });
        items.push({ label: "Pintar: laranja claro", action: () => patchCellPaint(row.id, col.id, { background: "#FFE3D1" }) });
        items.push({ label: "Pintar: azul claro", action: () => patchCellPaint(row.id, col.id, { background: "#DCE6F7" }) });
        items.push({ label: "Pintar: cinza", action: () => patchCellPaint(row.id, col.id, { background: "#EDEDED" }) });
        items.push({ label: paint?.bold ? "Tirar negrito" : "Negrito", action: () => patchCellPaint(row.id, col.id, { bold: paint?.bold ? undefined : true }) });
        if (paint) items.push({ label: "Limpar cor da célula", action: () => patchCellPaint(row.id, col.id, { background: undefined, color: undefined, bold: undefined }) });
        setMenu({ ...menuPos(e, items.length), items });
    };

    const colLabel = (id: string): string => {
        const c = model.allColumns.find(x => x.id === id);
        return c ? c.path.join(" › ") : id.replace(/^d:/, "");
    };

    /** Contas pai + totalizadores "(=)" que recebem o ajuste desta linha. */
    const affectedBy = (row: ProcessedRow): string[] => {
        const out: string[] = [];
        if (row.kind === "calculated" && draft.rows[row.id]?.informative) return out;
        if (row.kind === "calculated" && !row.parentId) {
            // Linha manual solta: entra no primeiro total "(=)" abaixo dela (e nos que partem dele).
            const totIds = new Set((model.totalizers ?? []).map(t => t.id));
            const at = model.rows.findIndex(r => r.id === row.id);
            const first = model.rows.slice(at + 1).find(r => totIds.has(r.id));
            if (first) out.push(first.id);
        }
        let p = row.parentId;
        let top = out[0] ?? row.id;
        while (p) {
            out.push(p);
            top = p;
            p = rowsById.get(p)?.parentId;
        }
        const reached = new Set([row.id, top, ...out]);
        let changed = true;
        while (changed) {
            changed = false;
            for (const t of model.totalizers ?? []) {
                if (!reached.has(t.id) && t.sources.some(src => reached.has(src))) {
                    reached.add(t.id);
                    out.push(t.id);
                    changed = true;
                }
            }
        }
        return out;
    };

    const renderCellProps = (row: ProcessedRow, col: ColumnModel): React.ReactNode => {
        const ci = model.columns.indexOf(col);
        const cell = row.cells[ci];
        const rowAdjs = draft.adjustments.filter(a => a.rowId === row.id);
        const kindLabel: Record<AdjustmentKind, string> = { add: "Provisão (+)", set: "Valor fixo", pct: "Ajuste %" };
        const fmtAdj = (a: Adjustment): string =>
            a.kind === "pct" ? `${a.value > 0 ? "+" : ""}${a.value}%` : (row.style.signFlip === "display" ? -a.value : a.value).toLocaleString("pt-BR");
        /** Linha com fórmula: só provisão e divisão (somam por cima do resultado). */
        const fxOnly = row.kind === "calculated" && !isManualRow(row);
        const shownKind = fxOnly && (adjKind === "set" || adjKind === "pct") ? "add" : adjKind;
        return (
            <>
                <div className="fs-props-title">
                    <span className="fs-code">{row.code}</span>
                    Valor da célula
                </div>
                <div className="fs-cellinfo">
                    <div><b>{row.label}</b></div>
                    <div className="fs-hint">{col.path.join(" › ")}</div>
                    <div className="fs-cellvals">
                        <span>Atual: <b>{cell?.text || "—"}</b>{cell?.adjusted ? " *" : ""}</span>
                        {cell?.adjusted && cell.original !== undefined ? (
                            <span className="fs-hint">Original: {cell.original === null ? "—" : cell.original.toLocaleString("pt-BR")}</span>
                        ) : null}
                    </div>
                </div>
                {row.kind !== "native" && row.kind !== "calculated" ? null : (
                    <>
                        {fxOnly ? (
                            <div className="fs-hint" style={{ marginBottom: 8 }}>
                                Linha com fórmula: a provisão soma por cima do resultado (fica com *), entra nas fórmulas que usam esta linha e nos totais abaixo.
                                Trocar valor e Ajustar % não valem aqui; para isso, apague a fórmula na barra <b>fx</b>.
                            </div>
                        ) : (
                            <div className="fs-hint" style={{ marginBottom: 8 }}>
                                Atalho: com a célula selecionada, <b>digite o número</b> e Enter. <b>Del</b> zera. Setas andam entre células.
                            </div>
                        )}
                        <Prop label="O que fazer">
                            <div className="fs-seg">
                                <button type="button" className={shownKind === "add" ? "active" : ""} onClick={() => setAdjKind("add")}>
                                    Provisionar
                                </button>
                                {fxOnly ? null : (
                                    <>
                                        <button type="button" className={adjKind === "set" ? "active" : ""} onClick={() => setAdjKind("set")}>
                                            Trocar
                                        </button>
                                        <button type="button" className={adjKind === "pct" ? "active" : ""} onClick={() => setAdjKind("pct")}>
                                            Ajustar %
                                        </button>
                                    </>
                                )}
                                <button
                                    type="button"
                                    className={adjKind === "split" ? "active" : ""}
                                    title="Divide um valor total em partes iguais entre os meses escolhidos (ex.: 13º de 120.000 em 12 meses)"
                                    onClick={() => {
                                        setAdjKind("split");
                                        if (adjScope === "one") setAdjScope("next");
                                    }}
                                >
                                    Dividir
                                </button>
                            </div>
                        </Prop>
                        <Prop label={shownKind === "pct" ? "Percentual (ex.: 10 ou -5)" : shownKind === "set" ? "Novo valor" : shownKind === "split" ? "Valor total a dividir (ex.: 120000)" : "Valor da provisão (ex.: 15000 ou -2000)"}>
                            <input
                                className="fs-input"
                                value={adjValue}
                                placeholder={shownKind === "pct" ? "10" : "15.000"}
                                onChange={e => setAdjValue(e.target.value)}
                                onKeyDown={e => e.key === "Enter" && applyAdjustment(row, col)}
                            />
                        </Prop>
                        <Prop label="Aplicar em">
                            <select className="fs-input" value={adjScope} onChange={e => setAdjScope(e.target.value as "one" | "forward" | "visible" | "next")}>
                                <option value="one">Só este mês</option>
                                <option value="next">Os próximos N meses (a partir deste)</option>
                                <option value="forward">Este mês em diante</option>
                                <option value="visible">Todos os meses visíveis</option>
                            </select>
                        </Prop>
                        {adjScope === "next" ? (
                            <Prop label="Quantos meses">
                                <input className="fs-input" value={adjMonths} placeholder="12" onChange={e => setAdjMonths(e.target.value)} />
                            </Prop>
                        ) : null}
                        {adjKind === "split" && parseNumber(adjValue) !== undefined ? (
                            <div className="fs-hint" style={{ marginBottom: 8 }}>
                                {(() => {
                                    const n = adjTargets(col).length;
                                    const part = (parseNumber(adjValue) as number) / Math.max(1, n);
                                    return `${part.toLocaleString("pt-BR", { maximumFractionDigits: 2 })} por mês em ${n} ${n === 1 ? "mês" : "meses"} (somado ao valor de cada mês).`;
                                })()}
                            </div>
                        ) : null}
                        <Prop label="Cenário">
                            <div className="fs-seg">
                                {[undefined, ...SIMULATIONS.map(x => x.id)].map(id => (
                                    <button key={id ?? "base"} type="button" className={simulation === id ? "active" : ""} title={id ? `Só no cenário ${scenarioName(id)}, por cima da Base. A prévia passa a mostrar ele.` : "Vale em todos os cenários"} onClick={() => onSimulation?.(id)}>
                                        {scenarioName(id)}
                                    </button>
                                ))}
                            </div>
                        </Prop>
                        <Prop label="Motivo (opcional)">
                            <input className="fs-input" value={adjNote} placeholder="ex.: provisão 13º" onChange={e => setAdjNote(e.target.value)} />
                        </Prop>
                        <button type="button" className="fs-btn fs-btn-primary" disabled={parseNumber(adjValue) === undefined} onClick={() => applyAdjustment(row, col)}>
                            Aplicar
                        </button>
                        <div className="fs-hint" style={{ marginTop: 8 }}>
                            A célula fica com *. Também atualiza:
                        </div>
                        <ul className="fs-affects">
                            {affectedBy(row).map(id => (
                                <li key={id}>{rowsById.get(id)?.label ?? id.replace(/^n:/, "")}</li>
                            ))}
                            <li className="fs-hint">e as linhas calculadas que usam essas contas</li>
                        </ul>
                    </>
                )}
                {sec("cel:nota", "Observação", () => (
                    <textarea
                        className="fs-input fs-note-input"
                        rows={3}
                        value={draft.notes.find(n => n.rowId === row.id && n.columnId === col.id)?.text ?? ""}
                        placeholder="ex.: valor inclui multa de atraso do fornecedor X"
                        onChange={e => setNote(row.id, col.id, e.target.value)}
                    />
                ), { hint: "aparece ao passar o mouse", changed: draft.notes.some(n => n.rowId === row.id && n.columnId === col.id) })}
                {sec("cel:cor", "Cor só desta célula", () => (
                    <>
                        <Line label="Fundo">
                            <ColorInput title="Fundo da célula" value={paintOf(row.id, col.id)?.background} fallback="#F2F2F2" onChange={v => patchCellPaint(row.id, col.id, { background: v })} />
                        </Line>
                        <Line label="Texto">
                            <ColorInput title="Texto da célula" value={paintOf(row.id, col.id)?.color} fallback="#000000" onChange={v => patchCellPaint(row.id, col.id, { color: v })} />
                        </Line>
                        <label className="fs-check">
                            <input type="checkbox" checked={!!paintOf(row.id, col.id)?.bold} onChange={e => patchCellPaint(row.id, col.id, { bold: e.target.checked ? true : undefined })} />
                            Negrito
                        </label>
                    </>
                ), { hint: "fundo, texto, negrito", changed: !!paintOf(row.id, col.id) })}
                {rowAdjs.length ? (
                    <>
                        <div className="fs-props-sub fs-section-row">
                            <span>Ajustes desta conta ({rowAdjs.length})</span>
                            <button type="button" className="fs-link" onClick={() => removeAdjustments(a => a.rowId === row.id)}>
                                remover todos
                            </button>
                        </div>
                        {rowAdjs.map(a => (
                            <div key={a.id} className="fs-list-item">
                                <span className="fs-list-label" title={a.note ?? ""}>
                                    {colLabel(a.columnId)} · {kindLabel[a.kind]} {fmtAdj(a)}
                                    {a.scenario ? ` · ${scenarioName(a.scenario)}` : ""}
                                    {a.note ? ` · ${a.note}` : ""}
                                </span>
                                <button type="button" className="fs-remove" title="Remover" onClick={() => removeAdjustments(x => x.id === a.id)}>
                                    ×
                                </button>
                            </div>
                        ))}
                    </>
                ) : null}
            </>
        );
    };


    // ---- Tela de cálculo ----
    const [adjCopied, setAdjCopied] = React.useState("");
    /** Provisões em colunas separadas por tabulação: cola direto no Excel ou numa carga para o banco. */
    const copyAdjustments = (): void => {
        const clean = (t: string): string => t.replace(/[\t\r\n]+/g, " ").trim();
        const kinds: Record<AdjustmentKind, string> = { add: "Provisão", set: "Valor fixo", pct: "Ajuste %" };
        const lines = draft.adjustments.map(a =>
            [rowsById.get(a.rowId)?.label ?? a.rowId, a.columnId.replace(/^d:/, ""), kinds[a.kind], a.value.toLocaleString("pt-BR", { useGrouping: false, maximumFractionDigits: 6 }), scenarioName(a.scenario), a.note ?? ""].map(clean).join("\t")
        );
        copyToClipboard(["Conta\tPeríodo\tTipo\tValor\tCenário\tMotivo", ...lines].join("\r\n")).then(ok => {
            setAdjCopied(ok ? "Copiado, cole no Excel" : "O Power BI não permitiu copiar aqui");
            window.setTimeout(() => setAdjCopied(""), 3500);
        });
    };

    const GRAND_TOTAL = "n:__grandtotal";
    const labelOfId = (id: string): string => rowsById.get(id)?.label ?? rowsById.get(id.replace(/^fx:/, ""))?.label ?? id.replace(/^n:/, "");
    const signed = (ids: string[], signs?: number[]): string =>
        ids.map((id, k) => `${k === 0 ? ((signs?.[k] ?? 1) < 0 ? "− " : "") : (signs?.[k] ?? 1) < 0 ? " − " : " + "}${labelOfId(id)}`).join("");
    const looksLikeTotal = (label: string): boolean => /^\s*(\(\s*=\s*\)|=)|total|resultado|lucro|saldo|ebitda|margem/i.test(label);
    const dataColIdx = model.columns.map((c, i) => (c.kind === "data" && !c.derived && !c.isSubtotal ? i : -1)).filter(i => i >= 0);
    /** Quantos meses a composição escolhida confere com o valor do total (antes das provisões). */
    const checkComposition = (target: ProcessedRow, pick: Record<string, 0 | 1 | -1>): { ok: number; total: number } => {
        let ok = 0;
        let total = 0;
        for (const ci of dataColIdx) {
            const tv = target.cells[ci]?.adjusted ? target.cells[ci]?.original : target.cells[ci]?.display;
            if (tv === null || tv === undefined) continue;
            let sum = 0;
            for (const [id, sg] of Object.entries(pick)) {
                if (!sg) continue;
                const c = rowsById.get(id)?.cells[ci];
                const v = c?.adjusted ? c.original : c?.display;
                sum += sg * (v ?? 0);
            }
            total++;
            if (Math.abs(sum - tv) <= Math.max(1, Math.abs(tv) * 0.002)) ok++;
        }
        return { ok, total };
    };
    const startCalcEdit = (row: ProcessedRow): void => {
        const t = (model.totalizers ?? []).find(x => x.id === row.id && x.kind === "sum");
        const pick: Record<string, 0 | 1 | -1> = {};
        t?.sources.forEach((id, k) => (pick[id] = (t.signs?.[k] ?? 1) < 0 ? -1 : 1));
        setCalcPick(pick);
        setCalcEdit(row.id);
    };
    const saveCalcEdit = (rowId: string): void => {
        const sources = Object.entries(calcPick)
            .filter(([, sg]) => sg !== 0)
            .map(([id, sg]) => ({ id, sign: sg as 1 | -1 }));
        update(s => {
            const totals = { ...(s.totals ?? {}) };
            if (sources.length) totals[rowId] = { sources };
            else delete totals[rowId];
            s.totals = Object.keys(totals).length ? totals : undefined;
        });
        setCalcEdit(null);
    };
    const resetCalcEdit = (rowId: string): void => {
        update(s => {
            if (!s.totals) return;
            const totals = { ...s.totals };
            delete totals[rowId];
            s.totals = Object.keys(totals).length ? totals : undefined;
        });
        setCalcEdit(null);
    };

    const renderCalc = (): React.ReactNode => {
        const tots = new Map((model.totalizers ?? []).map(t => [t.id, t]));
        const childrenOf = (id: string): ProcessedRow[] => model.rows.filter(r => r.parentId === id);
        const editing = calcEdit ? rowsById.get(calcEdit) : undefined;
        if (editing) {
            const at = model.rows.findIndex(r => r.id === editing.id);
            const candidates = model.rows.slice(0, at).filter(r => r.depth === 0 && (r.kind === "native" || r.kind === "calculated") && r.id !== GRAND_TOTAL);
            const chk = checkComposition(editing, calcPick);
            return (
                <>
                    <div className="fs-props-title">Composição de "{editing.label}"</div>
                    <div className="fs-hint" style={{ marginBottom: 8 }}>
                        Escolha as linhas que formam este total e o sinal de cada uma. Provisões nessas linhas passam a chegar aqui e nos totais que partem dele.
                    </div>
                    <div className={`fs-calc-check${chk.total && chk.ok === chk.total ? " ok" : " warn"}`}>
                        {chk.total
                            ? chk.ok === chk.total
                                ? `Confere com o valor do total nos ${chk.total} meses.`
                                : `Confere em ${chk.ok} de ${chk.total} meses. Revise as linhas ou os sinais.`
                            : "Sem valores para conferir."}
                    </div>
                    <div className="fs-calc-pick">
                        {candidates.map(r => (
                            <div key={r.id} className="fs-calc-pick-row">
                                <span className="fs-code">{r.code}</span>
                                <span className="fs-calc-pick-label" title={r.label}>{r.label}</span>
                                <div className="fs-seg fs-seg-sm">
                                    {([1, -1, 0] as const).map(sg => (
                                        <button
                                            key={sg}
                                            type="button"
                                            className={(calcPick[r.id] ?? 0) === sg ? "active" : ""}
                                            title={sg === 1 ? "Soma" : sg === -1 ? "Subtrai" : "Não entra"}
                                            onClick={() => setCalcPick(p => ({ ...p, [r.id]: sg }))}
                                        >
                                            {sg === 1 ? "+" : sg === -1 ? "−" : "·"}
                                        </button>
                                    ))}
                                </div>
                            </div>
                        ))}
                    </div>
                    <div className="fs-calc-actions">
                        <button type="button" className="fs-btn fs-btn-primary" onClick={() => saveCalcEdit(editing.id)}>
                            Salvar composição
                        </button>
                        {draft.totals?.[editing.id] ? (
                            <button type="button" className="fs-btn" title="Volta a descobrir a composição pelos números" onClick={() => resetCalcEdit(editing.id)}>
                                Voltar ao automático
                            </button>
                        ) : null}
                        <button type="button" className="fs-btn" onClick={() => setCalcEdit(null)}>
                            Cancelar
                        </button>
                    </div>
                </>
            );
        }
        return (
            <>
                <div className="fs-props-title">Cálculo da tabela</div>
                <div className="fs-hint" style={{ marginBottom: 8 }}>
                    Como cada linha chega no valor. Clique no nome para abrir a linha. Totais "(=)" que vêm dos dados podem ter a composição definida aqui, quando a descoberta automática não acerta.
                </div>
                <div className="fs-calc-list">
                    {model.rows
                        .filter(r => r.kind !== "separator" && r.kind !== "header")
                        .map(r => {
                            const t = tots.get(r.id);
                            const def = draft.rows[r.id];
                            const kids = r.kind === "native" && r.hasChildren ? childrenOf(r.id) : [];
                            const hasAdj = draft.adjustments.some(a => a.rowId === r.id);
                            const topNative = r.kind === "native" && r.depth === 0 && r.id !== GRAND_TOTAL;
                            let how: React.ReactNode;
                            let badge: string | null = null;
                            let warn = false;
                            if (t?.kind === "sum") {
                                how = <>= {signed(t.sources, t.signs)}</>;
                                badge = t.manual ? "definido por você" : "descoberto pelos números";
                            } else if (t?.kind === "running") {
                                how = <>= mês anterior + {labelOfId(t.sources[0])} (acumulado)</>;
                                badge = "descoberto pelos números";
                            } else if (t?.kind === "lag") {
                                how = <>= {labelOfId(t.sources[0])} do mês anterior</>;
                                badge = "descoberto pelos números";
                            } else if (r.id === GRAND_TOTAL) {
                                how = <>Total geral do Power BI</>;
                            } else if (kids.length) {
                                how = (
                                    <>
                                        Soma das {kids.length} contas abaixo: {kids.slice(0, 4).map(k => k.label).join(", ")}
                                        {kids.length > 4 ? "…" : ""}
                                    </>
                                );
                            } else if (r.kind === "calculated" && (r.formula ?? "").trim()) {
                                how = <>= {r.formula}{hasAdj ? " + provisões" : ""}</>;
                            } else if (r.kind === "calculated") {
                                how = (
                                    <>
                                        Valores digitados
                                        {def?.parentId ? <> · somam em {labelOfId(def.parentId)}</> : def?.informative ? <> · só informativa</> : <> · entram no próximo total abaixo</>}
                                    </>
                                );
                            } else {
                                how = <>Valor do Power BI{hasAdj ? " + provisões" : ""}</>;
                                if (topNative && looksLikeTotal(r.label)) {
                                    warn = true;
                                    how = <>Valor do Power BI. Parece um total, mas a composição não foi reconhecida: provisões acima não chegam nesta linha.</>;
                                }
                            }
                            return (
                                <div key={r.id} className={`fs-calc-item${warn ? " warn" : ""}`} style={{ paddingLeft: 8 + r.depth * 12 }}>
                                    <div className="fs-calc-head">
                                        <span className="fs-code">{r.code}</span>
                                        <button
                                            type="button"
                                            className="fs-calc-name"
                                            title="Abrir a linha"
                                            onClick={() => {
                                                setTab("sel");
                                                setSelection({ type: "row", id: r.id });
                                            }}
                                        >
                                            {r.label}
                                        </button>
                                        {badge ? <span className={`fs-calc-badge${t?.manual ? " mine" : ""}`}>{badge}</span> : null}
                                    </div>
                                    <div className="fs-calc-how">{how}</div>
                                    {topNative && !kids.length ? (
                                        <button type="button" className="fs-link" onClick={() => startCalcEdit(r)}>
                                            {t?.manual ? "Editar composição" : t ? "Corrigir composição" : "Definir composição"}
                                        </button>
                                    ) : null}
                                </div>
                            );
                        })}
                </div>
            </>
        );
    };

    const bar: BarAppearance = draft.theme.bar ?? {};
    const frame: FrameAppearance = draft.theme.frame ?? {};
    /** Uma opção do painel de formatação, com o controle certo para o tipo. */
    const settingTimer = React.useRef<number | undefined>(undefined);
    const renderSetting = (card: SettingCard, sl: SettingSlice): React.ReactNode => {
        const set = (v: string | number | boolean): void => onSetting?.(card.name, sl.name, sl.kind, v);
        // Seletor de cor dispara a cada movimento do arraste: grava só quando para (cada gravação recarrega o visual).
        const setSoon = (v: string): void => {
            window.clearTimeout(settingTimer.current);
            settingTimer.current = window.setTimeout(() => set(v), 250);
        };
        switch (sl.kind) {
            case "toggle":
                return (
                    <label key={sl.name} className="fs-cfg-row fs-cfg-toggle">
                        <span>{sl.displayName}</span>
                        <button type="button" role="switch" aria-checked={!!sl.value} className={`fs-switch${sl.value ? " on" : ""}`} onClick={() => set(!sl.value)}>
                            <i />
                        </button>
                    </label>
                );
            case "dropdown":
                return (
                    <Prop key={sl.name} label={sl.displayName}>
                        <select className="fs-input" value={String(sl.value)} onChange={e => set(e.target.value)}>
                            {(sl.items ?? []).map(i => (
                                <option key={i.value} value={i.value}>
                                    {i.displayName}
                                </option>
                            ))}
                        </select>
                    </Prop>
                );
            case "color":
                return (
                    <Prop key={sl.name} label={sl.displayName}>
                        <SwatchPicker title={sl.displayName} value={String(sl.value)} fallback={String(sl.value)} onChange={v => v && setSoon(v)} />
                    </Prop>
                );
            case "number":
                return (
                    <Prop key={sl.name} label={sl.displayName}>
                        <input
                            key={String(sl.value)}
                            type="number"
                            className="fs-input fs-input-sm"
                            defaultValue={Number(sl.value)}
                            min={sl.min}
                            max={sl.max}
                            onBlur={e => e.target.value !== "" && Number(e.target.value) !== sl.value && set(Number(e.target.value))}
                            onKeyDown={e => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
                        />
                    </Prop>
                );
            default:
                return (
                    <Prop key={sl.name} label={sl.displayName}>
                        <input
                            key={String(sl.value)}
                            className="fs-input"
                            defaultValue={String(sl.value)}
                            onBlur={e => e.target.value !== sl.value && set(e.target.value)}
                            onKeyDown={e => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
                        />
                    </Prop>
                );
        }
    };

    React.useLayoutEffect(() => {
        const root = generalRef.current?.querySelector<HTMLElement>("[data-group]");
        if (!root) return;
        const q = normText(cfgQuery);
        const has = (el: Element): boolean => normText(el.textContent ?? "").includes(q);
        let any = false;
        root.querySelectorAll<HTMLElement>(".fs-sec").forEach(el => {
            // Bateu o título da seção: mostra ela inteira. Senão, só as opções que batem.
            const whole = has(el.querySelector(".fs-sec-head span") as Element);
            let show = whole;
            el.querySelectorAll<HTMLElement>(".fs-prop, .fs-check").forEach(it => {
                const ok = whole || has(it);
                it.classList.toggle("fs-search-hidden", !ok);
                if (ok) show = true;
            });
            el.classList.toggle("fs-search-hidden", !show);
            if (show) any = true;
        });
        root.classList.toggle("fs-search-hidden", !any);
        generalRef.current?.querySelector(".fs-search-none")?.classList.toggle("fs-search-hidden", any);
    });

    /** Busca nas duas abas de uma vez. */
    const renderSearch = (): React.ReactNode => {
        const q = normText(cfgQuery);
        const hits = cards
            .map(c => ({ card: c, slices: c.slices.filter(sl => normText(sl.displayName).includes(q) || normText(c.displayName).includes(q)) }))
            .filter(x => x.slices.length);
        return (
            <div className="fs-search-results" ref={generalRef}>
                <div className="fs-search-group" data-group>
                    <div className="fs-search-card">Estilo</div>
                    {renderStyle()}
                </div>
                {hits.length ? <div className="fs-search-card">Opções</div> : null}
                {hits.map(({ card, slices }) => (
                    <div key={card.name}>
                        <div className="fs-props-sub">{card.displayName}</div>
                        {slices.map(sl => renderSetting(card, sl))}
                    </div>
                ))}
                {hits.length ? null : <div className="fs-search-none">Nenhuma opção com "{cfgQuery}". Tente outra palavra, como "negativos" ou "largura".</div>}
            </div>
        );
    };

    const THEMES: [ThemeStyle, string][] = [["minimal", "Minimalista"], ["bw", "Cabeçalho escuro"], ["card", "Cartão"], ["statement", "Demonstrativo"]];

    /** Código do estilo da tabela inteira (tema, cores, números, barra e moldura), para colar em outro relatório. */
    const pasteLook = (): void => {
        try {
            const raw = JSON.parse((lookPaste ?? "").trim().replace(new RegExp(`^${LOOK_CODE}`), "")) as Record<string, unknown>;
            if (!raw || typeof raw !== "object" || typeof raw.style !== "string") throw new Error("formato");
            const theme = normalizeSpec({ theme: raw }).spec.theme;
            update(s => (s.theme = theme));
            setLookPaste(null);
            setLookMsg({ kind: "ok", text: "Estilo aplicado. Confira e clique em Salvar." });
        } catch {
            setLookMsg({ kind: "err", text: "Código não reconhecido. Copie de novo no outro relatório." });
        }
    };

    /** Aba Estilo: a tabela inteira. */
    const renderStyle = (): React.ReactNode => {
        const t = draft.theme;
        const base = { ...DEFAULT_THEME, ...applyThemeStyle(t.style) };
        const shapeNow = bar.shape ?? panelBar.shape;
        const colorNow = bar.color ?? panelBar.color;
        const frameBg = withTransparency(frame.background ?? "#FFFFFF", frame.backgroundTransparency ?? 0);
        const diff = (...keys: (keyof FinancialSpec["theme"])[]): boolean => keys.some(k => JSON.stringify(t[k]) !== JSON.stringify(base[k]));
        return (
            <>
                <div className="fs-tab-note">Vale para a tabela inteira. Fica gravado ao clicar em <b>Salvar</b>.</div>
                {sec("tema", "Tema", () => (
                    <Prop label="Escolha um ponto de partida">
                        <div className="fs-themes">
                            {THEMES.map(([k, l]) => (
                                <button key={k} type="button" className={`fs-theme-pick${t.style === k ? " active" : ""}`} aria-pressed={t.style === k} onClick={() => setTheme(applyThemeStyle(k))}>
                                    <ThemeSample t={applyThemeStyle(k)} />
                                    {l}
                                </button>
                            ))}
                        </div>
                    </Prop>
                ), { open: true })}
                {sec("num", "Números", () => (
                    <>
                        <Prop label="Moeda">
                            <div className="fs-seg">
                                {[["", "Nenhum"], ["R$ ", "R$"], ["US$ ", "US$"], ["€ ", "€"]].map(([v, l]) => (
                                    <button key={l} type="button" className={(draft.theme.valuePrefix ?? "") === v ? "active" : ""} onClick={() => setTheme({ valuePrefix: v })}>
                                        {l}
                                    </button>
                                ))}
                            </div>
                        </Prop>
                        <Prop label="Casas decimais">
                            <div className="fs-seg">
                                {[-1, 0, 1, 2, 3].map(n => (
                                    <button key={n} type="button" className={(draft.theme.valueDecimals ?? -1) === n ? "active" : ""} onClick={() => setTheme({ valueDecimals: n })}>
                                        {n < 0 ? "Padrão" : n}
                                    </button>
                                ))}
                            </div>
                        </Prop>
                        <Prop label="Negativos">
                            <div className="fs-seg">
                                <button type="button" className={draft.theme.negativeStyle !== "minus" ? "active" : ""} onClick={() => setTheme({ negativeStyle: "parens" })}>
                                    (1.234)
                                </button>
                                <button type="button" className={draft.theme.negativeStyle === "minus" ? "active" : ""} onClick={() => setTheme({ negativeStyle: "minus" })}>
                                    -1.234
                                </button>
                            </div>
                        </Prop>
                        <Prop label="Valores vazios">
                            <div className="fs-seg">
                                {([["blank", "Em branco"], ["dash", "-"], ["zero", "0"]] as const).map(([v, l]) => (
                                    <button key={v} type="button" className={(draft.theme.blankStyle ?? "blank") === v ? "active" : ""} onClick={() => setTheme({ blankStyle: v })}>
                                        {l}
                                    </button>
                                ))}
                            </div>
                        </Prop>
                        <div className="fs-inline">
                            <label className="fs-check">
                                <input type="checkbox" checked={draft.theme.negativeRed !== false} onChange={e => setTheme({ negativeRed: e.target.checked })} />
                                Negativos em vermelho
                            </label>
                            {draft.theme.negativeRed !== false ? (
                                <ColorInput title="Cor dos negativos" value={(draft.theme.negativeColor || "#C0392B").toUpperCase() === "#C0392B" ? undefined : draft.theme.negativeColor} fallback="#C0392B" onChange={v => setTheme({ negativeColor: v ?? "#C0392B" })} />
                            ) : null}
                        </div>
                    </>
                ), { open: true, changed: diff("valuePrefix", "valueDecimals", "negativeStyle", "blankStyle", "negativeRed", "negativeColor") })}
                {sec("letra", "Letra", () => (
                    <>
                        <Prop label="Fonte">
                            <select
                                className="fs-input"
                                value={draft.theme.fontFamily || "Segoe UI"}
                                style={{ fontFamily: draft.theme.fontFamily || "Segoe UI" }}
                                onChange={e => setTheme({ fontFamily: e.target.value })}
                            >
                                {FONT_FAMILIES.map(f => (
                                    <option key={f} value={f} style={{ fontFamily: f }}>
                                        {f}
                                    </option>
                                ))}
                            </select>
                        </Prop>
                        <Prop label={`Tamanho da fonte: ${draft.theme.fontSize}px`}>
                            <input type="range" min={9} max={18} step={1} value={draft.theme.fontSize} onChange={e => setTheme({ fontSize: Number(e.target.value) })} />
                        </Prop>
                        <label className="fs-check">
                            <input type="checkbox" checked={draft.theme.headerUppercase} onChange={e => setTheme({ headerUppercase: e.target.checked })} />
                            Cabeçalho em caixa alta
                        </label>
                    </>
                ), { hint: "fonte, tamanho", changed: diff("fontFamily", "fontSize", "headerUppercase") })}
                {sec("linhas", "Linhas e espaço", () => (
                    <>
                        <Prop label="Linhas horizontais">
                            <div className="fs-seg">
                                {([["thin", "Finas"], ["zebra", "Zebrado"], ["none", "Nenhuma"]] as [HorizontalLines, string][]).map(([k, l]) => (
                                    <button key={k} type="button" className={draft.theme.horizontalLines === k ? "active" : ""} onClick={() => setTheme({ horizontalLines: k })}>
                                        {l}
                                    </button>
                                ))}
                            </div>
                        </Prop>
                        <label className="fs-check">
                            <input type="checkbox" checked={draft.theme.verticalLines} onChange={e => setTheme({ verticalLines: e.target.checked })} />
                            Linhas verticais entre colunas
                        </label>
                        <Prop label={`Largura das colunas: ${draft.theme.columnWidth}px`}>
                            <input type="range" min={60} max={240} step={4} value={draft.theme.columnWidth} onChange={e => setTheme({ columnWidth: Number(e.target.value) })} />
                        </Prop>
                        <Prop label={`Largura da coluna de contas: ${draft.theme.labelWidth}px`}>
                            <input type="range" min={140} max={520} step={10} value={draft.theme.labelWidth} onChange={e => setTheme({ labelWidth: Number(e.target.value) })} />
                        </Prop>
                        <Prop label="Altura das linhas">
                            <div className="fs-seg">
                                {([["compact", "Compacta"], ["normal", "Normal"], ["comfortable", "Espaçosa"]] as [FinancialSpec["theme"]["density"], string][]).map(([k, l]) => (
                                    <button key={k} type="button" className={draft.theme.density === k ? "active" : ""} onClick={() => setTheme({ density: k })}>
                                        {l}
                                    </button>
                                ))}
                            </div>
                        </Prop>
                    </>
                ), { hint: "grade, larguras, altura", changed: diff("horizontalLines", "verticalLines", "columnWidth", "labelWidth", "density") })}
                {sec("cores", "Cores da tabela", () => (
                    <>
                    <Line label="Texto">
                        <ColorInput title="Texto" value={t.textColor.toLowerCase() === base.textColor.toLowerCase() ? undefined : t.textColor} fallback={base.textColor} onChange={v => setTheme({ textColor: v ?? base.textColor })} />
                    </Line>
                    <Line label="Fundo">
                        <ColorInput title="Fundo" value={t.backgroundColor.toLowerCase() === base.backgroundColor.toLowerCase() ? undefined : t.backgroundColor} fallback={base.backgroundColor} onChange={v => setTheme({ backgroundColor: v ?? base.backgroundColor })} />
                    </Line>
                    <Line label="Fundo do cabeçalho">
                        <ColorInput title="Fundo do cabeçalho" value={t.headerBackground.toLowerCase() === base.headerBackground.toLowerCase() ? undefined : t.headerBackground} fallback={base.headerBackground} onChange={v => setTheme({ headerBackground: v ?? base.headerBackground })} />
                    </Line>
                    <Line label="Texto do cabeçalho">
                        <ColorInput title="Texto do cabeçalho" value={t.headerTextColor.toLowerCase() === base.headerTextColor.toLowerCase() ? undefined : t.headerTextColor} fallback={base.headerTextColor} onChange={v => setTheme({ headerTextColor: v ?? base.headerTextColor })} />
                    </Line>
                    <Line label="Fundo do Destaque">
                        <ColorInput title="Fundo do Destaque" value={t.kpiBackground.toLowerCase() === base.kpiBackground.toLowerCase() ? undefined : t.kpiBackground} fallback={base.kpiBackground} onChange={v => setTheme({ kpiBackground: v ?? base.kpiBackground })} />
                    </Line>
                    <Line label="Linhas de Total">
                        <ColorInput title="Linhas de Total" value={t.accentColor.toLowerCase() === base.accentColor.toLowerCase() ? undefined : t.accentColor} fallback={base.accentColor} onChange={v => setTheme({ accentColor: v ?? base.accentColor })} />
                    </Line>
                    <Line label="Linhas da grade">
                        <ColorInput title="Linhas da grade" value={t.gridLineColor.toLowerCase() === base.gridLineColor.toLowerCase() ? undefined : t.gridLineColor} fallback={base.gridLineColor} onChange={v => setTheme({ gridLineColor: v ?? base.gridLineColor })} />
                    </Line>
                        <button type="button" className="fs-link" onClick={() => setTheme(applyThemeStyle(t.style))}>
                            ↺ Voltar às cores do tema
                        </button>
                    </>
                ), { hint: "texto, cabeçalho, totais", changed: diff("textColor", "backgroundColor", "headerBackground", "headerTextColor", "kpiBackground", "accentColor", "gridLineColor") })}
                {sec("bar", "Barra de botões", () => (
                    <div className="fs-ap">
                        <div className="fs-ap-preview">
                            <BarSample full cls={barClassName(draft.theme.bar, panelBar.color, panelBar.shape)} />
                        </div>

                        <Prop label="Cores prontas">
                        <div className="fs-ap-grid">
                            {BAR_COLOR_CHOICES.map(([k, l]) => (
                                <button key={l} type="button" className={`fs-ap-card${bar.color === k ? " active" : ""}`} onClick={() => setBar({ color: k })}>
                                    <BarSample cls={`fs-bar fs-color-${k ?? panelBar.color} fs-shape-${shapeNow}`} />
                                    <span>{l}</span>
                                </button>
                            ))}
                        </div>
                        </Prop>

                        <Prop label="Formato dos botões">
                        <div className="fs-ap-grid">
                            {BAR_SHAPE_CHOICES.map(([k, l]) => (
                                <button key={l} type="button" className={`fs-ap-card${bar.shape === k ? " active" : ""}`} onClick={() => setBar({ shape: k })}>
                                    <BarSample cls={`fs-bar fs-color-${colorNow} fs-shape-${k ?? panelBar.shape}`} />
                                    <span>{l}</span>
                                </button>
                            ))}
                        </div>
                        </Prop>

                        <div className="fs-props-sub">Cores da barra</div>
                        <Prop label="Fundo da barra">
                            <SwatchPicker title="Fundo da barra" value={bar.background} fallback="#FFFFFF" onChange={v => setBar({ background: v })} />
                        </Prop>
                        <Prop label="Transparência da barra">
                            <Slider value={bar.backgroundTransparency ?? 0} min={0} max={100} step={5} unit="%" onChange={v => setBar({ backgroundTransparency: v || undefined })} />
                        </Prop>
                        <Prop label="Fundo dos botões">
                            <SwatchPicker title="Fundo dos botões" value={bar.buttonBackground} fallback="#FFFFFF" onChange={v => setBar({ buttonBackground: v })} />
                        </Prop>
                        <Prop label="Transparência dos botões">
                            <Slider value={bar.buttonTransparency ?? 0} min={0} max={100} step={5} unit="%" onChange={v => setBar({ buttonTransparency: v || undefined })} />
                        </Prop>
                        <Prop label="Texto dos botões">
                            <SwatchPicker title="Texto dos botões" value={bar.buttonText} fallback="#444444" onChange={v => setBar({ buttonText: v })} />
                        </Prop>
                        <Prop label="Botão ligado: fundo">
                            <SwatchPicker title="Fundo do botão ligado" value={bar.activeBackground} fallback="#111111" onChange={v => setBar({ activeBackground: v })} />
                        </Prop>
                        <Prop label="Botão ligado: texto">
                            <SwatchPicker title="Texto do botão ligado" value={bar.activeText} fallback="#FFFFFF" onChange={v => setBar({ activeText: v })} />
                        </Prop>

                        <div className="fs-props-sub">Borda dos botões</div>
                        <Prop label="Cor da borda">
                            <SwatchPicker title="Cor da borda dos botões" value={bar.borderColor} fallback="#D0D0D0" onChange={v => setBar({ borderColor: v })} />
                        </Prop>
                        <Prop label="Espessura">
                            <Slider value={bar.borderWidth ?? 1} min={0} max={4} unit="px" muted={bar.borderWidth === undefined} onChange={v => setBar({ borderWidth: v })} />
                        </Prop>
                        <Prop label="Arredondamento">
                            <Slider value={bar.radius ?? 3} min={0} max={24} unit="px" muted={bar.radius === undefined} onChange={v => setBar({ radius: v })} />
                        </Prop>
                        {draft.theme.bar ? (
                            <button type="button" className="fs-link" onClick={() => setBar(null)}>
                                ↺ Voltar a barra ao padrão do painel
                            </button>
                        ) : null}

                    </div>
                ), { hint: "cores e formato", changed: !!t.bar })}
                {sec("frame", "Fundo e borda do visual", () => (
                    <div className="fs-ap">
                        <div className="fs-ap-frame-preview">
                            <div
                                className="fs-ap-frame-box"
                                style={{
                                    background: frameBg,
                                    border: frame.borderWidth ? `${frame.borderWidth}px solid ${frame.borderColor ?? "#D0D0D0"}` : "1px dashed #C9CBD0",
                                    borderRadius: frame.radius ?? 0
                                }}
                            >
                                <div className="fs-ap-frame-row" style={{ background: withTransparency(draft.theme.backgroundColor, frame.tableTransparency ?? 0) }}>
                                    <span>Receita Líquida</span>
                                    <b>1.409.883</b>
                                </div>
                                <div className="fs-ap-frame-row" style={{ background: withTransparency(draft.theme.backgroundColor, frame.tableTransparency ?? 0) }}>
                                    <span>(-) Deduções</span>
                                    <b>(84.432)</b>
                                </div>
                            </div>
                        </div>
                        <Prop label="Fundo do visual">
                            <SwatchPicker title="Fundo do visual" value={frame.background} fallback="#FFFFFF" onChange={v => setFrame({ background: v })} />
                        </Prop>
                        <Prop label="Transparência do fundo">
                            <Slider value={frame.backgroundTransparency ?? 0} min={0} max={100} step={5} unit="%" onChange={v => setFrame({ backgroundTransparency: v || undefined })} />
                        </Prop>
                        <Prop label="Transparência da tabela">
                            <Slider value={frame.tableTransparency ?? 0} min={0} max={100} step={5} unit="%" onChange={v => setFrame({ tableTransparency: v || undefined })} />
                        </Prop>
                        <Prop label="Cor da borda">
                            <SwatchPicker title="Cor da borda do visual" value={frame.borderColor} fallback="#D0D0D0" onChange={v => setFrame({ borderColor: v })} />
                        </Prop>
                        <Prop label="Espessura da borda">
                            <Slider value={frame.borderWidth ?? 0} min={0} max={8} unit="px" onChange={v => setFrame({ borderWidth: v || undefined })} />
                        </Prop>
                        <Prop label="Cantos arredondados">
                            <Slider value={frame.radius ?? 0} min={0} max={32} unit="px" onChange={v => setFrame({ radius: v || undefined })} />
                        </Prop>
                        {draft.theme.frame ? (
                            <button type="button" className="fs-link" onClick={() => setFrame(null)}>
                                ↺ Voltar fundo e borda ao padrão
                            </button>
                        ) : null}
                    </div>
                ), { hint: "moldura, transparência", changed: !!t.frame })}
                {sec("levar", "Usar este estilo em outro relatório", () => (
                    <>
                        <div className="fs-hint">Copie o código aqui e cole nesta mesma seção do outro relatório. Leva tema, cores, números, letra, barra e moldura.</div>
                        <div className="fs-inline">
                            <button
                                type="button"
                                className="fs-btn"
                                onClick={() => copyText(LOOK_CODE + JSON.stringify(t), null).then(ok => setLookMsg(ok ? { kind: "ok", text: "Estilo copiado." } : { kind: "err", text: "Não foi possível copiar aqui." }))}
                            >
                                Copiar estilo
                            </button>
                            <button type="button" className="fs-btn" onClick={() => { setLookMsg(null); setLookPaste(lookPaste === null ? "" : null); }}>
                                Colar estilo
                            </button>
                        </div>
                        {lookPaste !== null ? (
                            <>
                                <textarea className="fs-input fs-note-input" rows={3} autoFocus value={lookPaste} placeholder="Cole aqui o código copiado" onChange={e => setLookPaste(e.target.value)} />
                                <button type="button" className="fs-btn fs-btn-primary" disabled={!lookPaste.trim()} onClick={pasteLook}>
                                    Aplicar estilo
                                </button>
                            </>
                        ) : null}
                        {lookMsg ? <div className={`fs-msg fs-msg-${lookMsg.kind}`}>{lookMsg.text}</div> : null}
                    </>
                ))}
                <button
                    type="button"
                    className="fs-link fs-clear"
                    onClick={() =>
                        setConfirm({
                            title: "Voltar ao estilo padrão",
                            body: "Tema, cores, números, letra, barra e moldura voltam ao preto e branco padrão. Linhas, fórmulas e provisões ficam como estão. Dá para desfazer.",
                            label: "Voltar ao padrão",
                            action: () => update(s => (s.theme = { ...DEFAULT_THEME }))
                        })
                    }
                >
                    ↺ Voltar tudo ao estilo padrão
                </button>
            </>
        );
    };

    const renderAdvanced = (): React.ReactNode => (
        <>
            <label className="fs-check">
                <input type="checkbox" checked={draft.masterDetail.enabled} onChange={e => update(s => (s.masterDetail.enabled = e.target.checked))} />
                Detalhe ao clicar na linha (mini-gráfico)
            </label>
            <label className="fs-check">
                <input type="checkbox" checked={draft.theme.showRowCodes} onChange={e => update(s => (s.theme = { ...s.theme, showRowCodes: e.target.checked }))} />
                Mostrar códigos R1, R2... no relatório
            </label>
            <button
                type="button"
                className="fs-link fs-advanced-toggle"
                onClick={() => {
                    setShowAdvanced(v => !v);
                    setJsonText(serializeSpec(draft, true));
                    setJsonMsg(null);
                }}
            >
                {showAdvanced ? "▾" : "▸"} Modelo JSON (copiar para outro relatório)
            </button>
            {showAdvanced ? (
                <div className="fs-json">
                    <textarea ref={jsonRef} className="fs-json-editor" spellCheck={false} value={jsonText} onChange={e => setJsonText(e.target.value)} />
                    <div className="fs-inline">
                        <button
                            type="button"
                            className="fs-btn"
                            onClick={() => copyText(jsonText, jsonRef.current).then(ok => setJsonMsg(ok ? { kind: "ok", text: "Copiado." } : { kind: "err", text: "Use Ctrl+C (texto selecionado)." }))}
                        >
                            Copiar
                        </button>
                        <button
                            type="button"
                            className="fs-btn"
                            onClick={() => {
                                try {
                                    const res = normalizeSpec(JSON.parse(jsonText));
                                    if (res.errors.length) setJsonMsg({ kind: "err", text: res.errors[0] });
                                    else {
                                        onChange(res.spec);
                                        setJsonMsg({ kind: "ok", text: "Importado. Confira e clique em Salvar." });
                                    }
                                } catch (err) {
                                    setJsonMsg({ kind: "err", text: `JSON inválido: ${err instanceof Error ? err.message : String(err)}` });
                                }
                            }}
                        >
                            Importar
                        </button>
                        <button
                            type="button"
                            className="fs-btn fs-btn-danger"
                            onClick={() =>
                                setConfirm({
                                    title: "Limpar tudo",
                                    body: "Remove linhas calculadas, estilos, colunas e nomes alterados. Os dados não são afetados. Dá para desfazer.",
                                    label: "Limpar",
                                    action: () => {
                                        const empty = normalizeSpec({}).spec;
                                        empty.theme = draft.theme;
                                        onChange(empty);
                                    }
                                })
                            }
                        >
                            Limpar tudo
                        </button>
                    </div>
                    {jsonMsg ? <div className={`fs-msg fs-msg-${jsonMsg.kind}`}>{jsonMsg.text}</div> : null}
                </div>
            ) : null}
        </>
    );

    /** Aba Opções: o que aparece e como o relatório se comporta. */
    const renderOptions = (): React.ReactNode => (
        <>
            <div className="fs-tab-note">O que aparece e como o relatório se comporta. <b>Muda e grava na hora.</b></div>
            {cards.map(c => sec(`opt:${c.name}`, c.displayName, () => c.slices.map(sl => renderSetting(c, sl)), { hint: CARD_HINTS[c.name] }))}
            {sec("adv", "Avançado", renderAdvanced, { hint: "detalhe, códigos, modelo JSON" })}
        </>
    );

    /** Aba Seleção sem nada selecionado: por onde começar. */
    const renderStart = (): React.ReactNode => {
        const firstRow = model.rows.find(r => r.kind === "native" && r.hasValues);
        const firstCol = model.columns.find(c => c.kind === "data" && !c.derived && !c.isSubtotal);
        const go = (label: string, hint: string, action: () => void): React.ReactNode => (
            <button key={label} type="button" className="fs-start" onClick={action}>
                <b>{label}</b>
                <small>{hint}</small>
            </button>
        );
        return (
            <>
                <div className="fs-props-title">Clique na tabela para editar</div>
                <div className="fs-hint">{matrixEditor ? "Ou comece por aqui:" : "Nome da conta, cabeçalho do mês ou um valor. Ou comece por aqui:"}</div>
                <div className="fs-starts">
                    {matrixEditor || showBsPreview ? null : (
                        <>
                            {go("Criar uma linha", "Com fórmula ou com valores digitados", () => insertRowAt("calculated", undefined, "below"))}
                            {firstRow && firstCol ? go("Lançar uma provisão", "Escolha a célula, digite o valor e os meses", () => setSelection({ type: "cell", rowId: firstRow.id, colId: firstCol.id })) : null}
                        </>
                    )}
                    {go("Mudar o estilo", "Tema, números, letra, cores e barra", () => setTab("style"))}
                    {go("Escolher o que aparece", "Períodos, botões, totais e análises", () => setTab("opts"))}
                </div>
                {draft.calculatedColumns.length ? (
                    <>
                        <div className="fs-props-sub">Colunas calculadas</div>
                        {draft.calculatedColumns.map(c => (
                            <div key={c.id} className="fs-list-item" onClick={() => setSelection({ type: "column", id: c.id })}>
                                <span className="fs-code">{c.code}</span>
                                <span className="fs-list-label">{c.label}</span>
                                <button
                                    type="button"
                                    className="fs-remove"
                                    title="Excluir"
                                    onClick={e => {
                                        e.stopPropagation();
                                        deleteColumn(c.id);
                                    }}
                                >
                                    ×
                                </button>
                            </div>
                        ))}
                    </>
                ) : null}
                {model.allColumns.some(c => c.style.hidden) ? (
                    <>
                        <div className="fs-props-sub">Colunas ocultas</div>
                        {model.allColumns
                            .filter(c => c.style.hidden)
                            .map(c => (
                                <div key={c.id} className="fs-list-item">
                                    <span className="fs-list-label">{c.path.join(" › ")}</span>
                                    <button type="button" className="fs-link" onClick={() => patchColumnStyle(c.id, { hidden: undefined })}>
                                        mostrar
                                    </button>
                                </div>
                            ))}
                    </>
                ) : null}
                {draft.notes.length ? (
                    <>
                        <div className="fs-props-sub fs-section-row">
                            <span>Observações ({draft.notes.length})</span>
                            <button
                                type="button"
                                className="fs-link"
                                onClick={() =>
                                    setConfirm({
                                        title: "Remover observações",
                                        body: "Remover todas as observações das células?",
                                        label: "Remover",
                                        action: () => update(s => (s.notes = []))
                                    })
                                }
                            >
                                remover todas
                            </button>
                        </div>
                        {draft.notes.map(n => (
                            <div
                                key={`${n.rowId}|${n.columnId}`}
                                className="fs-list-item"
                                onClick={() => model.columns.some(c => c.id === n.columnId) && setSelection({ type: "cell", rowId: n.rowId, colId: n.columnId })}
                            >
                                <span className="fs-list-label" title={n.text}>
                                    <b>{rowsById.get(n.rowId)?.label ?? n.rowId.replace(/^n:/, "")}</b> · {colLabel(n.columnId)}: {n.text}
                                </span>
                                <button
                                    type="button"
                                    className="fs-remove"
                                    title="Remover"
                                    onClick={e => {
                                        e.stopPropagation();
                                        setNote(n.rowId, n.columnId, "");
                                    }}
                                >
                                    ×
                                </button>
                            </div>
                        ))}
                    </>
                ) : null}
                {draft.adjustments.length ? (
                    <>
                        <div className="fs-props-sub fs-section-row">
                            <span>Provisões e valores modificados ({draft.adjustments.length})</span>
                            <button
                                type="button"
                                className="fs-link"
                                onClick={() =>
                                    setConfirm({
                                        title: "Remover ajustes",
                                        body: "Remover todas as provisões e valores modificados?",
                                        label: "Remover",
                                        action: () => removeAdjustments(() => true)
                                    })
                                }
                            >
                                remover todos
                            </button>
                        </div>
                        <div className="fs-hint">Clique numa célula de valor para provisionar ou modificar.</div>
                        <button type="button" className="fs-btn" title="Conta, período, tipo, valor, cenário e motivo, em colunas para colar no Excel" onClick={copyAdjustments}>
                            {adjCopied || "Copiar lista de provisões"}
                        </button>
                    </>
                ) : null}
                <details className="fs-tip">
                <summary>Dicas e atalhos</summary>
                {matrixEditor ? (
                    <ul className="fs-howto">
                        <li><b>▾</b> no cabeçalho de cada coluna: renomear, ícone, ordenar, agrupar e <b>Personalizar coluna</b> (tipo, largura, cores e regras).</li>
                        <li><b>⚙</b> na barra da tabela: título, linhas por página, busca por coluna, gráficos, total e exportar.</li>
                        <li><b>Matriz · Degraus · Tabela</b> muda o formato; <b>Campos</b> escolhe níveis, colunas e a ordem.</li>
                        <li>Clique na barra ou no rodapé da prévia para abrir as opções deles.</li>
                        <li>Essas opções ficam salvas na hora. O que está na aba <b>Estilo</b> vale ao clicar em <b>Salvar</b>.</li>
                    </ul>
                ) : showBsPreview ? (
                    <ul className="fs-howto">
                        <li><b>Clique</b> numa conta da prévia para editar nome, cores, letra e o <b>Lado no balanço</b>.</li>
                        <li>Para fórmulas, provisões e observações por mês, troque para <b>Tabela</b> no topo.</li>
                    </ul>
                ) : (
                    <ul className="fs-howto">
                        <li><b>Clique</b> numa linha ou cabeçalho para editar.</li>
                        <li><b>Botão direito</b> para inserir linha/coluna, ocultar ou excluir.</li>
                        <li><b>Duplo clique</b> numa linha calculada abre a fórmula.</li>
                        <li>Com a barra <b>fx</b> ativa, clique nas linhas para montar a conta.</li>
                    </ul>
                )}
                </details>
            </>
        );
    };

    // -----------------------------------------------------------------------

    const fxEnabled = editingFormula.editable;
    const searching = !!cfgQuery.trim();

    return (
        <div className="fs-studio fs-studio-light" ref={rootRef} onClick={() => { if (menu) setMenu(null); if (openMenu) setOpenMenu(null); }}>
            {specError ? (
                <div className="fs-spec-error" role="alert" title={specError}>
                    <b>O modelo salvo neste visual não pôde ser lido</b> e a tabela abriu sem linhas criadas, fórmulas e provisões.
                    Se salvar agora, o texto original fica guardado como cópia de segurança (propriedade <code>specBackup</code>) para recuperação.
                </div>
            ) : null}
            {/* Cabeçalho */}
            <div className="fs-sh">
                <div className="fs-sh-title">
                    <span className="fs-sh-icon" aria-hidden="true">
                        <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
                            <rect x="2" y="2.5" width="12" height="11" rx="2" />
                            <path d="M2 6h12M6 6v7.5" />
                        </svg>
                    </span>
                    <span className="fs-sh-name">Editar tabela</span>
                    <span className={`fs-pill${dirty ? " warn" : " ok"}`}>
                        <i />
                        {dirty ? "Falta salvar" : "Salvo"}
                    </span>
                </div>
                <div className="fs-sh-actions">
                    <select className="fs-input fs-input-sm" value={statementType} onChange={e => onStatementTypeChange(e.target.value as StatementType)} title="Tipo de tabela">
                        <option value="dre">Financeiro (DRE / DFC)</option>
                        <option value="balance">Balanço Patrimonial</option>
                        <option value="matrix">Matriz simples</option>
                    </select>
                    <button type="button" className="fs-btn" disabled={!canUndo} onClick={onUndo} title="Desfazer (Ctrl+Z)">
                        ↶
                    </button>
                    <button type="button" className="fs-btn" disabled={!canRedo} onClick={onRedo} title="Refazer (Ctrl+Y)">
                        ↷
                    </button>
                    <button
                        type="button"
                        className="fs-btn"
                        disabled={!dirty}
                        onClick={() => setConfirm({ title: "Reverter", body: "Voltar para a última versão salva?", label: "Reverter", action: onDiscard })}
                    >
                        Reverter
                    </button>
                    <button type="button" className="fs-btn fs-btn-primary" disabled={!dirty} onClick={onSave}>
                        Salvar
                    </button>
                    <button
                        type="button"
                        className="fs-btn"
                        onClick={() =>
                            dirty
                                ? setConfirm({
                                      title: "Fechar",
                                      body: "Há alterações não salvas. Salvar antes de fechar?",
                                      label: "Salvar e fechar",
                                      action: () => {
                                          onSave();
                                          onClose();
                                      }
                                  })
                                : onClose()
                        }
                    >
                        Fechar
                    </button>
                </div>
            </div>

            {/* Barra de ferramentas estilo Excel */}
            {!matrixEditor ? (
            <div className="fs-ribbon">
                {statementType === "balance" && balancePreview ? (
                    <div className="fs-levels">
                        <span>Ver</span>
                        <div className="fs-seg">
                            <button type="button" className={bsPreview === "sides" ? "active" : ""} onClick={() => setBsPreview("sides")}>
                                Lado a lado
                            </button>
                            <button type="button" className={bsPreview === "table" ? "active" : ""} onClick={() => setBsPreview("table")}>
                                Tabela
                            </button>
                        </div>
                    </div>
                ) : null}
                <div className="fs-dd">
                    <button type="button" className="fs-btn" onClick={e => { e.stopPropagation(); setOpenMenu(openMenu === "row" ? null : "row"); }}>
                        + Linha ▾
                    </button>
                    {openMenu === "row" ? (
                        <div className="fs-dd-menu" onMouseLeave={() => setOpenMenu(null)}>
                            <button type="button" onClick={() => { setOpenMenu(null); insertRowAt("calculated", selectedRow?.id, "below"); }}><b>Linha calculada</b><small>Com fórmula ou valores digitados</small></button>
                            <button type="button" onClick={() => { setOpenMenu(null); insertRowAt("header", selectedRow?.id, "below"); }}><b>Título de seção</b><small>Texto que separa blocos</small></button>
                            <button type="button" onClick={() => { setOpenMenu(null); insertRowAt("separator", selectedRow?.id, "below"); }}><b>Separador</b><small>Espaço em branco</small></button>
                        </div>
                    ) : null}
                </div>
                <div className="fs-dd">
                    <button type="button" className="fs-btn" onClick={e => { e.stopPropagation(); setOpenMenu(openMenu === "col" ? null : "col"); }}>
                        + Coluna ▾
                    </button>
                    {openMenu === "col" ? (
                        <div className="fs-dd-menu" onMouseLeave={() => setOpenMenu(null)}>
                            <button type="button" onClick={() => { setOpenMenu(null); insertColumn("blank"); }}><b>Coluna com fórmula</b><small>Você escreve a conta</small></button>
                            <button type="button" onClick={() => { setOpenMenu(null); insertColumn("variance"); }}><b>Variação</b><small>Uma coluna menos a outra</small></button>
                            <button type="button" onClick={() => { setOpenMenu(null); insertColumn("variancePct"); }}><b>Variação %</b><small>Diferença em percentual</small></button>
                            <button type="button" onClick={() => { setOpenMenu(null); insertColumn("vertical"); }}><b>Análise vertical %</b><small>Peso de cada conta</small></button>
                        </div>
                    ) : null}
                </div>
                <div className="fs-levels">
                    <span>Totais</span>
                    <div className="fs-seg">
                        <button type="button" className={showRowTotal ? "active" : ""} title="Linha Total no fim da tabela" onClick={() => onTotals({ row: !showRowTotal })}>
                            Σ Linha
                        </button>
                        <button type="button" className={showColumnTotal ? "active" : ""} title="Coluna Total (soma dos períodos)" onClick={() => onTotals({ column: !showColumnTotal })}>
                            Σ Coluna
                        </button>
                        <button type="button" className={showAverageColumn ? "active" : ""} title="Coluna Média (média dos períodos)" onClick={() => onTotals({ average: !showAverageColumn })}>
                            x̄ Média
                        </button>
                    </div>
                </div>
                {statementType !== "matrix" ? (
                <div className="fs-levels">
                    <span>Análises</span>
                    <div className="fs-seg">
                        <button
                            type="button"
                            className={analysis.vertical ? "active" : ""}
                            title="Análise vertical: % sobre a linha base, ao lado de cada coluna"
                            onClick={() => toggleAnalysis("vertical")}
                        >
                            AV %
                        </button>
                        <button
                            type="button"
                            className={analysis.horizontal ? "active" : ""}
                            title="AH: variação contra o período anterior"
                            onClick={() => toggleAnalysis("horizontal")}
                        >
                            AH %
                        </button>
                        <button
                            type="button"
                            className={analysis.yoy ? "active" : ""}
                            title="YoY: variação contra o mesmo mês do ano anterior"
                            onClick={() => toggleAnalysis("yoy")}
                        >
                            YoY %
                        </button>
                    </div>
                </div>
                ) : null}
                <div className="fs-dd">
                    <button type="button" className="fs-btn" aria-expanded={openMenu === "view"} onClick={e => { e.stopPropagation(); setOpenMenu(openMenu === "view" ? null : "view"); }}>
                        Exibição ▾
                    </button>
                    {openMenu === "view" ? (
                        <div className="fs-dd-menu fs-view-menu" onClick={e => e.stopPropagation()}>
                            <Prop label="Ordem dos períodos">
                    <select className="fs-input fs-input-sm" value={columnOrder} onChange={e => onColumnOrderChange(e.target.value as ColumnOrder)}>
                        <option value="yearsDesc">Ano recente primeiro (jan → dez)</option>
                        <option value="allDesc">Mais recente primeiro (dez → jan)</option>
                        <option value="chrono">Cronológica (antigo → recente)</option>
                    </select>
                            </Prop>
                            {model.rows.some(r => r.hasChildren) ? (
                                <Prop label="Ao abrir o relatório">
                        <select
                            className="fs-input fs-input-sm"
                            title="Como o relatório abre (vale para quem vê)"
                            value={openState}
                            onChange={e => onOpenStateChange(e.target.value as OpenState)}
                        >
                            <option value="collapsed">Tudo fechado</option>
                            <option value="expanded">Tudo aberto</option>
                            <option value="level2">Aberto até o 2º nível</option>
                            <option value="level3">Aberto até o 3º nível</option>
                        </select>
                                </Prop>
                            ) : null}
                            {levelNames.length > 1 ? (
                                <Prop label="Mostrar contas até o nível">
                        <div className="fs-seg">
                            {levelNames.map((n, i) => (
                                <button
                                    key={i}
                                    type="button"
                                    className={(maxLevel === 0 ? levelNames.length : maxLevel) === i + 1 ? "active" : ""}
                                    onClick={() => update(s => (s.maxLevel = i + 1 >= levelNames.length ? 0 : i + 1))}
                                >
                                    {n}
                                </button>
                            ))}
                        </div>
                                </Prop>
                            ) : null}
                            {statementType !== "matrix" && (analysis.vertical || analysis.horizontal || analysis.yoy) ? (
                                <Prop label="Onde ficam AV / AH / YoY">
                        <div className="fs-seg">
                            <button type="button" className={analysis.display === "columns" ? "active" : ""} onClick={() => onAnalysisChange({ display: "columns" })}>
                                Ao lado
                            </button>
                            <button type="button" className={analysis.display === "below" ? "active" : ""} onClick={() => onAnalysisChange({ display: "below" })}>
                                Abaixo
                            </button>
                        </div>
                                </Prop>
                            ) : null}
                            {statementType !== "matrix" && analysis.vertical ? (
                                <Prop label="AV calculada sobre">
                        <select
                            className="fs-input fs-input-sm"
                            title="Linha base da AV (100%)"
                            value={analysis.verticalBase || (analysis.verticalBasis === "gross" ? "@gross" : "@net")}
                            onChange={e => {
                                const v = e.target.value;
                                if (v === "@net" || v === "@gross") onAnalysisChange({ verticalBase: "", verticalBasis: v === "@gross" ? "gross" : "net" });
                                else onAnalysisChange({ verticalBase: v });
                            }}
                        >
                            <option value="@net">Base: Receita Líquida</option>
                            <option value="@gross">Base: Receita Bruta</option>
                            {model.rows
                                .filter(r => r.kind === "native" || r.kind === "calculated")
                                .map(r => (
                                    <option key={r.id} value={r.label}>
                                        Base: {r.label}
                                    </option>
                                ))}
                        </select>
                                </Prop>
                            ) : null}
                            {model.rows.some(r => r.hasChildren) ? (
                                <Prop label="Só aqui no editor">
                        <div className="fs-seg">
                            <button type="button" title="Fecha todas as contas aqui" onClick={() => setCollapsed(new Set(model.rows.filter(r => r.hasChildren).map(r => r.id)))}>
                                ▸ Recolher tudo
                            </button>
                            <button type="button" title="Abre todas as contas aqui" onClick={() => setCollapsed(new Set())}>
                                ▾ Expandir tudo
                            </button>
                        </div>
                                </Prop>
                            ) : null}
                        </div>
                    ) : null}
                </div>
            </div>

            ) : null}

            {/* Barra de fórmulas */}
            {!matrixEditor && !showBsPreview ? (
            <div className="fs-fxbar">
                <span className="fs-fx-ref">{editingFormula.owner || ""}</span>
                <span className="fs-fx-label">fx</span>
                <div className="fs-fx-wrap">
                    <input
                        ref={formulaRef}
                        type="text"
                        className={`fs-fx-input${formulaError ? " is-invalid" : ""}`}
                        value={fxEnabled ? editingFormula.value : ""}
                        disabled={!fxEnabled}
                        placeholder={
                            fxEnabled
                                ? "Ex.: [Receita Bruta] - [Custos]  (clique nas linhas da tabela)"
                                : selectedRow || selectedColumn
                                ? "Valor vem do Power BI"
                                : "Selecione uma linha ou coluna calculada"
                        }
                        spellCheck={false}
                        onFocus={() => {
                            formulaFocusedRef.current = true;
                            setFormulaFocused(true);
                        }}
                        onBlur={() => {
                            formulaFocusedRef.current = false;
                            setFormulaFocused(false);
                            window.setTimeout(() => setSuggestions([]), 150);
                        }}
                        onChange={e => {
                            setFormula(e.target.value);
                            computeSuggestions(e.target.value, e.target.selectionStart ?? e.target.value.length);
                        }}
                        onKeyDown={onFormulaKeyDown}
                    />
                    {suggestions.length && formulaFocused ? (
                        <ul className="fs-suggest">
                            {suggestions.map((s, i) => (
                                <li
                                    key={`${s.insert}-${i}`}
                                    className={i === suggestIndex ? "active" : ""}
                                    onMouseDown={e => {
                                        e.preventDefault();
                                        insertIntoFormula(s.insert, s.replaceFrom);
                                    }}
                                >
                                    <span>{s.label}</span>
                                    <small>{s.hint}</small>
                                </li>
                            ))}
                        </ul>
                    ) : null}
                </div>
                {formulaError ? <span className="fs-fx-error" title={formulaError}>⚠ {formulaError}</span> : null}
            </div>

            ) : null}

            <div className="fs-split">
                {matrixEditor ? (
                    <div
                        className="fs-split-left fs-split-matrix"
                        onClick={e => {
                            const t = e.target as HTMLElement;
                            if (t.closest("button, input, select, textarea, a, label, th, td, .mx-pop, .mx-fields")) return;
                            const z = t.closest<HTMLElement>("[data-cfg]");
                            if (z?.dataset.cfg) openCfgCard(z.dataset.cfg);
                        }}
                    >
                        {matrixEditor({
                            pickRow: id => {
                                setMenu(null);
                                setMulti(null);
                                setSelection({ type: "row", id });
                            },
                            pickCell: (rowId, colId) => {
                                setMenu(null);
                                setMulti(null);
                                setSelection({ type: "cell", rowId, colId });
                            },
                            activeRowId: selection?.type === "row" ? selection.id : undefined,
                            activeCell: selection?.type === "cell" ? { rowId: selection.rowId, colId: selection.colId } : undefined
                        })}
                    </div>
                ) : showBsPreview ? (
                    <div className="fs-split-left fs-split-bs">
                        {balancePreview!(id => {
                            setMenu(null);
                            setSelection({ type: "row", id });
                        })}
                    </div>
                ) : (
                <div className="fs-split-left" onMouseDownCapture={onGridMouseDownCapture}>
                    <FinancialGrid
                        model={model}
                        spec={previewSpec}
                        collapsed={collapsed}
                        onToggle={id =>
                            setCollapsed(prev => {
                                const n = new Set(prev);
                                if (n.has(id)) n.delete(id);
                                else n.add(id);
                                return n;
                            })
                        }
                        onExpandAll={() => setCollapsed(new Set())}
                        onCollapseAll={() => setCollapsed(new Set(model.rows.filter(r => r.hasChildren).map(r => r.id)))}
                        expandedDetails={new Set()}
                        onToggleDetail={() => undefined}
                        activeRowId={selection?.type === "row" ? selection.id : undefined}
                        referencedIds={referenced.rowIds}
                        referencedColumnIds={
                            selection?.type === "column" || multi?.type === "column"
                                ? new Set([...referenced.colIds, ...(selection?.type === "column" ? [selection.id] : []), ...(multi?.type === "column" ? multi.ids : [])])
                                : referenced.colIds
                        }
                        pickMode={formulaFocused && fxEnabled}
                        studio
                        selectedIds={multi?.type === "row" ? new Set(multi.ids) : undefined}
                        selectedCellKeys={multi?.type === "cell" ? new Set(multi.ids) : undefined}
                        onRowClick={(row, e) => {
                            if (!(formulaFocusedRef.current && editingFormula.editable) && multiClick("row", row.id, e)) return;
                            onRowClick(row);
                        }}
                        onCellClick={(row, col, e) => {
                            // Clique numa célula da própria linha em edição: sai do modo fórmula e seleciona a célula.
                            if (formulaFocusedRef.current && editingFormula.editable && row.id === selectedRow?.id) {
                                formulaRef.current?.blur();
                                formulaFocusedRef.current = false;
                            } else if (formulaFocusedRef.current && editingFormula.editable) {
                                onRowClick(row);
                                return;
                            }
                            if (col.kind === "data" && !col.derived && (row.kind === "native" || row.kind === "calculated")) {
                                if (multiClick("cell", `${row.id}|${col.id}`, e)) return;
                                setMenu(null);
                                setSelection({ type: "cell", rowId: row.id, colId: col.id });
                            } else onRowClick(row);
                        }}
                        activeCell={selection?.type === "cell" ? selection : undefined}
                        onCellDoubleClick={(row, col) => {
                            if (formulaFocusedRef.current) return;
                            startEdit(row, col);
                        }}
                        onCellContextMenu={(row, col, e) => openCellMenu(row, col, e)}
                        renderCellEditor={(row, col) =>
                            editCell && editCell.rowId === row.id && editCell.colId === col.id ? (
                                <input
                                    className="fs-cell-input"
                                    autoFocus
                                    value={editCell.text}
                                    onFocus={e => {
                                        const el = e.currentTarget;
                                        const n = el.value.length;
                                        el.setSelectionRange(n, n);
                                    }}
                                    onChange={e => setEditCell({ ...editCell, text: e.target.value })}
                                    onClick={e => e.stopPropagation()}
                                    onDoubleClick={e => e.stopPropagation()}
                                    onKeyDown={e => {
                                        e.stopPropagation();
                                        if (e.key === "Enter") {
                                            e.preventDefault();
                                            commitEdit(e.shiftKey ? "up" : "down");
                                        } else if (e.key === "Tab") {
                                            e.preventDefault();
                                            commitEdit(e.shiftKey ? "left" : "right");
                                        } else if (e.key === "Escape") {
                                            e.preventDefault();
                                            cancelEdit();
                                        }
                                    }}
                                    onBlur={() => commitEdit("none")}
                                />
                            ) : null
                        }
                        onRowDoubleClick={row => {
                            setSelection({ type: "row", id: row.id });
                            requestAnimationFrame(() => (row.kind === "calculated" ? formulaRef.current?.focus() : nameRef.current?.select()));
                        }}
                        onRowContextMenu={(row, e) => openRowMenu(row, e)}
                        onHeaderClick={(col, e) => {
                            if (!col.derived && !(formulaFocusedRef.current && editingFormula.editable) && multiClick("column", col.id, e)) return;
                            onHeaderClick(col);
                        }}
                        onHeaderDoubleClick={col => {
                            if (col.kind === "calculated" && !col.derived) {
                                setSelection({ type: "column", id: col.id });
                                requestAnimationFrame(() => formulaRef.current?.focus());
                            }
                        }}
                        onHeaderContextMenu={(col, e) => openColumnMenu(col, e)}
                        onRowAdd={row => insertRowAt("calculated", row.id, "below")}
                        onRowRemove={row => (row.kind === "native" ? toggleHidden(row) : deleteRow(row))}
                        onRowMove={dropRow}
                        onColumnAdd={(col, e) => openColumnAddMenu(col, e)}
                        onColumnRemove={col => (col.kind === "calculated" ? deleteColumn(col.id) : patchColumnStyle(col.id, { hidden: true }))}
                    />
                </div>
                )}
                <div className="fs-props" ref={propsRef}>
                    <div className="fs-props-top">
                        <div className="fs-tabs" role="tablist" aria-label="Painel de edição">
                            {(
                                [
                                    ["sel", "Seleção", "O que está selecionado na tabela"],
                                    ["style", "Estilo", "Aparência da tabela inteira"],
                                    ["opts", "Opções", "O que aparece e como se comporta"],
                                    ...(matrixEditor ? [] : [["calc", "Cálculo", "Como cada linha é calculada: totais, fórmulas, contas e provisões"]])
                                ] as [PanelTab, string, string][]
                            ).map(([k, l, h]) => (
                                <button
                                    key={k}
                                    type="button"
                                    role="tab"
                                    aria-selected={tab === k && !searching}
                                    className={tab === k && !searching ? "active" : ""}
                                    title={h}
                                    onClick={() => {
                                        setTab(k);
                                        setCfgQuery("");
                                        setCalcEdit(null);
                                    }}
                                >
                                    {l}
                                </button>
                            ))}
                        </div>
                        <div className="fs-props-search">
                            <input
                                value={cfgQuery}
                                placeholder="⌕ Buscar opção (ex.: negativos, largura)"
                                aria-label="Buscar opção"
                                onChange={e => setCfgQuery(e.target.value)}
                                onKeyDown={e => e.key === "Escape" && setCfgQuery("")}
                            />
                            {cfgQuery ? (
                                <button type="button" title="Limpar busca" onClick={() => setCfgQuery("")}>
                                    ×
                                </button>
                            ) : null}
                        </div>
                    </div>
                    {multiCount && tab === "sel" && !searching ? (
                        <div className="fs-multi-banner">
                            <b>
                                {multiCount} {multi?.type === "row" ? "linhas" : multi?.type === "column" ? "colunas" : "células"} selecionadas
                            </b>
                            <span>Cores, letra, bordas e formato mudam em todas de uma vez.</span>
                            <button type="button" className="fs-link" onClick={() => setMulti(null)}>
                                desmarcar
                            </button>
                        </div>
                    ) : null}
                    {searching
                        ? renderSearch()
                        : tab === "style"
                        ? renderStyle()
                        : tab === "opts"
                        ? renderOptions()
                        : tab === "calc" && !matrixEditor
                        ? renderCalc()
                        : selectedCell && selectedCell.row && selectedCell.col
                        ? renderCellProps(selectedCell.row, selectedCell.col)
                        : selectedRow
                        ? renderRowProps(selectedRow)
                        : selectedColumn
                        ? renderColumnProps(selectedColumn)
                        : renderStart()}
                </div>
            </div>

            {menu ? (
                <div className="fs-ctx" style={{ left: menu.x, top: menu.y }} onClick={e => e.stopPropagation()}>
                    {menu.items.map((it, i) =>
                        it.separator ? (
                            <div key={i} className="fs-ctx-sep" />
                        ) : (
                            <button
                                key={i}
                                type="button"
                                className={it.danger ? "danger" : ""}
                                disabled={it.disabled}
                                onClick={() => {
                                    setMenu(null);
                                    it.action?.();
                                }}
                            >
                                {it.label}
                            </button>
                        )
                    )}
                </div>
            ) : null}

            {confirm ? (
                <ConfirmModal
                    title={confirm.title}
                    body={confirm.body}
                    confirmLabel={confirm.label}
                    onCancel={() => setConfirm(null)}
                    onConfirm={() => {
                        const a = confirm.action;
                        setConfirm(null);
                        a();
                    }}
                />
            ) : null}
        </div>
    );
};
