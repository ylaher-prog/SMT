export function readCsv(text: string, delimiter = ',', skipComments = true) {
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
        } else if (!quoted && (character === delimiter || character === '\n')) {
            row.push(field.trim());
            field = '';
            if (character === '\n') {
                if (row.some(Boolean) && (!skipComments || !row[0].startsWith('#'))) rows.push(row);
                row = [];
            }
        } else {
            field += character;
        }
    }
    if (quoted) throw new Error('A quoted CSV field is incomplete.');
    return rows;
}

export function readUploadCsv(text: string) {
    const header = text.trimStart().split(/\r?\n/, 1)[0];
    const delimiter = [',', ';', '\t'].reduce((best, candidate) => {
        const fieldCount = (separator: string) => header.split(new RegExp(`${separator}(?=(?:(?:[^"]*"){2})*[^"]*$)`)).length;
        return fieldCount(candidate) > fieldCount(best) ? candidate : best;
    }, ',');
    return readCsv(text, delimiter, false);
}
