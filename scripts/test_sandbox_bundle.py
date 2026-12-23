import hashlib
import gzip
import io
from pathlib import Path
import tarfile
import tempfile
import unittest

import sandbox_bundle as bundle


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


class SandboxBundleTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name)
        self.source = self.root / "source"
        for name in bundle.FILES:
            path = self.source.joinpath(*name.split("/"))
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(("synthetic:" + name).encode())
        self.archive = self.root / "bundle.tar.gz"
        self.destination = self.root / "destination"

    def test_round_trip_is_deterministic_and_preserves_only_expected_files(self):
        bundle.pack(self.source, self.archive)
        second = self.root / "second.tar.gz"
        bundle.pack(self.source, second)
        self.assertEqual(self.archive.read_bytes(), second.read_bytes())
        bundle.extract(self.archive, digest(self.archive), self.destination)
        files = {
            path.relative_to(self.destination).as_posix()
            for path in self.destination.rglob("*") if path.is_file()
        }
        self.assertEqual(files, set(bundle.FILES))
        for name in bundle.FILES:
            self.assertEqual(
                self.destination.joinpath(*name.split("/")).read_bytes(),
                self.source.joinpath(*name.split("/")).read_bytes(),
            )
        with self.assertRaises(FileExistsError):
            bundle.extract(self.archive, digest(self.archive), self.destination)

    def test_rejects_mismatched_hash_before_creating_destination(self):
        bundle.pack(self.source, self.archive)
        with self.assertRaises(ValueError):
            bundle.extract(self.archive, "0" * 64, self.destination)
        self.assertFalse(self.destination.exists())

    def test_rejects_excessive_decompressed_size(self):
        self.archive.write_bytes(gzip.compress(b"x" * (bundle.MAX_UNCOMPRESSED_BYTES + 1)))
        with self.assertRaises(ValueError):
            bundle.extract(self.archive, digest(self.archive), self.destination)
        self.assertFalse(self.destination.exists())

    def test_rejects_unexpected_duplicate_and_symlink_entries(self):
        for kind in ("unexpected", "duplicate", "symlink"):
            archive = self.root / (kind + ".tar.gz")
            with tarfile.open(archive, "w:gz") as tar:
                for name in bundle.FILES:
                    info = tarfile.TarInfo(name)
                    if kind == "symlink" and name == bundle.FILES[0]:
                        info.type = tarfile.SYMTYPE
                        info.linkname = "../../outside"
                    else:
                        info.size = 1
                    tar.addfile(info, io.BytesIO(b"x") if info.isfile() else None)
                if kind in ("unexpected", "duplicate"):
                    info = tarfile.TarInfo("../outside" if kind == "unexpected" else bundle.FILES[0])
                    info.size = 1
                    tar.addfile(info, io.BytesIO(b"x"))
            with self.subTest(kind=kind):
                with self.assertRaises(ValueError):
                    bundle.extract(archive, digest(archive), self.destination)
                self.assertFalse(self.destination.exists())

    def test_rejects_missing_or_oversized_source(self):
        self.source.joinpath(*bundle.FILES[0].split("/")).unlink()
        with self.assertRaises(ValueError):
            bundle.pack(self.source, self.archive)
        self.assertFalse(self.archive.exists())
        self.source.joinpath(*bundle.FILES[0].split("/")).write_bytes(b"x" * (bundle.MAX_FILE_BYTES + 1))
        with self.assertRaises(ValueError):
            bundle.pack(self.source, self.archive)


if __name__ == "__main__":
    unittest.main()
