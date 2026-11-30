/**
 * Excel (.xlsx) formatado sem bibliotecas externas: cabeçalho azul PWR com
 * níveis mesclados, números com separador de milhar e negativos em vermelho,
 * linhas de grupo em negrito e agrupadas (outline do Excel), cabeçalho e
 * primeira coluna congelados.
 */

import { ExportTable, plainText } from "./exportTable";
import { utf8, zipStore } from "./zip";

const esc = (s: string): string =>
    s
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        // Caracteres de controle não são válidos em XML.
        // eslint-disable-next-line no-control-regex
        .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "");

/** A, B, …, Z, AA, AB… */
export function colName(i: number): string {
    let s = "";
    let n = i + 1;
    while (n > 0) {
        const r = (n - 1) % 26;
        s = String.fromCharCode(65 + r) + s;
        n = Math.floor((n - 1) / 26);
    }
    return s;
}

// Índices dos estilos (cellXfs) em styles.xml
const ST = {
    text: 0,
    textBold: 1,
    num0: 2,
    num0Bold: 3,
    num2: 4,
    num2Bold: 5,
    pct: 6,
    pctBold: 7,
    header: 8,
    title: 9,
    subtitle: 10,
    indentBase: 11 // 11..15 normal (recuo 1..5), 16..20 negrito
};

function stylesXml(): string {
    const indents: string[] = [];
    for (const bold of [0, 1]) {
        for (let i = 1; i <= 5; i++) {
            indents.push(`<xf numFmtId="0" fontId="${bold ? 1 : 0}" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment indent="${i}"/></xf>`);
        }
    }
    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<numFmts count="3">
<numFmt numFmtId="164" formatCode="#,##0;[Red](#,##0);&quot;-&quot;"/>
<numFmt numFmtId="165" formatCode="#,##0.00;[Red](#,##0.00);&quot;-&quot;"/>
<numFmt numFmtId="166" formatCode="0.0%;[Red]-0.0%;&quot;-&quot;"/>
</numFmts>
<fonts count="5">
<font><sz val="10"/><color rgb="FF1F2024"/><name val="Segoe UI"/><family val="2"/></font>
<font><b/><sz val="10"/><color rgb="FF05244F"/><name val="Segoe UI"/><family val="2"/></font>
<font><b/><sz val="10"/><color rgb="FFFFFFFF"/><name val="Segoe UI"/><family val="2"/></font>
<font><b/><sz val="14"/><color rgb="FF05244F"/><name val="Segoe UI"/><family val="2"/></font>
<font><i/><sz val="9"/><color rgb="FF5B6B8C"/><name val="Segoe UI"/><family val="2"/></font>
</fonts>
<fills count="3">
<fill><patternFill patternType="none"/></fill>
<fill><patternFill patternType="gray125"/></fill>
<fill><patternFill patternType="solid"><fgColor rgb="FF05244F"/><bgColor indexed="64"/></patternFill></fill>
</fills>
<borders count="2">
<border><left/><right/><top/><bottom/><diagonal/></border>
<border><left/><right/><top/><bottom style="thin"><color rgb="FFFF5B00"/></bottom><diagonal/></border>
</borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="${11 + indents.length}">
<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>
<xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
<xf numFmtId="164" fontId="1" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1"/>
<xf numFmtId="165" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
<xf numFmtId="165" fontId="1" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1"/>
<xf numFmtId="166" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
<xf numFmtId="166" fontId="1" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1"/>
<xf numFmtId="0" fontId="2" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>
<xf numFmtId="0" fontId="3" fillId="0" borderId="0" xfId="0" applyFont="1"/>
<xf numFmtId="0" fontId="4" fillId="0" borderId="0" xfId="0" applyFont="1"/>
${indents.join("\n")}
</cellXfs>
<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>`;
}

function sheetXml(t: ExportTable): { xml: string } {
    const cols = t.columns;
    const depth = Math.max(1, ...cols.map(c => c.header.length));
    const rowsXml: string[] = [];
    const merges: string[] = [];
    let r = 0;
    const cell = (ci: number, ri: number, content: string): string => `<c r="${colName(ci)}${ri + 1}"${content}`;
    const strCell = (ci: number, ri: number, s: string, style: number): string =>
        `${cell(ci, ri, ` s="${style}" t="inlineStr"><is><t xml:space="preserve">${esc(plainText(s))}</t></is></c>`)}`;
    const numCell = (ci: number, ri: number, v: number, style: number): string => `${cell(ci, ri, ` s="${style}"><v>${v}</v></c>`)}`;

    if (t.title) {
        rowsXml.push(`<row r="${r + 1}" ht="22" customHeight="1">${strCell(0, r, t.title, ST.title)}</row>`);
        r++;
    }
    if (t.subtitle) {
        rowsXml.push(`<row r="${r + 1}">${strCell(0, r, t.subtitle, ST.subtitle)}</row>`);
        r++;
    }
    if (t.title || t.subtitle) r++; // linha em branco

    // Cabeçalho em níveis: alinhado por baixo (o último nível fica na última linha)
    const headerTop = r;
    const padded = cols.map(c => {
        const h = c.header.length ? c.header : [""];
        // Rótulo em cima; o último nível desce mesclado até a linha de baixo do cabeçalho.
        return [...h, ...Array(depth - h.length).fill(null)] as (string | null)[];
    });
    for (let lv = 0; lv < depth; lv++) {
        const cells: string[] = [];
        let ci = 0;
        while (ci < cols.length) {
            const label = padded[ci][lv];
            let span = 1;
            // Mescla vizinhos com o mesmo caminho até este nível
            const key = (k: number): string => JSON.stringify(padded[k].slice(0, lv + 1));
            if (label !== null && lv < depth - 1) {
                while (ci + span < cols.length && key(ci + span) === key(ci) && padded[ci + span][lv] !== null) span++;
            }
            for (let k = 0; k < span; k++) cells.push(strCell(ci + k, r, k === 0 ? label ?? "" : "", ST.header));
            if (span > 1) merges.push(`${colName(ci)}${r + 1}:${colName(ci + span - 1)}${r + 1}`);
            ci += span;
        }
        rowsXml.push(`<row r="${r + 1}" ht="20" customHeight="1">${cells.join("")}</row>`);
        r++;
    }
    // Colunas sem cabeçalho em cima (ex.: "Conta"): mescla na vertical
    cols.forEach((c, ci) => {
        const n = Math.max(1, c.header.length);
        if (n < depth) merges.push(`${colName(ci)}${headerTop + n}:${colName(ci)}${headerTop + depth}`);
    });
    const firstDataRow = r;

    let maxLevel = 0;
    for (const row of t.rows) {
        const level = Math.max(0, Math.min(7, row.level ?? 0));
        maxLevel = Math.max(maxLevel, level);
        const bold = !!row.bold || row.kind === "total" || row.kind === "group";
        const cells: string[] = [];
        row.cells.forEach((v, ci) => {
            const col = cols[ci];
            if (v === null || v === undefined || v === "") return;
            if (typeof v === "number" && isFinite(v) && col && col.kind !== "text") {
                const style =
                    col.kind === "percent" ? (bold ? ST.pctBold : ST.pct) : (col.decimals ?? 0) > 0 ? (bold ? ST.num2Bold : ST.num2) : bold ? ST.num0Bold : ST.num0;
                cells.push(numCell(ci, r, v, style));
            } else {
                const indent = ci === 0 ? Math.min(5, level) : 0;
                const style = indent > 0 ? ST.indentBase + (bold ? 5 : 0) + (indent - 1) : bold ? ST.textBold : ST.text;
                cells.push(strCell(ci, r, String(v), style));
            }
        });
        const outline = level > 0 ? ` outlineLevel="${level}"` : "";
        rowsXml.push(`<row r="${r + 1}"${outline}>${cells.join("")}</row>`);
        r++;
    }

    const widths = cols
        .map((c, ci) => {
            const longest = Math.max(
                ...c.header.map(h => plainText(h).length),
                ...t.rows.slice(0, 300).map(row => {
                    const v = row.cells[ci];
                    return v === null || v === undefined ? 0 : typeof v === "number" ? 12 : String(v).length + (ci === 0 ? (row.level ?? 0) * 2 : 0);
                })
            );
            const w = c.width ?? Math.max(ci === 0 ? 18 : 10, Math.min(ci === 0 ? 60 : 22, longest + 2));
            return `<col min="${ci + 1}" max="${ci + 1}" width="${w}" customWidth="1"/>`;
        })
        .join("");
    const ySplit = firstDataRow;
    const pane = `<pane xSplit="1" ySplit="${ySplit}" topLeftCell="B${ySplit + 1}" activePane="bottomRight" state="frozen"/><selection pane="bottomRight" activeCell="B${ySplit + 1}" sqref="B${ySplit + 1}"/>`;
    const xml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
<sheetPr><outlinePr summaryBelow="0"/><pageSetUpPr fitToPage="1"/></sheetPr>
<sheetViews><sheetView workbookViewId="0" showGridLines="0">${pane}</sheetView></sheetViews>
<sheetFormatPr defaultRowHeight="15"${maxLevel ? ` outlineLevelRow="${maxLevel}"` : ""}/>
<cols>${widths}</cols>
<sheetData>${rowsXml.join("")}</sheetData>
${merges.length ? `<mergeCells count="${merges.length}">${merges.map(m => `<mergeCell ref="${m}"/>`).join("")}</mergeCells>` : ""}
<pageMargins left="0.4" right="0.4" top="0.5" bottom="0.5" header="0.3" footer="0.3"/>
<pageSetup orientation="landscape" fitToWidth="1" fitToHeight="0"/>
</worksheet>`;
    return { xml };
}

/** Gera o .xlsx (bytes). */
export function buildXlsx(t: ExportTable, sheetName = "Tabela"): Uint8Array {
    const name = esc(sheetName.replace(/[\\/?*[\]:]/g, " ").slice(0, 31) || "Tabela");
    const files = [
        {
            name: "[Content_Types].xml",
            data: utf8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
</Types>`)
        },
        {
            name: "_rels/.rels",
            data: utf8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`)
        },
        {
            name: "xl/workbook.xml",
            data: utf8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
<sheets><sheet name="${name}" sheetId="1" r:id="rId1"/></sheets>
</workbook>`)
        },
        {
            name: "xl/_rels/workbook.xml.rels",
            data: utf8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`)
        },
        { name: "xl/worksheets/sheet1.xml", data: utf8(sheetXml(t).xml) },
        { name: "xl/styles.xml", data: utf8(stylesXml()) }
    ];
    return zipStore(files);
}
