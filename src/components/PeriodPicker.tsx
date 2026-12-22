/**
 * Filtro de período pelo campo de Data: anos e meses, em botões ou em lista suspensa,
 * com atalhos (ano atual, ano passado, mês atual, mês passado, último trimestre/semestre).
 * Abre no último ano encontrado nas datas. Filtra só as colunas exibidas;
 * AH/YoY continuam comparando com períodos fora do filtro.
 */

import * as React from "react";
import { PeriodInfo } from "../types/financialTypes";
import { parsePeriodText } from "../engine/periods";

export interface PeriodSelection {
    /** Anos selecionados. Vazio = todos os anos. */
    years: number[];
    /** Meses selecionados (0 = jan). Vazio = ano todo. */
    months: number[];
    /** Períodos exatos (atalhos que cruzam anos, ex.: mês passado em janeiro). */
    keys?: string[];
    /** Atalho ativo, para destacar o botão. */
    preset?: PresetId;
}

export type PeriodControl = "buttons" | "dropdown" | "calendar" | "range" | "text";
export type PeriodButtonStyle =
    | "segmented"
    | "pills"
    | "underline"
    | "pwr"
    | "orange"
    | "soft"
    | "outline"
    | "tabs"
    | "minimal"
    | "dark";
/** Cores da barra de cima. */
export type BarColor = "bw" | "navy" | "orange" | "dark";
/** Formato dos botões da barra de cima. */
export type BarShape = "square" | "squares" | "round" | "roundgroup" | "outline" | "tray" | "tabs" | "underline" | "text";

/** Estilo antigo (uma lista só) → cor + formato. */
export function legacyBarStyle(style: string | undefined): { color: BarColor; shape: BarShape } {
    const map: Record<string, { color: BarColor; shape: BarShape }> = {
        segmented: { color: "bw", shape: "square" },
        pills: { color: "bw", shape: "round" },
        underline: { color: "bw", shape: "underline" },
        pwr: { color: "navy", shape: "square" },
        orange: { color: "orange", shape: "square" },
        soft: { color: "navy", shape: "tray" },
        outline: { color: "navy", shape: "outline" },
        tabs: { color: "navy", shape: "tabs" },
        minimal: { color: "orange", shape: "text" },
        dark: { color: "dark", shape: "square" }
    };
    return map[style ?? ""] ?? { color: "bw", shape: "square" };
}

export interface PeriodUi {
    control: PeriodControl;
    style: PeriodButtonStyle;
    color?: BarColor;
    shape?: BarShape;
    presets: boolean;
    /** Mostrar os botões de Ano / dos meses (padrão: sim). */
    years?: boolean;
    months?: boolean;
    /** Barra de cima começa minimizada (só o resumo do período). */
    collapsed?: boolean;
}
export const DEFAULT_PERIOD_UI: PeriodUi = { control: "buttons", style: "segmented", presets: true };

export type PresetId = "ytd" | "thisYear" | "lastYear" | "thisMonth" | "lastMonth" | "lastQuarter" | "lastSemester";

const MONTH_LABELS = ["Jan", "Fev", "Mar", "Abr", "Mai", "Jun", "Jul", "Ago", "Set", "Out", "Nov", "Dez"];

export function hasDatePeriods(periods: PeriodInfo[]): boolean {
    return periods.some(p => p.year !== undefined || p.month !== undefined);
}

export function defaultSelection(periods: PeriodInfo[]): PeriodSelection {
    const years = periods.map(p => p.year).filter((y): y is number => y !== undefined);
    // Colunas só por Ano (drill up): mostra todos os anos lado a lado.
    if (!periods.some(p => p.month !== undefined)) return { years: [], months: [] };
    return { years: years.length ? [Math.max(...years)] : [], months: [] };
}

/** Chaves dos períodos visíveis para a seleção (null = sem filtro). */
export function visibleKeys(periods: PeriodInfo[], sel: PeriodSelection | null): string[] | null {
    if (!sel || !hasDatePeriods(periods)) return null;
    if (sel.keys) return sel.keys;
    if (!sel.years.length && !sel.months.length) return null;
    return periods
        .filter(
            p =>
                (!sel.years.length || (p.year !== undefined && sel.years.includes(p.year))) &&
                (!sel.months.length || (p.month !== undefined && sel.months.includes(p.month)))
        )
        .map(p => p.key);
}

// ---------------------------------------------------------------------------
// Atalhos
// ---------------------------------------------------------------------------

const idx = (y: number, m: number): number => y * 12 + m;

/**
 * Mês de referência: o mês de hoje, se houver dados nele; senão o último mês
 * com dados até hoje (dados financeiros costumam fechar com atraso).
 */
function referenceMonth(periods: PeriodInfo[]): number | null {
    const dated = periods.filter(p => p.year !== undefined && p.month !== undefined).map(p => idx(p.year as number, p.month as number));
    if (!dated.length) return null;
    const now = new Date();
    const today = idx(now.getFullYear(), now.getMonth());
    const past = dated.filter(i => i <= today);
    return past.length ? Math.max(...past) : Math.max(...dated);
}

function referenceYear(periods: PeriodInfo[]): number | null {
    const ref = referenceMonth(periods);
    if (ref !== null) return Math.floor(ref / 12);
    const years = periods.map(p => p.year).filter((y): y is number => y !== undefined);
    if (!years.length) return null;
    const now = new Date().getFullYear();
    const past = years.filter(y => y <= now);
    return past.length ? Math.max(...past) : Math.max(...years);
}

/** Faixa de meses [de, até] (índice ano*12+mês) de cada atalho. */
function presetRange(id: PresetId, periods: PeriodInfo[]): { from: number; to: number; label: string } | null {
    const ref = referenceMonth(periods);
    const fmt = (i: number): string => `${MONTH_LABELS[i % 12]}/${String(Math.floor(i / 12)).slice(-2)}`;
    if (id === "thisYear" || id === "lastYear") {
        const y = referenceYear(periods);
        if (y === null) return null;
        const yy = id === "thisYear" ? y : y - 1;
        return { from: idx(yy, 0), to: idx(yy, 11), label: String(yy) };
    }
    if (ref === null) return null;
    switch (id) {
        case "ytd": {
            const y = Math.floor(ref / 12);
            return { from: idx(y, 0), to: ref, label: `Jan a ${fmt(ref)}` };
        }
        case "thisMonth":
            return { from: ref, to: ref, label: fmt(ref) };
        case "lastMonth":
            return { from: ref - 1, to: ref - 1, label: fmt(ref - 1) };
        case "lastQuarter": {
            // Último trimestre fechado: se o mês de referência fecha um trimestre, é ele.
            const qEnd = ref % 3 === 2 ? ref : ref - (ref % 3) - 1;
            return { from: qEnd - 2, to: qEnd, label: `${fmt(qEnd - 2)} a ${fmt(qEnd)}` };
        }
        case "lastSemester": {
            const sEnd = ref % 6 === 5 ? ref : ref - (ref % 6) - 1;
            return { from: sEnd - 5, to: sEnd, label: `${fmt(sEnd - 5)} a ${fmt(sEnd)}` };
        }
    }
    return null;
}

/**
 * A escolha do usuário continua valendo com estes períodos? Atalhos são recalculados; seleção fixa
 * vale enquanto os dados tiverem os anos (ou algum dos períodos). null = volta para o padrão.
 */
export function keepSelection(sel: PeriodSelection, periods: PeriodInfo[]): PeriodSelection | null {
    if (sel.preset && PRESETS.some(p => p.id === sel.preset)) {
        const r = presetSelection(sel.preset, periods);
        return r && visibleKeys(periods, r)?.length ? r : null;
    }
    if (sel.keys) {
        const have = new Set(periods.map(p => p.key));
        return sel.keys.some(k => have.has(k)) ? sel : null;
    }
    const years = new Set(periods.map(p => p.year));
    return sel.years.every(y => years.has(y)) ? sel : null;
}

function presetSelection(id: PresetId, periods: PeriodInfo[]): PeriodSelection | null {
    const r = presetRange(id, periods);
    if (!r) return null;
    if (id === "thisYear" || id === "lastYear") {
        const y = Math.floor(r.from / 12);
        return { years: [y], months: [], preset: id };
    }
    const keys = periods
        .filter(p => p.year !== undefined && p.month !== undefined)
        .filter(p => {
            const i = idx(p.year as number, p.month as number);
            return i >= r.from && i <= r.to;
        })
        .map(p => p.key);
    const years: number[] = [];
    const months: number[] = [];
    for (let i = r.from; i <= r.to; i++) {
        const y = Math.floor(i / 12);
        if (!years.includes(y)) years.push(y);
        if (!months.includes(i % 12)) months.push(i % 12);
    }
    return { years: years.sort((a, b) => b - a), months: months.sort((a, b) => a - b), keys, preset: id };
}

const PRESETS: { id: PresetId; label: string }[] = [
    { id: "thisYear", label: "Ano atual" },
    { id: "lastYear", label: "Ano passado" },
    { id: "thisMonth", label: "Mês atual" },
    { id: "lastMonth", label: "Mês passado" },
    { id: "lastQuarter", label: "Últ. trimestre" },
    { id: "lastSemester", label: "Últ. semestre" },
    { id: "ytd", label: "YTD" }
];

// ---------------------------------------------------------------------------
// Lista suspensa com marcação múltipla
// ---------------------------------------------------------------------------

interface MultiOption {
    value: number;
    label: string;
    disabled?: boolean;
}

const MultiDropdown: React.FC<{
    label: string;
    options: MultiOption[];
    selected: number[];
    allLabel: string;
    onChange: (values: number[]) => void;
}> = ({ label, options, selected, allLabel, onChange }) => {
    const [open, setOpen] = React.useState(false);
    const ref = React.useRef<HTMLDivElement>(null);
    React.useEffect(() => {
        if (!open) return;
        const close = (e: MouseEvent): void => {
            if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
        };
        document.addEventListener("mousedown", close);
        return () => document.removeEventListener("mousedown", close);
    }, [open]);
    const chosen = options.filter(o => selected.includes(o.value));
    const summary = !chosen.length ? allLabel : chosen.length <= 3 ? chosen.map(o => o.label).join(", ") : `${chosen.length} selecionados`;
    return (
        <div className="fs-dd" ref={ref}>
            <span className="fs-period-label">{label}</span>
            <button type="button" className={`fs-dd-btn${open ? " open" : ""}`} onClick={() => setOpen(o => !o)}>
                <span>{summary}</span>
                <span className="fs-dd-caret">▾</span>
            </button>
            {open ? (
                <div className="fs-dd-menu">
                    <label className="fs-dd-item fs-dd-all">
                        <input type="checkbox" checked={!selected.length} onChange={() => onChange([])} />
                        {allLabel}
                    </label>
                    {options.map(o => (
                        <label key={o.value} className={`fs-dd-item${o.disabled ? " disabled" : ""}`}>
                            <input
                                type="checkbox"
                                disabled={o.disabled}
                                checked={selected.includes(o.value)}
                                onChange={() =>
                                    onChange(selected.includes(o.value) ? selected.filter(v => v !== o.value) : [...selected, o.value])
                                }
                            />
                            {o.label}
                        </label>
                    ))}
                </div>
            ) : null}
        </div>
    );
};

/** Calendário: um botão com o período escolhido; abre uma grade de meses por ano. */
const CalendarPicker: React.FC<{
    periods: PeriodInfo[];
    selection: PeriodSelection;
    onChange: (sel: PeriodSelection) => void;
}> = ({ periods, selection, onChange }) => {
    const [open, setOpen] = React.useState(false);
    const ref = React.useRef<HTMLDivElement>(null);
    const years = Array.from(new Set(periods.map(p => p.year).filter((y): y is number => y !== undefined))).sort((a, b) => b - a);
    const hasMonths = periods.some(p => p.month !== undefined);
    const [viewYear, setViewYear] = React.useState<number | undefined>(selection.years[0] ?? years[0]);
    const [anchor, setAnchor] = React.useState<number | null>(null);
    React.useEffect(() => {
        if (!open) return;
        const close = (e: MouseEvent): void => {
            if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
        };
        document.addEventListener("mousedown", close);
        return () => document.removeEventListener("mousedown", close);
    }, [open]);
    React.useEffect(() => {
        if (viewYear === undefined || !years.includes(viewYear)) setViewYear(selection.years[0] ?? years[0]);
         
    }, [years.join(",")]);

    const available = new Set(periods.filter(p => p.year === viewYear && p.month !== undefined).map(p => p.month as number));
    const range = (ms: number[]): string => {
        if (!ms.length) return "Ano todo";
        const contiguous = ms.every((m, i) => i === 0 || m === ms[i - 1] + 1);
        if (ms.length === 1) return MONTH_LABELS[ms[0]];
        return contiguous ? `${MONTH_LABELS[ms[0]]}–${MONTH_LABELS[ms[ms.length - 1]]}` : `${ms.length} meses`;
    };
    const summary = selection.keys
        ? `${selection.keys.length} período(s)`
        : !selection.years.length
        ? "Todos os anos"
        : `${selection.years.length > 2 ? `${selection.years.length} anos` : selection.years.slice().sort((a, b) => a - b).join(", ")}${hasMonths ? ` · ${range(selection.months)}` : ""}`;

    const pickMonth = (m: number, e: React.MouseEvent): void => {
        if (viewYear === undefined) return;
        const sameYear = selection.years.length === 1 && selection.years[0] === viewYear && !selection.keys;
        let months: number[];
        if (e.shiftKey && anchor !== null && sameYear) {
            const [a, b] = anchor <= m ? [anchor, m] : [m, anchor];
            months = [];
            for (let i = a; i <= b; i++) if (available.has(i)) months.push(i);
        } else if ((e.ctrlKey || e.metaKey) && sameYear) {
            months = selection.months.includes(m) ? selection.months.filter(x => x !== m) : [...selection.months, m];
        } else {
            months = [m];
        }
        setAnchor(m);
        onChange({ years: [viewYear], months: months.sort((a, b) => a - b) });
    };
    const toggleYear = (y: number): void => {
        const next = selection.years.includes(y) ? selection.years.filter(x => x !== y) : [...selection.years, y];
        onChange({ years: next.sort((a, b) => b - a), months: [] });
    };
    const yi = viewYear === undefined ? -1 : years.indexOf(viewYear);

    return (
        <div className="fs-cal" ref={ref}>
            <span className="fs-period-label">Data</span>
            <div className="fs-months">
                <button type="button" className={`fs-month fs-cal-btn${open ? " active" : ""}`} onClick={() => setOpen(o => !o)} title="Escolher o período">
                    <span className="fs-cal-icon" aria-hidden="true">▦</span>
                    {summary}
                    <span className="fs-dd-caret">▾</span>
                </button>
            </div>
            {open ? (
                <div className="fs-dd-menu fs-cal-menu">
                    {hasMonths && viewYear !== undefined ? (
                        <>
                            <div className="fs-cal-head">
                                <button type="button" className="fs-cal-nav" disabled={yi >= years.length - 1} onClick={() => setViewYear(years[yi + 1])} title="Ano anterior">
                                    ‹
                                </button>
                                <span className="fs-cal-year">{viewYear}</span>
                                <button type="button" className="fs-cal-nav" disabled={yi <= 0} onClick={() => setViewYear(years[yi - 1])} title="Próximo ano">
                                    ›
                                </button>
                            </div>
                            <div className="fs-cal-grid">
                                {MONTH_LABELS.map((label, m) => {
                                    const on = selection.years.length === 1 && selection.years[0] === viewYear && selection.months.includes(m) && !selection.keys;
                                    const whole = selection.years.includes(viewYear) && !selection.months.length && !selection.keys;
                                    return (
                                        <button
                                            key={label}
                                            type="button"
                                            disabled={!available.has(m)}
                                            className={`fs-cal-cell${on ? " active" : ""}${whole && available.has(m) ? " implicit" : ""}`}
                                            title="Clique: só este mês · Ctrl: vários · Shift: intervalo"
                                            onClick={e => pickMonth(m, e)}
                                        >
                                            {label}
                                        </button>
                                    );
                                })}
                            </div>
                            <div className="fs-cal-foot">
                                <button type="button" className="fs-cal-link" onClick={() => onChange({ years: [viewYear], months: [] })}>
                                    Ano inteiro {viewYear}
                                </button>
                                <button type="button" className="fs-cal-link" onClick={() => onChange({ years: [], months: [] })}>
                                    Todos os anos
                                </button>
                            </div>
                        </>
                    ) : (
                        <>
                            <div className="fs-cal-head">
                                <span className="fs-cal-year">Anos</span>
                            </div>
                            <div className="fs-cal-grid">
                                {years.map(y => (
                                    <button
                                        key={y}
                                        type="button"
                                        className={`fs-cal-cell${selection.years.includes(y) ? " active" : !selection.years.length ? " implicit" : ""}`}
                                        onClick={() => toggleYear(y)}
                                    >
                                        {y}
                                    </button>
                                ))}
                            </div>
                            <div className="fs-cal-foot">
                                <button type="button" className="fs-cal-link" onClick={() => onChange({ years: [], months: [] })}>
                                    Todos os anos
                                </button>
                            </div>
                        </>
                    )}
                </div>
            ) : null}
        </div>
    );
};

/** Atalhos de período: botão no mesmo estilo dos meses, com menu próprio. */
const PresetMenu: React.FC<{
    items: { id: PresetId; label: string; hint: string }[];
    active?: PresetId;
    onPick: (id: PresetId) => void;
    onClear: () => void;
}> = ({ items, active, onPick, onClear }) => {
    const [open, setOpen] = React.useState(false);
    const ref = React.useRef<HTMLDivElement>(null);
    React.useEffect(() => {
        if (!open) return;
        const close = (e: MouseEvent): void => {
            if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
        };
        document.addEventListener("mousedown", close);
        return () => document.removeEventListener("mousedown", close);
    }, [open]);
    const current = items.find(i => i.id === active);
    return (
        <div className="fs-months fs-preset" ref={ref}>
            <button
                type="button"
                className={`fs-month fs-preset-btn${current ? " active" : ""}`}
                title={current ? current.hint : "Atalhos de período"}
                onClick={() => setOpen(o => !o)}
            >
                {current ? current.label : "Período"} <span className="fs-dd-caret">▾</span>
            </button>
            {open ? (
                <div className="fs-dd-menu fs-preset-menu">
                    {items.map(i => (
                        <button
                            key={i.id}
                            type="button"
                            className={`fs-preset-item${i.id === active ? " active" : ""}`}
                            onClick={() => {
                                setOpen(false);
                                onPick(i.id);
                            }}
                        >
                            <span>{i.label}</span>
                            <small>{i.hint}</small>
                        </button>
                    ))}
                    {current ? (
                        <button
                            type="button"
                            className="fs-preset-item fs-preset-clear"
                            onClick={() => {
                                setOpen(false);
                                onClear();
                            }}
                        >
                            <span>Limpar atalho</span>
                        </button>
                    ) : null}
                </div>
            ) : null}
        </div>
    );
};

// ---------------------------------------------------------------------------
// Filtro
// ---------------------------------------------------------------------------

export interface PeriodFilterProps {
    periods: PeriodInfo[];
    selection: PeriodSelection;
    onChange: (sel: PeriodSelection) => void;
    ui?: PeriodUi;
}

/** Intervalo "De … até" (mês/ano), atravessando anos. */
const RangePicker: React.FC<{ periods: PeriodInfo[]; selection: PeriodSelection; onChange: (s: PeriodSelection) => void }> = ({ periods, selection, onChange }) => {
    const hasMonths = periods.some(p => p.month !== undefined);
    const pos = (p: PeriodInfo): number | null => (p.year === undefined ? null : hasMonths ? (p.month === undefined ? null : p.year * 12 + p.month) : p.year);
    const steps = Array.from(new Set(periods.map(pos).filter((x): x is number => x !== null))).sort((a, b) => a - b);
    if (!steps.length) return null;
    const label = (i: number): string => (hasMonths ? `${MONTH_LABELS[i % 12]}/${Math.floor(i / 12)}` : String(i));
    const visible = visibleKeys(periods, selection);
    const shown = (visible ? periods.filter(p => visible.includes(p.key)) : periods).map(pos).filter((x): x is number => x !== null);
    const from = shown.length ? Math.min(...shown) : steps[0];
    const to = shown.length ? Math.max(...shown) : steps[steps.length - 1];
    const apply = (a: number, b: number): void => {
        const [lo, hi] = a <= b ? [a, b] : [b, a];
        if (lo === steps[0] && hi === steps[steps.length - 1]) {
            onChange({ years: [], months: [] });
            return;
        }
        const keys = periods.filter(p => {
            const x = pos(p);
            return x !== null && x >= lo && x <= hi;
        }).map(p => p.key);
        onChange({ years: [], months: [], keys });
    };
    const sel = (value: number, onPick: (v: number) => void, aria: string): React.ReactElement => (
        <select className="fs-range-select" value={value} aria-label={aria} onChange={e => onPick(Number(e.target.value))}>
            {steps.map(i => (
                <option key={i} value={i}>
                    {label(i)}
                </option>
            ))}
        </select>
    );
    return (
        <div className="fs-period-range" role="group" aria-label="Intervalo de períodos">
            <span className="fs-period-label">De</span>
            {sel(from, v => apply(v, Math.max(v, to)), "Início")}
            <span className="fs-period-label">até</span>
            {sel(to, v => apply(Math.min(from, v), v), "Fim")}
            <div className="fs-months">
                <button type="button" className={`fs-month${!visible ? " active" : ""}`} title="Todo o período" onClick={() => onChange({ years: [], months: [] })}>
                    Tudo
                </button>
            </div>
        </div>
    );
};

/** Resumo curto da seleção para a caixa de texto (ex.: "Jan a Jun/2026", "Nov/2025 a Fev/2026"). */
export function describeSelection(sel: PeriodSelection, periods: PeriodInfo[]): string {
    const short = (p?: PeriodInfo): string => (p && p.month !== undefined && p.year !== undefined ? `${MONTH_LABELS[p.month]}/${p.year}` : p?.label ?? "");
    if (sel.keys?.length) {
        const ps = sel.keys.map(k => periods.find(p => p.key === k)).filter((p): p is PeriodInfo => !!p);
        return ps.length === 1 ? short(ps[0]) : `${short(ps[0])} a ${short(ps[ps.length - 1])}`;
    }
    if (!sel.years.length && !sel.months.length) return "";
    const ys = [...sel.years].sort((a, b) => a - b);
    if (!sel.months.length) return ys.length > 2 && ys[ys.length - 1] - ys[0] === ys.length - 1 ? `${ys[0]} a ${ys[ys.length - 1]}` : ys.join(", ");
    const ms = [...sel.months].sort((a, b) => a - b);
    const contiguous = ms.every((m, i) => i === 0 || m === ms[i - 1] + 1);
    const monthsText = ms.length === 1 ? MONTH_LABELS[ms[0]] : contiguous ? `${MONTH_LABELS[ms[0]]} a ${MONTH_LABELS[ms[ms.length - 1]]}` : ms.map(m => MONTH_LABELS[m]).join(", ");
    return ys.length ? `${monthsText}/${ys.join(", ")}` : monthsText;
}

const TEXT_HELP = "Digite o período e Enter. Ex.: 2026 · mar/2026 · jan-jun 2026 · 1T2026 · 2º semestre 2025 · nov/2025 a fev/2026 · 2024 a 2026 · todos";

/** Filtro em texto: o usuário digita o período e o visual entende. */
const TextPeriodPicker: React.FC<{ periods: PeriodInfo[]; selection: PeriodSelection; onChange: (s: PeriodSelection) => void }> = ({ periods, selection, onChange }) => {
    const summary = describeSelection(selection, periods);
    const [text, setText] = React.useState(summary);
    const [error, setError] = React.useState(false);
    const [editing, setEditing] = React.useState(false);
    React.useEffect(() => {
        if (!editing) setText(summary);
    }, [summary, editing]);
    const apply = (input: HTMLInputElement): void => {
        const r = parsePeriodText(text, periods);
        if (!r) {
            setError(true);
            return;
        }
        setError(false);
        onChange({ years: r.years, months: r.months, ...(r.keys ? { keys: r.keys } : {}) });
        setEditing(false);
        input.blur();
    };
    return (
        <div className="fs-period-text" role="group" aria-label="Período digitado">
            <span className="fs-period-label">Período</span>
            <input
                className={`fs-period-input${error ? " is-invalid" : ""}`}
                value={text}
                placeholder="Todo o período"
                title={error ? `Não entendi esse período. ${TEXT_HELP}` : TEXT_HELP}
                aria-invalid={error}
                onFocus={e => {
                    setEditing(true);
                    e.target.select();
                }}
                onChange={e => {
                    setText(e.target.value);
                    if (error) setError(false);
                }}
                onKeyDown={e => {
                    if (e.key === "Enter") apply(e.currentTarget);
                    if (e.key === "Escape") {
                        setText(summary);
                        setError(false);
                        setEditing(false);
                        e.currentTarget.blur();
                    }
                }}
                onBlur={() => {
                    // Saiu sem Enter: aplica se entendeu, senão volta ao período atual.
                    const r = text !== summary ? parsePeriodText(text, periods) : null;
                    if (r) onChange({ years: r.years, months: r.months, ...(r.keys ? { keys: r.keys } : {}) });
                    else setText(summary);
                    setError(false);
                    setEditing(false);
                }}
            />
            {summary ? (
                <button type="button" className="fs-period-clear" title="Todo o período" aria-label="Limpar período" onClick={() => onChange({ years: [], months: [] })}>
                    ×
                </button>
            ) : null}
        </div>
    );
};

export const PeriodFilter: React.FC<PeriodFilterProps> = ({ periods, selection, onChange, ui = DEFAULT_PERIOD_UI }) => {
    const years = Array.from(new Set(periods.map(p => p.year).filter((y): y is number => y !== undefined))).sort((a, b) => b - a);
    const hasMonths = periods.some(p => p.month !== undefined);
    const available = new Set(
        periods
            .filter(p => p.month !== undefined && (!selection.years.length || (p.year !== undefined && selection.years.includes(p.year))))
            .map(p => p.month as number)
    );
    const [anchor, setAnchor] = React.useState<number | null>(null);
    const [yearAnchor, setYearAnchor] = React.useState<number | null>(null);

    const setYears = (next: number[]): void => onChange({ years: [...next].sort((a, b) => b - a), months: [] });
    const setMonths = (months: number[]): void => onChange({ years: selection.years, months: [...months].sort((a, b) => a - b) });

    /** Clique liga/desliga o ano (vários de uma vez). Shift: intervalo. */
    const toggleYear = (y: number, e: React.MouseEvent): void => {
        let next: number[];
        if (e.shiftKey && yearAnchor !== null) {
            const [a, b] = yearAnchor <= y ? [yearAnchor, y] : [y, yearAnchor];
            next = years.filter(x => x >= a && x <= b);
        } else {
            next = selection.years.includes(y) ? selection.years.filter(x => x !== y) : [...selection.years, y];
        }
        setYearAnchor(y);
        setYears(next);
    };

    const toggleMonth = (m: number, e: React.MouseEvent): void => {
        let months: number[];
        if (e.shiftKey && anchor !== null) {
            const [a, b] = anchor <= m ? [anchor, m] : [m, anchor];
            months = [];
            for (let i = a; i <= b; i++) if (available.has(i)) months.push(i);
        } else if (e.ctrlKey || e.metaKey) {
            months = selection.months.includes(m) ? selection.months.filter(x => x !== m) : [...selection.months, m];
        } else {
            months = selection.months.length === 1 && selection.months[0] === m && !selection.keys ? [] : [m];
        }
        setAnchor(m);
        setMonths(months);
    };

    const applyPreset = (id: PresetId): void => {
        if (selection.preset === id) {
            onChange(defaultSelection(periods));
            return;
        }
        const sel = presetSelection(id, periods);
        if (sel) onChange(sel);
    };

    const styleClass = "";
    // Só mostra atalhos que têm dados no período.
    const presetList = PRESETS.filter(p => {
        if (!(p.id === "thisYear" || p.id === "lastYear" ? years.length : hasMonths)) return false;
        const sel = presetSelection(p.id, periods);
        return !!sel && (sel.keys ? sel.keys.length > 0 : years.includes(sel.years[0]));
    });

    const yearsBlock =
        ui.control === "dropdown" ? (
            <MultiDropdown label="Ano" options={years.map(y => ({ value: y, label: String(y) }))} selected={selection.years} allLabel="Todos os anos" onChange={setYears} />
        ) : (
            <div className="fs-period-year" role="group" aria-label="Anos">
                <span className="fs-period-label">Ano</span>
                <div className="fs-months fs-years">
                    {years.map(y => (
                        <button
                            key={y}
                            type="button"
                            className={`fs-month${selection.years.includes(y) ? " active" : ""}${!selection.years.length ? " implicit" : ""}`}
                            title="Clique para marcar/desmarcar o ano · Shift: intervalo"
                            onClick={e => toggleYear(y, e)}
                        >
                            {y}
                        </button>
                    ))}
                    <button type="button" className={`fs-month${!selection.years.length ? " active" : ""}`} onClick={() => setYears([])}>
                        Todos
                    </button>
                </div>
            </div>
        );

    const monthsBlock =
        ui.control === "dropdown" ? (
            <MultiDropdown
                label="Mês"
                options={MONTH_LABELS.map((l, m) => ({ value: m, label: l, disabled: !available.has(m) }))}
                selected={selection.months}
                allLabel="Ano todo"
                onChange={setMonths}
            />
        ) : (
            <div className="fs-months" role="group" aria-label="Meses">
                {MONTH_LABELS.map((label, m) => {
                    const on = selection.months.includes(m);
                    const enabled = available.has(m);
                    return (
                        <button
                            key={label}
                            type="button"
                            disabled={!enabled}
                            className={`fs-month${on ? " active" : ""}${!selection.months.length && enabled ? " implicit" : ""}`}
                            title="Clique: só este mês · Ctrl: vários · Shift: intervalo"
                            onClick={e => toggleMonth(m, e)}
                        >
                            {label}
                        </button>
                    );
                })}
                <button
                    type="button"
                    className={`fs-month${!selection.months.length && !selection.keys ? " active" : ""}`}
                    title="Todos os meses"
                    onClick={() => onChange({ years: selection.years, months: [] })}
                >
                    Todos
                </button>
            </div>
        );

    return (
        <div className={`fs-period ${styleClass} fs-pcontrol-${ui.control}`}>
            {ui.control === "calendar" ? (
                years.length ? <CalendarPicker periods={periods} selection={selection} onChange={onChange} /> : null
            ) : ui.control === "range" ? (
                <RangePicker periods={periods} selection={selection} onChange={onChange} />
            ) : ui.control === "text" ? (
                <TextPeriodPicker periods={periods} selection={selection} onChange={onChange} />
            ) : (
                <>
                    {years.length && ui.years !== false ? yearsBlock : null}
                    {hasMonths && ui.months !== false ? monthsBlock : null}
                </>
            )}
            {ui.presets && presetList.length ? (
                <PresetMenu
                    items={presetList.map(p => ({ id: p.id, label: p.label, hint: presetRange(p.id, periods)?.label ?? "" }))}
                    active={selection.preset}
                    onPick={id => applyPreset(id)}
                    onClear={() => onChange(defaultSelection(periods))}
                />
            ) : null}
        </div>
    );
};
