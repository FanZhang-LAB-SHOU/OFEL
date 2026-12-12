"""Exercise the daily job offline. No requests to the real counter."""

import importlib.util
import io
import json
import tempfile
import unittest
from datetime import datetime, timezone
from pathlib import Path
from unittest.mock import patch
from urllib.error import HTTPError, URLError

spec = importlib.util.spec_from_file_location('sampler', Path(__file__).with_name('snapshot-busuanzi.py'))
sampler = importlib.util.module_from_spec(spec)
spec.loader.exec_module(sampler)


def response(pv=110, uv=42):
    payload = json.dumps({'site_pv': pv, 'site_uv': uv})
    return io.BytesIO(f'try{{BusuanziCallback_snapshot(\n{payload}\n);}}catch(e){{}}'.encode())


def http_error(code):
    return HTTPError(sampler.API, code, 'test', {}, None)


class SnapshotTests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.path = Path(folder.name) / 'busuanzi-daily.json'
        self.path.write_text(json.dumps({'source': 'busuanzi', 'timezone': 'Asia/Shanghai', 'snapshots': [
            {'date': '2026-12-09', 'site_pv': 100, 'site_uv': 40, 'reads': 1, 'at': '2026-12-08T16:02:00Z'}
        ]}))
        self.original = self.path.read_bytes()
        self.request = self.enterContext(patch.object(sampler.urllib.request, 'urlopen'))
        self.sleep = self.enterContext(patch.object(sampler.time, 'sleep'))
        self.clock = self.enterContext(patch.object(sampler, 'datetime'))
        self.clock.now.return_value = datetime(2026, 12, 10, 16, 7, tzinfo=timezone.utc)
        self.enterContext(patch.object(sampler, 'STORE', self.path))

    def test_transient_errors_then_success_and_duplicate_run(self):
        self.request.side_effect = [http_error(502), TimeoutError('read timed out'), response()]
        sampler.record(self.path)
        self.assertEqual(self.sleep.call_count, 2)
        entries = json.loads(self.path.read_text())['snapshots']
        self.assertEqual(len(entries), 2)
        self.assertEqual(entries[-1], {'date': '2026-12-11', 'site_pv': 110, 'site_uv': 42, 'reads': 2,
                                       'at': '2026-12-10T16:07:00Z'})
        sampler.record(self.path)
        self.assertEqual(self.request.call_count, 3)
        self.assertEqual(json.loads(self.path.read_text())['snapshots'], entries)

    def test_exhausted_retries_warn_only_for_early_runs(self):
        for defer in (True, False):
            self.request.reset_mock()
            self.request.side_effect = URLError('service offline')
            with patch('sys.argv', ['snapshot'] + (['--defer-on-outage'] if defer else [])):
                if defer:
                    with patch('sys.stdout', new_callable=io.StringIO) as log:
                        sampler.main()
                        self.assertIn('::warning::', log.getvalue())
                else:
                    with self.assertRaisesRegex(SystemExit, 'unavailable'):
                        sampler.main()
            self.assertEqual(self.request.call_count, 3)
            self.assertEqual(self.path.read_bytes(), self.original)

    def test_reject_invalid_results_without_modifying_history(self):
        for bad in (io.BytesIO(b'<html>error</html>'), response(True, 1), response(110, -1),
                    response(110, 130), response(98, 41), response(111, 39), response(100, 40)):
            with self.subTest(body=bad):
                self.request.return_value = bad
                with self.assertRaises(ValueError):
                    sampler.record(self.path)
                self.assertEqual(self.path.read_bytes(), self.original)
        self.sleep.assert_not_called()

    def test_non_transient_errors_are_reported_immediately(self):
        self.request.side_effect = http_error(403)
        with patch('sys.argv', ['snapshot', '--defer-on-outage']), self.assertRaisesRegex(SystemExit, '403'):
            sampler.main()
        self.assertEqual(self.path.read_bytes(), self.original)
        self.request.assert_called_once()

    def test_retries_crossing_midnight_use_actual_beijing_day(self):
        self.clock.now.side_effect = [datetime(2026, 12, 10, 15, 59, 58, tzinfo=timezone.utc),
                                      datetime(2026, 12, 10, 16, 0, 5, tzinfo=timezone.utc)]
        self.request.side_effect = [http_error(429), response()]
        sampler.record(self.path)
        self.assertEqual(json.loads(self.path.read_text())['snapshots'][-1]['date'], '2026-12-11')

    def test_no_backfill_or_future_date(self):
        for day in ['2026-12-10', '2026-12-12', 'bad']:
            with self.assertRaises(ValueError):
                sampler.record(self.path, day)
        self.request.assert_not_called()


if __name__ == '__main__':
    unittest.main()
