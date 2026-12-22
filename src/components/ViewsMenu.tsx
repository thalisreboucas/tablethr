/**
 * Visões salvas: aplicar, salvar a tela atual com um nome, renomear, excluir,
 * atualizar e marcar a visão padrão (abre com ela).
 */

import * as React from "react";
import { SavedView } from "../types/savedViews";

export interface ViewsMenuProps {
    views: SavedView[];
    activeId: string | null;
    /** A tela mudou depois de aplicar a visão ativa. */
    modified: boolean;
    canSave: boolean;
    onApply: (v: SavedView) => void;
    /** Salva a tela atual como nova visão. */
    onCreate: (name: string, withPeriod: boolean) => void;
    /** Sobrescreve uma visão com a tela atual. */
    onUpdate: (id: string) => void;
    onRename: (id: string, name: string) => void;
    onDelete: (id: string) => void;
    onDefault: (id: string | null) => void;
    /** Esquece o que ficou lembrado e volta ao padrão do relatório (ausente = nada lembrado). */
    onReset?: () => void;
}

export const ViewsMenu: React.FC<ViewsMenuProps> = props => {
    const { views, activeId, modified, canSave } = props;
    const [open, setOpen] = React.useState(false);
    const [newName, setNewName] = React.useState("");
    const [withPeriod, setWithPeriod] = React.useState(false);
    const [editing, setEditing] = React.useState<string | null>(null);
    const [editName, setEditName] = React.useState("");
    const ref = React.useRef<HTMLDivElement>(null);
    React.useEffect(() => {
        if (!open) return undefined;
        const close = (e: MouseEvent): void => {
            if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
        };
        document.addEventListener("mousedown", close);
        return () => document.removeEventListener("mousedown", close);
    }, [open]);

    const active = views.find(v => v.id === activeId) ?? null;
    const create = (): void => {
        const name = newName.trim() || `Visão ${views.length + 1}`;
        props.onCreate(name, withPeriod);
        setNewName("");
    };
    const commitRename = (): void => {
        if (editing && editName.trim()) props.onRename(editing, editName.trim());
        setEditing(null);
    };

    return (
        <div className="fs-views" ref={ref}>
            <div className="fs-months">
                <button
                    type="button"
                    className={`fs-month fs-views-btn${open ? " active" : ""}`}
                    aria-expanded={open}
                    title="Visões salvas: aplicar, salvar e escolher a padrão"
                    onClick={() => setOpen(o => !o)}
                >
                    ☰ {active ? active.name : "Visões"}
                    {active && modified ? <span className="fs-views-mod" title="Alterada depois de aplicar"> •</span> : null}
                    <span className="fs-dd-caret">▾</span>
                </button>
            </div>
            {open ? (
                <div className="fs-dd-menu fs-views-menu" onClick={e => e.stopPropagation()}>
                    <div className="fs-views-title">Visões salvas</div>
                    {views.length ? null : <div className="fs-views-empty">Nenhuma visão ainda.</div>}
                    {views.map(v => (
                        <div key={v.id} className={`fs-views-item${v.id === activeId ? " active" : ""}`}>
                            {editing === v.id ? (
                                <input
                                    className="fs-views-input"
                                    autoFocus
                                    value={editName}
                                    maxLength={40}
                                    onChange={e => setEditName(e.target.value)}
                                    onKeyDown={e => {
                                        if (e.key === "Enter") commitRename();
                                        if (e.key === "Escape") setEditing(null);
                                    }}
                                    onBlur={commitRename}
                                />
                            ) : (
                                <button
                                    type="button"
                                    className="fs-views-name"
                                    title={`Aplicar "${v.name}"${v.period ? " (com período)" : ""}`}
                                    onClick={() => {
                                        props.onApply(v);
                                        setOpen(false);
                                    }}
                                >
                                    {v.name}
                                    {v.period ? <small> · período</small> : null}
                                    {v.isDefault ? <small className="fs-views-default"> · padrão</small> : null}
                                </button>
                            )}
                            {canSave ? (
                                <span className="fs-views-actions">
                                    <button
                                        type="button"
                                        className={`fs-views-icon${v.isDefault ? " on" : ""}`}
                                        title={v.isDefault ? "É a visão padrão (clique para tirar)" : "Abrir o relatório com esta visão"}
                                        onClick={() => props.onDefault(v.isDefault ? null : v.id)}
                                    >
                                        {v.isDefault ? "★" : "☆"}
                                    </button>
                                    <button type="button" className="fs-views-icon" title="Guardar a tela atual nesta visão" onClick={() => props.onUpdate(v.id)}>
                                        ⤓
                                    </button>
                                    <button
                                        type="button"
                                        className="fs-views-icon"
                                        title="Renomear"
                                        onClick={() => {
                                            setEditing(v.id);
                                            setEditName(v.name);
                                        }}
                                    >
                                        ✎
                                    </button>
                                    <button type="button" className="fs-views-icon" title="Excluir" onClick={() => props.onDelete(v.id)}>
                                        ×
                                    </button>
                                </span>
                            ) : null}
                        </div>
                    ))}
                    {props.onReset ? (
                        <button type="button" className="fs-link-btn fs-views-reset" title="Esquece período, contas abertas e análises lembrados neste visual" onClick={props.onReset}>
                            ↺ Voltar ao padrão do relatório
                        </button>
                    ) : null}
                    {canSave ? (
                        <div className="fs-views-new">
                            <div className="fs-views-title">Salvar a tela atual</div>
                            <div className="fs-views-row">
                                <input
                                    className="fs-views-input"
                                    placeholder={`Nome (ex.: Visão ${views.length + 1})`}
                                    value={newName}
                                    maxLength={40}
                                    onChange={e => setNewName(e.target.value)}
                                    onKeyDown={e => e.key === "Enter" && create()}
                                />
                                <button type="button" className="fs-chip active" onClick={create}>
                                    ＋ Salvar
                                </button>
                            </div>
                            <label className="fs-views-check">
                                <input type="checkbox" checked={withPeriod} onChange={e => setWithPeriod(e.target.checked)} />
                                Guardar também o período selecionado
                            </label>
                            <div className="fs-views-hint">Guarda Total, Média, AV/AH/YoY, Mostrar como, Mês/Ano e as contas abertas. Na Matriz, também filtros, busca, agrupamento e ordenação.</div>
                        </div>
                    ) : (
                        <div className="fs-views-hint">Para salvar visões, abra o relatório em modo de edição.</div>
                    )}
                </div>
            ) : null}
        </div>
    );
};
