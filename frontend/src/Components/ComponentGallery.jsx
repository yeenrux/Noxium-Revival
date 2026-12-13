import { useState } from "react";
import { BindPicker } from "./BindPicker";
import { Button } from "./Button";
import { ColorPicker } from "./ColorPicker";
import { Divider } from "./Divider";
import { Dropdown } from "./Dropdown";
import { MiniSwitcher } from "./MiniSwitcher";
import { NotificationCard } from "./Notifications";
import { PlayerList } from "./PlayerList";
import { SearchDemo } from "./SearchDemo";
import { Slider } from "./Slider";
import { StaticContextMenu, StaticModal, StaticSidebar, StaticSwitcher } from "./StaticWindows";
import { Switch } from "./Switch";
import { TextField } from "./TextField";
import { TooltipBubble } from "./Tooltip";

const options = [
    { value: "one", label: "option one" },
    { value: "two", label: "option two" },
    { value: "three", label: "option three" },
];

const noop = () => {};

function Cell({ children, wide = false }) {
    return <div className={`flex min-w-0 items-center ${wide ? "col-span-full" : ""}`}>{children}</div>;
}

function Demo({ label, children }) {
    return (
        <div className="flex min-w-0 flex-col gap-2">
            <span className="text-xs text-text-white/60">{label}</span>
            {children}
        </div>
    );
}

export function ComponentGallery({ tabPanel }) {
    const [toggle, setToggle] = useState(true);
    const [slider, setSlider] = useState(40);
    const [dropdown, setDropdown] = useState("one");
    const [text, setText] = useState("");
    const [color, setColor] = useState("#2349b8");
    const [tint, setTint] = useState("#5b86ffcc");
    const [players, setPlayers] = useState(["player"]);
    const [tab, setTab] = useState("one");

    return (
        <div
            className="tab-layout-in grid h-full min-h-0 grid-cols-[repeat(auto-fill,minmax(13rem,1fr))] content-start gap-x-8 gap-y-5 overflow-y-auto px-3 py-1 scrollbar-none [&::-webkit-scrollbar]:hidden"
        >
            <Cell>
                <Switch label="toggle" checked={toggle} onChange={setToggle} />
            </Cell>
            <Cell>
                <Switch size="sm" label="small toggle" checked={toggle} onChange={setToggle} />
            </Cell>
            <Cell>
                <Slider label="slider" min={0} max={100} step={1} value={slider} onChange={setSlider} />
            </Cell>
            <Cell>
                <Slider size="sm" label="small slider" min={0} max={100} step={1} value={slider} onChange={setSlider} />
            </Cell>
            <Cell>
                <Dropdown label="dropdown" options={options} value={dropdown} onChange={setDropdown} />
            </Cell>
            <Cell>
                <Dropdown size="sm" label="small dropdown" options={options} value={dropdown} onChange={setDropdown} />
            </Cell>
            <Cell>
                <TextField label="text input" placeholder="type here" value={text} onChange={setText} />
            </Cell>
            <Cell>
                <TextField size="sm" label="small text input" placeholder="type here" value={text} onChange={setText} />
            </Cell>
            <Cell>
                <ColorPicker label="color picker" value={color} onChange={setColor} />
            </Cell>
            <Cell>
                <ColorPicker size="sm" alpha label="transparent color" value={tint} onChange={setTint} />
            </Cell>
            <Cell>
                <PlayerList label="player list" value={players} onChange={setPlayers} />
            </Cell>
            <Cell>
                <MiniSwitcher options={["one", "two", "three"]} value={tab} onChange={setTab} />
            </Cell>
            <Cell>
                <div className="flex flex-wrap gap-2">
                    <Button className="h-7">button</Button>
                    <Button variant="secondary" className="h-7">
                        secondary
                    </Button>
                    <Button className="h-7" disabled>
                        disabled
                    </Button>
                </div>
            </Cell>
            <Cell>
                <div className="flex flex-wrap items-center gap-2">
                    <BindPicker value="f" onStart={noop} onCommit={noop} onCancel={noop} />
                    <BindPicker value="r" conflict onStart={noop} onCommit={noop} onCancel={noop} />
                    <BindPicker value={-1} onStart={noop} onCommit={noop} onCancel={noop} />
                </div>
            </Cell>
            <Cell>
                <div className="flex flex-col gap-0.5">
                    <span className="text-xs text-text-white/60">info</span>
                    <span className="text-xs text-text-white">value</span>
                </div>
            </Cell>
            <Cell>
                <Divider className="w-full" />
            </Cell>
            <Cell>
                <TooltipBubble>tooltip</TooltipBubble>
            </Cell>
            <Cell wide>
                <div className="w-full max-w-xs">
                    <NotificationCard title="notification" message="this is how a notification looks" duration={0} preview onDismiss={noop} />
                </div>
            </Cell>
            <Cell wide>
                <div className="w-full">
                    <Demo label="search">
                        <SearchDemo />
                    </Demo>
                </div>
            </Cell>
            <Cell wide>
                <Demo label="switcher">
                    <StaticSwitcher />
                </Demo>
            </Cell>
            <Cell wide>
                <div className="flex min-w-0 flex-wrap items-start gap-x-10 gap-y-5">
                    <Demo label="sidebar">
                        <StaticSidebar />
                    </Demo>
                    <div className="flex min-w-0 flex-col gap-5">
                        <Demo label="context menu">
                            <StaticContextMenu />
                        </Demo>
                        <Demo label="modal">
                            <StaticModal />
                        </Demo>
                    </div>
                </div>
            </Cell>
            {tabPanel && (
                <Cell wide>
                    <div className="w-full">
                        <Demo label="tab panel">{tabPanel}</Demo>
                    </div>
                </Cell>
            )}
        </div>
    );
}