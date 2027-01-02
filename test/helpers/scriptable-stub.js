/* סביבת Scriptable מדומה: מריצה סקריפט ווידג'ט ב-Node ומחזירה את עץ הווידג'ט.
 * מדמה מבנה בלבד (stacks, טקסטים, פעולות ציור) — לא את הרינדור של iOS. */
const fs = require('fs');
class Size { constructor(width, height) { this.width = width; this.height = height; } }
class Point { constructor(x, y) { this.x = x; this.y = y; } }
class Rect { constructor(x, y, width, height) { Object.assign(this, { x, y, width, height }); } }
class Color { constructor(hex, alpha = 1) { if (!/^#[0-9a-f]{6}$/i.test(hex)) throw new Error('צבע לא תקין: ' + hex); this.hex = hex; this.alpha = alpha; } }
class LinearGradient {}
class Path { constructor() { this.pts = []; } move(p) { this.pts.push(p); } addLine(p) { this.pts.push(p); } addEllipse(r) { this.ell = r; } }
// רק שמות שקיימים ב-Scriptable — גופן שהומצא יזרוק כאן ולא רק באייפון
const FONTS = new Set(['medium', 'semibold', 'bold', 'heavy', 'black'].flatMap(x => [x + 'SystemFont', x + 'RoundedSystemFont']));
const Font = new Proxy({}, { get: (_, k) => { if (!FONTS.has(k)) throw new Error('גופן לא קיים: ' + String(k)); return size => ({ font: k, size }); } });
class DrawContext {
    constructor() { this.ops = []; }
    setFillColor(c) { this.fill = c; } setStrokeColor(c) { this.stroke = c; } setTextColor(c) { this.tc = c; }
    setFont(f) { this.f = f; } setLineWidth(n) { this.lw = n; } setTextAlignedCenter() { this.center = true; }
    fillEllipse(r) { this.ops.push({ o: 'ellipse', r, c: this.fill }); }
    addPath(p) { this.path = p; } strokePath() { this.ops.push({ o: 'path', pts: this.path.pts, ell: this.path.ell, c: this.stroke, lw: this.lw }); }
    drawTextInRect(s, r) { this.ops.push({ o: 'text', s, r, c: this.tc, f: this.f }); }
    getImage() { return { size: this.size, ops: this.ops }; }
}
class Stack {
    constructor(kind = 'stack') { this.kind = kind; this.kids = []; this.dir = 'h'; }
    _add(k) { this.kids.push(k); return k; }
    addStack() { return this._add(new Stack()); }
    addText(text) { if (typeof text !== 'string') throw new Error('addText דורש מחרוזת'); return this._add({ kind: 'text', text, centerAlignText() {} }); }
    addImage(image) { return this._add({ kind: 'image', image }); }
    addSpacer(length) { this._add({ kind: 'spacer', length }); }
    layoutHorizontally() { this.dir = 'h'; } layoutVertically() { this.dir = 'v'; }
    centerAlignContent() { this.align = 'center'; } bottomAlignContent() { this.align = 'bottom'; }
}
class ListWidget extends Stack {
    constructor() { super('widget'); this.dir = 'v'; }
    setPadding(...p) { this.pad = p; }
    async presentMedium() {} async presentAccessoryCircular() {} async presentAccessoryInline() {} async presentAccessoryRectangular() {}
}
/* opts: snapshot | null, param, family (undefined = בעורך), keychain, choose (אינדקס בתפריט), screen, src */
async function runWidget(file, opts = {}) {
    const kc = opts.keychain || {}, files = {}, requests = [];
    let widget = null;
    const Keychain = { contains: k => k in kc, get: k => { if (!(k in kc)) throw new Error('אין מפתח ' + k); return kc[k]; }, set: (k, v) => { kc[k] = v; } };
    class Alert { constructor() { this.actions = []; } addAction(t) { this.actions.push(t); } addCancelAction() {} async presentAlert() { return opts.choose === undefined ? -1 : opts.choose; } }
    class Request { constructor(url) { requests.push(url); } async loadJSON() { if (opts.offline) throw new Error('offline'); return { ok: true, snapshot: opts.snapshot }; } }
    const fm = { libraryDirectory: () => '/lib', documentsDirectory: () => '/doc', listContents: () => [], joinPath: (a, b) => a + '/' + b,
        fileExists: p => p in files, readString: p => files[p], writeString: (p, s) => { files[p] = s; } };
    const env = { Size, Point, Rect, Color, LinearGradient, Path, Font, DrawContext, ListWidget, Keychain, Alert, Request,
        FileManager: { local: () => fm, iCloud: () => fm },
        Device: { screenSize: () => new Size(opts.screen || 440, 956) },
        Script: { setWidget: w => { widget = w; }, complete() {} },
        args: { widgetParameter: opts.param || null },
        config: { runsInApp: !opts.family, widgetFamily: opts.family } };
    const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
    await new AsyncFunction(...Object.keys(env), opts.src || fs.readFileSync(file, 'utf8'))(...Object.values(env));
    return { widget, keychain: kc, requests };
}
/* כל הטקסטים בווידג'ט, כולל אלה שצוירו בתוך תמונות */
function texts(node, out = []) {
    if (node.kind === 'text') out.push(node.text);
    if (node.kind === 'image') node.image.ops.forEach(o => o.o === 'text' && out.push(o.s));
    (node.kids || []).forEach(k => texts(k, out));
    return out;
}
module.exports = { runWidget, texts };
