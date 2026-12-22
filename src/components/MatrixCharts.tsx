/**
 * Painel de gráficos da Matriz: o usuário cria gráficos clicando nos ícones
 * (barras, colunas, linha, área, rosca, pizza, KPI), escolhe valor e "por",
 * e o layout (em cima, à direita, embaixo, só gráficos) ou um modelo pronto.
 * SVG puro; clicar numa barra/fatia filtra a tabela.
 */

import * as React from "react";
import { MatrixChartDef, MatrixChartKind, MatrixChartLayout, MatrixChartTemplate } from "../types/financialTypes";
import { TCol, TRow } from "../engine/tableModel";

export const PERIOD_BY = "__period";

const KINDS: [MatrixChartKind, string, string][] = [
    ["bar", "▤", "Barras"],
    ["column", "▥", "Colunas"],
    ["line", "⟋", "Linha"],
    ["area", "◢", "Área"],
    ["donut", "◎", "Rosca"],
    ["pie", "◕", "Pizza"],
    ["kpi", "#", "KPI"],
    ["cards", "▦", "Cartões"]
];
const LAYOUTS: [MatrixChartLayout, string, string][] = [
    ["top", "⬒", "Gráficos em cima"],
    ["right", "◨", "Gráficos à direita"],
    ["left", "◧", "Gráficos à esquerda"],
    ["bottom", "⬓", "Gráficos embaixo"],
    ["charts", "▦", "Só gráficos"]
];
const PALETTE = ["#111111", "#5C5F66", "#9A9DA3", "#C9CBD0", "#3C3C3C", "#7A7D84", "#B5B7BC", "#2A2B2E"];

export interface MatrixChartsProps {
    charts: MatrixChartDef[];
    layout: MatrixChartLayout;
    canEdit: boolean;
    rows: TRow[];
    numericCols: TCol[];
    dimCols: TCol[];
    defaultValue?: TCol;
    defaultBy?: TCol;
    trendSeries: { name: string; cols: TCol[] }[];
    format: (c: TCol, n: number) => string;
    /** Tira as linhas "(=)" das somas (período, total e KPI). */
    withoutSums: (rows: TRow[]) => TRow[];
    isPct: (c?: TCol) => boolean;
    locale: string;
    pick: { colId: string; value: string } | null;
    onPick: (colId: string, value: string) => void;
    onChange: (charts: MatrixChartDef[]) => void;
    onLayout: (layout: MatrixChartLayout) => void;
    /** Aplica gráficos e layout de uma vez (modelos). */
    onApply: (charts: MatrixChartDef[], layout: MatrixChartLayout) => void;
    templates: MatrixChartTemplate[];
    onTemplates: (list: MatrixChartTemplate[]) => void;
    /** Minimizado: só a barra do painel. */
    minimized: boolean;
    /** Editando: mostra ícones, layout, modelos e os controles de cada gráfico. */
    editing: boolean;
    onState: (patch: { chartsMinimized?: boolean; chartsEditing?: boolean }) => void;
    /** Mesmas linhas com todos os períodos (fora do filtro de Ano/Mês), para comparar. */
    fullRows?: TRow[];
    fullSeries?: { name: string; cols: TCol[] }[];
}

const newId = (): string => "c" + Date.now().toString(36) + (performance.now() | 0).toString(36);

interface Point {
    label: string;
    value: number;
}

/** Dados do gráfico: soma por item de texto (Top N + Outros) ou total de cada período. */
function pointsOf(def: MatrixChartDef, p: MatrixChartsProps): { points: Point[]; valueCol?: TCol } {
    const valueCol = p.numericCols.find(c => c.id === def.valueId) ?? p.defaultValue;
    if (def.byId === PERIOD_BY) {
        const series = p.trendSeries.find(s => s.cols.some(c => c.id === valueCol?.id)) ?? p.trendSeries[0];
        if (!series) return { points: [], valueCol };
        // Mais de um ano na tela: "jan/26" (senão "Janeiro" aparece duas vezes, sem dizer de que ano).
        const years = new Set(series.cols.map(c => c.group ?? ""));
        const name = (c: TCol): string => (years.size > 1 && c.group ? `${c.label.length > 4 ? c.label.slice(0, 3).toLowerCase() : c.label}/${/^\d{4}$/.test(c.group.trim()) ? c.group.trim().slice(2) : c.group}` : c.label);
        const pctSeries = p.isPct(series.cols[0]);
        const valueAt = (c: TCol): number => {
            const xs = p.withoutSums(p.rows).map(r => r.values[c.id]?.num).filter((n): n is number => typeof n === "number");
            const sum = xs.reduce((a, b) => a + b, 0);
            // Percentual não soma: média das linhas, como nos gráficos por conta.
            return pctSeries && xs.length ? sum / xs.length : sum;
        };
        return { valueCol: series.cols[0], points: series.cols.map(c => ({ label: name(c), value: valueAt(c) })) };
    }
    if (!valueCol) return { points: [] };
    const by = p.dimCols.find(c => c.id === def.byId) ?? p.defaultBy;
    if (!by) return { points: [{ label: "Total", value: p.withoutSums(p.rows).reduce((a, r) => a + (r.values[valueCol.id]?.num ?? 0), 0) }], valueCol };
    const avg = p.isPct(valueCol);
    const m = new Map<string, { s: number; n: number }>();
    p.rows.forEach(r => {
        const k = r.values[by.id]?.display || "(vazio)";
        const cur = m.get(k) ?? { s: 0, n: 0 };
        const v = r.values[valueCol.id]?.num;
        if (typeof v === "number") {
            cur.s += v;
            cur.n++;
        }
        m.set(k, cur);
    });
    let pts = Array.from(m.entries()).map(([label, x]) => ({ label, value: avg ? (x.n ? x.s / x.n : 0) : x.s }));
    pts.sort((a, b) => Math.abs(b.value) - Math.abs(a.value));
    const top = def.top ?? 10;
    if (top > 0 && pts.length > top) {
        const rest = pts.slice(top);
        pts = [...pts.slice(0, top), { label: `Outros (${rest.length})`, value: avg ? rest.reduce((a, b) => a + b.value, 0) / rest.length : rest.reduce((a, b) => a + b.value, 0) }];
    }
    return { points: pts, valueCol };
}

const useWidth = (): [React.RefObject<HTMLDivElement | null>, number] => {
    const ref = React.useRef<HTMLDivElement>(null);
    const [w, setW] = React.useState(360);
    React.useLayoutEffect(() => {
        const el = ref.current;
        if (!el) return undefined;
        const upd = (): void => setW(Math.max(160, el.clientWidth));
        upd();
        const ro = new ResizeObserver(upd);
        ro.observe(el);
        return () => ro.disconnect();
    }, []);
    return [ref, w];
};

const trunc = (s: string, n: number): string => (s.length > n ? s.slice(0, n - 1) + "…" : s);

const ChartSvg: React.FC<{
    def: MatrixChartDef;
    points: Point[];
    fmt: (n: number) => string;
    active?: string;
    onPick?: (label: string) => void;
}> = ({ def, points, fmt, active, onPick }) => {
    const [ref, W] = useWidth();
    const H = def.type === "kpi" ? 110 : def.h === "s" ? 150 : def.h === "l" ? 320 : 210;
    const clickable = !!onPick;
    const pickable = (l: string): boolean => clickable && !l.startsWith("Outros (");
    let body: React.ReactNode = null;
    if (!points.length) body = <text x={W / 2} y={H / 2} textAnchor="middle" className="mxc-empty">Sem dados</text>;
    else if (def.type === "kpi") {
        const total = points.reduce((a, b) => a + b.value, 0);
        body = (
            <>
                <text x={W / 2} y={58} textAnchor="middle" className="mxc-kpi">{fmt(total)}</text>
                <text x={W / 2} y={84} textAnchor="middle" className="mxc-kpi-sub">{points.length > 1 ? `${points.length} itens` : ""}</text>
            </>
        );
    } else if (def.type === "donut" || def.type === "pie") {
        const pos = points.filter(p => p.value > 0);
        const tot = pos.reduce((a, b) => a + b.value, 0) || 1;
        const cx = Math.min(W * 0.32, 110);
        const cy = H / 2;
        const R = Math.min(cx - 8, H / 2 - 10);
        const r0 = def.type === "donut" ? R * 0.58 : 0;
        let a0 = -Math.PI / 2;
        const arcs = pos.map((p, i) => {
            const a1 = a0 + (p.value / tot) * Math.PI * 2;
            const large = a1 - a0 > Math.PI ? 1 : 0;
            const P = (r: number, a: number): string => `${cx + r * Math.cos(a)},${cy + r * Math.sin(a)}`;
            const d =
                pos.length === 1
                    ? `M ${cx - R},${cy} a ${R},${R} 0 1,0 ${2 * R},0 a ${R},${R} 0 1,0 ${-2 * R},0` + (r0 ? ` M ${cx - r0},${cy} a ${r0},${r0} 0 1,1 ${2 * r0},0 a ${r0},${r0} 0 1,1 ${-2 * r0},0` : "")
                    : r0
                      ? `M ${P(R, a0)} A ${R},${R} 0 ${large} 1 ${P(R, a1)} L ${P(r0, a1)} A ${r0},${r0} 0 ${large} 0 ${P(r0, a0)} Z`
                      : `M ${cx},${cy} L ${P(R, a0)} A ${R},${R} 0 ${large} 1 ${P(R, a1)} Z`;
            a0 = a1;
            return (
                <path
                    key={p.label}
                    d={d}
                    fill={PALETTE[i % PALETTE.length]}
                    fillRule="evenodd"
                    stroke="#FFFFFF"
                    strokeWidth={1.5}
                    opacity={active && active !== p.label ? 0.35 : 1}
                    className={pickable(p.label) ? "mxc-click" : ""}
                    onClick={() => pickable(p.label) && onPick?.(p.label)}
                >
                    <title>{`${p.label}: ${fmt(p.value)} (${((p.value / tot) * 100).toFixed(1)}%)`}</title>
                </path>
            );
        });
        const lx = cx * 2 + 10;
        body = (
            <>
                {arcs}
                {def.type === "donut" ? <text x={cx} y={cy + 4} textAnchor="middle" className="mxc-center">{fmt(tot)}</text> : null}
                {pos.slice(0, 9).map((p, i) => (
                    <g key={p.label} transform={`translate(${lx},${18 + i * 20})`} className={pickable(p.label) ? "mxc-click" : ""} onClick={() => pickable(p.label) && onPick?.(p.label)}>
                        <rect width={10} height={10} y={-9} fill={PALETTE[i % PALETTE.length]} />
                        <text x={16} className="mxc-leg">{trunc(p.label, Math.max(8, Math.floor((W - lx - 70) / 6.5)))}</text>
                        <text x={W - lx - 4} textAnchor="end" className="mxc-leg mxc-leg-v">{((p.value / tot) * 100).toFixed(0)}%</text>
                    </g>
                ))}
            </>
        );
    } else {
        const vals = points.map(p => p.value);
        const max = Math.max(0, ...vals);
        const min = Math.min(0, ...vals);
        const span = max - min || 1;
        if (def.type === "bar") {
            const labW = Math.min(150, W * 0.34);
            const valW = 64;
            const plotW = Math.max(40, W - labW - valW - 8);
            const bh = Math.max(8, Math.min(22, (H - 10) / points.length - 4));
            const x0 = labW + ((0 - min) / span) * plotW;
            body = points.map((p, i) => {
                const y = 6 + i * (bh + 4);
                const xv = labW + ((p.value - min) / span) * plotW;
                return (
                    <g key={p.label} className={pickable(p.label) ? "mxc-click" : ""} onClick={() => pickable(p.label) && onPick?.(p.label)} opacity={active && active !== p.label ? 0.35 : 1}>
                        <text x={labW - 6} y={y + bh / 2 + 4} textAnchor="end" className="mxc-lab">{trunc(p.label, Math.floor(labW / 6.5))}</text>
                        <rect x={Math.min(x0, xv)} y={y} width={Math.max(1, Math.abs(xv - x0))} height={bh} fill={p.value < 0 ? "#C0392B" : i === 0 ? "#111111" : "#5C5F66"} rx={2} />
                        <text x={W - 4} y={y + bh / 2 + 4} textAnchor="end" className="mxc-val">{fmt(p.value)}</text>
                        <title>{`${p.label}: ${fmt(p.value)}`}</title>
                    </g>
                );
            });
        } else {
            const padL = 8;
            const padB = 34;
            const plotH = H - padB - 18;
            const n = points.length;
            const step = (W - padL * 2) / Math.max(1, n);
            const yOf = (v: number): number => 18 + ((max - v) / span) * plotH;
            const every = Math.max(1, Math.ceil(n / Math.floor((W - 20) / 46)));
            const labels = points.map((p, i) =>
                i % every === 0 ? (
                    <text key={`l${i}`} x={padL + step * i + step / 2} y={H - 18} textAnchor="middle" className="mxc-lab">{trunc(p.label, 9)}</text>
                ) : null
            );
            if (def.type === "column") {
                const bw = Math.max(3, step * 0.66);
                body = (
                    <>
                        <line x1={padL} x2={W - padL} y1={yOf(0)} y2={yOf(0)} stroke="#D5D7DD" />
                        {points.map((p, i) => {
                            const x = padL + step * i + (step - bw) / 2;
                            const y = Math.min(yOf(0), yOf(p.value));
                            return (
                                <g key={p.label} className={pickable(p.label) ? "mxc-click" : ""} onClick={() => pickable(p.label) && onPick?.(p.label)} opacity={active && active !== p.label ? 0.35 : 1}>
                                    <rect x={x} y={y} width={bw} height={Math.max(1, Math.abs(yOf(p.value) - yOf(0)))} fill={p.value < 0 ? "#C0392B" : "#111111"} rx={2} />
                                    <title>{`${p.label}: ${fmt(p.value)}`}</title>
                                </g>
                            );
                        })}
                        {labels}
                    </>
                );
            } else {
                const pts = points.map((p, i) => [padL + step * i + step / 2, yOf(p.value)] as [number, number]);
                const line = pts.map(([x, y], i) => `${i ? "L" : "M"}${x},${y}`).join(" ");
                const area = pts.length ? `${line} L${pts[pts.length - 1][0]},${yOf(0)} L${pts[0][0]},${yOf(0)} Z` : "";
                body = (
                    <>
                        <line x1={padL} x2={W - padL} y1={yOf(0)} y2={yOf(0)} stroke="#D5D7DD" />
                        {def.type === "area" ? <path d={area} fill="#111111" opacity={0.1} /> : null}
                        <path d={line} fill="none" stroke="#111111" strokeWidth={2} />
                        {pts.map(([x, y], i) => (
                            <circle key={i} cx={x} cy={y} r={3} fill={i === pts.length - 1 ? "#111111" : "#111111"}>
                                <title>{`${points[i].label}: ${fmt(points[i].value)}`}</title>
                            </circle>
                        ))}
                        {pts.length ? <text x={pts[pts.length - 1][0]} y={pts[pts.length - 1][1] - 8} textAnchor="end" className="mxc-val">{fmt(points[points.length - 1].value)}</text> : null}
                        {labels}
                    </>
                );
            }
        }
    }
    const h = def.type === "bar" && points.length ? Math.max(H, 12 + points.length * 26) : H;
    return (
        <div ref={ref} className="mxc-svgwrap">
            <svg width={W} height={h} viewBox={`0 0 ${W} ${h}`} role="img" aria-label={def.title || "Gráfico"}>
                {body}
            </svg>
        </div>
    );
};

// ---------------------------------------------------------------------------
// Cartões com comparação temporal (mês anterior / mesmo período do ano anterior)
// ---------------------------------------------------------------------------

interface CardStat {
    cur: number | null;
    curLabel: string;
    prev?: number | null;
    prevLabel?: string;
    py?: number | null;
    pyLabel?: string;
    spark: number[];
}

/** Colunas de período da medida escolhida (sem Total / Média). */
function seriesCols(def: MatrixChartDef, p: MatrixChartsProps): { cols: TCol[]; lastKey?: string } {
    const vis = p.trendSeries.find(x => x.cols.some(c => c.id === def.valueId)) ?? p.trendSeries[0];
    const visCols = vis ? vis.cols.filter(c => !c.model?.derived) : [];
    if (!p.fullSeries || !p.fullSeries.length) return { cols: visCols };
    const full =
        (vis ? p.fullSeries[p.trendSeries.indexOf(vis)] ?? p.fullSeries.find(x => x.name === vis.name) : undefined) ??
        p.fullSeries.find(x => x.cols.some(c => c.id === def.valueId)) ??
        p.fullSeries[0];
    const fullCols = full.cols.filter(c => !c.model?.derived);
    if (!fullCols.length) return { cols: visCols };
    // Mês de referência: o último período visível na tela com dados (mesmo que seja um mês só).
    const keyOf = (c: TCol): string => `${c.group ?? ""}|${c.label}`;
    const fullKeys = new Set(fullCols.map(keyOf));
    const candidates = (visCols.length ? visCols : p.numericCols.filter(c => !c.model?.derived)).filter(c => fullKeys.has(keyOf(c)));
    let lastKey: string | undefined;
    candidates.forEach(c => {
        if (p.rows.some(r => typeof r.values[c.id]?.num === "number")) lastKey = keyOf(c);
    });
    if (!lastKey) return { cols: visCols };
    // Ordem cronológica (os anos podem vir do mais novo para o mais antigo).
    const yr = (c: TCol): number => (c.group && /^\d{4}$/.test(c.group.trim()) ? Number(c.group.trim()) : 0);
    const order = fullCols.map((c, i) => ({ c, i })).sort((a, b) => yr(a.c) - yr(b.c) || a.i - b.i).map(x => x.c);
    return { cols: order, lastKey };
}

function statOf(rows: TRow[], cols: TCol[], basis: NonNullable<MatrixChartDef["basis"]>, valueCol?: TCol, lastKey?: string): CardStat {
    if (!cols.length) {
        const v = valueCol ? rows.reduce((a, r) => a + (r.values[valueCol.id]?.num ?? 0), 0) : null;
        return { cur: v, curLabel: "", spark: [] };
    }
    const sums = cols.map(c => {
        let has = false;
        const v = rows.reduce((a, r) => {
            const n = r.values[c.id]?.num;
            if (typeof n === "number") has = true;
            return a + (n ?? 0);
        }, 0);
        return has ? v : null;
    });
    let last = -1;
    if (lastKey) last = cols.findIndex(c => `${c.group ?? ""}|${c.label}` === lastKey);
    if (last < 0) sums.forEach((v, i) => v !== null && (last = i));
    if (last < 0) return { cur: null, curLabel: "", spark: [] };
    // Minigráfico: até 12 períodos terminando no mês de referência.
    const spark = sums.slice(Math.max(0, last - 11), last + 1).map(v => v ?? 0);
    const yr = (c: TCol): number | null => (c.group && /^\d{4}$/.test(c.group.trim()) ? Number(c.group.trim()) : null);
    const lab = (c: TCol): string => (c.group ? `${c.label.slice(0, 3).toLowerCase()}/${c.group}` : c.label);
    const findPy = (c: TCol): number => {
        const y = yr(c);
        return y === null ? -1 : cols.findIndex(x => x.label === c.label && yr(x) === y - 1);
    };
    const lc = cols[last];
    if (basis === "total") {
        return { cur: sums.reduce((a: number, v) => a + (v ?? 0), 0), curLabel: "período todo", spark };
    }
    if (basis === "ytd") {
        const y = yr(lc);
        const idx = cols.map((_, i) => i).filter(i => i <= last && (y === null || yr(cols[i]) === y));
        const cur = idx.reduce((a, i) => a + (sums[i] ?? 0), 0);
        const pyIdx = idx.map(i => findPy(cols[i]));
        const py = pyIdx.every(i => i >= 0) && pyIdx.some(i => sums[i] !== null) ? pyIdx.reduce((a, i) => a + (sums[i] ?? 0), 0) : null;
        return { cur, curLabel: `acum. até ${lab(lc)}`, py, pyLabel: y !== null ? `acum. ${y - 1}` : undefined, spark };
    }
    const pi = findPy(lc);
    return {
        cur: sums[last],
        curLabel: lab(lc),
        prev: last > 0 ? sums[last - 1] : null,
        prevLabel: last > 0 ? lab(cols[last - 1]) : undefined,
        py: pi >= 0 ? sums[pi] : null,
        pyLabel: pi >= 0 ? lab(cols[pi]) : undefined,
        spark
    };
}

const Spark: React.FC<{ values: number[] }> = ({ values }) => {
    if (values.length < 2) return null;
    const W = 120;
    const H = 26;
    const max = Math.max(...values);
    const min = Math.min(...values);
    const span = max - min || 1;
    const pts = values.map((v, i) => [(i / (values.length - 1)) * (W - 4) + 2, H - 3 - ((v - min) / span) * (H - 6)]);
    return (
        <svg className="mxc-spark" width={W} height={H} viewBox={`0 0 ${W} ${H}`} aria-hidden="true">
            <path d={pts.map(([x, y], i) => `${i ? "L" : "M"}${x},${y}`).join(" ")} fill="none" stroke="#111111" strokeWidth={1.4} />
            <circle cx={pts[pts.length - 1][0]} cy={pts[pts.length - 1][1]} r={2.4} fill="#111111" />
        </svg>
    );
};

const Delta: React.FC<{ cur: number | null; base: number | null | undefined; label?: string; what: string; invert?: boolean; fmt: (n: number) => string }> = ({
    cur,
    base,
    label,
    what,
    invert,
    fmt
}) => {
    if (cur === null || base === null || base === undefined) return <div className="mxc-delta mxc-delta-na">{what}: sem dado</div>;
    const diff = cur - base;
    const pct = base !== 0 ? diff / Math.abs(base) : null;
    const up = diff > 0;
    const good = diff === 0 ? null : invert ? !up : up;
    return (
        <div className={`mxc-delta${good === null ? "" : good ? " good" : " bad"}`} title={`${what}${label ? ` (${label})` : ""}: ${fmt(base)}`}>
            <b>
                {diff === 0 ? "=" : up ? "▲" : "▼"} {pct === null ? "—" : `${(Math.abs(pct) * 100).toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`}
            </b>
            <span>
                {what} {label ? <small>({label})</small> : null}
            </span>
        </div>
    );
};

const CardsView: React.FC<{ def: MatrixChartDef; p: MatrixChartsProps; fmt: (n: number) => string; by?: TCol; active?: string; onPick?: (label: string) => void }> = ({
    def,
    p,
    fmt,
    by,
    active,
    onPick
}) => {
    const { cols, lastKey } = seriesCols(def, p);
    const valueCol = p.numericCols.find(c => c.id === def.valueId) ?? p.defaultValue;
    // Com os dados completos, as linhas vêm de lá (mesmas contas da tela, todos os períodos).
    const srcRows = p.fullRows && lastKey ? p.fullRows : p.rows;
    const basis = def.basis ?? "last";
    const compare = def.compare ?? "both";
    const showPrev = basis === "last" && (compare === "prev" || compare === "both");
    const showPy = compare === "py" || compare === "both";
    const card = (title: string, rows: TRow[], key: string, clickable: boolean): React.ReactNode => {
        const st = statOf(rows, cols, basis, valueCol, lastKey);
        return (
            <div
                key={key}
                className={`mxc-kcard${clickable ? " mxc-click" : ""}${active && active === title ? " active" : ""}${active && active !== title ? " dim" : ""}`}
                onClick={() => clickable && onPick?.(title)}
            >
                <div className="mxc-k-label" title={title}>
                    {title}
                    {st.curLabel ? <small>{st.curLabel}</small> : null}
                </div>
                <div className="mxc-k-value">{st.cur === null ? "—" : fmt(st.cur)}</div>
                {cols.length ? (
                    <div className="mxc-k-deltas">
                        {showPrev ? <Delta cur={st.cur} base={st.prev} label={st.prevLabel} what="vs mês anterior" invert={def.invert} fmt={fmt} /> : null}
                        {showPy ? <Delta cur={st.cur} base={st.py} label={st.pyLabel} what="vs ano anterior" invert={def.invert} fmt={fmt} /> : null}
                    </div>
                ) : (
                    <div className="mxc-delta mxc-delta-na">sem períodos nas colunas para comparar</div>
                )}
                {def.spark !== false && st.spark.length > 1 ? <Spark values={st.spark} /> : null}
            </div>
        );
    };
    if (def.type === "kpi" || !by) return <div className="mxc-kgrid mxc-kgrid-1">{card(def.title || "Total", p.withoutSums(srcRows), "total", false)}</div>;
    // Um cartão por item (Top N pelo valor atual).
    const groups = new Map<string, TRow[]>();
    srcRows.forEach(r => {
        const k = r.values[by.id]?.display || "(vazio)";
        groups.set(k, [...(groups.get(k) ?? []), r]);
    });
    const ranked = Array.from(groups.entries())
        .map(([k, rows]) => ({ k, rows, v: Math.abs(statOf(rows, cols, basis, valueCol, lastKey).cur ?? 0) }))
        .sort((a, b) => b.v - a.v);
    const top = def.top ?? 6;
    const list = top > 0 ? ranked.slice(0, top) : ranked;
    return <div className="mxc-kgrid">{list.map(x => card(x.k, x.rows, x.k, true))}</div>;
};

const PRESETS: [string, string, (p: MatrixChartsProps) => MatrixChartDef[]][] = [
    ["Resumo", "KPI + rosca + barras", () => [
        { id: newId() + "a", type: "kpi", title: "Total" },
        { id: newId() + "b", type: "donut", title: "Composição", top: 6 },
        { id: newId() + "c", type: "bar", title: "Ranking", top: 10 }
    ]],
    ["Cartões", "Um cartão por item com mês anterior e ano anterior", () => [
        { id: newId() + "a", type: "kpi", title: "Total", basis: "last", compare: "both" },
        { id: newId() + "b", type: "cards", title: "Por item", basis: "last", compare: "both", top: 6 }
    ]],
    ["Ranking", "Barras Top 10", () => [{ id: newId(), type: "bar", title: "Top 10", top: 10 }]],
    ["Evolução", "Linha + colunas por período", p =>
        p.trendSeries.length
            ? [
                  { id: newId() + "a", type: "line", title: "Evolução", byId: PERIOD_BY },
                  { id: newId() + "b", type: "column", title: "Por período", byId: PERIOD_BY }
              ]
            : [{ id: newId(), type: "column", title: "Por item", top: 12 }]],
    ["Composição", "Rosca + pizza", () => [
        { id: newId() + "a", type: "donut", title: "Composição", top: 6 },
        { id: newId() + "b", type: "pie", title: "Participação", top: 6 }
    ]]
];

export const MatrixCharts: React.FC<MatrixChartsProps> = p => {
    const { charts, layout } = p;
    const [naming, setNaming] = React.useState<string | null>(null);
    const fresh = (list: MatrixChartDef[]): MatrixChartDef[] => list.map((c, i) => ({ ...c, id: newId() + i }));
    const saveTemplate = (): void => {
        const name = (naming ?? "").trim() || `Modelo ${p.templates.length + 1}`;
        p.onTemplates([...p.templates, { id: newId(), name, charts: charts.map(c => ({ ...c })), layout }]);
        setNaming(null);
    };
    const add = (type: MatrixChartKind): void => {
        const byPeriod = (type === "line" || type === "area") && p.trendSeries.length > 0;
        const label = KINDS.find(k => k[0] === type)?.[2] ?? "Gráfico";
        const cardish = type === "kpi" || type === "cards";
        p.onChange([
            ...charts,
            {
                id: newId(),
                type,
                title: type === "kpi" ? "Total" : label,
                top: type === "donut" || type === "pie" || type === "cards" ? 6 : 10,
                ...(byPeriod ? { byId: PERIOD_BY } : {}),
                ...(cardish ? { basis: "last" as const, compare: "both" as const } : {})
            }
        ]);
    };
    const patch = (id: string, x: Partial<MatrixChartDef>): void => p.onChange(charts.map(c => (c.id === id ? { ...c, ...x } : c)));
    const move = (id: string, d: -1 | 1): void => {
        const i = charts.findIndex(c => c.id === id);
        const j = i + d;
        if (i < 0 || j < 0 || j >= charts.length) return;
        const next = [...charts];
        [next[i], next[j]] = [next[j], next[i]];
        p.onChange(next);
    };
    const { minimized, editing } = p;
    const bar = (
        <div className="mxc-bar">
            <button
                type="button"
                className="mxc-bar-title"
                title={minimized ? "Exibir os gráficos" : "Minimizar os gráficos"}
                onClick={() => p.onState({ chartsMinimized: !minimized })}
            >
                <span className="mxc-caret">{minimized ? "▸" : "▾"}</span> Gráficos
                <small>{charts.length ? ` · ${charts.length}` : ""}</small>
            </button>
            <span className="mxc-bar-right">
                {!minimized ? (
                    editing ? (
                        <button type="button" className="mxc-bar-btn mxc-done" title="Esconder os ícones e controles e deixar só os gráficos" onClick={() => p.onState({ chartsEditing: false })}>
                            ✓ Concluir
                        </button>
                    ) : (
                        <button type="button" className="mxc-bar-btn" title="Adicionar, trocar ou tirar gráficos" onClick={() => p.onState({ chartsEditing: true })}>
                            ✎ Editar gráficos
                        </button>
                    )
                ) : null}
                <button type="button" className="mxc-bar-btn" title={minimized ? "Exibir" : "Minimizar"} onClick={() => p.onState({ chartsMinimized: !minimized })}>
                    {minimized ? "Exibir" : "Minimizar"}
                </button>
            </span>
        </div>
    );
    if (minimized) return <div className={`mxc mxc-${layout} mxc-min`}>{bar}</div>;
    return (
        <div className={`mxc mxc-${layout}${editing ? " mxc-editing" : " mxc-view"}`}>
            {bar}
            {editing ? (
            <div className="mxc-builder">
                <span className="mxc-blabel">Adicionar</span>
                <div className="mxc-icons">
                    {KINDS.map(([k, icon, label]) => (
                        <button key={k} type="button" className="mxc-icon" title={`Adicionar gráfico de ${label.toLowerCase()}`} onClick={() => add(k)}>
                            <span>{icon}</span>
                            <small>{label}</small>
                        </button>
                    ))}
                </div>
                <span className="mxc-blabel">Layout</span>
                <div className="mxc-icons">
                    {LAYOUTS.map(([k, icon, label]) => (
                        <button key={k} type="button" className={`mxc-icon${layout === k ? " active" : ""}`} title={label} onClick={() => p.onLayout(k)}>
                            <span>{icon}</span>
                        </button>
                    ))}
                </div>
                <span className="mxc-blabel">Modelos</span>
                <div className="mxc-presets">
                    {PRESETS.map(([name, hint, make]) => (
                        <button key={name} type="button" className="mxc-preset" title={hint} onClick={() => p.onChange(make(p))}>
                            {name}
                        </button>
                    ))}
                    {p.templates.map(t => (
                        <span key={t.id} className={`mxc-preset mxc-tpl${t.isDefault ? " mxc-tpl-default" : ""}`}>
                            <button type="button" title={`Aplicar "${t.name}" (${t.charts.length} gráficos)`} onClick={() => p.onApply(fresh(t.charts), t.layout)}>
                                {t.name}
                            </button>
                            {p.canEdit ? (
                                <>
                                    <button
                                        type="button"
                                        className="mxc-tpl-ic"
                                        title={t.isDefault ? "É o modelo padrão (clique para tirar)" : "Usar como padrão quando a Matriz não tiver gráficos"}
                                        onClick={() => p.onTemplates(p.templates.map(x => ({ ...x, isDefault: x.id === t.id ? !t.isDefault : false })))}
                                    >
                                        {t.isDefault ? "★" : "☆"}
                                    </button>
                                    <button type="button" className="mxc-tpl-ic" title="Excluir modelo" onClick={() => p.onTemplates(p.templates.filter(x => x.id !== t.id))}>
                                        ×
                                    </button>
                                </>
                            ) : null}
                        </span>
                    ))}
                    {p.canEdit && charts.length ? (
                        naming !== null ? (
                            <span className="mxc-naming">
                                <input
                                    autoFocus
                                    value={naming}
                                    maxLength={30}
                                    placeholder="Nome do modelo"
                                    onChange={e => setNaming(e.target.value)}
                                    onKeyDown={e => {
                                        if (e.key === "Enter") saveTemplate();
                                        if (e.key === "Escape") setNaming(null);
                                    }}
                                />
                                <button type="button" className="mxc-preset mxc-save" onClick={saveTemplate}>
                                    Salvar
                                </button>
                            </span>
                        ) : (
                            <button type="button" className="mxc-preset mxc-save" title="Guardar estes gráficos e o layout como um modelo seu" onClick={() => setNaming("")}>
                                ＋ Salvar como modelo
                            </button>
                        )
                    ) : null}
                    {charts.length ? (
                        <button type="button" className="mxc-preset mxc-clear" title="Tirar todos os gráficos" onClick={() => p.onChange([])}>
                            Limpar
                        </button>
                    ) : null}
                </div>
            </div>
            ) : null}
            {!charts.length ? (
                <div className="mxc-hint">
                    {editing ? "Clique num ícone acima para criar um gráfico, ou escolha um modelo pronto." : "Nenhum gráfico. Clique em ✎ Editar gráficos para criar."}
                </div>
            ) : null}
            <div className="mxc-grid">
                {charts.map((def, idx) => {
                    const { points, valueCol } = pointsOf(def, p);
                    const fmt = (n: number): string => (valueCol ? p.format(valueCol, n) : n.toLocaleString(p.locale));
                    const by = def.byId === PERIOD_BY ? undefined : p.dimCols.find(c => c.id === def.byId) ?? p.defaultBy;
                    return (
                        <div key={def.id} className={`mxc-card mxc-card-${def.type} mxc-h-${def.h ?? "m"}`} style={def.w && def.w > 1 ? { gridColumn: `span ${def.w}` } : undefined}>
                            {!editing ? <div className="mxc-head"><span className="mxc-title-ro">{def.title}</span></div> : null}
                            {editing ? (
                            <>
                            <div className="mxc-head">
                                <input className="mxc-title" value={def.title ?? ""} placeholder="Título" onChange={e => patch(def.id, { title: e.target.value })} />
                                <span className="mxc-types">
                                    {KINDS.map(([k, icon, label]) => (
                                        <button key={k} type="button" className={def.type === k ? "active" : ""} title={label} onClick={() => patch(def.id, { type: k })}>
                                            {icon}
                                        </button>
                                    ))}
                                </span>
                                <span className="mxc-size" title="Tamanho: largura (colunas) e altura">
                                    {([1, 2, 3] as const).map(n => (
                                        <button key={`w${n}`} type="button" className={(def.w ?? 1) === n ? "active" : ""} title={`Largura: ${n} coluna${n > 1 ? "s" : ""}`} onClick={() => patch(def.id, { w: n })}>
                                            {n === 1 ? "▯" : n === 2 ? "▭" : "▬"}
                                        </button>
                                    ))}
                                    {(["s", "m", "l"] as const).map(k => (
                                        <button key={`h${k}`} type="button" className={(def.h ?? "m") === k ? "active" : ""} title={`Altura: ${k === "s" ? "pequena" : k === "m" ? "média" : "grande"}`} onClick={() => patch(def.id, { h: k })}>
                                            {k === "s" ? "P" : k === "m" ? "M" : "G"}
                                        </button>
                                    ))}
                                </span>
                                <span className="mxc-acts">
                                    <button type="button" title="Mover para trás" disabled={idx === 0} onClick={() => move(def.id, -1)}>
                                        ‹
                                    </button>
                                    <button type="button" title="Mover para frente" disabled={idx === charts.length - 1} onClick={() => move(def.id, 1)}>
                                        ›
                                    </button>
                                    <button type="button" title="Tirar este gráfico" onClick={() => p.onChange(charts.filter(c => c.id !== def.id))}>
                                        ×
                                    </button>
                                </span>
                            </div>
                            <div className="mxc-opts">
                                <select value={def.valueId ?? p.defaultValue?.id ?? ""} onChange={e => patch(def.id, { valueId: e.target.value })} title="Valor">
                                    {p.numericCols.map(c => (
                                        <option key={c.id} value={c.id}>
                                            {c.group ? `${c.group} · ${c.label}` : c.label}
                                        </option>
                                    ))}
                                </select>
                                {def.type === "kpi" || def.type === "cards" ? (
                                    <>
                                        <select value={def.basis ?? "last"} onChange={e => patch(def.id, { basis: e.target.value as MatrixChartDef["basis"] })} title="Base do valor">
                                            <option value="last">Último mês</option>
                                            <option value="ytd">Acumulado no ano</option>
                                            <option value="total">Período todo</option>
                                        </select>
                                        <select value={def.compare ?? "both"} onChange={e => patch(def.id, { compare: e.target.value as MatrixChartDef["compare"] })} title="Comparar com">
                                            <option value="both">vs mês ant. e ano ant.</option>
                                            <option value="prev">vs mês anterior</option>
                                            <option value="py">vs ano anterior</option>
                                            <option value="none">sem comparação</option>
                                        </select>
                                        <label className="mxc-chk" title="Conta de custo/despesa: cair é bom">
                                            <input type="checkbox" checked={!!def.invert} onChange={e => patch(def.id, { invert: e.target.checked })} /> custo
                                        </label>
                                        <label className="mxc-chk">
                                            <input type="checkbox" checked={def.spark !== false} onChange={e => patch(def.id, { spark: e.target.checked })} /> minigráfico
                                        </label>
                                    </>
                                ) : null}
                                {def.type === "cards" ? (
                                    <>
                                        <span>por</span>
                                        <select value={def.byId && def.byId !== PERIOD_BY ? def.byId : p.defaultBy?.id ?? ""} onChange={e => patch(def.id, { byId: e.target.value })} title="Um cartão para cada">
                                            {p.dimCols.map(c => (
                                                <option key={c.id} value={c.id}>
                                                    {c.label}
                                                </option>
                                            ))}
                                        </select>
                                        <select value={def.top ?? 6} onChange={e => patch(def.id, { top: Number(e.target.value) })} title="Quantos cartões">
                                            {[3, 4, 6, 8, 12, 0].map(n => (
                                                <option key={n} value={n}>
                                                    {n ? `${n} cartões` : "Todos"}
                                                </option>
                                            ))}
                                        </select>
                                    </>
                                ) : null}
                                {def.type !== "kpi" && def.type !== "cards" ? (
                                    <>
                                        <span>por</span>
                                        <select value={def.byId ?? p.defaultBy?.id ?? ""} onChange={e => patch(def.id, { byId: e.target.value })} title="Por">
                                            {p.dimCols.map(c => (
                                                <option key={c.id} value={c.id}>
                                                    {c.label}
                                                </option>
                                            ))}
                                            {p.trendSeries.length ? <option value={PERIOD_BY}>Período (evolução)</option> : null}
                                        </select>
                                        {def.byId !== PERIOD_BY ? (
                                            <select value={def.top ?? 10} onChange={e => patch(def.id, { top: Number(e.target.value) })} title="Quantos itens">
                                                {[5, 6, 10, 15, 25, 0].map(n => (
                                                    <option key={n} value={n}>
                                                        {n ? `Top ${n}` : "Todos"}
                                                    </option>
                                                ))}
                                            </select>
                                        ) : null}
                                    </>
                                ) : null}
                            </div>
                            </>
                            ) : null}
                            {def.type === "kpi" || def.type === "cards" ? (
                                <CardsView
                                    def={def}
                                    p={p}
                                    fmt={fmt}
                                    by={def.type === "cards" ? (def.byId && def.byId !== PERIOD_BY ? p.dimCols.find(c => c.id === def.byId) : undefined) ?? p.defaultBy : undefined}
                                    active={p.pick && def.type === "cards" ? p.pick.value : undefined}
                                    onPick={label => {
                                        const b = (def.byId && def.byId !== PERIOD_BY ? p.dimCols.find(c => c.id === def.byId) : undefined) ?? p.defaultBy;
                                        if (b) p.onPick(b.id, label);
                                    }}
                                />
                            ) : (
                            <ChartSvg
                                def={def}
                                points={points}
                                fmt={fmt}
                                active={by && p.pick && p.pick.colId === by.id ? p.pick.value : undefined}
                                onPick={by ? label => p.onPick(by.id, label) : undefined}
                            />
                            )}
                        </div>
                    );
                })}
            </div>
        </div>
    );
};
