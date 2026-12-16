import { invoke } from "@tauri-apps/api/core";
import { features } from "./features";
import { notify } from "./notifications";

const basePort = 6760;
const portSpan = 16;

const flatten = (sections) =>
    sections.flatMap((section) => [section, ...(section.alt ? [section.alt] : []), ...flatten(section.sections ?? section.children ?? [])]);

export const bindings = {};
for (const [featureId, feature] of Object.entries(features)) {
    for (const item of flatten(feature.columns.flat())) {
        if (!item.api) continue;
        const [group, field = "enabled"] = [].concat(item.api);
        bindings[`${featureId}.${item.id}`] = { feature: group, field, invert: Boolean(item.invert) };
    }
}

let port = null;
let onSnapshot = null;
let connecting = null;
let configReady = false;
let lastSavedConfig = "";
let fileWrites = Promise.resolve();

const raw = (candidate, method, path, body) =>
    invoke("api_request", { port: candidate, method, path, body: body === undefined ? null : typeof body === "string" ? body : JSON.stringify(body) });

const connectionLost = (error) => /refused|reset|broken pipe|not connected/i.test(String(error?.message ?? error));
const timedOut = (error) => /timed out|temporarily unavailable/i.test(String(error?.message ?? error));

const sortKeys = (value) => {
    if (Array.isArray(value)) return value.map(sortKeys);
    if (value && typeof value === "object") {
        return Object.fromEntries(Object.keys(value).sort().map((key) => [key, sortKeys(value[key])]));
    }
    return value;
};

function persistField(group, field, value) {
    fileWrites = fileWrites
        .then(() => invoke("update_external_config", { group, field, value }))
        .catch(() => console.error("config write failed"));
}

async function connectBackend() {
    for (let offset = 0; offset < portSpan; offset++) {
        const candidate = basePort + offset;
        try {
            const [status] = await raw(candidate, "GET", "noclip");
            if (status !== 200) continue;

            port = candidate;
            configReady = false;
            try {
                const saved = JSON.parse(await invoke("read_external_config"));
                const [importStatus, text] = await raw(candidate, "POST", "import", saved);
                if (importStatus >= 400) throw new Error(`POST /import failed (${importStatus})`);
                const current = JSON.parse(text);
                configReady = true;
                lastSavedConfig = JSON.stringify(sortKeys(current));
                onSnapshot?.(current, true);
            } catch (error) {
                console.error("config restore failed", error);
            }

            return true;
        } catch {
            continue;
        }
    }
    port = null;
    return false;
}

async function connect() {
    if (port !== null) return true;
    if (connecting) return connecting;
    connecting = connectBackend();
    try {
        return await connecting;
    } finally {
        connecting = null;
    }
}

async function request(method, path, body) {
    if (port === null && !(await connect())) throw new Error("backend not running or connected");
    let result;
    try {
        result = await raw(port, method, path, body);
    } catch (error) {
        if (connectionLost(error)) port = null;
        throw timedOut(error) ? new Error("backend is busy") : error;
    }
    const [status, text] = result;
    if (status >= 400) throw new Error(`${method} /${path} failed (${status})`);
    return text ? JSON.parse(text) : null;
}

export const readAll = () => request("GET", "export");

export const listPlayers = () => request("GET", "players");

export const savePosition = () => request("POST", "position/save", {});

export const teleportToSavedPosition = () => request("POST", "position/teleport", {});

export const getInstances = (path = "instances") => request("GET", path.replace(/^\/+/, ""));

const bindingFields = new Set(["toggle", "trigger", "forward", "back", "left", "right", "up", "down"]);

const parseLoose = (text) => {
    try {
        return JSON.parse(text);
    } catch {
        return JSON.parse(text.replace(/^\s*\/\/.*$/gm, "").replace(/\/\*[\s\S]*?\*\//g, "").replace(/,(\s*[}\]])/g, "$1"));
    }
};

async function explainImportFailure(contents) {
    try {
        const wanted = typeof contents === "string" ? parseLoose(contents) : contents;
        const live = await readAll();
        const problems = [];
        for (const [group, section] of Object.entries(wanted ?? {})) {
            const target = live?.[group];
            if (!target) {
                problems.push(`the running backend has no "${group}" group`);
                continue;
            }
            if (!section || typeof section !== "object" || Array.isArray(section)) {
                problems.push(`${group} is not an object`);
                continue;
            }
            for (const [field, value] of Object.entries(section)) {
                if (!(field in target)) problems.push(`the running backend has no ${group}.${field}`);
                else if (!bindingFields.has(field) && typeof target[field] !== typeof value) problems.push(`${group}.${field} should be a ${typeof target[field]} but is a ${typeof value}`);
            }
        }
        return problems.slice(0, 4).join("; ");
    } catch {
        return "";
    }
}

export async function importConfig(contents) {
    await fileWrites;
    let current;
    try {
        current = await request("POST", "import", contents);
    } catch (error) {
        const details = /\(400\)/.test(String(error?.message)) ? await explainImportFailure(contents) : "";
        throw details ? new Error(`${error.message}: ${details}`) : error;
    }
    await invoke("write_external_config", { contents });
    lastSavedConfig = JSON.stringify(sortKeys(current));
    configReady = true;
    onSnapshot?.(current, true);
}

async function persistCurrent(force = false) {
    if (port === null || (!configReady && !force)) return;
    await fileWrites;
    let result;
    try {
        result = await raw(port, "GET", "export");
    } catch (error) {
        if (connectionLost(error)) {
            port = null;
            configReady = false;
        }
        throw error;
    }
    const [status, text] = result;
    if (status >= 400) {
        port = null;
        configReady = false;
        throw new Error(`GET /export failed (${status})`);
    }
    const current = JSON.parse(text);
    const normalized = JSON.stringify(sortKeys(current));
    onSnapshot?.(current);
    if (normalized === lastSavedConfig) return;
    await invoke("write_external_config", { contents: JSON.stringify(current, null, 4) });
    lastSavedConfig = normalized;
    configReady = true;
}

export function subscribe(handler) {
    onSnapshot = handler;
    let stopped = false;
    let timer = 0;
    let syncing = false;

    const restoreSavedConfig = async () => {
        try {
            const saved = JSON.parse(await invoke("read_external_config"));
            if (!stopped) handler(saved, true);
        } catch (error) {
            if (!stopped) console.error("config restore failed", error);
        }
    };

    const ensure = async () => {
        if (stopped || port !== null) return;
        if (await connect()) {
            await sync(true);
        } else if (!stopped && !timer) {
            timer = setTimeout(() => {
                timer = 0;
                ensure();
            }, 1000);
        }
    };

    const sync = async (force = false) => {
        if (stopped || syncing) return;
        syncing = true;
        try {
            const current = await readAll();
            if (!stopped) handler(current, force);
        } catch (error) {
            if (!stopped) console.error("config sync failed", error);
        } finally {
            syncing = false;
        }
    };

    restoreSavedConfig();
    ensure();
    const syncTimer = setInterval(() => {
        if (port === null) {
            if (!timer) ensure();
            return;
        }
        sync();
    }, 250);
    const persistTimer = setInterval(() => {
        if (port === null) {
            if (!timer) ensure();
            return;
        }
        persistCurrent().catch(() => console.error("config save failed"));
    }, 1000);

    return () => {
        stopped = true;
        clearTimeout(timer);
        clearInterval(syncTimer);
        clearInterval(persistTimer);
        if (onSnapshot === handler) onSnapshot = null;
    };
}

async function resync() {
    try {
        onSnapshot?.(await readAll(), true);
    } catch {}
}

async function reportFailure(group, fields, error) {
    console.error(`could not apply ${group}`, fields, error);
    if (!/failed \(\d+\)/.test(String(error?.message))) return;

    const names = Object.keys(fields);
    let reason = "the backend rejected the value";
    try {
        const current = (await readAll())?.[group];
        const missing = names.filter((field) => !(field in (current ?? {})));
        const wrong = names.find((field) => field in (current ?? {}) && typeof current[field] !== typeof fields[field]);
        if (!current) reason = `the running backend has no "${group}" settings`;
        else if (missing.length) reason = `the running backend has no ${missing.map((field) => `${group}.${field}`).join(", ")}, so it is probably an older process: quit it and relaunch`;
        else if (wrong) reason = `${group}.${wrong} is a ${typeof current[wrong]} in the backend config but a ${typeof fields[wrong]} was sent. Noxium repairs saved configs at launch, so quit it, run pkill backend, and relaunch`;
    } catch {}

    notify({
        title: "setting not applied",
        message: reason,
        error: `${group} ${JSON.stringify(fields)}: ${error.message}. ${reason}`,
    });
}

export async function resetAll() {
    await flush();
    for (const group of Object.keys(await readAll())) {
        await patchDefaults(group);
    }
    await persistCurrent(true);
}

const pending = new Map();
let flushPromise = null;

async function flush() {
    if (flushPromise) return flushPromise;
    flushPromise = (async () => {
        while (pending.size) {
            await fileWrites;
            const [group, fields] = pending.entries().next().value;
            pending.delete(group);
            try {
                await request("PATCH", group, fields);
                await persistCurrent(true);
            } catch (error) {
                resync();
                void reportFailure(group, fields, error);
            }
        }
    })().finally(() => {
        flushPromise = null;
        if (pending.size) void flush();
    });
    return flushPromise;
}

async function patchDefaults(group, fields = null) {
    const { defaults } = await request("GET", group);
    if (!defaults || typeof defaults !== "object" || Array.isArray(defaults)) {
        throw new Error(`GET /${group} did not return defaults`);
    }
    const resetValues = fields === null
        ? { ...defaults }
        : Object.fromEntries(fields.map((field) => {
            if (!Object.prototype.hasOwnProperty.call(defaults, field)) throw new Error(`GET /${group} has no default for ${field}`);
            return [field, defaults[field]];
        }));
    for (const [field, value] of Object.entries(resetValues)) {
        const isBinding =
            field === "toggle" ||
            ((group === "aimbot" || group === "clicktp") && field === "trigger") ||
            (group === "fly" && ["forward", "back", "left", "right", "up", "down"].includes(field));
        if (isBinding && value === "") resetValues[field] = -1;
    }
    await request("PATCH", group, resetValues);
}

export async function resetFeatureDefaults(targets) {
    await flush();
    for (const { group, fields } of targets) await patchDefaults(group, fields);
    await persistCurrent(true);
    return readAll();
}

export function send(group, field, value) {
    persistField(group, field, value);
    pending.set(group, { ...pending.get(group), [field]: value });
    return flush();
}
