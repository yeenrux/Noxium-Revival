import { invoke } from "@tauri-apps/api/core";
import { useMemo, useSyncExternalStore } from "react";
import { features } from "./features";

const saveDelay = 300;

let layout = {};
let panelStates = {};
let settings = {};
let loaded = false;
let saveTimer = 0;
const listeners = new Set();

const emit = () => listeners.forEach((listener) => listener());

const subscribe = (listener) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
};

export const subscribeLayout = subscribe;

const sameColumns = (a, b) =>
    a.length === b.length && a.every((column, index) => column.length === b[index].length && column.every((id, row) => id === b[index][row]));

export function arrangeColumns(featureId, saved) {
    const defaults = features[featureId]?.columns;
    if (!defaults) return [];
    const byId = new Map(defaults.flat().map((section) => [section.id, section]));
    const placed = new Set();
    const columns = defaults.map(() => []);
    if (Array.isArray(saved) && saved.length === defaults.length) {
        saved.forEach((column, index) => {
            if (!Array.isArray(column)) return;
            for (const id of column) {
                if (byId.has(id) && !placed.has(id)) {
                    placed.add(id);
                    columns[index].push(byId.get(id));
                }
            }
        });
    }
    defaults.forEach((column, index) => {
        for (const section of column) {
            if (!placed.has(section.id)) {
                placed.add(section.id);
                columns[index].push(section);
            }
        }
    });
    return columns;
}

const defaultIds = (featureId) => features[featureId]?.columns.map((column) => column.map((section) => section.id)) ?? [];

async function save() {
    saveTimer = 0;
    try {
        const contents = {
            ...layout,
            ...(Object.keys(panelStates).length ? { __panels: panelStates } : {}),
            ...(Object.keys(settings).length ? { __settings: settings } : {}),
        };
        await invoke("write_ui_config", { contents: JSON.stringify(contents, null, 4) });
    } catch (error) {
        console.error("layout save failed", error);
    }
}

export async function loadLayout() {
    if (loaded) return;
    try {
        const parsed = JSON.parse(await invoke("read_ui_config"));
        if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
            const { __panels: panels, __settings: savedSettings, ...featureLayout } = parsed;
            layout = { ...featureLayout, ...layout };
            if (savedSettings && typeof savedSettings === "object" && !Array.isArray(savedSettings)) settings = { ...savedSettings, ...settings };
            if (panels && typeof panels === "object" && !Array.isArray(panels)) panelStates = { ...panels };
        }
    } catch (error) {
        console.error("layout load failed", error);
    }
    loaded = true;
    emit();
}

export function setTabLayout(featureId, columns) {
    const ids = columns.map((column) => column.map((section) => section.id ?? section));
    if (sameColumns(ids, defaultIds(featureId))) delete layout[featureId];
    else layout = { ...layout, [featureId]: ids };
    layout = { ...layout };
    emit();
    clearTimeout(saveTimer);
    saveTimer = setTimeout(save, saveDelay);
}

export const getSetting = (key, fallback) => settings[key] ?? fallback;

export function setSetting(key, value) {
    settings = { ...settings, [key]: value };
    emit();
    clearTimeout(saveTimer);
    saveTimer = setTimeout(save, saveDelay);
}

const readSettings = () => settings;

export function useSetting(key, fallback) {
    const snap = useSyncExternalStore(subscribe, readSettings);
    return snap[key] ?? fallback;
}

let sessionPanels = {};
const sessionPanel = (panelId) => panelId.startsWith("detached-");

export function getPanelState(panelId) {
    return (sessionPanel(panelId) ? sessionPanels[panelId] : panelStates[panelId]) ?? null;
}

export function setPanelState(panelId, state) {
    if (sessionPanel(panelId)) {
        sessionPanels = { ...sessionPanels, [panelId]: state };
        return;
    }
    panelStates = { ...panelStates, [panelId]: state };
    clearTimeout(saveTimer);
    saveTimer = setTimeout(save, saveDelay);
}

const beforeChange = new Set();

export const onBeforeLayoutChange = (listener) => {
    beforeChange.add(listener);
    return () => beforeChange.delete(listener);
};

export const snapshotLayout = () => JSON.parse(JSON.stringify(layout));

export function restoreLayout(snapshot) {
    beforeChange.forEach((listener) => listener());
    layout = JSON.parse(JSON.stringify(snapshot));
    emit();
    clearTimeout(saveTimer);
    saveTimer = setTimeout(save, saveDelay);
}

const read = () => layout;

export function useTabColumns(featureId, override) {
    const current = useSyncExternalStore(subscribe, read);
    const saved = override ?? current[featureId];
    return useMemo(() => arrangeColumns(featureId, saved), [featureId, saved]);
}
