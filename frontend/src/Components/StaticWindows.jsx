import { IconChevronDown } from "@tabler/icons-react";
import { externalTabs, globalTabs } from "../utils/tabs";
import { Button } from "./Button";
import { Divider } from "./Divider";

const shadow = "shadow-[0_8px_24px_rgba(0,0,0,0.45)]";
const disabledTabs = ["nav-remotespy", "nav-marketplace"];

function SidebarIcon({ tab }) {
    const Icon = tab.icon;
    const active = tab.id === "nav-combat";
    const selected = tab.id === "nav-player";
    const disabled = disabledTabs.includes(tab.id);
    return (
        <span
            className={`relative block rounded-full p-1 ${
                active ? "bg-tb-button text-text-black" : disabled ? "text-text-white/30" : selected ? "bg-hover text-text-white" : "text-text-white"
            }`}
        >
            <Icon strokeWidth={2} className="size-5.5" />
        </span>
    );
}

export function StaticSidebar() {
    return (
        <div inert className={`flex w-fit flex-col gap-2 rounded-full border-2 border-stroke bg-toolbar px-1 py-1.5 ${shadow}`}>
            {externalTabs.map((tab) => (
                <SidebarIcon key={tab.id} tab={tab} />
            ))}
            <Divider />
            {globalTabs.map((tab, index) => (tab.divider ? <Divider key={`divider-${index}`} /> : <SidebarIcon key={tab.id} tab={tab} />))}
        </div>
    );
}

export function StaticSwitcher() {
    return (
        <div inert className="flex w-fit max-w-full flex-col items-center gap-2">
            <span className="flex items-center justify-center rounded-full border-2 border-stroke bg-toolbar px-3 py-1.25 text-text-white shadow-[0_2px_8px_1px_rgba(0,0,0,0.27)]">
                <IconChevronDown size="1.125rem" stroke={1.8} />
            </span>
            <div className={`flex h-fit max-w-full flex-nowrap items-center justify-center gap-2 rounded-full border-2 border-stroke bg-toolbar px-3 py-2.5 ${shadow}`}>
                <span className="inline-flex h-7.5 w-fit shrink-0 items-center rounded-2xl bg-tb-button px-3 py-0 text-base whitespace-nowrap text-text-black">external</span>
                <span className="inline-flex h-7.5 w-fit shrink-0 items-center rounded-2xl px-3 py-0 text-base whitespace-nowrap text-text-white/30">executor</span>
            </div>
        </div>
    );
}

const menuItems = ["turn on", "add bind", "reset to default"];

export function StaticContextMenu() {
    return (
        <div inert className={`flex w-fit min-w-32 flex-col gap-0.5 rounded-lg border-2 border-stroke bg-toolbar p-1 ${shadow}`}>
            {menuItems.map((label, index) => (
                <span
                    key={label}
                    className={`flex h-6 items-center rounded-sm px-2 text-left text-xs whitespace-nowrap ${index === 0 ? "bg-hover text-text-white" : "text-text-white/80"}`}
                >
                    {label}
                </span>
            ))}
        </div>
    );
}

export function StaticModal() {
    return (
        <div inert className={`flex w-80 max-w-full select-none flex-col gap-3 rounded-2xl border-3 border-stroke bg-toolbar p-4 ${shadow}`}>
            <div className="flex flex-col gap-1">
                <span className="text-sm font-medium text-text-white">delete theme</span>
                <span className="text-xs text-text-white/60">this cannot be undone.</span>
            </div>
            <div className="flex justify-end gap-2 pt-1">
                <Button variant="secondary" tabIndex={-1}>
                    cancel
                </Button>
                <Button tabIndex={-1}>delete</Button>
            </div>
        </div>
    );
}
