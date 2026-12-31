// Runs the persona tests on one platform: node run.cjs windows <Terit.exe> | node run.cjs android
// A second device (the web build in Chromium, WEB_URL) joins for the two-device checks.
const fs = require('fs');
const path = require('path');
const { makeCtx, openWindows, openAndroid, openWeb, record, results, OUT } = require('./lib.cjs');

const kind = process.argv[2];
const WEB_URL = process.env.WEB_URL || 'http://127.0.0.1:4173/';
const users = {
  owner: { sub: 'owner-tigist-0001', email: 'tigist.owner@example.com', name: 'Tigist (owner)' },
};
const order = ['owner', 'cashier', 'sync', 'signout'];

(async () => {
  const device = kind === 'windows' ? await openWindows(process.argv[3] || process.env.TERIT_EXE) : await openAndroid();
  const extra = [];
  const openSecond = async () => {
    const d = await openWeb(WEB_URL);
    extra.push(d);
    return d;
  };
  const shared = {}; // personas pass facts to later ones here (item names, quantities, ...)
  for (const name of order) {
    const file = path.join(__dirname, 'personas', `${name}.cjs`);
    if (!fs.existsSync(file)) continue;
    const persona = require(file);
    const ctx = makeCtx(name, device);
    console.log(`\n===== ${name} on ${kind} =====`);
    try {
      let timer;
      await Promise.race([
        persona.run({ ctx, device, users, shared, openSecond, makeCtx }),
        new Promise((_, rej) => (timer = setTimeout(() => rej(new Error('persona took over 12 minutes')), 12 * 60000))),
      ]).finally(() => clearTimeout(timer));
    } catch (e) {
      record(name, kind, 'persona stopped', false, e.message);
      await device.shot(`${name}-stopped`).catch(() => {});
      if (name === 'owner') break; // nothing else can run without a set-up shop
    }
  }
  for (const d of extra) await d.close();
  await device.close();
  const failed = results.filter((r) => !r.ok);
  console.log(`\nSUMMARY ${kind}: ${results.length - failed.length} passed, ${failed.length} failed`);
  fs.writeFileSync(path.join(OUT, `summary-${kind}.txt`), results.map((r) => `${r.ok ? 'PASS' : 'FAIL'} ${r.persona} :: ${r.step}${r.detail ? ' :: ' + r.detail : ''}`).join('\n'));
  process.exit(0);
})().catch((e) => {
  console.log('HARNESS FAIL', e.stack || e.message);
  process.exit(1);
});
