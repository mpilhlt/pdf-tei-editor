"""
Unit tests for config_utils.py

Self-contained tests that can be run independently.

@testCovers fastapi_app/lib/utils/config_utils.py
"""

import os
import tempfile
import unittest
from pathlib import Path
from unittest import mock

import sys
sys.path.insert(0, str(Path(__file__).parent.parent.parent.parent))

from fastapi_app.lib.secrets.encryption import ENCRYPTION_KEY_ENV_VAR, reset_fernet_cache
from fastapi_app.lib.utils.config_utils import Config, get_config_metadata, validate_config_format


class TestConfigUtils(unittest.TestCase):
    """Test configuration utilities using high-level Config API."""

    def setUp(self):
        """Create temporary directory and Config instance for each test."""
        self.temp_dir = tempfile.TemporaryDirectory()
        self.db_dir = Path(self.temp_dir.name)
        self.config = Config(self.db_dir)
        # Masked values are encrypted with a key file in the temporary directory, not the developer's key
        env = mock.patch.dict(os.environ)
        env.start()
        self.addCleanup(env.stop)
        os.environ.pop(ENCRYPTION_KEY_ENV_VAR, None)
        reset_fernet_cache()

    def tearDown(self):
        """Clean up temporary directory."""
        self.temp_dir.cleanup()

    def test_load_creates_empty(self):
        """Test that load creates empty config if not exists."""
        config_data = self.config.load()
        self.assertEqual(config_data, {})
        self.assertTrue((self.db_dir / 'config.json').exists())

    def test_get_default(self):
        """Test getting config value with default."""
        value = self.config.get('nonexistent', default='default_value')
        self.assertEqual(value, 'default_value')

    def test_set_and_get(self):
        """Test setting and getting a config value."""
        success, msg = self.config.set('test.key', 'test_value')
        self.assertTrue(success)
        self.assertIn('test.key', msg)

        value = self.config.get('test.key')
        self.assertEqual(value, 'test_value')

    def test_set_creates_type(self):
        """Test that setting a value auto-creates type metadata."""
        self.config.set('number.value', 42)

        config_data = self.config.load()
        self.assertEqual(config_data['number.value'], 42)
        self.assertEqual(config_data['number.value.type'], 'number')

    def test_set_validates_type(self):
        """Test type validation when type constraint exists."""
        # Set type constraint
        self.config.set('typed.value.type', 'string')

        # Valid: string value
        success, msg = self.config.set('typed.value', 'hello')
        self.assertTrue(success)

        # Invalid: number value with string type constraint
        success, msg = self.config.set('typed.value', 123)
        self.assertFalse(success)
        self.assertIn('validation', msg.lower())

    def test_set_validates_values_constraint(self):
        """Test values constraint validation."""
        # Set allowed values
        self.config.set('mode.values', ['dev', 'prod', 'test'])

        # Valid value
        success, msg = self.config.set('mode', 'dev')
        self.assertTrue(success)

        # Invalid value
        success, msg = self.config.set('mode', 'staging')
        self.assertFalse(success)
        self.assertIn('validation', msg.lower())

    def test_validate_config_format_regex_list(self):
        """regex-list accepts comma-separated patterns, quoted or not; rejects broken quoting, empty items and bad regexes."""
        for value in ('', '  ', 'flash', '^fasdf, 21asfs', '"flash"', '"flash", "^gpt-4"', '"a","b" , "c"',
                      '"a", b', '"a{1,3}", flash', '""'):
            self.assertIsNone(validate_config_format('regex-list', value), repr(value))
        for value in ('".fasdf', '"a" "b"', 'a"b"', '"a",', 'a,,b', ',a', '"(unclosed"', '[', 'a{1,3}x, (', 42, None):
            self.assertIsNotNone(validate_config_format('regex-list', value), repr(value))
        self.assertIsNotNone(validate_config_format('no-such-format', 'x'))

    def test_set_validates_declared_format(self):
        """A key with a .format entry rejects values that do not match it."""
        success, _ = self.config.set('filter.include', '', value_format='regex-list')
        self.assertTrue(success)
        self.assertEqual(self.config.load()['filter.include.format'], 'regex-list')
        self.assertEqual(get_config_metadata('filter.include', self.db_dir)['format'], 'regex-list')

        success, _ = self.config.set('filter.include', '"flash", "pro"')
        self.assertTrue(success)
        success, msg = self.config.set('filter.include', '".fasdf')
        self.assertFalse(success)
        self.assertIn('quote', msg)
        self.assertEqual(self.config.get('filter.include'), '"flash", "pro"')

    def test_format_key_validation(self):
        """A .format entry must name a known format."""
        success, _ = self.config.set('x.format', 'regex-list')
        self.assertTrue(success)
        success, _ = self.config.set('x.format', 'no-such-format')
        self.assertFalse(success)

    def test_delete_with_metadata_removes_format(self):
        self.config.set('plugin.x.filter', '"a"', value_format='regex-list')
        self.config.delete('plugin.x.filter', with_metadata=True)
        self.assertNotIn('plugin.x.filter.format', self.config.load())

    def test_delete(self):
        """Test deleting a config value."""
        self.config.set('delete.me', 'value')

        success, msg = self.config.delete('delete.me')
        self.assertTrue(success)
        self.assertIn('delete.me', msg)

        value = self.config.get('delete.me')
        self.assertIsNone(value)

    def test_delete_with_metadata(self):
        """Deleting with metadata removes type, values and description, but keeps the masked flag."""
        self.config.set('plugin.x.mode', 'a', allowed_values=['a', 'b'], description='Mode', masked=True)
        self.config.set('plugin.x.other', 'kept')

        success, _ = self.config.delete('plugin.x.mode', with_metadata=True)
        self.assertTrue(success)

        data = self.config.load()
        for key in ('plugin.x.mode', 'plugin.x.mode.type', 'plugin.x.mode.values', 'plugin.x.mode.description'):
            self.assertNotIn(key, data)
        self.assertTrue(data['plugin.x.mode.masked'])
        self.assertEqual(data['plugin.x.other'], 'kept')

        # A key can be registered again with a different type
        success, _ = self.config.set('plugin.x.mode', 1)
        self.assertTrue(success)

    def test_delete_without_metadata_keeps_it(self):
        """By default, only the value is deleted."""
        self.config.set('delete.me', 'value', description='Desc')
        self.config.delete('delete.me')
        data = self.config.load()
        self.assertNotIn('delete.me', data)
        self.assertEqual(data['delete.me.description'], 'Desc')

    def test_delete_nonexistent_key(self):
        """Test deleting a key that doesn't exist."""
        success, msg = self.config.delete('nonexistent')
        self.assertFalse(success)
        self.assertIn('not found', msg.lower())

    def test_values_key_validation(self):
        """Test that .values keys must be arrays."""
        success, msg = self.config.set('key.values', ['a', 'b'])
        self.assertTrue(success)

        success, msg = self.config.set('key.values', 'not-an-array')
        self.assertFalse(success)
        self.assertIn('array', msg.lower())

    def test_type_key_validation(self):
        """Test that .type keys must be valid JSON types."""
        success, msg = self.config.set('key.type', 'string')
        self.assertTrue(success)

        success, msg = self.config.set('key.type', 'invalid_type')
        self.assertFalse(success)
        self.assertIn('must be one of', msg.lower())

    @unittest.skipIf(sys.platform == 'win32', 'File locking with concurrent writes is unreliable on Windows')
    def test_concurrent_writes(self):
        """Test that file locking handles concurrent writes."""
        import threading
        import time

        results = []

        def write_value(key, value):
            config = Config(self.db_dir)
            success, msg = config.set(key, value)
            results.append((key, success))

        # Start multiple threads writing different keys
        threads = []
        for i in range(10):
            t = threading.Thread(target=write_value, args=(f'key{i}', f'value{i}'))
            threads.append(t)
            t.start()

        # Wait for all threads
        for t in threads:
            t.join()

        # All writes should succeed
        self.assertEqual(len(results), 10)
        for key, success in results:
            self.assertTrue(success, f"Write failed for {key}")

        # Verify all values are present with retry logic for file system delays
        max_retries = 5
        retry_delay = 0.1
        for attempt in range(max_retries):
            config_data = self.config.load()
            missing_keys = [f'key{i}' for i in range(10) if f'key{i}' not in config_data]

            if not missing_keys:
                # All keys present, verify values
                for i in range(10):
                    self.assertEqual(config_data[f'key{i}'], f'value{i}')
                break
            elif attempt < max_retries - 1:
                # Keys still missing, wait and retry
                time.sleep(retry_delay)
                retry_delay *= 2  # Exponential backoff
            else:
                # Final attempt failed
                self.fail(f"Keys {missing_keys} not found after {max_retries} retries. "
                         f"Config keys: {list(config_data.keys())}")

    def test_dot_notation_keys(self):
        """Test that dot notation keys work correctly."""
        self.config.set('session.timeout', 3600)
        self.config.set('session.cookie.name', 'sessionId')

        self.assertEqual(self.config.get('session.timeout'), 3600)
        self.assertEqual(self.config.get('session.cookie.name'), 'sessionId')

    def test_set_with_description(self):
        """Test that set() saves a description metadata key."""
        success, msg = self.config.set('some.key', 'value', description='What this key controls')
        self.assertTrue(success)
        config_data = self.config.load()
        self.assertEqual(config_data['some.key.description'], 'What this key controls')

    def test_set_with_explicit_type(self):
        """Test that set() uses explicit type over inferred type."""
        success, msg = self.config.set('some.key', 42, value_type='string')
        self.assertTrue(success)
        config_data = self.config.load()
        self.assertEqual(config_data['some.key.type'], 'string')

    def test_get_metadata_returns_all(self):
        """Test get_metadata returns type, values, description."""
        self.config.set('some.key', 'foo',
                        value_type='string',
                        allowed_values=['foo', 'bar'],
                        description='A test key')
        meta = get_config_metadata('some.key', self.db_dir)
        self.assertEqual(meta['type'], 'string')
        self.assertEqual(meta['values'], ['foo', 'bar'])
        self.assertEqual(meta['description'], 'A test key')
        # Also verify the Config class method delegates correctly
        self.assertEqual(self.config.get_metadata('some.key'), meta)

    def test_set_values_via_parameter(self):
        """Test that allowed_values parameter writes the .values key."""
        success, _ = self.config.set('some.key', 'foo', allowed_values=['foo', 'bar'])
        self.assertTrue(success)
        config_data = self.config.load()
        self.assertEqual(config_data['some.key.values'], ['foo', 'bar'])

    def test_set_with_allowed_values_validates_value(self):
        """Test that set() rejects values not in allowed_values even on first set."""
        success, msg = self.config.set('some.key', 'bad_value', allowed_values=['foo', 'bar'])
        self.assertFalse(success)
        self.assertIn('not in allowed values', msg)

    def test_set_with_explicit_type_overwrites_existing(self):
        """Test that explicit value_type overwrites an already-stored type."""
        self.config.set('some.key', 42)  # infers 'number'
        config_data = self.config.load()
        self.assertEqual(config_data['some.key.type'], 'number')
        self.config.set('some.key', 42, value_type='string')
        config_data = self.config.load()
        self.assertEqual(config_data['some.key.type'], 'string')


class TestAnnotationRulesCacheDir(unittest.TestCase):
    """Test Settings.annotation_rules_cache_dir."""

    def test_derived_from_data_root(self):
        from fastapi_app.config import Settings
        settings = Settings(DATA_ROOT="/tmp/test-data-root")
        self.assertEqual(
            str(settings.annotation_rules_cache_dir),
            "/tmp/test-data-root/annotation-rules/cache",
        )


if __name__ == '__main__':
    unittest.main()
