export const sandboxSessionPath = '/api/session';
export const adminAssetsPath = '/admin-assets/';

export interface SandboxIdentity {
    email: string;
    isSuperAdmin: boolean;
    canViewLearnerAnalytics?: boolean;
}
