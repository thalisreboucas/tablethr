/**
 * Leitura, validação, normalização e serialização da Spec JSON.
 */

import {
    AlertRule,
    CellPaint,
    CalculatedColumnDefinition,
    DEFAULT_FORMAT,
    DEFAULT_THEME,
    BarAppearance,
    FrameAppearance,
    FinancialSpec,
    MicroChartConfig,
    NumberFormatSpec,
    RowDefinition,
    RowStyle,
    RowStylePreset,
    createEmptySpec
} from "../types/financialTypes";
import { validateFormula } from "./formulaParser";

const PRESETS: RowStylePreset[] = ["normal", "subtotal", "kpi", "total", "section"];
const ROW_KINDS = ["native", "calculated", "separator", "header"];
const CHART_TYPES = ["none", "bullet", "sparkline", "databar", "badge"];
const FORMAT_TYPES = ["auto", "number", "percent", "thousands", "millions", "billions", "compact"];

function isObject(v: unknown): v is Record<string, unknown> {
    return typeof v === "object" && v !== null && !Array.isArray(v);
}

function str(v: unknown, fallback = ""): string {
    return typeof v === "string" ? v : fallback;
}

function normalizeFormat(v: unknown): NumberFormatSpec | undefined {
    if (!isObject(v)) return undefined;
    const type = FORMAT_TYPES.includes(str(v.type)) ? (v.type as NumberFormatSpec["type"]) : "number";
    const decimals = typeof v.decimals === "number" ? Math.max(0, Math.min(6, Math.trunc(v.decimals))) : 0;
    const negative = v.negative === "minus" ? "minus" : "parens";
    const out: NumberFormatSpec = { type, decimals, negative };
    if (typeof v.prefix === "string") out.prefix = v.prefix;
    if (typeof v.suffix === "string") out.suffix = v.suffix;
    return out;
}

export interface SpecValidation {
    spec: FinancialSpec;
    errors: string[];
    warnings: string[];
}

/** Valida um objeto qualquer e devolve uma Spec normalizada + mensagens. */
export function normalizeSpec(input: unknown): SpecValidation {
    const errors: string[] = [];
    const warnings: string[] = [];
    const spec = createEmptySpec();

    if (!isObject(input)) {
        errors.push("O JSON deve ser um objeto.");
        return { spec, errors, warnings };
    }
    if (input.$schema !== undefined && input.$schema !== "financial-studio/v1") {
        warnings.push(`$schema "${String(input.$schema)}" desconhecido; tentando importar mesmo assim.`);
    }

    if (Array.isArray(input.order)) {
        // Sem repetidos: um id duas vezes desenharia a mesma linha duas vezes.
        spec.order = [...new Set(input.order.filter((x): x is string => typeof x === "string"))];
    } else if (input.order !== undefined) {
        errors.push('"order" deve ser uma lista de ids.');
    }

    if (isObject(input.rows)) {
        for (const [id, raw] of Object.entries(input.rows)) {
            if (!isObject(raw)) {
                errors.push(`rows.${id} deve ser um objeto.`);
                continue;
            }
            const kind = ROW_KINDS.includes(str(raw.kind)) ? (raw.kind as RowDefinition["kind"]) : "native";
            const def: RowDefinition = { id, kind };
            if (typeof raw.label === "string") def.label = raw.label;
            if (typeof raw.formula === "string") {
                def.formula = raw.formula;
                const msg = validateFormula(raw.formula);
                if (msg) warnings.push(`Linha "${raw.label ?? id}": ${msg}`);
            }
            if (typeof raw.code === "string") def.code = raw.code;
            if (raw.hidden === true) def.hidden = true;
            if (raw.hideChildren === true) def.hideChildren = true;
            if (raw.informative === true) def.informative = true;
            if (kind === "calculated" && typeof raw.parentId === "string" && raw.parentId) def.parentId = raw.parentId;
            if (raw.bsSide === "asset" || raw.bsSide === "liability" || raw.bsSide === "equity" || raw.bsSide === "none") def.bsSide = raw.bsSide;
            if (isObject(raw.style)) {
                const s = raw.style;
                const preset = (PRESETS as string[]).includes(str(s.preset)) ? (s.preset as RowStylePreset) : "normal";
                def.style = { preset };
                if (typeof s.indent === "number") def.style.indent = Math.max(0, Math.min(5, Math.trunc(s.indent)));
                if (typeof s.indentPx === "number" && isFinite(s.indentPx) && s.indentPx > 0) def.style.indentPx = Math.min(300, Math.round(s.indentPx));
                if (typeof s.bold === "boolean") def.style.bold = s.bold;
                if (typeof s.italic === "boolean") def.style.italic = s.italic;
                if (typeof s.textColor === "string") def.style.textColor = s.textColor;
                if (typeof s.backgroundColor === "string") def.style.backgroundColor = s.backgroundColor;
                const f = normalizeFormat(s.format);
                if (f) def.style.format = f;
                if (s.signFlip === "display" || s.signFlip === "calculation") def.style.signFlip = s.signFlip;
                const borders = ["none", "thin", "thick", "double"];
                if (typeof s.prefix === "string") def.style.prefix = s.prefix;
                if (typeof s.decimals === "number") def.style.decimals = Math.max(0, Math.min(6, Math.trunc(s.decimals)));
                if (typeof s.fontSize === "number") def.style.fontSize = Math.max(7, Math.min(32, s.fontSize));
                if (typeof s.fontFamily === "string" && s.fontFamily) def.style.fontFamily = s.fontFamily;
                if (s.negativeStyle === "parens" || s.negativeStyle === "minus") def.style.negativeStyle = s.negativeStyle;
                if (typeof s.negativeRed === "boolean") def.style.negativeRed = s.negativeRed;
                if (s.blankStyle === "blank" || s.blankStyle === "dash" || s.blankStyle === "zero") def.style.blankStyle = s.blankStyle;
                if (typeof s.negativeColor === "string") def.style.negativeColor = s.negativeColor;
                if (borders.includes(str(s.borderTop))) def.style.borderTop = s.borderTop as RowStyle["borderTop"];
                if (borders.includes(str(s.borderBottom))) def.style.borderBottom = s.borderBottom as RowStyle["borderBottom"];
                if (["sum", "first", "last", "average"].includes(str(s.totalMode))) {
                    def.style.totalMode = s.totalMode as RowStyle["totalMode"];
                }
                if (isObject(s.deviation)) {
                    def.style.deviation = {
                        enabled: s.deviation.enabled === true,
                        positiveColor: str(s.deviation.positiveColor, "#000000"),
                        negativeColor: str(s.deviation.negativeColor, "#000000")
                    };
                }
            }
            spec.rows[id] = def;
        }
    }

    if (Array.isArray(input.calculatedColumns)) {
        input.calculatedColumns.forEach((raw, i) => {
            if (!isObject(raw) || typeof raw.id !== "string") {
                errors.push(`calculatedColumns[${i}] precisa de "id".`);
                return;
            }
            const col: CalculatedColumnDefinition = {
                id: raw.id,
                code: str(raw.code, `K${i + 1}`),
                label: str(raw.label, `Coluna ${i + 1}`),
                formula: str(raw.formula)
            };
            if (typeof raw.baseColumnId === "string") col.baseColumnId = raw.baseColumnId;
            if (typeof raw.group === "string" && raw.group) col.group = raw.group;
            const msg = validateFormula(col.formula);
            if (msg) warnings.push(`Coluna "${col.label}": ${msg}`);
            spec.calculatedColumns.push(col);
        });
    }

    if (isObject(input.columnStyles)) {
        for (const [id, raw] of Object.entries(input.columnStyles)) {
            if (!isObject(raw)) continue;
            spec.columnStyles[id] = {};
            const f = normalizeFormat(raw.format);
            if (f) spec.columnStyles[id].format = f;
            if (typeof raw.width === "number") spec.columnStyles[id].width = Math.max(40, Math.min(600, raw.width));
            if (raw.hidden === true) spec.columnStyles[id].hidden = true;
            if (typeof raw.alias === "string" && raw.alias) spec.columnStyles[id].alias = raw.alias;
            if (isObject(raw.deviation)) {
                spec.columnStyles[id].deviation = {
                    enabled: raw.deviation.enabled === true,
                    positiveColor: str(raw.deviation.positiveColor, "#000000"),
                    negativeColor: str(raw.deviation.negativeColor, "#000000")
                };
            }
        }
    }

    if (Array.isArray(input.microCharts)) {
        input.microCharts.forEach((raw, i) => {
            if (!isObject(raw) || typeof raw.columnId !== "string") {
                errors.push(`microCharts[${i}] precisa de "columnId".`);
                return;
            }
            const type = CHART_TYPES.includes(str(raw.type)) ? (raw.type as MicroChartConfig["type"]) : "none";
            const mc: MicroChartConfig = { columnId: raw.columnId, type };
            if (typeof raw.actualColumnId === "string") mc.actualColumnId = raw.actualColumnId;
            if (typeof raw.targetColumnId === "string") mc.targetColumnId = raw.targetColumnId;
            if (Array.isArray(raw.seriesColumnIds)) {
                mc.seriesColumnIds = raw.seriesColumnIds.filter((x): x is string => typeof x === "string");
            }
            if (["line", "area", "column", "winloss"].includes(str(raw.sparklineType))) {
                mc.sparklineType = raw.sparklineType as MicroChartConfig["sparklineType"];
            }
            if (typeof raw.showValue === "boolean") mc.showValue = raw.showValue;
            if (typeof raw.positiveColor === "string") mc.positiveColor = raw.positiveColor;
            if (typeof raw.negativeColor === "string") mc.negativeColor = raw.negativeColor;
            if (typeof raw.invertSemantic === "boolean") mc.invertSemantic = raw.invertSemantic;
            spec.microCharts.push(mc);
        });
    }

    if (isObject(input.masterDetail)) {
        spec.masterDetail = {
            enabled: input.masterDetail.enabled === true,
            rowIds: Array.isArray(input.masterDetail.rowIds)
                ? input.masterDetail.rowIds.filter((x): x is string => typeof x === "string")
                : []
        };
    }

    if (isObject(input.theme)) {
        const t = input.theme;
        spec.theme = {
            textColor: str(t.textColor, DEFAULT_THEME.textColor),
            backgroundColor: str(t.backgroundColor, DEFAULT_THEME.backgroundColor),
            headerBackground: str(t.headerBackground, DEFAULT_THEME.headerBackground),
            headerTextColor: str(t.headerTextColor, DEFAULT_THEME.headerTextColor),
            gridLineColor: str(t.gridLineColor, DEFAULT_THEME.gridLineColor),
            accentColor: str(t.accentColor, DEFAULT_THEME.accentColor),
            kpiBackground: str(t.kpiBackground, DEFAULT_THEME.kpiBackground),
            fontSize: typeof t.fontSize === "number" ? Math.max(8, Math.min(24, t.fontSize)) : DEFAULT_THEME.fontSize,
            density: t.density === "compact" || t.density === "comfortable" ? t.density : "normal",
            showRowCodes: t.showRowCodes === true,
            style: t.style === "statement" || t.style === "bw" || t.style === "card" ? t.style : "minimal",
            negativeColor: str(t.negativeColor, DEFAULT_THEME.negativeColor),
            horizontalLines: t.horizontalLines === "none" || t.horizontalLines === "zebra" ? t.horizontalLines : "thin",
            verticalLines: t.verticalLines === true,
            columnWidth: typeof t.columnWidth === "number" ? Math.max(50, Math.min(400, t.columnWidth)) : DEFAULT_THEME.columnWidth,
            labelWidth: typeof t.labelWidth === "number" ? Math.max(120, Math.min(600, t.labelWidth)) : DEFAULT_THEME.labelWidth,
            headerUppercase: t.headerUppercase === true,
            negativeStyle: t.negativeStyle === "minus" ? "minus" : "parens",
            negativeRed: t.negativeRed !== false,
            blankStyle: t.blankStyle === "dash" || t.blankStyle === "zero" ? t.blankStyle : "blank",
            fontFamily: str(t.fontFamily, DEFAULT_THEME.fontFamily),
            valuePrefix: str(t.valuePrefix, ""),
            valueDecimals: typeof t.valueDecimals === "number" ? Math.max(-1, Math.min(6, Math.trunc(t.valueDecimals))) : -1
        };
        const bar = normalizeBar(t.bar);
        if (bar) spec.theme.bar = bar;
        const frame = normalizeFrame(t.frame);
        if (frame) spec.theme.frame = frame;
    }

    spec.defaultFormat = normalizeFormat(input.defaultFormat) ?? { ...DEFAULT_FORMAT };
    if (typeof input.version === "number") spec.version = input.version;
    if (input.startCollapsed === true) spec.startCollapsed = true;
    if (Array.isArray(input.notes)) {
        spec.notes = input.notes
            .filter((x): x is Record<string, unknown> => isObject(x) && typeof x.rowId === "string" && typeof x.columnId === "string" && typeof x.text === "string" && !!x.text.trim())
            .map(x => ({ rowId: x.rowId as string, columnId: x.columnId as string, text: (x.text as string).trim() }));
    }
    if (Array.isArray(input.cellStyles)) {
        const color = (v: unknown): string | undefined => (typeof v === "string" && /^#[0-9a-f]{3,8}$/i.test(v) ? v : undefined);
        spec.cellStyles = input.cellStyles
            .filter((x): x is Record<string, unknown> => isObject(x) && typeof x.rowId === "string" && typeof x.columnId === "string")
            .map(x => {
                const c: CellPaint = { rowId: x.rowId as string, columnId: x.columnId as string };
                const bg = color(x.background);
                const fg = color(x.color);
                if (bg) c.background = bg;
                if (fg) c.color = fg;
                if (x.bold === true) c.bold = true;
                return c;
            })
            .filter(c => c.background || c.color || c.bold);
    }
    if (isObject(input.totals)) {
        const totals: Record<string, { sources: { id: string; sign: 1 | -1 }[] }> = {};
        for (const [id, raw] of Object.entries(input.totals)) {
            if (!isObject(raw) || !Array.isArray(raw.sources)) continue;
            const sources = raw.sources
                .filter((x): x is Record<string, unknown> => isObject(x) && typeof x.id === "string" && x.id !== id)
                .map(x => ({ id: x.id as string, sign: (x.sign === -1 ? -1 : 1) as 1 | -1 }));
            if (sources.length) totals[id] = { sources };
        }
        if (Object.keys(totals).length) spec.totals = totals;
    }
    if (Array.isArray(input.adjustments)) {
        spec.adjustments = input.adjustments
            .filter((x): x is Record<string, unknown> => isObject(x) && typeof x.rowId === "string" && typeof x.columnId === "string" && typeof x.value === "number" && Number.isFinite(x.value))
            .map((x, i) => ({
                id: str(x.id, `adj_${i}`),
                rowId: x.rowId as string,
                columnId: x.columnId as string,
                kind: x.kind === "set" || x.kind === "pct" ? x.kind : "add",
                value: x.value as number,
                ...(typeof x.note === "string" && x.note ? { note: x.note } : {}),
                ...(x.scenario === "opt" || x.scenario === "pes" ? { scenario: x.scenario } : {})
            }));
    }
    if (Array.isArray(input.alerts)) {
        const alerts = input.alerts
            .filter((x): x is Record<string, unknown> => isObject(x) && typeof x.rowId === "string" && typeof x.value === "number" && Number.isFinite(x.value) && ["lt", "gt", "avlt", "avgt", "var"].includes(str(x.op)))
            .map((x, i) => ({ id: str(x.id, `al_${i}`), rowId: x.rowId as string, op: x.op as AlertRule["op"], value: x.value as number }));
        if (alerts.length) spec.alerts = alerts;
    }
    if (typeof input.maxLevel === "number") spec.maxLevel = Math.max(0, Math.min(10, Math.trunc(input.maxLevel)));

    return { spec, errors, warnings };
}

export function parseSpecText(text: string): SpecValidation {
    if (!text || !text.trim()) return { spec: createEmptySpec(), errors: [], warnings: [] };
    try {
        return normalizeSpec(JSON.parse(text));
    } catch (e) {
        return {
            spec: createEmptySpec(),
            errors: [`JSON inválido: ${e instanceof Error ? e.message : String(e)}`],
            warnings: []
        };
    }
}

export function serializeSpec(spec: FinancialSpec, pretty = false): string {
    return JSON.stringify(spec, null, pretty ? 2 : 0);
}

/** Texto para comparar modelos: a ordem dos campos não conta ("falta salvar" só quando algo mudou mesmo). */
export function specKey(spec: FinancialSpec): string {
    return JSON.stringify(spec, (_k, v: unknown) =>
        isObject(v) && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) : v
    );
}

export function cloneSpec(spec: FinancialSpec): FinancialSpec {
    return JSON.parse(JSON.stringify(spec)) as FinancialSpec;
}

let idCounter = 0;
export function newId(prefix: string): string {
    idCounter = (idCounter + 1) % 1e6;
    return `${prefix}_${Date.now().toString(36)}${idCounter.toString(36)}`;
}

/** Próximo código livre com o prefixo dado (F1, F2... ou K1, K2...). */
export function nextCode(prefix: string, used: Iterable<string>): string {
    let max = 0;
    const re = new RegExp(`^${prefix}(\\d+)$`, "i");
    for (const c of used) {
        const m = re.exec(c);
        if (m) max = Math.max(max, parseInt(m[1], 10));
    }
    return `${prefix}${max + 1}`;
}

// ---------------------------------------------------------------------------
// Aparência da barra de botões e do visual
// ---------------------------------------------------------------------------

const HEX_RE = /^#[0-9a-f]{3}([0-9a-f]{3})?$/i;
const hex = (v: unknown): string | undefined => (typeof v === "string" && HEX_RE.test(v.trim()) ? v.trim() : undefined);
const num = (v: unknown, min: number, max: number): number | undefined =>
    typeof v === "number" && isFinite(v) ? Math.max(min, Math.min(max, Math.round(v))) : undefined;
const BAR_COLORS = ["bw", "navy", "orange", "dark"];
const BAR_SHAPES = ["square", "squares", "round", "roundgroup", "outline", "tray", "tabs", "underline", "text"];

/** Tira campos vazios; devolve undefined quando nada foi personalizado. */
function compact<T extends object>(o: T): T | undefined {
    const out = {} as Record<string, unknown>;
    Object.entries(o).forEach(([k, v]) => {
        if (v !== undefined) out[k] = v;
    });
    return Object.keys(out).length ? (out as T) : undefined;
}

export function normalizeBar(v: unknown): BarAppearance | undefined {
    if (!isObject(v)) return undefined;
    return compact<BarAppearance>({
        color: BAR_COLORS.includes(str(v.color)) ? (v.color as BarAppearance["color"]) : undefined,
        shape: BAR_SHAPES.includes(str(v.shape)) ? (v.shape as BarAppearance["shape"]) : undefined,
        background: hex(v.background),
        backgroundTransparency: num(v.backgroundTransparency, 0, 100),
        buttonBackground: hex(v.buttonBackground),
        buttonText: hex(v.buttonText),
        buttonTransparency: num(v.buttonTransparency, 0, 100),
        activeBackground: hex(v.activeBackground),
        activeText: hex(v.activeText),
        borderColor: hex(v.borderColor),
        borderWidth: num(v.borderWidth, 0, 4),
        radius: num(v.radius, 0, 24)
    });
}

export function normalizeFrame(v: unknown): FrameAppearance | undefined {
    if (!isObject(v)) return undefined;
    return compact<FrameAppearance>({
        background: hex(v.background),
        backgroundTransparency: num(v.backgroundTransparency, 0, 100),
        tableTransparency: num(v.tableTransparency, 0, 100),
        borderColor: hex(v.borderColor),
        borderWidth: num(v.borderWidth, 0, 8),
        radius: num(v.radius, 0, 32)
    });
}
