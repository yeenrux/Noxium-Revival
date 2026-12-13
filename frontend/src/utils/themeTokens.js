const surfaces = ["toolbar", "tb-button", "button", "component"];
const textClasses = { "text-white": "text-text-white", "text-black": "text-text-black" };
const strokeClasses = { stroke: "border-stroke", "accent-stroke": "border-accent-stroke", "button-stroke": "border-button-stroke" };
const fillClasses = { stroke: "bg-stroke", hover: "bg-hover", divider: "bg-divider", accent: "bg-accent" };

export const isGradient = (value) => typeof value === "string" && /^\s*linear-gradient\(/i.test(value);

const firstStopColor = (value) => /#[0-9a-fA-F]{3,8}/.exec(value)?.[0] ?? "#ffffff";

function gradientRules(name) {
    const gradient = `var(--gradient-${name})`;
    const rules = [];
    if (textClasses[name]) {
        rules.push(
            `[class~="${textClasses[name]}"]:not([class*="bg-"]){background-image:${gradient};-webkit-background-clip:text;background-clip:text;-webkit-text-fill-color:transparent;}`,
        );
    }
    if (strokeClasses[name]) {
        for (const surface of surfaces) {
            rules.push(
                `[class~="${strokeClasses[name]}"][class~="bg-${surface}"]{border-color:transparent;background-image:var(--background-image-${surface}),${gradient};background-origin:padding-box,border-box;background-clip:padding-box,border-box;}`,
            );
        }
    }
    if (fillClasses[name]) rules.push(`[class~="${fillClasses[name]}"]{background-image:${gradient};}`);
    return rules;
}

export function applyThemeTokens(overrides) {
    const root = document.documentElement;
    const properties = [];
    const rules = [];

    const set = (name, value) => {
        root.style.setProperty(name, value);
        properties.push(name);
    };

    for (const [token, value] of Object.entries(overrides)) {
        if (token.startsWith("--color-") && isGradient(value)) {
            const name = token.slice("--color-".length);
            set(token, firstStopColor(value));
            set(`--gradient-${name}`, value);
            rules.push(...gradientRules(name));
        } else if (token.startsWith("--background-image-")) {
            if (isGradient(value)) {
                set(token, value);
            } else {
                set(token, `linear-gradient(${value}, ${value})`);
            }
        } else {
            set(token, value);
        }
    }

    let style = null;
    if (rules.length) {
        style = document.createElement("style");
        style.dataset.themeGradients = "";
        style.textContent = rules.join("\n");
        document.head.appendChild(style);
    }

    return () => {
        properties.forEach((name) => root.style.removeProperty(name));
        style?.remove();
    };
}

let activeTokens = {};
let activeCleanup = null;

export function applyActiveTheme(tokens) {
    activeCleanup?.();
    activeTokens = tokens;
    activeCleanup = applyThemeTokens(tokens);
}

export async function reapplyActiveTheme() {
    const { invoke } = await import("@tauri-apps/api/core");
    const { getSetting } = await import("./layoutStore");
    
    const activeTheme = getSetting("activeTheme", "noxium-dark");
    try {
        const raw = await invoke("load_theme", { identifier: activeTheme });
        const theme = JSON.parse(raw.replace(/\/\/[^\n]*/g, "").replace(/\/\*[\s\S]*?\*\//g, ""));
        
        const tokens = {};
        for (const [k, v] of Object.entries(theme.colors ?? {})) tokens[`--color-${k}`] = v;
        for (const [k, v] of Object.entries(theme.gradients ?? {})) tokens[`--background-image-${k}`] = v;
        for (const [k, v] of Object.entries(theme.overrides?.colors ?? {})) tokens[`--color-${k}`] = v;
        for (const [k, v] of Object.entries(theme.overrides?.gradients ?? {})) tokens[`--background-image-${k}`] = v;
        applyActiveTheme(tokens);

        const bg = theme.components?.background?.background;
        const stroke = theme.components?.background?.border;
        document.querySelectorAll("style[data-active-theme-window]").forEach((s) => s.remove());
        const windowRules = [];
        const tabRules = [];
        let ring = "";
        const asLayer = (value) => (/gradient\(/i.test(value) ? value : `linear-gradient(${value}, ${value})`);
        const strokeGradient = /gradient\(/i.test(stroke ?? "");

        if (bg) {
            tabRules.push(`background-image: ${asLayer(bg)} !important;`);
        }

        if (strokeGradient) {
            windowRules.push("border-color: transparent !important;");
            windowRules.push("overflow: visible !important;");
            ring = `[data-window][data-window]::after { content: ""; position: absolute; inset: calc(var(--window-border, 2px) * -1); z-index: 1; box-sizing: border-box; padding: var(--window-border, 2px); border-radius: inherit; pointer-events: none; background: ${stroke}; background-origin: border-box; background-clip: border-box; -webkit-mask: linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0); -webkit-mask-composite: xor; mask: linear-gradient(#000 0 0) content-box exclude, linear-gradient(#000 0 0); }`;
            if (bg) windowRules.push(`background-image: ${asLayer(bg)} !important;`);
        } else {
            if (stroke) windowRules.push(`border-color: ${stroke} !important;`);
            if (bg) windowRules.push(`background-image: ${asLayer(bg)} !important;`);
        }

        if (windowRules.length || tabRules.length) {
            const style = document.createElement("style");
            style.dataset.activeThemeWindow = "";
            const windowCss = windowRules.length ? `[data-window][data-window] { ${windowRules.join(" ")} } ${ring}` : "";
            const tabCss = tabRules.length ? `[data-tab-shell] { ${tabRules.join(" ")} }` : "";
            style.textContent = `${windowCss} ${tabCss}`;
            document.head.appendChild(style);
        }
    } catch (err) {
        applyActiveTheme(activeTokens);
    }
}

export function parseThemeTokens(raw) {
    const theme = JSON.parse(raw.replace(/\/\/[^\n]*/g, "").replace(/\/\*[\s\S]*?\*\//g, ""));
    const tokens = {};
    for (const [name, value] of Object.entries(theme.colors ?? {})) tokens[`--color-${name}`] = value;
    for (const [name, value] of Object.entries(theme.gradients ?? {})) tokens[`--background-image-${name}`] = value;
    return tokens;
}
