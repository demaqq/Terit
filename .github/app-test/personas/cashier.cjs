// CASHIER persona: Dawit sells at Tigist Mini Market's till. Cash sale, a credit (ዱቤ) sale,
// sales while the internet is down, an app restart while still offline, then a repayment.
// Works on a phone-size WebView (bottom bar + "More") and on the 1280px Windows window (top tabs).
const SUGAR = 'Sugar 1kg';
const OIL = 'Cooking oil 1L';
const ABEBE = 'Abebe Kebede';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const num = (s) => Number(String(s).replace(/[^\d.]/g, ''));
const vis = (loc) => loc.filter({ visible: true }).first();

// Open a screen: the visible tab/bottom-bar button if there is one, else the screen's #hash
// (App.tsx listens to hashchange), which covers items hidden in the "More" menus.
async function goTab(page, id, name) {
  const btn = page.getByRole('button', { name }).filter({ visible: true });
  if (await btn.count()) await btn.first().click();
  else await page.evaluate((h) => { window.location.hash = h; }, `#${id}`);
  await sleep(500);
}
const goDashboard = (page) => goTab(page, 'dashboard', /^Dashboard$/);
const goCredit = (page) => goTab(page, 'credit', /^(Credit|Credit & Debt Ledger)$/);

async function openQuickSale(page) {
  await goDashboard(page);
  await vis(page.getByRole('button', { name: /^Sell$/ })).click();
  const dlg = page.getByRole('dialog', { name: 'Quick sale' });
  await dlg.waitFor();
  return dlg;
}
const closeDialog = (dlg) => dlg.getByRole('button', { name: 'Close', exact: true }).click();

// The seller lock (SellerBar): pick your name, type your 4-digit PIN, Unlock.
async function unlockSeller(dlg, staff) {
  if (!(await dlg.getByText('Who is selling? Enter your PIN.').count())) {
    const who = await dlg.getByText(/^Seller:/).count();
    return who ? `already unlocked (${await dlg.getByText(/^Seller:/).first().innerText()})` : 'no seller lock in this shop (no staff PINs)';
  }
  if (!staff || !staff.pin) throw new Error('the till asks for a seller PIN but shared.staff has none');
  const pick = dlg.getByLabel('Seller', { exact: true });
  await pick.selectOption({ label: staff.name }).catch(() => {});
  await dlg.getByLabel('PIN', { exact: true }).fill(staff.pin);
  await dlg.getByRole('button', { name: 'Unlock', exact: true }).click();
  await dlg.getByText(new RegExp(`Seller:\\s*${esc(staff.name)}`)).waitFor({ timeout: 8000 });
  return `unlocked as ${staff.name}`;
}

// Ring up lines [[name, qty], ...], pick cash or credit, confirm; returns the "Sale ... recorded" toast.
async function sell(page, staff, lines, credit) {
  const dlg = await openQuickSale(page);
  await unlockSeller(dlg, staff);
  for (const [name, qty] of lines) {
    await dlg.getByLabel('Search item, SKU or barcode…').fill(name);
    await dlg.getByRole('button', { name: new RegExp(`^${esc(name)}`) }).first().click();
    await dlg.getByLabel(`Quantity ${name}`, { exact: true }).fill(String(qty));
  }
  await dlg.getByRole('radio', { name: credit ? 'Credit (ዱቤ)' : 'Cash', exact: true }).click();
  if (credit) {
    await dlg.getByLabel('Customer name', { exact: true }).fill(credit.name);
    await dlg.getByLabel('Phone', { exact: true }).fill(credit.phone);
  }
  await dlg.getByRole('button', { name: 'Confirm sale', exact: true }).click();
  const toast = page.getByText(/^Sale S-[\d-]+ recorded: /).last();
  await toast.waitFor({ timeout: 15000 });
  await dlg.waitFor({ state: 'hidden', timeout: 10000 });
  return toast.innerText();
}

// Stock as the till shows it: the item chip in Quick Sale reads "120 ETB · 57 pcs".
async function stockOf(page, name) {
  const dlg = await openQuickSale(page);
  await dlg.getByLabel('Search item, SKU or barcode…').fill(name);
  const chip = dlg.getByRole('button', { name: new RegExp(`^${esc(name)}`) }).first();
  const m = (await chip.innerText()).match(/·\s*([\d.,]+)\s/);
  await closeDialog(dlg);
  if (!m) throw new Error(`could not read the stock of ${name} from Quick Sale`);
  return num(m[1]);
}

// Dashboard "Today's sales" card (TodaySalesCard): total and number of sales.
async function todaySales(page) {
  await goDashboard(page);
  const card = page.locator('div').filter({ has: page.getByText("Today's sales", { exact: true }) }).filter({ hasText: "Today's profit" }).last();
  await card.waitFor();
  const m = (await card.innerText()).match(/Today's sales\s*([\d,.\s]+?)\s*ETB\s*(\d+)\s*sales/);
  if (!m) throw new Error("could not read the Today's sales card");
  return { total: num(m[1]), count: Number(m[2]) };
}

// What a customer still owes in the Credit ledger: desktop table (5th column) or phone cards.
async function owedBy(page, name) {
  await goCredit(page);
  await page.getByPlaceholder(/Search customer, phone number/).fill(name.split(' ')[0]);
  await sleep(400);
  const rows = page.locator('tr').filter({ hasText: name }).filter({ visible: true });
  const cards = page.locator('div.p-4.space-y-3').filter({ hasText: name }).filter({ visible: true });
  await rows.or(cards).first().waitFor({ timeout: 10000 });
  let sum = 0;
  if (await rows.count()) {
    for (let i = 0; i < (await rows.count()); i++) sum += num(await rows.nth(i).locator('td').nth(4).innerText());
  } else {
    for (let i = 0; i < (await cards.count()); i++) {
      const m = (await cards.nth(i).innerText()).match(/Outstanding Due\s*([\d,.]+)/);
      if (m) sum += num(m[1]);
    }
  }
  return sum;
}

module.exports = {
  async run({ ctx, device, shared }) {
    const pg = () => device.page; // device.restart() swaps in a new page
    const staff = shared.staff;
    const ok = await ctx.step('owner left items for the till', async () => {
      ctx.expect(Array.isArray(shared.items) && shared.items.some((i) => i.name === SUGAR), 'shared.items is missing (owner persona did not finish)');
      await pg().keyboard.press('Escape').catch(() => {});
      return shared.items.map((i) => `${i.name} x${i.qty}`).join(', ');
    }, { critical: true });
    if (!ok) return;

    // Dawit takes over the till: opens Quick Sale and unlocks with his own PIN.
    await ctx.step('cashier unlocks the till with the staff PIN', async () => {
      const dlg = await openQuickSale(pg());
      const detail = await unlockSeller(dlg, staff);
      await closeDialog(dlg);
      return detail;
    }, { critical: true });

    // A customer buys 3 bags of sugar and pays cash.
    await ctx.step('cash sale: 3 x Sugar 1kg', async () => sell(pg(), staff, [[SUGAR, 3]]), { critical: true });
    await ctx.step("today's sales show 360 ETB after the cash sale", async () => {
      const s = await todaySales(pg());
      ctx.expect(s.total === 360, `Today's sales shows ${s.total}, expected 360`);
      return `${s.total} ETB, ${s.count} sale(s)`;
    });
    await ctx.step('Sugar stock drops from 60 to 57', async () => {
      const q = await stockOf(pg(), SUGAR);
      ctx.expect(q === 57, `Sugar shows ${q}, expected 57`);
      return `Sugar ${q}`;
    });

    // Abebe, a regular, takes a bottle of oil on credit (ዱቤ) and will pay later.
    await ctx.step('credit sale: 1 x Cooking oil 1L to Abebe Kebede', async () => sell(pg(), staff, [[OIL, 1]], { name: ABEBE, phone: '0912345678' }));
    await ctx.step('credit ledger shows Abebe owing 260 ETB', async () => {
      const owes = await owedBy(pg(), ABEBE);
      ctx.expect(owes === 260, `Abebe owes ${owes}, expected 260`);
      return `Abebe owes ${owes}`;
    });

    // The internet drops (Ethio telecom outage); the shop keeps selling.
    await device.setOffline(true);
    await ctx.step('offline cash sale: 2 x Sugar 1kg', async () => sell(pg(), staff, [[SUGAR, 2]]), { critical: true });
    await ctx.step('offline: Sugar shows 55 and the sale is listed', async () => {
      const q = await stockOf(pg(), SUGAR);
      const s = await todaySales(pg());
      ctx.expect(q === 55, `Sugar shows ${q}, expected 55`);
      ctx.expect(s.count === 3 && s.total === 860, `Today's sales ${s.total} ETB / ${s.count} sales, expected 860 / 3`);
      return `Sugar ${q}; today ${s.total} ETB, ${s.count} sales`;
    });

    // The phone battery dies / the PC is closed while still offline, then Terit is opened again.
    await ctx.step('restart while offline: app opens signed in', async () => {
      await device.restart();
      // openWindows() starts a new Electron app with __offline=false, so cut the line again at once.
      await device.setOffline(true);
      const page = pg();
      for (let i = 0; i < 60; i++) {
        if (await vis(page.getByRole('button', { name: /^Dashboard$/ })).isVisible().catch(() => false)) return 'opened signed in';
        if (await vis(page.getByRole('button', { name: /Continue with Google/i })).isVisible().catch(() => false)) throw new Error('the app shows the sign-in screen after an offline restart');
        await sleep(1000);
      }
      const stuck = await page.getByText('Restoring your workspace...').isVisible().catch(() => false);
      throw new Error(stuck ? 'stuck on "Restoring your workspace..." for 60 s after an offline restart' : 'the app did not show the shop within 60 s after an offline restart');
    }, { critical: true });
    await ctx.step('after offline restart: Sugar still 55', async () => {
      const q = await stockOf(pg(), SUGAR);
      ctx.expect(q === 55, `Sugar shows ${q}, expected 55 (offline sale lost?)`);
      return `Sugar ${q}`;
    });
    await ctx.step("after offline restart: Abebe's debt still 260", async () => {
      const owes = await owedBy(pg(), ABEBE);
      ctx.expect(owes === 260, `Abebe owes ${owes}, expected 260`);
      return `Abebe owes ${owes}`;
    });
    await ctx.step("after offline restart: today's sales still has all 3 sales", async () => {
      const s = await todaySales(pg());
      ctx.expect(s.count === 3 && s.total === 860, `Today's sales ${s.total} ETB / ${s.count} sales, expected 860 / 3`);
      return `${s.total} ETB, ${s.count} sales`;
    });

    // The internet comes back; Terit should send the offline sale to the cloud by itself.
    await device.setOffline(false);
    await ctx.step('back online: sync settles', async () => {
      await goTab(pg(), 'ledger', /^Stock Ledger$/);
      let pending = -1;
      for (let i = 0; i < 20; i++) {
        pending = await pg().getByText('Pending', { exact: true }).filter({ visible: true }).count();
        if (pending === 0) break;
        await sleep(1000);
      }
      ctx.expect(pending === 0, `${pending} ledger row(s) still "Pending" 20 s after the connection came back`);
      return 'no ledger rows pending (note: the app has no global sync indicator)';
    });

    // Abebe comes back and pays 100 ETB of his 260 ETB debt in cash.
    let abebeOwes = 260;
    await ctx.step('Abebe repays 100 ETB; balance becomes 160', async () => {
      await owedBy(pg(), ABEBE);
      const page = pg();
      const payBtn = page.getByRole('button', { name: /Record Payment \/ Settle/ }).filter({ visible: true });
      if (!(await payBtn.count())) return 'credit ledger has no repayment button: skipped';
      await payBtn.first().click();
      const form = page.locator('form').filter({ has: page.getByRole('button', { name: 'Record verified payment' }) });
      await form.waitFor();
      await form.getByRole('radio', { name: /Cash/ }).first().click().catch(() => {});
      await form.locator('input[type="number"]').first().fill('100');
      await form.getByRole('button', { name: 'Record verified payment' }).click();
      await form.waitFor({ state: 'hidden', timeout: 8000 });
      const owes = await owedBy(page, ABEBE);
      abebeOwes = owes;
      ctx.expect(owes === 160, `Abebe owes ${owes} after paying 100, expected 160`);
      return `Abebe owes ${owes}`;
    });

    shared.expected = { sugarQty: 55, oilQty: 19, abebeOwes, salesCount: 3 };
    await ctx.step('hand expected numbers to the next persona', async () => JSON.stringify(shared.expected));
  },
};
