import { features } from "./features";

const flatten = (sections) =>
    sections.flatMap((section) => [section, ...(section.alt ? [section.alt] : []), ...flatten(section.sections ?? section.children ?? [])]);

const items = Object.values(features).flatMap((feature) => flatten(feature.columns.flat()));
const byId = new Map(items.map((item) => [item.id, item]));

export const bindLabels = {};
const bindConflicts = {};

for (const item of items) {
    if (typeof item.api === "string" && item.label) bindLabels[item.api] ??= item.label;
}

for (const item of items) {
    if (typeof item.api !== "string") continue;
    for (const id of item.conflicts ?? []) {
        const other = byId.get(id);
        if (typeof other?.api !== "string" || other.api === item.api) continue;
        (bindConflicts[item.api] ??= new Set()).add(other.api);
        (bindConflicts[other.api] ??= new Set()).add(item.api);
    }
}

export const normalizeBind = (value) =>
    typeof value === "string" && value.trim()
        ? value.split("+").map((part) => part.trim().toLowerCase()).sort().join("+")
        : null;

export const bindUsers = (group, value, binds) => {
    const key = normalizeBind(value);
    if (!key) return [];
    return Object.entries(binds ?? {})
        .filter(([other, bound]) => other !== group && bindLabels[other] && normalizeBind(bound) === key)
        .map(([other]) => other);
};

export const conflictsWith = (group, other) => bindConflicts[group]?.has(other) ?? false;

export const labelList = (groups) => groups.map((group) => bindLabels[group]).join(", ");
