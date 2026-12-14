"""Assemble a Pages tree from main's clean dist and current same-repo CI builds."""
import io
import json
import os
from pathlib import Path
import shutil
from tempfile import TemporaryDirectory
import stat
import subprocess
import zipfile


def api(endpoint, *options):
    return subprocess.check_output(["gh", "api", endpoint, *options])


def unpack(data, destination):
    # Never run artifact contents or restore links, permissions or archive paths
    # outside this PR. Reject malformed bundles before writing anything.
    with zipfile.ZipFile(io.BytesIO(data)) as archive:
        files = archive.infolist()
        if sum(f.file_size for f in files) > 50 * 1024**2:
            raise ValueError("preview exceeds 50 MiB")
        if "index.html" not in archive.namelist():
            raise ValueError("no index.html")
        for f in files:
            parts = f.filename.rstrip("/").split("/")
            if (any(not p or p.startswith(".") for p in parts)
                    or "\\" in f.filename or ":" in f.filename
                    or stat.S_ISLNK(f.external_attr >> 16)):
                raise ValueError("unsafe preview path")
        destination.mkdir(parents=True, exist_ok=False)
        for f in files:
            if f.is_dir():
                continue
            target = destination / f.filename
            target.parent.mkdir(parents=True, exist_ok=True)
            with archive.open(f) as src, target.open("xb") as dst:
                shutil.copyfileobj(src, dst)


def collect(repo, dist):
    root = f"repos/{repo}"
    pages = json.loads(api(f"{root}/pulls?state=open&per_page=100", "--paginate", "--slurp"))
    previews = []
    for page in pages:
        for pr in page:
            head = pr["head"]
            source = head["repo"]
            if not source or source["full_name"] != repo:
                continue
            number, sha = int(pr["number"]), head["sha"]
            name = f"preview-{number}-{sha}"
            result = json.loads(api(f"{root}/actions/artifacts?name={name}&per_page=100"))
            for artifact in result["artifacts"]:
                run = artifact.get("workflow_run") or {}
                if (artifact["expired"] or artifact["name"] != name
                        or run.get("head_repository_id") != source["id"]
                        or run.get("head_sha") != sha or run.get("head_branch") != head["ref"]):
                    continue
                info = json.loads(api(f"{root}/actions/runs/{run['id']}"))
                if info["event"] != "pull_request" or info["path"] != ".github/workflows/ci.yml":
                    continue
                destination = dist / "pr" / str(number)
                try:
                    if artifact["size_in_bytes"] > 50 * 1024**2:
                        raise ValueError("preview exceeds 50 MiB")
                    with TemporaryDirectory(dir=dist.parent) as tmp:
                        site = Path(tmp) / "site"
                        unpack(api(f"{root}/actions/artifacts/{artifact['id']}/zip"), site)
                        destination.parent.mkdir(parents=True, exist_ok=True)
                        site.rename(destination)
                except (ValueError, zipfile.BadZipFile, FileExistsError, NotADirectoryError, IsADirectoryError):
                    print(f"::warning::Invalid preview archive for PR {number}")
                    break
                previews.append({"number": number, "sha": sha})
                break
    return previews


if __name__ == "__main__":
    previews = collect(os.environ["GITHUB_REPOSITORY"], Path("dist"))
    with open(os.environ["GITHUB_OUTPUT"], "a", encoding="utf8") as output:
        print("previews=" + json.dumps(previews), file=output)
