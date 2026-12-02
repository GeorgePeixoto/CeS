# CLAUDE.md — Núcleo Marcus Jussier

Protótipo acadêmico de gestão de oficinas, cursos e eventos. A fonte da verdade são os specs:
[SPEC.md](SPEC.md) (comum) e `SPEC-<module-id>.md` (por módulo). Plano: [tasks/plan.md](tasks/plan.md); tarefas: [tasks/todo.md](tasks/todo.md).

## Comandos
```bash
npm install
npm run db:migrate            # aplica src/db/migrations/*.sql
npm run db:seed               # dados de exemplo
npm run admin:create -- --email equipe@nucleo.local --name "Equipe"
npm run dev                   # http://localhost:3000 (admin em /admin/)
npm test                      # node --test (todos os *.test.js)
node --test tests/<module>/   # só um módulo
npm run test:coverage
npm run check                 # node --check em todos os .js
```
Copie `.env.example` para `.env` antes de rodar `dev` e `start`.

## Stack
Node 26 (ESM) · Express 5 · SQLite via `node:sqlite` (embutido) · express-session (sessões no SQLite) · bcryptjs · HTML/CSS/JS puro · Chart.js 4.4.1 por CDN (só nos relatórios). Os testes usam `node:test` + `fetch` contra `createApp({ dbPath: ':memory:' })`.

## Convenções
- Código em inglês; interface e mensagens de erro em pt-BR.
- `src/modules/<id>/{repository,service,routes}.js`. SQL só no repository e sempre com prepared statements.
- API: sucesso `{ data }`, erro `{ error: { code, message, fields? } }`.
- Datas `YYYY-MM-DD`, horários `HH:MM`. "Hoje" vem de `lib/dates.js` (fuso America/Fortaleza).
- Nunca expor dados pessoais nas rotas públicas nem nos relatórios.

## Regras de trabalho
- Ler o código envolvido e mostrar um plano curto; só editar depois da aprovação.
- Mudar só o que foi pedido, editando apenas o trecho necessário (sem reescrever arquivos inteiros). Mudanças de escopo vão primeiro para o [BACKLOG.md](BACKLOG.md).
- Reaproveitar funções e componentes existentes. Não esconder erros: nada de `catch` vazio nem de valores falsos.
- Não apagar arquivos, funções, dados nem testes sem perguntar. Teste falhando: corrigir a causa, nunca adaptar ou remover o teste.
- **Perguntar antes:** adicionar ou trocar biblioteca, mudar o schema fora do spec, mexer na configuração do git.
- Banco com dados (`data/*.db`): fazer backup do arquivo antes de mexer. Testes usam `:memory:`; testes manuais usam um `DB_PATH` temporário.
- Rodar `npm test` e `npm run check` antes e depois da mudança, e testar o app rodando de verdade. Se mudar a interface, conferir em 360px.
- Mudança grande: trabalho anterior commitado e branch separada. Commits e pushes só quando o usuário pedir.
- Errou duas vezes seguidas ou ficou em dúvida: parar e perguntar.
- Ao terminar, explicar em português simples: lista curta de arquivos e o efeito de cada mudança.
- Atualizar este arquivo quando comandos ou convenções mudarem.
