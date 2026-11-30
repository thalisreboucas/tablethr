/**
 * Micro-visualizações em SVG para células da grade:
 * Bullet Chart (IBCS), Sparkline (linha, área, coluna, win/loss),
 * Data Bar com eixo central e Badge semântico.
 */

import * as React from "react";
import { SparklineType } from "../types/financialTypes";

const DEFAULT_POS = "#000000";
const DEFAULT_NEG = "#7F7F7F";

// ---------------------------------------------------------------------------
// Bullet Chart (IBCS)
// ---------------------------------------------------------------------------

export interface BulletChartProps {
    actual: number | null;
    target: number | null;
    /** Escala comum da coluna (maior valor absoluto). */
    scaleMax: number;
    height: number;
    color?: string;
    title?: string;
}

export const BulletChart: React.FC<BulletChartProps> = ({ actual, target, scaleMax, height, color, title }) => {
    const w = 100;
    const h = Math.max(10, height - 8);
    const max = scaleMax > 0 ? scaleMax : 1;
    const x = (v: number): number => Math.max(0, Math.min(w, (Math.abs(v) / max) * w));
    const barH = h * 0.42;
    return (
        <svg className="fs-chart fs-bullet" viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" height={h} role="img">
            {title ? <title>{title}</title> : null}
            <rect x={0} y={0} width={w} height={h} fill="#F2F2F2" />
            <rect x={0} y={0} width={w * 0.75} height={h} fill="#E3E3E3" />
            <rect x={0} y={0} width={w * 0.5} height={h} fill="#D6D6D6" />
            {actual !== null ? (
                <rect
                    x={0}
                    y={(h - barH) / 2}
                    width={x(actual)}
                    height={barH}
                    fill={actual < 0 ? DEFAULT_NEG : color || DEFAULT_POS}
                />
            ) : null}
            {target !== null ? (
                <rect x={Math.min(w - 1.5, x(target))} y={h * 0.12} width={1.5} height={h * 0.76} fill="#000000" />
            ) : null}
        </svg>
    );
};

// ---------------------------------------------------------------------------
// Sparkline
// ---------------------------------------------------------------------------

export interface SparklineProps {
    values: (number | null)[];
    type: SparklineType;
    height: number;
    color?: string;
    negativeColor?: string;
    title?: string;
}

export const Sparkline: React.FC<SparklineProps> = ({ values, type, height, color, negativeColor, title }) => {
    const w = 100;
    const h = Math.max(10, height - 8);
    const pad = 1.5;
    const pos = color || DEFAULT_POS;
    const neg = negativeColor || DEFAULT_NEG;
    const nums = values.map(v => (v === null ? 0 : v));
    if (!nums.length || values.every(v => v === null)) return null;

    if (type === "winloss") {
        const bw = w / nums.length;
        return (
            <svg className="fs-chart" viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" height={h} role="img">
                {title ? <title>{title}</title> : null}
                <line x1={0} x2={w} y1={h / 2} y2={h / 2} stroke="#BFBFBF" strokeWidth={0.5} />
                {nums.map((v, i) =>
                    v === 0 ? null : (
                        <rect
                            key={i}
                            x={i * bw + bw * 0.15}
                            width={bw * 0.7}
                            y={v > 0 ? pad : h / 2 + 0.5}
                            height={h / 2 - pad - 0.5}
                            fill={v > 0 ? pos : neg}
                        />
                    )
                )}
            </svg>
        );
    }

    const min = Math.min(0, ...nums);
    const max = Math.max(0, ...nums);
    const range = max - min || 1;
    const y = (v: number): number => pad + (1 - (v - min) / range) * (h - pad * 2);
    const zeroY = y(0);

    if (type === "column") {
        const bw = w / nums.length;
        return (
            <svg className="fs-chart" viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" height={h} role="img">
                {title ? <title>{title}</title> : null}
                {nums.map((v, i) => (
                    <rect
                        key={i}
                        x={i * bw + bw * 0.12}
                        width={bw * 0.76}
                        y={Math.min(y(v), zeroY)}
                        height={Math.max(0.5, Math.abs(zeroY - y(v)))}
                        fill={v >= 0 ? pos : neg}
                    />
                ))}
            </svg>
        );
    }

    const step = nums.length > 1 ? (w - pad * 2) / (nums.length - 1) : 0;
    const pts = nums.map((v, i) => [pad + i * step, y(v)] as const);
    const line = pts.map(([px, py], i) => `${i ? "L" : "M"}${px.toFixed(2)},${py.toFixed(2)}`).join(" ");
    const last = pts[pts.length - 1];
    return (
        <svg className="fs-chart" viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" height={h} role="img">
            {title ? <title>{title}</title> : null}
            {type === "area" ? (
                <path
                    d={`${line} L${last[0].toFixed(2)},${zeroY.toFixed(2)} L${pts[0][0].toFixed(2)},${zeroY.toFixed(2)} Z`}
                    fill={pos}
                    fillOpacity={0.18}
                />
            ) : null}
            <path d={line} fill="none" stroke={pos} strokeWidth={1.4} vectorEffect="non-scaling-stroke" />
            <circle cx={last[0]} cy={last[1]} r={1.8} fill={nums[nums.length - 1] < 0 ? neg : pos} />
        </svg>
    );
};

// ---------------------------------------------------------------------------
// Data Bar (eixo central para positivos/negativos)
// ---------------------------------------------------------------------------

export interface DataBarProps {
    value: number | null;
    minValue: number;
    maxValue: number;
    height: number;
    color?: string;
    negativeColor?: string;
}

export const DataBar: React.FC<DataBarProps> = ({ value, minValue, maxValue, height, color, negativeColor }) => {
    const w = 100;
    const h = Math.max(8, height - 10);
    const lo = Math.min(0, minValue);
    const hi = Math.max(0, maxValue);
    const range = hi - lo || 1;
    const zeroX = ((0 - lo) / range) * w;
    const v = value ?? 0;
    const x1 = ((Math.min(0, v) - lo) / range) * w;
    const x2 = ((Math.max(0, v) - lo) / range) * w;
    return (
        <svg className="fs-chart fs-databar" viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" height={h} role="img">
            <rect
                x={x1}
                y={0}
                width={Math.max(0, x2 - x1)}
                height={h}
                fill={v >= 0 ? color || DEFAULT_POS : negativeColor || DEFAULT_NEG}
                fillOpacity={0.85}
            />
            {lo < 0 ? <line x1={zeroX} x2={zeroX} y1={0} y2={h} stroke="#000000" strokeWidth={0.8} /> : null}
        </svg>
    );
};

// ---------------------------------------------------------------------------
// Badge / Pill semântico
// ---------------------------------------------------------------------------

export interface BadgeProps {
    value: number | null;
    text: string;
    invert?: boolean;
    positiveColor?: string;
    negativeColor?: string;
}

export const SemanticBadge: React.FC<BadgeProps> = ({ value, text, invert, positiveColor, negativeColor }) => {
    if (value === null) return <span className="fs-badge fs-badge-neutral">{text || "–"}</span>;
    const up = value > 0;
    const good = value === 0 ? null : invert ? !up : up;
    const arrow = value === 0 ? "▬" : up ? "▲" : "▼";
    const posColor = positiveColor || "#000000";
    const negColor = negativeColor || "#000000";
    const style: React.CSSProperties =
        good === null
            ? {}
            : good
            ? { color: posColor, borderColor: posColor, background: "transparent" }
            : { color: "#FFFFFF", borderColor: negColor, background: negColor };
    return (
        <span className={`fs-badge ${good === null ? "fs-badge-neutral" : good ? "fs-badge-good" : "fs-badge-bad"}`} style={style}>
            <span className="fs-badge-arrow">{arrow}</span>
            {text}
        </span>
    );
};

// ---------------------------------------------------------------------------
// Mini dashboard (Master/Detail)
// ---------------------------------------------------------------------------

export interface DetailPanelProps {
    title: string;
    items: { label: string; value: number | null; text: string }[];
    height: number;
    accent?: string;
}

export const DetailPanel: React.FC<DetailPanelProps> = ({ title, items, height, accent }) => {
    const nums = items.map(i => i.value).filter((v): v is number => v !== null);
    const maxAbs = Math.max(1, ...nums.map(Math.abs));
    const sum = nums.reduce((s, v) => s + v, 0);
    const avg = nums.length ? sum / nums.length : 0;
    const minItem = items.reduce<typeof items[number] | null>(
        (a, b) => (b.value !== null && (a === null || a.value === null || b.value < a.value) ? b : a),
        null
    );
    const maxItem = items.reduce<typeof items[number] | null>(
        (a, b) => (b.value !== null && (a === null || a.value === null || b.value > a.value) ? b : a),
        null
    );
    const fmt = (n: number): string =>
        new Intl.NumberFormat(undefined, { maximumFractionDigits: Math.abs(n) < 10 ? 2 : 0 }).format(n);
    return (
        <div className="fs-detail" style={{ height }}>
            <div className="fs-detail-kpis">
                <div className="fs-detail-title">{title}</div>
                <div className="fs-kpi">
                    <span>Média</span>
                    <strong>{fmt(avg)}</strong>
                </div>
                <div className="fs-kpi">
                    <span>Maior</span>
                    <strong>{maxItem ? maxItem.text : "–"}</strong>
                    <small>{maxItem?.label}</small>
                </div>
                <div className="fs-kpi">
                    <span>Menor</span>
                    <strong>{minItem ? minItem.text : "–"}</strong>
                    <small>{minItem?.label}</small>
                </div>
            </div>
            <div className="fs-detail-bars">
                {items.map((it, i) => (
                    <div className="fs-detail-bar" key={i} title={`${it.label}: ${it.text}`}>
                        <span className="fs-detail-bar-label">{it.label}</span>
                        <span className="fs-detail-bar-track">
                            <span
                                className="fs-detail-bar-fill"
                                style={{
                                    width: `${((Math.abs(it.value ?? 0) / maxAbs) * 100).toFixed(1)}%`,
                                    background: (it.value ?? 0) < 0 ? DEFAULT_NEG : accent || DEFAULT_POS
                                }}
                            />
                        </span>
                        <span className="fs-detail-bar-value">{it.text}</span>
                    </div>
                ))}
            </div>
        </div>
    );
};
