export const sandboxSessionPath = '/api/session';
export const adminAssetsPath = '/admin-assets/';

export interface SandboxIdentity {
    email: string;
    isSuperAdmin: boolean;
    canViewLearnerAnalytics?: boolean;
    staff?: StaffAccess;
}

export interface StaffAccess {
    code: string;
    name: string;
    setupId: string;
    phaseHead: boolean;
    week?: {slot:string; group:string; subject:string; phase:string}[];
}
