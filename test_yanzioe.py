import os, subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parent
html_path = str(ROOT / 'test_yanzioe_e2e.html')
file_url = f'file:///{html_path.replace(chr(92), "/")}'

chrome_paths = [
    r'C:\Program Files\Google\Chrome\Application\chrome.exe',
    r'C:\Program Files (x86)\Google\Chrome\Application\chrome.exe',
    os.path.expandvars(r'%LOCALAPPDATA%\Google\Chrome\Application\chrome.exe')
]

chrome = None
for p in chrome_paths:
    if os.path.isfile(p):
        chrome = p
        break

if not chrome:
    print("[ERROR] Chrome binary not found!")
    exit(1)

print("Running YANZIOE E2E Suite (Dev + Obfuscated Release) via headless Chrome...")

def run_suite(target_url, label):
    cmd = [
        chrome,
        '--headless=new',
        '--disable-gpu',
        '--no-sandbox',
        '--virtual-time-budget=25000',
        '--dump-dom',
        target_url
    ]
    res = subprocess.run(cmd, capture_output=True, text=True, timeout=45, encoding='utf-8', errors='ignore')
    output = res.stdout
    if '<title>YANZIOE_E2E_PASSED</title>' in output and '<span class="fail">[FAIL]' not in output:
        print(f"✅ TEST SUCCESS [{label}]: YANZIOE E2E suite PASSED!")
        for line in output.splitlines():
            if '<span class="pass">[PASS]' in line or 'STATUS: YANZIOE_E2E' in line:
                clean = line.replace('<div id="log">', '').replace('<span class="pass">', '').replace('</span>', '').replace('</div>', '').strip()
                print(clean)
        return True
    print(f"❌ TEST FAILED [{label}] or incomplete!")
    for line in output.splitlines():
        if '<span class="pass">[PASS]' in line or '<span class="fail">[FAIL]' in line or 'STATUS: YANZIOE_E2E' in line:
            clean = line.replace('<span class="pass">', '').replace('<span class="fail">', '').replace('</span>', '').strip()
            print(clean)
    return False

if not run_suite(file_url, 'YANZIOE.js'):
    exit(1)

ver = (ROOT / 'VERSION.txt').read_text(encoding='utf-8').strip()
obf_candidates = [
    ROOT.parent / f'YANZIOE_v{ver}_CoKey' / 'yanzioeCoKey.js',
    ROOT / 'yanzioeKoKey.js'
]
obf_js = next((str(p) for p in obf_candidates if p.is_file()), None)
if obf_js:
    obf_html = str(ROOT / '_tmp_obf_e2e.html')
    try:
        raw_html = (ROOT / 'test_yanzioe_e2e.html').read_text(encoding='utf-8')
        obf_url = f'file:///{obf_js.replace(chr(92), "/")}'
        Path(obf_html).write_text(raw_html.replace('src="YANZIOE.js"', f'src="{obf_url}"'), encoding='utf-8')
        ok_obf = run_suite(f'file:///{obf_html.replace(chr(92), "/")}', f'Obfuscated release v{ver}')
        if not ok_obf:
            exit(1)
    finally:
        if os.path.exists(obf_html):
            os.remove(obf_html)
