export const mirroredProps = /^(padding|border|background|color$|-webkit-text-fill-color|-webkit-background-clip|font-size|transition|scale|opacity)/;
export const isGradient = (value) => typeof value === "string" && /gradient\(/i.test(value);
export const fillLayer = (fill) => (/gradient\(|url\(/i.test(fill) ? fill : `linear-gradient(${fill}, ${fill})`);
export const solidLayer = (value) => (/gradient\(/i.test(value) ? value : `linear-gradient(${value}, ${value})`);

const unsafeValue = /[;{}<>\\@]|url\(|image-set|expression|\/\*/i;
const stateKinds = ["hover", "active", "focus", "selected"];
const numberKeys = ["scale", "scaleX", "scaleY", "opacity"];
const entries = new Map();
let sheet = null;

const safeText = (value) => typeof value === "string" && value.length > 0 && value.length < 500 && !unsafeValue.test(value);
const selectorFor = (tag, classes) => `${tag}${classes.map((name) => `.${CSS.escape(name)}`).join("")}`;
const hasKeys = (object) => Object.keys(object).length > 0;

const stateSelectors = (selector) => ({
    hover: `${selector}:hover, ${selector}[data-hover]`,
    active: `${selector}:active`,
    focus: `${selector}:focus-visible, ${selector}:focus`,
    selected: `${selector}[aria-selected="true"], ${selector}[data-active="true"], ${selector}[data-checked="true"], ${selector}[data-state="active"], ${selector}[data-state="checked"], ${selector}[aria-current], ${selector}[aria-pressed="true"]`,
});

const stateRule = (selector, values, base) => {
    const { bg, stroke, scale, scaleX, scaleY, opacity } = values;
    const declarations = [];
    if (isGradient(stroke)) {
        declarations.push(
            `background-image: ${fillLayer(bg ?? base?.fill ?? "transparent")}, ${stroke} !important`,
            "background-clip: padding-box, border-box !important",
            "background-origin: padding-box, border-box !important",
            "border-color: transparent !important",
        );
        if (!base?.borderWidth) declarations.push("border-width: 2px !important", "border-style: solid !important");
    } else {
        if (bg) declarations.push(`background-image: ${solidLayer(bg)} !important`);
        if (stroke) declarations.push(`border-color: ${stroke} !important`);
    }
    if (scale !== undefined || scaleX !== undefined || scaleY !== undefined) {
        const overall = scale ?? 1;
        const round = (number) => Math.round(number * 1000) / 1000;
        declarations.push(`scale: ${round((scaleX ?? 1) * overall)} ${round((scaleY ?? 1) * overall)} !important`);
    }
    if (opacity !== undefined) declarations.push(`opacity: ${Math.round(opacity * 1000) / 1000} !important`);
    return declarations.length ? `${selector} { ${declarations.join("; ")}; }` : "";
};

const flush = () => {
    const css = [];
    for (const [selector, entry] of entries) {
        const props = Object.entries(entry.props);
        if (props.length) css.push(`${selector} { ${props.map(([prop, value]) => `${prop}: ${value} !important;`).join(" ")} }`);
        const selectors = stateSelectors(selector);
        for (const kind of stateKinds) {
            const rule = entry.states[kind] ? stateRule(selectors[kind], entry.states[kind], entry.base) : "";
            if (rule) css.push(rule);
        }
    }
    if (!css.length) {
        sheet?.remove();
        sheet = null;
        return;
    }
    if (!sheet) {
        sheet = document.createElement("style");
        sheet.dataset.componentStyles = "";
        document.head.appendChild(sheet);
    }
    sheet.textContent = css.join("\n");
};

const slotFor = (target) => {
    const selector = target.selector ?? selectorFor(target.tag, target.classes);
    let entry = entries.get(selector);
    if (!entry) {
        entry = { tag: target.tag, classes: target.classes, session: Boolean(target.selector), props: {}, states: {}, base: null };
        entries.set(selector, entry);
    }
    return [selector, entry];
};

const prune = (selector, entry) => {
    if (!hasKeys(entry.props) && !hasKeys(entry.states)) entries.delete(selector);
};

export function publishRule(key, props, previous) {
    const [selector, entry] = slotFor(key);
    previous.forEach((prop) => {
        if (!(prop in props)) delete entry.props[prop];
    });
    Object.assign(entry.props, props);
    prune(selector, entry);
    flush();
}

export function publishStates(target, values, getBase) {
    const [selector, entry] = slotFor(target);
    const states = {};
    for (const kind of stateKinds) {
        if (values[kind] && hasKeys(values[kind])) states[kind] = { ...values[kind] };
    }
    entry.states = states;
    entry.base = Object.values(states).some((state) => isGradient(state.stroke))
        ? (({ fill, borderWidth }) => ({ fill, borderWidth }))(getBase())
        : null;
    prune(selector, entry);
    flush();
}

export function stateValuesFor(key) {
    if (!key) return {};
    return JSON.parse(JSON.stringify(entries.get(selectorFor(key.tag, key.classes))?.states ?? {}));
}

export function clearStyleStore() {
    entries.clear();
    flush();
}

const cleanItem = (raw) => {
    if (!raw || typeof raw.tag !== "string" || !/^[a-z][a-z0-9-]*$/.test(raw.tag)) return null;
    if (!Array.isArray(raw.classes) || !raw.classes.length) return null;
    if (!raw.classes.every((name) => typeof name === "string" && name.length > 0 && name.length < 200 && !/\s/.test(name))) return null;
    const props = {};
    for (const [prop, value] of Object.entries(raw.props ?? {})) {
        if (/^[a-z-]+$/.test(prop) && mirroredProps.test(prop) && typeof value === "string") {
            const text = value.replace(/!important/gi, "").trim();
            if (safeText(text)) props[prop] = text;
        }
    }
    const states = {};
    for (const kind of stateKinds) {
        const source = raw.states?.[kind];
        if (!source || typeof source !== "object") continue;
        const state = {};
        for (const key of ["bg", "stroke"]) {
            if (safeText(source[key])) state[key] = source[key];
        }
        for (const key of numberKeys) {
            if (Number.isFinite(source[key])) state[key] = source[key];
        }
        if (hasKeys(state)) states[kind] = state;
    }
    if (!hasKeys(props) && !hasKeys(states)) return null;
    const base = raw.base && safeText(raw.base.fill)
        ? { fill: raw.base.fill, borderWidth: Number.isFinite(raw.base.borderWidth) ? raw.base.borderWidth : 0 }
        : null;
    return { tag: raw.tag, classes: [...raw.classes], props, states, base: hasKeys(states) ? base : null };
};

export function exportComponentStyles() {
    const list = [];
    for (const entry of entries.values()) {
        if (entry.session) continue;
        const item = cleanItem(entry);
        if (!item) continue;
        const { base, props, states, ...identity } = item;
        list.push({
            ...identity,
            ...(hasKeys(props) ? { props } : {}),
            ...(hasKeys(states) ? { states } : {}),
            ...(base ? { base } : {}),
        });
    }
    return list;
}

export function loadComponentStyles(list) {
    entries.clear();
    for (const raw of Array.isArray(list) ? list : []) {
        const item = cleanItem(raw);
        if (item) entries.set(selectorFor(item.tag, item.classes), { ...item, session: false });
    }
    flush();
}
