// T19: session dates are computed (never stored) from the period and the schedule weekdays.
// Pure date math on ISO strings in UTC, so the machine's time zone never shifts a day.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { listSessionDates } from '../../src/modules/attendance/sessions.js';

const schedule = (weekday) => ({ weekday, startTime: '14:00', endTime: '16:00' });

describe('listSessionDates', () => {
  test('criterion 1: 01/11 to 15/11 on Tuesdays and Thursdays → exactly those days', () => {
    const dates = listSessionDates({ startDate: '2026-11-01', endDate: '2026-11-15', schedules: [schedule(2), schedule(4)] });
    assert.deepEqual(dates, ['2026-11-03', '2026-11-05', '2026-11-10', '2026-11-12']);
  });

  test('includes the first and last day when they are meeting days; crosses month and year', () => {
    const dates = listSessionDates({ startDate: '2026-12-28', endDate: '2027-01-04', schedules: [schedule(1)] });
    assert.deepEqual(dates, ['2026-12-28', '2027-01-04']);
  });

  test('leap day and two schedules on the same weekday give each date once', () => {
    const dates = listSessionDates({
      startDate: '2028-02-28', endDate: '2028-03-01', schedules: [schedule(2), { ...schedule(2), startTime: '18:00', endTime: '19:00' }, schedule(1)],
    });
    assert.deepEqual(dates, ['2028-02-28', '2028-02-29']);
  });

  test('no schedules or an inverted period → no dates', () => {
    assert.deepEqual(listSessionDates({ startDate: '2026-11-01', endDate: '2026-11-15', schedules: [] }), []);
    assert.deepEqual(listSessionDates({ startDate: '2026-11-15', endDate: '2026-11-01', schedules: [schedule(2)] }), []);
  });

  test('does not depend on the process time zone', () => {
    const previous = process.env.TZ;
    const input = { startDate: '2026-11-01', endDate: '2026-11-15', schedules: [schedule(2), schedule(4)] };
    try {
      for (const tz of ['America/Fortaleza', 'Pacific/Kiritimati', 'Pacific/Pago_Pago']) {
        process.env.TZ = tz;
        assert.deepEqual(listSessionDates(input), ['2026-11-03', '2026-11-05', '2026-11-10', '2026-11-12'], tz);
      }
    } finally {
      if (previous === undefined) delete process.env.TZ; else process.env.TZ = previous;
    }
  });
});
