# Núcleo Marcus Jussier — Gestão de oficinas, cursos e eventos

Protótipo acadêmico para o Núcleo de Arte, Educação e Cultura Marcus Jussier (Juazeiro do Norte – CE).
O público consulta a programação, faz a pré-inscrição e acompanha a inscrição pelo protocolo. A equipe
cadastra atividades, controla as vagas, confirma inscrições, faz a chamada e vê relatórios, sem planilhas.

As regras de cada parte estão nos specs: [SPEC.md](SPEC.md) (visão geral e critérios de sucesso) e
`SPEC-<módulo>.md`. O que ficou para depois está no [BACKLOG.md](BACKLOG.md).

## Stack

- **Node.js 26** (ESM) com **Express 5**
- **SQLite** embutido no Node (`node:sqlite`), migrações em SQL puro
- Sessões da equipe guardadas no próprio SQLite (`express-session`), senhas com `bcryptjs`
- HTML, CSS e JavaScript puros, sem build; **Chart.js 4.4.1** por CDN só na página de relatórios
- Testes com `node:test` contra o app real (banco em memória)

## Como rodar

```bash
npm install
cp .env.example .env          # no PowerShell: Copy-Item .env.example .env
```

Abra o `.env` e troque o `SESSION_SECRET` por um valor aleatório. Este comando gera um valor forte
com o `node:crypto` (funciona no PowerShell e no bash):

```bash
node -e "console.log(require('node:crypto').randomBytes(48).toString('base64url'))"
```

Depois, o fluxo oficial:

```bash
npm run db:migrate            # cria/atualiza o banco (migrações 001 a 006)
npm run db:seed               # dados de demonstração (pode rodar de novo: não duplica nada)
npm run admin:create -- --email equipe@nucleo.local --name "Equipe"   # pede a senha sem mostrá-la
npm start                     # http://localhost:3000  (área da equipe: /admin/)
```

`npm run dev` faz o mesmo que `npm start`, reiniciando a cada alteração no código.

### Variáveis do `.env`

| Variável | Padrão | Para que serve |
|---|---|---|
| `PORT` | `3000` | Porta HTTP. |
| `SESSION_SECRET` | — (obrigatório) | Assina o cookie de sessão. Em produção precisa ter 32+ caracteres e não pode ser o valor de exemplo. |
| `DB_PATH` | `data/nucleo.db` | Arquivo do banco SQLite. |
| `NODE_ENV` | `development` | `development`, `production` ou `test`. Em produção o cookie vira `Secure` e o servidor manda HSTS. |
| `TZ` | `America/Fortaleza` | Fuso do processo. As regras de "hoje" (idade, encerramento, chamada) sempre usam Fortaleza. |
| `TRUST_PROXY` | vazio | Número de proxies reversos com HTTPS na frente do app (ex.: `1`). Vazio = sem proxy. Evite `true`: deixa o cliente falsificar o IP e furar os limites de tentativa. |

Se alguma variável estiver errada, o servidor **não sobe** e lista todos os problemas de uma vez.

## Comandos

| Comando | O que faz |
|---|---|
| `npm start` / `npm run dev` | Sobe o servidor (o `dev` reinicia sozinho). |
| `npm run db:migrate` | Aplica as migrações pendentes de `src/db/migrations/`. |
| `npm run db:seed` | Aplica as migrações e insere os dados de demonstração. **Recusa rodar com `NODE_ENV=production`.** |
| `npm run admin:create -- --email … --name "…"` | Cria um usuário da equipe. A senha é digitada sem aparecer na tela. |
| `npm test` | Roda todos os testes (`node --test`). |
| `node --test tests/<módulo>/` | Roda os testes de um módulo. |
| `npm run test:coverage` | Testes com relatório de cobertura. |
| `npm run check` | Confere a sintaxe de todos os arquivos `.js`. |

## Estrutura

```
src/
  app.js, server.js        criação do app (rotas, sessão, limites) e servidor com desligamento gracioso
  db/                      conexão, migrações 001–006 e o seed de demonstração
  lib/                     config (falha rápida), datas em Fortaleza, erros, validação, CSP, limites de tentativa
  modules/<módulo>/        routes.js → service.js (regras) → repository.js (SQL com prepared statements)
    admin-auth/            login da equipe e sessões no SQLite
    activities/            categorias, instrutores, atividades e catálogo público
    enrollments/           pré-inscrição, consulta por protocolo, inscrições e participantes
    attendance/            datas de encontro e chamada
    reports/               números agregados (sem dados pessoais)
public/                    páginas públicas e da equipe (public/admin/), CSS e JS do navegador
scripts/                   migrate, seed, create-admin e check
tests/                     um diretório por módulo
```

Contrato da API: sucesso `{ data }`; erro `{ error: { code, message, fields? } }`.

## Segurança e privacidade

- **Área da equipe:** toda rota `/api/admin/*` responde `401` sem sessão; as páginas de `/admin/` mandam para o login.
  A sessão dura 8 horas e fica no SQLite, então sobrevive a um reinício do servidor.
- **Limites de tentativa** (em memória, por 15 minutos):
  - login: 5 por e-mail e 20 por IP;
  - consulta de inscrição: 10 erros por telefone e 30 por IP (consultas certas não contam);
  - pré-inscrição pública: 30 por IP.
- **CSP sem nada inline:** `script-src 'self'` e `style-src 'self'` em todo o site; um teste falha se algum HTML tiver
  `<script>` ou `style="..."` inline. A única exceção é `/admin/relatorios.html`, que libera **só o arquivo exato**
  do Chart.js 4.4.1 no cdnjs, carregado com `integrity` (SHA-512) e `crossorigin="anonymous"`: se o arquivo mudar,
  o navegador recusa e a página mostra "Gráficos indisponíveis", mantendo cartões e tabela.
- **Dados pessoais:** só os necessários (nome, telefone, data de nascimento, responsável de menores; e-mail opcional),
  com consentimento obrigatório. Não aparecem nas rotas públicas, nos relatórios nem na lista de chamada.
  A consulta pública exige protocolo **e** telefone, e o telefone nunca vai para a URL.

## Dados de demonstração (seed)

O seed cria 4 categorias, 4 instrutores, 9 atividades, 20 participantes, 37 inscrições e 49 registros de presença.
**Todas as pessoas são fictícias**: telefones `(88) 90000-0xxx` e e-mails `@example.com`. As datas são calculadas a
partir do dia em que o seed roda (fuso de Fortaleza), então a demonstração não "envelhece". Rodar o seed de novo não
duplica nem altera nada; para ter datas novas, use um banco novo (veja o ensaio limpo abaixo).

| Atividade | Situação | Vagas | Inscritos | Confirmados | Ocupação | Frequência |
|---|---|---|---|---|---|---|
| Oficina de Violão Popular | em andamento, 3 chamadas | 15 | 7 | 5 | 47% | 73% (11 de 15) |
| Iniciação ao Teatro Contemporâneo | em andamento, 2 chamadas | 20 | 5 | 4 | 25% | 75% (6 de 8) |
| Dança Popular e Coco do Cariri | começa em 3 dias, a partir de 14 anos | 25 | 3 | 1 | 12% | — |
| Xilogravura e Gravura em Relevo | **esgotada**, a partir de 16 anos | 3 | 3 | 2 | 100% | — |
| Canto Coral Juvenil | quase lotada, a partir de 12 anos | 10 | 8 | 4 | 80% | — |
| Sarau Aberto: Poesia, Viola e Cordel | evento de um dia | 60 | 2 | 1 | 3% | — |
| Desenho de Observação e Aquarela | **encerrada**, com histórico | 14 | 3 | 3 | 21% | 77% (20 de 26) |
| Fotografia com Celular | **cancelada** | 12 | 0 | 0 | 0% | — |
| Laboratório de Dramaturgia e Cena Curta | **rascunho** (fora do catálogo e dos relatórios) | 12 | — | — | — | — |

Totais nos relatórios: 8 atividades, 31 inscrições ativas, 20 participantes, ocupação 19% (31 de 159 vagas) e
frequência 76% (37 de 49 registros). Esses números são conferidos por teste (`tests/db/seed.test.js`).

## Ensaio limpo da demonstração

Use um **arquivo de banco separado**; não é preciso apagar nada em `data/`.

PowerShell:

```powershell
$env:DB_PATH = "data/ensaio.db"
npm run db:migrate
npm run db:seed
npm run admin:create -- --email equipe@nucleo.local --name "Equipe"
npm test
npm start
# depois do ensaio, para voltar ao banco normal:
Remove-Item Env:DB_PATH
```

bash:

```bash
export DB_PATH=data/ensaio.db
npm run db:migrate && npm run db:seed && npm run admin:create -- --email equipe@nucleo.local --name "Equipe"
npm test && npm start
unset DB_PATH
```

O `DB_PATH` definido no terminal vale mais que o do `.env`.

## Roteiro da demonstração (≈ 10 minutos)

1. **Catálogo** (`/`): buscar "violão", filtrar por **Artes Visuais** e ver a **Xilogravura esgotada**.
2. **Pré-inscrição**: abrir a **Oficina de Violão Popular**. Digitar uma data de nascimento de menor de idade para
   mostrar os campos do responsável e o aviso de LGPD, concluir e anotar o protocolo `NMJ-…`.
3. **Regras**: abrir a **Aquarela**, que já aparece com o carimbo "Inscrições encerradas" e o formulário bloqueado antes
   de qualquer envio (o servidor também recusa, se alguém tentar pela API); depois tentar a **Dança** com alguém de
   10 anos (idade mínima).
4. **Consulta** (`/consulta.html`): protocolo + telefone usado na inscrição.
5. **Área da equipe** (`/admin/`): entrar com o usuário criado pelo `admin:create`.
   - **Inscrições**: confirmar a inscrição recém-feita e cancelar outra; no catálogo, a vaga volta na hora.
     Registrar uma inscrição presencial (com o consentimento marcado).
   - **Atividades**: criar uma atividade com horário semanal e publicá-la.
   - **Presença**: abrir a Oficina de Violão, ver as chamadas já feitas e fazer a de hoje (se hoje for dia de encontro)
     ou corrigir a de um encontro anterior.
   - **Relatórios**: conferir cartões, gráficos e tabela com a tabela acima; ordenar por ocupação e filtrar por categoria.
6. **Sair** e tentar abrir `/admin/relatorios.html`: a página manda de volta para o login.
