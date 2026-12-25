/* ============================================================================
 * test/helpers/source.js — טעינת קוד אמיתי מקבצי האפליקציה, בלי להעתיק לוגיקה לבדיקה.
 * אינו בדיקה בעצמו (לא נתפס ב-test/*.test.js).
 * ==========================================================================*/
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..', '..');

const read = file => fs.readFileSync(path.join(root, file), 'utf8');

// fn — מקור של פונקציה לפי שמה, בספירת סוגריים. לא קיימת → '' (כך אותה בדיקה רצה גם על קוד ישן)
function fn(src, name) {
    const m = src.match(new RegExp('(?:async )?function ' + name + '\\('));
    if (!m) return '';
    for (let k = src.indexOf('{', m.index), dep = 0; k < src.length; k++) {
        if (src[k] === '{') dep++;
        else if (src[k] === '}' && !--dep) return src.slice(m.index, k + 1);
    }
    return '';
}
const fns = (src, names) => names.map(n => fn(src, n)).join('\n');

// block — התוכן שבין הסמנים X-START / X-END, בלי שורות ההערה שלהם. חסר → ''
function block(src, marker) {
    const part = src.split(marker + '-START')[1];
    return part ? part.split(marker + '-END')[0].replace(/^[^\n]*\n/, '').replace(/\/\/[^\n]*$/, '') : '';
}

module.exports = { read, fn, fns, block };
