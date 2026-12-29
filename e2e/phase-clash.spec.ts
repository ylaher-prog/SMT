import { test, expect } from '@playwright/test';
import { buildSync } from 'esbuild';

test('returns to the original unscheduled lesson after freeing a conflicting period', async ({ page }) => {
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
                    subjects: [{ CourseCode:'M', CourseSubjectName:'Maths', Periods:'Live:2' }],
                    teachers: [{ Code:'T', Name:'Alex' }],
                    allocations: [{ Class:'C', Subject:'M', Teacher:'T' }],
                };
                const choices = choicesFor('Live', defaults);
                function Week() {
                    const [times, setTimes] = useState([-1, choices[0]]);
                    return <PhaseTimetable data={data} editable ready busy={false}
                        schedule={{ times, generated:true, rules:defaults, blocked:[], pinned:[] }}
                        change={(action, index, time, fix) => {
                            if (action === 'fix') setTimes(times.map((t,i) => fix.find(([j])=>j===i)?.[2] ?? t));
                            if (action === 'move') setTimes(times.map((t,i) => i === index ? time : t));
                        }}/>;
                }
                createRoot(document.body).render(<Week/>);
            `,
        },
        jsx: 'automatic', bundle: true, write: false,
    });
    await page.addScriptTag({ content: bundle.outputFiles[0].text });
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
