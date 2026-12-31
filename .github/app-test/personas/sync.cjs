// Persona "sync": the owner's second phone (the web build in Chromium) on the same shop.
// Checks that stock is shared through the cloud, that a stock change on one phone reaches the
// other live, and reports which records stay on one phone only.
const SHOP = 'Tigist Mini Market';
const SUGAR = 'Sugar 1kg';
const OIL = 'Cooking oil 1L';
const ONBOARDING = 'Choose Your Business Model & Plan';

// Clicks the first visible match (desktop and phone layouts both render some buttons).
async function clickVisible(loc, timeout = 8000) {
  const n = await loc.count();
  for (let i = 0; i < n; i++) {
    const el = loc.nth(i);
    if (await el.isVisible()) {
      await el.click({ timeout });
      return true;
    }
  }
  return false;
}

// Desktop shows a tab bar, phones a bottom bar; the credit tab is "Credit" on phones.
async function goTab(page, names) {
  for (const name of names) {
    if (await clickVisible(page.getByRole('button', { name, exact: true }))) {
      await page.waitForTimeout(500);
      return;
    }
  }
  throw new Error(`no visible tab button: ${names.join(' / ')}`);
}

// The cashier the owner persona added; the staff roster (with PINs) syncs to every device.
let knownStaff = null;

async function openAdjust(page, staff = knownStaff) {
  await goTab(page, ['Dashboard']);
  if (!(await clickVisible(page.getByRole('button', { name: 'Stock In/Out', exact: true })))) {
    throw new Error('no visible "Stock In/Out" button on the dashboard');
  }
  const form = page.locator('form').filter({ has: page.getByRole('button', { name: 'Commit Adjustment' }) });
  const lock = page.getByText('Who is selling? Enter your PIN.');
  await form.or(lock).first().waitFor();
  // The staff roster (with PINs) now syncs, so the second device asks for the seller's PIN too.
  if (await lock.isVisible().catch(() => false)) {
    if (!staff || !staff.pin) throw new Error('the second device asks for a seller PIN but no staff PIN is known');
    await page.getByLabel('Seller', { exact: true }).selectOption({ label: staff.name }).catch(() => {});
    await page.getByLabel('PIN', { exact: true }).fill(staff.pin);
    await page.getByRole('button', { name: 'Unlock', exact: true }).click();
    await page.getByText(new RegExp(`Seller:\\s*${staff.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`)).first().waitFor({ timeout: 8000 });
  }
  await form.waitFor();
  return form;
}

// The item picker lists "Name (SKU) — Current On Hand: N unit" for every item.
async function qtyIn(form, name) {
  const line = (await form.locator('option').allTextContents()).find((s) => s.startsWith(`${name} (`));
  const m = line && line.match(/Current On Hand:\s*(-?[\d.]+)/);
  return m ? Number(m[1]) : null;
}

async function readQtys(page, names) {
  const form = await openAdjust(page);
  const out = {};
  for (const n of names) out[n] = await qtyIn(form, n);
  await form.getByRole('button', { name: 'Cancel', exact: true }).click();
  return out;
}

async function salesCount(page) {
  await goTab(page, ['Dashboard']);
  const el = page.getByText(/^\d+ sales$/).first();
  if (!(await el.waitFor({ timeout: 6000 }).then(() => true, () => false))) return null;
  return Number((await el.innerText()).match(/\d+/)[0]);
}

async function mainHas(page, text, ms = 6000) {
  for (let t = 0; t < ms; t += 500) {
    if ((await page.locator('main').innerText().catch(() => '')).includes(text)) return true;
    await page.waitForTimeout(500);
  }
  return false;
}

// Pharmacy only: Dashboard > Cold Chain Refrigeration tab > Log Temperature Inspection.
async function logFridge(page, temp) {
  await goTab(page, ['Dashboard']);
  await clickVisible(page.getByRole('button', { name: /Cold Chain Refrigeration/ }));
  await clickVisible(page.getByRole('button', { name: 'Log Temperature Inspection' }));
  await page.locator('#fridge-temp').fill(temp);
  await page.getByRole('button', { name: 'Save Inspection' }).click();
  await page.getByText('Inspection saved.').waitFor({ timeout: 5000 });
}

async function fridgeReadings(page) {
  await goTab(page, ['Dashboard']);
  await clickVisible(page.getByRole('button', { name: /Cold Chain Refrigeration/ }));
  const box = page.getByText('Recent readings', { exact: true }).locator('..');
  return (await box.innerText({ timeout: 5000 }).catch(() => '')) || '';
}

module.exports = {
  async run({ ctx, device, users, shared, openSecond }) {
    knownStaff = shared.staff || null;
    const exp = shared.expected || {};
    let second = null;

    // 1. The owner signs in on a second phone: no onboarding, same shop.
    await ctx.step('second phone signs in to the same shop', async () => {
      second = await openSecond();
      await second.signIn(users.owner);
      await second.page.getByRole('heading', { name: SHOP }).waitFor({ timeout: 30000 });
      await ctx.sleep(2000);
      ctx.expect(!(await second.page.getByText(ONBOARDING).isVisible()), 'second phone shows the business set-up again');
      return `dashboard shows "${SHOP}"`;
    }, { critical: true });
    const p2 = second.page;

    // 2. Stock lives in the cloud, so both phones show the same quantities.
    await ctx.step('second phone shows the same stock', async () => {
      ctx.expect(exp.sugarQty != null && exp.oilQty != null, 'no expected quantities from earlier personas');
      const q = await readQtys(p2, [SUGAR, OIL]);
      ctx.expect(q[SUGAR] === exp.sugarQty && q[OIL] === exp.oilQty,
        `second phone: sugar ${q[SUGAR]}, oil ${q[OIL]}; expected ${exp.sugarQty}, ${exp.oilQty}`);
      return `sugar ${q[SUGAR]}, oil ${q[OIL]}`;
    });

    // 3. Today's sales and Abebe's debt: today these are kept on the first phone only.
    await ctx.step("second phone sees today's sales and Abebe's debt", async () => {
      ctx.expect(exp.salesCount != null && exp.abebeOwes != null, 'no expected sales/debt from earlier personas');
      // Synced records can take a few seconds to arrive on a newly signed-in device.
      let count = null;
      for (let i = 0; i < 10 && count !== exp.salesCount; i++) {
        count = await salesCount(p2);
        if (count !== exp.salesCount) await ctx.sleep(1500);
      }
      await goTab(p2, ['Credit', 'Credit & Debt Ledger']);
      let debt = false;
      for (let i = 0; i < 10 && !debt; i++) {
        debt = await mainHas(p2, 'Abebe Kebede');
        if (!debt) await ctx.sleep(1500);
      }
      const seen = `second phone: ${count ?? 'no'} sales today (first phone ${exp.salesCount}); Abebe's debt ${debt ? 'shown' : 'absent'}`;
      ctx.expect(debt, `second phone does not see Abebe's debt (${seen})`);
      ctx.expect(count === exp.salesCount, `second phone does not see all of today's sales (${seen})`);
      return seen;
    });

    // 4. Stock Out 5 sugar on the second phone (reason "Damaged" so the sales count stays put);
    //    the first phone's live listener shows it within ~15 s without a reload.
    await ctx.step('stock out on second phone shows live on first phone', async () => {
      const form = await openAdjust(p2, shared.staff);
      const before = await qtyIn(form, SUGAR);
      ctx.expect(before != null && before >= 5, `second phone shows ${before} "${SUGAR}", cannot take out 5`);
      const pick = form.locator('select').filter({ has: p2.locator('option', { hasText: 'Current On Hand' }) });
      await pick.selectOption(await pick.locator('option', { hasText: `${SUGAR} (` }).first().getAttribute('value'));
      await form.getByRole('button', { name: /^Stock Out/ }).click();
      await form.locator('input[type="number"]').fill('5');
      await form.locator('select').filter({ has: p2.locator('option[value="Damaged / Scrap / Waste"]') }).selectOption('Damaged / Scrap / Waste');
      await form.getByRole('button', { name: 'Commit Adjustment' }).click();
      await form.waitFor({ state: 'hidden', timeout: 10000 });
      const want = before - 5;
      const f1 = await openAdjust(device.page);
      let got = null;
      for (let t = 0; t < 15000 && got !== want; t += 1000) {
        got = await qtyIn(f1, SUGAR);
        if (got !== want) await ctx.sleep(1000);
      }
      await f1.getByRole('button', { name: 'Cancel', exact: true }).click();
      exp.sugarQty = want; // the cloud now holds the lower count either way
      ctx.expect(got === want, `first phone still shows ${got} sugar after 15 s (expected ${want})`);
      return `first phone shows ${got} sugar without reload`;
    });

    // 5. Fridge log (pharmacy only): two phones log at the same moment, no reading is lost.
    await ctx.step('fridge readings from both phones are kept', async () => {
      await goTab(device.page, ['Dashboard']);
      if ((await device.page.getByRole('button', { name: /Cold Chain Refrigeration/ }).count()) === 0) {
        return 'not offered for shops (fridge log is pharmacy only)';
      }
      await Promise.all([logFridge(device.page, '4.5'), logFridge(p2, '5.0')]);
      await ctx.sleep(10000);
      const missing = [];
      for (const [label, page] of [['first', device.page], ['second', p2]]) {
        const text = await fridgeReadings(page);
        for (const r of ['4.5°C', '5.0°C']) if (!text.includes(r)) missing.push(`${label} phone lacks ${r}`);
      }
      ctx.expect(missing.length === 0, `${missing.join('; ')} after 10 s`);
      return 'both readings on both phones';
    });

    // 6. Hand the new sugar count to later personas and put the second phone away.
    await ctx.step('close second phone', async () => {
      shared.expected = exp;
      await second.close();
      return `expected sugar now ${exp.sugarQty}`;
    });
  },
};
