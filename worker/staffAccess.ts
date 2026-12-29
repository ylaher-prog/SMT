import { employmentStatuses, type SetupData } from '../utils/academicSetup2027';
import type { StaffAccess } from '../utils/sandboxAccess';
import { ledPhases } from './phaseApprovals';

export function resolveStaff(data: SetupData, setupId: string, email: string): StaffAccess | null {
    const address = email.trim().toLowerCase();
    if (!address) return null;
    const matches = data.teachers.filter(row => row.Email?.trim().toLowerCase() === address);
    if (matches.length !== 1) return null;
    const row = matches[0];
    const code = row.Code?.trim();
    if (!code || data.teachers.filter(t => t.Code?.trim().toLowerCase() === code.toLowerCase()).length !== 1) return null;
    const status = row.Status?.trim().toLowerCase();
    if (!['active', 'probation', ...employmentStatuses.map(s => s.toLowerCase())].includes(status)) return null;
    return { code, name: row.Name?.trim() || address, setupId, phaseHead: ledPhases(data, address).length > 0 };
}
