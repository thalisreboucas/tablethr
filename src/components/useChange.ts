import * as React from "react";

/**
 * Como useEffect, mas não roda na montagem: só quando uma dependência muda depois.
 * Os estados da tela já nascem do padrão (ou da tela lembrada); rodar na montagem apagaria a lembrada.
 */
export function useChange(fn: () => void, deps: React.DependencyList): void {
    const first = React.useRef(true);
    React.useEffect(() => {
        if (first.current) {
            first.current = false;
            return;
        }
        fn();
    }, deps);
}
