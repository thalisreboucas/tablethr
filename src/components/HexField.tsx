/**
 * Campo de cor em HEX (ex.: #FF5B00) ao lado do seletor de cor do navegador,
 * que só mostra RGB por padrão.
 */

import * as React from "react";

const norm = (v: string): string | null => {
    let t = v.trim().replace(/^#/, "");
    if (/^[0-9a-f]{3}$/i.test(t)) t = t.split("").map(c => c + c).join("");
    return /^[0-9a-f]{6}$/i.test(t) ? `#${t.toUpperCase()}` : null;
};

export const HexField: React.FC<{ value?: string; onChange: (hex: string) => void; title?: string }> = ({ value, onChange, title }) => {
    const [text, setText] = React.useState((value ?? "").toUpperCase());
    React.useEffect(() => setText((value ?? "").toUpperCase()), [value]);
    const valid = !text || !!norm(text);
    const commit = (): void => {
        const h = norm(text);
        if (h && h !== (value ?? "").toUpperCase()) onChange(h);
        else if (!h) setText((value ?? "").toUpperCase());
    };
    return (
        <input
            className={`fs-hex${valid ? "" : " invalid"}`}
            value={text}
            maxLength={7}
            spellCheck={false}
            placeholder="#RRGGBB"
            title={title ?? "Cor em HEX (ex.: #FF5B00). Enter para aplicar."}
            onChange={e => setText(e.target.value)}
            onKeyDown={e => {
                if (e.key === "Enter") commit();
                if (e.key === "Escape") setText((value ?? "").toUpperCase());
            }}
            onBlur={commit}
        />
    );
};
