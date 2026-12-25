import React from 'react';
import type { Teacher } from '../types';
import { Fieldset, PrimaryButton } from './FormControls';

interface NotificationSettingsManagerProps {
    currentUser: Teacher;
    setTeachers: React.Dispatch<React.SetStateAction<Teacher[]>>;
}

const NotificationSettingsManager: React.FC<NotificationSettingsManagerProps> = ({ currentUser, setTeachers }) => {
    const preferences = currentUser.notificationPreferences || { emailDigest: 'daily', pushEnabled: false };

    const handleChange = (field: keyof typeof preferences, value: any) => {
        const newPreferences = { ...preferences, [field]: value };
        setTeachers(prev => prev.map(t => t.id === currentUser.id ? { ...t, notificationPreferences: newPreferences } : t));
    };
    
    return (
        <div className="space-y-6 rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-700 dark:bg-slate-900 sm:p-6">
            <h3 className="text-2xl font-semibold tracking-tight">Notification preferences</h3>
            <Fieldset legend="Email Digests">
                <p className="text-sm text-gray-500 dark:text-gray-400 mb-3">
                    Receive a summary of your notifications via email.
                </p>
                <select aria-label="Email digest frequency"
                    value={preferences.emailDigest} 
                    onChange={e => handleChange('emailDigest', e.target.value)}
                    className="w-full sm:w-64 p-2.5 border rounded-md dark:bg-slate-700 dark:border-slate-600"
                >
                    <option value="daily">Daily Summary</option>
                    <option value="weekly">Weekly Summary</option>
                    <option value="none">Never</option>
                </select>
            </Fieldset>
            
            <Fieldset legend="Push Notifications">
                 <p className="text-sm text-gray-500 dark:text-gray-400 mb-3">
                    Manage your push notification preference.
                </p>
                <PrimaryButton onClick={() => handleChange('pushEnabled', !preferences.pushEnabled)} className={preferences.pushEnabled ? '!bg-red-600 hover:!bg-red-700' : ''}>
                    {preferences.pushEnabled ? 'Disable Push Notifications' : 'Enable Push Notifications'}
                </PrimaryButton>
            </Fieldset>

        </div>
    );
};

export default NotificationSettingsManager;
