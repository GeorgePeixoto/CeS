# Implementation Plan: Sistema de Gestão de Oficinas — Núcleo Marcus Jussier

> Baseado em [SPEC.md](../SPEC.md) e nos specs de módulo, aprovados em 2026-11-11.
> Entrega: **2026-11-13**. Tarefas detalhadas em [todo.md](todo.md).

## Overview
Protótipo web local (Node 26 + Express 5 + SQLite embutido + HTML/CSS/JS puro), construído módulo a módulo na ordem do mapa aprovado. Dentro de cada módulo, as tarefas são fatias verticais (migração → service → rota → página) e cada fatia termina com `npm test` verde. O caminho público inteiro (catálogo → pré-inscrição → consulta) precisa estar funcionando no fim do Dia 1.

## Architecture Decisions
- **`createApp({ dbPath, sessionSecret })` separado de `server.js`:** os testes de integração sobem o app com SQLite `:memory:` numa porta aleatória, sem mocks.
- **Um repositório por módulo, o único lugar com SQL:** isola o `node:sqlite` e mantém viável trocar para MySQL depois.
- **Contagem de vagas num único método** (`activities/repository.countActiveEnrollments`): o catálogo e a pré-inscrição usam a mesma regra. Até a tabela `enrollments` existir, o método devolve 0.
- **`BEGIN IMMEDIATE` na pré-inscrição:** o `DatabaseSync` é síncrono, então as requisições de um processo já executam em série. Mesmo assim, a transação garante que a checagem da vaga e o INSERT sejam atômicos e protege contra um segundo processo (por exemplo, um script) gravando ao mesmo tempo.
- **"Hoje" calculado com `Intl` no fuso `America/Fortaleza`**, em `lib/dates.js`, em vez de depender da variável `TZ` no Windows.
- **Datas de encontro calculadas, não gravadas:** a função pura `listSessionDates(activity)` é testada isoladamente.
- **Front sem build:** um arquivo JS por página, `api.js` para o `fetch` e `admin-guard.js` para proteger as páginas do admin.

## Cronograma
| Quando | Fases | Meta |
|---|---|---|
| Dia 1 (12/11) manhã | 1 Foundation, 2 Admin auth | app sobe, login funciona |
| Dia 1 (12/11) tarde | 3 Activities, 4 Enrollments | **P0 completo:** fluxo público de ponta a ponta + admin |
| Dia 2 (13/11) manhã | 5 Attendance, 6 Reports | P1 e P2 (plano B: relatório só em tabela) |
| Dia 2 (13/11) antes da entrega | 7 Ensaio da demo | banco limpo + seed + roteiro de apresentação |

**Regra de corte:** se o P0 não estiver verde até o fim do Dia 1, o Dia 2 começa terminando o P0. Depois vem o `attendance`, e o `reports` fica só com a tabela (T21–T22). O T23 (gráficos) é o primeiro a sair.

## Task List (índice; detalhes em todo.md)

### Phase 1: Foundation — `platform`
- [x] T1: Scaffold do projeto + CLAUDE.md + BACKLOG.md
- [x] T2: Erros e validadores (TDD)
- [x] T3: Conexão SQLite, migrações e `transaction()`
- [x] T4: `createApp`, middleware de erro, health e helper de teste
- [x] T5: Base do front (CSS, `api.js`, layout)
- [x] **Checkpoint 1**

### Phase 2: `admin-auth`
- [x] T6: Tabela `admin_users` + script `admin:create`
- [x] T7: API de login, logout e `me` + `requireAdmin` + limite de tentativas
- [x] T8: Página de login + proteção das páginas do admin
- [x] **Checkpoint 2**

### Phase 3: `activities`
- [x] T9: Categorias e instrutores (migração + API do admin)
- [x] T10: Atividades no admin (CRUD, horários, status)
- [ ] T11: API do catálogo público (busca, filtros, vagas)
- [ ] T12: Páginas públicas: catálogo e detalhe
- [ ] T13: Páginas do admin: atividades e instrutores
- [ ] T14: Script de seed
- [ ] **Checkpoint 3**

### Phase 4: `enrollments`
- [ ] T15: Pré-inscrição pública com bloqueio de vagas (alto risco, TDD)
- [ ] T16: Formulário de inscrição + consulta por protocolo
- [ ] T17: API do admin: inscrições e participantes
- [ ] T18: Páginas do admin: inscrições e participantes
- [ ] **Checkpoint 4: P0 completo**

### Phase 5: `attendance`
- [ ] T19: Datas de encontro + API de chamada
- [ ] T20: Página de chamada
- [ ] **Checkpoint 5**

### Phase 6: `reports`
- [ ] T21: API de resumo
- [ ] T22: Página de relatórios (cartões, tabela, filtros)
- [ ] T23: Gráficos com Chart.js
- [ ] **Checkpoint 6**

### Phase 7: Entrega
- [ ] T24: Ensaio da demo e atualização da documentação
- [ ] **Checkpoint final**

## Integração da branch `origin/feat/Projeto-completo` (aguardando aprovação)

A branch de um colega (commit `9d330c4`, 18/11) saiu de `9fdbb9c`, **antes** dos Blocos 1 e 2 de segurança e das nossas T9/T10. Ela traz os módulos `activities`, `enrollments`, `attendance` e `reports`, 11 páginas, `seed.js` e `README.md`, com 79 testes passando. **Não faremos merge nem rebase.** O código vem por etapas: copiamos arquivo por arquivo (`git show origin/feat/Projeto-completo:<arquivo>`), adaptamos aos nossos contratos e testamos antes de avançar. A `origin/master` fica de fora, porque é um front antigo sem histórico em comum com o projeto.

### O que preservamos do nosso lado (nunca sobrescrever)
- Fundação inteira: `platform` (`app.js`, `server.js`, `lib/*`, `db/*`), `admin-auth`, sessões no SQLite (`003_sessions.sql` + `session-store.js`), limite de tentativas de login, validação de config na partida, health check com banco, desligamento seguro e CSP/HSTS.
- Nosso `.env.example`. O dele tem `SESSION_SECRET` fixo e `USERadmin`/`PASSWORDadmin`, e **nada disso entra**.
- Nossa `004_activities.sql`, nossos `src/modules/activities/*` (T9/T10) e seus testes.
- Nossas páginas `admin/index.html` e `admin/login.html` e nossos `admin-guard.js`, `admin-index.js` e `login.js`.
- Os testes de CSP em `tests/platform/app.test.js`, que barram script inline, `style=` e `on*=` nos HTML.

### Checagem de compatibilidade (feita em 02/12)

**Schema, `003_activities.sql` dele × nossa `004_activities.sql`:** colunas, tipos, `CHECK`s e chaves são **idênticos** nas 4 tabelas. A única diferença é que a nossa tem 4 índices a mais. As migrations dele que vêm depois (inscrições e presença) funcionam sobre a nossa sem mudança, só renumeradas: `004_enrollments` passa a `005` e `005_attendance` passa a `006`.

**Rotas:** os mesmos caminhos e verbos em categorias, instrutores e atividades do admin. A nossa T10 ainda não tem as rotas públicas `GET /api/activities` e `GET /api/activities/:id`, que entram na Etapa 1.

**JSON e regras que exigem adaptação:**
| Ponto | Nosso (T9/T10) | Dele | Adaptação |
|---|---|---|---|
| Categoria e instrutor na atividade | só `category{id,name}` e `instructor{id,name}\|null` | também `categoryId` e `instructorId` soltos | o front (`admin-activities.js`, linhas ~135 e ~296) passa a ler `category.id` e `instructor?.id` |
| Vagas | não há `seatsAvailable`/`soldOut` | `seatsAvailable` e `soldOut` em toda atividade, inclusive no admin | o SPEC exige isso no público (T11). **Decisão:** incluir também na lista do admin (o front dele mostra "vagas/capacidade") |
| Instrutor no detalhe público | `instructor{id,name}` | `instructor{id,name,bio}` | o SPEC pede nome e bio no detalhe, então acrescentar `bio` só na saída pública |
| Horários | `{weekday,startTime,endTime}` | o mesmo, mais `id` | nada; o front dele não usa o `id` |
| Corpo com snake_case (`start_date`…) | não aceito | aceito | nada; o front dele manda camelCase |
| Erro de categoria repetida | `CATEGORY_NAME_TAKEN` | `DUPLICATE_CATEGORY` | manter o nosso; o front só mostra a `message` |
| Atividade cancelada | edição → `409 ACTIVITY_CANCELLED`; mudar status → `409 INVALID_STATUS_TRANSITION` | permite os dois (falha de regra) | manter o nosso; o front deve esconder os botões quando a atividade está cancelada |
| Validações de horário | também barra sobreposição e dia da semana fora do período | não barra | manter o nosso; o front já mostra `fields["schedules.N.x"]` |
| Instrutor: criar e editar | nome com 3 ou mais letras; no PUT, `active` é obrigatório | nome com 2 ou mais letras; `active` opcional | manter o nosso; o front dele já manda `active` no PUT |
| Nomes no repositório | `findById`, `list`, `countActiveEnrollments` (por enquanto devolve `0`) | `findActivityById`, `findPublishedActivityById`, `listPublishedActivities` | os módulos dele (`enrollments`, `attendance`) passam a chamar o nosso repositório; criar `findPublished`/`listPublished` na Etapa 1 |

**Front e CSP:** `admin/index.html` dele tem um `<script>` inline, e há cerca de 95 `style="..."` espalhados nos HTML e no HTML montado por `innerHTML` nos JS, além de 2 usos de `.style.` no `admin-activities.js`. Tudo isso precisa virar classe em `styles.css`. Os `style=` dentro de `innerHTML` também são bloqueados pela nossa CSP.

### Etapas (uma por vez; cada uma começa com `npm test` + `npm run check` verdes e só termina com os dois verdes, o app rodando e a sua revisão)

**Etapa 1: fechar `activities` (T11–T13)**
- Repositório: `listPublished({q, category, type})` e `findPublished(id)` (só atividades `published`, ordenadas por `start_date`), e `seatsAvailable`/`soldOut` calculados com `countActiveEnrollments`. O `0` continua até a Etapa 2.
- Rotas públicas `GET /api/activities` e `GET /api/activities/:id`. Rascunho e cancelada dão 404, a saída pública não traz telefone nem e-mail do instrutor (só nome e bio), e os testes cobrem os critérios do SPEC-activities.
- Páginas `index.html` (catálogo), `atividade.html` (detalhe, sem o formulário de inscrição ainda), `admin/atividades.html` e `admin/instrutores.html`, com `catalog.js`, `activity.js`, `admin-activities.js`, `admin-instructors.js` e `format.js` adaptados à tabela acima. Zero inline: os estilos viram classes.
- Ligar os links das novas páginas no nosso `admin/index.html`, sem trazer o dele.
- Conferir em 360px e 1280px.

**Etapa 2: `enrollments` (T15–T18)**
- `004_enrollments.sql` passa a `005_enrollments.sql`, sem outras mudanças.
- Trazer `src/modules/enrollments/*`, apontando para o nosso repositório de atividades. Comparar códigos de erro e campos com o `SPEC-enrollments.md` antes de portar.
- `countActiveEnrollments` real no repositório de `activities` (`status <> 'cancelled'`), trocando o `0`.
- Manter a pré-inscrição dentro de `transaction()` e incluir o teste de concorrência do T15 (10 pedidos para 3 vagas).
- Páginas: formulário em `atividade.html` (`enroll.js`), `consulta.html` (`lookup.js`), `admin/inscricoes.html` e `admin/participantes.html`. Avaliar limite de tentativas na consulta pública por protocolo, e se for preciso, registrar no BACKLOG.

**Etapa 3: `attendance` (T19–T20)**
- `005_attendance.sql` passa a `006_attendance.sql`.
- Trazer `src/modules/attendance/*`, com a função pura `sessions.js` testada isoladamente, e `admin/presenca.html` com `admin-attendance.js`.

**Etapa 4: `reports` (T21–T23)**
- Trazer `src/modules/reports/*` e manter o teste "não vaza dados pessoais".
- `admin/relatorios.html` com `admin-reports.js`.
- Chart.js 4.4.1: na CSP, liberar em `script-src` **só** a URL exata do arquivo no cdnjs, com `integrity` (SRI) e `crossorigin="anonymous"` no `<script>`. Ajustar o teste de CSP para aceitar só essa origem, e só nessa página se der.

**Etapa 5: `seed.js`, `README.md` e revisão final (T14, T24)**
- `scripts/seed.js` adaptado ao nosso schema e às nossas variáveis de ambiente (sem credenciais fixas, e sem criar admin com senha conhecida), testado num `DB_PATH` temporário.
- `README.md` revisado: comandos iguais aos do CLAUDE.md, sem segredos.
- Playwright em todas as telas, em 360px e 1280px, com zero violações de CSP no console.
- Auditoria rápida de segurança nos módulos importados: SQL só no repository, dados pessoais, XSS no `innerHTML`, autorização em `/api/admin/*`.

### Decisões pendentes
- Mostrar `seatsAvailable` também na lista do admin (proposta: **sim**, é só um acréscimo ao contrato da T10).

## Risks and Mitigations
| Risco | Impacto | Mitigação |
|---|---|---|
| Prazo de 2 dias | Alto | Prioridades P0/P1/P2 e regra de corte acima; checkpoints com você a cada fase |
| `node:sqlite` com API diferente do esperado ou emitindo warning | Médio | O T3 valida a API logo no começo; o acesso fica isolado em `db/connection.js` |
| Vagas excedidas | Alto | Teste de concorrência (10 pedidos para 3 vagas) escrito antes da implementação, no T15 |
| Sessão em memória se perde ao reiniciar o servidor | Baixo | Resolvido: sessões na tabela `sessions` do SQLite (`SqliteSessionStore`, migração 003) |
| Fuso horário no Windows (data "de hoje" errada) | Médio | `lib/dates.js` com `Intl` e fuso fixo, coberto por teste |
| Erros de português ou tela confusa na demo | Médio | O T24 percorre o roteiro completo no navegador, com tempo reservado |
| Dados pessoais de menores | Alto | Coleta mínima; nenhum dado pessoal nas rotas públicas nem nos relatórios; checado nos testes |

## Parallelization
O trabalho é sequencial: há um só agente e as migrações são encadeadas. As páginas (T12/T13, T18, T20, T22) podem ser adiadas para depois da API de cada fase, se isso ajudar a garantir o P0 primeiro.

## Open Questions
- Nenhuma. A aprovação das dependências (`express`, `express-session`, `bcryptjs`) é pedida no T1.
