/* מריץ בדיקת e2e קיימת בעיצוב החדש: PW=$PWD/test/helpers/pw-apple.js node test/e2e/X.e2e.js */
const pw = require(process.env.PW_BASE || 'playwright');
const launch = pw.chromium.launch.bind(pw.chromium);
pw.chromium.launch = async opts => {
    const b = await launch(opts), make = b.newContext.bind(b);
    b.newContext = async c => {
        const x = await make(c);
        await x.addInitScript(() => { try { localStorage.setItem('gympro_design', 'apple'); } catch (e) { } });
        return x;
    };
    return b;
};
module.exports = pw;
