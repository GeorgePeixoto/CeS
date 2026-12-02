# BACKLOG

Itens fora do escopo da v1 ou adiados. Mudanças pedidas depois da validação com o Núcleo entram aqui primeiro e só vão para o spec depois de aprovadas.

## Fora de escopo (v1)
- Pagamentos
- Certificados de participação
- Notificações por e-mail ou WhatsApp (confirmação de inscrição, lembretes)
- App mobile
- Integração com sistemas da prefeitura
- Relatórios avançados (exportação CSV/PDF, séries históricas)
- Deploy em hospedagem
- Níveis de permissão na equipe (hoje há um perfil único)
- Cancelamento da inscrição pelo próprio público

## Débitos técnicos do protótipo
- Limite de tentativas de login em memória: zera ao reiniciar e não é compartilhado entre processos (só vale com uma instância).
- Exclusão e anonimização de dados de participantes (LGPD: direito de eliminação).
- Sem linter nem testes E2E automatizados. Linter: ESLint como devDependency (precisa de aprovação), além do `npm run check`, que só valida sintaxe.
- Logs não estruturados: `console` sem nível, sem id de requisição e sem log de acesso. Passar para JSON `{ level, time, method, path, status, err }`, sem corpo nem dados pessoais, e registrar sucesso e falha de login (id do usuário ou hash do e-mail).
- Migrações: a lista das já aplicadas é lida fora da transação (dois processos rodando `migrate` ao mesmo tempo podem colidir) e não há checksum (editar uma migração já aplicada passa em silêncio). Reler `schema_migrations` dentro do `BEGIN IMMEDIATE` e guardar o hash de cada arquivo.

- Presença × mudança de período ou dias de encontro: se a equipe muda as datas ou os dias de uma atividade depois de fazer chamadas, as presenças das datas que deixaram de ser encontro continuam gravadas (e contam nos relatórios), mas somem da lista de encontros da tela de chamada. Opções: avisar ou bloquear a edição quando há chamada registrada, ou listar também as datas com registro fora do calendário.

- Seed de demonstração: as datas são calculadas no dia em que ele roda e, por ser estritamente idempotente, nunca são atualizadas depois. Com o tempo, as turmas "em andamento" do banco de demonstração ficam no passado; o caminho hoje é usar um banco novo (`DB_PATH` separado). Opção futura: um comando `db:seed -- --refresh` só para bancos de demonstração.
- Relatórios em `/admin/relatorios` (sem `.html`): o Express serve a mesma página, mas a CSP que libera o Chart.js só vale para `/admin/relatorios.html`, então os gráficos caem no aviso "Gráficos indisponíveis" (cartões e tabela funcionam). O menu sempre usa o `.html`. Opção: redirecionar `/admin/relatorios` para `/admin/relatorios.html`.
- Carimbo "Seu protocolo" (tela de sucesso da inscrição, `.protocol-stamp`): em 360px o código em Alfa Slab não cabe numa linha e quebra no último caractere (ex.: "NMJ-29ZME" / "E"), o que atrapalha copiar à mão. Opção: `white-space: nowrap` com fonte menor em telas estreitas, como no verso do crachá (testar o pior caso `NMJ-WWWWWW`).

## Ideias para depois da validação
_(vazio)_
