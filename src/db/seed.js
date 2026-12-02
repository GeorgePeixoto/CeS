// Demo data (T14). Every date is relative to "today" in Fortaleza, so the demo never gets old:
// running activities keep open seats and their past meetings already have rolls.
//
// Strictly idempotent: each activity is a bundle (schedules + enrollments + attendance) that is
// only created together with the activity; categories and instructors are found by name and
// participants by phone + name. Nothing that already exists is changed, on any day.
// No admin user and no password here: use `npm run admin:create`.
//
// All people are fictitious: phones (88) 90000-0xxx and e-mails @example.com (RFC 2606).
import { transaction } from './connection.js';
import { todayInFortaleza, addDays, weekdayOf, ageOn } from '../lib/dates.js';
import { generateProtocol } from '../modules/enrollments/service.js';
import { listSessionDates } from '../modules/attendance/sessions.js';

const CATEGORIES = ['Música', 'Teatro', 'Dança', 'Artes Visuais'];

const INSTRUCTORS = [
  { key: 'antonio', name: 'Mestre Antônio Bezerra', bio: 'Violonista, compositor e educador musical com 20 anos de atuação na cultura popular nordestina.', email: 'antonio.bezerra@nucleo.local' },
  { key: 'clara', name: 'Clara Menezes', bio: 'Atriz, diretora teatral e pesquisadora de dramaturgia contemporânea e teatro de grupo.', email: 'clara.menezes@nucleo.local' },
  { key: 'raimundo', name: 'Raimundo Nonato Filho', bio: 'Coreógrafo e brincante dedicado às danças tradicionais do Cariri e à expressão corporal.', email: 'raimundo.nonato@nucleo.local' },
  { key: 'helena', name: 'Helena Vasconcelos', bio: 'Artista visual, xilogravadora e ilustradora com foco em técnicas gráficas artesanais.', email: 'helena.vasconcelos@nucleo.local' },
];

// key: [name, age today, e-mail user or null]. Minors get a guardian (fictitious too).
const PEOPLE = {
  p1: ['Ana Beatriz Souza', 34, 'ana.souza'],
  p2: ['Bruno Henrique Lima', 27, null],
  p3: ['Carla Dias Ferreira', 41, 'carla.ferreira'],
  p4: ['Davi Rocha Alves', 19, null],
  p5: ['Elisa Martins Costa', 52, null],
  p6: ['Fábio Nunes Pereira', 30, 'fabio.pereira'],
  p7: ['Gabriela Araújo Silva', 23, null],
  p8: ['Heitor Cavalcante', 16, null],
  p9: ['Isabela Moura', 15, null],
  p10: ['João Pedro Batista', 13, null],
  p11: ['Larissa Gomes', 14, null],
  p12: ['Marcos Vinícius Teles', 12, null],
  p13: ['Natália Freitas', 17, 'natalia.freitas'],
  p14: ['Otávio Ribeiro', 38, null],
  p15: ['Paula Sampaio', 45, 'paula.sampaio'],
  p16: ['Rafael Tavares', 22, null],
  p17: ['Sabrina Lopes', 29, null],
  p18: ['Tiago Monteiro', 61, null],
  p19: ['Úrsula Bezerra', 33, 'ursula.bezerra'],
  p20: ['Vitor Hugo Macedo', 25, null],
};

// enrollments: [person, status]; attendance: person → 1/0 per past meeting, oldest first.
// The report numbers these produce are checked by hand in tests/db/seed.test.js (Checkpoint 6).
const ACTIVITIES = [
  {
    title: 'Oficina de Violão Popular', type: 'workshop', category: 'Música', instructor: 'antonio',
    description: 'Introdução aos acordes fundamentais e às batidas de baião, xote e MPB para iniciantes.',
    location: 'Sala de Música 01', start: -21, end: 35, capacity: 15, minAge: null, status: 'published', time: ['14:00', '16:00'],
    enrollments: [['p1', 'confirmed'], ['p2', 'confirmed'], ['p3', 'confirmed'], ['p4', 'confirmed'], ['p5', 'confirmed'],
      ['p6', 'pending'], ['p7', 'pending'], ['p14', 'cancelled']],
    attendance: { p1: [1, 1, 1], p2: [1, 1, 1], p3: [1, 0, 1], p4: [1, 1, 0], p5: [0, 1, 0] },
  },
  {
    title: 'Iniciação ao Teatro Contemporâneo', type: 'course', category: 'Teatro', instructor: 'clara',
    description: 'Jogos teatrais, improvisação, leitura dramática e criação coletiva de cenas.',
    location: 'Sala Cênica', start: -10, end: 50, capacity: 20, minAge: null, status: 'published', time: ['18:00', '20:00'],
    enrollments: [['p15', 'confirmed'], ['p16', 'confirmed'], ['p17', 'confirmed'], ['p13', 'confirmed'],
      ['p18', 'pending'], ['p1', 'cancelled']],
    attendance: { p15: [1, 1], p16: [1, 0], p17: [1, 1], p13: [1, 0] },
  },
  {
    title: 'Dança Popular e Coco do Cariri', type: 'workshop', category: 'Dança', instructor: 'raimundo',
    description: 'Vivência rítmica e coreográfica inspirada nas tradições populares do Cariri.',
    location: 'Pátio Cultural', start: 3, end: 31, capacity: 25, minAge: 14, status: 'published', time: ['16:00', '18:00'],
    enrollments: [['p11', 'pending'], ['p9', 'confirmed'], ['p19', 'pending']],
  },
  {
    title: 'Xilogravura e Gravura em Relevo', type: 'workshop', category: 'Artes Visuais', instructor: 'helena',
    description: 'Entalhe em madeira, entintamento e impressão artesanal de matrizes. Turma pequena.',
    location: 'Ateliê de Artes', start: 5, end: 26, capacity: 3, minAge: 16, status: 'published', time: ['09:00', '12:00'],
    enrollments: [['p8', 'confirmed'], ['p20', 'confirmed'], ['p3', 'pending'], ['p13', 'cancelled']],
  },
  {
    title: 'Canto Coral Juvenil', type: 'course', category: 'Música', instructor: 'antonio',
    description: 'Técnica vocal básica, percepção harmônica e repertório brasileiro em grupo.',
    location: 'Sala de Música 02', start: 2, end: 58, capacity: 10, minAge: 12, status: 'published', time: ['16:30', '18:00'],
    enrollments: [['p12', 'confirmed'], ['p10', 'confirmed'], ['p11', 'confirmed'], ['p7', 'confirmed'],
      ['p9', 'pending'], ['p8', 'pending'], ['p13', 'pending'], ['p4', 'pending']],
  },
  {
    title: 'Sarau Aberto: Poesia, Viola e Cordel', type: 'event', category: 'Música', instructor: 'antonio',
    description: 'Encontro de um dia com apresentações musicais, declamação e microfone aberto.',
    location: 'Auditório Marcus Jussier', start: 10, end: 10, capacity: 60, minAge: null, status: 'published', time: ['18:30', '21:00'],
    enrollments: [['p18', 'confirmed'], ['p5', 'pending']],
  },
  {
    title: 'Desenho de Observação e Aquarela', type: 'course', category: 'Artes Visuais', instructor: 'helena',
    description: 'Estudo de luz, sombra, proporção e mistura de pigmentos. Turma já encerrada.',
    location: 'Ateliê de Artes', start: -60, end: -10, capacity: 14, minAge: null, status: 'published', time: ['09:00', '11:30'],
    enrollments: [['p15', 'confirmed'], ['p19', 'confirmed'], ['p14', 'confirmed'], ['p2', 'cancelled']],
    // p2 came to the first two meetings and then cancelled: the history stays (SPEC-reports, decision O).
    attendance: {
      p15: [1, 1, 1, 1, 1, 1, 1, 1], p19: [1, 1, 0, 1, 1, 0, 1, 1], p14: [1, 0, 1, 1, 0, 1, 1, 0], p2: [1, 0],
    },
  },
  {
    title: 'Laboratório de Dramaturgia e Cena Curta', type: 'workshop', category: 'Teatro', instructor: 'clara',
    description: 'Atividade em planejamento para a montagem cênica do próximo semestre.',
    location: 'Sala Cênica', start: 40, end: 75, capacity: 12, minAge: 15, status: 'draft', time: ['14:00', '17:00'],
    enrollments: [],
  },
  {
    title: 'Fotografia com Celular', type: 'workshop', category: 'Artes Visuais', instructor: 'helena',
    description: 'Composição, luz natural e edição básica no celular. Cancelada por falta de equipamento.',
    location: 'Ateliê de Artes', start: 7, end: 28, capacity: 12, minAge: null, status: 'cancelled', time: ['14:00', '16:00'],
    enrollments: [['p16', 'cancelled'], ['p17', 'cancelled']],
  },
];

const phoneOf = (n) => `889000${String(n).padStart(5, '0')}`; // (88) 90000-0nnn

/** Birth date that gives exactly `age` today (birthday 40 days ago). */
function birthDateFor(age, today) {
  const [y, m, d] = today.split('-');
  const sameDay = `${Number(y) - age}-${m}-${m === '02' && d === '29' ? '28' : d}`;
  return addDays(sameDay, -40);
}

function buildPeople(today) {
  return Object.fromEntries(Object.entries(PEOPLE).map(([key, [name, age, emailUser]], index) => {
    const minor = age < 18;
    return [key, {
      name,
      phone: phoneOf(index + 1),
      email: emailUser ? `${emailUser}@example.com` : null,
      birthDate: birthDateFor(age, today),
      guardianName: minor ? `Responsável por ${name.split(' ')[0]}` : null,
      guardianPhone: minor ? phoneOf(index + 101) : null,
    }];
  }));
}

function buildActivity(spec, today) {
  const startDate = addDays(today, spec.start);
  return {
    ...spec,
    startDate,
    endDate: addDays(today, spec.end),
    schedules: [{ weekday: weekdayOf(startDate), startTime: spec.time[0], endTime: spec.time[1] }],
  };
}

/** The demo must follow the same rules as the app; a mistake here stops the seed. */
function checkPlan(activities, people, today) {
  const fail = (message) => { throw new Error(`Dados de demonstração inválidos: ${message}`); };
  for (const a of activities) {
    const active = a.enrollments.filter(([, status]) => status !== 'cancelled');
    if (active.length > a.capacity) fail(`${a.title} tem mais inscrições ativas que vagas.`);
    if (a.status === 'draft' && a.enrollments.length) fail(`${a.title} é rascunho e tem inscrições.`);
    if (new Set(a.enrollments.map(([key]) => key)).size !== a.enrollments.length) fail(`${a.title} repete uma pessoa.`);
    for (const [key] of a.enrollments) {
      if (a.minAge !== null && ageOn(people[key].birthDate, today) < a.minAge) fail(`${key} abaixo da idade mínima de ${a.title}.`);
    }
    const past = listSessionDates(a).filter((date) => date <= today);
    for (const [key, marks] of Object.entries(a.attendance ?? {})) {
      const status = a.enrollments.find(([k]) => k === key)?.[1];
      if (!status || status === 'pending') fail(`chamada de ${key} em ${a.title} sem inscrição confirmada.`);
      if (marks.length > past.length) fail(`${a.title} tem chamada em encontro futuro.`);
    }
  }
}

/**
 * Inserts the demo data in one BEGIN IMMEDIATE transaction and returns how many rows of each
 * kind were created (all zero when everything already exists).
 */
export function seedDatabase(db, { now = new Date() } = {}) {
  const today = todayInFortaleza(now);
  const people = buildPeople(today);
  const activities = ACTIVITIES.map((spec) => buildActivity(spec, today));
  checkPlan(activities, people, today);

  const q = {
    category: db.prepare('SELECT id FROM categories WHERE name = ?'),
    addCategory: db.prepare('INSERT INTO categories (name) VALUES (?) RETURNING id'),
    instructor: db.prepare('SELECT id FROM instructors WHERE name = ?'),
    addInstructor: db.prepare('INSERT INTO instructors (name, bio, email) VALUES (?, ?, ?) RETURNING id'),
    activity: db.prepare('SELECT id FROM activities WHERE title = ?'),
    addActivity: db.prepare(`INSERT INTO activities
      (title, description, type, category_id, instructor_id, location, start_date, end_date, capacity, min_age, status)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`),
    addSchedule: db.prepare('INSERT INTO activity_schedules (activity_id, weekday, start_time, end_time) VALUES (?, ?, ?, ?)'),
    participant: db.prepare('SELECT id FROM participants WHERE phone = ? AND name = ?'),
    addParticipant: db.prepare(`INSERT INTO participants (name, phone, email, birth_date, guardian_name, guardian_phone)
      VALUES (?, ?, ?, ?, ?, ?) RETURNING id`),
    protocolExists: db.prepare('SELECT 1 FROM enrollments WHERE protocol = ?'),
    addEnrollment: db.prepare(`INSERT INTO enrollments (activity_id, participant_id, protocol, status, consent_at)
      VALUES (?, ?, ?, ?, ?) RETURNING id`),
    addAttendance: db.prepare('INSERT INTO attendance (enrollment_id, session_date, present) VALUES (?, ?, ?)'),
  };
  const created = { categories: 0, instructors: 0, activities: 0, participants: 0, enrollments: 0, attendance: 0 };

  transaction(db, () => {
    const categoryId = new Map(CATEGORIES.map((name) => {
      let row = q.category.get(name);
      if (!row) { row = q.addCategory.get(name); created.categories += 1; }
      return [name, row.id];
    }));
    const instructorId = new Map(INSTRUCTORS.map((i) => {
      let row = q.instructor.get(i.name);
      if (!row) { row = q.addInstructor.get(i.name, i.bio, i.email); created.instructors += 1; }
      return [i.key, row.id];
    }));
    const participantId = (key) => {
      const p = people[key];
      let row = q.participant.get(p.phone, p.name);
      if (!row) {
        row = q.addParticipant.get(p.name, p.phone, p.email, p.birthDate, p.guardianName, p.guardianPhone);
        created.participants += 1;
      }
      return row.id;
    };

    for (const a of activities) {
      if (q.activity.get(a.title)) continue; // the whole bundle already exists
      const id = q.addActivity.get(
        a.title, a.description, a.type, categoryId.get(a.category), instructorId.get(a.instructor), a.location,
        a.startDate, a.endDate, a.capacity, a.minAge, a.status,
      ).id;
      created.activities += 1;
      for (const s of a.schedules) q.addSchedule.run(id, s.weekday, s.startTime, s.endTime);

      const pastMeetings = listSessionDates(a).filter((date) => date <= today);
      for (const [key, status] of a.enrollments) {
        const protocol = generateProtocol((code) => Boolean(q.protocolExists.get(code)));
        const enrollmentId = q.addEnrollment.get(id, participantId(key), protocol, status, now.toISOString()).id;
        created.enrollments += 1;
        (a.attendance?.[key] ?? []).forEach((present, index) => {
          q.addAttendance.run(enrollmentId, pastMeetings[index], present);
          created.attendance += 1;
        });
      }
    }
  });
  return created;
}
