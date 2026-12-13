const sizes = {
    md: {
        track: "h-5 w-9 px-0.5 py-px",
        knob: "size-4",
        travel: "translate-x-3.5",
        gap: "gap-1.5",
    },
    sm: {
        track: "h-[16.8px] w-[30px] px-0.5 py-[1.4px]",
        knob: "size-3",
        travel: "translate-x-[13px]",
        gap: "gap-1",
    },
};

const fade = "transition-opacity duration-250 ease-slow";

export function Switch({ checked = false, onChange, size = "md", label, className = "" }) {
    const s = sizes[size] ?? sizes.md;

    return (
        <button
            type="button"
            data-checked={checked ? "true" : "false"}
            onClick={() => onChange?.(!checked)}
            className={`flex w-fit max-w-full min-w-0 cursor-pointer items-center text-xs text-text-white ${s.gap} ${className}`}
        >
            <span
                className={`relative flex shrink-0 items-center overflow-hidden rounded-xl border bg-toolbar transition-colors duration-250 ease-slow ${s.track} border-stroke`}
            >
                <span className={`absolute inset-0 bg-tb-button ${fade} ${checked ? "opacity-100" : "opacity-0"}`} />
                <span
                    className={`relative shrink-0 rounded-full bg-tb-button transition-transform duration-350 ease-[cubic-bezier(0.22,1,0.36,1)] ${s.knob} ${
                        checked ? s.travel : ""
                    }`}
                    style={{ willChange: "transform" }}
                >
                    <span className={`absolute inset-0 rounded-full bg-toolbar ${fade} ${checked ? "opacity-100" : "opacity-0"}`} />
                </span>
            </span>
            {label !== undefined && <span className="min-w-0 truncate">{label}</span>}
        </button>
    );
}
