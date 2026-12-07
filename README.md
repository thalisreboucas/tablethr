<p align="center">
  <img src="docs/images/banner.png" alt="tablethr — Financial Studio & Matrix Grid" width="100%">
</p>

# tablethr — Financial Studio & Matrix Grid

> **⬇ [Baixar a última versão (v<!-- versao -->1.97<!-- /versao -->)](https://github.com/thalisreboucas/tablethr/raw/main/dist/tablethr-latest.pbiviz)** · importe no Power BI em **… → Importar um visual de um arquivo**

Visual personalizado do Power BI para montar **DRE, DFC, Balanço Patrimonial** e **matrizes** com cara de relatório financeiro (padrão IBCS): subtotais, linhas calculadas com fórmulas estilo Excel, análises vertical e horizontal, gráficos e exportação para Excel e PDF. Tudo configurado dentro do próprio visual, sem DAX extra para cada linha.

![DRE expandida](docs/images/dre-expandida.png)

## Principais recursos

| Área | O que faz |
|---|---|
| **Financeiro (DRE / DFC)** | Grupos e contas com expandir/recolher, linhas calculadas (`Receita Líquida`, `EBITDA`...), estilos de subtotal, KPI e total, negativos entre parênteses |
| **Balanço Patrimonial** | Ativo, Passivo e PL lado a lado, com indicadores |
| **Fórmulas** | Motor estilo Excel referenciando linhas pelo nome: `[Receita Bruta] + [Deduções]` |
| **Análises** | AV %, AH % (vs. período anterior), YoY %, acumulado (YTD), média móvel |
| **Períodos** | Filtro de ano e mês na própria barra, colunas por mês ou ano, Total e Média por ano ou geral |
| **Studio (editor)** | Tela de edição tipo Deneb: clique para editar linha, botão direito para inserir, temas, fontes, moeda e casas decimais |
| **Modo Matriz** | Tabela independente com agrupamento, busca, filtros por coluna, totais, colunas calculadas e painel de gráficos (barras, linha, área, rosca, KPI, cartões) |
| **Spec JSON** | Toda a configuração vira um JSON que dá para copiar e colar entre relatórios |
| **Exportação** | Excel (.xlsx) e PDF direto do visual |

## Telas

### DRE resumida com linhas calculadas
![DRE resumida](docs/images/dre-resumo.png)

### Análise vertical (AV %)
![Análise vertical](docs/images/analise-vertical.png)

### Studio: tela de edição
![Studio editor](docs/images/studio-editor.png)

### Modo Matriz
![Modo Matriz](docs/images/modo-matriz.png)

### Matriz com painel de gráficos
![Matriz com gráficos](docs/images/matriz-graficos.png)

> As imagens foram geradas com o visual real rodando sobre os dados de exemplo desta pasta (`examples/`).

## Exemplo rápido

A pasta [`examples/`](examples) tem tudo para reproduzir as telas acima:

- **`dados-dre-exemplo.csv`**: 24 meses (2025–2026) de uma empresa fictícia, 11 contas em 5 grupos. Separador `;`.
- **`spec-dre-exemplo.json`**: configuração com as linhas calculadas da DRE.

### Passo a passo

1. No Power BI Desktop, **Obter dados → Texto/CSV** e carregue `dados-dre-exemplo.csv` (confirme `Data` como tipo Data).
2. Importe o visual: no painel de visualizações, **… → Importar um visual de um arquivo** e escolha o `.pbiviz` (veja [Instalação](#instalação)).
3. Monte os campos:

   | Campo do visual | Coluna |
   |---|---|
   | Linhas | `Grupo` › `Conta` |
   | Data (Ano › Mês) / Colunas | `Data` (hierarquia Ano › Mês) |
   | Valores | `Soma de Valor` |

4. Abra a edição (**Formatar → Editar tabela → Abrir tela de edição**), vá em **Outras opções**, cole o conteúdo de `spec-dre-exemplo.json` e clique em **Importar** e depois **Salvar**.

O spec de exemplo cria estas linhas:

```json
{
  "order": ["n:Receita Bruta", "n:Deduções", "rl", "n:Custos", "lb",
            "n:Despesas Operacionais", "ebitda", "n:Resultado Financeiro", "ll", "mg"],
  "rows": {
    "rl":     { "kind": "calculated", "label": "Receita Líquida",   "formula": "[Receita Bruta] + [Deduções]",             "style": { "preset": "subtotal" } },
    "lb":     { "kind": "calculated", "label": "Lucro Bruto",       "formula": "[Receita Líquida] + [Custos]",              "style": { "preset": "subtotal" } },
    "ebitda": { "kind": "calculated", "label": "EBITDA",            "formula": "[Lucro Bruto] + [Despesas Operacionais]",   "style": { "preset": "kpi" } },
    "ll":     { "kind": "calculated", "label": "Resultado Líquido", "formula": "[EBITDA] + [Resultado Financeiro]",         "style": { "preset": "total" } },
    "mg":     { "kind": "calculated", "label": "Margem líquida %",  "formula": "[Resultado Líquido] / [Receita Líquida]",
                "style": { "preset": "normal", "italic": true, "format": { "type": "percent", "decimals": 1, "negative": "minus" } } }
  }
}
```

- Linhas que vêm dos dados usam o id `n:<nome do grupo>` (ou `n:<grupo> › <conta>` em níveis abaixo).
- Linhas criadas são `"kind": "calculated"` e referenciam outras pelo nome entre colchetes.
- Estilos disponíveis: `normal`, `subtotal`, `kpi`, `total`, `section`.

### Estilo da linha vindo do modelo (opcional)

Em vez de definir o estilo no spec, dá para mandar uma medida de texto no campo **Estilo da linha**:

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

## Instalação

### Usar o visual pronto
Baixe **[tablethr-latest.pbiviz](https://github.com/thalisreboucas/tablethr/raw/main/dist/tablethr-latest.pbiviz)** (versão <!-- versao -->1.97<!-- /versao -->) e importe no Power BI (**… → Importar um visual de um arquivo**).

O link aponta sempre para `dist/tablethr-latest.pbiviz`, que o `npm run package` atualiza a cada versão. A pasta `dist/` também guarda os dois pacotes anteriores com o número da versão no nome.

### Compilar a partir do código

Pré-requisitos: Node.js 18+ e `powerbi-visuals-tools`.

```bash
git clone https://github.com/thalisreboucas/tablethr.git
cd tablethr
npm install
npm run package     # gera dist/*.pbiviz e atualiza dist/tablethr-latest.pbiviz
```

Para desenvolver com o Power BI Service em modo desenvolvedor:

```bash
npm start           # pbiviz start (https://localhost:8080)
```

### Testes

```bash
npm test            # testes do motor (fórmulas, períodos, totais, exportação)
```

Há também uma suíte de usabilidade que roda o visual num Chrome sem tela com um Power BI simulado: veja [`tests/usabilidade/LEIAME.md`](tests/usabilidade/LEIAME.md).

## Estrutura do projeto

```
src/
├── visual.ts              # ponto de entrada do visual (Power BI)
├── settings.ts            # painel de formatação
├── components/            # React: grade financeira, Studio, Matriz, gráficos, exportação
├── engine/                # motor: fórmulas, períodos, totais, spec, modelo da tabela
├── export/                # Excel (.xlsx), PDF e zip
└── types/                 # tipos do spec e do modelo
style/visual.less          # estilos
capabilities.json          # campos e objetos do visual
examples/                  # dados e spec de exemplo
tests/                     # testes do motor e de usabilidade
```

## Campos do visual

| Campo | Tipo | Uso |
|---|---|---|
| Linhas | Agrupamento (até 10 níveis) | Grupo › Subgrupo › Conta |
| Colunas de detalhe | Agrupamento | Lista de lançamentos (documento, histórico, data) |
| Data (Ano › Mês) / Colunas | Agrupamento (até 4 níveis) | Período ou outra categoria |
| Valores | Medida (até 30) | Valores da tabela |
| Estilo da linha | Medida de texto | `normal`, `subtotal`, `kpi`, `total` ou `section` |

## Autor

**Thalis Rebouças** — [thalisreboucasdeoliveira@gmail.com](mailto:thalisreboucasdeoliveira@gmail.com)

## Licença

MIT
