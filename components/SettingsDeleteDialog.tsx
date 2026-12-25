import SettingsDialog from './SettingsDialog';

export function DeletionImpact({ removed, linked = [], blocked, error }: {
    removed: string[];
    linked?: string[];
    blocked?: string;
    error?: string;
}) {
    return <div className="space-y-4 text-sm">
        <section aria-label="What will be removed" className="space-y-1">
            <h3 className="font-semibold">What will be removed</h3>
            <ul className="list-disc space-y-1 pl-5">{removed.map(item => <li key={item}>{item}</li>)}</ul>
        </section>
        <section aria-label="Linked records" className="space-y-1">
            <h3 className="font-semibold">Linked records</h3>
            {linked.length ? <ul className="list-disc space-y-1 pl-5">{linked.map(item => <li key={item}>{item}</li>)}</ul>
                : <p>No linked records found.</p>}
        </section>
        {(blocked || error) && <p role="alert" className="rounded-md bg-red-50 p-3 text-red-800 dark:bg-red-950 dark:text-red-200">{error || blocked}</p>}
    </div>;
}

export function DeleteDialogActions({ onClose, onConfirm, confirmLabel = 'Delete', blocked = false, busy = false }: {
    onClose: () => void;
    onConfirm: () => void;
    confirmLabel?: string;
    blocked?: boolean;
    busy?: boolean;
}) {
    return <div className="mt-5 flex flex-wrap justify-end gap-2">
        <button type="button" disabled={busy} className="rounded-md border border-slate-300 px-3 py-2 text-sm dark:border-slate-600" onClick={onClose}>Cancel</button>
        <button type="button" disabled={busy || blocked} className="rounded-md bg-red-700 px-3 py-2 text-sm font-semibold text-white hover:bg-red-800 disabled:opacity-50" onClick={onConfirm}>
            {busy ? 'Saving…' : confirmLabel}
        </button>
    </div>;
}

export default function SettingsDeleteDialog({ title, onClose, onConfirm, confirmLabel, busy, ...impact }: {
    title: string;
    onClose: () => void;
    onConfirm: () => void;
    confirmLabel?: string;
    busy?: boolean;
} & Parameters<typeof DeletionImpact>[0]) {
    return <SettingsDialog title={title} onClose={onClose} compact busy={busy}>
        <DeletionImpact {...impact} />
        <DeleteDialogActions onClose={onClose} onConfirm={onConfirm} confirmLabel={confirmLabel} blocked={Boolean(impact.blocked)} busy={busy} />
    </SettingsDialog>;
}
