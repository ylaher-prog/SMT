import { test, expect, type Page } from '@playwright/test';
import { buildSync } from 'esbuild';

async function openWeek(page:Page, periods=2, available=Infinity) {
    const bundle = buildSync({
        stdin: {
            loader: 'tsx', resolveDir: process.cwd(),
            contents: `
                import { useState } from 'react';
                import { createRoot } from 'react-dom/client';
                import PhaseTimetable from './components/PhaseTimetable';
                import { defaults, choicesFor } from './utils/phaseRules';

                const data = {
                    groups: [{ Code:'C', Name:'Grade 5', Mode:'Live' }],
                    subjects: [{ CourseCode:'M', CourseSubjectName:'Maths', Periods:'Live:${periods}' }],
                    teachers: [{ Code:'T', Name:'Alex' }],
                    allocations: [{ Class:'C', Subject:'M', Teacher:'T' }],
                };
                const choices = choicesFor('Live', defaults);
                function Week() {
                    const [times, setTimes] = useState([-1, choices[0], ...Array(${periods}-2).fill(-1)]);
                    return <PhaseTimetable data={data} editable ready busy={false}
                        schedule={{ times, generated:true, rules:defaults, blocked:[['T', choices.slice(${available})]], pinned:[] }}
                        change={(action, index, time, fix) => {
                            if (action === 'fix' || action === 'fixAll') setTimes(times.map((t,i) => fix.find(([j])=>j===i)?.[2] ?? t));
                            if (action === 'move') setTimes(times.map((t,i) => i === index ? time : t));
                        }}/>;
                }
                createRoot(document.body).render(<Week/>);
            `,
        },
        jsx: 'automatic', bundle: true, write: false,
    });
    await page.addScriptTag({ content: bundle.outputFiles[0].text });
}

test('returns to the original unscheduled lesson after freeing a conflicting period', async ({ page }) => {
    await openWeek(page);
    const move = page.getByLabel('Move lesson');
    const blocked = await move.locator('option:disabled').first().getAttribute('value');
    await page.getByRole('button', { name: /Group busy.*#2/ }).click();
    const back = page.getByRole('button', { name: /Back to Grade 5.*#1/ });
    await expect(back).toContainText('still blocked');
    await expect(move).toHaveValue(blocked!);
    await move.selectOption({ index: 2 });
    await expect(back).toContainText('now free');
    await back.click();
    await expect(move).toBeFocused();
    await expect(move).toHaveValue('-1');
    await expect(page.getByText('No other lessons move')).toBeVisible();
    await page.getByRole('button', { name: 'Apply fix' }).click();
    await expect(page.getByRole('button', { name: 'Apply fix' })).toHaveCount(0);
    await expect(page.getByText('2 of 2 periods scheduled')).toBeVisible();
    await expect(page.getByRole('region', { name: 'Outstanding items' })).toHaveCount(0);
});

test('keeps the saved lesson selected and cycles through remaining clashes without applying more fixes', async ({page})=>{
    await openWeek(page,4);
    const next=page.getByRole('button',{name:/Next clash/});
    const apply=page.getByRole('button',{name:'Apply fix'});
    const move=page.getByLabel('Move lesson');
    await apply.click();
    await expect(move).not.toHaveValue('-1');
    await expect(apply).toHaveCount(0);
    await expect(next).toContainText('2 left');
    await next.click();
    await expect(move).toBeFocused();
    await expect(next).toHaveAttribute('title',/#4$/);
    await next.click();
    await expect(next).toHaveAttribute('title',/#3$/);
    await expect(page.getByText('2 of 4 periods scheduled')).toBeVisible();
    await apply.click();
    await expect(next).toContainText('1 left');
    await next.click();
    await expect(next).toHaveCount(0);
    await apply.click();
    await expect(page.getByText('4 of 4 periods scheduled')).toBeVisible();
    await expect(next).toHaveCount(0);
});

test('previews the whole phase, cancels without saving and applies only safe fixes',async ({page})=>{
    await openWeek(page,4,3);
    const preview=page.getByRole('dialog',{name:'Review clash fixes'});
    const open=page.getByRole('button',{name:'Fix all clashes'});
    const apply=preview.getByRole('button',{name:'Apply safe fixes'});
    await open.click();
    await expect(preview).toContainText('2 to fix · 0 other lessons moved · 1 for manual review');
    await expect(preview.getByText(/Unscheduled →/)).toHaveCount(2);
    await preview.getByRole('button',{name:'Cancel'}).click();
    await expect(page.getByText('1 of 4 periods scheduled')).toBeVisible();
    await open.click();
    await apply.click();
    await expect(page.getByText('3 of 4 periods scheduled')).toBeVisible();
    await open.click();
    await expect(apply).toHaveCount(0);
    await preview.getByRole('button',{name:/Grade 5/}).click();
    await expect(page.getByLabel('Move lesson')).toBeFocused();
});
