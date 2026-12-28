"""No network, database or credentials. Run through npm run test:offsite."""

import hashlib
import json
import os
import subprocess
import tempfile
import unittest
import zipfile
from datetime import datetime, timedelta, timezone
from pathlib import Path
from unittest.mock import patch

from offsite import S3, digest, load_config, pack, unpack

BUNDLE = "valo-2026-01-02T03-04-05.000Z-0419605b-87a7-40c7-8911-9a40b328f4bf"
AGE = b"age-encryption.org/v1\n"
PARTS = {
    "pilot.dump.age": AGE + b"data",
    "manifest.age": AGE + b"manifest",
    "manifest.sig": b"s" * 64,
}
BLOCKS = ("BlockPublicAcls", "IgnorePublicAcls", "BlockPublicPolicy", "RestrictPublicBuckets")


def fixture(root):
    bundle = root / BUNDLE
    bundle.mkdir(mode=0o700)
    for name, data in PARTS.items():
        (bundle / name).write_bytes(data)
        (bundle / name).chmod(0o600)
    return bundle


class Transfer(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.addCleanup(os.umask, os.umask(0o077))
        self.root = Path(tmp.name)
        self.bundle = fixture(self.root)
        self.output = self.root / "retrieved"
        self.output.mkdir(mode=0o700)
        self.archive = self.root / (BUNDLE + ".zip")
        self.config = {
            "owner": "123456789012",
            "region": "eu-west-1",
            "bucket": "test-locked",
            "prefix": "fixture/staging",
            "credentials": "instance-role",
            "minimumDays": 30,
        }
        self.store = S3(self.config)
        self.observed = []
        self.mode = "normal"
        self.store.call = self.request

    def request(self, action, *args):
        self.observed.append(action)
        if action == "get-bucket-location":
            return {"LocationConstraint": None if self.mode == "region" else "EU"}
        if action == "get-bucket-versioning":
            return {"Status": "Suspended" if self.mode == "suspended" else "Enabled"}
        if action == "get-public-access-block":
            return {"PublicAccessBlockConfiguration": dict.fromkeys(BLOCKS, self.mode != "public")}
        if action == "get-object-lock-configuration":
            retention = {
                "Mode": "GOVERNANCE" if self.mode == "bypass" else "COMPLIANCE",
                "Days": 30,
            }
            return {
                "ObjectLockConfiguration": {
                    "ObjectLockEnabled": "Enabled",
                    "Rule": {"DefaultRetention": retention},
                }
            }
        self.assertEqual(
            args[args.index("--key") + 1], self.config["prefix"] + "/" + BUNDLE + ".zip"
        )
        if action == "put-object":
            self.assertEqual(args[args.index("--if-none-match") + 1], "*")
            self.data = Path(args[args.index("--body") + 1]).read_bytes()
            self.attrs = {
                "VersionId": "test-version-123",
                "ChecksumSHA256": args[args.index("--checksum-sha256") + 1],
                "ObjectLockMode": "COMPLIANCE",
                "ObjectLockRetainUntilDate": (
                    datetime.now(timezone.utc) + timedelta(days=31)
                ).isoformat(),
                "ContentLength": len(self.data),
            }
            if self.mode == "lost":
                raise subprocess.TimeoutExpired("put-object", 20)
            return self.attrs.copy()
        if self.mode != "lost" or "--checksum-mode" in args and len(args) > 4:
            self.assertIn("--version-id=test-version-123", args)
        if action == "head-object":
            changes = {
                "replaced": {"VersionId": "other"},
                "expired": {"ObjectLockRetainUntilDate": "2000-01-01T00:00:00Z"},
                "short": {
                    "ObjectLockRetainUntilDate": (
                        datetime.now(timezone.utc) + timedelta(days=2)
                    ).isoformat()
                },
                "checksum": {"ChecksumSHA256": "wrong"},
                "mutable": {"ObjectLockMode": "GOVERNANCE"},
            }
            return self.attrs | changes.get(self.mode, {})
        self.assertEqual(action, "get-object")
        Path(args[-1]).write_bytes(b"x" + self.data[1:] if self.mode == "corrupt" else self.data)
        return self.attrs | ({"VersionId": "other"} if self.mode == "changed" else {})

    def test_only_sealed_files_are_packed_reproducibly(self):
        (self.bundle / "identity").write_text("never copy")
        record = pack(self.bundle, self.archive)
        other = self.output / self.archive.name
        self.assertEqual(pack(self.bundle, other), record)
        self.assertEqual(record["sha256"], hashlib.sha256(other.read_bytes()).hexdigest())
        with self.assertRaises(FileExistsError):
            pack(self.bundle, other)
        with self.assertRaises(ValueError):
            unpack(other, "0" * 64, self.output)
        unpack(other, record["sha256"], self.output)
        dest = self.output / BUNDLE
        self.assertEqual({p.name: p.read_bytes() for p in dest.iterdir()}, PARTS)
        with self.assertRaises(FileExistsError):
            unpack(other, record["sha256"], self.output)
        self.assertNotIn(b"never copy", self.archive.read_bytes())

    def test_refuse_paths_instead_of_extracting_archive_members(self):
        for name in ("../identity", "/absolute", "symlink", "manifest.age"):
            with self.subTest(name=name):
                with zipfile.ZipFile(self.archive, "w") as archive:
                    archive.writestr(name, AGE)
                with self.assertRaises(ValueError):
                    unpack(self.archive, digest(self.archive), self.output)
                self.assertFalse((self.output / BUNDLE).exists())

    def test_no_plaintext_or_symlinked_dumps(self):
        file = self.bundle / "pilot.dump.age"
        for data in (b"raw rows", b""):
            file.write_bytes(data)
            with self.assertRaises(ValueError):
                pack(self.bundle, self.archive)
        file.unlink()
        file.symlink_to(self.bundle / "manifest.age")
        with self.assertRaises(ValueError):
            pack(self.bundle, self.archive)
        self.assertFalse(self.archive.exists())

    def test_verified_version_recovered_after_lost_response(self):
        self.mode = "lost"
        result = self.store.publish(self.bundle)
        self.assertEqual(self.observed.count("put-object"), 1)
        self.assertEqual(result["event"], "locked_replica_verified")
        self.store.retrieve(BUNDLE, result["versionId"], result["sha256"], self.output)
        self.assertEqual(
            (self.output / BUNDLE / "manifest.sig").read_bytes(), PARTS["manifest.sig"]
        )
        self.assertEqual(self.observed.count("get-object"), 2)

    def test_unsafe_destinations_stop_before_upload(self):
        for self.mode in ("region", "suspended", "public", "bypass"):
            with self.subTest(mode=self.mode), self.assertRaises(ValueError):
                self.store.publish(self.bundle)
        self.assertNotIn("put-object", self.observed)

    def test_invalid_receipts_or_readback_leave_local_source_intact(self):
        for self.mode in (
            "replaced",
            "expired",
            "short",
            "mutable",
            "checksum",
            "corrupt",
            "changed",
        ):
            with self.subTest(mode=self.mode), self.assertRaises(ValueError):
                self.store.publish(self.bundle)
        self.assertEqual((self.bundle / "pilot.dump.age").read_bytes(), PARTS["pilot.dump.age"])
        self.assertEqual(list(self.output.iterdir()), [])

    def test_configuration_and_aws_process_boundary(self):
        path = self.root / "config"
        path.write_text(json.dumps(self.config))
        self.assertEqual(load_config(path), self.config)
        path.chmod(0o644)
        with self.assertRaises(ValueError):
            load_config(path)
        path.chmod(0o600)
        for invalid in (
            {"owner": "wrong"},
            {"credentials": "not-absolute"},
            {"prefix": "a/../b"},
            {"minimumDays": False},
            {"endpoint": "local"},
        ):
            path.write_text(json.dumps(self.config | invalid))
            with self.assertRaises(ValueError):
                load_config(path)
        with (
            patch.dict(
                os.environ, {"AWS_ENDPOINT_URL": "ignored", "RESTORE_IDENTITY_FILE": "ignored"}
            ),
            patch("subprocess.run") as run,
        ):
            run.return_value.stdout = b"{}"
            S3(self.config).call("get-bucket-versioning")
            args, opts = run.call_args
            self.assertEqual(
                args[0][args[0].index("--expected-bucket-owner") + 1], self.config["owner"]
            )
            self.assertNotIn("AWS_ENDPOINT_URL", opts["env"])
            self.assertNotIn("RESTORE_IDENTITY_FILE", opts["env"])
            self.assertEqual(opts["env"]["AWS_IGNORE_CONFIGURED_ENDPOINT_URLS"], "true")
            self.assertTrue(opts["check"])


if __name__ == "__main__":
    unittest.main()
