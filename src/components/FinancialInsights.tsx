/**
 * Análise do Financeiro: menu da barra, cartões no topo e as telas Cascata, Ponte, Comparar,
 * Pequenos múltiplos e Resumo. Desenho em preto, cinza e branco; vermelho só para queda.
 */
import * as React from "react";
import { ProcessedModel, ProcessedRow, ProjectionMode, SIMULATIONS, SimulationId } from "../types/financialTypes";
import { InsightView, InsightsState } from "../types/savedViews";
import {
    AccountFilter,
    AlertHit,
    CompareRow,
    Snapshot,
    Step,
    accountFilterOn,
    bridgeTargets,
    buildBridge,
    buildWaterfall,
    compareRows,
    revenueRow,
    summaryText,
    topChanges
} from "../engine/insights";
import { FinancialSpec } from "../types/financialTypes";
import { Sparkline } from "./InCellCharts";
import { copyText } from "./ExportButton";
import { MON_SHORT } from "../engine/periods";

export const DEFAULT_INSIGHTS: InsightsState = { view: "table", cards: false, compare: "py" };
export const NO_ACCOUNT_FILTER: AccountFilter = { search: "", hideZeros: false, min: 0 };

const VIEWS: [InsightView, string, string][] = [
    ["table", "Tabela", "A tabela de sempre"],
    ["waterfall", "Cascata", "Da receita ao resultado, conta por conta"],
    ["bridge", "Ponte", "O que mudou de um período para o outro"],
    ["compare", "Comparar", "Dois períodos (ou real e orçado) lado a lado"],
    ["multiples", "Múltiplos", "Um gráfico pequeno por conta"],
    ["summary", "Resumo", "Texto pronto para ata ou conselho"]
];
const PROJECTIONS: [ProjectionMode, string][] = [
    ["avg3", "Média dos últimos 3 meses"],
    ["avg6", "Média dos últimos 6 meses"],
    ["avg12", "Média dos últimos 12 meses"],
    ["lastYear", "Mesmo mês do ano anterior"],
    ["plan", "Orçado"]
];

const nf = (max: number): Intl.NumberFormat => new Intl.NumberFormat("pt-BR", { maximumFractionDigits: max });
const NF0 = nf(0);
const NF1 = new Intl.NumberFormat("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
export const fmtFull = (n: number): string => (Math.abs(n) < 100 && !Number.isInteger(n) ? nf(2).format(n) : NF0.format(n));
export const fmtShort = (n: number): string => {
    const a = Math.abs(n);
    if (a >= 1e9) return `${NF1.format(n / 1e9)} bi`;
    if (a >= 1e6) return `${NF1.format(n / 1e6)} mi`;
    if (a >= 1e4) return `${NF0.format(n / 1e3)} mil`;
    return fmtFull(n);
};
const signed = (n: number, f: (n: number) => string): string => (n > 0 ? `+${f(n)}` : f(n));
const pctText = (n: number | null): string => (n === null ? "" : `${n > 0 ? "+" : ""}${NF1.format(n * 100)}%`);
const tidy = (t: string): string => t.replace(/^\s*\(\s*=\s*\)\s*/, "");

/** Botão que abre um painel; fecha ao clicar fora ou com Esc. */
export const Pop: React.FC<{ label: React.ReactNode; title: string; on: boolean; menuClass?: string; children: React.ReactNode }> = ({ label, title, on, menuClass, children }) => {
    const [open, setOpen] = React.useState(false);
    const ref = React.useRef<HTMLDivElement>(null);
    const menu = React.useRef<HTMLDivElement>(null);
    const [shift, setShift] = React.useState(0);
    React.useEffect(() => {
        if (!open) return undefined;
        const close = (e: MouseEvent): void => {
            if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
        };
        const esc = (e: KeyboardEvent): void => {
            if (e.key === "Escape") setOpen(false);
        };
        document.addEventListener("mousedown", close);
        document.addEventListener("keydown", esc);
        return () => {
            document.removeEventListener("mousedown", close);
            document.removeEventListener("keydown", esc);
        };
    }, [open]);
    // Perto da borda direita o painel anda para a esquerda em vez de ser cortado.
    React.useLayoutEffect(() => {
        const box = ref.current?.closest(".fs-root")?.getBoundingClientRect();
        const at = ref.current?.getBoundingClientRect();
        if (!open || !box || !at || !menu.current) return;
        const w = menu.current.offsetWidth;
        setShift(Math.max(box.left + 6 - at.left, Math.min(0, box.right - 8 - (at.left + w))));
    }, [open]);
    return (
        <div className="fs-views" ref={ref}>
            <div className="fs-months">
                <button type="button" className={`fs-month fs-ins-btn${on || open ? " active" : ""}`} aria-expanded={open} title={title} onClick={() => setOpen(o => !o)}>
                    {label}
                    <span className="fs-dd-caret">▾</span>
                </button>
            </div>
            {open ? (
                <div ref={menu} className={`fs-dd-menu fs-ins-menu ${menuClass ?? ""}`} style={{ left: shift }} onClick={e => e.stopPropagation()}>
                    {children}
                </div>
            ) : null}
        </div>
    );
};

export interface InsightsMenuProps {
    state: InsightsState;
    onChange: (patch: Partial<InsightsState>) => void;
    hasPlan: boolean;
    simulation?: SimulationId;
    simulations: SimulationId[];
    onSimulation: (s?: SimulationId) => void;
    canEdit: boolean;
}

const CompareSelect: React.FC<Pick<InsightsMenuProps, "state" | "onChange" | "hasPlan">> = ({ state, onChange, hasPlan }) => {
    const [text, setText] = React.useState(state.compareText ?? "");
    React.useEffect(() => setText(state.compareText ?? ""), [state.compareText]);
    return (
        <span className="fs-ins-compare">
            <select aria-label="Comparar com" className="fs-ins-select" value={state.compare === "plan" && !hasPlan ? "py" : state.compare} onChange={e => onChange({ compare: e.target.value as InsightsState["compare"] })}>
                <option value="py">Mesmos meses do ano anterior</option>
                <option value="prev">Período anterior</option>
                {hasPlan ? <option value="plan">Orçado</option> : null}
                <option value="free">Outro período…</option>
            </select>
            {state.compare === "free" ? (
                <input
                    className="fs-views-input"
                    aria-label="Período de comparação"
                    placeholder="ex.: jan a mar/2025"
                    value={text}
                    onChange={e => setText(e.target.value)}
                    onBlur={() => text !== (state.compareText ?? "") && onChange({ compareText: text })}
                    onKeyDown={e => e.key === "Enter" && onChange({ compareText: text })}
                />
            ) : null}
        </span>
    );
};

export const InsightsMenu: React.FC<InsightsMenuProps> = p => {
    const { state, onChange } = p;
    const name = VIEWS.find(v => v[0] === state.view)?.[1];
    const extra = [state.projection ? "projeção" : "", p.simulation ? SIMULATIONS.find(s => s.id === p.simulation)?.label.toLowerCase() : ""].filter(Boolean).join(", ");
    return (
        <Pop
            on={state.view !== "table" || state.cards || !!extra}
            title="Cascata, ponte, comparação, resumo, cartões, projeção e cenários"
            label={
                <>
                    Análise{state.view !== "table" ? `: ${name}` : ""}
                    {extra ? <small className="fs-ins-extra"> · {extra}</small> : null}
                </>
            }
        >
            <div className="fs-views-title">Ver</div>
            <div className="fs-ins-tiles">
                {VIEWS.map(([k, l, t]) => (
                    <button key={k} type="button" title={t} aria-pressed={state.view === k} className={state.view === k ? "active" : ""} onClick={() => onChange({ view: k })}>
                        <ViewIcon view={k} />
                        {l}
                    </button>
                ))}
            </div>
            <label className="fs-views-check">
                <input type="checkbox" checked={state.cards} onChange={e => onChange({ cards: e.target.checked })} />
                Cartões no topo (receita, EBITDA, resultado)
            </label>
            <div className="fs-views-title">Comparar com</div>
            <CompareSelect {...p} />
            <div className="fs-views-title">Completar até dezembro</div>
            <select aria-label="Projeção" className="fs-ins-select" value={state.projection ?? ""} onChange={e => onChange({ projection: (e.target.value || undefined) as ProjectionMode | undefined })}>
                <option value="">Não projetar (só o realizado)</option>
                {PROJECTIONS.filter(([k]) => k !== "plan" || p.hasPlan).map(([k, l]) => (
                    <option key={k} value={k}>
                        {l}
                    </option>
                ))}
            </select>
            {p.simulations.length || p.canEdit ? <div className="fs-views-title">Cenário</div> : null}
            {p.simulations.length ? (
                <div className="fs-ins-seg" role="group" aria-label="Cenário">
                    <button type="button" className={p.simulation ? "" : "active"} onClick={() => p.onSimulation(undefined)}>
                        Base
                    </button>
                    {SIMULATIONS.filter(s => p.simulations.includes(s.id)).map(s => (
                        <button key={s.id} type="button" className={p.simulation === s.id ? "active" : ""} onClick={() => p.onSimulation(s.id)}>
                            {s.label}
                        </button>
                    ))}
                </div>
            ) : p.canEdit ? (
                <div className="fs-views-hint">Nenhum ainda. No Editar, escolha Otimista ou Pessimista em "Cenário" e provisione os valores.</div>
            ) : null}
        </Pop>
    );
};

const ViewIcon: React.FC<{ view: InsightView }> = ({ view }) => {
    const d: Record<InsightView, [number, number, number, number][]> = {
        table: [[2, 3, 16, 2], [2, 8, 16, 2], [2, 13, 16, 2]],
        waterfall: [[2, 2, 3, 14], [6.5, 2, 3, 5], [11, 7, 3, 4], [15.5, 11, 3, 5]],
        bridge: [[2, 7, 3, 9], [6.5, 4, 3, 3], [11, 4, 3, 2], [15.5, 6, 3, 10]],
        compare: [[2, 3, 14, 2.5], [2, 6.5, 9, 2.5], [2, 11, 11, 2.5], [2, 14.5, 16, 2.5]],
        multiples: [[2, 2, 7, 6], [11, 2, 7, 6], [2, 10, 7, 6], [11, 10, 7, 6]],
        summary: [[2, 3, 16, 1.6], [2, 7, 13, 1.6], [2, 11, 16, 1.6], [2, 15, 8, 1.6]]
    };
    return (
        <svg viewBox="0 0 20 18" width="20" height="18" aria-hidden="true">
            {d[view].map((r, i) => (
                <rect key={i} x={r[0]} y={r[1]} width={r[2]} height={r[3]} fill="currentColor" />
            ))}
        </svg>
    );
};

// ---------------------------------------------------------------------------
// Contas e alertas
// ---------------------------------------------------------------------------

export const AccountsMenu: React.FC<{ filter: AccountFilter; onChange: (f: AccountFilter) => void; shownCount: number; total: number }> = ({ filter, onChange, shownCount, total }) => {
    const on = accountFilterOn(filter);
    const [min, setMin] = React.useState(filter.min ? String(filter.min) : "");
    React.useEffect(() => setMin(m => (Number(m.replace(/\./g, "").replace(",", ".")) === filter.min || (!m && !filter.min) ? m : filter.min ? String(filter.min) : "")), [filter.min]);
    return (
        <Pop
            on={on}
            title="Buscar conta, esconder zeradas e contas pequenas"
            label={
                <>
                    ⌕ {filter.search.trim() ? `"${filter.search.trim()}"` : "Contas"}
                    {on ? <small className="fs-ins-extra"> · {shownCount} de {total}</small> : null}
                </>
            }
        >
            <div className="fs-views-title">Buscar conta</div>
            <input autoFocus className="fs-views-input fs-ins-wide" placeholder="ex.: energia, pessoal, 3.1" value={filter.search} onChange={e => onChange({ ...filter, search: e.target.value })} />
            <label className="fs-views-check">
                <input type="checkbox" checked={filter.hideZeros} onChange={e => onChange({ ...filter, hideZeros: e.target.checked })} />
                Esconder contas zeradas
            </label>
            <label className="fs-views-check">
                Esconder abaixo de
                <input
                    className="fs-views-input"
                    inputMode="decimal"
                    placeholder="ex.: 5000"
                    value={min}
                    onChange={e => {
                        setMin(e.target.value);
                        const n = Number(e.target.value.replace(/\./g, "").replace(",", "."));
                        onChange({ ...filter, min: Number.isFinite(n) && n > 0 ? n : 0 });
                    }}
                />
            </label>
            <div className="fs-views-hint">Os totais continuam na tela e não mudam de valor.</div>
            {on ? (
                <button
                    type="button"
                    className="fs-link-btn"
                    onClick={() => {
                        setMin("");
                        onChange(NO_ACCOUNT_FILTER);
                    }}
                >
                    Mostrar todas as contas
                </button>
            ) : null}
        </Pop>
    );
};

export const AlertsMenu: React.FC<{ hits: AlertHit[]; onPick: (h: AlertHit) => void }> = ({ hits, onPick }) => (
    <Pop on={false} title="Valores que bateram nas regras de alerta" label={<b>! {hits.length} {hits.length === 1 ? "alerta" : "alertas"}</b>}>
        <div className="fs-views-title">Alertas no período</div>
        <div className="fs-ins-alerts">
            {hits.slice(0, 60).map((h, i) => (
                <button key={i} type="button" title="Mostrar esta conta na tabela" onClick={() => onPick(h)}>
                    <b>{tidy(h.row)}</b> · {h.column}
                    <small>
                        {h.text}, {h.rule}
                    </small>
                </button>
            ))}
        </div>
        {hits.length > 60 ? <div className="fs-views-hint">e mais {hits.length - 60}.</div> : null}
    </Pop>
);

// ---------------------------------------------------------------------------
// Dados prontos para as telas
// ---------------------------------------------------------------------------

export interface InsightsData {
    /** Todos os meses, sem total nem análise. */
    base: ProcessedModel;
    rows: ProcessedRow[];
    cur: Snapshot;
    ref: Snapshot | null;
    curName: string;
    refName: string;
    curKeys: string[];
    actualVsi: number;
    /** Por que não há comparação. */
    refProblem: string;
    /** Aviso curto (ex.: faltam meses na referência). */
    note: string;
    projected: boolean;
    alerts: AlertHit[];
    cards: ProcessedRow[];
}

const seriesOf = (d: InsightsData, row: ProcessedRow, keys: string[] | null): { label: string; value: number | null; projected?: boolean }[] =>
    d.base.columns.flatMap((c, i) =>
        c.kind === "data" && !c.derived && !c.isSubtotal && c.valueSourceIndex === d.actualVsi && (!keys || keys.includes(c.periodKey ?? ""))
            ? [{ label: shortKey(d.base, c.periodKey ?? ""), value: row.cells[i]?.display ?? null, projected: c.projected }]
            : []
    );
const shortKey = (m: ProcessedModel, key: string): string => {
    const p = (m.filterPeriods ?? m.periods).find(x => x.key === key);
    return p?.month !== undefined ? `${MON_SHORT[p.month]}/${String(p.year ?? "").slice(2)}` : key;
};

const Delta: React.FC<{ x: CompareRow; refName: string }> = ({ x, refName }) => {
    if (x.diff === null || x.ref === null) return <span className="fs-ins-delta">sem {refName}</span>;
    const t = x.percent ? `${signed(x.diff * 100, n => NF1.format(n))} p.p.` : pctText(x.pct) || signed(x.diff, fmtShort);
    return (
        <span className={`fs-ins-delta${x.good === false ? " bad" : ""}`}>
            {x.diff === 0 ? "=" : x.diff > 0 ? "▲" : "▼"} {t} <small>x {refName}</small>
        </span>
    );
};

export const InsightCards: React.FC<{ d: InsightsData; onPick: (row: ProcessedRow) => void }> = ({ d, onPick }) => {
    const list = compareRows(d.cards, d.cur, d.ref ?? new Map(), d.base.totalizers ?? []);
    const rev = revenueRow(d.base);
    const revV = rev ? d.cur.get(rev.id) ?? null : null;
    if (!list.length) return null;
    return (
        <div className="fs-ins-cards">
            {list.map(x => {
                const s = seriesOf(d, x.row, d.curKeys);
                const share = !x.percent && rev && rev.id !== x.row.id && revV && x.cur !== null ? x.cur / revV : null;
                return (
                    <button key={x.row.id} type="button" className="fs-ins-card" onClick={() => onPick(x.row)} title={`${tidy(x.row.label)}: ${x.cur === null ? "sem valor" : x.percent ? `${NF1.format(x.cur * 100)}%` : fmtFull(x.cur)} em ${d.curName}`}>
                        <span className="fs-ins-card-name">{tidy(x.row.label)}</span>
                        <span className={`fs-ins-card-value${(x.cur ?? 0) < 0 ? " neg" : ""}`}>{x.cur === null ? "–" : x.percent ? `${NF1.format(x.cur * 100)}%` : fmtShort(x.cur)}</span>
                        {d.ref ? <Delta x={x} refName={d.refName} /> : null}
                        {share !== null ? <span className="fs-ins-card-share">{NF1.format(share * 100)}% da receita</span> : null}
                        {s.length > 2 ? (
                            <span className="fs-ins-card-spark">
                                <Sparkline values={s.map(v => v.value)} type="line" height={30} color="#111111" negativeColor="#C0392B" title={`${s[0].label} a ${s[s.length - 1].label}`} />
                            </span>
                        ) : null}
                    </button>
                );
            })}
        </div>
    );
};

// ---------------------------------------------------------------------------
// Telas
// ---------------------------------------------------------------------------

/** Barras flutuantes na horizontal: cabem nomes longos e quantas contas houver. */
const StepBars: React.FC<{ steps: Step[]; base?: number; onPick: (id: string) => void }> = ({ steps, base, onPick }) => {
    if (!steps.length) return <Empty>Sem valores no período.</Empty>;
    const lo = Math.min(0, ...steps.map(s => Math.min(s.from, s.to)));
    const hi = Math.max(0, ...steps.map(s => Math.max(s.from, s.to)));
    const span = hi - lo || 1;
    const x = (v: number): number => ((v - lo) / span) * 100;
    return (
        <div className="fs-ins-steps">
            {steps.map((s, i) => {
                const a = x(Math.min(s.from, s.to));
                const w = Math.max(0.25, x(Math.max(s.from, s.to)) - a);
                const next = steps[i + 1];
                const kind = s.kind === "total" ? "total" : s.kind === "other" ? "other" : s.value < 0 ? "down" : "up";
                return (
                    <button
                        key={`${s.id}-${i}`}
                        type="button"
                        className={`fs-ins-step ${kind}`}
                        title={`${tidy(s.label)}: ${s.kind === "total" ? fmtFull(s.value) : signed(s.value, fmtFull)}${base ? ` (${NF1.format((s.value / Math.abs(base)) * 100)}% da receita)` : ""}`}
                        onClick={() => !s.id.startsWith("~") && onPick(s.id)}
                    >
                        <span className="fs-ins-step-name">{tidy(s.label)}</span>
                        <span className="fs-ins-track">
                            <i className="zero" style={{ left: `${x(0)}%` }} />
                            <i className="bar" style={{ left: `${a}%`, width: `${w}%` }} />
                            {next ? <i className="link" style={{ left: `${x(s.to)}%` }} /> : null}
                        </span>
                        <span className={`fs-ins-step-value${s.value < 0 ? " neg" : ""}`}>{s.kind === "total" ? fmtShort(s.value) : signed(s.value, fmtShort)}</span>
                        {base ? <span className="fs-ins-step-pct">{NF1.format((s.value / Math.abs(base)) * 100)}%</span> : null}
                    </button>
                );
            })}
        </div>
    );
};

const Empty: React.FC<{ children: React.ReactNode }> = ({ children }) => <div className="fs-ins-empty">{children}</div>;

const CompareTable: React.FC<{ list: CompareRow[]; d: InsightsData; top: number; collapsed: Set<string>; onToggle: (id: string) => void; onPick: (id: string) => void }> = ({ list, d, top, collapsed, onToggle, onPick }) => {
    const tots = d.base.totalizers ?? [];
    const byId = new Map(d.rows.map(r => [r.id, r]));
    const t = top > 0 ? topChanges(list, top, tots) : null;
    const open = (r: ProcessedRow): boolean => {
        let p = r.parentId;
        while (p) {
            if (collapsed.has(p)) return false;
            p = byId.get(p)?.parentId;
        }
        return true;
    };
    const rows = t ? t.top : list.filter(x => open(x.row));
    const max = Math.max(1e-9, ...rows.filter(x => !x.percent).map(x => Math.max(Math.abs(x.cur ?? 0), Math.abs(x.ref ?? 0))));
    if (!rows.length) return <Empty>Nenhuma conta mudou entre os dois períodos.</Empty>;
    const val = (x: CompareRow, v: number | null): string => (v === null ? "" : x.percent ? `${NF1.format(v * 100)}%` : fmtFull(v));
    return (
        <table className="fs-ins-table">
            <thead>
                <tr>
                    <th>Conta</th>
                    <th className="bars">
                        <i className="k cur" /> {d.curName} <i className="k ref" /> {d.refName}
                    </th>
                    <th>{d.curName}</th>
                    <th>{d.refName}</th>
                    <th>Diferença</th>
                    <th>%</th>
                </tr>
            </thead>
            <tbody>
                {rows.map(x => {
                    const total = !t && x.row.depth === 0 && (x.row.style.preset === "subtotal" || x.row.style.preset === "total" || x.row.style.bold || /^\s*\(\s*=/.test(x.row.label));
                    return (
                        <tr key={x.row.id} className={total ? "total" : ""} onClick={() => onPick(x.row.id)}>
                            <td style={{ paddingLeft: 8 + (t ? 0 : x.row.depth * 16) }}>
                                {!t && x.row.hasChildren ? (
                                    <button
                                        type="button"
                                        className="fs-ins-caret"
                                        aria-label={collapsed.has(x.row.id) ? "Abrir" : "Fechar"}
                                        onClick={e => {
                                            e.stopPropagation();
                                            onToggle(x.row.id);
                                        }}
                                    >
                                        {collapsed.has(x.row.id) ? "▸" : "▾"}
                                    </button>
                                ) : t ? null : (
                                    <span className="fs-ins-caret" />
                                )}
                                {x.row.label}
                                {t && x.row.parentId ? <small> {byId.get(x.row.parentId)?.label}</small> : null}
                            </td>
                            <td className="bars">
                                {x.percent ? null : (
                                    <>
                                        <i className="cur" style={{ width: `${(Math.abs(x.cur ?? 0) / max) * 100}%` }} />
                                        <i className="ref" style={{ width: `${(Math.abs(x.ref ?? 0) / max) * 100}%` }} />
                                    </>
                                )}
                            </td>
                            <td className={(x.cur ?? 0) < 0 ? "neg" : ""}>{val(x, x.cur)}</td>
                            <td className={(x.ref ?? 0) < 0 ? "neg" : ""}>{val(x, x.ref)}</td>
                            <td className={x.good === false ? "bad" : ""}>{x.diff === null ? "" : x.percent ? `${signed(x.diff * 100, n => NF1.format(n))} p.p.` : signed(x.diff, fmtFull)}</td>
                            <td className={x.good === false ? "bad" : ""}>{pctText(x.pct)}</td>
                        </tr>
                    );
                })}
                {t && t.restCount ? (
                    <tr className="rest">
                        <td>Outras {t.restCount} contas (efeito no resultado)</td>
                        <td className="bars" />
                        <td />
                        <td />
                        <td className={t.rest < 0 ? "bad" : ""}>{signed(t.rest, fmtFull)}</td>
                        <td />
                    </tr>
                ) : null}
            </tbody>
        </table>
    );
};

const Multiples: React.FC<{ d: InsightsData; group: string; same: boolean; list: CompareRow[]; onGroup: (id: string) => void }> = ({ d, group, same, list, onGroup }) => {
    const rows = list.filter(x => (group ? x.row.parentId === group : x.row.depth === 0));
    const data = rows.map(x => ({ x, s: seriesOf(d, x.row, d.curKeys) })).filter(o => o.s.some(v => v.value));
    if (!data.length) return <Empty>Sem valores no período.</Empty>;
    const all = Math.max(1e-9, ...data.filter(o => !o.x.percent).flatMap(o => o.s.map(v => Math.abs(v.value ?? 0))));
    return (
        <div className="fs-ins-multi">
            {data.map(({ x, s }) => {
                const own = Math.max(1e-9, ...s.map(v => Math.abs(v.value ?? 0)));
                const max = same && !x.percent ? all : own;
                const neg = s.some(v => (v.value ?? 0) < 0);
                const pos = s.some(v => (v.value ?? 0) > 0);
                const H = 64;
                const zero = neg && pos ? H / 2 : neg ? 0 : H;
                const room = neg && pos ? H / 2 : H;
                const w = 100 / s.length;
                return (
                    <button key={x.row.id} type="button" disabled={!x.row.hasChildren} className="fs-ins-small" title={x.row.hasChildren ? "Clique para ver as contas de dentro" : undefined} onClick={() => onGroup(x.row.id)}>
                        <span className="fs-ins-card-name">
                            {tidy(x.row.label)}
                            {x.row.hasChildren ? " ›" : ""}
                        </span>
                        <span className={`fs-ins-small-value${(x.cur ?? 0) < 0 ? " neg" : ""}`}>{x.cur === null ? "–" : x.percent ? `${NF1.format(x.cur * 100)}%` : fmtShort(x.cur)}</span>
                        {d.ref ? <Delta x={x} refName={d.refName} /> : null}
                        <svg viewBox={`0 0 100 ${H}`} preserveAspectRatio="none" height={H}>
                            <line x1="0" x2="100" y1={zero} y2={zero} stroke="#C9CBD1" strokeWidth="1" vectorEffect="non-scaling-stroke" />
                            {s.map((v, i) => {
                                const h = (Math.abs(v.value ?? 0) / max) * room;
                                return (
                                    <rect key={i} x={i * w + w * 0.14} width={w * 0.72} y={(v.value ?? 0) < 0 ? zero : zero - h} height={h} fill={v.projected ? "#B9BBC1" : "#333333"}>
                                        <title>{`${v.label}: ${v.value === null ? "sem valor" : x.percent ? `${NF1.format(v.value * 100)}%` : fmtFull(v.value)}${v.projected ? " (projetado)" : ""}`}</title>
                                    </rect>
                                );
                            })}
                        </svg>
                        <span className="fs-ins-small-axis">
                            <span>{s[0].label}</span>
                            <span>{s.length > 1 ? s[s.length - 1].label : ""}</span>
                        </span>
                    </button>
                );
            })}
        </div>
    );
};

export interface InsightsPanelProps {
    d: InsightsData;
    state: InsightsState;
    spec: FinancialSpec;
    hasPlan: boolean;
    collapsed: Set<string>;
    onToggle: (id: string) => void;
    onChange: (patch: Partial<InsightsState>) => void;
    /** Seleciona a conta (filtra a página do relatório). */
    onPick: (rowId: string) => void;
}

export const InsightsPanel: React.FC<InsightsPanelProps> = ({ d, state, spec, hasPlan, collapsed, onToggle, onChange, onPick }) => {
    const [copied, setCopied] = React.useState("");
    const tots = d.base.totalizers ?? [];
    const targets = bridgeTargets(d.rows, tots);
    const target = targets.find(t => t.id === state.target) ?? targets[targets.length - 1];
    const list = React.useMemo(() => compareRows(d.rows, d.cur, d.ref ?? new Map(), tots), [d]);
    const rev = revenueRow(d.base);
    const needsRef = state.view === "bridge" || state.view === "compare" || state.view === "summary";
    const title: Record<InsightView, string> = {
        table: "",
        waterfall: `Cascata de ${d.curName}`,
        bridge: `${target ? tidy(target.label) : "Ponte"}: de ${d.refName} para ${d.curName}`,
        compare: `${d.curName} x ${d.refName}`,
        multiples: `Contas mês a mês, ${d.curName}`,
        summary: `Resumo de ${d.curName}`
    };
    let body: React.ReactNode = null;
    if (needsRef && !d.ref) body = <Empty>{d.refProblem}</Empty>;
    else if (state.view === "waterfall") body = <StepBars steps={buildWaterfall(d.rows, d.cur, tots, spec)} base={rev ? d.cur.get(rev.id) ?? undefined : undefined} onPick={onPick} />;
    else if (state.view === "bridge")
        body = target ? (
            <StepBars steps={buildBridge(d.rows, d.ref as Snapshot, d.cur, target.id, tots, spec, [d.refName, d.curName], state.top ?? 8)} onPick={onPick} />
        ) : (
            <Empty>Não achei uma linha de total, como "(=) Resultado", para explicar.</Empty>
        );
    else if (state.view === "compare") body = <CompareTable list={list} d={d} top={state.top ?? 0} collapsed={collapsed} onToggle={onToggle} onPick={onPick} />;
    else if (state.view === "multiples") body = <Multiples d={d} group={state.group ?? ""} same={!!state.sameScale} list={list} onGroup={id => onChange({ group: id })} />;
    else if (state.view === "summary") {
        const text = summaryText({ cards: d.cards, list, tots, cur: d.curName, ref: d.refName, revenue: rev, fmt: fmtFull, alerts: d.alerts, projected: d.projected });
        body = (
            <div className="fs-ins-summary">
                <button
                    type="button"
                    className="fs-chip"
                    onClick={() =>
                        copyText(text).then(ok => {
                            setCopied(ok ? "Copiado" : "Selecione o texto e use Ctrl+C");
                            window.setTimeout(() => setCopied(""), 3000);
                        })
                    }
                >
                    {copied || "Copiar texto"}
                </button>
                <pre tabIndex={0}>{text}</pre>
            </div>
        );
    }
    const groupRow = state.view === "multiples" && state.group ? d.rows.find(r => r.id === state.group) : undefined;
    const check = (label: string, on: boolean, set: (v: boolean) => void): React.ReactNode => (
        <label className="fs-views-check">
            <input type="checkbox" checked={on} onChange={e => set(e.target.checked)} />
            {label}
        </label>
    );
    return (
        <div className={`fs-ins fs-insv-${state.view}`} onClick={e => e.stopPropagation()}>
            <div className="fs-ins-head">
                <b>{title[state.view]}</b>
                {groupRow ? (
                    <button type="button" className="fs-link-btn" onClick={() => onChange({ group: groupRow.parentId })}>
                        ‹ {tidy(groupRow.label)}
                    </button>
                ) : null}
                {state.view === "bridge" && targets.length > 1 ? (
                    <select aria-label="Total explicado" className="fs-ins-select" value={target?.id ?? ""} onChange={e => onChange({ target: e.target.value })}>
                        {targets.map(t => (
                            <option key={t.id} value={t.id}>
                                {tidy(t.label)}
                            </option>
                        ))}
                    </select>
                ) : null}
                {needsRef ? <CompareSelect state={state} onChange={onChange} hasPlan={hasPlan} /> : null}
                {state.view === "compare" ? check("Só as 10 maiores variações", !!state.top, v => onChange({ top: v ? 10 : undefined })) : null}
                {state.view === "multiples" ? check("Mesma escala em todos", !!state.sameScale, v => onChange({ sameScale: v || undefined })) : null}
                <button type="button" className="fs-link-btn fs-ins-back" onClick={() => onChange({ view: "table" })}>
                    Voltar à tabela
                </button>
            </div>
            {d.note || d.projected ? <div className="fs-ins-note">{[d.note, d.projected ? "Inclui meses projetados." : ""].filter(Boolean).join(" ")}</div> : null}
            <div className="fs-ins-body">{body}</div>
        </div>
    );
};


// ---------------------------------------------------------------------------
// Cabeçalho das colunas
// ---------------------------------------------------------------------------

export interface HeaderFormat {
    period: "both" | "joined" | "month";
    style: "full" | "short" | "shortYear" | "number";
    capitalize: boolean;
}

export const ColumnHeaderMenu: React.FC<{
    format: HeaderFormat;
    /** Uma coluna por ano. undefined = os dados não têm meses para agrupar. */
    grouped?: boolean;
    onGroup: (on: boolean) => void;
    onSetting: (name: string, kind: "dropdown" | "toggle", value: string | boolean) => void;
}> = ({ format, grouped, onGroup, onSetting }) => {
    const cap = (t: string): string => (format.capitalize ? t[0].toUpperCase() + t.slice(1) : t);
    const m = format.style === "number" ? "01" : format.style === "full" ? cap("janeiro") : cap("jan");
    const joined = format.style === "number" ? "01/2026" : format.style === "full" ? `${m} 2026` : `${m}/26`;
    const now = grouped ? "year" : format.period;
    const options: [string, string, string[]][] = [
        ["both", "Ano em cima, mês embaixo", ["2026", format.style === "shortYear" ? joined : m]],
        ["joined", "Mês e ano juntos", [joined]],
        ["month", "Só o mês", [m]],
        ...(grouped === undefined ? [] : [["year", "Só o ano (uma coluna por ano)", ["2026"]] as [string, string, string[]]])
    ];
    return (
        <Pop on={false} title="Cabeçalho das colunas: ano, mês ou os dois" label="Cabeçalho">
            <div className="fs-views-title">Cabeçalho das colunas</div>
            <div className="fs-ins-heads" role="radiogroup" aria-label="Ano e mês no cabeçalho">
                {options.map(([k, l, ex]) => (
                    <button
                        key={k}
                        type="button"
                        role="radio"
                        aria-checked={now === k}
                        className={now === k ? "active" : ""}
                        onClick={() => {
                            if (grouped !== undefined && (k === "year") !== grouped) onGroup(k === "year");
                            if (k !== "year" && k !== format.period) onSetting("headerPeriod", "dropdown", k);
                        }}
                    >
                        <span className="ex">{ex.map(e => <i key={e}>{e}</i>)}</span>
                        {l}
                    </button>
                ))}
            </div>
            <div className="fs-views-title">Nome do mês</div>
            <select aria-label="Nome do mês" className="fs-ins-select" value={format.style} disabled={now === "year"} onChange={e => onSetting("monthLabel", "dropdown", e.target.value)}>
                <option value="full">Completo (janeiro)</option>
                <option value="short">3 letras (jan)</option>
                {now === "both" || format.style === "shortYear" ? <option value="shortYear">3 letras com ano (jan/26)</option> : null}
                <option value="number">Número (01)</option>
            </select>
            <label className="fs-views-check">
                <input type="checkbox" checked={format.capitalize} disabled={now === "year"} onChange={e => onSetting("monthCapital", "toggle", e.target.checked)} />
                Inicial maiúscula
            </label>
            {now === "month" ? <div className="fs-views-hint">Com mais de um ano na tela, o ano aparece junto do mês para não confundir.</div> : null}
        </Pop>
    );
};
