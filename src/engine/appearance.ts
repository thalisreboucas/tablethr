/**
 * Aparência personalizada (Editar › Geral e Aparência): barra de botões e fundo/borda do visual.
 * Gera classes e variáveis CSS; o painel de formatação continua valendo no que não foi mudado.
 */

import { BarAppearance, FrameAppearance } from "../types/financialTypes";

/** "#RRGGBB" + transparência (0 = opaco, 100 = transparente) → rgba(). */
export function withTransparency(hex: string, transparency = 0): string {
    let h = hex.replace("#", "");
    if (h.length === 3) h = h.split("").map(c => c + c).join("");
    const n = parseInt(h, 16);
    if (!isFinite(n)) return hex;
    const a = Math.max(0, Math.min(100, 100 - transparency)) / 100;
    if (a >= 1) return `#${h}`;
    return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${a})`;
}

/** Classes da barra: cor e formato (do Editar ou do painel) + o que foi personalizado. */
export function barClassName(bar: BarAppearance | undefined, panelColor: string, panelShape: string): string {
    const b = bar ?? {};
    const cls = ["fs-bar", `fs-color-${b.color ?? panelColor}`, `fs-shape-${b.shape ?? panelShape}`];
    if (b.background !== undefined || b.backgroundTransparency !== undefined) cls.push("fs-cb-bg");
    if (b.buttonBackground !== undefined || b.buttonTransparency !== undefined) cls.push("fs-cb-btn");
    if (b.buttonText) cls.push("fs-cb-fg");
    if (b.activeBackground) cls.push("fs-cb-acc");
    if (b.activeText) cls.push("fs-cb-accfg");
    if (b.borderColor) cls.push("fs-cb-line");
    if (b.borderWidth !== undefined) cls.push("fs-cb-bw");
    if (b.radius !== undefined) cls.push("fs-cb-rad");
    return cls.join(" ");
}

/** Variáveis CSS da barra (vão na raiz do visual). */
export function barVars(bar: BarAppearance | undefined, panelColor: string): Record<string, string> {
    const b = bar ?? {};
    const dark = (b.color ?? panelColor) === "dark";
    const v: Record<string, string> = {};
    if (b.background !== undefined || b.backgroundTransparency !== undefined) {
        v["--cb-bg"] = withTransparency(b.background ?? (dark ? "#05244F" : "#FFFFFF"), b.backgroundTransparency);
    }
    if (b.buttonBackground !== undefined || b.buttonTransparency !== undefined) {
        v["--cb-btn"] = withTransparency(b.buttonBackground ?? "#FFFFFF", b.buttonTransparency);
    }
    if (b.buttonText) v["--cb-fg"] = b.buttonText;
    if (b.activeBackground) v["--cb-acc"] = b.activeBackground;
    if (b.activeText) v["--cb-accfg"] = b.activeText;
    if (b.borderColor) v["--cb-line"] = b.borderColor;
    if (b.borderWidth !== undefined) v["--cb-bw"] = `${b.borderWidth}px`;
    if (b.radius !== undefined) v["--cb-rad"] = `${b.radius}px`;
    return v;
}

/** Fundo e borda do visual inteiro. */
export function frameStyle(frame: FrameAppearance | undefined): Record<string, string> {
    const f = frame ?? {};
    const s: Record<string, string> = {};
    if (f.background !== undefined || f.backgroundTransparency !== undefined) {
        s.background = withTransparency(f.background ?? "#FFFFFF", f.backgroundTransparency);
    }
    if (f.borderWidth) s.border = `${f.borderWidth}px solid ${f.borderColor ?? "#D0D0D0"}`;
    if (f.radius) s.borderRadius = `${f.radius}px`;
    return s;
}

/** O visual deixa o fundo do Power BI aparecer (sem o branco por trás). */
export function frameIsCustom(frame: FrameAppearance | undefined): boolean {
    return !!frame && (frame.background !== undefined || frame.backgroundTransparency !== undefined || !!frame.radius);
}
