"""Tests that run the map page's scripts get them by name, moved or not."""
import json
from pathlib import Path
import subprocess

from constellation_scripts import LOADER, map_script

ENGINE = Path(__file__).resolve().parents[1] / "web/src/views/constellation/engine"


def test_a_module_loads_as_plain_javascript():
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


def test_every_module_is_on_the_page_once_and_in_order():
    program = """
const loader=require(process.argv[1]),fs=require('node:fs');
console.log(JSON.stringify([loader.order(),fs.readdirSync(process.argv[2])]));
"""
    done = subprocess.run(["node", "-e", program, str(LOADER), str(ENGINE)],
                          capture_output=True, text=True, timeout=30, check=True)
    order, files = json.loads(done.stdout)
    # The theme and text-size module is shared with the hub page, so it runs when it is called.
    assert sorted([*order, "appearance.js"]) == sorted(files) and len(set(order)) == len(order)
    assert "import " not in (ENGINE / "appearance.js").read_text(encoding="utf-8")
    page = map_script("--page")
    assert "\nimport " not in page and "\nexport " not in page
    assert page.index("function collectOpenDependencyPeriphery") < page.index("globalThis.VizzerTestDriver")


def test_a_module_alone_changes_the_test_s_own_variable():
    program = """
const loader=require(process.argv[1]),vm=require('node:vm');
const context=vm.createContext({});vm.runInContext('let sel=4;',context);
const source=loader.source('dossier.js'),setter=source.split('\\n').find(line=>line.includes('globalThis.setSel='));
vm.runInContext(setter+'setSel(-1);',context);
console.log(vm.runInContext('sel',context));
"""
    done = subprocess.run(["node", "-e", program, str(LOADER)], capture_output=True, text=True, timeout=30)
    assert (done.returncode, done.stdout.strip()) == (0, "-1"), done.stderr
