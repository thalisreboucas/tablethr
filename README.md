<p align="center">
  <img src="docs/images/banner.png" alt="tablethr: Financial Studio e Matrix Grid" width="100%">
</p>

# tablethr: Financial Studio e Matrix Grid

> **⬇ [Baixar a última versão (v<!-- versao -->3.0<!-- /versao -->)](https://github.com/thalisreboucas/tablethr/raw/main/dist/tablethr-latest.pbiviz)** · no Power BI, **… → Importar um visual de um arquivo**

Visual personalizado do Power BI para DRE, DFC, Balanço Patrimonial e matrizes com cara de relatório financeiro (padrão IBCS). Linhas calculadas com fórmulas estilo Excel, provisões e simulações direto na célula, análises vertical e horizontal, gráficos e exportação para Excel e PDF. Tudo configurado dentro do visual, sem uma medida DAX para cada linha.

![DRE expandida](docs/images/dre-expandida.png)

## Recursos

| Área | O que faz |
|---|---|
| **Financeiro (DRE / DFC)** | Grupos e contas com expandir e recolher, linhas calculadas, estilos de subtotal, KPI e total, negativos entre parênteses |
| **Balanço Patrimonial** | Consolidado (Ativo, Passivo e PL lado a lado, com indicadores) ou Mês a mês, num botão da barra |
| **Fórmulas** | Referência às linhas pelo nome (`[Receita Bruta] + [Deduções]`), em inglês ou no padrão brasileiro (`SE(...; ...; ...)`, `1,5`) |
| **Provisões e simulação** | Trocar valor, provisionar, ajustar em % ou dividir um total entre meses. Os totais abaixo recalculam em cascata e as células ajustadas ficam marcadas com * |
| **Análises** | AV % sobre a Receita Líquida (ou Bruta, num clique), AH % contra o período anterior, YoY %, acumulado no ano e média móvel |
| **Períodos** | Filtro de ano e mês na barra em cinco formatos (botões, lista suspensa, calendário, intervalo ou texto), que pode ser minimizado. Colunas por mês ou por ano, Total e Média por ano ou geral |
| **Dica de ferramenta** | Conta, período e valor, variação contra o mês anterior, acumulado do ano e peso sobre a receita |
| **Editor** | Clique para editar a linha, botão direito para inserir, temas, fontes, moeda e casas decimais. Busca de opções e desfazer (Ctrl+Z) |
| **Modo Matriz** | Tabela independente com agrupamento, busca, filtros por coluna, totais, colunas calculadas e painel de gráficos |
| **Matriz · Degraus · Tabela** | Três formatos num clique. Em Degraus os níveis ficam numa coluna só, recuados |
| **Painel Campos** | Linhas › Colunas › Valores, como na Tabela Dinâmica: arraste para agrupar, reordenar, mostrar ou esconder |
| **Visões salvas** | Guarda Total, Média, análises, período e contas abertas com um nome, para trocar de leitura num clique |
| **Publicação** | "Só a tabela", bordas Mínimas / Linhas / Grade, paginação opcional e "Leitores podem personalizar" para travar o relatório |
| **Spec JSON** | A configuração inteira vira um JSON que pode ser copiado entre relatórios |
| **Exportação** | Excel (.xlsx) e PDF direto do visual |

## Filtro de período

O formato do filtro fica em **Formatar → Layout → Filtro: formato** (ou na aba de opções do editor):

| Formato | Como funciona |
|---|---|
| Botões | Um botão por ano e por mês. Ctrl marca vários, Shift marca um intervalo |
| Lista suspensa | Uma lista de anos e outra de meses, com marcação múltipla |
| Calendário | Grade de meses por ano, compacta para visuais estreitos |
| Intervalo | Dois seletores: de um mês até outro |
| Texto | Você digita o período e Enter |

No formato Texto valem, por exemplo: `2026`, `2025, 2026`, `2024 a 2026`, `mar/2026`, `março de 2026`, `03/2026`, `jan-jun 2026`, `jan, mar 2026`, `1T2026`, `2º semestre 2025`, `nov/2025 a fev/2026` e `todos`. Sem ano, vale o último ano dos dados. Um período que o visual não entende, ou um ano que não existe nos dados, deixa a caixa vermelha e mantém o filtro anterior.

A setinha ▾ à esquerda do filtro minimiza a barra: fica só um resumo do período escolhido, que abre de novo com um clique.

## Balanço Patrimonial

Com **Tipo de tabela: Balanço Patrimonial**, a barra mostra **Consolidado | Mês a mês**:

| Visão | O que mostra |
|---|---|
| Consolidado | Ativo à esquerda, Passivo + PL à direita, no último mês do filtro, com capital de giro e liquidez calculados pelo visual |
| Mês a mês | As contas nas linhas e um mês por coluna; a coluna do ano e o Total mostram o saldo do último mês (balanço não soma meses) |

Um plano de contas só atende as duas visões. As contas viram árvore pelo código no nome (`1 - Ativo Total`, `1.01 - Ativo Circulante`, `1.01.02 - Contas a Receber`) com **Níveis pelo código da conta** ligado; com **Mostrar o código no nome da conta** desligado, a tabela mostra só "Ativo Circulante" e o código fica só para montar os níveis. No Consolidado, as contas com filhas abrem e fecham com a setinha. Quem edita o relatório e clica no botão grava a visão como padrão; para tirar o botão, **Botões da barra → Balanço: Consolidado / Mês a mês**.

A medida do campo **Estilo da linha** pode trazer o formato da linha depois de `;`: `kpi;indice` mostra 3,39 em vez de R$ 3,39 (liquidez) e `normal;%` mostra percentual.

## Base da AV %

A AV % usa a **Receita Líquida** como 100% por padrão. Ao lado do botão AV % na barra ficam **s/ Líquida** e **s/ Bruta**, para trocar na hora; o padrão do relatório fica em **Formatar → Análises → AV sobre** (ou no seletor de base do editor).

| Base | Como o visual acha a linha |
|---|---|
| Receita Líquida | Pelo nome (Receita Líquida, Receita Operacional Líquida, Faturamento Líquido, ROL). Sem o nome, o primeiro total "(=)" logo depois das deduções ou impostos sobre vendas |
| Receita Bruta | Pelo nome (Receita Bruta, Faturamento Bruto, ROB). Sem o nome, a primeira conta com valores |

Quando o plano não tem Receita Líquida, a AV usa a primeira conta e o botão s/ Líquida mostra um "!" (o motivo aparece ao passar o mouse). Para usar outra linha qualquer, escreva o nome em **AV: outra linha base**: ela vence a escolha Líquida / Bruta.

## Provisões e valores ajustados

No editor, clique numa célula de valor. O painel à direita oferece quatro ações:

| Ação | Efeito |
|---|---|
| Provisionar (+) | Soma o valor ao que veio dos dados |
| Trocar valor | Substitui o valor da célula |
| Ajustar % | Aplica um percentual sobre o valor atual |
| Dividir (÷) | Divide um total em partes iguais entre os meses escolhidos. Os centavos que sobram vão para o último mês |

Numa **linha com fórmula** valem Provisionar e Dividir: a provisão soma por cima do resultado da fórmula (a célula fica com *), entra nas fórmulas que usam a linha e nos totais abaixo. Trocar valor e Ajustar % ficam de fora, porque brigariam com a fórmula.

O ajuste vale para o mês clicado, para os próximos N meses, deste mês em diante ou para todos os meses visíveis. Atalho: com a célula selecionada, digite o número e Enter. Del zera.

Uma **linha criada sem fórmula** funciona como conta manual: aceita valor digitado, provisão e divisão. Solta entre as contas, ela entra no primeiro total "(=)" abaixo dela. Marcada como "Só informativa", aparece na tabela mas não mexe nos totais.

Para criar uma conta **dentro de outra** (uma 4.2.03 dentro de "4.2 - Despesas Financeiras", por exemplo), clique com o botão direito na conta mãe e escolha **Inserir conta dentro desta (soma nela)**, ou use o botão **＋ Nova conta dentro desta** no painel da conta. A linha aparece como filha, abre e fecha junto com a mãe, e o valor dela soma na conta mãe, nos níveis acima (a macro) e nos totais "(=)". Funciona dentro de uma macro ou de uma linha final. Com fórmula, a linha continua aparecendo dentro da conta, mas não soma nela. O botão **Tirar de dentro da conta** devolve a linha ao primeiro nível.

Os ajustes sobem para a conta pai e para os totais "(=)" seguintes (Receita Líquida → Lucro Bruto → EBITDA). Esses totais são reconhecidos pelos números. Quando só uma linha bate com o total, ou quando há um período só na tela, o visual exige também um nome de total ("(=)", Total, Resultado, Lucro, Líquida, Margem, EBITDA, Saldo).

Na DFC, o saldo do mês é reconhecido mesmo com o **saldo inicial** no topo do bloco (ele não entra na soma das movimentações), e o saldo inicial de cada mês acompanha o acumulado do mês anterior: uma provisão em janeiro muda o saldo inicial de fevereiro em diante.

O botão **✱ Com / Sem ajustes** na barra alterna entre os valores ajustados e os originais. Excluir uma linha ou coluna remove junto as provisões, observações e cores dela.

## Tela de cálculo

No editor, o botão **🧮 Cálculo** mostra como cada linha chega no valor:

| Linha | O que aparece |
|---|---|
| Total "(=)" dos dados | As linhas que o compõem, com o sinal (ex.: `= 1 - Recebimentos + 2 - Despesas + 4 - Impostos`) e se a composição foi descoberta pelos números ou definida por você |
| Acumulado e saldo inicial | `= mês anterior + Saldo do mês` e `= Acumulado do mês anterior` |
| Conta com filhas | Soma das contas abaixo |
| Linha com fórmula | A fórmula e, se houver, "+ provisões" |
| Linha nova sem fórmula | Valores digitados e onde eles somam |
| Conta do Power BI | Valor do Power BI e, se houver, "+ provisões" |

Uma linha com cara de total cuja composição não foi reconhecida fica destacada em laranja: provisões acima dela não chegam lá. Para corrigir, clique em **Definir composição** (ou **Corrigir composição**), marque cada linha com +, − ou "não entra" e salve. O painel confere a composição contra os valores do total mês a mês antes de salvar. **Voltar ao automático** apaga a composição definida à mão.

## Fórmulas

Linhas calculadas são avaliadas em cada coluna; colunas calculadas, em cada linha.

| Escreva | Significa |
|---|---|
| `[Receita Bruta]`, `[R3]`, `[F1]` | Valor da linha na coluna atual (pelo nome ou pelo código) |
| `$[Receita Bruta]$` | Linha fixa, útil em colunas calculadas |
| `[R1]:[R5]` | Intervalo de linhas na ordem da tabela |
| `+ - * / ^`, `10%`, `> < >= <= = <>` | Operadores e comparações |

| Português | Inglês | Uso |
|---|---|---|
| SOMA | SUM | `SOMA([R1]:[R5])` |
| MÉDIA | AVERAGE | média dos argumentos |
| MÍNIMO / MÁXIMO | MIN / MAX | menor e maior valor |
| ARRED | ROUND | `ARRED([Margem]; 2)` |
| ABS | ABS | valor absoluto |
| SE | IF | `SE([Receita] > 0; [Lucro] / [Receita]; 0)` |
| SEERRO | IFERROR | valor alternativo quando a conta dá erro |
| DIVIDIR | DIVIDE | divisão com valor padrão para divisor zero |
| E / OU / NÃO | AND / OR / NOT | condições |
| ANTERIOR | PREV | valor da mesma linha no período anterior |

Os nomes funcionam com ou sem acento, e o autocompletar da barra fx sugere os dois idiomas.

Separadores: com `;` entre os argumentos, a vírgula vira decimal (`SE([A] > 0; 1,5; 0)`). Com `,` entre os argumentos, use ponto para decimal (`IF([A] > 0, 1.5, 0)`). Fora de parênteses a vírgula é sempre decimal (`[Receita] * 1,5`).

| Erro na célula | Causa |
|---|---|
| `#REF!` | A linha ou coluna citada não existe |
| `#DIV/0!` | Divisão por zero (use DIVIDIR ou SEERRO) |
| `#CIRC!` | A fórmula depende dela mesma |
| `#ERROR!` | Fórmula mal escrita. A barra fx mostra o motivo |

Texto entre aspas não é aceito: as fórmulas trabalham só com números e [contas].

## Telas

### DRE resumida com linhas calculadas
![DRE resumida](docs/images/dre-resumo.png)

### Análise vertical (AV %)
![Análise vertical](docs/images/analise-vertical.png)

### Editor
![Editor](docs/images/studio-editor.png)

### Modo Matriz
![Modo Matriz](docs/images/modo-matriz.png)

### Degraus: níveis numa coluna só
![Matriz em Degraus](docs/images/matriz-degraus.png)

### Painel Campos
![Painel Campos](docs/images/matriz-campos.png)

### Menu da coluna e ícones no cabeçalho
![Menu da coluna](docs/images/matriz-menu-coluna.png)

### Personalizar coluna no editor
![Personalizar coluna](docs/images/editor-coluna.png)

### Matriz com painel de gráficos
![Matriz com gráficos](docs/images/matriz-graficos.png)

As imagens foram geradas com o visual rodando sobre os dados de [`examples/`](examples).

## Exemplo rápido

A pasta [`examples/`](examples) tem os dados das telas acima:

- **`dados-dre-exemplo.csv`**: 24 meses (2025 e 2026) de uma empresa fictícia, 11 contas em 5 grupos, separador `;`.
- **`spec-dre-exemplo.json`**: as linhas calculadas da DRE.

1. No Power BI Desktop, **Obter dados → Texto/CSV**, carregue `dados-dre-exemplo.csv` e confirme `Data` como tipo Data.
2. Importe o visual (**… → Importar um visual de um arquivo**).
3. Monte os campos:

   | Campo do visual | Coluna |
   |---|---|
   | Linhas | `Grupo` › `Conta` |
   | Data (Ano › Mês) / Colunas | `Data` (hierarquia Ano › Mês) |
   | Valores | `Soma de Valor` |

4. Abra o editor (**Formatar → Editar tabela → Abrir tela de edição**), vá em **Outras opções**, cole o conteúdo de `spec-dre-exemplo.json`, clique em **Importar** e depois em **Salvar**.

O spec de exemplo cria estas linhas:

```json
{
  "order": ["n:Receita Bruta", "n:Deduções", "rl", "n:Custos", "lb",
            "n:Despesas Operacionais", "ebitda", "n:Resultado Financeiro", "ll", "mg"],
  "rows": {
    "rl":     { "kind": "calculated", "label": "Receita Líquida",   "formula": "[Receita Bruta] + [Deduções]",           "style": { "preset": "subtotal" } },
    "lb":     { "kind": "calculated", "label": "Lucro Bruto",       "formula": "[Receita Líquida] + [Custos]",            "style": { "preset": "subtotal" } },
    "ebitda": { "kind": "calculated", "label": "EBITDA",            "formula": "[Lucro Bruto] + [Despesas Operacionais]", "style": { "preset": "kpi" } },
    "ll":     { "kind": "calculated", "label": "Resultado Líquido", "formula": "[EBITDA] + [Resultado Financeiro]",       "style": { "preset": "total" } },
    "mg":     { "kind": "calculated", "label": "Margem líquida %",  "formula": "[Resultado Líquido] / [Receita Líquida]",
                "style": { "preset": "normal", "italic": true, "format": { "type": "percent", "decimals": 1, "negative": "minus" } } }
  }
}
```

Linhas que vêm dos dados usam o id `n:<grupo>` (ou `n:<grupo> › <conta>` nos níveis abaixo). Linhas criadas são `"kind": "calculated"`; sem `formula`, viram linhas de valores digitados. Estilos: `normal`, `subtotal`, `kpi`, `total` e `section`.

Nas colunas de Total, Média e Ano, linhas de percentual como a margem são recalculadas sobre os totais, e não somadas mês a mês.

### Estilo da linha vindo do modelo (opcional)

Em vez de definir o estilo no spec, mande uma medida de texto no campo **Estilo da linha**:

```dax
Estilo Linha =
SWITCH (
    SELECTEDVALUE ( 'Plano'[Grupo] ),
    "Receita Líquida", "subtotal",
    "EBITDA", "kpi",
    "Resultado Líquido", "total",
    "normal"
)
```

## Campos do visual

| Campo | Tipo | Uso |
|---|---|---|
| Linhas | Agrupamento, sem limite de níveis | Grupo › Subgrupo › Conta |
| Colunas de detalhe | Agrupamento, sem limite | Lista de lançamentos (documento, histórico, data) |
| Data (Ano › Mês) / Colunas | Agrupamento, até 30.000 valores | Período ou outra categoria |
| Valores | Medida, sem limite | Valores da tabela |
| Estilo da linha | Medida de texto | `normal`, `subtotal`, `kpi`, `total` ou `section` |

## Instalação

### Visual pronto

Baixe **[tablethr-latest.pbiviz](https://github.com/thalisreboucas/tablethr/raw/main/dist/tablethr-latest.pbiviz)** (versão <!-- versao -->3.0<!-- /versao -->) e importe no Power BI. O link aponta sempre para a última versão; a pasta `dist/` guarda também a anterior com o número no nome.

### Compilar a partir do código

Pré-requisitos: Node.js 18 ou mais novo. O empacotador `powerbi-visuals-tools` 7.x vem nas dependências do projeto; versões antigas (1.x) recusam a API do visual com "Invalid API Version".

```bash
git clone https://github.com/thalisreboucas/tablethr.git
cd tablethr
npm ci              # instala exatamente as versões do package-lock.json
npm run package     # gera dist/*.pbiviz e atualiza dist/tablethr-latest.pbiviz
npm start           # modo desenvolvedor no Power BI Service (https://localhost:8080)
```

### Testes

```bash
npm test            # motor: fórmulas, períodos, totais, provisões, spec e exportação
npm run lint
```

A suíte de usabilidade roda o visual num Chrome sem tela com um Power BI simulado: veja [`tests/usabilidade/LEIAME.md`](tests/usabilidade/LEIAME.md).

## Estrutura do projeto

```
src/
├── visual.ts              # ponto de entrada (Power BI): dados, carregamento, dica, persistência
├── settings.ts            # painel de formatação
├── components/            # React: grade financeira, editor, Matriz, gráficos, exportação
├── engine/                # motor: fórmulas, períodos, totais, provisões, spec
├── export/                # Excel (.xlsx), PDF e zip
└── types/                 # tipos do spec e do modelo
style/visual.less          # estilos
capabilities.json          # campos e objetos do visual
examples/                  # dados e spec de exemplo
tests/                     # testes do motor e de usabilidade
```

## Histórico

**3.0** · Tela de cálculo no editor, com composição de total definida à mão. Provisão em linha com fórmula. DFC: saldo do mês reconhecido com o saldo inicial no bloco e saldo inicial seguindo o acumulado do mês anterior. Criar linha não liga mais o modo fórmula (a linha nova seleciona no primeiro clique). Opções do editor (AV, AH, YoY, botões da barra) mudam na hora. O aviso "Carregando dados" não fica mais preso. O filtro minimizado fica na mesma linha dos botões.

**2.9** · Filtro de período no formato Texto (digitar `jan-jun 2026`, `1T2026`, `nov/2025 a fev/2026`...) e botão para minimizar os filtros.

**2.8** · Conta criada dentro de outra (macro ou linha): aparece como filha e o valor soma na conta mãe, nos níveis acima e nos totais "(=)".

**2.7** · Fórmulas no padrão brasileiro: vírgula decimal, `;` entre argumentos e funções em português. Mensagem clara para texto entre aspas.

**2.6** · Sair do editor pelo Power BI salva o rascunho. Excluir linha ou coluna limpa provisões, observações e cores dela. Contas com números iguais não viram "total" uma da outra e a cascata funciona com um período só. Título da Matriz e seletor de cor gravam sem travar a digitação.

**2.5** · Período padrão escolhido antes do primeiro desenho, sem trocar valores na abertura. Modelo ilegível ganha cópia de segurança (`specBackup`) antes de ser substituído. Esqueleto desiste em 15 s, exportação para PDF espera a tabela e leitores veem erro sem detalhe técnico. Limpeza de código, CSS e dependências.

**2.4** · Esqueleto de carregamento ao abrir ou trocar de página, sem valores parciais. Botão "Salvar como padrão" escondido por padrão (ligue em **Botões da barra**). Dica de ferramenta com variação, acumulado do ano e peso sobre a receita.

**2.3** · Linha nova sem fórmula aceita valores e provisões. Totais "(=)" recalculam em cascata, inclusive com dedução positiva. Opção Dividir (÷).

**2.2** · Barra compacta, Degraus, painel Campos, menu ▾ no cabeçalho com ícones, bordas e paginação opcional, "Só a tabela", "Leitores podem personalizar" e editor redesenhado.

## Autor

**Thalis Rebouças** · [thalisreboucasdeoliveira@gmail.com](mailto:thalisreboucasdeoliveira@gmail.com)

## Licença

MIT
