"""Record one successful Busuanzi reading per Beijing date for the More page.

Busuanzi only reports cumulative totals. A successful reading is itself counted,
so the chart subtracts cumulative confirmed reads. Never backfill a missed day
with today's counters.
"""

import argparse
import http.client
import json
import re
import time
import urllib.error
import urllib.request
from datetime import datetime, timedelta, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
STORE = ROOT / 'assets' / 'stats' / 'busuanzi-daily.json'
API = 'https://busuanzi.ibruce.info/busuanzi?jsonpCallback=BusuanziCallback_snapshot'
# A path that is not a real page, so the reading never inflates a page's own count.
REFERER = 'https://fanzhang-lab-shou.github.io/OFEL/__visit-snapshot__/'
BEIJING = timezone(timedelta(hours=8))
RETRY_DELAYS = (5, 15)


class TemporaryOutage(Exception):
    """The service did not respond after bounded retries."""


def parse_totals(body):
    match = re.search(r'\bBusuanziCallback_snapshot\s*\(\s*(\{.*?\})\s*\)', body, re.S)
    if not match:
        raise ValueError('Unexpected Busuanzi response format')
    data = json.loads(match.group(1))
    pv, uv = data.get('site_pv'), data.get('site_uv')
    if type(pv) is not int or type(uv) is not int or not 0 <= uv <= pv <= 2**53 - 1:
        raise ValueError('Invalid Busuanzi totals')
    return pv, uv


def read_totals():
    request = urllib.request.Request(API, headers={'Referer': REFERER, 'User-Agent': 'Mozilla/5.0 (OFEL visit snapshot)'})
    for attempt in range(len(RETRY_DELAYS) + 1):
        try:
            with urllib.request.urlopen(request, timeout=30) as response:
                return parse_totals(response.read().decode('utf-8'))
        except (OSError, http.client.HTTPException) as exc:
            # HTTPError also inherits OSError. Don't retry bad URLs or denied requests.
            if isinstance(exc, urllib.error.HTTPError) and exc.code not in (408, 429) and not 500 <= exc.code < 600:
                raise
            if attempt == len(RETRY_DELAYS):
                raise TemporaryOutage(f'Busuanzi unavailable after {attempt + 1} attempts: {exc}') from exc
            delay = RETRY_DELAYS[attempt]
            print(f'Busuanzi attempt {attempt + 1} failed ({exc}). Retrying in {delay}s.', flush=True)
            time.sleep(delay)


def beijing_day(now):
    return now.astimezone(BEIJING).date().isoformat()


def record(store_path, expected_date=None):
    store = json.loads(store_path.read_text()) if store_path.exists() else {
        'source': 'busuanzi', 'timezone': 'Asia/Shanghai', 'snapshots': []}
    snapshots = store['snapshots']
    previous = snapshots[-1] if snapshots else None
    today = beijing_day(datetime.now(timezone.utc))
    if any(entry['date'] == (expected_date or today) for entry in snapshots):
        print(f'Snapshot for {expected_date or today} already recorded. Nothing to do.')
        return
    if expected_date and expected_date != today:
        raise ValueError('Only the current Beijing date can be sampled')
    if previous and previous['date'] > today:
        raise ValueError('Snapshot history is ahead of the current Beijing date')
    pv, uv = read_totals()
    # A delayed request or a retry can cross midnight. Record the actual response time.
    now = datetime.now(timezone.utc)
    day = beijing_day(now)
    if previous and (pv <= previous['site_pv'] or uv < previous['site_uv']):
        raise ValueError('Busuanzi totals are stale or decreased. Check the counter before continuing.')
    reads = (previous['reads'] if previous else 0) + 1
    snapshots.append({'date': day, 'site_pv': pv, 'site_uv': uv, 'reads': reads,
                      'at': now.isoformat(timespec='seconds').replace('+00:00', 'Z')})
    store_path.parent.mkdir(parents=True, exist_ok=True)
    temp = store_path.with_suffix('.tmp')
    temp.write_text(json.dumps(store, indent=1) + '\n')
    temp.replace(store_path)
    print(f'Recorded {day}: site_pv={pv}, site_uv={uv}, reads={reads}.')


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument('--date', help='Expected Beijing date (YYYY-MM-DD). Cannot backfill past totals.')
    parser.add_argument('--defer-on-outage', action='store_true', help='Warn if a later scheduled run can retry today.')
    args = parser.parse_args()
    try:
        record(STORE, args.date)
    except TemporaryOutage as exc:
        if not args.defer_on_outage:
            raise SystemExit(str(exc)) from exc
        print(f'::warning::{exc}. No data written. A later scheduled run can retry.')
    except (ValueError, urllib.error.HTTPError) as exc:
        raise SystemExit(f'Snapshot rejected: {exc}') from exc


if __name__ == '__main__':
    main()
