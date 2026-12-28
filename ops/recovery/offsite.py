"""Transfer only the sealed Valo snapshot. No database or private decryption key access.

The standard-library pack and unpack commands also work on a disconnected recovery
workstation. The automated S3 path requires AWS CLI v2. See docs/Pilot-recovery.md.
"""

import base64
import hashlib
import json
import os
import re
import shutil
import stat
import subprocess
import sys
import tempfile
import zipfile
from datetime import datetime, timedelta, timezone
from pathlib import Path

LIMITS = {"pilot.dump.age": 4 * 1024**3, "manifest.age": 1024**2, "manifest.sig": 64}
ARCHIVE_LIMIT = sum(LIMITS.values()) + 4096
NAME = re.compile(
    r"valo-\d{4}-\d\d-\d\dT\d\d-\d\d-\d\d\.\d{3}Z-"
    r"[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}",
    re.ASCII,
)
CHUNK = 1024**2


def check(ok):
    if not ok:
        raise ValueError("Off-site precondition failed")


def private_directory(path):
    check(path.is_absolute() and path.resolve(strict=True) == path)
    st = path.stat()
    check(stat.S_ISDIR(st.st_mode) and st.st_uid == os.getuid() and st.st_mode & 0o077 == 0)


def regular(path, limit):
    check(path.is_absolute() and path.resolve(strict=True) == path)
    st = path.lstat()
    check(stat.S_ISREG(st.st_mode) and 0 < st.st_size <= limit)
    check(st.st_uid in (os.getuid(), 0) and st.st_mode & 0o077 == 0)
    return st.st_size


def digest(path):
    h = hashlib.sha256()
    with path.open("rb") as stream:
        for chunk in iter(lambda: stream.read(CHUNK), b""):
            h.update(chunk)
    return h.hexdigest()


def flush(path):
    fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW)
    try:
        os.fsync(fd)
    finally:
        os.close(fd)


def validate_part(name, stream, size):
    check(0 < size <= LIMITS[name])
    if name == "manifest.sig":
        check(size == 64)
    else:
        check(stream.read(22) == b"age-encryption.org/v1\n")
        stream.seek(0)


def pack(bundle, target):
    """A reproducible single-object commit. Never glob the staging directory."""
    check(NAME.fullmatch(bundle.name))
    private_directory(bundle)
    private_directory(target.parent)
    check(target.name == bundle.name + ".zip")
    with tempfile.TemporaryDirectory(dir=target.parent) as temp:
        sealed = Path(temp) / "snapshot"
        with zipfile.ZipFile(sealed, "x") as archive:
            for name, limit in LIMITS.items():
                size = regular(bundle / name, limit)
                with (bundle / name).open("rb") as source:
                    validate_part(name, source, size)
                    info = zipfile.ZipInfo(name)
                    info.external_attr = (stat.S_IFREG | 0o600) << 16
                    info.file_size = size
                    with archive.open(info, "w", force_zip64=True) as entry:
                        shutil.copyfileobj(source, entry, CHUNK)
        regular(sealed, ARCHIVE_LIMIT)
        flush(sealed)
        checksum = digest(sealed)
        os.link(sealed, target)
        flush(target.parent)
    return {"bundle": bundle.name, "sha256": checksum}


def unpack(path, expected, output):
    """Require the recorded hash and a new private directory. Never extract by supplied paths."""
    private_directory(output)
    regular(path, ARCHIVE_LIMIT)
    check(re.fullmatch("[a-f0-9]{64}", expected) and digest(path) == expected)
    check(path.suffix == ".zip" and NAME.fullmatch(path.stem))
    destination = output / path.stem
    with zipfile.ZipFile(path) as archive:
        entries = archive.infolist()
        check([entry.orig_filename for entry in entries] == list(LIMITS))
        for info in entries:
            check(info.compress_type == zipfile.ZIP_STORED and not info.flag_bits)
            check(info.compress_size == info.file_size <= LIMITS[info.filename])
            check(stat.S_ISREG(info.external_attr >> 16))
        # Exclusive creation, even if an earlier recovery left an empty directory.
        destination.mkdir(mode=0o700)
        try:
            for info in entries:
                target = destination / info.filename
                with archive.open(info) as src, target.open("xb") as dst:
                    shutil.copyfileobj(src, dst, CHUNK)
                with target.open("rb") as src:
                    validate_part(info.filename, src, regular(target, LIMITS[info.filename]))
                flush(target)
            flush(destination)
            flush(output)
        except Exception:
            shutil.rmtree(destination)
            raise
    return {"event": "retrieved_for_verification", "bundle": path.stem, "sha256": expected}


def load_config(path):
    regular(path, 4096)
    config = json.loads(path.read_text(encoding="utf-8"))
    check(set(config) == {"owner", "bucket", "region", "prefix", "minimumDays", "credentials"})
    check(re.fullmatch("[0-9]{12}", config["owner"]))
    check(re.fullmatch("[a-z0-9][a-z0-9-]{1,61}[a-z0-9]", config["bucket"]))
    check(re.fullmatch("[a-z]{2}(-[a-z]+){1,2}-[1-9][0-9]?", config["region"]))
    check(re.fullmatch("[a-zA-Z0-9_-]{1,60}(/[a-zA-Z0-9_-]{1,60}){0,3}", config["prefix"]))
    check(type(config["minimumDays"]) is int and 1 <= config["minimumDays"] <= 36500)
    if config["credentials"] != "instance-role":
        regular(Path(config["credentials"]), 16384)
    return config


class S3:
    """AWS CLI invoked with an isolated environment and an explicit expected owner."""

    def __init__(self, config):
        self.config = config
        self.env = {
            "PATH": os.environ["PATH"],
            "LC_ALL": "C",
            "AWS_CONFIG_FILE": "/dev/null",
            "AWS_IGNORE_CONFIGURED_ENDPOINT_URLS": "true",
            "AWS_RETRY_MODE": "standard",
            "AWS_MAX_ATTEMPTS": "3",
            "AWS_PAGER": "",
            "AWS_EC2_METADATA_V1_DISABLED": "true",
        }
        role = config["credentials"] == "instance-role"
        self.env["AWS_SHARED_CREDENTIALS_FILE"] = "/dev/null" if role else config["credentials"]
        self.env["AWS_EC2_METADATA_DISABLED"] = "false" if role else "true"

    def call(self, action, *args):
        command = [
            "aws",
            "s3api",
            action,
            "--region",
            self.config["region"],
            "--output",
            "json",
            "--expected-bucket-owner",
            self.config["owner"],
            "--bucket",
            self.config["bucket"],
            "--no-cli-pager",
            "--cli-connect-timeout",
            "10",
            "--cli-read-timeout",
            "120",
            *args,
        ]
        data = subprocess.run(
            command,
            env=self.env,
            check=True,
            timeout=900,
            stdout=subprocess.PIPE,
            stdin=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        ).stdout
        check(len(data) < 65536)
        return json.loads(data)

    def verify_region(self):
        # The SDK can follow a region redirect. Check the bucket itself before transfer.
        location = self.call("get-bucket-location")["LocationConstraint"]
        actual = {None: "us-east-1", "EU": "eu-west-1"}.get(location, location)
        check(actual == self.config["region"])

    def preflight(self):
        self.verify_region()
        check(self.call("get-bucket-versioning")["Status"] == "Enabled")
        block = self.call("get-public-access-block")["PublicAccessBlockConfiguration"]
        for name in (
            "BlockPublicAcls",
            "IgnorePublicAcls",
            "BlockPublicPolicy",
            "RestrictPublicBuckets",
        ):
            check(block[name] is True)
        lock = self.call("get-object-lock-configuration")["ObjectLockConfiguration"]
        check(lock["ObjectLockEnabled"] == "Enabled")
        policy = lock["Rule"]["DefaultRetention"]
        check(policy["Mode"] == "COMPLIANCE")
        days = policy.get("Days", 0) + 365 * policy.get("Years", 0)
        check(days >= self.config["minimumDays"])

    def download(self, path, version, sha, now, *, publishing=False):
        check(path.suffix == ".zip" and NAME.fullmatch(path.stem))
        check(
            isinstance(version, str)
            and version != "null"
            and re.fullmatch(r"[a-zA-Z0-9_.+-]{1,1024}", version)
        )
        check(re.fullmatch("[a-f0-9]{64}", sha))
        args = [
            "--key",
            self.config["prefix"] + "/" + path.name,
            "--version-id=" + version,
            "--checksum-mode",
            "ENABLED",
        ]
        header = self.call("head-object", *args)
        check(header["VersionId"] == version and header["ObjectLockMode"] == "COMPLIANCE")
        until = datetime.fromisoformat(header["ObjectLockRetainUntilDate"].replace("Z", "+00:00"))
        check(until > now)
        if publishing:
            check(until >= now + timedelta(days=self.config["minimumDays"]) - timedelta(seconds=60))
        check(0 < header["ContentLength"] <= ARCHIVE_LIMIT)
        check(header["ChecksumSHA256"] == base64.b64encode(bytes.fromhex(sha)).decode())
        check(not path.exists() and not path.is_symlink())
        response = self.call("get-object", *args, str(path))
        check(
            response["VersionId"] == version
            and regular(path, ARCHIVE_LIMIT) == header["ContentLength"]
        )
        check(digest(path) == sha)
        return {"versionId": version, "retainUntil": until.isoformat(), "sha256": sha}

    def publish(self, bundle):
        self.preflight()
        now = datetime.now(timezone.utc)
        with tempfile.TemporaryDirectory() as temp:
            path = Path(temp) / (bundle.name + ".zip")
            info = pack(bundle, path)
            sha = info["sha256"]
            checksum = base64.b64encode(bytes.fromhex(sha)).decode()
            key = self.config["prefix"] + "/" + path.name
            try:
                uploaded = self.call(
                    "put-object",
                    "--key",
                    key,
                    "--if-none-match",
                    "*",
                    "--body",
                    str(path),
                    "--checksum-algorithm",
                    "SHA256",
                    "--checksum-sha256",
                    checksum,
                )
            except (subprocess.CalledProcessError, subprocess.TimeoutExpired):
                # A response may have been lost. Never retry with an unconditional overwrite.
                uploaded = self.call("head-object", "--key", key, "--checksum-mode", "ENABLED")
            check(uploaded["ChecksumSHA256"] == checksum)
            readback = Path(temp) / "readback"
            readback.mkdir(mode=0o700)
            receipt = self.download(
                readback / path.name, uploaded["VersionId"], sha, now, publishing=True
            )
            return {**receipt, "event": "locked_replica_verified", "bundle": bundle.name}

    def retrieve(self, bundle, version, sha, output):
        check(NAME.fullmatch(bundle))
        private_directory(output)
        self.verify_region()
        with tempfile.TemporaryDirectory(dir=output) as temp:
            path = Path(temp) / (bundle + ".zip")
            self.download(path, version, sha, datetime.now(timezone.utc))
            return unpack(path, sha, output)


def main(argv):
    if len(argv) == 3 and argv[0] == "pack":
        return pack(Path(argv[1]), Path(argv[2]))
    if len(argv) == 4 and argv[0] == "unpack":
        return unpack(Path(argv[1]), argv[2], Path(argv[3]))
    store = S3(load_config(Path(os.environ["VALO_S3_CONFIG"])))
    if len(argv) == 2 and argv[0] == "put":
        return store.publish(Path(argv[1]))
    if len(argv) == 5 and argv[0] == "get":
        return store.retrieve(argv[1], argv[2], argv[3], Path(argv[4]))
    raise ValueError("Unknown recovery command")


if __name__ == "__main__":
    os.umask(0o077)
    try:
        print(json.dumps(main(sys.argv[1:])))
    except Exception:
        sys.exit(
            "Off-site operation failed. Preserve the last verified version and check the runbook."
        )
