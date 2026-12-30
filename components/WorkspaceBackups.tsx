import { useState } from 'react';
import { workspaceCloudPath } from '../utils/workspaceCloud';
import { defaultSetupId } from '../utils/setupCatalogue';

export default function WorkspaceBackups({ setup = defaultSetupId }: { setup?: string }) {
    const [days, setDays] = useState<string[]>();
    const [message, setMessage] = useState('');
    const path = workspaceCloudPath + '?setup=' + encodeURIComponent(setup);
    async function load() {
        setMessage('Checking saved copies…');
        try {
            const response = await fetch(path + '&checkpoint=list', {cache:'no-store',redirect:'error'});
            if (!response.ok) throw Error();
            const result = await response.json();
            if (!Array.isArray(result.days)) throw Error();
            setDays(result.days);
            setMessage(result.days.length ? '' : 'No previous copies yet.');
        } catch { setMessage('Could not load saved copies. Check your sign-in and retry.'); }
    }
    return <section className="rounded-xl border bg-white p-5 dark:bg-slate-800">
        <h3 className="text-lg font-semibold">Management workspace backups</h3>
        <p className="my-2 text-sm">Downloads include confidential management records for the current setup.
            Store them securely. Download the academic archive separately for setup, phase approvals and confidential staff leave, tasks and notices. Supabase accounts need their own backup.</p>
        <div className="flex flex-wrap gap-4 text-sm font-medium underline">
            <a href={path} download={`smt-${setup}-current.json`}>Download saved workspace</a>
            <a href={'/api/academic-setup/2027?view=archive&id='+encodeURIComponent(setup)} download>Download academic archive</a>
            <button type="button" onClick={load}>View previous copies</button>
        </div>
        <p role="status">{message}</p>
        {days?.map(day => <a key={day} className="mt-2 block text-sm underline"
            href={path+'&checkpoint='+encodeURIComponent(day)} download={`smt-${setup}-${day}.json`}>
            Before the first edit on {day} (UTC)
        </a>)}
    </section>;
}
