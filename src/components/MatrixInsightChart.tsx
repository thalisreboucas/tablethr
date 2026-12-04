/**
 * Gráfico de análise da Matriz, ligado às linhas filtradas da tabela.
 *  - Ranking: barras horizontais de um valor por uma dimensão (clique filtra a tabela).
 *  - Evolução: linha do total por período (até 3 medidas), com cruz e dica ao passar o mouse.
 * Cores: preto e branco por padrão (série 1 #111111, série 2 #7A7D84, série 3 #C2C4C9).
 */

import * as React from "react";
import { TCol, TRow } from "../engine/tableModel";

export const SERIES_COLORS = ["#111111", "#7A7D84", "#C2C4C9"];
const NEG_COLOR = "#7A7D84";

export type InsightKind = "rank" | "trend";

export interface InsightChartProps {
    kind: InsightKind;
    rows: TRow[];
    /** Coluna de valor (ranking) — número. */
    valueCol?: TCol;
    /** Dimensão (ranking) — texto. */
    byCol?: TCol;
    top: number;
    /** Percentuais: média em vez de soma. */
    average?: boolean;
    /** Séries da evolução: cada uma é uma lista de colunas (períodos) da mesma medida. */
    trendSeries: { name: string; cols: TCol[] }[];
    format: (col: TCol, n: number) => string;
    activeKey?: string;
    onPick?: (value: string) => void;
    height: number;
}

const niceTicks = (min: number, max: number, count = 4): number[] => {
    if (min === max) {
        const d = Math.abs(min) || 1;
        min -= d;
        max += d;
    }
    const span = max - min;
    const step0 = span / count;
    const mag = Math.pow(10, Math.floor(Math.log10(step0)));
    const norm = step0 / mag;
    const step = (norm >= 5 ? 10 : norm >= 2 ? 5 : norm >= 1 ? 2 : 1) * mag;
    const out: number[] = [];
    const start = Math.floor(min / step) * step;
    const end = Math.ceil(max / step) * step;
    for (let v = start; v <= end + step * 0.001; v += step) out.push(Math.abs(v) < step * 1e-9 ? 0 : v);
    return out;
};

const compact = (n: number): string => {
    const a = Math.abs(n);
    const f = (x: number, s: string): string => `${(n < 0 ? -x : x).toLocaleString("pt-BR", { maximumFractionDigits: 1 })}${s}`;
    if (a >= 1e9) return f(a / 1e9, " bi");
    if (a >= 1e6) return f(a / 1e6, " mi");
    if (a >= 1e3) return f(a / 1e3, " mil");
    return n.toLocaleString("pt-BR", { maximumFractionDigits: 1 });
};

export const MatrixInsightChart: React.FC<InsightChartProps> = props => {
    const ref = React.useRef<HTMLDivElement>(null);
    const [width, setWidth] = React.useState(600);
    const [hover, setHover] = React.useState<number | null>(null);
    React.useLayoutEffect(() => {
        const el = ref.current;
        if (!el) return undefined;
        const upd = (): void => setWidth(Math.max(240, el.clientWidth));
        upd();
        const ro = new ResizeObserver(upd);
        ro.observe(el);
        return () => ro.disconnect();
    }, []);

    if (props.kind === "rank") {
        const { valueCol, byCol } = props;
        if (!valueCol || !byCol) return <div ref={ref} className="mx-ins-empty">Escolha o valor e a dimensão.</div>;
        const sums = new Map<string, number>();
        const counts = new Map<string, number>();
        props.rows.forEach(r => {
            const k = r.values[byCol.id]?.display || "(vazio)";
            const v = r.values[valueCol.id]?.num;
            if (v === null || v === undefined) return;
            sums.set(k, (sums.get(k) ?? 0) + v);
            counts.set(k, (counts.get(k) ?? 0) + 1);
        });
        if (props.average) sums.forEach((v, k) => sums.set(k, v / (counts.get(k) || 1)));
        let items = Array.from(sums.entries()).sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]));
        const rest = props.top > 0 && items.length > props.top ? items.slice(props.top) : [];
        if (rest.length) {
            const restVal = rest.reduce((s, x) => s + x[1], 0);
            items = [...items.slice(0, props.top), [`Outros (${rest.length})`, props.average ? restVal / rest.length : restVal]];
        }
        if (!items.length) return <div ref={ref} className="mx-ins-empty">Sem dados com esses filtros.</div>;
        const max = Math.max(...items.map(i => Math.abs(i[1])), 1);
        const hasNeg = items.some(i => i[1] < 0);
        const labelW = Math.min(220, Math.max(90, width * 0.28));
        const valueW = 96;
        const barArea = Math.max(60, width - labelW - valueW - 44);
        const zeroX = hasNeg ? barArea / 2 : 0;
        const scale = (hasNeg ? barArea / 2 : barArea) / max;
        const rowH = 26;
        return (
            <div ref={ref} className="mx-ins" style={{ maxHeight: props.height, overflowY: "auto" }}>
                {items.map(([k, v], i) => {
                    const isOther = rest.length > 0 && i === items.length - 1;
                    const w = Math.max(2, Math.abs(v) * scale);
                    const active = props.activeKey === k;
                    return (
                        <div
                            key={k}
                            className={`mx-rank-row${active ? " active" : ""}${isOther ? " other" : ""}${props.activeKey && !active ? " dim" : ""}`}
                            style={{ height: rowH }}
                            title={`${k}: ${props.format(valueCol, v)}`}
                            onClick={() => !isOther && props.onPick?.(k)}
                        >
                            <span className="mx-rank-label" style={{ width: labelW }}>
                                {k}
                            </span>
                            <span className="mx-rank-track" style={{ width: barArea }}>
                                {hasNeg ? <i className="mx-rank-zero" style={{ left: zeroX }} /> : null}
                                <span
                                    className="mx-rank-bar"
                                    style={{
                                        width: w,
                                        left: v < 0 ? zeroX - w : zeroX,
                                        background: isOther ? "#B9BCC4" : v < 0 ? NEG_COLOR : SERIES_COLORS[0],
                                        borderRadius: v < 0 ? "4px 0 0 4px" : "0 4px 4px 0"
                                    }}
                                />
                            </span>
                            <span className="mx-rank-value" style={{ width: valueW }}>
                                {props.format(valueCol, v)}
                            </span>
                        </div>
                    );
                })}
            </div>
        );
    }

    // ---- Evolução ----
    const series = props.trendSeries.slice(0, 3);
    const periods = series[0]?.cols ?? [];
    if (periods.length < 2) return <div ref={ref} className="mx-ins-empty">A evolução precisa de períodos nas colunas (ex.: meses).</div>;
    const sums = series.map(s => s.cols.map(c => props.rows.reduce((t, r) => t + (r.values[c.id]?.num ?? 0), 0)));
    const all = sums.flat();
    const ticks = niceTicks(Math.min(0, ...all), Math.max(0, ...all));
    const lo = ticks[0];
    const hi = ticks[ticks.length - 1];
    const padL = 56;
    const padR = 16;
    const padT = 10;
    const padB = 26;
    const H = props.height;
    const W = width;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;
    const x = (i: number): number => padL + (periods.length === 1 ? plotW / 2 : (i * plotW) / (periods.length - 1));
    const y = (v: number): number => padT + plotH - ((v - lo) / (hi - lo || 1)) * plotH;
    const step = Math.max(1, Math.ceil(periods.length / Math.max(2, Math.floor(plotW / 70))));
    // Nome do período: com várias medidas o período está no grupo (ex.: "jan-26 · Actual").
    const periodName = (c: TCol): string => (series.length && c.label === series[0].name && c.group ? c.group : c.group ? `${c.group} · ${c.label}` : c.label);
    const labelOf = (c: TCol): string => {
        const n = periodName(c);
        const m = /^(\d{4}) · (\w{3})/i.exec(n);
        return m ? `${m[2].slice(0, 3)}/${m[1].slice(2)}` : n.length > 10 ? n.slice(0, 10) : n;
    };

    const onMove = (e: React.MouseEvent<SVGRectElement>): void => {
        const rect = (e.currentTarget as SVGRectElement).getBoundingClientRect();
        const px = e.clientX - rect.left;
        const i = Math.round((px / rect.width) * (periods.length - 1));
        setHover(Math.max(0, Math.min(periods.length - 1, i)));
    };

    return (
        <div ref={ref} className="mx-ins">
            {series.length > 1 ? (
                <div className="mx-legend">
                    {series.map((s, i) => (
                        <span key={s.name}>
                            <i style={{ background: SERIES_COLORS[i] }} />
                            {s.name}
                        </span>
                    ))}
                </div>
            ) : null}
            <div className="mx-trend-wrap">
                <svg width={W} height={H} className="mx-trend" role="img" aria-label="Evolução por período">
                    {ticks.map(t => (
                        <g key={t}>
                            <line x1={padL} x2={W - padR} y1={y(t)} y2={y(t)} stroke={t === 0 ? "#C9CBD1" : "#EEEFF2"} strokeWidth={1} />
                            <text x={padL - 8} y={y(t) + 3.5} textAnchor="end" className="mx-axis">
                                {compact(t)}
                            </text>
                        </g>
                    ))}
                    {periods.map((c, i) =>
                        i % step === 0 || i === periods.length - 1 ? (
                            <text key={c.id} x={x(i)} y={H - 8} textAnchor="middle" className="mx-axis">
                                {labelOf(c)}
                            </text>
                        ) : null
                    )}
                    {sums.map((vals, si) => (
                        <polyline
                            key={si}
                            fill="none"
                            stroke={SERIES_COLORS[si]}
                            strokeWidth={2}
                            strokeLinejoin="round"
                            strokeLinecap="round"
                            points={vals.map((v, i) => `${x(i)},${y(v)}`).join(" ")}
                        />
                    ))}
                    {hover !== null ? (
                        <>
                            <line x1={x(hover)} x2={x(hover)} y1={padT} y2={padT + plotH} stroke="#9A9CA3" strokeDasharray="3 3" />
                            {sums.map((vals, si) => (
                                <circle key={si} cx={x(hover)} cy={y(vals[hover])} r={4.5} fill={SERIES_COLORS[si]} stroke="#FFFFFF" strokeWidth={2} />
                            ))}
                        </>
                    ) : null}
                    <rect x={padL} y={padT} width={plotW} height={plotH} fill="transparent" onMouseMove={onMove} onMouseLeave={() => setHover(null)} />
                </svg>
                {hover !== null ? (
                    <div className="mx-tip" style={{ left: Math.min(W - 170, Math.max(0, x(hover) + 10)), top: 4 }}>
                        <b>{periodName(periods[hover])}</b>
                        {series.map((s, si) => (
                            <div key={s.name}>
                                <i style={{ background: SERIES_COLORS[si] }} />
                                <span>{s.name}</span>
                                <em>{props.format(s.cols[hover], sums[si][hover])}</em>
                            </div>
                        ))}
                    </div>
                ) : null}
            </div>
        </div>
    );
};
