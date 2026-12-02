# Spec: `attendance`

> Módulo P1. Depende de: `enrollments`. Áreas comuns em [SPEC.md](SPEC.md).

## Objetivo
A equipe registra quem esteve presente em cada encontro de uma atividade, para acompanhar a frequência e alimentar os relatórios.

## Conceitos
- **Encontro:** cada data entre `start_date` e `end_date` que cai num `weekday` dos horários da atividade. As datas são calculadas, não ficam gravadas.
- **Chamada:** feita só para inscrições `confirmed`. Inscrições `pending` aparecem num aviso ("há N inscrições pendentes de confirmação"), mas não entram na lista.

## Modelo de dados (migração `006_attendance.sql`)
```sql
CREATE TABLE attendance (
  id            INTEGER PRIMARY KEY,
  enrollment_id INTEGER NOT NULL REFERENCES enrollments(id),
  session_date  TEXT NOT NULL,                     -- YYYY-MM-DD
  present       INTEGER NOT NULL CHECK (present IN (0,1)),
  recorded_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE (enrollment_id, session_date)
);
```

## Interface (`requireAdmin`)
| Rota | Descrição |
|---|---|
| `GET /api/admin/activities/:id/sessions` | lista de datas de encontro `{ date, recorded: bool }` |
| `GET /api/admin/activities/:id/attendance?date=` | inscritos confirmados com `present: true/false/null` (null = ainda sem registro) |
| `PUT /api/admin/activities/:id/attendance?date=` `{ records: [{ enrollmentId, present }] }` | grava a chamada inteira numa transação (upsert); 200 com o resumo |

O GET de `attendance` devolve `{ date, readOnly, pendingCount, records: [{ enrollmentId, protocol, participant: { id, name }, present }] }`. A chamada não traz telefone, e-mail nem data de nascimento (coleta mínima). O PUT devolve `{ date, total, presentCount, absentCount, records }`.

**Validação:**
- `date` precisa estar no formato `YYYY-MM-DD`, ser uma data de encontro da atividade e não ser futura em Fortaleza. Qualquer outro caso (inclusive `date` repetido ou ausente) → 400 `INVALID_SESSION_DATE`.
- `records` é uma lista com 1 a 500 itens; `[]` → 400. De cada item só se leem `enrollmentId` (inteiro ≥ 1) e `present` (exatamente `true` ou `false`); outros campos são ignorados. Erros de formato vêm em `fields` com a chave `records.N.campo`.
- Cada `enrollmentId` precisa ser uma inscrição `confirmed` desta atividade e aparecer uma vez só; senão → 400 `INVALID_ENROLLMENT`.
- A lista pode ser parcial: só os ids enviados são gravados; os outros continuam sem registro (`present: null`). A tela sempre envia a lista inteira.
- A situação da atividade e as inscrições são conferidas dentro da mesma transação `BEGIN IMMEDIATE` do upsert: se um item falhar, nada é gravado.

**Atividade em rascunho ou cancelada:** a chamada fica só para consulta (GET funciona e devolve `readOnly: true`); o PUT → 409 `ACTIVITY_NOT_ACTIVE`. Atividade inexistente → 404.

**Página:** `public/admin/presenca.html`: escolher a atividade e a data (o padrão é o encontro mais recente até hoje), lista com checkbox, "Marcar todos" e "Salvar chamada".

## Critérios de aceite
1. Uma atividade de 01/11 a 15/11 com horários às terças e quintas devolve exatamente as terças e quintas desse intervalo.
2. Salvar uma chamada com 3 presentes e 1 ausente → ao reabrir, os mesmos valores. Salvar de novo sobrescreve, sem duplicar.
3. Data que não é encontro, ou data futura → 400.
4. `enrollmentId` de outra atividade ou com status `pending` → 400, e nada é gravado (a transação inteira é desfeita).
5. Uma inscrição cancelada depois de ter presença registrada mantém o histórico, mas não aparece nas chamadas seguintes.
6. Sem sessão → 401.

## Verificação
- `npm test -- tests/attendance`
- Manual: confirmar inscrições do seed, fazer a chamada de um encontro passado, reabrir e conferir.
