"""Filesystem-only deployment checks. Never touches the installed extension."""
import importlib.util
import json
import os
from pathlib import Path
import tempfile
import unittest
from unittest import mock

SPEC = importlib.util.spec_from_file_location('deploy_extension', Path(__file__).with_name('deploy_extension.py'))
DEPLOY = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(DEPLOY)


class DeployTests(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory(prefix='reading-deploy-test-')
        # macOS /var is a symlink; use the physical directory for the safety guard.
        self.project = Path(self.temporary.name).resolve()
        self.source, self.destination = self.project / 'source', self.project / 'installed'
        self.source.mkdir()
        self.destination.mkdir()
        old = {'name': '本地阅读词注', 'version': '1.0.0'}
        new = {'name': '本地阅读词注', 'version': '1.0.1'}
        (self.source / 'manifest.json').write_text(json.dumps(new))
        (self.destination / 'manifest.json').write_text(json.dumps(old))
        (self.source / 'worker.js').write_text('new source')
        (self.destination / 'worker.js').write_text('old source')

    def tearDown(self):
        self.temporary.cleanup()

    def run_deploy(self):
        return DEPLOY.deploy(self.source, self.destination, self.project)

    def test_publish_only_after_assets_match(self):
        publish = DEPLOY.publish_marker
        def checked(destination, version):
            for file in self.source.iterdir():
                self.assertEqual(file.read_bytes(), (destination / file.name).read_bytes())
            return publish(destination, version)
        with mock.patch.object(DEPLOY, 'publish_marker', side_effect=checked):
            result = self.run_deploy()
        self.assertTrue(result['allFilesMatch'])
        self.assertTrue(result['reloadMarkerPublished'])
        self.assertFalse(result['chromeReloaded'])
        marker = json.loads((self.destination / DEPLOY.MARKER).read_text())
        self.assertEqual(set(marker), {'schema', 'revision', 'version', 'publishedAt'})
        self.assertEqual(len(marker['revision']), 32)
        self.assertEqual(marker['version'], '1.0.1')

    def test_noop_keeps_revision_and_original_receipt(self):
        first = self.run_deploy()
        original = (self.project / 'logs/deployment-1.0.1.json').read_bytes()
        second = self.run_deploy()
        self.assertFalse(second['reloadMarkerPublished'])
        self.assertEqual(first['reloadRevision'], second['reloadRevision'])
        self.assertEqual((self.project / 'logs/deployment-1.0.1.json').read_bytes(), original)
        self.assertNotEqual(first['receiptPath'], second['receiptPath'])

    def test_failure_does_not_publish_marker(self):
        old = b'{"schema":1,"revision":"previous"}'
        (self.destination / DEPLOY.MARKER).write_bytes(old)
        with mock.patch.object(DEPLOY, 'atomic_copy', side_effect=OSError('synthetic copy failure')):
            with self.assertRaises(OSError):
                self.run_deploy()
        self.assertEqual((self.destination / DEPLOY.MARKER).read_bytes(), old)

    def test_explicit_reload_publishes_same_version_without_asset_changes(self):
        first = self.run_deploy()
        second = DEPLOY.deploy(self.source, self.destination, self.project, request_reload=True)
        self.assertTrue(second['allFilesMatch'])
        self.assertTrue(second['reloadMarkerPublished'])
        self.assertEqual(second['changedFiles'], 0)
        self.assertNotEqual(first['reloadRevision'], second['reloadRevision'])

    def test_verification_failure_does_not_publish(self):
        original = DEPLOY.digest
        calls = {'n': 0}
        def changed_digest(path):
            calls['n'] += 1
            # Source bytes are hashed through payload_digest; digest() now sees only installed files.
            if calls['n'] > 2 and path == self.destination / 'worker.js':
                return 'synthetic mismatch'
            return original(path)
        with mock.patch.object(DEPLOY, 'digest', side_effect=changed_digest):
            with self.assertRaises(RuntimeError):
                self.run_deploy()
        self.assertFalse((self.destination / DEPLOY.MARKER).exists())

    def test_private_default_hosts_are_granted_only_in_the_installed_manifest(self):
        tracked = (self.source / 'manifest.json').read_text()
        (self.source / 'connection.local.json').write_text(json.dumps({
            'endpoint': 'https://gloss.example.invalid:8443', 'apiKey': 'synthetic',
            'reader': {'endpoint': 'https://cards.example.invalid/v1/chat/completions', 'apiKey': 'synthetic'}}))
        result = self.run_deploy()
        self.assertTrue(result['allFilesMatch'])
        installed = json.loads((self.destination / 'manifest.json').read_text())
        self.assertEqual(installed['host_permissions'], ['https://gloss.example.invalid:8443/*', 'https://cards.example.invalid/*'])
        self.assertEqual((self.source / 'manifest.json').read_text(), tracked)
        self.assertEqual(self.run_deploy()['changedFiles'], 0)

    def test_private_modes_and_marker_contains_no_secret(self):
        secret = 'synthetic-only-no-real-token'
        (self.source / 'connection.local.json').write_text(json.dumps({'apiKey': secret}))
        (self.destination / 'connection.local.json').write_text('old synthetic secret')
        result = self.run_deploy()
        backup = Path(result['backupOfChangedFiles'])
        self.assertEqual((self.destination / 'connection.local.json').stat().st_mode & 0o777, 0o600)
        self.assertEqual((backup / 'connection.local.json').stat().st_mode & 0o777, 0o600)
        self.assertEqual(backup.stat().st_mode & 0o777, 0o700)
        self.assertNotIn(secret, (self.destination / DEPLOY.MARKER).read_text())
        self.assertNotIn(secret, json.dumps(result))

    def test_reject_source_and_destination_symlinks(self):
        (self.source / 'bad').symlink_to(self.source / 'worker.js')
        with self.assertRaises(RuntimeError): self.run_deploy()
        (self.source / 'bad').unlink()
        (self.destination / DEPLOY.MARKER).symlink_to(self.destination / 'worker.js')
        with self.assertRaises(RuntimeError): self.run_deploy()


if __name__ == '__main__':
    unittest.main()
