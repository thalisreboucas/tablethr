/**
 * Gráfico da Matriz simples (modo dashboard): barras, colunas ou linhas
 * a partir das mesmas linhas e colunas da tabela, em SVG puro.
 */

import * as React from "react";
import { ColumnModel, MatrixChartType, ProcessedRow } from "../types/financialTypes";
import { formatNumber } from "../engine/formatter";

export interface MatrixChartProps {
    rows: ProcessedRow[];
    columns: ColumnModel[];
    type: MatrixChartType;
    columnId: string;
    level: number;
    top: number;
    accent: string;
    textColor: string;
    locale: string;
    height: number;
    onSelectRow?: (row: ProcessedRow, e: React.MouseEvent) => void;
}

const SERIES = ["#000000", "#6B6B6B", "#A6A6A6", "#3A3A3A", "#C8C8C8"];

function compact(v: number, locale: string): string {
    return formatNumber(v, { type: "compact", decimals: 1, negative: "minus" }, locale);
}

export const MatrixChart: React.FC<MatrixChartProps> = ({
    rows,
    columns,
    type,
    columnId,
    level,
    top,
    accent,
    textColor,
    locale,
    height,
    onSelectRow
}) => {
    const ref = React.useRef<HTMLDivElement>(null);
    const [width, setWidth] = React.useState(600);
    React.useLayoutEffect(() => {
        const el = ref.current;
        if (!el) return undefined;
        const update = (): void => setWidth(el.clientWidth || 600);
        update();
        const ro = new ResizeObserver(update);
        ro.observe(el);
        return () => ro.disconnect();
    }, []);

    const dataCols = columns.filter(c => c.kind === "data" && !c.derived && !c.isSubtotal);
    const col = columns.find(c => c.id === columnId) ?? dataCols[0] ?? columns[0];
    const colIdx = col ? columns.indexOf(col) : -1;
    const maxDepth = rows.reduce((m, r) => Math.max(m, r.depth), 0);
    const lvl = Math.min(level, maxDepth);
    const items = rows.filter(r => r.kind === "native" && !r.id.startsWith("n:__") && r.depth === lvl && r.hasValues);

    if (!col || !items.length) {
        return (
            <div className="fs-mchart fs-mchart-empty" ref={ref} style={{ height }}>
                Sem dados para o gráfico.
            </div>
        );
    }

    const pad = { l: 8, r: 16, t: 14, b: 28 };
    const w = Math.max(200, width);
    const h = height;

    // ---- Linhas: séries = itens, eixo X = colunas da mesma medida ----
    if (type === "line") {
        const xCols = dataCols.filter(c => c.valueSourceIndex === col.valueSourceIndex);
        const xi = xCols.map(c => columns.indexOf(c));
        const series = items
            .map(r => ({ row: r, values: xi.map(i => r.cells[i]?.display ?? null) }))
            .sort((a, b) => Math.abs(b.values.reduce<number>((s, v) => s + (v ?? 0), 0)) - Math.abs(a.values.reduce<number>((s, v) => s + (v ?? 0), 0)))
            .slice(0, Math.min(5, top));
        const all = series.flatMap(s => s.values.filter((v): v is number => v !== null));
        const min = Math.min(0, ...all);
        const max = Math.max(0, ...all);
        const range = max - min || 1;
        const left = 52;
        const innerW = w - left - pad.r;
        const svgH = h - 22;
        const innerH = svgH - pad.t - pad.b;
        const x = (i: number): number => left + (xCols.length > 1 ? (i / (xCols.length - 1)) * innerW : innerW / 2);
        const y = (v: number): number => pad.t + (1 - (v - min) / range) * innerH;
        const ticks = [min, min + range / 2, max];
        return (
            <div className="fs-mchart" ref={ref} style={{ height }}>
                <svg width={w} height={svgH} role="img">
                    {ticks.map((t, i) => (
                        <g key={i}>
                            <line x1={left} x2={w - pad.r} y1={y(t)} y2={y(t)} stroke="#E5E5E5" />
                            <text x={left - 6} y={y(t) + 3} textAnchor="end" fontSize={10} fill="#7F7F7F">
                                {compact(t, locale)}
                            </text>
                        </g>
                    ))}
                    {xCols.map((c, i) =>
                        xCols.length <= 14 || i % Math.ceil(xCols.length / 14) === 0 ? (
                            <text
                                key={c.id}
                                x={x(i)}
                                y={pad.t + innerH + 14}
                                textAnchor={xCols.length > 1 && i === 0 ? "start" : xCols.length > 1 && i === xCols.length - 1 ? "end" : "middle"}
                                fontSize={10}
                                fill="#7F7F7F"
                            >
                                {c.path.slice(0, -1).concat(c.label).slice(-2).join(" ").slice(0, 14)}
                            </text>
                        ) : null
                    )}
                    {series.map((s, si) => {
                        const pts = s.values.map((v, i) => (v === null ? null : [x(i), y(v)] as const)).filter((p): p is readonly [number, number] => p !== null);
                        const d = pts.map((p, i) => `${i ? "L" : "M"}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(" ");
                        return (
                            <g key={s.row.id} style={{ cursor: "pointer" }} onClick={e => onSelectRow?.(s.row, e)}>
                                <path d={d} fill="none" stroke={si === 0 ? accent : SERIES[si % SERIES.length]} strokeWidth={2} />
                                {pts.map((p, i) => (
                                    <circle key={i} cx={p[0]} cy={p[1]} r={2.5} fill={si === 0 ? accent : SERIES[si % SERIES.length]} />
                                ))}
                            </g>
                        );
                    })}
                </svg>
                <div className="fs-mchart-legend">
                    {series.map((s, si) => (
                        <span key={s.row.id}>
                            <i style={{ background: si === 0 ? accent : SERIES[si % SERIES.length] }} />
                            {s.row.label}
                        </span>
                    ))}
                </div>
            </div>
        );
    }

    // ---- Barras / colunas: um valor por item ----
    const data = items
        .map(r => ({ row: r, v: r.cells[colIdx]?.display ?? null }))
        .filter((d): d is { row: ProcessedRow; v: number } => d.v !== null)
        .sort((a, b) => b.v - a.v)
        .slice(0, top);
    const min = Math.min(0, ...data.map(d => d.v));
    const max = Math.max(0, ...data.map(d => d.v));
    const range = max - min || 1;

    if (type === "column") {
        const left = 52;
        const innerW = w - left - pad.r;
        const innerH = h - pad.t - pad.b - 14;
        const bw = innerW / Math.max(1, data.length);
        const y = (v: number): number => pad.t + (1 - (v - min) / range) * innerH;
        return (
            <div className="fs-mchart" ref={ref} style={{ height }}>
                <svg width={w} height={h} role="img">
                    <line x1={left} x2={w - pad.r} y1={y(0)} y2={y(0)} stroke="#BFBFBF" />
                    <text x={left - 6} y={y(max) + 3} textAnchor="end" fontSize={10} fill="#7F7F7F">
                        {compact(max, locale)}
                    </text>
                    {data.map((d, i) => (
                        <g key={d.row.id} style={{ cursor: "pointer" }} onClick={e => onSelectRow?.(d.row, e)}>
                            <title>{`${d.row.label}: ${d.row.cells[colIdx]?.text ?? ""}`}</title>
                            <rect
                                x={left + i * bw + bw * 0.15}
                                width={bw * 0.7}
                                y={Math.min(y(d.v), y(0))}
                                height={Math.max(1, Math.abs(y(0) - y(d.v)))}
                                fill={d.v < 0 ? "#9E9E9E" : accent}
                            />
                            <text x={left + i * bw + bw / 2} y={Math.min(y(d.v), y(0)) - 3} textAnchor="middle" fontSize={10} fill={textColor}>
                                {compact(d.v, locale)}
                            </text>
                            <text x={left + i * bw + bw / 2} y={h - 8} textAnchor="middle" fontSize={10} fill="#5A5A5A">
                                {d.row.label.slice(0, Math.max(4, Math.floor(bw / 6)))}
                            </text>
                        </g>
                    ))}
                </svg>
            </div>
        );
    }

    // Barras horizontais
    const labelW = Math.min(220, w * 0.35);
    const rowH = Math.max(16, Math.min(28, (h - 8) / Math.max(1, data.length)));
    const innerW = w - labelW - 70;
    const x = (v: number): number => labelW + ((v - min) / range) * innerW;
    return (
        <div className="fs-mchart" ref={ref} style={{ height }}>
            <svg width={w} height={Math.max(h, data.length * rowH + 8)} role="img">
                {data.map((d, i) => {
                    const yy = 4 + i * rowH;
                    return (
                        <g key={d.row.id} style={{ cursor: "pointer" }} onClick={e => onSelectRow?.(d.row, e)}>
                            <title>{`${d.row.label}: ${d.row.cells[colIdx]?.text ?? ""}`}</title>
                            <text x={labelW - 8} y={yy + rowH / 2 + 3} textAnchor="end" fontSize={11} fill={textColor}>
                                {d.row.label.length > 32 ? `${d.row.label.slice(0, 31)}…` : d.row.label}
                            </text>
                            <rect x={Math.min(x(d.v), x(0))} y={yy + rowH * 0.18} width={Math.max(1, Math.abs(x(d.v) - x(0)))} height={rowH * 0.64} fill={d.v < 0 ? "#9E9E9E" : accent} />
                            <text x={Math.max(x(d.v), x(0)) + 5} y={yy + rowH / 2 + 3} fontSize={10} fill={textColor}>
                                {d.row.cells[colIdx]?.text ?? ""}
                            </text>
                        </g>
                    );
                })}
            </svg>
        </div>
    );
};
