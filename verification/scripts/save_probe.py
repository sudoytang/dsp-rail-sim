"""Local metadata feasibility probe. No writes, screenshots, strings or account data."""
import argparse
import math
import struct
from pathlib import Path

MAX_FILE = 1024 ** 3


class Reader:
    def __init__(self, stream):
        self.stream = stream
        self.size = stream.seek(0, 2)
        stream.seek(0)
        if not 56 <= self.size <= MAX_FILE:
            raise ValueError("Unsupported file length")

    def skip(self, size):
        if size < 0 or self.stream.tell() + size > self.size:
            raise ValueError("Invalid section length")
        self.stream.seek(size, 1)

    def read(self, fmt="i"):
        layout = struct.Struct("<" + fmt)
        raw = self.stream.read(layout.size)
        if len(raw) != layout.size:
            raise ValueError("Truncated header")
        return layout.unpack(raw)[0]

    def expect(self, value, fmt="i"):
        if self.read(fmt) != value:
            raise ValueError("Unsupported or inconsistent field at offset " + str(self.stream.tell()))

    def string(self):
        size = 0
        for shift in range(0, 35, 7):
            byte = self.read("B")
            size |= (byte & 127) << shift
            if size > 65536:
                break
            if byte < 128:
                self.skip(size)
                return
        raise ValueError("Invalid string length")

    def account(self):
        self.expect(0)
        self.skip(12)
        self.string()

    def flag(self):
        value = self.read("B")
        if value > 1:
            raise ValueError("Invalid flag")
        return value


def probe(stream):
    r = Reader(stream)
    r.expect(b"VFSAVE", "6s")
    r.expect(r.size, "q")
    r.expect(7)
    sandbox, peace = r.flag(), r.flag()
    for component in (0, 10, 35, 29151):
        r.expect(component)
    tick = r.read("q")
    if tick < 0 or tick > 2**53 - 1:
        raise ValueError("Invalid tick")
    r.skip(8)
    screenshot = r.read()
    if screenshot > 16 * 1024**2:
        raise ValueError("Excessive screenshot")
    r.skip(screenshot)
    r.account()
    r.skip(8)
    r.expect(13)
    r.expect(23)
    r.account()
    r.string()
    r.expect(10)
    r.skip(24)
    r.expect(20200403)
    seed, stars, language = r.read(), r.read(), r.read()
    if not 0 <= seed < 100000000 or not 32 <= stars <= 64:
        raise ValueError("Invalid galaxy parameters")
    r.skip(4)
    resources = r.read("f")
    themes = r.read()
    if not math.isfinite(resources) or resources <= 0 or not 0 <= themes <= 4096:
        raise ValueError("Invalid generation settings")
    r.skip(themes * 4)
    r.flag()
    r.expect(peace, "B")
    r.expect(sandbox, "B")
    r.expect(0)
    r.skip(40)
    r.expect(tick, "q")
    if stream.tell() >= r.size:
        raise ValueError("Missing game sections")
    return dict(tick=tick, seed=seed, stars=stars, language=language, resources=resources,
                algorithm=20200403, achievement_offset=stream.tell())


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("save", type=Path)
    args = parser.parse_args()
    with args.save.open("rb") as stream:
        print(probe(stream))
    print("Metadata only. Construction import unsupported.")
