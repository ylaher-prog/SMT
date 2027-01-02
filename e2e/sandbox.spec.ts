import { readFile } from 'node:fs/promises';
import { expect, test, type Locator } from '@playwright/test';

async function selectCsv(input: Locator, files: Parameters<Locator['setInputFiles']>[0], confirm = true) {
  await input.setInputFiles(files);
  const preview = input.page().getByRole('dialog', { name: 'Review CSV import' });
  await expect(preview).toBeVisible();
  if (confirm) {
    await preview.getByRole('button', { name: 'Confirm import', exact: true }).click();
    await expect(preview).toBeHidden();
  }
}

// Budget for multi-step browser workflows on shared CI. Individual assertions keep their normal deadlines.
test.describe.configure({ timeout: 60_000 });

test.beforeEach(async ({ page }) => {
  await page.route(/^https?:\/\/(?!127\.0\.0\.1:4173\/)/, route => route.abort());
});

test('uses the dashboard and staff directory without backend access', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));

  await page.goto('/');
  await expect(page.getByText('Sample data.', { exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Teacher Workload Distribution' })).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Workspace' })).toHaveCSS('display', 'block');
  await expect(page.locator('aside')).toHaveCSS('background-color', 'rgb(11, 32, 66)');

  const activeTeachers = page.getByText('Active Teachers', { exact: true }).locator('..');
  await expect(activeTeachers).toHaveText(/Active Teachers[1-9]\d*/);
  await page.getByRole('combobox', { name: 'Mode', exact: true }).selectOption('Live');
  await expect(activeTeachers).toHaveText('Active Teachers2');
  await expect(page.getByText('Learners in Class Groups', { exact: true }).locator('..')).toHaveText('Learners in Class Groups61');
  await page.getByRole('button', { name: 'Maximise workspace' }).click();
  await expect(page.getByRole('navigation', { name: 'Workspace' })).toBeHidden();
  const mode = page.getByRole('combobox', { name: 'Mode', exact: true });
  await expect(mode).toBeHidden();
  await page.getByRole('button', { name: 'School and filters' }).click();
  await expect(mode).toHaveValue('Live');
  await page.getByRole('button', { name: 'Restore workspace' }).click();
  await expect(page.getByRole('navigation', { name: 'Workspace' })).toBeVisible();
  await expect(mode).toHaveValue('Live');
  await page.getByRole('button', { name: /Overloaded Staff/ }).click();
  await expect(page.getByRole('heading', { name: 'Staff Directory (1)' })).toBeVisible();
  await page.getByRole('button', { name: 'Dashboard', exact: true }).click();
  await page.getByRole('combobox', { name: 'Mode', exact: true }).selectOption('Flipped Afternoon');
  await expect(activeTeachers).toHaveText('Active Teachers0');
  await expect(page.getByText('No active teachers match these filters.')).toBeVisible();

  await page.getByRole('button', { name: 'Academic Team', exact: true }).click();
  await expect(page.getByRole('heading', { name: /Staff Directory \([1-9]\d*\)/ })).toBeVisible();
  await expect(page.getByRole('combobox', { name: 'Mode', exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Operations' }).click();
  await expect(page.getByRole('button', { name: 'Procurement', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Dashboard', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Teacher Workload Distribution' })).toBeVisible();
  expect(errors).toEqual([]);
});

test('keeps the mobile navigation and main content usable', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');

  const navigation = page.getByRole('navigation', { name: 'Workspace' });
  await expect(navigation).toBeHidden();
  await page.getByRole('button', { name: 'Open navigation' }).click();
  await expect(navigation).toBeVisible();
  await navigation.getByRole('button', { name: 'Academic Team', exact: true }).click();
  await expect(navigation).toBeHidden();
  await expect(page.getByRole('heading', { name: 'Academic Team', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: /Staff Directory \([1-9]\d*\)/ })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
});

test('reassigns an overloaded Senior Phase teacher and reopens the saved plan', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Allocations', exact: true }).click();
  await expect(page.getByRole('combobox', { name: 'Phase', exact: true })).toHaveValue('phase-1');
  const gradeEight = page.locator('section').filter({
    has: page.getByRole('heading', { name: 'Grade 8A', exact: true }),
  });
  const mathematics = gradeEight.getByRole('combobox', { name: /Mathematics/ });
  await expect(mathematics).toHaveValue('teacher-01');
  await expect(gradeEight.getByText('Live periods 21 of 18 · 3 over capacity').first()).toBeVisible();

  await mathematics.selectOption('subject-leader-01');
  await expect(mathematics).toHaveValue('subject-leader-01');
  await expect(gradeEight.getByText('Live periods 17 of 18').first()).toBeVisible();
  await expect(gradeEight.getByText(/over capacity/)).toHaveCount(0);
  await expect(page.getByText('Workspace saved in this browser')).toBeVisible();

  await page.reload();
  await page.getByRole('button', { name: 'Allocations', exact: true }).click();
  await expect(mathematics).toHaveValue('subject-leader-01');
  await expect(gradeEight.getByText('Live periods 17 of 18').first()).toBeVisible();
});

test('fills an open subject using a teacher with capacity', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Allocations', exact: true }).click();
  const gradeEightPhysics = page.getByRole('combobox', { name: /Grade 8A · Physics/ });
  await gradeEightPhysics.selectOption('unassigned');
  await expect(page.getByText('2 classes · 5 of 6 subjects assigned · 1 open')).toBeVisible();
  await page.getByRole('button', { name: 'Fill open slots', exact: true }).click();
  await expect(gradeEightPhysics).toHaveValue('phase-head-01');
  await expect(page.getByText('2 classes · 6 of 6 subjects assigned · 0 open')).toBeVisible();
});

test('uses the configured teacher capacity in allocations', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.goto('/?settings=2026');
  await page.getByRole('button', { name: 'Teacher capacity', exact: true }).click();
  await page.getByRole('combobox', { name: 'Teacher', exact: true }).selectOption('teacher-01');
  await page.getByRole('spinbutton', { name: 'Live periods', exact: true }).fill('23');

  await page.getByRole('button', { name: 'Allocations', exact: true }).click();
  await expect(page.getByText('Live periods 21 of 23').first()).toBeVisible();
});

async function importSetupTables(page: import('@playwright/test').Page, contents: Record<string, string>) {
  const steps = page.getByRole('navigation', { name: '2027 setup steps' });
  for (const [index, [table, csv]] of Object.entries(contents).entries()) {
    const isBaseItem = ['Academic years', 'Curricula', 'Grades', 'Delivery modes'].includes(table);
    if (isBaseItem) await page.getByRole('navigation', { name: 'Base Items tables' }).getByRole('button', { name: table, exact: true }).click();
    else await steps.getByRole('button', { name: new RegExp(table) }).click();
    await selectCsv(page.getByLabel(`Import ${table} CSV`, { exact: true }), {
      name: 'fixture.csv', mimeType: 'text/csv', buffer: Buffer.from(csv),
    });
    await expect(page.getByText(`2027 setup saved as version ${index + 1}.`, { exact: true })).toBeVisible();
  }
  await steps.getByRole('button', { name: /Base Items/ }).click();
}

test('imports individual CSVs into academic setup', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  const steps = page.getByRole('navigation', { name: '2027 setup steps' });
  await expect(steps.getByRole('button')).toHaveCount(9);
  const pageHeader = page.getByRole('banner');
  await expect(pageHeader.getByRole('heading', { name: 'Settings' })).toBeVisible();
  await expect(pageHeader.getByRole('combobox', { name: 'School', exact: true })).toHaveCount(0);
  await expect(pageHeader.getByRole('combobox', { name: 'Academic Year', exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Expand sidebar' }).click();
  await expect(page.getByRole('button', { name: 'Collapse sidebar' })).toHaveAttribute('aria-expanded', 'true');
  await page.getByRole('button', { name: 'Collapse sidebar' }).click();
  await expect(page.getByRole('button', { name: 'Expand sidebar' })).toHaveAttribute('aria-expanded', 'false');
  await expect(steps.getByRole('button', { name: /Programmes/ })).toBeDisabled();
  await expect(page.getByRole('button', { name: /Next · Programmes/ })).toBeDisabled();
  await page.getByRole('button', { name: 'Setup guide', exact: true }).click();
  const guide = page.getByRole('dialog', { name: 'Complete Academic Setup' });
  await expect(guide.getByText(/Select any subject departments they belong to/)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(guide).toBeHidden();
  await importSetupTables(page, {
    "Academic years": "Year\n2027 SH Jan-Dec",
    "Curricula": "ID,CurriculumName\nCUR,Demo Curriculum",
    "Grades": "Grade\n5",
    "Delivery modes": "Mode\nLive",
    "Programmes": "Code,ProgramName,AcademicYear,Curriculum,Grade,SubjectCodes,SubjectNames,Description\nP1,Demo Programme,2027 SH Jan-Dec,Demo Curriculum,5,S1;S2,Mathematics;Science,",
    "Subjects": "CourseCode,CourseSubjectName,Type,TeamName,TeamLeader,Curricula,Grades,Periods\nS1,Mathematics,Core,,,Demo Curriculum,5,Live:4\nS2,Science,Core,,,Demo Curriculum,5,Live:4",
  });
  await expect(steps.getByRole('button', { name: /Summary & Audit/ })).toBeDisabled();
  await expect(steps.getByRole('button', { name: /Groups/ })).toBeEnabled();
  await expect(page.getByText('4 of 8 steps complete')).toBeVisible();
  const upload = async (section: string, content: string) => {
    await steps.getByRole('button', { name: new RegExp(section) }).click();
    await selectCsv(page.getByLabel(['Groups', 'Hierarchy'].includes(section) ? `Import ${section} CSV` : `Import AI Studio ${section} CSV`, { exact: true }), {
      name: 'fixture.csv', mimeType: 'text/csv', buffer: Buffer.from(content),
    });
  };
  await upload('Groups', [
    'name,program,mode,learnerCapacity,subjects,academicYear,addToTimetable',
    'Class A,P1,Live,18,S1;S2,2027 SH Jan-Dec,true',
    'Class B,P1,Live,18,,2027 SH Jan-Dec,true',
    'Old class,P1,Live,20,,2026,true',
  ].join('\n'));
  await expect(page.getByText('2 imported · 1 rows skipped.', { exact: true })).toBeVisible();
  const saveNotifications = page.getByRole('status', { name: 'Save notifications' });
  await expect(saveNotifications).toContainText('CSV import complete. 2 imported');
  const content = await page.getByRole('main').boundingBox();
  const notificationDock = await saveNotifications.boundingBox();
  expect(content!.y + content!.height).toBeLessThanOrEqual(notificationDock!.y);
  const groupTable = page.getByRole('region', { name: 'Groups table' });
  await expect(groupTable.getByRole('columnheader', { name: 'Maximum learners' })).toBeVisible();
  await expect(groupTable.getByRole('row', { name: /Class A/ })).toContainText('Mathematics, Science');
  await expect(groupTable.getByRole('cell', { name: '18', exact: true })).toHaveCount(2);
  await page.getByRole('region', { name: 'Groups', exact: true }).getByRole('button', { name: 'Filters', exact: true }).click();
  await page.getByRole('region', { name: 'Groups', exact: true }).getByRole('combobox', { name: 'Delivery mode', exact: true }).selectOption('Live');
  await expect(page.getByRole('button', { name: 'Clear filters', exact: true })).toBeVisible();
  await expect(groupTable.getByRole('cell', { name: 'Class A', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Clear filters', exact: true }).click();
  await page.getByRole('searchbox', { name: 'Search' }).fill('Class B');
  await expect(groupTable.getByRole('cell', { name: 'Class B', exact: true })).toBeVisible();
  await expect(groupTable.getByRole('cell', { name: 'Class A', exact: true })).toHaveCount(0);
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'CSV', exact: true }).click();
  await page.getByRole('button', { name: 'Export filtered CSV', exact: true }).click();
  const exported = await download;
  expect(exported.suggestedFilename()).toBe('groups-2027.csv');
  expect((await readFile((await exported.path())!, 'utf8')).split('\r\n')).toEqual([
    '"Programme","Mode","GroupName","Maximum learners","Subjects"',
    '"P1","Live","Class B","18","S1;S2"',
  ]);
  await page.getByRole('button', { name: 'Clear filters', exact: true }).click();
  await expect(groupTable.getByRole('cell', { name: 'Class A', exact: true })).toBeVisible();
  const template = page.waitForEvent('download');
  await page.getByRole('button', { name: 'CSV', exact: true }).click();
  await page.getByRole('button', { name: 'Template', exact: true }).click();
  const groupTemplate = await template;
  expect(groupTemplate.suggestedFilename()).toBe('groups-template.csv');
  expect(await readFile((await groupTemplate.path())!, 'utf8')).toBe('"Programme","Mode","GroupName","Maximum learners"');
  await selectCsv(page.getByLabel('Import Groups CSV', { exact: true }), {
    name: 'groups-2027.csv', mimeType: 'text/csv',
    buffer: Buffer.from('Programme,Mode,GroupName,Learners\nP1,Live,Class B,501'),
  });
  await expect(groupTable.getByRole('cell', { name: '501', exact: true })).toBeVisible();
  await upload('Hierarchy', 'ID,PositionName,ReportsTo,Permissions,Can head phases\ninst,Phase Head,None,,Yes\nregular,Teacher,None,,');
  await expect(page.getByText('2 imported.', { exact: true })).toBeVisible();
  await expect(steps.getByRole('button', { name: /Teachers/ })).toBeDisabled();
  await steps.getByRole('button', { name: /Phases/ }).click();
  await selectCsv(page.getByLabel('Import Phases CSV', { exact: true }), {
    name: 'fixture-phases.csv', mimeType: 'text/csv', buffer: Buffer.from('Code,Name,Grades\nPH1,Senior Phase,5'),
  });
  await upload('Teachers', 'Full Name,Employee Code,Position,Programmes,Max Learners,Max Periods By Mode,Phases\nDemo Teacher,T1,Phase Head,P1,25,Live:4,Senior Phase');
  const teacher = page.getByRole('region', { name: 'Teachers table' }).getByRole('row', { name: /Demo Teacher/ });
  await expect(teacher).toContainText('Live: 4');
  await expect(teacher).toContainText('PH1');
  await expect(steps.getByRole('button', { name: /Allocations/ })).toHaveCount(0);
  await expect(steps.getByRole('button', { name: /Summary & Audit/ })).toBeDisabled();
  await page.getByRole('combobox', { name: 'Senior Phase', exact: true }).selectOption('T1');
  await expect(steps.getByRole('button', { name: /Summary & Audit/ })).toBeEnabled();
  await steps.getByRole('button', { name: /Summary & Audit/ }).click();
  await page.getByRole('button', { name: 'Complete Setup', exact: true }).click();
  await expect(page.getByText('2027 academic setup completed.')).toBeVisible();
  await steps.getByRole('button', { name: /Subjects/ }).click();
  const deleteSubjects = page.getByRole('button', { name: 'Remove all', exact: true });
  await page.getByRole('searchbox', { name: 'Search' }).fill('Mathematics');
  await deleteSubjects.click();
  const confirmation = page.getByRole('dialog');
  await expect(confirmation).toContainText('every subject (2), including any hidden by filters');
  await expect(confirmation).toContainText('subject allocations (0)');
  await confirmation.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(page.getByRole('cell', { name: 'Mathematics', exact: true })).toBeVisible();
  await deleteSubjects.click();
  await confirmation.getByRole('button', { name: 'Remove all subjects', exact: true }).click();
  await expect(page.getByText('Subjects cleared.', { exact: true })).toBeVisible();
  await page.reload();
  await steps.getByRole('button', { name: /Subjects/ }).click();
  await expect(deleteSubjects).toBeDisabled();
  await expect(page.getByText('Import a CSV or use Add subject.')).toBeVisible();
  await steps.getByRole('button', { name: /Programmes/ }).click();
  await expect(page.getByRole('region', { name: 'Programmes table' }).getByRole('cell', { name: 'P1', exact: true })).toBeVisible();
  await page.goto('/?settings=2026');
  await expect(page.getByRole('button', { name: 'Teacher capacity', exact: true })).toBeVisible();
});

test('shares curriculum and mode colours across Base Items, Allocations, and Dashboard', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.goto('/?settings=2026');
  await page.getByRole('button', { name: 'Choose colour for British', exact: true }).click();
  const curriculum = page.getByRole('dialog', { name: 'Colour for British', exact: true });
  await curriculum.getByRole('button', { name: 'Indigo', exact: true }).click();
  await curriculum.getByRole('button', { name: 'Save colour' }).click();
  await page.getByRole('button', { name: 'Choose colour for Live', exact: true }).click();
  const mode = page.getByRole('dialog', { name: 'Colour for Live', exact: true });
  await mode.getByRole('textbox', { name: 'Hex code' }).fill('#16A085');
  await mode.getByRole('button', { name: 'Save colour' }).click();
  await page.getByRole('button', { name: 'Phases & hierarchy', exact: true }).click();
  await page.getByRole('button', { name: 'Choose colour for Senior Phase', exact: true }).click();
  const phasePicker = page.getByRole('dialog', { name: 'Colour for Senior Phase', exact: true });
  await phasePicker.getByRole('button', { name: 'Violet', exact: true }).click();
  await phasePicker.getByRole('button', { name: 'Save colour' }).click();
  await page.getByRole('button', { name: 'Allocations', exact: true }).click();
  await expect(page.getByRole('combobox', { name: 'Phase', exact: true })).toHaveCSS('border-inline-start-color', 'rgb(124, 58, 237)');
  const gradeEight = page.locator('section').filter({ has: page.getByRole('heading', { name: 'Grade 8A', exact: true }) });
  await expect(gradeEight.locator('[data-academic-colour="#4F46E5"]')).toHaveText('British');
  await expect(gradeEight.locator('[data-academic-colour="#16A085"]').first()).toHaveText('Live');
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Learners by curriculum' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Learners by delivery mode' })).toBeVisible();
  await page.getByRole('combobox', { name: 'Mode', exact: true }).selectOption('Live');
  await expect(page.getByRole('combobox', { name: 'Mode', exact: true })).toHaveCSS('border-inline-start-color', 'rgb(22, 160, 133)');
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  const baseItems = page.getByRole('navigation', { name: 'Base Items tables' });
  await baseItems.getByRole('button', { name: 'Delivery modes', exact: true }).click();
  await selectCsv(page.getByLabel('Import Delivery modes CSV'), {
    name: 'modes.csv', mimeType: 'text/csv', buffer: Buffer.from('Mode\nLive'),
  });
  await expect(page.getByRole('region', { name: 'Delivery modes table' }).locator('[data-academic-colour="#16A085"]')).toHaveText('Live');
  await page.getByRole('button', { name: 'Choose colour for Live', exact: true }).click();
  await page.getByRole('dialog', { name: 'Colour for Live', exact: true }).getByRole('button', { name: 'Remove colour' }).click();
  await expect(page.getByRole('region', { name: 'Delivery modes table' }).locator('[data-academic-colour]')).toHaveCount(0);
});

test('previews every source column in the legacy teacher CSV import', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.goto('/?settings=2026');
  await page.getByRole('button', { name: 'Teachers', exact: true }).click();
  await page.getByRole('button', { name: 'Bulk Import Teachers', exact: true }).click();
  const bulk = page.getByRole('dialog');
  await bulk.getByLabel('Upload CSV file').setInputFiles({
    name: 'teachers.csv', mimeType: 'text/csv',
    buffer: Buffer.from('Full Name;Email;Notes\n"Sample; Teacher";sample@example.com;"A ""quoted"" note"'),
  });
  const csv = bulk.getByRole('table', { name: 'CSV data' });
  await expect(csv.getByRole('cell', { name: 'Sample; Teacher', exact: true })).toBeVisible();
  await expect(csv.getByRole('cell', { name: 'A "quoted" note', exact: true })).toBeVisible();
  await expect(bulk.getByRole('alert')).toContainText('Header row 1');
  await expect(bulk.getByRole('alert')).toContainText('Missing required CSV header for "employmentstatus"');
  await bulk.getByLabel('Upload CSV file').setInputFiles({
    name: 'staff.csv', mimeType: 'text/csv',
    buffer: Buffer.from('Full Name,Email,Employment Status,Position\n\nSample Teacher,sample@example.com,Unknown,Unknown Position'),
  });
  await expect(bulk.getByRole('alert')).toContainText('Row 3 · Employment Status');
  await expect(bulk.getByRole('alert')).toContainText('Row 3 · Position');
  await expect(bulk.getByRole('alert')).toContainText('“Unknown Position”');
  await expect(csv.getByRole('cell', { name: 'Unknown', exact: true })).toHaveAttribute('data-csv-issue', 'true');
  await expect(bulk.getByRole('button', { name: 'Import 0 Records' })).toBeDisabled();
  await bulk.getByRole('button', { name: 'Cancel', exact: true }).click();
  await page.getByRole('button', { name: 'Bulk Import Teachers', exact: true }).click();
  await expect(page.getByRole('table', { name: 'CSV data' })).toHaveCount(0);
});

test('generates programmes from curriculum grades and protects existing class links', async ({ page }) => {
  await page.goto('/');
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await button('Settings').click();
  await importSetupTables(page, {
    "Academic years": "Year\n2027 SH Jan-Dec",
    "Curricula": "ID,CurriculumName\nCUR,Demo Curriculum",
    "Grades": "Grade\n5\n6",
    "Delivery modes": "Mode\nLive\nFlipped Morning",
    "Programmes": "Code,ProgramName,AcademicYear,Curriculum,Grade,SubjectCodes,SubjectNames,Description\nKEEP-P5,Existing Grade 5,2027 SH Jan-Dec,Demo Curriculum,5,S1,Mathematics,",
    "Subjects": "CourseCode,CourseSubjectName,Type,TeamName,TeamLeader,Curricula,Grades,Periods\nS1,Mathematics,Language,,,Demo Curriculum,5;6,Live:4;Flipped Morning:4",
  });
  await button('Subject Types').click();
  await button('Add subject type').click();
  await page.getByLabel('Type name').fill('Modern Languages');
  await button('Save type').click();
  await button('Edit Language').click();
  await page.getByLabel('Type name').fill('Languages');
  await button('Save type').click();
  await button('Remove Languages').click();
  await expect(button('Remove type')).toBeDisabled();
  await page.getByLabel('Move 1 linked subject to').selectOption('Modern Languages');
  await button('Remove type').click();
  await expect(button('Remove Languages')).toHaveCount(0);
  await page.reload();
  await button('Settings').click();
  await button('Programme Rules').click();
  const rules = page.getByRole('table', { name: 'Grade and mode rules for Demo Curriculum' });
  await rules.getByRole('checkbox', { name: 'Offer grade 5' }).check();
  await expect(button('Generate programmes')).toBeDisabled();
  await rules.getByRole('checkbox', { name: 'Grade 5: Live' }).check();
  await rules.getByRole('checkbox', { name: 'Offer grade 6' }).check();
  await rules.getByRole('checkbox', { name: 'Grade 6: Flipped Morning' }).check();
  await button('Generate programmes').click();
  await expect(page.getByText(/1 programme generated/)).toBeVisible();
  const steps = page.getByRole('navigation', { name: '2027 setup steps' });
  await steps.getByRole('button', { name: /Programmes/ }).click();
  const programmeTable = page.getByRole('table', { name: '' });
  await expect(programmeTable.getByRole('row', { name: /KEEP-P5/ })).toContainText('Live');
  await expect(programmeTable.getByRole('row', { name: /CUR-6-Y27/ })).toContainText('Flipped Morning');
  await expect(programmeTable.getByRole('row', { name: /KEEP-P5/ })).toContainText('1');
  await button('Auto-Link Subjects').click();
  await steps.getByRole('button', { name: /Subjects/ }).click();
  const subjects = page.getByRole('region', { name: 'Subjects table' });
  await button('Edit S1').click();
  const subjectType = page.getByRole('dialog').getByRole('combobox', { name: 'Type', exact: true });
  await expect(subjectType).toHaveValue('Modern Languages');
  await expect(subjectType.getByRole('option')).toHaveText(['Select subject type', 'Core', 'Elective', 'Mandatory Elective', 'Modern Languages']);
  await subjectType.selectOption('Core');
  await page.getByRole('spinbutton', { name: 'Weekly periods for Live', exact: true }).fill('5');
  await button('Save subject').click();
  await expect(subjects.getByText('Live: 5', { exact: true })).toBeVisible();
  await expect(subjects.getByText('Flipped Morning: 4', { exact: true })).toBeVisible();
  const templateDownload = page.waitForEvent('download');
  await page.getByRole('button', { name: 'CSV', exact: true }).click();
  await button('Template').click();
  const subjectHeader = '"CourseCode","CourseSubjectName","Type","Curricula","Grades","Periods"';
  expect(await readFile((await (await templateDownload).path())!, 'utf8')).toBe(subjectHeader);
  await selectCsv(page.getByLabel('Import Subjects CSV'), {
    name: 'subjects.csv', mimeType: 'text/csv', buffer: Buffer.from('CourseCode,Periods\nS1,Live:6;Flipped Morning:4'),
  });
  await expect(subjects.getByText('Live: 6', { exact: true })).toBeVisible();
  await steps.getByRole('button', { name: /Groups/ }).click();
  const groupImport = page.getByLabel('Import Groups CSV');
  const uploadClass = async (mode: string) => selectCsv(groupImport, {
    name: 'classes.csv', mimeType: 'text/csv',
    buffer: Buffer.from(mode === 'Live'
      ? 'Programme,Mode,GroupName,Learners\nKEEP-P5,Live,Group A,20'
      : `Programme,Mode,GroupName,Learners\nKEEP-P5,${mode},Group A,twenty\nMISSING-PROGRAMME,Live,Group B,10\nKEEP-P5,Live,Short row`),
  }, mode === 'Live');
  await uploadClass('Flipped Morning');
  const invalidPreview = page.getByRole('dialog', { name: 'Review CSV import' });
  await expect(invalidPreview.getByRole('alert')).toContainText('outside the rules');
  await expect(invalidPreview.getByRole('button', { name: 'Confirm import' })).toBeDisabled();
  await expect(invalidPreview.getByRole('alert')).toContainText('Row 2 · Mode');
  await expect(invalidPreview.getByRole('alert')).toContainText('Row 2 · Learners');
  await expect(invalidPreview.getByRole('alert')).toContainText('“twenty”');
  await expect(invalidPreview.getByRole('alert')).toContainText('Row 3 · Programme');
  await expect(invalidPreview.getByRole('alert')).toContainText('“MISSING-PROGRAMME”');
  await expect(invalidPreview.getByRole('alert')).toContainText('Row 4 · Learners');
  await expect(invalidPreview.getByRole('list', { name: 'CSV import errors' }).getByRole('listitem')).toHaveCount(4);
  await expect(invalidPreview.getByRole('cell', { name: 'Flipped Morning', exact: true })).toHaveAttribute('data-csv-issue', 'true');
  await expect(invalidPreview.getByRole('cell', { name: 'Group A', exact: true })).toBeVisible();
  await invalidPreview.getByRole('button', { name: 'Cancel', exact: true }).click();
  await uploadClass('Live');
  await expect(steps.getByRole('button', { name: /Hierarchy/ })).toHaveAttribute('aria-current', 'step');
  await steps.getByRole('button', { name: /Groups/ }).click();
  await expect(page.getByRole('region', { name: 'Groups table' }).getByRole('cell', { name: 'Group A' })).toBeVisible();
  await steps.getByRole('button', { name: /Base Items/ }).click();
  await rules.getByRole('checkbox', { name: 'Grade 5: Live' }).uncheck();
  await rules.getByRole('checkbox', { name: 'Grade 5: Flipped Morning' }).check();
  await button('Generate programmes').click();
  await expect(page.getByRole('alert')).toContainText('Group A');
  await expect(page.getByText(/2027 setup saved as version [0-9]+/)).toBeVisible();
  await steps.getByRole('button', { name: /Hierarchy/ }).click();
  await selectCsv(page.getByLabel('Import Hierarchy CSV'), {
    name: 'positions.csv', mimeType: 'text/csv', buffer: Buffer.from('ID,PositionName,ReportsTo,Permissions\nlead,Subject Lead,None,'),
  });
  await steps.getByRole('button', { name: /Phases/ }).click();
  await selectCsv(page.getByLabel('Import Phases CSV', { exact: true }), {
    name: 'phases.csv', mimeType: 'text/csv', buffer: Buffer.from('Code,Name,Grades\nPH1,Senior Phase,5'),
  });
  await steps.getByRole('button', { name: /Teachers/ }).click();
  await selectCsv(page.getByLabel('Import AI Studio Teachers CSV'), {
    name: 'teachers.csv', mimeType: 'text/csv',
    buffer: Buffer.from('Code,Name,Position,Programmes,TeachingSubjects,LeadSubjects\nT1,Alex Morgan,lead,KEEP-P5,S1,S1'),
  });
  await steps.getByRole('button', { name: /Subjects/ }).click();
  await expect(subjects.getByRole('columnheader', { name: /^Team/ })).toHaveCount(0);
  await expect(subjects.getByRole('cell', { name: 'Alex Morgan', exact: true })).toHaveCount(0);
  const exportDownload = page.waitForEvent('download');
  await page.getByRole('button', { name: 'CSV', exact: true }).click();
  await button('Export CSV').click();
  const exported = await readFile((await (await exportDownload).path())!, 'utf8');
  expect(exported.split('\r\n')).toEqual([
    subjectHeader, '"S1","Mathematics","Core","Demo Curriculum","5;6","Live:6;Flipped Morning:4"',
  ]);
  await selectCsv(page.getByLabel('Import Subjects CSV'), {
    name: 'roundtrip.csv', mimeType: 'text/csv', buffer: Buffer.from(exported),
  });
  await expect(page.getByText('1 imported.', { exact: true })).toBeVisible();
  await expect(subjects.getByText('Live: 6', { exact: true })).toBeVisible();

  await steps.getByRole('button', { name: /Programmes/ }).click();
  await button('Edit KEEP-P5').click();
  const editor = page.getByRole('dialog', { name: 'Edit programme' });
  const code = editor.getByLabel('Programme code', { exact: true });
  await code.fill('CUR-6-Y27');
  await button('Save programme').click();
  await expect(editor.getByRole('alert')).toContainText('Programme code CUR-6-Y27 is already in use.');
  await code.fill('RENAMED-P5');
  await button('Save programme').click();
  await expect(editor).toBeHidden();
  await expect(page.getByRole('cell', { name: 'RENAMED-P5', exact: true })).toBeVisible();
  const savedProgrammeLinks = () => page.evaluate(() => {
    const data = JSON.parse(localStorage.getItem('smt.setup-2027.v1')!).data;
    return [data.groups[0].Programme, data.phases[0].Programmes, data.teachers[0].Programmes];
  });
  expect(await savedProgrammeLinks()).toEqual(['RENAMED-P5', 'RENAMED-P5', 'RENAMED-P5']);

  const programmeUpload = page.getByLabel('Import Programmes CSV', { exact: true });
  await selectCsv(programmeUpload, {
    name: 'old-format-programmes.csv', mimeType: 'text/csv',
    buffer: Buffer.from('Code,ProgramName,AcademicYear,Curriculum,Grade\nCSV-P5,Existing Grade 5,2027 SH Jan-Dec,Demo Curriculum,5'),
  }, false);
  const renamePreview = page.getByRole('dialog', { name: 'Review CSV import' });
  await expect(renamePreview.getByRole('alert')).toContainText('Use Original programme code to rename it and keep its links.');
  await renamePreview.getByRole('button', { name: 'Cancel', exact: true }).click();
  await selectCsv(programmeUpload, {
    name: 'programme-rename.csv', mimeType: 'text/csv',
    buffer: Buffer.from('Programme code,Original programme code\nCSV-P5,RENAMED-P5'),
  });
  await page.reload();
  await steps.getByRole('button', { name: /Programmes/ }).click();
  await expect(page.getByRole('cell', { name: 'CSV-P5', exact: true })).toBeVisible();
  await expect(page.getByRole('cell', { name: 'RENAMED-P5', exact: true })).toHaveCount(0);
  expect(await savedProgrammeLinks()).toEqual(['CSV-P5', 'CSV-P5', 'CSV-P5']);
});

test('opens each next setup step and saves automatic programme links', async ({ page }) => {
  test.setTimeout(180_000);
  await page.goto('/?settings=2027');
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  const steps = page.getByRole('navigation', { name: '2027 setup steps' });
  const currentStep = (name: RegExp) => expect(steps.getByRole('button', { name })).toHaveAttribute('aria-current', 'step');
  const importTable = (label: string, csv: string) => selectCsv(page.getByLabel(`Import ${label} CSV`, { exact: true }), {
    name: 'setup.csv', mimeType: 'text/csv', buffer: Buffer.from(csv),
  });
  await importSetupTables(page, {
    'Academic years': 'Year\n2027 SH Jan-Dec',
    Curricula: 'ID,CurriculumName\nBIC,British International\nCAPS,CAPS',
    Grades: 'Grade\n5',
    'Delivery modes': 'Mode\nLive\nSelf-Paced\nFlipped Morning',
  });
  await button('Programme Rules').click();
  await expect(button('Prefill from programmes')).toHaveCount(0);
  await expect(button('Auto-link grades and rebuild rules')).toHaveCount(0);
  await page.getByRole('combobox', { name: 'Curriculum', exact: true }).selectOption('CAPS');
  await page.getByRole('checkbox', { name: 'Offer grade 5', exact: true }).check();
  await page.getByRole('checkbox', { name: 'Grade 5: Live', exact: true }).check();
  await page.getByRole('checkbox', { name: 'Grade 5: Self-Paced', exact: true }).check();
  await button('Generate programmes').click();
  await currentStep(/Programmes/);
  const generated = page.getByRole('region', { name: 'Programmes table' }).getByRole('row', { name: /CAPS-5-Y27/ });
  await expect(generated.getByRole('cell', { name: '5', exact: true })).toBeVisible();
  await expect(generated).toContainText('Live');
  await expect(generated).toContainText('Self-Paced');
  await button('Next · Subjects').click();
  await currentStep(/Subjects/);
  await expect(steps.getByRole('button', { name: /Groups/ })).toBeDisabled();
  await button('Add subject').click();
  const addEntryDialog = page.getByRole('dialog', { name: 'New subject' });
  await expect(addEntryDialog).toBeVisible();
  const subjectEditor = addEntryDialog.locator('form');
  await subjectEditor.getByRole('combobox', { name: 'Type', exact: true }).selectOption('Mandatory Elective');
  await subjectEditor.getByRole('textbox', { name: 'Subject code', exact: true }).fill('MTH');
  await subjectEditor.getByRole('textbox', { name: 'Subject', exact: true }).fill('Math');
  await subjectEditor.getByRole('button', { name: 'Curricula', exact: true }).click();
  await subjectEditor.getByRole('checkbox', { name: 'CAPS', exact: true }).check();
  await subjectEditor.getByRole('button', { name: 'Grades', exact: true }).click();
  await subjectEditor.getByRole('checkbox', { name: '5', exact: true }).check();
  await subjectEditor.getByRole('spinbutton', { name: 'Weekly periods for Live', exact: true }).fill('4');
  await subjectEditor.getByRole('spinbutton',{name:'Weekly periods for Self-Paced'}).fill('2');
  await subjectEditor.getByRole('spinbutton', { name: 'Weekly periods for Flipped Morning', exact: true }).fill('2');
  await expect(subjectEditor.getByRole('region', { name: 'Programme links' })).toContainText('CAPS · 5');
  await button('Save subject').click();
  await currentStep(/Subject Departments/);
  await button('Add subject department').click();
  const department = page.locator('form');
  await department.getByRole('textbox', { name: 'Department code' }).fill('MATH');
  await department.getByRole('textbox', { name: 'Department name' }).fill('Mathematics');
  const picker = department.getByRole('group', { name: 'Department subjects' });
  await picker.getByRole('combobox', { name: 'Curriculum', exact: true }).selectOption('CAPS');
  await picker.getByRole('combobox', { name: 'Grade', exact: true }).selectOption('5');
  const searchSubjects = picker.getByRole('searchbox', { name: 'Search subjects' });
  await searchSubjects.fill('missing subject');
  await expect(picker.getByText('No subjects match these filters.')).toBeVisible();
  await searchSubjects.fill('MTH');
  await picker.getByRole('checkbox', { name: 'MTH · Math', exact: true }).check();
  await picker.getByRole('checkbox', { name: 'Show selected only' }).check();
  await expect(picker.getByRole('checkbox', { name: 'MTH · Math', exact: true })).toBeChecked();
  await button('Save subject department').click();
  const departmentRow = page.getByRole('region', { name: 'Subject Departments table' }).getByRole('row', { name: /Mathematics/ });
  await expect(departmentRow.getByRole('cell', { name: 'Math', exact: true })).toBeVisible();
  await expect(departmentRow.getByRole('cell', { name: 'Unassigned', exact: true })).toBeVisible();
  await steps.getByRole('button', { name: /Subjects/ }).click();
  await importTable('Subjects', 'CourseCode,CourseSubjectName,Curricula,Grades,Periods\nPE,Physical Education,CAPS,5,\nBIC-MTH,International Math,British International,5,');
  await expect(page.getByText('2 imported.', { exact: true })).toBeVisible();
  await steps.getByRole('button', { name: /Subject Departments/ }).click();
  await importTable('Subject Departments', 'Code,Name,Subjects\nPE-DEPT,Sport,PE');
  await steps.getByRole('button', { name: /Groups/ }).click();
  await button('Add group').click();
  await expect(page.locator('form').getByRole('combobox', { name: 'Delivery mode', exact: true })).toBeDisabled();
  await page.locator('form').getByRole('combobox', { name: 'Programme', exact: true }).selectOption('CAPS-5-Y27');
  const modes = page.locator('form').getByRole('combobox', { name: 'Delivery mode', exact: true });
  await expect(modes.getByRole('option')).toHaveText(['Select a delivery mode', 'Live', 'Self-Paced']);
  await modes.selectOption('Live');
  await expect(page.getByRole('region', { name: 'Group subjects' })).toContainText('Math');
  await page.getByRole('textbox', { name: 'Group name', exact: true }).fill('CAPS Class A');
  await page.getByRole('spinbutton', { name: 'Maximum learners', exact: true }).fill('101');
  await button('Save group').click();
  await currentStep(/Hierarchy/);
  await steps.getByRole('button', { name: /Groups/ }).click();
  await importTable('Groups', 'Programme,Mode,GroupName,Learners\nCAPS-5-Y27,Self-Paced,CAPS Self-Paced,15');
  await expect(page.getByText('1 imported.', { exact: true })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Groups table' }).getByRole('cell', { name: 'CAPS Self-Paced', exact: true })).toBeVisible();
  await steps.getByRole('button', { name: /Hierarchy/ }).click();
  await button('Add position').click();
  const positionForm = page.locator('form');
  const manager = positionForm.getByRole('combobox', { name: 'Reports to', exact: true });
  await expect(manager.locator('option:checked')).toHaveText('SMT');
  await expect(manager).toHaveValue('');
  const positionCode = positionForm.getByRole('textbox', { name: 'Position code', exact: true });
  await positionCode.fill('TEACH-01');
  await positionForm.getByRole('textbox', { name: 'Position', exact: true }).fill('Phase Head');
  await positionForm.getByRole('checkbox', { name: 'Can head subject departments' }).check();
  const canHeadPhases = positionForm.getByRole('checkbox', { name: 'Can head phases' });
  await expect(canHeadPhases).not.toBeChecked();
  await canHeadPhases.check();
  await button('Save position').click();
  await currentStep(/Phases/);
  await steps.getByRole('button', { name: /Hierarchy/ }).click();
  await button('Add position').click();
  await positionCode.fill('AST-01');
  await positionForm.getByRole('textbox', { name: 'Position', exact: true }).fill('Assistant');
  await expect(manager.locator('option[value="TEACH-01"]')).toHaveText('Phase Head');
  await manager.selectOption('TEACH-01');
  await button('Save position').click();
  const hierarchy = page.getByRole('region', { name: 'Hierarchy table' });
  await expect(hierarchy.getByRole('row', { name: /Assistant/ })).toContainText('Phase Head');
  await button('Edit TEACH-01').click();
  await expect(manager.locator('option[value="AST-01"]')).toHaveCount(0);
  await button('Cancel').click();
  const templateDownload = page.waitForEvent('download');
  await page.getByRole('button', { name: 'CSV', exact: true }).click();
  await button('Template').click();
  const headers = '"Position code","Position","Reports to","Can head subject departments","Can head phases"';
  expect(await readFile((await (await templateDownload).path())!, 'utf8')).toBe(headers);
  const hierarchyDownload = page.waitForEvent('download');
  await page.getByRole('button', { name: 'CSV', exact: true }).click();
  await button('Export CSV').click();
  const hierarchyCsv = await readFile((await (await hierarchyDownload).path())!, 'utf8');
  expect(hierarchyCsv.split('\r\n')).toEqual([headers, '"TEACH-01","Phase Head","SMT","Yes","Yes"', '"AST-01","Assistant","Phase Head","",""']);
  await importTable('Hierarchy', hierarchyCsv);
  await expect(page.getByText('2 imported.', { exact: true })).toBeVisible();
  await expect(steps.getByRole('button', { name: /Teachers/ })).toBeDisabled();
  await steps.getByRole('button', { name: /Phases/ }).click();
  await importTable('Phases', 'Code,Name,Grades\nPH1,Example Phase,5');
  await currentStep(/Teachers/);
  await selectCsv(page.getByLabel('Import AI Studio Teachers CSV'), {
    name: 'invalid-teachers.csv', mimeType: 'text/csv',
    buffer: Buffer.from('Code,Name,Position,Email address,Joined date,Teaching subjects (optional)\nEX1,Valid Example,AST-01,,,\n\nEX2,Invalid Example,AST-01,bad-email,2027-02-30,MTH;UNKNOWN-1;UNKNOWN-2'),
  }, false);
  const teacherPreview = page.getByRole('dialog', { name: 'Review CSV import' });
  await expect(teacherPreview.getByRole('alert')).toContainText('Row 4 · Email address');
  await expect(teacherPreview.getByRole('cell', { name: 'bad-email', exact: true })).toHaveAttribute('data-csv-issue', 'true');
  await expect(teacherPreview.getByRole('alert')).toContainText('“bad-email”');
  const subjectCell = teacherPreview.getByRole('cell', { name: 'MTH;UNKNOWN-1;UNKNOWN-2', exact: true });
  await expect(subjectCell.locator('mark')).toHaveText(['UNKNOWN-1', 'UNKNOWN-2']);
  await expect(teacherPreview.getByRole('alert')).toContainText('“UNKNOWN-1”, “UNKNOWN-2”');
  await expect(teacherPreview.getByRole('alert')).not.toContainText('“MTH”');
  await expect(teacherPreview.getByRole('list', { name: 'CSV import errors' }).getByRole('listitem')).toHaveCount(3);
  await expect(teacherPreview.getByRole('alert')).toContainText('Row 4 · Joined date');
  await expect(teacherPreview.getByRole('cell', { name: '2027-02-30', exact: true })).toHaveAttribute('data-csv-issue', 'true');
  await expect(teacherPreview.getByRole('button', { name: 'Confirm import' })).toBeDisabled();
  await teacherPreview.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(page.getByRole('cell', { name: 'Valid Example', exact: true })).toHaveCount(0);
  await importTable('AI Studio Teachers', 'Code,Name,Position,Subject departments\nT2,Ordinary Teacher,AST-01,MATH');
  await expect(page.getByText('Enable Can head phases for a position in Hierarchy, then assign that position to a teacher.')).toBeVisible();
  const phaseHead = page.getByRole('combobox', { name: 'Example Phase', exact: true });
  await expect(phaseHead).toHaveCount(0);
  await importTable('AI Studio Teachers', 'Code,Name,Position,TeachingSubjects\nT1,Example Teacher,TEACH-01,MTH');
  await expect(phaseHead.getByRole('option')).toHaveText(['Select a Phase Head', 'Example Teacher · T1']);
  const teacherForm = page.locator('form');
  await button('Edit T2').click();
  const editTeacher = page.getByRole('dialog', { name: 'Edit teacher', exact: true });
  await expect(editTeacher).toBeVisible();
  const departmentPicker = teacherForm.getByRole('group', { name: 'Employment', exact: true })
    .getByRole('button', { name: 'Department head for', exact: true });
  const teacherPosition = teacherForm.getByRole('combobox', { name: 'Position code', exact: true });
  await expect(teacherForm.getByRole('button', { name: 'Department head for', exact: true })).toHaveCount(0);
  await teacherPosition.selectOption('TEACH-01');
  await expect(departmentPicker).toBeVisible();
  await teacherPosition.selectOption('AST-01');
  await expect(departmentPicker).toHaveCount(0);
  await expect(teacherForm.locator('fieldset > legend')).toHaveText([
    'Teacher details', 'Employment', 'Teaching assignments', 'Workload', 'Weekly period limits by delivery mode',
  ]);
  const birthDate = teacherForm.getByLabel('Date of birth', { exact: true });
  const joinedDate = teacherForm.getByLabel('Joined date', { exact: true });
  await expect(birthDate).toHaveValue('');
  await expect(joinedDate).toHaveValue('');
  await teacherForm.getByRole('textbox', { name: 'Teacher name', exact: true }).fill('Classroom Teacher');
  await button('Save teacher').click();
  await expect(editTeacher).toBeHidden();
  await expect(page.getByRole('status', { name: 'Save notifications' })).toContainText('Academic Setup saved.');
  await expect(page.getByRole('cell', { name: 'Classroom Teacher', exact: true })).toBeVisible();
  await button('Edit T1').click();
  await departmentPicker.click();
  await teacherForm.getByRole('checkbox', { name: 'MATH · Mathematics' }).check();
  const phasePicker = teacherForm.getByRole('button', { name: 'Phase code', exact: true });
  const subjectPicker = teacherForm.getByRole('button', { name: 'Teaching subjects (optional)', exact: true });
  const phaseChoice = teacherForm.getByRole('checkbox', { name: 'PH1 · Example Phase' });
  await expect(subjectPicker).toBeDisabled();
  await phasePicker.click();
  await phaseChoice.check();
  await subjectPicker.click();
  const subjectOptions = teacherForm.getByRole('group', { name: 'Teaching subjects (optional) options' });
  await expect(subjectOptions.getByRole('checkbox')).toHaveCount(1);
  await expect(subjectOptions.getByRole('checkbox', { name: 'MTH · Math', exact: true })).toBeChecked();
  await expect(subjectOptions.getByRole('checkbox', { name: 'PE · Physical Education', exact: true })).toHaveCount(0);
  await phasePicker.click();
  await phaseChoice.uncheck();
  await expect(subjectPicker).toBeDisabled();
  await phaseChoice.check();
  await subjectPicker.click();
  await expect(subjectOptions.getByRole('checkbox', { name: 'PE · Physical Education', exact: true })).toHaveCount(0);
  await subjectOptions.getByRole('checkbox', { name: 'MTH · Math', exact: true }).check();
  const employment = teacherForm.getByRole('combobox', { name: 'Employment status', exact: true });
  await expect(employment.getByRole('option')).toHaveText(['Select employment status', 'Permanent', 'Part Time', 'Locum', 'Contract']);
  await employment.selectOption('Part Time');
  const teacherEmail = teacherForm.getByRole('textbox', { name: 'Email address', exact: true });
  await teacherEmail.fill('teacher@example');
  await button('Save teacher').click();
  await expect(teacherForm.getByRole('alert')).toContainText('Enter a valid email address.');
  await teacherEmail.fill('teacher@example.com');
  const gender = teacherForm.getByRole('combobox', { name: 'Gender', exact: true });
  await expect(gender.getByRole('option')).toHaveText(['Select gender', 'Male', 'Female']);
  await gender.selectOption('Female');
  await teacherForm.getByLabel('Date of birth', { exact: true }).fill('1990-05-17');
  const today = new Date();
  const birthdayPassed = today.getMonth() > 4 || (today.getMonth() === 4 && today.getDate() >= 17);
  await expect(teacherForm.getByText(`Age ${today.getFullYear() - 1990 - Number(!birthdayPassed)}`, { exact: true })).toBeVisible();
  await teacherForm.getByLabel('Joined date', { exact: true }).fill('2027-01-11');
  await expect(teacherForm.getByRole('button', { name: 'Programmes', exact: true })).toHaveCount(0);
  await expect(teacherForm.getByRole('button', { name: 'Subjects led', exact: true })).toHaveCount(0);
  await expect(teacherForm.getByRole('button', { name: 'Preferred grades', exact: true })).toHaveCount(0);
  await button('Save teacher').click();
  const teacherRow = page.getByRole('region', { name: 'Teachers table' }).getByRole('row', { name: /Example Teacher/ });
  await expect(teacherRow).toContainText('PH1');
  await expect(teacherRow.getByRole('cell', { name: 'teacher@example.com', exact: true })).toBeVisible();
  await expect(teacherRow).toContainText('Part Time');
  await expect(teacherRow).toContainText('2027-01-11');
  await phaseHead.selectOption('T1');
  await currentStep(/Summary & Audit/);
  await expect(steps.getByRole('button', { name: /Allocations/ })).toHaveCount(0);
  await steps.getByRole('button', { name: /Teachers/ }).click();
  await importTable('AI Studio Teachers', 'Staff code,Teacher name,Position code,Join date\nT1,Example Teacher,TEACH-01,2027-01-11');
  await expect(page.getByText('1 imported.', { exact: true })).toBeVisible();
  await expect(teacherRow.getByRole('cell', { name: 'MTH', exact: true })).toBeVisible();
  const teacherTemplate = page.waitForEvent('download');
  await page.getByRole('button', { name: 'CSV', exact: true }).click();
  await button('Template').click();
  const teacherHeaders = await readFile((await (await teacherTemplate).path())!, 'utf8');
  expect(teacherHeaders).toContain('"Teacher name","Email address","Position code","Phase code"');
  await expect(page.getByRole('region', { name: 'Teachers table' }).getByRole('columnheader', { name: 'Phase code', exact: true })).toBeVisible();
  expect(teacherHeaders).toContain('"Gender","Date of birth","Teaching subjects (optional)","Max number of learners"');
  expect(teacherHeaders).toContain('"Joined date"');
  expect(teacherHeaders).toContain('"Subject departments"');
  await button('Edit T1').click();
  const learnerLimit = teacherForm.getByRole('combobox', { name: 'Max number of learners', exact: true });
  await expect(learnerLimit.getByRole('option')).toHaveText([
    'Use default (250)', '0-100', '100-150', '150-200', '200-250', '250-300', '300-350', '350-400', '400-450', '450-500', '500+',
  ]);
  await learnerLimit.selectOption('0-100');
  await teacherForm.getByRole('button', { name: 'Remove MTH · Math', exact: true }).click();
  await teacherForm.getByRole('button', { name: 'Subject departments', exact: true }).click();
  const membershipChoices = teacherForm.getByRole('group', { name: 'Subject departments options' });
  await membershipChoices.getByRole('checkbox', { name: 'MATH · Mathematics', exact: true }).check();
  await membershipChoices.getByRole('checkbox', { name: 'PE-DEPT · Sport', exact: true }).check();
  await teacherForm.getByRole('spinbutton', { name: 'Weekly period limit for Live', exact: true }).fill('10');
  await expect(teacherForm.getByRole('spinbutton', { name: 'Weekly period limit for Flipped Morning', exact: true })).toHaveValue('');
  await button('Save teacher').click();
  await expect(teacherRow).toContainText('Live: 10');
  const teacherDownload = page.waitForEvent('download');
  await page.getByRole('button', { name: 'CSV', exact: true }).click();
  await button('Export CSV').click();
  const teacherCsv = await readFile((await (await teacherDownload).path())!, 'utf8');
  expect(teacherCsv).toContain('"Teaching subjects (optional)"');
  expect(teacherCsv).toContain('"PH1","Female","1990-05-17","","0-100","Part Time","2027-01-11","Live:10","MATH","MATH;PE-DEPT"');
  expect(teacherCsv).not.toContain('"Programmes"');
  expect(teacherCsv).toContain('"Example Teacher","teacher@example.com","TEACH-01"');
  await importTable('AI Studio Teachers', teacherCsv.replace('teacher@example.com', 'updated@example.com'));
  await expect(page.getByText('2 imported.', { exact: true })).toBeVisible();
  await page.reload();
  await steps.getByRole('button', { name: /Subject Departments/ }).click();
  await expect(departmentRow.getByRole('cell', { name: 'Example Teacher', exact: true })).toBeVisible();
  await steps.getByRole('button', { name: /Teachers/ }).click();
  await expect(teacherRow).toContainText('2027-01-11');
  await expect(teacherRow.getByRole('cell', { name: 'updated@example.com', exact: true })).toBeVisible();
  await expect(teacherRow.getByRole('cell', { name: 'Female', exact: true })).toBeVisible();
  await expect(teacherRow.getByRole('cell', { name: '1990-05-17', exact: true })).toBeVisible();
  await expect(teacherRow.getByRole('cell', { name: 'MATH', exact: true })).toBeVisible();
  await expect(teacherRow).toContainText('Live: 10');
  await expect(teacherRow.getByRole('cell', { name: 'Mathematics, Sport', exact: true })).toBeVisible();
  await expect(page.getByRole('row', { name: /Classroom Teacher/ }).getByRole('cell', { name: 'Mathematics', exact: true })).toBeVisible();
  await expect(teacherRow.getByRole('cell', { name: 'MTH', exact: true })).toHaveCount(0);
  await expect(teacherRow.getByRole('cell', { name: '0-100', exact: true })).toBeVisible();
  await button('Edit T2').click();
  await expect(birthDate).toHaveValue('');
  await expect(joinedDate).toHaveValue('');
  await button('Cancel').click();
  await button('Edit T1').click();
  await learnerLimit.selectOption('100-150');
  await button('Save teacher').click();
  await expect(teacherRow.getByRole('cell', { name: '100-150', exact: true })).toBeVisible();
  await steps.getByRole('button', { name: /Summary & Audit/ }).click();
  await currentStep(/Summary & Audit/);
  await button('Complete Setup').click();
  await expect(page.getByText('2027 academic setup completed.')).toBeVisible();
  await steps.getByRole('button', { name: /Hierarchy/ }).click();
  await button('Edit TEACH-01').click();
  await positionCode.fill('TEACH-02');
  await positionForm.getByRole('textbox', { name: 'Position', exact: true }).fill('Academic Coordinator');
  await expect(canHeadPhases).toBeChecked();
  await button('Save position').click();
  await expect(hierarchy.getByRole('cell', { name: 'TEACH-02', exact: true })).toBeVisible();
  await page.reload();
  await steps.getByRole('button', { name: /Hierarchy/ }).click();
  await button('Edit AST-01').click();
  await expect(manager).toHaveValue('TEACH-02');
  await button('Cancel').click();
  await steps.getByRole('button', { name: /Teachers/ }).click();
  await button('Edit T1').click();
  await expect(page.locator('form').getByRole('combobox', { name: 'Position code', exact: true })).toHaveValue('TEACH-02');
  await button('Cancel').click();
  await steps.getByRole('button', { name: /Programmes/ }).click();
  const programmeRows = page.getByRole('region', { name: 'Programmes table' }).getByRole('row');
  await expect(programmeRows).toHaveCount(2);
  const capsProgramme = programmeRows.filter({ hasText: 'CAPS-5-Y27' });
  await expect(capsProgramme).toContainText('Live');
  await expect(capsProgramme).toContainText('Self-Paced');
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'CSV', exact: true }).click();
  await button('Export CSV').click();
  const programmeCsv = await readFile((await (await download).path())!, 'utf8');
  expect(programmeCsv).toContain('"Programme","Grade","Delivery modes","Curriculum","Programme code","Academic year","Programme rules","Subjects"');
  expect(programmeCsv).toContain('"CAPS · 5","5","Live;Self-Paced","CAPS","CAPS-5-Y27","2027 SH Jan-Dec","Configured","2"');
  await selectCsv(page.getByLabel('Import Programmes CSV', { exact: true }), {
    name: 'programmes.csv', mimeType: 'text/csv', buffer: Buffer.from(programmeCsv.replace('Live;Self-Paced', 'Live;Self-Paced;Flipped Morning')),
  });
  await expect(capsProgramme).toContainText('Flipped Morning');
  await steps.getByRole('button', { name: /Subjects/ }).click();
  const subject = page.getByRole('region', { name: 'Subjects table' }).getByRole('row').filter({has:page.getByRole('cell',{name:'MTH',exact:true})});
  await expect(subject).toContainText('CAPS-5-Y27');
  await expect(subject.getByText('Live: 4', { exact: true })).toBeVisible();
  await expect(subject.getByText('Flipped Morning: 2', { exact: true })).toBeVisible();
  await steps.getByRole('button', { name: /Phases/ }).click();
  await expect(page.getByRole('region', { name: 'Phases table' }).getByRole('row', { name: /Example Phase/ })).toContainText('CAPS-5-Y27');
  await steps.getByRole('button', { name: /Groups/ }).click();
  const deleteGroups = button('Remove all');
  const confirmation = page.getByRole('dialog');
  await page.getByRole('searchbox', { name: 'Search' }).fill('never matches');
  await deleteGroups.click();
  await expect(confirmation).toContainText('every group (2), including any hidden by filters');
  await expect(confirmation).toContainText('allocations (0)');
  await confirmation.getByRole('button', { name: 'Cancel', exact: true }).click();
  await button('Clear filters').click();
  await expect(page.getByRole('cell', { name: 'CAPS Class A', exact: true })).toBeVisible();
  await deleteGroups.click();
  await confirmation.getByRole('button', { name: 'Remove all groups', exact: true }).click();
  await expect(page.getByText('Groups cleared.', { exact: true })).toBeVisible();
  await page.reload();
  await steps.getByRole('button', { name: /Groups/ }).click();
  await expect(deleteGroups).toBeDisabled();
  await importTable('Groups', 'Programme,Mode,GroupName,Learners\nCAPS-5-Y27,Live,CAPS Class B,22');
  await steps.getByRole('button', { name: /Subject Departments/ }).click();
  await button('Edit MATH').click();
  const departmentHead = page.locator('form').getByRole('combobox', { name: 'Department head', exact: true });
  await expect(departmentHead).toHaveValue('T1');
  await expect(departmentHead.getByRole('option')).toHaveText(['Unassigned', 'Example Teacher · T1']);
  await button('Cancel').click();
  await steps.getByRole('button', { name: /Phases/ }).click();
  await button('Edit PH1').click();
  const phaseHeadEditor = page.locator('form').getByRole('combobox', { name: 'Phase Head', exact: true });
  await expect(phaseHeadEditor).toHaveValue('T1');
  await expect(phaseHeadEditor.getByRole('option')).toHaveText(['Select a Phase Head', 'Example Teacher · T1']);
  await button('Cancel').click();
  await steps.getByRole('button', { name: /Teachers/ }).click();
  await button('Edit T2').click();
  await teacherPosition.selectOption('TEACH-02');
  await button('Save teacher').click();
  await steps.getByRole('button', { name: /Subject Departments/ }).click();
  await button('Edit MATH').click();
  await departmentHead.selectOption('T2');
  await expect(departmentRow.getByRole('cell', { name: 'Example Teacher', exact: true })).toBeVisible();
  await button('Save subject department').click();
  await expect(departmentRow.getByRole('cell', { name: 'Classroom Teacher', exact: true })).toBeVisible();
  await steps.getByRole('button', { name: /Phases/ }).click();
  await button('Edit PH1').click();
  await phaseHeadEditor.selectOption('T2');
  await button('Save phase').click();
  const phaseRow = page.getByRole('region', { name: 'Phases table' }).getByRole('row', { name: /Example Phase/ });
  await expect(phaseRow.getByRole('cell', { name: 'Classroom Teacher', exact: true })).toBeVisible();
  await expect(page.getByText(/2027 setup saved as version/)).toBeVisible();
  await page.reload();
  await steps.getByRole('button', { name: /Teachers/ }).click();
  await expect(phaseHead).toHaveValue('T2');
  await expect(teacherRow.getByRole('cell', { name: 'MATH', exact: true })).toHaveCount(0);
  await expect(teacherRow.getByRole('cell', { name: 'Example Phase', exact: true })).toHaveCount(0);
  const newHead = page.getByRole('region', { name: 'Teachers table' }).getByRole('row', { name: /Classroom Teacher/ });
  await expect(newHead.getByRole('cell', { name: 'MATH', exact: true })).toBeVisible();
  await expect(newHead.getByRole('cell', { name: 'Example Phase', exact: true })).toBeVisible();
  const deleteTeachers = button('Remove all');
  await page.getByRole('searchbox', { name: 'Search' }).fill('never matches');
  await deleteTeachers.click();
  await expect(confirmation).toContainText('every teacher (2), including any hidden by filters');
  await expect(confirmation).toContainText('allocations (0)');
  await expect(confirmation).toContainText('Phase Head assignments (1)');
  await confirmation.getByRole('button', { name: 'Cancel', exact: true }).click();
  await button('Clear filters').click();
  await expect(teacherRow).toBeVisible();
  await deleteTeachers.click();
  await confirmation.getByRole('button', { name: 'Remove all teachers', exact: true }).click();
  await expect(page.getByText('Teachers cleared.', { exact: true })).toBeVisible();
  await page.reload();
  await steps.getByRole('button', { name: /Teachers/ }).click();
  await expect(deleteTeachers).toBeDisabled();
  await importTable('AI Studio Teachers', 'Code,Name,Position,Phase code\nT1,Example Teacher,TEACH-02,PH1');
  await expect(phaseHead).toHaveValue('');
  await phaseHead.selectOption('T1');
  await steps.getByRole('button', { name: /Groups/ }).click();
  await expect(page.getByRole('cell', { name: 'CAPS Class B', exact: true })).toBeVisible();
  await steps.getByRole('button', { name: /Hierarchy/ }).click();
  await button('Edit TEACH-02').click();
  await canHeadPhases.uncheck();
  await button('Save position').click();
  await expect(button('Save position')).toHaveCount(0);
  await page.reload();
  await steps.getByRole('button', { name: /Phases/ }).click();
  await expect(phaseRow.getByRole('cell', { name: 'Example Teacher', exact: true })).toHaveCount(0);
  await button('Edit PH1').click();
  await expect(phaseHeadEditor).toBeDisabled();
  await expect(phaseHeadEditor).toHaveValue('');
});

test('selects multiple curricula and filters programmes when creating a phase', async ({ page }) => {
  await page.goto('/?settings=2027');
  const steps = page.getByRole('navigation', { name: '2027 setup steps' });
  await importSetupTables(page, {
    'Academic years': 'Year\n2027 SH Jan-Dec',
    Curricula: 'ID,CurriculumName\nBIC,British International\nCAPS,CAPS',
    Grades: 'Grade\n5',
    'Delivery modes': 'Mode\nLive',
    Programmes: 'Code,ProgramName,AcademicYear,Curriculum,Grade,SubjectCodes\nBIC-5,British 5,2027 SH Jan-Dec,British International,5,MTH\nCAPS-5,CAPS 5,2027 SH Jan-Dec,CAPS,5,MTH',
    Subjects: 'CourseCode,CourseSubjectName,Periods\nMTH,Math,Live:4',
  });
  await steps.getByRole('button', { name: /Groups/ }).click();
  await selectCsv(page.getByLabel('Import Groups CSV'), { name: 'groups.csv', mimeType: 'text/csv',
    buffer: Buffer.from('Programme,Mode,GroupName,Learners\nCAPS-5,Live,CAPS A,20') });
  await steps.getByRole('button', { name: /Hierarchy/ }).click();
  await selectCsv(page.getByLabel('Import Hierarchy CSV'), { name: 'positions.csv', mimeType: 'text/csv', buffer: Buffer.from('Code,Name\nT,Teacher') });
  await steps.getByRole('button', { name: /Phases/ }).click();
  await page.getByRole('button', { name: 'Add phase', exact: true }).click();
  const form = page.locator('form');
  await form.getByRole('textbox', { name: 'Phase code' }).fill('MID');
  await form.getByRole('textbox', { name: 'Phase', exact: true }).fill('Middle School');
  const curricula = form.getByRole('button', { name: 'Curricula', exact: true });
  const programmes = form.getByRole('button', { name: 'Programmes', exact: true });
  await expect(programmes).toBeDisabled();
  await curricula.click();
  await form.getByRole('checkbox', { name: 'CAPS', exact: true }).check();
  await programmes.click();
  await expect(form.getByRole('checkbox', { name: /British 5/ })).toHaveCount(0);
  await form.getByRole('checkbox', { name: /CAPS 5/ }).check();
  await curricula.click();
  await form.getByRole('searchbox', { name: 'Search curricula' }).fill('British');
  await form.getByRole('checkbox', { name: 'British International', exact: true }).check();
  await programmes.click();
  await form.getByRole('checkbox', { name: /British 5/ }).check();
  await form.getByRole('button', { name: 'Remove British International' }).click();
  await expect(form.getByRole('button', { name: /Remove British 5|Remove BIC-5/ })).toHaveCount(0);
  await curricula.click();
  await form.getByRole('checkbox', { name: 'British International', exact: true }).check();
  await programmes.click();
  await form.getByRole('checkbox', { name: /British 5/ }).check();
  await form.getByRole('button', { name: 'Save phase', exact: true }).click();
  await expect(page.getByText('2027 setup saved as version 9.', { exact: true })).toBeVisible();
  await page.reload();
  await steps.getByRole('button', { name: /Phases/ }).click();
  const phase = page.getByRole('region', { name: 'Phases table' }).getByRole('row', { name: /Middle School/ });
  await expect(phase).toContainText('CAPS');
  await expect(phase).toContainText('British International');
  await expect(phase).toContainText('CAPS-5, BIC-5');
  await phase.getByRole('button', { name: 'Choose colour for Middle School' }).click();
  const picker = page.getByRole('dialog', { name: 'Colour for Middle School' });
  await picker.getByRole('textbox', { name: 'Hex code' }).fill('#195F94');
  await picker.getByRole('button', { name: 'Save colour' }).click();
  await expect(phase.locator('[data-academic-colour="#195F94"]')).toHaveText('Middle School');
  await page.reload();
  await steps.getByRole('button', { name: /Phases/ }).click();
  await expect(phase.locator('[data-academic-colour="#195F94"]')).toHaveText('Middle School');
  await steps.getByRole('button', { name: /Teachers/ }).click();
  await page.getByRole('button', { name: 'Add teacher', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'New teacher' })).toBeVisible();
  await form.getByRole('button', { name: 'Phase code', exact: true }).click();
  const phaseOptions = form.getByRole('group', { name: 'Phase code options' });
  await expect(phaseOptions.locator('[data-academic-colour="#195F94"]')).toHaveText('MID · Middle School');
});

test('copies selected setup parts, switches the active setup and confirms deletion', async ({ page }) => {
  await page.goto('/?settings=2027');
  await importSetupTables(page, {
    'Academic years': 'Year\n2027 SH Jan-Dec',
    Curricula: 'ID,CurriculumName\nBASE,Current Curriculum',
    Grades: 'Grade\n5',
    'Delivery modes': 'Mode\nLive',
    Programmes: 'Code,ProgramName,AcademicYear,Curriculum,Grade,SubjectCodes\nP5,Current Grade 5,2027 SH Jan-Dec,Current Curriculum,5,MTH',
    Subjects: 'CourseCode,CourseSubjectName,Periods\nMTH,Math,Live:4',
  });
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  const setups = page.getByRole('combobox', { name: 'Saved academic setups' });
  await expect(setups.locator('option:checked')).toHaveText('2027 SH Jan-Dec · 🟢 Active');
  await expect(button('2026 Senior Phase')).toHaveCount(0);
  await expect(page.getByText('Active setup', { exact: true })).toBeVisible();
  await button('Setup actions').click();
  await button('Delete setup').click();
  const activeReview = page.getByRole('dialog', { name: 'Delete 2027 SH Jan-Dec?' });
  await expect(activeReview.getByRole('alert')).toContainText('Make another academic setup active');
  await expect(activeReview.getByRole('button', { name: 'Delete permanently' })).toBeDisabled();
  await activeReview.getByRole('button', { name: 'Cancel' }).click();
  const sourceSteps = page.getByRole('navigation', { name: '2027 setup steps' });
  await sourceSteps.getByRole('button', { name: /Subject Departments/ }).click();
  await selectCsv(page.getByLabel('Import Subject Departments CSV'), {
    name: 'departments.csv', mimeType: 'text/csv', buffer: Buffer.from('Code,Name,Subjects\nMATH,Mathematics,MTH'),
  });
  await sourceSteps.getByRole('button', { name: /Groups/ }).click();
  await selectCsv(page.getByLabel('Import Groups CSV'), {
    name: 'groups.csv', mimeType: 'text/csv', buffer: Buffer.from('Programme,Mode,GroupName,Learners\nP5,Live,Original class,20'),
  });
  await button('Create academic setup').click();
  const form = page.getByRole('form', { name: 'Create academic setup' });
  await form.getByLabel('Setup name').fill('2028 Pilot');
  await form.getByLabel('Start date', { exact: true }).fill('2028-01-01');
  await form.getByLabel('End date', { exact: true }).fill('2028-12-31');
  await form.getByRole('button', { name: 'Add term' }).click();
  await form.getByLabel('Term 1 start').fill('2028-01-15');
  await form.getByLabel('Term 1 end').fill('2028-03-25');
  await form.getByLabel('Copy from a saved setup').selectOption('2027');
  await form.getByRole('checkbox', { name: 'Programmes', exact: true }).check();
  await form.getByRole('checkbox', { name: 'Subjects', exact: true }).check();
  await form.getByRole('checkbox', { name: 'Subject departments', exact: true }).check();
  await form.getByRole('checkbox', { name: 'Teachers', exact: true }).check();
  await expect(form.getByRole('checkbox', { name: 'Base items', exact: true })).toBeChecked();
  await expect(form.getByRole('checkbox', { name: 'Hierarchy', exact: true })).toBeChecked();
  await form.getByRole('checkbox', { name: 'Allocations', exact: true }).check();
  await expect(form.getByRole('checkbox', { name: 'Groups', exact: true })).toBeChecked();
  await form.getByRole('checkbox', { name: 'Groups', exact: true }).uncheck();
  await expect(form.getByRole('checkbox', { name: 'Allocations', exact: true })).not.toBeChecked();
  await button('Create setup').click();
  await expect(setups.locator('option:checked')).toHaveText('2028 Pilot');
  await expect(page.getByRole('combobox', { name: 'Academic Year' })).toHaveCount(0);
  const pilotSteps = page.getByRole('navigation', { name: 'Academic setup steps' });
  await pilotSteps.getByRole('button', { name: /Programmes/ }).click();
  const copied = page.getByRole('region', { name: 'Programmes table' }).getByRole('row', { name: /Current Grade 5/ });
  await expect(copied).toContainText('2028 Pilot');
  await pilotSteps.getByRole('button', { name: /Subject Departments/ }).click();
  await expect(page.getByRole('region', { name: 'Subject Departments table' }).getByRole('cell', { name: 'Mathematics', exact: true })).toBeVisible();
  await pilotSteps.getByRole('button', { name: /Groups/ }).click();
  await expect(page.getByRole('cell', { name: 'Original class', exact: true })).toHaveCount(0);
  await selectCsv(page.getByLabel('Import Groups CSV'), {
    name: 'groups.csv', mimeType: 'text/csv', buffer: Buffer.from('Programme,Mode,GroupName,Learners\nP5,Live,Pilot class,28'),
  });
  await button('Make active').click();
  await expect(setups.locator('option:checked')).toHaveText('2028 Pilot · 🟢 Active');
  await page.getByRole('button', { name: 'Allocations', exact: true }).click();
  await expect(page.getByRole('rowheader', { name: /Pilot class/ })).toBeVisible();
  const openTasks = async () => {
    if (!await button('Tasks').isVisible()) await button('Operations').click();
    await button('Tasks').click();
  };
  await openTasks();
  await expect(page.getByText('No task boards available.')).toBeVisible();
  await button('Create Board').click();
  const boardDialog = page.getByRole('dialog').filter({ has: page.getByRole('heading', { name: 'Create New Board' }) });
  await boardDialog.getByLabel('Board Title').fill('Pilot-only board');
  await boardDialog.getByRole('button', { name: 'Create Board', exact: true }).click();
  await expect(page.getByRole('option', { name: 'Pilot-only board' })).toHaveCount(1);
  await expect(page.getByText('Workspace saved in this browser', { exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('combobox', { name: 'Academic Year' })).toHaveValue('2028 Pilot');
  await openTasks();
  await expect(page.getByRole('option', { name: 'Pilot-only board' })).toHaveCount(1);
  await button('Settings').click();
  await expect(setups.locator('option:checked')).toHaveText('2028 Pilot · 🟢 Active');
  await expect(page.getByText('2028-01-01 to 2028-12-31 · 1 term', { exact: true })).toBeVisible();
  await button('Setup actions').click();
  await button('Edit calendar').click();
  const calendarEditor = page.getByRole('dialog', { name: 'Edit setup calendar' });
  await expect(calendarEditor.getByLabel('Start date')).toHaveValue('2028-01-01');
  await page.keyboard.press('Escape');
  await expect(calendarEditor).toBeHidden();
  await expect(button('Setup actions')).toBeFocused();
  await button('Setup actions').click();
  await button('Rename setup').click();
  const rename = page.getByRole('form', { name: 'Rename academic setup' });
  await rename.getByLabel('Setup name').fill('2027 SH Jan-Dec');
  await rename.getByRole('button', { name: 'Save name' }).click();
  await expect(page.getByRole('alert')).toContainText('Choose a name that has not been used for another setup.');
  await rename.getByLabel('Setup name').fill('2028 Review');
  await rename.getByRole('button', { name: 'Save name' }).click();
  await expect(setups.locator('option:checked')).toHaveText('2028 Review · 🟢 Active');
  await expect(page.getByRole('combobox', { name: 'Academic Year' })).toHaveCount(0);
  await expect(button('Reload saved setup')).toHaveCount(0);
  await pilotSteps.getByRole('button', { name: /Groups/ }).click();
  await expect(page.getByRole('cell', { name: 'Pilot class', exact: true })).toBeVisible();
  await setups.selectOption('2027');
  const original = page.getByRole('navigation', { name: '2027 setup steps' });
  await original.getByRole('button', { name: /Programmes/ }).click();
  await expect(copied).toContainText('2027 SH Jan-Dec');
  await original.getByRole('button', { name: /Groups/ }).click();
  await expect(page.getByRole('cell', { name: 'Pilot class', exact: true })).toHaveCount(0);
  await expect(page.getByRole('combobox', { name: 'Academic Year' })).toHaveCount(0);
  await button('Make active').click();
  await expect(setups.locator('option:checked')).toHaveText('2027 SH Jan-Dec · 🟢 Active');
  await openTasks();
  await expect(page.getByRole('option', { name: 'Pilot-only board' })).toHaveCount(0);
  await button('Settings').click();
  await setups.selectOption({ label: '2028 Review' });
  await button('Setup actions').click();
  await button('Delete setup').click();
  const deletion = page.getByRole('dialog', { name: 'Delete 2028 Review?' });
  await expect(deletion.getByText('Subject departments (1)', { exact: true })).toBeVisible();
  await expect(deletion.getByText('Groups (1)', { exact: true })).toBeVisible();
  await expect(deletion.getByText('Allocations (0)', { exact: true })).toBeVisible();
  const permanently = deletion.getByRole('button', { name: 'Delete permanently' });
  await expect(permanently).toBeDisabled();
  await deletion.getByRole('textbox', { name: 'Type the setup name to confirm' }).fill('2028 Review');
  await expect(permanently).toBeEnabled();
  await deletion.getByRole('button', { name: 'Cancel' }).click();
  await expect(setups.locator('option:checked')).toHaveText('2028 Review');
  await button('Setup actions').click();
  await button('Delete setup').click();
  await deletion.getByRole('textbox', { name: 'Type the setup name to confirm' }).fill('2028 Review');
  await permanently.click();
  await expect(page.getByText('Academic setup deleted.', { exact: true })).toBeVisible();
  await page.reload();
  await expect(setups.getByRole('option', { name: '2028 Review', exact: true })).toHaveCount(0);
  await expect(setups.locator('option:checked')).toHaveText('2027 SH Jan-Dec · 🟢 Active');
  await original.getByRole('button', { name: /Groups/ }).click();
  await expect(page.getByRole('cell', { name: 'Original class', exact: true })).toBeVisible();
});

test('keeps task additions, edits and deletions after reload', async ({ page }) => {
  const reopenTasks = async () => {
    await page.getByRole('button', { name: 'Operations', exact: true }).click();
    await page.getByRole('button', { name: 'Tasks', exact: true }).click();
  };
  const saved = page.getByText('Workspace saved in this browser', { exact: true });
  await page.goto('/');
  await reopenTasks();
  await page.getByRole('button', { name: '+ Add a card', exact: true }).first().click();
  await page.getByPlaceholder('Task Title...').fill('Persist this task');
  await page.getByRole('button', { name: 'Add Task', exact: true }).click();
  await expect(page.getByText('Persist this task', { exact: true })).toBeVisible();
  await expect(saved).toBeVisible();
  await page.reload();
  await reopenTasks();
  await page.getByRole('button', { name: 'Edit Persist this task', exact: true }).click();
  await page.getByPlaceholder('Task Title...').fill('Updated task');
  await page.getByRole('button', { name: 'Save Changes', exact: true }).click();
  await expect(page.getByText('Updated task', { exact: true })).toBeVisible();
  await expect(saved).toBeVisible();
  await expect(page.getByRole('status', { name: 'Save notifications' })).toContainText('Changes saved');
  await page.reload();
  await reopenTasks();
  await page.getByRole('button', { name: 'Delete Updated task', exact: true }).click();
  await page.getByRole('dialog').filter({ hasText: 'Delete Task' }).getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(page.getByText('Updated task', { exact: true })).toHaveCount(0);
  await expect(saved).toBeVisible();
  await page.reload();
  await reopenTasks();
  await expect(page.getByText('Updated task', { exact: true })).toHaveCount(0);
  await expect(page.getByText('Persist this task', { exact: true })).toHaveCount(0);
});

test('removes all rows from each Base Items table after confirmation', async ({ page }) => {
  await page.goto('/?settings=2027');
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  const tabs = page.getByRole('navigation', { name: 'Base Items tables' });
  await importSetupTables(page, {
    'Academic years': 'Year\n2027 SH Jan-Dec\n2028',
    Curricula: 'ID,CurriculumName\nC,Example Curriculum',
    Grades: 'Grade\nGrade 2\nGrade 10',
    'Delivery modes': 'Mode\nLive\nSelf-Paced\nFlipped Morning',
  });
  await tabs.getByRole('button', { name: 'Grades', exact: true }).click();
  await page.getByPlaceholder('Search grades').fill('Grade 2');
  await button('Remove all').click();
  const confirmation = page.getByRole('dialog');
  await expect(confirmation).toContainText('all 2 records');
  await confirmation.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(page.getByRole('cell', { name: 'Grade 2', exact: true })).toBeVisible();

  for (const table of ['Grades', 'Academic years', 'Curricula', 'Delivery modes']) {
    await tabs.getByRole('button', { name: table, exact: true }).click();
    await button('Remove all').click();
    await confirmation.getByRole('button', { name: 'Confirm remove all', exact: true }).click();
    await expect(page.getByText(`${table} cleared.`, { exact: true })).toBeVisible();
    await expect(button('Remove all')).toBeDisabled();
  }
  await page.reload();
  for (const table of ['Grades', 'Academic years', 'Curricula', 'Delivery modes']) {
    await tabs.getByRole('button', { name: table, exact: true }).click();
    await expect(button('Remove all')).toBeDisabled();
  }
});

test('removes a curriculum and its subject memberships without removing linked subjects', async ({ page }) => {
  await page.goto('/?settings=2027');
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  const steps = page.getByRole('navigation', { name: '2027 setup steps' });
  await importSetupTables(page, {
    'Academic years': 'Year\n2027 SH Jan-Dec',
    Curricula: 'ID,CurriculumName\nIS,Islamic Studies (IS)\nQR,Quranic Studies (QR)',
    Grades: 'Grade\nGrade R/Year 01',
    'Delivery modes': 'Mode\nLive',
    Programmes: 'Code,ProgramName,AcademicYear,Curriculum,Grade,SubjectCodes\nIS-R,Islamic Studies,2027 SH Jan-Dec,Islamic Studies (IS),Grade R/Year 01,R DUA (QR);R QUR (QR)',
    Subjects: [
      'CourseCode,CourseSubjectName,Curricula,Grades,Mode,WeeklyPeriods',
      'R DUA (QR),Duas,Quranic Studies (QR),Grade R/Year 01,Live,4',
      'R QUR (QR),Quran,Islamic Studies (IS);Quranic Studies (QR),Grade R/Year 01,Live,4',
    ].join('\n'),
  });
  await button('Curricula').click();
  await button('Edit IS').click();
  await button('Remove curriculum').click();
  await expect(button('Remove curriculum')).toBeDisabled();
  await expect(page.getByRole('alert')).toContainText('Reassign the programmes using Islamic Studies (IS) before removing it (IS-R).');
  await button('Cancel').click();
  await expect(page.getByRole('dialog', { name: 'Edit curriculum' })).toBeVisible();
  await button('Cancel').click();
  await button('Delete QR').click();
  const removal = page.getByRole('dialog', { name: 'Remove Quranic Studies (QR)?' });
  await expect(removal.getByRole('region', { name: 'What will be removed' })).toContainText('Quranic Studies (QR)');
  await expect(removal.getByRole('region', { name: 'Linked records' })).toContainText('Subjects (2) · curriculum link removed');
  await removal.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(button('Edit QR')).toBeVisible();
  await button('Delete QR').click();
  await button('Remove curriculum').click();
  await expect(page.getByText('Quranic Studies (QR) removed and saved.', { exact: true })).toBeVisible();
  await expect(page.getByRole('status', { name: 'Save notifications' })).toContainText('Quranic Studies (QR) removed and saved.');
  await page.reload();
  await button('Curricula').click();
  await expect(button('Edit QR')).toHaveCount(0);
  await steps.getByRole('button', { name: /Subjects/ }).click();
  const subjects = page.getByRole('region', { name: 'Subjects table' });
  await expect(subjects.getByRole('row', { name: /R DUA/ })).toContainText('IS-R');
  await expect(subjects.getByRole('row', { name: /R QUR/ })).toContainText('Islamic Studies (IS)');
  await expect(subjects).not.toContainText('Quranic Studies (QR)');
});

test('uses generated rules to restore an existing programme grade and mode', async ({ page }) => {
  await page.goto('/?settings=2027');
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  const tabs = page.getByRole('navigation', { name: 'Base Items tables' });
  const steps = page.getByRole('navigation', { name: '2027 setup steps' });
  await importSetupTables(page, {
    'Academic years': 'Year\n2027 SH Jan-Dec',
    Curricula: 'ID,CurriculumName\nC,Example Curriculum',
    Grades: 'Grade\n1',
    'Delivery modes': 'Mode\nLive',
    Programmes: 'Code,ProgramName,AcademicYear,Curriculum,Grade,SubjectCodes,SubjectNames\nCUR-01-Y27,Example Grade 01,2027 SH Jan-Dec,Example Curriculum,1,S1,Math',
    Subjects: 'CourseCode,CourseSubjectName,Grades,Mode,WeeklyPeriods\nS1,Math,1,Live,4',
  });
  await tabs.getByRole('button', { name: 'Grades', exact: true }).click();
  await button('Remove all').click();
  const confirmation = page.getByRole('dialog');
  await expect(confirmation).toContainText('programmes (1), subjects (1)');
  await expect(confirmation).toContainText('Programmes, subjects, classes and allocations are kept.');
  await confirmation.getByRole('button', { name: 'Clear grade links and remove all', exact: true }).click();
  await expect(page.getByText('Grades cleared.', { exact: true })).toBeVisible();
  await page.reload();
  await tabs.getByRole('button', { name: 'Grades', exact: true }).click();
  await expect(button('Remove all')).toBeDisabled();
  const gradeImport = page.getByLabel('Import Grades CSV');
  await selectCsv(gradeImport, {
    name: 'broken-grades.csv', mimeType: 'text/csv', buffer: Buffer.from('Grade\n5\n"Unfinished'),
  }, false);
  const preview = page.getByRole('dialog', { name: 'Review CSV import' });
  await expect(preview.getByRole('alert')).toContainText('Row 3 · Grade');
  await expect(preview.getByRole('alert')).toContainText('missing a closing quote');
  await expect(preview.getByRole('cell', { name: 'Unfinished' })).toHaveAttribute('data-csv-issue', 'true');
  await preview.getByRole('button', { name: 'Cancel', exact: true }).click();
  await selectCsv(gradeImport, {
    name: 'review-grades.csv', mimeType: 'text/csv', buffer: Buffer.from(
      ['Grade', ...Array.from({ length: 26 }, (_, index) => `Review grade ${index + 1}`)].join('\n'),
    ),
  }, false);
  await expect(preview.getByText('26 records ready to import.')).toBeVisible();
  await expect(preview.getByRole('cell', { name: 'Review grade 1', exact: true })).toBeVisible();
  await preview.getByRole('button', { name: 'Next rows' }).click();
  await expect(preview.getByRole('cell', { name: 'Review grade 26', exact: true })).toBeVisible();
  await preview.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(button('Remove all')).toBeDisabled();
  await selectCsv(gradeImport, {
    name: 'grades.csv', mimeType: 'text/csv', buffer: Buffer.from('Grade\nGrade 01/Year 02'),
  });
  await expect(page.getByText('1 grade added.', { exact: true })).toBeVisible();
  await page.reload();
  await tabs.getByRole('button', { name: 'Grades', exact: true }).click();
  await expect(page.getByRole('cell', { name: 'Grade 01/Year 02', exact: true })).toBeVisible();
  await expect(page.getByRole('cell', { name: '1', exact: true })).toHaveCount(0);
  await button('Programme Rules').click();
  await page.getByRole('checkbox', { name: 'Offer grade Grade 01/Year 02', exact: true }).check();
  await page.getByRole('checkbox', { name: 'Grade Grade 01/Year 02: Live', exact: true }).check();
  await button('Generate programmes').click();
  await expect(page.getByText(/2027 setup saved as version/)).toBeVisible();
  await expect(steps.getByRole('button', { name: /Programmes/ })).toHaveAttribute('aria-current', 'step');
  await page.reload();
  await steps.getByRole('button', { name: /Programmes/ }).click();
  const programmes = page.getByRole('region', { name: 'Programmes table' });
  await expect(programmes.getByRole('row')).toHaveCount(2);
  const restored = programmes.getByRole('row', { name: /CUR-01-Y27/ });
  await expect(restored.getByRole('cell', { name: 'Grade 01/Year 02', exact: true })).toBeVisible();
  await expect(restored.getByRole('cell', { name: 'Live', exact: true })).toBeVisible();
  await expect(restored.getByRole('cell', { name: '1', exact: true })).toBeVisible();
});

test('renames a curriculum and saves filtered allocation suggestions in the active setup', async ({ page }) => {
  test.setTimeout(180_000);
  const year = '2027 SH Jan-Dec';
  const data = {
    years: [{ Year: year }],
    curricula: [{ ID: 'CUR', CurriculumName: 'School Curriculum' }],
    grades: [{ Grade: '5' }, { Grade: '6' }],
    modes: [{ Mode: 'Live' }, { Mode: 'Self-Paced' }, { Mode: 'Flipped' }],
    programmeRules: [{ curriculumId: 'CUR', grades: [{ grade: '5', modes: ['Live', 'Self-Paced', 'Flipped'] }, { grade: '6', modes: ['Live'] }] }],
    programmes: [
      { Code: 'P5', ProgramName: 'Grade 5 Programme', AcademicYear: year, Curriculum: 'School Curriculum', Grade: '5', SubjectCodes: 'MTH;SCI' },
      { Code: 'P6', ProgramName: 'Grade 6 Programme', AcademicYear: year, Curriculum: 'School Curriculum', Grade: '6', SubjectCodes: 'MTH' },
    ],
    subjects: [
      { CourseCode: 'MTH', CourseSubjectName: 'Mathematics', Curricula: 'School Curriculum', Grades: '5;6', Periods: 'Live:4;Self-Paced:0' },
      { CourseCode: 'SCI', CourseSubjectName: 'Science', Curricula: 'School Curriculum', Grades: '5', Periods: 'Live:3;Flipped:2;Self-Paced:0' },
    ],
    departments: [{ Code: 'MATH', Name: 'Math Department', Subjects: 'MTH' }, { Code: 'SCIENCE', Name: 'Science Department', Subjects: 'SCI' }],
    groups: [
      { Code: 'A', Name: 'Grade 5A', Programme: 'P5', Mode: 'Live', Learners: '50' },
      { Code: 'B', Name: 'Grade 5B', Programme: 'P5', Mode: 'Live', Learners: '55' },
      { Code: 'C', Name: 'Grade 5C', Programme: 'P5', Mode: 'Live', Learners: '55' },
      { Code: 'D', Name: 'Grade 6A', Programme: 'P6', Mode: 'Live', Learners: '35' },
      { Code: 'F', Name: 'Grade 5F', Programme: 'P5', Mode: 'Flipped', Learners: '25', Subjects: 'SCI' },
      { Code: 'SELF', Name: 'Grade 5 Self-Paced', Programme: 'P5', Mode: 'Self-Paced', Learners: '10' },
    ],
    positions: [{ Code: 'T', Name: 'Teacher' }],
    phases: [
      { Code: 'PH5', Name: 'Phase 5', Curricula: 'School Curriculum', Programmes: 'P5', Grades: '5' },
      { Code: 'PH6', Name: 'Phase 6', Curricula: 'School Curriculum', Programmes: 'P6', Grades: '6' },
    ],
    teachers: [
      { Code: 'T1', Name: 'Alex', Position: 'T', Phases: 'PH5', Departments: 'MATH', MaxPeriods: 'Live:8', MaxLearners: '0-100' },
      { Code: 'T2', Name: 'Blair', Position: 'T', Phases: 'PH5', Departments: 'MATH', TeachingSubjects: 'MTH', MaxPeriods: 'Live:4', MaxLearners: '0-100' },
      { Code: 'T3', Name: 'Casey', Position: 'T', Phases: 'PH6', Departments: 'MATH', MaxPeriods: 'Live:20' },
      { Code: 'T4', Name: 'Devon', Position: 'T', Phases: 'PH5', Departments: 'SCIENCE', MaxPeriods: 'Live:4;Flipped:6' },
      { Code: 'T5', Name: 'Emery', Position: 'T', Phases: 'PH5', Departments: 'MATH;SCIENCE' },
    ],
    allocations: [{ Class: 'A', Subject: 'MTH', Teacher: 'T1' }, { Class: 'F', Subject: 'SCI', Teacher: 'T4' }],
  };
  await page.addInitScript(record => {
    if (!localStorage.getItem('smt.setup-2027.v1')) localStorage.setItem('smt.setup-2027.v1', JSON.stringify(record));
  }, { data, version: 1, completedAt: '2027-01-01T00:00:00Z', audit: [] });

  await page.goto('/?settings=2027');
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await button('Curricula').click();
  await expect(button('Add curriculum')).toBeVisible();
  await expect(button('CSV')).toBeVisible();
  await expect(button('Remove all')).toBeVisible();
  await button('Choose colour for School Curriculum').click();
  await button('Indigo').click();
  await button('Save colour').click();
  await button('Edit CUR').click();
  const editor = page.getByRole('dialog', { name: 'Edit curriculum' });
  await editor.getByRole('textbox', { name: 'Curriculum code', exact: true }).fill('QOA');
  await editor.getByRole('textbox', { name: 'Curriculum', exact: true }).fill('QOA Curriculum');
  await button('Save curriculum').click();
  await expect(button('Edit QOA')).toBeVisible();
  const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('smt.setup-2027.v1')!));
  expect(stored.data.programmeRules[0].curriculumId).toBe('QOA');
  expect(stored.data.programmes[0]).toMatchObject({ Code: 'P5', Curriculum: 'QOA Curriculum' });
  expect(stored.data.phases[0].Curricula).toBe('QOA Curriculum');
  expect(stored.data.subjects[0].Curricula).toBe('QOA Curriculum');
  expect(stored.data.allocations).toEqual(data.allocations);

  await button('Learner Projections').click();
  const master = 'Year,Grade,Curriculum,Mode,Class,Learners\n2025,4,QOA Curriculum,Live,A,120\n2025,4,QOA Curriculum,Live,D,-\n2026,4,QOA Curriculum,Live,A,70\n2026,4,QOA Curriculum,Live,B,80\n2026,4,QOA Curriculum,Flipped,,25\n2026,4,QOA Curriculum,Self-Paced,,10\n2026,12,QOA Curriculum,Live,,8';
  const importHistory = (csv: string) => selectCsv(page.getByLabel('Import Master RP'), {
    name: 'Master RP.csv', mimeType: 'text/csv', buffer: Buffer.from(csv),
  });
  await importHistory(master);
  const raw = page.getByRole('table', { name: 'Historic learner numbers', exact: true });
  await expect(raw.getByRole('row', { name: /2026 4 QOA Curriculum Live A 70/ })).toBeVisible();
  await expect(raw.getByRole('row', { name: /2026 4 QOA Curriculum Live B 80/ })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Historic Learner Numbers', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(raw.getByRole('columnheader')).toHaveText([/Year/, /Grade/, /Curriculum/, /Mode/, /Class/, /Learners/, 'Actions']);
  const historyYear = page.getByRole('combobox', { name: 'Filter by year' });
  const softSelect = async (control: Locator, name: string, option: string) => {
    await control.click();
    await page.getByRole('listbox', { name, exact: true }).getByRole('option', { name: option, exact: true }).click();
  };
  const pickYear = (year: string) => softSelect(historyYear, 'Filter by year', year);
  await pickYear('2025');
  await expect(raw.getByRole('row', { name: /2025 4 QOA Curriculum Live A 120/ })).toBeVisible();
  await expect(raw.getByRole('cell', { name: 'Not recorded', exact: true })).toBeVisible();
  await expect(raw.getByRole('row')).toHaveCount(3);
  await pickYear('2026');
  await expect(raw.getByRole('row', { name: /2025/ })).toHaveCount(0);
  const historyGrade = page.getByRole('combobox', { name: 'Filter by grade' });
  const historyCurriculum = page.getByRole('combobox', { name: 'Filter by curriculum' });
  const historyMode = page.getByRole('combobox', { name: 'Filter by mode' });
  await softSelect(historyGrade, 'Filter by grade', '4');
  await softSelect(historyCurriculum, 'Filter by curriculum', 'QOA Curriculum');
  await softSelect(historyMode, 'Filter by mode', 'Flipped');
  await expect(raw.getByRole('row')).toHaveCount(2);
  await expect(raw.getByRole('row', { name: /Flipped.*25/ })).toBeVisible();
  await softSelect(historyMode, 'Filter by mode', 'All modes');
  await button('Add count').click();
  const capture = page.getByRole('form', { name: 'Capture historic learner numbers' });
  await capture.getByLabel('Curriculum').fill('QOA Curriculum');
  await capture.getByLabel('Grade').fill('4');
  await capture.getByLabel('Delivery mode').fill('Live');
  await capture.getByLabel('Class (optional)').fill('C');
  await capture.getByLabel('Learners').fill('5');
  await capture.getByRole('button', { name: 'Add count', exact: true }).click();
  await expect(raw.getByRole('row', { name: /2026 4 QOA Curriculum Live C 5/ })).toBeVisible();
  await expect(page.getByRole('status', { name: 'Save notifications' })).toContainText('Learner count added.');
  await page.reload();
  await button('Learner Projections').click();
  await expect(raw.getByRole('row', { name: /2026 4 QOA Curriculum Live C 5/ })).toBeVisible();
  await expect(raw.getByRole('row', { name: /2025 4 QOA Curriculum Live A 120/ })).toBeVisible();
  await button('Learner Growth').click();
  await expect(button('Apply to Tentative Allocations')).toBeVisible();
  await expect(page.getByRole('heading', { name: /2027 learner growth/i })).toHaveCount(0);
  await expect(page.getByRole('combobox', { name: 'Projection source year' })).toBeHidden();
  await page.getByText('Projection settings', { exact: false }).first().click();
  const projectionYear = page.getByRole('combobox', { name: 'Projection source year' });
  await expect(projectionYear).toHaveValue('2026');
  await projectionYear.selectOption('2025');
  await expect(button('Apply to Tentative Allocations')).toBeDisabled();
  await expect(page.getByRole('cell', { name: '120 projected learners', exact: true })).toBeVisible();
  await projectionYear.selectOption('2026');
  await expect(page.getByRole('cell', { name: '190 projected learners', exact: true })).toBeVisible();
  const worksheet = page.getByRole('table', { name: 'Learner growth worksheet' });
  const rollover = worksheet.getByRole('combobox', { name: 'Rollover destination for QOA Curriculum · 4 · Live' });
  await worksheet.getByRole('button', { name: '▸ Live', exact: true }).first().click();
  await expect(rollover).toHaveText(/Auto → 5/);
  await softSelect(rollover, 'Rollover destination for QOA Curriculum · 4 · Live', 'Graduates or leaves');
  await expect(page.getByRole('cell', { name: '35 projected learners', exact: true })).toBeVisible();
  await softSelect(rollover, 'Rollover destination for QOA Curriculum · 4 · Live', 'Use automatic rollover');
  await expect(page.getByRole('cell', { name: '190 projected learners', exact: true })).toBeVisible();
  await button('Collapse all').click();
  await expect(rollover).toHaveCount(0);
  await button('Expand all').click();
  await expect(worksheet.locator('thead tr').first().getByRole('columnheader')).toHaveText([
    'Curriculum / Grade / Mode', '▾ Current learners', '▾ Rollover', '▾ Growth', '▾ Projection', '▾ No. of units', '▾ Fees / learner', '▾ Projected revenue',
  ]);
  await expect(worksheet.locator('thead tr').last().getByRole('columnheader')).toHaveText([
    '2025', '2026', '2027', '2026 Number', '2026 %', '2027 %', '2027 total', '2025', '2026', '2027', '2025', '2026', '2027', '2027',
  ]);
  const rolloverColumns = worksheet.getByRole('button', { name: 'Rollover', exact: true });
  await rolloverColumns.click();
  await expect(rolloverColumns).toHaveAttribute('aria-expanded', 'false');
  await expect(worksheet.getByRole('spinbutton', { name: /Incoming rollover/ })).toHaveCount(0);
  await rolloverColumns.click();
  const missing = worksheet.getByRole('spinbutton', { name: 'Incoming rollover for QOA Curriculum · 6 · Live in 2027' });
  await expect(missing).toHaveAttribute('aria-invalid', 'true');
  await expect(button('Apply to Tentative Allocations')).toBeDisabled();
  await page.getByRole('button', { name: /Review 1 missing rollover entry/ }).click();
  await expect(missing).toBeFocused();
  await missing.fill('0');
  await expect(button('Apply to Tentative Allocations')).toBeEnabled();
  await button('Manual rollover only').click();
  await page.getByRole('combobox', { name: 'Planning year' }).selectOption('0');
  await expect(worksheet.getByLabel('Units for QOA Curriculum · 4 · Live in 2026')).toHaveValue('3');
  await button('Expand all').click();
  const pivot = 'Curriculum,Grade,Mode,Class,Growth %,Manual Projection,No. of Units,Fees,Fees,Rollover,Growth %\nCurriculum,Grade,Mode,Class,2027,2027,2026,2026,2027,2026,2026\nQOA Curriculum,5,Live Classes Total,,10%,160,4,R20,R25,100,10%';
  await page.getByLabel('Import Pivot Projection').setInputFiles({ name: 'Pivot Projection.csv', mimeType: 'text/csv', buffer: Buffer.from(pivot) });
  await expect(worksheet.getByLabel('Units for QOA Curriculum · 5 · Live in 2026')).toHaveValue('4');
  await expect(worksheet.getByLabel('Fee per learner for QOA Curriculum · 5 · Live in 2026')).toContainText('20');
  await expect(worksheet.getByLabel('Fee per learner for QOA Curriculum · 5 · Live in 2027')).toContainText('25');
  await expect(page.getByRole('cell', { name: '206 projected learners', exact: true })).toBeVisible();
  await page.getByRole('combobox', { name: 'Planning year' }).selectOption('2026');
  await expect(page.getByRole('cell', { name: '132 projected learners', exact: true })).toBeVisible();
  await page.getByRole('combobox', { name: 'Planning year' }).selectOption('0');
  await worksheet.getByLabel('Growth percent for QOA Curriculum · 5 · Live', { exact: true }).fill('3.2');
  await expect(page.getByRole('cell', { name: '195 projected learners', exact: true })).toBeVisible();
  await button('Fee Structure').click();
  await expect(page.getByRole('spinbutton', { name: 'Fee year' })).toHaveValue('2027');
  await page.getByLabel('Import fee CSV').setInputFiles({ name: 'fees.csv', mimeType: 'text/csv',
    buffer: Buffer.from('Curriculum,Grade,Mode,Fee\nQOA Curriculum,5,Live,30') });
  const fee = page.getByRole('spinbutton', { name: 'Fee for QOA Curriculum · 5 · Live', exact: true });
  await expect(fee).toHaveValue('30');
  await fee.fill('35');
  await button('Save fee structure').click();
  await expect(page.getByRole('status', { name: 'Save notifications' })).toContainText('Fee structure saved for 2027');
  await button('Learner Growth').click();
  await expect(worksheet.getByLabel('Fee per learner for QOA Curriculum · 5 · Live in 2027')).toContainText('35');
  const revenueTotal = worksheet.getByRole('cell', { name: /Grand total · 2027 projected revenue/ });
  await expect(revenueTotal).toHaveText(/5[\s,]?600/);
  await expect(revenueTotal).toHaveAccessibleName(/incomplete/);
  await expect(worksheet.getByRole('cell', { name: /QOA Curriculum · 2027 projected revenue/ })).toHaveText(/5[\s,]?600/);
  await expect(worksheet.getByRole('cell', { name: /Grand total · 2026 projected revenue/ })).toHaveText(/2[\s,]?640/);
  await button('Revenue Summary').click();
  const insights = page.locator('details').filter({ has: page.locator('summary').filter({ hasText: 'Planning Insights' }) }).last();
  await insights.locator('summary').click();
  await expect(insights).toContainText('Incomplete comparison');
  await expect(insights).toContainText('160 ×');
  await insights.getByText(/160 ×/).locator('../..').getByRole('button', { name: 'Review fee', exact: true }).first().click();
  await expect(page.getByRole('spinbutton', { name: 'Fee year' })).toHaveValue('2026');
  await expect(page.getByRole('spinbutton', { name: /Fee for QOA Curriculum · 5 · Live/ })).toBeFocused();
  await button('Revenue Summary').click();
  const summary = page.getByRole('table', { name: 'Projected revenue by curriculum and year' });
  await expect(summary.getByRole('columnheader')).toHaveText(['Curriculum', '2026', '2027']);
  await expect(summary.getByRole('cell', { name: /QOA Curriculum · 2027/ })).toHaveText(/5[\s,]?600.*Incomplete/);
  await expect(summary.getByRole('cell', { name: /Grand total · 2026/ })).toHaveText(/2[\s,]?640/);
  const revenueExport = page.waitForEvent('download');
  await button('Export revenue CSV').click();
  const revenueCsv = await readFile((await (await revenueExport).path())!, 'utf8');
  expect(revenueCsv).toContain('"2026 projected revenue (ZAR)"');
  expect(revenueCsv).toMatch(/"Grand total","2640\.00","(?:Complete|Incomplete)","5600\.00","Incomplete"/);
  await button('Open Learner Growth').click();

  await worksheet.getByRole('button', { name: 'Projected revenue', exact: true }).click();
  await expect(revenueTotal).toHaveCount(0);
  await page.getByRole('button', { name: /^Projected revenue · 2027/ }).click();
  await expect(revenueTotal).toBeVisible();

  await expect(worksheet.getByLabel('Fee per learner for QOA Curriculum · 5 · Live in 2026')).toContainText('20');

  await button('Apply to Tentative Allocations').click();
  const growthReview = page.getByRole('dialog', { name: 'Apply learner growth to Tentative Allocations' });
  await expect(growthReview).toContainText('2027 SH Jan-Dec');
  await growthReview.getByRole('button', { name: 'Confirm and apply' }).click();
  await expect(page.getByRole('status', { name: 'Save notifications' })).toContainText('Projections applied');
  await button('Allocations').click();
  await expect(page.getByRole('heading', { name: 'Tentative Allocations' })).toBeVisible();
  await expect(page.getByRole('rowheader', { name: /Grade 5A/ })).toContainText('50 projected · 50 max');
  const matrix = page.getByRole('table', { name: 'Group subject assignments' });
  await expect(matrix.getByRole('columnheader')).toHaveText(['Group', /Mathematics/, /Science/]);
  const [groupWidth, ...subjectWidths] = await matrix.getByRole("columnheader").evaluateAll(headers => headers.map(h => h.getBoundingClientRect().width));
  expect(groupWidth).toBeGreaterThan(Math.max(...subjectWidths));
  expect(Math.max(...subjectWidths)).toBeLessThanOrEqual(123);
  await expect(matrix.getByText('Grade 5', { exact: true })).toBeVisible();
  await expect(matrix.getByText('Grade 6', { exact: true })).toBeVisible();
  await expect(matrix.getByRole('rowheader')).toHaveCount(6);
  const side = page.getByRole('table', { name: 'Eligible teachers' });
  const filter = (name: string) => page.getByRole('combobox', { name, exact: true });
  const filterTrigger = (name: string) => page.getByRole('button', { name, exact: true });
  const options = (name: string) => page.getByRole('group', { name: `${name} options`, exact: true });
  const showOptions = async (name: string) => {
    await filterTrigger(name).click();
    await expect(options(name)).toBeVisible();
  };
  const checkChoices = async (name: string, labels: string[]) => {
    await showOptions(name);
    await expect(options(name).locator('label')).toHaveText(labels);
    await page.keyboard.press('Escape');
  };
  const pick = async (name: string, ...labels: string[]) => {
    await showOptions(name);
    for (const label of labels) await options(name).getByRole('checkbox', { name: label, exact: true }).check();
    await page.keyboard.press('Escape');
  };
  await expect(side.getByRole('row', { name: /Emery/ })).toHaveCount(2);
  await pick('Grade', '5', '6');
  await expect(matrix.getByRole('rowheader')).toHaveCount(6);
  const gradeColours = (group: string) => matrix.getByRole('row', { name: new RegExp(group) })
    .locator('th, td').evaluateAll(cells => cells.map(cell => getComputedStyle(cell).backgroundColor));
  const fifth = await gradeColours('Grade 5A');
  expect(await gradeColours('Grade 5B')).toEqual(fifth);
  const sixth = await gradeColours('Grade 6A');
  expect(fifth.every((colour,i)=>colour!==sixth[i])).toBe(true);
  await showOptions('Grade');
  await options('Grade').getByRole('checkbox', { name: '5', exact: true }).uncheck();
  await page.keyboard.press('Escape');
  await checkChoices('Phase', ['Phase 6']);
  await checkChoices('Modes', ['Live']);
  await checkChoices('Department', ['Math Department']);
  await checkChoices('Curriculum', ['QOA Curriculum']);
  await checkChoices('Grade', ['5', '6']);
  await expect(side).toContainText('Math Department · 1');
  await expect(side).toContainText('Casey');
  await expect(side.locator('thead th[scope=colgroup]')).toHaveText(['Live']);
  await expect(side).not.toContainText(/Science Department|Devon|Alex/);
  await button('Reset filters').click();
  await pick('Modes', 'Self-Paced');
  await expect(side.getByRole('columnheader')).toHaveText(['Teacher', 'Learners']);
  await button('Reset filters').click();
  await pick('Modes', 'Flipped', 'Self-Paced');
  await expect(side.locator('thead th[scope=colgroup]')).toHaveText(['Flipped']);
  await expect(matrix.getByRole('rowheader')).toHaveCount(2);
  await showOptions('Modes');
  await options('Modes').getByRole('checkbox', { name: 'Self-Paced', exact: true }).uncheck();
  await page.keyboard.press('Escape');
  await checkChoices('Grade', ['5']);
  await checkChoices('Department', ['Science Department']);
  await expect(side).toContainText('Science Department · 1');
  await expect(side).not.toContainText('Math Department');
  await button('Reset filters').click();
  await pick('Phase', 'Phase 5');
  await pick('Curriculum', 'QOA Curriculum');
  await pick('Department', 'Math Department');
  await pick('Modes', 'Live');
  await expect(matrix.getByRole('columnheader')).toHaveText(['Group', /Mathematics/]);
  await expect(matrix.getByRole('rowheader')).toHaveCount(3);
  await checkChoices('Grade', ['5']);
  await checkChoices('Modes', ['Live', 'Self-Paced']);
  const alex = side.getByRole('row', { name: /Alex/ });
  await expect(alex.getByRole('cell')).toHaveText([/4\/8.*4 left/, '2', '50/100']);
  await expect(side).toContainText('Blair');
  await expect(side).not.toContainText(/Casey|Devon|Emery/);
  await expect(page.locator('[data-academic-colour="#4F46E5"]').first()).toHaveText('QOA Curriculum');

  const groupB = page.getByRole('combobox', { name: 'Teacher for Mathematics · Grade 5B' });
  const popup = page.getByRole('listbox');
  await groupB.click();
  await expect(popup.getByRole('option')).toHaveText([
    /Unassigned/, /Alex.*4\/8 periods · 50\/100 learners/, /Blair.*0\/4 periods · 0\/100 learners/,
  ]);
  await groupB.press('ArrowDown');
  await expect(popup.getByRole('option').nth(1)).toHaveClass(/bg-slate-100/);
  await groupB.press('Escape');
  await expect(popup).toHaveCount(0);
  await insights.locator('summary').click();
  await expect(insights).toContainText('1 blocked · 1 possible');
  await expect(insights).toContainText('Capacity blocked');
  await expect(insights).toContainText('periods');
  await page.route('**/api/planning-insights', route => {
    expect(route.request().postDataJSON()).toEqual({eligibleSuggestions: 1, noEligibleTeacher: 0, capacityBlocked: 1, missingCounts: 0});
    return route.fulfill({json: {explanation: 'Review workloads.'}});
  });
  await insights.getByRole('button', { name: 'Explain with AI' }).click();
  await expect(insights).toContainText('Review workloads.');
  await insights.getByRole('button', { name: 'Locate assignment' }).click();
  await expect(matrix.locator(':focus')).toHaveCount(1);
  await insights.locator('summary').click();
  await button('Smart auto-allocate').click();
  const preview = page.getByRole('dialog', { name: 'Review auto-allocations' });
  await expect(preview).toContainText('1 suggested · 0 without eligible teachers · 1 without spare capacity');
  await expect(preview).toContainText('Grade 5B → Blair');
  await button('Close').click();
  await expect(groupB).toHaveText('Unassigned');
  await button('Smart auto-allocate').click();
  await button('Apply suggestions').click();
  await expect(groupB).toHaveText('Blair');
  const alexColour = await page.getByRole('combobox', { name: 'Teacher for Mathematics · Grade 5A' })
    .evaluate(el=>getComputedStyle(el).backgroundColor);
  const blairColour = await groupB.evaluate(el=>getComputedStyle(el).backgroundColor);
  expect(blairColour).not.toBe(alexColour);
  await expect(side.getByRole('row', { name: /Blair/ }).getByRole('cell')).toHaveText([/4\/4.*0 left/, '2', '55/100']);
  await expect(page.getByRole('status', { name: 'Save notifications' })).toContainText('Allocation saved.');

  await page.reload();
  await button('Allocations').click();
  await expect(groupB).toHaveText('Blair');
  await expect(groupB).toHaveCSS('background-color',blairColour);
  await groupB.click();
  await popup.getByRole('option', { name: 'Unassigned' }).click();
  await expect(groupB).toHaveText('Unassigned');
  await expect(page.getByRole('status', { name: 'Save notifications' })).toContainText('Allocation saved.');
  await page.reload();
  await button('Allocations').click();
  await expect(groupB).toHaveText('Unassigned');
  await expect(page.getByRole('combobox', { name: 'Teacher for Mathematics · Grade 5A' })).toHaveText('Alex');

  const science = filter('Teacher for Science · Grade 5A');
  await science.click();
  await science.press('End');
  await science.press('Enter');
  await expect(science).toHaveText('Devon');
  const devon = side.getByRole('row', { name: /Devon/ });
  await expect(devon.getByRole('progressbar', {name:'Flipped periods'})).toHaveAttribute('aria-valuenow','33');
  await expect(devon.getByRole('progressbar', {name:'Live periods'})).toHaveAttribute('aria-valuenow','75');
  await expect(devon.getByRole('progressbar', {name:'Total periods'})).toHaveAttribute('aria-valuenow','50');
  await expect(devon.getByRole('cell')).toHaveText(['2/6', '1', '3/4', '1.5', /5\/10.*5 left/, '2.5', '75/250']);
  await side.getByRole('button', { name: 'Flipped periods' }).click();
  await expect(side.getByRole('columnheader', { name: 'Flipped periods' })).toHaveAttribute('aria-sort', 'descending');
  await side.getByRole('button', { name: 'Total hours' }).click();
  await expect(side.getByRole('columnheader', { name: 'Total hours' })).toHaveAttribute('aria-sort', 'descending');
  await page.getByRole('searchbox', { name: 'Search eligible teachers' }).fill('Devon');
  await expect(side.getByRole('row', { name: /Devon/ })).toHaveCount(1);
  await expect(side).not.toContainText('Math Department');
  await pick('Modes', 'Self-Paced');
  await expect(devon.getByRole('cell')).toHaveText(['75/250']);
  await expect(matrix.getByRole('rowheader')).toHaveCount(1);
  await button('Confirm allocations').click();
  await page.getByRole('dialog', { name: 'Confirm allocations' }).getByRole('button', { name: 'Confirm', exact: true }).click();
  await expect(page.getByText('Live learner counts are awaiting a portal connection.')).toBeVisible();
  await page.reload();
  await button('Allocations').click();
  await expect(page.getByText('Live learner counts are awaiting a portal connection.')).toBeVisible();
  await expect(science).toHaveText('Devon');
  await expect(matrix.getByRole('rowheader', { name: /Grade 5A/ })).toContainText('Learner count pending · 50 max');
  await button("Smart auto-allocate").click();
  await expect(preview).toContainText("Pending learner counts use class maximums");
  await button("Close").click();

  await button('Settings').click();
  await button('Learner Projections').click();
  await button('Fee Structure').click();
  await expect(page.getByRole('spinbutton', { name: 'Fee for QOA Curriculum · 5 · Live', exact: true })).toHaveValue('35');
  await button('Historic Learner Numbers').click();
  await pickYear('2025');
  await softSelect(historyMode, 'Filter by mode', 'Flipped');
  await button('Delete selected year').click();
  const yearDeletion = page.getByRole('dialog', { name: 'Delete historic learner numbers for 2025?' });
  await expect(yearDeletion).toContainText('2 historic learner records for 2025');
  await yearDeletion.getByRole('button', { name: 'Delete selected year', exact: true }).click();
  await expect(page.getByRole('status', { name: 'Save notifications' })).toContainText('Historic learner numbers for 2025 deleted.');
  await softSelect(historyMode, 'Filter by mode', 'All modes');
  await expect(raw.getByRole('row', { name: /2025/ })).toHaveCount(0);
  await expect(raw.getByRole('row', { name: /2026 4 QOA Curriculum Live C 5/ })).toBeVisible();
  await page.reload();
  await button('Learner Projections').click();
  await historyYear.click();
  await expect(page.getByRole('listbox', { name: 'Filter by year' }).getByRole('option')).toHaveText([/All years/, /2026/]);
  await page.keyboard.press('Escape');
  await pickYear('2026');
  await button('CSV').click();
  const exported = page.waitForEvent('download');
  await button('Export filtered CSV').click();
  const exportedCsv = await readFile((await (await exported).path())!, 'utf8');
  expect(exportedCsv).toContain('"2026","4","QOA Curriculum","Live","C","5"');
  expect(exportedCsv).not.toContain('"2025"');
  await page.getByLabel('Import Master RP').setInputFiles({ name: 'Master RP.csv', mimeType: 'text/csv', buffer: Buffer.from(master) });
  const yearImport = page.getByRole('dialog', { name: 'Review CSV import' });
  await softSelect(yearImport.getByRole('combobox', { name: 'Import year' }), 'Import year', '2025');
  await expect(yearImport).toContainText('2 records across 1 year');
  await yearImport.getByRole('button', { name: 'Confirm import' }).click();
  await expect(yearImport).toBeHidden();
  await expect(raw.getByRole('row', { name: /2026 4 QOA Curriculum Live C 5/ })).toBeVisible();
  await pickYear('2025');
  await expect(raw.getByRole('row', { name: /2025 4 QOA Curriculum Live A 120/ })).toBeVisible();
  await button('Delete all').click();
  const deletion = page.getByRole('dialog', { name: 'Delete all historic learner numbers?' });
  await expect(deletion).toContainText('8 historic learner records across 2 years (2026, 2025)');
  await deletion.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(raw.getByRole('row', { name: /2025 4 QOA Curriculum Live A 120/ })).toBeVisible();
  await button('Delete all').click();
  await deletion.getByRole('button', { name: 'Delete all', exact: true }).click();
  await expect(page.getByRole('status', { name: 'Save notifications' })).toContainText('All historic learner numbers deleted.');
  await expect(raw).toContainText('Add a count or import a Master RP CSV');
  await page.reload();
  await button('Learner Projections').click();
  await expect(raw).toContainText('Add a count or import a Master RP CSV');
  await historyYear.click();
  await expect(page.getByRole('listbox', { name: 'Filter by year' }).getByRole('option')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await button('Allocations').click();
  await expect(science).toHaveText('Devon');
  await side.getByRole('link', { name: 'Devon', exact: true }).click();
  const editTeacher = page.getByRole('dialog', { name: /Edit teacher/i });
  await expect(editTeacher).toBeVisible();
  await expect.poll(() => editTeacher.locator('input').evaluateAll(inputs=>inputs.map(input=>(input as HTMLInputElement).value))).toContain('Devon');
  await editTeacher.getByRole('textbox',{name:'Teacher name',exact:true}).fill('Devon Updated');
  await editTeacher.getByRole('button',{name:'Save teacher',exact:true}).click();
  await expect(editTeacher).toBeHidden();
  await expect(science).toHaveText('Devon Updated');
  await button('Unassign all').click();
  await expect(button('Yes, unassign')).toBeDisabled();
  await page.getByLabel('Type RESET to confirm').fill('RESET');
  await expect(button('Yes, unassign')).toBeEnabled();
  await button('Cancel').click();
  await pick('Modes','Flipped');
  await button('Unassign filtered').click();
  await button('Yes, unassign').click();
  await expect(button('Unassign filtered')).toBeDisabled();
  await button('Reset filters').click();
  await expect(science).toHaveText('Devon Updated');
});

test('selects the next academic setup after importing new historic learner counts', async ({ page }) => {
  const destinationId = '6cbcbe70-23c4-4a48-8d56-9f8b199015ae';
  await page.addInitScript(id => {
    const year = '2028 Pilot';
    const original = { id: '2027', name: '2027 SH Jan-Dec', startDate: '2027-01-01', endDate: '2027-12-31', terms: [] };
    const destination = { id, name: year, startDate: '2028-01-01', endDate: '2028-12-31', terms: [] };
    if (localStorage.getItem('smt.academic-setups.v1')) return;
    localStorage.setItem('smt.academic-setups.v1', JSON.stringify({ activeId: original.id, setups: [original, destination] }));
    const empty = { years: [], curricula: [], grades: [], modes: [], programmes: [], subjects: [], departments: [], groups: [], positions: [], teachers: [], phases: [], allocations: [] };
    const cohort = { grade: '02', curriculum: 'CAPS', mode: 'Live' };
    const record = (data: object) => JSON.stringify({ version: 1, completedAt: null, audit: [], data });
    localStorage.setItem('smt.setup-2027.v1', record({ ...empty, projection: { sourceYear: 2026, stage: 'confirmed', useManual: false,
      baseline: [{ ...cohort, learners: 90 }], assumptions: [], term3: [{ ...cohort, year: 2026, id: 'history', group: 'A', learners: 90 }] } }));
    localStorage.setItem(`smt.academic-setup:${id}`, record({ ...empty, academicYear: year,
      programmes: [{ Code: '3', AcademicYear: year, Curriculum: 'CAPS', Grade: '03', SubjectCodes: 'MTH' }],
      subjects: [{ CourseCode: 'MTH', CourseSubjectName: 'Math', Periods: 'Live:4' }],
      groups: [{ Code: '3A', Name: 'Grade 03A', Programme: '3', Mode: 'Live', Learners: '140' }],
      projection: { sourceYear: 2026, stage: 'draft', useManual: false, baseline: [], assumptions: [],
        term3: [{ ...cohort, year: 2026, id: 'destination-history', group: 'A', learners: 80 }] },
    }));
  }, destinationId);

  await page.goto('/?settings=2027');
  await page.getByRole('button', { name: 'Learner Projections', exact: true }).click();
  await selectCsv(page.getByLabel('Import Master RP'), { name: '2027-actuals.csv', mimeType: 'text/csv',
    buffer: Buffer.from('Year,Grade,Curriculum,Mode,Class,Learners\n2027,02,CAPS,Live,A,100') });
  await expect(page.getByRole('table', { name: 'Historic learner numbers' })).toContainText('100');
  await page.getByRole('button', { name: 'Learner Growth', exact: true }).click();
  await page.getByText('Projection settings', { exact: false }).first().click();
  const apply = page.getByRole('button', { name: 'Apply to Tentative Allocations', exact: true });
  await expect(page.getByRole('combobox', { name: 'Projection source year' })).toHaveValue('2027');
  await expect(page.getByRole('combobox', { name: 'Destination academic setup' })).toHaveValue(destinationId);
  await expect(page.getByText('2028 · next grade', { exact: true })).toBeVisible();
  await expect(apply).toBeEnabled();
  await page.getByRole('spinbutton', { name: 'Growth percent for CAPS · 03 · Live' }).fill('10');
  await expect(page.getByRole('cell', { name: '110 projected learners', exact: true })).toBeVisible();
  await apply.click();
  const confirmation = page.getByRole('dialog', { name: 'Apply learner growth to Tentative Allocations' });
  await expect(confirmation).toContainText('Historic source year2027');
  await expect(confirmation).toContainText('Projection year2028');
  await expect(confirmation).toContainText('Destination setup2028 Pilot');
  await confirmation.getByRole('button', { name: 'Confirm and apply' }).click();
  await expect(confirmation).toBeHidden();
  const saved = await page.evaluate(id => ({
    source: JSON.parse(localStorage.getItem('smt.setup-2027.v1')!),
    destination: JSON.parse(localStorage.getItem(`smt.academic-setup:${id}`)!),
  }), destinationId);
  expect(saved.source.data.projection).toMatchObject({ stage: 'confirmed', sourceYear: 2026 });
  expect(saved.source.data.projection.term3.map((row: { year: number }) => row.year).sort()).toEqual([2026, 2027]);
  expect(saved.destination.data.projection.term3[0].id).toBe('destination-history');
  expect(saved.destination.data.allocationProjection).toMatchObject({ stage: 'tentative', sourceYear: 2027, projectionYear: 2028,
    assumptions: [{ grade: '03', growth: 10 }] });

  await page.getByRole('button', { name: 'Academic Setup', exact: true }).click();
  await page.getByRole('combobox', { name: 'Saved academic setups' }).selectOption(destinationId);
  await page.getByRole('button', { name: 'Make active', exact: true }).click();
  await page.getByRole('button', { name: 'Allocations', exact: true }).click();
  await expect(page.getByRole('rowheader', { name: /Grade 03A/ })).toContainText('110 projected · 140 max');
  await page.getByRole('button', { name: 'Confirm allocations', exact: true }).click();
  const confirm = page.getByRole('dialog', { name: 'Confirm allocations' });
  await confirm.getByRole('button', { name: 'Confirm', exact: true }).click();
  await expect(page.getByText('Live learner counts are awaiting a portal connection.')).toBeVisible();

  const growthLink = page.getByRole('button', { name: 'Open Learner Growth', exact: true });
  await growthLink.hover();
  await expect(growthLink).toHaveCSS('outline-style', 'solid');
  await growthLink.click();
  await expect(page.getByRole('heading', { name: 'Learner Growth & Projection' })).toBeVisible();
  await page.getByRole('button', { name: 'Open allocations', exact: true }).click();
  await expect(page.getByText('Live learner counts are awaiting a portal connection.')).toBeVisible();

});
