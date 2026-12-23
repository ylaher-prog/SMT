import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';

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
  await page.getByRole('button', { name: '2026 Senior Phase', exact: true }).click();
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
    await page.getByLabel(`Import ${table} CSV`, { exact: true }).setInputFiles({
      name: 'fixture.csv', mimeType: 'text/csv', buffer: Buffer.from(csv),
    });
    await expect(page.getByText(`2027 setup saved as version ${index + 1}.`, { exact: true })).toBeVisible();
  }
  await steps.getByRole('button', { name: /Base Items/ }).click();
}

test('imports individual CSVs into the nine-step academic setup', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  const steps = page.getByRole('navigation', { name: '2027 setup steps' });
  await expect(steps.getByRole('button')).toHaveCount(9);
  await expect(steps.getByRole('button', { name: /Programmes/ })).toBeDisabled();
  await expect(page.getByRole('button', { name: /Next · Programmes/ })).toBeDisabled();
  await page.getByRole('button', { name: 'Setup guide', exact: true }).click();
  const guide = page.getByRole('dialog', { name: 'Complete Academic Setup' });
  await expect(guide.getByText(/Every class subject needs a teacher/)).toBeVisible();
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
  await expect(steps.getByRole('button', { name: /Class Groups/ })).toBeEnabled();
  await expect(page.getByText('3 of 8 steps complete')).toBeVisible();
  const upload = async (section: string, content: string) => {
    await steps.getByRole('button', { name: new RegExp(section) }).click();
    await page.getByLabel(`Import AI Studio ${section} CSV`, { exact: true }).setInputFiles({
      name: 'fixture.csv', mimeType: 'text/csv', buffer: Buffer.from(content),
    });
  };
  await upload('Class Groups', [
    'name,program,mode,learnerCapacity,subjects,academicYear,addToTimetable',
    'Class A,P1,Live,18,S1,2027 SH Jan-Dec,true',
    'Class B,P1,Live,18,,2027 SH Jan-Dec,true',
    'Old class,P1,Live,20,,2026,true',
  ].join('\n'));
  await expect(page.getByText('2 imported · 1 rows skipped.')).toBeVisible();
  const groupTable = page.getByRole('region', { name: 'Class Groups table' });
  await expect(groupTable.getByRole('columnheader', { name: 'Learners' })).toBeVisible();
  await page.getByRole('button', { name: 'Auto-Link Programmes', exact: true }).click();
  await expect(page.getByText('1 class groups updated · 0 need a programme selected.')).toBeVisible();
  await expect(groupTable.getByRole('row', { name: /Class A/ }).getByRole('cell', { name: '2', exact: true })).toBeVisible();
  await expect(groupTable.getByRole('cell', { name: '18', exact: true })).toHaveCount(2);
  await page.getByRole('region', { name: 'Class Groups', exact: true }).getByRole('combobox', { name: 'Delivery mode', exact: true }).selectOption('Live');
  await expect(page.getByRole('button', { name: 'Clear filters', exact: true })).toBeVisible();
  await expect(groupTable.getByRole('cell', { name: 'Class A', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Clear filters', exact: true }).click();
  await page.getByRole('searchbox', { name: 'Search' }).fill('Class B');
  await expect(groupTable.getByRole('cell', { name: 'Class B', exact: true })).toBeVisible();
  await expect(groupTable.getByRole('cell', { name: 'Class A', exact: true })).toHaveCount(0);
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export filtered CSV', exact: true }).click();
  const exported = await download;
  expect(exported.suggestedFilename()).toBe('groups-2027.csv');
  await page.getByRole('button', { name: 'Clear filters', exact: true }).click();
  await expect(groupTable.getByRole('cell', { name: 'Class A', exact: true })).toBeVisible();
  const template = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Template', exact: true }).click();
  expect((await template).suggestedFilename()).toBe('groups-template.csv');
  await page.getByLabel('Import AI Studio Class Groups CSV', { exact: true }).setInputFiles({
    name: 'groups-2027.csv', mimeType: 'text/csv',
    buffer: Buffer.from('Code,Name,Programme,Mode,Learners,Subjects\nclass-b,Class B,P1,Live,19,'),
  });
  await expect(groupTable.getByRole('cell', { name: '19', exact: true })).toBeVisible();
  await upload('Hierarchy', 'ID,PositionName,ReportsTo,Permissions\ninst,Teacher,None,');
  await expect(page.getByText('1 imported.')).toBeVisible();
  await upload('Teachers', 'Full Name,Employee Code,Position,Programmes,Max Learners,Max Periods By Mode\nDemo Teacher,T1,Teacher,P1,25,Live:4');
  await expect(page.getByRole('region', { name: 'Teachers table' }).getByRole('cell', { name: 'P1', exact: true })).toBeVisible();
  await expect(steps.getByRole('button', { name: /Allocations/ })).toBeDisabled();
  await steps.getByRole('button', { name: /Phases/ }).click();
  await page.getByLabel('Import Phases CSV', { exact: true }).setInputFiles({
    name: 'fixture-phases.csv', mimeType: 'text/csv', buffer: Buffer.from('Code,Name,Grades,Lead\nPH1,Senior Phase,5,T1'),
  });
  await expect(steps.getByRole('button', { name: /Allocations/ })).toBeEnabled();
  await steps.getByRole('button', { name: /Allocations/ }).click();
  await page.getByRole('button', { name: 'Auto-Allocate', exact: true }).click();
  await expect(page.getByText('1 open slots filled · 0 need linked teachers · 3 exceed capacity · 0 need weekly periods.')).toBeVisible();
  await expect(steps.getByRole('button', { name: /Summary & Audit/ })).toBeDisabled();

  await upload('Teachers', 'Full Name,Employee Code,Position,Programmes,Max Learners,Max Periods By Mode\nSecond Teacher,T2,Teacher,P1,80,Live:24');
  await steps.getByRole('button', { name: /Allocations/ }).click();
  await page.getByRole('button', { name: 'Auto-Allocate', exact: true }).click();
  await expect(page.getByRole('region', { name: 'Allocations table' }).getByRole('row')).toHaveCount(5);
  await steps.getByRole('button', { name: /Summary & Audit/ }).click();
  await page.getByRole('button', { name: 'Complete Setup', exact: true }).click();
  await expect(page.getByText('2027 academic setup completed.')).toBeVisible();
  await steps.getByRole('button', { name: /Subjects/ }).click();
  const deleteSubjects = page.getByRole('button', { name: 'Delete all subjects', exact: true });
  await page.getByRole('searchbox', { name: 'Search' }).fill('Mathematics');
  await deleteSubjects.click();
  const confirmation = page.getByRole('dialog');
  await expect(confirmation).toContainText('every subject (2), including any hidden by filters');
  await expect(confirmation).toContainText('subject allocations (4)');
  await confirmation.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(page.getByRole('cell', { name: 'Mathematics', exact: true })).toBeVisible();
  await deleteSubjects.click();
  await confirmation.getByRole('button', { name: 'Delete all subjects', exact: true }).click();
  await expect(page.getByText('Subjects cleared.', { exact: true })).toBeVisible();
  await page.reload();
  await steps.getByRole('button', { name: /Subjects/ }).click();
  await expect(deleteSubjects).toBeDisabled();
  await expect(page.getByText('No entries yet. Import a CSV or add an entry.')).toBeVisible();
  await steps.getByRole('button', { name: /Programmes/ }).click();
  await expect(page.getByRole('region', { name: 'Programmes table' }).getByRole('cell', { name: 'P1', exact: true })).toBeVisible();
  await page.getByRole('button', { name: '2026 Senior Phase', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Teacher capacity', exact: true })).toBeVisible();
});

test('shares curriculum and mode colours across Base Items, Allocations, and Dashboard', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('button', { name: '2026 Senior Phase', exact: true }).click();
  await page.getByRole('button', { name: 'Choose colour for British', exact: true }).click();
  const curriculum = page.getByRole('dialog', { name: 'Colour for British', exact: true });
  await curriculum.getByRole('button', { name: 'Indigo', exact: true }).click();
  await curriculum.getByRole('button', { name: 'Save colour' }).click();
  await page.getByRole('button', { name: 'Choose colour for Live', exact: true }).click();
  const mode = page.getByRole('dialog', { name: 'Colour for Live', exact: true });
  await mode.getByRole('textbox', { name: 'Hex code' }).fill('#16A085');
  await mode.getByRole('button', { name: 'Save colour' }).click();
  await page.getByRole('button', { name: 'Allocations', exact: true }).click();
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
  await page.getByLabel('Import Delivery modes CSV').setInputFiles({
    name: 'modes.csv', mimeType: 'text/csv', buffer: Buffer.from('Mode\nLive'),
  });
  await expect(page.getByRole('region', { name: 'Delivery modes table' }).locator('[data-academic-colour="#16A085"]')).toHaveText('Live');
  await page.getByRole('button', { name: 'Choose colour for Live', exact: true }).click();
  await page.getByRole('dialog', { name: 'Colour for Live', exact: true }).getByRole('button', { name: 'Remove colour' }).click();
  await expect(page.getByRole('region', { name: 'Delivery modes table' }).locator('[data-academic-colour]')).toHaveCount(0);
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
    "Subjects": "CourseCode,CourseSubjectName,Type,TeamName,TeamLeader,Curricula,Grades,Periods\nS1,Mathematics,Core,,,Demo Curriculum,5;6,Live:4;Flipped Morning:4",
  });
  await button('Programme Rules').click();
  const rules = page.getByRole('table', { name: 'Grade and mode rules for Demo Curriculum' });
  await rules.getByRole('checkbox', { name: 'Offer grade 5' }).check();
  await expect(button('Apply rules and generate programmes')).toBeDisabled();
  await rules.getByRole('checkbox', { name: 'Grade 5: Live' }).check();
  await rules.getByRole('checkbox', { name: 'Offer grade 6' }).check();
  await rules.getByRole('checkbox', { name: 'Grade 6: Flipped Morning' }).check();
  await button('Apply rules and generate programmes').click();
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
  await page.getByRole('spinbutton', { name: 'Weekly periods', exact: true }).first().fill('5');
  await button('Apply entry').click();
  await expect(subjects.getByText('Live:5;Flipped Morning:4')).toBeVisible();
  const templateDownload = page.waitForEvent('download');
  await button('Template').click();
  expect(await readFile((await (await templateDownload).path())!, 'utf8')).toContain('"Mode","WeeklyPeriods"');
  await page.getByLabel('Import Subjects CSV').setInputFiles({
    name: 'subjects.csv', mimeType: 'text/csv', buffer: Buffer.from('CourseCode,Mode,WeeklyPeriods\nS1,Live,6\nS1,Flipped Morning,4'),
  });
  await expect(subjects.getByText('Live:6;Flipped Morning:4')).toBeVisible();
  await steps.getByRole('button', { name: /Class Groups/ }).click();
  const groupImport = page.getByLabel('Import AI Studio Class Groups CSV');
  const uploadClass = async (mode: string) => groupImport.setInputFiles({
    name: 'classes.csv', mimeType: 'text/csv',
    buffer: Buffer.from(`name,program,mode,learnerCapacity,subjects,academicYear,addToTimetable\nGroup A,KEEP-P5,${mode},20,,2027 SH Jan-Dec,true`),
  });
  await uploadClass('Flipped Morning');
  await expect(page.getByRole('alert')).toContainText('outside the rules');
  await uploadClass('Live');
  await expect(steps.getByRole('button', { name: /Hierarchy/ })).toHaveAttribute('aria-current', 'step');
  await steps.getByRole('button', { name: /Class Groups/ }).click();
  await expect(page.getByRole('region', { name: 'Class Groups table' }).getByRole('cell', { name: 'Group A' })).toBeVisible();
  await steps.getByRole('button', { name: /Base Items/ }).click();
  await rules.getByRole('checkbox', { name: 'Grade 5: Live' }).uncheck();
  await rules.getByRole('checkbox', { name: 'Grade 5: Flipped Morning' }).check();
  await button('Apply rules and generate programmes').click();
  await expect(page.getByRole('alert')).toContainText('Group A');
  await expect(page.getByText(/2027 setup saved as version [0-9]+/)).toBeVisible();
  await steps.getByRole('button', { name: /Hierarchy/ }).click();
  await page.getByLabel('Import AI Studio Hierarchy CSV').setInputFiles({
    name: 'positions.csv', mimeType: 'text/csv', buffer: Buffer.from('ID,PositionName,ReportsTo,Permissions\nlead,Subject Lead,None,'),
  });
  await steps.getByRole('button', { name: /Teachers/ }).click();
  await page.getByLabel('Import AI Studio Teachers CSV').setInputFiles({
    name: 'teachers.csv', mimeType: 'text/csv',
    buffer: Buffer.from('Code,Name,Position,Programmes,TeachingSubjects,LeadSubjects\nT1,Alex Morgan,lead,KEEP-P5,S1,S1'),
  });
  await steps.getByRole('button', { name: /Subjects/ }).click();
  await expect(subjects.getByRole('cell', { name: 'Alex Morgan', exact: true })).toHaveCount(2);
  const exportDownload = page.waitForEvent('download');
  await button('Export CSV').click();
  const exported = await readFile((await (await exportDownload).path())!, 'utf8');
  expect(exported).toContain('"Mode","WeeklyPeriods","Team","TeamLeader"');
  expect(exported).toContain('"Live","6","Alex Morgan","Alex Morgan"');
  await page.getByLabel('Import Subjects CSV').setInputFiles({
    name: 'roundtrip.csv', mimeType: 'text/csv', buffer: Buffer.from(exported),
  });
  await expect(subjects.getByRole('cell', { name: 'Alex Morgan', exact: true })).toHaveCount(2);
});

test('prefills grade and mode rules from programmes and flags programmes with no common mode', async ({ page }) => {
  await page.goto('/');
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await button('Settings').click();
  await importSetupTables(page, {
    "Academic years": "Year\n2027 SH Jan-Dec",
    "Curricula": "ID,CurriculumName\nCUR,Demo Curriculum",
    "Grades": "Grade\n5\n6",
    "Delivery modes": "Mode\nLive\nFlipped Morning",
    "Programmes": "Code,ProgramName,AcademicYear,Curriculum,Grade,SubjectCodes,SubjectNames,Description\nP5,Grade 5,2027 SH Jan-Dec,Demo Curriculum,5,,,\nP6,Grade 6,2027 SH Jan-Dec,Demo Curriculum,6,S2;S3,Science;Art,",
    "Subjects": "CourseCode,CourseSubjectName,Type,TeamName,TeamLeader,Curricula,Grades,Periods\nS1,Mathematics,Core,,,Demo Curriculum,5,Live:4\nS2,Science,Core,,,Demo Curriculum,6,Live:4\nS3,Art,Core,,,Demo Curriculum,6,Flipped Morning:4",
  });
  await button('Programme Rules').click();
  await button('Prefill from programmes').click();
  await expect(page.getByText(/1 grades prefilled · 1 need delivery mode review · 0 programmes linked to subjects/)).toBeVisible();
  const ruleTable = page.getByRole('table', { name: 'Grade and mode rules for Demo Curriculum' });
  await expect(ruleTable.getByRole('checkbox', { name: 'Grade 5: Live', exact: true })).toBeChecked();
  await expect(ruleTable.getByRole('checkbox', { name: 'Grade 6: Live', exact: true })).not.toBeChecked();
  await ruleTable.getByRole('checkbox', { name: 'Grade 6: Live', exact: true }).check();
  await button('Apply rules and generate programmes').click();
  const steps = page.getByRole('navigation', { name: '2027 setup steps' });
  await steps.getByRole('button', { name: /Programmes/ }).click();
  const programmes = page.getByRole('region', { name: 'Programmes table' });
  await expect(programmes.getByRole('row', { name: /P5/ })).toContainText('Configured');
  await expect(programmes.getByRole('row', { name: /P5/ }).getByRole('cell', { name: '1', exact: true })).toBeVisible();
  await expect(page.getByText(/2027 setup saved as version [0-9]+/)).toBeVisible();
  await page.reload();
  await button('Settings').click();
  await page.getByRole('navigation', { name: '2027 setup steps' }).getByRole('button', { name: /Programmes/ }).click();
  await expect(page.getByRole('region', { name: 'Programmes table' }).getByRole('row', { name: /P5/ })).toContainText('Configured');
});

test('opens each next setup step and saves automatic programme links', async ({ page }) => {
  await page.goto('/?settings=2027');
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  const steps = page.getByRole('navigation', { name: '2027 setup steps' });
  const currentStep = (name: RegExp) => expect(steps.getByRole('button', { name })).toHaveAttribute('aria-current', 'step');
  const importTable = (label: string, csv: string) => page.getByLabel(`Import ${label} CSV`, { exact: true }).setInputFiles({
    name: 'setup.csv', mimeType: 'text/csv', buffer: Buffer.from(csv),
  });
  await importSetupTables(page, {
    'Academic years': 'Year\n2027 SH Jan-Dec',
    Curricula: 'ID,CurriculumName\nCAPS,CAPS',
    Grades: 'Grade\n5',
    'Delivery modes': 'Mode\nLive',
  });
  await button('Programme Rules').click();
  await page.getByRole('checkbox', { name: 'Offer grade 5', exact: true }).check();
  await page.getByRole('checkbox', { name: 'Grade 5: Live', exact: true }).check();
  await button('Apply rules and generate programmes').click();
  await currentStep(/Subjects/);
  await expect(steps.getByRole('button', { name: /Class Groups/ })).toBeDisabled();
  await importTable('Subjects', 'CourseCode,CourseSubjectName,Curricula,Grades,Mode,WeeklyPeriods\nMTH,Math,CAPS,5,Live,4');
  await currentStep(/Class Groups/);
  await importTable('AI Studio Class Groups', 'Code,Name,Programme,Mode,Learners\nG1,CAPS-5-Y27 Class A,,Live,20');
  await currentStep(/Hierarchy/);
  await importTable('AI Studio Hierarchy', 'Code,Name\nTEACH,Teacher');
  await currentStep(/Teachers/);
  await importTable('AI Studio Teachers', 'Code,Name,Position,TeachingSubjects\nT1,Example Teacher,TEACH,MTH');
  await currentStep(/Phases/);
  await importTable('Phases', 'Code,Name,Grades,Lead\nPH1,Example Phase,5,T1');
  await currentStep(/Allocations/);
  await button('Auto-Allocate').click();
  await currentStep(/Summary & Audit/);
  await button('Complete Setup').click();
  await expect(page.getByText('2027 academic setup completed.')).toBeVisible();
  await page.reload();
  await steps.getByRole('button', { name: /Phases/ }).click();
  await expect(page.getByRole('region', { name: 'Phases table' }).getByRole('row', { name: /Example Phase/ })).toContainText('CAPS-5-Y27');
  await steps.getByRole('button', { name: /Allocations/ }).click();
  await expect(page.getByRole('region', { name: 'Allocations table' }).getByRole('row', { name: /G1/ })).toContainText('Example Teacher');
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
    'Delivery modes': 'Mode\nLive\nSelf-Paced',
  });
  await tabs.getByRole('button', { name: 'Grades', exact: true }).click();
  await page.getByPlaceholder('Search grades').fill('Grade 2');
  await button('Remove all').click();
  const confirmation = page.getByRole('dialog');
  await expect(confirmation).toContainText('all 2 entries');
  await confirmation.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(page.getByRole('cell', { name: 'Grade 2', exact: true })).toBeVisible();

  for (const table of ['Grades', 'Academic years', 'Curricula', 'Delivery modes']) {
    await tabs.getByRole('button', { name: table, exact: true }).click();
    await button('Remove all').click();
    await confirmation.getByRole('button', { name: 'Remove all entries', exact: true }).click();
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
  await button('Remove entry').click();
  await button('Remove curriculum').click();
  await expect(page.getByRole('alert')).toContainText('Reassign the programmes using Islamic Studies (IS) before removing it (IS-R).');
  await button('Cancel').click();
  await button('Edit QR').click();
  await button('Remove entry').click();
  await button('Remove curriculum').click();
  await expect(page.getByText('Quranic Studies (QR) removed and saved.', { exact: true })).toBeVisible();
  await page.reload();
  await button('Curricula').click();
  await expect(button('Edit QR')).toHaveCount(0);
  await steps.getByRole('button', { name: /Subjects/ }).click();
  const subjects = page.getByRole('region', { name: 'Subjects table' });
  await expect(subjects.getByRole('row', { name: /R DUA/ })).toContainText('IS-R');
  await expect(subjects.getByRole('row', { name: /R QUR/ })).toContainText('Islamic Studies (IS)');
  await expect(subjects).not.toContainText('Quranic Studies (QR)');
});

test('clears grade links and lets existing programmes be assigned to imported replacements', async ({ page }) => {
  await page.goto('/?settings=2027');
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  const tabs = page.getByRole('navigation', { name: 'Base Items tables' });
  const steps = page.getByRole('navigation', { name: '2027 setup steps' });
  await importSetupTables(page, {
    'Academic years': 'Year\n2027 SH Jan-Dec',
    Curricula: 'ID,CurriculumName\nC,Example Curriculum',
    Grades: 'Grade\n1',
    'Delivery modes': 'Mode\nLive',
    Programmes: 'Code,ProgramName,AcademicYear,Curriculum,Grade,SubjectCodes,SubjectNames\nP1,Example Programme,2027 SH Jan-Dec,Example Curriculum,1,S1,Math',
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
  await page.getByLabel('Import Grades CSV').setInputFiles({
    name: 'grades.csv', mimeType: 'text/csv', buffer: Buffer.from('Grade\nGrade 01/Year 02'),
  });
  await expect(page.getByText('1 grade added.', { exact: true })).toBeVisible();
  await page.reload();
  await tabs.getByRole('button', { name: 'Grades', exact: true }).click();
  await expect(page.getByRole('cell', { name: 'Grade 01/Year 02', exact: true })).toBeVisible();
  await expect(page.getByRole('cell', { name: '1', exact: true })).toHaveCount(0);
  await steps.getByRole('button', { name: /Programmes/ }).click();
  const programmes = page.getByRole('region', { name: 'Programmes table' });
  await expect(programmes.getByRole('cell', { name: 'P1', exact: true })).toBeVisible();
  await button('Edit P1').click();
  await page.locator('form').getByRole('combobox', { name: 'Grade', exact: true }).selectOption('Grade 01/Year 02');
  await button('Apply entry').click();
  await expect(programmes.getByRole('row', { name: /P1/ })).toContainText('Grade 01/Year 02');
  await expect(page.getByText(/2027 setup saved as version/)).toBeVisible();
});

test('previews and restores existing programme grades and rules in bulk', async ({ page }) => {
  await page.goto('/?settings=2027');
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  const steps = page.getByRole('navigation', { name: '2027 setup steps' });
  await importSetupTables(page, {
    'Academic years': 'Year\n2027 SH Jan-Dec',
    Curricula: 'ID,CurriculumName\nBIC,British\nCAPS,CAPS',
    Grades: 'Grade\n4\nIG1\n5',
    'Delivery modes': 'Mode\nLive\nSelf-Paced',
    Programmes: [
      'Code,ProgramName,AcademicYear,Curriculum,Grade,SubjectCodes',
      'BIC-04-Y27,British (Grade 04 / Year 05) Y27,2027 SH Jan-Dec,British,4,S1',
      'BIC-IG1-Y27,iGCSE (IG1 / Grade 10) Y27,2027 SH Jan-Dec,British,IG1,S2',
      'CAPS-05-Y27,CAPS (Grade 04) Y27,2027 SH Jan-Dec,CAPS,5,S1',
    ].join('\n'),
    Subjects: 'CourseCode,CourseSubjectName,Mode,WeeklyPeriods\nS1,Math,Live,4\nS2,Science,Self-Paced,5',
  });
  await steps.getByRole('button', { name: /Class Groups/ }).click();
  await page.getByLabel('Import AI Studio Class Groups CSV', { exact: true }).setInputFiles({
    name: 'classes.csv', mimeType: 'text/csv',
    buffer: Buffer.from('Code,Name,Programme,Mode,Learners\nG1,British class,BIC-04-Y27,Live,20'),
  });
  await expect(page.getByText('2027 setup saved as version 7.', { exact: true })).toBeVisible();
  await steps.getByRole('button', { name: /Base Items/ }).click();
  await button('Grades').click();
  await button('Remove all').click();
  await button('Clear grade links and remove all').click();
  await expect(page.getByText('Grades cleared.', { exact: true })).toBeVisible();
  await page.getByLabel('Import Grades CSV').setInputFiles({
    name: 'grades.csv', mimeType: 'text/csv',
    buffer: Buffer.from('Grade\nGrade 04/Year 05\nGrade 05/Year 06\nGrade 10\nInternational GCSE Year 1'),
  });
  await expect(page.getByText('4 grades added.', { exact: true })).toBeVisible();
  await button('Programme Rules').click();
  await button('Auto-link grades and rebuild rules').click();
  const preview = page.getByRole('region', { name: 'Grade matches' });
  await expect(preview).toContainText('BIC-04-Y27 → Grade 04/Year 05');
  await expect(preview).toContainText('BIC-IG1-Y27 → International GCSE Year 1');
  await expect(preview).toContainText('CAPS-05-Y27 · More than one possible grade');
  await button('Apply grade links and rules').click();
  await expect(page.getByText('2027 setup saved as version 10.', { exact: true })).toBeVisible();
  await page.reload();
  await button('Programme Rules').click();
  const rules = page.getByRole('table', { name: 'Grade and mode rules for British' });
  await expect(rules.getByRole('checkbox', { name: 'Grade Grade 04/Year 05: Live', exact: true })).toBeChecked();
  await expect(rules.getByRole('checkbox', { name: 'Grade International GCSE Year 1: Self-Paced', exact: true })).toBeChecked();
  await page.getByRole('combobox', { name: 'Curriculum', exact: true }).selectOption('CAPS');
  const capsRules = page.getByRole('table', { name: 'Grade and mode rules for CAPS' });
  const capsGrade = capsRules.getByRole('checkbox', { name: 'Offer grade Grade 05/Year 06', exact: true });
  const capsMode = capsRules.getByRole('checkbox', { name: 'Grade Grade 05/Year 06: Live', exact: true });
  await expect(capsGrade).toBeEnabled();
  await expect(capsMode).toBeDisabled();
  await capsGrade.check();
  await capsMode.check();
  await button('Apply rules').click();
  await expect(page.getByText('2027 setup saved as version 11.', { exact: true })).toBeVisible();
  await page.reload();
  await button('Programme Rules').click();
  await page.getByRole('combobox', { name: 'Curriculum', exact: true }).selectOption('CAPS');
  await expect(capsMode).toBeChecked();
  await steps.getByRole('button', { name: /Programmes/ }).click();
  const programmes = page.getByRole('region', { name: 'Programmes table' });
  await expect(programmes.getByRole('row', { name: /BIC-04-Y27/ })).toContainText('Grade 04/Year 05');
  await expect(programmes.getByRole('row', { name: /BIC-IG1-Y27/ })).toContainText('International GCSE Year 1');
  await expect(programmes.getByRole('row', { name: /CAPS-05-Y27/ })).not.toContainText('Grade 05/Year 06');
  await expect(programmes.getByRole('row')).toHaveCount(4);
});
