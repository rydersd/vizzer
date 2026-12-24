type Actions = Record<string, (...args: any[]) => void>;

export function ThemeMenus({ model, actions }: { model: any; actions: Actions }) {
  return <>
    <select id="themechoice" aria-label="Theme" title="Theme" value={model.theme} onChange={event => actions.theme(event.currentTarget.value)}>
      {model.options.map((item: any) => item.options
        ? <optgroup key={item.label} label={item.label}>{item.options.map((option: any) => <option key={option.value} value={option.value}>{option.label}</option>)}</optgroup>
        : <option key={item.value} value={item.value}>{item.label}</option>)}
    </select>
    <select id="schemechoice" aria-label="Light or dark" title="Light or dark" hidden={!model.showScheme}
      value={model.scheme} onChange={event => actions.scheme(event.currentTarget.value)}>
      <option value="auto">Auto</option><option value="light">Light</option><option value="dark">Dark</option>
    </select>
  </>;
}

export function SidebarType({ model, actions }: { model: any; actions: Actions }) {
  return <>{model.sizes.map((size: number) => <button key={size} type="button" data-sidebar-size={size}
    aria-label={`${size} pixel sidebar text`} className={model.size === size ? "on" : ""}
    aria-pressed={model.size === size} onClick={() => actions.size(size)}>A</button>)}</>;
}

export function BackgroundPanel({ model, actions }: { model: any; actions: Actions }) {
  return <>
    <header><b>Cluster background</b><button id="background-close" type="button" aria-label="Close background settings" onClick={actions.close}>×</button></header>
    <div id="cyber-optics">
      <label htmlFor="cyber-depth">Depth of field <output id="cyber-depth-value" htmlFor="cyber-depth">{model.depthLabel}</output></label>
      <input id="cyber-depth" type="range" min="0" max="100" step="1" value={model.depth}
        aria-describedby="cyber-depth-hint" aria-valuetext={model.depthLabel}
        onInput={event => actions.depth(Number(event.currentTarget.value), false)}
        onChange={event => actions.depth(Number(event.currentTarget.value), true)} />
      <p id="cyber-depth-hint">Select a node or zoom in. Distant nodes blur more. Slide left to turn it off.</p>
      <label htmlFor="cyber-scanlines">Scanlines <input id="cyber-scanlines" type="checkbox" checked={model.scanlines}
        onChange={event => actions.scanlines(event.currentTarget.checked)} /></label>
    </div>
    <p>Choose a browser-local image behind the constellation. It stays on this device and is saved for this project.</p>
    <label className="background-picker">Choose image<input key={model.fileRevision} id="background-file" type="file"
      accept="image/png,image/jpeg,image/webp" onChange={event => actions.file(event.currentTarget.files?.[0] || null)} /></label>
    <label htmlFor="background-opacity">Image strength <output id="background-value">{model.opacity}%</output></label>
    <input id="background-opacity" type="range" min="0" max="50" step="1" value={model.opacity} disabled={!model.hasImage}
      onInput={event => actions.opacity(Number(event.currentTarget.value), false)}
      onChange={event => actions.opacity(Number(event.currentTarget.value), true)} />
    <button id="background-remove" type="button" disabled={!model.hasImage} onClick={actions.remove}>Remove image</button>
    <p id="background-status" role="status" aria-live="polite">{model.status}</p>
  </>;
}
