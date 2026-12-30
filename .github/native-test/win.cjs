const {_electron}=require('playwright-core'),fs=require('fs');(async()=>{
const exe=fs.readFileSync('exe.txt','utf8').replace(/^\uFEFF/,'').trim().split(/\r?\n/)[0].trim();console.log('exe',exe);
const a=await _electron.launch({executablePath:exe});
console.log('version',await a.evaluate(({app})=>app.getVersion()+' packaged='+app.isPackaged+' '+process.platform));
await a.evaluate(({shell})=>{global.ext=[];shell.openExternal=async u=>{global.ext.push(u)}});
const p=await a.firstWindow();p.on('console',m=>console.log('LOG',m.text().replace(/key=[^&"\s]*/gi,'key=…').slice(0,300)));a.on('window',w=>console.log('NEW WINDOW',w.url().slice(0,80)));
await p.waitForTimeout(5000);await p.screenshot({path:'win-1.png'});
await p.locator('button',{hasText:'Continue with Google'}).click();await p.waitForTimeout(10000);await p.screenshot({path:'win-2.png'});
console.log('OPENED OUTSIDE',(await a.evaluate(()=>global.ext)).map(u=>u.split('?')[0]));
await p.locator('button',{hasText:'Explore in Guest Mode'}).click();await p.waitForTimeout(3000);await p.screenshot({path:'win-3.png'});console.log('GUEST OPENS',(await p.locator('body').innerText()).length>200);await a.close()})().catch(e=>{console.log('FAIL',e.message);process.exit(1)});
