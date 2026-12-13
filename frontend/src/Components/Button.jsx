const variants = {
    primary: "border-button-stroke bg-button text-text-black",
    secondary: "border-stroke text-text-white hover:bg-hover",
};

export function Button({ children, className = "", type = "button", variant = "primary", ...props }) {
    return (
        <button
            type={type}
            data-solid
            className={`relative flex shrink-0 cursor-pointer items-center justify-center rounded-[0.5625rem] border px-3 py-2 transition-[scale] duration-150 ease-slow active:scale-[0.98] disabled:pointer-events-none disabled:opacity-50 ${variants[variant] ?? variants.primary} ${className}`}
            {...props}
        >
            <span className="relative shrink-0 whitespace-nowrap text-center text-[0.625rem] leading-[normal] [text-box-edge:cap_alphabetic] [text-box-trim:trim-both]">
                {children}
            </span>
        </button>
    );
}
