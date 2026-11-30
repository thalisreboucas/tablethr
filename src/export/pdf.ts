/**
 * PDF paginado (A4 deitado) sem bibliotecas: título, cabeçalho repetido em cada
 * página, linhas em negrito/recuo, números alinhados à direita e "Página x de y".
 * Muitas colunas: a tabela continua em páginas seguintes (a 1ª coluna se repete).
 */

import { ExportTable, plainText } from "./exportTable";
import { utf8 } from "./zip";

const PAGE_W = 842;
const PAGE_H = 595;
const MARGIN = 32;
const FONT = 7.5;
const LINE = 13;
const NAVY = "0.020 0.141 0.310";
const ORANGE = "1 0.357 0";

// Larguras de Helvetica (1/1000 em) dos caracteres mais comuns; o resto ≈ 556.
const W: Record<string, number> = {
    " ": 278, ".": 278, ",": 278, "-": 333, "(": 333, ")": 333, "%": 889, "/": 278, ":": 278,
    "0": 556, "1": 556, "2": 556, "3": 556, "4": 556, "5": 556, "6": 556, "7": 556, "8": 556, "9": 556,
    i: 222, l: 222, j: 222, t: 278, f: 278, r: 333, I: 278, m: 833, w: 722, M: 833, W: 944
};
function textWidth(s: string, size: number, bold = false): number {
    let w = 0;
    for (const ch of s) w += W[ch] ?? 556;
    return (w / 1000) * size * (bold ? 1.06 : 1);
}

/** Texto em WinAnsi (Latin-1): acentos do português funcionam; o resto vira "?". */
function pdfString(s: string): string {
    let out = "";
    for (const ch of s) {
        const code = ch.charCodeAt(0);
        if (ch === "(" || ch === ")" || ch === "\\") out += "\\" + ch;
        else if (code >= 32 && code < 127) out += ch;
        else if (code >= 160 && code <= 255) out += "\\" + code.toString(8).padStart(3, "0");
        else out += "?";
    }
    return `(${out})`;
}

function fit(s: string, width: number, size: number, bold: boolean): string {
    if (textWidth(s, size, bold) <= width) return s;
    let t = s;
    while (t.length > 1 && textWidth(t + "…", size, bold) > width) t = t.slice(0, -1);
    return t.replace(/…$/, "") + "...";
}

function fmtNumber(v: number, kind: string, decimals: number): string {
    if (kind === "percent") {
        return `${(v * 100).toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`;
    }
    const s = Math.abs(v).toLocaleString("pt-BR", { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
    return v < 0 ? `(${s})` : s;
}

/** Gera o PDF (bytes). */
export function buildPdf(t: ExportTable): Uint8Array {
    const cols = t.columns;
    const usable = PAGE_W - 2 * MARGIN;
    const firstW = Math.min(230, Math.max(140, usable * 0.26));
    const otherW = 68;
    const perPage = Math.max(1, Math.floor((usable - firstW) / otherW));
    // Blocos de colunas (a 1ª coluna se repete em cada bloco)
    const rest = cols.map((_, i) => i).slice(1);
    const blocks: number[][] = [];
    for (let i = 0; i < Math.max(1, rest.length); i += perPage) blocks.push([0, ...rest.slice(i, i + perPage)]);
    if (!rest.length) blocks[0] = [0];

    const depth = Math.max(1, ...cols.map(c => c.header.length));
    const headerH = depth * LINE + 4;
    const titleH = (t.title ? 20 : 0) + (t.subtitle ? 12 : 0) + 6;
    const rowsPerPage = Math.max(5, Math.floor((PAGE_H - 2 * MARGIN - titleH - headerH - 18) / LINE));

    const pages: string[] = [];
    for (const block of blocks) {
        const xs: number[] = [];
        let x = MARGIN;
        block.forEach((ci, k) => {
            xs.push(x);
            x += k === 0 ? firstW : otherW;
        });
        for (let start = 0; start < Math.max(1, t.rows.length); start += rowsPerPage) {
            const ops: string[] = [];
            let y = PAGE_H - MARGIN;
            const text = (s: string, x0: number, y0: number, bold: boolean, size = FONT, color = "0.122 0.125 0.141"): void => {
                ops.push(`BT ${color} rg /${bold ? "F2" : "F1"} ${size} Tf ${x0.toFixed(1)} ${y0.toFixed(1)} Td ${pdfString(s)} Tj ET`);
            };
            if (t.title) {
                y -= 14;
                text(plainText(t.title), MARGIN, y, true, 13, NAVY);
                y -= 6;
            }
            if (t.subtitle) {
                y -= 10;
                text(plainText(t.subtitle), MARGIN, y, false, 8, "0.357 0.420 0.549");
            }
            y -= 8;
            // Cabeçalho: faixa azul PWR com linha laranja embaixo
            ops.push(`${NAVY} rg ${MARGIN} ${(y - headerH).toFixed(1)} ${(x - MARGIN).toFixed(1)} ${headerH} re f`);
            ops.push(`${ORANGE} RG 1.2 w ${MARGIN} ${(y - headerH).toFixed(1)} m ${x.toFixed(1)} ${(y - headerH).toFixed(1)} l S`);
            for (let lv = 0; lv < depth; lv++) {
                const ly = y - (lv + 1) * LINE + 2;
                let prev = "";
                block.forEach((ci, k) => {
                    const h = cols[ci].header;
                    const padded = [...Array(depth - h.length).fill(""), ...h];
                    const label = plainText(padded[lv] ?? "");
                    const path = JSON.stringify(padded.slice(0, lv + 1));
                    if (lv < depth - 1 && path === prev) return; // mesmo grupo do vizinho: escreve uma vez
                    prev = path;
                    const w = (k === 0 ? firstW : otherW) - 6;
                    const s = fit(label, lv < depth - 1 ? 400 : w, FONT, true);
                    const tx = k === 0 || lv < depth - 1 ? xs[k] + 3 : xs[k] + (k === 0 ? firstW : otherW) - 3 - textWidth(s, FONT, true);
                    text(s, tx, ly, true, FONT, "1 1 1");
                });
            }
            y -= headerH;
            // Linhas
            const slice = t.rows.slice(start, start + rowsPerPage);
            slice.forEach((row, i) => {
                const ry = y - (i + 1) * LINE + 3;
                const bold = !!row.bold || row.kind === "total" || row.kind === "group";
                if (row.kind === "total") {
                    ops.push(`0.953 0.961 0.976 rg ${MARGIN} ${(ry - 3).toFixed(1)} ${(x - MARGIN).toFixed(1)} ${LINE} re f`);
                }
                ops.push(`0.886 0.890 0.906 RG 0.4 w ${MARGIN} ${(ry - 3).toFixed(1)} m ${x.toFixed(1)} ${(ry - 3).toFixed(1)} l S`);
                block.forEach((ci, k) => {
                    const v = row.cells[ci];
                    if (v === null || v === undefined || v === "") return;
                    const col = cols[ci];
                    const w = (k === 0 ? firstW : otherW) - 6;
                    if (typeof v === "number" && col.kind !== "text") {
                        const s = fit(fmtNumber(v, col.kind, col.decimals ?? 0), w, FONT, bold);
                        const color = v < 0 ? "0.753 0.224 0.169" : "0.122 0.125 0.141";
                        text(s, xs[k] + (k === 0 ? firstW : otherW) - 3 - textWidth(s, FONT, bold), ry, bold, FONT, color);
                    } else {
                        const indent = k === 0 ? Math.min(5, row.level ?? 0) * 8 : 0;
                        text(fit(plainText(String(v)), w - indent, FONT, bold), xs[k] + 3 + indent, ry, bold);
                    }
                });
            });
            pages.push(ops.join("\n"));
        }
    }

    // Monta os objetos do PDF
    const objs: string[] = [];
    const add = (s: string): number => {
        objs.push(s);
        return objs.length;
    };
    const catalog = add("");
    const pagesObj = add("");
    const f1 = add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>");
    const f2 = add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>");
    const kids: number[] = [];
    pages.forEach((content, pi) => {
        const footer = `BT 0.357 0.420 0.549 rg /F1 7 Tf ${PAGE_W - MARGIN - 60} ${MARGIN - 14} Td ${pdfString(`Página ${pi + 1} de ${pages.length}`)} Tj ET`;
        const stream = `${content}\n${footer}`;
        const bytes = utf8(stream).length;
        const c = add(`<< /Length ${bytes} >>\nstream\n${stream}\nendstream`);
        kids.push(add(`<< /Type /Page /Parent ${pagesObj} 0 R /MediaBox [0 0 ${PAGE_W} ${PAGE_H}] /Resources << /Font << /F1 ${f1} 0 R /F2 ${f2} 0 R >> >> /Contents ${c} 0 R >>`));
    });
    objs[catalog - 1] = `<< /Type /Catalog /Pages ${pagesObj} 0 R >>`;
    objs[pagesObj - 1] = `<< /Type /Pages /Kids [${kids.map(k => `${k} 0 R`).join(" ")}] /Count ${kids.length} >>`;

    let out = "%PDF-1.4\n%âãÏÓ\n";
    const offsets: number[] = [];
    const enc = (s: string): number => utf8(s).length;
    let pos = enc(out);
    objs.forEach((o, i) => {
        offsets.push(pos);
        const chunk = `${i + 1} 0 obj\n${o}\nendobj\n`;
        out += chunk;
        pos += enc(chunk);
    });
    const xref = pos;
    out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offsets.map(o => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}`;
    out += `trailer\n<< /Size ${objs.length + 1} /Root ${catalog} 0 R >>\nstartxref\n${xref}\n%%EOF`;
    return utf8(out);
}
