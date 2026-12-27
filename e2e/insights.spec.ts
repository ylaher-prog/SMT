import { test, expect } from '@playwright/test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { RevenueInsights } from '../components/PlanningInsights';
import { summarizeRevenue, type WorksheetRow } from '../utils/learnerGrowthModel';

test('reconciles projected revenue across volume, fees and new cohorts', async ({ page }) => {
    const years = [2026, 2027];
    const records: WorksheetRow[] = ['5', '6'].map(grade => ({
        key: grade, cohort: { curriculum: 'Test', grade, mode: 'Live' },
        needsDestination: false, actual: () => undefined,
        annual: year => grade === '5'
            ? { active: true, projected: year === 2026 ? 10 : 12, fee: year === 2026 ? 100 : 110 }
            : year === 2026 ? { active: false } : { active: true, projected: 2, fee: 80 },
    }));
    const html = renderToStaticMarkup(createElement(RevenueInsights, {
        years, records, totals: years.map(year => summarizeRevenue(records, year)), pending: false, open: () => {},
    }));
    await page.setContent(html);
    await expect(page.locator('summary')).toContainText(/480/);
    await expect(page.locator('details')).toContainText(/Learner change.*200.*Fee change.*120.*Unmatched cohorts.*160/);
});
