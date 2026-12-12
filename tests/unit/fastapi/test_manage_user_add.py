"""
`bin/manage.py user add` gives a new user access to documents through the default project.

@testCovers bin/manage.py
@testCovers config/projects.json
"""

import json
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

PROJECT_ROOT = Path(__file__).resolve().parents[3]


class TestManageUserAdd(unittest.TestCase):
    """Run `manage.py user add` against a db directory seeded from `config/`, as the Docker entrypoint does."""

    def setUp(self) -> None:
        self.db_dir = Path(tempfile.mkdtemp())
        for config_file in (PROJECT_ROOT / 'config').glob('*.json'):
            shutil.copy(config_file, self.db_dir / config_file.name)

    def tearDown(self) -> None:
        shutil.rmtree(self.db_dir, ignore_errors=True)

    def _manage(self, *args: str) -> str:
        result = subprocess.run(
            [sys.executable, str(PROJECT_ROOT / 'bin' / 'manage.py'), '--db-path', str(self.db_dir), *args],
            capture_output=True, text=True, cwd=PROJECT_ROOT, timeout=60,
        )
        self.assertEqual(result.returncode, 0, result.stderr)
        return result.stdout

    def _load(self, name: str) -> list[dict[str, object]]:
        return json.loads((self.db_dir / f'{name}.json').read_text())

    def test_demo_user_gets_roles_and_default_project(self) -> None:
        """The demo user of the Docker image can annotate and review the documents of the `default` collection."""
        self._manage('user', 'add', 'demo', '--password', 'demo', '--fullname', 'Demo User',
                     '--roles', 'user,annotator,reviewer', '--email', 'demo@localhost')

        demo = next(u for u in self._load('users') if u['username'] == 'demo')
        self.assertEqual(demo['roles'], ['user', 'annotator', 'reviewer'])

        default_project = next(p for p in self._load('projects') if p['id'] == 'default')
        self.assertIn('demo', default_project['members'])
        self.assertIn('default', default_project['collections'])
        self.assertIn('_inbox', default_project['collections'])

    def test_no_project_without_default_project_setting(self) -> None:
        """With `rbac.default-project` empty, the new user joins no project."""
        self._manage('config', 'set', 'rbac.default-project', '""')
        self._manage('user', 'add', 'alice', '--password', 'secret')

        self.assertFalse(any('alice' in p.get('members', []) for p in self._load('projects')))


if __name__ == '__main__':
    unittest.main()
