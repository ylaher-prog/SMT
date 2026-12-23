'use strict';

function createSheetConnection({ onSelect, onDisconnect }) {
    const get = id => document.getElementById(id);
    const connection = get('connection');
    const authorize = get('authorizeSheet');
    const select = get('selectSheet');
    const sheetUrl = get('sheetUrl');
    const clientId = get('clientId');
    const tabInput = get('sheetTab');
    const rangeInput = get('sheetRange');
    const signIn = get('googleSignIn');
    const message = get('sheetMessage');
    const originalWorkbook = '1ebe0aBGu3GW4YaURPJbPehfoj12AnWcmcoFVy7hrftw';
    const originalTab = 'Learner Dashboard 2027';
    const originalRange = 'BA2:BH3000';
    const storageKey = 'smt-learner-sheet-connection';
    const headers = [
        ['class group', 'group', 'class group name', 'group name'],
        ['curriculum', 'programme curriculum'],
        ['grade', 'grade year', 'grade or year', 'year'],
        ['learning mode', 'delivery mode', 'mode'],
        ['learners', 'learner count', 'total learners', 'enrolments', 'enrollment'],
        ['male', 'male learners', 'males', 'boys'],
        ['female', 'female learners', 'females', 'girls'],
        ['group id', 'class group id', 'core group id'],
    ];
    let credentials;
    let workbook;
    let source;
    let currentRead;
    let loadingGoogle;
    let saved = {};
    try { saved = JSON.parse(localStorage.getItem(storageKey) || '{}') || {}; } catch {}
    sheetUrl.value = saved.url || `https://docs.google.com/spreadsheets/d/${originalWorkbook}/edit`;
    clientId.value = saved.clientId || '';
    get('googleSetup').open = !clientId.value;

    function parseSheetLink(value) {
        const url = new URL(value);
        const id = url.pathname.match(/^\/spreadsheets\/d\/([A-Za-z0-9_-]+)(?:\/|$)/)?.[1];
        if (url.origin !== 'https://docs.google.com' || !id) throw Error('Paste a Google Sheets workbook link.');
        const gid = url.searchParams.get('gid') || new URLSearchParams(url.hash.slice(1)).get('gid');
        return { id, gid };
    }

    function setUpGoogle() {
        if (window.google?.accounts?.oauth2) return Promise.resolve();
        if (!loadingGoogle) {
            loadingGoogle = new Promise((resolve, reject) => {
                const script = document.createElement('script');
                script.src = 'https://accounts.google.com/gsi/client';
                script.async = true;
                script.onload = resolve;
                script.onerror = () => { script.remove(); reject(Error('Google sign-in could not load.')); };
                document.head.append(script);
            }).catch(error => { loadingGoogle = undefined; throw error; });
        }
        return loadingGoogle;
    }

    function token() {
        if (!credentials || Date.now() >= credentials.expiry) throw Error('Google sign-in expired. Sign in again.');
        return credentials.value;
    }

    async function googleRead(id, path, params, signal) {
        const timeout = AbortSignal.timeout(15_000);
        const response = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${id}${path}?${params}`, {
            headers: { Authorization: `Bearer ${token()}` }, cache: 'no-store', signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
        });
        if (response.status === 401 || response.status === 403) {
            if (response.status === 401) credentials = undefined;
            const error = new Error('Google could not read this workbook. Check your account’s Viewer access and Google Sheets API setup.');
            error.accessDenied = true;
            throw error;
        }
        if (!response.ok) throw Error('Google Sheets could not load the requested data. Check the link or range and try again.');
        return response.json();
    }

    function changeRange() {
        const title = workbook?.tabs.find(item => String(item.sheetId) === tabInput.value)?.title;
        const original = workbook?.id === originalWorkbook && title === originalTab;
        rangeInput.value = original ? originalRange : 'A1:Z3000';
        get('rangeHelp').textContent = original
            ? 'This range uses the original dashboard’s class-group summary.'
            : 'Start with the header row. Include Class Group, Curriculum, Grade, Learning Mode, Learners, Male, Female and Group ID.';
    }

    function setTabs(tabs) {
        tabInput.replaceChildren();
        for (const tab of tabs) tabInput.add(new Option(tab.title, String(tab.sheetId)));
    }

    function disconnect() {
        source = undefined;
        currentRead?.abort();
        onDisconnect();
    }

    async function listTabs(link) {
        const params = new URLSearchParams({ fields: 'sheets(properties(sheetId,title,sheetType))' });
        const result = await googleRead(link.id, '', params);
        const tabs = (result.sheets || []).map(sheet => sheet.properties).filter(tab => tab.sheetType === 'GRID');
        if (!tabs.length) throw Error('This workbook has no readable tabs.');
        workbook = { id: link.id, tabs };
        setTabs(tabs);
        const preferred = (saved.id === link.id && saved.gid != null ? tabs.find(tab => String(tab.sheetId) === saved.gid) : undefined)
            || tabs.find(tab => String(tab.sheetId) === link.gid)
            || (link.id === originalWorkbook ? tabs.find(tab => tab.title === originalTab) : undefined)
            || tabs[0];
        tabInput.value = String(preferred.sheetId);
        changeRange();
        if (saved.id === link.id && saved.gid === tabInput.value && saved.range) rangeInput.value = saved.range;
        select.hidden = false;
    }

    authorize.addEventListener('submit', event => {
        event.preventDefault();
        try {
            const link = parseSheetLink(sheetUrl.value.trim());
            const client = clientId.value.trim();
            if (!/^[A-Za-z0-9_-]+\.apps\.googleusercontent\.com$/.test(client)) {
                get('googleSetup').open = true;
                throw Error('Enter your Google OAuth web client ID.');
            }
            if (!window.google?.accounts?.oauth2) throw Error('Google sign-in is still loading. Try again shortly.');
            signIn.disabled = true;
            message.textContent = 'Waiting for Google sign-in…';
            const fail = text => { message.textContent = text; signIn.disabled = false; };
            const googleClient = window.google.accounts.oauth2.initTokenClient({
                client_id: client,
                scope: 'https://www.googleapis.com/auth/spreadsheets.readonly',
                include_granted_scopes: false,
                error_callback: () => fail('Google sign-in was closed or blocked. Try again.'),
                callback: async result => {
                    if (!result.access_token || result.error) { fail('Google did not grant read-only access. Try again.'); return; }
                    disconnect();
                    select.hidden = true;
                    credentials = { value: result.access_token, expiry: Date.now() + Number(result.expires_in) * 1000 };
                    try {
                        await listTabs(link);
                        message.textContent = 'Choose the tab and range for the dashboard.';
                    } catch (error) {
                        message.textContent = error.message;
                    } finally {
                        signIn.disabled = false;
                    }
                },
            });
            googleClient.requestAccessToken({ prompt: 'select_account' });
        } catch (error) {
            message.textContent = error.message;
            signIn.disabled = false;
        }
    });

    tabInput.addEventListener('change', changeRange);
    select.addEventListener('submit', event => {
        event.preventDefault();
        try {
            const range = rangeInput.value.trim().toUpperCase();
            const bounds = /^([A-Z]{1,2})([1-9]\d{0,5}):([A-Z]{1,2})([1-9]\d{0,5})$/.exec(range);
            const col = label => [...label].reduce((total, letter) => total * 26 + letter.charCodeAt(0) - 64, 0);
            if (!bounds || col(bounds[3]) < col(bounds[1]) || col(bounds[3]) - col(bounds[1]) >= 64
                || Number(bounds[4]) < Number(bounds[2]) || Number(bounds[4]) - Number(bounds[2]) >= 5000) {
                throw Error('Enter a bounded range such as A1:Z3000, up to 64 columns and 5,000 rows.');
            }
            token();
            const tab = workbook.tabs.find(item => String(item.sheetId) === tabInput.value);
            if (!tab) throw Error('Choose a tab from the workbook.');
            currentRead?.abort();
            source = { id: workbook.id, gid: String(tab.sheetId), title: tab.title, range };
            saved = { ...source, url: sheetUrl.value.trim(), clientId: clientId.value.trim() };
            const saveMessage = get('sheetSaveMessage');
            saveMessage.hidden = false;
            try {
                localStorage.setItem(storageKey, JSON.stringify(saved));
                saveMessage.textContent = 'Sheet and tab saved in this browser.';
            } catch {
                saveMessage.textContent = 'Sheet and tab could not be saved. This browser blocked site storage.';
            }
            message.textContent = `${tab.title} · ${range}`;
            connection.hidden = true;
            onSelect(source);
        } catch (error) {
            message.textContent = error.message;
        }
    });

    get('disconnectSheet').addEventListener('click', () => {
        disconnect();
        credentials = undefined;
        select.hidden = true;
        message.textContent = 'Disconnected in this browser.';
        get('sheetSaveMessage').hidden = true;
    });

    function rowsFromHeaders(rows) {
        const normalized = (rows[0] || []).map(value => String(value).trim().toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim());
        const indexes = headers.map(aliases => normalized.findIndex(value => aliases.includes(value)));
        if (indexes.includes(-1)) throw Error('This range does not have the class-group summary columns. Check the header row or use Learner Dashboard 2027 for the original calculations.');
        return rows.slice(1).map(row => indexes.map(index => row[index]));
    }

    return {
        show() {
            const button = get('connect');
            button.hidden = false;
            button.addEventListener('click', () => { connection.hidden = !connection.hidden; });
            signIn.disabled = false;
            setUpGoogle().catch(error => { message.textContent = error.message; });
        },
        isConnected() { return !!source; },
        async read() {
            if (!source) throw Error('Connect a Google Sheet and choose a tab.');
            const controller = new AbortController();
            currentRead = controller;
            const selection = source;
            try {
                const access = await fetch('/api/learner-analytics?access=check', {
                    cache: 'no-store', redirect: 'manual', signal: controller.signal,
                });
                if (!access.ok || (await access.json()).role !== 'smt') {
                    disconnect();
                    throw Error('Sign in to SMT with full Learner Analytics access.');
                }
                const qualified = "'" + selection.title.replace(/'/g, "''") + "'!" + selection.range;
                const params = new URLSearchParams({ valueRenderOption: 'UNFORMATTED_VALUE' });
                const result = await googleRead(selection.id, '/values/' + encodeURIComponent(qualified), params, controller.signal);
                if (source !== selection) throw new DOMException('Sheet selection changed.', 'AbortError');
                const rows = result.values || [];
                return selection.id === originalWorkbook && selection.title === originalTab && selection.range === originalRange
                    ? rows : rowsFromHeaders(rows);
            } catch (error) {
                if (error.accessDenied || !credentials || Date.now() >= credentials.expiry) {
                    disconnect();
                    connection.hidden = false;
                }
                throw error;
            } finally {
                if (currentRead === controller) currentRead = undefined;
            }
        },
    };
}
