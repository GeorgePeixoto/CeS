// Pure helpers of the credential badge (public/js/credential-badge.js runs in the browser and in Node).
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { badgeHtml, barcodeBars, initials } from '../../public/js/credential-badge.js';

describe('initials', () => {
  test('first letter of the first and of the last name, upper case', () => {
    assert.equal(initials('Maria Souza'), 'MS');
    assert.equal(initials('joão pedro lima'), 'JL');
  });

  test('keeps accents and ignores extra spaces', () => {
    assert.equal(initials('  Ítalo   Ávila  '), 'ÍÁ');
    assert.equal(initials('érica\tçaldas'), 'ÉÇ');
    assert.equal(initials('Ana Lúcia\n Óliveira'), 'AÓ');
  });

  test('connectors (de, da, do, das, dos, e) are not taken as the last name', () => {
    assert.equal(initials('Maria da Silva'), 'MS');
    assert.equal(initials('Pedro de'), 'P');
    assert.equal(initials('Ana e'), 'A');
    assert.equal(initials('Raimundo Nonato dos Santos'), 'RS');
  });

  test('one name gives one letter; nothing usable gives "?"', () => {
    assert.equal(initials('Xica'), 'X');
    for (const empty of ['', '   ', null, undefined, 42, '— ·']) assert.equal(initials(empty), '?', String(empty));
  });

  test('accents typed as separate combining marks are kept with their letter', () => {
    assert.equal(initials('Érica Lima'), 'ÉL');
  });
});

describe('barcodeBars', () => {
  test('deterministic: the same protocol always gives the same bars', () => {
    assert.deepEqual(barcodeBars('NMJ-7KQ4XP'), barcodeBars('NMJ-7KQ4XP'));
    assert.deepEqual(barcodeBars('nmj-7kq4xp '), barcodeBars('NMJ-7KQ4XP'), 'case and spaces do not matter');
  });

  test('different protocols give different bars', () => {
    const codes = ['NMJ-7KQ4XP', 'NMJ-7KQ4XQ', 'NMJ-ADT4TY', 'NMJ-RR83QE', 'NMJ-NECQ2V'];
    const patterns = new Set(codes.map((c) => barcodeBars(c).map((b) => `${b.kind}${b.width}`).join('')));
    assert.equal(patterns.size, codes.length);
  });

  test('fixed length, bars and gaps alternate, widths 1..3, guard bars at both ends', () => {
    const bars = barcodeBars('NMJ-ADT4TY');
    assert.equal(bars.length, 47);
    bars.forEach((b, i) => {
      assert.equal(b.kind, i % 2 === 0 ? 'bar' : 'gap', `kind at ${i}`);
      assert.ok([1, 2, 3].includes(b.width), `width at ${i}`);
    });
    const guard = [{ kind: 'bar', width: 1 }, { kind: 'gap', width: 1 }, { kind: 'bar', width: 1 }];
    assert.deepEqual(bars.slice(0, 3), guard);
    assert.deepEqual(bars.slice(-3), guard);
  });

  test('works for an empty or missing protocol', () => {
    assert.equal(barcodeBars('').length, 47);
    assert.deepEqual(barcodeBars(undefined), barcodeBars(''));
  });
});

describe('badgeHtml', () => {
  const base = {
    name: 'Ana <b>Souza</b>',
    title: 'Oficina de "Violão"',
    category: 'Música',
    status: 'pending',
    protocol: 'NMJ-7KQ4XP',
    details: ['Sala de Música 01', '11/11/2026 a 06/01/2027', ''],
  };

  test('escapes every text and uses classes only (no style attribute)', () => {
    const html = badgeHtml(base);
    assert.ok(html.includes('Ana &lt;b&gt;Souza&lt;/b&gt;'));
    assert.ok(html.includes('Oficina de &quot;Violão&quot;'));
    assert.ok(!html.includes('<b>'));
    assert.ok(!/style\s*=/.test(html));
    assert.ok(html.includes('cat-musica'));
    assert.ok(html.includes('NMJ-7KQ4XP'));
    assert.ok(html.includes('Apresente este protocolo na recepção do Núcleo.'));
  });

  test('status stamp per enrollment status; empty details are left out', () => {
    assert.ok(badgeHtml(base).includes('Aguardando confirmação'));
    assert.ok(badgeHtml({ ...base, status: 'confirmed' }).includes('Confirmada'));
    assert.ok(badgeHtml({ ...base, status: 'cancelled' }).includes('Cancelada'));
    assert.equal((badgeHtml(base).match(/credential-detail"/g) || []).length, 2);
  });

  test('the flip button holds no other button or link (valid HTML)', () => {
    const html = badgeHtml(base);
    const inside = html.split('<button')[1].split('</button>')[0];
    assert.ok(!/<(a|button|input|select|textarea)\b/.test(inside));
    assert.ok(!/<(div|p|h\d|ul|li)\b/.test(inside), 'only phrasing content inside <button>');
  });
});
