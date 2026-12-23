"""Private themes and fonts reach the browser without reaching the project."""
import json
import os
import shutil
import subprocess
from pathlib import Path

import pytest

from vizzer.cli import main
from vizzer.local_themes import (LocalThemeError, install_fonts, installed_fonts,
                                 installed_themes, publish)

ROOT = Path(__file__).parents[1]
SOURCES = ROOT / 'src/vizzer/render/constellation'
WOFF2 = b'wOF2' + b'\0' * 60


def private_theme(name='studio', css=None, label='Studio'):
    folder = Path(os.environ['VIZZER_HOME']) / 'themes' / name
    folder.mkdir(parents=True)
    (folder / 'theme.css').write_text(
        css or ':root[data-theme="studio"]{--bg:#123456;font-family:"Secret Sans"}')
    (folder / 'theme.json').write_text(json.dumps({'label': label}))
    return folder


def font_folder(path, css=True, names=('Secret-Regular.woff2', 'Secret-BoldItalic.woff2')):
    (path / 'fonts').mkdir(parents=True)
    for name in names:
        (path / 'fonts' / name).write_bytes(WOFF2 + name.encode())
    if css:
        (path / 'secret.css').write_text(
            "@font-face{font-family:'Secret Sans';font-weight:400;"
            "src:url('fonts/Secret-Regular.woff2') format('woff2'),url('fonts/x.woff')}\n"
            "@font-face{font-family:'Secret Sans';font-weight:bold;font-style:italic;"
            "src:url('fonts/Secret-BoldItalic.woff2')}\n")
    return path


def git(repo, *args):
    return subprocess.run(['git', *args], cwd=repo, capture_output=True, text=True, check=True).stdout


def test_private_themes_stay_out_of_git_and_out_of_every_page(tmp_path, make_repo):
    repo = make_repo(tmp_path, 'mixed_proj')
    assert main(['refresh', '--root', str(repo)]) == 0
    views = repo / 'vizzer/views'
    before = {path.name: path.read_bytes() for path in views.iterdir() if path.is_file()}
    assert not (views / 'local').exists()

    private_theme()
    install_fonts(font_folder(tmp_path / 'fonts'))
    install_fonts(font_folder(tmp_path / 'Unused', css=False))
    assert main(['refresh', '--root', str(repo)]) == 0
    script = (views / 'local/themes.js').read_text()
    assert 'Studio' in script and '#123456' in script
    assert (views / 'local/fonts/Secret Sans/Secret-Regular.woff2').is_file()
    assert not (views / 'local/fonts/Unused').exists()  # only fonts a theme names
    assert main(['check', '--root', str(repo)]) == 0

    after = {path.name: path.read_bytes() for path in views.iterdir() if path.is_file()}
    assert after == before
    git(repo, 'add', '-A')
    tracked = git(repo, 'ls-files')
    assert 'vizzer/views/constellation.html' in tracked  # this project commits its views
    assert 'views/local' not in tracked

    # Never write through a link that leads out of the views.
    outside = tmp_path / 'outside'
    shutil.move(str(views / 'local/fonts'), str(outside))
    (outside / 'Secret Sans/Secret-Regular.woff2').write_text('keep')
    (views / 'local/fonts').symlink_to(outside)
    assert 'symbolic link' in ' '.join(publish(views))
    assert (outside / 'Secret Sans/Secret-Regular.woff2').read_text() == 'keep'
    (views / 'local/fonts').unlink()

    # Removing the theme cleans up only what Vizzer wrote there.
    themes = Path(os.environ['VIZZER_HOME']) / 'themes/studio'
    assert publish(views) == []
    (views / 'local/fonts/mine.txt').write_text('keep')
    (views / 'local/fonts/Secret Sans/Secret-Regular.woff2').write_text('replaced by hand')
    shutil.rmtree(themes)
    publish(views)
    assert sorted(path.name for path in (views / 'local').rglob('*') if path.is_file()) == [
        '.gitignore', 'Secret-Regular.woff2', 'files.json', 'mine.txt']
    shutil.rmtree(views / 'local/fonts')
    publish(views)
    assert not (views / 'local').exists()

    # A folder Vizzer did not make is left alone.
    (views / 'local').mkdir()
    (views / 'local/mine.txt').write_text('keep')
    private_theme()
    assert 'not created by vizzer' in ' '.join(publish(views))
    assert [path.name for path in (views / 'local').iterdir()] == ['mine.txt']


def test_font_install_reads_css_or_file_names_and_refuses_unsafe_input(tmp_path, capsys):
    home = Path(os.environ['VIZZER_HOME'])
    home.mkdir(parents=True, exist_ok=True)
    (home / '.gitignore').write_text('.DS_Store\n')  # someone's own rules stay
    assert install_fonts(font_folder(tmp_path / 'a')) == {'Secret Sans': 2}
    assert [(face['weight'], face['style']) for face in installed_fonts()['Secret Sans']] == [
        ('400', 'normal'), ('700', 'italic')]
    # The family name must not be read as a weight.
    plain = font_folder(tmp_path / 'Black Letter', css=False, names=(
        'BlackLetter-Regular.woff2', 'BlackLetter-ExtraBlack.woff2', 'BlackLetter-SemiBoldItalic.woff2'))
    install_fonts(plain)
    assert {face['file'].split('-')[1]: (face['weight'], face['style'])
            for face in installed_fonts()['Black Letter']} == {
        'Regular.woff2': ('400', 'normal'), 'ExtraBlack.woff2': ('950', 'normal'),
        'SemiBoldItalic.woff2': ('600', 'italic')}
    assert (home / '.gitignore').read_text() == '.DS_Store\n'
    assert (home / 'fonts/.gitignore').read_text().endswith('\n*\n')
    assert main(['fonts', 'list']) == 0
    assert 'Secret Sans (2 styles)' in capsys.readouterr().out

    outside = font_folder(tmp_path / 'b')
    (tmp_path / 'stolen.woff2').write_bytes(WOFF2)
    (outside / 'secret.css').write_text(
        "@font-face{font-family:'Other';src:url('../stolen.woff2')}")
    disguised = font_folder(tmp_path / 'c', css=False)
    (disguised / 'fonts/Secret-Regular.woff2').write_text('<script>')
    named = font_folder(tmp_path / 'd')
    (named / 'secret.css').write_text(
        "@font-face{font-family:'../../x';src:url('fonts/Secret-Regular.woff2')}")
    clash = font_folder(tmp_path / 'e', css=False)
    (clash / 'latin').mkdir()
    (clash / 'latin/Secret-Regular.woff2').write_bytes(WOFF2 + b'another file')
    for folder in (outside, disguised, named, clash, tmp_path / 'missing'):
        with pytest.raises(LocalThemeError):
            install_fonts(folder)
    assert sorted(installed_fonts()) == ['Black Letter', 'Secret Sans']
    private_theme('cyber')
    private_theme('blank', label='')
    themes, warnings = installed_themes()
    assert themes == [] and len(warnings) == 2


def test_theme_menu_offers_private_themes_and_survives_their_absence():
    shell = (SOURCES / 'shell.html').read_text()
    # boot.js reports any later load error as a failed start.
    assert shell.index('src="local/themes.js"') < shell.index('__VIZZER_BOOT_JS__')
    source = (SOURCES / 'preferences.js').read_text().split('// ---- title-bar', 1)[0]
    script = '''
const assert=require('assert');const run=(themes,stored)=>{
  const attrs={},store={'vizzer:color-mode':stored},options=[];
  const select={value:'',addEventListener(){},append(o){options.push(o);}};
  const document={createElement:()=>({}),getElementById:()=>select,
    documentElement:{setAttribute(k,v){attrs[k]=v},removeAttribute(k){delete attrs[k]}}};
  const localStorage={getItem:k=>store[k],setItem(k,v){store[k]=v}};const recolor=()=>{};
  globalThis.VIZZER_LOCAL_THEMES=themes;
''' + source + '''
  return {theme:attrs['data-theme'],options:options.map(o=>[o.value,o.textContent]),value:select.value};
};
assert.deepEqual(run([{id:'studio',label:'Studio'}],'studio'),
  {theme:'studio',options:[['studio','Studio']],value:'studio'});
assert.deepEqual(run(undefined,'studio'),{theme:undefined,options:[],value:'system'});
'''
    subprocess.run([shutil.which('node'), '-e', script], capture_output=True, text=True,
                   check=True, timeout=5)
