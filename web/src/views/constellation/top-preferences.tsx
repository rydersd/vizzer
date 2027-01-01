import { useEffect, useRef, type InputHTMLAttributes } from "react";

type Actions = Record<string, (...args: any[]) => void>;

/** Follows the hand while it slides and reports once when it is let go. React's own change event fires all along the way. */
function Slider({ onSlide, onSettle, ...rest }: { onSlide(value: number): void; onSettle(value: number): void } & InputHTMLAttributes<HTMLInputElement>) {
  const input = useRef<HTMLInputElement>(null), settle = useRef(onSettle);
  settle.current = onSettle;
  useEffect(() => {
    const node = input.current!, letGo = () => settle.current(Number(node.value));
    node.addEventListener("change", letGo);
    return () => node.removeEventListener("change", letGo);
  }, []);
  return <input ref={input} type="range" onChange={event => onSlide(Number(event.currentTarget.value))} {...rest} />;
}

/** The Look menu's button says which theme is on; what the menu is for is read aloud only. */
export function LookButton({ model }: { model: { theme: string } }) {
  return <><span className="sr-only">Look: </span><span className="lookname">{model.theme}</span></>;
}

export function ThemeMenus({ model, actions }: { model: any; actions: Actions }) {
  return <>
    <select id="themechoice" aria-label="Theme" title="Theme" value={model.theme} onChange={event => actions.theme(event.currentTarget.value)}>
      {model.options.map((item: any) => item.options
        ? <optgroup key={item.label} label={item.label}>{item.options.map((option: any) => <option key={option.value} value={option.value}>{option.label}</option>)}</optgroup>
        : <option key={item.value} value={item.value}>{item.label}</option>)}
    </select>
  </>;
}

const schemes = [
  ["light", "Light", <><circle cx="8" cy="8" r="3" /><path d="M8 1v2M8 13v2M1 8h2M13 8h2M3 3l1.5 1.5M11.5 11.5L13 13M13 3l-1.5 1.5M4.5 11.5L3 13" /></>],
  ["dark", "Dark", <path d="M13.5 9.5A6 6 0 0 1 6.5 2.5a6 6 0 1 0 7 7z" />],
  ["auto", "System", <path d="M2 3h12v8H2zM6 14h4M8 11v3" />],
] as const;

/** Light, dark or the computer's setting. A theme with one version keeps the choice but cannot
 *  follow it: the buttons then stay in reach, so that a keyboard or screen reader finds the reason in their title. */
export function SchemeChoice({ model, actions }: { model: { scheme: string; theme: string; fixed: boolean }; actions: Actions }) {
  return <>{schemes.map(([value, label, icon]) => <button key={value} type="button" data-scheme={value}
    aria-label={label} title={model.fixed ? `${model.theme} has one version only` : label} aria-disabled={model.fixed || undefined}
    aria-pressed={!model.fixed && model.scheme === value}
    onClick={() => { if (!model.fixed) actions.scheme(value); }}><svg viewBox="0 0 16 16" aria-hidden="true">{icon}</svg></button>)}</>;
}

export function SidebarType({ model, actions }: { model: any; actions: Actions }) {
  return <>{model.sizes.map((size: number) => <button key={size} type="button" data-sidebar-size={size}
    aria-label={`${size} pixel text`} className={model.size === size ? "on" : ""}
    aria-pressed={model.size === size} onClick={() => actions.size(size)}>A</button>)}</>;
}

export function BackgroundPanel({ model, actions }: { model: any; actions: Actions }) {
  return <>
    <header><b>Cluster background</b><button id="background-close" type="button" aria-label="Close background settings" onClick={actions.close}>×</button></header>
    <div id="cyber-optics">
      <label htmlFor="cyber-depth">Depth of field <output id="cyber-depth-value" htmlFor="cyber-depth">{model.depthLabel}</output></label>
      <Slider id="cyber-depth" min="0" max="100" step="1" value={model.depth}
        aria-describedby="cyber-depth-hint" aria-valuetext={model.depthLabel}
        onSlide={value => actions.depth(value, false)} onSettle={value => actions.depth(value, true)} />
      <p id="cyber-depth-hint">Select a node or zoom in. Distant nodes blur more. Slide left to turn it off.</p>
      <label htmlFor="cyber-scanlines">Scanlines <input id="cyber-scanlines" type="checkbox" checked={model.scanlines}
        onChange={event => actions.scanlines(event.currentTarget.checked)} /></label>
    </div>
    <p>Choose a browser-local image behind the constellation. It stays on this device and is saved for this project.</p>
    <label className="background-picker">Choose image<input id="background-file" type="file"
      accept="image/png,image/jpeg,image/webp" onChange={event => {
        const chosen = event.currentTarget.files?.[0];
        event.currentTarget.value = ""; // the same file can be chosen again
        if (chosen) actions.file(chosen);
      }} /></label>
    <label htmlFor="background-opacity">Image strength <output id="background-value">{model.opacity}%</output></label>
    <Slider id="background-opacity" min="0" max="50" step="1" value={model.opacity} disabled={!model.hasImage}
      onSlide={value => actions.opacity(value, false)} onSettle={value => actions.opacity(value, true)} />
    <button id="background-remove" type="button" disabled={!model.hasImage} onClick={actions.remove}>Remove image</button>
    <p id="background-status" role="status" aria-live="polite">{model.status}</p>
  </>;
}
