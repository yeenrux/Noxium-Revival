import { loadComponentStyles } from "./componentStyles";

const surfaces = ["toolbar", "tb-button", "button", "component"];
const textClasses = { "text-white": "text-text-white", "text-black": "text-text-black" };
const strokeClasses = { stroke: "border-stroke", "accent-stroke": "border-accent-stroke", "button-stroke": "border-button-stroke" };
const fillClasses = { stroke: "bg-stroke", hover: "bg-hover", divider: "bg-divider", accent: "bg-accent" };

export const isGradient = (value) => typeof value === "string" && /^\s*linear-gradient\(/i.test(value);

const colorTokens = ["text-white", "text-black", "stroke", "hover", "divider", "accent", "accent-stroke", "button-stroke"];
const gradientTokens = ["toolbar", "tb-button", "button"];

export function resolveToken(value, overrides = {}) {
    if (!value || typeof value !== "string") return value;
    if (value.startsWith("#") || value.startsWith("rgb") || value.startsWith("hsl") || isGradient(value)) return value;
    
    const colorKey = `--color-${value}`;
    const gradKey = `--background-image-${value}`;
    const override = overrides[colorKey] ?? overrides[gradKey];
    
    if (override && isGradient(override)) {
        if (overrides[colorKey]) return `var(--gradient-${value}, ${override})`;
        return `var(${gradKey}, ${override})`;
    }

    if (colorTokens.includes(value)) return `var(--color-${value})`;
    if (gradientTokens.includes(value)) return `var(--background-image-${value})`;
    return value;
}

export function isTokenGradient(value, overrides = {}) {
    if (!value || typeof value !== "string") return false;
    const resolved =
        overrides[`--color-${value}`] ??
        overrides[`--background-image-${value}`] ??
        (getComputedStyle(document.documentElement).getPropertyValue(`--color-${value}`).trim() ||
            getComputedStyle(document.documentElement).getPropertyValue(`--background-image-${value}`).trim());
    return isGradient(resolved);
}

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
    const rules = [];

    for (const [token, value] of Object.entries(overrides)) {
        if (token.startsWith("--color-") && isGradient(value)) {
            const name = token.slice("--color-".length);
            root.style.setProperty(token, firstStopColor(value));
            root.style.setProperty(`--gradient-${name}`, value);
            rules.push(...gradientRules(name));
        } else if (token.startsWith("--background-image-")) {
            const val = isGradient(value) ? value : `linear-gradient(${value}, ${value})`;
            root.style.setProperty(token, val);
        } else {
            root.style.setProperty(token, value);
        }
    }

    let style = document.head.querySelector("style[data-theme-gradients]");
    if (rules.length) {
        if (!style) {
            style = document.createElement("style");
            style.dataset.themeGradients = "";
            document.head.appendChild(style);
        }
        style.textContent = rules.join("\n");
    } else {
        style?.remove();
    }

    return () => {
        // In a live editing context, we often don't want to remove properties
        // because the next effect will just set them again.
        // We only remove if specifically requested or on final cleanup.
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
        loadComponentStyles(theme.components?.styles);
        const bg = theme.components?.background?.background;
        const stroke = theme.components?.background?.border;
        document.querySelectorAll("style[data-active-theme-window]").forEach((s) => s.remove());
        const windowRules = [];
        const tabRules = [];
        let ring = "";
        const asLayer = (v) => {
            const value = resolveToken(v, tokens);
            if (isGradient(value) || value?.startsWith("var(--background-image-") || value?.startsWith("var(--gradient-")) return value;
            return `linear-gradient(${value}, ${value})`;
        };
        const strokeGradient = isGradient(stroke) || isTokenGradient(stroke, tokens);

        if (bg) {
            tabRules.push(`background-image: ${asLayer(bg)} !important;`);
        }

        if (strokeGradient) {
            const strokeVal = resolveToken(stroke, tokens);
            windowRules.push("border-color: transparent !important;");
            windowRules.push("overflow: visible !important;");
            ring = `[data-window][data-window]::after { content: ""; position: absolute; inset: calc(var(--window-border, 2px) * -1); z-index: 1; box-sizing: border-box; padding: var(--window-border, 2px); border-radius: inherit; pointer-events: none; background: ${strokeVal}; background-origin: border-box; background-clip: border-box; -webkit-mask: linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0); -webkit-mask-composite: xor; mask: linear-gradient(#000 0 0) content-box exclude, linear-gradient(#000 0 0); }`;
            if (bg) windowRules.push(`background-image: ${asLayer(bg)} !important;`);
        } else {
            if (stroke) windowRules.push(`border-color: ${resolveToken(stroke, tokens)} !important;`);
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
