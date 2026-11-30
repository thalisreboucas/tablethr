/**
 * Exportar: o botão principal sempre baixa Excel (.xlsx formatado); a seta abre PDF.
 */

import * as React from "react";

export const ExportButton: React.FC<{
    onExcel: () => void;
    onPdf: () => void;
    /** "chip" = barra de cima (Financeiro); "mx" = barra da Matriz. */
    variant?: "chip" | "mx";
}> = ({ onExcel, onPdf, variant = "chip" }) => {
    const [open, setOpen] = React.useState(false);
    const ref = React.useRef<HTMLDivElement>(null);
    React.useEffect(() => {
        if (!open) return undefined;
        const close = (e: MouseEvent): void => {
            if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
        };
        document.addEventListener("mousedown", close);
        return () => document.removeEventListener("mousedown", close);
    }, [open]);
    const btn = variant === "mx" ? "mx-btn" : "fs-chip";
    return (
        <div className={`fs-export-split fs-export-${variant}`} ref={ref}>
            <button type="button" className={`${btn} fs-export-main`} title="Baixar em Excel (.xlsx) como está na tela" onClick={onExcel}>
                ⤓ Excel
            </button>
            <button type="button" className={`${btn} fs-export-caret`} aria-label="Outros formatos" aria-expanded={open} onClick={() => setOpen(o => !o)}>
                ▾
            </button>
            {open ? (
                <div className="fs-dd-menu fs-export-menu">
                    <button
                        type="button"
                        className="fs-preset-item"
                        onClick={() => {
                            setOpen(false);
                            onExcel();
                        }}
                    >
                        <span>Excel (.xlsx)</span>
                        <small>formatado, com níveis</small>
                    </button>
                    <button
                        type="button"
                        className="fs-preset-item"
                        onClick={() => {
                            setOpen(false);
                            onPdf();
                        }}
                    >
                        <span>PDF</span>
                        <small>A4 deitado, paginado</small>
                    </button>
                </div>
            ) : null}
        </div>
    );
};

/** Copia texto para a área de transferência (com plano B para o iframe do Power BI). */
export function copyText(text: string): Promise<boolean> {
    const legacy = (): boolean => {
        const ta = document.createElement("textarea");
        ta.value = text;
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();
        let ok = false;
        try {
            ok = document.execCommand("copy");
        } catch {
            ok = false;
        }
        document.body.removeChild(ta);
        return ok;
    };
    try {
        if (navigator.clipboard?.writeText) return navigator.clipboard.writeText(text).then(() => true, () => legacy());
    } catch {
        // segue para o plano B
    }
    return Promise.resolve(legacy());
}

/** Aviso quando o Power BI não deixa baixar arquivos. */
export const EXPORT_BLOCKED_MSG =
    "Download bloqueado pelo Power BI. Copiei a tabela: cole no Excel com Ctrl+V. Para baixar o arquivo, o administrador libera \"Permitir downloads de visuais personalizados\".";
