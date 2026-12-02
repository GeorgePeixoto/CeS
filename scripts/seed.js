// npm run db:seed — applies pending migrations, then inserts the demo data (src/db/seed.js).
// Refused in production: demo data must never reach the real database.
import { openDatabase } from '../src/db/connection.js';
import { migrateDatabase } from '../src/db/migrate.js';
import { seedDatabase } from '../src/db/seed.js';

if (process.env.NODE_ENV?.trim() === 'production') {
  console.error('O seed cria dados de demonstração e não roda em produção (NODE_ENV=production). Nada foi alterado.');
  process.exit(1);
}

const dbPath = process.env.DB_PATH || 'data/nucleo.db';
const db = openDatabase(dbPath);
try {
  const migrations = migrateDatabase(db);
  if (migrations.length) console.log(`Migrações aplicadas: ${migrations.join(', ')}`);
  const c = seedDatabase(db);
  const total = Object.values(c).reduce((sum, n) => sum + n, 0);
  console.log(total === 0
    ? `Seed em ${dbPath}: nada novo (os dados de demonstração já existem; nada foi alterado).`
    : `Seed em ${dbPath}: +${c.categories} categorias, +${c.instructors} instrutores, +${c.activities} atividades, `
      + `+${c.participants} participantes, +${c.enrollments} inscrições, +${c.attendance} presenças.`);
} finally {
  db.close();
}
