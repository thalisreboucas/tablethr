/**
 * Ícones no cabeçalho das colunas da Matriz / Tabela.
 * "svg:<nome>" usa um dos ícones desenhados abaixo (iguais em qualquer fonte);
 * qualquer outro texto (emoji, símbolo) aparece como está.
 */
"use strict";

import * as React from "react";

const P = (d: string): React.ReactNode => <path d={d} />;

export const HEADER_ICONS: { key: string; label: string; body: React.ReactNode }[] = [
    { key: "calendar", label: "Data", body: <><rect x="2" y="3" width="12" height="11" rx="1.5" />{P("M2 6.5h12M5.5 1.5v3M10.5 1.5v3")}</> },
    { key: "clock", label: "Prazo / atraso", body: <><circle cx="8" cy="8" r="6" />{P("M8 4.5V8l2.5 1.5")}</> },
    { key: "money", label: "Valor", body: <><rect x="1.5" y="4" width="13" height="8" rx="1.5" /><circle cx="8" cy="8" r="2" /></> },
    { key: "coins", label: "Moedas", body: <><ellipse cx="8" cy="4.5" rx="5" ry="2" />{P("M3 4.5v3c0 1.1 2.2 2 5 2s5-.9 5-2v-3M3 7.5v3c0 1.1 2.2 2 5 2s5-.9 5-2v-3")}</> },
    { key: "bank", label: "Banco", body: <>{P("M1.5 6L8 2.5 14.5 6M2.5 6v6.5M5.5 6v6.5M10.5 6v6.5M13.5 6v6.5M1.5 13.5h13")}</> },
    { key: "card", label: "Cartão", body: <><rect x="1.5" y="3.5" width="13" height="9" rx="1.5" />{P("M1.5 6.5h13M4 10h3")}</> },
    { key: "user", label: "Pessoa / cliente", body: <><circle cx="8" cy="5.5" r="2.8" />{P("M2.5 14c.8-2.8 3-4.2 5.5-4.2s4.7 1.4 5.5 4.2")}</> },
    { key: "building", label: "Empresa", body: <><rect x="3" y="1.5" width="10" height="13" rx="1" />{P("M6 4.5h1M9 4.5h1M6 7.5h1M9 7.5h1M7 14.5v-3h2v3")}</> },
    { key: "doc", label: "Documento", body: <>{P("M4 1.5h5.5L12.5 4.5v10h-8.5zM9.5 1.5v3h3M6 8h4.5M6 10.5h4.5")}</> },
    { key: "tag", label: "Categoria", body: <>{P("M1.5 8.5V2.5h6l7 7-6 6z")}<circle cx="5" cy="5.5" r="1" /></> },
    { key: "status", label: "Status", body: <><circle cx="8" cy="8" r="6" />{P("M5.3 8.2l1.8 1.8 3.6-3.8")}</> },
    { key: "alert", label: "Alerta", body: <>{P("M8 1.8l6.5 11.7H1.5zM8 6.5v3M8 11.5v.2")}</> },
    { key: "flag", label: "Marcador", body: <>{P("M3 14.5v-13M3 2h8.5l-2 3 2 3H3")}</> },
    { key: "up", label: "Alta", body: <>{P("M1.5 12l4-4 3 3 6-6M10.5 5h4v4")}</> },
    { key: "down", label: "Queda", body: <>{P("M1.5 4l4 4 3-3 6 6M10.5 11h4V7")}</> },
    { key: "chart", label: "Gráfico", body: <>{P("M2.5 13.5V8M6.5 13.5V4M10.5 13.5V6.5M14 13.5H1.5")}</> },
    { key: "percent", label: "Percentual", body: <>{P("M3 13L13 3")}<circle cx="4.5" cy="4.5" r="1.8" /><circle cx="11.5" cy="11.5" r="1.8" /></> },
    { key: "hash", label: "Número / código", body: <>{P("M3 6h11M2 10.5h11M6.5 2L5 14M11 2L9.5 14")}</> },
    { key: "pin", label: "Local", body: <>{P("M8 14.5s5-4.6 5-8.3A5 5 0 0 0 3 6.2c0 3.7 5 8.3 5 8.3z")}<circle cx="8" cy="6.2" r="1.8" /></> },
    { key: "box", label: "Produto", body: <>{P("M8 1.5l6 3v7l-6 3-6-3v-7zM2 4.5l6 3 6-3M8 7.5v7")}</> },
    { key: "truck", label: "Entrega", body: <>{P("M1.5 3.5h8v7.5h-8zM9.5 6h3l2 2.5V11h-5")}<circle cx="4.5" cy="12" r="1.5" /><circle cx="12" cy="12" r="1.5" /></> },
    { key: "star", label: "Destaque", body: <>{P("M8 1.8l1.9 3.9 4.3.6-3.1 3 .7 4.3L8 11.6l-3.8 2 .7-4.3-3.1-3 4.3-.6z")}</> },
    { key: "link", label: "Vínculo", body: <>{P("M6.5 9.5l3-3M7 4.5l1.3-1.3a2.8 2.8 0 0 1 4 4L11 8.5M9 11.5l-1.3 1.3a2.8 2.8 0 0 1-4-4L5 7.5")}</> },
    { key: "info", label: "Informação", body: <><circle cx="8" cy="8" r="6" />{P("M8 7.2v4M8 4.8v.2")}</> }
];

const BY_KEY = new Map(HEADER_ICONS.map(i => [i.key, i]));

export const HeaderIcon: React.FC<{ icon?: string }> = ({ icon }) => {
    if (!icon) return null;
    if (icon.startsWith("svg:")) {
        const it = BY_KEY.get(icon.slice(4));
        if (!it) return null;
        return (
            <svg className="mx-th-icon" width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                {it.body}
            </svg>
        );
    }
    return <span className="mx-th-icon mx-th-icon-txt">{icon}</span>;
};

/** Grade de ícones + campo livre (emoji ou símbolo). */
export const IconPicker: React.FC<{ value?: string; onChange: (icon: string | undefined) => void }> = ({ value, onChange }) => {
    const [txt, setTxt] = React.useState(value && !value.startsWith("svg:") ? value : "");
    return (
        <div className="mx-iconpick">
            <div className="mx-iconpick-grid">
                <button type="button" className={`mx-iconpick-btn${!value ? " active" : ""}`} title="Sem ícone" onClick={() => onChange(undefined)}>
                    ∅
                </button>
                {HEADER_ICONS.map(i => (
                    <button
                        key={i.key}
                        type="button"
                        className={`mx-iconpick-btn${value === `svg:${i.key}` ? " active" : ""}`}
                        title={i.label}
                        onClick={() => onChange(`svg:${i.key}`)}
                    >
                        <HeaderIcon icon={`svg:${i.key}`} />
                    </button>
                ))}
            </div>
            <div className="mx-iconpick-row">
                <input
                    className="mx-input"
                    value={txt}
                    maxLength={4}
                    placeholder="ou cole um emoji: 💰 📅 🏦"
                    onChange={e => setTxt(e.target.value)}
                    onKeyDown={e => e.key === "Enter" && onChange(txt.trim() || undefined)}
                />
                <button type="button" className="mx-btn" onClick={() => onChange(txt.trim() || undefined)}>
                    Usar
                </button>
            </div>
        </div>
    );
};
