from pathlib import Path
from urllib.parse import unquote
from hashlib import file_digest
from base64 import b64encode
from shutil import copyfile
import yaml

target = Path("staged")
target.mkdir()
platforms = [
    ("windows", "latest.yml", "DIRSCHL-Slideshow-Pro-Windows-x64.exe"),
    ("linux", "latest-linux.yml", "DIRSCHL-Slideshow-Pro-Linux-x64.AppImage"),
]
for platform, channel, name in platforms:
    folder = Path("artifacts") / platform
    metadata = next(folder.rglob(channel))
    info = yaml.safe_load(metadata.read_text())
    assert info["version"] == "0.1.63"
    file = info["files"][0]
    expected = unquote(file["url"])
    matches = [
        candidate for candidate in folder.rglob("*")
        if candidate.is_file() and candidate.name.replace(" ", "-") == expected.replace(" ", "-")
    ]
    assert len(matches) == 1, (channel, expected, matches)
    installer = matches[0]
    assert installer.stat().st_size == file["size"]
    with installer.open("rb") as stream:
        assert b64encode(file_digest(stream, "sha512").digest()).decode() == file["sha512"]
    copyfile(installer, target / name)
    blockmap = installer.with_name(installer.name + ".blockmap")
    if blockmap.is_file():
        copyfile(blockmap, target / (name + ".blockmap"))
    info["path"] = name
    info["sha512"] = file["sha512"]
    info["files"] = [{**file, "url": name}]
    (target / channel).write_text(yaml.safe_dump(info, sort_keys=False))

with Path("platform-SHA256SUMS").open("w") as checksums:
    for asset in sorted(target.iterdir()):
        with asset.open("rb") as stream:
            checksums.write(f"{file_digest(stream, 'sha256').hexdigest()}  {asset.name}\n")
