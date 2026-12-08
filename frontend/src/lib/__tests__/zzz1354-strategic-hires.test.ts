import { test as it, describe } from 'node:test';
import assert from 'node:assert/strict';
import { seniorRoleOf, isAppointment, priorEmployerOf, personOf, hireOf } from '../strategic-hires';

describe('zzz1354 strategic hires', () => {
  it('reads senior roles, not junior ones', () => {
    assert.equal(seniorRoleOf('Appointment of Mr. A Kumar as Chief Financial Officer'), 'CFO');
    assert.match(String(seniorRoleOf('appointed as Managing Director and CEO')), /Managing Director|CEO/);
    assert.equal(seniorRoleOf('Appointment of Company Secretary and Compliance Officer'), null);
    assert.equal(seniorRoleOf('Appointment of Non-Executive Independent Director'), null);
  });
  it('tells appointments from resignations', () => {
    assert.equal(isAppointment('Appointment of Mr. X as CFO'), true);
    assert.equal(isAppointment('Resignation of Mr. X as CFO'), false);
  });
  it('finds the earlier employer, not the own company', () => {
    assert.match(String(priorEmployerOf('Prior to joining us, he was with Hindustan Unilever Limited for 12 years.', 'Acme Foods Ltd')), /Hindustan Unilever/);
    assert.equal(priorEmployerOf('He was earlier with Acme Foods Limited.', 'Acme Foods Limited'), null);
  });
  it('reads the person', () => {
    assert.equal(personOf('Appointment of Mr. Rakesh Sharma as CFO'), 'Mr. Rakesh Sharma');
  });
  it('builds a hire row from filing line + attachment', () => {
    const r = hireOf({ symbol: 'ACME', at: '2026-12-08T10:00:00Z', title: 'Appointment', text: 'Appointment of Mr. Rakesh Sharma as Chief Financial Officer', url: 'u' },
      'Brief profile: Prior to joining, he was with Goldman Sachs India Limited as Managing Director.', 'Acme Foods Ltd');
    assert.equal(r?.role, 'CFO');
    assert.equal(r?.person, 'Mr. Rakesh Sharma');
    assert.match(String(r?.from), /Goldman Sachs/);
    assert.equal(r?.pdfRead, true);
    assert.equal(hireOf({ symbol: 'X', at: 'a', title: 'Appointment', text: 'Appointment of Company Secretary', url: null }, null), null);
  });
});
