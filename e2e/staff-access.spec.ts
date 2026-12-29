import { test, expect } from '@playwright/test';
import { initialSetup2027, type SetupData } from '../utils/academicSetup2027';
import { resolveStaff } from '../worker/staffAccess';

const person = { Code: 'A', Name: 'Alice', Email: ' Alice@example.org ', Status: 'Permanent', Position: 'PH' };
const data: SetupData = {
    ...initialSetup2027.data,
    teachers: [person],
    positions: [{ Code: 'PH', CanHeadPhase: 'Yes' }],
    phases: [{ Code: 'SP', Lead: 'A' }],
};
const resolve = (teachers: SetupData['teachers']) => resolveStaff({ ...data, teachers }, 'year', 'alice@example.org');

test('verified staff use the active roster and phase leadership requires an eligible position and lead', () => {
    expect(resolveStaff(data, 'year', 'ALICE@EXAMPLE.ORG')).toEqual({
        code: 'A', name: 'Alice', setupId: 'year', phaseHead: true,
    });
    expect(resolve([{ ...person, Position: 'T' }])?.phaseHead).toBe(false);
    expect(resolve([{ ...person, Code: 'B' }])?.phaseHead).toBe(false);
    expect(resolveStaff(data, 'year', 'unknown@example.org')).toBeNull();
});

test('missing, ambiguous and unavailable staff identities cannot start a session', () => {
    expect(resolve([])).toBeNull();
    expect(resolve([person, { ...person, Code: 'B' }])).toBeNull();
    expect(resolve([person, { ...person, Email: 'other@example.org', Code: 'a' }])).toBeNull();
    expect(resolve([{ ...person, Code: ' ' }])).toBeNull();
    for (const Status of ['', 'Unknown', 'On Leave', 'Exited', 'Inactive']) {
        expect(resolve([{ ...person, Status }])).toBeNull();
    }
});
