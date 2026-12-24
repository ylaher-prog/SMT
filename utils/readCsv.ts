import { CsvImportError } from './csvIssues';

export function readCsv(text: string, delimiter = ',', skipComments = true, lineNumbers?: number[], issues?: CsvImportError[]) {
    const rows: string[][] = [];
    let row: string[] = [];
    let field = '';
    let quoted = false;
    let line = 1;
    let rowLine = 1;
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
                if (row.some(Boolean) && (!skipComments || !row[0].startsWith('#'))) {
                    rows.push(row);
                    lineNumbers?.push(rowLine);
                }
                rowLine = line + 1;
                row = [];
            }
        } else {
            field += character;
        }
        if (character === '\n') line++;
    }
    if (quoted) {
        const issue = new CsvImportError('This quoted field is missing a closing quote.', rows.length, [row.length]);
        if (!issues) throw issue;
        issues.push(issue);
        rows.push([...row, field.trimEnd()]);
        lineNumbers?.push(rowLine);
    }
    return rows;
}

export function readUploadCsv(text: string, lineNumbers?: number[], issues?: CsvImportError[]) {
    const header = text.trimStart().split(/\r?\n/, 1)[0];
    const delimiter = [',', ';', '\t'].reduce((best, candidate) => {
        const fieldCount = (separator: string) => header.split(new RegExp(`${separator}(?=(?:(?:[^"]*"){2})*[^"]*$)`)).length;
        return fieldCount(candidate) > fieldCount(best) ? candidate : best;
    }, ',');
    return readCsv(text, delimiter, false, lineNumbers, issues);
}
