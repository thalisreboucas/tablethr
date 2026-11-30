# Testes de usabilidade do tablethr

Roda o visual de verdade (src/visual.ts) num Chrome sem tela, com um Power BI simulado,
em 53 casos: nomes de colunas e contas, tipos de dados, formatos de coluna, quantidade de
linhas e tamanhos do visual, no modo Financeiro e no modo Matriz.

## Como rodar
1. `npm install` na pasta do projeto e `npm i --no-save esbuild playwright`
2. `npx lessc style/visual.less tests/usabilidade/visual.css`
3. `npx esbuild tests/usabilidade/usab.ts --bundle --outfile=tests/usabilidade/usab.js --alias:powerbi-visuals-api=./tests/usabilidade/pbi-shim.js --loader:.less=empty`
4. Crie `usab.html` com `<link rel=stylesheet href=visual.css><div id=visual></div><script src=usab.js></script>`
5. `node tests/usabilidade/usab.mjs` (ajuste os caminhos no topo do arquivo)

## O que cada caso confere
- erros de script e falhas de renderização
- texto estranho na tela (NaN, undefined, Infinity, Invalid Date)
- nome com HTML virando HTML de verdade (injeção)
- botões da barra saindo do visual
- cabeçalhos cortados, linhas na tela, tempo
- passos de tamanho: arrastar, Shift, ajustar ao conteúdo, quebrar texto, densidade
