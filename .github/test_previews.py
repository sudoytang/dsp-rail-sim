import io
import json
from pathlib import Path
import stat
import tempfile
import unittest
from unittest.mock import patch
import zipfile

from collect_previews import collect, unpack


def bundle(name, content="ok", link=False):
    data = io.BytesIO()
    with zipfile.ZipFile(data, "w") as archive:
        archive.writestr("index.html", content)
        info = zipfile.ZipInfo(name)
        if link:
            info.external_attr = stat.S_IFLNK << 16
        archive.writestr(info, "asset")
    return data.getvalue()


class PagesTest(unittest.TestCase):
    def test_open_update_close_and_fork(self):
        repo = "owner/repo"
        prs = {1: "a", 2: "b", 3: "c"}
        builds = {"preview-1-a": 11, "preview-2-b": 22}

        def request(endpoint, *options):
            if "/pulls?" in endpoint:
                return json.dumps([[{"number": n, "head": {"repo": {
                    "id": 7, "full_name": repo if n != 3 else "fork/repo"},
                    "sha": sha, "ref": "work"}}] for n, sha in prs.items()])
            if "/artifacts?" in endpoint:
                name = endpoint.split("name=")[1].split("&")[0]
                self.assertFalse(name.startswith("preview-3-"))
                run = {"id": 1, "head_repository_id": 7, "head_branch": "work",
                       "head_sha": name.split("-")[-1]}
                item = {"name": name, "id": builds.get(name), "expired": False,
                        "size_in_bytes": 500, "workflow_run": run}
                return json.dumps({"artifacts": [
                    {**item, "workflow_run": {**run, "head_repository_id": 9}},
                    {**item, "workflow_run": {**run, "head_sha": "old"}},
                    {**item, "expired": True},
                    *([item] if name in builds else []),
                ]})
            if "/runs/" in endpoint:
                return json.dumps({"event": "pull_request", "path": ".github/workflows/ci.yml"})
            return bundle("assets/app.js", endpoint.split("/")[-2])

        with patch("collect_previews.api", request), tempfile.TemporaryDirectory() as tmp:
            def publish(i):
                root = Path(tmp) / str(i)
                root.mkdir()
                (root / "index.html").write_text("main")
                collect(repo, root)
                self.assertEqual((root / "index.html").read_text(), "main")
                return {p.parent.name: p.read_text() for p in root.glob("pr/*/index.html")}

            self.assertEqual(publish(1), {"1": "11", "2": "22"})
            prs[1] = "d"
            self.assertEqual(publish(2), {"2": "22"})
            builds["preview-1-d"] = 44
            del prs[2]
            self.assertEqual(publish(3), {"1": "44"})
            prs.clear()
            self.assertEqual(publish(4), {})

    def test_rejects_unsafe_archives(self):
        with tempfile.TemporaryDirectory() as tmp:
            for name in ("../index.html", "/absolute", "a\\..\\x", "C:/x", ".git/config", "link"):
                with self.subTest(name=name), self.assertRaises(ValueError):
                    unpack(bundle(name, link=name == "link"), Path(tmp) / "site")
