# Blueprint — Modelo de Dados

Versão em markdown do [Blueprint Financeiro](https://claude.ai/code/artifact/f5339da9-c43d-4928-87b3-7c33899e3011) (artifact vivo, com mais contexto visual). Este arquivo é a referência que fica versionada junto do código — atualize os dois quando o modelo mudar.

Fontes originais: planilhas Google Sheets "ORÇAMENTO — PESSOAL - 2026", "PLANEJAMENTO - PESSOAL" e "PLANEJAMENTO - 2026" (Projetos).

## Decisões de arquitetura fixadas

- **Entrega**: PWA (não app nativo — evita taxa da App Store e expiração de build sem conta paga)
- **Tudo self-hosted no Digital Ocean do Luiz** — sem serviço externo pago por padrão. Único serviço externo aceito: **Pluggy** (Open Finance), porque não existe alternativa self-hosted pra ler dados bancários — e mesmo assim, arquitetado como camada plugável (nunca dependência única, sempre com fallback manual)
- **Ordem de construção**: estrutura → backend/mecânica → UI por último (Luiz é designer e quer explorar a interface com calma, sabendo exatamente o que cada tela precisa suportar)
- **Stack**: Node.js + Express + Prisma + SQLite (backend), React/Vite PWA (frontend)
- **Local do projeto**: `~/Desktop/Work/CLAUDE/Financial-Hub` (é aqui que Luiz pediu desde o início). Em 20/08 esse local tinha travado com `EPERM: operation not permitted` em qualquer `npm`/`node` — não era ACL nem pasta corrompida, era o **Full Disk Access do macOS nunca concedido pro terminal** (Ajustes → Privacidade e Segurança → Arquivos e Pastas/Acesso Total ao Disco): sem isso, `stat`/`cd` funcionam mas `ls`/`cp`/abrir arquivo em Desktop/Downloads/Documents são bloqueados — sintoma idêntico a permissão de Unix quebrada, causa raiz totalmente diferente. Resolvido em 24/08 (Luiz concedeu a permissão); o projeto foi temporariamente clonado em `~/Desktop/Financial-Hub` como contorno enquanto isso não se resolvia — **esse clone antigo pode ser apagado**, tudo que importava (código + banco) já foi trazido de volta pra cá.

## Módulo 1 — Financeiro Pessoal

### Transaction
A tabela central — todo dinheiro que entra ou sai.

| Campo | Tipo | Nota |
|---|---|---|
| id | uuid | |
| date | date | |
| type | enum | income \| expense |
| description | text | |
| category_id | → Category | |
| amount | decimal | |
| recurrence_id | → Recurrence \| null | |
| source | enum | manual \| pluggy \| ofx_import |
| external_id | text \| null | evita duplicar import |
| broker_id | → Broker \| null | de qual instituição veio |
| is_transfer | bool | true = não conta como gasto/receita real (fatura de cartão, empréstimo concedido/reembolsado) |
| tax_payment_id | → TaxPayment \| null | |
| project_receipt_id | → ProjectReceipt \| null | |
| supplier_payment_id | → SupplierPayment \| null | |
| loan_receivable_id | → LoanReceivable \| null | |

### Recurrence
Resolve parcela e assinatura sem duplicar linha manualmente todo mês. Reaproveitada também por `Project` (cliente fixo tipo retainer).

| Campo | Tipo | Nota |
|---|---|---|
| id | uuid | |
| frequency | enum | monthly |
| installments | int \| null | null = recorrente sem fim |
| start_date | date | |

### Category
Suporta subcategoria (aponta pra si mesma) e uma tag pessoal/trabalho.

| Campo | Tipo | Nota |
|---|---|---|
| id | uuid | |
| name | text | |
| parent_id | → Category \| null | null = categoria-mãe |
| type | enum | income \| expense |
| essential | bool | só expense |
| usage | enum \| null | pessoal \| trabalho |

**Lista final de categorias (expense):**
- **Moradia**: Aluguel, Luz, Gás, Água
- **Assinaturas Digitais**: Adobe·trabalho, Figma·trabalho, Apple·pessoal, Gmail·trabalho, Servidor·trabalho, Domínio·trabalho
- **Transporte**: Uber, 99, Táxi, Locação de Carro
- **Gastos Médicos**: Plano, Farmácia, Consultas, Exames
- **Compras** (sem subcategoria — Luiz não usa "Roupas" vs "Shopping" na prática)
- **Salões**: Barbeiro, Manicure
- **Viagens**: Hospedagem, Passeios
- **Gastos Jurídicos**: Documentos, Cartas, Justiça
- **Equipamentos**: Home, Câmera, Notebook·trabalho, Usina Solar (parcelada no cartão)
- **DAS**, **INSS**, **Contador** (separadas — antes eram uma única "Imposto-Contador")
- **Lazer** (Games, Cinema, etc.) — ainda **em aberto**, Luiz não decidiu se consolida

**Income**: uma categoria por `Client` do módulo Projetos (ver Ponte entre módulos).

### BudgetTarget / DailySpendGoal

```
BudgetTarget: category_id, month, year, planned_amount   (o "Realizado" é SUM(Transaction), nunca digitado)
DailySpendGoal: amount                                    (hoje R$150/dia)
```

### Debt / DebtInstallment
Dinheiro que **Luiz deve** (empréstimo do Tio João — 24x R$2.918,70).

```
Debt: creditor, installment_amount, installment_count, start_date
DebtInstallment: debt_id, due_date, paid (bool), paid_amount
```

### LoanReceivable / LoanReceivableRepayment
Espelho do Debt — dinheiro que **devem a Luiz** (emprestou pro tio e pra irmã). Ambas as pontas (emprestar e reembolsar) são `Transaction.is_transfer = true`.

```
LoanReceivable: borrower, principal_amount, loan_date
LoanReceivableRepayment: loan_receivable_id, amount, payment_date
```

### Broker
Qualquer instituição conectada — banco ou corretora. Usada tanto por `Transaction` quanto por `PositionSnapshot`.

| Campo | Tipo | Nota |
|---|---|---|
| id | uuid | |
| name | text | BTG, C6, Caixa, 99, Phantom, Nomad, Mercado Pago, Sofisa, Wise, INCO |
| scope | enum[] | transactions \| credit_card \| investments |
| data_source | enum | pluggy \| manual_statement \| onchain_query |
| pluggy_connector_id | text \| null | |
| onchain_address | text \| null | endereço público (Phantom) |
| last_synced_at | datetime | |

**Conexão via Pluggy — status real (sincronizado em 24/08/2026):**
Luiz já tinha os 4 bancos conectados direto no app pessoal "Meu Pluggy" antes de existir a tela `/configuracoes` — os `itemId` foram registrados manualmente nos `Broker` e sincronizados via `POST /api/brokers/:id/sync`. Resultado real (`PositionSnapshot` gravados):
- **BTG** → 58 posições sincronizadas.
- **Sofisa** → 81 posições sincronizadas. **Corrige o teste manual de 20/08**, que tinha concluído "investimento não veio" — na verdade veio, só não tinha sido sincronizado pelo pipeline ainda.
- **C6** → 1 posição.
- **99** → 0 posições (sem produto de investimento nessa conta, como já era esperado pra esse tipo de conta).
- Todos os 4 vieram com `connector.name = "MeuPluggy"` na resposta da Pluggy (é o conector genérico do app pessoal, não o nome do banco) — por isso o `Broker.name` usa o apelido real (BTG/C6/99/Sofisa) informado por Luiz, não o que a API devolve.

A tela **Conexões** (`/configuracoes`, widget `pluggy-connect-sdk`) existe pra **daqui pra frente**: reconectar (MFA vencido) ou conectar um banco novo sem precisar desse processo manual — login bancário sempre dentro do iframe da Pluggy, nunca passa pelo nosso backend.
- Mercado Pago → Pluggy confirma que **não** suporta investimentos (só conta) — resta como possível fonte de transação, não de patrimônio.
- Nomad, Wise, INCO → extrato manual (sem conector na Pluggy).
- Phantom → consulta direta na blockchain Solana via endereço público (não é Pluggy) — ainda não implementado.

### Security / PositionSnapshot / WealthGoal / WealthGoalYearly

```
Security: name, ticker, type (FII|Ação|Renda Fixa|Cripto|Moeda|Fundo), sector, target_allocation_pct, target_dividend_yield
PositionSnapshot: broker_id, security_id, month, year, invested_amount, market_value, dividends
WealthGoal: target_amount                                          (singleton — só o valor alvo do "1º milhão")
WealthGoalYearly: year, savings_target, annual_return_assumption_pct (uma linha por ano — espelha a aba "Primeira Milha(o)" da planilha)
```
`WealthGoal` era originalmente uma taxa/aporte único valendo pra sempre; virou `WealthGoalYearly` (24/08/2026) porque na planilha real cada ano tinha sua própria meta de aporte — ano sem linha configurada extrapola a última (ver fórmula abaixo).

### CategorizationRule
Pré-populada com o padrão real da planilha (~1.170 linhas já categorizadas).

```
CategorizationRule: pattern (ex: "uber"), category_id, confidence
```

## Módulo 2 — Projetos & Freelance

### Client / Project

```
Client: name

Project:
  client_id, name, start_date, end_date, contract_value,
  has_invoice (NF), installment_count,
  status: em_andamento | pausado | finalizado | cancelado,
  recurrence_id → Recurrence | null   (cliente fixo tipo retainer, ex: "Cliente → Rental - {Mês}")
```

**Cortado do modelo original**: divisão Prolabore/Caixa — Luiz confirmou que nunca usou, todo líquido vira dinheiro pessoal.

### ProjectReceipt (o ledger real de recebimento)

```
ProjectReceipt: project_id, installment_number, amount (valor cheio, sem desconto), payment_date
```

### TaxPayment (DAS)
Corrige a % fixa (6%) que a planilha assumia — na real é variável, calculada sobre o total faturado no mês, paga no dia 20 do mês seguinte.

```
TaxPayment: competence_month, total_revenue (= SUM(ProjectReceipt) por data de recebimento — ⚠️ assunção a confirmar, ver Pendências), amount_paid, effective_rate (calculada), payment_date
```

### Supplier / ProjectSupplierCost / SupplierPayment

```
Supplier: name
ProjectSupplierCost: project_id, supplier_id, agreed_amount, installment_count
SupplierPayment: project_supplier_cost_id, installment_number, amount, payment_date
```

## Ponte entre os módulos

| Evento em Projetos | Vira em Financeiro Pessoal | Categoria |
|---|---|---|
| ProjectReceipt | Transaction income, valor cheio | nome do Client |
| TaxPayment (DAS) | Transaction expense | DAS |
| SupplierPayment | Transaction expense | (do fornecedor) |

O DAS mantém a data real do pagamento (ex: agosto) mas carrega `tax_payment_id`, que aponta pro `TaxPayment` com `competence_month` correto (ex: julho) — o overview mostra "DAS — referente a julho" sem bagunçar a data real do gasto.

## Status de implementação

Log vivo do que já está de pé, pra não perder o fio conforme o projeto cresce — atualizar sempre que uma rota ou tela nova entrar no ar.

### Backend (rotas reais, sem mock)

| Rota | O que faz |
|---|---|
| `GET/POST /api/transactions` | lista/cria lançamento |
| `GET /api/categories` | árvore categoria-mãe + subcategorias |
| `GET /api/budget-summary?month&year` | orçamento total do mês + por categoria, comparado com o mês anterior; meta diária + gasto real dos últimos 14 dias |
| `GET /api/wealth-overview` | patrimônio total, evolução (12 meses), alocação por tipo de ativo, destaques do mês (maior variação % por security), aportes/proventos do mês, e a projeção do 1º milhão |
| `GET /api/projects-summary?year` | recebido no mês/ano, imposto pago, a receber, recebido por mês (série), receita por cliente, projetos ativos |
| `GET /api/brokers`, `POST /api/brokers/:id/sync` | lista corretoras/bancos conectados; sync puxa `/investments` da Pluggy e grava `PositionSnapshot` |
| `POST /api/pluggy/connect-token` | gera o token do widget (com ou sem `itemId`, pra conectar novo ou reautenticar) |
| `POST /api/pluggy/link-broker` | grava/atualiza o `Broker` quando o widget retorna sucesso |
| `GET/PUT /api/wealth-goal` | lê/define o valor alvo geral (singleton) |
| `PUT/DELETE /api/wealth-goal/yearly/:year` | cria/atualiza/remove a meta (aporte + retorno assumido) de um ano específico |

Todas calculam em cima do banco (Prisma/SQLite) — nenhum número fixo no código. Com o banco vazio, cada rota devolve zero/vazio de propósito (não é bug), e o Dashboard mostra estado vazio explicando o que falta (ex: "sincronize uma corretora").

### Fórmula da projeção "Primeira Milhão" (`services/wealthProjection.ts`, usada por `wealth-overview` → `projection`/`yearlyBreakdown`)

Simulação mês a mês (não fórmula fechada — mais fácil de auditar e de trocar premissa depois), usando a meta **do ano correspondente** a cada mês simulado — não uma taxa única pra sempre:

```
pra cada mês simulado, a partir de hoje:
  linha = WealthGoalYearly do ano daquele mês, OU a última configurada se aquele ano não tiver linha (extrapolação, sinalizada)
  taxa_mensal = (1 + linha.annual_return_assumption_pct/100) ^ (1/12) - 1
  aporte_mensal = linha.savings_target / 12
  saldo = saldo * (1 + taxa_mensal) + aporte_mensal
repete até saldo >= WealthGoal.target_amount (teto de segurança: 600 meses / 50 anos)
```
Devolve `{monthsToGoal, projectedDate, usedExtrapolation}` + `yearlyBreakdown` (tabela ano a ano: saldo inicial, aporte, saldo final — a versão "explícita" que fica na página de Patrimônio). Se estourar o teto, ou se não houver nenhum `WealthGoalYearly` configurado, mostra que a meta não é alcançável nas premissas atuais em vez de inventar uma data.

### Frontend

- `Dashboard.tsx` — 100% ligado nas rotas acima, zero `MOCK_*`. Card **Primeira Milhão** (resumo: % + data projetada, link "Ver tudo" pra Patrimônio); **Orçamento do mês** com total consolidado antes do detalhe por categoria.
- `Patrimonio.tsx` (rota `/patrimonio`, antes placeholder) — página real: evolução, **alocação de investimentos** (pizza por tipo de ativo), destaques do mês, e a seção **Primeira Milhão** completa (formulário de meta geral + tabela de metas por ano, editável, com adicionar/remover + tabela da projeção ano a ano).
  - **Uma box por tipo de ativo** (25/08) — cada tipo (Renda Fixa, FII, Ação, Fundo, Cripto) ou corretora `standalone` (Nomad) vira seu próprio card. "Por corretora" continua pizza (poucas fatias, funciona bem). "**Por ativo**": `RankedBarList` (barra horizontal ranqueada, top 8 + "Outros") pra a maioria; **Ação e FII usam `VerticalBarChart`** (barra vertical 100% da largura, maior barra destacada com gradiente do accent + rótulo em pill preto, até 12 itens + "Outros") — pizza/barra horizontal ficava ilegível com 15-25 posições. Fonte: `GET /api/positions` (agrupa por tipo, mesma regra de "posição ativa" de `wealth-overview`).
  - **Evolução por corretora** — quando o grupo só tem 1 corretora (Moeda→Nomad, Cripto→Phantom, Fundo→o fundo da BTG), não tem o que comparar por corretora/ativo, mas mostra a evolução mensal daquela corretora (`SmoothLineChart`, via `GET /api/positions/history?broker=`). Resolve concretamente "eu não invisto em Moeda, invisto na Nomad" — o gráfico já é por corretora, o tipo "Moeda" só existe pra classificar o ativo.
  - `assetLabel()` agrupa nomes tipo "CDB - BANCO SOFISA S.A." em "CDB" (corta no primeiro " - ") — sem isso a Sofisa sozinha gera 81 fatias/barras iguais.
  - `displayName()` só usa o `ticker` da Pluggy pra Ação/FII (é um ticker de verdade ali — PETR4, HGLG11); pra Renda Fixa/Fundo o "código" da Pluggy é um ISIN/CNPJ interno sem significado pra leitura, então usa o `name` completo.
  - Coluna "Cotas/qtd." na tabela — `PositionSnapshot.quantity`/`unitValue`, campos que a Pluggy manda (quantidade de cotas/ações + valor unitário) e que não estavam sendo guardados. `monthlyRatePct`/`annualRatePct` também foram adicionados ao schema mas vêm sempre `null` nesse tier de conta pessoal da Pluggy — não é bug, só não tem dado pra capturar ainda.

### Correções de classificação (25/08)

- **FII classificado como Ação**: a Pluggy manda FII (HGLG11, MXRF11, KNRI11, etc.) como `type: EQUITY` igual ação comum, sem `subtype: REAL_ESTATE_FUND` — `mapSecurityType()` agora reconhece por uma lista de prefixos de ticker conhecidos (`KNOWN_FII_PREFIXES`) antes de cair no type/subtype da Pluggy. 18 securities corrigidas retroativamente + `type` agora entra no `update` do upsert (não só no `create`), então um resync futuro corrige sozinho se a lista de prefixos crescer.
- **Mercado Pago removido** — Luiz não usa mais, broker + snapshots apagados do banco.
- **"EMERGENCIA" (99, Sofisa, Wise) renomeado pra "CDB - Liquidez Diária"** — é conceitualmente sempre um CDB de liquidez diária (confirmado por Luiz), em qualquer corretora; sem o prefixo "CDB - " cada um aparecia como fatia própria em vez de somar no grupo CDB do `assetLabel()`.
- `Conexoes.tsx` (rota `/configuracoes`) — widget da Pluggy embutido, lista de bancos conectados com Sincronizar/Reconectar.
- `CardHeader` (`components/CardHeader.tsx`) e `currency()` (`lib/format.ts`) viraram compartilhados — `Dashboard.module.css` virou `styles/cards.module.css`, o "kit de card" que qualquer página nova (Orçamento, Projetos) reaproveita em vez de duplicar.
- **Botão de adicionar (+)**: não existe mais como FAB global do shell — só aparece dentro de Orçamento/Patrimônio/Projetos, e cada página decide o que "adicionar" significa nela (sem tela de escolher tipo primeiro). Em Patrimônio, abre `POST /api/positions` — lançamento manual, só faz sentido pra corretora sem sync automático (Nomad, Wise, Phantom...); banco conectado recebe o aporte sozinho no sync, nunca precisa ser digitado.

### Nomad real (25/08) — extrato substitui estimativa da planilha

Luiz mandou o extrato oficial da Nomad (PDF, julho/2026). A posição "USD" agregada (estimativa do histórico manual) virou 4 posições reais e conferidas contra o documento:
- **NVIDIA CORP. 1.55%, 06/15/2028** (bond) — Renda Fixa
- **BRAZIL (FEDERATIVE REPUBLIC) 6.25%, 03/18/2031** (bond soberano) — Renda Fixa
- **ISHARES TR CORE 30 70 ETF** (ticker AOK) — Fundo
- **FDIC Insured Deposit** (caixa) — Moeda

Total conferido: US$ 7.675,52 bate exato com o "Total Net Worth" do extrato. `investedAmount` foi setado igual ao `marketValue` pra cada um — o extrato não traz preço de aquisição (é um resumo de posição, não nota de corretagem), então não tem como saber o ganho/perda real; assumir isso seria inventar número. Se Luiz mandar as notas de compra depois, dá pra corrigir.

### Phantom on-chain real (25/08, ampliado no mesmo dia)

`services/solana.ts` — consulta pública na blockchain Solana (RPC `api.mainnet-beta.solana.com`, sem chave), só com o endereço público da carteira (nunca a seed phrase). `Broker.dataSource = "onchain_query"` + `onchainAddress` preenchidos pro Phantom; `POST /api/brokers/:id/sync` já sabe rotear pra Pluggy ou on-chain de acordo com o `dataSource`.
- **SOL nativo + tokens SPL** (`getTokenAccountsByOwner`) — cobre a carteira inteira, não só SOL. Cada token achado é precificado via CoinGecko (`simple/token_price/solana` pelo endereço do contrato) e nomeado via `coins/solana/contract/{mint}`; token sem preço no CoinGecko (memecoin muito nova, sem liquidez) é **ignorado, não vira posição com valor 0 fake** — o sync devolve `tokensUnpriced` pra saber quantos ficaram de fora.
- Preço do SOL em BRL via CoinGecko (`simple/price`, público, sem chave).
- `investedAmount`: a blockchain não guarda preço de compra — herda o valor do snapshot anterior (mantém uma base de custo), ou usa o valor de mercado na primeira vez (equivale a "ainda não sei o ganho/perda", não inventa um número).
- A posição estimada antiga da planilha (R$1.258,11) foi substituída pelo saldo real (R$5,06 — SOL R$1,74 + um token SPL real, "Lux Token", R$3,32 — bem menos do que a estimativa manual supunha).

### Corretora "standalone" — Nomad vira sua própria box (25/08)

`Broker.standalone` (bool) — corretora marcada assim não entra no agrupamento por tipo de ativo em `/api/positions`; vira sua própria box, com TODAS as posições dela juntas não importa o tipo. Motivo: Nomad tem bond (Renda Fixa) e ETF (Fundo) — Luiz não pensa nisso como "duas gavetas diferentes", é uma carteira só, numa corretora só. `positions.ts` decide a chave de agrupamento por `broker.standalone ? broker.name : security.type` e marca `isBroker: true` na resposta pro frontend saber que aquele "type" ali é na verdade um nome de corretora (troca o ícone pra `Landmark`, não mostra pizza "por corretora" — só tem uma mesmo). Hoje só a Nomad tem essa flag.

### `services/activePositions.ts` — a fonte única de verdade pra "o que está ativo agora"

Usado por `wealth-overview` e por `positions` — nunca duplicar essa lógica. Resolve dois problemas reais que apareceram construindo "Todas as posições" (24/08/2026):

1. **Corretora sem sync recente**: se o snapshot mais novo de um broker tem mais de 2 meses, ele para de contar (senão uma corretora encerrada há anos, tipo XP Investimento parada desde 2022, ficaria pra sempre como "posição atual").
2. **Broker que migrou de planilha manual pra fonte automática** — Pluggy (BTG, C6, 99, Sofisa) ou on-chain (Phantom): o histórico manual agregava por categoria ("AÇÕES"/"CRYPTO" numa linha só) e a fonte automática reporta cada ativo individual (ou o saldo real da blockchain) — são o MESMO dinheiro, não dois. A partir do mês em que a fonte automática daquele broker começou (não retroativo — o histórico anterior continua manual normalmente), os `Security` com id `MANUAL:*` daquele broker somem do cálculo. Qualquer id `pluggy:*` ou `onchain:*` conta como "fonte automática" pra essa regra.

Sem isso, o "Patrimônio total" oscilava entre contar tudo em dobro ou faltar corretora inteira. Valor real após Nomad (extrato) e Phantom (on-chain): **R$601.559,81**.

### Import do histórico real (24/08/2026)

A planilha "PLANEJAMENTO - PESSOAL" tem uma aba de investimentos **por ano, de 2017 a 2026** (nomes de aba enganosos: "INVESTIMENTO 18" cobre set/2017–dez/2018, o número é o ano de fechamento, não o único ano dentro). Processo:

- Script único em `tmp-import/` (gitignored — tem a planilha real + `node_modules`, nunca commitar): `parse.js` lê o `.xlsx` (biblioteca `xlsx`) e reconstrói cada mês; `seed.js` grava no banco via Prisma, parando antes de agosto/2026 (dali em diante é a Pluggy que manda, nunca sobrescrever).
- Formato mudou ao longo dos anos (cabeçalho de mês por serial de data vs. texto "DD - MÊS(- ANO)"; rótulo de subtotal "PARCIAL" vs "TOTAL"). O parser cobre os dois, com inferência de ano por sequência (mês que "volta" pro início = virou o ano) quando a linha não tem ano explícito — e **desconfia de ano explícito que contradiz a sequência**: achou e corrigiu 2 erros de digitação reais na própria planilha (linhas que diziam "JANEIRO - 2021" e "JANEIRO - 2023" logo depois de Dezembro do mesmo ano, quando deveriam ser o ano seguinte).
- Resultado: **1316 `PositionSnapshot`** gravados, 18 `Broker` (incluindo corretoras extintas: XP Investimento, Easynvest/NuInvest, Nexoos, Monetus, PicPay, Órama, Binance, Inco), 75 `Security`.
- **Limitação conhecida, não contornável**: Nomad em 2022-2024 guarda "valor investido" em USD cru mas "valor líquido" já convertido pra BRL, sem a cotação usada ter sido salva em lugar nenhum — não dá pra reconstruir a taxa sem chutar. Essas 32 linhas foram puladas (não gravadas como zero nem estimadas).
- **Efeito colateral que forçou uma correção de verdade**: o histórico manual agregava por categoria ("AÇÕES" numa linha só); a Pluggy reporta cada ativo individual (BTG sozinho tem 58 posições). Isso quebrava a fórmula de "aporte do mês" (comparava por `securityId`, que muda de identidade entre as duas fontes) — corrigido trocando pra comparar **totais do período**, não posição por posição (ver `wealth.ts`). Efeito prático: o mês de transição (jul→ago/2026) mistura estimativa manual com dado exato da Pluggy, então o número daquele mês específico pode não bater 100%; setembro/2026 em diante já é Pluggy-vs-Pluggy, exato.

### Refinamentos de Patrimônio (25/08, segunda rodada) — espaçamento, hover genérico, USD, gráfico de barra

- **`components/HoverCard.tsx`** — o popup de detalhe (antes só `AssetHoverDetails` embutido em `Patrimonio.tsx`) virou componente genérico reutilizável. `groupByKey()` agora carrega `breakdown` (a subdivisão por corretora/ativo dentro de cada bucket agrupado) e `RankedBarList`/`VerticalBarChart` mostram esse detalhe no hover quando o bucket junta mais de uma posição (ex: passar o mouse em "CDB" na Renda Fixa mostra C6/Sofisa/BTG/99/WISE e o valor de cada um). Ver regra em `docs/design-system.md`.
- **Espaçamento**: `marginTop` condicional (`0` quando o bloco anterior não renderiza) trocado por `var(--space-5)` fixo entre todo bloco de gráfico dentro de uma box de tipo de ativo; `.chartLabel` (rótulo do gráfico) ganhou mais vão até o conteúdo (`--space-3` → `--space-4`). Motivo: Luiz apontou que os gráficos estavam "colados" nos títulos/blocos anteriores e cobrou que o design system regesse espaçamento também, não só cor/forma — regra documentada em `design-system.md` pra não regredir.
- **`VerticalBarChart`**: `max` padrão subiu de 12 pra 20 — com 15 ações e 10 FIIs reais, agora mostra todo mundo sem truncar em "Outros" (a barra estreita sozinha via `flex:1`, sobra espaço de sobra pra mais colunas).
- **Nomad em USD**: `PositionSnapshot.fxRateToBRL` (já existia, não era exposto) agora vai na API de `/positions`; a tabela mostra `US$ X` embaixo do `R$ Y` pra toda posição em moeda estrangeira, calculado on-the-fly (`marketValue / fxRateToBRL`) — nunca duplicou o dado em outra escala no banco.
- **"FDIC Insured Deposit"** (a posição de caixa não-investido no extrato Nomad) ganhou `Security.issuer` explicando o que é ("saldo em caixa não investido, protegido pelo seguro federal dos EUA até US$250 mil por banco") — aparece sozinho no hover existente, sem precisar de caso especial na UI.
- **Investigação de cripto (Phantom)**: Luiz reportou BTC "faltando" e um token "token.com" a US$69. Reconsulta on-chain (`getTokenAccountsByOwner`, programa antigo **e** Token-2022) confirmou que a carteira Solana informada só tem SOL + Lux Token — nada mais. BTC não é um ativo Solana (endereço Bitcoin tem formato próprio) — a Phantom é multi-chain e guarda cada rede num endereço separado dentro da mesma carteira. Luiz mandou os 3 endereços que faltavam (Bitcoin, e um endereço EVM usado tanto em Ethereum quanto em Base) — depois de sincronizar de verdade, "token.com" **não era o preço, era o valor total da posição**: 261.734,12 TOKEN na Base ≈ US$69,31 — bate exatamente com o que ele falou.

### Bitcoin + EVM (Ethereum/Base) on-chain (25/08, mesmo dia da investigação acima)

Generalizou o sync on-chain (antes só Solana) pra mais 3 redes, todas só com endereço público:
- `Broker.chain` (novo campo: `solana | bitcoin | ethereum | base`) — 1 broker por rede, mesmo repetindo o endereço quando é EVM (Ethereum e Base usam o mesmo formato de endereço, mas saldo/token são consultados em cada rede separadamente).
- `services/bitcoin.ts` — saldo via Blockstream (API pública, sem chave), preço via CoinGecko.
- `services/evm.ts` — saldo nativo (ETH, inclusive na Base — é o gas token de lá também) via RPC público (`ethereum.publicnode.com` / `mainnet.base.org`); descoberta de token ERC-20 via Blockscout (indexador aberto, sem chave). **Ressalva real**: o Blockscout da Base ficou fora do ar (erro 500) bem na hora de configurar isso — pra não sumir com um holding real só porque o indexador está instável, o sync sempre reconfere direto por RPC (`balanceOf`) qualquer contrato que já apareceu antes num sync anterior daquele broker (`getEvmTokenBalanceDirect`), independente do Blockscout estar de pé. `discoveryFailed: true` no retorno avisa quando a descoberta automática de token NOVO não rodou (não pretende ter certeza de que não tem mais nada).
- `services/onchainSync.ts` — novo orquestrador único: `syncOnchainWallet(brokerId)` lê `broker.chain` e roteia pra Solana/Bitcoin/Ethereum/Base, com o upsert de posição compartilhado entre as 4. `solana.ts` ficou só com as funções de consulta pura (a orquestração saiu de lá).
- Resultado real: Bitcoin 0,00292686 BTC (~R$1.188), Ethereum mainnet zerado (endereço sem uso lá), Base com 0,0004 ETH + **261.734,12 Token.com** (pré-registrado manualmente via `balanceOf` direto na primeira vez, já que o Blockscout da Base estava fora do ar — dali em diante o sync já reconfere sozinho). Cripto total: de R$5,06 pra **R$1.555,66**.

### Auditoria de dado e upload de extrato (25/08, terceira rodada) — 3 bugs reais achados

Luiz pediu pra revisar tudo e sincronizar de novo "sem divergência". Achados reais, não cosméticos:

1. **"Destaques do mês" sempre +0,0%**: comparava por `securityId` entre mês atual e anterior — quebra exatamente no mês em que um broker migra de estimativa manual pra Pluggy (BTG fez isso agora em agosto: `MANUAL:BTG:AÇÕES` → 58 `pluggy:<uuid>` diferentes, zero em comum). As 58 posições reais do BTG sumiam da comparação (sem par no mês anterior), sobrando só CDB estável e Nomad sem atualização — daí o "tudo empatado". Fix: só entra na comparação quem tem snapshot **datado do mês corrente de verdade** (não carregado do mês passado por `activeSnapshotsAsOf`); sem par válido, não aparece como destaque (não inventa 0%). Resultado agora: lista vazia com "Sem histórico suficiente pra comparar" — honesto, vai se popular sozinho a partir de setembro (primeiro mês Pluggy-vs-Pluggy de verdade).
2. **Dashboard e Patrimônio com número diferente pro mesmo dado**: `/api/wealth-overview` agrupava alocação por `security.type` puro; `/api/positions` agrupava por corretora quando `standalone` (regra da Nomad). Resultado: Dashboard mostrava "Renda Fixa R$302k"/"Fundo R$49k" (Nomad espalhada), Patrimônio mostrava R$292k/R$20k (Nomad separada) — total batia, categoria não. Fix: mesmo agrupamento nos dois endpoints.
3. **CDB de liquidez diária de conta digital não sincroniza via Pluggy** — `GET /investments` sempre voltava vazio pra 99 (nunca teve um `pluggy:*`, sempre foi estimativa manual congelada). Causa raiz: a Pluggy não modela isso como Investment — é um campo da própria conta bancária, `GET /accounts` → `bankData.automaticallyInvestedBalance`. 99 estava com R$6.412,99 parado desde julho; valor real agora: **R$2.516,16**. Bônus: o mesmo campo existia pra uma conta específica do BTG (R$326,83) nunca capturada antes. `syncBrokerInvestments` agora busca as duas fontes (`/investments` + `/accounts`) sempre.

**Upload de extrato Nomad**: como a Nomad não tem API (é PDF mensal), a box dela ganhou um botão "Atualizar por extrato" (`components/StatementUploadModal.tsx`). Fluxo em 2 passos, nunca grava direto:
- `POST /brokers/:id/statement-preview` (multipart) — extrai texto do PDF (`pdf-parse`) e roda um parser específico do formato Nomad/Apex Clearing (`services/nomadStatement.ts`, testado contra o extrato real de julho — bate exato: 3 posições + FDIC, soma confere com "Securities Valuation" do próprio documento). Devolve uma prévia, nada é gravado ainda.
- Tela de revisão (editável: tipo do ativo, quantidade, preço, valor) — layout de extrato mudar não corrompe dado, na pior das hipóteses a extração erra um campo e fica visível pra corrigir.
- `POST /brokers/:id/statement-confirm` — grava só depois de revisado. `investedAmount` herda do snapshot anterior (mesma regra do sync on-chain — extrato de posição não traz preço de compra). Câmbio USD/BRL usado é o **do dia de fechamento do extrato** (`getUsdToBrlRateOnDate`, API AwesomeAPI histórica), nunca o de hoje — um extrato de julho não pode ser recotado com dólar de agosto.
- Segurança de re-upload: `Security.id` é `MANUAL:NOMAD:<CUSIP>` (identificador do título, estável entre extratos) em vez de nome — subir o mesmo mês duas vezes atualiza, nunca duplica. As 3 posições que tinham sido gravadas com id por nome (`NVIDIA_BOND` etc.) foram migradas pro esquema novo.

**USD nos totais** (Nomad e Cripto, pedido explícito): `GET /api/fx-rate` novo (cotação atual, só pra exibição) — Cripto usa essa cotação corrente pra mostrar US$ ao lado do R$ em cada posição e no total da box; Nomad usa a taxa já gravada por posição (mais precisa, é a taxa real de quando cada posição foi registrada) tanto por linha quanto no total da box.

### Rentabilidade real via planilha + ajustes de tabela/gráfico (25/08, quarta rodada)

**Causa raiz do "investido = atual" em Ação/FII**: confirmado — a Pluggy não manda `amountOriginal`/`amount` pra investimento tipo EQUITY (só pra Renda Fixa), então o sync caía no fallback `balance` pros dois campos. Sem custo de aquisição real disponível pela API, usamos a planilha "PLANEJAMENTO - PESSOAL.xlsx" (abas `Ações`/`FIIs`, bloco "agosto / 26", coluna "Valor Aplicado") como fonte — é onde o Luiz mantém o controle manual de quanto realmente aportou por ativo.

- **FII**: 9 tickers, todos batem 1:1 por ticker exato (HGLG11, KNRI11, VISC11, MXRF11, HGRE11, XPLG11, KNCR11, ALZR11, HTMX11) — aplicado sem ressalva.
- **Ação**: 12 de 15 posições batem por ticker (PETR4, ITUB4, VALE3, BBSE3, CXSE3, EQTL3, GGBR4, CPFE3, VBBR3, CMIG4, DIRR3 exatos; JBSS32↔JBSS3 da planilha assumido como a mesma JBS, provável mudança de notação de classe — aplicado com essa ressalva). **3 ficaram de fora, propositalmente**: AXIA3 (R$9.325,80) e AXIA7 (R$1.600,53) — a planilha só rastreia uma linha "AXIA6" (outra classe/série do mesmo papel, valor não bate com a soma das duas), e CPLE3 (R$3.599,18) — a planilha rastreia "CPLE6". Ticker com sufixo diferente (3/6/7) é uma classe de ação distinta na B3, não necessariamente a mesma posição — Investido continua igual ao Atual (rentabilidade 0%) até o Luiz confirmar o mapeamento certo.
- **Nomad**: a planilha só rastreia um valor agregado da carteira inteira (aba `INVESTIMENTO26`, bloco "AGOSTO", linha NOMAD: US$7.068,13 investido). Sem detalhamento por bond/ETF, distribuído **proporcionalmente pelo peso atual em USD** de cada uma das 4 posições (ex: o ETF é 73,7% do valor atual, herda 73,7% do investido). Resultado: todas as 4 posições mostram a mesma rentabilidade (8,6%) — é consequência do método (uma única rentabilidade agregada dividida proporcionalmente), não 4 retornos calculados independentemente; fica documentado aqui pra não estranhar depois.
- **Cripto**: a mesma planilha tem uma linha "PHANTOM / CRYPTO" pra agosto (US$2.157,57 investido → US$257,14 atual) que **diverge muito** do valor real verificado on-chain hoje (R$1.559,42 ≈ US$307) — não foi aplicada. Reconstruir custo de aquisição real exigiria minerar o histórico de transações on-chain (data de cada compra/swap, por rede) pra buscar o preço histórico de cada uma via CoinGecko — viável em princípio, mas é um recurso novo (hoje só consultamos saldo atual, não histórico de transação), não construído ainda.

**Coluna "Rentab."** (`components/ReturnBadge.tsx`): mesmo padrão visual do `MonthDelta` (seta colorida indica direção, texto sempre neutro — regra do Design System) — reaproveita `MonthDelta.module.css`. Mostra "—" quando não há investido conhecido (0), nunca uma rentabilidade fingida.

**Tabela de posição**: "Cotas/qtd." e o preço unitário eram uma string só (`52318 × R$ 1,24`) — separados em duas colunas (`Cotas/qtd.` / `Preço unit.`).

**`VerticalBarChart`**: ordem invertida — antes maior à esquerda (ordenação decrescente usada direto pra desenhar), agora menor à esquerda → maior à direita. O destaque (gradiente + pill preto) segue o VALOR, não mais a posição no array, pra continuar marcando o maior onde quer que ele caia depois da inversão.

### Custo real de cripto via histórico on-chain (25/08, quinta rodada)

Luiz deu as datas de compra do Token.com (10, 12, 18, 19/02/2025) e disse que Ethereum e Solana também tiveram compra/venda nesse período. Em vez de pedir os valores de cada uma, mineramos direto da blockchain (mais preciso que depender de memória):

- **Token.com (Base)**: `getTransactionReceipt` + decodificação do log `Transfer` (topic `0xddf252ad...`) do contrato do token, pra cada transação da carteira em fev/2025 (o Blockscout não tinha esse token indexado — 0 resultados no endpoint de token-transfers — então fomos direto no RPC). Achamos **6 compras** (não 4 — 10/02 e 12/02 tiveram 2 cada), somando exatamente **261.734,12 TOKEN — bate com o saldo atual até a casa decimal**, confirmando que nunca vendeu nada dessa posição. Custo: 5 das 6 pernas exatas via USDC on-chain, 1 estimada pelo preço implícito da compra do mesmo dia (~3h de diferença). Convertido pra BRL usando a cotação USD/BRL **do dia de cada compra** (`getUsdToBrlRateOnDate`, já existia pro upload de extrato), não uma taxa única. Total investido: **R$11.206,05** (vs. R$356,83 hoje — rentabilidade real: **-96,8%**, uma queda de preço real de ~$0,0075→$0,00026 por token).
- **Solana**: histórico da carteira inteiro (32 transações) também 100% confinado a fev/2025, batendo com o que o Luiz falou. Achamos a compra de Lux Token, mas a segunda perna (a maior, +25.992 LUX) não teve uma variação de SOL nativo compatível com o valor — provavelmente passou por uma conta de SOL "wrapped" (WSOL) que não é capturada pela leitura simples de saldo nativo que fizemos. Como a posição vale R$3,32 hoje, não valeu o esforço de rastrear a rota completa — investedAmount ficou como estava (valor de mercado do primeiro sync).
- **Ethereum (mainnet)**: sem posição ativa hoje (saldo 0, confirmado antes) — não há o que aplicar custo, mesmo com compra/venda no passado; seria um dado de "posição encerrada", não uma tabela que a Patrimônio mostra hoje.
- **Bitcoin**: Luiz não deu data de compra — investedAmount continua como estava (herdado do primeiro sync), rentabilidade 0% até ele confirmar quando comprou.

**Bug real achado no meio do caminho**: um rate limit do CoinGecko durante um sync anterior fez `getTokenInfo`/`getEvmTokenInfo` caírem no fallback (nome = endereço do contrato cru) — e como o `security.upsert` sempre sobrescrevia `name`/`ticker` no `update`, isso **gravou permanentemente** o endereço como nome do Lux Token, mesmo depois do CoinGecko voltar ao ar (o sync seguinte não tinha motivo pra corrigir um nome que "já existia"). Corrigido: `getTokenInfo`/`getEvmTokenInfo` agora retornam `null` (não mais o endereço) quando a CoinGecko falha, e `onchainSync.ts` só inclui `name`/`ticker` no `update` quando não é null — nunca mais sobrescreve um nome bom com um fallback ruim.

### Evolução por grupo, não por corretora (25/08, sexta rodada) — 2 bugs reais

Luiz reportou "gráfico de evolução vindo com valor errado" em FII/Ação/Nomad, cripto misturando corretoras que não existem, gráfico "por ativo" só em barra vertical em alguns lugares, e Renda Fixa sem evolução. Investigado: **causa raiz única** pros 3 primeiros pontos.

- **Bug real**: `/api/positions/history?broker=X` somava TODAS as posições daquela corretora, não só as do tipo mostrado na caixa. BTG está em Renda Fixa+FII+Ação+Fundo — a caixa "Ação" (que vale R$76 mil) mostrava a evolução do **BTG inteiro** (~R$430 mil). Rota reescrita pra `?group=X`, usando o **mesmo agrupamento do `/api/positions`** (`broker.standalone ? broker.name : security.type`) — a evolução de cada caixa agora é exatamente do que ela mostra, nunca mais nem menos.
- Isso também tirou a exigência de "corretora única" pra mostrar Evolução (fazia sentido quando o histórico era por corretora; não faz mais). Resultado: **Renda Fixa e Cripto ganharam Evolução de graça** — Renda Fixa agrega BTG+C6+Sofisa+WISE+99 num histórico só; Cripto agrega PHANTOM+PHANTOM_BTC+PHANTOM_ETH+PHANTOM_BASE.
- **Segundo bug real, achado testando o primeiro**: a evolução da Nomad tinha um mês (julho) com o **dobro** do valor certo. Causa: a posição agregada antiga `MANUAL:NOMAD:USD` (substituída pelas 4 posições reais do extrato PDF a partir de julho) ainda tinha um snapshot de maio/2026 no banco — dentro da janela de carência de 2 meses (`ACTIVE_WINDOW_MONTHS`), esse snapshot "carregava" até julho e se somava por cima dos dados novos e reais. Removido o snapshot de maio (era o único remanescente causando conflito; jan/2025-abr/2026 continuam intactos e corretos pros meses que não têm dado novo pra conflitar).
- **Cripto "por corretora" removido**: PHANTOM/PHANTOM_BTC/PHANTOM_ETH/PHANTOM_BASE são a mesma carteira dividida por rede (decisão nossa de modelagem, não corretoras reais como BTG/C6) — mostrar isso como "por corretora" confundia. `HIDE_BROKER_BREAKDOWN_TYPES = new Set(['Cripto'])` esconde esse gráfico só pra Cripto; Renda Fixa continua mostrando (BTG/C6/Sofisa/WISE/99 são corretoras de verdade).
- **"Por ativo" unificado**: todo tipo agora usa `VerticalBarChart` (antes só Ação/FII; Renda Fixa/Nomad/Cripto usavam `RankedBarList` horizontal). Consistência visual em todas as caixas; `RankedBarList` continua existindo como componente (não deletado), só não é mais usado aqui.

### INCO — empréstimo P2P a empreendimentos, um por posição (25/08)

Luiz empresta dinheiro a empreendimentos (CCB/Debênture/CRI/participação) via plataforma INCO, com taxa contratada e pagamento em parcelas amortizadas ou juros mensais. A INCO já existia como `Broker` (histórico até nov/2025, linha agregada "ATIVOS") — sem schema novo, só passou a rastrear **uma posição por empreendimento** (mesmo padrão de granularidade de CDB/Tesouro), a pedido do Luiz depois de mandar print de 7 posições reais da plataforma.

- **Mapeamento de campo**: `investedAmount` = valor originalmente investido **menos valor já amortizado** (principal ainda em aberto) — não o valor investido original fixo. Motivo: num empréstimo que amortiza, parte do principal já volta pro bolso do Luiz mês a mês; comparar o valor atual contra o principal ORIGINAL (já parcialmente devolvido) mostraria uma "perda" que não existe (caso real: Fica Empreendimentos, R$5.000 investido menos R$1.427,92 já amortizado = R$3.572,08 em aberto vs. R$4.667,53 atual — rentabilidade real +30,7%, não -6,6% como daria com o principal cheio). `marketValue` = "Valor ativo bruto" que a própria plataforma informa.
- **Taxa flutuante** (`CDI + 6% a.a.`, `IPCA + 10,84% a.a.`): não existe campo fixo pra isso (CDB via Pluggy é sempre taxa numérica fixa). `assetHoverContent` em `Patrimonio.tsx` agora mostra `ratePeriodicity` sozinho como a taxa contratada quando `fixedAnnualRate` é null — guarda a descrição inteira ali em vez de forçar um número. ICARUS (Lynch Capital 3) é exceção real: taxa é fixa mesmo (`19% a.a.`, sem CDI/IPCA), guardada como `fixedAnnualRate` normal.
- **"INCO - Equity HGIB"** é diferente das outras 6 (não é empréstimo — é participação societária/contrato de equity na própria INCO, retorno variável, prazo indeterminado) — classificado como tipo `Fundo`, não `Renda Fixa`.
- **`dividends` (juros do mês) ficou null nessa entrada inicial** — a plataforma só expõe "Lucro líquido"/"Total recebido" **acumulado desde o início** de cada posição, não quebrado por mês. Gravar isso como se fosse renda de um mês só infla "Proventos previstos" artificialmente. A partir do próximo mês, `dividends` passa a ser preenchido com o INCREMENTO real (lucro líquido deste mês menos o do mês anterior).
- **Risco real observado, não travado no dado**: ICARUS (Lynch Capital 3) está com a parcela **em atraso** — sinalizado ao Luiz na conversa, sem campo novo no schema pra status de inadimplência (seria over-engineering pra um caso só; revisitar se acontecer de novo).

### INCO vira box própria (25/08, mesmo dia)

`Broker.standalone = true` pra INCO — mesmo mecanismo já existente pra Nomad, zero código novo. Resultado automático: as 7 posições (6 empréstimos + a participação Equity HGIB) saem de espalhadas entre Renda Fixa/Fundo e viram uma box só "INCO" (R$35.484,24), com Evolução e "Por ativo" em barra vertical (por empreendimento) aparecendo de graça — é a mesma lógica que já roda pra qualquer grupo.

Único ajuste de código necessário: o botão "Atualizar por extrato" (upload de PDF) estava condicionado a `dataSource === 'manual_statement'`, que também é o caso da INCO — mas o parser (`parseNomadStatement`) é específico do formato Nomad/Apex Clearing. Restrito pra `broker.name === 'NOMAD'` explicitamente, não genérico por dataSource.

### Orçamento com dado real (29/08) — categorias, metas e 1109 transações

Luiz mandou a planilha real "ORÇAMENTO - PESSOAL - 2026" (Google Sheets, acessada via Chrome autenticado — a exportação anônima por URL dá 401, é privada). 3 abas relevantes: `Orçamento` (meta mensal Projetado/Realizado por categoria), `Gastos Diários` (total gasto por dia, calendário), `Entradas e Saídas` (livro-razão real, 1904 linhas).

- **Categorias recriadas do zero**: as 40 categorias antigas eram um rascunho (tudo `essential: false`, nomes que não batiam com o uso real). Substituídas por 47 categorias reais, extraídas direto do livro-razão (`Entradas e Saídas`, coluna "Categoria") — 7 receita, 35 despesa (12 essenciais/23 não-essenciais, conferido contra a seção "Despesas essenciais" da aba Orçamento, que usa os **mesmos nomes exatos**) + 5 categorias de investimento (Reserva de Emergência, Fundo Imobiliário, Nomad, Ações, Liberdade Financeira — seção própria na planilha, separada de "Despesas", sem transação real ainda).
- **1109 transações reais importadas** (`source: "spreadsheet_import"`) — todas as linhas do livro-razão com data até hoje (29/08/2026). Conferido contra o "Realizado" que a própria aba Orçamento já calculava (ex: Supermercado de agosto bateu R$803,48 nos dois lugares, de forma independente).
- **95 linhas com data futura não foram importadas como Transaction** — são parcela de compra parcelada ainda a vencer (ex: "monitor Dell" 12x, uma parcela por mês até dezembro), não fato consumado. Salvas em `tmp-import/future-installments.json` pra alimentar depois a visão de "quanto ainda tenho comprometido no cartão".
- **Parcelamento**: a própria planilha já codifica isso na descrição (`"tenis nike x2"` … `"x7"` = parcela 2 de uma sequência) — 389 das 1204 linhas têm esse padrão, 63 compras parceladas distintas. Reaproveitado na importação: `"tenis nike x2"` vira `"tenis nike (parcela 2)"` na descrição da Transaction.
- **`BudgetTarget` real**: 368 linhas (46 categorias × jan-ago/2026, usando a coluna "Projetado" da aba Orçamento) — meses futuros (set-dez) não foram importados, pra não fixar meta em cima de projeção de fórmula ainda não decidida por ele.
- **Bug corrigido no import**: valor negativo formatado `"-R$ 51,648.35"` (categoria "Liberdade Financeira") quebrava o parser ingênuo (`.replace("R$","")` deixava espaço entre o `-` e o número, virava `NaN`) — corrigido pra extrair só dígitos/ponto/vírgula/sinal via regex antes de converter.
- **Acesso à planilha**: export anônimo por URL (`/export?format=xlsx`) retorna 401 pra planilha privada — funcionou navegando pelo Chrome autenticado do Luiz (`claude-in-chrome`) e baixando de lá. Download caiu em `~/Downloads`, que o Bash não consegue ler (Full Disk Access do terminal não cobre isso — só `request_directory`/`change_directory`, que dão acesso a Read/Write/Edit mas não a Bash); resolvido pedindo pro Luiz copiar o arquivo pra `tmp-import/` manualmente.

### Página `/orcamento` sai do placeholder (29/08, mesmo dia)

Primeira versão real da página, sobre o dado importado acima. Endpoints novos:

- **`PUT /api/budget-target`** — upsert de meta por categoria/mês (não existia; só dava pra ler). É o "no primeiro dia do mês eu estipulo o que posso gastar" do Luiz — editável inline na própria lista de categoria (lápis → campo → confirmar), sem tela separada.
- **`POST /api/budget-target/copy-from-previous-month`** — copia meta do mês anterior pras categorias que ainda não têm meta no mês novo (nunca sobrescreve o que ele já ajustou manualmente nesse mês).
- **`GET /api/credit-cards`** — fatura/limite de cada cartão de crédito conectado via Pluggy (usado, limite, disponível, vencimento, pagamento mínimo), direto de `GET /accounts` da Pluggy — sem snapshot histórico, é sempre a foto de agora. Achado real ao testar: **cartão BTG BLACK usado R$57.629 de R$58.400 (só R$770 livre)**.
- **`GET /api/upcoming-installments`** — as 95 parcelas futuras importadas acima, agora num model próprio `UpcomingInstallment` (migração nova, não é `Transaction` — não aconteceu ainda). Total comprometido: R$50.761,02.
- `budget-summary`: `categories[]` agora só traz categoria de despesa (antes misturava categoria de receita tipo "Salário", que não faz sentido numa lista de "gasto vs. meta") — e ganhou o campo `kind` (ver abaixo), usado pra separar a lista em seções na tela.

Layout da página: total do mês → gasto diário (com forma de setar meta diária nova, hoje só existia em Configurações) → cartões de crédito → parcelas futuras (por mês + tabela) → categorias por `kind` (cada uma editável inline).

**Ainda não construído** (próximo passo natural): sync de transação da Pluggy pro C6 (cartão, 378 transações reais confirmadas) e 99 (conta, 145) — hoje o dado é só o histórico importado da planilha (até 29/08); sem esse sync, a partir de amanhã a página para de receber gasto novo sozinha.

### Redesign do "Total do mês" + revisão de orçamento + `Category.kind` (29/08, mesmo dia)

Luiz pediu 3 coisas depois de ver a primeira versão:

1. **"Total do mês" vira gráfico de pizza** ("mostrando onde estou gastando"), não mais barra de progresso — e categoria sem gasto nenhum não vira fatia (fatia de R$0 não ajuda, só polui). `ClientPieChart` reaproveitado do Patrimônio, `data = categories.filter(c => c.spent > 0)`.
2. **Modal de revisão passo a passo** (`components/BudgetReviewModal.tsx`) — em vez de editar tudo inline de uma vez, uma categoria por tela, mostrando **o gasto real do mês anterior** já pré-preenchido no campo (o pedido literal: "gastei 600 de terapia mês passado, posso ou não continuar com esse orçamento"). Endpoint novo `GET /budget-target/review?month&year` — diferente do `/budget-summary`, traz **toda** categoria de despesa mesmo sem meta ainda no mês (é exatamente o caso de mês novo, começando do zero). Banner automático sugerindo revisar quando é começo de mês (dia ≤ 5) e o mês corrente ainda não tem nenhuma meta setada.
3. **`Category.essential` (booleano) virou `Category.kind` (string: `essential | non_essential | investment`)** — o boolean só dava pra separar 2 grupos, mas a estrutura real do Luiz tem 3 (as 5 categorias de investimento + "Empréstimo Concedido" formam uma seção própria, separada de "despesa" de verdade). Migração recria a tabela `Category` (SQLite não faz `ALTER COLUMN` de tipo).

**Correções de categoria** feitas junto (pedido explícito "melhorar as categorias"):
- 3 erros de digitação: "Cirugia Estética" → Cirurgia, "Fundo Imobialrio" → Imobiliário, "Açoes" → Ações.
- **"Emprestimo" renomeada pra "Empréstimo Concedido"** — não é dívida do Luiz, é dinheiro que ele emprestou pra outra pessoa (confirmado por ele). As 2 transações reais dessa categoria (R$9.000 "deposito caucao" + R$50.000 "emprestimos tio joao") foram marcadas `isTransfer: true` — antes contavam como gasto normal e infriam a "Despesas Totais" do mês em R$59 mil de forma incorreta (empréstimo concedido não é gasto, é o dinheiro saindo do caixa mas continuando "seu", só em outro lugar — mesma lógica de transferência já usada pra fatura de cartão).
- Terapia e "Compras - Internet" vs "Compras - Shopping" foram perguntados e confirmados como já estavam (Terapia continua não-essencial — "posso parar a terapia"; Internet = compra online, Shopping = loja física).

**Erro cometido e corrigido no meio do caminho**: rodei `prisma db push --accept-data-loss` pra aplicar o schema antes de escrever a migração formal — isso já apagou a coluna `essential` (virou `kind` com o valor padrão pra tudo) antes da migração manual (que faria o mapeamento certo `essential=true → kind='essential'`) rodar de fato. Resultado: as 12 categorias essenciais ficaram classificadas como `non_essential` por um instante. Corrigido reaplicando a classificação certa direto (`UPDATE ... WHERE name IN (...)`) — a migração `.sql` gravada no repo está correta pra quem rodar `migrate deploy` num banco novo (que ainda tem `essential` populado de verdade), só não foi o que rodou nesse dev.db específico.

**Acesso ao disco caiu de novo no meio do trabalho** — mesmo sintoma documentado antes (Full Disk Access do terminal), dessa vez precisou fechar o app do terminal por completo (não bastava só re-conceder a permissão) pra voltar a funcionar.

### 6 ajustes de fatura real, revisão em lista e correções (29/08, mesmo dia)

Luiz mandou print da fatura real da Caixa (2 cartões, "5709" e "2220") e do app do C6 (parcelas dos cartões virtuais), pra bater contra o que já estava importado da planilha, mais 5 pedidos de ajuste na página. Nessa ordem:

1. **Parcelamento da Caixa importado da fatura real**, não só da planilha — a planilha só tinha parcela até dezembro/2026 (Luiz parou de preencher lá), a fatura mostra o parcelamento completo até jul/2027. Novo campo `UpcomingInstallment.cardLabel` (migração `20260829220000_installment_card_label`, `ADD COLUMN` simples — sem recriar tabela) grava a qual cartão cada parcela pertence. 33 compras reais transcritas das duas faturas (26 no cartão 5709, 7 no 2220) viraram 100 parcelas futuras (84 + 16), a partir da fração "X DE Y" que a própria fatura mostra pra cada compra (conferido contra a data de hoje: uma compra de nov/2025 mostrando "9 DE 12" bate certinho com 9 meses cobrados até ago/2026). BTG não precisou de import manual — o único parcelamento de lá (Usina Solar) já vem via Pluggy.
   - **Risco não resolvido**: 5 duplicatas entre planilha e fatura foram achadas e removidas por **coincidência exata de valor** (ex: "aparador x3/x4/x5/x6" da planilha = "TOKSTOK tokstok 6441839" da fatura, mesmo valor R$239,90 em sequência de 4 meses — claramente a mesma compra registrada duas vezes, sob nomes diferentes). Esse método só pega duplicata que bate o centavo — pode haver outras entre as ~91 linhas "sem cartão" restantes (vindas só da planilha) que a Caixa também já tem na fatura, com valor levemente diferente (arredondamento) ou por só não ter sido comparada. Não dá pra confirmar sem outra rodada de conferência manual.
2. **Modal de revisão de orçamento deixou de ser passo a passo** — Luiz achou lento conferir categoria por categoria. `BudgetReviewModal.tsx` reescrito: lista única (tabela) com toda categoria de uma vez, valor do mês passado ao lado de um campo editável já pré-preenchido, um botão "Salvar N categorias" no fim. Mesmo endpoint (`GET /budget-target/review`), só mudou a UI.
3. **"Salvar meta diária" duplicado removido do Orçamento** — Luiz notou que já existe em Configurações → "Meta diária de gasto" (com histórico completo). O card "Gasto diário" da página Orçamento tinha seu próprio formulário chamando o mesmo `POST /daily-goal`, sem histórico — duplicação sem necessidade. Trocado por um link "Editar meta em Configurações" no cabeçalho do card; a página continua mostrando o valor vigente e o progresso do dia, só não deixa mais editar ali.
4. **Cartão da Caixa aparece em "Cartões de crédito"** mesmo sem conector na Pluggy (Luiz não usa mais esse cartão, mas ainda paga fatura dos parcelamentos em andamento). `GET /credit-cards` ganhou uma lista `MANUAL_CARDS = ["Caixa 5709", "Caixa 2220"]` — pra cada um, soma as `UpcomingInstallment` já importadas no passo 1 (nunca um valor digitado à mão) e mostra como "usado", sem limite/disponível/vencimento (informação que só a Pluggy teria). Front trata `creditLimit: null` mostrando um aviso no lugar da barra de progresso, em vez de quebrar ou mostrar 0%.
5. **"Comprometido em parcelas futuras" ganhou quebra por cartão** — antes só total geral e por mês. `GET /upcoming-installments` agora retorna `byCard` (soma por `cardLabel`, "Outros (sem cartão identificado)" pras linhas vindas só da planilha) — Luiz pediu explicitamente pra "sintetizar o que teremos em todos os cartões". Combinado com o passo 1: hoje mostra R$64.879,38 comprometidos em 190 parcelas, indo até jul/2027. **Combinado com o pedido dele de não usar mais Caixa daqui pra frente**: essa importação da Caixa é histórica/pontual (não vai ter sync contínuo); quando o sync real de transação da Pluggy for construído pro C6 e BTG (próximo passo, ainda não feito), essas duas contas passam a alimentar `UpcomingInstallment` sozinhas — Caixa fica só com o que já foi importado hoje.
6. **"Empréstimo Concedido" corrigido de `investment` pra `non_essential`** — Luiz esclareceu que não é investimento (dinheiro que ele pode ou não receber de volta), é diferente de aportar num ativo. `Category.kind` dessa categoria específica atualizado no banco (`UPDATE Category SET kind='non_essential' WHERE name='Empréstimo Concedido'`).

### 5 ajustes finos pós-fatura (29/08, mesmo dia)

Luiz revisou a versão anterior e pediu mais 5 ajustes, direto:

1. **Caixa 5709 e 2220 viram um cartão só ("Caixa")** — ele confirmou que na prática é o mesmo cartão físico (provavelmente um virtual pro mesmo real). `UPDATE UpcomingInstallment SET cardLabel='Caixa' WHERE cardLabel IN ('Caixa 5709','Caixa 2220')`, `MANUAL_CARDS` em `brokers.ts` passa a ter só `["Caixa"]`. Total consolidado: R$15.128,79 em 100 parcelas.
2. **Aluguel removido de "compra parcelada"** — o import original da planilha detectava qualquer `"nome xN"` como parcela de compra, e pegou "Aluguel x8/x9/x10/x11" (Luiz simplesmente numerava os meses de pagamento na planilha, não é uma compra que termina). Eram 4 linhas, R$4.535,65 cada, removidas (`DELETE FROM UpcomingInstallment WHERE description LIKE 'Aluguel x%'`). **Mesmo padrão encontrado em "academi korpus x8..x11"** (mensalidade da academia) — não removido ainda, fica pra próxima rodada de conferência com o Luiz (mesmo risco: mensalidade fixa sendo tratada como parcelamento com fim).
3. **Parcelas futuras e cartão manual agora acompanham o mês navegado** — antes `GET /upcoming-installments` e o cartão manual da Caixa em `GET /credit-cards` somavam TUDO pra sempre, nunca diminuindo. Os dois endpoints ganharam `?month&year` (mesmo mês que o Luiz está navegando no Orçamento) e filtram `dueDate >= início do mês`; avançar mês agora esvazia o que já venceu — verificado que o "usado" do cartão Caixa cai de R$15.128,79 (ago/2026) pra R$5.468,80 (dez/2026) pra R$289,74 (jun/2027) até sumir da lista em ago/2027, quando o último parcelamento termina. Botão **"Hoje"** novo ao lado da navegação de mês, só aparece quando não está no mês atual — atalho pra voltar rápido sem clicar em "‹" várias vezes.
4. **Categorias (essencial/não-essencial/investimento) lado a lado, sem editar inline** — os 3 boxes eram empilhados um embaixo do outro; agora ficam em 3 colunas (grid, empilha em 1 coluna no mobile). O lápis de edição por categoria foi removido — a edição de meta é só pelo modal "Revisar orçamento" agora (existiam dois jeitos de editar a mesma coisa, sem necessidade).
5. **Pedido em aberto**: Luiz vai indicar quais das 82 parcelas futuras "sem cartão identificado" (R$16.219,07, vindas só da planilha, sem saber se é Caixa ou C6) pertencem a qual cartão real, pra corrigir e manter automático dali pra frente. Levantamento feito e entregue a ele — destaque: **"monitor Dell" (planilha, R$506,58, 4 parcelas) é quase certamente a mesma compra "DELL" já importada da fatura da Caixa (R$506,62, parcela 7 de 12)** — diferença de 4 centavos (arredondamento), não pegou no filtro de duplicata por valor exato da rodada anterior. Photo/lista completa das ~30 compras "sem cartão" fica no histórico da conversa, não replicada aqui pra não duplicar manutenção.

### Ponto 5 resolvido (29/08, mesmo dia): Luiz bateu as compras "sem cartão" com os cartões reais

Confirmação item por item, cruzada contra os dados já importados da fatura da Caixa (comparação por comerciante + valor):

- **7 duplicatas confirmadas e removidas** (a mesma compra já existia, vinda da fatura real da Caixa, sob outro nome/valor com centavos de diferença por arredondamento) — `monitor Dell` (R$506,58 × 4) = `DELL`; `tv 65` (R$591,30 × 3) = `MERCADOLIVRE MERCADOLI`; `toca disco` (R$144,83 × 4) = `AMAZONMKTPLC UPTECHDOB`; `vans` (R$145,00 × 3) = `VANS LAPI`; `soundbar` (R$165,58 × 2) = `KABUM`; `ferreira costa` (R$89,03 × 3) = `FERREIRA COSTA`; `item pra casa` (R$86,99 × 4) = `AMAZONMKTPLC VRNEMPRES`. Total removido: R$5.760,75 em 23 linhas.
- **4 compras rotuladas como C6** (não estavam na fatura da Caixa, são parcelamento genuíno do C6 — ainda sem sync automático da Pluggy, então ficam manuais por enquanto): `bike` → People Bike Shop (R$1.159,00 × 4), `tramontina` → 77TRAMO*LOJA (R$237,53 × 3), `nutricao` → LA ODONTOLOGIA INTEGRA (R$230,00 × 1), `estilhaços` → MP*Estilhacoesdicos (R$110,00 × 1). Total: R$5.688,59 em 9 linhas.
- **`tokstok` (R$387,79 × 3) segue sem cartão** — Luiz não confirmou de qual é, fica pendente.
- Resultado: "sem cartão identificado" caiu de R$16.219,07 pra **R$4.769,73** (50 linhas restantes, incluindo o tokstok pendente e outras ~25 compras menores ainda não conferidas).

### C6 mostrava R$0,00 gasto no cartão — gap real da Pluggy, não bug nosso (29/08, mesmo dia)

Luiz notou que "Cartões de crédito" mostrava R$0,00 usado no C6, mesmo ele usando o cartão ativamente. Investigado direto na API da Pluggy (não é suposição): a resposta bruta de `GET /accounts` pro C6 traz `balance: 0` e `disaggregatedCreditLimits[].usedAmount: 0` — só que `creditLimit: 101.400` e `availableCreditLimit: 66.901,51` ao mesmo tempo, o que só faz sentido se ~R$34.498,49 estiver em uso. É um gap conhecido de Open Finance: nem toda instituição preenche o campo "saldo usado" do cartão em tempo real, mas limite e disponível continuam confiáveis.

**Corrigido** calculando `usedAmount = creditLimit - availableCreditLimit` em vez de usar `balance` direto — os dois batem exatamente pro BTG (57.629,38 = 58.400 - 770,62, o valor não muda), e resolve o C6 (34.498,49, antes aparecia como 0). Não é valor inventado: os dois números usados na subtração (`creditLimit`, `availableCreditLimit`) vêm direto da Pluggy, só o `balance` que não é confiável nesse conector.

### Box "Investimento" fora do Orçamento (30/08)

Luiz pediu pra tirar a seção "Investimento" da página. Não foi só esconder no front — o `/budget-summary` e o `/budget-target/review` passaram a excluir `kind: "investment"` na consulta (`category: { type: "expense", kind: { not: "investment" } }`), porque a meta de investimento (ex: R$1.323,05 de "Liberdade Financeira") estava inflando o "planejado" do topo da página junto com despesa de verdade — não fazia sentido somar aporte com gasto no mesmo total. `totalPlanned` de agosto caiu de R$19.500 pra R$18.176,95 (só despesa essencial + não essencial). As 5 categorias de investimento continuam existindo no banco — só não aparecem mais em Orçamento, o lugar delas é Patrimônio.

### Confirmado: a Pluggy já entrega parcelamento do C6 em tempo real (30/08)

Luiz perguntou se dá pra saber quando uma compra parcelada acontece no cartão do C6. Resposta: **sim, já está lá** — puxei ao vivo `GET /v2/transactions` da conta de crédito do C6 e achei uma compra real e recente ("BRUNO DALTRO PAPEL MAC RECIFE", R$125,00, 27/08/2026) com `creditCardMetadata: { totalInstallments: 2, installmentNumber: 1 }`. Ou seja, a Pluggy já manda `installmentNumber`/`totalInstallments` por transação quando é parcelado — dá pra automatizar 100% (gerar as parcelas futuras restantes a partir de `billForecastDate` + `totalInstallments - installmentNumber`), sem precisar de import manual de fatura como fizemos pra Caixa. Ainda não implementado — é o sync real de transação da Pluggy pro C6/BTG que já estava anotado como próximo passo; agora com confirmação concreta de que o dado existe e o formato exato dele.

### Correção: BTG/C6/99/Sofisa NÃO são dado fake — é "Meu Pluggy" de propósito (30/08)

Luiz perguntou por que BTG e C6 não atualizam quando ele navega o mês em Orçamento. Investigando, achei que os 4 brokers Pluggy (BTG, C6, 99, Sofisa) passam pelo mesmo conector **"MeuPluggy"** (`meu.pluggy.ai`, `credentials: []`, ícone `sandbox.svg`) e cheguei a alarmar o Luiz achando que fosse dado de demonstração/sandbox da Pluggy, violando "nada de valores fakes". **Estava errado** — Luiz esclareceu: ele mesmo criou uma conta no Meu Pluggy (produto real da própria Pluggy) e conectou lá os bancos de verdade (BTG, C6, 99, Sofisa) via Open Finance real. O Financial Hub não precisa da própria certificação/plano pago de Open Finance porque **o Meu Pluggy já fez essa parte** — a API pessoal (plano gratuito) só lê o resultado já sincronizado. Os sinais que me confundiram (zero credenciais, nome genérico, ícone "sandbox") são consequência de a autenticação real já ter acontecido dentro do Meu Pluggy, não evidência de dado falso. Fica documentado aqui pra não repetir esse alarme por engano numa sessão futura.

**Resposta real da pergunta original** (por que BTG/C6 não seguem o mês navegado): `GET /accounts` da Pluggy devolve sempre o saldo/limite **atual** do cartão — não existe endpoint de "saldo como estava em outubro". Só o cartão manual da Caixa (e o C6/BTG quando o sync de transação for construído) consegue variar por mês, porque aí a data de vencimento de cada parcela é nossa, gravada localmente. Adicionado um aviso "saldo atual da Pluggy — não muda ao navegar mês" embaixo de cada cartão Pluggy pra deixar isso explícito na tela.

**Sobre forçar atualização**: testei `PATCH /items/{id}` (o endpoint da Pluggy pra pedir resync agora) contra o C6 e ele rejeita: `"MeuPluggy item cant be updated"` — esse tipo de conector não aceita gatilho de sync via API (não é limite de plano, é do tipo de conector). Ou seja, não dá pra forçar a Pluggy a checar o banco de novo por aqui — isso só acontece pelo lado do Meu Pluggy (agenda própria dele, ou abrindo o app/site e deixando ele resincronizar). O que O Financial Hub já faz: toda chamada (`GET /accounts`, `/investments` etc.) já é ao vivo, sem cache — carregar a página sempre mostra o que a Pluggy tem sincronizado até agora. Adicionado um botão "Atualizar" no header (`AppLayout.tsx`, ícone ao lado de busca/notificações) que recarrega a página inteira — não força a Pluggy a resincronizar (confirmado que essa API não permite), mas garante que tudo que está na tela busca de novo, num clique só, sem precisar navegar entre páginas.

**Delay medido de verdade (01/09)**: a transação mais recente que a Pluggy tinha do C6, no dia em que rodamos o sync de transação (ver "Sync real de transação de cartão de crédito" abaixo), era de 27/08 — **~4 dias de atraso** entre a compra acontecer e ela ficar disponível pra puxar por aqui. Confirma na prática a limitação documentada acima: não tem nada no nosso app que reduza isso, só o Meu Pluggy resincronizando por conta própria (ou, se existir, algum "atualizar agora" dentro do próprio app/site do Meu Pluggy — não testado, é fora do nosso sistema).

**Confirmado na documentação oficial (01/09)** — não é bug nem atraso do Meu Pluggy, é comportamento padrão documentado:
- Pluggy ([Data sync: Update an Item](https://docs.pluggy.ai/docs/data-sync-update-an-item)): cada sync usa uma "lookback window" — conector direto = **4 a 5 dias corridos** desde a última sync (bate exatamente com o que medimos), conector Open Finance regulado = 7 dias. Sync automático roda **1x por dia** sozinho, sem gatilho manual.
- Open Finance Brasil em geral: transação nova pode levar de horas até ~5 dias pra ficar disponível — e essa parte é responsabilidade da **instituição financeira** (o banco), não do agregador. Fonte: [Latência na Disponibilização de Dados Open Finance — Tecnospeed](https://atendimento.tecnospeed.com.br/hc/pt-br/articles/35987450931863-Lat%C3%AAncia-na-Disponibiliza%C3%A7%C3%A3o-de-Dados-Open-Finance).

### Ferramenta de revisão de parcelas + cartões Pluggy ganham quebra month-aware (30/08)

Luiz pediu uma interface pra conferir e corrigir as parcelas futuras de uma vez (dropdown de cartão + campo de valor por compra), em vez de eu ficar corrigindo uma por uma via chat. Construído:

- **`GET /api/upcoming-installments/groups`** — agrupa TODAS as parcelas (sem filtro de mês, é ferramenta de auditoria) por compra: mesma descrição-base (tira o sufixo " xN" que a planilha usa) + mesmo valor = mesma compra, uma linha por mês restante. Devolve `ids[]` de cada grupo (pra editar todas as parcelas da mesma compra de uma vez, não uma por uma) e `knownCards` (BTG/C6/Caixa, dinâmico — não hardcoded). Ordena sem-cartão primeiro.
- **`PUT /api/upcoming-installments/group`** (atualiza cardLabel e/ou amount de todo o grupo) e **`DELETE /api/upcoming-installments/group`** (remove o grupo inteiro — pra duplicata confirmada).
- **`InstallmentReviewModal.tsx`** — tabela com todas as compras, dropdown de cartão (BTG/C6/Caixa/"Outro..." com campo livre) + campo de valor editável + Salvar/Excluir por linha. Aberta via botão "Revisar parcelas" no card "Comprometido em parcelas futuras". Hoje: 19 compras sem cartão, 35 já configuradas.

Luiz também notou que, já que temos as parcelas de BTG/C6 rotuladas (`cardLabel`), dá pra saber "quanto vai cair em setembro" nesses cartões também, não só na Caixa. Isso já existia parcialmente na seção "por cartão" de parcelas futuras (que já filtra por mês) — o que faltava era mostrar no PRÓPRIO card do cartão. Adicionado `trackedInstallments` em `GET /credit-cards`: soma das `UpcomingInstallment` daquele cartão a partir do mês navegado — aparece como uma linha extra nos cards Pluggy (BTG/C6): "R$X em parcelas já identificadas a partir de [mês]", **claramente marcado como parcial** (nem toda compra desses cartões foi conferida ainda — só R$5.688,59 de R$34.498,49 usados no C6, por exemplo). Não substitui o `usedAmount` (saldo real da Pluggy, que não varia por mês) — é um número complementar, e SÓ ele varia com a navegação de mês.

### Cartões de crédito padronizados + Usina Solar completa (30/08)

Luiz achou o card "Cartões de crédito" confuso (BTG/C6 com formato diferente de Caixa, textos "sem Pluggy", "saldo atual da Pluggy" e a linha "parcelas já identificadas" que ninguém pediu de fato). Simplificado pra um formato único nos 3 cartões: **usado / de [limite] / [disponível] livre** + barra de progresso — sem texto extra. Removido `trackedInstallments` inteiro (era mais confuso que útil).

Isso só foi possível pro Caixa porque **Luiz informou o limite real: R$58.000** (esse cartão não está na Pluggy, então não tinha como saber isso sozinho) — gravado em `MANUAL_CARD_LIMITS` (`brokers.ts`), citado explicitamente como vindo dele, não inferido. `availableLimit` do Caixa agora é `58.000 - usado`, igual ao cálculo dos cartões Pluggy.

**Usina Solar completada**: Luiz confirmou que o parcelamento real é de **24x**, mas só tínhamos cadastrado até a parcela 10 (a planilha dele também só ia até lá). Adicionadas as parcelas 11 a 24 (jan/2027 a fev/2028, mesmo valor R$3.847,23), rodando `tmp-import/extend-usina-solar.cjs` (script pontual, gitignored). Total do parcelamento BTG salta de R$15.388,92 (4 parcelas) pra **R$69.250,14** (18 parcelas) — número bem maior, mas agora reflete o compromisso real completo, não só o pedaço que a planilha tinha.

### Confirmado: "usado" do BTG e "comprometido em parcelas" são métricas diferentes, de propósito (30/08)

Luiz notou que o BTG usa "só pra Usina Solar", mas o "usado" do limite (R$57.629,38, ao vivo da Pluggy) é MENOR que o total das 18 parcelas restantes que calculamos (R$69.250,14) — R$11.620,76 de diferença, quase exatamente 3 parcelas. Verificado com ele: **já foram pagas 6 parcelas** (bate com nosso calendário — parcela 6 cai em ago/2026, restam 18) e **o "usado" do limite está certo**. Conclusão do próprio Luiz, que faz sentido: **o BTG não trava o parcelamento inteiro de uma vez no limite** — são métricas diferentes por natureza, não um erro de dado. Não mudei nada no calendário de parcelas (confirmado correto); só adicionei uma nota na tela ("Comprometido em parcelas futuras" → texto explicando que esse total é independente do "usado" de Cartões de crédito) pra essa dúvida não voltar.

### Categorias sem barra — silenciosa até estourar (30/08)

Luiz não gostou das barras coloridas (accent/danger) indicando gasto vs. meta por categoria — pediu pra pensar outras formas. Mostrei 5 alternativas lado a lado (barra neutra com excesso destacado, número+seta, silencioso-só-alerta, texto de diferença, pontinho de status); escolheu a "silenciosa" com um ajuste: meta em negrito, gasto em peso normal.

`CategoryRow` reescrito: sem `progressTrack`/`progressFill` (removida só dali — cartões de crédito continuam com barra, não foi tocado). Categoria dentro da meta fica só texto puro, sem cor nem ícone. Categoria que estourou (`spent > planned`) ganha `AlertTriangle` + fundo `--danger-soft` na linha inteira + valores em `--danger`. Meta usa peso 600 (`--fw-semibold`, o teto do design system — nunca `<strong>` puro, que renderiza ~700/800 e violaria "nunca Bold/Black").

### Categorias recomeçadas do zero, com hierarquia pai/filho (30/08)

Luiz decidiu recomeçar as categorias de despesa do zero em vez de tentar encaixar a estrutura antiga (misturada, sem hierarquia) — as 1.109 transações + 368 metas antigas foram genuinamente valiosas pra validar o produto, mas ele preferiu limpar tudo e recadastrar certo a partir de setembro, em vez de carregar a bagunça pra frente.

**Apagado** (irreversível, confirmado explicitamente antes): as 47 categorias que existiam (35 despesa + 5 investimento — essas nunca tiveram nenhuma transação real, resíduo do import original — + 7 receita), as 1.109 transações ligadas a elas (R$175.817 de receita real incluído) e as 368 metas (BudgetTarget). **Preservado**: os 177 parcelamentos (`UpcomingInstallment`) — perderam a categoria (`categoryId = null`), a serem recategorizados manualmente agora que a árvore nova existe.

**Árvore nova criada** (56 categorias: 13 pais, 40 filhas, 3 soltas) — o schema já suportava `parentId`/`children` desde o início, só nunca tinha sido usado. Pai é só rollup pra gráfico geral (ainda não construído); meta e transação real sempre na folha.

- Moradia → Aluguel, Luz+Gas+Água, Telefonia+Internet
- Transporte → Uber/99, Transporte (Ônibus/Trem/Taxi), Locação de Carro, Gasto Carro
- Viagens → Hospedagem/Pacotes, Passagens
- Esportes → Academia, Natação, Assessoria de Corrida
- Cuidado Pessoal → Barbeiro, Tattoo
- Vida Social → Restaurante, Bares, Baladas (renomeado de "Saídas" — Luiz corrigiu: "saída" já significa gasto no modelo dele, todo gasto É uma saída; nomear um grupo específico assim confundia)
- Compras → Equipamentos, Roupas & Calçados, Móveis, Itens de Casa, Esportivos, Livros & Papelaria, Outros (sem distinção Online/Shopping — Luiz decidiu que canal de compra não importa, só tipo)
- Saúde → Farmácia, Plano de Saúde, Terapia, Nutrição, Cirurgia Estética
- Alimentação → Supermercado, Delivery
- Casa (serviços) → Lavanderia, Gastos Serviço Casa
- Lazer → Cinema, Streaming
- Serviços Digitais → Services (Adobe...), Services (Server...)
- Administrativo/Financeiro → Imposto-Contador, Gastos Jurídicos, Empréstimo Concedido
- Soltas (sem pai) → Usina Solar (é uma compra parcelada, não "casa"), Educação, Presentes

**Bug pego e corrigido no processo**: `/budget-target/review` e `PUT /budget-target` não filtravam categoria-mãe — deixariam setar meta direto em "Moradia" em vez de em "Aluguel", quebrando a separação pai=rollup/filha=meta real. Corrigido com `children: { none: {} }` (só categoria-folha) no review, e uma validação equivalente no PUT (rejeita com 400 se a categoria tiver filhos).

**Pendência explícita**: recategorizar os 177 parcelamentos (hoje sem categoria) usando a árvore nova — Luiz vai indicar caso a caso, mesmo padrão da rodada anterior de "bater parcela com cartão".

## Árvore de categorias de Orçamento (desenhada em 30-31/08, ainda NÃO criada no banco)

Documento vivo — Luiz revisita e atualiza essa árvore aqui antes de qualquer criação/alteração no banco. É o desenho final depois de várias rodadas de ajuste; reflete a árvore de `Category` (`parentId`/`children`, até 3 níveis: pai → filha → neta). Pai é só rollup pra gráfico geral (dashboard); meta e transação real sempre na folha (filha ou neta, nunca no pai — ver bug corrigido em 30/08 que impedia meta em categoria-mãe).

- **LR** (custos da empresa) — *Software* → Adobe, Figma, Apple, Gmail, Claude Code · *Infraestrutura* → Digital Ocean, Domain · *Fiscal* → Imposto - Contador · Equipamentos
- **Moradia** — Aluguel, Luz, Gás, Água, Telefonia, Internet, Faxina, Reparos, Móveis, Itens de Casa, Lavanderia
- **Transporte** — Uber/99, Taxi, **Transporte Coletivo** → Carona, Trem, Ônibus · **Carro** → Aluguel, Compra, Gasolina, Pedágio, Estacionamento, Multa · **Bicicleta** → Acessórios, Manutenção, Compra
- **Viagens** — Hospedagem, Passagens, Pacotes, Passeios
- **Lazer** — Cinema, Streaming, Games
- **Esportes** — Academia, Natação, Assessoria de Corrida
- **Cuidado Pessoal** — Barbeiro, Tattoo, Cosméticos, Cirurgia Estética
- **Vida Social** — Bares, Baladas, Museu, Show, Exposições
- **Alimentação** — Supermercado, Delivery, Restaurante
- **Saúde** — Farmácia, Plano de Saúde, Terapia, Nutrição
- **Educação** — Livros, Cursos
- **Administrativo** — Empréstimo Concedido, **Jurídico** → Detran, Documentos, Processos
- **Presentes** — Geral *(placeholder — trocar quando houver subcategoria real)*
- **Outros** — Usina Solar *(é uma compra parcelada, não é "casa")*
- **Papelaria** — Geral *(placeholder)*
- **Roupas & Calçados** — Roupas, Calçados, Acessórios

Total: 16 pais, ~52 filhas, ~20 netas.

**Decisões já tomadas nessa reconstrução** (não repetir a pergunta):
- Categorias antigas (35 despesa + 5 investimento nunca usadas + 7 receita, com 1.109 transações e 368 metas) foram **apagadas de propósito** em 30/08 — Luiz decidiu recomeçar limpo em vez de encaixar estrutura antiga bagunçada. Os 177 parcelamentos (`UpcomingInstallment`) foram preservados, sem categoria.
- "Saídas" foi descartado como nome de categoria — pro Luiz, "saída" = qualquer gasto no modelo dele (Entradas e Saídas), não uma categoria específica. O que seria "Saídas (Restaurante, Bares...)" virou "Restaurante" dentro de Alimentação + "Bares/Baladas/Museu/Show/Exposições" dentro de Vida Social.
- "Compras" foi removida por ser genérica demais — suas subcategorias foram redistribuídas (Equipamentos → LR, Móveis/Itens de Casa → Moradia, Papelaria/Roupas & Calçados → viraram pai próprio).
- "Serviços Digitais" e "Casa (serviços)" foram removidas por ficarem vazias depois da redistribuição.
- Viagens fica **fora** de Lazer (decisão do Luiz, contra minha sugestão inicial de juntar) — tem peso de gasto próprio.

**Criada no banco em 31/08** — 95 categorias reais (16 pais, 7 sub-pais de 2º nível, 72 folhas). `tmp-import/rebuild-categories-v2.cjs` é o script que criou (recria do zero se precisar rodar de novo — mas cuidado, roda `INSERT`, não é idempotente). Bug pego e corrigido no processo: o script classificava `kind` batendo pelo NOME da categoria (lista `ESSENTIAL_LEAVES`), e "Aluguel" existe em dois lugares (Moradia = aluguel do apê, essencial; Transporte > Carro = aluguel de carro, não-essencial) — o script marcou os dois como essencial por engano. Corrigido manualmente depois de conferir.

**Pendente**: recategorizar os 177 parcelamentos (`UpcomingInstallment`, hoje sem categoria) usando essa árvore nova — Luiz vai indicar caso a caso.

**Ajuste em 31/08**: "Usina Solar" (dentro de Outros) virou categoria-mãe — ganhou 4 filhas: Luz, Custo, Mão de Obra, Administrativo (essa colide de nome com o "Administrativo" top-level, mas o contexto — dentro de Usina — deixa claro que são coisas diferentes; schema permite, `@@unique([name, parentId])` é por par). 75 folhas reais agora (era 72).

**Ajuste em 31/08**: "Esportes > Assessoria de Corrida" virou "Esportes > Corrida" (categoria-mãe) com 3 filhas: Assessoria, Equipamentos, Inscrições. As 3 parcelas que já estavam categorizadas ali (RENATO VELOSO ASSESSO → Assessoria; gel corrida ×2 → Equipamentos) foram realocadas pras folhas certas. 77 folhas reais agora.

**Mesmo dia**: "Esportes > Academia" e "Esportes > Natação" também viraram categorias-mãe — Academia ganha Equipamentos, Matrícula, Suplementos; Natação ganha Equipamentos, Assessoria. As 4 parcelas de "academi korpus" (mensalidade) foram realocadas pra Academia > Matrícula. 80 folhas reais agora.

⚠️ **Nota pendente**: "academi korpus" tem exatamente o mesmo padrão suspeito já visto no "Aluguel" removido em 30/08 — 4 parcelas futuras (x8 a x11) com o MESMO valor todo mês, o que cheira a mensalidade recorrente sem fim marcada como se fosse parcela de compra finita. Ainda não resolvido — precisa confirmar com o Luiz se isso deveria estar em `UpcomingInstallment` (que representa compromisso com fim) ou se é só um custo fixo recorrente que não pertence ali.

**Parcelas categorizadas (31/08)**: dos 177 parcelamentos, 141 foram categorizados automaticamente pelo nome do comerciante (`tmp-import/categorize-installments.cjs`) — ex: "airbnb"/"AIRBNB PLATAFORMA DIGITAL" → Viagens > Hospedagem, "DELL" → LR > Equipamentos, "tokstok"/"TOKSTOK..." → Moradia > Móveis, "Usina Solar" (as 18 parcelas reais do BTG) → Outros > Usina Solar > Custo. **36 parcelas em 13 compras ficaram sem categoria de propósito** — nomes genéricos demais pra adivinhar com segurança (AMAZON MARKETPLACE/AMAZONMKTPLC com só o código do vendedor, "A G GRAFICA LTDA", "Bruno ArtMache", "estilhaços", "TicketSports") — melhor sem categoria do que categoria chutada errada. `InstallmentReviewModal` ganhou uma coluna de categoria (dropdown com os 75 caminhos "Pai > Filha"), `PUT /upcoming-installments/group` aceita `categoryId` agora (só folha, mesma regra do `PUT /budget-target`) — Luiz resolve os 13 restantes por lá quando quiser.

### Limpeza de sujeira pedida por Luiz (31/08, mesmo dia)

Depois de criar a árvore, Luiz pediu uma varredura geral: "não quero um sistema com sujeiras e coisas que não estamos usando". Achados e o que foi feito:

- **Removido** (sem risco, era só scratch local nunca versionado): `tmp-import/import-real-orcamento.{js,cjs}`, `future-installments.json`, `orcamento.json`, `parsed.json`, `skipped.json`, `parse{,-orcamento}.js`, `seed{,-orcamento}.js`, `rebuild-categories.cjs` (v1, superado pelo v2) — todos artefatos de fases anteriores do projeto, já sem função (dado já está no banco ou foi substituído). Mantidos: as 2 planilhas reais (`.xlsx`, são documento-fonte, não gerado) e os scripts recentes que ainda documentam como o dado atual foi construído (`extend-usina-solar.cjs`, `import-caixa-installments.cjs`, `rebuild-categories-v2.cjs`).
- **Corrigido**: o tipo `Category` no frontend (`api.ts`) ainda tinha `essential: boolean` e `usage: 'personal'|'business'|null` — resíduo do modelo antigo (antes de `kind` existir), nunca batia com o que a API de fato manda há dias. Removidos os dois campos, `Category` agora usa `kind: CategoryKind` (o tipo real). `tsc` confirmou zero lugar lendo esses campos — eram mortos de verdade, não só desatualizados.
- **Achado, não removido — perguntei antes**: `Category.usage` no **schema do banco** (não só o tipo TS) não é lido nem escrito em lugar nenhum do código — candidato real a sair do schema, mas isso é migração (mexe na estrutura do banco), então não fiz sozinho. `CategorizationRule` (model + `backend/src/services/categorization.ts`, 34 linhas) também está com zero uso hoje — mas tem um TODO explícito em `pluggy.ts` linkando ele ao sync de transação futuro ("rodar sugestão de categoria antes de salvar"), então não é sujeira abandonada, é peça de um recurso ainda não construído — recomendo manter.

### Campo "Descrição" nas parcelas — anotação por cima do nome real do comerciante (31/08)

O nome que vem da fatura do cartão costuma ser ilegível ("AMAZONMKTPLC HEIMONLTD") — Luiz pediu um campo pra ele mesmo detalhar o que a compra foi de verdade. `UpcomingInstallment.note` (migração `20260831210000_installment_note`, `ADD COLUMN` simples) — nunca sobrescreve `description` (que continua batendo com a fatura real, útil pra conferência futura). Editável na ferramenta "Revisar parcelas" (mesma regra de grupo — aplica em todas as parcelas da mesma compra de uma vez) e exibido na tabela "Comprometido em parcelas futuras" do Orçamento: quando tem nota, mostra ela em destaque com o nome real do comerciante embaixo, pequeno, cinza (referência, não é o texto principal mais).

### Sync real de transação de cartão de crédito (31/08) — o "próximo passo" que ficou anotado o tempo todo

Botão "Atualizar transações" em Orçamento → Cartões de crédito. `POST /api/credit-cards/sync-transactions` puxa `GET /v2/transactions` de TODA conta CREDIT conectada via Pluggy (hoje: BTG e C6 — 99 e Sofisa não têm cartão de crédito na Pluggy, só conta corrente, fica pra uma rodada futura) e grava:

- **`Transaction`** (source: "pluggy", `externalId` único evita duplicar em sync repetido) — uma por linha de fatura real. Transação tipo `CREDIT` na fatura (pagamento/estorno) vira `isTransfer: true`, não conta como gasto.
- **`UpcomingInstallment`** pras parcelas restantes de compra parcelada — usa `creditCardMetadata.{installmentNumber,totalInstallments,billForecastDate}` que a Pluggy manda por transação (confirmado real em 30/08). `externalId` (`pluggy:<id>:<parcela>`) também evita duplicar.

**Testado com dado real (31/08)**: 417 transações novas (36 BTG + 381 C6), 68 parcelas futuras identificadas, 83 categorizadas sozinhas (mapeamento `PLUGGY_CATEGORY_MAP` — só "Taxi and ride-hailing" → Uber/99 por enquanto, conservador de propósito: só categoria da Pluggy já vista numa transação real). Rodado de novo pra confirmar idempotência: 0 novo, 417 pulados — sem duplicar.

**Bug pego e corrigido antes de considerar pronto**: a Pluggy manda UMA transação por MÊS de fatura pra compra parcelada, cada uma com seu próprio "parcelas restantes a partir daqui". Projetar o restante a partir de TODA transação (não só a mais recente) duplicava pesado — a Usina Solar sozinha tinha 21 faturas mensais reais, cada uma projetando o restante, virando 179 linhas sobrepostas pra só 19 datas de vencimento distintas. Corrigido: agrupa por (descrição + valor + cartão) e só projeta a partir da fatura com o `installmentNumber` mais alto do grupo.

**Duplicata real entre o sync novo e o que já existia**: a Usina Solar tinha 18 linhas manuais ("Usina Solar x7"–"x24", calculadas à mão a partir do que o Luiz lembrava) — **o dado real do sync mostrou 20 parcelas restantes, de abril/2026 a novembro/2027, divergindo do cálculo manual**. Como agora existe fonte real e autoritativa, as 18 linhas manuais foram apagadas e substituídas pelas 20 reais (categorizadas em Outros > Usina Solar > Custo). Mais 6 duplicatas confirmadas entre C6 sincronizado e entradas manuais antigas (mesmo valor exato, nome real bate): "Bruno ArtMache"→BRUNO DALTRO PAPEL, "estilhaços"→MP ESTILHACOSDISCOS, "farmacia"→PAGUE MENOS (farmácia real), "academi korpus"→ACADEMIA KORPUS JP — essas 4 mantiveram a categoria. **2 duplicatas onde o nome real contradisse a categoria antiga** ("nutricao" tinha valor idêntico a "LA ODONTOLOGIA INTEGRA" — é dentista, não nutrição; "amazon whye" idêntico a um débito "MASTERCARD" genérico, não confirma whey protein) — a entrada manual errada foi apagada, mas a real ficou **sem categoria de propósito**, pra não carregar a categoria errada adiante.

**3 possíveis duplicatas de confiança menor, não mexidas** — valor bem próximo (não exato) mas nome real não bate conceitualmente com o rótulo antigo, deixadas pro Luiz confirmar: "compras casa" (R$97,56) vs "AMAZON MARKETPLACE" (R$97,60); "passagens mae" (R$91,59) vs "DL*BOOKINGCOM" (R$91,61, é reserva de hotel, não passagem aérea); "luminarias"/"AMAZON MARKETPLACE" (R$60,97/61,01) vs "RDSAUDE ONLINE" (R$60,96, é serviço de saúde) — três valores parecidos demais pra decidir sozinho com segurança.

### Moradia ganha "Seguro Residência" + bug no "Revisar orçamento" (31/08)

Nova folha: Moradia > Seguro Residência (essencial). Aproveitei pra conferir se "Revisar orçamento" reflete a árvore nova — reflete (busca direto do banco, sem lista fixa), mas achei um bug real: a lista mostrava só o nome da folha ("Aluguel", "Assessoria", "Acessórios", "Administrativo"), sem o pai — e agora várias folhas têm o mesmo nome em pais diferentes DE PROPÓSITO (Aluguel existe em Moradia e em Transporte > Carro; Assessoria existe em Esportes > Corrida e em Esportes > Natação; Acessórios em Roupas & Calçados e em Transporte > Bicicleta). Sem o caminho completo, impossível saber qual é qual.

Corrigido: `/budget-target/review` agora devolve `path` (ex: "Transporte > Carro > Aluguel" pros casos de 3 níveis), ordenado pelo caminho completo (não só pelo nome da folha, senão duplicata de nome ainda ficaria espalhada na lista). `BudgetReviewModal` mostra o caminho do pai em cinza pequeno acima do nome da categoria.

### "Imposto - Contador" separado em duas (31/08)

Luiz achou estranho ver "Imposto - Contador" junto numa linha só do "Revisar orçamento" (print sem o caminho do pai, provavelmente de antes do fix documentado acima) e pediu confirmação de onde vinha cada categoria antes de mexer — conferido direto no banco: só existia UMA categoria "Imposto - Contador" (não tinha duplicata), em LR > Fiscal. Separada em duas folhas distintas: **LR > Fiscal > Imposto** e **LR > Fiscal > Contador**, ambas essenciais. 82 folhas reais agora.

### Sync automático diário de transação de cartão (01/09)

Luiz pediu pra automatizar o "Atualizar transações" em vez de precisar clicar toda vez. `backend/src/services/scheduler.ts` — `setInterval` simples (sem dependência nova tipo node-cron), roda 1x por dia, chamando a mesma `syncAllBrokersCreditCardTransactions` que o botão manual usa (refatorada pra fora da rota, reaproveitada pelos dois). Primeira rodada 1 minuto depois do servidor subir (não espera 24h depois de um restart), erro num broker não derruba o processo nem trava os outros.

**Por que 1x/dia, não "quando passar 4-5 dias desde a última transação"**: a própria Pluggy só resincroniza com o banco 1x por dia por conta própria, e o lookback window dela (4-5 dias) já cobre atraso sozinho — rodar mais que 1x/dia não traria dado mais novo, só bateria a API à toa. Testado real: primeira rodada automática (01/09) achou 2 transações novas desde o sync manual de minutos antes.

### Resumo mensal — banner no Dashboard + modal + PDF (01/09)

Luiz pediu um "resumo do mês que fechou" (highlights: gasto vs meta, investimento, destaque de rentabilidade) e perguntou qual a melhor forma de mostrar — página nova, seção que some, ou modal temporária. Decidido junto: **banner no Dashboard, visível só do dia 1 ao 5 do mês** (mesmo padrão do banner "revisar orçamento" que já existe em Orçamento) + **modal com o resumo completo** ao clicar "Ver resumo". Escopo combinado: só Orçamento + Patrimônio por agora — Projetos fica de fora até esse módulo ser remontado (não tem "Entradas" real conectada ainda).

Sem endpoint novo — `MonthlySummaryModal.tsx` reaproveita `budgetSummary` (mês fechado, passado como parâmetro) e `wealthOverview` (já calcula `investedThisMonth` e `movers`, usado aqui como "destaque de rentabilidade" — maior alta positiva; se nenhum ativo subiu, mostra isso explicitamente, não inventa destaque).

**"Baixar PDF" via `window.print()`** — sem biblioteca nova (nada de jspdf/html2canvas), usa o "Salvar como PDF" nativo do diálogo de impressão do navegador. CSS de impressão dedicado (`@media print`): esconde a página inteira por trás do modal (`body * { visibility: hidden }`) e mostra só o `.sheet`, escondendo botões/chrome via `.noPrint`. Bug pego antes de testar: a classe `.noPrint` tinha ido pro container inteiro do modal por engano, o que escondia o conteúdo junto — corrigido pra ficar só no header (botões).

**Nota real**: resumo de agosto sai com "Total gasto: R$0,00" — não é bug, é porque as categorias/transações de agosto foram zeradas na limpeza de 31/08 ("começar do zero a partir de setembro"). Só vai ter número de verdade ali a partir do resumo de setembro em diante.

### Categorias em accordion por pai + resumo previsto/gasto no topo (01/09)

Com ~80 folhas reais, listar tudo solto (como era desde 30/08) ficou ilegível. `/budget-summary` ganha `parentId`/`parentName` por categoria (sempre a categoria-mãe de TOPO, mesmo pra folha 3 níveis fundo tipo Transporte > Carro > Aluguel — agrupa em "Transporte", não em "Carro"). Frontend: cada seção (essencial/não essencial) ganha uma barra de resumo (Previsto/Gasto somando todas as categorias daquela seção) no topo, e as categorias agora ficam em accordion por pai — fechado por padrão, mostra o agregado (soma das filhas) na header; abre pra ver cada folha. Testado real: "Moradia" fechado mostra "R$0 / R$5.203,66", abre e lista Aluguel/Internet/Gás/Luz/Lavanderia/Telefonia/Seguro Residência/Água cada um com sua própria meta.

### Dashboard: categorias-mãe + últimas compras reais + alerta de sem categoria (01/09)

Três ajustes no Dashboard, todos reagindo à árvore nova de categorias e ao sync real de transação:

- **"Orçamento do mês"**: mostrava as ~80 folhas soltas (ilegível) — agora agrega por categoria-mãe (`groupByParent`, client-side, mesmo dado de `/budget-summary`), ordenado por quem gastou mais.
- **"Últimas transações"**: filtrava por mês corrente — nos primeiros dias do mês novo ficava vazio (compra real mais recente ainda é do mês anterior no cartão). Tirado o filtro de mês, mostra as 5 mais recentes de verdade, sem depender de estar "dentro do mês".
- **Alerta de compra sem categoria**: banner (mesmo padrão do resumo mensal) mostrando "N compras no cartão sem categoria" sempre que existir alguma — abre `TransactionReviewModal` (novo componente, mesmo padrão do `InstallmentReviewModal`, mas pra `Transaction` — gasto que JÁ aconteceu, agrupado por comerciante exato, sem edição de valor/cartão). Backend: `GET /transactions/uncategorized-groups` + `PUT /transactions/group`. Testado real: 298 transações sincronizadas da Pluggy estavam sem categoria (132 comerciantes distintos) — categorizei "CAPPTA *MANUS LANCHES" (4 compras) como Restaurante ao vivo, confirmado persistido no banco.

### Resumo mensal enriquecido — gráfico + 3 destaques + Projetos (01/09)

Luiz achou o resumo "pobre" e pediu mais números e gráfico. Enriquecido:

- **Orçamento**: ganhou o gráfico de pizza (`ClientPieChart`, mesmo componente já usado em Orçamento) de gasto agregado por categoria-mãe + destaque de texto "categoria que mais gastou".
- **Patrimônio**: mantido o destaque de investimento (`wealth.movers`, maior alta positiva).
- **Projetos**: seção nova. `/projects-summary` ganhou parâmetro `month` (antes só `year`, sempre calculava "esse mês" a partir de `now` — não dava pra pedir um mês fechado específico) e um campo novo `bestProjectThisMonth` (maior recebimento por projeto, filtrado pro mês pedido, calculado a partir de `ProjectReceipt` real).

**Achado real ao testar**: o resumo de agosto sai vazio nos 3 blocos — não por bug, mas porque **não existe nenhum `BudgetTarget` pra agosto** (a limpeza de 30/08 zerou tudo, e o Luiz só configurou metas a partir de setembro) e **`ProjectReceipt` tem 0 linhas no banco** (Projetos nunca foi populado com dado real). O gráfico de pizza e os 3 destaques só vão aparecer de verdade a partir do resumo de setembro (visto em outubro), quando finalmente existe meta + gasto real no mesmo mês pra comparar.

### 3 ajustes rápidos (01/09): accordion +/-, LR→Empresa, banco na transação

- Accordion do Orçamento trocou seta ▸/▾ por ícone +/- (Lucide `Plus`/`Minus`), e ganhou fundo `--accent-soft` (mesmo azul claro do design system) quando aberto — referência visual que o Luiz mandou. Ícone vira um badge circular branco (`--surface`) quando aberto.
- Categoria "LR" renomeada pra "Empresa" (mesma árvore, só o nome).
- "Últimas transações" no Dashboard mostra o banco de origem (`Transaction.broker.name`, já vinha do backend, só não estava no tipo/render do frontend) — ex: "Restaurante · C6".

### Projeto renomeado: Financial Hub → Command OS (01/09)

Luiz decidiu renomear — "é onde eu vou controlar minha vida", não é só finanças. Atualizado onde o nome aparece de verdade pro usuário: título da aba (`index.html`), nome/short_name do manifest do PWA (`vite.config.ts` — nome que aparece ao instalar o app na tela inicial), wordmark no sidebar (`AppLayout.tsx`), título do PDF do resumo mensal, log de boot do backend. **Não mexido de propósito**: nome de pasta do projeto (`~/Desktop/Work/CLAUDE/Financial-Hub`), nome dos pacotes npm (`financial-hub-backend`/`financial-hub-frontend`) e o histórico de decisões já registrado neste documento (narrativa de "o que aconteceu" fica como aconteceu, sob o nome de então) — só o nome do PRODUTO como o Luiz vê/usa mudou.

### Configurações: excluir conexão + Phantom/Nomad/INCO consolidados (01/09)

Luiz pediu 3 coisas na mesma seção de Conexões: (1) opção pra deletar conexão que não usa mais, (2) sincronizar o Phantom (que já tinha backend pronto, só faltava botão), (3) subir extrato PDF do Nomad e do INCO — tudo dentro de Configurações em vez de espalhado.

- **`DELETE /api/brokers/:id`** (novo): antes de apagar, conta `Transaction`/`PositionSnapshot` reais ligados àquele broker — se tiver qualquer um dos dois, recusa (409) e devolve as contagens em vez de deletar; só remove de fato conexão que nunca teve dado sincronizado ou já está vazia. Testado ao vivo: tentativa de deletar o BTG (36 transações, 273 posições) foi recusada com a mensagem certa; broker seguiu existindo depois.
- **Botão "Excluir"** em cada linha de Configurações, com confirmação em 2 cliques (primeiro clique só troca o texto pro "Confirmar exclusão?", nada é enviado ainda — testado que o primeiro clique não dispara nenhum request de rede).
- **Sincronizar Phantom**: o backend (`POST /brokers/:id/sync`) já tratava `dataSource: "onchain_query"` desde muito antes — só faltava o botão aparecer na tela pra esse tipo de broker (Settings.tsx só mostrava ação pra `dataSource === "pluggy"`). PHANTOM/PHANTOM_BASE/PHANTOM_BTC/PHANTOM_ETH (4 redes, mesma carteira) ganharam "Sincronizar".
- **Upload de extrato pro Nomad e INCO**: `StatementUploadModal` já existia mas só era oferecido dentro de Patrimônio, e só pro Nomad (comentário explícito no código: "INCO também é standalone+manual, mas não tem PDF nesse formato; usaria o parser errado"). Botão "Atualizar por extrato" agora aparece em Configurações pros dois. **Ressalva real, não resolvida**: o parser (`parseNomadStatement`) é específico do formato Apex Clearing do extrato da Nomad — se o PDF do INCO vier num layout diferente, a prévia vai voltar vazia com aviso "PORTFOLIO não encontrada" em vez de inventar posição errada (a confirmação continua manual, então não corrompe dado), mas o parser em si só vai ficar certo pro INCO quando o Luiz de fato subir um extrato real de lá pra eu ajustar a regex pro layout dele.

### Configurações: CRUD de categoria (01/09)

Luiz pediu pra não depender mais de mim rodando SQL na mão quando surgir categoria nova — "já que temos as categorias já organizadas... adicionar uma sessão pra editar, remover e adicionar novas categorias".

- **`GET /api/categories` corrigido**: só trazia 2 níveis (mãe + filho), escondendo o neto — a árvore real tem 3 (ex: Transporte > Carro > Aluguel). Agora inclui `children.children`.
- **`POST /api/categories`**: cria mãe (`type` obrigatório) ou subcategoria (`parentId`, herda o `type` do pai — não dá pra misturar receita/despesa na mesma árvore). Trava em 3 níveis.
- **`PUT /api/categories/:id`**: só nome e `kind` — mover categoria de lugar (reparent) ficou de fora de propósito, não foi pedido e é mais arriscado.
- **`DELETE /api/categories/:id`**: recusa (409) se tiver subcategoria, ou se tiver `Transaction`/`BudgetTarget`/`UpcomingInstallment`/`CategorizationRule` reais gravados nela — mesmo padrão de proteção da corretora, nunca cascata silenciosa.
- **Frontend**: `CategoryManager.tsx` — árvore com accordion (expandir/colapsar), + pra nova subcategoria (só até neto), lápis pra editar, lixeira com confirmação em 2 cliques, tudo dentro de Configurações.
- **Bug pego em teste manual, antes de ir pro ar**: a checagem de profundidade original só olhava 1 nível acima do pai (`parent.parentId`) pra decidir se already é neto — isso trata filho (profundidade 2) e neto (profundidade 3) como a mesma coisa, e deixou criar um bisneto de verdade num teste direto (`POST` com `parentId` de "Detran", que já é neto). Corrigido pra subir 2 níveis (`parent.parent.parentId`) antes de decidir a profundidade; registro de teste apagado do banco, contagem de categorias confirmada intacta (109) depois.

### "Excluir conexão" virou "Arquivar" (01/09)

Luiz testou o `DELETE /brokers/:id` da entrega anterior e não conseguiu excluir nenhuma — a mensagem de proteção aparecia sempre. Investigando: **toda** corretora do sistema tem `PositionSnapshot` real, até as "nunca sincronizadas" (vieram da importação da planilha original) — de PHANTOM_ETH com 1 posição até BTG com 273. Ou seja, a proteção contra apagar dado real (certa em princípio) bloqueava 100% das tentativas, sempre — a feature nascia inútil na prática.

Perguntei direto: como deveria funcionar, já que toda corretora tem histórico? Luiz escolheu **arquivar** em vez de excluir de verdade. Trocado:

- `Broker.archivedAt DateTime?` (novo). `POST /brokers/:id/archive` / `POST /brokers/:id/unarchive` substituem o `DELETE` (removido — ficaria morto na prática, e "não quero sujeira" já é regra do projeto).
- Corretora arquivada some de: `fetchAllSnapshots()` (por isso some de Patrimônio e do resumo mensal, filtro num ponto só, todo o resto herda), `GET /credit-cards` (fatura ao vivo), sync automático diário e o botão "Sincronizar" manual (recusa com 409 se tentar sincronizar arquivada).
- **Nada é apagado** — só sai do filtro. Desarquivar traz de volta o histórico inteiro, sem "restaurar" nada (nunca saiu do banco).
- Settings.tsx: lista virou 2 blocos — ativas (com Sincronizar/Reconectar/Atualizar por extrato/Arquivar) e "Arquivadas" (esmaecida, só com Desarquivar).
- Testado ao vivo: arquivei o PICPAY de verdade → sumiu de `/positions` na hora → desarquivei → voltou a existir no `GET /brokers` com `archivedAt: null` (não reapareceu em `/positions` porque o snapshot mais recente dele é de 09/2022, fora da janela de "ativo hoje" de 2 meses — comportamento correto e anterior a essa mudança, não regressão).

### Corretoras arquivadas ficam ocultas por padrão (01/09)

Ajuste rápido: a seção "Arquivadas" em Configurações agora começa colapsada, atrás de um botão "Mostrar arquivadas (N)" — antes ficava sempre visível, poluindo a tela justamente pras corretoras que o Luiz não quer ver no dia a dia. Confirmado ao vivo com os 8 arquivamentos reais que ele já tinha feito (Binance, Easynvest, Monetus, Nexoos, Nuinvest, Picpay, XP Investimento, Órama).

### 3 ajustes (01/09): corte de categorização, categoria de encargos, total em destaque, regra de entrada

**1. Categorização retroativa abandonada, começa a valer a partir de hoje.** Luiz não vai voltar categorizando as 72 transações antigas sem categoria — `CATEGORIZATION_TRACKING_START = 2026-09-01` filtra `GET /transactions/uncategorized-groups` (usado pelo banner do Dashboard e pelo `TransactionReviewModal`) pra só considerar transação a partir dessa data. As 72 antigas continuam no banco e contando nos totais de gasto normalmente — só param de aparecer no aviso/modal de revisão, pra sempre.

Também percebeu (olhando as antigas) que várias eram **custo operacional do próprio cartão**: 12× "Tarifa Anuidade Diferenciada" (R$98 cada, cobrada mensalmente), "Encargos de Refinanciamento", "IOF Rotativo"/"Iof", "Juros de Mora", "Multa"/"Multa Contratual" — sinal de um período com fatura rotativa. Criada `Administrativo > Encargos de Cartão` e categorizadas as 20 transações reais que batiam esse padrão (R$1.376,04 no total). Ficou de fora "Loungekey" (assinatura de sala VIP, não é encargo) e "MASTERCARD" genérico (ambíguo demais pra adivinhar) — ambos já saem do aviso pelo corte de data de qualquer forma.

Confirmação: também é a deixa pra registrar o hábito real do Luiz — ele não usa conta corrente, todo pagamento é no cartão de crédito. Isso reforça por que o sync de conta BANK nunca foi prioridade (ver ponto 3 abaixo).

**2. "Total do mês" em destaque no Dashboard.** A barra de total (Orçamento do mês) tinha o mesmo estilo visual das barras por categoria — pedido pra separar e destacar, "bater o olho e ver a diferença". Ganhou fundo próprio (`--fill-muted`), rótulo maiúsculo, valor bem maior (20.8px vs 13.5px das linhas normais) e barra mais grossa (14px vs 8px) — vira claramente uma linha diferente das outras, não mais uma barra igual no meio da lista.

**3. Regra travada: "entrada" nunca é inferida de transferência entre contas.** Luiz faz muita transferência entre as próprias contas (BTG↔C6, recebimento de cliente que passa pela conta corrente antes de ir pra outro lugar). Isso NUNCA pode virar `Transaction.type: "income"` só por ter chegado numa conta — só quando ele lançar manualmente "recebi R$X no dia Y". Como o sync de conta BANK (extrato corrente, diferente do sync de cartão de crédito que já existe) ainda não foi implementado, travei a regra direto no comentário de `pluggyTransactionSync.ts` pra não esquecer quando chegar a hora: futuro sync de conta BANK grava movimentação (se gravar) sempre como `isTransfer: true`, nunca como receita inferida — receita continua sendo sempre um lançamento manual explícito.

### Nomad/INCO/Wise: extrato PDF vira popup de atualização manual (01/09)

Luiz pediu pra trocar o fluxo de extrato por um popup direto: ele abre o app de cada corretora, olha o valor de cada investimento e digita ali mesmo — sem PDF, sem parser tentando adivinhar formato. Como é mês a mês, precisa continuar existindo histórico (mesma exigência de sempre) — cada "Salvar" grava um `PositionSnapshot` novo pro mês/ano de hoje, nunca sobrescreve o snapshot antigo.

- **Removido de vez** (não ficava sujeira parada): `nomadStatement.ts` (parser Apex Clearing), rotas `statement-preview`/`statement-confirm`, `StatementUploadModal.tsx`+css, e as dependências `multer`/`pdf-parse`/`@types/multer` do `package.json` — só serviam pra isso.
- **`GET /brokers/:id/positions`** (novo): última posição conhecida de cada ativo daquela corretora — não filtra pela janela de "ativo hoje" de 2 meses do Patrimônio, porque é justamente o ativo esquecido há mais tempo que mais precisa aparecer no popup pra ser atualizado. Ativo já zerado dos dois lados (marketValue e investedAmount) fica de fora. **Bug pego em teste manual antes de ir pro ar**: o valor voltava em BRL (é como fica salvo no banco) só que com o rótulo "USD" do lado — Luiz digitaria por cima olhando o valor errado (o app da Nomad mostra USD). Corrigido: desconverte de volta pra USD usando a `fxRateToBRL` gravada naquele snapshot específico antes de devolver.
- **`PUT /brokers/:id/positions`** (novo): recebe a lista completa da tela, faz upsert de `Security` + `PositionSnapshot` (mês/ano de hoje) um por um — `investedAmount` herda do snapshot anterior do mesmo ativo (não inventa custo de aquisição novo só porque o valor de mercado mudou), conversão USD→BRL usa a cotação de HOJE (não a antiga). Ativo novo (sem `securityId`) é criado na hora. Restrito às 3 corretoras (`MANUAL_POSITION_BROKERS`) — recusa em qualquer outra.
- **`ManualPositionsModal.tsx`** (novo, substitui `StatementUploadModal`): tabela editável (nome, tipo, moeda, quantidade, valor unitário, valor de mercado) pré-preenchida com o último valor conhecido de cada ativo + "atualizado MM/AAAA" por linha, botão "+ Novo ativo", aviso explícito de que zerar o valor (não remover a linha) é como marcar um investimento encerrado. Botão "Atualizar posições" em Configurações pras 3 corretoras — Patrimônio.tsx perdeu o botão de upload que só existia pra Nomad (consolidado em Configurações, mesma decisão de antes).
- Testado ao vivo: popup abriu com os 5 ativos reais da Nomad, valores corretos em USD (ex: título NVIDIA em $949,01, não o equivalente em BRL) — depois testado o salvamento via API direta com um ativo de teste descartável (criado, conferido que virou snapshot novo em 09/2026 sem tocar no histórico real de 07/2026, depois apagado do banco — `lastSyncedAt` do broker restaurado pro valor original, nada de real ficou alterado pelo teste).

### Cartão BTG/C6 agora "anda" com o mês no Orçamento — estimativa, não live (01/09)

Luiz reportou que o box de "usado" do BTG/C6 não muda ao navegar mês a mês em Orçamento — sempre o mesmo número. Raiz real: pra cartão Pluggy, `GET /credit-cards` ignorava totalmente `month`/`year` e sempre devolvia o "usado" AO VIVO de hoje, direto da Pluggy (só o cartão manual, Caixa, já era month-aware, via soma de `UpcomingInstallment`).

O problema de fundo: o banco não tem endpoint de "usado em outubro" pro futuro nem histórico real pro passado — é sempre "agora". E já tínhamos confirmado antes (30/08) que o BTG nem trava o parcelamento inteiro nesse número (métricas diferentes por natureza). Perguntei direto como ele queria que o box se comportasse ao navegar; Luiz escolheu **estimativa, deixando claro que é estimativa**.

- `GET /credit-cards`: pra mês diferente do atual, `usado(mês) = usado(hoje) − parcelas dessa corretora com vencimento entre hoje e o mês escolhido` (futuro) ou `usado(hoje) + parcelas entre o mês escolhido e hoje` (passado, "como teria sido antes das parcelas já pagas desde então"). Campo novo `estimated: boolean` avisa o frontend; nesse caso `minimumPayment`/`dueDate` (que só fazem sentido pra fatura de hoje) somem, pra não misturar dado ao vivo com projeção.
- Orçamento.tsx: badge "ESTIMADO" + nota explicando a limitação, só aparece fora do mês atual.
- **Bug lateral pego durante o teste** (não relacionado ao pedido, achado sem querer): `changeMonth` fechava sobre `month`/`year` do momento do clique — 2-3 cliques em sequência rápida no "›" (mais rápido que o React re-renderiza) computavam todos a partir do mesmo mês antigo, "perdendo" avanços. Corrigido com um `useRef` espelhando o período atual de forma síncrona. Confirmado ao vivo: 3 cliques rápidos em "Próximo mês" agora leva certinho de Set/2026 pra Dez/2026 (antes ia só até Out).
- Testado ao vivo: Set/2026 (mês atual) mostra os valores reais sem badge; Dez/2026 mostra BTG caindo de R$53.859,40 pra R$42.317,71 e C6 de R$34.764,22 pra R$26.505,62, com o badge e a nota.

### Popup de posições manuais: campos por corretora + tela legível (01/09)

Luiz mandou print do popup de atualização manual (Nomad/INCO/Wise, ver entrada anterior) — campos cortados, ilegíveis, e um pedido pra simplificar diferente por corretora, já que cada uma tem uma realidade diferente de dado:

- **Nomad**: tira Qtd./Valor unit., adiciona **Valor investido** editável (antes só existia auto-derivado, nunca digitável) — fica Ativo/Tipo/Moeda/Investido/Atual.
- **Wise**: só a reserva de emergência — tira Tipo (sempre "Renda Fixa", fixo), tira Qtd./Valor unit./Valor investido — fica só Ativo/Moeda/Valor atual.
- **INCO**: moeda sempre Real (sem seletor), sem Tipo (sempre "Renda Fixa"), sem Qtd., sem Valor unit. — fica Ativo/Investido/Atual. E os itens que **não são empreendimento de verdade** ("ATIVOS", "CDB 110%" — resíduo de um formato antigo, de 2024/2025, antes de virar item por empreendimento) somem da lista — sem apagar o histórico deles do banco, só saem do popup.
- Backend: `MANUAL_POSITION_CONFIG` (por broker) define moeda fixa/seletor, quais campos aparecem, tipo fixo e nomes a excluir; `GET`/`PUT /brokers/:id/positions` ficaram genéricos em cima dessa config — `investedAmount` agora é aceito como valor digitado (não só herdado do snapshot anterior) quando a corretora usa esse campo.
- **Tela cortada** (causa real, não só "aumentar fonte"): `.nameCell` tinha especificidade CSS menor que `.table td` (classe vs. classe+tipo), então o min-width maior do nome nunca era aplicado — corrigido pra `.table td.nameCell`. Colunas foram pra 170px (nome 260px), modal de 720px pra 920px, e os valores voltando de USD pra exibição pararam de vir com resíduo de ponto flutuante (`7513.170000000002` → `7513.17`, arredondado na desconversão).
- Testado ao vivo: as 3 telas renderizam as colunas certas (Nomad com Investido, Wise só Moeda+Atual, INCO sem ATIVOS/CDB 110% e sem seletor de moeda); medido via canvas que "Renda Fixa" cabe com folga (70px de texto em ~106px disponível); salvamento com `investedAmount` explícito testado via API (gravou 80 quando pedido, não teria calculado sozinho), depois removido do banco sem afetar dado real.

### Nomad/Wise: mais 2 rodadas de limpeza no popup de posições (01/09)

Luiz viu a lista real e apontou mais itens que não fazem sentido no popup:

- **Nomad**: "FDIC Insured Deposit" é a conta corrente (caixa parado, não investimento) e "USD" era um bucket de "valor total" agregado — os dois duplicavam/misturavam com a soma dos 3 títulos reais (o bond BRAZIL, o ETF ISHARES, o bond NVIDIA). Excluídos do popup (`excludeSecurityNames`), histórico intocado — igual ao INCO antes.
- **Wise**: só existe UM ativo de verdade aqui, o saldo da conta corrente — "CDB MAXIMA" e "FUNDO" não são tocados desde 03/2023 (carteira antiga, não existem mais). Excluídos, e o ativo que sobra ("CDB - Liquidez Diária") foi **renomeado pra "Conta Corrente"** direto no banco (mesmo `securityId`, mesmo histórico — não é um ativo novo, só o nome mudou pra refletir o que ele realmente é).
- Testado ao vivo: Nomad mostra só os 3 títulos reais, Wise mostra só "Conta Corrente" com o valor de julho intacto (R$5.515,35).

### Achado: Nomad duplicando total em setembro/2026 (01/09)

Luiz perguntou por que a Nomad estava em R$78 mil no Patrimônio — bem mais que a soma visível dos 3 ativos reais. Investigado: a Nomad tinha uma história em 2 fases. Até abril/2026, o saldo era rastreado como **um bucket só** ("USD", ~R$28-40mil/mês, desde jan/2025). A partir de julho/2026, quando o parser do extrato Apex Clearing entrou, o rastreio virou **por ativo** (BRAZIL, ISHARES, NVIDIA + "FDIC Insured Deposit" como caixa da corretora) — e o bucket antigo "USD" parou de ser salvo (maio-agosto/2026 não têm linha dele, corretamente).

Em setembro/2026 os dois formatos foram salvos **juntos, pela primeira vez** — quase certamente o popup novo (ManualPositionsModal) foi aberto e salvo carregando os 5 itens de então (incluindo USD e FDIC, que ainda não tinham sido excluídos da tela) com os valores antigos, sem editar nada. Resultado: R$38.634 (USD) + R$218 (FDIC) somados por cima dos 3 ativos reais, quase dobrando o total.

Corrigido, sem tocar em histórico legítimo:
- Apagada a linha de setembro/2026 de "USD" e "FDIC Insured Deposit" (o mês duplicado) — as linhas reais de jan/2025 a abril/2026 do "USD" continuam intactas pra evolução histórica.
- Como Luiz pediu pra remover FDIC de vez ("isso é a conta corrente"), apagada também a única linha real dele (07/2026, R$215) e a `Security` órfã resultante — diferente do "USD", que ainda tem história real anterior a preservar.
- Nomad volta a bater com os 3 ativos reais: **R$39.550,88** (antes R$78.388,83). Confirmado ao vivo no Patrimônio.

### "Primeira Milhão" reescrita: retorno real em vez de chute (01/09)

Luiz pediu pra simplificar e tornar "mais dinâmico e no cenário real": em vez de ele digitar, ano a ano, um "retorno assumido" (chute) e um "aporte no ano" numa tabela, usar a rentabilidade REAL da carteira que ele já tem + um único aporte mensal.

- **`WealthGoalYearly` removida** (tabela ano a ano com retorno chutado) — trocada por `WealthGoal.monthlyContribution` (um número só). Migração preserva a intenção que já existia: R$90.000/ano configurado virou R$7.500/mês.
- **Retorno médio real, não chute** (`computeAverageMonthlyReturnPct` em `wealthProjection.ts`): compara `marketValue` mês a mês dos últimos 12 meses de `PositionSnapshot`, mas **descontando a variação de `investedAmount`** (dinheiro novo que entrou) — senão um aporte grande num mês pareceria "rentabilidade" e infla a projeção pra sempre (double-counting: contaria o mesmo aporte 2x, uma vez como "entrou dinheiro" e outra como "taxa de crescimento" aplicada pra sempre daí pra frente). Precisa de pelo menos 2 meses de histórico; menos que isso, mostra aviso em vez de inventar taxa.
- **Projeção**: juro composto mês a mês com essa taxa real + o aporte mensal informado, até bater a meta (teto de 50 anos). Sem mais "extrapolação de meta configurada" — só existe uma taxa agora.
- Frontend: formulário virou 2 campos só (meta geral + aporte mensal), uma linha nova mostra o retorno usado ("retorno médio real: -0,15% ao mês (~-1,8% ao ano), média dos últimos 12 meses de dado real" — transparente sobre de onde vem o número), tabela "Projeção ano a ano" mantida (pediu pra "conseguir visualizar"), sem mais tag "estimado" por ano (não existe mais extrapolação, é uma taxa única).
- Testado ao vivo: retorno real calculado em -0,15%/mês a partir do histórico de 12 meses; projeção "chega lá em setembro de 2031" com aporte de R$7.500/mês; testado o salvamento (mudar aporte pra R$8.000 antecipou a data pra abril/2031, restaurado depois).

### 2 ajustes de visualização (01/09): carrossel "Por mês" e destaques por categoria

**1. "Por mês" (parcelas futuras) virou carrossel.** A lista de 15 meses quebrava em várias linhas desorganizadas. Criado `components/Carousel.tsx` — componente genérico (setas + dots, N itens por página), reaproveitável em qualquer lista curta do tipo "N por vez". Aplicado só em "Por mês" (5 por página, 3 dots pros 15 meses atuais) — "Por cartão" ficou como estava, tem poucos itens e não precisa.

**2. "Destaques do mês" mostra categoria, não o ativo.** Luiz viu "105756CG3" no Dashboard (é o CUSIP do bond BRAZIL da Nomad) e perguntou o que era — identificador técnico sem significado nenhum pra ele. Trocado: em vez de calcular a variação % por ativo individual, `wealth.ts` agora agrupa por categoria (mesma regra já usada na "Alocação de investimentos" — tipo do ativo, ou nome da corretora quando ela é "standalone" tipo Nomad/INCO) e mostra a variação da categoria inteira. Simplificou o código de quebra (não precisa mais da regra de "só ativo com dado datado deste mês" — comparar total por categoria não tem esse problema de identidade). Testado: "NOMAD +2,1%", "Renda Fixa -1,9%", "Cripto -1,5%" no lugar de tickers/CUSIPs.

**Confirmando a pergunta sobre proventos**: correto, não dá pra saber o valor exato de proventos (dividendos de ação, aluguel de FII) mesmo sabendo que um ativo é FII ou Ação — a Pluggy não manda esse dado no plano pessoal (`PositionSnapshot.dividends` fica `null`, documentado desde 25/08: "não vem no payload de `/investments`, precisaria de uma chamada extra em `/investments/{id}/transactions`"). Segue como pendência em aberto, não é bug.

### Login do app: senha de 6 dígitos + Face ID/Touch ID (01/09)

Luiz vai subir o app no servidor pra instalar no celular — antes disso, precisava de uma trava de acesso (até agora o app não tinha login nenhum, qualquer um com a URL entrava). Pediu FaceID ou senha de 6 dígitos; perguntei o estado do HTTPS no droplet (já tem domínio + certificado configurado) e a preferência (senha como mecanismo real + Face ID/Touch ID como atalho, não Face ID sozinho).

- **`AppAuth`** (novo, singleton igual `WealthGoal`): guarda só o hash bcrypt da senha de 6 dígitos. Criado no primeiro acesso (`POST /auth/setup`, só funciona uma vez — depois disso é `PUT /auth/pin`, autenticado + confirma a senha atual).
- **`WebauthnCredential`** (novo): uma linha por aparelho com Face ID/Touch ID cadastrado — `id` é o credential ID que o próprio navegador gera, `publicKey`/`counter` pra verificar login futuro, `deviceLabel` escolhido por ele ("iPhone do Luiz"). Cadastro (`POST /auth/webauthn/register-options` + `register-verify`) só funciona autenticado — não dá pra cadastrar um Face ID novo sem já ter provado quem é pela senha primeiro. Login por Face ID (`login-options` + `login-verify`) é público (é a própria tela de bloqueio usando).
- **Sessão**: token HMAC simples (`services/session.ts`), sem depender de `jsonwebtoken` — pra guardar só "autenticado até quando", um HMAC audita mais fácil que um JWT completo. Cookie httpOnly, `secure` só quando `APP_ORIGIN` é https://, 90 dias de validade (é o celular dele, não devia pedir senha toda hora).
- **Freio de força-bruta** (`services/loginThrottle.ts`): senha de 6 dígitos é só 1 milhão de combinações — sem freio, um script testa todas em minutos. 5 tentativas erradas trava 15 minutos, por IP, em memória (reseta num restart do servidor, aceitável).
- **Gate global**: `server.ts` monta `/api/auth/*` (público) e `/api/health` ANTES do middleware `requireAuth`, que trava todo o resto — testado direto por IP: `/api/brokers` sem cookie válido devolve 401, com cookie válido devolve 200. `app.set("trust proxy", 1)` porque em produção o backend fica atrás do nginx — sem isso, o freio de tentativas por IP travaria todo mundo junto (o IP visto seria sempre o do proxy).
- **`WebAuthn` (`@simplewebauthn/server`/`@simplewebauthn/browser`, v13)**: exige HTTPS de verdade (contexto seguro) — documentado no README que a senha de 6 dígitos continua funcionando sozinha se o HTTPS não estiver pronto, Face ID é só um atalho opcional em cima. `APP_ORIGIN` no `.env` (novo) define o domínio esperado — precisa bater exatamente com a URL real (protocolo + host).
- **Frontend**: `AuthGate` (novo, envolve o app inteiro em `main.tsx`) decide entre 3 telas: `SetupScreen` (sem senha ainda), `LoginScreen` (senha + botão de Face ID quando tem aparelho cadastrado), ou deixa passar (sessão válida). `PinInput` — 6 caixas com foco automático, mesmo padrão de app de banco. `SecuritySettings` (nova seção "Segurança" em Configurações): trocar senha, listar/cadastrar/remover aparelhos com Face ID, sair.
- **Ressalva documentada no README**: enquanto não existe senha configurada, quem abrir a URL primeiro é quem define — sem "esqueci a senha" (usuário único). Orientação: definir a senha imediatamente após subir no servidor.
- Testado ao vivo, ponta a ponta: setup (senha 2x pra confirmar) → app libera → trocar senha → sair → login com a senha nova → funciona. Rate limit testado direto (6ª tentativa errada bloqueia por 15min, inclusive pra senha certa). Rota protegida sem cookie confirmada em 401, com cookie em 200. Dados de teste removidos do banco antes de terminar — banco fica vazio, pronto pro Luiz definir a senha de verdade.

### Deploy real em produção (02/09): droplet compartilhado + bug do VITE_API_URL

Luiz já tinha SSH nesse droplet pra outros projetos (`aberto-cms`/Strapi, `aberto-site` staging) — usei o mesmo servidor em vez de um novo. Descoberto olhando `SERVIDOR_INFO.md` do `aberto-cms` (documentação que ele já tinha): nginx com `sites-available`/`sites-enabled`, certbot, pm2 com `ecosystem.config.js` único em `/root/ecosystem.config.js`, e um webhook próprio (`/root/nodewebhooks/webhook.js`, porta 8080) que hoje só sabe fazer deploy automático do `aberto-cms` especificamente (hardcoded), não genérico pra qualquer repo.

- **Domínio**: Luiz não queria comprar domínio novo — usou um CNAME em `command.luizrodrigues.com` (domínio que ele já tem, DNS na própria Digital Ocean) apontando pro mesmo droplet. Resolve certo (`CNAME → luizrodrigues.com → A → 143.110.146.35`), certbot emitiu certificado real sem problema.
- **Node 22 só pro build do frontend**: o droplet só tinha Node 20.14.0 (via nvm) — Vite 8/`@vitejs/plugin-react` 6 exigem `^20.19.0 || >=22.12.0`. Instalado Node 22 ADICIONALMENTE via nvm (`nvm install 22`), sem tocar no default (continua resolvendo pra 20.14.0 pros outros apps) — usado só pra rodar `npm run build` do frontend. O backend roda em produção com o Node 20 de sempre (mesmo pm2, sem mudança pros outros processos).
- **Achado real, corrigido antes de declarar pronto**: `root /root/apps/financial-hub/frontend/dist` no nginx dava **permission denied** — `/root` é `700`, o worker do nginx roda como `www-data` e não consegue nem atravessar o diretório, só falha ao tentar ler `index.html`. O site estático `luizrodrigues.com` já resolvia isso usando `/var/www/` em vez de `/root/apps` — copiado o `dist` buildado pra `/var/www/command.luizrodrigues.com` (dono `www-data`), nginx aponta pra lá.
- **Bug real, achado só depois de "pronto" (Luiz reportou tela em branco)**: o build de produção do frontend não tinha `VITE_API_URL` definido, então caiu no default de dev (`http://localhost:3333/api`) — no celular de quem abre o app isso não existe, ficava preso em "Não consegui falar com o servidor" pra sempre (o `AuthGate` nunca conseguia nem checar `/auth/status`). Corrigido com `frontend/.env.production` (`VITE_API_URL=/api`, caminho relativo — funciona em qualquer domínio já que frontend e backend ficam no mesmo domínio via nginx) — commitado no repo (não é segredo, é só o modo de build). Confirmado no bundle servido: sem `localhost:3333`, com `/api` embutido certo.
- **`ecosystem.config.js` e nginx site editados de forma só-aditiva**: nova entrada `financial-hub` adicionada ao array de apps (backup do arquivo original guardado antes), `pm2 start --only financial-hub` (nunca `restart all` ou reiniciar o arquivo inteiro) — conferido depois que `aberto-cms`/`aberto-cms-staging`/`aberto-site-staging` continuaram rodando com o mesmo PID/uptime, sem nenhum restart.
- **Deploy automático (`git push` → atualiza sozinho) ainda não configurado pro Financial Hub** — o webhook existente é hardcoded pro `aberto-cms`. Fica como próximo passo (não bloqueante) generalizar o webhook ou criar um separado.
- **Branch em produção é `orcamento-real-import`, não `main`** — é onde está todo o trabalho recente (categorias, sync Pluggy, login, etc.); `main` está bem defasada. Mesclar via PR fica pra quando o Luiz quiser.

### Base de dados real subida pra produção (02/09)

Luiz já tinha aberto o app e configurado a senha real antes de eu subir os dados — não podia simplesmente copiar o `dev.db` por cima, ia apagar a senha dele.

- **Confusão própria, resolvida sem perda de dado**: `DATABASE_URL="file:./prod.db"` resolve relativo à pasta do `schema.prisma` (`backend/prisma/`) quando é a APLICAÇÃO rodando que abre a conexão — então o banco real sempre esteve em `backend/prisma/prod.db`. Eu, verificando por fora, chequei `backend/prod.db` (sem a pasta `prisma/`) — um caminho que não existia, e o próprio `sqlite3` CLI criou um arquivo vazio ali só de tentar abrir. Pareceu que o banco tinha sumido; na real nunca existiu nesse caminho. Confirmado via `/proc/<pid>/fd/` (o processo rodando tinha o arquivo certo aberto o tempo todo) antes de mexer em qualquer coisa.
- **Preservado o `AppAuth` real** ao subir os dados: parei o processo, fiz backup do `prod.db` real, copiei o `dev.db` local por cima, depois `ATTACH DATABASE` no backup pra reinserir só as tabelas `AppAuth`/`WebauthnCredential` de volta (a senha que o Luiz já tinha configurado) — nunca vi o hash da senha dele em texto explorável, só usei `ATTACH`+`INSERT SELECT` pra mover a linha inteira entre bancos.
- Confirmado depois do restart: `hasPinConfigured: true` intacto, 419 transações e 111 categorias reais batendo com o local. Backup temporário apagado depois de confirmar.

### Módulo Projetos (02/09): freela integrado ao Command OS

Luiz definiu Projetos como "o único lugar que vou subir manualmente cada novo projeto" — a entrada de dinheiro de freelance que alimenta o resto do Command. Fonte de verdade: planilha real do Google Sheets ("PLANEJAMENTO - 2026"), já organizada e com dados reais (8 clientes, 22 projetos, 21 recebimentos, 1 fornecedor). Schema (`Client`/`Project`/`ProjectReceipt`/`TaxPayment`/`Supplier`/`ProjectSupplierCost`/`SupplierPayment`) e as FKs de ponte em `Transaction` (`projectReceiptId`/`taxPaymentId`/`supplierPaymentId`) já existiam de uma sessão anterior — faltava toda a lógica e a UI.

- **Regra de imposto (a parte não-óbvia)**: cliente nacional paga DAS fixo de 6% (calculado ao vivo, não precisa de registro). Cliente do exterior ("gringa") tem DAS **variável**, só sabido quando chega o boleto real — a planilha assumia 6% pra todo mundo, mas Luiz confirmou que está errado (ex: 3,4% da última vez). Por isso `Client.isForeign` marca os 3 clientes estrangeiros (HKEK, PICKLEBALL FORUM, SOILYTIX). Um `TaxPayment` (`competenceMonth`/`Year`, `totalRevenue`, `amountPaid`, `paymentDate`) é rateado proporcionalmente entre os projetos que faturaram naquele mês pela participação de cada um na receita — testado ao vivo: R$3.107,00 de DAS em maio/2026 (receita real R$91.393,00) dividiu certinho entre os 4 recebimentos da HKEK daquele mês (R$973,31 + R$938,43 + R$798,87 + R$396,39 = R$3.107,00 exato). **Revisado em 02/09 (2ª rodada)**: a versão inicial deixava `taxAmount`/`net` em `null` ("a definir") pra mês/parcela sem DAS real ainda — Luiz pediu pra mudar: "usa a base que temos, depois atualizamos". Agora `computeProjectTax` sempre resolve um número, usando 6% como estimativa (mesma base do nacional) pra qualquer parte do contrato sem DAS real cobrindo o mês (incluindo o que ainda não foi recebido) — e atualiza sozinho pro valor real assim que o boleto daquele mês é lançado. Um flag `taxEstimated`/`hasEstimatedTax` marca quando o número é chute, sem travar a tela.
- **Confirmado de novo**: sem Prolabore/Caixa (60/40) — Luiz já tinha dito antes que nunca usou isso, todo líquido vira dinheiro pessoal direto (ver decisão de 25/08 acima).
- **Bridge com o resto do Command**: cada recebimento (`ProjectReceipt`) e pagamento a fornecedor (`SupplierPayment`) cria uma `Transaction` de verdade (entrada/saída) na hora, categorizada em `Projetos > {Cliente}` (entrada) ou `Empresa > Fornecedores`/`Imposto` (saída) — categorias criadas sob demanda, reaproveitando o CRUD de categorias já existente. Deletar o recebimento/pagamento remove a `Transaction` ligada também — testado (criar recebimento de R$1,00, confirmar na tela, apagar, confirmar 0 órfão no banco).
- **Projeto "finalizado" é derivado, não um campo**: só é finalizado quando o total recebido bate o valor do contrato (ou já foi cancelado não conta). Bug pego em teste ao vivo antes de declarar pronto: o filtro de "projetos ativos" no resumo (`/projects-summary`) usava só o campo bruto `status === "em_andamento"`, então todos os 22 projetos importados apareciam como "ativos" mesmo com 16 já finalizados de verdade — corrigido pra usar a mesma lógica derivada (recebido < valor do contrato) usada em todo o resto do endpoint. Confirmado por curl: contagem caiu de 22 pra 6, batendo com `openCount`.
- **Frontend** (`pages/Projetos.tsx`, nova, substitui o `PlaceholderPage` — removido do projeto): 3 seções — Visão Geral (4 caixas de estatística espelhando a aba da planilha: receita bruta/líquida, imposto pago, fornecedor pago/a pagar, recebido/a receber, dias trabalhados, finalizados/em aberto, + gráfico de pizza "ganhos totais por cliente"), Projetos (lista expansível com status, criação com "+ Novo cliente" inline, detalhe com recebimentos e fornecedores por projeto, cada um com formulário inline de adicionar), Impostos/DAS (tabela + formulário com preview ao vivo do faturamento do mês antes de registrar o pagamento).
- **Verificado ponta a ponta com dados reais** (não só a importação): todos os números da API batem exatos com a planilha (receita bruta R$246.972,48, a receber R$60.150,00, dias trabalhados 642, 16 finalizados/6 em aberto, contrato de cada um dos 8 clientes) — e testado ao vivo no navegador: criar/apagar recebimento, registrar DAS com rateio correto, criar projeto novo, adicionar fornecedor a um projeto — tudo com dado de teste descartável, removido do banco antes de terminar (0 resíduo).

### Projetos, 2ª rodada de ajustes (02/09): feedback de uso real

Depois de usar a tela pela primeira vez, Luiz voltou com 8 pontos — a maioria "isso não dá pra ver"/"como eu faço X" típico de quem realmente usou, não just polimento cosmético:

- **Imposto "a definir" virou estimativa (ver bullet revisado acima)** — não trava mais em `null`.
- **Rendimento/dia já é projeção, não realizado**: Luiz perguntou "se eu tenho o valor e a data pro projeto, logo eu sei quanto terei de rendimento no dia certo?" — resposta é sim, e o cálculo já fazia isso certo desde o início (`net` sempre foi contra o `contractValue` inteiro, não o `received`); só não aparecia pros projetos estrangeiros porque `taxAmount` ficava `null`. Resolvido de graça pelo fix do imposto acima — nenhuma mudança extra precisou nesse cálculo.
- **Lista de projetos**: nome do cliente agora aparece em destaque (era o nome do projeto que aparecia primeiro, e "não consigo visualizar do que se trata" — o cliente é a informação que identifica o projeto de relance). Projeto finalizado fica com opacidade reduzida (`.cardFinalizado`, opacity 0.55) e a ordenação (`/projects`, backend) põe todo finalizado no fim da lista, mantendo mais recente primeiro dentro de cada grupo.
- **Modais em vez de formulário inline no accordion**: "Novo recebimento", "Novo fornecedor no projeto" e "Pagamento — {fornecedor}" viraram popups (mesmo padrão visual do `ManualPositionsModal` — overlay + sheet), abertos por um botão claro (`+ Adicionar`, `+ Adicionar fornecedor`, `+ Pagamento`) em vez do formulário sempre visível dentro do card expandido. Resolve de quebra a pergunta "como eu adiciono o pagamento pro fornecedor?" — o botão já existia mas ficava perdido misturado com o resto dos campos do fornecedor; virando modal com título próprio ("Pagamento — Fabio") ficou óbvio.
- **Gráfico de linhas "Recebido por mês"**: reaproveitado o mesmo `SmoothLineChart` que Dashboard/Patrimônio já usam, com o `monthlyReceived` que a API já calculava (só não estava plotado na própria página de Projetos).
- **Box "Outros" renomeado pra "Resumo"**: Luiz achou o nome "Outros" sem sentido pro que aquele card mostrava (média mensal, dias trabalhados, finalizados/em aberto) — virou "Resumo" e ganhou o gráfico de linhas dentro dele.
- **"Total de entradas" ganhou imposto previsto vs. pago real**: antes só mostrava receita bruta/líquida. Agora mostra também `taxEstimatedTotal` (soma do imposto de todos os projetos não cancelados, na mesma base estimada/real do item acima) e `taxPaidTotal` (soma de todo `TaxPayment.amountPaid` já lançado — é o mesmo número que vira `Transaction` na categoria "Imposto" do Orçamento, então bate com o que Luiz vê lá).
- Todos os 8 itens testados ao vivo no navegador com dado descartável (recebimento, fornecedor e pagamento de teste no projeto MODAL) — removido do banco antes de terminar, 0 resíduo confirmado por SQL.
- **Deploy em produção** (mesma sessão): `git pull` + `prisma migrate deploy` + `prisma generate` + `npm run build` (backend com Node 20, frontend com Node 22) + `rsync` do `dist` pra `/var/www/command.luizrodrigues.com` + `pm2 restart financial-hub` (só esse processo — os outros 3 do droplet mantiveram PID/uptime). Backup do `prod.db` feito antes da migração, apagado depois de confirmar 419 transações e o PIN (`AppAuth`) intactos.

### Instância de demonstração (02/09): demo.luizrodrigues.com, banco 100% fake

Luiz pediu um segundo "usuário" — senha 123456, vendo o Command funcionando de verdade mas com dado fake, sem risco nenhum pro banco real dele ("o meu vai permanecer intacto"). O app hoje é single-tenant (um banco só, um `AppAuth` só, singleton igual `WealthGoal`) — não dá pra simplesmente "adicionar uma senha nova" no mesmo banco, ela abriria pros dados reais. Solução: **instância separada** (mesmo código, banco/domínio/processo próprios), não multiusuário de verdade — mais rápido, e garante isolamento total (arquivos diferentes, não lógica de filtro que pode ter bug).

- **Infra**: subdomínio novo `demo.luizrodrigues.com` (CNAME criado pelo Luiz, mesmo padrão do `command`), nginx próprio (`sites-available/demo.luizrodrigues.com`, proxy pra porta 3334) + certbot (cert Let's Encrypt próprio). Segundo processo pm2 (`financial-hub-demo`) rodando o MESMO checkout de código (`/root/apps/financial-hub`), só que com env vars diferentes (`PORT=3334`, `DATABASE_URL=file:./demo.db`, `APP_ORIGIN`/`FRONTEND_URL` do domínio demo, `SESSION_SECRET` gerado à parte) — passadas direto no `ecosystem.config.js` (aditivo, nunca tocou nos outros 4 apps do droplet), não por um `.env` separado: dotenv só define uma env var se ela ainda não existir no processo, então o valor que o pm2 injeta sempre vence o do `.env` do backend real pra essa instância.
- **Segurança da chave Pluggy**: `PLUGGY_CLIENT_ID`/`PLUGGY_CLIENT_SECRET` do processo demo ficam **vazios de propósito** — se alguém clicar em "Sincronizar"/"Adicionar corretora" na demo, a chamada pra Pluggy falha (502 tratado, sem crash), em vez de usar sem querer a conta Pluggy real do Luiz. `services/scheduler.ts` também não faz nada na demo (só sincroniza `Broker` com `dataSource: "pluggy"`, e nenhum foi criado lá — só `manual_statement`).
- **Nome do greeting configurável**: "Bom dia/Boa tarde/Boa noite, Luiz" no `AppLayout.tsx` virou `VITE_DISPLAY_NAME` (default continua "Luiz" quando a env var não existe — build normal do app real não muda em nada). Frontend da demo buildado com `vite build --mode demo` (lê `.env.demo`, não `.env.production`) com `VITE_DISPLAY_NAME=Convidado` — dois builds distintos, mesma árvore de código, cada um com seu `.env` de modo.
- **Dado fake** (`tmp-import/seed-demo.cjs`, gitignored, mesmo padrão do `import-projects.cjs`): roda só em banco vazio (guarda de segurança própria no script — recusa rodar se já existir alguma `Transaction`). Cobre os 3 módulos: ~20 categorias + orçamento de 3 meses + ~100 transações de 5 meses (Orçamento), 2 corretoras fake + 5 ativos + 6 meses de posição + meta de patrimônio (Patrimônio), 5 clientes fake (2 estrangeiros) + 8 projetos + recebimentos + 1 fornecedor + 1 DAS real de cliente estrangeiro pra mostrar o rateio funcionando (Projetos) — tudo com nome/valor inventado, nada derivado do dado real do Luiz.
- **Verificado**: banco real (`prod.db`, 445 transações) e banco demo (`demo.db`, 98 transações fake) são arquivos totalmente separados, confirmado por SQL antes e depois; PIN 123456 criado via `POST /auth/setup` (o endpoint oficial, não inserção direta no banco) e testado ao vivo em `https://demo.luizrodrigues.com` — greeting "Boa noite, Convidado", Dashboard/Orçamento/Patrimônio/Projetos todos com dado fake coerente, zero erro de console. Script de seed e backup temporários apagados do servidor depois de confirmar.
- **Limitação conhecida, sem impacto real**: a categoria de cada transação fake é sorteada independente do nome do comerciante (ex: "iFood" pode cair em "Eletrônicos") — puramente estético, não afeta nenhum cálculo nem trava nenhuma tela.

### Projetos, 3ª rodada (02/09): design system + UX da lista

Depois de ver a tela de novo, Luiz voltou com 6 pontos de polimento visual/UX — o achado técnico principal: os formulários novos de Projetos quebravam uma regra do design system sem eu perceber.

- **Causa raiz do scroll horizontal nos modais**: `<Input>`/`<Select>` só participam direito de um `.formRow` (flex-wrap) quando têm a prop `label` — sem ela, o campo renderiza "nu" (sem o wrapper `.field` que dá `flex:1;min-width:160px`), e a regra `.input { width:100% }` vira `flex-basis:100%` do próprio campo — cada campo tentando ocupar a linha inteira sozinho. Todo o resto do app (Patrimônio, Orçamento) sempre usou `label` em formulário de verdade; os modais novos de Projetos usavam `placeholder` solto, quebrando essa regra sem querer. Corrigido em todos os campos (`NewProjectForm`, `AddReceiptModal`, `AddSupplierCostModal`, `AddSupplierPaymentModal`, `NewTaxPaymentForm`) — e o `<Select>` (que não aceitava `label`) ganhou a mesma prop do `<Input>`, componente de design system atualizado pra sempre, não só um remendo local. Modal também ganhou mais largura (480px → 560px) de folga. Testado: 3 campos lado a lado (Fornecedor + Nome + Valor) sem overflow, mesma altura, mesmo alinhamento — confirmado por medição direta de `getBoundingClientRect`, não só visual.
- **Botões "Adicionar" redesenhados**: eram um `.smallBtn` cinza solto embaixo da lista — viraram `.addBtnSmall` (mesma cor de destaque do `.addBtn` usado em "Novo projeto"/"Registrar DAS", só um pouco mais compacto) posicionados do lado direito do título da subseção ("Recebimentos"/"Fornecedores"), igual ao padrão já usado no resto do app. Espaçamento entre as duas subseções aumentado (`--space-4` → `--space-5`).
- **Pausar/Cancelar visível na lista, sem expandir**: header do card virou 2 linhas — linha 1 (cliente + status + ícones de ação, sempre visível), linha 2 (nome do projeto + datas à esquerda, valor à direita). Ação de pausar/cancelar virou ícone (`Pause`/`Play`/`Ban`, 24px, mesmo padrão do botão de excluir recebimento) em vez de botão de texto escondido dentro do card expandido — só aparece pra projeto ativo (em andamento/pausado; finalizado e cancelado não têm ação, corrigindo de quebra um bug pequeno onde "Pausar" aparecia até em projeto já cancelado). Cancelar ganhou confirmação (`confirm()`) — fica mais fácil de clicar sem querer agora que está sempre visível.
- **"Resumo" + "Total de entradas" mesclados num box só**, movido pro topo da Visão Geral — mesmo padrão de duas fileiras de `statGrid` + gráfico que o Dashboard já usa na própria seção de Projetos.
- **Entradas em Orçamento** (`Total de entradas do mês` novo, topo do grid): "quanto entrou" nunca aparecia na página de Orçamento (só olhava despesa) — agora mostra o total de receita real do mês (`Transaction` tipo income) + comparação com mês anterior + uma linha específica "dos quais R$X vieram de Projetos" (via `projectReceiptId`), fechando o ciclo que o módulo Projetos criou (recebimento de projeto sempre virou `Transaction` de entrada real — agora isso fica visível onde o dia a dia é acompanhado, não só em Projetos).
- Testado ao vivo: modal sem overflow horizontal confirmado por medição, pausar→retomar testado de ponta a ponta num projeto real e revertido ao estado original (sem alteração líquida), ícones de ação visíveis nos 6 projetos ativos sem expandir nenhum, "Entradas do mês" batendo exato com o recebido de agosto (R$10.250,00, 100% de Projetos naquele mês).

### Categorização automática: bug real achado respondendo uma pergunta (03/09)

Luiz perguntou "quando o sistema identifica uma nova compra no cartão, ele categoriza automático, ou eu sempre tenho que verificar?" — resposta curta: **parcialmente automático**. No sync (`pluggyTransactionSync.ts`), toda transação nova tenta resolver categoria por 2 fontes, nessa ordem: (1) a categoria que a própria Pluggy já manda (mapeada via `PLUGGY_CATEGORY_MAP`), (2) uma `CategorizationRule` cujo padrão bate com a descrição (`suggestCategory`). Só o que não bate em nenhuma das duas fica "sem categoria" e aparece no banner/modal de revisão — o resto entra categorizado sozinho, sem pedir confirmação.

- **Bug achado investigando pra responder a pergunta**: `reinforceRule()` (a função que "aprende" — grava/reforça uma `CategorizationRule` toda vez que o usuário confirma ou corrige uma categoria) **existia no código mas nunca era chamada em lugar nenhum**. Ou seja: categorizar manualmente "Uber" uma vez em "Revisar orçamento" não ensinava nada — na próxima compra da Uber, caía em "sem categoria" de novo, pra sempre, só ensinado pelas regras que já vieram pré-populadas da planilha original.
- **Corrigido**: `PUT /transactions/group` (revisão de transação real) e `PUT /upcoming-installments/group` (revisão de parcela futura) agora chamam `reinforceRule(descrição, categoryId)` antes de aplicar a categoria — usando a descrição crua (a mesma string que `suggestCategory` compara no sync). Confirmado o comportamento certo, com dado de teste descartável: categorizar uma transação nova cria a regra (confidence 0.5); categorizar de novo o mesmo comerciante reforça a mesma regra (confidence 0.5 → 0.55) em vez de duplicar. Dado de teste removido depois.
- Vale ressaltar: isso só ajuda a partir de agora — a categorização aprendida de um comerciante não é retroativa pras transações antigas dele que já ficaram "sem categoria" (mesma regra do `CATEGORIZATION_TRACKING_START`, 01/09).

### Projetos, 4ª rodada (03/09): modal de novo projeto + entradas visíveis

- **"Novo projeto" virou modal** — era um formulário sempre visível abaixo do header da seção "Projetos" (`${cards.card} ${styles.form}` solto na página); agora abre no mesmo `Modal` genérico já usado em recebimento/fornecedor/pagamento. Mudança mecânica (só trocou o wrapper, mesma lógica/campos) — confirmado sem overflow horizontal no modal com 3 campos (Cliente novo: nome + estrangeiro).
- **"Total de entradas" na Visão Geral**: só existia "Total de saídas" (imposto + fornecedor) — Luiz notou a falta do espelho do lado de entrada. Novo card ao lado mostra Recebido este mês (com seta de comparação vs. mês anterior, `MonthDelta`), Recebido no ano, Total a receber — esses dois últimos vieram do antigo card "Atual" (removido, o resto do seu conteúdo — fornecedor pago/a pagar — foi pra dentro de "Total de saídas", que ganhou "Total a pagar (fornecedor)" que também estava solto lá). Resultado: os dois cards ficaram espelhados (entradas de um lado, saídas do outro), sem card "Atual" ambíguo no meio.

### Passe de responsividade + espaçamento (04/09): o bug real por trás do scroll horizontal

Luiz mandou prints do app no celular apontando 5 problemas. O mais sério ("scroll horizontal no mobile") não era feeling, era um bug de CSS Grid raiz — vale registrar como foi achado porque o mesmo padrão pode voltar em qualquer card novo com tabela.

- **Causa raiz do scroll horizontal**: `.card` (usado em toda página como item de `.grid`, `display:grid`) não tinha `min-width: 0`. Um item de grid tem "tamanho mínimo automático" por padrão = o maior min-content de TUDO que tem dentro dele — mesmo coisas várias camadas abaixo. A tabela de "Comprometido em parcelas futuras" (Orçamento) tem `th` com `white-space: nowrap` e 5 colunas; mesmo estando dentro de um `.tableWrap` com `overflow-x: auto` próprio (que deveria isolar o scroll), o `overflow:auto` está no DESCENDENTE, não no item de grid direto (`.card`) — e só overflow no item de grid direto suprime esse tamanho mínimo automático. Resultado: a tabela empurrava a largura da coluna do grid inteira (~600px), e como cards full-width ocupam a coluna inteira, TODO card da página virava ~600px de largura numa tela de 375px, mesmo cards sem tabela nenhuma (confirmado isolando elemento por elemento via `display:none` + medir `scrollWidth`, não só olhando). Fix: `min-width: 0` no `.card` (cards.module.css) — item de design system, resolve pra qualquer card/tabela futura, não só esse caso.
- **Fontes menores no mobile**: `.heroValue` (2rem→1.5rem), `.statTileValue`, `.totalLabel` (valor da barra "Total do mês") e `.pageTitle` (Projetos/Patrimônio/Configurações) ganharam uma regra `@media (max-width: 480px)` reduzindo o tamanho — só os números/títulos grandes, não o texto de leitura normal.
- **Padding consistente em campo de formulário**: `.input`/`.select` (Input.module.css, usado em TODO campo do app) usava `padding: 0 var(--space-3)` (12px) enquanto os botões pill ao lado usam `var(--space-4)` (16px) — o campo sempre parecia mais "espremido" que o botão vizinho. Igualado pra `var(--space-4)`, e o gap entre label e campo (`.field`) foi de 4px pra 6px. Efeito colateral positivo: resolve sozinho a maior parte da sensação de "esmagado" nos modais, porque é o MESMO componente usado em todo formulário do app.
- **Accordion do Orçamento**: `.accordionHeader` tinha padding uniforme de 12px (a setinha ficava colada 12px depois da borda do card, mas o card já tem 24px de padding próprio — a soma dava só 12+24, parecia pouco perto do padding generoso do resto do app). Padding horizontal subiu pra 16px (`var(--space-4)`), e o indent do corpo do accordion (`.accordionBody`) recalculado pra continuar alinhado embaixo do nome da categoria.
- **Card de projeto reestruturado** (pedido específico): linha 1 agora é "Cliente • Projeto" à esquerda + status/pausar/excluir à direita (era "Cliente" sozinho na linha 1, nome do projeto tinha ido pra linha 2 na rodada anterior — Luiz pediu pra juntar os dois na mesma linha com "•"); linha 2 é só data à esquerda + valor à direita. O ícone de cancelar trocou de `Ban` (🚫) pra `Trash2` (lixeira) — mesmo ícone já usado pra remover recebimento, por consistência.
- **Recebimentos e Fornecedores em boxes cinza separados**: as duas listas dividiam o mesmo fundo branco do card, sem nenhuma fronteira visual — pareciam uma coisa só. Cada `.detailSection` agora tem fundo `var(--fill-muted)` (cinza claro) + padding próprio, com o gap de `var(--space-5)` entre as duas (já existente) criando a margem pedida. Dentro de Fornecedores, cada `.supplierBlock` (que também usava fill-muted) mudou pra `var(--surface)` (branco) + borda, pra contrastar com o novo fundo cinza do container em vez de se misturar nele.
- Testado ao vivo em viewport mobile real (375×812): `scrollWidth` medido em Dashboard/Orçamento/Patrimônio/Projetos (colapsado, expandido, com modal aberto) — todos ≤ 358px, sem scroll horizontal em lugar nenhum. Console sem erro. PIN de teste removido do banco ao final.

### 2 ajustes de acabamento (04/09): hierarquia "Cliente • Projeto" + padrão de caixa compacta

- **"Cliente • Projeto" ganhou hierarquia visual**: os dois vinham no mesmo tamanho/cor (`.projectName` pra tudo) — Luiz pediu pra deixar o nome do projeto menor e cinza, só o cliente em destaque. Virou 3 `<span>`s (`.projectName` pro cliente, `.projectNameSep` pro "•", `.projectNameSecondary` novo — 12,5px, `var(--ink-soft)`) dentro de um `.projectHeaderTitle` que é quem agora carrega o `flex:1;min-width:0`; o nome do projeto trunca com "..." se não couber, o cliente nunca trunca.
- **Padrão de caixa compacta definido**: `.totalRow` ("Total do mês" no Dashboard) tinha padding `var(--space-4)` (16px) e `border-radius: var(--r-lg)` (28px) — 28px de raio numa caixa de ~80px de altura ficava desproporcional (quase uma pílula), e o padding apertado dava a sensação de espremido. Novo padrão pra esse TIPO de elemento (destaque de valor único dentro de um card — diferente de tile de grid pequeno tipo `.statTile`, e diferente do `.card` em si): `border-radius: var(--r-sm)` (12px) + `padding: var(--space-5)` (24px, igual ao `.card`). Registrado aqui pra próxima caixa desse tipo replicar em vez de inventar um radius/padding novo.

### Bug real achado respondendo uma pergunta: transação presa numa data errada (04/09)

Luiz perguntou por que o pagamento da fatura BTG (R$3.769,98) não apareceu no gráfico de meta diária, "a mesma coisa com o mastercard". Investigação com dado real (não só a pergunta) — comparei as 427 transações reais de cartão (BTG + C6, via chamada direta e só-leitura na API da Pluggy) contra o que está gravado em produção.

- **Parte 1 (comportamento esperado)**: "Pagamento" de fatura é `isTransfer: true` de propósito — cada compra real que gerou a fatura já devia ter virado seu próprio lançamento na data real; contar o pagamento da fatura TAMBÉM como gasto duplicaria (uma vez na compra, outra no pagamento). Confirmado que C6/Mastercard segue exatamente o mesmo padrão ("Inclusao de Pagamento Ciclo Corrente"/"Pagamento recebido" também `isTransfer: true`).
- **Parte 2 (bug real, achado investigando a parte 1)**: a parcela de agosto da Usina Solar (BTG, R$3.847,10, `SolDistribuidoraMaringaBRA`) estava gravada com `date = 03/02/2026` — 6 meses errada — enquanto a Pluggy reporta ela (mesmo `externalId`) com `date = 22/08/2026` agora. Causa: nosso sync (`pluggyTransactionSync.ts`) só verifica se o `externalId` já existe e pula se sim — nunca ATUALIZA uma transação já sincronizada, mesmo que a Pluggy tenha corrigido a data dela depois (parece ter acontecido aqui: a Pluggy retornou essa parcela pela primeira vez com uma data provisória, ligada à data de conexão da conta — junto de mais ~17 parcelas antigas da mesma Usina Solar, todas empilhadas em 03/02, isso sim é limitação normal de backfill histórico da Pluggy, sem solução nossa —, e só corrigiu a data de verdade quando a parcela realmente aconteceu). Resultado prático: a parcela de agosto nunca apareceu no dia certo do gráfico de meta diária.
- **Auditoria completa, não só esse caso**: cruzei as 427 transações Pluggy reais (BTG 37 + C6 390) contra produção — **0 faltando no banco, 0 valor divergente, só essa 1 data divergente**. Caso isolado, não sistêmico; C6 (uso diário, 390 transações) 100% limpo.
- **Corrigido**: `UPDATE` direto em produção só nessa 1 linha (`date` de 03/02 pra 22/08), backup feito antes e apagado depois de confirmar. Nenhuma mudança de código — Luiz optou por corrigir só o caso pontual por enquanto, não mudar a lógica do sync pra auto-atualizar (ficaria como possível melhoria futura se o padrão se repetir).

### Ícone da tela de início do iPhone (04/09): raio grande demais + fundo preto

Luiz mandou print de como o ícone aparece na tela de início do iPhone — raio ocupando quase o ícone inteiro, fundo preto (devia ser branco). Causa: `icon-192.png`/`icon-512.png` (usados pelo manifest da PWA) tinham o raio ocupando quase 100% do canvas E com canal alfa (fundo transparente, não branco de verdade) — iOS preenche área transparente de ícone de tela de início com preto (comportamento conhecido do Safari/PWA no iOS, não é bug do nosso lado, mas dava pra evitar).

- **Recriado a partir do vetor original** (`favicon.svg`, com todos os gradientes/blur originais preservados): raio escalado pra ~44% do canvas (era quase 100%) e centralizado num fundo branco sólido.
- **Canal alfa removido de propósito** (não só pintado de branco por trás) — testado com `sips --getProperty hasAlpha`: o PNG exportado do `<canvas>` do navegador SEMPRE volta com alfa (`toDataURL('image/png')` não respeita `{alpha:false}` do contexto, confirmado tentando) — resolvido com um round-trip PNG→JPEG(qualidade 100)→PNG só pra achatar o canal alfa de vez, sem risco nenhum de o iOS voltar a preencher de preto por trás.
- **`apple-touch-icon` explícito** adicionado no `index.html` (apontando pro `icon-192.png` novo) — reforço pra iOS mais antigo que não lê o `icons` do manifest, só esse link específico.
- Gerado via `<canvas>` no próprio navegador (sem precisar instalar rsvg-convert/ImageMagick/Pillow no ambiente) — servidor HTTP local descartável em `/tmp` só pra servir o SVG intermediário, tudo apagado depois.

### Tarifa que sempre se anula + vencimento de parcela sempre errado (04/09)

Dois ajustes pedidos juntos, os dois em `pluggyTransactionSync.ts`.

- **"Tarifa Anuidade Diferenciada" (C6)**: cobrada e estornada todo mês (R$98 cada lado) por causa do investimento do Luiz no C6 — sempre se anula, nunca deveria contar como gasto. O ESTORNO já vinha certo (`isTransfer: true`, CREDIT); a COBRANÇA (DEBIT) não — contava como gasto real todo mês há 13 meses (desde set/2025). Adicionado `isSelfCancelingCharge()` — lista de descrição conhecida que força `isTransfer: true` mesmo sendo DEBIT (documentado como padrão extensível, pra outra tarifa igual que aparecer no futuro). Retroativo: as 13 cobranças já existentes viraram `isTransfer: true` direto em produção.
- **Vencimento de parcela futura sempre no dia 1**: `futureDueDate()` sempre devolvia dia 1 do mês, não importa a compra — "Comprometido em parcelas futuras" mostrava toda parcela vencendo no mesmo dia, claramente errado (print do Luiz: Usina Solar, Academia, Amazon, tudo "01/09/2026"). Corrigido pra usar o dia real da parcela mais recente já cobrada como âncora (ex: Usina Solar sempre vence perto do dia 22, Academia Korpus/Amazon/77Tramo do C6 sempre por volta do dia 15 — confirmado com 4 compras reais diferentes, todas no C6, estabilizando no dia 15 depois do 1º/2º mês: é o dia de fechamento daquele cartão, não coincidência) — com `lastDayOfMonth()` clampando (dia 31 num mês de 30 não estoura pro mês seguinte).
- **Retroativo, via API real da Pluggy (só leitura) pras 68 linhas de `UpcomingInstallment` sincronizadas via Pluggy** (as outras ~146 vêm do import manual antigo, fora do escopo desse fix): pra cada uma, buscou a parcela mais recente REAL daquela compra (por descrição, pegando a de data mais recente — não o `installmentNumber`, que no lote de backfill histórico pode vir sem relação com a ordem cronológica de verdade) e comparou o mês/ano da linha salva contra o mês/ano dessa parcela real. **26 linhas apagadas** (mês já coberto por uma `Transaction` real — ficariam contando dobrado se continuassem como "futura"), **42 linhas com a data corrigida** pro dia certo. Testado primeiro em modo simulação (nada alterado, só o relatório) antes de aplicar de verdade; backup feito e apagado depois de confirmar.

### Reconciliação de transação "PENDING" (04/09): mesmo bug de novo, terceira vez

Luiz perguntou por que uma compra do Google Workspace (01/09, C6) não aparecia — achei ela lá, só que com o nome "MASTERCARD INTERNACIONAL" (nome genérico que o Mastercard manda pra compra internacional enquanto o banco não confirma o lojista real). Mesma causa-raiz das duas rodadas anteriores (data da parcela BTG, tarifa do C6): **nosso sync nunca revisita uma transação já sincronizada**, mesmo que a Pluggy corrija o dado dela depois — dessa vez não foi a data, foi a descrição (PENDING → POSTED).

Como já eram 3 ocorrências da mesma classe de bug, dessa vez construímos a correção geral (a pedido do Luiz) em vez de outro remendo pontual:

- **`Transaction.pluggyPending`** (schema novo, migração `20260904150000_transaction_pluggy_pending`): `true` quando a Pluggy retornou aquela transação como `status: "PENDING"`. Enquanto `true`, o PRÓXIMO sync confere se já virou `"POSTED"` — se sim, atualiza `description`/`amount`/`date`/`isTransfer` pro dado real e marca `pluggyPending: false`. Uma transação já `false` NUNCA é tocada de novo (evita reabrir algo que o usuário já confirmou/corrigiu à mão).
- **Achado testando (bug do próprio fix, pego antes de ir pra produção)**: a primeira versão resolvia `categoryId` de novo na reconciliação e SOBRESCREVIA categoria já definida — testei com a Google Workspace de agosto (categorizada à mão como "Gmail", categoria própria do Luiz) e a reconciliação apagou essa categoria, substituindo por `null`. Corrigido: só resolve categoria nova se `existing.categoryId` for `null` — categoria já definida (auto ou manual) nunca é sobrescrita.
- **Testado com dado real** (não simulado): marquei uma transação real já confirmada (Google Workspace de agosto, `status` real na Pluggy = `POSTED`) como `pluggyPending: true` de propósito, rodei o sync de verdade — reconciliou certo (nome + categoria preservada) na primeira tentativa boa. Uma tentativa anterior com outra transação (99 Ride de 27/08) não reconciliou porque ela **ainda está `PENDING` de verdade na Pluggy** mesmo dias depois — confirma que o sync não força nada, só reconcilia quando a Pluggy realmente já confirmou.
- Retroativo: as 2 transações de 01/09 já achadas (R$7 e R$1,34) corrigidas direto em produção antes desse fix de código existir.
- `transactionsReconciled` novo no retorno do sync — aparece no alerta de "Atualizar transações" (Orçamento) e no log do scheduler automático.

### "Comprometido em parcelas futuras" acumulava mês futuro junto (04/09)

Luiz notou que a tabela detalhada (Vencimento/Descrição/Cartão/Categoria/Valor) parava de mostrar parcela no meio do próprio mês. Primeira tentativa (errada): achei que era o `.slice(0, 20)` que cortava a renderização e removi — só que aí Luiz explicou o que realmente queria: **o card inteiro deveria mostrar só o mês navegado** (setembro só setembro, outubro só outubro), não a lista acumulada de todo mês futuro junto — é assim que todo o resto do Orçamento já funciona (categorias, "Total do mês", etc.), só esse card que era "a partir de", não "só esse mês".

- **Fix de verdade**: `GET /upcoming-installments` mudou o filtro de `dueDate: { gte: monthStart }` (acumulativo, pra sempre crescendo) pra `dueDate: { gte: monthStart, lt: monthEnd }` (só o mês exato navegado).
- **Efeito colateral (revertido a seguir)**: como o mês navegado da própria página já bate 1:1 com o card, achei o carrossel "Por mês" redundante e removi (junto com o cálculo de `byMonth` no backend e o tipo no frontend). Luiz corrigiu: ele queria continuar podendo clicar em outubro/novembro pra ver o compromisso daquele mês **sem sair do mês que está navegando na página** (Cartões, categorias, gráfico diário continuam no mês atual) — o carrossel não era redundante, era um atalho mais rápido que trocar de mês na página inteira.
- **Fix final**: `byMonth` voltou no backend, mas mudou de escopo — antes era calculado a partir do `month`/`year` da query (por isso virou "sempre 1 item" quando escopamos a lista principal); agora é **sempre todo mês futuro com parcela pendente**, independente do `month`/`year` pedido, então o carrossel sempre mostra todos os meses com compromisso, não só o navegado. No frontend, clicar num chip do carrossel dispara uma busca separada (`installmentMonth`/`installmentDetail`, estado próprio) que troca só a tabela/total/"por cartão" desse card — o resto da página (inclusive o mês oficial navegado no topo do Orçamento) não muda. Clicar de novo no mês que já é o navegado da página limpa a seleção e volta a seguir o mês da página automaticamente.
- Testado localmente: setembro mostrou 55 parcelas (R$11.703,67), outubro 39 parcelas (R$9.888,39) — bate com o que já aparecia antes; com a página em setembro, clicar no chip de outubro no carrossel mostra as 39 parcelas de outubro sem mexer em Cartões/categorias/gráfico (que continuam mostrando setembro).

### Coluna "Parcela" (N de Total) na tabela de parcelas futuras (04/09)

Luiz pediu pra saber, em cada linha da tabela "Comprometido em parcelas futuras", qual parcela é (ex: "parcela 6 de 10") — não só o valor e o vencimento. Achado sem precisar de coluna nova no banco: `UpcomingInstallment.externalId` de linha vinda do sync real da Pluggy já é `pluggy:<id da transação original>:<N>` (`pluggyTransactionSync.ts`), então **N já tá no próprio id**. O TOTAL também dá pra descobrir sem dado novo: o sync sempre cria uma linha pra CADA parcela restante até a ÚLTIMA (o loop é `for (n = current+1; n <= total; n++)`, nunca para no meio) e nunca apaga linha antiga (só de propósito, no fluxo de duplicata) — então o maior N já visto pra aquela transação-mãe, considerando TODAS as linhas dela (passadas e futuras), é sempre o total real.

- `GET /upcoming-installments`: nova query paralela (`select: { externalId: true }`, sem filtro de mês/data — precisa de toda linha já criada, não só as do mês da tela) monta um `Map<purchaseId, maxN>`; cada parcela da resposta ganha `installmentNumber` (o N do próprio id) e `totalInstallments` (o max daquele grupo). `null`/`null` pra parcela importada da planilha (sem esse formato de id).
- Verificado com 2 compras reais contra a Pluggy AO VIVO (não só contra o que já tava no nosso banco): "SolDistribuidoraMaringaBRA" (Usina Solar, BTG) — nosso cálculo deu total=21 batendo exatamente com `creditCardMetadata.totalInstallments: 21` da Pluggy; "DL\*BOOKINGCOM409" (C6) — total=7 batendo com `totalInstallments: 7` da Pluggy. Confirma que o dado já salvo no banco é suficiente, sem precisar reconsultar nada.
- Frontend: nova coluna "Parcela" na tabela (entre Descrição e Cartão), mostra `N/total` ou "—" quando não tem essa info (parcela de planilha).

### Carrossel "Por mês" gigante (bug do Chromium: grid `auto-fill` dentro de item flex) (04/09)

Luiz mandou print: o carrossel "Por mês" (recém-devolvido) tava ocupando ~700px de altura, com os chips flutuando bem no meio de um espaço vazio enorme. Reproduzido isolado (página estática com as CSS reais do projeto, fora da Pluggy/auth) pra achar a causa sem depender de login em produção — e reproduziu exatamente o bug à primeira tentativa.

- **Causa raiz**: `.items` (o grid dos chips dentro do carrossel) é filho de um flex container (`.row`) com `flex: 1` e usa `grid-template-columns: repeat(auto-fill, minmax(140px, 1fr))`. Isso é um bug conhecido do Chromium — pra descobrir quantas colunas cabem, `auto-fill` precisa de uma largura definida; mas durante o cálculo do tamanho intrínseco de um item flex, o navegador testa com largura indefinida/zero, então `auto-fill` resolve pra **1 coluna só** (mínimo permitido pela spec) — empilhando as 6 chips em 6 LINHAS uma embaixo da outra (6 × 48,5px + 5 gaps de 8px = exatamente 331px, o número batido na investigação). Essa altura errada "vaza" pro `.row` inteiro, mesmo o grid depois renderizando visualmente em 6 colunas de verdade (com a largura final já resolvida) — o valor da altura já ficou congelado errado.
- **Confirmado isolando variável por variável** (via `getComputedStyle`/`getBoundingClientRect` em página de teste): trocar só o `grid-template-columns` de `auto-fill` pra uma lista fixa de colunas (`repeat(6, minmax(140px,1fr))`) resolve sozinho — nada mais (align-items, flex-basis, wrapper extra) tinha efeito.
- **Fix**: como o `Carousel` já sabe quantos itens mostrar por vez (`perPage`), `Carousel.tsx` agora passa `grid-template-columns: repeat(${perPage}, minmax(140px, 1fr))` **inline** (calculado em JS, não mais fixo no CSS module) — resolve pra qualquer carrossel futuro que reusar o componente, não só esse caso. O `auto-fill` que ficou no `.module.css` virou só um fallback (nunca deveria ser usado de verdade, já que o inline sempre aplica).

### 25 parcelas duplicadas do Caixa (planilha × fatura real) removidas (04/09)

Luiz notou pelos prints (comparando a tela do app com a fatura real da Caixa em PDF) que várias compras parceladas apareciam duas vezes — uma com nome amigável ("quadro not basquiat x9") e outra com o nome cru do lançamento ("A G GRAFICA LTDA"). Investigado por `createdAt`: existem 3 lotes de importação bem distintos no banco — 29/08 20:15 (`batch A`: 16 C6 + 30 Caixa, da planilha antiga geral), 29/08 21:05 (`batch B`: 100 Caixa, extraído da fatura REAL — os nomes crus tipo "AMAZONMKTPLC HEIMONLTD"), e 01/09 14:20 (`batch C`: 15 BTG + 27 C6, do fix retroativo de data de vencimento já documentado acima). O `batch B` nunca substituiu/apagou o `batch A` depois de importado — ficaram os dois juntos.

- **Achado por join exato** (mesmo `dueDate` + mesmo `cardLabel="Caixa"` + valor batendo na casa de centavos, `batch A` × `batch B`): **25 pares** confirmados 1:1 (airbnb, compras casa, luminárias, amazon whey, reforma casa, quadro/A G Grafica). Sobraram **5 linhas do `batch A`** sem par (compras casa x6/x8/x9 e passagens mae x6/x7, valores diferentes de qualquer linha do `batch B`) — não mexido, sem confirmação de duplicata não apaga.
- **C6/BTG conferidos também**: nenhuma duplicata — o C6 tem 16 linhas só-da-planilha sem par ainda na Pluggy (não é duplicata, é parcela que a Pluggy ainda não confirmou como transação real; ficam como estão).
- **Fix aplicado** (backup do `prod.db` antes, apagado depois de confirmar): nas 21 linhas sobreviventes do `batch B` sem nota ainda, copiei o nome amigável da planilha pro campo `note` (ex: "Compras casa", "Luminárias", "Airbnb Recife") — as 4 "quadro"/A G Grafica já tinham nota "Quadros" antes, não mexi. Depois, apaguei as 25 linhas do `batch A` confirmadas como duplicata. Verificado por SQL direto: Caixa foi de 130 → 105 linhas, C6 (43) e BTG (15) intactos.
- **Sobre setembro** (dúvida do Luiz, olhando só a fatura de agosto no print): o `batch B` já importou o cronograma INTEIRO de cada compra, não só o mês da fatura fotografada — conferido no caso "A G Grafica/Quadros": já tinha linha pra set/out/nov/dez-26 e jan/27 antes mesmo desse fix. Não precisa acrescentar nada manualmente mês a mês.
- **Limitação que fica**: como o Caixa não é conectado via Pluggy (só C6/BTG/99/Sofisa são — confirmado na tabela `Broker`), esse cronograma do Caixa é uma FOTO estática de quando foi importado — não se atualiza sozinho. Uma parcela nova no Caixa (compra feita depois dessa importação) só entra se alguém importar de novo.

### "Revisar parcelas" — campo de total de parcelas virou editável (04/09)

Luiz pediu pra corrigir a modal "Revisar parcelas" e "deixar o campo de parcelas em aberto" pra ele mesmo corrigir o que falta — a coluna "Parcelas" ali só mostrava `{count}x` (quantas linhas restam, sempre correto, vem direto da contagem de linhas no banco) mas não dava pra editar o TOTAL da compra (a mesma informação nova que a "Comprometido em parcelas futuras" passou a mostrar como "N de Total"). Pra planilha antiga (sem `externalId` da Pluggy) ou pro raro caso do automático errar, não tinha como o Luiz corrigir esse total manualmente.

- `UpcomingInstallment.totalInstallments Int?` novo (migração `20260904200000_installment_total_override`) — override MANUAL, null por padrão (usa o automático). Aplicado em bloco pra TODAS as parcelas restantes da mesma compra de uma vez (mesmo padrão de `cardLabel`/`categoryId`/`amount` já existentes no PUT de grupo) — nunca uma linha isolada.
- Resolução em cascata (`resolveTotalInstallments`, `budget.ts`): override manual, se setado, sempre vence; senão cai pro automático (maior N do `externalId`, ver seção anterior). Vale tanto na tabela "Comprometido em parcelas futuras" quanto na própria modal "Revisar parcelas" — as duas mostram o mesmo número.
- Modal: coluna "Parcelas" virou "Total parcelas" — campo numérico editável (mostra o valor atual, automático ou manual) + "Nx restante(s)" como texto de apoio embaixo (isso continua só leitura, é a contagem real de linhas, não faz sentido "corrigir" sem adicionar/remover parcela de verdade). Limpar o campo (deixar vazio) remove o override e volta a usar o cálculo automático.

### "Parcela N" do Caixa não aparecia + totais preenchidos com dado real da fatura (04/09)

Luiz reparou que VANS LAPI e Riachuelo (Caixa) não mostravam "N de Total" mesmo depois do fix anterior — o motivo: o cálculo do `installmentNumber` só olhava o `externalId` (só existe pra parcela vinda da Pluggy), e o Caixa não é conectado via Pluggy, então nunca ia ter isso, mesmo colocando o total manual na modal.

- **Fix de verdade**: troquei o cálculo de posição pra funcionar com QUALQUER origem. Nova `buildInstallmentPositions()` agrupa as parcelas restantes da mesma compra (mesma chave do `/groups`) e conta de trás pra frente a partir do TOTAL (que pode ser manual OU automático via `externalId`): a linha de vencimento mais distante = parcela `total`, a anterior = `total - 1`, etc — como as parcelas restantes são sempre meses consecutivos até a última, isso dá a posição de CADA linha sem precisar de `externalId` nenhum. Funciona idêntico pro caso Pluggy (dá o mesmo resultado de antes) e agora também pro Caixa, bastando saber o total.
- **Preenchi os totais reais do Caixa direto** (sem esperar o Luiz digitar um por um na modal): usei os dados exatos dos 4 prints de fatura que ele mandou (28 compras diferentes, "N DE M" de cada uma) e cruzei por descrição+valor EXATOS contra o banco antes de aplicar — todos os 28 bateram sem ambiguidade (nenhum valor duplicado entre compras diferentes) e a contagem de parcelas restantes no banco sempre ficou ≤ o total da fatura (confirma que os matches fazem sentido). Aplicado via `totalInstallments` (mesmo campo/mecanismo da modal), backup do `prod.db` antes, apagado depois de confirmar. 100 das 105 parcelas do Caixa ficaram com total conhecido agora (as 5 sem par da limpeza de duplicata anterior continuam sem, ninguém confirmou o total delas ainda).
- Conferido com os 2 exemplos que o Luiz apontou: VANS LAPI (total=6) mostra 3/6 em set/26, 4/6 out/26, 5/6 nov/26, 6/6 dez/26 — bate exato com "03 DE 06" da fatura. Riachuelo (total=3) mostra 3/3 (última parcela) — bate com "03 DE 03".

### Mais 3 correções pontuais de parcela (planilha × real, C6) (04/09)

Luiz apontou mais 3 casos específicos de parcela da planilha (C6) que não batiam com a fatura real:

- **Tramontina (R$237,53)**: a planilha tinha somado 2 lançamentos reais em 1 só. A compra de verdade é "77TRAMO\*LOJAOFICIAL" (R$229,74, já rastreada certinho pelo sync automático da Pluggy — `total=10` confirmado ao vivo) **+** "76TRAMO\*LOJAOFICIAL" (R$7,79) que é uma cobrança recorrente normal (aparece todo mês como transação comum desde fevereiro, não é parcela de compra parcelada, não precisa de projeção futura). Apagadas as 3 linhas da planilha (`tramontina x8/x9/x10`) — a parte que importa já tinha tracking real.
- **Gel corrida (R$31,48)**: confirmado 1:1 (mesma data, mesmo valor arredondado) com "AMAZONMKTPLC ABASTEKLI" — a planilha errou o CARTÃO (falou C6, mas na real é Caixa). Já tinha sido resolvido pelo fix anterior (total=4 setado no Caixa); só faltava apagar as 2 linhas órfãs do C6 (`gel corrida x3/x4`).
- **Bike (R$1.159,00, "PEOPLE BIKE SHOP")**: caso diferente dos outros dois — conferido ao vivo na Pluggy, a compra real tem `totalInstallments: 10`, 2 parcelas já pagas (jul/26), **mas nenhuma das duas transações reais carrega `billForecastDate`** (campo que o sync usa pra projetar as parcelas futuras — `pluggyTransactionSync.ts` pula a projeção sem ele: `if (!forecast || total <= current) continue`). Resultado: essa compra real de R$1.159/mês (mais 8 parcelas até 2027) **não tem NENHUM tracking automático** — não é bug nosso, é a Pluggy não mandando o forecast pra essa compra específica. Decisão: não apaguei as linhas da planilha (perderia a única visão que existe desse compromisso) — só corrigi a identificação (`description` → "PEOPLE BIKE SHOP", `note` → "Bike") pra bater com o nome real, mantendo o calendário que já existia.
- **Pendência nova**: quando/se a Pluggy passar a mandar `billForecastDate` pra essa compra (normalmente quando a parcela 3 fechar fatura), o sync vai criar as linhas reais (`externalId` "pluggy:...") — nesse momento as 4 linhas manuais "PEOPLE BIKE SHOP" (sem `externalId`) viram duplicata e precisam ser apagadas manualmente (mesmo padrão dos outros casos desta sessão). Vale sempre desconfiar de parcela sem `externalId` que "nunca" ganha match automático — pode ser exatamente essa lacuna (falta de `billForecastDate` na Pluggy).
- **Capacete (R$34,03) — mesmo caso do bike**: Luiz apontou depois. Compra real é "MERCADOLIVRE\*MERCADOL" (C6, 22/07), conferido ao vivo: `totalInstallments: 5`, `installmentNumber: 1`, sem `billForecastDate` de novo — mesma lacuna do bike. As 3 linhas da planilha (`capacete x3/x4/x5`, set/out/nov) já batiam certinho com a cadência mensal esperada (parcelas 3, 4 e 5 de um total de 5, a partir da compra em julho) — só renomeadas (`description` → "MERCADOLIVRE\*MERCADOL", `note` → "Capacete"), mesma pendência de apagar quando a Pluggy sincronizar de verdade.
- **Tokstok (R$387,79) — variante do mesmo problema, causa um pouco diferente**: compra real "TOKSTOK TOKSTOK-629857" (C6), `totalInstallments: 10`, já com 6 parcelas postadas (mar-jul/26). A PRIMEIRA transação (mar/26) até tinha `billForecastDate` — mas nenhuma linha de `UpcomingInstallment` foi criada mesmo assim, porque na época (março) o recurso de projeção de parcela futura ainda nem existia no código; quando o recurso foi criado, essa transação já era antiga (não é `newlyCreated` em nenhum sync desde então, e a versão mais recente dela — parcela 6, jul/26 — não carrega mais `billForecastDate`, então nunca mais vai ser reprocessada). Resultado prático idêntico ao bike/capacete: sem tracking automático. As 3 linhas da planilha (`tokstok x8/x9/x10`) já batiam com a cadência esperada (parcelas 8, 9 e 10 de 10) — só renomeadas pro nome real, mesma pendência.

### Google Workspace/Gmail de setembro categorizado errado (04/09)

Luiz reparou que a categoria "Gmail" mostrava R$0,00 gasto no Orçamento, mesmo já tendo confirmado que as 2 transações de setembro (R$7,00 + R$1,34) já estavam postadas e não pendentes. Investigado: as transações realmente JÁ estavam lançadas — só que categorizadas como **"Encargos de Cartão"**, não "Gmail" (maio a agosto, todas corretas como "Gmail"; só setembro saiu errado). Não é falha do sync nem do cálculo do Orçamento — é a transação estar na categoria errada, então a soma da categoria "Gmail" mesmo estava certa (R$0,00 ali), só que o gasto foi parar em outro lugar.

- Não achei nenhuma regra de `CategorizationRule` nem mapeamento de código que explicasse "Encargos de Cartão" pra essa descrição (`resolveCategoryId`/`suggestCategory` não geram esse resultado pra "GOOGLE WORKSPACE..." — não tem regra cadastrada pra esse padrão, teria voltado `null`). Ou seja: TODO mês até agora a categorização de "Gmail" nessa transação era feita à mão pelo Luiz (não existia regra reforçada) — setembro só foi a vez que saiu errado (correção manual provavelmente equivocada, ou clique errado).
- **Fix**: `Transaction.categoryId` das 2 linhas de setembro corrigido pra "Gmail" direto no banco (backup/verify/cleanup de praxe). Além disso, criada uma `CategorizationRule` nova (pattern `"WORKSPACE_LUIZ"`, confidence 0.5, categoria Gmail) — cobre as duas variações de descrição já vistas ("GOOGLE WORKSPACE_LUIZR..." e "GOOGLE \*WORKSPACE_LUIZ...", ambas contêm esse substring) — daqui pra frente o sync já categoriza sozinho, sem precisar de correção manual todo mês.
- **Essa correção estava incompleta** — ver próxima seção: o VALOR guardado também estava errado (não só a categoria), achado logo em seguida quando o Luiz conferiu contra a fatura real.

### Bug sério: valor de compra internacional gravado em dólar, não em reais (04/09)

Luiz apontou que o valor do Google Workspace de 01/09 não batia — falei R$7,00 (+ R$1,34 = R$8,34), mas a fatura real do C6 mostra R$38,17 (+ R$1,34). Investigado a fundo: a Pluggy manda CADA transação com dois campos de valor — `amount` (valor na moeda ORIGINAL da cobrança, ex: US$7,00 pro Google Workspace, que fatura em dólar) e `amountInAccountCurrency` (o valor REAL, já convertido, que saiu do cartão em reais — R$38,17). `pluggyTransactionSync.ts` **sempre usou `tx.amount` puro**, ignorando completamente a conversão — pra QUALQUER transação em moeda estrangeira, gravávamos o valor em dólar como se fosse reais.

- **Escopo real, não só uma transação**: conferido as 26 linhas de Google Workspace desde setembro/2025 (13 meses) contra a Pluggy AO VIVO — as 13 que são `currencyCode: "USD"` (a parte "assinatura" da cobrança, ~US$6-7/mês) estavam TODAS erradas; as outras 13 (`currencyCode: "BRL"`, a parte "imposto/taxa" ~R$1,15-1,35) já estavam certas por acaso (nascem em reais, não tinham conversão pra errar). Total real gasto em Google Workspace nesses 13 meses: **R$464,17** — o banco tinha só **R$84,39** guardado (R$379,78 de gasto real que nunca apareceu em nenhuma meta/orçamento, subestimado por mais de 1 ano).
- **Fix de código**: `PluggyTransaction` ganhou `currencyCode`/`amountInAccountCurrency`; nova função `realAmount(tx)` = `tx.amountInAccountCurrency ?? tx.amount` (cai pro `amount` puro quando já é BRL, que é a maioria das transações domésticas — não muda nada pra elas). Usada em TODO lugar que grava valor de transação real ou projeta parcela futura (`Transaction.amount` na criação e na reconciliação PENDING→POSTED, `UpcomingInstallment.amount` na projeção). A chave de agrupamento "mesma compra" (`Passo 2`) continua usando `tx.amount` original — é o valor ESTÁVEL entre parcelas de compra parcelada em dólar (o convertido varia com câmbio mês a mês), então serve melhor pra identificar "é a mesma compra".
- **Retroativo**: as 13 linhas de `Transaction` (Google Workspace, USD) corrigidas pro valor real batendo a Pluggy ao vivo uma por uma (backup/verify/cleanup de praxe) — nenhuma estimativa, valor exato de cada mês.
- **Pendência gerada**: esse bug não é exclusivo do Google — QUALQUER assinatura/compra em moeda estrangeira (Claude, Adobe, Apple, Digital Ocean, se alguma faturar em dólar) pode ter o mesmo problema histórico. Só corrigi Google Workspace (o caso que o Luiz efetivamente apontou e verificou); os outros candidatos ficam pra auditoria futura se ele quiser — o código novo já previne o problema daqui pra frente pra qualquer um deles, só falta conferir o passado.
- **Auditoria feita na hora** (mesmo dia): varrida TODA conta de crédito conectada (BTG, 99, Sofisa, C6) ao vivo na Pluggy — só existem 13 transações em moeda estrangeira no total, e são exatamente essas 13 do Google Workspace. Marcado como resolvido nas pendências (nenhum outro caso encontrado).

### Dashboard: "Últimas transações" acompanha o tamanho do box vizinho, Patrimônio reordenado, gasto diário usa o último dia com dado (04/09)

Três pedidos do Luiz sobre o Dashboard:

- **"Últimas transações" mostrava sempre 5 linhas fixas** — agora mostra o MESMO tanto de linhas que o box vizinho "Orçamento do mês" tem de categoria-mãe (`groupByParent(budget.categories).length`), pros dois boxes lado a lado ficarem com altura parecida. 5 continua sendo só o fallback antes do orçamento carregar.
- **Seção "Patrimônio & Investimentos" reordenada**: "Evolução do patrimônio" virou o primeiro box (era o 3º). O box "Aportes e proventos do mês" virou **"Investido por mês"**: tirei "Proventos previstos" (não conseguimos coletar esse dado de verdade da Pluggy ainda — endpoint teria que ser `/investments/{id}/transactions`, ver pendência já documentada) e troquei "Investido este mês" de número solto pra GRÁFICO (série mensal, dá pra ver o ritmo de aporte mês a mês, não só o mês atual isolado). "Primeira Milhão" foi pro final, depois de "Alocação de investimentos" e "Destaques do mês".
  - Backend: `/wealth-overview` ganhou `investedByMonth: {label, value}[]` — mesma lógica de `investedDelta` (variação do `investedAmount` total, não posição por posição) só que calculada mês a mês pra toda a janela de 12 meses visível, não só mês atual vs anterior. Precisa de 1 mês a mais de baseline (`nowYm-12`) só pra conseguir calcular a variação do PRIMEIRO mês visível também.
- **Gráfico "gasto diário" (Dashboard e Orçamento) mostrava "gasto de hoje"**, quase sempre R$0 porque a Pluggy sincroniza com atraso (a transação de hoje ainda não chegou) — parecia "não gastei nada hoje" quando na real é só que o dado ainda não chegou. Trocado pra mostrar o **ÚLTIMO DIA com gasto real lançado** dentro da janela de 14 dias, com rótulo dinâmico ("Gasto do dia 2 set" em vez de "Gasto de hoje" quando não é literalmente hoje). `budget-summary` ganhou `lastDayWithSpend: {date, amount} | null` (varre `last14Days` de trás pra frente, para no primeiro `amount > 0`). Conferido com dado real: hoje é 04/09, sem transação em 03/09 nem 04/09 ainda, último dia com gasto real é **02/09 (R$15,00)** — bate exatamente com o que o Luiz reportou.

### "Entradas do mês" redundante + mobile: botões de Conexões vazando + logo no header (04/09)

- **"Entradas do mês" (Orçamento)** dizia "dos quais R$X vieram de Projetos" mesmo quando X era o total inteiro (hoje toda entrada só vem de Projetos, não existe outro fluxo de receita ainda) — informação óbvia, não ajuda. Só mostra essa quebra agora quando ela é PARCIAL (`incomeFromProjects > 0 && incomeFromProjects < totalIncome`) — fica pronto pro dia que existir outra fonte de receita, sem incomodar enquanto isso não acontece.
- **Mobile: "Sincronizar/Reconectar/Arquivar" vazando do card de Conexões** (print do Luiz mostrando o texto "sincronizado ..." sendo coberto pelos botões) — reproduzido isolado (página estática com a CSS real, forçando largura de 375px) antes de mexer: confirmado que os 2-3 botões de ação não cabem ao lado do nome+status em tela estreita e simplesmente vazam pra fora do card (`.rowActions` sem `flex-wrap`, sem encolher). Fix: media query `max-width: 480px` empurra as ações pra uma linha própria embaixo (`flex-basis: 100%`), com espaço de sobra.
  - Conferi a lista de categorias (Configurações) também, que o Luiz citou junto ("seta do accordion grudada com a borda") — reproduzida isolada com nomes reais ("Cuidado Pessoal", "Roupas & Calçados") em 375px e renderizou limpa, sem quebra. Não mexi lá — sem reprodução, sem fix; se persistir, precisa de um print mais de perto daquele ponto específico.
- **Logo no topo do header mobile**: antes só existia no `sidebar` (desktop, escondido em mobile) — mobile não tinha logo nenhum no header. `AppLayout` ganhou `.headerLogo` (o `favicon.svg`, 22px) acima da saudação+ações, visível só até 899px (a partir de 900px a sidebar já mostra o logo, o header volta a ser 1 linha só como antes).

### `SmoothLineChart`: linha do zero, bolinha fixa marcando o dia, datas no rodapé + padding padronizado dos "tiles" (04/09)

Quatro pedidos do Luiz sobre gráficos e sobre o padding de caixa reutilizado em vários lugares:

- **Linha do zero**: "Investido por mês" pode dar negativo (resgate) e sem referência nenhuma não dava pra saber se um valor baixo no gráfico ainda era positivo. `SmoothLineChart` agora desenha uma linha horizontal sólida em y=0 sempre que a série realmente cruza zero (`min < 0 && max > 0`) — não aparece à toa em gráfico só positivo (patrimônio, recebido no ano etc.).
- **Tick lines "pulando" sem servir de referência**: as linhas verticais cinza-claras (`pickTickIndices`, reduz pra no máximo 8 quando tem mais pontos que isso, tipo 12-14 meses) já existiam só como demarcação visual, sem dizer o quê marcavam — pareciam aleatórias. Adicionado um rodapé com as DATAS pequenas (`--ink-faint`, 10px) alinhadas com essas mesmas tick lines — dá contexto de escala sem precisar passar o mouse. O valor exato continua só no hover (tooltip já existia, não mudou).
- **Bolinha fixa marcando "estamos aqui"**: no gráfico de "gasto diário", `markedIndex` (novo prop) desenha uma bolinha de cor própria (`var(--warning)`, laranja — diferente do azul do accent normal) no dia que veio de `lastDayWithSpend` (o último dia que a Pluggy confirmou de verdade, feature de mais cedo hoje) — sempre visível, independente de hover. Só aparece quando esse dia NÃO é o último ponto do gráfico (aí a bolinha do último ponto, que já existia, seria redundante).
  - Os 3 itens acima verificados isolados (mock HTML com a mesma matemática exata do componente — Catmull-Rom, pickTickIndices, posição dos pontos) antes de aplicar, com dado sintético incluindo negativo: linha do zero cruzando certo, bolinha laranja na posição certa, rótulos de data alinhados com as tick lines reduzidas.
- **Padding padronizado dos "tiles" (label em cima, valor em baixo)**: Luiz mandou print de como queria o chip do carrossel "Por mês" (mais padding, dots com margin-bottom, chip 100% da largura do slide) e pediu pra replicar o MESMO padding nos outros lugares que usam essa mesma caixa — "despesas essenciais e não essenciais" (`.kindSummary`, Orçamento) e os `.statTile` do Dashboard/Projetos (Investido este mês, Patrimônio total, Recebido este mês etc.) são exemplos do mesmo padrão visual (fundo `--fill-muted`, label pequeno + valor em negrito). Padronizado os 3 pro mesmo `padding: var(--space-4)` (antes cada um tinha um valor um pouco diferente, `--space-2`/`--space-3`). `.upcomingMonthChip` quando é `<button>` (só o carrossel — o de "Por cartão" é `<div>` num flex-wrap, não devia esticar) ganhou `width: 100%`. `.dots` do `Carousel.module.css` ganhou `margin-bottom`. Conferido isolado com o mock do carrossel + os 2 outros boxes lado a lado, batendo com o print de referência.

### `SmoothLineChart`: bug real de bolinha desalinhada (efeito colateral do rodapé de datas) + max de ticks subiu pra 14 (04/09)

Luiz mandou print mostrando a bolinha flutuando visivelmente ABAIXO do fim da linha, e perguntou por que o gráfico "pulava" mês/dia no rodapé.

- **Causa raiz do desalinhamento**: bug introduzido por mim mesmo no fix anterior (rodapé de datas) — bolinhas/tooltip usam `top: X%` relativo ao `.wrap`, mas o `.wrap` também passou a conter o `.footerLabels` (altura própria, ~20px) como filho normal (não posicionado `absolute`). Isso aumentou a altura TOTAL do `.wrap` sem eu ajustar o cálculo de "X%", que continuou assumindo que 100% = só a altura do SVG — resultado: toda bolinha (última, hover, marcada) ficava proporcionalmente mais baixa que a posição real na linha.
- **Fix**: isolei SVG + bolinhas + tooltip dentro de um `.chartArea` com altura FIXA própria (`style={{height}}`), separado do `.footerLabels` (que continua como irmão, fora do `.chartArea`, no `.wrap` externo) — agora o "X%" das bolinhas é sempre relativo só à altura do gráfico de verdade, nunca contaminado pela altura do rodapé.
- **"Pulando" dia/mês**: `pickTickIndices` reduzia pra no máximo 8 pontos sempre que a série passava disso — com 14 dias ou 12 meses (os dois casos reais do app hoje), isso já cortava rótulo sem necessidade nenhuma. Máximo subiu pra 14 — cobre os dois casos sem cortar nada; só reduz de verdade se algum gráfico futuro passar de 14 pontos.
- Os dois fixes verificados isolados (mock HTML com a MESMA estrutura de DOM do componente real — `.wrap` > `.chartArea` + `.footerLabels` como irmãos, não só a mesma matemática) antes de aplicar: bolinha exatamente sobre a linha, 14 datas todas visíveis sem corte.

### Orçamento: boxes "Onde meu dinheiro foi" e "Gasto diário" lado a lado + gráfico "Por mês" em "Entradas do mês" (04/09)

- Os dois cards (antes `fullWidth`, um embaixo do outro) viraram cards normais — como são irmãos consecutivos no grid 2 colunas (1.3fr/1fr) sem nada `fullWidth` entre eles, ficam automaticamente lado a lado: "Onde meu dinheiro foi este mês" na coluna mais larga (esquerda), "Gasto diário" na coluna menor (direita) — pedido do Luiz.
- **"Entradas do mês" ganhou gráfico "Por mês"**: Luiz pediu pra visualizar o histórico de entrada mês a mês, não só o total do mês navegado. Backend: `budget-summary` ganhou `incomeByMonth` (últimos 12 meses terminando no mês navegado, soma de `Transaction` tipo income não-transferência por mês — busca tudo de uma vez e agrupa em memória, mesmo padrão do `last14Days` já existente no mesmo endpoint, em vez de 12 queries separadas).

### Patrimônio: "Primeira Milhão" ganhou comparação aportado real × planejado (04/09)

Luiz reparou que a tabela "Projeção ano a ano" mostra R$30.000 de "aporte no ano" pra 2026 e perguntou "mas eu fiz isso?" — queria comparar com o que realmente entrou.

- **Achado importante antes de implementar**: o `contribution` da linha do ano CORRENTE nessa tabela não é "o ano inteiro" — é só o RESTANTE dele (do mês atual até dezembro), porque a projeção sempre começa a contar a partir de "agora", não de janeiro (confirmado com o dado real de produção: `monthlyContribution` = R$7.500, e 30.000/7.500 = 4 meses restantes até dezembro, batendo exato com "agora é setembro"). Isso significa que comparar direto "real" (que cobre janeiro até agora) com esse `contribution` (agora até dezembro) seria comparar dois PERÍODOS DIFERENTES do mesmo ano — cuidado que quase virou um número errado.
- **Fix**: `wealth.ts` calcula `realContributionThisYear` (soma dos deltas mensais de `investedAmount` — mesma técnica de `investedByMonth` — só dos meses que caem no ano corrente) e passa pra `projectFirstMillion()`, que preenche um novo campo `realContribution` **só na linha do ano corrente** do `yearlyBreakdown` (`null` nas linhas futuras — não existe "real" pra ano que ainda não chegou). A tabela ganhou uma coluna "Aportado real" — a % de comparação usa uma base própria calculada no FRONTEND (`monthlyContribution × meses decorridos desde janeiro`), não a coluna "Aporte planejado" da mesma linha (períodos diferentes, ver acima) — com uma nota de rodapé na tabela explicando a diferença pra não confundir de novo no futuro.

### Webhook da Pluggy — sync em tempo real em vez de 1x/dia (05/09)

Luiz reparou que uma compra do dia 03/09 só apareceu no app dele (direto no banco) muito antes de aparecer aqui. Investigado com dado real: a transação só ficou disponível do lado da Pluggy às 15:16 do dia 05/09 (`createdAt` do payload dela) — nosso sync automático roda 1x/dia sempre no mesmo horário fixo (~06:56, herdado de quando o servidor sobe + o `setInterval` de 24h), quase sempre ANTES da Pluggy ter atualizado aquele dia. Resultado: ficávamos até 1 dia inteiro atrasados não porque a Pluggy é lenta pra sempre, mas porque nosso horário fixo de sync nunca bate com o horário que ela decide atualizar.

- **Luiz escolheu a solução definitiva** (não só aumentar a frequência do polling): webhook da Pluggy — ela avisa a gente NA HORA que tem transação nova/atualizada, sem precisar ficar checando.
- Pesquisado antes de implementar (docs.pluggy.ai/docs/webhooks + docs.pluggy.ai/reference/webhooks-create, nunca usado nesse projeto): `POST /webhooks` com `{event, url, headers?}` — `event` pode ser `transactions/created`, `transactions/updated` (entre outros); Pluggy NÃO assina o payload (sem HMAC/secret nativo) — a defesa recomendada é header customizado próprio (campo `headers` na criação) e/ou whitelist do IP dela (`52.67.145.81`). Pluggy exige resposta 2XX em até 10s, tenta de novo até 3x (imediato, +15min, +2h) — EXCETO em 400/401/403/404/405, que param a retentativa depois de 1 tentativa.
- **Implementado**: `POST /api/webhooks/pluggy` (`pluggyWebhook.ts`) — SEM `requireAuth` (é a Pluggy chamando, sem cookie de sessão nenhum; montada em `server.ts` antes da linha do `requireAuth`, junto com health/auth). Proteção própria: header `X-Webhook-Secret` conferido contra `PLUGGY_WEBHOOK_SECRET` (gerado com `openssl rand -hex 32`) — sem bater, `401` imediato (que a própria Pluggy já para de tentar de novo sozinha). Responde `200` IMEDIATO (antes dos 10s) e só DEPOIS dispara `syncAllBrokersCreditCardTransactions()` (mesma função do sync manual/agendado — não precisa nem olhar qual item/conta mudou, já é idempotente e sincroniza tudo). Guard `syncInFlight` em memória evita sync duplicado rodando em cima do outro se vários webhooks chegarem quase juntos (a Pluggy manda 1 evento por TRANSAÇÃO, não por lote).
- `pluggy.ts` ganhou `createWebhook()` + um `pluggyPost` genérico (só tinha GET antes).
- Registrado 2 webhooks (`transactions/created` e `transactions/updated`, mesmo endpoint) via script one-off (`tmp-import/register-pluggy-webhooks.mjs`, rodado 1x contra produção, apagado depois — mesma disciplina de sempre pra script de uso único).
- `startCreditCardSyncScheduler()` (1x/dia) continua existindo como rede de segurança — se o webhook falhar silenciosamente por qualquer motivo, o pior caso volta a ser "1x/dia", nunca "nunca mais sincroniza".

### Categoria sempre mostra o pai junto (05/09)

Luiz mandou print da tabela "Comprometido em parcelas futuras": a categoria da Bike aparecia só como "Compra" — sem contexto nenhum de que "Compra" ali é de Transporte. Pedido: "toda vez que mostrar uma categoria, mostra o pai junto".

- Extraído `categoryPath()` pra `services/categorization.ts` (compartilhado entre `budget.ts` e `transactions.ts` — antes tinha essa MESMA lógica de path duplicada 3x só dentro de `budget.ts`, unificado numa função só). Segue a mesma regra já usada em outros lugares do app: `[avó, pai, folha].filter(Boolean).join(" > ")`, até 3 níveis.
- `GET /upcoming-installments` (a tabela do print) passou a incluir a cadeia de pai na query e devolver o path completo em vez do nome da folha sozinho — o frontend não precisou mudar nada (`UpcomingInstallment.category` já era `string`, só o CONTEÚDO ficou mais completo).
- `GET /transactions` (feed do "Últimas transações" no Dashboard) ganhou `categoryPath` novo ao lado do `category` original (não mudei o formato de `category` pra não quebrar nada que já lê `.name`/`.kind` dele).
- **Confirmado com dado real por que isso importa de verdade, não só estética**: existem DUAS categorias-folha chamadas "Compra" no banco — uma em Transporte > Bicicleta, outra em Transporte > Carro. Sem o path completo, "Compra" sozinho é ambíguo até pra quem já sabe o contexto; com o path (3 níveis: "Transporte > Bicicleta > Compra") a ambiguidade some.

### Bug real achado explicando "Investido por mês": correção manual de Ação/FII sendo apagada todo sync (05/09)

Luiz perguntou como calculamos "Investido por mês" e explicou o método dele na planilha (separar "dinheiro investido" de "dinheiro rendendo", diferença mês a mês = aporte real). Confirmado: é EXATAMENTE isso — `PositionSnapshot.investedAmount` é o "dinheiro investido" (não `marketValue`), e `investedByMonth` já é a diferença mês a mês desse campo, exatamente como a planilha dele.

- **Só que investigando isso a fundo achei um bug real, não só teórico**: a Pluggy só manda `amountOriginal`/`amount` (custo de aquisição de verdade) pra Renda Fixa — pra Ação/FII ela nunca manda, só `balance` (valor de mercado). Isso já tinha sido descoberto antes (25/08, ver "Rentabilidade real via planilha" acima) e corrigido à mão importando o "Valor Aplicado" real da planilha do Luiz pra `investedAmount` de cada posição — só que o `pluggySync.ts` **não tinha proteção nenhuma contra sobrescrever esse valor de novo**: todo sync automático seguinte (que já rodou várias vezes desde 25/08) recalculava `investedAmount = balance` de novo pra esses ativos, apagando silenciosamente a correção.
- **Confirmado com dado real**: `PETR4` tinha `investedAmount` correto (R$8.003,23) em agosto — em setembro já tinha voltado a R$11.601,59, EXATAMENTE igual ao `marketValue` do mês (bug confirmado, não suposição). Mesmo padrão em TODAS as ~24 posições de Ação/FII com correção aplicada em agosto.
- **Fix de código**: `pluggySync.ts` só usa `amountOriginal`/`amount` quando a Pluggy realmente manda; sem isso, herda o `investedAmount` do snapshot do MÊS ANTERIOR em vez de resetar pro valor de mercado atual — mesma proteção que já existia pro "CDB de liquidez diária" embutido em conta corrente e pra cripto on-chain, só que faltava aqui.
- **Retroativo**: restaurado o `investedAmount` de setembro/2026 de todas as posições de Ação/FII afetadas, usando agosto como base (backup/verify/cleanup de praxe) — sem isso, o "Investido por mês" e o `avgMonthlyReturnPct` (retorno real da carteira) estariam ambos errados pra setembro em diante, mostrando a VARIAÇÃO DE MERCADO de Ação/FII como se fosse aporte novo (ou rentabilidade zero, dependendo do cálculo).
- Nomad, Cripto e "CDB de liquidez diária" continuam com a limitação já documentada (25/08): sem custo de aquisição real disponível automaticamente, o investido fica "congelado" no que foi carregado manualmente (ou no valor de mercado da primeira vez que a posição apareceu) até alguém corrigir de novo à mão — mas pelo menos agora essa correção manual SOBREVIVE aos syncs seguintes, não é mais apagada sozinha.

### Segundo bug achado na mesma investigação: câmbio vazando pro "investido" da Nomad, desde jan/2025 (05/09)

Luiz reparou que a Nomad tinha ido de US$26.416,34 pra US$26.783,43 num mês sem ter aportado nada — "isso é rentabilidade, não aporte". A Nomad **não é Pluggy** (é conta manual, atualizada por um popup em `PUT /brokers/:id/positions`), então o bug aqui é diferente do de Ação/FII acima.

- **Causa raiz**: `brokers.ts` reconvertia o **valor investido acumulado inteiro** (em USD) pela cotação do dólar DO DIA, toda vez que o popup era salvo — mesmo sem aportar 1 dólar a mais, o BRL "investido" subia junto com o câmbio.
- **Prova matemática**: dividindo o BRL guardado pela `fxRateToBRL` daquele mês (guardamos as duas coisas por snapshot), o valor em dólar de julho e setembro/2026 é **idêntico** nas 3 posições afetadas (ETF AOK + 2 bonds, ativos sem relação nenhuma entre si) — só a cotação subiu de 5,0736 pra 5,1441. Reconstruindo o histórico completo desde jan/2025 da mesma forma (confirmado batendo com a planilha real "PLANEJAMENTO - PESSOAL", aba INVESTIMENTO26): o bug existe desde o início do tracking. Os únicos aportes/resgates reais em quase 2 anos foram fev/25 (-US$531,89), mar/25 (-US$73,15), dez/25 (+US$1.000), jan/26 (+US$1.052,82) e fev/26 (+US$88,46) — todos os outros ~16 meses tinham delta zero em dólar, ou seja, 100% do "aporte" mostrado era só câmbio.
- **Fix de código** (`brokers.ts`): agora converte só a **diferença** em dólar (o aporte/resgate real) pela cotação de hoje, e soma em cima do BRL histórico já registrado — nunca recota o principal antigo. Mesma técnica já usada na correção de Ação/FII acima (preservar histórico, só o que muda de fato entra convertido).
- **Retroativo**: restaurado `investedAmount`/`fxRateToBRL` de setembro/2026 das 3 posições Nomad pros valores de julho (delta comprovadamente zero) — backup do `prod.db` antes, verificado por SQL direto depois.
- **Decisão de produto**: em vez de seguir tentando derivar "investido" de fontes automáticas que não dão essa informação (Pluggy pra Ação/FII, conversão de câmbio pra Nomad), Luiz decidiu **travar `investedAmount` usando os valores reais que ele já tem na planilha** (colunas "VALOR INVESTIDO"/"Valor Aplicado" das abas INVESTIMENTO26/FIIs/Ações) e, daqui pra frente, registrar aporte novo manualmente (ele aponta ativo + valor, o sistema soma como delta em cima do valor travado) em vez de deixar qualquer sync recalcular o campo. Comparando ticker a ticker com a planilha (ago/26), quase tudo já bate exatamente com o que tinha sido corrigido em 05/09 (ver bug acima) — só Eletrobras (AXIA3/6/7/11/13/14, corporate action bagunçando o ticker) e Copel (CPLE3 vs CPLE6) ficaram divergentes, pendente de investigação separada (não é bug de câmbio, é reorganização de classe de ação).
- **Pendente**: construir a modal de "registrar aporte" (seleciona ativo existente — já traz corretora/moeda — ou cria ativo/corretora novo; salva um registro de contribuição que soma como delta no `investedAmount` travado, com histórico auditável) — desenho aprovado, implementação ainda não iniciada.

### Lançamento manual antecipado casa sozinho com a compra real da Pluggy (06/09)

Ideia do Luiz pra contornar o atraso da Pluggy pra sincronizar compra de cartão: lançar a compra manualmente assim que ela acontece (via "Lançar gasto manual" em Orçamento — ver acima), já contando no orçamento com valor "virtual", em vez de esperar os dias de atraso da Pluggy. Quando a transação real chegar no sync, o sistema casa as duas e confirma sozinho — sem contar a compra 2x.

- **`Transaction.awaitingPluggyMatch`** — novo campo, `true` só quando o lançamento manual foi feito contra um banco que TEM sync automático de cartão (`dataSource: "pluggy"` + `"transactions"` no `scope`). Nunca fica `true` pra corretora manual de verdade (Wise, Nomad, INCO) — essas nunca vão ter uma transação real da Pluggy pra casar depois.
- **Matching em `pluggyTransactionSync.ts`**: antes de criar uma transação nova vinda da Pluggy, procura um lançamento `awaitingPluggyMatch: true` do MESMO broker com valor igual (tolerância de 1 centavo de arredondamento) numa janela de ±10 dias da data real — a Pluggy às vezes demora pra postar a compra na fatura. Achando, ATUALIZA o lançamento manual em vez de criar linha nova (descrição/data/valor viram os reais, ganha `externalId`, `awaitingPluggyMatch` vira `false`) — a categoria que o Luiz já escolheu na hora de lançar NUNCA é sobrescrita (mesmo princípio já usado na reconciliação PENDING→POSTED).
- Se for uma compra parcelada, o lançamento confirmado ainda entra na projeção de parcela futura normalmente (passo 2 do sync) — só não passa pelo `resolveCategoryId` de novo, já que a categoria é a que o usuário escolheu.
- Badge "pendente" em "Últimas transações" (Dashboard) enquanto não confirma — visual, não afeta nenhum total (o valor já conta no orçamento desde o lançamento, confirmado ou não).
- **Não implementado ainda**: uma forma de cancelar manualmente um lançamento que nunca vai casar (ex: comprou em outro cartão por engano) — hoje ele fica "pendente" pra sempre até um match aparecer. Fora do escopo de hoje.

### Achado real na mesma época: Pluggy categoriza errado, e editar categoria virou self-service (06-07/09)

Luiz achou uma compra (pamonha, "MP *CLARISSYLAYAN") categorizada como "Transporte > Uber, 99" — a própria Pluggy manda essa transação com a tag "Taxi and ride-hailing" (nosso `PLUGGY_CATEGORY_MAP` em `pluggyTransactionSync.ts` confiava nisso direto, sem checar se faz sentido). Corrigido à mão as 3 ocorrências existentes + criada a `CategorizationRule` pra próxima já vir certa.

**Resolvido (07/09)**: Luiz decidiu — "o banco não sabe exatamente do que se trata, ignora a categoria vindo do Pluggy". Removido `PLUGGY_CATEGORY_MAP` inteiro (só tinha essa 1 entrada mesmo); `resolveCategoryId` agora usa SÓ `suggestCategory` (nossas `CategorizationRule`, construídas do que o Luiz mesmo já categorizou) — sem regra ainda, fica sem categoria, nunca mais chuta pela tag do banco. Confirmado com ele: uma vez que ele corrige uma categoria (à mão, ou pelo editor self-service de "Todas as transações" acima), a próxima compra do MESMO comerciante já chega categorizada sozinha — é exatamente o que `reinforceRule`/`CategorizationRule` já fazem, só que agora sem risco de a Pluggy reverter no sync seguinte.

Luiz pediu, pra não precisar mais me chamar pra isso: **"Todas as transações do mês"**, nova seção em Orçamento (07/09) — lista toda `Transaction` do mês navegado com um seletor de categoria por linha. Trocar chama `PUT /transactions/group` (mesmo endpoint da revisão de categorização em lote, já reforça a `CategorizationRule` do comerciante) com só aquele 1 id. Update otimista na tela — não espera o servidor confirmar pra refletir a troca, já que é uma ação de baixo risco e reversível.

**Processo, não código**: o Luiz corrigiu nessa mesma conversa que eu tinha implementado uma feature inteira (a reconciliação de lançamento antecipado acima) só porque ele perguntou "o que acha?" — pergunta aberta pede opinião, não é luz verde pra codar/migrar/deployar. Registrado em memória permanente (`confirm-before-implementing`): só implementar depois de confirmação explícita, e sempre "posicionar" ele (explicar o que vi) antes de corrigir dado que pareça errado, decisão de correção é conjunta.

### "Dias abaixo da meta esse mês" no gráfico de gasto diário (07/09)

Pedido do Luiz: no gráfico de "Meta diária de gasto" (Dashboard e Orçamento), quantos dias ele ficou abaixo da meta — "o recorte tem que ser focado no mês atual". Implementado em `budget-summary`: `daysUnderGoalThisMonth`/`daysWithGoalThisMonth`, sempre calculado a partir do mês-calendário ATUAL de verdade (`now`, não o mês navegado em Orçamento nem os últimos 14 dias do gráfico) — mesmo critério já usado em `dailyGoal`/`lastDayWithSpend`. Conta do dia 1 até hoje; dia sem `DailySpendGoal` cadastrada fica fora dos dois números (não dá pra avaliar cumprimento sem meta); dia com gasto exatamente igual à meta conta como "dentro". Verificado contra SQL direto antes do deploy (setembro/26: 7 dias rastreados, 6 abaixo, só dia 04 estourou a R$168,38 vs meta de R$150).

### Editor de categoria não deve mexer em transferência/receita de projeto (07/09)

Luiz reparou (compra "Pagamento" de R$3.769,98 do BTG — pagamento do financiamento da Usina Solar) que "Todas as transações do mês" mostrava seletor de categoria de despesa em TODA linha, inclusive receita de projeto (campo "categoria" ali guarda o nome do CLIENTE, outro conceito) e transferência (`isTransfer: true` — Pagamento de fatura/financiamento, Tarifa Anuidade/Estorno). Investigado a fundo: **os totais de gasto já estavam corretos** (`isTransfer` já exclui certo em toda agregação), o problema era só a UI convidando a mexer em algo que não devia. Fix: seletor editável só em `type === "expense" && !isTransfer`; o resto vira legenda somente-leitura ("Transferência — não conta como gasto" / "Receita de projeto — categoria automática").

**Alarme falso durante o teste, já descartado (07/09)**: cheguei a avisar o Luiz que "Tarifa Anuidade Diferenciada" (a cobrança, não o Estorno) estava com `isTransfer: false` em produção — só que a checagem tinha sido feita no `dev.db` LOCAL (banco de teste, divergente), não em produção. Conferido direto no `prod.db`: cobrança e Estorno sempre estiveram `isTransfer: true` os dois, todo o histórico — nunca existiu gasto fantasma real. Nenhuma correção foi aplicada (nem precisava).

### Sync de Pix (conta BANK) de todos os bancos (07/09)

Luiz perguntou "o pix tem como saber o destinatário?" — confirmado com dado real: a Pluggy manda `paymentData.receiver.documentNumber` sempre, e `paymentData.receiver.name` só quando o destinatário é empresa (CNPJ); pessoa física (CPF) vem só o número. A partir disso, pediu pra trazer Pix de todos os bancos, com regra pra não sujar dado: **só grava Pix ENVIADO (DEBIT) pra outra pessoa/empresa de verdade** — Pix recebido nunca vira Transaction (mantém a regra travada de nunca inferir receita de movimentação bancária), e "pra mim mesmo" (mesmo documento como payer E receiver — comum entre contas próprias) também nunca é gravado.

- `isPixToThirdParty()` — compara `payer.documentNumber` com `receiver.documentNumber` na MESMA transação. Funciona pra qualquer banco, sem guardar CPF do Luiz em lugar nenhum do código (a Pluggy já resolve os dois lados). Sem documento de um dos lados (raro), ignora por segurança.
- `pixDescription()` — usa o nome do destinatário (CNPJ) como descrição, ou "Pix para CPF/CNPJ ...", nunca o texto genérico "pix key transfer" — sem isso a `CategorizationRule` nunca aprenderia por comerciante de verdade.
- Reaproveita o `findAwaitingMatch` já existente do sync de cartão: lançamento manual antecipado (o motivo original do pedido — "assim vamos conseguir bater a faxina, hotel") casa e confirma sozinho quando o Pix real chega.
- **Testado com dado real antes do deploy**: local (broker 99, sem tocar produção) confirmou reconciliação + idempotência (2ª rodada não duplica). Depois do deploy, rodado de verdade em produção: **124 Pix reais sincronizados** (BTG 2, 99 66, Sofisa 0, C6 56), 143 ignorados (pra mim mesmo/sem documento) — incluindo a confirmação exata dos 2 lançamentos manuais que motivaram o pedido ("Faxina" → "Pix para CPF 081.026.034-45" R$200; "Hotel em Natal" → "CAMARGO ALUGUEL DE IMOVEIS LTDA" R$84).
- Categoria automática ainda não existe pra esses novos comerciantes (Pix é tudo novo) — vão entrar "sem categoria" até o Luiz categorizar uma vez cada um pelo editor self-service ("Todas as transações do mês"), que a partir daí aprende sozinho.

### Projeto/recebimento em moeda estrangeira (07/09)

Luiz cadastrou Soilytix em R$ (`contractValue: 23500`), mas o contrato real é em USD — recebeu a 1ª parcela de US$2.250 e o valor nunca ia bater por causa de câmbio + tarifa Wise (US$10,92) + IOF (US$8,48, ~0,38% — alíquota padrão de câmbio simplificado, igual em qualquer provedor; a tarifa da Wise já é competitiva, mas vale comparar contra Payoneer/Nomad se quiser reduzir essa parte). Decisão: parar de tentar fazer BRL bater com USD (impossível por definição) e medir progresso do contrato NA MOEDA REAL.

- `Project.contractValueForeign`/`currency` — opcionais, só informativos. `contractValue` continua 100% em BRL e segue sendo o único número que alimenta DAS/receita bruta/"a receber" em toda a agregação existente — ZERO mudança de comportamento nos cálculos já existentes.
- `ProjectReceipt.grossAmountForeign`/`feeAmount`/`iofAmount` — nível de detalhe completo (confirmado com o Luiz: prefere separar tarifa de IOF em vez de só um número consolidado). `amount` continua sendo o BRL LÍQUIDO real que caiu na conta (digitado do extrato, nunca calculado) — é o único valor que já virava `Transaction`/dashboard/orçamento, sem mudança nenhuma aí.
- "Progresso do contrato" novo (`receivedForeign`/`remainingForeign` em `GET /projects`): soma USD bruto contra USD combinado — sempre bate exato, porque compara a mesma moeda dos dois lados.
- Testado localmente ponta a ponta com os números reais do Soilytix antes do deploy (progresso "USD 2.250,00 de USD 9.400,00", receita líquida de R$11.200,50 criada certa) — dado de teste removido depois.
- **Sem UI de "editar projeto" ainda** — só dá pra setar `currency`/`contractValueForeign` na CRIAÇÃO do projeto. Soilytix já existe em produção sem esses campos (criado antes dessa feature) — precisa de um ajuste manual (script) ou de uma tela de edição pra corrigir retroativo. Pendente: perguntar ao Luiz o valor real total do contrato Soilytix em USD.

### Consistência visual dos gráficos + UI espremida no mobile (07/09)

Luiz mandou print de 3 problemas de UI:

1. **Linha do zero devia ser tracejada igual a linha de meta** — `SmoothLineChart` desenhava a linha do zero SÓLIDA de propósito (comentário antigo: "pra não confundir com a meta/threshold"), mas isso quebrava a linguagem visual única que ele quer em todo gráfico. Trocado pra tracejada igual ao threshold — como é componente compartilhado, corrige em todos os gráficos de uma vez só.
2. **Linha de categoria em Configurações espremida no mobile** — nome + badge (Essencial/Não essencial) + 3 botões de ação brigando pela mesma linha em <480px chegava a quebrar "Cuidado Pessoal" em 2 linhas. Ações vão pra linha de baixo nesse breakpoint — mesmo padrão já usado antes na linha de corretora (Settings.module.css).
3. **Bug real, não só espremido**: em "Todas as transações do mês" (Orçamento), nome de comerciante longo tipo "CAMARGO ALUGUEL DE IMOVEIS LTDA" estava SOBREPONDO o valor da transação no mobile, e o seletor de categoria vazava pra fora da tela (cortado). Ícone+descrição agora reivindicam a linha inteira sozinhos, seletor/rótulo+valor descem pra uma segunda linha — testado em 375px, sem sobreposição/corte.

**Um 4º ponto reportado não foi confirmado**: uma modal ("Lançar gasto manual") aparentemente cortada/deslocada no mobile. Reproduzi algo parecido no emulador desta sessão, mas rastreei até um artefato conhecido do PRÓPRIO emulador (zoom/escala pra caber no painel quebra `position: fixed`, efeito clássico de `transform` criando novo containing block) — não consegui confirmar se é um bug real do app ou só da ferramenta de teste. Não marcado como corrigido; fica pendente confirmar num celular de verdade.

### 7 problemas reais de mobile, com print do celular de verdade (07/09)

Luiz mandou 7 prints do próprio celular (não mais o emulador desta sessão, que tinha limitação conhecida — ver seção anterior). Todos confirmados e corrigidos:

1. **FII/Ação pulando mês na legenda** — `pickTickIndices` (SmoothLineChart) usava arredondamento (`Math.round(i*step)`) que criava saltos IRREGULARES quando o histórico passava de 14 pontos (comum em FII/Ação: até 24 meses de dado). Trocado por passo fixo (`Math.ceil`) — pula sempre de N em N, padrão prevísivel.
2. **Labels de data encavalando** — número de labels era fixo (`max=14`) pensado só pro desktop. Agora mede a largura REAL do container via `ResizeObserver` e calcula quantas cabem (~68px por label) — mesma causa raiz do ponto 1, resolvido pro caso geral.
3. **Alocação de investimentos (VerticalBarChart)** — colunas verticais espremiam nome ("Fica E...") em tela estreita. Vira lista item por item em <640px: nome à esquerda (quebra linha, nunca trunca), barra horizontal, % à direita.
4. **Tabela de parcelas futuras** — exigia scroll horizontal. Vira card por parcela em <640px (Vencimento/Parcela/Cartão/Categoria como linhas rotuladas) — mesma lista de dados, só a apresentação muda via CSS (tabela e cards coexistem no DOM, alternados por media query).
5. **Logo do header empilhado e cortando** — agora fica do lado da saudação, mesma linha.
6. **Carrossel "Por mês" ultrapassando a borda** — mostrava sempre `perPage` chips fixos (6, pensado pro desktop). Agora calcula quantos cabem de verdade na largura disponível via `window.innerWidth`, nunca mais que o pedido pelo chamador.
7. **Gráfico de pizza espremendo a legenda** — em <480px a legenda desce pra baixo (era do lado, cortando valor) e o gráfico cresce de 160px pra 220px.

**Bug de cascata CSS pego durante o teste**: a regra mobile do VerticalBarChart tinha ficado ANTES da regra base no arquivo — mesma especificidade (uma classe só), então a base (depois no arquivo) ganhava e a tela estreita nunca aplicava de verdade, mesmo com a media query batendo. Lição: regra responsiva de mesma especificidade sempre precisa vir DEPOIS da base no arquivo, media query sozinha não garante prioridade. Corrigido movendo pro final do arquivo.

Todos os 7 verificados visualmente em viewport 375px (emulador local) antes do deploy — dessa vez sem o artefato de `position:fixed` que atrapalhou a verificação anterior, já que nenhum dos 7 envolvia elemento fixo.

### Modal deslocada no mobile — fix defensivo sem reprodução 100% confirmada (07/09)

Fechando a pendência da modal "Lançar gasto manual" aparentemente cortada/deslocada no mobile (print anterior do Luiz). Não deu pra reproduzir com certeza: o emulador desta sessão tem artefato próprio com `position:fixed` (achado documentado antes), e o simulador de iOS de verdade não está disponível aqui (`Xcode is installed but not selected` — precisa de `sudo xcode-select -s /Applications/Xcode.app/Contents/Developer`, comando que só o Luiz pode rodar).

Mesmo sem confirmação 100%, o app é PWA e o padrão bate com um bug conhecido do WebKit em modo standalone no iOS: teclado abrindo (campo de data/número desses modais) encolhe a viewport VISUAL, mas `vh`/`inset:0` sozinho referencia a viewport de LAYOUT (antes do teclado) — desloca/corta o `position:fixed`. Aplicado o fix padrão da indústria pra essa classe de bug: `width:100vw` + `height:100dvh` explícitos em cima do `inset:0`, nos 6 modais do app (mesmo `.overlay` duplicado em cada `.module.css`). `dvh` acompanha a viewport visual de verdade; sem efeito colateral em desktop (confirmado visualmente — dvh se comporta igual a 100% sem teclado virtual).

**Pendente de verdade**: confirmar com o Luiz se isso realmente resolveu no celular dele. Se não resolver, o simulador de iOS (depois do `xcode-select`) seria o próximo passo pra reproduzir com certeza.

### Gráficos travados no período errado — rolling vs calendário (08/09)

Luiz observou que o app é organizado mês a mês/ano a ano, então alguns gráficos não fazem sentido como "rolling" (janela móvel) — têm que travar no calendário. Auditado os 3 que ele citou:

- **"Recebido no ano"** — já estava certo (só `[1º jan, 1º jan+1)` do ano corrente). Confirmado, sem mudança.
- **"Média mensal" (Projetos)** — estava errado: rolling 12 meses, misturando até 3 meses do ANO PASSADO na média. Corrigido pra só janeiro até o mês atual — `avgMonthly12m` renomeado pra `avgMonthlyThisYear`.
- **Gráfico "Meta diária de gasto"** (Dashboard + Orçamento) — estava errado: rolling 14 dias, misturando dias do mês anterior no início de cada mês. Corrigido pra só o dia 1 do mês corrente até hoje — `last14Days` renomeado pra `daysThisMonth`. Confirmado com o Luiz que ficar com poucos pontos nos primeiros dias do mês é aceitável (melhor que misturar mês). A comparação "vs. mês anterior" também virou mês-a-mês-corrido (dia 1 ao N contra dia 1 ao N do mês anterior, não mais "14 dias contra os 14 antes desses") — compara sempre o mesmo número de dias dos dois lados, senão um mês em andamento sempre pareceria "menor" que um mês fechado.

Verificado com dado real antes do deploy: `daysThisMonth` com exatamente 8 dias (01–08/set), `monthlyReceived` com 9 meses (jan–set) somando exatamente `receivedThisYear` (R$186.822,48).

### Modal "Compras sem categoria" larga + seta do &lt;select&gt; própria (08/09)

Luiz mandou print da modal de revisão de categoria (`TransactionReviewModal`) forçando scroll horizontal, e reparou que a seta do dropdown ficava "esmagada no canto".

- **Modal larga**: `max-width` era 720px, nunca cabia nome de comerciante longo + 4 colunas numéricas + seletor de 220px de uma vez. Aumentado pra 960px (mesma faixa do `ManualPositionsModal`, 920px).
- **Seta do `<select>` própria**: a seta nativa varia demais entre navegador/SO — removida (`appearance: none`) e trocada por uma seta SVG via `background-image` no `Input.module.css` COMPARTILHADO (não só nesse modal — todo `<Select>` do app usa a mesma classe `.input`), com cor batendo com `--ink-soft` dos dois temas (não dá pra referenciar variável CSS dentro de um data-URI, por isso hardcoded os dois valores hex).

### Compra parcelada marcada na própria Transaction (08/09)

Luiz viu duas compras parceladas reais aparecerem só com a opção de categorizar, sem nenhum indício de que eram parceladas: "Renato Veloso Assessoria" (C6, R$165) e uma compra da Adidas que — achado pelo próprio Luiz — chegou no sistema com o nome genérico "MASTERCARD" (R$36,11/mês).

Investigado com dado real: as DUAS já estavam corretas no `UpcomingInstallment` (parcelas futuras já projetadas — Renato 2/3 e 3/3, Adidas/MASTERCARD 2 a 6 de 6). O que faltava era a PRIMEIRA parcela — a que já virou `Transaction` de verdade — nunca carregar consigo a informação "isso é parcelado": ela aparecia igual a qualquer compra à vista, com só um dropdown de categoria.

Causa raiz: `pluggyTransactionSync.ts` já recebe `creditCardMetadata.{installmentNumber,totalInstallments}` da Pluggy (usa isso pra disparar a projeção das parcelas futuras), mas descartava os dois valores depois de usar — nunca gravava na própria `Transaction`.

Fix:
- `Transaction` ganhou `installmentNumber`/`totalInstallments` (migration `20260908135831`), preenchidos direto do `creditCardMetadata` nos 3 pontos de escrita do sync (criação nova, confirmação de PENDING→POSTED, e reconciliação de lançamento manual adiantado).
- Badge "N/total" no comerciante em **Compras sem categoria** (`TransactionReviewModal`), **Todas as transações do mês** (Orçamento) e no Dashboard — mesmo padrão visual do pill "pendente" já usado pra `awaitingPluggyMatch` (`cards.module.css`, cor neutra/accent em vez de aviso).
- `/upcoming-installments/groups` (alimenta "Revisar parcelas futuras") ganhou `paidCount` — quantas parcelas da mesma compra já viraram `Transaction` de verdade — exibido como "1 já lançada · 5x restantes" ao lado do que já existia. Antes a compra não desaparecia da lista (as futuras continuavam lá), mas parecia que só tinha 5 parcelas no total, escondendo a 1ª. **Terminologia corrigida pelo Luiz (08/09)**: não existe "parcela paga" isolada — ele sempre paga a fatura inteira do cartão fechada; a parcela virar `Transaction` só significa que ela já entrou na fatura desse mês, não que foi quitada à parte. Por isso o texto é "já lançada", não "paga" (o campo interno continua se chamando `paidCount`, mas o rótulo visível evita essa palavra).
- Backfill (`installmentNumber`/`totalInstallments` são campo novo, sem dado histórico) rodado em produção contra as 561 transações com `externalId` da Pluggy: deriva parcela/total pela cadeia de `UpcomingInstallment` já projetada da mesma compra (mesmo `purchaseId` do `externalId`, sem precisar recontatar a Pluggy). Corrigiu 12 compras retroativamente, incluindo as duas que o Luiz reportou (Renato 1/3, MASTERCARD/Adidas 1/6) e outras 10 que já estavam capengas do mesmo jeito sem ninguém ter notado ainda (Booking.com, Amazon, Academia Korpus, Pague Menos, etc.).

**Limitação que fica registrada, sem solução automática**: o nome "MASTERCARD" pra essa compra da Adidas não é um problema de sincronização (não é o caso de PENDING→POSTED que já existe pro `pluggyPending`) — é literalmente o que a Pluggy manda como `description` já `POSTED` (`pluggyPending: false` confirmado). Parece um financiamento tipo "parcelado lojista" que sai na fatura com nome genérico da bandeira, não do comerciante. O app não tem hoje um jeito do Luiz anotar "essa é a Adidas" numa `Transaction` (o `UpcomingInstallment` já tem esse `note` pra isso — a `Transaction` não). Fica como próxima pendência se ele quiser.

### Nota livre na Transaction (08/09)

Resolvendo a limitação registrada acima: `Transaction` ganhou `note` (migration `20260908141831`) — mesmo campo/mesma ideia do `UpcomingInstallment.note` já existente, só que pra uma compra que já aconteceu. Puramente documental, nunca sobrescreve `description`/categoria/valor.

- `PUT /api/transactions/:id/note` — corpo `{ note }`, `null`/string vazia limpa.
- Editável direto em **Todas as transações do mês** (Orçamento): um botão discreto ("nota") vira `<Input>` ao clicar, salva sozinho no blur ou Enter (mesmo padrão otimista de update já usado pra trocar categoria ali).
- Só leitura no Dashboard (edição mora só em Orçamento, que é a página de gestão).
- Investigado ainda a segunda compra da Adidas ("Parcela de compra lojista MasterCard", R$112,05, C6) que motivou esse pedido: confirmado ao vivo na Pluggy que o `creditCardMetadata` dela só tem `cardNumber` e `billForecastDate` — SEM `installmentNumber`/`totalInstallments` nenhum (diferente do padrão "falta billForecastDate" já documentado pra PEOPLE BIKE SHOP/TOKSTOK). Ainda está `PENDING` do lado da Pluggy — o mecanismo de reconciliação PENDING→POSTED (que eu estendi pra também gravar installment ao confirmar) pode capturar isso sozinho se a Pluggy soltar mais dado quando fechar; não é garantido, já que "parcelado lojista" tende a ser um tipo de financiamento sem granularidade de comerciante mesmo confirmado.

### PWA não recarregava sozinho num deploy novo (08/09)

Luiz mandou print da tela de Categorias em Configurações sem o fix de wrap mobile de uma correção anterior desta sessão — mas reproduzindo local em 375px, o código JÁ estava certo (badge + 3 botões de ação aparecem e quebram linha normalmente). Causa real: **stale cache de PWA instalado**, não um bug de CSS.

`registerType: 'autoUpdate'` (vite.config.ts) já faz o novo service worker assumir sozinho em segundo plano a cada deploy, mas isso não força a ABA JÁ ABERTA a recarregar — um PWA standalone no iOS raramente "fecha" de verdade (o usuário só resume o processo já em memória pela home screen), então o JS antigo continua rodando indefinidamente até um reload de verdade acontecer. Um fix já deployado podia nunca chegar em quem só resume o app.

Fix (`main.tsx`): escuta o evento `controllerchange` do `navigator.serviceWorker` e recarrega a página uma única vez quando isso dispara (exatamente o momento em que o novo SW assume) — fecha essa lacuna pra qualquer deploy futuro, não só esse.

**Verificado localmente** (`npm run dev` no backend + frontend, PIN de teste local — nunca produção): tela de Categorias em 375px renderiza corretamente com o código atual (chevron, nome, badge de tipo e os 3 botões de ação todos visíveis, quebrando pra 2ª linha como esperado).

### Auditoria de duplicação de componente — `.iconBtn`/chevron/pill (08/09)

Luiz apontou (com razão) que vários componentes redefinem o mesmo elemento visual do zero em vez de usar algo compartilhado, citando `.iconBtn` como exemplo. Confirmado por grep: **11 arquivos `.module.css` diferentes definem sua própria `.iconBtn`**, e não é só duplicação — é INCONSISTÊNCIA real:

- 6 modais (`BudgetReviewModal`, `InstallmentReviewModal`, `TransactionReviewModal`, `ManualPositionsModal`, `MonthlySummaryModal`, `ContributionModal`) + `Patrimonio.module.css`: idênticos, 28px, `--r-sm`, `--fill-muted`/`--ink-soft` — copiados um do outro.
- `CategoryManager.module.css`: 26px, `--r-full` (redondo, não quadrado arredondado).
- `Projetos.module.css`: 24px, `--r-full`, fundo transparente (sem `--fill-muted`).
- `AppLayout.module.css`: 40px, `--r-sm` — contexto diferente (header), tamanho maior faz sentido, mas ainda vale herdar a mesma base.

Nenhuma dessas variações parece intencional — é o resultado de eu recriar o elemento a cada componente novo em vez de reaproveitar. Luiz confirmou fazer a consolidação completa na hora (não só os 6 idênticos).

**Feito**: `components/IconButton.tsx` + `.module.css` — único botão de ícone do app daqui pra frente. API: `size` ('sm' 28px padrão | 'lg' 40px, só header) × `variant` ('default' fundo sempre visível | 'ghost' transparente até hover, ação secundária de lista | 'danger' ícone vermelho persistente | 'dangerConfirm' fundo vermelho suave, 2º clique de "excluir" armado). Padronizado no formato da maioria (`--r-sm`, não `--r-full`) — mesma linguagem visual do `<Input>`/`<Select>`.

Migrados os 20 pontos de uso em 12 arquivos `.tsx` (`BudgetReviewModal`, `InstallmentReviewModal`, `TransactionReviewModal`, `ManualPositionsModal`, `MonthlySummaryModal`, `ContributionModal`, `TransactionModal` — reaproveita o CSS do `ContributionModal` —, `CategoryManager`, `SecuritySettings`, `Projetos`, `Patrimonio`, `AppLayout`), removendo a definição local de `.iconBtn`/`.iconBtnDanger`/`.iconBtnDangerConfirm` de cada um dos 11 `.module.css`. Bundle de CSS de produção encolheu (62,24kB → 60,11kB gzip) — confirma que era duplicação de verdade, não só código parecido.

Decisão consciente: o `.toggle` (seta de expandir/recolher categoria-mãe, 20px, sem fundo nem em hover) NÃO virou `IconButton` — é um controle de disclosure, semântica diferente de um botão de ação, mesmo sendo visualmente parecido. Consolidar só o que É de fato o mesmo componente, não tudo que tem um ícone dentro.

**Verificado localmente** (PIN de teste, nunca produção) via `getComputedStyle` em cada variante: Categorias (`default` 28px/12px-radius/fill-muted em "Nova subcategoria"/"Editar"/"Excluir"), header do app (`lg` 40px/12px-radius/ink), modal de categorização (`default` 28px, botão "Fechar"), Projetos (`ghost` transparente em "Pausar", `danger` ícone vermelho transparente em "Cancelar") — todos batendo exatamente com a variante esperada.

### Aposentado o "Adicionar posição manual" (08/09)

Luiz mandou print dessa modal (o "+" flutuante em Patrimônio) confuso sobre `Valor investido`/`Valor atual` — "por que preciso digitar isso de novo toda vez? Se eu invisto 20 USD, ele já soma, não preciso recadastrar o total". Investigado: ele estava certo, e o que ele descreveu **já existia**, só que em outro lugar — essa modal era sobra de ANTES do "Registrar aporte" (`ContributionModal`, 05/09) existir, nunca aposentada depois.

Hoje o app tem 3 mecanismos de posição manual, e só 2 fazem sentido:
- **"Registrar aporte"** (`ContributionModal`) — escolhe corretora/ativo existente ou cria novo, um único valor com toggle Aporte/Resgate, **soma** (nunca substitui) no `investedAmount` (ver `services/contributions.ts`). Cadastro de ativo novo já nasce com `marketValue = investedAmount` (0% de rentabilidade até atualizar) — exatamente o "vira a base do valor" que o Luiz descreveu.
- **"Atualizar posições" por corretora** (`ManualPositionsModal`, em Configurações) — atualiza só o `valor atual` (mark-to-market: juros, valorização), nunca mexe no investido, mantém histórico mês a mês.
- ~~"Adicionar posição manual"~~ (removido) — corretora/ativo em texto livre (sem escolher os já cadastrados), pedia os DOIS valores absolutos toda vez, e o `POST /positions` fazia `upsert` por mês — usar 2x no mesmo mês SOBRESCREVIA silenciosamente. 100% redundante com os outros dois.

Luiz confirmou manter o "+" flutuante (mesmo padrão de Projetos/Orçamento) — só reapontado pra abrir a MESMA `ContributionModal` do botão "+ Registrar aporte" do topo, em vez do formulário próprio.

**Removido**: `showAddForm`/`addForm`/`saveNewPosition` e a modal inteira de `Patrimonio.tsx`; `api.addPosition` de `api.ts`; a rota `POST /api/positions` inteira e a const `SECURITY_TYPES` órfã de `positions.ts` (sem outro chamador — confirmado por grep antes de apagar); CSS órfão (`.overlay`/`.sheet`/`.sheetHeader`/`.addForm`) de `Patrimonio.module.css`. Verificado local: FAB abre "Registrar aporte" corretamente, sem erro de console.

### Câmbio USD/BRL travando com 429 da AwesomeAPI (08/09)

Luiz mandou print de `Falha ao buscar cotação USD/BRL: 429` tentando registrar um aporte em dólar (NOMAD AOK) logo depois do fix acima. Confirmado ao vivo: o IP do droplet estava sendo rate-limitado pela AwesomeAPI (gratuita, sem chave, sem SLA) NAQUELE momento — de outro IP (minha máquina) a mesma chamada respondia 200 normal. Não é bug nosso, é dependência externa sem garantia nenhuma travando uma ação básica do app.

Fix (`services/fx.ts`): novo model `FxRateCache` (migration `20260908162422`) — toda vez que a API responde de verdade, o câmbio é gravado ali. Quando a chamada ao vivo falha (qualquer motivo: 429, fora do ar, timeout), `getUsdToBrlRate()` cai pro último valor bom conhecido em vez de travar a ação inteira. Câmbio não pula o suficiente numa janela de poucas horas pra isso distorcer o valor investido de um jeito que importe. Fallback usa TTL curto (5min, contra os 30min do cache normal) — assim que a API voltar, a próxima chamada já tenta ao vivo de novo sozinha.

Como a tabela é nova (zerada) e a API ainda estava 429 no momento do deploy, semeei um valor inicial (5,0906 — bid real buscado de outro IP às 13:20 do mesmo dia) pra o fallback já ter o que servir na primeira tentativa, em vez de falhar uma vez a mais até alguém conseguir uma cotação ao vivo. **Verificado end-to-end em produção** (não só a leitura isolada da tabela): rodei a função real `getUsdToBrlRate()` no servidor com a API ainda 429 de lá — voltou `5.0906` pelo fallback, sem erro.

### Nova categoria "Conta Corrente" em Patrimônio — 99, Wise, BTG, Sofisa, C6 (08/09)

Luiz: "99 e Wise precisa voltar para a categoria de Conta-Corrente... deixar ele como renda fixa não está fazendo mais sentido". Investigado: ele tinha razão, e isso já tinha sido identificado antes — comentário de 01/09 no código da Wise já dizia "é liquidez, não investimento", e o ativo dela já tinha sido renomeado de "CDB - Liquidez Diária" pra "Conta Corrente" na época; só o `type` nunca acompanhou porque essa categoria não existia na lista ainda. Confirmado, Luiz pediu pra estender também pro BTG, Sofisa e C6.

**Regra aplicada** (`services/pluggySync.ts`):
- A fatia `accounts.bankData.automaticallyInvestedBalance` ("CDB - Liquidez Diária", vem de `GET /accounts`, não de `/investments` — ver nota de 25/08 no topo do arquivo) agora grava `type: "Conta Corrente"` em vez de `"Renda Fixa"`. É universal (qualquer broker), então cobre 99 e a fatia equivalente do BTG automaticamente — sem precisar de exceção por corretora, e sem tocar no resto da carteira do BTG (ações, FII, Tesouro, CRA, Debênture, "CDB - BANCO ANDBANK" — esses vêm de `/investments`, caminho separado, intocado).
- Novo `CHECKING_ACCOUNT_ONLY_BROKERS = new Set(["C6", "Sofisa"])`: essas duas corretoras não separam conta corrente de investimento no produto delas — confirmado pelo padrão de dado (Sofisa tinha ~83 securities `pluggy:*` todas nomeadas idênticas "CDB - BANCO SOFISA S.A." com IDs diferentes, sinal de reinvestimento automático a cada ciclo, não escolha deliberada de comprar CDB de novo toda hora). Pra essas duas, TODO saldo sincronizado ao vivo vira "Conta Corrente".
- `brokers.ts`: `fixedType` da Wise (usado pelo popup "Atualizar posições") trocado de "Renda Fixa" pra "Conta Corrente".
- Frontend: "Conta Corrente" adicionado ao início da lista de tipos em `ContributionModal`/`ManualPositionsModal`; ícone `Banknote` no agrupamento de Patrimônio (`TYPE_ICONS`). Sem migration — `Security.type` sempre foi string livre.

**Retag retroativo** (backup do `prod.db` antes, script `.mjs` com dry-run primeiro): 88 `Security` corrigidas de "Renda Fixa" pra "Conta Corrente". Cuidado explícito pra NÃO pegar investimento deliberado de verdade — cada corretora foi auditada individualmente antes de decidir o que entra:
- **BTG**: só a linha `pluggy:autoinvest:...` ("CDB - Liquidez Diária", ~R$302) mudou. As 14 linhas manuais antigas de taxa nomeada (`MANUAL:BTG:CDB ANBANK 14,15%`, `CDB MASTER 120%`, etc.) e TODA a carteira viva (ações, FII, Tesouro, CRA, Debênture, `CDB - BANCO ANDBANK`) ficaram exatamente como estavam — são investimento de verdade.
- **99**: a linha ao vivo (`pluggy:autoinvest:...`) + 2 linhas manuais históricas do MESMO conceito (`MANUAL:99:EMERGENCIA`, mesmo nome "CDB - Liquidez Diária"; `MANUAL:99:CC`, literalmente "CC"). `MANUAL:99:CDB` e `MANUAL:99:MONETUS` ficaram de fora — nome ambíguo demais pra assumir que é liquidez sem confirmar com o Luiz.
- **Sofisa**: as ~83 linhas `pluggy:*` ao vivo (incluindo uma emitida como "CDB - BANCO PINE S/A" — nome de emissor diferente, mesma corretora/produto) + `MANUAL:SOFISA:EMERGENCIA` (histórico, mesmo conceito). As 4 linhas manuais de taxa nomeada (`CDB 15,50%`, `CDB PINE 15.30%`, etc.) ficaram de fora — investimento deliberado antigo de verdade.
- **C6**: só a 1 linha ao vivo (`CDB - BANCO C6 S.A.`). As 3 linhas manuais de taxa nomeada (`CDB 110%`, `CDB 112%`, etc.) ficaram de fora.
- **Wise**: só `MANUAL:WISE:EMERGENCIA` (o único ativo real que sobra lá, ver nota de 01/09). `CAD`/`EUR`/`CDB MAXIMA`/`FUNDO` são resíduo congelado desde 03/2023, já excluídos do popup de atualização — não mexidos.

Resultado (setembro/2026): "Conta Corrente" soma R$123.079,14 — nova 3ª maior fatia da alocação, atrás só de Renda Fixa (R$208.240,70, ainda o que sobrou de investimento deliberado de verdade) e FII (R$174.161,19). Verificado por soma agregada antes/depois de aplicar (total geral do patrimônio não muda — é só reclassificação, nenhum valor foi somado/subtraído).

### Erro corrigido: CDB real de C6/Sofisa não é Conta Corrente (08/09, mesmo dia)

Luiz corrigiu na hora: *"Sofisa, BTG e C6 tem investimento e conta corrente. Por que você categorizou os CDBs de sofisa e C6 como conta corrente se eles são investimentos? Conta Corrente não tem valor investido, cotas, preço único... é dinheiro que fica na conta corrente."*

Ele tinha razão. Eu tinha criado `CHECKING_ACCOUNT_ONLY_BROKERS = new Set(["C6", "Sofisa"])` baseado só no PADRÃO dos dados (dezenas de securities com nome idêntico, a maioria zerada) — nunca confirmei contra a Pluggy se existia uma fonte de saldo em conta separada de verdade pra esses dois. Checado ao vivo (`GET /accounts`) na hora da correção:

- **C6**: conta BANK com `balance: 0` e `automaticallyInvestedBalance: 0` — nenhum saldo parado agora. O "CDB - BANCO C6 S.A." (R$63.118,66, custo de aquisição real R$52.318,00 em `amountOriginal`) é investimento de verdade.
- **Sofisa**: mesma coisa, conta BANK zerada. Os CDBs (vários com R$10-22 mil de custo de aquisição real) são investimento de verdade.
- **BTG**: esse eu tinha acertado — conta BANK dele TEM `automaticallyInvestedBalance: 371,71` de verdade, separado do resto da carteira (`/investments` retorna as ações/FII/Tesouro num payload totalmente separado do `/accounts`).

**Fix**: removida a exceção por corretora de `mapSecurityType()` — `FIXED_INCOME` volta a virar sempre "Renda Fixa", pra qualquer corretora, sem hack. A fatia real de conta corrente (quando existir) já vem coberta pelo mecanismo universal (`automaticallyInvestedBalance` → "Conta Corrente", ver seção acima) — não precisa de exceção nenhuma, ele funciona pra QUALQUER corretora que a Pluggy reportar saldo parado, e simplesmente não cria nada quando o saldo é zero (caso do C6/Sofisa hoje).

**Revertido no banco** (mesmo backup do fix original, sem precisar de um novo): as 81 securities do Sofisa (`pluggy:*`) + a 1 do C6, de volta pra "Renda Fixa". Mantido como "Conta Corrente": `MANUAL:SOFISA:EMERGENCIA` (lançamento manual histórico, mesmo padrão já confirmado certo pro 99/Wise — não é um CDB ao vivo da Pluggy).

**"Conta Corrente" real, depois da correção**: R$3.152,71 (Wise R$139,56 + 99 R$2.711,05 + BTG R$302,10) — bem menor que os R$123 mil errados de antes, e agora reflete literalmente só dinheiro parado, sem cota nem valor investido, exatamente a definição que o Luiz deu. Renda Fixa volta a R$328.167,13.

**Lição registrada**: um padrão estatístico no dado (nomes repetidos, muitos zerados) não é evidência de categoria — precisa confirmar contra a fonte de verdade (aqui, `GET /accounts` da própria Pluggy) antes de generalizar uma regra por corretora inteira.

### Conta Corrente não tem cota/preço/investido (08/09, mesmo dia)

Luiz aprofundou o modelo: *"Em conta corrente não existe cotas, preço, investido. Ali a dinâmica vai ser diferente. Sempre será atrelado ao histórico da conta... a gente registra isso pela variação. Os nomes do 99 e BTG, não é CDB - Liquidez, chama de conta corrente apenas."*

Duas mudanças em `pluggySync.ts`, na mesma entrada da fatia `automaticallyInvestedBalance` (99 e BTG):
- **Nome**: "CDB - Liquidez Diária" → "Conta Corrente" (era nome de produto, não faz sentido pra quem só vê saldo parado).
- **investedAmount sempre = marketValue**: antes herdava um valor congelado do primeiro snapshot (mesma lógica usada pra Renda Fixa/on-chain — "base de custo" que só "rende" com o tempo). Pra conta corrente isso é errado: não existe base de custo, só saldo. Sem esse fix, todo depósito ou saque virava "rentabilidade" falsa no `ReturnBadge` — um saque de R$1.000 apareceria como perda de investimento, quando é só dinheiro saindo. Corrigido retroativo nos 4 snapshots existentes dessas 2 securities (baixo valor, mesmo mecanismo automático — seguro reescrever).

**Não mexido, fica registrado pra confirmar com o Luiz**: `MANUAL:SOFISA:EMERGENCIA` (histórico, R$70-80 mil em 2025/2026) tem uma diferença consistente entre investido e valor atual (3-9% ao longo dos meses) que parece mais com rendimento real de investimento do que com saldo parado simplesmente variando por depósito/saque — pode ser que essa entrada específica não seja "conta corrente" de verdade no sentido que o Luiz está definindo agora, mesmo tendo sido tratada como tal antes. Não reescrevi o histórico dela sem perguntar.

**Em aberto, perguntado pelo Luiz, ainda sem resposta implementada**: se faz sentido continuar mostrando `ReturnBadge` (rentabilidade) na tabela de posições de Patrimônio pra linhas de tipo "Conta Corrente" — como não existe mais gap entre investido/atual pras entradas corrigidas, o badge vai mostrar 0% sempre (inofensivo, mas também inútil ali). Recomendação: esconder a coluna "Valor investido" e o `ReturnBadge` quando `group.type === 'Conta Corrente'`, mostrar só "Saldo" + variação vs. mês anterior. Ainda não implementado — esperando confirmação.

**Como atualizar o saldo da Wise (pergunta do Luiz)**: já existe e não muda — Configurações → corretora Wise → "Atualizar posições" (`ManualPositionsModal`, ver `MANUAL_POSITION_CONFIG.WISE` em `brokers.ts`). Esse popup já esconde tipo/quantidade/valor unitário/valor investido pra Wise (`showType: false, showQuantity: false, showUnitValue: false, showInvestedAmount: false`) — só pede o valor atual. Grava um `PositionSnapshot` novo do mês, sem sobrescrever o histórico anterior.

**Implementado** ("pode fazer isso da conta corrente"):
- `positions.ts`: cada posição no `GET /positions` agora vem com `previousMarketValue` — valor do mês anterior da MESMA posição (broker+ativo), resolvido reaproveitando `activeSnapshotsAsOf` (já existente, mesma regra de "o que contava naquele mês" usada em todo o resto do módulo) com `nowYm - 1`. Calculado pra toda posição (é uma segunda passada barata, já em memória), não só Conta Corrente — evita duplicar a regra de "qual snapshot vale" fora desse arquivo.
- `components/BalanceChangeBadge.tsx`: mesmo padrão visual do `ReturnBadge` (seta colorida, texto sempre neutro), mas mostra o delta em **R$, nunca %** — um saldo que vai de R$10 pra R$5.000 num mês não é "49.900% de rentabilidade", é só um depósito.
- `Patrimonio.tsx`: a tabela de posições agora tem 2 layouts de coluna por `group.type` — "Saldo" + "Variação (mês)" pra Conta Corrente; "Cotas/qtd." + "Preço unit." + "Investido" + "Valor atual" + "Rentab." pra todo o resto, sem mudança.

Verificado local (posição de teste temporária no BTG, R$300→R$450, apagada depois de conferir): linha mostrou "R$ 450,00" + "+R$ 150,00" corretos; os outros grupos (Renda Fixa, FII, Ação...) continuam com as 7 colunas de sempre, sem regressão.

## Relatório mensal reconstruído (08/09)

Luiz: *"o que você fez ficou muito pobre... não vi nenhum gráfico nele, nem nada. Esse relatório pode ficar fixo em configurações e eu posso escolher qual mês eu quero visualizar... quero ver tudo que tem em orçamento, projeto e patrimônio, tudo comparativo com o mês anterior."*

**Dúvida respondida antes de implementar** — "preciso de um LLM pra ter dicas de melhoria?": não, pra nada do que ele descreveu (maior compra, categoria que mais gastou, comparação com mês anterior — tudo métrica pura: soma, ranking, delta %). LLM só entraria se ele quisesse uma frase de NARRATIVA interpretando o padrão (ex: "gastou mais em X mas compensou investindo em Y") — não implementado, fica como possível camada futura opcional, não pré-requisito.

**O que existia**: `MonthlySummaryModal` — modal disparado só pelo banner do Dashboard, sempre travado no mês anterior (sem navegação nenhuma), 3 seções rasas, praticamente nenhum comparativo com mês anterior apesar do nome "resumo".

**Reconstruído como `MonthlyReport`** — seção fixa em Configurações (`#relatorio-mensal`), com navegação livre de mês (‹ mês/ano ›, mesmo padrão do Orçamento). O banner do Dashboard agora é um `Link` pra lá, não abre mais modal.

Descoberta importante ao migrar: boa parte do dado comparativo **já existia** no backend, só nunca tinha sido puxado pra esse relatório — `BudgetCategory.previousSpent`, `BudgetSummary.previousTotalIncome`, `WealthOverview.previousTotal`/`investedLastMonth`, `ProjectsSummary.receivedLastMonth`. Reaproveitado tudo via o componente `MonthDelta` (seta colorida + % vs. mês anterior) já usado em outras telas — nada de UI novo pra isso.

**Only genuinely new**:
- `budget.ts`: `biggestPurchase` — maior `Transaction` do tipo expense (não-transferência) do mês, com categoria e data.
- Cálculo client-side (`MonthlyReport.tsx`): categoria que mais **cresceu** vs. mês anterior (maior delta positivo) — diferente de "quem mais gastou" (uma categoria pode ser sempre a maior sem ter crescido nada esse mês específico).
- Gráfico de alocação (pizza) na seção Patrimônio — reaproveita `wealth.allocation`, que já existia mas nunca tinha sido plotado aqui.
- **`wealth.ts` ganhou `month`/`year` opcionais** em `GET /wealth-overview` — sem eles, comportamento de sempre (Dashboard/Patrimônio, que nunca passam esses params, ficam 100% inalterados). Com eles, `nowYm` (o ponto de referência de todo o cálculo — total, `previousTotal`, `movers`, `investedThisMonth`...) desliza pra ver a carteira **como ela estava naquele mês**, não hoje. Sem isso, navegar pra um relatório de um mês passado mostraria o patrimônio de HOJE — errado, e silenciosamente (nenhum erro, só número inconsistente com o resto do relatório daquele mês).

**Removido**: `MonthlySummaryModal.tsx`/`.module.css` (substituído, sem uso restante — confirmado por grep antes de apagar).

Verificado local (PIN de teste, `dev.db`): navegação de mês funciona (testado ago/2026 → jul/2026), as 3 seções carregam com delta correto contra o mês anterior, responsivo em 375px sem overflow (grid de stats vira 2 colunas), sem erro de console.

### Dropdown de "Registrar aporte" com dezenas de duplicatas (08/09)

Luiz mandou 2 prints: o seletor de ativo da modal listando 80+ linhas idênticas "Sofisa — CDB - BANCO SOFISA S.A." e o mesmo pro Tesouro Direto do BTG ("BTG — TESOURO DIRETO - LFT" repetido dezenas de vezes) — "como resolver isso? eu não sei do que se trata".

**Causa raiz**: a Pluggy dá um ID próprio pra cada lote/certificado individual — cada Tesouro comprado numa data diferente, cada CDB renovado automaticamente na Sofisa (produto dela é 100% auto-CDB, reinveste sozinho) — então um broker sincronizado de verdade acumula dezenas de `Security` distintas com o MESMO nome de produto, visualmente indistinguíveis numa lista plana. E pior: nem faz sentido aportar manualmente ali — o sync automático (`pluggySync.ts`) já traz o `investedAmount` real de cada uma via `amountOriginal` da própria Pluggy, então um "aporte" manual nesse fluxo seria redundante (na melhor das hipóteses) ou duplicaria o dinheiro (na pior).

**Fix** (`contributions.ts`, `GET /contributions/assets`): a lista agora exclui:
- Qualquer `securityId` de origem automática (prefixo `pluggy:` ou `onchain:`) — cobre TODO broker com sync de verdade (99, BTG, C6, Sofisa, Phantom), não só os dois do print.
- Tipo "Conta Corrente" (mesmo sendo manual, ex: Wise) — desde o fix de mais cedo hoje (`investedAmount == marketValue` sempre pra esse tipo, sem gap de rentabilidade), um aporte aqui só somaria no `investedAmount` sem tocar `marketValue` (`applyContribution` só mexe num campo por padrão) — quebraria exatamente essa igualdade que acabou de ser corrigida. Atualização de saldo de Conta Corrente continua exclusivamente via "Atualizar posições".

"Registrar aporte" existe especificamente pra corretora SEM dado automático de investido — Nomad, Wise (só pro tipo diferente de Conta Corrente, hoje não tem nenhum), Inco, e qualquer manual futura.

**Verificado em produção**: lista final tem 10 ativos genuinamente manuais — 7 projetos da INCO (real estate crowdfunding) + 3 títulos da Nomad (bond BRAZIL, ETF AOK, bond NVIDIA). Nada de Sofisa/BTG/C6/99, e a Conta Corrente da Wise não aparece mais (como esperado).

### Patrimônio de Renda Fixa subestimado — campo errado da Pluggy (08/09)

Ao investigar por que "TESOURO DIRETO - LFT" aparecia em vários lotes (seção acima), o Luiz reparou num número: o BTG real mostrava R$58.029,97 de saldo bruto pro Tesouro Selic 2029 (quantidade 2,93, batendo certinho com a nossa soma), mas nosso banco somava R$55.860,54 pros mesmos lotes — **quantidade certa, valor errado**.

Investigado ao vivo, campo por campo que a Pluggy manda pra cada lote: nenhum bate exato, mas `amount` (R$58.000,16) fica pertíssimo do BTG real — a diferença de R$29 é só o rendimento de algumas horas entre a consulta e a conferência do Luiz. O campo que eu usava pra `marketValue`, `balance` (R$55.860,54), fica sistematicamente ABAIXO do `amount` — conferido em toda posição de Renda Fixa ativa (BTG, C6, Sofisa): diferença de 0,6% a 3,6%, sempre no mesmo sentido, subestimando o patrimônio total em ~R$6.500 naquele momento.

**Por que existe essa diferença**: o Luiz levantou a hipótese certa — `balance` é o valor JÁ LÍQUIDO do imposto regressivo provisionado (o que sobraria se resgatasse agora), `amount` é o valor bruto de mercado (antes desse imposto futuro). Debênture/CRA não tinham diferença nenhuma (0%) — não são tributados do mesmo jeito, ou a Pluggy não provisiona imposto pra esse tipo.

**Decisão** (discutida, não só aplicada): ficar com `amount` (bruto), não `balance` (líquido). Motivo principal — consistência: Ações/FIIs/Fundos/Cripto no app já mostram valor de mercado bruto (ninguém desconta o IR sobre ganho de capital que vai ser cobrado na venda); se só Renda Fixa mostrasse líquido de imposto futuro, o "Patrimônio total" ficaria misturando dois critérios contábeis diferentes. É também literalmente o que o BTG chama de "saldo bruto" — o número que ele destaca. Ideia registrada pro futuro: se um dia fizer sentido um "líquido estimado de resgate" (o imposto é regressivo por prazo — varia por lote, não é uma alíquota fixa), isso merece ser um número SEPARADO, não substituir o valor atual.

**Fix** (`pluggySync.ts`): `marketValue` passa a vir de `inv.amount` (fallback pra `inv.balance` se algum dia vier null — nunca visto acontecer). Ação/FII não muda nada (`amount === balance` sempre pra esses, confirmado 05/09).

**Aplicado em produção**: backup do `prod.db` antes, re-sync manual de BTG/C6/Sofisa rodado na hora (sem esperar o sync automático 1x/dia) — Tesouro Selic 2029 confirmado em R$58.000,16 no banco, batendo com o BTG real. Só corrige daqui pra frente — não dá pra recalcular meses passados retroativamente (Pluggy não expõe valor histórico ponto-a-ponto), então a evolução mensal mostra um salto único no mês em que o fix rodou.

**Pendência levantada na mesma conversa**: sync de investimento (`syncBrokerInvestments`) não está no agendador automático — só o de transação de cartão roda 1x/dia sozinho (`services/scheduler.ts`). Uma compra nova de Tesouro/CDB/ação só aparece depois de clicar "Sincronizar" manualmente em Configurações. Luiz perguntou se isso deveria mudar; ainda não implementado, esperando decisão.

### Instância demo atualizada + banco fake regenerado (09/09)

Luiz pediu pra atualizar a demo (`demo.luizrodrigues.com`) e gerar base de dados fake nova, pra mostrar pra um amigo — ela estava parada desde 02/09, sem nenhuma das mudanças de schema/UI de hoje (nem Conta Corrente, nem relatório mensal, nem o `note`/`installmentNumber` da Transaction, nada).

- **Banco**: `demo.db` antigo tinha schema desatualizado (faltavam todas as migrations de hoje) — backup, apagado, recriado do zero via `prisma migrate deploy` direto pro `demo.db` (schema atual completo), depois repopulado com `tmp-import/seed-demo.cjs` (script gitignored que já existia, reaproveitado sem mudança — ainda funciona igual com o schema novo, os campos novos são todos opcionais). 117 transações fake, categorias, 2 corretoras fake + 5 ativos + 6 meses de posição, 8 projetos + recebimentos, DAS de cliente estrangeiro — mesmo conteúdo de sempre, PIN recriado via `POST /auth/setup` (123456).
- **Frontend**: rebuildado com `vite build --mode demo` (lê `.env.demo`, `VITE_DISPLAY_NAME=Convidado`) e sincronizado pra `/var/www/demo.luizrodrigues.com` — antes ainda tinha o bundle de 02/09, sem NENHUMA das telas novas de hoje. Rebuildado de novo em modo padrão depois, pra `frontend/dist` local não ficar no modo demo por engano num próximo deploy do app real.
- **Achado no meio da verificação**: `/api/fx-rate` dava 502 na demo (Patrimônio tem ativo fake em USD, que busca câmbio pra converter na tela) — mesma causa da AwesomeAPI ainda rate-limitada pro IP do droplet (ver fix de mais cedo hoje), só que o `FxRateCache` da demo estava vazio (banco novo, nunca teve um fetch bem-sucedido pra gravar) — sem fallback nenhum pra cair. Semeei um valor inicial (5,09) direto no banco, mesma lógica do bootstrap feito no `prod.db` hoje mais cedo.
- **Verificado end-to-end** (Browser pane, PIN 123456): Dashboard, Patrimônio (pizza de alocação + evolução com dado fake), Relatório mensal (Configurações — comparativo, maior compra, categoria que mais gastou, tudo funcionando com dado fake), zero erro de console depois do fix do câmbio.

### Chevron de Categorias "colado na base" — wrap sem breakpoint (09/09)

Luiz mandou 2 prints seguidos: nome de categoria comprido ("Roupas & Calçados") cortado na borda direita da linha (badge/botões nem apareciam), e "os chevrons estão colados na base". O fix anterior (07/09) só ligava `flex-wrap` dentro de `@media (max-width:480px)` — nome+badge+3 botões não cabem nem em telas um pouco mais largas que isso, e como `.list` tem `overflow:hidden`, o conteúdo simplesmente sumia cortado em vez de quebrar linha.

Fix (`CategoryManager.module.css`): `flex-wrap:wrap` sempre ligado no `.row` (sem gate de breakpoint — quando cabe tudo numa linha não muda nada, quando não cabe quebra sozinho, em qualquer largura, sem precisar acertar um pixel mágico). `align-items` de `center` pra `flex-start` — com wrap ativo, `center` alinhava a seta pelo meio das DUAS linhas (nome+badge em cima, ações embaixo), exatamente o "colado na base" que o Luiz descreveu; `flex-start` alinha pelo topo, ao lado do nome, nas duas situações. `.actions` trocou `flex-basis:100%` (preso a breakpoint) por `margin-left:auto` (empurra pro fim da linha em que cair, funciona em qualquer largura). Verificado via `getComputedStyle` em 340px e 550px — alinhado no topo, sem overflow, sem corte de texto nos dois.

### Relatório mensal: controle + modal (09/09)

Luiz: *"pra não me confundir, em configurações não precisa exibir as infos do relatório, só deixe o mês, visualizar numa modal e baixar pdf"* — a seção fixa inline (construída mais cedo hoje) misturava visualmente com o resto de Configurações.

Reestruturado: `MonthlyReport.tsx` virou só o controle (seletor de mês + botões "Visualizar"/"Baixar PDF", sem fetch de dado nenhum); todo o conteúdo antigo foi pra `MonthlyReportModal.tsx` (novo — recebe `month`/`year` já resolvidos, mostra numa modal overlay/sheet, com "Baixar PDF" e fechar no header, mesmo padrão do extinto `MonthlySummaryModal`). "Baixar PDF" do controle abre a modal já com `autoPrint`, disparando `window.print()` sozinho assim que os dados carregam — não precisa clicar "Visualizar" primeiro. Verificado local: Configurações mostra só mês + 2 botões, "Visualizar" abre a modal completa, zero erro de console.

### Altura das barras de progresso padronizada em 8px (09/09)

Luiz: *"padronize o tamanho das barras em todo o site. Use uma altura para todas"* — print mostrando a barra "TOTAL DO MÊS" visivelmente mais grossa que as de categoria logo abaixo.

Auditoria encontrou 3 alturas diferentes: `.progressTrack` (8px, a maioria — meta diária, orçamento por categoria, meta de patrimônio), `.totalTrack` (14px, só "Total do mês" no Dashboard) e o `.track` duplicado do `RankedBarList` (6px — componente não usado em lugar nenhum hoje, corrigido por consistência mesmo assim). Padronizado tudo em 8px. `.totalTrack` manteve o fundo diferente (`--surface`, não `--fill-muted`) de propósito — essa barra fica dentro do `.totalRow`, que já É `--fill-muted`, então usar o mesmo tom faria a trilha desaparecer contra o próprio fundo do card. `RankedBarList` parou de duplicar `.track`/`.fill` — reaproveita `cards.progressTrack`/`progressFill` como qualquer outra barra do app. Verificado via `getComputedStyle` no Dashboard: todas as barras visíveis em exatos 8px.

### Parcela futura comprometida conta como gasto da categoria/dia (09/09)

Luiz: *"por que as compras parceladas não aparece nas categorias do mês... a compra parcelada deve entrar no orçamento diário também... o gasto do dia a dia + parcela do meu cartão de crédito é o valor que gasto"*. Concreto: a parcela de R$1.159 da "PEOPLE BIKE SHOP" vencendo 03/09 não aparecia em "despesas não essenciais" nem no gráfico diário — só existia como `UpcomingInstallment` manual (Pluggy nunca mandou `billForecastDate` pra essa compra especificamente, ver pendência "PEOPLE BIKE SHOP" abaixo), sem nenhuma `Transaction` real ainda pra 03/09. Confirmei o diagnóstico com o Luiz antes de mexer (ele já tinha acertado sozinho: "ou isso ainda não aconteceu por causa do Pluggy?") e ele confirmou a implementação ("pode fazer").

Mudança em `/budget-summary` (`budget.ts`): `categories[].spent`/`previousSpent` agora somam, além da `Transaction` real do mês, toda `UpcomingInstallment` com vencimento dentro do mês daquela categoria (`projectedSpendByCategory`) — com **dedup**: se já existe uma `Transaction` real no mesmo mês com a mesma chave `purchaseBase(description)+valor` (mesma chave já usada em `/upcoming-installments/groups` pra achar "quantas parcelas já foram pagas"), a parcela projetada correspondente NÃO entra de novo (evita duplicar quando a Pluggy finalmente confirma a compra dentro do próprio mês). `spentProjected` isolado no payload é só a fatia projetada, pro front marcar visualmente — o valor "de verdade" pro usuário (total gasto) sempre foi `spent`, que já vem mesclado. Mesmo tratamento no gráfico diário (`daysThisMonth`): a parcela soma no DIA EXATO do vencimento (não distribuído nem só no fim do mês), com campo `projected` por dia; `todaySpent` e `daysUnderGoalThisMonth` passaram a usar essa mesma função mesclada em vez de duplicar a lógica só com dado real. `totalProjected` novo no topo da resposta.

Front (Orçamento + Dashboard): badge "projetado" (mesmo estilo pill do `installmentPill` já usado em Transaction parcelada) no grupo-pai do accordion E na categoria-folha quando `spentProjected > 0`; nota em "Onde meu dinheiro foi este mês" ("dos quais R$X são parcelas projetadas") quando há algo mesclado; nota abaixo do gráfico "Gasto diário" avisando que inclui parcela ainda não confirmada pela Pluggy.

Verificação: rodei a mesma lógica de `projectedSpendByCategory` num script isolado contra uma CÓPIA local do `prod.db` (nunca toquei produção) — confirmou que a parcela da bike passa a somar R$1.159 em "Bicicleta > Compra" (antes R$0 de gasto real ali) e aparece no dia 03/09 sem duplicar as `Transaction` reais desse mesmo dia (Mercadinho, Hortifruti — compras não relacionadas). Testado visualmente também local (`dev.db`): badges "projetado" aparecem certos no grupo-pai (ex: "Empresa — R$506,62/R$316,38") e na folha correspondente ("Equipamentos — R$506,62/R$0,00"), nota do gráfico diário aparece quando há parcela projetada no período.

### Pizza por categoria-mãe + marca de estouro + modal de detalhamento (10/09)

Três pedidos em sequência sobre a mesma tela ("onde meu dinheiro foi" / "Orçamento do mês"):

1. **Pizza só de categoria-mãe** — *"aqui eu só quero ver as categorias pai, não as subs"*. `pieData` em `Orcamento.tsx` era `budget.categories` folha a folha (~30 fatias, ilegível, e folhas repetem nome entre pais — Aluguel em Moradia E em Transporte>Carro). Agora agrega por `parentName ?? 'Outras'` (mesmo rótulo do accordion). "Outros" que aparece grande é categoria REAL top-level (id `f912c1cf...`), não o fallback.

2. **Marca de estouro no Dashboard** — *"aqui precisa marcar de alguma forma que ultrapassei o limite"* (print do card "Orçamento do mês" com Moradia em 851% da meta, sem nenhum destaque). A página Orçamento já marcava (`isOver` → vermelho + `AlertTriangle` no accordion/folha); o Dashboard não. Adicionado: preenchimento da barra vira `var(--danger)`, ícone de alerta antes do nome, valor `spent/planned` em vermelho — na linha de cada categoria-mãe E na linha "Total do mês". Classes novas em `cards.module.css` (`.progressRowButton`, `.progressRowOver`, `.progressOverIcon`).

3. **Clicar na categoria abre modal "o que está incluso nesse montante"** — *"quando eu clicar na categoria, abre uma modal para eu saber o que está incluso nesse montante"*. Novo endpoint `GET /budget-summary/category-breakdown?month&year&categoryIds=a,b,c` — recebe as folhas já resolvidas pelo front (as que TÊM meta no mês, pra o total bater com a barra) e devolve `{ transactions, projected }`: `Transaction` reais + `UpcomingInstallment` do mês daquelas categorias, com o MESMO dedup de `projectedSpendByCategory` (parcela cuja compra já virou Transaction real no mês não aparece). `CategoryBreakdownModal.tsx` mostra total, faixa "Ultrapassou o planejado em R$X" quando `planned>0 && total>planned`, e duas listas ("Gastos confirmados" / "Parcelas projetadas" com tag `projetado`), cada linha com nota+descrição-crua, vencimento/data, caminho da categoria e valor. Ligado no Dashboard (clica na barra da mãe → todas as folhas do grupo) e no Orçamento (clica na folha dentro do accordion → categoria única). O header do accordion continua só expandindo, não abre modal.

Verificado local (`dev.db`): barra "Transporte" (R$1.577,83 / R$1.050,00) com preenchimento vermelho + ícone; modal abre com faixa "Ultrapassou em R$527,83", R$8,00 confirmado + R$1.569,83 projetado (bike x3, Unidas, Movida, capacete x3) = total da barra. Folha "Itens de Casa" (R$2.708,03, meta R$0) abre modal com as parcelas projetadas somando exatamente o valor da linha, sem faixa de estouro (meta 0 = "sem opinião", mesma convenção `isOver` do resto do app).

### Revisão geral de consistência (11/09)

Luiz: *"às vezes vejo alguns números diferentes em lugares diferentes, e isso me deixa muito inseguro... se eu digo que uma categoria passou do limite, essa regra precisa ser global... se em algum lugar falamos de uma parcela, precisamos mostrar também a quantidade de parcelas."* Pedido de auditoria completa (backend + frontend), usando as regras já documentadas aqui como checklist, pra achar lugar onde uma atualização recente não foi propagada.

**Achados reais e corrigidos:**

1. **"Comprometido em parcelas futuras" podia divergir do total de categoria** — desde a mudança de 09/09 (parcela projetada conta como gasto), `/budget-summary` deduplica contra `Transaction` real do mês (`projectedSpendByCategory`), mas `/upcoming-installments` (o card "Comprometido em parcelas futuras") somava TODA `UpcomingInstallment` do mês sem esse dedup — se uma parcela já tivesse virado gasto confirmado dentro do próprio mês, ela contava duas vezes entre os dois cards, sem nenhuma explicação visível. Exatamente o tipo de "número que não bate" que o Luiz descreveu. Corrigido extraindo `getPostedPurchaseKeys(start, end)` (fonte única desse dedup) e aplicando nos 3 lugares que precisam dele: `projectedSpendByCategory`, `/upcoming-installments` e `/budget-summary/category-breakdown` (que antes duplicava a query inline). Verificado: total de "Comprometido" (R$11.703,67) agora bate exatamente com `totalProjected` da categoria — mesma fonte, garantido por construção, não só coincidência do dado atual.

2. **Badge "N de Total" da parcela não aparecia em toda parcela mostrada** — a regra (Dashboard, "Todas as transações do mês", "Comprometido em parcelas futuras", `TransactionReviewModal`) só valia pras `Transaction` já confirmadas. Dois lugares ficaram pra trás:
   - `CategoryBreakdownModal` (criado em 10/09): a lista "Parcelas projetadas" não calculava posição nenhuma — endpoint não tinha essa lógica. Corrigido usando `buildInstallmentPositions` (mesma função de `/upcoming-installments`) sobre TODA `UpcomingInstallment` (sem filtro de mês/categoria, mesma necessidade de `/upcoming-installments/groups`). De quebra, a modal tinha inventado um estilo próprio pro badge (`.rowInst`, texto colorido) em vez de reusar o `cards.installmentPill` já usado em todo o resto do app — unificado.
   - `biggestPurchase` ("maior compra do mês", no Relatório Mensal): o endpoint não devolvia `installmentNumber`/`totalInstallments` (o campo já existe na própria `Transaction`, só faltava incluir na resposta). Corrigido — a pill aparece quando a maior compra do mês é ela mesma uma parcela de cartão.

3. **Marca de "estourou o planejado" não chegava ao Relatório Mensal** — a regra visual (vermelho + `AlertTriangle`, `spent > planned && planned > 0`) já valia em Dashboard/Orçamento/`CategoryBreakdownModal`, mas o Relatório só mostrava "Estourou R$X" no TOTAL geral, sem dizer qual categoria. Adicionado highlight "Estourou o planejado em: [categoria (+R$X), ...]" com a mesma cor de alerta. Também faltava a nota "dos quais R$X projetado" no "Total gasto" do relatório — já existia em "Onde meu dinheiro foi" (Orçamento) desde 09/09, mas o relatório mostrava o número mesclado sem avisar que uma fatia era projetada. Adicionado.

**Checado e CONFIRMADO consistente** (não precisou de mudança, mas valia a pena verificar):
- Valor de Renda Fixa (fix de 08/09, `amount` em vez de `balance`): todo consumidor (`positions.ts`, `wealth.ts`, `brokers.ts`, `contributions.ts`) lê `PositionSnapshot.marketValue` já corrigido no sync — nenhum recálculo duplicado com a lógica antiga em outro lugar.
- Formatação de moeda: `currency()` usado em todo componente que mostra R$; só `ClientPieChart`/`SmoothLineChart` duplicam a mesma fórmula inline (`toLocaleString('pt-BR', {...})`) em vez de importar — mesmo resultado exato, não é bug visível, só uma duplicação de código pra limpar num outro momento.
- Altura de barra de progresso (8px, padronizado em 09/09): nenhum componente criado depois (`CategoryBreakdownModal`, `MonthlyReportModal`) introduziu uma barra nova com altura diferente.
- "Usado" do cartão de crédito (`/credit-cards`) vs "Comprometido em parcelas futuras": são métricas DIFERENTES de propósito (uma é limite de crédito disponível agora, a outra é compromisso futuro conhecido) — já documentado em 30/08, confirmado que continuam calculadas separadamente sem vazar uma lógica na outra.
- "Parcela N" em Projetos (`ReceiptsList`/pagamento de fornecedor): é um contador de recebimento/pagamento (1º, 2º, 3º...), não uma parcela de financiamento com total fixo desde o início — não existe um "total" pra mostrar ali, então não é a mesma regra do cartão de crédito. Nome um pouco ambíguo ("Parcela" sugere plano fixo) mas não é dado errado — fica como observação, não como bug.

### Leva de design system — badges fixos, hierarquia de valor, radius de barra, tabela vira card no mobile (11/09)

Luiz mandou 16 prints numerados (1-15, um item com 2 imagens) pedindo uma leva de ajustes de UI com uma condição clara: *"essas alterações não têm que ser específica em um item, ela precisa se replicar. Se em algum lugar temos esse componente, precisa ser replicado."* Tratado como trabalho de design system — componente compartilhado em vez de fix pontual, sempre que possível. Toda regra nova daqui (badges fixos, hierarquia de valor, radius de barra, corretora sem cota/preço, tabela-vira-card, `flex:1` sem basis) foi travada em `docs/design-system.md` — qualquer tela nova segue essas regras por padrão, não reinventa.

**1-2. Badges fixos (`Badge.tsx`, novo)**: `ProjectedTag` (cinza — `--fill-muted`/`--ink-soft`, texto "projetado", NUNCA outra cor) e `InstallmentBadge` (pill azul "N/Total", mesma aparência de sempre). Antes das duas existirem como componente, TUDO usava a mesma classe `cards.installmentPill` (azul) — inclusive o badge "projetado", que por isso saía azul também (bug real de origem: uma classe servindo dois conceitos diferentes). `InstallmentBadge` não renderiza nada quando `number`/`total` são `null` (nunca mais "?/N"). Substituído em: Dashboard, Orçamento (accordion, folha, "Todas as transações", "Comprometido em parcelas futuras" — tabela E cards mobile, antes em texto puro sem pill), `CategoryBreakdownModal` (endpoint `category-breakdown` ganhou `buildInstallmentPositions` pras parcelas projetadas, que antes não tinham posição calculada nenhuma), `MonthlyReportModal` (maior compra), `TransactionReviewModal`.

**7-8. `SpentPlannedValue.tsx` (novo) + regra de cor**: par "R$ gasto / R$ planejado" com hierarquia fixa — gasto em preto/bold (`--ink`, 700), planejado em cinza/regular (`--ink-soft`, 400). Estourar a meta NUNCA muda a cor do número, da barra ou do fundo — só o ícone `AlertTriangle` (vermelho) e a seta do `MonthDelta` sinalizam isso, replicando a regra que já existia informalmente em alguns lugares pra TODOS: Dashboard (total do mês + cada categoria), Orçamento (accordion + folha), `CategoryBreakdownModal` (banner "ultrapassou" virou neutro com ícone, antes era fundo+texto vermelho), Relatório Mensal (nova linha "Estourou o planejado em: categoria (+R$X)..." com ícone, antes não existia nenhuma marca de estouro por categoria no relatório). Barra de progresso sempre azul, nunca vermelha. "Gasto diário" em Orçamento ganhou o mesmo ícone de alerta quando o gasto do dia passa a meta (não tinha nenhuma marca antes — achado real, não só pedido).

**3. `CategoryManager` ganha moldura própria**: `cards.card` + `CardHeader` (ícone `ListTree` + título "Categorias"), igual ao card "Meta diária de gasto" logo acima em Configurações — a lista de categorias vivia solta, sem moldura, direto embaixo do `<h2>` da seção.

**4/12. `--r-bar` (4px), novo token de radius**: substitui `--r-full`/`--r-lg` em TODO gráfico de barra (`progressTrack`/`Fill`, `totalTrack`/`Fill` em `cards.module.css`, `.bar` em `VerticalBarChart`). Achado real por trás do item 12 ("esse gráfico não funciona, está tudo igual"): o radius (28px) era maior que a altura de boa parte das barras do gráfico "Por ativo", então toda barra curta virava uma pílula arredondada visualmente idêntica às outras — a proporção real entre os valores ficava escondida atrás do arredondamento. Mesma causa, mesma correção pros dois itens.

**5-6. Colunas de cota/preço removidas pra corretora standalone**: tabela de posições em Patrimônio — Conta Corrente já tinha tratamento próprio (08/09); agora corretora standalone (NOMAD, INCO — identificadas por `group.isBroker`, que resolve pra `broker.standalone` no backend) também ganha tratamento próprio: sem colunas "Cotas/qtd." e "Preço unit." (mostravam "—" pra toda linha, sem informar nada — não existe cota/preço de mercado numa posição de crowdfunding ou num bond avulso). Ação/FII/Fundo/Renda Fixa/Cripto mantêm as 5 colunas normais.

**9-11, 13-15. Achado sistêmico: `flex: 1` puro nunca conta pro `flex-wrap`.** `flex: 1` sozinho tem `flex-basis: 0%` — pro algoritmo de wrap do flexbox, um item com basis zero NUNCA "não cabe", então ele encolhe até sumir em vez de empurrar a linha a quebrar. Resultado real: nome de categoria/projeto comprido colidia visualmente com o badge/chip ao lado (texto cortado sem "...", às vezes sobrepondo) em vez de a linha quebrar limpo. Achado e corrigido em 3 lugares com o mesmo padrão (dar um `flex-basis` de verdade, tipo `flex: 1 1 140px`, pro item "pesar" no cálculo de wrap): `.accordionHeader`/`.categoryRowTop` (Orçamento), `.projectHeaderTop`/`.projectHeaderBottom` (Projetos — a mesma tela tinha os dois problemas: data quebrando letra por letra E nome de projeto colidindo com o chip de status), `.row .name` (CategoryManager). Tabela vira card em tela estreita (mesmo padrão de "Comprometido em parcelas futuras", 07/09) agora replicado em Patrimônio: tabela de posições por corretora/tipo (incluindo as de NOMAD/INCO do item 5-6) e "Projeção ano a ano". Scroll horizontal do Orçamento no mobile: causa raiz era o carrossel "Por mês" — `useResponsivePerPage` calculava o `perPage` correto só depois de montar (`useEffect`), então a PRIMEIRA renderização saía com o `perPage` pedido inteiro (6 colunas de 140px = 840px), e sem limite de largura em lugar nenhum isso empurrava o VIEWPORT INTEIRO a crescer pra caber (`window.innerWidth` chegava a reportar 993 num emulador de 375px de largura real). Corrigido calculando o `perPage` inicial já ajustado (lazy initializer do `useState`, não `requested` cru). Adicionado `overflow-x: hidden` em `html, body` como rede de segurança global — nenhum elemento devia conseguir alargar a página inteira, mas agora isso é garantido mesmo se outro caso escapar no futuro.

Verificado em mobile real (375px, emulador) e desktop: Dashboard, Orçamento, Patrimônio, Projetos, Configurações — `document.body.scrollWidth` conferido igual ao innerWidth (sem overflow) em cada tela testada; badge de parcela resolvendo posição real via Pluggy (`PAGUE MENOS 0208 2/3`) no modal de detalhamento; "Categorias" e linhas de projeto quebrando limpo em vez de colidir.

### Auditoria da leva de 11/09 + unificação dos furos achados (11/09, mesmo dia)

Luiz perguntou, sem rodeio: *"você me garante que todas as classes, estilos, componentes e etc estão sendo respeitados?"* — recusei confirmar sem checar de verdade e rodei grep sistemático em cima de cada regra travada em `docs/design-system.md` naquele mesmo dia. Achados reais (3, de um total de ~7 regras auditadas):

1. **"dos quais R$X projetado"** (nota em "Onde meu dinheiro foi" no Orçamento e no Relatório Mensal) usava a palavra solta em texto cinza em vez do componente `ProjectedTag` — mesma aparência visual, mas não literalmente o componente único que a regra exige. "Onde meu dinheiro foi este mês" também tinha uma classe própria (`.ofPlanned`) reimplementando a mesma hierarquia preto-bold/cinza-fino que `SpentPlannedValue` já fazia.
2. **"Sobrou/Estourou"** no Relatório Mensal ainda pintava o número de verde/vermelho — o único lugar que sobrou depois da leva de 11/09 porque é um padrão ANTERIOR a ela (não foi tocado na primeira passada por parecer "outra categoria de informação"). Sob a regra explícita ("nunca muda a cor do número"), é uma violação, não uma exceção válida.
3. **5 tabelas** ainda só tinham scroll horizontal contido, sem virar card no mobile: `TransactionReviewModal`, `InstallmentReviewModal`, `BudgetReviewModal`, `ManualPositionsModal`, tabela de DAS em Projetos — só as que apareceram nos prints da leva anterior (Orçamento, Patrimônio) tinham sido convertidas.

Luiz: *"pode unificar... o design system é a regra. Se surgir algo novo, adicionamos no design system e aí sim replicamos."* — ou seja: regra escrita > exceção por parecer razoável no momento. Corrigido:

- `ProjectedTag` nos dois lugares de texto solto; `.ofPlanned` removida, trocada por `SpentPlannedValue`.
- `MonthlyReportModal`: número sempre neutro, `AlertTriangle` vermelho só em "Estourou" (mesmo padrão do highlight de categoria estourada logo abaixo, já usava). `.good`/`.bad` removidas.
- As 5 tabelas ganharam a versão card, mesmo padrão/breakpoint (640px) das já convertidas. `InstallmentReviewModal` é a mais complexa (7 campos editáveis por compra — nota, total de parcelas, valor, cartão com opção "Outro", categoria, salvar, excluir); a lógica de estado/salvar/excluir foi extraída pro hook `useGroupForm`, compartilhado entre a linha de tabela (`GroupRow`) e o card (`GroupCard`) — cada um com sua própria instância do hook (só um fica visível por vez via CSS), pra não duplicar a lógica de negócio em dois componentes. `ManualPositionsModal` (Nomad/INCO/Wise) respeita o `fieldConfig` por corretora no card igual já respeitava na tabela.

Verificado: as 3 modais mais complexas (parcelas futuras com 7 campos, compras sem categoria com select+salvar, atualização manual de posição da INCO) renderizadas em mobile real (375px) sem overflow; toggle tabela/card testado nos dois sentidos (375px mostra card + tabela `display:none`; 1024px mostra tabela + card `display:none`).

**Lição de processo, não só de código**: uma auditoria pontual (grep + leitura) depois de uma leva grande de mudanças vale a pena — achou 3 furos reais que "parecer certo visualmente" não capturava. Vale repetir esse tipo de checagem depois de qualquer leva grande de UI, não só quando o Luiz perguntar.

### Mais 4 furos batendo o olho (11/09, mesmo dia) — a auditoria por grep não pega tudo

Depois da auditoria por grep (achados acima), Luiz bateu o olho na tela renderizada e achou 4 problemas reais que grep+leitura de código não capturava, por serem de RENDERIZAÇÃO (cascata CSS, especificidade) — o código "parecia certo" lido isoladamente:

1. **Categorias com caixa dentro de caixa**: `.list` (CategoryManager) tinha border+radius próprios; como a lista passou a viver dentro de `cards.card` na leva anterior (item 3), isso duplicava a moldura visualmente. Removido — lista flat, só o card externo tem borda/radius.

2. **Hierarquia de valor invertida — bug real, não só estética**. `.totalLabel span:last-child`/`.progressLabel span:last-child` (`cards.module.css`) usavam seletor DESCENDENTE (sem `>`), escrito quando o conteúdo do valor era um span único (antes do `SpentPlannedValue` existir). Esse seletor bate em QUALQUER span descendente que seja last-child do próprio pai — inclusive o `.planned` aninhado dentro do `SpentPlannedValue` (que também é "span:last-child" do seu pai imediato). Como `.totalLabel span:last-child` tem mais especificidade que `.planned`/`.spent` sozinhos, ele VENCIA e invertia a regra: planejado saía em negrito preto, gasto saía cinza claro — o oposto exato da regra do design system. Só não aparecia no Orçamento porque a estrutura ali (`.categoryRowValues`, uma classe direta sem seletor `:last-child`) não tinha esse problema. Corrigido trocando pra combinador de FILHO DIRETO (`.totalLabel > span:last-child`), que não vaza pra dentro de componentes aninhados — regra geral daqui pra frente: **nunca usar seletor descendente solto (`.pai span`) quando o span pode conter outro componente compartilhado por dentro; sempre `>` (filho direto)**. Verificado via `getComputedStyle`: `.spent` = rgb(21,23,28) peso 700, `.planned` = rgb(107,112,118) peso 400, batendo em Início e Orçamento.

3. **Ícone de alerta faltando no "Meta diária de gasto" do Dashboard**: Orçamento tem essa marca (leva anterior); o Dashboard tem uma cópia SEPARADA do mesmo widget (JSX duplicado entre os dois arquivos, não um componente compartilhado) que ficou pra trás na correção. Adicionado o mesmo `AlertTriangle`. **Risco estrutural anotado**: enquanto "Meta diária de gasto" existir como dois blocos de JSX independentes (Dashboard.tsx e Orcamento.tsx), qualquer ajuste futuro nesse widget precisa lembrar de aplicar nos dois lugares — candidato a virar componente compartilhado se continuar divergindo.

4. **Título de página inconsistente**: Patrimônio/Projetos/Configurações tinham `<h1 class="pageTitle">` (3 cópias idênticas do mesmo CSS, uma por arquivo); Orçamento usava `<h1 class="sectionTitle">` (estilo de rótulo pequeno, não de título de página); Início não tinha `<h1>` nenhum — só ia direto pros rótulos de seção, que ainda por cima eram `<h1>` também (3 na mesma página, semanticamente errado). Corrigido: `.pageTitle` virou definição ÚNICA em `cards.module.css` (removidas as 3 cópias); toda página tem exatamente um `<h1 className={cards.pageTitle}>`; agrupadores DENTRO de uma página (ex: "Orçamento"/"Patrimônio & Investimentos"/"Projetos" dentro de Início) viraram `<h2 className={cards.sectionTitle}>` — nunca `<h1>` pra isso.

Verificado com `getComputedStyle` (não só olhar a tela) em Início, Orçamento e Configurações antes de subir.

**Lição de processo, parte 2**: grep encontra "componente errado sendo usado"; não encontra "seletor CSS com especificidade errada vazando pra dentro de um componente aninhado" nem "título que existe mas com o estilo errado" — esses só aparecem olhando a tela renderizada de verdade, ou inspecionando `getComputedStyle` em cima do DOM real. As duas checagens são complementares, nenhuma substitui a outra.

### Proventos reais de Ação/FII — dividendo/JCP/rendimento (11/09)

Luiz: *"preciso mostrar os dividendos de alguns investimentos. Ações e FII eu recebo dividendos. Como podemos fazer isso?!"* — pendência documentada desde 25/08 (`PositionSnapshot.dividends` já existia no schema, sempre `null`: "não vem no payload de `/investments`, precisaria de uma chamada extra em `/investments/{id}/transactions`").

Investigado ao vivo ANTES de implementar (regra do projeto: nunca supor formato de payload, sempre confirmar com dado real) — testei `GET /investments/{id}/transactions` contra o BTG real com PETR4 e HGRE11:

| Ativo | Data | Tipo | Valor |
|---|---|---|---|
| PETR4 | 20/08/2026 | `INTEREST` | R$ 86,57 |
| HGRE11 | 15/01/2026 | `INTEREST` | R$ 189,00 |

Confirmado: proventos (dividendo de ação, JCP, rendimento de FII) sempre vêm com `type: "INTEREST"` — a Pluggy não distingue dividendo de JCP entre si, mas separa bem de compra/venda (`type: "BUY"/"SELL"`). Endpoint pagina (`total`/`totalPages`/`page`/`results`).

**Implementado:**
- `pluggy.ts`: `getAllInvestmentTransactions(id)` — busca todas as páginas de uma vez.
- `pluggySync.ts`: `fetchMonthlyDividends(investmentId, month, year)` soma os `INTEREST` de uma posição dentro do mês sendo sincronizado; chamado só pra Ação/FII (`secType`) — Renda Fixa/Fundo/Cripto não têm esse conceito, sem gastar uma chamada extra da Pluggy à toa por posição que nunca vai ter provento. Erro pontual na chamada (rate limit, rede) devolve `undefined`, não `null` — no `upsert`, isso faz o Prisma **não mexer** no campo, preservando um provento real já coletado num sync anterior desse mesmo mês (o sync roda 1x/dia + sob demanda; sem essa distinção, uma falha pontual apagaria dado bom).
- `wealth.ts`: o campo já existia como `projectedDividends`/`projectedDividendsLastMonth` (nunca teve valor real, nome era um placeholder) — renomeado pra `dividendsThisMonth`/`dividendsLastMonth` agora que é dado de verdade.
- `positions.ts`: `dividends` por posição, pro front mostrar por ativo (não só o agregado).

**Frontend (Patrimônio)** — perguntei ao Luiz o nível de detalhe antes de implementar (`AskUserQuestion`), ele confirmou os dois:
- Card novo **"Proventos recebidos"** (ícone `Coins`), ao lado de "Alocação de investimentos"/"Destaques do mês" — total do mês + `MonthDelta` vs. mês anterior. Empty state ("Sem provento coletado ainda pra Ação/FII") quando `dividendsThisMonth` é `null`, nunca R$0,00 fingido.
- Coluna **"Proventos (mês)"** na tabela de posições — só aparece pra grupo Ação/FII (`showDividends = group.type === 'Ação' || group.type === 'FII'`), tanto na tabela desktop quanto no card mobile; ausente em Renda Fixa/Fundo/Cripto/Conta Corrente/corretora standalone (mesmo princípio já usado pra cota/preço, 11/09 mesmo dia).

**Verificado com dado real de produção** (não só teste): rodei um sync isolado do BTG depois de subir o código (script padrão, apagado depois) — 44 posições de Ação/FII ganharam `dividends` preenchido nesse mesmo mês, incluindo valores reais não-zero (BBSE3 R$156,67, VALE3 R$111,68, HTMX11 R$69,60, ITUB4 R$3,47) e zero de verdade pro resto (ainda não pagou esse mês, não é "não coletado"). Confirmado que BTG é a ÚNICA corretora com Ação/FII via Pluggy hoje — nenhum outro broker precisou de sync extra. Frontend testado com dado fake em `dev.db` (nunca em produção): card mostra o total certo, coluna aparece só nas tabelas certas — `dev.db` restaurado ao estado original depois do teste.

### Gráfico de proventos por mês (Ação x FII), total no ano e seta de variação (11/09, mesmo dia)

Luiz pediu, no mesmo dia da feature acima: *"quero um gráfico por mês do ano... o que veio do FII e o que veio da Ação... quanto já ganhei de proventos no ano total. O box pode ocupar a linha inteira. Na coluna do proventos eu quero saber se ele foi maior ou menor que o mês passado, com a setinha."*

**Backend:**
- `wealth.ts`: `dividendsByMonth` (array `{label, acao, fii}`, janeiro até o mês corrente REAL) e `dividendsThisYear` — mesmo critério de ano-calendário já usado em "Recebido no ano"/"Média mensal" de Projetos (nunca mistura mês do ano passado, sempre `now`-based mesmo quando a rota recebe `month`/`year` de relatório histórico).
- `pluggySync.ts`: reescrito pra fazer **backfill retroativo** — a cada sync, busca o extrato completo (`getAllInvestmentTransactions`) e roda `updateMany` em TODO `PositionSnapshot` já existente daquela posição, não só o mês sendo sincronizado agora. Sem isso, o gráfico só teria barra a partir de hoje (dia que a feature nasceu), mesmo a Pluggy já tendo histórico desde sempre.

**Achado no meio do caminho (bug de consistência, não pedido explicitamente mas corrigido por iniciativa própria — mesmo princípio de "o design system é a regra, não só onde foi visto primeiro" já aplicado a CSS, agora aplicado a dado)**: o card "Recebido este mês" e a coluna "Proventos (mês)" por posição usavam `activeSnapshotsAsOf` (a mesma função que decide "qual é o valor de mercado atual" arrastando pra frente o último snapshot conhecido quando uma corretora não ressincronizou esse mês específico) — certo pra `marketValue`/`investedAmount` (são ESTADO, "quanto vale hoje"), errado pra `dividends` (é FLUXO, "quanto entrou nesse mês exato"). Isso fazia o card mostrar um número diferente da última barra do próprio gráfico no mesmo card. Corrigido pra somar sempre o snapshot do mês/ano EXATO (`dividendsForYm` em `wealth.ts`, `dividendsByExactMonth` em `positions.ts`) — `null` quando aquele mês específico não tem dado ainda, nunca herdando o valor de um mês anterior.

**Frontend**: `DividendsByMonthChart.tsx` (novo componente) — barra empilhada de 2 cores por mês, modelado no padrão visual/responsivo de `VerticalBarChart` (vira linha horizontal ≤640px). Cores fixas (não cicladas por índice como no `ClientPieChart`): Ação reaproveita `--accent`, FII ganha token novo `--dividends-fii` (`#3FB6A8` claro / `#5CCFC1` escuro — mesmo teal já usado num stop do `--grad`, não introduz tom novo). Card "Proventos recebidos" agora `cards.fullWidth`, com total do ano em texto abaixo do gráfico. Seta `MonthDelta` (mesmo componente já usado em "Investido este mês"/patrimônio total) na coluna "Proventos (mês)" de cada posição, tabela e card mobile — só aparece quando o mês anterior tem provento real coletado (`previousDividends != null && > 0`), nunca fingindo base de comparação.

Verificado local (dado fake em `dev.db`, restaurado depois) em desktop, mobile e dark mode — card cheio confere com a última barra do gráfico depois da correção acima.

### Ícone de estouro reordenado + círculo, sidebar fixa, sino com aviso, modo privacidade (11/09, mesmo dia)

4 pedidos numa tacada só, a partir de 2 screenshots + 1 mockup do Luiz:

1. **`OverBudgetIcon` (`components/Badge.tsx`)** — o `AlertTriangle` solto que existia duplicado em 8 lugares (Dashboard, Orçamento, `CategoryBreakdownModal`, `MonthlyReportModal`) virou um componente único: círculo `--danger-soft`/`--danger`, ícone 14px (tamanho padrão de ícone de interface do design system), **sempre depois** do texto/valor — antes vinha antes (`<AlertTriangle/>R$ 416,74`), pedido do Luiz foi inverter pra `R$ 416,74 <círculo>`. As 8 CSS classes antigas (`.overIcon`/`.progressOverIcon`, 4 arquivos diferentes) ficaram mortas e foram removidas.
2. **Sidebar fixa ao rolar** (`AppLayout.module.css`) — `.sidebar` (desktop, ≥900px) ganhou `position: sticky; top: 0; align-self: flex-start; height: 100svh`. Sem isso, o `.shell` (flex row) esticava a sidebar pra acompanhar a altura de `.main` (que cresce com o conteúdo da página), e ela rolava junto — `align-self: flex-start` tira do stretch padrão do flexbox.
3. **Sino com pontinho vermelho** — reaproveita a MESMA contagem que já alimentava o banner "compra sem categoria" do Início (`GET /transactions/uncategorized-groups`), agora também buscada em `AppLayout.tsx` (dono do header, existe em toda página) e refeita a cada troca de rota (`useLocation().pathname` como dependência — o layout não desmonta entre páginas, sem isso o pontinho ficaria preso depois de categorizar tudo em outra tela).
4. **Modo privacidade** — pedido do Luiz: *"quero mostrar a plataforma pra alguém sem que a pessoa veja meus números de fato... apenas nos valores"*. Ícone de olho no header (substituiu a lupa de busca, que nunca teve ação nenhuma) alterna um `PrivacyContext` (`lib/PrivacyContext.tsx`, persistido em localStorage) que borra (`filter: blur(6px)`) todo valor em R$ da tela via um componente `<Money>` (`components/Money.tsx`) — nunca rótulo, categoria, percentual, data ou quantidade, só o dinheiro. Aplicado em TODO lugar do app que mostra R$: Dashboard, Orçamento, Patrimônio, Projetos, Configurações, todos os modais (relatório mensal, detalhamento de categoria, revisão de transação/orçamento), `SpentPlannedValue` (par gasto/planejado — um fix aqui cobre dezenas de call sites de uma vez), `BalanceChangeBadge`, `VerticalBarChart`/`RankedBarList` (inclusive o detalhe no hover), `DividendsByMonthChart`, `ClientPieChart` (tooltip E legenda — essas usavam `toLocaleString` direto em vez do `currency()` compartilhado, por isso escaparam da primeira varredura por `grep "currency("` e só apareceram na verificação visual) e `SmoothLineChart` (tooltip do hover, usado em todo gráfico de evolução/gasto diário/investido por mês). Não borra `title=` de tooltip nativo do navegador (não são visíveis sem hover deliberado e CSS não alcança esse conteúdo) nem valor dentro de `<input>` sendo editado (meta de patrimônio, aporte mensal). Verificado desktop/mobile/dark mode: toggle liga/desliga instantâneo, persiste ao navegar entre páginas.

### Reordena box de Proventos + hover "de onde veio a grana" (11/09, mesmo dia)

Luiz: *"jogue o box dos proventos para baixo do destaque do mês. Ficará Alocação + Destaque do mês em uma linha e os proventos na outra. Quando eu passar o mouse em proventos, quero saber de onde veio a grana."*

- **Reorder**: em `Patrimonio.tsx`, o card "Proventos recebidos" (`fullWidth`) estava ENTRE "Alocação de investimentos" e "Destaques do mês" — como é full-width, isso quebrava a linha dos outros dois sem necessidade. Movido pra depois dos dois: agora Alocação+Destaques dividem uma linha, Proventos ocupa a linha de baixo sozinho.
- **Hover "de onde veio a grana"**: `wealth.ts` agora calcula, pra cada mês de `dividendsByMonth`, um `breakdown: {label, value}[]` — soma por ativo (ticker, ou nome quando não tem ticker) dentro daquele mês, maior primeiro, só entra quem realmente pagou (>0). Front (`DividendsByMonthChart.tsx`) envolve o rótulo do mês (embaixo da barra) no `HoverCard` genérico do projeto (mesmo padrão já usado em `VerticalBarChart`/`RankedBarList` — nunca um hover novo do zero), listando cada ativo com `HoverRow` + `<Money>`.
- **Achado no meio do caminho**: o popup do `HoverCard` (`.popup`) não tinha `max-height` — testando com uma corretora cheia (BTG, 24 Ação + 18 FII pagando no mesmo mês = 42 linhas), o popup esticava pra fora da tela. Adicionado `max-height: 320px; overflow-y: auto` + `pointer-events: auto` (era `none` — sem isso o popup ficava travado, não dava pra rolar o mouse dentro dele) no componente COMPARTILHADO `HoverCard.module.css`, então todo hover-detalhe do app (não só esse) ganha esse limite de segurança.

Verificado local (dado fake em `dev.db`, restaurado depois): linha Alocação+Destaques lado a lado, Proventos embaixo cheio, hover no mês de agosto mostra as 42 linhas rolando dentro do popup.

### Nova tabela `DividendPayment` — proventos de jan a set, não só a partir de agosto (11/09, mesmo dia)

Luiz, depois de eu reportar que só agosto/setembro tinham provento real: *"me traga todos desse ano, não apenas o de agosto. De janeiro até agora."*

**Causa raiz investigada com dado real** (nunca supor): o gráfico "por mês do ano" só mostrava agosto/setembro preenchidos porque `dividendsByMonth`/`dividendsThisMonth` liam o campo `PositionSnapshot.dividends`, e o BTG só passou a sincronizar Ação/FII por ATIVO INDIVIDUAL via Pluggy a partir de agosto/2026 — de janeiro a julho a carteira inteira vivia agregada num único `PositionSnapshot` manual ("MANUAL:BTG:AÇÕES"/"FIIS", sem ticker). Só que o extrato de transações da Pluggy (`GET /investments/{id}/transactions`) já tinha histórico bem mais antigo — confirmado ao vivo: HTMX11 paga todo mês desde set/2025, VALE3/BBSE3 também têm pagamentos em vários meses de 2026. O backfill retroativo (`fetchAndSyncDividends`) só fazia `updateMany` num `PositionSnapshot` que já existisse pro mês — pra jan-jul isso nunca existia por ticker, então esses meses ficavam pra sempre vazios mesmo com dinheiro real recebido.

**Fix**: nova tabela `DividendPayment` (`brokerId, securityId, month, year, amount`, unique nos 4 primeiros) — grava o provento de TODO mês do extrato incondicionalmente, sem depender de já existir um `PositionSnapshot` daquele mês. `pluggySync.ts` agora faz upsert nela (além do `updateMany` de backfill no `PositionSnapshot`, mantido pra alimentar a coluna por posição quando o mês tem snapshot de verdade). `wealth.ts` (`dividendsByMonth`/`dividendsThisMonth`/`dividendsLastMonth`/`dividendsThisYear`) e `positions.ts` (`dividendsByExactMonth`) passam a ler dessa tabela nova, não mais do campo no snapshot.

**Verificado com sync real contra dev.db** (nunca contra prod — mesma credencial Pluggy real, mas base local): rodei `syncBrokerInvestments` isolado (script padrão, apagado depois) e o `DividendPayment` populou 14 meses de verdade, de ago/2025 a set/2026, com valores reais variando por mês (R$686 a R$2.633) — gráfico em Patrimônio passou a mostrar jan-set/2026 cheio, com breakdown por ativo correto no hover de cada mês (ex: janeiro lista KNCR11 R$332,80, HGRE11 R$189, MXRF11 R$165,20...). `dev.db` restaurado ao estado original depois (a tabela nova ficou vazia de novo, só a estrutura permanece via migration).

**Deployado em produção** (migration + código, mesmo dia): backup do `prod.db` antes da migration (apagado depois de confirmar `PositionSnapshot`/`AppAuth` intactos), `prisma migrate deploy`, `prisma generate` (o client do servidor precisa ser regenerado depois de uma migration nova — esquecido na primeira tentativa de build, corrigido na hora), build, `pm2 restart`. **Ainda falta** uma sincronização de verdade do BTG rodar em produção (botão "Sincronizar" em Configurações) pra popular o `DividendPayment` de produção pela primeira vez — tentei disparar isso eu mesmo via script, bloqueado pelo classificador de ações em produção; pedido ao Luiz pra clicar.

### Lançamento manual de provento — fundo VALORA (11/09, mesmo dia)

Luiz: *"em relação ao fundo Valora, acho importante mostrar os rendimentos que recebo deles... vou adicionar manualmente os valores que recebi desde a criação do fundo, com a data e o valor. Assim ele vai aparecer na coluna de Rendimento."* Perguntei via `AskUserQuestion` dois pontos de escopo antes de implementar: (1) o lançamento manual deve somar no total/gráfico agregado "Proventos recebidos" também, não só na coluna da posição — confirmado que sim; (2) o botão deve valer pra qualquer posição tipo Fundo (não só VALORA especificamente) — confirmado, reaproveitável pra outro fundo parecido no futuro.

- **Backend**: `positions.ts` ganha 3 rotas — `GET /dividend-payments?brokerId&securityId` (histórico da posição), `POST /dividend-payments` (cria/substitui o provento de UM mês — reenviar a mesma data corrige um valor errado, não duplica) e `DELETE /dividend-payments/:id`. Grava direto na `DividendPayment` — a MESMA tabela que a Pluggy usa pra Ação/FII, então o lançamento manual automaticamente conta em tudo que já lê dessa tabela (coluna "Proventos (mês)", card/gráfico agregado, seta de `MonthDelta`), sem nenhum código de exibição separado. Resposta de `/positions` ganhou `brokerId`/`securityId` por posição (só tinha o NOME da corretora antes, não servia pra endereçar um registro no banco).
- **Gráfico "por mês do ano" vira 3 séries**: `wealth.ts` soma `Fundo` como terceira categoria ao lado de Ação/FII (`dividendsByMonth[].fundo`). Novo token `--dividends-fundo` (`#F2934A` claro / `#FFAB6B` escuro — outro stop já existente do mesmo `--grad`, mesmo princípio do `--dividends-fii`). `DividendsByMonthChart` ganha o terceiro segmento empilhado + terceiro item de legenda.
- **Frontend**: botão "+" (ghost, 12px) na coluna "Proventos (mês)" de toda posição tipo Fundo (tabela desktop e card mobile) abre `ManualDividendModal` — form simples (data + valor) + lista dos lançamentos já feitos com opção de apagar. Fica ABERTA depois de salvar (só fecha no X ou clique fora) — pensado pra lançar vários meses seguidos de uma vez ("desde a criação do fundo"), sem reabrir a cada um.
- **Achado no meio do caminho**: o breakdown do hover ("de onde veio a grana") usava `security.ticker ?? security.name` como rótulo — pra Ação/FII isso é o ticker de bolsa (PETR4, HGLG11), mas a Pluggy manda o CNPJ no campo `ticker` de um Fundo (ex: "60.645.828/0001-29"), que apareceu cru no hover em vez do nome "VALORA...". Corrigido pra só usar `ticker` quando o tipo é Ação/FII, mesma regra que `displayName()` já aplicava no front — achado generalizável, qualquer campo que hoje só existe pensando em Ação/FII precisa ser revisto quando outro tipo passa a ter dado real ali.

Verificado local (dev.db, com o VALORA real de produção): botão aparece só em Fundo, modal lista/adiciona/remove lançamento, coluna da posição atualiza na hora (sem reload), card e gráfico agregado somam o valor lançado, hover mostra "VALORA INFRA..." (não mais o CNPJ), dark mode conferido. `DividendPayment` de teste apagado depois (`DELETE FROM DividendPayment`).

**Pendente**: deploy em produção (mesmo fluxo do item acima — nenhuma migration nova, só código).

### Leva de 7 pedidos — Tesouro Direto duplicado, casca única de modal, hover flutuante, cores neutras (11/09, mesmo dia)

Luiz mandou 7 pontos numa mensagem só, com prints. Nem tudo virou código nessa leva — 3 pontos (registro do DAS em modal, edição de transação em modal, hover em todo botão) ficaram pendentes por causa do tamanho da leva; documentado como pendência abaixo.

1. **Tesouro Direto - LFT aparecendo várias vezes**: Luiz lembrava de uma "regra que criamos" pra isso — investigado a fundo (histórico de commits + código), e essa regra NUNCA existiu pra tabela de posições; o que existe (commit `47b61ce`, 08/09) é a dedup do DROPDOWN de "Registrar aporte" (assunto parecido, feature diferente). Causa raiz de verdade: a Pluggy trata cada COMPRA de Renda Fixa como um Investment separado (confirmado ao vivo: mesmo ISIN, `id` diferente por lote), então cada compra do mesmo título virava uma linha nova na tabela. **Fix**: `positions.ts` consolida lotes por corretora+ISIN (nome como fallback quando não tem ISIN) — soma quantidade/investido/valor atual, recalcula preço unitário sobre a quantidade total. Nunca agrupa só por NOME quando existe ISIN (dois títulos diferentes podem ter nome comercial igual com vencimento diferente — confirmado com dado real: duas séries de LFT, ISINs `BRSTNCLF1RU6`/`BRSTNCLF1RL5`, ficam em linhas separadas). Verificado via API real: 10 lotes de LFT (2 ISINs) viraram 2 linhas.
2. **Tooltip de hover quebrado**: `HoverCard` (nome de ativo, "de onde veio a grana"...) tinha o popup como filho ABSOLUTO do próprio gatilho — qualquer ancestral com `overflow-x/y` diferente de `visible` no caminho (ex: `.tableWrap { overflow-x: auto }`, que por regra do CSS também vira `overflow-y: auto`) cortava o popup, que aparecia espremido/sobreposto em cima das linhas da tabela. **Fix**: popup renderiza num PORTAL pra `document.body`, `position: fixed` com coordenadas calculadas do `getBoundingClientRect()` do gatilho no `mouseenter` — escapa de qualquer ancestral com scroll. Show/hide trocou de `:hover` em CSS pra classe aplicada via JS (`.popupVisible`), já que o popup não é mais descendente do gatilho no DOM.
3. **Casca única de modal (`ModalShell`)**: TODA modal do app (9 no total) tinha seu próprio `overlay`/`sheet` copiado, cada um com o MESMO bug — `.sheet { overflow-y: auto }` na sheet inteira, rolando cabeçalho junto (nada fixo). Criado `components/ModalShell.tsx` — cabeçalho (título+subtítulo+ações) e rodapé (Cancelar/Salvar, quando existe) ficam FORA do scroll, só `.content` rola. Suporta `printable` pro caso especial do `MonthlyReportModal` (relatório que vira PDF via `window.print()` — no papel o cabeçalho some e o conteúdo perde o limite de altura pra paginar direito). Migradas: `ContributionModal`, `CategoryBreakdownModal`, `BudgetReviewModal`, `TransactionReviewModal`, `InstallmentReviewModal`, `TransactionModal`, `MonthlyReportModal`, `ManualPositionsModal`, `ManualDividendModal` — nenhuma modal nova pode reimplementar overlay/sheet do zero, sempre `<ModalShell>`.
4. **Fundo de categoria azul → cinza**: `Orcamento.module.css` → `.accordionOpen` (categoria-mãe expandida) usava `--accent-soft` (a mesma cor de "isso está selecionado/ativo") só porque o grupo estava aberto — trocado pra `--fill-muted` (cinza neutro, é só um estado de exibição, não uma seleção de verdade).
5. **Banner "Ultrapassou..." em vermelho**: `.overBanner` (`CategoryBreakdownModal`) usava `--fill-muted`/`--ink-soft` (cinza neutro) — trocado pra `--danger-soft`/`--danger`. Diferente da regra "nunca colorir um VALOR isolado" (`SpentPlannedValue`/`MonthDelta` continuam neutros) — aqui é uma FRASE inteira de aviso, não um número solto, mesma cor semântica do círculo do `OverBudgetIcon` só que aplicada ao texto.

**Pendente (não coube nessa leva, documentado pra próxima)**:
- [x] Registro de DAS (Projetos) virar modal em vez de formulário inline — feito, ver "Os 3 itens que ficaram de fora" abaixo.
- [x] Edição de transação ("Transações do mês" em Orçamento, "Últimas transações" no Dashboard) virar modal — feito, ver "Os 3 itens que ficaram de fora" abaixo.
- [x] Hover/animação em todo botão clicável do site — feito, ver "Os 3 itens que ficaram de fora" abaixo.

Verificado local (dev.db) em desktop e dark mode: tabela de Renda Fixa consolidada, hover flutuando corretamente sobre a tabela, `BudgetReviewModal`/`ContributionModal`/`InstallmentReviewModal` com cabeçalho+rodapé fixos e só o meio rolando, accordion de categoria em cinza.

### 3 ajustes finos no que saiu acima (11/09, mesmo dia)

1. **Ano de vencimento no nome do título**: mesmo depois de consolidar por ISIN, duas linhas de "TESOURO DIRETO - LFT" (vencimentos diferentes) ainda tinham o MESMO nome na tabela — só dava pra diferenciar pelo hover. `displayName()` (Patrimonio.tsx) agora acrescenta o ano de `dueDate` no nome pra qualquer título com vencimento (Tesouro, CDB, CRA, debênture) — "TESOURO DIRETO - LFT 2029", "CDB - BANCO C6 S.A. 2027".
2. **Fundo do `HoverCard` 100% opaco**: o popup continuava com o fundo glass translúcido (`--glass-bg` + blur) — como agora ele pode flutuar por cima de tabelas DENSAS (não só uma área vazia de gráfico), o conteúdo de trás vazava através, ilegível. Trocado pra `var(--surface)` sólido + `var(--border)`. Tooltip de VALOR de gráfico (um número sozinho) continua glass — a diferença é lista de várias linhas vs. um número só.
3. **Proventos acumulados por ativo**: pedido do Luiz — "quanto eu recebi de proventos desde o início até agora, em KNCR11 por exemplo?". `positions.ts` soma TODO `DividendPayment` daquela posição via `groupBy` (sem filtro de mês/ano, diferente do "mês exato" já existente) e expõe como `totalDividends`. Aparece no hover do nome do ativo ("Proventos totais (acumulado)") quando > 0 — não vira coluna nova pra não lotar a tabela mais.

Verificado local (dev.db, fake `DividendPayment` pra KNCR11 apagado depois): nomes de Tesouro/CDB com ano, popup opaco, hover mostrando total acumulado batendo com a soma inserida.

### Os 3 itens que ficaram de fora da leva de 7 pedidos + design system documentado (11/09, mesmo dia)

Luiz: *"pode fazer os 3 itens que ficaram de fora. E depois disso eu quero que você documente no design system todas as regras de UX... para quando eu gerar um novo sistema, usar esse design system como suporte."*

1. **Registro do DAS em modal**: `NewTaxPaymentForm` (formulário inline em Projetos, sempre visível quando `showNewTax` ligava) virou `NewTaxPaymentModal` — mesmo `<ModalShell>`, botão "+ Registrar DAS" agora abre a modal em vez de alternar um form embutido. **Achado no meio do caminho**: `Projetos.tsx` tinha um componente `Modal` LOCAL (overlay/sheet próprios, nomes `styles.modalOverlay`/`styles.modalSheet` — por isso a varredura original da "casca única de modal" não pegou) usado por MAIS 4 formulários — "Novo projeto", "Novo recebimento", "Novo fornecedor no projeto" e "Pagamento a fornecedor". Migrados os 4 pro `ModalShell` também (cada `footer` ganhou Cancelar/Salvar com o padrão `form="<id>"`) e apagado o `Modal` local morto — nenhuma modal de `Projetos.tsx` ficou de fora da regra "toda modal usa `ModalShell`" (ver design-system.md).
2. **Edição de transação em modal**: criado `components/TransactionEditModal.tsx` — modal única com categoria (`<Select>`, só quando a transação não é transferência/receita) + nota (`<Input>`) + Salvar, usada em AMBOS os lugares que hoje mostram "últimas transações": "Todas as transações do mês" (Orçamento) e "Últimas transações" (Dashboard, que até aqui era 100% só-leitura, com um comentário no código dizendo "edição fica em Orçamento"). Em Orçamento, a lista perdeu o `<Select>`/`<Input>` abertos direto em cada linha (estado `editingNoteId`/`changeTransactionCategory`/etc. removido todo) e virou `cards.listRow` + `cards.listRowButton` só-leitura — clicar em qualquer linha abre a modal com os dados daquela transação. Dashboard ganhou o mesmo tratamento: busca `leafCategories` (`api.transactionLeafCategories()`, endpoint que já existia pro Orçamento) e as linhas de "Últimas transações" viraram clicáveis do mesmo jeito. Salvar dispara `categorizeTransactionGroup`/`updateTransactionNote` (as mesmas chamadas que já existiam) e recarrega a lista de transações de onde foi aberta.
3. **Hover em todo botão clicável do site**: varredura em TODO arquivo `.module.css` com `cursor: pointer` (20 arquivos) procurando seletor sem `:hover` correspondente — a maior parte dos botões do app realmente não tinha nenhum feedback visual além do cursor, confirmando o que o Luiz via de olho. Adicionado hover + `transition: background-color 0.15s ease` em todos, seguindo 4 variações conforme a cor de fundo em repouso (documentado em detalhe no design-system.md, seção "Botões, hovers e animações"): fundo `--accent` → `var(--accent-hover)` (token que já existia em `tokens.css`, nunca tinha sido usado); fundo `--fill-muted` → `color-mix(in srgb, var(--fill-muted) 90%, var(--ink) 10%)` (nunca `filter: brightness()` — descartado cedo por ficar imperceptível num dos dois temas, já que um cinza perto de branco no claro e perto de preto no escuro mal muda de tom com brightness); fundo transparente/ghost → ganha `--fill-muted`; fundo `--danger-soft` → intensifica com `color-mix` puxando mais `--danger`. `IconButton.module.css` (base de todo botão de ícone) ganhou `transition` + `transform: scale(0.96)` no `:active` como fundação compartilhada; `.fab` (botão flutuante) segue o mesmo princípio. Limpeza de tabela: `noteButton`/`noteInput`/`transactionCategorySelect`/`transactionStaticLabel` (CSS da antiga edição inline em Orçamento, item 2 acima) ficaram mortos e foram removidos de `Orcamento.module.css`.
4. **`docs/design-system.md` reescrito por TEMA** (não mais só uma lista cronológica de "achado real") — pedido explícito do Luiz pra virar referência de apoio na hora de gerar um sistema novo. Reorganizado em seções (Cor, Tipografia, Espaçamento, Ícones, Botões/hovers/animações, Campos de formulário, Modais, Listas/tabelas desktop↔mobile, Gráficos, Popup/tooltip, Modo privacidade, Layout, Regras técnicas) — todo fato que já existia foi preservado, só reagrupado por tema; a seção de "Botões, hovers e animações" é nova, junto com a expansão do contrato completo do `ModalShell` (props, padrão `form="id"` no footer, onde procurar modal duplicada) e do padrão de linha clicável (`.listRowButton`/`.progressRowButton`/`.categoryRowButton`, quando cada um se aplica).

Verificado: `npx tsc -b` limpo (front) depois de cada mudança de TSX; `npm run build` (Vite) sem erro de CSS com `color-mix()`. Verificação visual em browser real não rodada nessa leva (mudança é hover/CSS de baixo risco, sem lógica de dado nova) — recomendo Luiz conferir hover/dark-mode com calma numa passada visual antes ou depois do deploy.

**Deployado em produção** (mesmo dia, sem migration): build local + servidor, rsync pros dois domínios, `pm2 restart financial-hub financial-hub-demo`.

### Furo achado numa segunda passada: navegação principal sem hover (11/09, mesmo dia)

Luiz apontou que ainda faltava algo depois do deploy acima. Investigando de novo: a varredura do item 3 (leva anterior) procurou só por arquivo `.module.css` com a string `cursor: pointer` — um `<Link>`/`<NavLink>` já é `cursor: pointer` por padrão do navegador, nunca precisa declarar isso no CSS, então `AppLayout.module.css` nunca apareceu na lista de arquivos varridos. Resultado: a navegação PRINCIPAL do app inteiro (sidebar no desktop, bottom nav no mobile — os 5 itens Início/Orçamento/Patrimônio/Projetos/Configurações) não tinha hover nenhum, o exemplo mais visível de todos de "só o cursor muda".

Fix: `.navItem`/`.sidebarItem` ganharam `background: var(--fill-muted)` no hover (mesmo princípio "ghost" já documentado). Item ATIVO (`.navItemActive`/`.sidebarItemActive`) precisou de hover próprio — sem isso o hover genérico, mesma especificidade mas vindo depois no arquivo, apagava a cor de seleção e o item ativo ficava cinza ao passar o mouse em vez de continuar azul. `.navItemActive:hover`/`.sidebarItemActive:hover` intensificam a própria cor de seleção (`--accent-soft`, com um toque a mais de `--accent` via `color-mix` no caso da sidebar) em vez de herdar o cinza neutro — regra escrita no design-system.md pra não se perder de novo ("uma varredura por `cursor: pointer` não pega `<Link>`").

Verificado ao vivo no browser (não só lendo o CSS, dessa vez): logado local (`dev.db`, PIN de teste), hover em cada item da sidebar (desktop) e da bottom nav (mobile, via emulação de viewport) — "Orçamento" e os demais ganham fundo cinza claro ao passar o mouse, "Início" (ativo) mantém o azul e só intensifica um pouco, sem virar cinza. `npx tsc -b` + `npm run build` limpos de novo.

**Pendente**: build de produção + deploy dessa correção (mesmo fluxo, sem migration).

- [ ] Decidir se "Lazer" (Games, Cinema) vira categoria consolidada ou fica solto
- [x] `pluggyTransactionSync.ts` nunca atualiza uma transação já sincronizada — aconteceu de novo (Google Workspace preso em "MASTERCARD INTERNACIONAL"), então dessa vez veio a correção geral: `Transaction.pluggyPending` + reconciliação automática no próximo sync (04/09, ver "Reconciliação de transação PENDING" acima). Cobre o caso de descrição/valor mudarem entre PENDING→POSTED; não cobre uma transação que a Pluggy já marcou POSTED da primeira vez e só depois corrige (esse foi o caso original da parcela BTG — mais raro, sem sinal (`pluggyPending`) pra saber quando revisitar).
- [x] Dividendos por posição (`PositionSnapshot.dividends`) — resolvido em 11/09, ver seção "Proventos reais de Ação/FII" abaixo
- [x] `BudgetTarget` por categoria — seedado (25/08) a partir da aba "ORÇAMENTO" da mesma planilha "PLANEJAMENTO - PESSOAL" (é a mesma aba que dá nome à "ORÇAMENTO — PESSOAL - 2026", não uma planilha separada). 32 categorias (8 mães + subcategorias) e o orçamento de agosto/2026 (R$9.895,70, bate com o "CUSTOS" da planilha). De quebra, populou também `Debt`/`DebtInstallment` do empréstimo do Tio João (24 parcelas, 2 pagas) que estava documentado mas nunca tinha dado real.
- [x] `Client`/`Project`/`ProjectReceipt` de Projetos — importado (02/09) da planilha real "PLANEJAMENTO - 2026": 8 clientes, 22 projetos, 21 recebimentos, 1 fornecedor. Ver "Módulo Projetos" acima.
- [ ] DAS real de cada mês de competência dos clientes estrangeiros (HKEK/PICKLEBALL FORUM/SOILYTIX) — Luiz precisa lançar em Projetos conforme os boletos forem chegando; até lá, imposto desses meses usa a estimativa de 6%
- [x] Deploy do módulo Projetos em produção (02/09) — migração + rebuild + dado real (8 clientes/22 projetos/21 recebimentos/1 fornecedor) subidos: parei o `financial-hub`, fiz backup do `prod.db`, copiei `tmp-import/import-projects.cjs` pro servidor (mesma estrutura relativa, senão o `require("../backend/node_modules/...")` resolve errado) e rodei com `node -r dotenv/config` pra pegar o `DATABASE_URL` de produção. Confirmado por SQL direto (8/22/21/1/1/1) sem duplicar nada (produção estava zerada nessas tabelas) — script e backup apagados do servidor depois de confirmar.
- [ ] Webhook de deploy automático (`git push` → atualiza sozinho) ainda só funciona pro `aberto-cms` — generalizar ou criar um separado pro Financial Hub
- [ ] Compras "PEOPLE BIKE SHOP" (C6, R$1.159, total=10), "MERCADOLIVRE\*MERCADOL"/Capacete (C6, R$34,03, total=5) e "TOKSTOK TOKSTOK-629857" (C6, R$387,79, total=10) não têm projeção automática de parcela futura — as duas primeiras porque a Pluggy não manda `billForecastDate` na transação mais recente, a do Tokstok porque a transação com forecast é de março/26, antes do recurso de projeção existir no código (ver seção "Mais 3 correções pontuais de parcela" acima). Linhas manuais (`description` já corrigido pro nome real) seguram o lugar por enquanto. Quando a Pluggy passar a mandar o forecast de cada uma (normalmente quando a próxima parcela fechar fatura), o sync vai criar as linhas reais com `externalId` — nesse momento apagar as manuais (viram duplicata). Desde 09/09 (ver "Parcela futura comprometida conta como gasto..." acima) essas linhas manuais já contam como gasto normal na categoria/dia — a pendência real que falta aqui é só de HIGIENE de dado (apagar a manual quando a real chegar), não mais de visibilidade de gasto.
- [x] Modal de "registrar aporte" (05/09) — nova tabela `Contribution` (histórico auditável) + modal em Patrimônio ("+ Registrar aporte"). Escolhe ativo existente (já traz corretora/moeda) ou cria ativo/corretora novo na hora. `services/contributions.ts` (`applyContribution`) soma o valor — convertido pra BRL na cotação do DIA DO APORTE (nunca a de hoje pra aporte retroativo, mesma técnica do fix da Nomad) — no `investedAmount` do mês do aporte E de todo mês posterior já existente (é cumulativo; sem isso um aporte lançado depois do fato faria o mês seguinte parecer um resgate falso). `DELETE /contributions/:id` reverte um lançamento errado (aplica o delta invertido, apaga o registro — não tem "editar"). Testado ponta a ponta local antes do deploy: aporte de R$100 em PETR4 (8.003,23→8.103,23) e revert (voltou exato) via PIN de teste local (`prisma/dev.db`, nunca produção).
- [x] Divergência Eletrobras (AXIA3/6/7/11/13/14) e Copel (CPLE3 vs CPLE6) entre a planilha real e o banco (05/09) — confirmado ao vivo na Pluggy: AXIA3 (180 ações) + AXIA7 (31 ações) são as únicas posições REAIS de Eletrobras hoje, AXIA6/11/13/14 e o antigo ELET6 são cascas zeradas da reorganização de classe; Copel só tem CPLE3 (254 ações) viva, CPLE5/6/7 são cascas. O banco já estava certo (R$10.926,33 e R$3.599,18) — a planilha é que ainda tem uma linha antiga (AXIA6/CPLE6) nunca atualizada depois da Pluggy separar em classes novas. Sem correção de dado necessária.
- [x] **Bug real achado enquanto conferia isso** — a proteção de `investedAmount` adicionada mais cedo hoje (ver "Bug real achado explicando 'Investido por mês'" acima) checava `inv.amount != null` como sinal de "a Pluggy mandou custo real", mas `amount` NUNCA é null pra nenhum tipo de ativo: confirmado ao vivo que pra Ação/FII é sempre igual a `balance` (PETR4/VALE3/ITUB4/AXIA3/CPLE3 checados), e pra Renda Fixa é outro número calculado (não bate com `amountOriginal` nem com `balance`, parece valor bruto antes de IR/IOF). Isso tornava a proteção inócua — ia reintroduzir "investido = valor de mercado" pra Ação/FII na primeira sincronização manual depois do fix (ainda não tinha rodado — pego a tempo, sem dado corrompido de novo). Fix: `hasRealInvestedAmount` agora exige `type === "FIXED_INCOME" && amountOriginal != null` — nunca mais confia em `amount`.
- [x] Botão "+" liberado em Orçamento — modal "Lançar gasto manual" (05/09), pra compra que não vem automático pela Pluggy (ex: Wise, usada só como reserva em dólar sem conexão de transação). Sempre gasto — receita continua só de Salário/Projetos. Banco/corretora de origem é campo opcional, aceita QUALQUER corretora cadastrada (`POST /transactions` ganhou `brokerId` opcional). Extraído `leafExpenseCategories()` compartilhado (categorization.ts) pro novo `GET /transactions/leaf-categories`.
- [x] Auditoria de valor errado (dólar em vez de reais) em OUTRAS assinaturas internacionais (04/09) — varrida TODA conta de crédito conectada (BTG, 99, Sofisa, C6) ao vivo na Pluggy procurando `currencyCode != "BRL"`: só existem 13 transações em moeda estrangeira no total, e são exatamente as 13 do Google Workspace já corrigidas (ver "Bug sério: valor de compra internacional..." acima). Adobe/Apple/Claude/Digital Ocean faturam em reais direto (ou não passam por conta conectada) — sem outro caso pra corrigir.

### Bug real: categoria com meta zerada nunca marcava "estourou" (14/09)

Luiz reparou num print: "Itens de Casa" (R$2.242,59 gasto / **R$0,00 planejado**) não tinha o triângulo de alerta, enquanto "Moradia" (a mãe, com meta agregada > 0) e "Faxina" (meta > 0) tinham. Pergunta: "por que ele ainda não aconteceu?"

Causa raiz: todo lugar que decide `isOver` (categoria estourou o planejado) tinha o mesmo gate `planned > 0 && spent > planned` — herdado da primeira implementação e copiado 6 VEZES pelo app (`Orcamento.tsx` no card-mãe do accordion e na linha-folha, `CategoryBreakdownModal.tsx`, `Dashboard.tsx` no total do mês e no grupo por categoria-mãe, `MonthlyReportModal.tsx` na lista "estourou o planejado em"). `planned` aqui SEMPRE vem de um `BudgetTarget` que EXISTE pra aquele mês (a rota só itera sobre `targets`, nunca inventa uma categoria sem meta) — então `planned: 0` é um valor real, "planejei gastar zero aqui", não "sem meta cadastrada". Gastar qualquer coisa acima de uma meta de R$0 é estouro tanto quanto (ou mais que) estourar uma meta de R$180 — o gate `> 0` escondia justamente o caso mais extremo (infinitos % acima do planejado).

**Fix**: removido o `planned > 0` (ou `c.planned > 0`/`group.planned > 0`/`totalPlanned > 0`) das 6 ocorrências — a condição vira só `spent > planned` (ou `planned != null && total > planned` no `CategoryBreakdownModal`, que aceita `planned` opcional pra quando a modal abre sem meta nenhuma). Categoria 0/0 (sem gasto, sem meta) continua sem alerta, como deveria. `CategoryBreakdownModal` também parou de esconder o "R$X / R$0,00" atrás de um `Money` cru quando `planned === 0` — mostra `SpentPlannedValue` normalmente, mesma UI de sempre, só que revelando a meta zerada em vez de escondê-la.

Verificado ao vivo (não só lendo código): `dev.db` reproduz o MESMO cenário real (Moradia > Itens de Casa, R$2.708,03/R$0,00) — antes do fix sem ícone, depois do fix com o triângulo aparecendo, exatamente como o Luiz esperava. `npx tsc -b` + `npm run build` (front) e `tsc --noEmit` (back) limpos.

### Filtro por banco em "Todas as transações do mês" + apagar lançamento manual (14/09, mesmo dia)

Dois pedidos do Luiz na mesma leva:

1. **Filtro por banco**: `<Select>` no cabeçalho do card "Todas as transações do mês" (Orçamento) — "Todos os bancos" (padrão) + um item por corretora que TEM transação nesse mês (não vem de um cadastro de corretoras à parte, só o que aparece na lista já carregada) + "Sem banco" quando existe alguma transação sem `broker` (ex: receita de projeto). Filtra client-side (`transactions.filter(...)`), reseta pra "Todos" toda vez que o mês muda (evita ficar preso num banco que não existe no mês novo).
2. **Apagar transação manual**: botão "Excluir" na `TransactionEditModal`, só aparece quando `transaction.source === "manual"` — uma transação vinda do banco (`source: "pluggy"`/`"ofx_import"`) precisa continuar batendo com a fatura/extrato real pra sempre, então NUNCA pode ser apagada (se foi categorizada errado, o jeito é corrigir categoria/nota, não sumir com a linha). Clique armado, 2 passos (mesmo padrão já usado em `CategoryManager` pra excluir categoria: 1º clique vira o botão vermelho "Confirmar exclusão", só o 2º clique chama a API de verdade) — apagar uma transação inteira merece um passo a mais que trocar categoria/nota. Novo `DELETE /api/transactions/:id` no backend confere `source === "manual"` de novo do lado do servidor antes de apagar (defesa em profundidade — o front já esconde o botão, mas a rota nunca confia só nisso), 400 com mensagem clara se não for. `Transaction.source` (já existia no schema: `manual | pluggy | ofx_import`) exposto no tipo `Transaction` do front pela primeira vez.

Achado ao caçar um exemplo real pro Luiz testar: a transação "Hamburguer" (R$44,89, "pendente") que ele mencionou já é `source: "manual"` em produção — vai ganhar o botão "Excluir" assim que isso for deployado, sem precisar de nenhum dado extra.

Verificado ao vivo em `dev.db`: criei uma transação manual de teste, filtrei "Todos os bancos" → "C6" (lista realmente filtra), abri a transação manual → botão "Excluir" aparece, 1º clique arma ("Confirmar exclusão", vermelho), 2º clique apaga de verdade e a lista recarrega sem ela; abri uma transação `source: "pluggy"` (banco C6 de verdade) → sem botão de excluir nenhum, só Cancelar/Salvar. `npx tsc -b` limpo.

**Pendente**: deploy de produção (frontend + backend, sem migration — `source` já existe no schema desde antes).

### Bug achado no que acabou de subir: apagar não podia valer pra manual já reconciliado (14/09, mesmo dia)

Investigando a pergunta seguinte do Luiz (ver seção abaixo, "boleto do aluguel não vem da 99"), achei um dado real que expôs um furo no "Excluir" que tinha acabado de implementar: `CAMARGO ALUGUEL DE IMOVEIS LTDA` (R$84,00, produção) tem `source: "manual"` **E** `externalId` preenchido ao mesmo tempo — a reconciliação (`pluggyTransactionSync.ts`, `findAwaitingMatch`) casa um lançamento manual adiantado com a transação real do banco e atualiza `externalId`/`awaitingPluggyMatch`, mas **de propósito nunca muda `source`** (pra nunca sobrescrever a categoria que o Luiz escolheu à mão). Resultado: meu gate `source === "manual"` sozinho deixaria apagar uma transação que JÁ é dinheiro confirmado que saiu do banco de verdade — exatamente o cenário que a regra "não dá pra apagar o que veio do banco" deveria proteger.

**Fix**: `canDelete` (front) e a checagem do `DELETE /api/transactions/:id` (back) agora exigem `source === "manual" && externalId == null` — só um manual AINDA não confirmado pelo banco pode sumir. Documentado em `Transaction.externalId` (novo campo exposto no tipo do front) e no design-system como regra técnica: nunca decidir "isso é editável/apagável" olhando só `source`, sempre junto com `externalId`.

### Por que o boleto do aluguel não sincroniza da 99 (14/09, mesmo dia)

Luiz percebeu (investigando o caso acima) que o boleto de aluguel nunca aparece automaticamente vindo da 99, e perguntou o porquê. Investigado com dado real de produção: existem 5 lançamentos MANUAIS de 07-08/09 tentando cobrir isso — "Aluguel" R$4.500,00, "Água" R$98,00, "Gas" R$25,50, "Seguro Casa" R$35,65 — nenhum com `externalId` (nunca reconciliaram).

Causa raiz, achada no código (`pluggyTransactionSync.ts`): o sync automático de conta BANK (99, conta corrente do BTG etc.) só importa Pix (`tx.operationType !== "PIX" → continue`, adicionado 07/09 quando o pedido do Luiz foi especificamente "trazer o Pix de todos os bancos"). Um boleto pago não é Pix — é um `operationType` diferente que a Pluggy manda (provavelmente `"BOLETO"` ou parecido, mas isso nunca foi confirmado com dado real, só documentado como possibilidade num comentário desde 07/09: "Pix, TED, boleto..."). Ou seja: **não é bug, é escopo — só Pix foi implementado até aqui**, e um boleto de verdade (o método real que o Luiz usa pra pagar aluguel) nunca vai aparecer sozinho até o sync ganhar suporte a ele.

Consequência prática enquanto isso não existe: um lançamento manual pra esse boleto NUNCA reconcilia (o valor real do banco é um único débito somando tudo, os 5 manuais separados nunca batem exatamente com nada que a Pluggy manda) — fica "pendente" pra sempre, e se um dia o sync de boleto for implementado, o valor real vai criar uma 6ª linha duplicada em vez de confirmar as 5 manuais.

**Resolvido no mesmo dia** — log temporário (`console.log` em cada `DEBIT` de conta banco que não é Pix, nunca gravado, removido depois de confirmar) + o Luiz clicando "Atualizar transações" revelou o dado real de produção: o boleto vem com `operationType: "OUTROS"` + `description: "br_utility"` (nunca `"BOLETO"`, que é só o C6 usando pro cartão) — valor R$4.659,15 confirmado batendo com a soma que o Luiz descreveu (4400+100+98+25,50+35,64 = R$4.659,14, 1 centavo de diferença por arredondamento). Histórico mostra o MESMO padrão recorrente quase todo mês desde 2025, valor variando (consumo muda mês a mês).

`"OUTROS"` sozinho é um saco de gato genérico demais pra confiar (o mesmo log revelou Sofisa usando `"OUTROS"` tanto pra débito de investimento quanto pro próprio Pix enviado, mal rotulado) — o match final (`isUtilityBoleto`, `pluggyTransactionSync.ts`) exige a descrição EXATA `"br_utility"` junto do `operationType`, nunca um dos dois sozinho. Cria a `Transaction` com descrição própria e legível ("Boleto — contas do mês (aluguel/água/luz/etc.)", já que `"br_utility"` não diz nada pra quem lê a lista), sem categoria (nada de auto-categorizar um rótulo genérico nosso) — o Luiz divide em Aluguel/Água/Gás/Internet/Seguro (ou deixa como uma coisa só) usando a feature de dividir transação, que resolveu a modelagem do problema no mesmo dia (ver abaixo).

**Achado incidental, não corrigido**: Sofisa nunca importa Pix de verdade (`"PIX ENVIADOS - Walkio Prachedes da Silva"`, um terceiro real) porque rotula como `"OUTROS"` em vez de `"PIX"` — o import de Pix (07/09) só reconhece `operationType === "PIX"` literal. Fora do escopo de hoje; registrado pra quando o Luiz quiser trazer Pix da Sofisa também.

**Pendente**: os 5 lançamentos manuais antigos ("Aluguel" R$4.500, "Água" R$98, "Gas" R$25,50, "Seguro Casa" R$35,65, todos `source: manual`, nunca reconciliados) ficam órfãos pra sempre — o boleto real de setembro já é uma `Transaction` própria agora, não vai casar com eles. O Luiz pode apagar os 5 manuais pelo botão "Excluir" (são exatamente o caso que ele permite: manual, nunca confirmado) sempre que quiser fazer a limpeza — não mexi nisso automaticamente, é dado real da conta dele.

### Dividir transação em várias categorias (14/09, mesmo dia)

Luiz: *"logo o boleto pago pode ter mais de uma categoria dentro dele"* — o caso real: o boleto do aluguel cobra junto aluguel+água+gás+internet+seguro residência, um débito só do banco, mas cada pedaço é uma categoria de orçamento diferente.

**Modelagem**: nova tabela `TransactionSplit` (transactionId, categoryId, amount) — uma `Transaction` pode ter N splits. A soma dos splits sempre bate com `Transaction.amount` (validado na rota, nunca no schema) — o valor real do banco NUNCA muda, só é redistribuído entre categorias. Quando uma transação tem split, ela sai do cálculo normal de "gasto por categoria" (`spentAgg` com `splits: { none: {} }`) e cada split soma na SUA categoria via um mapa agregado à parte (`splitSpendByCategory`, mesmo padrão já usado pra `projectedSpendByCategory`) — sem isso o valor contaria 2x.

- **Backend**: `PUT /api/transactions/:id/split` (substitui qualquer split anterior — nunca incrementa; exige 2+ categorias-folha de despesa reais, soma batendo com o valor da transação com tolerância de 1 centavo) e `DELETE /api/transactions/:id/split` (desfaz, volta pra categoria única). `GET /transactions` e `GET /budget-summary/category-breakdown` ("o que está incluso") atualizados pra nunca contar a transação inteira E os splits ao mesmo tempo — a modal de detalhamento mostra cada split como sua própria linha (descrição da transação original + só a fatia daquele valor).
- **Frontend**: `TransactionEditModal` ganha "Dividir esta transação em categorias" (link discreto abaixo do `<Select>` normal) — abre um editor com N linhas categoria+valor (a primeira já vem com o valor cheio, pra só precisar "tirar" o pedaço das outras), "+ Adicionar categoria", validação ao vivo ("Valores batem com o total da transação" / "Falta distribuir R$X" / "R$X acima do valor"), e "Desfazer divisão" quando já tem split salvo. Linha da lista de transações mostra "Dividida em N categorias" no lugar da categoria única quando aplicável (Orçamento e Dashboard).

Verificado ao vivo em `dev.db`: dividi "ENERGISA PARAIBA" (R$296,89, antes "Sem categoria") em Moradia > Luz (R$200) + Moradia > Internet (R$96,89) — accordion "Despesas essenciais > Moradia" foi de R$0 pra R$296,89 exatamente, a folha "Internet" mostrou R$96,89/R$100,00 certinho, e o modal "o que está incluso" da categoria Internet mostrou só a fatia de R$96,89 (não os R$296,89 inteiros). "Desfazer divisão" reverteu pra "Sem categoria" limpo. `npx tsc -b` (front) + `tsc --noEmit` (back) limpos, migration `add_transaction_split` aplicada local sem perda de dado (594 transações intactas).

**Deployado em produção** (mesmo dia): backup do `prod.db` antes da migration (apagado depois de confirmar 602 transações intactas), `prisma migrate deploy`, `prisma generate`, build + `pm2 restart`.

### Um botão só de "atualizar tudo", centralizado em Configurações (14/09, mesmo dia)

Luiz: *"não gostei de termos botões de atualização em lugares diferentes, assim fica muito confuso ter que clicar em dois lugares pra atualizar o geral... centralizar tudo em configurações?"* — achado real que motivou a reclamação: "Sincronizar" (por banco, em Configurações) só sincronizava POSIÇÃO de investimento; "Atualizar transações" (em Orçamento, card "Cartões de crédito") só sincronizava TRANSAÇÃO (cartão/Pix/boleto) de TODOS os bancos de uma vez — dois botões, dois sync diferentes, sem nenhuma relação óbvia de qual fazia o quê.

**Fix**: `POST /api/brokers/:id/sync` (o endpoint por trás de "Sincronizar") agora roda os dois — sincroniza posição E (quando o broker tem escopo `"transactions"`) transação do MESMO banco, sequencialmente, numa chamada só. Novo botão **"Atualizar tudo"** no topo de Configurações > Conexões — passa por cada banco conectado chamando esse mesmo sync, um de cada vez (nunca em paralelo, pra não estourar limite de taxa da Pluggy nem misturar erro de um banco com o de outro); erro num banco não trava os demais, mensagem final lista só quem falhou. "Atualizar transações" removido de Orçamento (o card "Cartões de crédito" virou só leitura de novo) — o botão fazia estritamente MENOS do que "Atualizar tudo" faz agora, então não sobrava motivo pra existir separado. Removida junto a rota `POST /credit-cards/sync-transactions` e `api.syncCreditCardTransactions` (front), ambas mortas — o agendador automático (`scheduler.ts`) continua chamando `syncAllBrokersCreditCardTransactions` direto do módulo de serviço pro sync diário, isso não mudou.

**O que NÃO mudou de propósito**: o ícone "Atualizar dados" no header (topo do app) continua onde está — não sincroniza nada com o banco, só dá `window.location.reload()` (recarrega a tela com o que já está salvo). É um conceito diferente (refresh de tela vs. sync com o banco); mantido separado pra não perder o atalho rápido de "só recarrega a página", que nada tem a ver com bater na Pluggy.

Verificado ao vivo em `dev.db`: "Atualizar tudo" aparece do lado de "Conectar banco" em Configurações; card "Cartões de crédito" em Orçamento sem nenhum botão de sync, só o título. `npx tsc -b` (front) + `tsc --noEmit` (back) limpos.

**Deployado em produção** (mesmo dia, sem migration): build + `pm2 restart`.

### Bug real: patrimônio inteiro escondendo dinheiro de corretora "meio migrada" (14/09, mesmo dia)

Luiz pediu pra confirmar se um aporte recente no Tesouro Selic (BTG) já tinha entrado — investigando isso com dado real de produção (cópia local do `prod.db`, só leitura, apagada depois), achei DOIS resultados distintos:

1. **Tesouro Selic: sem bug, está tudo certo.** BTG migrou Renda Fixa inteira pra sync automático por ativo em ago/2026 (mesma migração que já valia pra Ação/FII) — confirmado comparando snapshot de agosto (10 lotes de "TESOURO DIRETO - LFT", R$50.496,24 investido) com o de setembro (11 lotes, R$53.067,68) — apareceu um lote NOVO de R$2.571,44 (vencimento 2031) que não existia em agosto. Isso é o aporte do Luiz, sincronizado automaticamente pela Pluggy — não passa pelo modal "Registrar aporte" (esse é só pra corretora/ativo que a Pluggy não segue sozinha), e não precisa passar.

2. **Bug real achado no caminho, não relacionado ao Tesouro**: `activeSnapshotsAsOf` (`services/activePositions.ts` — a função por trás de TODO patrimônio: tabela de posições E os totais de wealth overview/dashboard) tinha uma regra "corretora migrou de manual pra automático" que checava só `brokerId`, sem olhar o TIPO de ativo. Sofisa migrou "CDB - BANCO SOFISA S.A." (Renda Fixa) pra automático em ago/2026, mas a "Reserva de Emergência" dela (`MANUAL:SOFISA:EMERGENCIA`, tipo "Conta Corrente", R$25.659,29) é um produto DIFERENTE, nunca migrado — continuava 100% manual. Como a regra era só por corretora, a chegada do automático da Renda Fixa em agosto apagou da visão TODA posição manual da Sofisa a partir daquele mês, incluindo essa reserva que não tem nada a ver — R$25.659,29 reais sumidos do patrimônio total (Dashboard e Patrimônio) desde agosto, sem nenhum erro visível, só um número mais baixo do que devia.

**Fix**: a regra de "esse manual já é redundante" passou a ser escopada por `brokerId + security.type` — só exclui um `MANUAL:*` quando EXISTE automático daquele MESMO tipo pra aquela corretora, nunca "qualquer automático da corretora inteira". Verificado com uma cópia local do `prod.db` (nunca mexi no banco de produção): rodei a função antiga e a nova lado a lado sobre o mesmo dado real — a única mudança em TODO o patrimônio é essa reserva da Sofisa reaparecendo (R$25.659,29), nada mais muda de lugar (Tesouro Selic do BTG já estava certo dos dois jeitos, contagem de posições ativas do BTG idêntica). `tsc --noEmit` limpo.

**Deployado em produção** (mesmo dia, sem migration): build + `pm2 restart`.

### Dividir também na modal "Compras sem categoria" (14/09, mesmo dia)

Luiz reparou (print da modal): o boleto de contas do mês, agora importado como transação real (ver "Por que o boleto do aluguel não sincroniza" acima), caía em "Compras sem categoria" — mas essa modal só tinha o fluxo antigo de UMA categoria por comerciante, sem jeito de dividir.

- **`SplitEditor` extraído pra componente próprio** (`components/SplitEditor.tsx` + `.module.css`) — antes vivia só dentro de `TransactionEditModal`. Expõe `SplitEditor` (as N linhas categoria+valor) + `initialSplitRows`/`validateSplitRows`/`splitRemaining` (helpers puros, sem estado) — o HOST (quem chama) segura o estado das linhas e decide como salvar; o componente só desenha e valida. `TransactionEditModal` foi refatorado pra usar esse componente em vez de ter a lógica embutida — mesmo conceito ("dividir um valor real"), dois lugares que precisam disso, nunca duas versões da UI.
- **`TransactionReviewModal` ("Compras sem categoria") ganha "Dividir"** — só aparece quando o grupo é de UMA transação só (`group.count === 1`); dividir é uma decisão sobre um valor ESPECÍFICO (essa fatura desse mês), não faz sentido aplicar em bloco pra N compras de valores diferentes do mesmo comerciante. Clicar "Dividir" troca a linha da tabela (ou o card, no mobile) pelo `SplitEditor` inteiro dentro de um `<td colSpan={6}>` — mesmo padrão dos outros hosts, sem modal dentro de modal.
- **Bug achado no caminho**: `GET /transactions/uncategorized-groups` filtrava só `categoryId: null`, sem excluir transação já dividida — uma transação com `TransactionSplit` continua com `categoryId` null pra sempre (nunca muda), então depois de dividida ela continuaria aparecendo em "Compras sem categoria" pra sempre, mesmo já tendo categoria de verdade (via os splits). Fix: `splits: { none: {} }` adicionado ao filtro, mesmo princípio já usado em `budget.ts` pra não contar uma transação dividida 2x.

Verificado ao vivo em `dev.db`, ponta a ponta: abri "Compras sem categoria", cliquei "Dividir" no boleto real (R$4.659,15), dividi em Aluguel R$4.400 + Internet R$100 + Água R$98 + Gás R$25,50 + Seguro Residência R$35,65 (exatamente os valores que o Luiz descreveu) — "Salvar divisão", o boleto sumiu da lista (26→25 comerciantes), e "Moradia" no Orçamento subiu exatamente R$4.659,15. `npx tsc -b` (front) + `tsc --noEmit` (back) limpos.

**Deployado em produção** (mesmo dia, sem migration): build + `pm2 restart`.

### Linha de acumulado revertida + proventos acumulados do Fundo virou coluna de verdade (14/09, mesmo dia)

Luiz, depois de ver a linha de acumulado que eu tinha adicionado no gráfico "Proventos recebidos": *"remova essa linha... acho que não faz sentido. Você não adicionou a coluna que pedi no box Fundo... eu quero ver o montante que já recebi de proventos deles. Hoje eu só vejo o que entrou no mês. Isso é aplicado apenas no fundo Valora."*

- **Revertida a linha de acumulado** (`git revert`, commit da leva anterior) — `DividendsByMonthChart` voltou a ser só as barras empilhadas Ação/FII/Fundo, sem a linha nem a legenda dela. Achado real de processo: eu tinha interpretado "o que já recebi até então" como um segundo dado no GRÁFICO (evolução do acumulado no ano), mas o pedido de verdade era mais simples — um número acumulado visível na tabela de posições, escopado só ao Fundo.
- **"Proventos (mês)" no Fundo ganhou uma segunda linha: "R$X acumulado"** — o dado (`totalDividends`, soma de TODO `DividendPayment` daquela posição desde sempre) já existia desde 11/09, só que enterrado no hover do nome do ativo (`assetHoverContent`) — o Luiz nunca via sem passar o mouse. Agora aparece direto na célula "Proventos (mês)", como uma segunda linha (mesmo `.cellNote` já usado pro `MonthDelta` logo acima) — só quando `group.type === 'Fundo'`, exatamente o escopo pedido ("isso é aplicado apenas no fundo Valora"); Ação/FII continuam só com o hover (não foi pedido mudar lá). Replicado nas duas versões da tabela (desktop + card mobile).

Verificado ao vivo em `dev.db` (3 `DividendPayment` de teste pro VALORA real — R$320,50+R$340,20+R$355,00 — inseridos via SQL com backup antes, apagados depois): gráfico voltou a mostrar só as barras sem linha nenhuma; a linha "Proventos (mês)" do VALORA mostrou "R$355,00 · ↑4,4% vs. mês anterior · R$1.015,70 acumulado" — soma batendo exata. `npx tsc -b` limpo.

**Pendente**: deploy em produção (sem migration).

### Reserva de Emergência da Sofisa: dado manual obsoleto, apagado (14/09, mesmo dia)

Depois do fix de visibilidade acima ("Bug real: patrimônio inteiro escondendo dinheiro de corretora 'meio migrada'"), a Reserva de Emergência manual da Sofisa (`MANUAL:SOFISA:EMERGENCIA`, tipo "Conta Corrente", R$25.659,29 em jul/2026) voltou a aparecer — e o Luiz, vendo ela de novo, questionou a classificação num print ("por que Sofisa está aqui, se ele é renda fixa?"). Investiguei com SQL direto em produção: a classificação estava certa e não tinha mudado (decisão de 08/09, documentada acima em "Sofisa, C6 e BTG têm as duas coisas") — o fix daquele dia só devolveu a VISIBILIDADE, nunca mexeu em tipo. Expliquei isso com os números reais.

Só que aí o Luiz perguntou o que interessava de verdade: *"então isso é informação antiga? Remova ela então, já que o Pluggy já traz isso, certo?"* — Fazia sentido: essa reserva é um lançamento manual histórico (nov/2024 a jul/2026, saldo subindo mês a mês como CDB de liquidez diária); ao mesmo tempo, o Sofisa real (via Pluggy) tem dezenas de CDBs "Renda Fixa" sincronizados automaticamente desde ago/2026. Hipótese forte: esse dinheiro foi de fato investido nos CDBs reais da Sofisa por volta de ago/2026, e o lançamento manual virou um duplicado obsoleto — o Pluggy já traz a posição de verdade, então manter o manual conta dinheiro que já está contado noutro lugar.

Perguntei ao Luiz se preferia (a) apagar tudo — a posição e todo o histórico mensal (2024–jul/2026), some até do gráfico de evolução — ou (b) só parar de contar dela daqui pra frente, preservando o histórico já registrado. Ele escolheu **"Apagar tudo"**.

**Execução** (dado de produção, sem código/migration): antes de apagar, confirmei via SQL que nenhuma `Contribution` nem `DividendPayment` referenciava esse `securityId` (nenhuma delas existia — 0 linhas nos dois casos), então não tinha filho pra apagar antes por causa de FK. Backup (`cp prod.db prod.db.bak_<timestamp>`) tirado antes de qualquer escrita. Apagadas as 21 linhas de `PositionSnapshot` (nov/2024 a jul/2026, brokerId da Sofisa) e depois a linha de `Security` (`MANUAL:SOFISA:EMERGENCIA`). Verificado depois: `Security` 235→234, `PositionSnapshot` 1478→1457 (exatamente -21), `PRAGMA foreign_key_check` limpo, e a lista de posições restantes da Sofisa é só CDBs "Renda Fixa" (manuais legados + automáticos via Pluggy) — nenhuma "Conta Corrente" sobrando. Backup apagado depois de confirmar.

Efeito visível: R$25.659,29 some do patrimônio total, da tabela "Conta Corrente" e do gráfico de evolução da Sofisa — de vez, incluindo o histórico.

### Bug real: barra "Por ativo" do Patrimônio sem proporção nenhuma no mobile (14/09, mesmo dia)

Luiz mandou print (3 telas do Patrimônio no celular) reclamando das barras de "Por ativo": *"não conseguimos identificar o porquê das barras... não mostra os tamanhos"* — e lembrou que isso já tinha sido mexido antes (11/09, o ajuste de border-radius pra não esconder proporção — ver "está tudo igual" no changelog). Não era o mesmo bug, mas a raiz era parecida: no `VerticalBarChart` (o gráfico por trás de "Por ativo"), a versão mobile (linha, não coluna) usava a MESMA `<div>` pra dois papéis que não podem coexistir — `flex: 1` (ocupar a largura toda da linha) e `width: var(--bar-size)` (largura proporcional ao valor). Num item flex, `flex: 1` sempre ganha de `width` (o shorthand fixa `flex-basis: 0`, que tem prioridade sobre `width`) — resultado: toda barra saía do tamanho da linha inteira, não importa se o ativo era 0,4% ou 14,7% do total. A % numérica ao lado estava certa; só a barra em si não representava nada.

**Fix**: separado em dois elementos — `.track` (a pista, quem de fato ocupa a linha via `flex: 1`) e `.bar` (o preenchimento, filho do track, com `width: var(--bar-size)` — agora sem concorrência, porque não é mais item flex do mesmo pai que precisa `flex:1`). Ganhou de brinde um fundo (`--fill-muted`, mesmo tom padrão de barra de progresso do site desde 09/09) no track só na versão mobile — sem ele não dá pra perceber onde "acabaria" uma barra de 100%, só com ele o preenchimento faz sentido visualmente. Desktop (coluna vertical) manteve o comportamento de sempre — lá o track é transparente de propósito, porque a própria coluna de altura fixa (190px) já serve de régua, sem precisar duplicar informação com fundo.

Verificado ao vivo em `dev.db`, mobile (375px): "Conta Corrente" 0,0% e "DEBENTURES" 4,5% ficam quase vazias dentro da pista; "TESOURO DIRETO" 33,1% preenche um terço; "CDB" 55,4% passa da metade — proporção visível de verdade agora. Desktop (1400px) idêntico a antes, sem regressão. `npx tsc -b` limpo.

**Deployado em produção** (mesmo dia, sem migration): build + rsync + `pm2 restart`.

### Hover de "Proventos recebidos" agora é por cor, não por mês inteiro (14/09, mesmo dia)

Luiz: *"quero passar o mouse nas cores da barra e mostrar apenas os itens que fazem parte da cor. No verde eu vejo tudo que é FII, no azul só Ações, no laranja só Fundo."* Antes o hover ficava no rótulo do mês (embaixo da barra) e misturava TUDO daquele mês num popup só, sem separar por tipo — dava pra ver "de onde veio a grana" mas não "de onde veio a grana daquela cor especificamente".

- **Backend** (`GET /wealth-overview`): `breakdown` (um só, por mês) virou três — `acaoBreakdown`/`fiiBreakdown`/`fundoBreakdown` — cada um já filtrado pro tipo antes de agrupar por ativo. Mesma regra de nome de sempre (ticker pra Ação/FII, nome pra Fundo — a Pluggy manda CNPJ no campo ticker do Fundo).
- **`DividendsByMonthChart`**: o `<HoverCard>` saiu do rótulo do mês e foi pra CADA segmento colorido da barra — cada um só mostra o breakdown do seu próprio tipo. Tecnicamente precisou de um elemento a mais por segmento (`.segmentWrap`, ver comentário no CSS): o `<span>` que o `HoverCard` desenha (`.trigger`) não tem altura própria, então aplicar a % de tamanho direto nele quebraria (percentual sem "contra o que resolver"); o wrap por fora resolve a % contra a barra (que tem altura definida) e o trigger/segmento internos só precisam de 100%/100%.

Verificado ao vivo em `dev.db` (3 `DividendPayment` de teste inseridos com backup, um de cada tipo, mesmo mês — apagados depois): hover no laranja mostrou só "VALORA... R$200,00", no verde só "HGLG11 R$340,20", no azul só "PETR4 R$120,50" — nunca misturado. `npx tsc -b` (front) + `tsc --noEmit` (back) limpos.

**Deployado em produção** (mesmo dia, sem migration): build + rsync + `pm2 restart`.

### Consistência: "Primeiro Milhão" (não "Primeira") + coluna de proventos acumulados separada da de "mês" no Fundo (14/09, mesmo dia)

Luiz reparou dois problemas visuais na mesma leva de mudanças de hoje:

1. **"Primeira Milhão" → "Primeiro Milhão"** — erro de concordância (milhão é substantivo masculino), presente no card de Patrimônio e no atalho do Dashboard. Corrigido nos dois lugares — só o texto visível, nenhuma lógica muda.
2. **"Proventos acumulados" tinha virado uma segunda linha dentro da célula "Proventos (mês)"** (ver changelog de mais cedo hoje) — Luiz: *"não faz sentido compartilhar o mesmo assunto pra mês... adicione em uma coluna a mais."* Virou coluna própria (`Proventos acumulados`), só pra Fundo, ao lado de "Proventos (mês)" — nunca mais dentro da mesma célula. Replicado no card mobile como uma linha própria também.

Verificado ao vivo em `dev.db` (mesmos 3 `DividendPayment` de teste da seção anterior): tabela do Fundo mostrou "PROVENTOS (MÊS)" e "PROVENTOS ACUMULADOS" como colunas separadas (ambas R$200,00 nesse caso de teste, só 1 mês de dado — mas estruturalmente independentes); mobile replicou como duas linhas. `npx tsc -b` limpo.

**Deployado em produção** (mesmo dia, sem migration): build + rsync + `pm2 restart`.

### Investigado, NÃO corrigido ainda: "Aportado real" pode estar inflado por migração de corretora (14/09, mesmo dia)

Luiz perguntou se o valor de "Aportado real" (tabela "Primeiro Milhão") está correto de fato. Investiguei com uma cópia local do `prod.db` (nunca toquei produção) comparando mês a mês o `investedAmount` total (a mesma base que gera essa coluna, em `wealth.ts`) — achado real, ainda **sem fix aplicado**:

Em agosto/2026 (mês em que BTG migrou Ação/FII/Renda Fixa e Sofisa migrou o CDB pra sync automático via Pluggy — ver "Bug real: patrimônio inteiro escondendo dinheiro..." acima), o total investido saltou **+R$70.386,11** num mês só. Quebrando por corretora+tipo, quase TUDO desse salto é artefato da própria migração (o manual saindo e o automático entrando no mesmo mês), não aporte de verdade:
- BTG FII, BTG Fundo: diferença manual→Pluggy de centavos (dado batia certo).
- BTG Ação, BTG Renda Fixa, C6 Renda Fixa: diferença de ~R$2-3 mil cada (provável arredondamento/precisão diferente entre o que o Luiz digitava à mão e o que a Pluggy calcula).
- **Sofisa Renda Fixa: manual tinha R$18.000, o automático revelou R$54.040,11 — R$36.040,11 de diferença.** Isso não é aporte de agosto: é o lançamento manual tendo subestimado o valor real investido o tempo todo (provavelmente só uma estimativa grosseira, ou não capturava todos os CDBs que a Sofisa realmente tinha), e a Pluggy mostrando o número certo pela primeira vez.
- Resto (INCO novo lançamento manual, split de carteira cripto Phantom por rede) é menor e/ou legítimo.

Ou seja: dos ~R$70k que aparecem como "aportado" em agosto, uns R$34-36k são só a Pluggy corrigindo um número que já estava errado há tempos — não dinheiro novo que entrou. Isso infla tanto o "Aportado real" do ano (R$54.032,28 total jan-set, calculado) quanto a comparação com a meta ("% da meta até agora").

**Não apliquei fix ainda** porque não tem uma fórmula única e óbvia (diferente do bug do brokerId+type de mais cedo, que tinha resposta certa clara) — dá pra excluir o delta do mês de migração inteiro (arrisca esconder um aporte real feito no mesmo mês por coincidência), corrigir só o caso pontual da Sofisa, ou outra abordagem. Perguntei ao Luiz como prefere tratar.

### Fix aplicado: "Aportado real" não conta mais migração de corretora como aporte (14/09, mesmo dia)

Depois de investigar (ver seção anterior "Investigado, NÃO corrigido ainda") e perguntar ao Luiz como tratar, ele escolheu: **excluir o mês da migração inteiro** (por broker+tipo, não o mês inteiro pra todos — só o broker+tipo que de fato migrou naquele mês fica de fora do delta).

- **`automatedStartYmByBrokerType`** virou função exportada própria em `activePositions.ts` (antes vivia só dentro de `activeSnapshotsAsOf`) — mesma conta ("primeiro ym em que apareceu snapshot `pluggy:*`/`onchain:*` pra esse broker+tipo"), reusada agora em `wealth.ts` também, sem duplicar.
- **`wealth.ts`**: tanto `investedByMonthWithYear` (alimenta "Aportado real" da tabela "Primeiro Milhão" E "recebido no ano") quanto `investedThisMonth`/`investedLastMonth` (headline "Investido este mês" do Dashboard) agora comparam o `investedAmount` por chave `brokerId:security.type`, e ZERAM a contribuição de uma chave especificamente no mês em que ela migra (`automatedStartYm.get(key) === curYm`) — as outras chaves do mesmo mês continuam contando normal. Antes eram dois lugares diferentes fazendo a MESMA conta ingênua (total puro, sem olhar chave) — unificados na mesma lógica, pros dois números (mensal e anual) sempre concordarem sobre o mesmo mês.

Verificado com uma cópia local do `prod.db` (nunca toquei produção): antes do fix, agosto/2026 aparecia com +R$70.386,11 de "aporte" (quase tudo artefato da migração simultânea de BTG+Sofisa+C6+Phantom pra Pluggy); depois do fix, agosto vira **+R$29.072,08** (exatamente o lançamento manual novo da INCO, a ÚNICA mudança real naquele mês — todo o resto foi corretamente zerado). `realContributionThisYear` (jan-set/2026) caiu de R$54.032,28 (inflado) pra **R$12.718,24** (real). `investedThisMonth`/`investedLastMonth` batem exatamente com os mesmos números da série mensal agora. `tsc --noEmit` limpo.

**Deployado em produção** (mesmo dia, sem migration de schema — só lógica).

### Tabela do Fundo sem scroll horizontal + botão "+ Rendimento" saiu da tabela (14/09, mesmo dia)

Luiz, olhando a tabela do Fundo: *"tira o scroll horizontal da tabela dos fundos. Qlq coisa corte o nome, adicione reticências se for preciso. Pode ocultar as cotas e preço unit., não preciso ver isso. O botão + proventos tem que sair da tabela e ir pra cima, junto com o preço, do lado direito."* Três pedidos, todos implementados:

1. **Nome do ativo trunca com reticências** (`.assetCell`, `max-width: 160px; overflow: hidden; text-overflow: ellipsis`) em vez de forçar a tabela a crescer — aplicado na coluna Ativo de TODAS as tabelas de posição (não só Fundo), já que qualquer nome comprido tinha o mesmo problema. O hover (`HoverCard`) continua mostrando o nome completo + detalhe.
2. **Cotas/qtd. e Preço unit. saem da tabela pro tipo Fundo** — mesmo raciocínio já usado pra NOMAD/INCO (11/09: não tem cota/preço unitário de verdade que faça sentido mostrar), agora estendido ao Fundo por pedido direto.
3. **Botão "+ Rendimento" saiu da tabela e foi pro topo do box**, ao lado do valor total (`R$ 20.001,71`), alinhado à direita na mesma linha — só aparece quando o box tem UMA posição (é o caso real hoje, VALORA); com mais de uma, não teria como saber qual delas o botão representaria, então ele simplesmente não aparece ali (lançar continua possível reabrindo o fluxo quando isso mudar). Mesmo componente/lugar nas duas telas (desktop e mobile), já que o header do box é compartilhado pelas duas.

**Achado no caminho**: mesmo depois de tirar 2 colunas, a tabela ainda estourava — os cabeçalhos "PROVENTOS (MÊS)"/"PROVENTOS ACUMULADOS" (os mais compridos) forçavam a coluna a abrir bem mais espaço do que o dado embaixo precisa (`—`, `R$200,00`), porque cabeçalho de tabela é `white-space: nowrap` por padrão em todo o site. Nova classe `.thWrap` (`white-space: normal`) deixa esses dois cabeçalhos específicos quebrar em duas linhas, encolhendo a coluna até o tamanho da MAIOR PALAVRA em vez da frase inteira — precisou de `.table th.thWrap` (não só `.thWrap`) pra vencer a especificidade de `.table th` (classe+elemento bate classe sozinha, regra básica de CSS que quase gerou um bug silencioso: a classe tava aplicada mas sem efeito nenhum).

Verificado ao vivo em `dev.db`, testado em três larguras de janela: 1280px+ (nenhuma tabela do Patrimônio tem scroll horizontal, incluindo a do Fundo), 1024px (bem mais apertado — o Fundo ficou equivalente às outras tabelas de mais colunas, não pior mais), mobile (card mostra "+" no topo do box, sem Cotas/Preço unit., duas linhas de Proventos separadas). Clique no "+" testado ponta a ponta: abre a modal certa, mirando o VALORA. `npx tsc -b` (front) + `tsc --noEmit` (back) limpos.

**Deployado em produção** (mesmo dia, sem migration): build + rsync + `pm2 restart`.

### Hover de "Meta diária de gasto" já existia — toque simples no celular não mostrava nada (15/09)

Luiz: *"no gráfico meta diária de gasto, quando eu passar o mouse no dia, eu quero ver ali o que gastei. Isso nos dois gráficos."* Os "dois gráficos" são "Meta diária de gasto" (Dashboard) e "Gasto diário" (Orçamento) — os dois usam o mesmo `SmoothLineChart` compartilhado, então é literalmente o mesmo componente duas vezes.

Verifiquei ao vivo (mouse) em `dev.db`: o hover JÁ EXISTE e já mostra data + valor gasto naquele dia, nos dois gráficos — o componente já tinha esse tooltip desde 07/09 (`labels`/`values` no hover, ver seção "Gráficos" do design-system). Achado real: `onMouseMove` funciona, mas o toque no celular só tinha `onTouchMove`/`onTouchEnd` — um toque PARADO (sem arrastar o dedo) nunca disparava `touchmove`, então no celular (onde o Luiz provavelmente estava testando, a julgar pelos prints anteriores desta conversa) o hover parecia simplesmente não existir.

**Fix**: `onTouchStart` adicionado ao lado de `onTouchMove` — um toque simples já mostra o tooltip na hora, arrastar continua atualizando o ponto normalmente. Mudança no componente único (`SmoothLineChart.tsx`), então vale automaticamente pra TODO gráfico de linha do app (evolução de patrimônio, proventos por mês, investido por mês, não só os dois de gasto diário).

`npx tsc -b` limpo. Verificado com mouse nos dois gráficos (Dashboard e Orçamento) — tooltip mostrando "11 de set. R$ 790,63" etc. corretamente.

**Deployado em produção** (mesmo dia, sem migration): build + rsync.

### Hover de "gasto diário" ganha a lista de compras do dia (15/09)

Logo depois do fix de toque no hover, Luiz: *"só existe o valor total, mas não mostra o que foi gasto... eu quero essa lista."* Pedido certeiro — o tooltip mostrava "08 de set. — R$5.496,68", mas nunca de ONDE vinha esse valor.

- **Backend** (`budget.ts`): nova `breakdownOnDay(day)` — agrupa as transações reais do dia por compra (`purchaseBase`, a mesma função que já tira o sufixo " xN" de parcela pra "bike x3"/"bike x4" contarem como uma coisa só) e junta a parcela futura comprometida daquele dia (`projectedInstallmentsDaily`, o mesmo dado que já soma no total via `projectedOnDay`) marcada com `projected: true`. Maior valor primeiro. `daysThisMonth` ganhou o campo `breakdown` nessa forma.
- **`SmoothLineChart`**: nova prop opcional `breakdowns` (array paralelo a `values`, um array de itens por ponto) — só usada pelos dois gráficos de gasto diário (Dashboard e Orçamento, mesmo componente); todo resto que usa `SmoothLineChart` (evolução de patrimônio, proventos/investido por mês) não passa essa prop e continua com o tooltip de sempre, só o valor. Quando existe lista, o tooltip muda de "valor único flutuando" (glass) pra "lista de linhas sobre conteúdo denso" (opaco, `--surface`) — mesma regra já documentada pro `HoverCard`, agora também formalizada pra esse tooltip quando ele carrega uma lista. Item projetado ganha a mesma `<ProjectedTag/>` cinza usada em todo o resto do app.

Verificado ao vivo em `dev.db`: hover no dia 08/09 (Dashboard) mostrou "Boleto — contas do mês... R$4.659,15", "D M RODRIGUES PSICOLOGI... R$600,00", "tramontina R$237,53 PROJETADO" — batendo exatamente com o total de R$5.496,68. Hover no dia 06/09 (Orçamento) mostrou 7 itens (mercado, ticket sports, aluguel, açaí, Shopee...), a lista rola dentro do tooltip quando passa de ~160px (mesmo padrão do `HoverCard.popup`). `npx tsc -b` (front) + `tsc --noEmit` (back) limpos.

**Deployado em produção** (mesmo dia, sem migration): build + rsync + `pm2 restart`.

### Tag "projetado" saiu da lista do tooltip de gasto diário (15/09, mesmo dia)

Luiz, logo depois de ver a lista: *"tira a tag projetado, assim não tem espaço pra ler o nome direito."* A `<ProjectedTag/>` competia por largura com o nome da compra num tooltip já estreito (max 260px) — removida dessa lista específica (`SmoothLineChart`, breakdown do "gasto diário"). O dado (`item.projected`) continua vindo do backend, só não vira badge visual ali; a tag continua existindo normalmente em todo resto do app (Orçamento, relatório mensal) — mudança escopada só a essa lista.

Verificado ao vivo: nome "D M RODRIGUES PSICOLOGIA LTDA" que antes truncava bem mais cedo agora tem ~35px a mais de espaço só nessa mudança. `npx tsc -b` limpo.

**Deployado em produção** (mesmo dia, sem migration): build + rsync + `pm2 restart`.

### "Gasto diário" ganha segunda forma de ver: calendário (15/09)

Luiz: *"quero ver um calendário, e nele quero olhar quais foram os dias que fiquei abaixo da meta diária e quais dias fiquei fora da meta. Quero ver isso visualmente... pode ser no mesmo box, duas formas de visualizar."* Feature nova, só em Orçamento (não pedida no Dashboard).

- **`DailySpendCalendar`** (componente novo): grade de calendário do mês-calendário atual (mesmo período de `daysThisMonth` — nunca o mês navegado em Orçamento, igual ao gráfico de linha ao lado), célula por dia colorida: verde (`--success-soft`/`--success`) = abaixo da meta, vermelho (`--danger-soft`/`--danger`) = acima da meta, cinza (`--fill-muted`) = sem meta em vigor naquele dia, sem cor nenhuma = dia futuro (nunca inventa status pra dia que ainda não aconteceu). Mesma regra de "estourou" já corrigida em 14/09 em todo o app: `amount > goal`, nunca `goal > 0 && amount > goal`. Hover em cada dia reusa `HoverCard` (o único jeito de hover-detalhe do projeto) mostrando gasto, meta e a mesma lista de "de onde veio o gasto" (`breakdown`) que o tooltip do gráfico de linha já tinha — MESMO dado dos dois jeitos de ver, só muda a pergunta (linha = "qual foi o valor exato", calendário = "quais dias estouraram").
- **Toggle gráfico/calendário**: par de botões (ícone `LineChart`/`CalendarDays`) ao lado do rótulo "Neste mês" — ativo em `--accent-soft`/`--accent`, mesma linguagem de seleção real já usada em aba/chip marcado em todo o app (nunca `--fill-muted`, reservado pra "expandido", não seleção). Troca é só `useState` local — nenhuma chamada nova ao backend, os dois jeitos de ver leem o MESMO `budget.daysThisMonth` que já veio na resposta.

Verificado ao vivo em `dev.db`, desktop e mobile: setembro/2026 mostrou dias 1/3/4/5/6/8/10/11/12/13 em vermelho, 2/7/9/14/15 em verde, 16-30 sem cor (futuro) — bateu exatamente com "5 de 15 dias abaixo da meta esse mês" já mostrado embaixo do gráfico. Hover no dia 8 mostrou a mesma lista (Boleto R$4.659,15, D M Rodrigues R$600,00, tramontina R$237,53) já vista no gráfico de linha pro mesmo dia. `npx tsc -b` limpo, sem erro de console.

**Deployado em produção** (mesmo dia, sem migration — sem mudança nenhuma de backend, só frontend).

### Calendário de gasto diário replicado no Dashboard + popup reorganizado (15/09, mesmo dia)

Luiz: *"isso tem que aparecer no Dashboard também, não temos meta diária de gasto lá?"* — sim, "Meta diária de gasto" no Dashboard é o mesmo conceito de "Gasto diário" em Orçamento (já documentado como "card separado duplicado" desde 04/09), então ganhou o mesmo toggle gráfico/calendário. `.dailyViewToggle`/`.dailyViewToggleBtn`/`.dailyViewToggleBtnActive` saíram de `Orcamento.module.css` e foram pro `cards.module.css` compartilhado — as duas telas usam a mesma classe agora, sem duplicar CSS. No Dashboard o toggle fica sozinho alinhado à direita (esse card nunca teve um rótulo "Neste mês" acima do gráfico, só a legenda "neste mês" abaixo); a legenda "linha tracejada = meta de R$X" (que só faz sentido no modo gráfico) some quando o calendário está ativo.

Logo depois, Luiz mandou print do popup de hover do calendário (GASTO/META/itens) reclamando: *"não precisa repetir a meta aqui... e mude gasto para Total. Coloca abaixo de tudo. A hierarquia está confusa aqui pra mim."* Fix no `DailySpendCalendar`: tirei a linha "Meta" (já visível no card, não precisa duplicar no hover), renomeei "Gasto" pra "Total", e reordenei pra formato "recibo" — itens da compra primeiro, "Total" por último (soma no fim, não cabeçalho no topo). Mesmo componente usado nas duas telas, fix vale pras duas automaticamente.

Verificado ao vivo em `dev.db`, Dashboard e Orçamento: toggle e calendário idênticos nos dois lugares; hover no dia 8 mostrou "Boleto R$4.659,15 / D M Rodrigues R$600,00 / Tramontina R$237,53 / Total R$5.496,68" — sem Meta, total no fim. `npx tsc -b` (front) + `tsc --noEmit` (back) limpos, sem erro de console.

**Deployado em produção** (mesmo dia, sem migration — só frontend).

### Relatório mensal ganha economia da meta diária, ranking de categorias, evolução de patrimônio e projetos entregues (15/09)

Luiz: *"precisamos gravar os dias que fico abaixo do valor diário, assim vou saber o quanto estou economizando nos meses. Esses valores com certeza têm que aparecer no meu relatório mensal. Ele ainda está muito pobre visualmente... cadê o gráfico das categorias em orçamento? onde eu gastei mais? Cadê os projetos entregues? Vamos pensar aqui antes de você sair fazendo."* Antes de mexer em código, discutimos a estrutura (ver troca no chat) — duas perguntas precisavam de decisão do Luiz:

1. **"Entregue" não é campo manual** — um projeto vira "finalizado" automaticamente quando o total recebido bate o valor do contrato. Luiz confirmou: *"a entrega está relacionada ao pagamento total do projeto, logo não precisa"* [de campo novo] — ou seja, "entregue no mês X" = a data do recebimento que fechou o contrato caiu no mês X.
2. **Onde mostrar "quanto economizei"**: Luiz escolheu **"nos dois lugares desde já"** — relatório mensal E os cards ao vivo (Dashboard/Orçamento), não só um dos dois.

**Economia da meta diária — sem tabela nova.** Achado importante: não precisava "gravar" nada — já existe histórico completo de `Transaction` + `DailySpendGoal` (com `effectiveFrom`), então dá pra recalcular "quantos dias fiquei abaixo, quanto sobrou" pra QUALQUER mês passado, sob demanda, do mesmo jeito que todo o resto do relatório já funciona. `budget.ts` ganhou:
- `dailyGoalSavedThisMonth`/`dailyGoalSavedLastMonth` — sempre "agora" (mesmo critério dos campos `...ThisMonth` já existentes), reaproveitando o loop que já existia pra `daysUnderGoalThisMonth` em vez de rodar `sumOnDay` de novo. Aparecem nos cards "Meta diária de gasto"/"Gasto diário" ao vivo (Dashboard + Orçamento) como "economizou R$X esse mês", com `MonthDelta`.
- `daysWithGoal`/`daysUnderGoal`/`dailyGoalSaved`/`previousDailyGoalSaved` — nova função `dailyGoalSavingsForRange(start, end, dailyGoals)`, escopada pelo mês/ano DA QUERY (pode ser um mês fechado no passado, diferente de tudo que tem sufixo "ThisMonth") — usada só pelo relatório mensal.

**"Onde eu gastei mais"**: a frase única "categoria que mais gastou" virou uma lista rankeada de verdade (`RankedBarList`, já usado noutros rankings do app) com TODAS as categorias-pai, barra + valor + %, ao lado da pizza que já existia — mantidas as frases "categoria que mais cresceu" e "estourou o planejado em".

**Patrimônio ganhou uma curva de evolução** (`SmoothLineChart` pequeno, sem `threshold`, usando `wealth.evolution`) — antes só tinha o número, sem noção de tendência nenhuma.

**"Projetos entregues"**: `projects.ts` ganhou `deliveredThisMonth` — pra cada projeto não cancelado, soma os recebimentos em ordem cronológica até bater o valor do contrato; se a data desse recebimento cai dentro do mês/ano pedido, o projeto entra na lista (nome, cliente, valor). Projeto que já tinha fechado em mês anterior não aparece de novo.

**Achado incidental no caminho**: dois bugs reais de `key` duplicada no React, achados pelo console ao testar (não relacionados ao pedido, mas expostos por ele) — `overBudgetCategories.map(... key={c.name})` quebrava quando duas categorias-folha diferentes tinham o MESMO nome ("Equipamentos" em "Esportes" e em "Empresa", categorias distintas); trocado pra `key={c.categoryId}` (único de verdade). E a nova lista de projetos entregues usava `key={p.name}`, que colide quando dois projetos diferentes têm o mesmo nome (ex: duas "RENTAL - DEC" de clientes diferentes) — backend passou a mandar `id` do projeto, usado como key.

Verificado ao vivo em `dev.db`: setembro/2026 (mês corrente) mostrou "Economia da meta diária: 5 de 15 dias abaixo da meta — R$215,45 economizados ↓48.7% vs. mês anterior" + lista rankeada completa das 8 categorias + curva de patrimônio; abril/2026 (mês fechado, sem meta diária em vigor ainda) corretamente NÃO mostrou a seção de economia (não inventa dado sem meta), mas mostrou 4 projetos entregues (RENTAL - DEC × 2 clientes, RENTAL - JAN, RENTAL - FEV) batendo com os recebimentos reais daquele mês. Console limpo numa aba nova (as duas mensagens de key duplicada só apareciam numa aba antiga com estado de warning acumulado do React, confirmado como resíduo, não bug ativo, ao testar numa aba genuinamente nova). `tsc --noEmit` (back) + `tsc -b` (front) limpos.

**Deployado em produção** (mesmo dia, sem migration — só lógica nova em cima de dado já existente).

### Barra de limite dos cartões de crédito agora é branca (21/09)

Luiz, olhando "Cartões de crédito" em Orçamento: *"não consigo ver a barra direito do limite. Deixe ela branca."* Causa: o tile do cartão é `--fill-muted` e a trilha da barra (`cards.progressTrack`) também — a trilha sumia contra o fundo, só dava pra ver o pedaço preenchido, nunca onde o limite acaba. Fix: `.creditLimitTrack` (`background: var(--surface)`, branca no claro / escura no escuro) combinada com `cards.progressTrack` só nesse tile. Mesmo raciocínio já documentado em `.totalTrack` (barra dentro de fundo `--fill-muted` precisa de trilha diferente). Não verificável ao vivo em `dev.db` (sem cartão, vem da Pluggy); `tsc -b` limpo.

**Achado, não corrigido**: "vencimento 31/08/2026" (BTG) e "14/08/2026" (C6) estão no passado (hoje é 21/09) — vêm de `balanceDueDate` da Pluggy, provavelmente sync de cartão desatualizado. Perguntei ao Luiz o que ele quis dizer com "olha esses caras".

**Deployado em produção** (só frontend).

### Relatório mensal reescrito em PÁGINAS: Resumo, Orçamento, Patrimônio, Projetos (21/09)

Luiz: *"com tudo o que temos na plataforma, mostrar só isso é complicado"*, listando o que cada área deveria ter e pedindo várias páginas (primeira = resumo, uma por área). `MonthlyReportModal` virou 4 páginas com abas fixas no topo (sticky); no PDF (`window.print()`) todas saem, cada uma numa folha nova (`break-before: page`, abas escondidas). Modal alargada (`maxWidth` 860).

- **Resumo**: 4 números de cada área + gráfico (ranking de categorias top 5, curva de patrimônio) + destaques (onde mais gastou, categorias que estouraram, investimento que mais rendeu/caiu, projeto que mais rendeu).
- **Orçamento**: totais, pizza + ranking de TODAS as categorias, gasto diário (linha + calendário + "X de Y dias abaixo da meta, R$ economizados"), e tabela **categoria por categoria: gasto x estipulado x diferença**, agrupada por categoria-mãe, com o ícone de estouro (`spent > planned`, regra de sempre).
- **Patrimônio**: total/investido/proventos com comparação, **% do primeiro milhão** (barra + quanto falta), evolução + alocação, **variação % por classe e por ativo** (top 5 que mais renderam / mais caíram) e **proventos do mês por ativo**.
- **Projetos**: recebido, **dias trabalhados** e **ganho por dia** (só o recebido no mês ÷ dias), a receber, **imposto pago no mês**, listas de projetos que **entraram** e que foram **entregues**, e visão do ano (recebido por mês + receita por cliente).

Backend novo (sem migration): `wealth-overview` → `positionMovers` (variação % por ativo, **já descontado aporte**: `(valor agora − valor antes − dinheiro novo) ÷ valor antes`; só entra ativo presente nos dois meses, então posição nova/migrada não inventa variação) e `dividendsBreakdown`; `budget-summary` → `dailyDaysForPeriod` (dia a dia do mês do relatório com meta e detalhe, incluindo parcela projetada pra o total bater com a lista); `projects-summary` → `startedThisMonth`, `taxPaidThisMonth` (DAS cuja data de PAGAMENTO caiu no mês, não a competência) e `workedDaysThisMonth`.

**Decisão de interpretação (avisar o Luiz)**: "dias trabalhados no mês" = dias **distintos** do calendário cobertos por algum projeto com data de fim (início→fim), cancelado fora; dois projetos no mesmo dia contam 1 dia (senão o "ganho por dia" ficaria artificialmente baixo). Projeto sem data de fim não entra (mesma regra do `totalDaysWorked` global).

Incidentais: `RankedBarList` usava `key={label}` e quebrava quando há uma categoria "Outros" E o bucket "Outros" (key duplicada) → key com índice; `MonthDelta` ganhou `compact` (só seta+%, sem "vs. mês anterior" repetido em lista); `.tabs` precisou de `flex-shrink: 0` (o `.content` do ModalShell é flex column e a barra com `overflow-x:auto` encolhia até 6px).

Verificado ao vivo em `dev.db` (setembro/2026, via servidor de teste temporário sem login — a sessão do preview expirou e não digito senha): as 4 páginas renderizam, tabela com 54 linhas / 22 estouros marcados, variação por ativo e por classe, gráficos de projetos. `tsc` (back+front) limpos. Não conferi visualmente o PDF impresso (`window.print()` não é capturável aqui) nem o mês de abril com projetos/imposto na UI, só via API.

**Deployado em produção** (sem migration).

### Relatório mensal: layout redesenhado (boxes, hierarquia, destaques no topo) (21/09)

Luiz, olhando o relatório em páginas: *"não tem hierarquia nos títulos e subseções. Os destaques que era pra ser destaque estão escondidos. Está tudo confuso e misturado. Jogue orçamento, patrimônio e projetos em boxes... deixe destaque no topo com fundo azul clarinho... Patrimônio está tudo grudado... Em proventos, uma tabela com colunas, FIIs, ações, fundos."*

- **Hierarquia em 3 níveis**: título da página (20px) > título do box (14px, ícone + tinta cheia) > subtítulo dentro do box (11.5px maiúsculo, tinta suave, dentro de `SubBox` com borda). Antes tudo era o mesmo texto cinza empilhado.
- **`Box`** (borda + título com ícone) por assunto em TODAS as páginas; `SubBox` separa blocos que antes ficavam colados (ex: "Que mais renderam" x "Que mais caíram", por classe x por ativo).
- **`Highlights`**: primeiro bloco de cada página, fundo `--accent-soft` (azul clarinho, pedido explícito), grade de rótulo pequeno + valor em negrito. Resumo mostra os mais fortes de cada área; cada área tem os seus (Orçamento: onde mais gastou, mais cresceu, quantas categorias passaram, maior compra, dias abaixo/economia; Patrimônio: quem mais rendeu/caiu, proventos, % do milhão; Projetos: recebido, ganho por dia, projeto que mais rendeu, entregues/entraram, imposto).
- **Calendário saiu do relatório** (segue nos cards do dia a dia). No lugar: "Dias abaixo da meta (N)" em verde e "Dias acima da meta (N)" em vermelho, chips com dia + valor (`--success-soft`/`--danger-soft`), além da linha do gasto diário.
- **Proventos em tabela por coluna**: FIIs | Ações | Fundos (+ "Outros" se houver outro tipo — nunca some valor), ativos listados dentro de cada coluna, linha de Total por coluna.
- **Patrimônio** dividido em boxes separados: números, primeiro milhão, evolução, composição (pizza), variação (classe / renderam / caíram) e proventos.
- PDF: cores de fundo dos destaques/chips forçadas (`print-color-adjust: exact`), `SubBox`/destaques sem quebrar no meio de página.

Ajustes junto: "Ganho por dia trabalhado" só entra nos destaques quando > 0 (mês sem recebimento mostrava R$0,00); `positionMovers` (backend) ignora **conta corrente** — o saldo da Wise indo de US$1.070 a US$27 aparecia como "investimento que mais caiu (−97,5%)", mas é movimento de caixa, não rendimento.

Verificado ao vivo em `dev.db` (via servidor de teste temporário sem login; proventos com 4 lançamentos de teste inseridos e removidos): Resumo, Orçamento (dias acima 14 / abaixo 7, tabela de categorias) e Patrimônio (tabela de proventos em 3 colunas) renderizam com a nova hierarquia; `tsc` back+front limpos. Não vi a página Projetos redesenhada nem o PDF impresso.

**Deployado em produção** (sem migration).

### PDF do relatório mensal: 4 folhas A4, uma por página (21/09)

Luiz: *"o PDF ficou desconfigurado... tente manter 4 páginas: Resumo, Orçamento, Patrimônio e Projetos. Se for o caso, reduza o tamanho dos elementos."* Causa: o conteúdo (54 linhas de categoria, pizzas, gráficos) era mais alto que uma folha e o navegador quebrava onde quisesse.

**Como funciona agora** (`MonthlyReportModal.tsx`, ouvinte de `beforeprint`/`afterprint`):
1. Liga o **modo compacto** (`.printMode`: fontes/paddings menores, grades de 2–3 colunas forçadas, já que a media query de 720px não pega nos 190mm ≈ 718px do papel) e fixa a largura útil da folha.
2. **Mede cada página nessa largura e aplica `zoom`** até a altura visual encostar em ~960px (folha A4 com margem de 10mm tem ~1047px). Refina 4x porque, com zoom < 1, o conteúdo reflui mais largo e encolhe. Nunca aumenta (máx 1), mínimo 0,4. Feito em JS porque a altura depende dos dados (mês com 54 categorias x mês com 10).
3. Cada página começa numa folha nova (`break-before: page`, `break-inside: avoid`), `@page { size: A4; margin: 10mm }`.
4. Ajustes só do PDF: tabela de categorias vira **2 colunas** (um bloco por categoria-mãe), ranking em 2 colunas, ícone de estouro/tag "projetado" menores nas linhas, e **somem no PDF** a pizza do Orçamento, o gráfico de linha do gasto diário e o box "Números do mês" do Orçamento (já estão no Resumo/Destaques; os dias acima/abaixo em chips continuam).

Verificado no navegador simulando `beforeprint` no mês mais cheio (setembro/2026, dev.db): alturas visuais 898 / 956 / 956 / 806px, ou seja, todas cabem numa folha; zoom 1,00 / 0,83 / 0,87 / 1,00. **Não vi o PDF/impressão real** (o navegador de teste não abre a caixa de impressão) — se algo ainda quebrar no PDF de verdade, o ajuste é `PRINT_PAGE_PX` (folga) ou o que se esconde no modo compacto.

**Deployado em produção** (só frontend).

### "Dividir" também em grupo de 2+ transações em "Compras sem categoria" (23/09)

Luiz: *"fiz um Pix da 99 pra minha conta de CNPJ... está identificando com outra pessoa. Me dê a opção pra dividir esse valor também — foi pro contador e pro INSS."* Achado em produção: são dois Pix com o mesmo nome ("LUIZ ANTONIO SOUSA RODRIGUES", R$580,00 e R$1,10, 21/09), então caíram num grupo de 2 em "Compras sem categoria" — e o "Dividir" só aparecia em grupo de UMA transação (regra de 14/09).

**Fix**: "Dividir" aparece em todo grupo. Grupo de 1 abre o editor direto (como antes); grupo de 2+ pergunta antes **qual transação dividir** (chips com data + valor), porque dividir continua sendo decisão sobre UM valor, nunca em bloco. Dividir uma só não some com o grupo — tira só aquela transação dele e recalcula total/quantidade; o resto continua esperando categoria. Backend: `/transactions/uncategorized-groups` passou a mandar `items` (id, valor, data) de cada transação do grupo. A lógica de categorizar/dividir, antes duplicada entre linha (desktop) e card (mobile), virou um hook só (`useGroupActions`) + `SplitFlow`.

Verificado ao vivo em `dev.db` (servidor de teste temporário sem login; `dev.db` restaurado depois): grupo "NOVO ATACAREJO" 2x R$478,69 → escolhi a de R$301,75 → dividi em 200 + 101,75 → grupo virou 1x R$176,94, split gravado certo. `tsc` back+front limpos.

**Achado, não mexido (perguntei ao Luiz)**: em 21/09 ele também lançou à mão "INSS" R$331,08 e "Contador" R$250,00 (99, ainda `awaitingPluggyMatch`). Como o nome/valor não batem com os Pix, a reconciliação não vai casar sozinha — se ele dividir o Pix de R$580 E mantiver os dois manuais, o mesmo dinheiro conta 2x no Orçamento. Nota: 331,08 + 250,00 = 581,08, e os Pix somam 581,10.

**Deployado em produção** (sem migration).

### "Terminam neste mês" no box de parcelas (24/09)

Luiz: *"quero saber quais são as parcelas que acabam no mês... quais são elas e o valor total."* Onde: escolheu **só no box "Comprometido em parcelas futuras"** (Orçamento).

- **Regra**: a última parcela de uma compra é a de vencimento MAIS DISTANTE dentro da mesma compra (mesma chave `purchaseBase`+valor já usada em `buildInstallmentPositions`) — não depende de saber o total de parcelas. Usa a lista do mês SEM o dedup de "já virou transação real" (se a última parcela já caiu na fatura, a compra termina nesse mês do mesmo jeito).
- **Backend**: `/upcoming-installments` ganhou `ending` (mesmo formato das parcelas, maior valor primeiro) e `endingTotal`.
- **Tela**: seção "Terminam em <mês>" logo abaixo de "Por cartão", seguindo o mês escolhido no carrossel do próprio box. Resumo em verde (`--success`, é dinheiro que deixa de sair): "N compras · R$X a menos por mês a partir de <mês seguinte>"; lista em 2 colunas com nome (ou a nota do Luiz), badge N/N, cartão e valor.

Verificado ao vivo contra uma cópia local do `prod.db` (só leitura, apagada depois): set/2026 = 16 compras, R$1.791,39 (Movida R$281,35, LA Odontologia R$230,00...); out/2026 = 7 compras, R$628,89. `tsc` back+front limpos.

Limitação conhecida: se o banco ainda não mandou as parcelas seguintes de uma compra, a parcela do mês pode parecer a última. Nos dados de hoje todas as marcadas batem com N/N.

**Deployado em produção** (sem migration).

### Lista de parcelas do mês dentro de um box próprio (25/09)

Luiz: *"deixa as parcelas abertas dentro de um box com o título 'Parcelas de setembro', igual 'Terminam em set/26' — assim ficou muito solto."* A tabela (e os cards do mobile) do box "Comprometido em parcelas futuras" foram pra dentro de um sub-box com título "Parcelas de <mês por extenso>" (com o ano quando não é o ano corrente) e um chip neutro à direita "N parcelas · R$ total". `.endingBlock`/`.endingHeader` viraram `.subBlock`/`.subBlockHeader` (usados pelas duas seções). Valor da parcela não quebra mais em duas linhas dentro do box.

Verificado contra cópia local do `prod.db` (só leitura, apagada depois): "Parcelas de setembro · 45 parcelas · R$ 10.993,07"; em 1280px a tabela cabe inteira no box. `tsc` limpo.

**Deployado em produção** (só frontend).

### Relatório de setembro: ajustes de revisão + intensidade de cor na meta diária (01/10)

Luiz revisando o relatório de setembro:
- **"Por que o HGLG12 caiu 100%?"**: HGLG12 é direito de subscrição do HGLG11. Foi exercido/expirou e a posição foi a zero, então `positionMovers` (wealth.ts) calculava ganho = −valor anterior = −100%. Posição zerada no mês (venda, direito exercido) agora fica fora do ranking de rendimento: não é queda de preço.
- **"Maior compra" repetida**: saiu a nota "Maior compra: ..." do box "Números do mês" (página Orçamento). Fica só nos Destaques.
- **Intensidade de cor**: *"quanto maior for o valor, mais intenso será o vermelho"*. Novo `lib/dailyGoal.ts` → `goalIntensity(amount, goal)` devolve nível 1–4 pela distância da meta (acima: até +25%/+75%/+150%/mais; abaixo: gastou 75%+/50%+/25%+/menos). Aplicado no `DailySpendCalendar` (Orçamento e Dashboard) e nos chips de dias do relatório. Legenda do calendário ganhou a escala "cor mais forte = mais longe da meta".
- **Bug achado de carona**: no dia 1º do mês o `SmoothLineChart` recebia um ponto só, dividia por zero e o SVG saía com `NaN` (erros no console, gráfico quebrado no card de gasto diário). Ponto único agora fica na ponta direita, sem linha.

Ainda em aberto naquele momento: "Ganho por dia trabalhado" e "Economizado na meta diária" (resolvidos na entrada seguinte).

Verificado com servidor temporário contra `dev.db`: chips com 4 tons, calendário com nível, console limpo em aba nova. `tsc` limpo.

**Deployado em produção** (backend + frontend).

### Saldo da meta diária, valor da diária e revisão do mês novo com splits/parcelas (01/10)

Luiz aprovou as duas trocas propostas na revisão do relatório de setembro e reportou um bug no "Revisar orçamento" de outubro.

- **Saldo da meta diária** (no lugar de "economizado"): soma de `meta − gasto` em TODO dia com meta. Dia acima da meta desconta, e o saldo pode ficar negativo. Antes somava só os dias abaixo e ignorava os acima (*"esse saldo que sobrou foi usado em outros dias"*). Campos renomeados: `dailyGoalBalanceThisMonth/LastMonth` (cards ao vivo) e `dailyGoalBalance`/`previousDailyGoalBalance` (relatório). Novo componente `DailyGoalBalance` mostra "sobrou R$X" (verde) ou "passou R$X" (vermelho), nunca "−R$" solto; usado em Dashboard, Orçamento e relatório. A comparação com o mês anterior (`MonthDelta`) só aparece quando os dois saldos são positivos: variação % de número negativo não quer dizer nada.
- **Valor da diária** (no lugar de "ganho por dia trabalhado"): soma do contrato ÷ soma dos dias úteis do projeto inteiro, nos projetos em andamento no mês (média ponderada). Antes era o recebido no mês ÷ dias corridos de projeto no mês: misturava caixa com período e contava fim de semana. `workedDaysThisMonth` agora conta só seg–sex. Novo campo `dailyRateThisMonth` em `/projects-summary`.
- **Bug do "Revisar orçamento"**: `/budget-target/review` calculava o gasto do mês anterior só por `transaction.categoryId`. Ignorava a fatia de transação dividida (os R$250 do Contador vinham do Pix pro CNPJ dividido) e a parcela comprometida que a Pluggy ainda não confirmou, e ainda contava a transação dividida inteira na categoria original. `projectedSpendByCategory` e `splitSpendByCategory` saíram de dentro do `/budget-summary` para o escopo do módulo, e a revisão usa a mesma regra (com `splits: { none: {} }`). Verificado: a revisão de outubro bate com o "gasto" de setembro do Orçamento nas 81 categorias (0 divergências).

Verificado com servidor temporário contra `dev.db`: relatório mostra "Saldo da meta: passou R$ 14.993,79" em vermelho; card do Orçamento mostra "passou R$ 4.549,04 da meta esse mês" em `--danger`. `tsc` limpo nos dois lados.

**Deployado em produção** (backend + frontend; deploy rodado pelo Luiz).

### Revisar orçamento: meta sugerida ajustada pelas parcelas (01/10)

Luiz: *"se existir alguma compra parcelada ainda para o mês atual, você adiciona no orçamento atual; se a parcela terminou no mês anterior, no orçamento atual ela deixa de existir."*

`/budget-target/review` devolve, por categoria:
- `previousInstallments`: parcela no mês passado, lançada (`Transaction` com `totalInstallments > 1`) ou prevista (`projectedSpendByCategory`).
- `currentInstallments`: mesma conta para o mês sendo revisado.
- `suggested` = mês passado − `previousInstallments` + `currentInstallments`.

O modal abre cada categoria sem meta com `suggested` (antes era o gasto cru do mês passado). Embaixo do "Mês passado" aparece "parcelas: R$ X → R$ Y" quando a parte parcelada muda, para explicar a diferença. Meta já salva continua com prioridade.

Verificado com servidor temporário contra `dev.db`: em Nutrição, a parcela de R$ 230 (odontologia) terminou em setembro e o whey (R$ 22,44) continua, então a sugestão de outubro é R$ 22,44. 9 categorias com parcela mudando. `tsc` limpo.

### Revisar orçamento: meta pré-preenchida só com parcelas em aberto (01/10)

Luiz, logo depois da entrada anterior: *"vamos repetir na meta deste mês apenas as parcelas em aberto — o contador eu posso parar de pagar esse mês, logo não terei que adicionar lá."* A fórmula "mês passado − parcelas + parcelas" saiu (campo `suggested` removido):
- Meta deste mês sem valor salvo vem preenchida **só** com `currentInstallments`, as parcelas que vencem no mês.
- Categoria sem parcela vem **em branco**. Campo em branco não vira meta ao salvar.
- O botão mostra quantas categorias serão salvas ("Salvar 15 categorias") e fica desabilitado com zero.
- O "Mês passado" continua ao lado só como referência, com a linha "parcelas em aberto: R$ Y" quando houver parcela.

Verificado com servidor temporário contra `dev.db`: 15 categorias preenchidas, todas parceladas (Nutrição R$ 22,44, Hospedagem R$ 381,59, Itens de Casa R$ 2.316,16). Aluguel, Contador etc. vêm em branco. `tsc` limpo.

### Relatório sem "saldo da meta diária" + valor estipulado em fonte mono (01/10)

- **Saldo da meta diária saiu do relatório** (Destaques e box "Meta diária de gasto"). Luiz: *"por que passei 17k? não faz sentido mostrar."* A meta diária (R$ 150 × 30 = R$ 4.500) é pensada para gasto do dia a dia, mas o "gasto diário" soma TODA despesa do dia (boleto do aluguel, parcelas, contador...). O saldo do mês fica dominado por contas fixas e vira um número sem significado. O box continua com dias abaixo/acima e os chips. O "sobrou/passou R$ X da meta esse mês" dos cards de Dashboard/Orçamento continua por enquanto (mesma conta, oferecido remover).
- **Valor estipulado em fonte mono**: *"deixa o valor estipulado em itálico ou outra fonte, só para não me confundir quando é o valor gasto real e o que foi estipulado"*. Novo token `--font-mono` (fonte mono do sistema) e componente `PlannedValue` (em `SpentPlannedValue.tsx`), único jeito de mostrar valor planejado. Aplicado em: `SpentPlannedValue` (todo "gasto / planejado" do app), coluna "Estipulado" e stat "Planejado" do relatório, "Previsto" das colunas de categoria do Orçamento.

Verificado com servidor temporário contra `dev.db`: coluna Estipulado em mono cinza, sem "Saldo da meta" no relatório. `tsc` limpo.

### Gasto diário segue o mês navegado + saldo da meta fora dos cards (02/10)

Luiz: *"quando vou em Orçamento e volto pra setembro, o box do gasto diário não atualiza... você precisa deixar as informações certinhas por cada mês."* E aprovou tirar o "passou R$ X da meta" dos cards.

- **`/budget-summary`**: o bloco de gasto diário era travado no mês-calendário ATUAL (pedido de 08/09), qualquer que fosse o mês da query. Agora a janela é o mês da query:
  - mês atual = dia 1 até hoje;
  - mês passado = mês inteiro;
  - mês futuro = vazio.

  Campos renomeados sem "ThisMonth" (`dailyDays`, `daysUnderGoal`, `daysWithGoal`), novo `isCurrentMonth`, e `dailyGoal` passa a ser a meta vigente no fim da janela. A função separada do relatório (`dailyGoalBalanceForRange`) saiu: o relatório usa o mesmo `dailyDays`. Saíram todos os campos de saldo (`dailyGoalBalance*`), `todaySpent` (não usado) e o componente `DailyGoalBalance`.
- **Orçamento**: em mês passado o rótulo vira "Gasto do dia DD/MM" (nunca "hoje"), o gráfico "Em setembro" e a contagem "N de M dias abaixo da meta em setembro". Mês futuro mostra "Esse mês ainda não começou". Dashboard continua sempre no mês atual (não tem seletor de mês).
- **Bug achado de carona**: o gráfico diário deduplicava "parcela prevista × transação lançada" com as chaves dos 2 meses buscados juntos (mês anterior + navegado). A parcela 4 de setembro sumia porque a 3 (mesma descrição + valor) foi lançada em agosto. Agora o dedup é sempre dentro do mesmo mês, mesma regra de `getPostedPurchaseKeys`. Média diária de setembro (dev.db) passou de R$ 629,28 para R$ 649,79, batendo com o relatório.

Verificado com servidor temporário contra `dev.db`: set/out/nov via API (30 dias / 2 dias / vazio) e tela do Orçamento em setembro. `tsc` limpo.

### Patrimônio e Projetos com seletor de mês (02/10)

Luiz: *"pode mostrar o mês anterior em patrimônio e projetos... assim eu consigo ver o que rolou mês anterior. Não podemos perder o histórico das coisas."*

- **`MonthNavigator`** (novo componente, CSS saiu de `Orcamento.module.css`): "‹ out/2026 ›" + "Hoje". A proteção contra dois cliques rápidos (ref síncrona) mudou do Orçamento para dentro do componente; o `periodRef` do Orçamento, que não era lido por mais nada, saiu. `allowFuture={false}` em Patrimônio/Projetos.
- **Patrimônio**: `/positions` e `/positions/history` aceitam `?month&year` (`queryYm`, nunca passa do snapshot mais recente). `/wealth-overview` já aceitava; o "aportado real no ano" e o gráfico de proventos agora vão de janeiro até o mês consultado (antes, sempre o ano de hoje). A tela inteira (total, evolução, alocação, destaques, proventos, posições) mostra a carteira daquele mês.
- **Projetos**: `projectsSummary({month, year})`. Mudam com o mês:
  - "Recebido em <mês>" (+ variação);
  - "Recebido em <ano>";
  - média mensal e gráfico "Recebido por mês";
  - "A receber no fim de <mês>": novo `outstandingAsOf`, que considera só projeto já iniciado e recebimento até o fim do mês; o mês atual continua contando tudo.

  `outstandingLastMonth` virou o saldo de verdade no início do mês (antes era `outstanding + recebido no mês`, aproximação). Totais gerais e a lista de projetos não mudam com o mês.

Verificado com servidor temporário contra `dev.db`: Patrimônio em agosto = R$ 633.922,84 com evolução terminando em ago/26; API de positions/wealth/projects por mês. `tsc` limpo.

### Parcelas futuras do cartão a partir da parcela mais recente + correção C6 (02/10)

Luiz: Bike (People Bike Shop, 10x R$ 1.159 no C6) sem as parcelas certas no box "Parcelas de outubro"; *"houve uma mudança na data da fatura do C6"*.

**Causa:** `syncBrokerCreditCardTransactions` só projetava parcela futura quando a Pluggy mandava `billForecastDate`, e a Pluggy só manda isso na 1ª parcela de cada compra. Dado real do C6: a 3ª parcela da Bike e a 2ª da TAP (R$ 1.334,27, 10x) chegaram em 01/10 sem esse campo, e nenhuma das duas tinha parcela futura (a Bike só tinha 4 criadas à mão, dia 03, set–dez). Além disso, a fatura nova do C6 ainda não trouxe as parcelas de compras antigas (só as compras novas de setembro).

**Código** (`reprojectInstallments`, roda em todo sync):
- Projeção sempre a partir da parcela MAIS RECENTE da compra.
- "Mesma compra" = descrição + final do cartão + data da compra até o minuto (sem valor, que varia centavos; o BTG varia os milissegundos da data).
- Sem `billForecastDate`, usa o mês de `billPostDate`.
- Ignora parcela de fatura futura (`billForecastDate` > mês atual) e compra estornada (CREDIT com mesma descrição, valor e dia).
- Reaproveita a projeção antiga do mesmo número (mantém nota/categoria).
- Só apaga projeção de parcela já lançada quando a Transaction real dela está gravada.
- Nunca cria parcela antes do mês passado.
- Categoria herdada da parcela anterior categorizada da mesma compra.

**Dados (prod, com backup antes, removido depois):**
- Simulação revisada duas vezes. A 1ª pegou duplicação em massa da Usina Solar (BTG) e parcelas de uma compra estornada (Amazon TAXCONFIG).
- Aplicado: 48 parcelas criadas, 24 ajustadas (datas dia 15 → 17 no C6, 22 → 21 na Usina), 4 apagadas (projeções de agosto/setembro que duplicavam a parcela real).
- 11 parcelas de agosto (chegadas em 01/10) herdaram a categoria da parcela anterior da compra (MASTERCARD genérico e Amazon sem categoria anterior ficaram de fora). Mercado Livre recebeu Acessórios.
- 11 parcelas criadas à mão no C6 que viraram duplicadas foram apagadas (Bike 4, Mercado Livre R$ 34,03 3, Tok&Stok R$ 387,79 3, airbnb x3 1). As notas Bike, Capacete e Tokstok foram copiadas para as parcelas novas.
- Resultado: Bike parcelas 4–10 (17/09/26 → 17/03/27), TAP 3–10 (até 17/04/27).

**Achado de carona:** o BTG manda as parcelas futuras da Usina Solar como transação datada no dia da compra (03/02/2026), e o sync gravou tudo como gasto de fevereiro (17 linhas). Corrigido na entrada seguinte.

### Sync não grava parcela de fatura futura + corrige data quando a Pluggy muda (02/10)

Aprovado pelo Luiz depois da entrada anterior.

**Código** (`pluggyTransactionSync.ts`):
- `isFutureBilled`: parcela com fatura depois da do mês que vem nunca vira Transaction (ela já aparece como parcela prevista). Se uma versão antiga já gravou, o sync apaga, desde que não tenha split.
- `effectiveDate`: usa a data da Pluggy, exceto quando a parcela já caiu na fatura mas continua com a data da compra original (Usina, parcelas 2–4). Nesse caso usa o mês anterior ao da fatura, mesmo dia.
- Transação já gravada agora é revisitada: se a data mudou na Pluggy (≥ 1 dia) ou o número da parcela falta/está errado, atualiza só data e parcela (categoria/nota intactas).
- `reprojectInstallments` passou a usar o mês da DATA da parcela mais recente como base, não `billForecastDate`. No BTG a fatura é sempre o mês seguinte, e isso jogava as projeções um mês pra frente: Usina com projeção da 7ª em setembro e real da 7ª em agosto, contando duas vezes.
- Contadores novos no log do scheduler: datas corrigidas e parcelas de fatura futura removidas.

**Dados (prod, simulação antes, backup, removido depois):**
- 12 transações da Usina de 03/02/2026 apagadas (parcelas 10–21, R$ 46.165,20).
- Parcelas 2/3/4 redatadas para mar/abr/mai; 8 → 21/09; 9 → 03/10.
- 55 transações com número de parcela preenchido ou corrigido (sem mudar data/valor).
- 5 projeções duplicadas saíram: Usina 7–9, agora reais, e Booking jul/ago.

Resultado: Usina com uma parcela por mês, reais fev–out/26 e previstas nov/26–out/27 (21 no total). Diff contra o backup: só essas mudanças.

### Parcela é parcela: dia da compra, box com todas as parcelas, sem "projetado" (02/10)

Luiz: *"se eu compro algo parcelado em 10x não é previsão. Previsão é algo que pode ou não acontecer... faça chuva ou faça sol ela sempre vai cair. Por que você está tratando como previsão?"* e *"o dia da compra... no cartão mostra o dia da compra e as parcelas."*

- **Data de toda parcela = dia da compra, mês a mês** (`purchaseDayPlusMonths`, meio-dia UTC): parcela N = data da compra + (N−1) meses. Vale para a Transaction real da Pluggy (`effectiveDate`, quando há `purchaseDate`) e para a parcela ainda não lançada (`reprojectInstallments`). `isFutureBilled` passou a ser "parcela de mês futuro" pela mesma data. A correção de data compara o dia do calendário, não ≥ 24h.
- **Box "Compras parceladas" / "Parcelas de <mês>"**: `/upcoming-installments` junta as parcelas que a Pluggy já lançou no mês (Transaction com `totalInstallments > 1`) às ainda não lançadas, no mesmo formato, e as inclui também no total, no "por cartão", no "terminam em" e no mês atual do "Por mês". Antes, a parcela sumia do box quando a Pluggy confirmava (Usina). Coluna "Vencimento" → "Data"; "N parcela(s) a vencer em…" → "N parcela(s) em…"; "Revisar parcelas futuras" → "Revisar parcelas".
- **Sem vocabulário de previsão**: saiu o `ProjectedTag` (componente + CSS) de Orçamento, Dashboard e relatório, o "dos quais R$ X projetado" e o aviso "parcela ainda não confirmada pela Pluggy" do gasto diário. `CategoryBreakdownModal` virou uma lista só, sem "Gastos confirmados" × "Parcelas projetadas". Internamente `spentProjected`/`projected` continuam existindo, só para não contar duas vezes.

**Dados (prod, simulação, backup, removido depois):** 51 datas corrigidas. Só 10 lançamentos mudaram de mês (Bike, Tok&Stok, Booking 3x: o banco tinha lançado duas parcelas no mesmo mês). Contagem e soma de transações idênticas ao backup. Segunda rodada do sync: 0 mudanças.

Resultado:
- Bike: 03/07/26 → 03/04/27 (1–3 reais, 4–10 a lançar).
- Tok&Stok: dia 5, mar → dez/26.
- TAP: dia 16, jul/26 → abr/27.
- Usina: dia 2, fev/26 → out/27.
- Nenhuma compra com 2 parcelas no mesmo mês.

Box de outubro: 38 parcelas, R$ 11.896,05 (Usina 9/21, Bike 4/10, TAP 4/10 juntas).

### Projeto em dólar fecha pela moeda do contrato + botão "Finalizar" manual (06/10)

Luiz: *"tem projetos que recebo em dólares... a variação do câmbio e aí o projeto não fecha. Eu recebi o que foi acordado mas a variação pro real não está igual, e isso tudo bem."* Aprovou a proposta e pediu *"deixa o botão manual caso aconteça do cliente pagar a menos ou a mais"*.

**Antes:** finalizado = recebido em BRL ≥ `contractValue` (BRL). Num contrato em dólar esse BRL é a estimativa do dia do cadastro, então o projeto nunca fechava e a diferença aparecia como "a receber" (DESIGN FEE: US$ 4.500 de US$ 4.500 recebidos, mas R$ 22.527,50 de R$ 23.500).

**`projectClosure`** (`projects.ts`), fonte única do fechamento:
- Contrato estrangeiro (`currency` + `contractValueForeign`) fecha quando o BRUTO recebido na moeda do contrato (`grossAmountForeign`) chega ao combinado. Nunca pelo BRL, nem antes da hora.
- Contrato em BRL fecha quando o recebido chega ao contrato.
- Novo campo `closedManuallyAt` (migração `add_project_closed_manually`) fecha à mão.
- Fechado → `effectiveValue` = recebido real em BRL. Receita bruta/líquida, DAS estimado (6%), "a receber" (inclusive `outstandingAsOf`), ganhos por cliente, valor da diária, contagem finalizados/abertos e "entregues no mês" (`closedAt`) usam esse valor. `difference` = recebido − contrato.

**API**: `PUT /projects/:id { closedManually: true|false }`. `GET /projects` devolve `closedBy` (currency | received | manual), `closedAt`, `closedManually`, `effectiveValue` e `difference`.

**Tela (Projetos)**:
- Botão ✓ "Finalizar projeto" em projeto em aberto que já recebeu algo. O confirm diz a diferença que fica registrada como "diferença acordada".
- ↺ "Reabrir" em projeto finalizado à mão.
- Fechado mostra o valor real e "contrato R$ X (mono, `PlannedValue`) · variação cambial / diferença acordada / recebido a mais ±R$ Y", e a mesma linha nos números do detalhe. Some o "falta".

Verificado com uma cópia local do `prod.db` migrada (apagada depois):
- DESIGN FEE e KASHAN fecharam (variação −R$ 972,50 e −R$ 26,84).
- "A receber" caiu esses valores; finalizados 20 / abertos 4.
- Finalizar/reabrir testado no BOOK (só na cópia).
- `tsc` limpo.

### Investido fantasma no Tesouro do BTG (07/10)

Luiz: *"eu não investi 90k no LFT, por que esse valor?"*

**Causa:** em out/26 o BTG passou a mandar as 8 compras de Tesouro Selic (LFT) juntadas numa posição só. As compras antigas continuaram vindo com valor de mercado ZERO, mas com `amountOriginal` cheio, e o sync gravava esse investido. Resultado:
- LFT com R$ 90.417 + R$ 16.123 investidos para R$ 66,7 mil de mercado (certo: R$ 45.363 + R$ 8.109);
- NTN-B com R$ 60.042 (certo: R$ 29.585);
- "aportado em outubro" de +R$ 67.242, que não existiu.

O valor de mercado sempre esteve certo; o total do patrimônio não estava inflado.

**Código** (`pluggySync.ts`): valor de mercado ≤ 0 → investido 0 (título resgatado/trocado).

**Dados (prod, backup, removido depois):**
- 18 linhas zeradas: 14 de out/26, 3 de set/26 e a XP de jul/2019 (R$ 0,01).
- Nexoos set/2018 (R$ 6.000 investidos, valor zero) ficou de fora: pode ser um calote real da plataforma, aguarda o Luiz.

**Depois:** aportado set/26 = R$ 6.740,18 (antes R$ 7.402,21; os R$ 662 eram títulos zerados). Aportado out/26 = −R$ 16.282,71, que é real: resgate Sofisa de 01/10 (−R$ 9.369) + saldo da 99 que saiu (−R$ 6.543) + ajustes pequenos.

Também conferido: aporte de R$ 2.571,44 no Tesouro Selic (BTG) em set/26 aparece certo; resgate Sofisa de 01/10 aparece em outubro.

### "Investido por mês": sem conta corrente e com detalhe no hover (13/10)

Luiz perguntou se o "investido por mês" estava funcionando. A auditoria mês a mês por corretora mostrou que a conta estava certa (variação do investido, sem o mês de migração de cada corretora+tipo), mas que o saldo de conta corrente (99, Wise) entrava como aporte/resgate todo mês (out/26: −R$ 6.543 só da 99). Aprovado:
- **`wealth.ts`**: `investedByKey` ignora `security.type === "Conta Corrente"` (mesma regra de `positionMovers`). Vale para `investedByMonth`, `investedThisMonth`/`investedLastMonth` e "Aportado real".
- **`investedByMonth[].breakdown`**: variação por "Corretora · Tipo" no mês (≥ R$ 1, maior primeiro; positivo = aporte, negativo = resgate). O gráfico do Dashboard passa como `breakdowns` ao `SmoothLineChart`.
- **`SmoothLineChart`**: `signedValue()` escreve "−R$ 9.369,27", não "R$ -9.369,27".
- **Card "Investido por mês"** (Dashboard): valor negativo vira "Resgatado este mês (saiu mais do que entrou)". `MonthDelta` só entre dois meses positivos.

Série nova (prod): set/26 +R$ 2.687 (Tesouro +R$ 2.571); out/26 −R$ 9.742 (resgate Sofisa −R$ 9.369).

Em aberto, aguardando o Luiz: INCO +R$ 29.072 em ago/26 e −R$ 40.000 em fev/26; BTG Renda Fixa +R$ 24.795 em dez/25 e −R$ 24.795 em mar/26 (dados da planilha antiga).

### Excluir projeto sem histórico (13/10)

Luiz: *"por que não consigo excluir o projeto MAAC - MKT COLLATERALS?"* Não existia exclusão: a lixeira só cancelava, e projeto já cancelado (caso do MAAC: R$ 10.800, sem recebimento nem fornecedor) não tinha ação nenhuma.

- **`DELETE /projects/:id`**: só sem recebimento e sem pagamento a fornecedor; os outros recebem 409 ("só cancelado"), porque recebimento/pagamento viram Transaction (Orçamento, DAS). Custo de fornecedor combinado e nunca pago sai junto (`$transaction`).
- **Tela**: lixeira (vermelha) = excluir de vez, em qualquer status, com confirmação. Cancelar ganhou o ícone `Ban`, para nunca existirem duas ações com o mesmo ícone.

Verificado numa cópia do `dev.db`: com recebimento → 409; sem → excluído. `tsc` limpo.

### Receita por cliente do maior pro menor (16/10)

Luiz: *"nos box de receita por cliente, tanto no início quanto em projetos, ordene por valor do maior pro menor"*. `clientContractValue` (Projetos, "Ganhos totais por cliente") e `clientRevenue` (Início e relatório mensal) saem ordenados desc direto de `/projects-summary`. O `ClientPieChart` mantém a ordem recebida (fatias e legenda).

### Pizza com 14 cores, incluindo roxos e rosas (16/10)

Luiz: *"para os gráficos de pizza está repetindo muito as cores, aumente mais as opções. Adicione um roxo, rosa e suas variações. Visualmente estou me confundindo."* `ClientPieChart.PALETTE` passou de 8 cores (dois roxos e dois azuis quase iguais) para 14: azul, laranja, teal, roxo, rosa, âmbar, azul-céu, violeta escuro, rosa claro, teal escuro, lilás, framboesa, amarelo, cinza. A ordem alterna família, porque as fatias vêm do maior pro menor e cores vizinhas na lista são fatias vizinhas. Sem verde/vermelho (status). Vale para toda pizza do app (Projetos, Início, Orçamento, relatório). Regra no design-system.

### Conector do Claude + skill "command-os" (16/10)

Luiz: *"quero criar uma skill para conseguir falar com o Claude no iPhone, que veja minhas informações no Command OS e me traga dicas para melhorar minha economia, onde investir melhor, onde investir meus rendimentos."* Aprovado o plano: conector só de leitura, mesmo desenho do conector do toDo.

- **OAuth 2.1** (`services/oauth.ts`): discovery (`/.well-known/oauth-protected-resource`, `/.well-known/oauth-authorization-server`), registro dinâmico só para `claude.ai`/`claude.com`/`localhost`, código com PKCE S256, refresh rotativo, tokens só como hash SHA-256 (tabelas `OAuthClient`/`OAuthCode`/`OAuthToken`, migração `add_oauth_mcp_connector`). O consentimento usa a senha de 6 dígitos com o mesmo freio de tentativas do login; quem já está logado no app só clica "Permitir".
- **MCP** (`mcp/server.ts`, `POST /mcp` sem estado, `@modelcontextprotocol/sdk` + `zod`): 7 ferramentas só leitura (`resumo_financeiro`, `orcamento`, `gastos`, `parcelas`, `patrimonio`, `projetos`, `historico_mensal`). Chamam por dentro os endpoints da tela com uma sessão interna de uso único, então os números são os mesmos do app. Acesso por `MCP_TOKEN` (Claude Code) ou token OAuth (apps do Claude); o 401 aponta pro discovery.
- **Skill** `skill/SKILL.md` → `dist-skill/command-os-skill.zip`: papel de analista financeiro pessoal, sempre com dados reais. Roteiros de economia, reserva de emergência (6–12 meses de gasto, renda variável), carteira (concentração, liquidez, rentabilidade, dólar, ritmo da meta) e proventos. Limite explícito: não é consultor CVM e não manda comprar ativo específico; fala em classes e prós/contras.
- **Instalação e operação:** `docs/claude-connector.md`.

Verificado localmente (servidor completo contra `dev.db`):
- 401 sem token, apontando pro discovery;
- `initialize`/`tools/list`/`tools/call` das 7 ferramentas;
- fluxo OAuth inteiro: site estranho recusado, senha errada recusada, código → token → `/mcp` com 7 ferramentas, refresh rotativo (o antigo dá 400).

### Novo projeto: aviso de campo faltando + contrato em US$ sem R$ (22/10)

Luiz: *"por que não estou conseguindo adicionar um novo projeto?"* O backend criava normal (testado). O formulário voltava **em silêncio** quando faltava nome, início ou valor em R$ — comum em cliente estrangeiro, preenchendo só o US$.
- O Salvar agora diz o que falta ("Preencha: nome do projeto, início, valor do projeto.").
- Cliente estrangeiro: basta o valor em US$. Com R$ vazio, o app estima pelo câmbio de hoje (`/fx-rate`), já que o R$ de contrato em dólar é estimativa e vira o recebido real quando o projeto fecha (`projectClosure`). Campo renomeado "Valor estimado (R$)", placeholder "Vazio = câmbio de hoje".

### DAS deixa de virar gasto no Orçamento (23/10)

Luiz viu no gasto diário de 20/10 "o pagamento do meu imposto + o DAS". O DAS de out/26 (R$ 363,77) estava contado duas vezes:
- no lançamento automático criado ao registrar o DAS em Projetos (`POST /tax-payments`);
- dentro do Pix da 99 pro CNPJ (R$ 943,77 = Imposto R$ 693,77 [DAS 363,77 + INSS 330] + Contador R$ 250).

Luiz confirmou: *"eu sempre mando um Pix para o CNPJ, e nesse Pix vem o DAS, o INSS e os 250 do contador"*.
- **Código:** registrar DAS não cria mais Transaction. O `TaxPayment` continua alimentando Projetos (imposto pago, DAS real do mês). Transaction antiga já ligada a um DAS continua sendo atualizada numa correção. `getOrCreateTaxExpenseCategory` saiu (sem uso).
- **Dados (backup, removido depois):** apagado só o DAS automático de out/26. Imposto out/26: R$ 1.057,54 → R$ 693,77.
- Em aberto, aguardando o Luiz: o DAS automático de set/26 (R$ 225,02) ficou; o Pix de 21/09 (R$ 580) não tinha DAS dentro. Também aguarda: Pix pro CNPJ de 30/09 (R$ 740,83, Imposto) e os de fim de mês (jun–ago, ~R$ 720–735, sem categoria).

### Auditoria geral + reestruturação dos números (27/10)

Luiz, depois de mais um bug de parcela: *"você realmente precisa dar um check geral no sistema... não quero criar soluções que funcionem apenas para um caso, quero uma solução que funcione para o ambiente todo... não quero depois de 2 meses de uso falar pra você verificar os números novamente."* Decisões dele:
- **Cartão Caixa:** parcelas continuam manuais até acabarem de ser pagas.
- **Histórico da planilha:** fica como histórico de patrimônio, nunca entra em conta de mês atual.

**Auditoria (prod):**
- Lançamentos: ~todos Pluggy; manuais = boleto de contas, recebimentos.
- Parcelas: C6/BTG Pluggy + 105 manuais do Caixa.
- Patrimônio: histórico da planilha antes da Pluggy; INCO, Nomad e Wise manuais.
- Furos achados:
  - gasto calculado de jeitos diferentes por tela (Orçamento só com meta × gráfico diário com tudo);
  - parcelas remendadas a partir da "mais recente" (3 bugs em um mês);
  - fuso: servidor em UTC, gasto das 21h–24h caía no dia/mês seguinte;
  - parcelas sem categoria;
  - corretoras manuais desatualizadas.

**Princípios novos do sistema (valem pra todo código daqui pra frente):**
1. **Um livro-razão de gasto** (`services/ledger.ts`). Toda tela/endpoint que fala de gasto lê daqui:
   - `budget-summary` (total, categorias, diário, maior compra);
   - detalhe de categoria;
   - `upcoming-installments`;
   - revisão do mês;
   - relatório;
   - conector do Claude.

   Total = todo gasto, incluindo categoria sem meta (`hasTarget: false`, tag "sem meta") e sem categoria (linha "Sem categoria"). "Estourou" = só categoria com meta (`isOverBudget`). Aporte (categoria de investimento) nunca é gasto. Verificado em prod: total = soma das categorias = soma do diário, e detalhe = linha em 84/84 e 87/87 categorias.
2. **Parcelas da Pluggy por reconciliação** (`planInstallments` puro + `reconcileInstallments`). Código fixo `pluggy:p:<compra>:<n>` por compra+parcela; a cada sync o banco fica igual ao plano (cria, atualiza, apaga o que sobra), preservando nota e categoria. Outras regras:
   - mesma compra = descrição + cartão + total + compra a até 36h;
   - estorno não tem parcela;
   - parcela de mês futuro do banco não conta como "a mais recente";
   - trava contra resposta vazia da Pluggy.

   Duplicata é impossível por construção. Primeira execução: 0 criadas, 0 apagadas, 88 migradas pro código novo.
3. **Datas = dia do calendário brasileiro ao meio-dia UTC** (`services/dates.ts`).
   - Pluggy: `brCalendarDay`; dia da compra no Brasil pras parcelas.
   - Digitado: `parseCalendarInput`.
   - Migração `scripts/migrate-calendar-dates.ts` (prod e demo): 870 datas no padrão; 9 lançamentos desde set/26 voltaram pro dia certo (eram da noite), nenhum mudou de mês.
4. **Verificação de integridade diária** (`services/integrity.ts`). Roda depois do sync (log `[saúde dos dados]`), em `GET /api/data-health`, no painel "Saúde dos dados" (Configurações), no aviso do Início e na ferramenta `saude_dos_dados` do conector. Erros:
   - parcela contada 2x;
   - parcela manual repetindo Pluggy;
   - divisão que não fecha;
   - estorno contando como gasto;
   - recebimento sem entrada;
   - investimento zerado com investido;
   - data fora do padrão.

   Avisos:
   - manual parecido com Pluggy;
   - mesmo gasto repetido no dia;
   - sem categoria;
   - categoria-mãe;
   - corretora manual desatualizada;
   - banco sem sync há 2 dias.

   Só olha set/26 em diante. Estado atual: nenhum erro; avisos = Amazon Uptech sem categoria e Wise/INCO sem valor de outubro.
5. **Testes automáticos** (`backend/test`, `npm test`): 15 testes com os casos que já quebraram (fuso de 3h, milissegundos do BTG, estorno, parcela de mês futuro, compra terminada, dia 31, gasto da noite no último dia do mês).

### Saúde dos dados zerada: Uptech categorizada + regra das corretoras manuais (27/10)

- Amazon Uptech (12x R$ 144,83, "o vinil que comprei") → Moradia > Itens de Casa: 2 lançamentos + 10 parcelas.
- Luiz: *"a Wise e a INCO eu só devo atualizar no dia 1 de novembro"*. O aviso de corretora manual agora só aparece se, depois do dia 5, faltar o valor do mês que fechou (em outubro, ter o de setembro basta). Antes avisava em qualquer mês sem o valor do próprio mês.
- Resultado: saúde dos dados sem nenhum erro nem aviso.

### Saúde dos dados com botão que resolve (27/10)

Luiz, olhando o painel: *"mas e aí, o que eu faço com isso?!"*. Agora cada aviso diz como resolver e traz o botão ali mesmo:

| Aviso | Botão | O que faz |
|---|---|---|
| Data fora do padrão, estorno contando como gasto, parcela contada 2x, parcela digitada repetindo Pluggy, investimento zerado com investido, recebimento sem entrada | **Corrigir agora** | O app conserta sozinho, todos de uma vez (repete de 20 em 20 até zerar). |
| Gasto sem categoria, gasto em categoria-mãe | **Categorizar** (lista de subcategorias + Salvar) | Aplica na compra inteira: lançamentos e parcelas que ainda vêm (mesmo cartão + compra + valor). Reforça a regra do comerciante. |
| Corretora manual sem o valor do mês | **Atualizar valor** | Abre o mesmo popup de posições de Configurações. |
| Banco sem sincronizar | **Reconectar** | Rola até Conexões. |
| Gasto manual parecido com Pluggy, mesmo gasto repetido no dia | **Apagar o repetido** / **É assim mesmo** | Apagar pede confirmação. "É assim mesmo" esconde o item pra sempre (tabela `DataHealthIgnore`). |

Divisão que não fecha não tem "é assim mesmo": a soma tem que bater, o texto manda ajustar a divisão no Orçamento.

- **Backend**:
  - `HealthIssue` ganhou `action`, `total` e itens `{key, label, ref}`.
  - Endpoints `POST /api/data-health/fix/:issueId`, `/ignore` e `/categorize`. O conserto só age nos itens que o check acabou de apontar, nunca num id vindo do navegador.
  - `ensureReceiptTransaction` em `routes/projects.ts`.
  - O conector do Claude continua recebendo só o texto dos itens.
- **Front**:
  - `DataHealthPanel` com os botões.
  - O aviso do Início diz "Resolver".
  - Link com âncora em Configurações (`#saude-dos-dados`, `#conexoes`) agora rola até a seção.
- **Testado**: localmente, numa cópia antiga do banco com problemas de verdade e alguns criados de propósito.
  - Corrigir datas: 225 → 0 num clique.
  - Estorno virou transferência.
  - "É assim mesmo" escondeu o café repetido.
  - Categorizar tirou o item da lista.
  - Categoria-mãe e conserto inexistente são recusados.
  - Desktop e celular conferidos.
- **Deployado em produção** (mesmo dia):
  - Backup de `prod.db` e `demo.db`, depois `prisma migrate deploy` nos dois, generate, build e `pm2 restart`.
  - Backups apagados depois de confirmar 733/117 transações e o PIN intactos.
  - Saúde dos dados em produção segue zerada, então nenhum botão aparece até surgir um aviso.

### Nova categoria Moradia > Higiene e Limpeza (30/10)

Luiz: *"adicionar uma nova categoria em casa, Higiene e Limpeza. Precisa sair de mercado. E aí a compra da Amazon vai pra lá. 454"*.

- **Categoria criada**: Moradia > Higiene e Limpeza, essencial. "Casa" no app é Moradia.
- **Compras movidas**: as 6 compras da Amazon de outubro que estavam em Alimentação > Supermercado (08 e 13/10, R$ 453,51) foram pra nova categoria.
- **Supermercado em outubro**: caiu pra R$ 1.268,37. O total do mês não muda.
- **Regras de categorização**: as dos vendedores ABASTEKLI e SILVEIRAG agora vão pra Higiene e Limpeza. As genéricas "AMAZON MARKETPLACE" e "AMAZON BR" (que mandavam pra Supermercado) foram apagadas. Compra genérica da Amazon pode ser casa, whey ou limpeza, então ela chega sem categoria e a Saúde dos dados pede pra categorizar.
- **Meta**: nenhuma criada pra nova categoria. Ela aparece como "sem meta" até o Luiz definir uma.
- **Como foi feito**: direto no `prod.db`, com backup antes, apagado depois de conferir as 739 transações e a saúde dos dados sem avisos.

### Nova categoria Saúde > Plano Odontológico (03/11)

Luiz: *"além do plano de saúde, vamos criar o plano odontológico também"*.

- **Categoria criada**: Saúde > Plano Odontológico, essencial (igual ao Plano de Saúde).
- **Cobrança movida**: AMIL DENTAL de 30/10 (R$ 81,80) saiu de Plano de Saúde e foi pra nova categoria.
- **Regra de categorização**: a do AMIL DENTAL também foi movida. As próximas cobranças já chegam em Plano Odontológico.
- **Meta**: nenhuma. A categoria aparece como "sem meta" (a do Plano de Saúde também é R$ 0).
- **Como foi feito**: direto no `prod.db`, com backup antes, apagado depois de conferir as 750 transações e a saúde dos dados sem avisos.

### Euro (EUR) em projetos da gringa e na Wise (04/11)

Luiz: *"às vezes eu recebo em projetos da gringa em EUR. Adicione essa opção também. E adiciona a moeda na Wise"*.

- **Câmbio genérico** (`services/fx.ts`):
  - `getRateToBrl(USD|EUR)` e `getRateToBrlOnDate`, com cache e última cotação guardada por moeda (`FxRateCache`, par `EUR-BRL`).
  - `getUsdToBrlRate` continua existindo pros usos antigos.
  - **Fonte reserva**: open.er-api.com, pública, sem chave, atualiza 1x/dia. Entra quando a AwesomeAPI falha. No deploy, a AwesomeAPI estava dando 429 pro IP do droplet, e o euro não tinha cotação guardada pra cair nela.
  - `GET /api/fx-rate?currency=EUR` devolve `{currency, rate}`. Sem parâmetro continua USD, com `usdToBrl` no formato antigo.
- **Projetos**:
  - Projeto novo de cliente estrangeiro escolhe a "Moeda do contrato" (Dólar US$ / Euro €). O valor em R$ vazio é estimado pelo câmbio daquela moeda.
  - Progresso do contrato e recebimentos (bruto, tarifa, IOF) mostram o símbolo certo (`currencySymbol` em `lib/format.ts`).
  - O backend recusa moeda que não seja USD ou EUR.
- **Wise/Nomad (popup de posições)**:
  - A moeda aceita BRL, USD e EUR. EUR é convertido pela cotação do dia e grava `fxRateToBRL`.
  - Ao reabrir o popup, o valor volta em €. A regra de aporte em moeda estrangeira (converter só a diferença) vale igual pro euro.
  - **Saldo em euro**: é uma linha nova no popup, com moeda EUR e nome diferente do "Conta Corrente" em dólar (ex: "Conta Corrente EUR").
- **Sync da Pluggy**: também converte EUR. Antes gravava sem converter.
- **Aporte manual** (`ContributionModal`): continua só BRL/USD. Não foi pedido.
- **Testado**:
  - Local, num banco de cópia: € 1.000 na Wise gravou R$ 6.163,20 e voltou € 1.000 no popup.
  - Projeto em EUR criado; moeda inválida recusada; formulário conferido no navegador.
- **Deployado** (sem migration): build + `pm2 restart` em prod e demo. Cotação de EUR conferida no servidor.

### Compra parcelada como uma coisa só (05/11)

Luiz, depois de 18 parcelas aparecerem "sem categoria" no sync de 04/11: *"parece um remendo... pq isso aconteceu?"*. Ele tinha mudado o vencimento do C6, e o banco passou a lançar a parcela N um a dois meses depois do mês dela. Isso expôs dois furos de desenho:

- **A categoria morava em cada linha.** A parcela prevista e a lançada eram linhas separadas, cada uma com a sua categoria. Quando a lançada chegava, ela não sabia o que o Luiz tinha escolhido na prevista.
  - Primeiro conserto, no mesmo dia: a parcela nova procurava uma parcela parecida (mesma loja e valor) e copiava a categoria. Funcionava, mas era um remendo.
- **A parcela prevista era apagada por idade.** A regra era "nunca planeja parcela antes do mês passado". Com o C6 atrasando, a prevista de setembro sumia em novembro antes da lançada chegar. Setembro foi de R$ 24.782 pra R$ 21.059 e voltou.

**A solução:**

- **A compra virou um registro** (`Purchase`, migration `20261105131051_add_purchase_and_month_total`):
  - O id é `p:<código>` pra compra da Pluggy (o mesmo código das parcelas previstas desde 27/10) e `m:<código>` pra compra digitada (cartão Caixa, planilha).
  - Toda parcela, lançada (`Transaction.purchaseId`) ou prevista (`UpcomingInstallment.purchaseId`), aponta pra compra dela.
  - A categoria e a nota moram na compra. `services/purchases.ts` é o único lugar que grava categoria/nota de parcela: categorizar ou anotar qualquer parcela (Orçamento, Revisar parcelas, Saúde dos dados) grava na compra e em todas as parcelas dela.
  - O sync liga a parcela nova à compra e já dá a categoria/nota da compra. Isso acontece no `reconcileInstallments`, logo depois de gravar os lançamentos.
  - Saiu o "procura uma parcela parecida" (`inheritFromPurchase`) e o script de uma vez que o aplicou.
- **A parcela prevista só sai quando a lançada daquela mesma parcela existe**, nesta resposta da Pluggy ou já no banco:
  - Sem corte por idade. O único piso é set/2026.
  - A prevista cai no mesmo dia que a lançada vai ter (dia da compra no mês da parcela), então a troca de uma pela outra não mexe no total de mês nenhum.
  - Compra que não veio numa resposta da Pluggy nunca perde parcela por isso.
- **3 regras novas na Saúde dos dados**:
  - "Parcela com categoria diferente da compra" (erro, Corrigir agora): usa a da compra em todas.
  - "Mês fechado mudou de valor" (aviso):
    - O total de cada mês fica guardado no dia 10 do mês seguinte (`MonthTotal`, também por categoria).
    - Se mudar mais de R$ 1, avisa com o antes e o depois e as categorias que mudaram.
    - "É assim mesmo" guarda o valor novo como o fechado.
  - "Parcela que o banco ainda não lançou" (aviso, 75+ dias depois do mês dela): ela continua contando no mês dela, o aviso é só pra saber.
- **Testes** (`test/installments.test.ts` + `test/purchase-lag.integration.test.ts`, num banco SQLite de teste):
  - Reproduzem mês a mês o atraso do C6: setembro não muda de valor, a lançada chega com a categoria e a nota da compra, nada some quando a Pluggy manda a lista incompleta, e o aviso de mês fechado funciona.
  - Com o corte por idade antigo de volta, 3 deles falham.
- **Migração dos dados**: `scripts/link-purchases.ts` cria as compras que já existem e liga as parcelas a elas. Roda o mesmo caminho do sync. Sem `--apply` só simula e mostra os totais de set/out/nov antes e depois.

### INCO fora do Command OS (10/11)

Luiz: *"vamos remover o investimento da INCO... eu emprestei o dinheiro e a ideia é que eles me devolvam, logo o valor vai diminuir, então não faz sentido"*.

- **Corretora INCO arquivada**: é a mesma ação do "excluir" em Configurações (`archivedAt`).
  - Ela sai do Patrimônio em todos os meses, inclusive o histórico. Também sai dos aportes, da meta do primeiro milhão e do aviso "corretora manual sem o valor do mês passado".
  - Nada foi apagado: as posições continuam no banco, e desarquivar traz tudo de volta.
- **Números depois**:
  - Patrimônio de nov/26: R$ 660.904,41 → R$ 625.420,17 (−R$ 35.484,24, as 7 posições da INCO).
  - Aportes do ano: saem o +R$ 29.072 de ago/26 e o −R$ 40.000 de fev/26.
  - Projeção do primeiro milhão: set/2030 → mar/2031.
- **Daqui pra frente**: o dinheiro que a INCO devolver entra no patrimônio quando cair na conta.
- Direto no `prod.db`, com backup antes, apagado depois de conferir o total.

### Primeiro milhão: aporte planejado é do ano, desde setembro (10/11)

Luiz: *"o aporte planejado... não pode ir diminuindo né?! pq agora está 15k"* e *"se a gente começou em setembro o aporte deveria ser de setembro... esse valor é anual"*.

- **Antes**: a linha do ano corrente mostrava só o que faltava do mês atual até dezembro. Ela encolhia todo mês: R$ 30 mil em setembro, R$ 22,5 mil em outubro, R$ 15 mil em novembro. E o "Aportado real" contava desde janeiro, antes do Command OS existir.
- **Agora** (`services/wealthProjection.ts`, `PLAN_START` = set/2026):
  - "Aporte planejado" é o do ano: aporte mensal × os meses do plano naquele ano.
    - 2026: set a dez = R$ 30.000.
    - 2027 em diante: R$ 90.000 por ano.
    - O último ano vai só até o mês em que bate a meta.
  - A tabela mostra o período quando o ano não é cheio (ex.: "2026 (set–dez)").
  - "Aportado real" de 2026 conta de setembro em diante: R$ 16.542,17 em nov/26.
  - O % compara o real com o planejado até o mês consultado (`plannedSoFar`): R$ 22.500 em nov/26, 74%.
- **A projeção em si não mudou**: ela continua partindo do saldo de hoje, então a data do milhão é a mesma.
- **Teste**: `test/wealthProjection.test.ts` confere que a linha de 2026 dá o mesmo valor em outubro e em novembro.

### Texto genérico do cartão nunca vira regra de categoria (13/11)

Luiz: *"pq vc colocou Compra a vista sem juros como mercado?"*.

- **Causa**: o C6 manda a compra de alguns lojistas sem o nome da loja: "Compra a Vista sem Juros MasterCard", "Parcela de compra lojista MasterCard" ou "MASTERCARD".
  - O app aprende uma regra (`CategorizationRule`) com o texto da compra toda vez que o Luiz categoriza.
  - Esse texto genérico virou regra: uma compra foi pra Supermercado, outra pra Adobe. A partir daí, toda compra desse tipo caía em Supermercado.
  - Na revisão, essas compras ainda vinham agrupadas como se fossem do mesmo lojista.
- **Correção** (`services/categorization.ts`, `isGenericDescription`):
  - Texto genérico nunca vira regra (`reinforceRule`), nunca recebe sugestão (`suggestCategory`) e nunca casa com regra antiga.
  - Na revisão de "sem categoria", cada compra genérica fica no seu próprio grupo.
  - Compra parcelada não muda: a categoria vem da compra (`Purchase`).
- **Dados**: apagadas as 5 regras com texto genérico. As 6 compras "Compra a Vista sem Juros MasterCard" de novembro (R$ 141,57) voltaram pra "sem categoria", pro Luiz categorizar uma a uma. Feito com backup antes, apagado depois de conferir.
- **Teste**: `test/categorization.test.ts`.

### Projetos: os do ano escolhido — começados ou recebidos nele (13/11)

Luiz: *"tem que mostrar apenas os projetos de 2026, não 2025. O sistema usa como base o ano"*.

- A lista de projetos (`pages/Projetos.tsx`) mostra no ano do seletor de mês/ano os projetos que **começaram nele OU receberam dinheiro nele**. No ano atual, projeto em andamento com saldo a receber também aparece. Projeto de anos anteriores já pago antes não aparece.
- Correção no mesmo dia. Luiz: *"se o projeto foi RECEBIDO em 2026, faz sentido manter e mostrar ele"*. A primeira versão filtrava só pelo início e escondia os projetos de 2025 pagos em 2026 (UX, UI, Rental Nov/Dez, Enxoval). Eles continuavam somando em "Recebido em 2026", o que não fechava. Nada foi apagado do banco.
- `GET /projects` devolve `receiptYears` (anos com recebimento) para o filtro.
- O "Recebido em {ano}" e os demais números continuam contando pelo mês em que o dinheiro entrou.

### Investimentos: aporte por movimentação real, taxa com indexador e 3 avisos novos (17/11)

Pedido do Luiz (5 pontos): o aporte de Tesouro do BTG apareceu com sinal trocado em nov/26, os CDBs do Sofisa vinham com taxa 0, o aporte deveria vir das movimentações reais, o Orçamento do conector mostrava a categoria com 2 níveis em vez de 3, e a Saúde dos dados precisava de 3 regras novas.

**1. "Resgate" de R$2.824 no BTG que não existiu.**
- **Causa:** o BTG recalculou o "valor aplicado" (`amountOriginal` da Pluggy) de dois títulos com a MESMA quantidade. O Tesouro Selic 2029 (2,93 títulos) foi de 45.711,69 para 44.236,35. O IPCA+ 2040 (19,3 títulos) foi de 30.934,23 para 29.585,55. Juntos dão −2.824,02, o "resgate" que aparecia.
- **Correção:** com quantidade igual à do mês anterior, o investido não muda (`pluggySync.ts`). Só compra ou venda move o investido.
- **A aplicação de 13/11** foi de LFT 2031: "Compra de Tesouro Direto: LFT 01/03/2031", −2.829,57, debitada da conta do BTG em 16/11. A Pluggy ainda não tinha atualizado a posição, então entrou à mão (`scripts/add-movement.ts`, `source: "manual"`). Ela some sozinha quando a da Pluggy chegar: mesmo ativo e tipo, valor até 1%/R$5 de diferença, até 7 dias de distância.
- **Outubro:** a renda fixa do BTG rendeu +R$436 (mercado +5.441 − aplicações 5.005,40). O rendimento negativo vinha de dois descompassos de data:
  - O CDB de R$20 mil do Sofisa foi comprado em 30/10, mas a última foto de outubro foi tirada antes. O aporte caía em outubro e o valor só aparecia em novembro.
  - O mesmo acontecia com a aplicação de novembro, que ainda não aparece no valor do título.

**2. CDB do Sofisa "sem taxa".** A Pluggy manda `fixedAnnualRate: 0` com a taxa em `rate: 105` + `rateType: "CDI"`.
- `Security` ganhou `rate` e `rateType`. O texto da taxa (`rateLabel`) fica: "105% do CDI", "Selic + 0,11% a.a.", "IPCA + 7,3% a.a.", "15,3% a.a.". Bond manual da Nomad usa o cupom do nome.
- O investido do Sofisa confere com o extrato. O "aporte de R$25.148,54 em novembro" era o CDB de R$20 mil de 30/10 mais o de R$5.148,53 de 09/11; na data certa, os R$20 mil são de outubro. Em novembro também entrou um CDB de R$6.379,88 em 13/11.

**3. Aporte pela movimentação real** (`InvestmentMovement`, `services/investmentFlows.ts`).
- **Fonte:** cada aplicação ou resgate vem do extrato da posição na Pluggy (`GET /investments/{id}/transactions`, BUY/SELL), com data, ativo, valor e tipo. O sync grava em toda posição que teve valor desde set/26.
- **Aporte do mês** de Renda Fixa e Fundo de corretora conectada, a partir de set/26, = soma das movimentações pela DATA delas. O resto continua com a variação do investido: manual, on-chain, e Ação/FII. Ali o investido só muda com aporte lançado à mão.
- **Rendimento do mês** = valor final − valor inicial − aportes que JÁ aparecem no valor.
  - Uma movimentação entra no rendimento do primeiro mês cuja foto da posição já a mostra.
  - `PositionSnapshot.syncedAt` (novo) diz quando a foto foi tirada. Foto antes da movimentação → conta no mês seguinte.
  - Lançada à mão fica fora do rendimento até a da Pluggy chegar.
- **Onde aparece:** `investedByMonth[].returnValue` e `movementsThisMonth` no `/wealth-overview`, e no conector (`patrimonio`: `movimentacoes_do_mes`, `aportes_por_mes[].rendimento`). O retorno médio da projeção do 1º milhão usa o mesmo aporte.
- **Ação/FII ficaram de fora de propósito.** O extrato de ações da Pluggy traz evento societário como compra/venda (direitos de subscrição AXIA15–21, restituição de capital AXIA21). E ação alugada some da posição sem venda: VBBR3 está no BTC ("TAXA REMUNERAÇÃO - BTC VBBR3") e sumiu em nov/26 junto com GGBR4. Na regra antiga, isso aparece como "resgate" de R$7.448 em BTG · Ação.

**4. Orçamento no conector com o caminho inteiro.** `/budget-summary` devolve `path` ("Esportes > Corrida > Equipamentos"). `parentName` é só a raiz, para o agrupamento. O conector usa `path`; antes saía "Esportes > Equipamentos" três vezes.

**5. Saúde dos dados — 3 avisos** (botão "É assim mesmo"):
- **17 `investido-caiu-sem-resgate`:** quantidade igual, investido menor e nenhum resgate no mês.
- **18 `renda-fixa-sem-taxa`:** título vivo sem taxa conhecida.
- **19 `rendimento-negativo-pos-fixado`:** Selic/CDI rendendo menos de −0,1% e menos de −R$1 no mês, usando o aporte que já aparece no valor.

**Achado que ficou como aviso:** o ETF AOK da Nomad teve o investido caindo de 26.458,13 para 26.218,17 em out/26 sem resgate lançado.

**Sync diário dos investimentos.** Pedido do Luiz: *"ative"*.
- `startInvestmentSyncScheduler` roda todo dia às 21:00 UTC (18:00 de Brasília) em toda corretora conectada (Pluggy) e carteira on-chain. Antes, só no botão Sincronizar.
- **Por que o horário fixo:** a Pluggy atualiza os itens entre ~13h e 16h de Brasília. Às 18h ainda é o mesmo dia em UTC e no Brasil, então a foto do último dia do mês cai no mês certo e vira o "valor final" do rendimento.
- O sync de cartão continua no ciclo próprio, 24h depois da subida do servidor. Corretora manual continua sendo digitada no dia 1. O demo só tem corretora manual, então lá não faz nada.

**Testes:** `test/investmentFlows.test.ts`. **Conferência:** `scripts/check-investments.ts [--sync]` imprime aporte, rendimento, movimentações e os avisos.

### Nome do lojista que chega com a compra ainda pendente (19/11)

Luiz: *"está vindo muitas compras escrito mastercard. tem certeza que você está trazendo elas certo?"* Não estava.

- **O que acontece:** o C6 manda a compra no primeiro dia como "Compra a Vista sem Juros MasterCard" ou "MASTERCARD". Um ou dois dias depois, a MESMA transação na Pluggy (mesmo id, ainda `PENDING`) passa a vir com o lojista: "ACAI*BESSA JOAO PESSOA", "UBER *TRIP", "CANTINHO REGIONAL", "MERCADINHO LACANTO".
- **O erro:** o sync só revisitava a descrição na virada pendente → confirmada. Em nov/26, 7 compras ficaram presas no nome genérico. A explicação dada em 16/11 ("só resta esperar o banco confirmar") estava errada.
- **Correção** (`pluggyTransactionSync.ts`): transação ainda pendente cuja descrição mudou na Pluggy ganha a descrição nova a cada sync. Categoria e nota que o Luiz já deu ficam como estão; sem categoria, tenta a regra do lojista.
- O log do scheduler passou a contar "N com o nome do lojista atualizado".
- **Categoria do palpite (19/11, Luiz: "isso não pode mais se repetir").** 3 corridas de Uber chegaram sem nome e ficaram em Supermercado e Farmácia; quando o nome real chegou, a categoria errada ficou. Regra nova (`categoryAfterRename`): se o nome ERA genérico e o novo não é, e existe regra pro lojista real, vale a regra (ex: UBER → Transporte › Uber, 99). Sem regra, fica a que estava. Compra parcelada fica de fora (a categoria é da compra inteira). Nome que já era real nunca perde a categoria dada pelo Luiz.
- **Nome cortado casa com a regra (`ruleMatches`).** A compra pendente chega com o nome curto ("UBER UBER *TRIP HELP.U"), e a regra foi aprendida com o nome completo de uma confirmada ("… SAO PAULO BRA"). Antes só casava se a descrição CONTIVESSE o padrão; agora também casa se a descrição for o começo do padrão (10+ letras; espaços repetidos contam como um). Conferido nas 339 descrições de produção: só esse caso muda.
- Dados corrigidos à mão: as 4 corridas de nov/26 (10,97 · 7,88 · 3,99 · 28,60) foram para Transporte › Uber, 99.

### Rendimento que fecha, ação que some, Farmácia, projeção, livre hoje e média de 12 meses (20/11)

Pedido do Luiz em 6 itens ("opah, temos umas novas melhorias aqui").

**1. Rendimento da carteira** (`routes/wealth.ts`). Luiz: *"rendimento = total − total anterior − aporte líquido"*; corretora ou posição nova entra como saldo inicial.
- `monthFlow` devolve `{ total, initial, breakdown }`. Chave corretora+tipo no seu primeiro mês com valor (ou no mês em que a automação começa) vira **saldo inicial**, não aporte nem rendimento.
- **Em trânsito:** dinheiro que saiu num mês e só aparece na posição no mês seguinte (ex.: CDB comprado em 30/10) conta no mês da compra. Decisão do Luiz: "contar no mês da compra". Entra no total, na alocação ("Em trânsito") e na evolução.
- Conta corrente fica fora do cálculo (decisão do Luiz). Identidade fechada mês a mês: carteira fim − carteira início = aporte + saldo inicial + rendimento.
- **Por que os 19.225,58 do exemplo não batiam:** eram os 20 mil em trânsito (CDB de 30/10 que só apareceu em novembro) mais as ações que sumiram da BTG. Com os dois corrigidos, nov/26 em cópia de produção: carteira sem conta corrente 616.465,43 → 628.413,40, aporte 14.471,54, rendimento −2.523,57. Fecha. Outubro e setembro também fecham.
- Card "Investido por mês": "Rendimento do mês ±R$ X · carteira sem conta corrente R$ A → R$ B". MCP `patrimonio`: `rendimento_do_mes`, `saldo_inicial` por mês e carteira início e fim.

**2. −R$ 13.135 em BTG · Ação.** Não era a troca AXIA: troca de nome chega como SELL "TROCA DE NOME" e a soma por corretora+tipo se anula. O que houve: DIRR3 (501 cotas), VBBR3 (233) e GGBR4 (137) **sumiram da Pluggy sem venda**, provavelmente por empréstimo de ações.
- `pluggySync.ts`: ação ou FII que volta com valor 0, tinha cotas no mês anterior e não teve SELL desde então mantém o último valor, cotas e investido, com `PositionSnapshot.carriedForward = true`. Decisão do Luiz: "manter na carteira".
- Saúde dos dados, check 20 `acao-mantida-sem-dado`: "Ação sumiu da corretora sem venda", com ticker, cotas e último valor.

**3. Categoria errada em Farmácia** (Outback, dois "99 RIDE", Derby Lanches em out/26).
- **Causa:** chegaram pendentes como "MASTERCARD" quando ainda existia a regra genérica "MASTERCARD → Farmácia" (apagada em 13/11). O log do sync de 07/10 diz "4 nova(s), 4 categorizada(s)". Quando o nome real chegou, a categoria errada ficou. É o mesmo bug das Ubers, já fechado por `categoryAfterRename` e pela trava de regra genérica.
- Regras novas em produção: "99 RIDE" e "99 L2L" → Uber, 99; Outback → Restaurante; "LANCHES" → Lanches. Seis lançamentos foram corrigidos e Farmácia de out/26 ficou em R$ 210,07.
- `ruleMatches`: padrão com menos de 4 letras nunca casa. Empate de confiança vai para o padrão mais longo (mais específico), então "MANUS LANCHES" continua em Supermercado.

**4. Gasto projetado do mês** (`/budget-summary`). Luiz: *"projetado = gasto já lançado + contas fixas com meta que ainda não foram lançadas no mês"*.
- Conta fixa ainda não lançada = categoria com meta e nada gasto nela. Só no mês corrente pelo calendário brasileiro.
- Card do Orçamento: "Fecha em ~R$ X (R$ Y acima/abaixo do planejado)"; o tooltip lista as contas que faltam. MCP `resumo_financeiro`: `gasto_projetado_do_mes`, `projetado_menos_planejado`, `contas_com_meta_ainda_nao_lancadas`.
- Nov/26 em 20/11: 20.814,78 + 3.304,67 = ~24.119, R$ 1.922 acima do planejado.

**5. Livre para gastar hoje** (`services/dailyAllowance.ts`, testes em `test/dailyAllowance.test.ts`). Luiz: *"(meta diária × dias do mês − gasto variável até ontem − parcelas variáveis que ainda vão cair no mês) ÷ dias que faltam, contando hoje"*.
- `Category.countsForDailyGoal` (padrão: conta) vale para a árvore: mãe fora tira as filhas junto. Em Configurações → Categorias, a pílula "Conta na meta diária / Fora da meta diária" liga e desliga.
- Seed em produção (fora): Moradia > Aluguel, Luz, Água, Gás, Internet, Telefonia, Seguro Residência; Outros > Usina Solar.
- A meta diária (gráfico, calendário, "dias abaixo da meta") passou a ver só gasto variável. Parcela entra **diluída pelo mês inteiro**, então o dia em que cai não fica vermelho. `dailyDays[].amount` = variável do dia + parcelas do mês ÷ dias do mês; `fullAmount` = tudo; `variable` = só o variável lançado (é por ele que se acha o "último dia com gasto").
- Negativo aparece como "passou R$ X". Teste: mês de 30 dias, parcela de R$ 80, meta de R$ 150 → R$ 147,33.
- **Achado:** em nov/26 as parcelas variáveis somam R$ 6.768,87 (passagem TAP, bike, itens de casa, móveis, Dell, hospedagem…). Diluídas, dão R$ 225,63 por dia, acima da meta de R$ 150, então todo dia fica acima.

**6. Média de renda** (`/projects-summary`). Luiz: *"soma dos últimos 12 meses ÷ 12, sempre"*.
- `avgMonthlyLast12` e `last12MissingMonths` (meses antes do primeiro recebimento, hoje dez/2025).
- Cards: "Média dos últimos 12 meses · dez/2025 sem dado". MCP: `media_mensal_12_meses`, `meses_sem_dado_na_media`.

### Livro de custo de Ação/FII: preço médio do BTG + movimentações (25/11)

Luiz: *"Use o preço médio do BTG como base para TODAS as ações e FIIs... o investido passa a ser calculado pelas movimentações: soma as compras e desconta as vendas pelo custo médio das cotas vendidas. A Pluggy fica responsável só por quantidade, preço atual e saldo."*

**Diagnóstico que levou a isso** (24–25/11, só leitura na API da Pluggy e no banco):
- A Pluggy não manda custo de ação nem de FII: `amountOriginal` e `amountProfit` vêm `null`, e não existe campo de preço médio. Ela manda quantidade, preço (`value`), saldo (`balance` = `amount`), `status` e datas.
- Origem do investido em 25/11:
  - 21 posições vêm da planilha "PLANEJAMENTO - PESSOAL.xlsx", copiada uma vez em 25/08 e nunca mais alterada. Inclui DIRR3, VBBR3 e GGBR4.
  - AXIA3, AXIA7, CPLE3, AXIA19 e AXIA21 usam o valor de mercado do dia em que apareceram.
  - Nenhuma vem da Pluggy nem de movimentação.
- O código não lê a planilha (não há leitura de .xlsx). O histórico até jul/26 (linhas `MANUAL:BTG:*`) também foi copiado dela.
- **Os −R$ 13.135,38 de nov/26:** DIRR3, VBBR3 e GGBR4 estão alugadas (BTC; o extrato do banco mostra "IR - BTC DIRR3") e vieram com quantidade 0 / `TOTAL_WITHDRAWAL` uns dias de novembro. A regra "valor 0 → investido 0" gravou 0 na foto do mês. Quando voltaram em 24/11, o sync herdou esse 0 da própria foto do mês.

**O que mudou:**
- `CostEntry` (tabela nova) guarda só a **base** (cotas × preço médio do BTG numa data) e **ajustes**. Compra e venda vêm do extrato (`InvestmentMovement`). Nada é apagado: desfazer = `revertedAt`.
- `services/costLedger.ts` → `computeCost`:
  - investido = base + compras depois dela − custo médio das cotas vendidas + ajustes;
  - movimento sem quantidade (troca de classe, bonificação, direito de subscrição) não mexe no custo e fica em `unresolved`;
  - `recomputeSnapshotsFromLedger` regrava as fotos mensais a partir da base.
  - Testes em `test/costLedger.test.ts`.
- `pluggySync.ts`:
  - Ação/FII com base usa o livro de custo;
  - sem base, com cotas na mão, herda da última foto com investido > 0 (nunca o zero do próprio mês).
- `scripts/apply-cost-base.ts lista.json [--desde 2026-08-01] [--apply]`: carrega a lista do Luiz. Sem `--apply`, só simula.
  - Base desde 01/08/2026 (início da Pluggy) porque, de ago/26 até hoje, o extrato não tem compra nem venda real de Ação/FII, só eventos da AXIA.
  - Ago/26 é o mês de "saldo inicial", então a troca de base não vira aporte.
- Saúde dos dados, 2 avisos novos:
  - **`investido-zerado-com-cotas`** (erro): cotas e valor de mercado com investido 0;
  - **`ajuste-sem-transacao`** (aviso): investido andou ≥ R$ 1.000 no mês sem aplicação, resgate, aporte nem lançamento no livro.

**Conferido em cópia de produção** (só DIRR3, VBBR3 e GGBR4 com o preço médio do BTG): nov/26 aporte R$ 1.336,16 → **R$ 14.471,54**; out/26 igual. VBBR3 passa de 4.951,74 (planilha) para 5.072,41 (BTG).

**AXIA19 e AXIA21 com custo zero (25/11, dado, sem código).** Luiz: *"AXIA19 e AXIA21: custo zero, igual aos direitos (ALZR12, KNCR12). O preço médio da AXIA3 e da AXIA7 já vem do BTG e já carrega o custo da família inteira; não mover custo para a AXIA7. Tratar como evento sem dinheiro."*
- Base no livro de custo: 3 cotas × R$ 0 para cada uma (`apply-cost-base.ts`, desde 01/08/2026). As fotos de out e nov passaram de 178,44 / 176,16 para 0.
- O aviso `investido-zerado-com-cotas` das duas foi marcado "É assim mesmo" (`DataHealthIgnore`), como o de ALZR12/KNCR12.
- Efeito: out/26 aporte 15.276,48 → **14.921,88** (BTG · Ação 354,60 → 0); rendimento −9.079,06 → **−8.724,46**. Nov/26 igual (14.471,54 / −5.190,06).

**Patrimônio de out/26 R$ 607.180,33 → R$ 627.180,33 (25/11, explicação).** Não é dado novo: desde o deploy de 24/11 (regra "em trânsito"), o total de out/26 soma o CDB Sofisa de R$ 20.000 aplicado em 30/10, que a foto de outubro ainda não mostrava (aparece na de novembro com 20.160,58). Fotos de out = 607.081,73, mais Wise carregada de set = 98,60, mais 20.000 em trânsito. O rendimento de out e de nov não muda com isso: antes os 20 mil eram descontados do rendimento de nov, agora entram no início de nov.

### Dólar de fechamento do mês pra Nomad e Wise (25/11)

Luiz: *"usar o dólar de fechamento de cada mês para NOMAD e Wise, e no mês corrente, o dólar do dia."*

**Achado:**
- A foto de out/26 da Nomad estava com o dólar a 5,0906, uma cotação velha guardada de quando a API falhou. Em 30/10 ele estava a 5,4397.
- Outubro saiu R$ 2.642 menor, e esse pedaço do câmbio caiu como "rendimento" em novembro.
- A Wise de nov também estava em 5,0906.

**Regra** (`services/foreignFx.ts`), pra toda foto de corretora manual em moeda estrangeira a partir de set/2026:
- mês fechado: cotação do último dia útil do mês (AwesomeAPI histórica), guardada em `FxRateCache` como `USD-BRL@2026-10`; uma vez achada, não muda mais;
- mês corrente: cotação do dia, só se a API respondeu de verdade nas últimas 36 h (a reserva velha não entra);
- sem cotação confiável, a foto fica como está e o log diz qual ficou.

O que muda e o que não muda:
- Muda só o valor de mercado (e o preço unitário). O investido em R$ é custo e não é recotado, então o aporte de nenhum mês muda.
- O agendador roda isso todo dia junto com o sync de investimentos (21:00 UTC). `scripts/refresh-foreign-fx.ts [--desde 2026-09] [--apply]` mostra o antes → depois.

**`PositionSnapshot.investedOriginal`** (coluna nova): investido na moeda original.
- Antes, a tela "Atualizar posições" deduzia o investido em dólar como R$ ÷ cotação da foto. Com a cotação mudando, a próxima atualização veria um aporte em dólar que não existiu.
- A migração preenche a coluna com essa mesma conta, antes de qualquer recotação.
- `brokers.ts` (tela e gravação) e `contributions.ts` (Registrar aporte em USD) passam a usá-la.

**Conferido em cópia de produção (25/11):**

| | set/26 | out/26 | nov/26 (dólar de 24/11) |
|---|---|---|---|
| Cotação | 5,0736 → 5,1840 | 5,0906 → 5,4397 | 5,8098 / Wise 5,0906 → 5,9053 |
| Nomad + Wise | +862,42 | +2.642,17 | +1.822,07 |
| Total | 617.263,01 → 618.125,43 | 627.180,33 → 629.824,31 | 638.569,68 → 640.391,75 |
| Rendimento | 20.145,74 → 21.006,35 | −8.724,46 → −6.942,90 | −5.190,06 → −7.111,99 |
| Aporte | igual | igual | igual |

**Em produção (25/11):**
- Do droplet, a cotação histórica da AwesomeAPI não respondeu, e o script deixou set e out como estavam.
- Os fechamentos de 30/09 (5,1840) e 30/10 (5,4397) foram buscados na mesma API, de outra máquina, e gravados em `FxRateCache`; depois o script rodou de novo.
- Resultado: out/26 = R$ 629.824,31.
- Risco: se a API continuar bloqueando o droplet, o fechamento de cada mês fica com a última cotação do dia que o agendador pegou (perto do fechamento) até a histórica responder. Resolvido logo abaixo com a PTAX.

**PTAX de venda como fonte do fechamento (25/11).** Luiz: *"Use a PTAX de venda do Banco Central como fonte principal para o fechamento do mês, e a API atual como reserva. Se as duas falharem, avise na saúde dos dados em vez de fechar com cotação de outro dia."*

`foreignFx.closingRate` (o fechamento de um mês fechado), em ordem:
1. PTAX de venda já guardada;
2. PTAX de venda do Banco Central (`fx.getPtaxClosingOfMonth`: API Olinda, boletim "Fechamento" do último dia útil do mês). Responde do droplet; a AwesomeAPI histórica dá 429 lá;
3. AwesomeAPI, como reserva, só se ainda não houver fechamento guardado;
4. nenhuma das duas respondeu: a foto não é recotada.

Detalhes:
- Um fechamento guardado que não veio da PTAX é tentado de novo na PTAX a cada rodada, e só é trocado se ela responder.
- `FxRateCache.source` (coluna nova) guarda de onde veio: `ptax_venda` | `awesomeapi` | `manual`.
- O mês corrente continua com o dólar do dia (AwesomeAPI ao vivo).
- Saúde dos dados, aviso novo **`cotacao-fechamento-pendente`**: foto de mês fechado da Nomad/Wise sem dólar de fechamento. Não tem botão; some sozinho quando uma fonte responder.

**Conferido em cópia de produção:**

| | Cotação | Valor |
|---|---|---|
| set/26 | 5,1840 → **5,1809** (PTAX) | −24,23 |
| out/26 | 5,4397 → **5,4212** (PTAX) | −140,02 |

Sem fechamento guardado, o aviso aparece em todas as posições do mês.

### Conector MCP, fase 1: ferramentas de detalhe com origem e data (25/11)

Luiz: *"Ampliar o conector MCP do Command OS para TODAS as áreas... Todo número mostra a ORIGEM e a data da última alteração."* A fase 1 é só leitura. A escrita (fase 2) fica pra depois: aprovação no app, log do valor antigo e novo com o motivo, e opção de desfazer.

**Ferramentas novas** (`backend/src/mcp/detailTools.ts`):

| Área | Ferramenta | O que traz |
|---|---|---|
| Orçamento | `lancamentos_detalhe` | Cada lançamento do mês: categoria/divisão, conta, parcela, nota, pendente, origem (Pluggy/digitado), criado/alterado em |
| Parcelas | `parcelas_detalhe` | Cada compra parcelada: lançadas, que faltam (data e valor), quando termina, origem |
| Patrimônio | `posicoes_detalhe` | Cada posição: qtd, preço, mercado, investido, câmbio com a fonte (PTAX de dd/mm, dólar do dia), origem do mercado (sync da Pluggy com data, digitado, on-chain, repetida) e do investido (livro de custo com data da base, valor aplicado da corretora, digitado) |
| Patrimônio | `ajustes_do_mes` | Por ativo: investido antes → depois, movimentações, livro de custo e se está explicado ou é **ajuste sem transação** |
| Patrimônio | `pluggy_bruto` | O que a Pluggy manda agora (item, contas, investimentos, transações). CPF/CNPJ, documento, titular, webhook e credenciais ocultos; número de conta/cartão só com o final |
| Projetos | `recebimentos` | Cada recebimento: moeda, bruto, tarifa/IOF na moeda, cotação efetiva, R$, lançamento do banco casado; total por mês e por cliente |
| Projetos | `a_receber` | Por cliente: falta na moeda e em R$, estimativa no câmbio de hoje, parcelas recebidas, data esperada (fim do contrato) e se está atrasado |
| Geral | `historico_sync` | Cada sincronização (tipo, quem disparou, duração, ok/erro, resumo), última sync por corretora e status da conexão na Pluggy agora |
| Geral | `changelog` | Versões publicadas (git log no servidor), livro de custo, avisos aceitos ("É assim mesmo"), lançamentos alterados |

`saude_dos_dados` agora traz a chave e a referência de cada item, e a última sincronização de cada tipo.

**Pra ter origem e data:**
- `updatedAt` (preenchido sozinho pelo Prisma) em Transaction, UpcomingInstallment, Project, ProjectReceipt e PositionSnapshot. Linha antiga vem `null`, e a ferramenta diz "sem registro (alteração anterior a 25/11/2026 não era guardada)". Nunca inventa uma data.
- Tabela nova **`SyncRun`**: uma linha por sincronização (cartão, investimentos, on-chain, câmbio), com quem disparou (`agendador`, `botao`, `webhook:<evento>`), início, fim, ok, resumo e erro. O `logSync` (`services/syncLog.ts`) grava a linha mesmo quando a sync falha, devolve o erro pra quem chamou e nunca quebra a sync por causa do log. O histórico existe a partir deste deploy.
- Migração `20261125140000_mcp_origin_and_sync_log`.

**Detalhe de `ajustes_do_mes`:**
- Agrupa por corretora + código do ativo. Em out/26 a Pluggy trocou o id interno de três títulos do Tesouro no BTG (dois Selic e o IPCA+ 2040). Agrupando por id, apareciam uma "posição nova" e um "ajuste sem transação" falsos pro mesmo título. Quando acontece, o item ganha um aviso.
- Ação/FII com base no livro de custo comparam com o livro, não com as movimentações. Evento sem dinheiro (direitos da AXIA) não mexe no custo e não aparece como não explicado.
- Moeda estrangeira traz também o investido na moeda, antes e depois.

**Achados ao testar na cópia de produção** (não corrigidos, ficam pra decisão do Luiz):
- **Sofisa `CDB526D5Q1P`:** resgate de R$ 9.843 no extrato em set/26, mas o investido da posição só caiu em out/26 (−9.369, sem transação no mês).
- **NOMAD AOK:**
  - o investido em dólar mudou sem aporte: 5.214,86 (set) → 5.150,31 (out) → 4.532,26 (nov);
  - em reais, o investido variou −240 em out e +114 em nov.
- **TAP (C6, 10x):** 3 parcelas casadas com a compra (a última de set/26) e 5 pela frente. As de out e nov não estão ligadas à compra.

### Compras sem categoria: banco e nota no modal (30/11)

Luiz: *"a modal que abre [pelo aviso de categorizar] é um pouco diferente da modal que abre quando eu clico na compra, na listagem Últimas transações, que está mais completa. Adiciona a descrição e mostra de qual banco veio."*

- `GET /transactions/uncategorized-groups` agora manda, em cada compra, o banco/cartão (`broker`) e a `note`. Cada grupo também traz `brokers`, a lista de bancos de onde vieram as compras.
- No modal "Compras sem categoria" (`TransactionReviewModal`):
  - o banco aparece embaixo do comerciante; no celular, aparece numa linha "Banco" do card;
  - entrou um campo **Nota (opcional)**, o mesmo do modal das Últimas transações. Ele é salvo junto com a categoria em todas as compras do grupo, e só quando muda. Se as compras do grupo já tinham a mesma nota, o campo abre com ela.
  - Compra lançada à mão, sem banco, mostra "Lançado à mão".
- Conferido numa cópia de produção: a categoria e a nota foram gravadas juntas, e o layout funciona no desktop e no celular.

### Editar projeto (01/12)

Luiz: *"quando eu adiciono o projeto, me coloca a opção de editar ele, às vezes os valores mudam."*

- Cada projeto ganhou um **lápis** ao lado do status, em qualquer status. Ele abre o mesmo formulário do "Novo projeto", já preenchido: cliente, nome, início, fim, valor em R$, nº de parcelas, nota fiscal, moeda e valor em US$/€.
- Salvar usa `PUT /projects/:id`. Recebimentos já lançados não mudam; só os números do contrato.
- `PUT /projects/:id` passou a aceitar `clientId`, para trocar o cliente.
- Conferido numa cópia de produção: o valor em US$ mudou e as datas continuaram iguais, sem deslocar dia.

### Busca de categoria no lugar do dropdown (07/12)

Luiz: *"em vez de ser um dropdown, adicione um campo de busca, assim fica mais fácil encontrar as categorias. Atualize isso onde estiver com esse dropdown."*

- Componente único `CategoryPicker` (`frontend/src/components/CategoryPicker.tsx`) substitui o `<Select>` de categoria em todo lugar: Compras sem categoria (`TransactionReviewModal`), Parcelas (`InstallmentReviewModal`), Saúde dos dados (`DataHealthPanel`), Nova transação (`TransactionModal`), editar transação (`TransactionEditModal`) e Dividir em categorias (`SplitEditor`).
- Digitar filtra pelo caminho inteiro, sem acento e com as palavras em qualquer ordem ("farmacia" acha "Saúde > Farmácia"; "casa itens" acha "Moradia > Itens de Casa"). ↑/↓ andam, Enter escolhe, Esc fecha só a lista (não o modal).
- A lista abre num portal (`position: fixed`), então não é cortada por tabela ou modal; abre pra cima quando falta espaço embaixo.
- Nas parcelas continua existindo "— sem categoria —" para limpar.
- Conferido numa cópia de produção, no desktop e no celular: compras sem categoria, dividir e editar transação.

### "Livre para gastar hoje" desconta o que já saiu hoje (08/12)

Luiz: o gráfico mostrava R$ 1.404,39 gastos hoje e o texto dizia "passou R$ 121", o que não fazia sentido.

- Antes, a conta só usava o gasto **até ontem**, então o número ficava parado o dia inteiro, por mais que ele gastasse.
- Agora: (meta × dias do mês − gasto variável até ontem − parcelas do mês) ÷ dias que faltam, contando hoje, **− gasto variável de hoje**. As parcelas continuam descontadas uma vez só, do mês inteiro.
- Em 08/12: −R$ 121,26 − R$ 1.234,75 = "passou R$ 1.356,01".
- `freeToday` ganhou `variableSpentToday`, e o tooltip mostra a parcela "− já gasto hoje".

### Recebimento em moeda diferente da do contrato (09/12)

Luiz: *"eu cobro em dólar e recebo em euro. Logo apenas o recebimento eu posso escolher se recebi em euro ou em dólar."* Exemplos: SOILYTIX e KCG.

- `ProjectReceipt` ganhou `currency` (moeda em que vieram bruto, tarifa e IOF; null = a do contrato) e `settledForeign` (quanto da fatura, na moeda do contrato, aquele recebimento quita). Migration `20261209120000_receipt_currency`.
- No "Novo recebimento" de projeto estrangeiro há o campo **Moeda recebida** (US$/€), que começa na moeda do contrato. Se for diferente, aparece **"Quanto da fatura isso quita (US$)"**, que é obrigatório.
- **Atualização do mesmo dia:** o campo "quanto quita" saiu. Luiz: *"não existe o quanto da fatura isso quita, porque eu sempre vou receber o valor total convertido"*. Agora o backend grava em `settledForeign` a parcela inteira, ou seja, contrato ÷ nº de parcelas, sem passar do que ainda falta (`fullInstallmentForeign`). A tela só mostra "Conta como a parcela inteira da fatura: US$ X". Por isso o **nº de parcelas do projeto precisa estar certo**: o DESIGN FEE tem 1 parcela cadastrada, mas foi pago em 2.
- O progresso e o fechamento do contrato somam `settledForeign ?? grossAmountForeign` (`settledInContractCurrency`). O valor é digitado, nunca convertido por cotação, e o contrato continua fechando exato em US$.
- A lista de recebimentos mostra "€ 1.360 bruto − … · quita US$ 1.580".
- O conector MCP (`recebimentos`) traz a moeda recebida e, quando ela difere da do contrato, também `moeda_do_contrato` e `quita_na_moeda_do_contrato`.
- Os recebimentos antigos não mudam: o câmbio deles bate com o dólar da data, então eles vieram em US$.
- Conferido numa cópia de produção: sem o "quita", o recebimento é recusado; com € 1.360 quitando US$ 1.580, o KCG RENTAL - NOV fechou.

### Planos de saúde fora da meta diária (09/12)

Luiz: *"plano de saúde e odontológico é um gasto fixo."* Em produção, `countsForDailyGoal = 0` em **Saúde › Plano de Saúde** e **Saúde › Plano Odontológico** (backup `prod.db.bak-09dez-planos-meta`). Eles saem da meta, como aluguel e contas.

Nota do mesmo dia: o build do frontend quebrou no deploy de 65a3f84, porque a validação do "quita" tinha entrado também no formulário de pagamento a fornecedor. Corrigido. Conferir sempre com `npm run build` (`tsc -b`), e não com `tsc --noEmit -p .`, que no frontend não checa `src`.

### Meta diária vale para o mês inteiro em que mudou (17/12)

Luiz mudou a meta de R$150 para R$170 no dia 16/12 e o gráfico/calendário continuava julgando os dias 1–15 por 150 (a regra antiga era "a meta nova vale só a partir de hoje"), enquanto o "livre para gastar hoje" já fazia 170 × 31. Decisão dele: **"a meta nova vale para o mês inteiro que foi alterada"**.

- `goalForMonth(goals, year, month)` (`services/dailyAllowance.ts`): vale a última meta lançada até o fim do mês (mês pelo calendário brasileiro). Todos os dias do mês, a linha tracejada, o placar de dias abaixo da meta e o livre-para-gastar usam esse mesmo número. Meses anteriores ficam com a meta deles.
- `POST /daily-goal` grava `effectiveFrom` ao meio-dia UTC do dia brasileiro (antes era meia-noite do servidor em UTC, que cai no dia anterior aqui; no dia 1º viraria o mês anterior).
- Configurações: texto explica a regra nova; "Vigente desde dez. de 2026"; botão "Salvar para este mês".
- Testes em `test/dailyAllowance.test.ts` com as duas metas reais de prod.

### "Investido por mês" também em Patrimônio (17/12)

Luiz: "por que em patrimônio não tenho a área do que foi aportado no mês?". O card "Investido por mês" (aporte do mês, rendimento do mês, gráfico mês a mês) só existia no Dashboard. Virou o componente `components/InvestedByMonthCard.tsx`, usado nos dois lugares: no Dashboard (com link para /patrimonio) e em Patrimônio logo depois de "Evolução do patrimônio". Mesmo dado (`/wealth-overview`), sem mudança no backend.

### Detalhe de cada aporte do mês em Patrimônio (17/12)

Luiz: "eu quero saber o que foi aportado no mês, detalhes de cada aporte". O card "Investido por mês" em Patrimônio (`showDetails`) ganhou a seção **Aportes do mês**, com seletor de mês: cada corretora · tipo com o total e, embaixo, cada aplicação/resgate.

- Corretora com movimentação (Pluggy, Renda Fixa/Fundo, desde set/26): cada `InvestmentMovement` do mês com data, ativo e valor (`flows.itemsOfKey`).
- O resto (Ação/FII, corretora manual como NOMAD): variação do investido de cada ativo no mês, sem data (mostra "—" e uma nota explicando).
- Backend: `investedByMonth[].breakdown[]` ganhou `items: {date, label, value}[]` (`routes/wealth.ts`, `investedBySecurity`). Rótulo do ativo: ticker em Ação/FII, nome no resto (`securityLabel`).
- O Dashboard continua só com o card resumido (sem a lista).
- Verificado local com cópia de prod: dez/26 = Sofisa CDB 09/12 R$10.622,38 e 15/12 R$32.213,52, NOMAD AOK R$3.552,21, BTG AXIA25 R$241,30; desktop e mobile.

### Aportes falsos de dez/26: NOMAD AOK e AXIA25 (17/12)

A lista nova de aportes mostrou dois aportes que o Luiz não fez ("O Ishares não teve aporte... que é esse AXIA25?"):

- **NOMAD AOK, +R$ 3.552,21.** A migração de 25/11 preencheu `investedOriginal` (investido em dólar) como investido em R$ ÷ cotação da foto. Isso dá errado, porque o investido em R$ é custo histórico, convertido pelas cotações de quando entrou. Em nov ficou US$ 4.532,26. Em 16/12 o Luiz digitou o valor real do app da Nomad (US$ 5.171,38), e a diferença de US$ 639 virou "aporte" (× cotação do dia). **Correção de dados:** dez/26 investido R$ 29.883,94 → R$ 26.331,73 (igual a nov) e `investedOriginal` de nov → 5.171,38.
- **AXIA25, +R$ 241,30.** Recibo que apareceu no BTG em dez/26 depois de eventos da Axia (todas as movimentações de AXIA7/AXIA23 no extrato vêm sem quantidade, ou seja, evento de bolsa, não compra). Sem base no livro de custo, a posição nova assumiu investido = valor de mercado, e isso entrou como aporte. **Correção:** `CostEntry` base de custo 0 em 01/12 (fonte `ajuste_manual`), como AXIA19/AXIA21, e investido da foto de dez → 0.
- Backup: `prod.db.bak-17dez-aok-axia25`. Depois o Luiz passou o investido real do AOK no app da Nomad: **US$ 5.179,96**. Gravado em `investedOriginal` de nov e dez, sem mexer no investido em R$, então não gera aporte (backup `prod.db.bak-17dez-aok-usd`). Posição de hoje informada por ele: US$ 5.569,08 → valor de mercado de dez atualizado (× cotação da foto; backup `prod.db.bak-17dez-aok-mkt`). Depois da correção, dez/26 = só os dois CDBs do Sofisa (R$ 42.835,90).
- **Regra mantida e blindada.** Luiz: *"O aporte da Nomad vai ser checado pelo valor investido: se eu adicionar 10 usd lá, 10 usd que será o aporte, o que não pode é mostrar 3 mil reais"*. Aporte da Nomad = diferença do investido em dólar digitado × dólar do dia, como antes, mas agora só contra uma base que ele digitou (`investedOriginal` não nulo). Sem base, o valor digitado vira a base e não gera aporte (`routes/brokers.ts`). O recotador de câmbio (`foreignFx.ts`) parou de deduzir `investedOriginal` como R$ ÷ cotação.
- Os dois bonds da NOMAD (Brazil 2031 e Nvidia 2028) tinham base deduzida (US$ 828,29 e US$ 763,16): `investedOriginal` de nov e dez zerado (NULL) depois do deploy. O próximo valor que ele digitar vira a base.

### Pix da Align repetido pelo 99 (22/12)

O 99 mandou dois Pix de R$ 3.534,30 pra Align em 21/12, com ids diferentes e 71 segundos entre eles, então a trava por `externalId` não pega. O dinheiro saiu uma vez: cofrinho 5.333,06 − 1.351,75 + rendimentos 7,02 = 3.988,33; menos um Pix = 454,03, exatamente o que foi resgatado e transferido depois. Só um dos dois Pix tem resgate do cofrinho antes.

- Correção de dados: o primeiro (`pluggy:641602b5…`) ficou com `isTransfer = true` (fora dos gastos), não apagado, porque o sync recriaria. Backup `prod.db.bak-22dez-align-duplicado`.
- Não dá pra tirar automaticamente todo Pix igual no mesmo dia: os dois de R$ 600 da terapia em 09/12 são pagamentos de verdade.

### Pix pro próprio nome não recebe categoria automática (26/12)

O Pix de R$ 1.351,75 de 18/12 (INSS, confirmado pelo Luiz) entrou como Plano de Saúde. Os Pix do 99 pra conta no nome dele pagam plano, INSS, imposto e contador, e a regra aprendida repetia a última categoria escolhida.

- O nome dele entrou em `GENERIC_DESCRIPTIONS` (`categorization.ts`): não vira regra, não recebe sugestão e não é agrupado na revisão. Chega sem categoria.
- Dados: o Pix passou pra Fiscal > Imposto e a regra antiga foi apagada. Backup `prod.db.bak-26dez-inss-categoria`.

## Decisões de navegação/IA

- **"Transações" e "Dia a dia" deixaram de existir como conceitos separados** (24/08/2026) — viraram **"Orçamento"** (nav + seção do dashboard): lançamentos, meta diária e orçamento por categoria moram juntos ali, espelhando a aba "ORÇAMENTO" da planilha.
- Cada área principal (**Orçamento**, **Patrimônio**, **Projetos**) ganhou página própria com funções e visualizações específicas — o dashboard (Início) fica como resumo/atalho, o detalhe mora na página de cada área. As três já saíram do placeholder; nenhuma página usa mais `PlaceholderPage` (removido do projeto em 02/09).
