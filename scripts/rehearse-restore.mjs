// Node 24+. Reconstruct downloaded data in memory without writing school records to disk.
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

const [academicFile, workspaceFile] = process.argv.slice(2);
if (!academicFile || !workspaceFile) throw Error('Supply the academic JSON file, then its matching workspace JSON file.');
const read = path => JSON.parse(readFileSync(path, 'utf8'));
const academic = read(academicFile);
const workspace = read(workspaceFile);
assert.equal(academic.format,'smt-academic-v1');
assert.equal(workspace.setupId,academic.setup.id,'Select exports from the same setup');
assert.ok(academic.setup.id && Number.isInteger(academic.record.version) && Array.isArray(academic.record.data.teachers));
assert.ok(workspace.sections && typeof workspace.sections === 'object' && !Array.isArray(workspace.sections));
const db = new DatabaseSync(':memory:');
db.exec('CREATE TABLE records (kind TEXT, name TEXT, version INTEGER, content TEXT CHECK(json_valid(content)), PRIMARY KEY(kind,name))');
const write = db.prepare('INSERT INTO records VALUES(?,?,?,?)');
const select = db.prepare('SELECT version,content FROM records WHERE kind=? AND name=?');
function restore(kind,key,version,content) {
    assert.ok(Number.isSafeInteger(version) && version >= 0);
    write.run(kind,key,version,content);
    const row = select.get(kind,key);
    if (row.version !== version || row.content !== content) throw Error('Read-back mismatch');
}
restore('academic',academic.setup.id,academic.record.version,JSON.stringify(academic.record));
for (const [key, value] of academic.entries) {
    const desk = key.startsWith('desk:' + JSON.stringify(academic.setup.id) + ':');
    assert.ok(desk || ['review','week','rules','changes'].some(kind =>
        key.startsWith('phase-'+kind+':['+JSON.stringify(academic.setup.id)+',')));
    restore(desk ? 'desk' : 'phase',key,0,JSON.stringify(value));
}
for (const [name, section] of Object.entries(workspace.sections)) {
    restore('workspace',name,section.version,section.content);
}
assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check,'ok');
console.log('Offline read-back successful',db.prepare('SELECT kind,count(*) AS records FROM records GROUP BY kind').all());
db.close();
