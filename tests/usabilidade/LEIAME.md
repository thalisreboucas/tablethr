# Testes de usabilidade do tablethr

Roda o visual de verdade (src/visual.ts) num Chrome sem tela, com um Power BI simulado,
em 53 casos: nomes de colunas e contas, tipos de dados, formatos de coluna, quantidade de
linhas e tamanhos do visual, no modo Financeiro e no modo Matriz.

## Como rodar
1. `npm install` na pasta do projeto e `npm i --no-save esbuild playwright`
2. `npx lessc style/visual.less tests/usabilidade/visual.css`
3. `npx esbuild tests/usabilidade/usab.ts --bundle --outfile=tests/usabilidade/usab.js --alias:powerbi-visuals-api=./tests/usabilidade/pbi-shim.js --loader:.less=empty`
4. Crie `usab.html` com `<link rel=stylesheet href=visual.css><div id=visual style="position:relative;overflow:hidden"></div><script src=usab.js></script>`
5. Execute `node tests/usabilidade/usab.mjs`. O HTML de teste fica em `tests/usabilidade/usab.html`; screenshots e `resultados.json` são gravados em `.tmp/usabilidade`.

O runner aceita `USABILITY_HTML` e `USABILITY_OUT` para usar outros caminhos, e `CHROME_PATH` para selecionar Chrome, Edge ou outro Chromium instalado. No PowerShell, por exemplo:

```powershell
$env:CHROME_PATH = "C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe"
$env:USABILITY_HTML = (Resolve-Path "tests\usabilidade\usab.html").Path
node tests\usabilidade\usab.mjs
```

## Outros testes de tela
Usam a mesma página (`USABILITY_HTML`) e o mesmo `CHROME_PATH`:
- `node tests/usabilidade/memoria.mjs`: tela lembrada ao sair e voltar, e regressões da 3.5
- `node tests/usabilidade/analise.mjs`: telas da Análise, projeção, cenários, contas, alertas e filtro da página
- `node tests/usabilidade/editor.mjs`: abas, busca, copiar aparência, levar estilo e botões sempre ao alcance no editor
- `node tests/usabilidade/macaco.mjs`: cliques aleatórios em todos os modos, à procura de erro de script, tela de erro ou NaN (`CLIQUES=600` para ir mais fundo)

## O que cada caso confere
- erros de script e falhas de renderização
- texto estranho na tela (NaN, undefined, Infinity, Invalid Date)
- nome com HTML virando HTML de verdade (injeção)
- botões da barra saindo do visual
- cabeçalhos cortados, linhas na tela, tempo
- passos de tamanho: arrastar, Shift, ajustar ao conteúdo, quebrar texto, densidade
- DFC com medida chamada "Saldo": nomes longos truncados sem invadir a primeira coluna de valores
- `node tests/usabilidade/imagens.mjs`: refaz as imagens do README com os dados de `examples/`
