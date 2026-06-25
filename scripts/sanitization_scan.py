#!/usr/bin/env python3
from pathlib import Path
import re
ROOT = Path(__file__).resolve().parents[1]
TEXT = {'.ts','.tsx','.js','.jsx','.mjs','.cjs','.json','.md','.html','.css','.yml','.yaml','.prisma','.sql','.ps1','.txt','.h','.hpp','.cpp','.c','.cmake','.toml','.env','.example'}
TERMS = [('legacy org abbreviation','N'+'JU'),('legacy Chinese name part 1','南'+'京'),('legacy Chinese name part 2','大'+'学'),('legacy aircraft prefix','B-'+'N'+'JU'),('legacy project name','FS'+'Club'),('legacy lower project name','fs'+'club'),('legacy wording','无'+'人'+'机'),('known old callsign suffix','61'+'36'),('known old email domain','leg'+'islator'+'.com')]
IGNORE_DIRS={'.git','node_modules','dist','build','.vite','.vite-temp'}
findings=[]
for p in ROOT.rglob('*'):
    rel=p.relative_to(ROOT).as_posix()
    if any(part in IGNORE_DIRS for part in p.parts) or p.name=='sanitization_scan.py' or p.is_dir(): continue
    if p.suffix.lower() in {'.png','.jpg','.jpeg','.webp','.gif','.ico','.pdf','.zip'}: continue
    if p.suffix.lower() not in TEXT and p.name not in {'.gitignore','.env.example'}: continue
    if p.stat().st_size > 2_000_000: continue
    s=p.read_text(encoding='utf-8', errors='ignore')
    for label, term in TERMS:
        if term in s:
            line=next((i for i,x in enumerate(s.splitlines(),1) if term in x),0)
            findings.append((rel,line,label))
    if rel.endswith('/.env') or rel == '.env':
        findings.append((rel, 0, 'committed env file'))
    # Only scan environment/config files for direct secret assignments; source code contains many harmless token/password variable names.
    if p.suffix.lower() in {'.env', '.local', '.yml', '.yaml'} and '.env.example' not in rel:
        for i, line in enumerate(s.splitlines(), 1):
            if re.search(r'(APP_KEY|SECRET|TOKEN|PASSWORD)\s*=\s*[^\s#]+', line, re.I):
                findings.append((rel, i, 'possible secret assignment'))
if findings:
    print('Potential findings:')
    for rel,line,label in findings[:200]: print(f'- {rel}:{line} [{label}]')
    raise SystemExit(1)
print('No obvious legacy organization markers or committed secret patterns found.')
