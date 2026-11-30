/**
 * Formatação contábil de números (milhar, %, K/M/B, parênteses para negativos).
 */

import { FormulaErrorCode, NumberFormatSpec } from "../types/financialTypes";

const formatterCache = new Map<string, Intl.NumberFormat>();

function getFormatter(locale: string, decimals: number, minDecimals = decimals): Intl.NumberFormat {
    const key = `${locale}|${minDecimals}|${decimals}`;
    let f = formatterCache.get(key);
    if (!f) {
        try {
            f = new Intl.NumberFormat(locale, {
                minimumFractionDigits: minDecimals,
                maximumFractionDigits: decimals
            });
        } catch {
            f = new Intl.NumberFormat("pt-BR", {
                minimumFractionDigits: minDecimals,
                maximumFractionDigits: decimals
            });
        }
        formatterCache.set(key, f);
    }
    return f;
}

export function formatNumber(
    value: number | null,
    fmt: NumberFormatSpec,
    locale: string,
    error?: FormulaErrorCode
): string {
    if (error) return error;
    if (value === null || value === undefined || isNaN(value)) return "";

    const decimals = Math.max(0, Math.min(6, Math.trunc(fmt.decimals ?? 0)));
    let scaled = value;
    let unit = "";

    switch (fmt.type) {
        case "percent":
            scaled = value * 100;
            unit = "%";
            break;
        case "thousands":
            scaled = value / 1e3;
            unit = " K";
            break;
        case "millions":
            scaled = value / 1e6;
            unit = " M";
            break;
        case "billions":
            scaled = value / 1e9;
            unit = " B";
            break;
        case "compact": {
            const abs = Math.abs(value);
            if (abs >= 1e9) {
                scaled = value / 1e9;
                unit = " B";
            } else if (abs >= 1e6) {
                scaled = value / 1e6;
                unit = " M";
            } else if (abs >= 1e3) {
                scaled = value / 1e3;
                unit = " K";
            }
            break;
        }
        default:
            break;
    }

    const body =
        fmt.type === "auto"
            ? getFormatter(locale, 2, 0).format(Math.abs(scaled))
            : getFormatter(locale, decimals).format(Math.abs(scaled));
    const isNegative = scaled < 0 && body.replace(/[0.,\s]/g, "") !== "";
    const core = `${fmt.prefix ?? ""}${body}${unit}${fmt.suffix ?? ""}`;
    if (!isNegative) return core;
    return fmt.negative === "parens" ? `(${core})` : `-${core}`;
}

/**
 * Converte a string de formato de uma medida do Power BI (ex.: "#,0.00",
 * "0.0%", "\\R$ #,0;(\\R$ #,0)") num NumberFormatSpec aproximado.
 */
export function parseFormatString(format: string | undefined): NumberFormatSpec | undefined {
    if (!format || !format.trim()) return undefined;
    const lower = format.trim().toLowerCase();
    if (lower === "general" || lower === "g") return { type: "auto", decimals: 2, negative: "minus" };
    if (lower === "percent" || lower === "p") return { type: "percent", decimals: 2, negative: "minus" };
    const sections = format.split(";");
    const first = sections[0];
    const unescaped = first.replace(/\\(.)/g, "$1").replace(/"([^"]*)"/g, "$1");
    const numStart = unescaped.search(/[#0]/);
    if (numStart < 0) return undefined;
    let numEnd = numStart;
    for (let i = numStart; i < unescaped.length; i++) {
        if (/[#0.,]/.test(unescaped[i])) numEnd = i + 1;
        else break;
    }
    const numeric = unescaped.slice(numStart, numEnd);
    const dot = numeric.indexOf(".");
    const decimals = dot >= 0 ? (numeric.slice(dot + 1).match(/[0#]/g) || []).length : 0;
    let prefix = unescaped.slice(0, numStart);
    let suffix = unescaped.slice(numEnd);
    const isPercent = suffix.includes("%") || prefix.includes("%");
    suffix = suffix.replace("%", "");
    prefix = prefix.replace("%", "");
    // Vírgulas no fim do número (ex.: "#,0,,") dividem por mil.
    const trailingCommas = (numeric.match(/,+$/) || [""])[0].length;
    const type: NumberFormatSpec["type"] = isPercent
        ? "percent"
        : trailingCommas === 1
        ? "thousands"
        : trailingCommas === 2
        ? "millions"
        : trailingCommas >= 3
        ? "billions"
        : "number";
    const negative = sections[1] && sections[1].includes("(") ? "parens" : "minus";
    const out: NumberFormatSpec = { type, decimals: Math.min(6, decimals), negative };
    if (prefix.trim()) out.prefix = prefix;
    if (suffix.trim()) out.suffix = suffix;
    return out;
}

/** Rótulos amigáveis para o seletor de formato no Studio. */
export const FORMAT_OPTIONS: { value: string; label: string; spec: NumberFormatSpec }[] = [
    { value: "n0", label: "#,##0", spec: { type: "number", decimals: 0, negative: "minus" } },
    { value: "n0p", label: "#,##0 ; (#,##0)", spec: { type: "number", decimals: 0, negative: "parens" } },
    { value: "n2", label: "#,##0.00", spec: { type: "number", decimals: 2, negative: "minus" } },
    { value: "p1", label: "0.0%", spec: { type: "percent", decimals: 1, negative: "minus" } },
    { value: "p1p", label: "0.0% ; (0.0%)", spec: { type: "percent", decimals: 1, negative: "parens" } },
    { value: "k1", label: "K (milhares)", spec: { type: "thousands", decimals: 1, negative: "parens" } },
    { value: "m1", label: "M (milhões)", spec: { type: "millions", decimals: 1, negative: "parens" } },
    { value: "b1", label: "B (bilhões)", spec: { type: "billions", decimals: 1, negative: "parens" } },
    { value: "c1", label: "K/M/B automático", spec: { type: "compact", decimals: 1, negative: "parens" } }
];

export function formatKey(fmt: NumberFormatSpec | undefined): string {
    if (!fmt) return "";
    const match = FORMAT_OPTIONS.find(
        o => o.spec.type === fmt.type && o.spec.decimals === fmt.decimals && o.spec.negative === fmt.negative
    );
    return match ? match.value : "custom";
}
