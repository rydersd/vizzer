"""Tests that run the map page's scripts get them by name, moved or not."""
import json
from pathlib import Path
import subprocess

from constellation_scripts import LOADER, script

ROOT = Path(__file__).resolve().parents[1]


def test_a_script_is_plain_javascript_before_and_after_it_moves():
    state = ROOT / "src/vizzer/render/constellation/state.js"
    if state.exists():
        assert script("state.js") == state.read_text(encoding="utf-8")
    program = """
const loader=require(process.argv[1]),vm=require('node:vm'),events={};
const box={hidden:true,className:'',textContent:''};
const page={document:{getElementById:()=>box},addEventListener:(name,run)=>{events[name]=run;}};
page.window=page.globalThis=page;
loader.load(vm.createContext(page),'boot.js');
events.error({message:'broken bundle'});
const failed={...box};page.__vizzerBoot.ready();
console.log(JSON.stringify([failed,box.hidden,Object.keys(events).sort()]));
"""
    done = subprocess.run(["node", "-e", program, str(LOADER)], capture_output=True, text=True, timeout=30)
    assert done.returncode == 0, done.stderr
    failed, ready, events = json.loads(done.stdout)
    assert failed == {"hidden": False, "className": "error",
                      "textContent": "Vizzer could not start.\nbroken bundle"}
    assert ready is True and events == ["error", "unhandledrejection"]


def test_moved_scripts_leave_no_old_copy_and_no_types():
    moved = json.loads(subprocess.run(
        ["node", "-p", "JSON.stringify(require(process.argv[1]).MOVED)", str(LOADER)],
        capture_output=True, text=True, timeout=30, check=True).stdout)
    assert moved
    for name in moved:
        assert not (ROOT / "src/vizzer/render/constellation" / name).exists(), name
        text = script(name)
        assert "import " not in text.split("\n", 1)[0] and "\nexport " not in text, name
