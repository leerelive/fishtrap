#!/usr/bin/env python3
"""Copy reviewed extension files to the existing unpacked installation.

Publishes a local marker only after all copied files pass verification.
The unpacked extension's own updater observes it and reloads when safe.
No Chrome debugging connection, browser restart, or web page refresh occurs.
"""
import datetime
import argparse
import hashlib
import json
import os
import shutil
import tempfile
import urllib.parse
import uuid
from pathlib import Path


PROJECT = Path(__file__).resolve().parent.parent
SOURCE = PROJECT / 'extension'
# The unpacked installation Chrome loads. Set READING_GLOSS_INSTALL_DIR or pass --destination.
DESTINATION = Path(os.environ['READING_GLOSS_INSTALL_DIR']).expanduser() if os.environ.get('READING_GLOSS_INSTALL_DIR') else None
MARKER = 'local-update.json'


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def private_origins(source):
    """Origins named in the untracked connection.local.json, as host-permission patterns."""
    try:
        config = json.loads((source / 'connection.local.json').read_text())
    except (OSError, ValueError):
        return []
    found = []
    for endpoint in (config.get('endpoint') or config.get('baseUrl'), (config.get('reader') or {}).get('endpoint')):
        parts = urllib.parse.urlsplit(endpoint) if isinstance(endpoint, str) else None
        if parts and parts.scheme in ('http', 'https') and parts.netloc:
            pattern = parts.scheme + '://' + parts.netloc + '/*'
            if pattern not in found:
                found.append(pattern)
    return found


def payload(path, source):
    """Bytes to install. The tracked manifest names no private server; the installed copy is granted
    the hosts of the private default connection, so those work without a permission prompt."""
    data = path.read_bytes()
    if path == source / 'manifest.json':
        extra = private_origins(source)
        manifest = json.loads(data)
        missing = [item for item in extra if item not in manifest.get('host_permissions', [])]
        if missing:
            manifest['host_permissions'] = manifest.get('host_permissions', []) + missing
            data = (json.dumps(manifest, ensure_ascii=False, indent=2) + '\n').encode()
    return data


def payload_digest(path, source):
    return hashlib.sha256(payload(path, source)).hexdigest()


def reject_symlink_ancestors(path):
    for candidate in [path] + list(path.parents):
        if candidate.is_symlink():
            raise RuntimeError('Symlink in destination path; refusing to deploy')


def atomic_copy(source, target, data=None):
    target.parent.mkdir(parents=True, exist_ok=True)
    descriptor, temporary = tempfile.mkstemp(prefix='.reading-deploy-', dir=str(target.parent))
    try:
        with os.fdopen(descriptor, 'wb') as handle:
            handle.write(source.read_bytes() if data is None else data)
            handle.flush()
            os.fsync(handle.fileno())
        shutil.copystat(str(source), temporary)
        if source.name == 'connection.local.json':
            os.chmod(temporary, 0o600)
        os.replace(temporary, str(target))
    finally:
        if os.path.exists(temporary):
            os.unlink(temporary)


def publish_marker(destination, version):
    value = {'schema': 1, 'revision': uuid.uuid4().hex, 'version': version,
             'publishedAt': datetime.datetime.now(datetime.timezone.utc).isoformat()}
    descriptor, temporary = tempfile.mkstemp(prefix='.reading-deploy-', dir=str(destination))
    try:
        with os.fdopen(descriptor, 'w') as handle:
            json.dump(value, handle, separators=(',', ':'))
            handle.write('\n')
            handle.flush()
            os.fsync(handle.fileno())
        os.chmod(temporary, 0o644)
        os.replace(temporary, str(destination / MARKER))
    finally:
        if os.path.exists(temporary):
            os.unlink(temporary)
    return value


def deploy(source=SOURCE, destination=None, project=PROJECT, request_reload=False):
    destination = destination or DESTINATION
    if destination is None:
        raise RuntimeError('No installation directory: set READING_GLOSS_INSTALL_DIR or pass --destination')
    destination = Path(destination)
    reject_symlink_ancestors(destination)
    source_manifest = json.loads((source / 'manifest.json').read_text())
    installed_manifest = json.loads((destination / 'manifest.json').read_text())
    # Names this project has used; an installed copy may still carry an older one.
    own_names = {'忘言 Fishtrap', '本地阅读词注'}
    if source_manifest.get('name') not in own_names:
        raise RuntimeError('Unexpected source manifest')
    if installed_manifest.get('name') not in own_names:
        raise RuntimeError('Unexpected destination manifest; refusing to overwrite')
    # The marker is a deployment-generated control file, not a copied asset.
    source_files = [path for path in source.rglob('*') if path.is_file() and path.relative_to(source).as_posix() != MARKER]
    if any(path.is_symlink() for path in source.rglob('*')):
        raise RuntimeError('Symlink in source; refusing to deploy')
    for path in source_files:
        reject_symlink_ancestors(destination / path.relative_to(source))
    reject_symlink_ancestors(destination / MARKER)
    modified = [path for path in source_files
                if not (destination / path.relative_to(source)).is_file()
                or payload_digest(path, source) != digest(destination / path.relative_to(source))]
    timestamp = datetime.datetime.now().strftime('%Y%m%d-%H%M%S-%f')
    backup = None
    if modified:
        backup = project / 'data' / 'installation-backups' / timestamp
        backup.mkdir(parents=True, mode=0o700)
        os.chmod(str(backup), 0o700)
        for path in modified:
            relative = path.relative_to(source)
            installed = destination / relative
            if installed.is_symlink():
                raise RuntimeError('Symlink in destination; refusing to overwrite')
            if installed.is_file():
                target = backup / relative
                target.parent.mkdir(parents=True, exist_ok=True)
                shutil.copy2(str(installed), str(target))
                if installed.name == 'connection.local.json':
                    os.chmod(str(target), 0o600)
        # Update the manifest last, after all its referenced assets exist.
        ordered = sorted(modified, key=lambda path: path.name == 'manifest.json')
        for path in ordered:
            target = destination / path.relative_to(source)
            atomic_copy(path, target, payload(path, source))
    if (destination / 'connection.local.json').exists():
        os.chmod(str(destination / 'connection.local.json'), 0o600)
    parity = [{'file': str(path.relative_to(source)),
               'same': payload_digest(path, source) == digest(destination / path.relative_to(source))}
              for path in source_files]
    if not all(item['same'] for item in parity):
        raise RuntimeError('Installed files do not match source; reload marker not published')
    try:
        marker = json.loads((destination / MARKER).read_text())
        valid_marker = (marker.get('schema') == 1 and marker.get('version') == source_manifest['version']
                        and len(marker.get('revision', '')) == 32)
    except (OSError, ValueError, TypeError):
        marker, valid_marker = None, False
    published = bool(modified or not valid_marker or request_reload)
    if published:
        marker = publish_marker(destination, source_manifest['version'])
    result = {
        'checkedAt': datetime.datetime.now().isoformat(),
        'versionOnDisk': source_manifest['version'],
        'source': str(source), 'destination': str(destination),
        'backupOfChangedFiles': str(backup) if backup else None,
        'changedFiles': len(modified), 'verifiedFiles': len(parity),
        'allFilesMatch': all(item['same'] for item in parity),
        'chromeReloaded': False,
        'reloadMarkerPublished': published,
        'reloadRevision': marker['revision'],
        'markerExcludedFromAssetParity': MARKER,
        'note': 'Verified assets, then atomically published local update marker. An already bootstrapped unpacked updater checks about once per minute (Chrome may delay alarms), defers active work/PDF pages, and reloads itself once. Runtime confirmation is separate; existing web pages are never refreshed.',
    }
    log_dir = project / 'logs'
    log_dir.mkdir(exist_ok=True)
    receipt = log_dir / ('deployment-' + source_manifest['version'] + '-' + timestamp + '.json')
    result['receiptPath'] = str(receipt)
    serialized = json.dumps({'summary': result, 'files': parity}, ensure_ascii=False, indent=2)
    receipt.write_text(serialized)
    # Keep the original per-version receipt intact on subsequent deployments.
    version_receipt = log_dir / ('deployment-' + source_manifest['version'] + '.json')
    if not version_receipt.exists():
        version_receipt.write_text(serialized)
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--request-reload', action='store_true', help='Publish one new revision after verification even if source bytes are unchanged')
    parser.add_argument('--destination', help='Unpacked installation directory (default: $READING_GLOSS_INSTALL_DIR)')
    args = parser.parse_args()
    result = deploy(destination=args.destination, request_reload=args.request_reload)
    print(json.dumps(result, ensure_ascii=False, indent=2))


if __name__ == '__main__':
    main()
