// Persona "signout": the owner signs out and back in on the same device, then a guest uses it.
// Stock comes back from the cloud; today's sales and customer debts (kept on this device only)
// are set aside per account at sign-out and must come back for the same account only.
const SHOP = 'Tigist Mini Market';
const SUGAR = 'Sugar 1kg';
const OIL = 'Cooking oil 1L';
const ONBOARDING = 'Choose Your Business Model & Plan';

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

async function goTab(page, names) {
  for (const name of names) {
    if (await clickVisible(page.getByRole('button', { name, exact: true }))) {
      await page.waitForTimeout(500);
      return;
    }
  }
  throw new Error(`no visible tab button: ${names.join(' / ')}`);
}

let knownStaff = null;

async function readQtys(page, names) {
  await goTab(page, ['Dashboard']);
  if (!(await clickVisible(page.getByRole('button', { name: 'Stock In/Out', exact: true })))) {
    throw new Error('no visible "Stock In/Out" button on the dashboard');
  }
  const form = page.locator('form').filter({ has: page.getByRole('button', { name: 'Commit Adjustment' }) });
  const lock = page.getByText('Who is selling? Enter your PIN.');
  await form.or(lock).first().waitFor();
  if (await lock.isVisible().catch(() => false)) {
    // The till is locked (staff PINs sync to every device): unlock as the shop's cashier.
    if (!knownStaff || !knownStaff.pin) throw new Error('the till asks for a seller PIN but no staff PIN is known');
    await page.getByLabel('Seller', { exact: true }).selectOption({ label: knownStaff.name }).catch(() => {});
    await page.getByLabel('PIN', { exact: true }).fill(knownStaff.pin);
    await page.getByRole('button', { name: 'Unlock', exact: true }).click();
  }
  await form.waitFor();
  const options = await form.locator('option').allTextContents();
  const out = {};
  for (const n of names) {
    const m = (options.find((s) => s.startsWith(`${n} (`)) || '').match(/Current On Hand:\s*(-?[\d.]+)/);
    out[n] = m ? Number(m[1]) : null;
  }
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

// The account menu sits in the top bar on both layouts (its name ends with "Account menu";
// for a guest it is "Google Sign In"). Phones also have it in the bottom bar's "More" drawer.
async function openAccountMenu(page) {
  const acct = page.getByRole('button', { name: /Account menu$|^Google Sign In$/ });
  if (await clickVisible(acct, 5000).catch(() => false)) return;
  if (await clickVisible(page.getByRole('button', { name: 'More', exact: true }), 5000).catch(() => false)) return;
  throw new Error('account menu not reachable');
}

async function pressMenu(page, label) {
  await openAccountMenu(page);
  page.once('dialog', (d) => d.accept().catch(() => {})); // no confirm in the code today; just in case
  const item = page.getByRole('menuitem', { name: label, exact: true }).or(page.getByRole('button', { name: label, exact: true }));
  if (!(await clickVisible(item, 5000).catch(() => false))) throw new Error(`"${label}" not in the account menu`);
  await page.getByRole('button', { name: 'Continue with Google' }).waitFor({ timeout: 15000 });
}

// Today's sales count, Abebe's debt and stock as this device shows them now.
async function snapshot(page, exp) {
  const s = { sales: await salesCount(page) };
  Object.assign(s, await readQtys(page, [SUGAR, OIL]));
  await goTab(page, ['Credit', 'Credit & Debt Ledger']);
  s.abebe = await mainHas(page, 'Abebe Kebede');
  const owes = exp.abebeOwes != null ? await page.evaluate((n) => n.toLocaleString(), exp.abebeOwes) : null;
  s.amount = owes ? (await page.locator('main').innerText()).includes(owes) : null;
  await goTab(page, ['Dashboard']);
  return s;
}

module.exports = {
  async run({ ctx, device, users, shared }) {
    knownStaff = shared.staff || null;
    const exp = shared.expected || {};
    const page = device.page;
    let before = null;

    // 0. Note what the device shows before sign-out, to compare after.
    await ctx.step('note sales, debt and stock before sign-out', async () => {
      before = await snapshot(page, exp);
      return `sales ${before.sales}, Abebe ${before.abebe ? 'shown' : 'absent'}, sugar ${before[SUGAR]}, oil ${before[OIL]}`;
    });

    // 1. Sign out from the account menu; the sign-in screen appears.
    await ctx.step('owner signs out', async () => {
      await pressMenu(page, 'Sign Out');
      return (await page.getByText('You are signed out').isVisible()) ? 'sign-in screen with signed-out banner' : 'sign-in screen';
    }, { critical: true });

    // 2. Sign in again with the same Google account: the same shop, no business set-up.
    await ctx.step('owner signs back in to the same shop', async () => {
      await device.signIn(users.owner);
      await page.getByRole('heading', { name: SHOP }).waitFor({ timeout: 30000 });
      await ctx.sleep(2000);
      ctx.expect(!(await page.getByText(ONBOARDING).isVisible()), 'business set-up shown again after sign-in');
      return `dashboard shows "${SHOP}"`;
    }, { critical: true });

    // 3. Stock (cloud) and today's sales and Abebe's debt (set aside at sign-out) are back.
    await ctx.step('stock, sales and debts are back after sign-in', async () => {
      ctx.expect(exp.sugarQty != null && exp.oilQty != null, 'no expected values from earlier personas');
      const now = await snapshot(page, exp);
      const ok = [];
      const bad = [];
      (now[SUGAR] === exp.sugarQty ? ok : bad).push(`sugar ${now[SUGAR]}/${exp.sugarQty}`);
      (now[OIL] === exp.oilQty ? ok : bad).push(`oil ${now[OIL]}/${exp.oilQty}`);
      if (exp.salesCount != null) (now.sales === exp.salesCount ? ok : bad).push(`sales ${now.sales}/${exp.salesCount}`);
      else bad.push('no expected sales count');
      (now.abebe ? ok : bad).push(`Abebe's debt ${now.abebe ? 'shown' : 'missing'}${now.amount === false ? ' (amount not seen)' : ''}`);
      const detail = `restored: ${ok.join(', ') || 'nothing'}; not restored: ${bad.join(', ') || 'none'}` +
        (before ? `; before sign-out sales ${before.sales}, Abebe ${before.abebe ? 'shown' : 'absent'}` : '');
      ctx.expect(bad.length === 0, detail);
      return detail;
    });

    // 4. Sign out again and explore as a guest: nothing of Tigist's may show.
    await ctx.step("guest mode shows none of Tigist's data", async () => {
      await pressMenu(page, 'Sign Out');
      await page.getByRole('button', { name: 'Explore in Guest Mode' }).click();
      await page.getByRole('button', { name: 'Continue with Google' }).waitFor({ state: 'detached', timeout: 15000 });
      await ctx.sleep(1500);
      const text = await page.locator('body').innerText();
      const names = [SHOP, SUGAR, OIL, 'Abebe Kebede', shared.staff && shared.staff.name].filter(Boolean);
      const leaks = names.filter((n) => text.includes(n));
      const card = page.getByText(/^\d+ sales$/).first();
      const shown = (await card.count()) ? Number((await card.innerText()).match(/\d+/)[0]) : 0;
      if (shown > 0) leaks.push(`${shown} sales today`);
      // Records the screen cannot reach behind the guest set-up dialog: check the live keys.
      const stored = await page.evaluate((words) => {
        const hits = [];
        for (let i = 0; i < localStorage.length; i++) {
          const k = localStorage.key(i);
          const v = (k && k.startsWith('terit_') && localStorage.getItem(k)) || '';
          if (words.some((w) => v.includes(w))) hits.push(k);
        }
        const seller = Object.keys(sessionStorage).filter((k) => k.startsWith('terit_active_staff_') && sessionStorage.getItem(k) !== 'null');
        return { hits, seller };
      }, ['Abebe Kebede', SUGAR, OIL, SHOP]);
      leaks.push(...stored.hits.map((k) => `stored ${k}`));
      ctx.expect(leaks.length === 0, `guest sees: ${leaks.join(', ')}`);
      const note = stored.seller.length ? `; note: unlocked seller still in session (${stored.seller.join(', ')})` : '';
      return `no shop name, items, debts or sales${note}`;
    });

    // 5. Leave guest mode with "Exit Guest Mode"; the sign-in screen comes back.
    await ctx.step('exit guest mode back to sign-in', async () => {
      try {
        // The guest set-up dialog now has its own "Exit Guest Mode" button.
        const inDialog = page.getByRole('button', { name: 'Exit Guest Mode', exact: true });
        if (await inDialog.first().isVisible().catch(() => false)) {
          await inDialog.first().click();
          await page.getByRole('button', { name: 'Continue with Google' }).waitFor({ timeout: 15000 });
          return 'sign-in screen (from the set-up dialog)';
        }
        await pressMenu(page, 'Exit Guest Mode');
        return 'sign-in screen';
      } catch (e) {
        const stuck = await page.getByText(ONBOARDING).isVisible().catch(() => false);
        // Recover so the device is left on the sign-in screen, then report the failure.
        await page.evaluate(() => localStorage.removeItem('terit_guest_mode'));
        await device.reload();
        await page.getByRole('button', { name: 'Continue with Google' }).waitFor({ timeout: 15000 }).catch(() => {});
        throw new Error(stuck
          ? 'Exit Guest Mode unreachable: the guest business set-up cannot be closed and covers the menu (recovered by clearing the guest flag)'
          : `Exit Guest Mode failed: ${e.message.split('\n')[0]}`);
      }
    });
  },
};
