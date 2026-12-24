from io import BytesIO
from struct import pack, pack_into
import unittest
from save_probe import probe


def sample():
    data = bytearray(b"VFSAVE")
    data.extend(pack("<qiBB4iqqi", 0, 7, 0, 1, 0, 10, 35, 29151, 60, 0, 0))
    data.extend(bytes(17 + 8))
    data.extend(pack("<ii", 13, 23))
    data.extend(bytes(17 + 1))
    data.extend(pack("<i", 10) + bytes(24))
    data.extend(pack("<iiiiifi", 20200403, 111, 64, 1033, 1, 1.0, 0))
    data.extend(bytes([1, 1, 0]) + bytes(44) + pack("<q", 60) + bytes(8))
    pack_into("<q", data, 6, len(data))
    return data


class ProbeTests(unittest.TestCase):
    def test_header(self):
        self.assertEqual(probe(BytesIO(sample()))["seed"], 111)

    def test_bounds(self):
        data = sample()
        for n in range(len(data) - 8):
            short = data[:n]
            if n >= 14:
                pack_into("<q", short, 6, n)
            with self.assertRaises(ValueError):
                probe(BytesIO(short))

    def test_modified(self):
        for offset in (0, 6, 14, 18, 32, 36, 52, 56, 72, 81, 89, 107, 135, 143, 159):
            data = sample()
            data[offset:offset+4] = bytes([255]) * 4
            with self.subTest(offset=offset), self.assertRaises(ValueError):
                probe(BytesIO(data))
