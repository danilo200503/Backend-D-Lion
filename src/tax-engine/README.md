# Motor de Cálculo Fiscal (Tax Engine) — Etapa 1: Fundação e Dados

Arquitetura híbrida: legislação atual (ICMS, ST, IPI, PIS/COFINS, ISS) + Reforma Tributária
(EC 132/2023 e LC 214/2025: CBS, IBS, cClassTrib, Imposto Seletivo e cronograma 2026–2033).
Esta etapa entrega **somente dados, schemas e contratos**: não há cálculo nem endpoint ainda (Etapa 2).

## Banco (Prisma)

O projeto usa `prisma db push` (sem pasta `migrations`); por isso as tabelas entram no `schema.prisma`.
São 9 tabelas **novas e independentes** (prefixo `tx_`); nenhuma tabela existente foi alterada.

| Tabela | Conteúdo |
|---|---|
| `tx_regras_icms` | ICMS interna/interestadual, FCP, redução de base (por UF e, opcionalmente, NCM/CEST) |
| `tx_regras_st` | MVA e alíquota da substituição tributária por NCM/CEST e UF |
| `tx_aliquotas_ipi` | TIPI: IPI por NCM (+ "ex"), com flag de não tributado |
| `tx_regras_pis_cofins` | PIS/COFINS por regime, NCM e CST (cumulativo, não cumulativo, monofásico) |
| `tx_aliquotas_iss` | ISS por município (IBGE) e item da LC 116 |
| `tx_aliquotas_referencia_reforma` | CBS (União), IBS-UF e IBS-Município |
| `tx_classificacoes_tributarias` | cClassTrib: reduções (30/60/100%), regimes específicos, cashback |
| `tx_regras_imposto_seletivo` | IS por NCM/NBS, ad valorem e/ou específica |
| `tx_cronograma_transicao` | 2026–2033: fatores de redução dos tributos antigos e escalonamento dos novos |

Regras de todas as tabelas:
- **Vigência**: `vigenciaInicio` e `vigenciaFim` (inclusiva; nulo = em aberto). O motor usa a linha vigente na data do fato gerador. `encontrarSobreposicoes()` ajuda a validar cargas.
- **Zero hardcode**: nenhuma alíquota fica no código.
- **Conferência**: toda linha nasce `PENDENTE`; só vira `CONFERIDO` com `conferidoPor`/`conferidoEm`.
- As tabelas nascem **vazias**: a carga dos valores oficiais é uma etapa à parte, conferida por contador.

## Contratos (`contracts/`)
- `documento-fiscal.input.ts`: partes, operação, itens e status financeiro (incl. Split Payment).
- `memoria-calculo.output.ts`: por item e consolidado — base original, adições, exclusões, base final, alíquota nominal, redutor, alíquota efetiva, valor calculado, base legal e regras aplicadas.
- `regras-fiscais.contratos.ts`: linhas de regra tipadas e a porta `RegrasFiscaisRepositorio` (o motor depende da interface, não do Prisma).

## Precisão numérica (`utils/decimal.util.ts`)
- `decimal.js` em contexto isolado (não mexe na configuração global usada pelo Prisma).
- Intermediários: 6 casas (meio para o par). Valor final: 2 casas, **bancário/ABNT (NBR 5891, meio para o par)**; `MEIO_ACIMA` disponível se a norma de um tributo exigir.
- Decisão registrada: o valor final é arredondado a partir do intermediário de 6 casas (há dupla etapa de arredondamento; diferença só em empates no 7º dígito).
- `ratear()` distribui frete/seguro/desconto entre itens pelo maior resto: a soma das partes é sempre exatamente o total.
