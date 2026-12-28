// The launcher's calculator: a small recursive-descent parser. Input is never evaluated as code.
const FN = {sqrt: Math.sqrt, sin: Math.sin, cos: Math.cos, tan: Math.tan, ln: Math.log, log: Math.log10,
    abs: Math.abs, round: Math.round, floor: Math.floor, ceil: Math.ceil};
const CONST = {pi: Math.PI, e: Math.E};

export function calc(text) {
    const toks = String(text ?? '').match(/\d+\.?\d*(?:e[+-]?\d+)?|\.\d+|[a-z]+|[-+*/%^()]|\S/gi) ?? [];
    let i = 0;
    const fail = () => {
        throw new Error('syntax');
    };
    const eat = t => (toks[i] === t ? (i++, true) : false);
    const atom = () => {
        const t = toks[i++];
        if (t === undefined) fail();
        if (t === '(') {
            const v = sum();
            if (!eat(')')) fail();
            return v;
        }
        if (/^[\d.]/.test(t)) return Number.isFinite(+t) ? +t : fail();
        const name = t.toLowerCase();
        if (Object.hasOwn(CONST, name)) return CONST[name];
        if (Object.hasOwn(FN, name) && eat('(')) {
            const v = sum();
            if (!eat(')')) fail();
            return FN[name](v);
        }
        return fail();
    };
    const power = () => {
        const b = atom();
        return eat('^') ? b ** unary() : b;
    };
    const unary = () => (eat('-') ? -unary() : eat('+') ? unary() : power());
    const product = () => {
        let v = unary();
        for (;;) {
            if (eat('*')) v *= unary();
            else if (eat('/')) v /= unary();
            else if (eat('%')) v %= unary();
            else return v;
        }
    };
    const sum = () => {
        let v = product();
        for (;;) {
            if (eat('+')) v += product();
            else if (eat('-')) v -= product();
            else return v;
        }
    };
    try {
        const v = sum();
        return i === toks.length && Number.isFinite(v) ? v : null;
    } catch {
        return null;
    }
}
