# Spec: `reports`

> Módulo P2. Depende de: `enrollments`, `attendance`. Áreas comuns em [SPEC.md](SPEC.md).
> Plano B para o prazo: se não der tempo para os gráficos, entregar só a tabela (critérios 1–4) e deixar o Chart.js no BACKLOG.

## Objetivo
Dar à equipe uma visão rápida de procura e participação: inscritos por atividade, ocupação das vagas e frequência. Substitui as planilhas manuais.

## Definições
- **Inscritos ativos** = inscrições `pending` + `confirmed`.
- **Ocupação (%)** = inscritos ativos ÷ `capacity` × 100, arredondado para inteiro.
- **Frequência da atividade (%)** = registros com `present = 1` ÷ total de registros de presença da atividade × 100. Se não houver registros, mostra "—" (nunca 0% nem divisão por zero).
- **Frequência** conta todos os registros de presença da atividade, inclusive os de inscrições canceladas depois (histórico real).
- **Totais ponderados:** `avgOccupancy` = soma dos inscritos ativos ÷ soma das vagas; `avgAttendance` = total de presentes ÷ total de registros. Sem base (nenhuma atividade ou nenhum registro) → `null`, e a tela mostra "—".
- **Período:** filtro opcional `from`/`to` (inclusivos, `YYYY-MM-DD`) aplicado sobre `start_date` da atividade. Só entram atividades `published` ou `cancelled`; rascunhos ficam de fora.
- **Validação:** data inválida ou repetida, `category` que não é inteiro ≥ 1, ou `from` depois de `to` → 400 `VALIDATION_ERROR` com o campo (`to` no último caso). Categoria inexistente → resultado vazio (200).

## Interface (`requireAdmin`)
| Rota | Descrição |
|---|---|
| `GET /api/admin/reports/summary?from=&to=&category=` | `{ totals: { activities, enrollments, participants, avgOccupancy, avgAttendance }, byActivity: [{ id, title, category, startDate, status, capacity, enrolled, confirmed, occupancy, attendanceRate }], byCategory: [{ id, category, enrolled }] }`. `byActivity` vem ordenado por `start_date`; `byCategory` é agrupado pelo id da categoria e só lista categorias com atividades no filtro. |

**Página:** `public/admin/relatorios.html`
- Cartões com os totais.
- Gráfico de barras: inscritos × vagas por atividade.
- Gráfico de barras: frequência (%) por atividade.
- No celular (até 639px) as barras são horizontais, para os nomes das atividades caberem.
- Tabela com todas as colunas do `byActivity`, com ordenação por clique no cabeçalho.
- Filtros de período e categoria.
- Chart.js 4.4.1 por `https://cdnjs.cloudflare.com/ajax/libs/Chart.js/4.4.1/chart.umd.min.js`, com `integrity="sha512-CQBWl4fJHWbryGE+Pc7UAxWMUMNMWzWxF4SQo9CgkJIN1kx6djDQZjh3Y8SZ1d+6I+1zze6Z7kHXO7q3UyZAWw=="` (o mesmo hash publicado pelo cdnjs) e `crossorigin="anonymous"`.
- **CSP:** só a resposta de `/admin/relatorios.html` (`req.path`, com ou sem query string) libera esse arquivo exato em `script-src`; o resto do site continua com `script-src 'self'`. Um teste garante que nenhum outro HTML carrega script externo.
- Se o Chart.js não carregar (CDN fora do ar ou arquivo diferente do hash), os cartões e a tabela continuam funcionando e a página mostra "Gráficos indisponíveis".

Nenhum dado pessoal aparece nos relatórios, só números agregados.

## Critérios de aceite
1. Com as inscrições do cenário de teste (atividade A: 10 vagas, 6 ativas e 1 cancelada), `byActivity` de A mostra `enrolled = 6` e `occupancy = 60`.
2. Com 8 registros de presença em A, sendo 6 presentes, `attendanceRate = 75`.
3. Uma atividade sem registros de presença → `attendanceRate: null`.
4. Os filtros de período e categoria mudam os resultados conforme esperado. Rascunhos nunca aparecem.
5. A página mostra os dois gráficos e a tabela com dados do seed, e funciona no celular (os gráficos se ajustam à largura).
6. Sem sessão → 401.

## Verificação
- `npm test -- tests/reports`
- Manual: rodar `db:seed`, gerar algumas inscrições e presenças, abrir `/admin/relatorios.html` e conferir os números com a tabela.
