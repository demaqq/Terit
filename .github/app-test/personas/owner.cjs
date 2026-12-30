// Persona: the shop OWNER on a fresh install. Signs in, sets up "Tigist Mini Market", adds two
// items, receives more sugar, adds a cashier with a PIN, and checks it all survives a reload.
// Strings are the English UI (src/i18n/locales/en.ts). Works on the phone layout (bottom bar +
// "More" drawer, item cards) and the desktop layout (tab bar + "More" menu, item table).

const ITEMS = [
  { name: 'Sugar 1kg', price: 120, cost: 100, qty: 50 },
  { name: 'Cooking oil 1L', price: 260, cost: 220, qty: 20 },
];
const STAFF = { name: 'Dawit (cashier)', pin: '4321', ownerPin: '9876', phone: '0912345678' };
const SHOP = { name: 'Tigist Mini Market', contact: 'Tigist Alemu', phone: '0911223344', city: 'Addis Ababa', address: 'Bole, Woreda 03' };

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const exact = (s) => new RegExp(`^\\s*${esc(s)}\\s*$`, 'i');

async function visibleAt(loc, pickLast = false) {
  const n = await loc.count();
  const order = [...Array(n).keys()];
  if (pickLast) order.reverse();
  for (const i of order) if (await loc.nth(i).isVisible().catch(() => false)) return loc.nth(i);
  return null;
}

// Like visibleAt, but waits (screens load on demand) and fails with a clear message.
async function waitVisible(loc, what, ms = 15000) {
  for (const end = Date.now() + ms; Date.now() < end; await new Promise((r) => setTimeout(r, 300))) {
    const v = await visibleAt(loc);
    if (v) return v;
  }
  throw new Error(`${what} not shown`);
}

// The form fields have <label> siblings that are not linked to the input, so find by label text.
const field = (scope, labelRe) =>
  scope.locator('label').filter({ hasText: labelRe }).first().locator('xpath=following-sibling::*[self::input or self::select][1]');

// Open a screen from the tab bar, the bottom bar, or the "More" menu/drawer; fall back to the URL.
async function goTo(page, ctx, label, hash) {
  if (await page.evaluate((h) => window.location.hash === `#${h}`, hash)) return; // already there
  const name = exact(label);
  let btn = await visibleAt(page.getByRole('button', { name }));
  if (!btn) {
    const more = await visibleAt(page.getByRole('button', { name: /^\s*More\s*$/i }));
    if (more) {
      await more.click();
      await ctx.sleep(400); // drawer / menu slides in
      btn = (await visibleAt(page.getByRole('menuitem', { name }))) || (await visibleAt(page.getByRole('button', { name })));
    }
  }
  if (btn) await btn.click();
  else await page.evaluate((h) => (window.location.hash = h), hash);
  await page.waitForFunction((h) => window.location.hash === `#${h}`, hash, { timeout: 10000 });
}

// The visible row (desktop table) or card (phone) for an item, and its on-hand number.
async function itemRow(page, name) {
  const has = { has: page.getByText(name, { exact: true }) };
  return (await visibleAt(page.locator('tr').filter(has))) || visibleAt(page.locator('div.p-4').filter(has), true);
}
async function readQty(page, name) {
  const row = await itemRow(page, name);
  if (!row) return null;
  const txt = await row.locator('span.tabular-nums, div.text-xl').first().innerText();
  return parseFloat(txt);
}
async function waitQty(page, ctx, name, want, ms = 15000) {
  let got = null;
  for (const end = Date.now() + ms; Date.now() < end; await ctx.sleep(500)) {
    got = await readQty(page, name).catch(() => null);
    if (got === want) return got;
  }
  throw new Error(`${name}: expected on-hand ${want}, saw ${got === null ? 'no row' : got}`);
}

async function openInventory(page, ctx) {
  await goTo(page, ctx, 'Inventory', 'inventory');
  await page.getByPlaceholder(/Search by SKU, product name/i).waitFor({ timeout: 15000 });
}

module.exports = {
  async run({ ctx, device, users, shared }) {
    let page = device.page;

    // A new owner opens Terit for the first time and sees the sign-in screen.
    await ctx.step('sign-in screen shows', async () => {
      await page.getByRole('button', { name: /Continue with Google/i }).first().waitFor({ timeout: 45000 });
      ctx.expect(await page.getByText('Sign in to Continue').first().isVisible(), 'sign-in card title missing');
      return 'Continue with Google is shown';
    }, { critical: true });

    // She signs in with her Google account.
    await ctx.step('owner signs in with Google', async () => {
      await device.signIn(users.owner);
      await page.getByRole('button', { name: /Continue with Google/i }).first().waitFor({ state: 'hidden', timeout: 30000 });
      await page.getByText('Choose Your Business Model & Plan').or(page.getByRole('button', { name: exact('Inventory') })).first().waitFor({ timeout: 30000 });
      return `signed in as ${users.owner.email}`;
    }, { critical: true });

    // First-time setup: picks "Shop", types the shop details, leaves sample stock unticked.
    await ctx.step('first-time setup for a shop', async () => {
      await page.getByText('Choose Your Business Model & Plan').waitFor({ timeout: 15000 });
      // Work inside the set-up dialog: the same words also appear in the app behind it.
      const modal = page.locator('.terit-modal').last();
      await modal.getByText('Shop & Boutique', { exact: true }).first().click();
      const shopCard = modal.locator('div.cursor-pointer').filter({ hasText: 'Shop & Boutique' }).filter({ hasText: 'Selected Model & Plan' });
      ctx.expect((await shopCard.count()) > 0, 'Shop & Boutique card did not become selected');
      await modal.getByRole('button', { name: /Next: Company & Contact Info/i }).click();

      await modal.getByPlaceholder('Enter your business name').fill(SHOP.name);
      await modal.getByPlaceholder('Enter contact name').fill(SHOP.contact);
      await modal.getByPlaceholder('+251 9XX XXX XXXX').fill(SHOP.phone);
      await modal.getByPlaceholder('manager@store.et').fill(users.owner.email);
      await modal.getByPlaceholder(/Addis Ababa, Hawassa/).fill(SHOP.city);
      await modal.getByPlaceholder(/Subcity, Woreda/).fill(SHOP.address);

      // The "preload sample inventory" box is a clickable div (ticked by default for a new account).
      const preload = modal.locator('div.cursor-pointer').filter({ hasText: /Preload realistic sample inventory/ }).last();
      if (await preload.count()) {
        const ticked = async () => (await preload.locator('div.w-4.h-4 svg').count()) > 0;
        if (await ticked()) await preload.click();
        ctx.expect(!(await ticked()), 'sample inventory box is still ticked');
      }
      await modal.getByRole('button', { name: /Review Setup/i }).click();
      await modal.getByRole('button', { name: /Start Free Evaluation/i }).click();

      // The "ready" screen may close by itself as soon as setup is saved; press Launch if it stays.
      const launch = page.getByRole('button', { name: /Launch Terit Dashboard Now/i });
      if (await launch.waitFor({ timeout: 4000 }).then(() => true, () => false)) await launch.click({ timeout: 3000 }).catch(() => {});
      await page.getByText('Business & Personal Info').waitFor({ state: 'hidden', timeout: 15000 });
      await page.getByText('Choose Your Business Model & Plan').waitFor({ state: 'hidden', timeout: 5000 });
      await page.getByRole('button', { name: exact('Inventory') }).first().waitFor({ state: 'attached', timeout: 15000 });
      shared.shop = { ...SHOP, businessType: 'shop' };
      return `${SHOP.name} set up, sample stock not loaded`;
    }, { critical: true });

    // She opens Inventory: it should be empty (no sample items).
    await ctx.step('inventory starts empty', async () => {
      await openInventory(page, ctx);
      const empty = await visibleAt(page.getByText('No items match your current filter.'));
      ctx.expect(empty, 'inventory is not empty on a fresh shop (sample data loaded?)');
      return 'empty list';
    });

    // She adds her two products with prices and opening stock.
    shared.items = [];
    for (const it of ITEMS) {
      await ctx.step(`add item ${it.name}`, async () => {
        await openInventory(page, ctx);
        await (await visibleAt(page.getByRole('button', { name: /Add Stock Item/i }))).click();
        const form = page.locator('form').filter({ has: page.getByRole('button', { name: /Create Inventory Item/i }) });
        await form.waitFor({ timeout: 15000 });
        await field(form, /Product Title/).fill(it.name);
        await field(form, /Initial On-Hand Quantity/).fill(String(it.qty));
        await field(form, /Low Stock Threshold/).fill('5');
        await field(form, /^\s*Cost Price/).fill(String(it.cost));
        await field(form, /^\s*Retail Price/).fill(String(it.price));
        await form.getByRole('button', { name: /Create Inventory Item/i }).click();
        await form.waitFor({ state: 'hidden', timeout: 10000 });
        await waitQty(page, ctx, it.name, it.qty);
        shared.items.push({ name: it.name, price: it.price, qty: it.qty });
        return `${it.name} shows ${it.qty} on hand`;
      });
    }

    // A delivery arrives: she records Stock In of 10 more sugar.
    await ctx.step('stock in 10 Sugar 1kg', async () => {
      const sugar = ITEMS[0];
      await openInventory(page, ctx);
      const row = await itemRow(page, sugar.name);
      ctx.expect(row, 'Sugar row not found');
      await row.getByRole('button', { name: /Stock In \(\+\)|Quick Stock Adjustment/ }).last().click();
      const form = page.locator('form').filter({ has: page.getByRole('button', { name: /Commit Adjustment/i }) });
      await form.waitFor({ timeout: 15000 });
      const select = field(form, /Target Product Item/);
      const chosen = await select.evaluate((s) => s.options[s.selectedIndex]?.textContent || '');
      if (!chosen.includes(sugar.name)) {
        const value = await select.locator('option').filter({ hasText: sugar.name }).first().getAttribute('value');
        await select.selectOption(value);
      }
      await form.getByRole('button', { name: /Stock In \(\+\)/ }).click();
      await field(form, /Adjustment Units/).fill('10');
      ctx.expect(await form.getByText(/60 units/).first().isVisible(), 'projected balance is not 60');
      await form.getByRole('button', { name: /Commit Adjustment/i }).click();
      await form.waitFor({ state: 'hidden', timeout: 10000 });
      await waitQty(page, ctx, sugar.name, 60);
      if (shared.items[0]) shared.items[0].qty = 60;
      return 'Sugar 1kg now 60';
    });

    // She sets her owner PIN, then adds her cashier and gives him a till PIN.
    await ctx.step('set owner PIN', async () => {
      await goTo(page, ctx, 'Staff & Roster', 'staff');
      await (await waitVisible(page.getByRole('button', { name: exact('Owner PIN') }), 'Owner PIN button')).click();
      const current = page.getByLabel('Current PIN');
      if (await current.isVisible().catch(() => false)) await current.fill(STAFF.ownerPin);
      await page.getByLabel('New PIN').fill(STAFF.ownerPin);
      await page.getByLabel('Repeat PIN').fill(STAFF.ownerPin);
      await page.getByRole('button', { name: /Save PIN/i }).click();
      await page.getByLabel('New PIN').waitFor({ state: 'hidden', timeout: 10000 });
      return 'owner PIN saved';
    });

    await ctx.step('add cashier with PIN', async () => {
      await goTo(page, ctx, 'Staff & Roster', 'staff');
      await (await waitVisible(page.getByRole('button', { name: /Add Staff Member/i }), 'Add Staff Member button')).click();
      const form = page.locator('form').filter({ has: page.getByPlaceholder('e.g. Full Name') });
      await form.waitFor({ timeout: 10000 });
      await form.getByPlaceholder('e.g. Full Name').fill(STAFF.name);
      await field(form, /Mobile Phone Number/).fill(STAFF.phone);
      await form.getByRole('button', { name: /Add Staff Member/i }).click();
      await form.waitFor({ state: 'hidden', timeout: 10000 });
      const row = page.locator('tr').filter({ has: page.getByText(STAFF.name, { exact: true }) });
      await row.first().waitFor({ timeout: 10000 });
      await row.first().getByRole('button', { name: /Set PIN/i }).click();
      await page.getByText(`PIN for ${STAFF.name}`).waitFor({ timeout: 10000 });
      await page.getByLabel('New PIN').fill(STAFF.pin);
      await page.getByLabel('Repeat PIN').fill(STAFF.pin);
      await page.getByRole('button', { name: /Save PIN/i }).click();
      await row.first().getByRole('button', { name: /Change PIN/i }).waitFor({ timeout: 10000 });
      shared.staff = { name: STAFF.name, pin: STAFF.pin, ownerPin: STAFF.ownerPin };
      return `${STAFF.name} has a PIN`;
    });

    // She closes and reopens the page: everything should still be there, still signed in.
    await ctx.step('items and quantities survive a reload', async () => {
      await device.reload();
      page = device.page;
      const signIn = page.getByRole('button', { name: /Continue with Google/i });
      await page.getByRole('button', { name: exact('Inventory') }).or(signIn).first().waitFor({ state: 'attached', timeout: 45000 });
      ctx.expect(!(await signIn.first().isVisible().catch(() => false)), 'signed out after reload');
      ctx.expect(!(await page.getByText('Choose Your Business Model & Plan').isVisible().catch(() => false)), 'setup wizard came back after reload');
      await openInventory(page, ctx);
      await waitQty(page, ctx, 'Sugar 1kg', 60);
      await waitQty(page, ctx, 'Cooking oil 1L', 20);
      return 'Sugar 60, Cooking oil 20 after reload';
    });

    await ctx.step('cashier still listed after reload', async () => {
      await goTo(page, ctx, 'Staff & Roster', 'staff');
      const row = page.locator('tr').filter({ has: page.getByText(STAFF.name, { exact: true }) });
      await row.first().waitFor({ timeout: 10000 });
      ctx.expect(await row.first().getByRole('button', { name: /Change PIN/i }).isVisible(), 'cashier lost the PIN');
      return `${STAFF.name} still there with a PIN`;
    });
  },
};
