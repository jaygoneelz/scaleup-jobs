"""Daily refresh: scrape sponsor job boards, check the sponsor register, write docs/data/*.json."""
import csv, io, json, re, sys, urllib.request
from datetime import datetime, timezone, timedelta
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
import scrape

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / 'docs' / 'data'
DATA.mkdir(parents=True, exist_ok=True)
REGISTER_PAGE = 'https://www.gov.uk/government/publications/register-of-licensed-sponsors-workers'
NOW = datetime.now(timezone.utc)
TODAY = NOW.date().isoformat()


def load(name, default):
    p = DATA / name
    return json.loads(p.read_text()) if p.exists() else default


def city_group(city):
    c = city.lower()
    if ';' in city:
        return 'Multiple / Remote (UK)'
    if 'london' in c:
        return 'London'
    if 'remote' in c or c in ('united kingdom', 'uk', ''):
        return 'Remote (UK)'
    return city.split(',')[0].strip()


def norm(s):
    return re.sub(r'[^a-z0-9]', '', s.lower())


def check_register():
    """Return (register_date, set of Scale-up sponsor names) from the latest GOV.UK register CSV."""
    page = scrape.fetch(REGISTER_PAGE, 'text/html')
    link = re.search(r'https://assets\.publishing\.service\.gov\.uk/[^"]+\.csv', page)
    if not link:
        raise RuntimeError('register CSV link not found')
    url = link.group(0)
    date = (re.search(r'(\d{4}-\d{2}-\d{2})', url) or [None, ''])[1]
    text = scrape.fetch(url, 'text/csv')
    rows = csv.DictReader(io.StringIO(text.lstrip('﻿')))
    names = {}
    for r in rows:
        if 'scale' in (r.get('Route') or '').lower():
            names[r['Organisation Name'].strip()] = (r.get('Town/City') or '').strip()
    return date, url, names


def main():
    prev_jobs = {j['Job ID']: j for j in load('jobs.json', [])}
    first_run = not prev_jobs
    rows, status = scrape.run()
    failed = {s['Employer'] for s in status if s['Status'] != 'ok'}

    # keep last known roles for sources that failed this run
    cutoff = (NOW - timedelta(days=14)).date().isoformat()
    for j in prev_jobs.values():
        if j['Employer'] in failed and j['Job ID'] not in {r['Job ID'] for r in rows}:
            if (j.get('Last Seen') or TODAY) >= cutoff:
                rows.append(dict(j, Stale=True, **{'Last Seen': j.get('Last Seen') or TODAY}))

    out = []
    for r in rows:
        if not r.get('City', '').strip() and r['Employer'] == 'Community Fibre Limited':
            r['City'] = 'London'
        r['City Group'] = city_group(r.get('City', ''))
        p = prev_jobs.get(r['Job ID'])
        r['First Seen'] = p.get('First Seen', '') if p else ('' if first_run else TODAY)
        if not r.get('Stale'):
            r['Stale'] = False
            r['Last Seen'] = TODAY
        out.append(r)
    seen = {r['Job ID'] for r in out}
    closed = [j for jid, j in prev_jobs.items() if jid not in seen]

    # sponsors: mapped base list plus anything new on the register
    base = list(csv.DictReader(open(Path(__file__).parent / 'sponsors_base.csv')))
    counts = {s['Employer']: s for s in status}
    reg_date, reg_url, reg_err = '', '', ''
    try:
        reg_date, reg_url, reg_names = check_register()
    except Exception as e:
        reg_names, reg_err = None, str(e)[:120]
    known = {norm(b['Sponsor']) for b in base}
    sponsors = []
    for b in base:
        s = counts.get(b['Sponsor'])
        b['UK jobs'] = s['UK jobs'] if s else 0
        if s:
            b['Notes'] = 'Scraped' if s['Status'] == 'ok' else f"Last run failed ({s['Status'][:60]}); showing last known roles"
        if reg_names is not None and b['Sponsor'] not in reg_names and norm(b['Sponsor']) not in {norm(n) for n in reg_names}:
            b['Notes'] = 'No longer on the Scale-up register. ' + b['Notes']
        sponsors.append(b)
    if reg_names:
        for n, town in sorted(reg_names.items()):
            if norm(n) not in known:
                sponsors.append({'Sponsor': n, 'Town/City': town, 'Rating': 'Worker (A rating)', 'Route': 'Scale-up',
                                 'Sector': 'Unknown', 'In scope': 'New', 'ATS': 'Not mapped', 'Careers URL': '',
                                 'Notes': 'New on the register: careers page not mapped yet', 'UK jobs': 0})

    meta = {
        'updated_at': NOW.isoformat(timespec='minutes'),
        'register_date': reg_date, 'register_url': reg_url, 'register_error': reg_err,
        'roles': len(out), 'new_today': sum(1 for r in out if r['First Seen'] == TODAY),
        'closed_since_last_run': len(closed),
        'sources_ok': len(status) - len(failed), 'sources_failed': sorted(failed),
    }
    (DATA / 'jobs.json').write_text(json.dumps(out, ensure_ascii=False, indent=0))
    (DATA / 'sponsors.json').write_text(json.dumps(sponsors, ensure_ascii=False, indent=0))
    (DATA / 'meta.json').write_text(json.dumps(meta, indent=1))
    print(json.dumps(meta, indent=1))


if __name__ == '__main__':
    main()
