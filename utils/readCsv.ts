export function readCsv(text: string) {
    const rows: string[][] = [];
    let row: string[] = [];
    let field = '';
    let quoted = false;
    const input = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n') + '\n';
    for (let index = 0; index < input.length; index++) {
        const character = input[index];
        if (character === '"' && quoted && input[index + 1] === '"') {
            field += '"';
            index++;
        } else if (character === '"' && (quoted || !field)) {
            quoted = !quoted;
        } else if (!quoted && (character === ',' || character === '\n')) {
            row.push(field.trim());
            field = '';
            if (character === '\n') {
                if (row.some(Boolean) && !row[0].startsWith('#')) rows.push(row);
                row = [];
            }
        } else {
            field += character;
        }
    }
    if (quoted) throw new Error('A quoted CSV field is incomplete.');
    return rows;
}
